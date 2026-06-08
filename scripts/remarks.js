const fs = require('fs');
const path = require('path');
const { get, run, prepare, all } = require('../src/db');

function printHelp() {
  console.log(`
========================================
  备注管理 CLI 工具
========================================

用法:
  node scripts/remarks.js <command> [options]

命令:
  import <csv_file>    从 CSV 文件批量导入备注
  add <options>        单条追加备注
  list [options]       查看备注列表

示例:
  node scripts/remarks.js import sample_remarks.csv
  node scripts/remarks.js add --id_card 310101199001011234 --content "需重点关注"
  node scripts/remarks.js add --certificate_no EXPO-20260608-0001 --content "VIP客户"
  node scripts/remarks.js list
  node scripts/remarks.js list --id_card 310101199001011234
  node scripts/remarks.js list --certificate_no EXPO-20260608-0001

CSV 文件格式 (sample_remarks.csv):
  必需列: id_card, content
  可选列: certificate_no, operator_name

  示例:
    id_card,certificate_no,content,operator_name
    310101199001011234,EXPO-20260608-0001,需重点关注,系统管理员
`);
}

async function importRemarks(csvFile) {
  const fullPath = path.resolve(csvFile);
  if (!fs.existsSync(fullPath)) {
    console.error(`❌ 文件不存在: ${fullPath}`);
    process.exit(1);
  }

  const content = fs.readFileSync(fullPath, 'utf-8');
  const lines = content.trim().split('\n');
  if (lines.length < 2) {
    console.error('❌ CSV 文件为空或格式错误');
    process.exit(1);
  }

  const header = lines[0].split(',').map(h => h.trim());
  const idCardIdx = header.indexOf('id_card');
  const contentIdx = header.indexOf('content');
  const certNoIdx = header.indexOf('certificate_no');
  const operatorIdx = header.indexOf('operator_name');

  if (idCardIdx === -1 || contentIdx === -1) {
    console.error('❌ CSV 文件缺少必需列: id_card, content');
    console.error(`当前表头: ${header.join(', ')}`);
    process.exit(1);
  }

  console.log(`\n开始导入备注文件: ${csvFile}`);
  console.log(`共 ${lines.length - 1} 条记录\n`);

  let success = 0;
  let skipped = 0;
  let errors = 0;
  const stmt = prepare(`
    INSERT INTO remarks (
      certificate_id, certificate_no, id_card, content,
      operator_name, source
    ) VALUES (?, ?, ?, ?, ?, 'import')
  `);

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map(c => c.trim());
    if (cols.length < 2 || !cols[idCardIdx] || !cols[contentIdx]) {
      console.log(`  ⚠️  第 ${i + 1} 行: 数据不完整，跳过`);
      skipped++;
      continue;
    }

    const idCard = cols[idCardIdx];
    const remarkContent = cols[contentIdx];
    const certNo = certNoIdx >= 0 ? cols[certNoIdx] : '';
    const operatorName = operatorIdx >= 0 ? cols[operatorIdx] : '';

    let certId = null;
    let actualCertNo = certNo;

    if (certNo) {
      const cert = await get('SELECT id, certificate_no FROM certificates WHERE certificate_no = ?', [certNo]);
      if (cert) {
        certId = cert.id;
        actualCertNo = cert.certificate_no;
      }
    }

    if (!certId) {
      const cert = await get('SELECT id, certificate_no FROM certificates WHERE id_card = ? ORDER BY id DESC LIMIT 1', [idCard]);
      if (cert) {
        certId = cert.id;
        actualCertNo = cert.certificate_no;
      }
    }

    const duplicate = await get(`
      SELECT id FROM remarks 
      WHERE id_card = ? AND content = ? AND DATE(created_at) = DATE('now')
    `, [idCard, remarkContent]);

    if (duplicate) {
      console.log(`  ⚠️  第 ${i + 1} 行: 同一证件今日已存在相同备注，跳过`);
      skipped++;
      continue;
    }

    try {
      await stmt.run(certId, actualCertNo, idCard, remarkContent, operatorName);
      console.log(`  ✅ 第 ${i + 1} 行: 导入成功 - ${idCard}`);
      success++;
    } catch (e) {
      console.log(`  ❌ 第 ${i + 1} 行: 导入失败 - ${e.message}`);
      errors++;
    }
  }

  stmt.finalize();

  console.log(`\n========================================`);
  console.log(`  导入完成`);
  console.log(`========================================`);
  console.log(`  成功: ${success} 条`);
  console.log(`  跳过: ${skipped} 条`);
  console.log(`  失败: ${errors} 条`);
  console.log(`========================================\n`);

  if (errors > 0) process.exit(1);
}

async function addRemark(options) {
  const { id_card, certificate_no, content, operator_name } = options;

  if (!content) {
    console.error('❌ 缺少必填参数: --content');
    process.exit(1);
  }

  if (!id_card && !certificate_no) {
    console.error('❌ 必须提供 --id_card 或 --certificate_no 至少一个');
    process.exit(1);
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
    console.error('❌ 无法通过证件号或身份证找到对应证件');
    process.exit(1);
  }

  const duplicate = await get(`
    SELECT id FROM remarks 
    WHERE id_card = ? AND content = ? AND DATE(created_at) = DATE('now')
  `, [actualIdCard, content]);

  if (duplicate) {
    console.log('⚠️  同一证件今日已存在相同备注，跳过添加');
    process.exit(0);
  }

  const stmt = prepare(`
    INSERT INTO remarks (
      certificate_id, certificate_no, id_card, content,
      operator_name, source
    ) VALUES (?, ?, ?, ?, ?, 'manual')
  `);

  const result = await stmt.run(certId, actualCertNo, actualIdCard, content, operator_name || '');
  stmt.finalize();

  console.log(`\n========================================`);
  console.log(`  备注添加成功`);
  console.log(`========================================`);
  console.log(`  ID: ${result.lastID}`);
  console.log(`  身份证: ${actualIdCard}`);
  console.log(`  证件号: ${actualCertNo || '未关联'}`);
  console.log(`  内容: ${content}`);
  console.log(`  操作人: ${operator_name || '未指定'}`);
  console.log(`========================================\n`);
}

async function listRemarks(options = {}) {
  const { id_card, certificate_no, limit = 50 } = options;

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

  const remarks = await all(`
    SELECT * FROM remarks ${where}
    ORDER BY created_at DESC
    LIMIT ?
  `, [...params, limit]);

  if (remarks.length === 0) {
    console.log('\n暂无备注记录\n');
    return;
  }

  console.log(`\n========================================`);
  console.log(`  备注列表 (共 ${remarks.length} 条)`);
  console.log(`========================================\n`);

  remarks.forEach((r, i) => {
    console.log(`  [${r.id}] ${r.created_at}`);
    console.log(`      身份证: ${r.id_card}`);
    console.log(`      证件号: ${r.certificate_no || '未关联'}`);
    console.log(`      内容: ${r.content}`);
    console.log(`      操作人: ${r.operator_name || '未指定'}`);
    console.log(`      来源: ${r.source}`);
    if (i < remarks.length - 1) console.log();
  });

  console.log(`\n========================================\n`);
}

function parseArgs(args) {
  const options = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const key = args[i].slice(2);
      const value = args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true;
      options[key] = value;
      if (value !== true) i++;
    }
  }
  return options;
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];

  if (!command || command === '--help' || command === '-h') {
    printHelp();
    return;
  }

  switch (command) {
    case 'import':
      if (!args[1]) {
        console.error('❌ 请指定 CSV 文件路径');
        console.log('用法: node scripts/remarks.js import <csv_file>');
        process.exit(1);
      }
      await importRemarks(args[1]);
      break;

    case 'add':
      await addRemark(parseArgs(args.slice(1)));
      break;

    case 'list':
      await listRemarks(parseArgs(args.slice(1)));
      break;

    default:
      console.error(`❌ 未知命令: ${command}`);
      printHelp();
      process.exit(1);
  }

  process.exit(0);
}

main().catch(err => {
  console.error('❌ 执行出错:', err);
  process.exit(1);
});
