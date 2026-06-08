const fs = require('fs');
const path = require('path');
const { get, prepare } = require('../db');

let configCache = {
  venues: null,
  zones: null
};

async function loadConfig(configType) {
  const filePath = path.join(__dirname, `../../config/${configType}.json`);
  const content = fs.readFileSync(filePath, 'utf-8');
  const config = JSON.parse(content);

  const existing = await get('SELECT MAX(version) as max_ver FROM config_versions WHERE config_type = ?', [configType]);
  const currentVersion = existing?.max_ver || 0;

  if (config.version > currentVersion) {
    const stmt = prepare(`
      INSERT INTO config_versions (config_type, version, content, loaded_at)
      VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    `);
    await stmt.run(configType, config.version, content);
  }

  configCache[configType] = config;
  return config;
}

async function getVenues() {
  if (!configCache.venues) {
    configCache.venues = await loadConfig('venues');
  }
  return configCache.venues;
}

async function getZones() {
  if (!configCache.zones) {
    configCache.zones = await loadConfig('zones');
  }
  return configCache.zones;
}

async function reloadConfig(configType) {
  configCache[configType] = null;
  return await loadConfig(configType);
}

async function getConfigVersion(configType) {
  const row = await get('SELECT MAX(version) as version FROM config_versions WHERE config_type = ?', [configType]);
  return row?.version || 0;
}

async function isZoneAllowed(zoneId, role, exhibitorId = null) {
  const zones = await getZones();
  const zone = zones.zones.find(z => z.id === zoneId);
  if (!zone) return false;

  if (!zone.allowedRoles.includes(role)) return false;

  if (role === 'exhibitor' && exhibitorId && zones.exhibitorZoneMapping[exhibitorId]) {
    return zones.exhibitorZoneMapping[exhibitorId].includes(zoneId);
  }

  return true;
}

async function getTimeSlot(slotId) {
  const venues = await getVenues();
  return venues.timeSlots.find(s => s.id === slotId);
}

async function isTimeSlotValid(slotId) {
  const slot = await getTimeSlot(slotId);
  if (!slot) return false;

  const now = new Date();
  const [startH, startM] = slot.startTime.split(':').map(Number);
  const [endH, endM] = slot.endTime.split(':').map(Number);

  const slotStart = new Date(`${slot.date}T${slot.startTime}:00`);
  const slotEnd = new Date(`${slot.date}T${slot.endTime}:00`);

  return now >= slotStart && now <= slotEnd;
}

async function isTimeSlotExpired(slotId) {
  const slot = await getTimeSlot(slotId);
  if (!slot) return true;

  const now = new Date();
  const slotEnd = new Date(`${slot.date}T${slot.endTime}:00`);

  return now > slotEnd;
}

module.exports = {
  loadConfig,
  getVenues,
  getZones,
  reloadConfig,
  getConfigVersion,
  isZoneAllowed,
  getTimeSlot,
  isTimeSlotValid,
  isTimeSlotExpired
};
