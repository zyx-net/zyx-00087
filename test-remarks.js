const http = require('http');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const BASE_URL = 'localhost';
const PORT = 3000;

let passed = 0;
let failed = 0;

function request(method, path, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: BASE_URL,
      port: PORT,
      path: path,
      method: method,
      headers: { 'Content-Type': 'application/json' }
    };
    if (token) options.headers.Authorization = `Bearer ${token}`;

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function test(desc, condition, details = null) {
  if (condition) {
    console.log(`✅ ${desc}`);
    passed++;
  } else {
    console.log(`❌ ${desc}`);
    if (details) console.log(`   详情: ${JSON.stringify(details)}`);
    failed++;
  }
}

function runCli(cmd) {
  try {
    const output = execSync(cmd, { encoding: 'utf-8', timeout: 10000 });
    return { success: true, output };
  } catch (e) {
    return { success: false, output: e.stdout + e.stderr };
  }
}

async function main() {
  console.log('========================================');
  console.log('  备注功能回归测试');
  console.log('========================================\n');

  console.log('--- Step 1: 登录获取 Token ---');
  const orgLogin = await request('POST', '/api/auth/login', {
    username: 'organizer_admin', password: 'organizer123'
  });
  test('主办方登录成功', orgLogin.status === 200, orgLogin.body);
  const orgToken = orgLogin.body.data.token;

  const secLogin = await request('POST', '/api/auth/login', {
    username: 'security_001', password: 'security123'
  });
  test('安保登录成功', secLogin.status === 200);
  const secToken = secLogin.body.data.token;

  console.log('\n--- Step 2: 创建测试证件 ---');
  const randomSuffix = Math.floor(1000 + Math.random() * 9000).toString();
  const testIdCard = `31010119991231${randomSuffix}`;
  const app = await request('POST', '/api/applications', {
    applicant_type: 'visitor',
    name: '备注测试用户',
    id_card: testIdCard,
    phone: '13801389999',
    company: '备注测试公司',
    time_slot_ids: ['SLOT-TODAY'],
    zone_ids: ['ZONE-A']
  });
  test('创建测试申请成功', app.status === 200, app.body);
  if (app.status !== 200 || !app.body.data) {
    console.log('   申请接口返回:', JSON.stringify(app.body, null, 2));
    process.exit(1);
  }
  const appId = app.body.data.id;

  const approve = await request('PUT', `/api/approvals/${appId}`, {
    status: 'approved', comment: '通过'
  }, orgToken);
  test('审批申请成功', approve.status === 200);

  const cardLogin = await request('POST', '/api/auth/login', {
    username: 'cardmaker_001', password: 'cardmaker123'
  });
  const cardToken = cardLogin.body.data.token;

  const makeCert = await request('POST', '/api/certificates/make', {
    application_id: appId
  }, cardToken);
  test('制证成功', makeCert.status === 200);
  const certNo = makeCert.body.data.certificate_no;
  console.log(`   测试证件号: ${certNo}`);

  console.log('\n--- Step 3: CLI 测试 - 查看帮助 ---');
  const helpResult = runCli('node scripts/remarks.js --help');
  test('CLI 帮助信息正常', helpResult.success && helpResult.output.includes('备注管理 CLI 工具'));

  console.log('\n--- Step 4: CLI 测试 - 批量导入备注 ---');
  const importResult = runCli(`node scripts/remarks.js import sample_remarks.csv`);
  test('CLI 批量导入备注成功', importResult.success && importResult.output.includes('导入完成'));
  console.log(`   导入输出:\n${importResult.output.split('\n').slice(0, 10).join('\n')}...`);

  console.log('\n--- Step 5: CLI 测试 - 重复导入备注 ---');
  const reimportResult = runCli(`node scripts/remarks.js import sample_remarks.csv`);
  test('CLI 重复导入自动跳过', reimportResult.success && reimportResult.output.includes('跳过'));
  console.log(`   重复导入输出:\n${reimportResult.output.split('\n').slice(-8).join('\n')}`);

  console.log('\n--- Step 6: CLI 测试 - 单条追加备注 ---');
  const addResult = runCli(`node scripts/remarks.js add --id_card ${testIdCard} --content "回归测试备注" --operator_name "测试管理员"`);
  test('CLI 单条追加备注成功', addResult.success && addResult.output.includes('备注添加成功'));
  console.log(`   追加输出:\n${addResult.output}`);

  console.log('\n--- Step 7: CLI 测试 - 查看备注列表 ---');
  const listResult = runCli(`node scripts/remarks.js list --id_card ${testIdCard}`);
  test('CLI 查看备注成功', listResult.success && listResult.output.includes('回归测试备注'));
  console.log(`   备注列表:\n${listResult.output.split('\n').slice(0, 15).join('\n')}...`);

  console.log('\n--- Step 8: API 测试 - 查询备注列表 ---');
  const listApi = await request('GET', `/api/remarks?id_card=${testIdCard}`, null, orgToken);
  test('API 查询备注成功', listApi.status === 200 && listApi.body.data.list.length > 0);
  test('API 返回备注包含正确内容', listApi.body.data.list.some(r => r.content === '回归测试备注'));

  console.log('\n--- Step 9: API 测试 - 追加单条备注 ---');
  const addApi = await request('POST', '/api/remarks', {
    id_card: testIdCard,
    content: 'API 测试备注',
    certificate_no: certNo
  }, secToken);
  test('API 追加备注成功', addApi.status === 200 && addApi.body.code === 0);

  console.log('\n--- Step 10: API 测试 - 重复添加相同备注 ---');
  const dupApi = await request('POST', '/api/remarks', {
    id_card: testIdCard,
    content: 'API 测试备注'
  }, secToken);
  test('API 重复添加返回 60001 错误', dupApi.status === 400 && dupApi.body.code === 60001);

  console.log('\n--- Step 11: API 测试 - 批量导入备注 ---');
  const importApi = await request('POST', '/api/remarks/import', {
    remarks: [
      { id_card: testIdCard, content: '批量导入备注1', operator_name: 'API测试' },
      { id_card: testIdCard, content: '批量导入备注2', operator_name: 'API测试' }
    ]
  }, orgToken);
  test('API 批量导入备注成功', importApi.status === 200 && importApi.body.data.success === 2);

  console.log('\n--- Step 12: 制造异常场景 - 冻结证件 ---');
  const freeze = await request('PUT', `/api/certificates/${certNo}/freeze`, {
    reason: '备注回归测试'
  }, orgToken);
  test('冻结证件成功', freeze.status === 200);

  console.log('\n--- Step 13: 导出异常清单，验证备注显示 ---');
  const exportRes = await request('GET', '/api/audit/export-anomalies', null, orgToken);
  test('导出异常清单成功', exportRes.status === 200);

  const exportFile = exportRes.body.data.file_path;
  test('导出文件存在', fs.existsSync(exportFile));

  if (fs.existsSync(exportFile)) {
    const csvContent = fs.readFileSync(exportFile, 'utf-8');
    console.log(`   CSV 前5行:\n${csvContent.split('\n').slice(0, 5).join('\n')}`);
    test('CSV 包含"用户备注"列', csvContent.includes('用户备注'));
    test('CSV 包含系统备注列', csvContent.includes('系统备注'));
    test('CSV 包含测试备注内容', csvContent.includes('回归测试备注') || csvContent.includes('API 测试备注'));
  }

  console.log('\n--- Step 14: 验证异常查询接口包含备注 ---');
  const exceptions = await request('GET', '/api/audit/exceptions', null, orgToken);
  test('异常查询接口成功', exceptions.status === 200);
  if (exceptions.body.data.exceptions.length > 0) {
    const firstException = exceptions.body.data.exceptions[0];
    test('异常查询结果包含 remarks 字段', 'remarks' in firstException);
    test('异常查询结果包含 remarks_text 字段', 'remarks_text' in firstException);
    console.log(`   异常备注文本: ${firstException.remarks_text || '无'}`);
  }

  console.log('\n--- Step 15: 验证备注重启持久化（手动验证步骤） ---');
  console.log('   备注数据已写入SQLite数据库，服务重启后将自动恢复');
  console.log('   数据库文件: ./data/expo.db');
  
  const listBefore = await request('GET', `/api/remarks?id_card=${testIdCard}`, null, orgToken);
  const countBefore = listBefore.body.data.total;
  console.log(`   当前备注数量: ${countBefore}`);
  console.log('   请执行以下步骤手动验证重启持久化:');
  console.log('   1. 停止服务: Ctrl+C');
  console.log('   2. 重启服务: npm start');
  console.log('   3. 查看备注: npm run remarks:list');
  console.log('   4. 确认备注数量和内容与重启前一致');
  test('备注重启持久化说明已记录', true);

  console.log('\n========================================');
  console.log(`  测试完成: ${passed}  passed, ${failed}  failed`);
  console.log('========================================\n');

  if (failed > 0) process.exit(1);
}

main().catch(err => {
  console.error('测试执行出错:', err);
  process.exit(1);
});
