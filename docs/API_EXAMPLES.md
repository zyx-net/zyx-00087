# 展会证件管理系统 - 接口示例文档

> 基础地址: `http://localhost:3000/api`
> 所有需要认证的接口需在Header中携带: `Authorization: Bearer <token>`

---

## 1. 认证接口

### 1.1 登录
```bash
# Request
POST /api/auth/login
Content-Type: application/json

{
  "username": "organizer_admin",
  "password": "organizer123"
}

# Response (200 OK)
{
  "code": 0,
  "message": "登录成功",
  "data": {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "user": {
      "id": 1,
      "username": "organizer_admin",
      "role": "organizer",
      "name": "张主办方",
      "exhibitor_id": null
    }
  },
  "timestamp": "2024-06-15T08:00:00.000Z"
}
```

### 1.2 获取当前用户信息
```bash
# Request
GET /api/auth/me
Authorization: Bearer <token>

# Response (200 OK)
{
  "code": 0,
  "message": "操作成功",
  "data": {
    "id": 1,
    "username": "organizer_admin",
    "role": "organizer",
    "name": "张主办方",
    "exhibitor_id": null
  }
}
```

---

## 2. 证件申请接口

### 2.1 访客提交申请（无需登录）
```bash
# Request
POST /api/applications
Content-Type: application/json

{
  "applicant_type": "visitor",
  "name": "张三",
  "id_card": "310101199001011234",
  "phone": "13800138001",
  "company": "XX科技有限公司",
  "time_slot_ids": ["SLOT-001", "SLOT-003"],
  "zone_ids": ["ZONE-A", "ZONE-B"]
}

# Response (200 OK)
{
  "code": 0,
  "message": "申请提交成功",
  "data": {
    "id": 1,
    "status": "pending",
    "message": "申请已提交，等待审批"
  }
}
```

### 2.2 展商员工提交申请
```bash
# Request
POST /api/applications
Content-Type: application/json
Authorization: Bearer <exhibitor_token>

{
  "applicant_type": "exhibitor_staff",
  "name": "李四",
  "id_card": "310101199002022345",
  "phone": "13800138002",
  "company": "A智能装备公司",
  "exhibitor_id": "EXHIBITOR-001",
  "time_slot_ids": ["SLOT-001", "SLOT-002", "SLOT-003", "SLOT-004", "SLOT-005"],
  "zone_ids": ["ZONE-A"]
}
```

### 2.3 查询申请列表（需登录）
```bash
# Request (organizer 看全部, exhibitor 只能看本公司)
GET /api/applications?status=pending&page=1&pageSize=20
Authorization: Bearer <token>

# Response (200 OK)
{
  "code": 0,
  "message": "操作成功",
  "data": {
    "list": [
      {
        "id": 1,
        "applicant_type": "visitor",
        "name": "张三",
        "id_card": "310101199001011234",
        "phone": "13800138001",
        "status": "pending",
        "time_slot_ids": ["SLOT-001", "SLOT-003"],
        "zone_ids": ["ZONE-A", "ZONE-B"],
        "created_at": "2024-06-14T10:00:00.000Z"
      }
    ],
    "total": 1,
    "page": 1,
    "pageSize": 20
  }
}
```

---

## 3. 审批接口

### 3.1 主办方审批通过
```bash
# Request
POST /api/approvals
Content-Type: application/json
Authorization: Bearer <organizer_token>

{
  "application_id": 1,
  "status": "approved",
  "comment": "资料齐全，同意发证"
}

# Response (200 OK)
{
  "code": 0,
  "message": "审批通过",
  "data": {
    "id": 1,
    "status": "approved",
    "message": "审批通过，待制证"
  }
}
```

### 3.2 展商审批（仅能审批本公司）
```bash
# Request (exhibitor_001 审批 EXHIBITOR-001 的申请)
PUT /api/approvals/2
Content-Type: application/json
Authorization: Bearer <exhibitor_001_token>

{
  "status": "approved",
  "comment": "本公司员工，同意"
}
```

### 3.3 展商越权审批（错误示例）
```bash
# Request (exhibitor_001 试图审批 EXHIBITOR-002 的申请)
PUT /api/approvals/3
Authorization: Bearer <exhibitor_001_token>

{
  "status": "approved"
}

# Response (403 Forbidden)
{
  "code": 40004,
  "message": "展商越权审批非本公司申请",
  "details": {
    "application_exhibitor": "EXHIBITOR-002",
    "user_exhibitor": "EXHIBITOR-001"
  },
  "timestamp": "2024-06-15T08:00:00.000Z"
}
```

### 3.4 拒绝申请
```bash
# Request
PUT /api/approvals/4
Authorization: Bearer <organizer_token>

{
  "status": "rejected",
  "comment": "身份证照片不清晰，请重新提交"
}
```

---

## 4. 制证接口

### 4.1 制证员制作证件
```bash
# Request
POST /api/certificates/make
Content-Type: application/json
Authorization: Bearer <cardmaker_token>

{
  "application_id": 1
}

# Response (200 OK)
{
  "code": 0,
  "message": "制证完成",
  "data": {
    "id": 1,
    "certificate_no": "EXPO-20240615-1234",
    "status": "active",
    "name": "张三",
    "valid_from": "2024-06-15",
    "valid_to": "2024-06-16"
  }
}
```

---

## 5. 入场/离场接口

### 5.1 入场刷证
```bash
# Request
POST /api/access/check-in
Content-Type: application/json
Authorization: Bearer <security_token>

{
  "certificate_no": "EXPO-20240615-1234",
  "zone_id": "ZONE-A",
  "gate_no": "A1-01"
}

# Response (200 OK)
{
  "code": 0,
  "message": "入场成功",
  "data": {
    "certificate_no": "EXPO-20240615-1234",
    "name": "张三",
    "role": "visitor",
    "zone": "ZONE-A",
    "gate": "A1-01",
    "check_in_time": "2024-06-15T09:30:00.000Z"
  }
}
```

### 5.2 冻结证件刷入（错误示例）
```bash
# Request (证件已冻结)
POST /api/access/check-in
Authorization: Bearer <security_token>

{
  "certificate_no": "EXPO-20240615-5678",
  "zone_id": "ZONE-A",
  "gate_no": "A1-01"
}

# Response (403 Forbidden)
{
  "code": 20002,
  "message": "证件已被冻结，禁止入场",
  "timestamp": "2024-06-15T09:30:00.000Z"
}
```

### 5.3 重复刷入（错误示例）
```bash
# Request (已入场证件再次刷入)
POST /api/access/check-in
Authorization: Bearer <security_token>

{
  "certificate_no": "EXPO-20240615-1234",
  "zone_id": "ZONE-A",
  "gate_no": "A1-02"
}

# Response (400 Bad Request)
{
  "code": 20006,
  "message": "证件已入场，请勿重复刷入",
  "timestamp": "2024-06-15T09:35:00.000Z"
}
```

### 5.4 越权进入区域（错误示例）
```bash
# Request (visitor 试图进入 VIP 区)
POST /api/access/check-in
Authorization: Bearer <security_token>

{
  "certificate_no": "EXPO-20240615-1234",
  "zone_id": "ZONE-VIP",
  "gate_no": "VIP-01"
}

# Response (403 Forbidden)
{
  "code": 50001,
  "message": "无权进入该区域",
  "details": {
    "role": "visitor",
    "zone": "ZONE-VIP"
  },
  "timestamp": "2024-06-15T10:00:00.000Z"
}
```

### 5.5 离场刷证
```bash
# Request
POST /api/access/check-out
Authorization: Bearer <security_token>

{
  "certificate_no": "EXPO-20240615-1234",
  "zone_id": "ZONE-A",
  "gate_no": "A1-01"
}

# Response (200 OK)
{
  "code": 0,
  "message": "离场成功",
  "data": {
    "certificate_no": "EXPO-20240615-1234",
    "name": "张三",
    "zone": "ZONE-A",
    "gate": "A1-01",
    "check_out_time": "2024-06-15T11:30:00.000Z"
  }
}
```

### 5.6 查询刷入记录
```bash
# Request
GET /api/access/records?result=failed&page=1&pageSize=50
Authorization: Bearer <token>

# Response
{
  "code": 0,
  "data": {
    "list": [
      {
        "id": 1,
        "certificate_no": "EXPO-20240615-5678",
        "operation_type": "check_in",
        "zone_id": "ZONE-A",
        "gate_no": "A1-01",
        "result": "failed",
        "reject_reason": "证件已冻结",
        "error_code": 20002,
        "timestamp": "2024-06-15T09:30:00.000Z",
        "name": "王五",
        "role": "visitor"
      }
    ],
    "total": 1
  }
}
```

---

## 6. 证件状态管理

### 6.1 挂失证件
```bash
# Request
POST /api/certificates/EXPO-20240615-1234/lost
Content-Type: application/json
Authorization: Bearer <organizer_token>

{
  "reason": "用户来电称证件丢失"
}

# Response
{
  "code": 0,
  "message": "证件已挂失",
  "data": {
    "certificate_no": "EXPO-20240615-1234",
    "status": "lost"
  }
}
```

### 6.2 冻结证件
```bash
# Request
POST /api/certificates/EXPO-20240615-1234/freeze
Content-Type: application/json
Authorization: Bearer <organizer_token>

{
  "reason": "涉嫌倒卖证件"
}
```

### 6.3 恢复证件（挂失找回/解冻）
```bash
# Request
POST /api/certificates/EXPO-20240615-1234/reactivate
Content-Type: application/json
Authorization: Bearer <organizer_token>

{
  "reason": "证件已找回，用户本人领取"
}

# Response (包含完整历史)
{
  "code": 0,
  "message": "证件已恢复有效，历史记录已保留",
  "data": {
    "certificate_no": "EXPO-20240615-1234",
    "status": "active",
    "previous_status": "lost",
    "status_history": [
      {
        "id": 3,
        "certificate_id": 1,
        "old_status": "lost",
        "new_status": "active",
        "operator_id": 1,
        "reason": "证件已找回",
        "created_at": "2024-06-15T14:00:00.000Z",
        "operator_name": "张主办方"
      },
      {
        "id": 2,
        "certificate_id": 1,
        "old_status": "active",
        "new_status": "lost",
        "operator_id": 1,
        "reason": "用户申请挂失",
        "created_at": "2024-06-15T12:00:00.000Z",
        "operator_name": "张主办方"
      },
      {
        "id": 1,
        "certificate_id": 1,
        "old_status": null,
        "new_status": "active",
        "operator_id": 5,
        "reason": "制证完成，首次激活",
        "created_at": "2024-06-15T08:00:00.000Z",
        "operator_name": "孙制证"
      }
    ]
  }
}
```

### 6.4 查询证件详情
```bash
# Request
GET /api/certificates/EXPO-20240615-1234
Authorization: Bearer <token>
```

---

## 7. 审计与异常

### 7.1 查询审计日志
```bash
# Request
GET /api/audit/logs?operation_type=check_in&page=1&pageSize=50
Authorization: Bearer <organizer_token>
```

### 7.2 查询异常清单
```bash
# Request
GET /api/audit/exceptions?type=access_denied
Authorization: Bearer <organizer_token>

# Response
{
  "code": 0,
  "data": {
    "total": 5,
    "summary": {
      "access_denied": 3,
      "abnormal_cert": 1,
      "still_inside": 1
    },
    "exceptions": [
      {
        "type": "access_denied",
        "time": "2024-06-15T09:30:00.000Z",
        "certificate_no": "EXPO-20240615-5678",
        "name": "王五",
        "id_card": "310101199003033456",
        "role": "visitor",
        "operation": "check_in",
        "zone": "ZONE-A",
        "gate": "A1-01",
        "error_code": 20002,
        "reject_reason": "证件已冻结"
      }
    ]
  }
}
```

### 7.3 导出异常清单（CSV）
```bash
# Request
GET /api/audit/export/exceptions?format=csv
Authorization: Bearer <organizer_token>

# Response: 下载 CSV 文件
# 文件名: exception-report-2024-06-15T08-00-00-000Z.csv
```

---

## 8. 配置管理

### 8.1 查询场馆时段配置
```bash
# Request (无需登录)
GET /api/config/venues

# Response
{
  "code": 0,
  "data": {
    "version": 1,
    "name": "2024国际智能制造博览会",
    "venue": "上海国家会展中心",
    "timeSlots": [...],
    "current_version": 1
  }
}
```

### 8.2 查询展区配置
```bash
GET /api/config/zones
```

### 8.3 重新加载配置（热加载）
```bash
# 修改 config/venues.json 或 config/zones.json 后调用
POST /api/config/reload
Content-Type: application/json
Authorization: Bearer <organizer_token>

{
  "config_type": "venues"
}
```

### 8.4 查询配置版本历史
```bash
GET /api/config/versions
Authorization: Bearer <organizer_token>
```

---

## 9. 备注管理接口

### 9.1 查询备注列表
```bash
# Request
GET /api/remarks
Authorization: Bearer <token>

# 可选查询参数: id_card, certificate_no, page, pageSize

# Response (200 OK)
{
  "code": 0,
  "message": "操作成功",
  "data": {
    "list": [
      {
        "id": 1,
        "certificate_id": 1,
        "certificate_no": "EXPO-20260608-0001",
        "id_card": "310101199001011234",
        "content": "访客张三有多次异常入场记录，需重点关注",
        "operator_id": 1,
        "operator_name": "系统管理员",
        "source": "import",
        "created_at": "2026-06-08T14:30:00.000Z",
        "operator_username": "organizer_admin"
      }
    ],
    "total": 1,
    "page": 1,
    "pageSize": 50
  }
}
```

### 9.2 追加单条备注
```bash
# Request
POST /api/remarks
Content-Type: application/json
Authorization: Bearer <token>  # 角色: organizer/security/cardmaker

{
  "id_card": "310101199001011234",
  "content": "需重点关注",
  "certificate_no": "EXPO-20260608-0001"
}

# Response (200 OK)
{
  "code": 0,
  "message": "备注添加成功",
  "data": {
    "id": 5,
    "id_card": "310101199001011234",
    "certificate_no": "EXPO-20260608-0001",
    "content": "需重点关注",
    "created_at": "2026-06-08T14:35:00.000Z"
  }
}

# Response (400 Bad Request - 重复备注)
{
  "code": 60001,
  "message": "同一证件今日已存在相同备注",
  "timestamp": "2026-06-08T14:36:00.000Z"
}
```

### 9.3 批量导入备注
```bash
# Request
POST /api/remarks/import
Content-Type: application/json
Authorization: Bearer <organizer_token>

{
  "remarks": [
    {
      "id_card": "310101199001011234",
      "certificate_no": "EXPO-20260608-0001",
      "content": "访客张三有多次异常入场记录，需重点关注",
      "operator_name": "系统管理员"
    },
    {
      "id_card": "310101199001011235",
      "content": "VIP客户，入场时需引导至VIP休息区",
      "operator_name": "主办方"
    }
  ]
}

# Response (200 OK)
{
  "code": 0,
  "message": "导入完成: 2 成功, 0 跳过, 0 失败",
  "data": {
    "success": 2,
    "skipped": 0,
    "errors": 0,
    "results": [
      {"status": "success", "id_card": "310101199001011234", "remark_id": 1},
      {"status": "success", "id_card": "310101199001011235", "remark_id": 2}
    ]
  }
}
```

### 9.4 CSV 文件格式
文件位置: `sample_remarks.csv`
```csv
id_card,certificate_no,content,operator_name
310101199001011234,EXPO-20260608-0001,访客张三有多次异常入场记录，需重点关注,系统管理员
310101199001011235,,VIP客户，入场时需引导至VIP休息区,主办方
310101199001011236,,该人员申请材料不完整，需补交身份证复印件,制证员
310101199001011237,,展商A公司工作人员，已现场核实身份,安保
```

**必需列**: `id_card`, `content`
**可选列**: `certificate_no`, `operator_name`

---

## 10. 边界场景错误示例

### 9.1 重复身份证申请
```bash
# Request (身份证 310101199001011234 已存在有效证件)
POST /api/applications
{
  "applicant_type": "visitor",
  "name": "张三三",
  "id_card": "310101199001011234",
  "phone": "13800138999",
  "time_slot_ids": ["SLOT-001"],
  "zone_ids": ["ZONE-A"]
}

# Response (400)
{
  "code": 10003,
  "message": "该身份证号已存在有效证件",
  "details": { "id_card": "310101199001011234" }
}
```

### 9.2 缺少必填字段
```bash
# Request (缺少 name)
POST /api/applications
{
  "applicant_type": "visitor",
  "id_card": "310101199001011234",
  "phone": "13800138001",
  "time_slot_ids": ["SLOT-001"],
  "zone_ids": ["ZONE-A"]
}

# Response (400)
{
  "code": 10001,
  "message": "缺少必填参数",
  "details": "\"name\" is required"
}
```

### 9.3 参数格式错误
```bash
# Request (身份证格式错误)
POST /api/applications
{
  "applicant_type": "visitor",
  "name": "张三",
  "id_card": "12345",
  "phone": "13800138001",
  "time_slot_ids": ["SLOT-001"],
  "zone_ids": ["ZONE-A"]
}

# Response (400)
{
  "code": 10001,
  "message": "缺少必填参数",
  "details": "身份证号格式不正确"
}
```
