const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');
const { promisify } = require('util');
const appConfig = require('../../config/app.json');

const dbDir = path.dirname(appConfig.dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const db = new sqlite3.Database(path.resolve(appConfig.dbPath));

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
      if (err) reject(err);
      else resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

function exec(sql) {
  return new Promise((resolve, reject) => {
    db.exec(sql, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function prepare(sql) {
  const stmt = db.prepare(sql);
  return {
    run: (...params) => new Promise((resolve, reject) => {
      stmt.run(...params, function(err) {
        if (err) reject(err);
        else resolve({ lastID: this.lastID, changes: this.changes });
      });
    }),
    get: (...params) => new Promise((resolve, reject) => {
      stmt.get(...params, (err, row) => {
        if (err) reject(err);
        else resolve(row);
      });
    }),
    all: (...params) => new Promise((resolve, reject) => {
      stmt.all(...params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    }),
    finalize: () => stmt.finalize()
  };
}

async function initTables() {
  await exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('organizer','exhibitor','security','cardmaker')),
      name TEXT NOT NULL,
      exhibitor_id TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      applicant_type TEXT NOT NULL CHECK(applicant_type IN ('visitor','exhibitor_staff')),
      name TEXT NOT NULL,
      id_card TEXT NOT NULL,
      phone TEXT NOT NULL,
      company TEXT,
      exhibitor_id TEXT,
      time_slot_ids TEXT NOT NULL,
      zone_ids TEXT NOT NULL,
      applicant_user_id INTEGER,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','cancelled')),
      approver_id INTEGER,
      approval_comment TEXT,
      approved_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS certificates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      certificate_no TEXT UNIQUE NOT NULL,
      application_id INTEGER UNIQUE,
      name TEXT NOT NULL,
      id_card TEXT NOT NULL,
      phone TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('visitor','exhibitor','organizer','security','cardmaker')),
      company TEXT,
      exhibitor_id TEXT,
      time_slot_ids TEXT NOT NULL,
      zone_ids TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','frozen','lost','expired','cancelled')),
      is_checked_in INTEGER DEFAULT 0,
      last_check_in DATETIME,
      last_check_out DATETIME,
      made_by INTEGER,
      made_at DATETIME,
      valid_from DATE NOT NULL,
      valid_to DATE NOT NULL,
      config_version INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (application_id) REFERENCES applications(id),
      FOREIGN KEY (made_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS access_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      certificate_id INTEGER NOT NULL,
      certificate_no TEXT NOT NULL,
      operation_type TEXT NOT NULL CHECK(operation_type IN ('check_in','check_out','entry','exit')),
      zone_id TEXT NOT NULL,
      gate_no TEXT,
      operator_id INTEGER,
      result TEXT NOT NULL CHECK(result IN ('success','failed')),
      reject_reason TEXT,
      error_code INTEGER,
      config_version INTEGER DEFAULT 0,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (certificate_id) REFERENCES certificates(id),
      FOREIGN KEY (operator_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      operator_id INTEGER,
      operator_name TEXT,
      operator_role TEXT,
      operation_type TEXT NOT NULL,
      target_type TEXT,
      target_id INTEGER,
      before_state TEXT,
      after_state TEXT,
      comment TEXT,
      ip_address TEXT,
      user_agent TEXT,
      config_version INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (operator_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS config_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      config_type TEXT NOT NULL,
      version INTEGER NOT NULL,
      content TEXT NOT NULL,
      loaded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      loaded_by INTEGER,
      FOREIGN KEY (loaded_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS certificate_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      certificate_id INTEGER NOT NULL,
      old_status TEXT,
      new_status TEXT NOT NULL,
      operator_id INTEGER,
      reason TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (certificate_id) REFERENCES certificates(id),
      FOREIGN KEY (operator_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS remarks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      certificate_id INTEGER,
      certificate_no TEXT,
      id_card TEXT,
      content TEXT NOT NULL,
      operator_id INTEGER,
      operator_name TEXT,
      source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('manual','import','api')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (certificate_id) REFERENCES certificates(id),
      FOREIGN KEY (operator_id) REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_certificates_id_card ON certificates(id_card);
    CREATE INDEX IF NOT EXISTS idx_certificates_status ON certificates(status);
    CREATE INDEX IF NOT EXISTS idx_access_records_cert ON access_records(certificate_id);
    CREATE INDEX IF NOT EXISTS idx_access_records_time ON access_records(timestamp);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_target ON audit_logs(target_type, target_id);
    CREATE INDEX IF NOT EXISTS idx_applications_status ON applications(status);
    CREATE INDEX IF NOT EXISTS idx_cert_history_cert ON certificate_status_history(certificate_id);
    CREATE INDEX IF NOT EXISTS idx_remarks_cert ON remarks(certificate_id);
    CREATE INDEX IF NOT EXISTS idx_remarks_id_card ON remarks(id_card);
    CREATE INDEX IF NOT EXISTS idx_remarks_time ON remarks(created_at);
  `);
}

initTables().catch(err => {
  console.error('数据库初始化失败:', err);
  process.exit(1);
});

module.exports = {
  db,
  run,
  get,
  all,
  exec,
  prepare
};
