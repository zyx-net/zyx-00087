const { get, run, all } = require('../src/db');

async function columnExists(tableName, columnName) {
  try {
    const rows = await all(`PRAGMA table_info(${tableName})`);
    return rows.some(row => row.name === columnName);
  } catch (e) {
    return false;
  }
}

async function addColumn(tableName, columnDef) {
  try {
    await run(`ALTER TABLE ${tableName} ADD COLUMN ${columnDef}`);
    console.log(`✓ 表 ${tableName} 添加字段: ${columnDef}`);
  } catch (e) {
    if (e.message.includes('duplicate column name')) {
      console.log(`- 表 ${tableName} 字段已存在: ${columnDef}`);
    } else {
      throw e;
    }
  }
}

async function main() {
  console.log('开始数据库迁移...\n');

  if (!(await columnExists('certificates', 'config_version'))) {
    await addColumn('certificates', 'config_version INTEGER DEFAULT 0');
  } else {
    console.log('- 表 certificates 字段 config_version 已存在');
  }

  if (!(await columnExists('access_records', 'config_version'))) {
    await addColumn('access_records', 'config_version INTEGER DEFAULT 0');
  } else {
    console.log('- 表 access_records 字段 config_version 已存在');
  }

  if (!(await columnExists('audit_logs', 'config_version'))) {
    await addColumn('audit_logs', 'config_version INTEGER DEFAULT 0');
  } else {
    console.log('- 表 audit_logs 字段 config_version 已存在');
  }

  console.log('\n数据库迁移完成！');
  process.exit(0);
}

main().catch(err => {
  console.error('迁移失败:', err);
  process.exit(1);
});
