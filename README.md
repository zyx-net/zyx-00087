# 展会证件管理系统

> 展会证件全生命周期管理后端 API 服务 - 从申请、审批、制证、入场、离场到挂失冻结

## 📋 功能特性

- **证件全生命周期管理**: 申请 → 审批 → 制证 → 入场 → 离场 → 挂失/冻结 → 恢复
- **多角色权限控制**: 主办方、展商、安保、制证员
- **场馆时段管理**: 从配置文件加载，支持热加载和版本追踪
- **展区规则引擎**: 基于角色和展商的区域访问控制
- **完整审计记录**: 审批、刷入、拒绝原因全量记录，可查询可追溯
- **数据持久化**: SQLite 文件数据库，服务重启数据不丢失
- **异常清单导出**: CSV/HTML 格式，包含入场拒绝、异常证件、未离场人员和用户备注
- **备注管理**: 支持 CLI 批量导入、单条追加、查询查看，备注自动关联到导出报告

## 🏗️ 技术栈

- **框架**: Express.js 4.x
- **数据库**: SQLite (better-sqlite3)
- **认证**: JWT (jsonwebtoken)
- **密码加密**: bcryptjs
- **参数校验**: Joi
- **CSV导出**: csv-writer

## 📁 项目结构

```
zyx-00087/
├── config/                      # 配置文件
│   ├── app.json                 # 应用配置
│   ├── venues.json              # 场馆时段配置
│   ├── zones.json               # 展区规则配置
│   └── error-codes.json         # 错误码定义
├── src/
│   ├── db/
│   │   └── index.js             # 数据库连接和表初始化
│   ├── middleware/
│   │   ├── auth.js              # 认证和权限中间件
│   │   └── error-handler.js     # 全局错误处理
│   ├── routes/
│   │   ├── auth.js              # 认证接口
│   │   ├── applications.js      # 证件申请接口
│   │   ├── approval.js          # 审批接口
│   │   ├── certificates.js      # 制证和状态管理接口
│   │   ├── access.js            # 入场/离场接口
│   │   ├── audit.js             # 审计和导出接口
│   │   └── config.js            # 配置管理接口
│   ├── utils/
│   │   ├── response.js          # 统一响应格式
│   │   ├── audit.js             # 审计日志工具
│   │   └── config-loader.js     # 配置加载工具
│   └── server.js                # 服务入口
├── scripts/
│   └── init.js                  # 初始化数据脚本
├── data/                        # 数据库文件目录 (运行时生成)
├── exports/                     # 导出文件目录 (运行时生成)
├── docs/
│   ├── API_EXAMPLES.md          # 接口示例文档
│   └── ERROR_CODES.md           # 错误码说明文档
└── package.json
```

## 🚀 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 初始化数据

```bash
npm run init
```

初始化完成后会创建以下测试账号：

| 角色 | 用户名 | 密码 | 说明 |
|------|--------|------|------|
| 主办方 | organizer_admin | organizer123 | 最高权限 |
| 展商A | exhibitor_001 | exhibitor123 | EXHIBITOR-001 |
| 展商B | exhibitor_002 | exhibitor123 | EXHIBITOR-002 |
| 安保 | security_001 | security123 | 入场/离场操作 |
| 制证员 | cardmaker_001 | cardmaker123 | 制作证件 |

### 3. 启动服务

```bash
npm start
```

服务启动后访问: `http://localhost:3000/api/health`

## 🔌 接口总览

| 模块 | 接口 | 方法 | 权限 | 说明 |
|------|------|------|------|------|
| 认证 | `/api/auth/login` | POST | 公开 | 登录获取Token |
| 认证 | `/api/auth/me` | GET | 已登录 | 获取当前用户信息 |
| 申请 | `/api/applications` | POST | 公开 | 提交证件申请 |
| 申请 | `/api/applications` | GET | 已登录 | 查询申请列表 |
| 申请 | `/api/applications/:id` | GET | 已登录 | 查询申请详情 |
| 审批 | `/api/approvals/:id` | PUT | 主办方/展商 | 审批申请 |
| 制证 | `/api/certificates/make` | POST | 制证员 | 制作证件 |
| 证件 | `/api/certificates` | GET | 已登录 | 查询证件列表 |
| 证件 | `/api/certificates/:id` | GET | 已登录 | 查询证件详情 |
| 证件 | `/api/certificates/:id/lost` | PUT | 主办方 | 挂失证件 |
| 证件 | `/api/certificates/:id/freeze` | PUT | 主办方/安保 | 冻结证件 |
| 证件 | `/api/certificates/:id/restore` | PUT | 主办方 | 恢复证件 |
| 出入 | `/api/access/entry` | POST | 安保 | 入场刷证 |
| 出入 | `/api/access/exit` | POST | 安保 | 离场刷证 |
| 出入 | `/api/access/records` | GET | 已登录 | 查询刷入记录 |
| 审计 | `/api/audit/logs` | GET | 主办方 | 查询审计日志 |
| 审计 | `/api/audit/exceptions` | GET | 主办方 | 查询异常清单 |
| 审计 | `/api/audit/export-anomalies` | GET | 主办方 | 导出异常清单CSV |
| 配置 | `/api/config/venues` | GET | 公开 | 查询场馆时段 |
| 配置 | `/api/config/zones` | GET | 公开 | 查询展区配置 |
| 配置 | `/api/config/reload` | POST | 主办方 | 热加载配置 |
| 配置 | `/api/config/versions` | GET | 主办方 | 查询配置版本 |

## 📖 主链路测试流程

### 场景一：访客正常入场全流程

```bash
# 1. 访客提交申请（无需登录）
curl -X POST http://localhost:3000/api/applications \
  -H "Content-Type: application/json" \
  -d '{
    "applicant_type": "visitor",
    "name": "张三",
    "id_card": "310101199001011234",
    "phone": "13800138001",
    "company": "XX科技",
    "time_slot_ids": ["SLOT-001"],
    "zone_ids": ["ZONE-A", "ZONE-B"]
  }'

# 2. 主办方登录获取Token
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"organizer_admin","password":"organizer123"}'

# 3. 主办方审批申请
curl -X POST http://localhost:3000/api/approvals \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ORGANIZER_TOKEN>" \
  -d '{"application_id": 1, "status": "approved", "comment": "通过"}'

# 4. 制证员登录并制证
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"cardmaker_001","password":"cardmaker123"}'

curl -X POST http://localhost:3000/api/certificates/make \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <CARDMAKER_TOKEN>" \
  -d '{"application_id": 1}'

# 5. 安保登录，证件入场
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"security_001","password":"security123"}'

curl -X POST http://localhost:3000/api/access/check-in \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <SECURITY_TOKEN>" \
  -d '{"certificate_no": "EXPO-20240615-1234", "zone_id": "ZONE-A", "gate_no": "A1-01"}'

# 6. 证件离场
curl -X POST http://localhost:3000/api/access/check-out \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <SECURITY_TOKEN>" \
  -d '{"certificate_no": "EXPO-20240615-1234", "zone_id": "ZONE-A", "gate_no": "A1-01"}'

# 7. 主办方导出异常清单
curl -X GET http://localhost:3000/api/audit/export/exceptions \
  -H "Authorization: Bearer <ORGANIZER_TOKEN>"
```

### 场景二：边界错误测试

```bash
# 测试1: 缺少必填字段
curl -X POST http://localhost:3000/api/applications \
  -H "Content-Type: application/json" \
  -d '{"applicant_type": "visitor"}'
# 预期: code=10001

# 测试2: 重复身份证申请
# 先用上面的身份证申请一次成功后，再用相同身份证申请
curl -X POST http://localhost:3000/api/applications \
  -H "Content-Type: application/json" \
  -d '{
    "applicant_type": "visitor",
    "name": "张三三",
    "id_card": "310101199001011234",
    "phone": "13800138999",
    "time_slot_ids": ["SLOT-001"],
    "zone_ids": ["ZONE-A"]
  }'
# 预期: code=10003

# 测试3: 冻结证件刷入
# 先冻结证件
curl -X POST http://localhost:3000/api/certificates/EXPO-20240615-1234/freeze \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ORGANIZER_TOKEN>" \
  -d '{"reason": "涉嫌违规"}'
# 再刷入
curl -X POST http://localhost:3000/api/access/check-in \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <SECURITY_TOKEN>" \
  -d '{"certificate_no": "EXPO-20240615-1234", "zone_id": "ZONE-A", "gate_no": "A1-01"}'
# 预期: code=20002

# 测试4: 展商越权审批
# 用 exhibitor_001 登录
# 审批 exhibitor_id = EXHIBITOR-002 的申请
curl -X POST http://localhost:3000/api/approvals \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <EXHIBITOR_001_TOKEN>" \
  -d '{"application_id": <EXHIBITOR_002申请ID>, "status": "approved"}'
# 预期: code=40004
```

### 场景三：挂失恢复不丢历史

```bash
# 1. 挂失证件
curl -X PUT http://localhost:3000/api/certificates/EXPO-20240615-1234/lost \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ORGANIZER_TOKEN>" \
  -d '{"reason": "用户报失"}'

# 2. 查询证件详情，查看历史
curl -X GET http://localhost:3000/api/certificates/EXPO-20240615-1234 \
  -H "Authorization: Bearer <ORGANIZER_TOKEN>"
# 预期: status_history 包含制证和挂失记录

# 3. 恢复证件
curl -X PUT http://localhost:3000/api/certificates/EXPO-20240615-1234/restore \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ORGANIZER_TOKEN>" \
  -d '{"reason": "证件找回"}'
# 预期: 返回完整 status_history，包含所有状态变更记录
```

## 🔧 配置管理

### 修改场馆时段

1. 编辑 `config/venues.json`，增加 `version` 号
2. 调用热加载接口：
```bash
curl -X POST http://localhost:3000/api/config/reload \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ORGANIZER_TOKEN>" \
  -d '{"config_type": "venues"}'
```

### 修改展区规则

1. 编辑 `config/zones.json`，增加 `version` 号
2. 调用热加载接口：
```bash
curl -X POST http://localhost:3000/api/config/reload \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ORGANIZER_TOKEN>" \
  -d '{"config_type": "zones"}'
```

## 📊 数据持久化验证

```bash
# 1. 停止服务 (Ctrl+C)
# 2. 重启服务
npm start
# 3. 查询之前创建的证件
curl -X GET http://localhost:3000/api/certificates \
  -H "Authorization: Bearer <ORGANIZER_TOKEN>"
# 预期: 数据完整，证件状态、刷入记录、配置版本、导出记录一致

# 4. 查询审计日志
curl -X GET http://localhost:3000/api/audit/logs?page=1&pageSize=10 \
  -H "Authorization: Bearer <ORGANIZER_TOKEN>"
# 预期: 所有历史操作都有记录
```

## 📚 详细文档

- [接口示例文档](file:///d:/workSpace/AI__SPACE/zyx-00087/docs/API_EXAMPLES.md) - 完整的 request/response 示例
- [错误码说明文档](file:///d:/workSpace/AI__SPACE/zyx-00087/docs/ERROR_CODES.md) - 所有错误码的详细说明

## 🧪 核心测试点

| 测试项 | 预期结果 | 错误码 |
|--------|----------|--------|
| 缺少必填字段 | 拒绝申请 | 10001 |
| 重复身份证申请 | 拒绝申请 | 10003 |
| 冻结证件刷入 | 拒绝入场 | 20002 |
| 挂失证件刷入 | 拒绝入场 | 20003 |
| 已入场重复刷入 | 拒绝入场 | 20006 |
| 展商越权审批 | 拒绝审批 | 40004 |
| 访客进入VIP区 | 拒绝入场 | 50001 |
| 非预约时段入场 | 拒绝入场 | 50002 |
| 挂失后恢复 | 状态变为active，历史保留 | 0 |
| 服务重启 | 所有数据完整一致 | - |
| 备注批量导入 | 成功导入CSV中的备注 | 0 |
| 备注单条追加 | 成功添加单条备注 | 0 |
| 备注重复导入 | 同一证件当日相同备注自动跳过 | 60001 |
| 备注查询 | 可按身份证/证件号筛选 | 0 |
| 备注在导出报告中显示 | CSV导出包含用户备注列 | 0 |
| 备注重启持久化 | 服务重启后备注仍然存在 | - |

## 📝 License

MIT
