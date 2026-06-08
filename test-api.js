const http = require('http');

function request(method, path, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'localhost',
      port: 3000,
      path: `/api${path}`,
      method: method,
      headers: {
        'Content-Type': 'application/json'
      }
    };
    if (token) options.headers['Authorization'] = `Bearer ${token}`;

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          resolve({ status: res.statusCode, body: parsed });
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

async function test() {
  console.log('========================================');
  console.log('  SCENARIO 1: Main Flow Test');
  console.log('========================================\n');

  // Step 1: Login
  console.log('--- Step 1: Login ---');
  const orgRes = await request('POST', '/auth/login', { username: 'organizer_admin', password: 'organizer123' });
  console.log(`[${orgRes.status}] Organizer login:`, JSON.stringify(orgRes.body, null, 2));
  const orgToken = orgRes.body.data.token;

  const exhRes = await request('POST', '/auth/login', { username: 'exhibitor_001', password: 'exhibitor123' });
  console.log(`[${exhRes.status}] Exhibitor login:`, JSON.stringify(exhRes.body, null, 2));
  const exhToken = exhRes.body.data.token;

  const secRes = await request('POST', '/auth/login', { username: 'security_001', password: 'security123' });
  console.log(`[${secRes.status}] Security login:`, JSON.stringify(secRes.body, null, 2));
  const secToken = secRes.body.data.token;

  const cmRes = await request('POST', '/auth/login', { username: 'cardmaker_001', password: 'cardmaker123' });
  console.log(`[${cmRes.status}] Cardmaker login:`, JSON.stringify(cmRes.body, null, 2));
  const cmToken = cmRes.body.data.token;

  // Step 2: Submit application
  console.log('\n--- Step 2: Submit application ---');
  const appBody = {
    applicant_type: 'visitor',
    name: 'Zhang San',
    id_card: '310101199001011234',
    phone: '13800138001',
    company: 'Test Company',
    exhibitor_id: 'EXHIBITOR-001',
    zone_ids: ['ZONE-A'],
    time_slot_ids: ['SLOT-001', 'SLOT-002']
  };
  const appRes = await request('POST', '/applications', appBody);
  console.log(`[${appRes.status}] Submit application:`, JSON.stringify(appRes.body, null, 2));
  const appId = appRes.body.data.id;

  // Step 3: Approve
  console.log('\n--- Step 3: Approve ---');
  const approveBody = { status: 'approved', comment: 'Approved' };
  const approveRes = await request('PUT', `/approvals/${appId}`, approveBody, exhToken);
  console.log(`[${approveRes.status}] Approve:`, JSON.stringify(approveRes.body, null, 2));

  // Step 4: Make certificate
  console.log('\n--- Step 4: Make certificate ---');
  const makeBody = { application_id: appId, certificate_number: 'CERT-2024-00001' };
  const makeRes = await request('POST', '/certificates/make', makeBody, cmToken);
  console.log(`[${makeRes.status}] Make certificate:`, JSON.stringify(makeRes.body, null, 2));
  const certId = makeRes.body.data.id;
  const certNo = makeRes.body.data.certificate_no;

  // Step 5: Entry
  console.log('\n--- Step 5: Entry check ---');
  const entryBody = { certificate_number: certNo, zone_id: 'ZONE-A', time_slot_id: 'SLOT-001' };
  const entryRes = await request('POST', '/access/entry', entryBody, secToken);
  console.log(`[${entryRes.status}] Entry:`, JSON.stringify(entryRes.body, null, 2));

  // Step 6: Exit
  console.log('\n--- Step 6: Exit check ---');
  const exitBody = { certificate_number: certNo, zone_id: 'ZONE-A' };
  const exitRes = await request('POST', '/access/exit', exitBody, secToken);
  console.log(`[${exitRes.status}] Exit:`, JSON.stringify(exitRes.body, null, 2));

  // Step 7: Query audit logs
  console.log('\n--- Step 7: Query audit logs ---');
  const auditRes = await request('GET', '/audit/logs?type=entry', null, orgToken);
  console.log(`[${auditRes.status}] Audit logs:`, JSON.stringify(auditRes.body, null, 2));

  // Step 8: Export anomalies
  console.log('\n--- Step 8: Export anomalies ---');
  const exportRes = await request('GET', '/audit/export-anomalies', null, orgToken);
  console.log(`[${exportRes.status}] Export anomalies:`, JSON.stringify(exportRes.body, null, 2));

  console.log('\n========================================');
  console.log('  SCENARIO 2: Edge Case Tests');
  console.log('========================================\n');

  // Test 1: Duplicate ID card
  console.log('--- Test 1: Duplicate ID card ---');
  const dupRes = await request('POST', '/applications', appBody);
  console.log(`[${dupRes.status}] Duplicate ID:`, JSON.stringify(dupRes.body, null, 2));

  // Test 2: Missing fields
  console.log('\n--- Test 2: Missing required fields ---');
  const badRes = await request('POST', '/applications', { name: 'Li Si' });
  console.log(`[${badRes.status}] Missing fields:`, JSON.stringify(badRes.body, null, 2));

  // Test 3: Unauthorized approval
  console.log('\n--- Test 3: Exhibitor unauthorized approval ---');
  const app2Body = {
    applicant_type: 'visitor',
    name: 'Wang Wu',
    id_card: '310101199001011235',
    phone: '13800138002',
    company: 'Another Company',
    exhibitor_id: 'EXHIBITOR-002',
    zone_ids: ['ZONE-A'],
    time_slot_ids: ['SLOT-001']
  };
  const app2Res = await request('POST', '/applications', app2Body);
  console.log(`[${app2Res.status}] Submit app 2:`, JSON.stringify(app2Res.body, null, 2));
  const app2Id = app2Res.body.data.id;

  const badApproveRes = await request('PUT', `/approvals/${app2Id}`, approveBody, exhToken);
  console.log(`[${badApproveRes.status}] Unauthorized approve:`, JSON.stringify(badApproveRes.body, null, 2));

  // Test 4: Frozen certificate entry
  console.log('\n--- Test 4: Frozen certificate entry ---');
  const freezeRes = await request('PUT', `/certificates/${certId}/freeze`, { reason: 'Security check' }, orgToken);
  console.log(`[${freezeRes.status}] Freeze:`, JSON.stringify(freezeRes.body, null, 2));

  const badEntryBody = { certificate_number: certNo, zone_id: 'ZONE-A', time_slot_id: 'SLOT-001' };
  const badEntryRes = await request('POST', '/access/entry', badEntryBody, secToken);
  console.log(`[${badEntryRes.status}] Frozen entry:`, JSON.stringify(badEntryRes.body, null, 2));

  // Test 5: Restore and check history
  console.log('\n--- Test 5: Restore and check history ---');
  const restoreRes = await request('PUT', `/certificates/${certId}/restore`, { reason: 'Check passed' }, orgToken);
  console.log(`[${restoreRes.status}] Restore:`, JSON.stringify(restoreRes.body, null, 2));

  const historyRes = await request('GET', `/certificates/${certId}/history`, null, orgToken);
  console.log(`[${historyRes.status}] History:`, JSON.stringify(historyRes.body, null, 2));

  console.log('\n========================================');
  console.log('  SCENARIO 3: Config Management');
  console.log('========================================\n');

  const venuesRes = await request('GET', '/config/venues', null, orgToken);
  console.log(`[${venuesRes.status}] Venues:`, JSON.stringify(venuesRes.body, null, 2));

  const zonesRes = await request('GET', '/config/zones', null, orgToken);
  console.log(`[${zonesRes.status}] Zones:`, JSON.stringify(zonesRes.body, null, 2));

  console.log('\n========================================');
  console.log('  ALL TESTS COMPLETED');
  console.log('========================================');
}

test().catch(console.error);
