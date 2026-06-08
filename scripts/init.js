const bcrypt = require('bcryptjs');
const { run, get, prepare } = require('../src/db');
const { loadConfig } = require('../src/utils/config-loader');

async function main() {
  console.log('开始初始化展会证件管理系统...');

  const users = [
    {
      username: 'organizer_admin',
      password: 'organizer123',
      role: 'organizer',
      name: '张主办方',
      exhibitor_id: null
    },
    {
      username: 'exhibitor_001',
      password: 'exhibitor123',
      role: 'exhibitor',
      name: '李展商-A公司',
      exhibitor_id: 'EXHIBITOR-001'
    },
    {
      username: 'exhibitor_002',
      password: 'exhibitor123',
      role: 'exhibitor',
      name: '王展商-B公司',
      exhibitor_id: 'EXHIBITOR-002'
    },
    {
      username: 'security_001',
      password: 'security123',
      role: 'security',
      name: '赵安保',
      exhibitor_id: null
    },
    {
      username: 'cardmaker_001',
      password: 'cardmaker123',
      role: 'cardmaker',
      name: '孙制证',
      exhibitor_id: null
    }
  ];

  const insertUser = prepare(`
    INSERT OR IGNORE INTO users (username, password, role, name, exhibitor_id)
    VALUES (?, ?, ?, ?, ?)
  `);

  console.log('\n=== 初始化用户账号 ===');
  for (const user of users) {
    const hashedPassword = bcrypt.hashSync(user.password, 10);
    const result = await insertUser.run(
      user.username,
      hashedPassword,
      user.role,
      user.name,
      user.exhibitor_id
    );
    if (result.changes > 0) {
      console.log(`  ✓ 创建用户: ${user.username} / ${user.password} (${user.role})`);
    } else {
      console.log(`  - 用户已存在: ${user.username}`);
    }
  }

  console.log('\n=== 加载配置并记录版本 ===');
  await loadConfig('venues');
  await loadConfig('zones');

  const venueVersion = (await get('SELECT MAX(version) as v FROM config_versions WHERE config_type = ?', ['venues'])).v;
  const zoneVersion = (await get('SELECT MAX(version) as v FROM config_versions WHERE config_type = ?', ['zones'])).v;
  console.log(`  ✓ 场馆配置版本: v${venueVersion}`);
  console.log(`  ✓ 展区配置版本: v${zoneVersion}`);

  console.log('\n=== 创建导出目录 ===');
  const fs = require('fs');
  const path = require('path');
  const exportDir = path.join(__dirname, '../exports');
  if (!fs.existsSync(exportDir)) {
    fs.mkdirSync(exportDir, { recursive: true });
    console.log('  ✓ 导出目录已创建');
  } else {
    console.log('  - 导出目录已存在');
  }

  const userCount = (await get('SELECT COUNT(*) as c FROM users')).c;
  const appCount = (await get('SELECT COUNT(*) as c FROM applications')).c;
  const certCount = (await get('SELECT COUNT(*) as c FROM certificates')).c;
  console.log('\n=== 初始化完成 ===');
  console.log(`  用户总数: ${userCount}`);
  console.log(`  申请记录: ${appCount}`);
  console.log(`  证件总数: ${certCount}`);
  console.log('\n测试账号汇总:');
  console.log('  主办方: organizer_admin / organizer123');
  console.log('  展商A:  exhibitor_001 / exhibitor123 (EXHIBITOR-001)');
  console.log('  展商B:  exhibitor_002 / exhibitor123 (EXHIBITOR-002)');
  console.log('  安保:    security_001 / security123');
  console.log('  制证员:  cardmaker_001 / cardmaker123');

  process.exit(0);
}

main().catch(err => {
  console.error('初始化失败:', err);
  process.exit(1);
});
