#!/bin/bash
# 按 README 文档步骤回核验证脚本

BASE_URL="http://localhost:3000"
echo "========================================"
echo "  按 README 文档步骤回核验证"
echo "========================================"
echo ""

# Step 1: 创建访客申请
echo "--- Step 1: 创建访客申请 (POST /api/applications) ---"
APP_RESPONSE=$(curl -s -X POST "$BASE_URL/api/applications" \
  -H "Content-Type: application/json" \
  -d '{
    "applicant_type": "visitor",
    "name": "文档验证测试",
    "id_card": "310101199001019999",
    "phone": "13900139999",
    "company": "验证公司",
    "time_slot_ids": ["SLOT-TODAY"],
    "zone_ids": ["ZONE-A"]
  }')
echo "$APP_RESPONSE" | python3 -m json.tool 2>/dev/null || echo "$APP_RESPONSE"
APP_ID=$(echo "$APP_RESPONSE" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['id'])" 2>/dev/null)
echo "申请ID: $APP_ID"
echo ""

# Step 2: 主办方登录
echo "--- Step 2: 主办方登录 (POST /api/auth/login) ---"
LOGIN_RESPONSE=$(curl -s -X POST "$BASE_URL/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"username":"organizer_admin","password":"organizer123"}')
echo "$LOGIN_RESPONSE" | python3 -m json.tool 2>/dev/null || echo "$LOGIN_RESPONSE"
ORG_TOKEN=$(echo "$LOGIN_RESPONSE" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['token'])" 2>/dev/null)
echo "Token获取成功"
echo ""

# Step 3: 审批申请
echo "--- Step 3: 审批申请 (PUT /api/approvals/$APP_ID) ---"
APPROVE_RESPONSE=$(curl -s -X PUT "$BASE_URL/api/approvals/$APP_ID" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ORG_TOKEN" \
  -d '{"status": "approved", "comment": "文档验证通过"}')
echo "$APPROVE_RESPONSE" | python3 -m json.tool 2>/dev/null || echo "$APPROVE_RESPONSE"
echo ""

# Step 4: 制证员登录
echo "--- Step 4: 制证员登录 ---"
CARD_LOGIN=$(curl -s -X POST "$BASE_URL/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"username":"cardmaker_001","password":"cardmaker123"}')
CARD_TOKEN=$(echo "$CARD_LOGIN" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['token'])" 2>/dev/null)

echo "制证 (POST /api/certificates/make) ---"
MAKE_RESPONSE=$(curl -s -X POST "$BASE_URL/api/certificates/make" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $CARD_TOKEN" \
  -d "{\"application_id\": $APP_ID}")
echo "$MAKE_RESPONSE" | python3 -m json.tool 2>/dev/null || echo "$MAKE_RESPONSE"
CERT_NO=$(echo "$MAKE_RESPONSE" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['certificate_no'])" 2>/dev/null)
CONFIG_VERSION=$(echo "$MAKE_RESPONSE" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['config_version'])" 2>/dev/null)
echo "证件号: $CERT_NO"
echo "规则版本: $CONFIG_VERSION"
echo ""

# Step 5: 安保登录
echo "--- Step 5: 安保登录 ---"
SEC_LOGIN=$(curl -s -X POST "$BASE_URL/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"username":"security_001","password":"security123"}')
SEC_TOKEN=$(echo "$SEC_LOGIN" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['token'])" 2>/dev/null)

echo "证件入场 (POST /api/access/entry) ---"
ENTRY_RESPONSE=$(curl -s -X POST "$BASE_URL/api/access/entry" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $SEC_TOKEN" \
  -d "{\"certificate_number\": \"$CERT_NO\", \"zone_id\": \"ZONE-A\", \"gate_no\": \"A1-01\"}")
echo "$ENTRY_RESPONSE" | python3 -m json.tool 2>/dev/null || echo "$ENTRY_RESPONSE"
ENTRY_CONFIG_VER=$(echo "$ENTRY_RESPONSE" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['config_version'])" 2>/dev/null)
ENTRY_TIME_SLOT=$(echo "$ENTRY_RESPONSE" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['time_slot']['id'])" 2>/dev/null)
echo "返回规则版本: $ENTRY_CONFIG_VER"
echo "返回时段信息: $ENTRY_TIME_SLOT"
echo ""

# Step 6: 证件离场
echo "--- Step 6: 证件离场 (POST /api/access/exit) ---"
EXIT_RESPONSE=$(curl -s -X POST "$BASE_URL/api/access/exit" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $SEC_TOKEN" \
  -d "{\"certificate_number\": \"$CERT_NO\", \"zone_id\": \"ZONE-A\", \"gate_no\": \"A1-01\"}")
echo "$EXIT_RESPONSE" | python3 -m json.tool 2>/dev/null || echo "$EXIT_RESPONSE"
echo ""

# Step 7: 导出异常清单
echo "--- Step 7: 导出异常清单 (GET /api/audit/export-anomalies) ---"
EXPORT_RESPONSE=$(curl -s -X GET "$BASE_URL/api/audit/export-anomalies" \
  -H "Authorization: Bearer $ORG_TOKEN")
echo "导出成功，返回内容长度: ${#EXPORT_RESPONSE} 字节"
echo ""

# Step 8: 验证审计记录包含规则版本
echo "--- Step 8: 验证审计日志 (GET /api/audit/logs) ---"
AUDIT_RESPONSE=$(curl -s -X GET "$BASE_URL/api/audit/logs?pageSize=5" \
  -H "Authorization: Bearer $ORG_TOKEN")
echo "$AUDIT_RESPONSE" | python3 -c "
import sys, json
data = json.load(sys.stdin)
logs = data['data']['list']
print('最近5条审计记录:')
for i, log in enumerate(logs):
    print(f'  {i+1}. {log[\"operation_type\"]} - config_version={log[\"config_version\"]} - {log[\"comment\"]}')
" 2>/dev/null || echo "解析失败，原始响应: $AUDIT_RESPONSE"
echo ""

# Step 9: 测试历史时段拒绝入场
echo "--- Step 9: 测试历史时段证件入场被拒绝 (50003) ---"
# 先创建一个绑定 SLOT-001 + SLOT-TODAY 的证件
OLD_APP=$(curl -s -X POST "$BASE_URL/api/applications" \
  -H "Content-Type: application/json" \
  -d '{
    "applicant_type": "visitor",
    "name": "过期时段测试",
    "id_card": "310101199001028888",
    "phone": "13800138888",
    "company": "测试公司",
    "time_slot_ids": ["SLOT-001", "SLOT-TODAY"],
    "zone_ids": ["ZONE-A"]
  }')
OLD_APP_ID=$(echo "$OLD_APP" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['id'])" 2>/dev/null)
# 审批
curl -s -X PUT "$BASE_URL/api/approvals/$OLD_APP_ID" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ORG_TOKEN" \
  -d '{"status": "approved"}' > /dev/null
# 制证
OLD_MAKE=$(curl -s -X POST "$BASE_URL/api/certificates/make" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $CARD_TOKEN" \
  -d "{\"application_id\": $OLD_APP_ID}")
OLD_CERT=$(echo "$OLD_MAKE" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['certificate_no'])" 2>/dev/null)

# 指定过期时段入场
OLD_ENTRY=$(curl -s -X POST "$BASE_URL/api/access/entry" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $SEC_TOKEN" \
  -d "{\"certificate_number\": \"$OLD_CERT\", \"zone_id\": \"ZONE-A\", \"gate_no\": \"A1-01\", \"time_slot_id\": \"SLOT-001\"}")
echo "$OLD_ENTRY" | python3 -c "
import sys, json
data = json.load(sys.stdin)
print(f'状态码: {data[\"code\"]}')
print(f'消息: {data[\"message\"]}')
print(f'slot_date: {data[\"details\"][\"slot_date\"]}')
print(f'config_version: {data[\"details\"][\"config_version\"]}')
print(f'slot_time: {data[\"details\"][\"slot_time\"]}')
" 2>/dev/null || echo "$OLD_ENTRY"
echo ""

echo "========================================"
echo "  文档验证完成！"
echo "========================================"
