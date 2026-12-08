# MailPanel · 邮件收件箱

> **给你自己的域名配一个「任意前缀都能收」的验证码收件箱。**
> 基于 Cloudflare Email Routing + Workers + D1，免费额度即可跑，**不需要公网 IP、不需要开 25 端口、不需要服务器常开**。

<p>
<img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white">
<img alt="D1" src="https://img.shields.io/badge/Database-D1-0051FF">
<img alt="License" src="https://img.shields.io/badge/License-MIT-green">
<img alt="No build step" src="https://img.shields.io/badge/frontend-vanilla%20JS-yellow">
</p>

![收件箱总览](docs/screenshots/preview-inbox.png)

---

## 这个项目是做什么的

注册海外服务时，经常需要「一个能收验证码的邮箱」。用 Gmail 小号、临时邮箱，要么收不到、要么过期、要么把验证码和日常邮件混在一起。

**MailPanel 把「收验证码」这件事单独抽出来：**

1. 你有自己的域名（例如 `example.com`），把它接入 Cloudflare；
2. 开启 **Email Routing 的 catch-all（全收）**，所有 `*@example.com` 的邮件都投递给本项目部署的 Email Worker；
3. Worker 用 `postal-mime` 解析邮件，**自动提取验证码和链接**，写进 Cloudflare D1；
4. 打开网页面板，按域名/关键词搜索，**一键复制验证码**，不需要提前创建任何邮箱地址。

注册时邮箱随手填 `openai-7f3k2@example.com`、`x9q2@example.com` 都行，邮件会出现在面板里，验证码直接用。

> ⚠️ 这不是传统邮箱：**不支持 IMAP/POP3/SMTP 发信**，也不适合当日常邮箱。它是「注册收码专用收件箱」。

### 它解决的问题

| 传统做法 | 痛点 | MailPanel |
|---|---|---|
| Gmail `+` 别名 | 一个账号只能开有限别名，容易和家人邮件混在一起 | 任意前缀，无限地址 |
| 临时邮箱网站 | 公共、随时关停、验证码被别人看到 | 自己的域名、自己的数据库、自己的面板 |
| 自建 Postfix/Mailcow | 家宽 25 端口被封、无 rDNS、IP 信誉差 | 收信走 Cloudflare 边缘，不碰家用网络 |
| 只做邮件转发 | 验证码要到常用邮箱里翻 | 专用面板，验证码高亮、一键复制 |

---

## 功能特性

- **任意前缀收信（catch-all）**：`*@example.com` 全部接收，多个域名共用一个收件箱。
- **验证码自动提取**：识别 4–10 位数字 / 字母数字组合、`123-456` 形式，结合主题与关键词打分，误报率低。
- **网页收件箱**：按域名筛选，搜索收件人 / 发件人 / 主题 / 验证码；纯文本与安全 HTML 双预览；复制验证码 / 链接；删除邮件。
- **多用户 + 细粒度权限**
  - 管理员：所有域名、所有邮件、用户/域名/审计/设置；
  - 普通用户：只看被授权的域名，或被授权的地址规则（`foo@`、`reg*@`、`*@`）。
- **TOTP 二级认证（分级）**：Google / Microsoft Authenticator、1Password 等。
  - 管理员**强制**绑定，未绑定只能停在绑定页；
  - 普通用户可「跳过，稍后设置」，之后随时在设置里启用；
  - 绑定成功给 10 个一次性恢复码（只显示一次，只存哈希）。
- **域名管理不碰云端 Token**：面板里的「添加 / 刷新 / 清理旧 MX / 停用」写进 D1 任务队列，由**本地执行器**用本地 Token 调 Cloudflare API，Worker 永远拿不到 Token。
- **审计日志**：登录、2FA、用户/权限/域名变更、删信等关键操作。
- **安全基线**：PBKDF2-SHA256 密码哈希、HttpOnly/Secure/SameSite Cookie、CSRF Token、Origin 校验、登录限速、CSP、HSTS、邮件 HTML 沙箱预览。
- **三种语言 + 明暗主题**：简体中文 / 繁體中文 / English，白天 / 黑夜，选择本地持久化。
- **零前端构建**：原生 HTML + CSS + ES Module，无框架、无打包器、无外部 CDN 资源。

---

## 界面预览（本地演示数据）

下面所有截图都来自**本地预览模式**（`wrangler dev` + `scripts/seed-demo.mjs` 生成的演示数据：`brandmail.com` / `shopmail.net` / `devmail.io`），不包含任何真实域名或真实邮件。

### 收件箱：多域名聚合 + 验证码高亮

![收件箱](docs/screenshots/preview-inbox.png)

- 左侧是域名与收件箱，多个域名共用一个列表，点击即可按域名过滤；
- 中间列表直接显示**收件地址、验证码、邮件大小**，不用打开就能复制；
- 顶部可按收件人 / 发件人 / 主题 / 验证码搜索。

### 邮件详情：验证码「黑屏」+ 安全预览

![邮件详情](docs/screenshots/preview-detail.png)

- 验证码用像素字体做成黑底红框的「仪表盘屏幕」，一眼就能看到；
- 支持纯文本 / HTML 预览 / 提取到的链接三个标签页；
- HTML 在 `sandbox` iframe 中渲染，脚本、图片、表单、外链都会被清理，避免跟踪像素与 XSS。

### 域名管理：面板提交，本地执行器执行

![域名管理](docs/screenshots/preview-domains.png)

- 顶部横幅显示**本地执行器在线/离线**；离线时任务排队，不影响收信；
- 支持添加域名、刷新状态、清理旧 MX、停用；每条域名显示状态、catch-all、邮件数、NS、最后检查时间；
- 下方是任务队列与执行结果，执行器每 5 秒轮询一次。

### 用户与权限

![用户管理](docs/screenshots/preview-users.png)

- 新建用户自动生成初始密码；支持授权、重置 2FA、禁用、删除；
- 授权可以是「整个域名」，也可以是「地址规则」（`foo@domain` / `reg*@domain` / `*@domain`）。

### 设置

![设置](docs/screenshots/preview-settings.png)

- 二级认证状态、面板名称、邮件保留天数；
- 系统信息（Worker 名称、Cloudflare 账号、执行器心跳、收件箱地址）；
- 账户资料与修改密码（都需要验证当前密码）。

### 二级认证：管理员强制，普通用户可跳过

| 管理员：必须绑定，没有跳过 | 普通用户：可跳过，稍后启用 |
|---|---|
| ![管理员强制 2FA](docs/screenshots/2fa-required.png) | ![普通用户可跳过](docs/screenshots/2fa-setup.png) |

![设置里的二级认证](docs/screenshots/settings-2fa.png)

---

## 架构

```
外部发件方
   │  SMTP 25
   ▼
route1/2/3.mx.cloudflare.net          Cloudflare Email Routing（免费，入站不限量）
   │  catch-all: *@example.com
   ▼
Email Worker（本项目，部署在 Cloudflare 边缘）
   ├─ postal-mime 解析 MIME
   ├─ 提取验证码 / 链接
   └─ 写入 D1
   ▼
https://mail.example.com
   └─ 登录（密码 + TOTP）→ 收件箱 / 域名 / 用户 / 审计 / 设置

域名管理（Cloudflare API Token 只在本地）：
面板 → D1.domain_requests → 本地执行器 scripts/runner.mjs → Cloudflare API
                              └─ 回写 D1.domains / domain_requests
```

**关键设计：**

- **收信不依赖你的机器**：收信发生在 Cloudflare 边缘，家里的 NAS/电脑关机也不丢信；
- **Token 不上云**：面板只写任务队列，真正调 Cloudflare API 的是本地执行器；Worker 里没有 `CF_API_TOKEN`；
- **不需要公网 IP / 端口映射 / 隧道**：Cloudflare 的 MX 直接投递到 Worker。

为什么不用「Cloudflare 隧道 + 自建邮件服务器」？见 [docs/可行性报告.md](docs/可行性报告.md)：隧道只支持 HTTP(S) 回源，外部 SMTP 客户端无法完成握手；家宽 25 端口入站也被封。

---

## 本地预览（5 分钟，不需要 Cloudflare 账号）

适合看效果、改前端、调 API。

```bash
git clone <your-repo-url> mail-panel
cd mail-panel
npm install

npm run db:local      # 建本地 D1 表
npm run seed:demo     # 写入 3 个演示域名 + 7 封演示邮件（只写本地库）
npm run dev           # http://127.0.0.1:8787
```

然后：

- 打开 <http://127.0.0.1:8787>，用演示账号登录：
  - 管理员：`admin@test.local` / `PreviewMail2026!`
  - 普通用户：`user@test.local` / `PreviewUser2026!`
- 或免登录进入：`http://127.0.0.1:8787/dev-login?token=<DEV_LOGIN_TOKEN>`
  - 把 `.dev.vars.example` 复制成 `.dev.vars`，里面的 `DEV_LOGIN_TOKEN` 就是令牌；
  - 本地预览默认 `DEV_INSECURE_COOKIES=1`，`/dev-login` 才会生效；生产环境该值为 `0`，该路由返回 404。

> 本地数据在 `.wrangler/state/`，随时 `npm run seed:demo` 重置。不会碰生产数据库。

---

## 部署到 Cloudflare（完整流程）

> 下面用 `example.com` 代替你的域名。**凡是出现 `example.com` 的地方都要换成你自己的域名。**

### 0. 前置条件

- 一个 Cloudflare 账号（免费版即可）；
- 一个已经接入 Cloudflare 的域名（NS 指向 Cloudflare，状态 Active）；
- 本机 Node.js **22.12+**（`wrangler 4` 的最低要求；推荐 24 LTS）。

### 1. 安装依赖

```bash
git clone <your-repo-url> mail-panel
cd mail-panel
npm install
```

### 2. 登录 Cloudflare

两种方式二选一：

```bash
# 方式 A：浏览器授权（推荐新手）
npx wrangler login

# 方式 B：API Token（适合服务器 / CI）
export CLOUDFLARE_API_TOKEN="你的 Token"
```

> Token 的权限清单见文末「Cloudflare API Token 怎么建」。**不要把 Token 写进代码或提交到 Git。**

### 3. 创建 D1 数据库

```bash
npx wrangler d1 create mail_panel
```

把输出里的 `database_id` 填进 `wrangler.toml`：

```toml
[[d1_databases]]
binding = "DB"
database_name = "mail_panel"
database_id = "粘贴你的 database_id"
```

### 4. 建表

```bash
npm run db:remote
```

新库执行 `schema.sql` 即可。如果是从旧版本升级、`users` 表还没有 `totp_skipped_at` 列，**先**执行一次迁移（只能执行一次，SQLite 没有 `ADD COLUMN IF NOT EXISTS`）：

```bash
npx wrangler d1 execute mail_panel --remote --file=migrations/20261206-2fa-optional.sql
```

### 5. 设置会话密钥

```bash
openssl rand -hex 32 | npx wrangler secret put SESSION_SECRET
```

可选：在 `wrangler.toml` 的 `[vars]` 里填 `CF_ACCOUNT_ID`（只影响设置页「系统信息」的展示）。

### 6. 部署 Worker

```bash
npm run deploy
```

默认 `workers_dev = true`，部署成功会得到一个 `https://mail-panel.<你的子域>.workers.dev` 地址，先打开确认能访问登录页。

### 7. 绑定自定义域名

编辑 `wrangler.toml`，取消注释并改成你的域名，同时关闭 workers.dev：

```toml
workers_dev = false

[[routes]]
pattern = "mail.example.com"
custom_domain = true
```

再执行一次 `npm run deploy`，Cloudflare 会自动签发证书并绑定 `https://mail.example.com`。

> 有多个域名就用多个 `[[routes]]`，并把域名写进 `[vars] PANEL_HOSTS`（逗号分隔），用于 Origin 校验。

### 8. 开启 Email Routing 并指向 Worker

Cloudflare Dashboard → 选中你的域名 → **Email** → **Email Routing**：

1. 首次进入点 **Enable Email Routing**，Cloudflare 会自动添加 MX / SPF / DKIM 记录；
2. 进入 **Routing rules** → **Catch-all address**；
3. Action 选 **Send to a Worker**，目标选 `mail-panel`，保存并启用。

> **命名规则优先于 catch-all**：如果你之前给某些地址配过转发（例如 `sales@example.com`），它们仍会按旧规则转发，不会进面板。要让它们进面板，先删除/停用对应规则。

### 9. 创建第一个管理员

```bash
node scripts/create-admin.mjs --email you@example.com --name "管理员" --remote
```

脚本会打印随机密码（也可以 `--password "..."` 指定，至少 12 位）。

登录后**管理员会被强制要求绑定 TOTP**：扫码 → 输入 6 位验证码 → 保存 10 个恢复码，之后才能进入面板。

### 10. 测试收信

用任意邮箱给 `test-abc123@example.com` 发一封信，主题写 `Your verification code`，正文写 `123456`。几秒后面板收件箱就会出现这封邮件，验证码被高亮提取。

也可以从本机直接投递（Cloudflare MX 通常对家宽 IPv4 放行）：

```bash
python3 - <<'PY'
import smtplib
msg = ("From: test@example.com\r\n"
       "To: test-abc123@example.com\r\n"
       "Subject: Your verification code\r\n"
       "Content-Type: text/plain; charset=utf-8\r\n"
       "\r\n"
       "Your verification code is 123456\r\n")
s = smtplib.SMTP("route1.mx.cloudflare.net", 25, timeout=20)
s.sendmail("test@example.com", ["test-abc123@example.com"], msg.encode())
s.quit()
print("sent")
PY
```

> 如果本机出站 25 被运营商封锁，用 Gmail / Outlook 发即可。

### 11. 安装本地执行器（域名管理）

执行器负责用本地 Token 处理域名任务，并每天清理过期数据。**它不需要和 Worker 在同一台机器**，只要是能访问 Cloudflare API 的常开主机即可；但这台主机上要有本项目源码并执行过 `npm install`。下面的例子假设项目放在 `/opt/mail-panel`，请按实际路径替换。

```bash
# 1) 准备 Token 文件（权限 600，不要提交 Git）
sudo mkdir -p /opt/mail-panel
sudo tee /opt/mail-panel/cf_token.txt >/dev/null <<'EOF'
粘贴你的 Cloudflare API Token
EOF
sudo chmod 600 /opt/mail-panel/cf_token.txt

# 2) 先手动跑一次确认能连上
cd /opt/mail-panel
npm run runner
```

确认无报错后，用 systemd 常驻（把路径换成你的实际目录）：

```bash
sudo tee /etc/systemd/system/mail-panel-runner.service >/dev/null <<'EOF'
[Unit]
Description=MailPanel local domain runner (Cloudflare token stays local)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/mail-panel
ExecStart=/usr/bin/node /opt/mail-panel/scripts/runner.mjs
Environment="CF_TOKEN_FILE=/opt/mail-panel/cf_token.txt"
Environment="RUNNER_INTERVAL_MS=5000"
Restart=always
RestartSec=5
User=mailpanel
Group=mailpanel
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now mail-panel-runner
sudo systemctl status mail-panel-runner --no-pager
```

> `WorkingDirectory=` 后面不要加引号，否则 systemd 会报 “path is not valid”。
> 执行器也可以用 `CF_TOKEN_FILE` 指向任意路径；不设置时默认读项目根目录的 `cf_token.txt`。

然后回到面板 → **域名** → 输入 `example.com` → **提交添加任务**：

- 域名已在 Cloudflare 且 Active：自动启用 Email Routing、添加 MX/SPF/DKIM、把 catch-all 指向 Worker；
- 检测到旧 MX：任务会提示，点 **清理旧 MX** 再刷新；
- 全新域名：任务结果会显示 Cloudflare 分配的 NS，去注册商改完再点 **刷新**。

也可以不经过面板，直接用 CLI：

```bash
node scripts/domain-admin.mjs list
node scripts/domain-admin.mjs add example.com
node scripts/domain-admin.mjs refresh example.com
node scripts/domain-admin.mjs cleanup-mx example.com
node scripts/domain-admin.mjs disable example.com
node scripts/domain-admin.mjs rules example.com
```

---

## 构建与发布

项目没有前端构建步骤（`public/` 就是最终静态资源），Worker 由 wrangler 在部署时打包。

```bash
npm ci          # 按 lockfile 安装
npm run check   # 全部 JS 语法检查
npm run build   # 等价于 wrangler deploy --dry-run --outdir dist
npm run deploy  # 真正部署
```

`npm run build` 的产物：

```
dist/
├── index.js       # 打包后的 Worker（含 postal-mime / qrcode，可直接审阅）
└── README.md      # wrangler 生成的说明（静态资源需单独上传）
```

- `dist/index.js` 用于**审计 / 比对 / 排查**；正式部署仍用 `npm run deploy`（wrangler 会同时上传 `public/` 静态资源）。
- 需要可归档的源码包时：

  ```bash
  git archive --format=zip --prefix=mail-panel/ HEAD -o mail-panel-source.zip
  ```

  只会打包已跟踪文件，天然排除 `node_modules/`、`.dev.vars`、`cf_token.txt`。
- 发版建议：打 tag（`git tag v1.0.0 && git push --tags`），在 GitHub Release 里附上源码 zip 与 `dist/index.js`。

---

## 配置项

### `wrangler.toml [vars]`

| 变量 | 默认 | 说明 |
|---|---|---|
| `WORKER_NAME` | `mail-panel` | Worker 名称，域名管理时把 catch-all 指向它 |
| `PANEL_HOSTS` | 空 | 允许的面板域名，逗号分隔；空则用请求 Host 做 Origin 校验（生产建议显式填写） |
| `PBKDF2_ITERATIONS` | `12000` | 密码哈希迭代次数。免费 Workers 单次 CPU 10ms，不宜调高 |
| `DEV_INSECURE_COOKIES` | `0` | `1` = 本地预览模式（非 Secure Cookie + 开 `/dev-login`），**生产必须为 0** |
| `CF_ACCOUNT_ID` | 空 | 仅用于设置页展示 |

### Secrets

| Secret | 必填 | 说明 |
|---|---|---|
| `SESSION_SECRET` | ✅ | 会话签名密钥，`openssl rand -hex 32` 生成 |

### 本地 `.dev.vars`

复制 `.dev.vars.example` 为 `.dev.vars`（已被 `.gitignore` 忽略）。

---

## 本地执行器

### 工作原理

1. 管理员在面板提交域名任务；
2. Worker 写入 D1 `domain_requests`（pending）；
3. 本地 `runner.mjs` 每 5 秒轮询；
4. 执行器读取本地 `cf_token.txt`，调用 `domain-admin.mjs … --json`；
5. 脚本用 Cloudflare API 完成操作，回写 `domains` 与任务状态；
6. 面板按当前语言渲染任务日志。

### 每日清理

执行器每天执行一次：

- 删除超过保留期的邮件（默认 90 天）；
- 删除过期会话；
- 删除 7 天前的登录记录；
- 删除 180 天前的审计日志。

### 常用命令

```bash
sudo systemctl status mail-panel-runner
sudo systemctl restart mail-panel-runner
sudo journalctl -u mail-panel-runner -f
```

---

## Cloudflare API Token 怎么建

Dashboard → 右上角头像 → **My Profile** → **API Tokens** → **Create Token** → **Create Custom Token**。

**账户权限（Account）**

| 权限 | 级别 |
|---|---|
| Workers Scripts | 读取 + 编辑 |
| D1 | 读取 + 编辑 |
| Account Settings | 读取（可选） |

**区域权限（Zone）**，资源选「所有区域」或你实际使用的域名

| 权限 | 级别 |
|---|---|
| Zone | 读取 + 编辑 |
| DNS | 读取 + 编辑 |
| Zone Settings | 读取 + 编辑 |
| Email Routing Rules | 读取 + 编辑 |
| Workers Routes | 读取 + 编辑 |

- **不要**勾「用户（User）」策略，权限过大且本项目不需要；
- 「DNS」和「DNS 设置」是两个权限，MX/SPF/DKIM 需要的是 **DNS**；
- Account Resources / Zone Resources 都选你的账号；
- Client IP Filtering、TTL 留空。

Token 保存到执行器所在主机的 `/opt/mail-panel/cf_token.txt`（`chmod 600`），不要提交 Git。

---

## 项目结构

```
mail-panel/
├── wrangler.toml           # Worker / D1 / 静态资源配置（部署前改成你自己的 ID 与域名）
├── schema.sql              # D1 建表语句
├── migrations/             # 已上线库的一次性迁移（手工执行）
├── src/
│   ├── index.js            # 路由 / API / 入口
│   ├── auth.js             # 密码、会话、TOTP、恢复码、限速、审计
│   ├── mail.js             # MIME 解析、验证码/链接提取（HTML 清洗在前端预览层）
│   ├── email.js            # Email Worker 收信处理
│   ├── messages.js         # 邮件查询与权限
│   ├── users.js            # 用户与授权
│   ├── domains.js          # 域名数据结构
│   ├── cf.js               # Cloudflare API 客户端（本地执行器侧）
│   └── util.js / errors.js
├── public/                 # 原生前端（无构建）
│   ├── index.html
│   └── assets/{app.js,app.css,favicon.svg}
├── scripts/
│   ├── create-admin.mjs    # 创建/重置管理员
│   ├── domain-admin.mjs    # 本地域名管理 CLI（支持 --json）
│   ├── runner.mjs          # 本地任务执行器（systemd 常驻）
│   └── seed-demo.mjs       # 生成演示数据（只写本地 D1）
├── docs/
│   ├── 开发文档.md          # 架构、接口、错误码、多语言扩展
│   ├── 可行性报告.md        # 为什么不用自建 MTA / 隧道
│   ├── archive/            # 历史设计文档（已过时，仅存档）
│   └── screenshots/        # 界面截图
├── .github/workflows/ci.yml
├── CONTRIBUTING.md
├── SECURITY.md
└── LICENSE
```

---

## 接口约定（二次开发）

- 所有接口同源、`credentials: same-origin`；写操作需要 `X-CSRF-Token`。
- 失败统一返回 `{ error, code?, params? }`，`code` 是稳定的机器可读标识，前端据此取多语言文案：

  ```json
  {"error":"邮箱或密码错误","code":"bad_credentials"}
  ```

- 域名任务回执 code：`domain.queued_add` / `domain.queued_refresh` / `domain.queued_cleanup` / `domain.queued_disable` / `domain.task_exists`。
- 2FA 分级：`POST /api/login` 与 `GET /api/me` 返回 `twofa_required`（管理员恒为 `true`）与 `twofa_optional`（普通用户恒为 `true`）。
  - `POST /api/2fa/skip`：普通用户记录跳过；管理员返回 `403 admin_2fa_required`；已启用返回 `400 twofa_on`。
  - 管理员未启用 2FA 时访问业务接口返回 `403 needs_2fa`。

完整错误码表与前端扩展方式见 [docs/开发文档.md](docs/开发文档.md)。

---

## 安全说明

- **API Token 只存在本地**：Worker 没有 `CF_API_TOKEN`，浏览器更拿不到；域名操作通过 D1 队列交给本地执行器。
- **密码**：PBKDF2-SHA256（默认 12,000 次迭代），每用户独立盐。这是免费版 Workers 10ms CPU 限制下的折中值；升级到 Paid 后可调高 `PBKDF2_ITERATIONS`。
- **2FA**：管理员强制 TOTP；普通用户可跳过但可随时启用；恢复码只存哈希、只展示一次。
- **会话**：`__Host-mail_session`，HttpOnly + Secure + SameSite=Lax，12 小时过期。
- **写操作**：CSRF Token + Origin 校验；登录按邮箱与 IP 双维度限速。
- **邮件 HTML**：`sandbox` iframe + 清理脚本/图片/表单/外链，避免跟踪像素和 XSS。
- **响应头**：CSP、HSTS、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`。
- **数据位置**：邮件正文存放在 Cloudflare D1（平台侧静态加密），**不是只存在本地**。需要「只存本地」要另做镜像方案。

> 这些验证码等于很多账号的钥匙。请务必使用强密码、开启 TOTP、不要把面板暴露在无 HTTPS 的地址上。发现安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

---

## 已知限制

- Email Routing 单封最大 25 MiB；Worker 只读取前 1 MiB 用于解析与展示。
- 每个域名最多 200 条命名规则；catch-all 是单独总开关，且命名规则优先。
- Workers 免费版单次 CPU 10ms，复杂 MIME 可能 `EXCEEDED_CPU`；频繁失败可升级 Workers Paid（$5/月）。
- 不支持发信（可另接 Cloudflare Email Sending 或第三方 SMTP 中继）。
- `.xyz` 等后缀可能被部分海外服务风控，这不是 MX/SPF/DKIM 配置问题。
- 添加全新域名时，NS 必须由你在注册商处修改，面板/执行器无法代改。
- 域名管理依赖本地执行器在线；离线时任务排队，但**收信不受影响**。
- 生产控制台可能有 2 条 CSP 报错：Cloudflare 边缘注入的挑战脚本 / Web Analytics 被 `script-src 'self'` 拦下，功能不受影响；可在该 zone 关闭 Web Analytics。

---

## 常见问题

**Q：域名一直显示「等待 NS」？**
A：Cloudflare zone 还没 Active。去注册商把 NS 改成 Cloudflare 分配的两条地址，生效后再提交刷新任务。

**Q：状态「需处理」，提示非 Cloudflare MX？**
A：提交「清理旧 MX」任务。清理前确认旧 MX 不再需要。

**Q：发到随机地址被拒，返回 `550 5.1.1 Address does not exist`？**
A：catch-all 没开。提交刷新任务，或在 Dashboard → Email Routing → Routing rules 确认 Catch-all 为 Active 且 Action 是 Worker。

**Q：面板显示「本地执行器离线」？**
A：`sudo systemctl status mail-panel-runner`，再看 `sudo journalctl -u mail-panel-runner -n 50`。执行器不在线不影响收信。

**Q：收不到邮件？**
A：依次检查：域名状态是否「正常」→ MX 是否指向 `route1/2/3.mx.cloudflare.net` → catch-all 是否开启 → 发件方是否被 Cloudflare 拒收（看 Email Routing 活动日志）。

**Q：丢失 2FA 手机？**
A：用恢复码登录；或让管理员在「用户」页点「重置 2FA」；或重新运行 `scripts/create-admin.mjs`（会重置密码并清空该账号 2FA）。

**Q：普通用户可以不开 2FA 吗？管理员可以吗？**
A：普通用户可以（首次登录点「跳过，稍后设置」，是持久选择）；管理员不行，绑定页没有跳过入口，直接调 `/api/2fa/skip` 也会返回 `403 admin_2fa_required`。

**Q：忘记管理员密码？**
A：`node scripts/create-admin.mjs --email you@example.com --name 管理员 --remote`，会重置密码和 2FA。

**Q：怎么本地开发？**
A：见上文「本地预览」。前端改完刷新即可，没有构建步骤。

**Q：怎么看 Worker 日志？**
A：`npx wrangler tail mail-panel`。

---

## 参考

- Email Routing 限制：<https://developers.cloudflare.com/email-service/platform/limits/>
- Email Routing 规则 / catch-all：<https://developers.cloudflare.com/email-service/configuration/email-routing-addresses/>
- Email Worker 处理器：<https://developers.cloudflare.com/email-service/api/route-emails/email-handler/>
- Email Service 定价：<https://developers.cloudflare.com/email-service/platform/pricing/>
- Cloudflare Tunnel 支持协议：<https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/protocols/>
- API Token 权限：<https://developers.cloudflare.com/fundamentals/api/reference/permissions/>

---

## 贡献与许可

欢迎 Issue / PR，动手前请读 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [docs/开发文档.md](docs/开发文档.md)。

[MIT](LICENSE)
