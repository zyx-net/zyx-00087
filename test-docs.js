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

function logStep(desc, res, expectedStatus = null) {
  const ok = expectedStatus === null ? (res.status < 400) : (res.status === expectedStatus);
  console.log(`\n=== ${desc} ===`);
  console.log(`[${res.status}] ${ok ? '✅ 符合预期' : '❌ 不符合预期'}`);
  if (res.body.code !== undefined) {
    console.log(`code: ${res.body.code}`);
    console.log(`message: ${res.body.message}`);
  }
  if (!ok) {
    console.log('Expected status:', expectedStatus);
    console.log('Response:', JSON.stringify(res.body, null, 2).slice(0, 500));
  }
  return ok;
}

async function main() {
  console.log('========================================');
  console.log('  DOCUMENTATION VERIFICATION TEST');
  console.log('  按 README 文档步骤逐行验证');
  console.log('========================================\n');

  let allPassed = true;

  // 为了测试有效时段，我们使用 SLOT-TODAY
  const todayIdCard = '310101199001018888';

  console.log('--- 场景一：访客正常入场全流程 ---');

  // Step 1: 访客提交申请（使用 SLOT-TODAY 确保有效）
  console.log('\n# 1. 访客提交申请（无需登录）');
  console.log('curl -X POST http://localhost:3000/api/applications ...');
  const appRes = await request('POST', '/api/applications', {
    applicant_type: 'visitor',
    name: '文档测试',
    id_card: todayIdCard,
    phone: '13800138888',
    company: '文档测试公司',
    time_slot_ids: ['SLOT-TODAY'],
    zone_ids: ['ZONE-A', 'ZONE-B']
  });
  allPassed &= logStep('POST /api/applications (访客申请)', appRes, 200);
  const appId = appRes.body.data.id;

  // Step 2: 主办方登录
  console.log('\n# 2. 主办方登录获取Token');
  console.log('curl -X POST http://localhost:3000/api/auth/login ...');
  const orgLogin = await request('POST', '/api/auth/login', {
    username: 'organizer_admin', password: 'organizer123'
  });
  allPassed &= logStep('POST /api/auth/login (主办方登录)', orgLogin, 200);
  const orgToken = orgLogin.body.data.token;

  // Step 3: 主办方审批申请
  console.log('\n# 3. 主办方审批申请');
  console.log(`curl -X PUT http://localhost:3000/api/approvals/${appId} ...`);
  const apprRes = await request('PUT', `/api/approvals/${appId}`, {
    status: 'approved', comment: '文档测试通过'
  }, orgToken);
  allPassed &= logStep(`PUT /api/approvals/${appId} (审批)`, apprRes, 200);

  // Step 4: 制证员登录并制证
  console.log('\n# 4. 制证员登录并制证');
  const cardLogin = await request('POST', '/api/auth/login', {
    username: 'cardmaker_001', password: 'cardmaker123'
  });
  allPassed &= logStep('POST /api/auth/login (制证员登录)', cardLogin, 200);
  const cardToken = cardLogin.body.data.token;

  console.log('curl -X POST http://localhost:3000/api/certificates/make ...');
  const makeRes = await request('POST', '/api/certificates/make', {
    application_id: appId
  }, cardToken);
  allPassed &= logStep('POST /api/certificates/make (制证)', makeRes, 200);
  const certNo = makeRes.body.data.certificate_no;

  // Step 5: 安保登录，证件入场
  console.log('\n# 5. 安保登录，证件入场');
  const secLogin = await request('POST', '/api/auth/login', {
    username: 'security_001', password: 'security123'
  });
  allPassed &= logStep('POST /api/auth/login (安保登录)', secLogin, 200);
  const secToken = secLogin.body.data.token;

  console.log('curl -X POST http://localhost:3000/api/access/entry ...');
  const entryRes = await request('POST', '/api/access/entry', {
    certificate_number: certNo,
    zone_id: 'ZONE-A',
    gate_no: 'A1-01',
    time_slot_id: 'SLOT-TODAY'
  }, secToken);
  allPassed &= logStep('POST /api/access/entry (入场 - 有效时段)', entryRes, 200);

  // Step 6: 证件离场
  console.log('\n# 6. 证件离场');
  console.log('curl -X POST http://localhost:3000/api/access/exit ...');
  const exitRes = await request('POST', '/api/access/exit', {
    certificate_number: certNo,
    zone_id: 'ZONE-A',
    gate_no: 'A1-01'
  }, secToken);
  allPassed &= logStep('POST /api/access/exit (离场)', exitRes, 200);

  // Step 7: 主办方导出异常清单
  console.log('\n# 7. 主办方导出异常清单');
  console.log('curl -X GET http://localhost:3000/api/audit/export-anomalies ...');
  const exportRes = await request('GET', '/api/audit/export-anomalies', null, orgToken);
  allPassed &= logStep('GET /api/audit/export-anomalies (导出异常)', exportRes, 200);

  // 验证其他文档接口
  console.log('\n--- 验证其他文档接口 ---');

  const docTests = [
    { method: 'GET', path: '/api/auth/me', token: orgToken, desc: 'GET /api/auth/me' },
    { method: 'GET', path: '/api/applications', token: orgToken, desc: 'GET /api/applications' },
    { method: 'GET', path: `/api/applications/${appId}`, token: orgToken, desc: 'GET /api/applications/:id' },
    { method: 'GET', path: '/api/certificates', token: orgToken, desc: 'GET /api/certificates' },
    { method: 'GET', path: `/api/certificates/${certNo}`, token: orgToken, desc: 'GET /api/certificates/:id' },
    { method: 'PUT', path: `/api/certificates/${certNo}/freeze`, token: orgToken, body: { reason: '文档测试' }, desc: 'PUT /api/certificates/:id/freeze' },
    { method: 'PUT', path: `/api/certificates/${certNo}/restore`, token: orgToken, body: { reason: '文档测试' }, desc: 'PUT /api/certificates/:id/restore' },
    { method: 'PUT', path: `/api/certificates/${certNo}/lost`, token: orgToken, body: { reason: '文档测试' }, desc: 'PUT /api/certificates/:id/lost' },
    { method: 'GET', path: `/api/certificates/${certNo}/history`, token: orgToken, desc: 'GET /api/certificates/:id/history' },
    { method: 'GET', path: '/api/access/records', token: orgToken, desc: 'GET /api/access/records' },
    { method: 'GET', path: '/api/audit/logs', token: orgToken, desc: 'GET /api/audit/logs' },
    { method: 'GET', path: '/api/audit/exceptions', token: orgToken, desc: 'GET /api/audit/exceptions' },
    { method: 'GET', path: '/api/config/venues', desc: 'GET /api/config/venues' },
    { method: 'GET', path: '/api/config/zones', desc: 'GET /api/config/zones' },
    { method: 'GET', path: '/api/config/versions', token: orgToken, desc: 'GET /api/config/versions' },
  ];

  for (const t of docTests) {
    const res = await request(t.method, t.path, t.body, t.token);
    if (res.status === 404) {
      console.log(`\n[404] ${t.desc}: ❌ 文档接口不存在！`);
      allPassed = false;
    } else {
      console.log(`[${res.status}] ${t.desc}: ✅`);
    }
  }

  // 验证错误码
  console.log('\n--- 验证错误码 ---');

  // 10001: 缺少必填字段
  const missingRes = await request('POST', '/api/applications', {
    applicant_type: 'visitor'
  });
  console.log(`\n缺少必填字段: code=${missingRes.body.code} (预期 10001) ${missingRes.body.code === 10001 ? '✅' : '❌'}`);
  allPassed &= (missingRes.body.code === 10001);

  // 10003: 重复身份证
  const dupRes = await request('POST', '/api/applications', {
    applicant_type: 'visitor',
    name: '重复身份证',
    id_card: todayIdCard,
    phone: '13800138999',
    time_slot_ids: ['SLOT-TODAY'],
    zone_ids: ['ZONE-A']
  });
  console.log(`重复身份证: code=${dupRes.body.code} (预期 10003) ${dupRes.body.code === 10003 ? '✅' : '❌'}`);
  allPassed &= (dupRes.body.code === 10003);

  // 40004: 展商越权审批
  const exhLogin = await request('POST', '/api/auth/login', {
    username: 'exhibitor_001', password: 'exhibitor123'
  });
  const exhToken = exhLogin.body.data.token;
  // 先以主办方身份提交一个 EXHIBITOR-002 的申请
  const app2 = await request('POST', '/api/applications', {
    applicant_type: 'visitor',
    name: '越权测试',
    id_card: '310101199001017777',
    phone: '13801387777',
    company: '越权测试公司',
    exhibitor_id: 'EXHIBITOR-002',
    time_slot_ids: ['SLOT-TODAY'],
    zone_ids: ['ZONE-A']
  });
  if (app2.status !== 200 || !app2.body.data) {
    console.log(`展商越权测试前置失败: [${app2.status}] ${app2.body.message || '未知错误'}`);
    console.log('详细错误:', JSON.stringify(app2.body, null, 2));
    allPassed = false;
  } else {
    const unauthRes = await request('PUT', `/api/approvals/${app2.body.data.id}`, {
      status: 'approved'
    }, exhToken);
    console.log(`展商越权审批: code=${unauthRes.body.code} (预期 40004) ${unauthRes.body.code === 40004 ? '✅' : '❌'}`);
    allPassed &= (unauthRes.body.code === 40004);
  }

  // 50003: 时段过期 - 需要先创建一个包含过期时段(SLOT-001)和有效时段(SLOT-TODAY)的证件
  const app3 = await request('POST', '/api/applications', {
    applicant_type: 'visitor',
    name: '时段过期测试',
    id_card: '310101199001016666',
    phone: '13801386666',
    company: '时段过期测试公司',
    time_slot_ids: ['SLOT-001', 'SLOT-TODAY'],
    zone_ids: ['ZONE-A']
  });
  if (app3.status !== 200 || !app3.body.data) {
    console.log(`时段过期测试前置失败: [${app3.status}] ${app3.body.message || '未知错误'}`);
    console.log('详细错误:', JSON.stringify(app3.body, null, 2));
    allPassed = false;
  } else {
  await request('PUT', `/api/approvals/${app3.body.data.id}`, {
    status: 'approved', comment: '通过'
  }, orgToken);
  const make3 = await request('POST', '/api/certificates/make', {
    application_id: app3.body.data.id
  }, cardToken);
  const certNo3 = make3.body.data.certificate_no;
  // 先用有效时段入场一次，确保证件有效
  await request('POST', '/api/access/entry', {
    certificate_number: certNo3,
    zone_id: 'ZONE-A',
    gate_no: 'A1',
    time_slot_id: 'SLOT-TODAY'
  }, secToken);
  await request('POST', '/api/access/exit', {
    certificate_number: certNo3,
    zone_id: 'ZONE-A',
    gate_no: 'A1'
  }, secToken);
  // 现在尝试用过期时段 SLOT-001 入场，应该返回 50003
  const expiredEntry = await request('POST', '/api/access/entry', {
    certificate_number: certNo3,
    zone_id: 'ZONE-A',
    gate_no: 'A1',
    time_slot_id: 'SLOT-001'
  }, secToken);
  console.log(`时段过期入场: code=${expiredEntry.body.code} (预期 50003) ${expiredEntry.body.code === 50003 ? '✅' : '❌'}`);
  allPassed &= (expiredEntry.body.code === 50003);
  }

  // 20002: 冻结证件刷入
  await request('PUT', `/api/certificates/${certNo}/freeze`, { reason: '测试' }, orgToken);
  const frozenEntry = await request('POST', '/api/access/entry', {
    certificate_number: certNo,
    zone_id: 'ZONE-A',
    gate_no: 'A1'
  }, secToken);
  console.log(`冻结证件刷入: code=${frozenEntry.body.code} (预期 20002) ${frozenEntry.body.code === 20002 ? '✅' : '❌'}`);
  allPassed &= (frozenEntry.body.code === 20002);

  console.log('\n========================================');
  console.log(`  DOCS VERIFICATION: ${allPassed ? '✅ ALL PASSED' : '❌ SOME FAILED'}`);
  console.log('========================================\n');

  if (!allPassed) process.exit(1);
}

main().catch(console.error);
