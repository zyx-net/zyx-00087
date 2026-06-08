const express = require('express');
const Joi = require('joi');
const { get, prepare } = require('../db');
const { sendSuccess, sendError } = require('../utils/response');
const { authenticate, requireRoles } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const { getConfigVersion } = require('../utils/config-loader');

const router = express.Router();

const approvalSchema = Joi.object({
  status: Joi.string().valid('approved', 'rejected').required(),
  comment: Joi.string().max(500)
});

router.put('/:id', authenticate, requireRoles('organizer', 'exhibitor'), async (req, res) => {
  try {
    const { error, value } = approvalSchema.validate(req.body);
    if (error) {
      return sendError(res, 'PARAM_MISSING', error.details[0].message);
    }

    const configVersion = await getConfigVersion('venues');
    const zonesConfigVersion = await getConfigVersion('zones');

    const applicationId = parseInt(req.params.id);
    if (isNaN(applicationId)) {
      return sendError(res, 'PARAM_INVALID', '无效的申请ID');
    }

    const application = await get('SELECT * FROM applications WHERE id = ?', [applicationId]);
    if (!application) {
      return sendError(res, 'APPLICATION_NOT_FOUND');
    }

    if (application.status !== 'pending') {
      return sendError(res, 'APPLICATION_STATUS_INVALID', { current_status: application.status });
    }

    if (req.user.role === 'exhibitor') {
      if (!application.exhibitor_id || application.exhibitor_id !== req.user.exhibitor_id) {
        return sendError(res, 'AUTH_EXHIBITOR_UNAUTHORIZED', {
          application_exhibitor: application.exhibitor_id,
          user_exhibitor: req.user.exhibitor_id
        });
      }
    }

    const beforeState = { ...application };

    const updateStmt = prepare(`
      UPDATE applications
      SET status = ?, approver_id = ?, approval_comment = ?, approved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `);

    await updateStmt.run(
      value.status,
      req.user.id,
      value.comment || (value.status === 'approved' ? '审批通过' : '审批拒绝'),
      applicationId
    );

    const updatedApp = await get('SELECT * FROM applications WHERE id = ?', [applicationId]);

    await logAudit(
      req.user,
      value.status === 'approved' ? 'approve_application' : 'reject_application',
      'application',
      applicationId,
      beforeState,
      updatedApp,
      `申请${value.status === 'approved' ? '通过' : '拒绝'}: ${application.name} (规则版本: v${configVersion})`,
      req,
      configVersion
    );

    sendSuccess(res, {
      id: updatedApp.id,
      status: updatedApp.status,
      message: value.status === 'approved' ? '审批通过，待制证' : '已拒绝申请'
    }, `审批${value.status === 'approved' ? '通过' : '拒绝'}`);
  } catch (err) {
    console.error('Approval error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

module.exports = router;
