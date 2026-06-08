const express = require('express');
const Joi = require('joi');
const { get, all, prepare } = require('../db');
const { sendSuccess, sendError } = require('../utils/response');
const { authenticate, requireRoles } = require('../middleware/auth');
const { logAudit, logCertificateStatusChange } = require('../utils/audit');
const { getVenues, getConfigVersion } = require('../utils/config-loader');

const router = express.Router();

function generateCertNo() {
  const date = new Date();
  const dateStr = date.toISOString().slice(0, 10).replace(/-/g, '');
  const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
  return `EXPO-${dateStr}-${random}`;
}

router.post('/make', authenticate, requireRoles('cardmaker'), async (req, res) => {
  try {
    const { application_id } = req.body;
    if (!application_id) {
      return sendError(res, 'PARAM_MISSING', '缺少 application_id');
    }

    const application = await get('SELECT * FROM applications WHERE id = ?', [application_id]);
    if (!application) {
      return sendError(res, 'APPLICATION_NOT_FOUND');
    }

    if (application.status !== 'approved') {
      return sendError(res, 'APPLICATION_STATUS_INVALID', { current_status: application.status, required: 'approved' });
    }

    const existingCert = await get('SELECT * FROM certificates WHERE application_id = ?', [application_id]);
    if (existingCert) {
      return sendError(res, 'CERT_STATUS_INVALID', '该申请已制证');
    }

    const idCardExisting = await get(`
      SELECT * FROM certificates WHERE id_card = ? AND status IN ('active', 'frozen', 'lost')
    `, [application.id_card]);
    if (idCardExisting) {
      return sendError(res, 'ID_CARD_DUPLICATE', { certificate_no: idCardExisting.certificate_no });
    }

    const venues = await getVenues();
    const configVersion = await getConfigVersion('venues');
    const timeSlots = JSON.parse(application.time_slot_ids);
    
    const invalidSlots = timeSlots.filter(id => !venues.timeSlots.find(s => s.id === id));
    if (invalidSlots.length > 0) {
      return sendError(res, 'TIME_SLOT_INVALID', { 
        message: `时段不存在或已过期: ${invalidSlots.join(', ')}`,
        invalid_slots: invalidSlots 
      });
    }
    
    const slotDates = timeSlots.map(id => venues.timeSlots.find(s => s.id === id).date);
    const validFrom = slotDates.sort()[0];
    const validTo = slotDates.sort().reverse()[0];

    const certRole = application.applicant_type === 'exhibitor_staff' ? 'exhibitor' : 'visitor';

    const certNo = generateCertNo();

    const stmt = prepare(`
      INSERT INTO certificates (
        certificate_no, application_id, name, id_card, phone, role,
        company, exhibitor_id, time_slot_ids, zone_ids, status,
        made_by, made_at, valid_from, valid_to, config_version
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, CURRENT_TIMESTAMP, ?, ?, ?)
    `);

    const result = await stmt.run(
      certNo,
      application.id,
      application.name,
      application.id_card,
      application.phone,
      certRole,
      application.company,
      application.exhibitor_id,
      application.time_slot_ids,
      application.zone_ids,
      req.user.id,
      validFrom,
      validTo,
      configVersion
    );

    const certificate = await get('SELECT * FROM certificates WHERE id = ?', [result.lastID]);

    await logAudit(
      req.user,
      'make_certificate',
      'certificate',
      result.lastID,
      null,
      certificate,
      `制证完成: ${application.name} (${certNo}) (规则版本: v${configVersion})`,
      req,
      configVersion
    );

    await logCertificateStatusChange(
      result.lastID,
      null,
      'active',
      req.user.id,
      '制证完成，首次激活'
    );

    sendSuccess(res, {
      id: certificate.id,
      certificate_no: certificate.certificate_no,
      status: certificate.status,
      name: certificate.name,
      valid_from: certificate.valid_from,
      valid_to: certificate.valid_to,
      config_version: configVersion
    }, '制证完成');
  } catch (err) {
    console.error('Make certificate error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.get('/', authenticate, async (req, res) => {
  try {
    const { status, id_card, page = 1, pageSize = 20 } = req.query;
    const offset = (page - 1) * pageSize;

    let whereClause = '';
    const params = [];

    if (status) {
      whereClause = 'WHERE status = ?';
      params.push(status);
    }
    if (id_card) {
      whereClause += whereClause ? ' AND id_card = ?' : 'WHERE id_card = ?';
      params.push(id_card);
    }

    const count = (await get(`SELECT COUNT(*) as c FROM certificates ${whereClause}`, params)).c;
    const list = await all(`SELECT * FROM certificates ${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`, [...params, Number(pageSize), offset]);

    sendSuccess(res, {
      list: list.map(c => ({
        ...c,
        time_slot_ids: JSON.parse(c.time_slot_ids),
        zone_ids: JSON.parse(c.zone_ids)
      })),
      total: count,
      page: Number(page),
      pageSize: Number(pageSize)
    });
  } catch (err) {
    console.error('Get certificates error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.get('/:id', authenticate, async (req, res) => {
  try {
    const cert = await get('SELECT * FROM certificates WHERE id = ? OR certificate_no = ?', [req.params.id, req.params.id]);
    if (!cert) {
      return sendError(res, 'CERT_NOT_FOUND');
    }

    const history = await all(`
      SELECT h.*, u.name as operator_name
      FROM certificate_status_history h
      LEFT JOIN users u ON u.id = h.operator_id
      WHERE h.certificate_id = ?
      ORDER BY h.created_at DESC
    `, [cert.id]);

    sendSuccess(res, {
      ...cert,
      time_slot_ids: JSON.parse(cert.time_slot_ids),
      zone_ids: JSON.parse(cert.zone_ids),
      status_history: history
    });
  } catch (err) {
    console.error('Get certificate error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.put('/:id/lost', authenticate, requireRoles('organizer'), async (req, res) => {
  try {
    const cert = await get('SELECT * FROM certificates WHERE id = ? OR certificate_no = ?', [req.params.id, req.params.id]);
    if (!cert) {
      return sendError(res, 'CERT_NOT_FOUND');
    }
    if (cert.status !== 'active') {
      return sendError(res, 'CERT_STATUS_INVALID', { current_status: cert.status });
    }

    const oldStatus = cert.status;
    await prepare('UPDATE certificates SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run('lost', cert.id);

    await logAudit(
      req.user,
      'report_lost',
      'certificate',
      cert.id,
      { status: oldStatus },
      { status: 'lost' },
      `证件挂失: ${cert.certificate_no}`,
      req
    );
    await logCertificateStatusChange(cert.id, oldStatus, 'lost', req.user.id, req.body.reason || '用户申请挂失');

    const updated = await get('SELECT * FROM certificates WHERE id = ?', [cert.id]);
    sendSuccess(res, { certificate_no: updated.certificate_no, status: updated.status }, '证件已挂失');
  } catch (err) {
    console.error('Report lost error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.put('/:id/freeze', authenticate, requireRoles('organizer', 'security'), async (req, res) => {
  try {
    const cert = await get('SELECT * FROM certificates WHERE id = ? OR certificate_no = ?', [req.params.id, req.params.id]);
    if (!cert) {
      return sendError(res, 'CERT_NOT_FOUND');
    }
    if (cert.status === 'frozen') {
      return sendError(res, 'CERT_STATUS_INVALID', { message: '证件已处于冻结状态' });
    }
    if (cert.status === 'expired' || cert.status === 'cancelled') {
      return sendError(res, 'CERT_STATUS_INVALID', { current_status: cert.status });
    }

    const oldStatus = cert.status;
    await prepare('UPDATE certificates SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run('frozen', cert.id);

    await logAudit(
      req.user,
      'freeze_certificate',
      'certificate',
      cert.id,
      { status: oldStatus },
      { status: 'frozen' },
      `证件冻结: ${cert.certificate_no}, 原因: ${req.body.reason || '未说明'}`,
      req
    );
    await logCertificateStatusChange(cert.id, oldStatus, 'frozen', req.user.id, req.body.reason || '系统冻结');

    const updated = await get('SELECT * FROM certificates WHERE id = ?', [cert.id]);
    sendSuccess(res, { certificate_no: updated.certificate_no, status: updated.status }, '证件已冻结');
  } catch (err) {
    console.error('Freeze error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.put('/:id/restore', authenticate, requireRoles('organizer'), async (req, res) => {
  try {
    const cert = await get('SELECT * FROM certificates WHERE id = ? OR certificate_no = ?', [req.params.id, req.params.id]);
    if (!cert) {
      return sendError(res, 'CERT_NOT_FOUND');
    }
    if (cert.status !== 'lost' && cert.status !== 'frozen') {
      return sendError(res, 'CERT_STATUS_INVALID', { current_status: cert.status, required: 'lost/frozen' });
    }

    const oldStatus = cert.status;
    await prepare('UPDATE certificates SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run('active', cert.id);

    await logAudit(
      req.user,
      'reactivate_certificate',
      'certificate',
      cert.id,
      { status: oldStatus },
      { status: 'active' },
      `证件恢复: ${cert.certificate_no} (从${oldStatus}恢复)`,
      req
    );
    await logCertificateStatusChange(cert.id, oldStatus, 'active', req.user.id, req.body.reason || '挂失找回/解冻');

    const updated = await get('SELECT * FROM certificates WHERE id = ?', [cert.id]);
    const history = await all('SELECT * FROM certificate_status_history WHERE certificate_id = ? ORDER BY created_at DESC', [cert.id]);

    sendSuccess(res, {
      certificate_no: updated.certificate_no,
      status: updated.status,
      previous_status: oldStatus,
      status_history: history
    }, '证件已恢复有效，历史记录已保留');
  } catch (err) {
    console.error('Restore error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.get('/:id/history', authenticate, async (req, res) => {
  try {
    const cert = await get('SELECT * FROM certificates WHERE id = ? OR certificate_no = ?', [req.params.id, req.params.id]);
    if (!cert) {
      return sendError(res, 'CERT_NOT_FOUND');
    }

    const history = await all(`
      SELECT h.*, u.name as operator_name
      FROM certificate_status_history h
      LEFT JOIN users u ON u.id = h.operator_id
      WHERE h.certificate_id = ?
      ORDER BY h.created_at DESC
    `, [cert.id]);

    sendSuccess(res, {
      certificate_id: cert.id,
      certificate_no: cert.certificate_no,
      name: cert.name,
      current_status: cert.status,
      status_history: history
    });
  } catch (err) {
    console.error('Get history error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

module.exports = router;
