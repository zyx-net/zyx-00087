const express = require('express');
const Joi = require('joi');
const jwt = require('jsonwebtoken');
const { get, all, prepare } = require('../db');
const { sendSuccess, sendError } = require('../utils/response');
const { authenticate, requireRoles } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const { getVenues, getZones } = require('../utils/config-loader');
const appConfig = require('../../config/app.json');

const router = express.Router();

const idCardRegex = /^[1-9]\d{5}(18|19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{3}[\dXx]$/;
const phoneRegex = /^1[3-9]\d{9}$/;

const applicationSchema = Joi.object({
  applicant_type: Joi.string().valid('visitor', 'exhibitor_staff').required(),
  name: Joi.string().min(2).max(50).required(),
  id_card: Joi.string().pattern(idCardRegex).required().messages({
    'string.pattern.base': '身份证号格式不正确'
  }),
  phone: Joi.string().pattern(phoneRegex).required().messages({
    'string.pattern.base': '手机号格式不正确'
  }),
  company: Joi.string().max(100),
  exhibitor_id: Joi.string().max(50),
  time_slot_ids: Joi.array().items(Joi.string()).min(1).required(),
  zone_ids: Joi.array().items(Joi.string()).min(1).required()
});

router.post('/', async (req, res) => {
  try {
    const { error, value } = applicationSchema.validate(req.body);
    if (error) {
      return sendError(res, 'PARAM_MISSING', error.details[0].message);
    }

    if (value.applicant_type === 'exhibitor_staff' && !value.exhibitor_id) {
      return sendError(res, 'PARAM_MISSING', '展商人员申请必须提供 exhibitor_id');
    }

    const existing = await get(`
      SELECT a.* FROM applications a
      WHERE a.id_card = ? AND a.status != 'rejected'
    `, [value.id_card]);

    if (existing) {
      return sendError(res, 'ID_CARD_DUPLICATE', { id_card: value.id_card });
    }

    const venues = await getVenues();
    const zones = await getZones();

    const invalidSlots = value.time_slot_ids.filter(id => !venues.timeSlots.find(s => s.id === id));
    if (invalidSlots.length > 0) {
      return sendError(res, 'PARAM_INVALID', { invalid_time_slots: invalidSlots });
    }

    const invalidZones = value.zone_ids.filter(id => !zones.zones.find(z => z.id === id));
    if (invalidZones.length > 0) {
      return sendError(res, 'PARAM_INVALID', { invalid_zones: invalidZones });
    }

    let applicantUserId = null;
    if (req.headers.authorization) {
      try {
        const token = req.headers.authorization.slice(7);
        const decoded = jwt.verify(token, appConfig.jwtSecret);
        applicantUserId = decoded.userId;
      } catch (e) {}
    }

    const stmt = prepare(`
      INSERT INTO applications (
        applicant_type, name, id_card, phone, company, exhibitor_id,
        time_slot_ids, zone_ids, applicant_user_id, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
    `);

    const result = await stmt.run(
      value.applicant_type,
      value.name,
      value.id_card,
      value.phone,
      value.company,
      value.exhibitor_id,
      JSON.stringify(value.time_slot_ids),
      JSON.stringify(value.zone_ids),
      applicantUserId
    );

    const application = await get('SELECT * FROM applications WHERE id = ?', [result.lastID]);

    await logAudit(
      applicantUserId ? { id: applicantUserId } : null,
      'create_application', 'application', result.lastID,
      null, application,
      `提交证件申请: ${value.name}`,
      req
    );

    sendSuccess(res, {
      id: application.id,
      status: application.status,
      message: '申请已提交，等待审批'
    }, '申请提交成功');
  } catch (err) {
    console.error('Create application error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.get('/', authenticate, async (req, res) => {
  try {
    const { status, page = 1, pageSize = 20 } = req.query;
    const offset = (page - 1) * pageSize;

    let whereClause = '';
    const params = [];

    if (req.user.role === 'exhibitor') {
      whereClause = 'WHERE exhibitor_id = ?';
      params.push(req.user.exhibitor_id);
    }

    if (status) {
      whereClause += whereClause ? ' AND status = ?' : 'WHERE status = ?';
      params.push(status);
    }

    const count = (await get(`SELECT COUNT(*) as c FROM applications ${whereClause}`, params)).c;
    const list = await all(`SELECT * FROM applications ${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`, [...params, Number(pageSize), offset]);

    sendSuccess(res, {
      list: list.map(a => ({
        ...a,
        time_slot_ids: JSON.parse(a.time_slot_ids),
        zone_ids: JSON.parse(a.zone_ids)
      })),
      total: count,
      page: Number(page),
      pageSize: Number(pageSize)
    });
  } catch (err) {
    console.error('Get applications error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.get('/:id', authenticate, async (req, res) => {
  try {
    const app = await get('SELECT * FROM applications WHERE id = ?', [req.params.id]);
    if (!app) {
      return sendError(res, 'APPLICATION_NOT_FOUND');
    }

    if (req.user.role === 'exhibitor' && app.exhibitor_id !== req.user.exhibitor_id) {
      return sendError(res, 'AUTH_PERMISSION_DENIED', '只能查看本公司申请');
    }

    sendSuccess(res, {
      ...app,
      time_slot_ids: JSON.parse(app.time_slot_ids),
      zone_ids: JSON.parse(app.zone_ids)
    });
  } catch (err) {
    console.error('Get application error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

module.exports = router;
