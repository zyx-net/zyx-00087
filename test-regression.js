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

function logResult(desc, status, body, expectedCode = null) {
  const ok = expectedCode === null ? (status < 400) : (body.code === expectedCode);
  console.log(`[${status}] ${desc}: ${ok ? '✅' : '❌'}`);
  if (!ok) {
    console.log('  Expected code:', expectedCode);
    console.log('  Actual code:', body.code);
    console.log('  Body:', JSON.stringify(body, null, 2).slice(0, 300));
  }
  return ok;
}

async function main() {
  console.log('========================================');
  console.log('  REGRESSION TESTS');
  console.log('========================================\n');

  let passed = 0;
  let failed = 0;

  // --- Step 1: Login ---
  console.log('--- Step 1: Login ---');
  const orgLogin = await request('POST', '/api/auth/login', {
    username: 'organizer_admin', password: 'organizer123'
  });
  const orgToken = orgLogin.body.data.token;
  if (logResult('Organizer login', orgLogin.status, orgLogin.body, 0)) passed++; else failed++;

  const secLogin = await request('POST', '/api/auth/login', {
    username: 'security_001', password: 'security123'
  });
  const secToken = secLogin.body.data.token;
  if (logResult('Security login', secLogin.status, secLogin.body, 0)) passed++; else failed++;

  const cardLogin = await request('POST', '/api/auth/login', {
    username: 'cardmaker_001', password: 'cardmaker123'
  });
  const cardToken = cardLogin.body.data.token;
  if (logResult('Cardmaker login', cardLogin.status, cardLogin.body, 0)) passed++; else failed++;

  // --- Step 2: Reload config (pick up new SLOT-TODAY) ---
  console.log('\n--- Step 2: Reload config ---');
  const reloadRes = await request('POST', '/api/config/reload', { config_type: 'venues' }, orgToken);
  if (logResult('Reload venues config', reloadRes.status, reloadRes.body, 0)) passed++; else failed++;

  const venuesRes = await request('GET', '/api/config/venues');
  if (logResult('Get venues (v2)', venuesRes.status, venuesRes.body, 0) &&
      venuesRes.body.data.version === 2) passed++;
  else { failed++; console.log('  Expected version: 2'); }

  // --- Step 3: Test 1 - Expired time slot rejection (旧问题复现) ---
  console.log('\n--- Test 1: Expired time slot rejection ---');
  const randId = Math.floor(Math.random() * 1000);
  const idCard1 = `31010119900101${(1000 + randId).toString().slice(-4)}`;

  const app1 = await request('POST', '/api/applications', {
    applicant_type: 'visitor',
    name: 'Expired Test',
    id_card: idCard1,
    phone: '13800138000',
    company: 'Test',
    time_slot_ids: ['SLOT-001'],
    zone_ids: ['ZONE-A']
  });
  if (app1.body.code !== 0) {
    console.log('Submit app failed:', JSON.stringify(app1.body, null, 2));
    process.exit(1);
  }
  const appId1 = app1.body.data.id;
  if (logResult('Submit app with SLOT-001 (2024-06-15)', app1.status, app1.body, 0)) passed++; else failed++;

  const appr1 = await request('PUT', `/api/approvals/${appId1}`, {
    status: 'approved', comment: 'OK'
  }, orgToken);
  if (logResult('Approve app 1', appr1.status, appr1.body, 0)) passed++; else failed++;

  const make1 = await request('POST', '/api/certificates/make', {
    application_id: appId1
  }, cardToken);
  if (make1.body.code !== 0) {
    console.log('Make cert failed:', JSON.stringify(make1.body, null, 2));
    process.exit(1);
  }
  const certNo1 = make1.body.data.certificate_no;
  if (logResult('Make cert 1', make1.status, make1.body, 0)) passed++; else failed++;

  const entry1 = await request('POST', '/api/access/entry', {
    certificate_number: certNo1,
    zone_id: 'ZONE-A',
    gate_no: 'A1'
  }, secToken);
  if (logResult('Entry with expired cert (valid_from 2024-06-15)', entry1.status, entry1.body, 20004)) passed++;
  else failed++;

  // --- Test 1b: Time slot expired but cert is valid ---
  console.log('\n--- Test 1b: Cert valid but slot expired ---');
  const idCard1b = `31010119900101${(1000 + randId + 9).toString().slice(-4)}`;
  const app1b = await request('POST', '/api/applications', {
    applicant_type: 'visitor',
    name: 'Slot Expired Test',
    id_card: idCard1b,
    phone: '13800138009',
    company: 'Test',
    time_slot_ids: ['SLOT-001', 'SLOT-TODAY'],
    zone_ids: ['ZONE-A']
  });
  if (app1b.body.code !== 0) { console.log('Submit app 1b failed:', JSON.stringify(app1b.body)); process.exit(1); }
  const appId1b = app1b.body.data.id;
  if (logResult('Submit app with SLOT-001+SLOT-TODAY', app1b.status, app1b.body, 0)) passed++; else failed++;

  await request('PUT', `/api/approvals/${appId1b}`, { status: 'approved' }, orgToken);
  const make1b = await request('POST', '/api/certificates/make', { application_id: appId1b }, cardToken);
  const certNo1b = make1b.body.data.certificate_no;
  if (logResult('Make cert (valid: 2024-06-15 to 2026-06-08)', make1b.status, make1b.body, 0)) passed++; else failed++;

  const entry1b = await request('POST', '/api/access/entry', {
    certificate_number: certNo1b,
    zone_id: 'ZONE-A',
    gate_no: 'A1',
    time_slot_id: 'SLOT-001'
  }, secToken);
  if (logResult('Entry with SLOT-001 (expired slot)', entry1b.status, entry1b.body, 50003)) passed++;
  else failed++;

  // --- Step 4: Test 2 - Certificate validity period check ---
  console.log('\n--- Test 2: Certificate validity period check ---');
  const idCard2 = `31010119900101${(1000 + randId + 1).toString().slice(-4)}`;
  const app2 = await request('POST', '/api/applications', {
    applicant_type: 'visitor',
    name: 'Validity Test',
    id_card: idCard2,
    phone: '13800138001',
    company: 'Test',
    time_slot_ids: ['SLOT-TODAY'],
    zone_ids: ['ZONE-A']
  });
  if (app2.body.code !== 0) {
    console.log('Submit app 2 failed:', JSON.stringify(app2.body, null, 2));
    process.exit(1);
  }
  const appId2 = app2.body.data.id;
  await request('PUT', `/api/approvals/${appId2}`, {
    status: 'approved', comment: 'OK'
  }, orgToken);
  const make2 = await request('POST', '/api/certificates/make', {
    application_id: appId2
  }, cardToken);
  if (make2.body.code !== 0) {
    console.log('Make cert 2 failed:', JSON.stringify(make2.body, null, 2));
    process.exit(1);
  }
  const certNo2 = make2.body.data.certificate_no;
  if (logResult('Make cert with valid slot', make2.status, make2.body, 0)) passed++; else failed++;

  const entry2 = await request('POST', '/api/access/entry', {
    certificate_number: certNo2,
    zone_id: 'ZONE-A',
    gate_no: 'A1',
    time_slot_id: 'SLOT-TODAY'
  }, secToken);
  if (logResult('Entry with valid slot (SLOT-TODAY)', entry2.status, entry2.body, 0)) passed++;
  else failed++;

  await request('POST', '/api/access/exit', {
    certificate_number: certNo2, zone_id: 'ZONE-A', gate_no: 'A1'
  }, secToken);

  // --- Step 5: Test 3 - Document API accessibility ---
  console.log('\n--- Test 3: Document API accessibility (no 404) ---');

  const docTests = [
    { method: 'GET', path: '/api/health', token: null, desc: 'Health check' },
    { method: 'GET', path: '/api/auth/me', token: orgToken, desc: 'GET /api/auth/me' },
    { method: 'GET', path: '/api/applications', token: orgToken, desc: 'GET /api/applications' },
    { method: 'GET', path: '/api/applications/1', token: orgToken, desc: 'GET /api/applications/:id' },
    { method: 'GET', path: '/api/certificates', token: orgToken, desc: 'GET /api/certificates' },
    { method: 'GET', path: `/api/certificates/${certNo2}`, token: orgToken, desc: 'GET /api/certificates/:id' },
    { method: 'GET', path: `/api/certificates/${certNo2}/history`, token: orgToken, desc: 'GET /api/certificates/:id/history' },
    { method: 'GET', path: '/api/access/records', token: orgToken, desc: 'GET /api/access/records' },
    { method: 'GET', path: '/api/audit/logs', token: orgToken, desc: 'GET /api/audit/logs' },
    { method: 'GET', path: '/api/audit/exceptions', token: orgToken, desc: 'GET /api/audit/exceptions' },
    { method: 'GET', path: '/api/audit/export-anomalies', token: orgToken, desc: 'GET /api/audit/export-anomalies' },
    { method: 'GET', path: '/api/config/zones', token: null, desc: 'GET /api/config/zones' },
    { method: 'GET', path: '/api/config/versions', token: orgToken, desc: 'GET /api/config/versions' },
    { method: 'PUT', path: `/api/certificates/${certNo2}/freeze`, token: orgToken, body: { reason: 'test' }, desc: 'PUT /api/certificates/:id/freeze' },
    { method: 'PUT', path: `/api/certificates/${certNo2}/restore`, token: orgToken, body: { reason: 'test' }, desc: 'PUT /api/certificates/:id/restore' },
  ];

  for (const t of docTests) {
    const res = await request(t.method, t.path, t.body, t.token);
    if (res.status !== 404) {
      console.log(`[${res.status}] ${t.desc}: ✅`);
      passed++;
    } else {
      console.log(`[${res.status}] ${t.desc}: ❌ 404 NOT FOUND`);
      failed++;
    }
  }

  // --- Step 6: Verify error codes, audit logs, export are intact ---
  console.log('\n--- Step 6: Verify error codes, audit, export not affected ---');

  const auditRes = await request('GET', '/api/audit/logs?page=1&pageSize=20', null, orgToken);
  if (auditRes.body.data && auditRes.body.data.total > 0) {
    console.log(`[${auditRes.status}] Audit logs exist (${auditRes.body.data.total} records): ✅`);
    passed++;
  } else { failed++; console.log('  No audit logs found'); }

  const exportRes = await request('GET', '/api/audit/export-anomalies', null, orgToken);
  if (exportRes.body.code === 0 && exportRes.body.data.file_name) {
    console.log(`[${exportRes.status}] Export anomalies works (file: ${exportRes.body.data.file_name}): ✅`);
    passed++;
  } else { failed++; console.log('  Export failed'); }

  // Verify error codes for existing edge cases still work
  const dupApp = await request('POST', '/api/applications', {
    applicant_type: 'visitor',
    name: 'Duplicate',
    id_card: idCard1,
    phone: '13800138999',
    time_slot_ids: ['SLOT-001'],
    zone_ids: ['ZONE-A']
  });
  if (logResult('Duplicate ID card rejection', dupApp.status, dupApp.body, 10003)) passed++;
  else failed++;

  const missingApp = await request('POST', '/api/applications', {
    applicant_type: 'visitor'
  });
  if (logResult('Missing fields rejection', missingApp.status, missingApp.body, 10001)) passed++;
  else failed++;

  // --- Summary ---
  console.log('\n========================================');
  console.log(`  TESTS COMPLETED: ${passed} passed, ${failed} failed`);
  console.log('========================================');

  if (failed > 0) process.exit(1);
}

main().catch(console.error);
