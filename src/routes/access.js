const express = require('express');
const Joi = require('joi');
const { get, all, prepare } = require('../db');
const { sendSuccess, sendError } = require('../utils/response');
const { authenticate, requireRoles } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const { isZoneAllowed, isTimeSlotValid, isTimeSlotExpired, getConfigVersion, getTimeSlot } = require('../utils/config-loader');
const errorCodes = require('../../config/error-codes.json');

const router = express.Router();

const checkInSchema = Joi.object({
  certificate_number: Joi.string(),
  certificate_no: Joi.string(),
  zone_id: Joi.string().required(),
  time_slot_id: Joi.string(),
  gate_no: Joi.string()
}).xor('certificate_number', 'certificate_no').messages({
  'object.xor': '必须提供 certificate_number 或 certificate_no 其中一个'
});

const checkOutSchema = Joi.object({
  certificate_number: Joi.string(),
  certificate_no: Joi.string(),
  zone_id: Joi.string().required(),
  gate_no: Joi.string()
}).xor('certificate_number', 'certificate_no').messages({
  'object.xor': '必须提供 certificate_number 或 certificate_no 其中一个'
});

async function recordAccess(cert, operationType, zoneId, gateNo, operator, result, rejectReason, errorKey, configVersion = 0) {
  const stmt = prepare(`
    INSERT INTO access_records (
      certificate_id, certificate_no, operation_type, zone_id, gate_no,
      operator_id, result, reject_reason, error_code, config_version
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  await stmt.run(
    cert.id,
    cert.certificate_no,
    operationType,
    zoneId,
    gateNo,
    operator?.id || null,
    result,
    rejectReason,
    errorKey ? errorCodes[errorKey]?.code : null,
    configVersion
  );
}

router.post('/entry', authenticate, requireRoles('security'), async (req, res) => {
  try {
    const { error: valError, value } = checkInSchema.validate(req.body);
    if (valError) {
      return sendError(res, 'PARAM_MISSING', valError.details[0].message);
    }

    const configVersion = await getConfigVersion('venues');

    const certNo = value.certificate_number || value.certificate_no;
    const cert = await get('SELECT * FROM certificates WHERE certificate_no = ?', [certNo]);

    if (!cert) {
      const fakeCert = { id: 0, certificate_no: certNo };
      await recordAccess(fakeCert, 'entry', value.zone_id, value.gate_no, req.user, 'failed', '证件不存在', 'CERT_NOT_FOUND', configVersion);
      return sendError(res, 'CERT_NOT_FOUND');
    }

    let errorKey = null;
    let rejectReason = null;

    if (cert.status === 'frozen') {
      errorKey = 'CERT_FROZEN';
      rejectReason = '证件已冻结';
    } else if (cert.status === 'lost') {
      errorKey = 'CERT_LOST';
      rejectReason = '证件已挂失';
    } else if (cert.status === 'expired') {
      errorKey = 'CERT_EXPIRED';
      rejectReason = '证件已过期';
    } else if (cert.status !== 'active') {
      errorKey = 'CERT_STATUS_INVALID';
      rejectReason = `证件状态: ${cert.status}`;
    }

    if (errorKey) {
      await recordAccess(cert, 'entry', value.zone_id, value.gate_no, req.user, 'failed', rejectReason, errorKey, configVersion);
      return sendError(res, errorKey);
    }

    if (cert.is_checked_in === 1) {
      await recordAccess(cert, 'entry', value.zone_id, value.gate_no, req.user, 'failed', '证件已入场', 'CERT_ALREADY_CHECKED_IN', configVersion);
      return sendError(res, 'CERT_ALREADY_CHECKED_IN');
    }

    if (!(await isZoneAllowed(value.zone_id, cert.role, cert.exhibitor_id))) {
      await recordAccess(cert, 'entry', value.zone_id, value.gate_no, req.user, 'failed',
        `角色${cert.role}无权进入${value.zone_id}`, 'ZONE_ACCESS_DENIED', configVersion);
      return sendError(res, 'ZONE_ACCESS_DENIED', { role: cert.role, zone: value.zone_id });
    }

    const today = new Date().toISOString().slice(0, 10);
    if (today < cert.valid_from || today > cert.valid_to) {
      await recordAccess(cert, 'entry', value.zone_id, value.gate_no, req.user, 'failed',
        `证件不在有效期内: ${cert.valid_from} ~ ${cert.valid_to}`, 'CERT_EXPIRED', configVersion);
      return sendError(res, 'CERT_EXPIRED', { valid_from: cert.valid_from, valid_to: cert.valid_to, today });
    }

    const certSlots = JSON.parse(cert.time_slot_ids);
    const slotToCheck = value.time_slot_id || certSlots[0];

    const slotInfo = await getTimeSlot(slotToCheck);
    if (!slotInfo) {
      await recordAccess(cert, 'entry', value.zone_id, value.gate_no, req.user, 'failed',
        `时段${slotToCheck}不存在或已从规则中移除`, 'TIME_SLOT_INVALID', configVersion);
      return sendError(res, 'TIME_SLOT_INVALID', { slot_id: slotToCheck, reason: '时段不存在或已从规则中移除' });
    }

    if (!certSlots.includes(slotToCheck)) {
      await recordAccess(cert, 'entry', value.zone_id, value.gate_no, req.user, 'failed',
        `时段${slotToCheck}不在证件授权范围内`, 'TIME_SLOT_INVALID', configVersion);
      return sendError(res, 'TIME_SLOT_INVALID', { allowed_slots: certSlots, requested: slotToCheck });
    }

    if (await isTimeSlotExpired(slotToCheck)) {
      await recordAccess(cert, 'entry', value.zone_id, value.gate_no, req.user, 'failed',
        `时段${slotToCheck}已过期（时段日期: ${slotInfo.date}）`, 'TIME_SLOT_EXPIRED', configVersion);
      return sendError(res, 'TIME_SLOT_EXPIRED', { 
        slot_id: slotToCheck, 
        slot_date: slotInfo.date,
        slot_time: `${slotInfo.startTime}-${slotInfo.endTime}`,
        config_version: configVersion
      });
    }

    await prepare(`
      UPDATE certificates
      SET is_checked_in = 1, last_check_in = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(cert.id);

    await recordAccess(cert, 'entry', value.zone_id, value.gate_no, req.user, 'success', null, null, configVersion);

    const updatedCert = await get('SELECT * FROM certificates WHERE id = ?', [cert.id]);

    await logAudit(
      req.user,
      'entry',
      'certificate',
      cert.id,
      { is_checked_in: 0 },
      { is_checked_in: 1, zone: value.zone_id, time_slot: slotToCheck },
      `入场: ${cert.name} (${cert.certificate_no})`,
      req,
      configVersion
    );

    sendSuccess(res, {
      certificate_no: cert.certificate_no,
      name: cert.name,
      role: cert.role,
      zone: value.zone_id,
      gate: value.gate_no,
      check_in_time: updatedCert.last_check_in,
      time_slot: {
        id: slotToCheck,
        date: slotInfo.date,
        time: `${slotInfo.startTime}-${slotInfo.endTime}`
      },
      config_version: configVersion
    }, '入场成功');
  } catch (err) {
    console.error('Check-in error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.post('/exit', authenticate, requireRoles('security'), async (req, res) => {
  try {
    const { error: valError, value } = checkOutSchema.validate(req.body);
    if (valError) {
      return sendError(res, 'PARAM_MISSING', valError.details[0].message);
    }

    const configVersion = await getConfigVersion('venues');

    const certNo = value.certificate_number || value.certificate_no;
    const cert = await get('SELECT * FROM certificates WHERE certificate_no = ?', [certNo]);

    if (!cert) {
      const fakeCert = { id: 0, certificate_no: certNo };
      await recordAccess(fakeCert, 'exit', value.zone_id, value.gate_no, req.user, 'failed', '证件不存在', 'CERT_NOT_FOUND', configVersion);
      return sendError(res, 'CERT_NOT_FOUND');
    }

    if (cert.is_checked_in !== 1) {
      await recordAccess(cert, 'exit', value.zone_id, value.gate_no, req.user, 'failed',
        '证件未入场', 'CERT_NOT_CHECKED_IN', configVersion);
      return sendError(res, 'CERT_NOT_CHECKED_IN');
    }

    await prepare(`
      UPDATE certificates
      SET is_checked_in = 0, last_check_out = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(cert.id);

    await recordAccess(cert, 'exit', value.zone_id, value.gate_no, req.user, 'success', null, null, configVersion);

    const updatedCert = await get('SELECT * FROM certificates WHERE id = ?', [cert.id]);

    await logAudit(
      req.user,
      'exit',
      'certificate',
      cert.id,
      { is_checked_in: 1 },
      { is_checked_in: 0, zone: value.zone_id },
      `离场: ${cert.name} (${cert.certificate_no})`,
      req,
      configVersion
    );

    sendSuccess(res, {
      certificate_no: cert.certificate_no,
      name: cert.name,
      zone: value.zone_id,
      gate: value.gate_no,
      check_out_time: updatedCert.last_check_out
    }, '离场成功');
  } catch (err) {
    console.error('Check-out error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.get('/records', authenticate, async (req, res) => {
  try {
    const { certificate_no, result, start_time, end_time, page = 1, pageSize = 50 } = req.query;
    const offset = (page - 1) * pageSize;

    let whereClause = '';
    const params = [];

    if (certificate_no) {
      whereClause = 'WHERE ar.certificate_no = ?';
      params.push(certificate_no);
    }
    if (result) {
      whereClause += whereClause ? ' AND ar.result = ?' : 'WHERE ar.result = ?';
      params.push(result);
    }
    if (start_time) {
      whereClause += whereClause ? ' AND ar.timestamp >= ?' : 'WHERE ar.timestamp >= ?';
      params.push(start_time);
    }
    if (end_time) {
      whereClause += whereClause ? ' AND ar.timestamp <= ?' : 'WHERE ar.timestamp <= ?';
      params.push(end_time);
    }

    const count = (await get(`SELECT COUNT(*) as c FROM access_records ar ${whereClause}`, params)).c;
    const list = await all(`
      SELECT ar.*, c.name, c.role
      FROM access_records ar
      LEFT JOIN certificates c ON c.id = ar.certificate_id
      ${whereClause}
      ORDER BY ar.timestamp DESC
      LIMIT ? OFFSET ?
    `, [...params, Number(pageSize), offset]);

    sendSuccess(res, {
      list,
      total: count,
      page: Number(page),
      pageSize: Number(pageSize)
    });
  } catch (err) {
    console.error('Get records error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

module.exports = router;
