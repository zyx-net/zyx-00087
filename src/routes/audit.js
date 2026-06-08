const express = require('express');
const fs = require('fs');
const path = require('path');
const { get, all, prepare } = require('../db');
const { sendSuccess, sendError } = require('../utils/response');
const { authenticate, requireRoles } = require('../middleware/auth');
const { createObjectCsvWriter } = require('csv-writer');
const appConfig = require('../../config/app.json');

const router = express.Router();

router.get('/export-anomalies', authenticate, requireRoles('organizer'), async (req, res) => {
  try {
    const { start_time, end_time, format = 'csv' } = req.query;

    let accessWhere = 'WHERE ar.result = ?';
    const accessParams = ['failed'];

    if (start_time) {
      accessWhere += ' AND ar.timestamp >= ?';
      accessParams.push(start_time);
    }
    if (end_time) {
      accessWhere += ' AND ar.timestamp <= ?';
      accessParams.push(end_time);
    }

    const failedAccess = await all(`
      SELECT ar.*, c.name, c.role, c.id_card
      FROM access_records ar
      LEFT JOIN certificates c ON c.id = ar.certificate_id
      ${accessWhere}
      ORDER BY ar.timestamp DESC
    `, accessParams);

    const abnormalCerts = await all(`
      SELECT * FROM certificates WHERE status IN ('frozen', 'lost')
      ORDER BY updated_at DESC
    `);

    const stillInside = await all(`
      SELECT * FROM certificates WHERE is_checked_in = 1
      ORDER BY last_check_in DESC
    `);

    const allIdCards = [...new Set([
      ...failedAccess.map(r => r.id_card),
      ...abnormalCerts.map(c => c.id_card),
      ...stillInside.map(c => c.id_card)
    ])].filter(Boolean);

    const remarksMap = {};
    if (allIdCards.length > 0) {
      const placeholders = allIdCards.map(() => '?').join(',');
      const remarks = await all(`
        SELECT id_card, content, operator_name, created_at
        FROM remarks
        WHERE id_card IN (${placeholders})
        ORDER BY created_at DESC
      `, allIdCards);
      remarks.forEach(r => {
        if (!remarksMap[r.id_card]) remarksMap[r.id_card] = [];
        remarksMap[r.id_card].push(r);
      });
    }

    const getRemarksText = (idCard) => {
      if (!idCard || !remarksMap[idCard]) return '';
      return remarksMap[idCard].map(r => `[${r.created_at.slice(0, 16)}] ${r.operator_name || '系统'}: ${r.content}`).join('; ');
    };

    const exportDir = appConfig.exportPath;
    if (!fs.existsSync(exportDir)) {
      fs.mkdirSync(exportDir, { recursive: true });
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `exception-report-${timestamp}.${format}`;
    const filePath = path.join(exportDir, fileName);

    if (format === 'csv') {
      const csvWriter = createObjectCsvWriter({
        path: filePath,
        header: [
          { id: 'type', title: '异常类型' },
          { id: 'time', title: '发生时间' },
          { id: 'certificate_no', title: '证件号' },
          { id: 'name', title: '姓名' },
          { id: 'id_card', title: '身份证' },
          { id: 'role', title: '角色' },
          { id: 'zone', title: '区域' },
          { id: 'gate', title: '闸口' },
          { id: 'error_code', title: '错误码' },
          { id: 'reject_reason', title: '拒绝原因' },
          { id: 'note', title: '系统备注' },
          { id: 'user_remarks', title: '用户备注' }
        ]
      });

      const records = [];

      failedAccess.forEach(r => {
        records.push({
          type: '入场/离场拒绝',
          time: r.timestamp,
          certificate_no: r.certificate_no,
          name: r.name || '未知',
          id_card: r.id_card || '',
          role: r.role || '',
          zone: r.zone_id,
          gate: r.gate_no || '',
          error_code: r.error_code || '',
          reject_reason: r.reject_reason || '',
          note: `操作: ${r.operation_type === 'entry' ? '入场' : '离场'}`,
          user_remarks: getRemarksText(r.id_card)
        });
      });

      abnormalCerts.forEach(c => {
        records.push({
          type: c.status === 'frozen' ? '证件冻结' : '证件挂失',
          time: c.updated_at,
          certificate_no: c.certificate_no,
          name: c.name,
          id_card: c.id_card,
          role: c.role,
          zone: '',
          gate: '',
          error_code: '',
          reject_reason: '',
          note: c.status === 'frozen' ? '已冻结' : '已挂失',
          user_remarks: getRemarksText(c.id_card)
        });
      });

      stillInside.forEach(c => {
        records.push({
          type: '未正常离场',
          time: c.last_check_in,
          certificate_no: c.certificate_no,
          name: c.name,
          id_card: c.id_card,
          role: c.role,
          zone: '',
          gate: '',
          error_code: '',
          reject_reason: '',
          note: `入场时间: ${c.last_check_in}`,
          user_remarks: getRemarksText(c.id_card)
        });
      });

      await csvWriter.writeRecords(records);

      const exportRecord = prepare(`
        INSERT INTO audit_logs (
          operator_id, operator_name, operator_role,
          operation_type, target_type, before_state, after_state, comment
        ) VALUES (?, ?, ?, 'export_exceptions', 'report', ?, ?, ?)
      `);
      await exportRecord.run(
        req.user.id, req.user.name, req.user.role,
        JSON.stringify({ count: records.length, time_range: { start_time, end_time } }),
        JSON.stringify({ file: fileName, format }),
        `导出异常清单: ${records.length} 条记录`
      );

      sendSuccess(res, {
        file_name: fileName,
        file_path: filePath,
        total_records: records.length,
        summary: {
          access_denied: failedAccess.length,
          abnormal_cert: abnormalCerts.length,
          still_inside: stillInside.length
        }
      }, `异常清单导出成功，共 ${records.length} 条记录`);
    } else {
      return sendError(res, 'PARAM_INVALID', '仅支持 csv 格式');
    }
  } catch (err) {
    console.error('Export anomalies error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.get('/logs', authenticate, requireRoles('organizer'), async (req, res) => {
  try {
    const { operation_type, target_type, operator_id, start_time, end_time, page = 1, pageSize = 50 } = req.query;
    const offset = (page - 1) * pageSize;

    let whereClause = '';
    const params = [];

    if (operation_type) {
      whereClause = 'WHERE operation_type = ?';
      params.push(operation_type);
    }
    if (target_type) {
      whereClause += whereClause ? ' AND target_type = ?' : 'WHERE target_type = ?';
      params.push(target_type);
    }
    if (operator_id) {
      whereClause += whereClause ? ' AND operator_id = ?' : 'WHERE operator_id = ?';
      params.push(operator_id);
    }
    if (start_time) {
      whereClause += whereClause ? ' AND created_at >= ?' : 'WHERE created_at >= ?';
      params.push(start_time);
    }
    if (end_time) {
      whereClause += whereClause ? ' AND created_at <= ?' : 'WHERE created_at <= ?';
      params.push(end_time);
    }

    const count = (await get(`SELECT COUNT(*) as c FROM audit_logs ${whereClause}`, params)).c;
    const list = await all(`SELECT * FROM audit_logs ${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`, [...params, Number(pageSize), offset]);

    sendSuccess(res, {
      list,
      total: count,
      page: Number(page),
      pageSize: Number(pageSize)
    });
  } catch (err) {
    console.error('Get audit logs error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.get('/exceptions', authenticate, requireRoles('organizer'), async (req, res) => {
  try {
    const { type, start_time, end_time } = req.query;

    let accessWhere = 'WHERE ar.result = ?';
    const accessParams = ['failed'];

    if (start_time) {
      accessWhere += ' AND ar.timestamp >= ?';
      accessParams.push(start_time);
    }
    if (end_time) {
      accessWhere += ' AND ar.timestamp <= ?';
      accessParams.push(end_time);
    }

    const failedAccess = await all(`
      SELECT ar.*, c.name, c.role, c.id_card
      FROM access_records ar
      LEFT JOIN certificates c ON c.id = ar.certificate_id
      ${accessWhere}
      ORDER BY ar.timestamp DESC
    `, accessParams);

    let certWhere = 'WHERE status IN (?, ?)';
    const certParams = ['frozen', 'lost'];
    if (start_time) {
      certWhere += ' AND updated_at >= ?';
      certParams.push(start_time);
    }
    if (end_time) {
      certWhere += ' AND updated_at <= ?';
      certParams.push(end_time);
    }

    const abnormalCerts = await all(`
      SELECT * FROM certificates ${certWhere}
      ORDER BY updated_at DESC
    `, certParams);

    const stillInside = await all(`
      SELECT * FROM certificates
      WHERE is_checked_in = 1
      ORDER BY last_check_in DESC
    `);

    const allIdCards = [...new Set([
      ...failedAccess.map(r => r.id_card),
      ...abnormalCerts.map(c => c.id_card),
      ...stillInside.map(c => c.id_card)
    ])].filter(Boolean);

    const remarksMap = {};
    if (allIdCards.length > 0) {
      const placeholders = allIdCards.map(() => '?').join(',');
      const remarks = await all(`
        SELECT id_card, content, operator_name, created_at
        FROM remarks
        WHERE id_card IN (${placeholders})
        ORDER BY created_at DESC
      `, allIdCards);
      remarks.forEach(r => {
        if (!remarksMap[r.id_card]) remarksMap[r.id_card] = [];
        remarksMap[r.id_card].push(r);
      });
    }

    const getRemarksText = (idCard) => {
      if (!idCard || !remarksMap[idCard]) return '';
      return remarksMap[idCard].map(r => `[${r.created_at.slice(0, 16)}] ${r.operator_name || '系统'}: ${r.content}`).join('; ');
    };

    let exceptions = [];

    if (!type || type === 'access_denied') {
      exceptions = exceptions.concat(failedAccess.map(r => ({
        type: 'access_denied',
        time: r.timestamp,
        certificate_no: r.certificate_no,
        name: r.name,
        id_card: r.id_card,
        role: r.role,
        operation: r.operation_type,
        zone: r.zone_id,
        gate: r.gate_no,
        error_code: r.error_code,
        reject_reason: r.reject_reason,
        remarks: remarksMap[r.id_card] || [],
        remarks_text: getRemarksText(r.id_card)
      })));
    }

    if (!type || type === 'abnormal_cert') {
      exceptions = exceptions.concat(abnormalCerts.map(c => ({
        type: 'abnormal_cert',
        time: c.updated_at,
        certificate_no: c.certificate_no,
        name: c.name,
        id_card: c.id_card,
        role: c.role,
        status: c.status,
        note: c.status === 'frozen' ? '已冻结' : '已挂失',
        remarks: remarksMap[c.id_card] || [],
        remarks_text: getRemarksText(c.id_card)
      })));
    }

    if (!type || type === 'still_inside') {
      exceptions = exceptions.concat(stillInside.map(c => ({
        type: 'still_inside',
        time: c.last_check_in,
        certificate_no: c.certificate_no,
        name: c.name,
        id_card: c.id_card,
        role: c.role,
        check_in_time: c.last_check_in,
        note: '未正常离场',
        remarks: remarksMap[c.id_card] || [],
        remarks_text: getRemarksText(c.id_card)
      })));
    }

    exceptions.sort((a, b) => new Date(b.time) - new Date(a.time));

    sendSuccess(res, {
      total: exceptions.length,
      summary: {
        access_denied: failedAccess.length,
        abnormal_cert: abnormalCerts.length,
        still_inside: stillInside.length
      },
      exceptions
    });
  } catch (err) {
    console.error('Get exceptions error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.get('/export/exceptions', authenticate, requireRoles('organizer'), async (req, res) => {
  try {
    const { start_time, end_time, format = 'csv' } = req.query;

    let accessWhere = 'WHERE ar.result = ?';
    const accessParams = ['failed'];

    if (start_time) {
      accessWhere += ' AND ar.timestamp >= ?';
      accessParams.push(start_time);
    }
    if (end_time) {
      accessWhere += ' AND ar.timestamp <= ?';
      accessParams.push(end_time);
    }

    const failedAccess = await all(`
      SELECT ar.*, c.name, c.role, c.id_card
      FROM access_records ar
      LEFT JOIN certificates c ON c.id = ar.certificate_id
      ${accessWhere}
      ORDER BY ar.timestamp DESC
    `, accessParams);

    const abnormalCerts = await all(`
      SELECT * FROM certificates WHERE status IN ('frozen', 'lost')
      ORDER BY updated_at DESC
    `);

    const stillInside = await all(`
      SELECT * FROM certificates WHERE is_checked_in = 1
      ORDER BY last_check_in DESC
    `);

    const allIdCards = [...new Set([
      ...failedAccess.map(r => r.id_card),
      ...abnormalCerts.map(c => c.id_card),
      ...stillInside.map(c => c.id_card)
    ])].filter(Boolean);

    const remarksMap = {};
    if (allIdCards.length > 0) {
      const placeholders = allIdCards.map(() => '?').join(',');
      const remarks = await all(`
        SELECT id_card, content, operator_name, created_at
        FROM remarks
        WHERE id_card IN (${placeholders})
        ORDER BY created_at DESC
      `, allIdCards);
      remarks.forEach(r => {
        if (!remarksMap[r.id_card]) remarksMap[r.id_card] = [];
        remarksMap[r.id_card].push(r);
      });
    }

    const getRemarksText = (idCard) => {
      if (!idCard || !remarksMap[idCard]) return '';
      return remarksMap[idCard].map(r => `[${r.created_at.slice(0, 16)}] ${r.operator_name || '系统'}: ${r.content}`).join('; ');
    };

    const exportDir = appConfig.exportPath;
    if (!fs.existsSync(exportDir)) {
      fs.mkdirSync(exportDir, { recursive: true });
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `exception-report-${timestamp}.${format}`;
    const filePath = path.join(exportDir, fileName);

    if (format === 'csv') {
      const csvWriter = createObjectCsvWriter({
        path: filePath,
        header: [
          { id: 'type', title: '异常类型' },
          { id: 'time', title: '发生时间' },
          { id: 'certificate_no', title: '证件号' },
          { id: 'name', title: '姓名' },
          { id: 'id_card', title: '身份证' },
          { id: 'role', title: '角色' },
          { id: 'zone', title: '区域' },
          { id: 'gate', title: '闸口' },
          { id: 'error_code', title: '错误码' },
          { id: 'reject_reason', title: '拒绝原因' },
          { id: 'note', title: '系统备注' },
          { id: 'user_remarks', title: '用户备注' }
        ]
      });

      const records = [];

      failedAccess.forEach(r => {
        records.push({
          type: '入场/离场拒绝',
          time: r.timestamp,
          certificate_no: r.certificate_no,
          name: r.name || '未知',
          id_card: r.id_card || '',
          role: r.role || '',
          zone: r.zone_id,
          gate: r.gate_no || '',
          error_code: r.error_code || '',
          reject_reason: r.reject_reason || '',
          note: `操作: ${r.operation_type === 'check_in' ? '入场' : '离场'}`,
          user_remarks: getRemarksText(r.id_card)
        });
      });

      abnormalCerts.forEach(c => {
        records.push({
          type: c.status === 'frozen' ? '证件冻结' : '证件挂失',
          time: c.updated_at,
          certificate_no: c.certificate_no,
          name: c.name,
          id_card: c.id_card,
          role: c.role,
          zone: '',
          gate: '',
          error_code: '',
          reject_reason: '',
          note: c.status === 'frozen' ? '已冻结' : '已挂失',
          user_remarks: getRemarksText(c.id_card)
        });
      });

      stillInside.forEach(c => {
        records.push({
          type: '未正常离场',
          time: c.last_check_in,
          certificate_no: c.certificate_no,
          name: c.name,
          id_card: c.id_card,
          role: c.role,
          zone: '',
          gate: '',
          error_code: '',
          reject_reason: '',
          note: `入场时间: ${c.last_check_in}`,
          user_remarks: getRemarksText(c.id_card)
        });
      });

      await csvWriter.writeRecords(records);

      const exportRecord = prepare(`
        INSERT INTO audit_logs (
          operator_id, operator_name, operator_role,
          operation_type, target_type, before_state, after_state, comment
        ) VALUES (?, ?, ?, 'export_exceptions', 'report', ?, ?, ?)
      `);
      await exportRecord.run(
        req.user.id, req.user.name, req.user.role,
        JSON.stringify({ count: records.length, time_range: { start_time, end_time } }),
        JSON.stringify({ file: fileName, format }),
        `导出异常清单: ${records.length} 条记录`
      );

      res.download(filePath, fileName, (err) => {
        if (err) {
          console.error('Download error:', err);
        }
      });
    } else {
      return sendError(res, 'PARAM_INVALID', '仅支持 csv 格式');
    }
  } catch (err) {
    console.error('Export exceptions error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

module.exports = router;
