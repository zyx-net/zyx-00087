const { prepare } = require('../db');

async function logAudit(operator, operationType, targetType, targetId, beforeState, afterState, comment, req, configVersion = 0) {
  const stmt = prepare(`
    INSERT INTO audit_logs (
      operator_id, operator_name, operator_role,
      operation_type, target_type, target_id,
      before_state, after_state, comment,
      ip_address, user_agent, config_version
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const ip = req?.ip || req?.connection?.remoteAddress || 'unknown';
  const ua = req?.headers?.['user-agent'] || 'unknown';

  await stmt.run(
    operator?.id || null,
    operator?.name || 'system',
    operator?.role || 'system',
    operationType,
    targetType,
    targetId,
    typeof beforeState === 'string' ? beforeState : JSON.stringify(beforeState || null),
    typeof afterState === 'string' ? afterState : JSON.stringify(afterState || null),
    comment,
    ip,
    ua,
    configVersion
  );
}

async function logCertificateStatusChange(certificateId, oldStatus, newStatus, operatorId, reason) {
  const stmt = prepare(`
    INSERT INTO certificate_status_history (
      certificate_id, old_status, new_status, operator_id, reason
    ) VALUES (?, ?, ?, ?, ?)
  `);
  await stmt.run(certificateId, oldStatus, newStatus, operatorId, reason);
}

module.exports = {
  logAudit,
  logCertificateStatusChange
};
