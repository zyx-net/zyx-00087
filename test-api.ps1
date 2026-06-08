$baseUrl = "http://localhost:3000"
$headers = @{"Content-Type" = "application/json"}

function Test-Endpoint {
    param($method, $url, $body = $null, $authHeader = $null, $description = "")
    try {
        $splat = @{
            Uri = "$baseUrl$url"
            Method = $method
            Headers = $headers.Clone()
        }
        if ($authHeader) { $splat.Headers["Authorization"] = $authHeader }
        if ($body) { $splat.Body = ($body | ConvertTo-Json -Depth 10) }
        $response = Invoke-RestMethod @splat
        Write-Host "[SUCCESS] $description" -ForegroundColor Green
        Write-Host "  $method $url"
        Write-Host "  Response: $($response | ConvertTo-Json -Depth 10)"
        return $response
    } catch {
        $errorMsg = $_.Exception.Message
        if ($_.Exception.Response) {
            $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
            $errorMsg = $reader.ReadToEnd()
        }
        Write-Host "[FAILED]  $description" -ForegroundColor Red
        Write-Host "  $method $url"
        Write-Host "  Error: $errorMsg"
        return $null
    }
    Write-Host ""
}

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  SCENARIO 1: Main Flow Test" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

Write-Host "--- Step 1: Login and get tokens ---" -ForegroundColor Yellow
$orgBody = @{username="organizer_admin"; password="organizer123"}
$orgToken = (Test-Endpoint "POST" "/api/auth/login" $orgBody $null "Organizer login").data.token
$orgAuth = "Bearer $orgToken"
Write-Host ""

$exhBody = @{username="exhibitor_001"; password="exhibitor123"}
$exhToken = (Test-Endpoint "POST" "/api/auth/login" $exhBody $null "Exhibitor login").data.token
$exhAuth = "Bearer $exhToken"
Write-Host ""

$secBody = @{username="security_001"; password="security123"}
$secToken = (Test-Endpoint "POST" "/api/auth/login" $secBody $null "Security login").data.token
$secAuth = "Bearer $secToken"
Write-Host ""

$cmBody = @{username="cardmaker_001"; password="cardmaker123"}
$cmToken = (Test-Endpoint "POST" "/api/auth/login" $cmBody $null "Cardmaker login").data.token
$cmAuth = "Bearer $cmToken"
Write-Host ""

Write-Host "--- Step 2: Visitor submits application ---" -ForegroundColor Yellow
$appBody = @{
    applicant_type = "visitor"
    name = "Zhang San"
    id_card = "310101199001011234"
    phone = "13800138001"
    company = "Test Company"
    exhibitor_id = "EXHIBITOR-001"
    zone_ids = @("ZONE-A")
    time_slot_ids = @("SLOT-001", "SLOT-002")
}
$appId = (Test-Endpoint "POST" "/api/applications" $appBody $null "Submit application").data.id
Write-Host ""

Write-Host "--- Step 3: Exhibitor approves ---" -ForegroundColor Yellow
$approveBody = @{status="approved"; comment="Approved"}
Test-Endpoint "PUT" "/api/approvals/$appId" $approveBody $exhAuth "Approve application"
Write-Host ""

Write-Host "--- Step 4: Cardmaker makes certificate ---" -ForegroundColor Yellow
$makeBody = @{application_id=$appId; certificate_number="CERT-2024-00001"}
$certId = (Test-Endpoint "POST" "/api/certificates/make" $makeBody $cmAuth "Make certificate").data.id
Write-Host ""

Write-Host "--- Step 5: Security entry check ---" -ForegroundColor Yellow
$entryBody = @{certificate_number="CERT-2024-00001"; zone_id="ZONE-A"; time_slot_id="SLOT-001"}
Test-Endpoint "POST" "/api/access/entry" $entryBody $secAuth "Entry check"
Write-Host ""

Write-Host "--- Step 6: Security exit check ---" -ForegroundColor Yellow
$exitBody = @{certificate_number="CERT-2024-00001"; zone_id="ZONE-A"}
Test-Endpoint "POST" "/api/access/exit" $exitBody $secAuth "Exit check"
Write-Host ""

Write-Host "--- Step 7: Query audit logs ---" -ForegroundColor Yellow
Test-Endpoint "GET" "/api/audit/logs?type=entry" $null $orgAuth "Query entry logs"
Write-Host ""

Write-Host "--- Step 8: Export anomalies ---" -ForegroundColor Yellow
Test-Endpoint "GET" "/api/audit/export-anomalies" $null $orgAuth "Export anomalies"
Write-Host ""

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  SCENARIO 2: Edge Case Tests" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

Write-Host "--- Test 1: Duplicate ID card ---" -ForegroundColor Yellow
Test-Endpoint "POST" "/api/applications" $appBody $null "Duplicate ID card application"
Write-Host ""

Write-Host "--- Test 2: Missing required fields ---" -ForegroundColor Yellow
$badApp = @{name="Li Si"}
Test-Endpoint "POST" "/api/applications" $badApp $null "Application with missing fields"
Write-Host ""

Write-Host "--- Test 3: Exhibitor unauthorized approval ---" -ForegroundColor Yellow
$appBody2 = @{
    applicant_type = "visitor"
    name = "Wang Wu"
    id_card = "310101199001011235"
    phone = "13800138002"
    company = "Another Company"
    exhibitor_id = "EXHIBITOR-002"
    zone_ids = @("ZONE-A")
    time_slot_ids = @("SLOT-001")
}
$appId2 = (Test-Endpoint "POST" "/api/applications" $appBody2 $null "Submit another application").data.id
Test-Endpoint "PUT" "/api/approvals/$appId2" $approveBody $exhAuth "Exhibitor 001 tries to approve Exhibitor 002's application"
Write-Host ""

Write-Host "--- Test 4: Frozen certificate entry ---" -ForegroundColor Yellow
Test-Endpoint "PUT" "/api/certificates/$certId/freeze" @{reason="Security check"} $orgAuth "Freeze certificate"
$badEntry = @{certificate_number="CERT-2024-00001"; zone_id="ZONE-A"; time_slot_id="SLOT-001"}
Test-Endpoint "POST" "/api/access/entry" $badEntry $secAuth "Try to enter with frozen certificate"
Write-Host ""

Write-Host "--- Test 5: Restore certificate and check history ---" -ForegroundColor Yellow
Test-Endpoint "PUT" "/api/certificates/$certId/restore" @{reason="Check passed"} $orgAuth "Restore certificate"
Test-Endpoint "GET" "/api/certificates/$certId/history" $null $orgAuth "Check certificate status history"
Write-Host ""

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  SCENARIO 3: Config Management Test" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

Write-Host "--- Get venues config ---" -ForegroundColor Yellow
Test-Endpoint "GET" "/api/config/venues" $null $orgAuth "Get venues configuration"
Write-Host ""

Write-Host "--- Get zones config ---" -ForegroundColor Yellow
Test-Endpoint "GET" "/api/config/zones" $null $orgAuth "Get zones configuration"
Write-Host ""

Write-Host "========================================" -ForegroundColor Green
Write-Host "  ALL TESTS COMPLETED" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
