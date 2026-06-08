const express = require('express');
const { all, prepare } = require('../db');
const { sendSuccess, sendError } = require('../utils/response');
const { authenticate, requireRoles } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const {
  getVenues, getZones, reloadConfig, getConfigVersion
} = require('../utils/config-loader');

const router = express.Router();

router.get('/venues', async (req, res) => {
  try {
    const venues = await getVenues();
    const version = await getConfigVersion('venues');
    sendSuccess(res, { ...venues, current_version: version });
  } catch (err) {
    console.error('Get venues error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.get('/zones', async (req, res) => {
  try {
    const zones = await getZones();
    const version = await getConfigVersion('zones');
    sendSuccess(res, { ...zones, current_version: version });
  } catch (err) {
    console.error('Get zones error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.post('/reload', authenticate, requireRoles('organizer'), async (req, res) => {
  try {
    const { config_type } = req.body;
    if (!config_type || !['venues', 'zones'].includes(config_type)) {
      return sendError(res, 'PARAM_INVALID', 'config_type 必须是 venues 或 zones');
    }

    const oldVersion = await getConfigVersion(config_type);
    const newConfig = await reloadConfig(config_type);
    const newVersion = await getConfigVersion(config_type);

    await logAudit(
      req.user,
      'reload_config',
      'config',
      null,
      { config_type, version: oldVersion },
      { config_type, version: newVersion },
      `重新加载配置: ${config_type}, 版本 v${oldVersion} -> v${newVersion}`,
      req
    );

    sendSuccess(res, {
      config_type,
      old_version: oldVersion,
      new_version: newVersion,
      config: newConfig
    }, `配置 ${config_type} 已重新加载`);
  } catch (err) {
    console.error('Reload config error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.get('/versions', authenticate, requireRoles('organizer'), async (req, res) => {
  try {
    const versions = await all(`
      SELECT * FROM config_versions
      ORDER BY config_type, version DESC
    `);

    const grouped = versions.reduce((acc, v) => {
      if (!acc[v.config_type]) {
        acc[v.config_type] = [];
      }
      acc[v.config_type].push({
        version: v.version,
        loaded_at: v.loaded_at,
        loaded_by: v.loaded_by
      });
      return acc;
    }, {});

    sendSuccess(res, grouped);
  } catch (err) {
    console.error('Get versions error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

module.exports = router;
