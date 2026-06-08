const express = require('express');
const Joi = require('joi');
const { get, all, prepare } = require('../db');
const { sendSuccess, sendError } = require('../utils/response');
const { authenticate, requireRoles } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');

const router = express.Router();

const remarkSchema = Joi.object({
  id_card: Joi.string(),
  certificate_no: Joi.string(),
  content: Joi.string().min(1).max(500).required()
});

router.get('/', authenticate, async (req, res) => {
  try {
    const { id_card, certificate_no, page = 1, pageSize = 50 } = req.query;

    let where = 'WHERE 1=1';
    const params = [];

    if (id_card) {
      where += ' AND id_card = ?';
      params.push(id_card);
    }
    if (certificate_no) {
      where += ' AND certificate_no = ?';
      params.push(certificate_no);
    }

    const offset = (page - 1) * pageSize;

    const remarks = await all(`
      SELECT r.*, u.username as operator_username
      FROM remarks r
      LEFT JOIN users u ON u.id = r.operator_id
      ${where}
      ORDER BY r.created_at DESC
      LIMIT ? OFFSET ?
    `, [...params, Number(pageSize), offset]);

    const { total } = await get(`
      SELECT COUNT(*) as total FROM remarks ${where}
    `, params);

    sendSuccess(res, {
      list: remarks,
      total,
      page: Number(page),
      pageSize: Number(pageSize)
    });
  } catch (err) {
    sendError(res, 'SYSTEM_ERROR', err.message);
  }
});

router.post('/', authenticate, requireRoles('organizer', 'security', 'cardmaker'), async (req, res) => {
  try {
    const { error, value } = remarkSchema.validate(req.body);
    if (error) {
      return sendError(res, 'PARAM_MISSING', error.details[0].message);
    }

    const { id_card, certificate_no, content } = value;

    if (!id_card && !certificate_no) {
      return sendError(res, 'PARAM_MISSING', '必须提供 id_card 或 certificate_no 至少一个');
    }

    let certId = null;
    let actualCertNo = certificate_no || '';
    let actualIdCard = id_card || '';

    if (certificate_no) {
      const cert = await get('SELECT id, certificate_no, id_card FROM certificates WHERE certificate_no = ?', [certificate_no]);
      if (cert) {
        certId = cert.id;
        actualCertNo = cert.certificate_no;
        actualIdCard = cert.id_card;
      }
    }

    if (!certId && id_card) {
      const cert = await get('SELECT id, certificate_no, id_card FROM certificates WHERE id_card = ? ORDER BY id DESC LIMIT 1', [id_card]);
      if (cert) {
        certId = cert.id;
        actualCertNo = cert.certificate_no;
        actualIdCard = cert.id_card;
      }
    }

    if (!actualIdCard) {
      return sendError(res, 'PARAM_INVALID', '无法通过证件号或身份证找到对应证件');
    }

    const duplicate = await get(`
      SELECT id FROM remarks 
      WHERE id_card = ? AND content = ? AND DATE(created_at) = DATE('now')
    `, [actualIdCard, content]);

    if (duplicate) {
      return sendError(res, 'REMARK_DUPLICATE', '同一证件今日已存在相同备注');
    }

    const stmt = prepare(`
      INSERT INTO remarks (
        certificate_id, certificate_no, id_card, content,
        operator_id, operator_name, source
      ) VALUES (?, ?, ?, ?, ?, ?, 'api')
    `);

    const result = await stmt.run(
      certId, actualCertNo, actualIdCard, content,
      req.user.id, req.user.name
    );
    stmt.finalize();

    await logAudit(req.user, 'create_remark', 'remark', result.lastID, null,
      JSON.stringify({ id_card: actualIdCard, content }),
      `添加备注: ${actualIdCard}`);

    sendSuccess(res, {
      id: result.lastID,
      id_card: actualIdCard,
      certificate_no: actualCertNo,
      content,
      created_at: new Date().toISOString()
    }, '备注添加成功');
  } catch (err) {
    sendError(res, 'SYSTEM_ERROR', err.message);
  }
});

router.post('/import', authenticate, requireRoles('organizer'), async (req, res) => {
  try {
    const { remarks } = req.body;

    if (!Array.isArray(remarks) || remarks.length === 0) {
      return sendError(res, 'PARAM_MISSING', 'remarks 必须是非空数组');
    }

    let success = 0;
    let skipped = 0;
    let errors = 0;
    const results = [];

    const stmt = prepare(`
      INSERT INTO remarks (
        certificate_id, certificate_no, id_card, content,
        operator_id, operator_name, source
      ) VALUES (?, ?, ?, ?, ?, ?, 'api')
    `);

    for (const item of remarks) {
      const { id_card, certificate_no, content, operator_name } = item;

      if (!id_card || !content) {
        results.push({ status: 'skipped', id_card, reason: '缺少必填字段' });
        skipped++;
        continue;
      }

      let certId = null;
      let actualCertNo = certificate_no || '';
      let actualIdCard = id_card;

      if (certificate_no) {
        const cert = await get('SELECT id, certificate_no FROM certificates WHERE certificate_no = ?', [certificate_no]);
        if (cert) {
          certId = cert.id;
          actualCertNo = cert.certificate_no;
        }
      }

      if (!certId) {
        const cert = await get('SELECT id, certificate_no FROM certificates WHERE id_card = ? ORDER BY id DESC LIMIT 1', [id_card]);
        if (cert) {
          certId = cert.id;
          actualCertNo = cert.certificate_no;
        }
      }

      const duplicate = await get(`
        SELECT id FROM remarks 
        WHERE id_card = ? AND content = ? AND DATE(created_at) = DATE('now')
      `, [actualIdCard, content]);

      if (duplicate) {
        results.push({ status: 'skipped', id_card, reason: '同一证件今日已存在相同备注' });
        skipped++;
        continue;
      }

      try {
        const result = await stmt.run(
          certId, actualCertNo, actualIdCard, content,
          req.user.id, operator_name || req.user.name
        );
        results.push({ status: 'success', id_card, remark_id: result.lastID });
        success++;
      } catch (e) {
        results.push({ status: 'error', id_card, reason: e.message });
        errors++;
      }
    }

    stmt.finalize();

    await logAudit(req.user, 'import_remarks', 'remark', null, null,
      JSON.stringify({ count: remarks.length }),
      JSON.stringify({ success, skipped, errors }),
      `批量导入备注: ${success} 成功, ${skipped} 跳过, ${errors} 失败`);

    sendSuccess(res, {
      success,
      skipped,
      errors,
      results
    }, `导入完成: ${success} 成功, ${skipped} 跳过, ${errors} 失败`);
  } catch (err) {
    sendError(res, 'SYSTEM_ERROR', err.message);
  }
});

module.exports = router;
