# 展会证件管理系统 - 错误码说明文档

> 所有接口响应格式统一:
> ```json
> {
>   "code": 0,
>   "message": "操作成功",
>   "data": {},
>   "details": {},
>   "timestamp": "2024-06-15T08:00:00.000Z"
> }
> ```
> - `code = 0` 表示成功
> - `code != 0` 表示失败，错误码见下表
> - `details` 字段可能包含具体错误原因

---

## 错误码总表

| 错误码 | 错误标识 | HTTP状态码 | 说明 | 触发场景 |
|--------|----------|------------|------|----------|
| **0** | SUCCESS | 200 | 操作成功 | 所有正常响应 |
| **10001** | PARAM_MISSING | 400 | 缺少必填参数 | 请求缺少必要字段 |
| **10002** | PARAM_INVALID | 400 | 参数格式错误 | 参数格式不合法 |
| **10003** | ID_CARD_DUPLICATE | 400 | 该身份证号已存在有效证件 | 重复身份证申请 |
| **20001** | CERT_NOT_FOUND | 404 | 证件不存在 | 查询/刷证时证件号无效 |
| **20002** | CERT_FROZEN | 403 | 证件已被冻结，禁止入场 | 冻结证件刷入 |
| **20003** | CERT_LOST | 403 | 证件已挂失 | 挂失证件刷入 |
| **20004** | CERT_EXPIRED | 403 | 证件已过期 | 过期证件刷入 |
| **20005** | CERT_STATUS_INVALID | 400 | 证件状态无效 | 对当前状态执行非法操作 |
| **20006** | CERT_ALREADY_CHECKED_IN | 400 | 证件已入场，请勿重复刷入 | 已入场证件再次刷入 |
| **20007** | CERT_NOT_CHECKED_IN | 400 | 证件未入场，无法执行离场 | 未入场证件执行离场 |
| **30001** | APPLICATION_NOT_FOUND | 404 | 申请记录不存在 | 查询/审批时申请ID无效 |
| **30002** | APPLICATION_STATUS_INVALID | 400 | 申请状态不允许此操作 | 对已处理申请重复审批 |
| **40001** | AUTH_UNAUTHORIZED | 401 | 未授权访问 | 缺少Token或未登录 |
| **40002** | AUTH_TOKEN_INVALID | 401 | Token无效或已过期 | Token错误或过期 |
| **40003** | AUTH_PERMISSION_DENIED | 403 | 权限不足 | 角色无操作权限 |
| **40004** | AUTH_EXHIBITOR_UNAUTHORIZED | 403 | 展商越权审批非本公司申请 | 展商审批其他公司申请 |
| **50001** | ZONE_ACCESS_DENIED | 403 | 无权进入该区域 | 角色/展商无区域权限 |
| **50002** | TIME_SLOT_INVALID | 403 | 不在有效入场时段 | 非预约时段入场 |
| **50003** | TIME_SLOT_EXPIRED | 403 | 入场时段已过期 | 过期时段入场 |
| **60001** | REMARK_DUPLICATE | 400 | 同一证件今日已存在相同备注 | 重复添加相同备注 |
| **99999** | INTERNAL_ERROR | 500 | 服务器内部错误 | 未捕获的异常 |

---

## 详细说明

### 1xxxx - 参数类错误

#### 10001 PARAM_MISSING
**触发场景**: 请求缺少必填参数
```json
{
  "code": 10001,
  "message": "缺少必填参数",
  "details": "\"name\" is required"
}
```
**常见原因**:
- 申请接口缺少 `name`, `id_card`, `phone` 等字段
- 登录接口缺少 `username` 或 `password`
- 审批接口缺少 `application_id`

---

#### 10002 PARAM_INVALID
**触发场景**: 参数格式不合法
```json
{
  "code": 10002,
  "message": "参数格式错误",
  "details": { "invalid_time_slots": ["SLOT-999"] }
}
```
**常见原因**:
- 身份证号格式不正确
- 手机号格式不正确
- 选择了不存在的时段或区域ID

---

#### 10003 ID_CARD_DUPLICATE
**触发场景**: 同一身份证号存在有效证件时再次申请
```json
{
  "code": 10003,
  "message": "该身份证号已存在有效证件",
  "details": { "id_card": "310101199001011234" }
}
```
**检查逻辑**: 查询 `certificates` 表中该身份证号且状态为 `active/frozen/lost` 的记录

---

### 2xxxx - 证件类错误

#### 20001 CERT_NOT_FOUND
**触发场景**: 证件号不存在
```json
{
  "code": 20001,
  "message": "证件不存在"
}
```
**常见原因**: 输入错误的证件号，或证件未制证

---

#### 20002 CERT_FROZEN
**触发场景**: 冻结证件试图入场
```json
{
  "code": 20002,
  "message": "证件已被冻结，禁止入场"
}
```
**业务逻辑**: 冻结证件禁止入场，但可通过 `/reactivate` 接口恢复

---

#### 20003 CERT_LOST
**触发场景**: 挂失证件试图入场
```json
{
  "code": 20003,
  "message": "证件已挂失"
}
```
**业务逻辑**: 挂失证件禁止入场，找回后可恢复

---

#### 20006 CERT_ALREADY_CHECKED_IN
**触发场景**: 已入场证件再次刷入
```json
{
  "code": 20006,
  "message": "证件已入场，请勿重复刷入"
}
```
**检查字段**: `certificates.is_checked_in = 1`

---

### 3xxxx - 申请类错误

#### 30002 APPLICATION_STATUS_INVALID
**触发场景**: 对非 pending 状态的申请执行审批
```json
{
  "code": 30002,
  "message": "申请状态不允许此操作",
  "details": { "current_status": "approved" }
}
```
**状态流转**: `pending` → `approved`/`rejected`，终态不可再审批

---

### 4xxxx - 权限类错误

#### 40003 AUTH_PERMISSION_DENIED
**触发场景**: 角色无操作权限
```json
{
  "code": 40003,
  "message": "权限不足",
  "details": {
    "required": ["organizer", "exhibitor"],
    "actual": "security"
  }
}
```
**角色权限矩阵**:

| 操作 | organizer | exhibitor | security | cardmaker | visitor |
|------|-----------|-----------|----------|-----------|---------|
| 审批申请 | ✓ | ✓(仅本公司) | ✗ | ✗ | ✗ |
| 制证 | ✗ | ✗ | ✗ | ✓ | ✗ |
| 入场/离场刷证 | ✗ | ✗ | ✓ | ✗ | ✗ |
| 挂失/冻结/恢复 | ✓ | ✗ | ✓(仅冻结) | ✗ | ✗ |
| 导出异常清单 | ✓ | ✗ | ✗ | ✗ | ✗ |
| 查看审计日志 | ✓ | ✗ | ✗ | ✗ | ✗ |
| 重载配置 | ✓ | ✗ | ✗ | ✗ | ✗ |

---

#### 40004 AUTH_EXHIBITOR_UNAUTHORIZED
**触发场景**: 展商审批非本公司申请
```json
{
  "code": 40004,
  "message": "展商越权审批非本公司申请",
  "details": {
    "application_exhibitor": "EXHIBITOR-002",
    "user_exhibitor": "EXHIBITOR-001"
  }
}
```
**检查逻辑**: `application.exhibitor_id` 必须等于 `user.exhibitor_id`

---

### 5xxxx - 访问控制错误

#### 50001 ZONE_ACCESS_DENIED
**触发场景**: 角色无区域访问权限
```json
{
  "code": 50001,
  "message": "无权进入该区域",
  "details": {
    "role": "visitor",
    "zone": "ZONE-VIP"
  }
}
```
**区域权限配置** (参考 [zones.json](file:///d:/workSpace/AI__SPACE/zyx-00087/config/zones.json)):
| 区域 | 允许角色 |
|------|----------|
| ZONE-A/B | 所有角色 |
| ZONE-C | organizer, exhibitor, security |
| ZONE-D | organizer, cardmaker, security |
| ZONE-VIP | organizer 仅限 |
| ZONE-BACK | organizer, security |

**展商额外限制**: 展商只能进入 `exhibitorZoneMapping` 中配置的展区

---

#### 50002 TIME_SLOT_INVALID
**触发场景**: 时段不在证件授权范围内
```json
{
  "code": 50002,
  "message": "不在有效入场时段",
  "details": { "allowed_slots": ["SLOT-001", "SLOT-003"], "requested": "SLOT-005" }
}
```
**检查逻辑**: 检查请求的 `time_slot_id` 是否在证件的 `time_slot_ids` 数组中

---

#### 50003 TIME_SLOT_EXPIRED
**触发场景**: 时段日期已过期
```json
{
  "code": 50003,
  "message": "入场时段已过期",
  "details": { "slot_id": "SLOT-001" }
}
```
**检查逻辑**: 当前时间 > 时段日期 + 结束时间（如 SLOT-001 是 2024-06-15 12:00，2026 年请求则过期）

---

### 6xxxx - 备注类错误

#### 60001 REMARK_DUPLICATE
**触发场景**: 同一证件同一日内添加相同内容的备注
```json
{
  "code": 60001,
  "message": "同一证件今日已存在相同备注"
}
```
**业务逻辑**: 防止重复添加相同备注，避免数据冗余

---

## 统一错误响应结构

所有错误响应遵循以下结构：

```json
{
  "code": 10001,
  "message": "缺少必填参数",
  "details": {
    "field": "name",
    "reason": "姓名不能为空"
  },
  "timestamp": "2024-06-15T08:00:00.000Z"
}
```

| 字段 | 类型 | 说明 |
|------|------|------|
| code | number | 错误码，0表示成功 |
| message | string | 错误描述（中文，用户可读） |
| details | object/null | 详细错误信息（可选） |
| timestamp | string | 响应时间戳（ISO 8601） |

---

## 错误处理最佳实践

1. **参数校验优先**: 在路由层使用 Joi 进行参数校验，尽早返回参数错误
2. **稳定错误码**: 同一错误场景始终返回相同的错误码，不随版本变化
3. **详细信息**: `details` 字段提供可调试的信息，不暴露敏感数据
4. **审计记录**: 所有拒绝操作都写入 `access_records` 表，记录拒绝原因和错误码
5. **日志记录**: 服务端日志记录完整错误栈，方便问题定位
