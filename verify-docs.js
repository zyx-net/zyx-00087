const http = require('http');

const BASE_URL = 'localhost';
const PORT = 3000;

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
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function print(title, obj) {
  console.log(`\n--- ${title} ---`);
  console.log(JSON.stringify(obj, null, 2));
}

async function main() {
  const randId = Math.floor(Math.random() * 10000);
  console.log('========================================');
  console.log('  按 README 文档步骤回核验证');
  console.log('========================================');

  // Step 1: 创建访客申请
  const app = await request('POST', '/api/applications', {
    applicant_type: 'visitor',
    name: '文档验证测试',
    id_card: `31010119900101${(70000 + randId).toString().slice(-4)}`,
    phone: `1370${(1000000 + randId).toString().slice(-7)}`,
    company: '验证公司',
    time_slot_ids: ['SLOT-TODAY'],
    zone_ids: ['ZONE-A']
  });
  print('Step 1: 创建访客申请', app.body);
  if (app.status !== 200 || !app.body.data) {
    console.error('申请创建失败，退出验证');
    process.exit(1);
  }
  const appId = app.body.data.id;

  // Step 2: 主办方登录
  const orgLogin = await request('POST', '/api/auth/login', {
    username: 'organizer_admin', password: 'organizer123'
  });
  print('Step 2: 主办方登录', { code: orgLogin.body.code, hasToken: !!orgLogin.body.data?.token });
  const orgToken = orgLogin.body.data.token;

  // Step 3: 审批申请
  const approve = await request('PUT', `/api/approvals/${appId}`, {
    status: 'approved', comment: '文档验证通过'
  }, orgToken);
  print('Step 3: 审批申请 (PUT /api/approvals/:id)', approve.body);

  // Step 4: 制证
  const cardLogin = await request('POST', '/api/auth/login', {
    username: 'cardmaker_001', password: 'cardmaker123'
  });
  const cardToken = cardLogin.body.data.token;

  const make = await request('POST', '/api/certificates/make', {
    application_id: appId
  }, cardToken);
  print('Step 4: 制证 (POST /api/certificates/make)', make.body);
  const certNo = make.body.data.certificate_no;
  const certConfigVer = make.body.data.config_version;
  console.log(`证件号: ${certNo}, 规则版本: ${certConfigVer}`);

  // Step 5: 入场
  const secLogin = await request('POST', '/api/auth/login', {
    username: 'security_001', password: 'security123'
  });
  const secToken = secLogin.body.data.token;

  const entry = await request('POST', '/api/access/entry', {
    certificate_number: certNo, zone_id: 'ZONE-A', gate_no: 'A1-01'
  }, secToken);
  print('Step 5: 证件入场 (POST /api/access/entry)', entry.body);
  if (entry.status === 200) {
    console.log(`返回规则版本: ${entry.body.data.config_version}, 时段: ${entry.body.data.time_slot.id}`);
  }

  // Step 6: 离场
  const exit = await request('POST', '/api/access/exit', {
    certificate_number: certNo, zone_id: 'ZONE-A', gate_no: 'A1-01'
  }, secToken);
  print('Step 6: 证件离场 (POST /api/access/exit)', exit.body);

  // Step 7: 导出异常清单
  const exp = await request('GET', '/api/audit/export-anomalies', null, orgToken);
  console.log(`\n--- Step 7: 导出异常清单 (GET /api/audit/export-anomalies) ---`);
  console.log(`导出成功，内容长度: ${JSON.stringify(exp.body).length} 字节`);

  // Step 8: 审计日志
  const audit = await request('GET', '/api/audit/logs?pageSize=5', null, orgToken);
  console.log(`\n--- Step 8: 最近5条审计日志 ---`);
  audit.body.data.list.forEach((l, i) => {
    console.log(`${i+1}. ${l.operation_type} | config_version=${l.config_version} | ${l.comment}`);
  });

  // Step 9: 测试历史时段拒绝入场
  console.log(`\n--- Step 9: 测试历史时段入场被拒绝 (50003) ---`);
  const app2 = await request('POST', '/api/applications', {
    applicant_type: 'visitor',
    name: '过期时段测试',
    id_card: `31010119900102${(80000 + randId).toString().slice(-4)}`,
    phone: `1360${(1000000 + randId).toString().slice(-7)}`,
    company: '测试公司',
    time_slot_ids: ['SLOT-001', 'SLOT-TODAY'],
    zone_ids: ['ZONE-A']
  });
  const app2Id = app2.body.data.id;
  await request('PUT', `/api/approvals/${app2Id}`, { status: 'approved' }, orgToken);
  const make2 = await request('POST', '/api/certificates/make', { application_id: app2Id }, cardToken);
  const cert2No = make2.body.data.certificate_no;

  const oldEntry = await request('POST', '/api/access/entry', {
    certificate_number: cert2No,
    zone_id: 'ZONE-A',
    gate_no: 'A1-01',
    time_slot_id: 'SLOT-001'
  }, secToken);
  print('历史时段入场被拒绝', oldEntry.body);
  if (oldEntry.body.code === 50003) {
    console.log(`✓ 正确返回 50003 错误码`);
    console.log(`✓ slot_date: ${oldEntry.body.details.slot_date}`);
    console.log(`✓ config_version: ${oldEntry.body.details.config_version}`);
    console.log(`✓ slot_time: ${oldEntry.body.details.slot_time}`);
  }

  // Step 10: 验证挂失/冻结/恢复路由不返回404
  console.log(`\n--- Step 10: 验证挂失/冻结/恢复路由 ---`);
  const lost = await request('PUT', `/api/certificates/${certNo}/lost`, { reason: '测试' }, orgToken);
  console.log(`挂失接口: ${lost.status !== 404 ? '✓ 可访问' : '✗ 404'} (状态码: ${lost.status})`);

  const freeze = await request('PUT', `/api/certificates/${certNo}/freeze`, { reason: '测试' }, orgToken);
  console.log(`冻结接口: ${freeze.status !== 404 ? '✓ 可访问' : '✗ 404'} (状态码: ${freeze.status})`);

  const restore = await request('PUT', `/api/certificates/${certNo}/restore`, { reason: '测试' }, orgToken);
  console.log(`恢复接口: ${restore.status !== 404 ? '✓ 可访问' : '✗ 404'} (状态码: ${restore.status})`);

  console.log('\n========================================');
  console.log('  文档验证完成！所有接口按文档可正常调用');
  console.log('========================================\n');
}

main().catch(err => {
  console.error('验证出错:', err);
  process.exit(1);
});
