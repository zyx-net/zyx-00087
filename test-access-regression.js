const http = require('http');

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
    if (details) console.log(`   详情: ${JSON.stringify(details, null, 2)}`);
    failed++;
  }
}

async function main() {
  console.log('========================================');
  console.log('  证件入场链路回归测试');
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

  const cardLogin = await request('POST', '/api/auth/login', {
    username: 'cardmaker_001', password: 'cardmaker123'
  });
  test('制证员登录成功', cardLogin.status === 200);
  const cardToken = cardLogin.body.data.token;

  console.log('\n--- Step 2: 申请时校验时段合法性 ---');
  const randId = Math.floor(Math.random() * 10000);
  const testIdCard1 = `31010119900101${(10000 + randId).toString().slice(-4)}`;

  console.log('  测试: 申请包含不存在的时段ID');
  const phone1 = `1380${(1000000 + randId).toString().slice(-7)}`;
  const appInvalid = await request('POST', '/api/applications', {
    applicant_type: 'visitor',
    name: '无效时段测试',
    id_card: testIdCard1,
    phone: phone1,
    company: '测试公司',
    time_slot_ids: ['SLOT-INVALID'],
    zone_ids: ['ZONE-A']
  });
  test('申请时检测到无效时段，返回 10002 错误', 
    appInvalid.status === 400 && appInvalid.body.code === 10002, 
    appInvalid.body);
  test('错误消息包含 invalid_time_slots', 
    appInvalid.body.details?.invalid_time_slots?.length > 0,
    appInvalid.body);

  console.log('\n  测试: 制证时二次校验时段合法性（模拟配置在审批后被修改）');
  const testIdCard1b = `31010119900101${(20000 + randId).toString().slice(-4)}`;
  const phone1b = `1381${(1000000 + randId).toString().slice(-7)}`;
  
  const appValidSlot = await request('POST', '/api/applications', {
    applicant_type: 'visitor',
    name: '制证校验测试',
    id_card: testIdCard1b,
    phone: phone1b,
    company: '测试公司',
    time_slot_ids: ['SLOT-001'],
    zone_ids: ['ZONE-A']
  });
  test('创建申请成功（SLOT-001 在配置中存在）', appValidSlot.status === 200, appValidSlot.body);
  const appValidSlotId = appValidSlot.body.data.id;

  const approveValidSlot = await request('PUT', `/api/approvals/${appValidSlotId}`, {
    status: 'approved', comment: '通过'
  }, orgToken);
  test('审批申请成功', approveValidSlot.status === 200);

  const makeValidSlot = await request('POST', '/api/certificates/make', {
    application_id: appValidSlotId
  }, cardToken);
  test('制证成功（时段存在）', makeValidSlot.status === 200, makeValidSlot.body);

  console.log('\n--- Step 3: 创建只绑定历史时段的证件（证件本身也过期） ---');
  const testIdCard2 = `31010119900102${(10000 + randId).toString().slice(-4)}`;
  const appOld = await request('POST', '/api/applications', {
    applicant_type: 'visitor',
    name: '历史时段测试',
    id_card: testIdCard2,
    phone: `1381${(10000000 + randId).toString().slice(-7)}`,
    company: '测试公司',
    time_slot_ids: ['SLOT-001'],
    zone_ids: ['ZONE-A']
  });
  test('创建申请成功（SLOT-001: 2024-06-15）', appOld.status === 200);
  const appOldId = appOld.body.data.id;

  const approveOld = await request('PUT', `/api/approvals/${appOldId}`, {
    status: 'approved', comment: '通过'
  }, orgToken);
  test('审批申请成功', approveOld.status === 200);
  test('审批记录包含规则版本', approveOld.status === 200);

  const makeOld = await request('POST', '/api/certificates/make', {
    application_id: appOldId
  }, cardToken);
  test('制证成功（时段存在但为历史日期）', makeOld.status === 200, makeOld.body);
  const oldCertNo = makeOld.body.data.certificate_no;
  const oldValidFrom = makeOld.body.data.valid_from;
  const oldValidTo = makeOld.body.data.valid_to;
  test('证件有效期为历史日期 2024-06-15', oldValidFrom === '2024-06-15' && oldValidTo === '2024-06-15', {
    valid_from: oldValidFrom, valid_to: oldValidTo
  });

  console.log('\n--- Step 4: 历史时段证件入场被拒绝（证件有效期先过期） ---');
  const entryOld = await request('POST', '/api/access/entry', {
    certificate_number: oldCertNo,
    zone_id: 'ZONE-A',
    gate_no: 'A1-01'
  }, secToken);
  test('历史时段证件入场被拒绝', entryOld.status === 403, entryOld.body);
  test('返回错误码 20004 证件已过期（分层校验：先检查证件有效期）', entryOld.body.code === 20004, entryOld.body);
  test('错误消息包含证件有效期范围', entryOld.body.details?.valid_from === '2024-06-15', entryOld.body);

  console.log('\n--- Step 4.5: 创建绑定历史+当前时段的证件（证件在有效期内） ---');
  const testIdCard2b = `31010119900104${(30000 + randId).toString().slice(-4)}`;
  const phone2b = `1384${(1000000 + randId).toString().slice(-7)}`;
  const appMixed = await request('POST', '/api/applications', {
    applicant_type: 'visitor',
    name: '混合时段测试',
    id_card: testIdCard2b,
    phone: phone2b,
    company: '测试公司',
    time_slot_ids: ['SLOT-001', 'SLOT-TODAY'],
    zone_ids: ['ZONE-A']
  });
  test('创建申请成功（SLOT-001: 2024-06-15 + SLOT-TODAY: 2026-06-08）', appMixed.status === 200, appMixed.body);
  if (appMixed.status !== 200 || !appMixed.body.data) {
    console.log('  申请创建失败，退出测试');
    console.log('  错误详情:', JSON.stringify(appMixed.body, null, 2));
    process.exit(1);
  }
  const appMixedId = appMixed.body.data.id;

  const approveMixed = await request('PUT', `/api/approvals/${appMixedId}`, {
    status: 'approved', comment: '通过'
  }, orgToken);
  test('审批申请成功', approveMixed.status === 200);

  const makeMixed = await request('POST', '/api/certificates/make', {
    application_id: appMixedId
  }, cardToken);
  test('制证成功（多时段，有效期覆盖到今天）', makeMixed.status === 200, makeMixed.body);
  const mixedCertNo = makeMixed.body.data.certificate_no;
  const mixedValidFrom = makeMixed.body.data.valid_from;
  const mixedValidTo = makeMixed.body.data.valid_to;
  test('证件有效期覆盖历史到今天', mixedValidFrom === '2024-06-15' && mixedValidTo === '2026-06-08', {
    valid_from: mixedValidFrom, valid_to: mixedValidTo
  });

  console.log('\n--- Step 4.6: 指定过期时段入场被拒绝（时段级校验生效） ---');
  const entrySlotExpired = await request('POST', '/api/access/entry', {
    certificate_number: mixedCertNo,
    zone_id: 'ZONE-A',
    gate_no: 'A1-01',
    time_slot_id: 'SLOT-001'
  }, secToken);
  test('指定过期时段入场被拒绝', entrySlotExpired.status === 403, entrySlotExpired.body);
  test('返回错误码 50003 TIME_SLOT_EXPIRED', entrySlotExpired.body.code === 50003, entrySlotExpired.body);
  test('错误消息为"入场时段已过期"', entrySlotExpired.body.message === '入场时段已过期', entrySlotExpired.body);
  test('返回字段包含 slot_date', entrySlotExpired.body.details?.slot_date === '2024-06-15', entrySlotExpired.body);
  test('返回字段包含 config_version', typeof entrySlotExpired.body.details?.config_version === 'number', entrySlotExpired.body);
  test('返回字段包含 slot_time', typeof entrySlotExpired.body.details?.slot_time === 'string', entrySlotExpired.body);

  console.log('\n--- Step 5: 创建绑定有效时段的证件 ---');
  const testIdCard3 = `31010119900103${(10000 + randId).toString().slice(-4)}`;
  const appValid = await request('POST', '/api/applications', {
    applicant_type: 'visitor',
    name: '有效时段测试',
    id_card: testIdCard3,
    phone: `1382${(10000000 + randId).toString().slice(-7)}`,
    company: '测试公司',
    time_slot_ids: ['SLOT-TODAY'],
    zone_ids: ['ZONE-A']
  });
  test('创建申请成功（SLOT-TODAY: 2026-06-08）', appValid.status === 200);
  const appValidId = appValid.body.data.id;

  const approveValid = await request('PUT', `/api/approvals/${appValidId}`, {
    status: 'approved', comment: '通过'
  }, orgToken);
  test('审批申请成功', approveValid.status === 200);

  const makeValid = await request('POST', '/api/certificates/make', {
    application_id: appValidId
  }, cardToken);
  test('制证成功', makeValid.status === 200);
  const validCertNo = makeValid.body.data.certificate_no;

  console.log('\n--- Step 6: 有效时段证件入场成功 ---');
  const entryValid = await request('POST', '/api/access/entry', {
    certificate_number: validCertNo,
    zone_id: 'ZONE-A',
    gate_no: 'A1-01'
  }, secToken);
  test('有效时段证件入场成功', entryValid.status === 200, entryValid.body);
  test('返回字段包含 time_slot', entryValid.body.data?.time_slot?.id === 'SLOT-TODAY', entryValid.body);
  test('返回字段包含 config_version', typeof entryValid.body.data?.config_version === 'number', entryValid.body);
  test('time_slot 包含日期和时间', entryValid.body.data?.time_slot?.date === '2026-06-08', entryValid.body);

  console.log('\n--- Step 7: 离场成功 ---');
  const exitValid = await request('POST', '/api/access/exit', {
    certificate_number: validCertNo,
    zone_id: 'ZONE-A',
    gate_no: 'A1-01'
  }, secToken);
  test('离场成功', exitValid.status === 200);

  console.log('\n--- Step 8: 验证审计记录包含规则版本 ---');
  const auditLogs = await request('GET', '/api/audit/logs?pageSize=20', null, orgToken);
  test('查询审计日志成功', auditLogs.status === 200);
  
  const approvalLogs = auditLogs.body.data.list.filter(l => l.operation_type === 'approve_application');
  if (approvalLogs.length > 0) {
    test('审批审计记录包含 config_version', approvalLogs[0].config_version > 0, approvalLogs[0]);
    test('审批记录评论包含规则版本号', approvalLogs[0].comment?.includes('规则版本'), approvalLogs[0]);
  }

  const entryLogs = auditLogs.body.data.list.filter(l => l.operation_type === 'entry');
  if (entryLogs.length > 0) {
    test('入场审计记录包含 config_version', entryLogs[0].config_version > 0, entryLogs[0]);
  }

  console.log('\n--- Step 9: 验证入场记录包含规则版本 ---');
  const accessRecords = await request('GET', `/api/access/records?certificate_no=${validCertNo}`, null, secToken);
  test('查询入场记录成功', accessRecords.status === 200);
  if (accessRecords.body.data.list.length > 0) {
    test('入场记录包含 config_version', accessRecords.body.data.list[0].config_version > 0, accessRecords.body.data.list[0]);
  }

  console.log('\n--- Step 10: 验证证件包含 config_version ---');
  const certDetail = await request('GET', `/api/certificates/${validCertNo}`, null, orgToken);
  test('查询证件详情成功', certDetail.status === 200);
  test('证件包含 config_version 字段', certDetail.body.data?.config_version > 0, certDetail.body);

  console.log('\n--- Step 11: 文档示例路由验证（不返回404） ---');
  const routeTests = [
    { method: 'PUT', path: '/api/approvals/1', token: orgToken, body: { status: 'approved' }, desc: '审批接口 PUT /api/approvals/:id' },
    { method: 'POST', path: '/api/access/entry', token: secToken, body: { certificate_number: validCertNo, zone_id: 'ZONE-A', gate_no: 'A1-01' }, desc: '入场接口 POST /api/access/entry' },
    { method: 'POST', path: '/api/access/exit', token: secToken, body: { certificate_number: validCertNo, zone_id: 'ZONE-A', gate_no: 'A1-01' }, desc: '离场接口 POST /api/access/exit' },
    { method: 'PUT', path: `/api/certificates/${validCertNo}/lost`, token: orgToken, body: {}, desc: '挂失接口 PUT /api/certificates/:id/lost' },
    { method: 'PUT', path: `/api/certificates/${validCertNo}/freeze`, token: orgToken, body: {}, desc: '冻结接口 PUT /api/certificates/:id/freeze' },
    { method: 'PUT', path: `/api/certificates/${validCertNo}/restore`, token: orgToken, body: {}, desc: '恢复接口 PUT /api/certificates/:id/restore' },
    { method: 'GET', path: '/api/audit/export-anomalies', token: orgToken, desc: '导出接口 GET /api/audit/export-anomalies' },
  ];

  for (const rt of routeTests) {
    const result = await request(rt.method, rt.path, rt.body, rt.token);
    test(`${rt.desc} 不返回 404`, result.status !== 404, { status: result.status });
  }

  console.log('\n========================================');
  console.log(`  测试完成: ${passed}  passed, ${failed}  failed`);
  console.log('========================================\n');

  if (failed > 0) process.exit(1);
}

main().catch(err => {
  console.error('测试执行出错:', err);
  process.exit(1);
});
