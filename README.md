# OneCoding

## OneCoding 仓库

本仓库包含 OneCoding 独立医学编码系统的完整源代码，采用 React + Ant Design 前端、Flask 后端与 MySQL 8.0 数据库。系统面向临床试验编码场景，覆盖研究配置、术语队列、词典检索、AI 辅助预编码、人工编码、多级复核、编码质疑、同义词治理、审计留痕与报表导出。

## 简介

OneCoding 是面向申办方 / CRO 的多用户、B/S 架构临床试验医学编码平台，支持 MedDRA（LLT/PT 等）与 WHO Drug 词典编码。核心流程遵循"确定性优先、人工确认、全程留痕"：

```
术语导入 → 归一化 → 同义词表 / 词典精确匹配
→ 未命中：词典检索 + AI 候选排序（异步预生成）→ 自动编码或人工编码 / 编码质疑
→ 多级复核（按研究配置）→ 报表导出 → 审计哈希链留痕
```

主要特性：

- **词典管理**：MedDRA 与 WHO Drug 词典数据、分层浏览与关键词检索
- **官方词典管理**：系统管理员查看当前租户全部词典版本（类型、版本、语种、名称、术语数、创建人、创建时间），支持按类型 / 语种 / 版本关键词筛选并分页展示（每页 20 条）
- **术语队列与工作台**：编码工作台先展示参加的研究列表（每页 20 条），点击研究进入该项目工作台；顶部工具条用于返回研究列表、切换当前研究与导入术语；术语队列以表格展示研究代码、研究中心编号、受试者代码、访视名称、表名称、序号、逐词术语、低位语 / 首选语 / 高位语 / 高位组语及代码、系统器官分类、主 SOC 编码、质疑描述、词典名称 / 版本 / 语种、修改时间、编码来源、子表序号、术语录入日期、是否拆分等列，支持按状态 / 表单 / 关键词筛选分页（每页 20 条）；点击具体行弹出该条术语详情弹窗，在弹窗内完成预编码建议确认、词典检索、人工编码、多级复核、编码质疑与 AI 辅助；提交操作后弹窗保持打开并同步刷新内容与表格行；弹窗内支持 J / K 切换上一条 / 下一条、A 采纳首选、Q 发起质疑、Esc 关闭
- **AI 辅助编码**：术语入库后异步预生成候选建议，受词典候选集约束；支持在管理页配置 OpenAI 兼容接口（Base URL / Model / API Key），未配置时回退到本地启发式规则
- **多级复核与电子签名**：按研究配置复核层级（编码员 → 复核员 → 医学审核 → 申办方审批）；修正已复核结果需重新电子签名并记录原因
- **编码质疑**：发起、答复与关闭质疑，支持导出质疑清单
- **同义词表治理**：新增同义词、职责分离（SoD）草稿、管理员电子签名审批与停用
- **研究配置与锁库**：研究信息、复核级别配置、锁库 / 解锁及阻断项检查
- **报表与导出**：编码结果、Unique Terms、质疑清单、SOC 汇总、审计日志、同义词表等 CSV 导出
- **审计与合规**：操作日志哈希链校验，记录词典版本、同义词表版本、规则库与模型版本
- **角色权限**：7 类角色（编码员、复核员、医学审核员、申办方审批人、研究管理员、系统管理员、只读用户）基于角色的访问控制
- **登录验证码**：登录表单要求填写服务端生成的一次性图形验证码，防自动化登录且离线可用
- **开箱即用**：后端启动时自动初始化数据库结构并写入演示数据与账号

## 技术栈

| 层级   | 技术                                                                 |
| ------ | -------------------------------------------------------------------- |
| 前端   | React 18、Ant Design 5、@ant-design/icons、react-router-dom 6、Vite 6 |
| 后端   | Python 3.13、Flask 3、PyMySQL、cryptography、requests                 |
| 数据库 | MySQL 8.0（InnoDB，utf8mb4）                                         |
| 部署   | 多阶段 Dockerfile、Docker Compose                                    |

## 仓库结构

```
backend/                 Flask 应用
  app.py                 应用工厂、SPA 静态托管、启动初始化
  api.py                 REST API、角色权限、编码 / 复核 / 质疑 / 报表 / 审计接口
  engine.py              同义词匹配、候选检索、AI 建议异步预编码、电子签名校验
  db.py                  MySQL 连接与表结构初始化
  seed.py                演示研究与种子数据
  audit.py               审计日志与哈希链
  security.py            密码哈希、会话与 Cookie
  captcha.py             图形验证码生成、挑战存储与一次性校验
  config.py              环境变量配置解析
frontend/                React + Ant Design 前端
  src/pages/             登录、概览、工作台、词典、质疑、同义词、报表、审计、研究配置、AI 设置
scripts/
  smoke_test.py          端到端冒烟测试（临时数据库，自动清理）
doc/
  URS_医学编码系统.md    用户需求规格说明书（v0.6）
  医学编码系统市场调研.md 市场调研文档
  requirements.txt       后端 Python 依赖
Dockerfile              前端构建 + 后端运行多阶段镜像
docker-compose.yml      MySQL 8.0 + 应用编排
```

## 文档

- [用户需求规格说明书（URS）](doc/URS_医学编码系统.md)
- [医学编码系统市场调研](doc/医学编码系统市场调研.md)

前端页面路由：`/dashboard`、`/workbench`（含 `/workbench/:studyId`）、`/dictionary`、`/dictionaries`（仅管理员）、`/queries`、`/synonyms`、`/reports`、`/audit`、`/study`、`/ai`（仅管理员）；旧地址 `/terms` 会重定向到当前研究的编码工作台。

REST API 统一挂载在 `/api` 下，需登录后以会话 Cookie 访问，主要包括：

- 认证：`GET /api/captcha`、`POST /api/login`（需携带验证码）、`POST /api/logout`、`GET /api/me`
- 研究与队列：`GET/PUT /api/studies/<id>`、`GET /api/studies/<id>/summary`、`POST /api/studies/<id>/lock|unlock`、`GET /api/studies/<id>/terms`、`POST /api/studies/<id>/terms/import`
- 术语处理：`GET /api/terms/<id>`、`POST /api/terms/<id>/precode`、`GET /api/terms/<id>/suggestion`、`POST /api/terms/<id>/code`、`POST /api/terms/<id>/review`、`POST /api/terms/<id>/query`、`POST /api/terms/<id>/assistant`
- 词典：`GET /api/dictionaries`（仅管理员，官方词典版本列表）、`GET /api/studies/<id>/dictionary/search`
- 质疑与同义词：`GET /api/studies/<id>/queries`、`POST /api/queries/<id>/answer|close`、`GET/POST /api/studies/<id>/synonyms`、`POST /api/synonyms/<id>/approve|disable`
- 报表与审计：`GET /api/studies/<id>/reports/summary`、`GET /api/studies/<id>/reports/export?type=...`、`GET /api/studies/<id>/audit`
- 系统设置：`GET/PUT /api/settings/ai`（仅管理员，API Key 不回显）

## 登录验证码

登录页启用了服务端校验的图形验证码，始终开启且无关闭开关：

- `GET /api/captcha` 返回 `{ "ok": true, "captchaId": "...", "image": "data:image/svg+xml;base64,..." }`；验证码为 4 位字母数字（排除易混淆字符），大小写不敏感，有效期 5 分钟。
- `POST /api/login` 请求体必须在 `username`、`password` 之外携带 `captchaId` 与 `captchaCode`；服务端先校验并消费验证码，再校验用户名密码。
- 验证码挑战存储在 `captcha_challenges` 表中，每次校验无论成功失败都会立即消费作废；点击图片或刷新按钮会生成新挑战并使旧挑战失效。
- 验证码缺失、错误或过期返回 HTTP 400 与“验证码错误或已过期，请刷新后重试”；登录失败后前端自动刷新验证码。
- 验证码图片由后端纯 Python 生成 SVG，不依赖外部服务或第三方图像库，离线部署可用。

## 环境要求

- Docker 方式：Docker Engine / Docker Desktop（支持 Compose v2）
- 本地方式：Python 3.13、Node.js 20+（推荐 24）、MySQL 8.0

## 快速开始

### 方式一：Docker Compose（推荐）

```bash
docker compose up --build
```

启动后访问 <http://localhost:3000>。Compose 会先启动 MySQL 8.0 并等待健康检查通过，再启动应用；应用启动时自动建表并写入演示数据。数据持久化在 `mysql_data` 卷中。

如需覆盖默认数据库口令等配置，可在项目根目录创建 `.env`：

```dotenv
MYSQL_ROOT_PASSWORD=onecoding_root
ONECODING_DB_NAME=onecoding
ONECODING_DB_USER=onecoding
ONECODING_DB_PASSWORD=onecoding_pass
ONECODING_COOKIE_SECURE=0
```

### 方式二：本地开发运行

1. 准备 MySQL 8.0，创建数据库（utf8mb4）：

   ```sql
   CREATE DATABASE onecoding DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```

2. 安装后端依赖并启动：

   ```bash
   python -m venv .venv
   # Windows: .venv\Scripts\activate
   source .venv/bin/activate
   pip install -r doc/requirements.txt

   export ONECODING_DB_HOST=127.0.0.1
   export ONECODING_DB_PORT=3306
   export ONECODING_DB_USER=root
   export ONECODING_DB_PASSWORD='你的密码'
   export ONECODING_DB_NAME=onecoding
   python -m backend.app
   ```

3. 构建前端（Flask 会托管 `frontend/dist`）：

   ```bash
   npm --prefix frontend install
   npm --prefix frontend run build
   ```

4. 访问 <http://localhost:3000>。

前端开发模式（热更新，Vite 将 `/api` 代理到 `http://127.0.0.1:3000`）：

```bash
# 终端 1：启动后端（3000）
python -m backend.app

# 终端 2：启动前端（5173）
npm --prefix frontend run dev
```

## 配置项

| 环境变量                    | 默认值                              | 说明                                                        |
| --------------------------- | ----------------------------------- | ----------------------------------------------------------- |
| `HOST`                      | `0.0.0.0`                           | 后端监听地址                                                |
| `PORT`                      | `3000`                              | 后端监听端口                                                |
| `ONECODING_DB_HOST`         | `127.0.0.1`                         | MySQL 主机                                                  |
| `ONECODING_DB_PORT`         | `3306`                              | MySQL 端口                                                  |
| `ONECODING_DB_USER`         | `root`                              | MySQL 用户                                                  |
| `ONECODING_DB_PASSWORD`     | 空                                  | MySQL 密码                                                  |
| `ONECODING_DB_NAME`         | `onecoding`                         | 数据库名（仅允许字母、数字、下划线）                        |
| `ONECODING_DATABASE_URL`    | 空                                  | 连接串 `mysql://user:pass@host:port/db`，设置后覆盖上述项   |
| `DATABASE_URL`              | 空                                  | 同 `ONECODING_DATABASE_URL` 的兼容别名                      |
| `ONECODING_SECRET_KEY`      | `onecoding-local-secret-change-me`  | 会话签名密钥，生产环境务必修改                              |
| `ONECODING_SESSION_HOURS`   | `12`                                | 登录会话有效期（小时）                                      |
| `ONECODING_COOKIE_SECURE`   | `0`                                 | 是否仅通过 HTTPS 发送会话 Cookie（`1/true/yes/on` 启用）    |
| `ONECODING_AI_BASE_URL`     | 空                                  | AI 接口 Base URL（页面配置优先）                            |
| `ONECODING_AI_MODEL`        | 空                                  | AI 模型名（页面配置优先）                                   |
| `ONECODING_AI_API_KEY`      | 空                                  | AI API Key（页面配置优先，接口不回显）                      |
| `VITE_API_TARGET`           | `http://127.0.0.1:3000`             | 前端开发服务器 `/api` 代理目标                              |
| `SMOKE_PORT`                | `3199`                              | 冒烟测试临时服务端口                                        |

## 演示账号

首次启动自动写入以下演示账号，请在登录页直接输入对应的用户名与密码：

| 用户名      | 密码          | 角色                            |
| ----------- | ------------- | ------------------------------- |
| `admin`     | `admin123`    | 系统管理员（admin）             |
| `manager`   | `manager123`  | 研究管理员（study_manager）     |
| `coder1`    | `coder123`    | 编码员（coder）                 |
| `reviewer1` | `reviewer123` | 复核员（reviewer）              |
| `medical1`  | `medical123`  | 医学审核员（medical_reviewer）  |
| `sponsor1`  | `sponsor123`  | 申办方审批人（sponsor_approver）|
| `readonly`  | `readonly123` | 只读用户（read_only）           |

> 演示账号仅用于本地体验，部署到实际环境前请修改密码与 `ONECODING_SECRET_KEY`。
>
> 当前内置词典为演示数据，不代表正式 MedDRA / WHODrug 授权词典内容；仅用于流程验证，不可用于真实临床试验编码，正式使用前须导入已授权词典并通过验证。

## 测试

项目提供端到端冒烟测试脚本，覆盖认证、权限、导入、预编码、编码、多级复核、质疑、同义词治理、锁库 / 解锁、报表导出与审计哈希链校验：

```bash
# 需要可创建 / 删除临时数据库的 MySQL 账号
export ONECODING_DB_HOST=127.0.0.1
export ONECODING_DB_PORT=3306
export ONECODING_DB_USER=root
export ONECODING_DB_PASSWORD='你的密码'
python scripts/smoke_test.py
```

脚本会在 `SMOKE_PORT`（默认 `3199`）启动临时服务，使用独立临时数据库，运行结束后自动删除临时数据库与日志。

## 参与贡献

- 需求与行为以 [URS](doc/URS_医学编码系统.md) 为基线，变更功能前请先同步需求文档
- 提交前请确保 `python scripts/smoke_test.py` 通过，并重新构建前端验证页面
- 请勿提交真实患者数据、生产密钥或 `.env` 文件

## 许可证

本仓库当前未附带开源许可证文件；未经授权请勿对外分发。MedDRA、WHO Drug 等词典数据的使用须遵守相应授权协议。
