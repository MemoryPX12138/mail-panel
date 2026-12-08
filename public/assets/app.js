/* Mail panel frontend (vanilla ES module, no external dependencies). */

const app = document.getElementById('app');

const state = {
  me: null,
  csrf: '',
  panelName: '',
  retentionDays: 90,
  domains: [],
  stats: { total: 0, today: 0, domains: 0 },
  view: 'inbox',
  filterDomain: '',
  query: '',
  messages: [],
  total: 0,
  selected: null,
  loading: false,
  users: [],
  adminDomains: [],
  domainRequests: [],
  runnerOnline: false,
  audit: [],
  settings: null,
  grantsUser: null,
};

// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

function clear(node) {
  node.replaceChildren();
  return node;
}

// ---------------------------------------------------------------------------
// i18n：文案字典（zh-Hans 默认 / zh-Hant / en）
// 约定：
//   1. 界面文案一律走 t('key')，不要在渲染函数里写死中文；
//   2. DOM 契约（id / class / 状态修饰串 ready|pending|… ）与 API 字段一律不翻译；
//   3. 词条里的 {name} 是占位符；带计数的词条额外提供 `key#one` 单数形式（仅英文需要）；
//   4. 语言名（简体中文 / 繁體中文 / English）按惯例用各自的母语书写，不进字典。
// ---------------------------------------------------------------------------

const LANGS = [
  { code: 'zh-Hans', label: '简体中文' },
  { code: 'zh-Hant', label: '繁體中文' },
  { code: 'en', label: 'English' },
];
const LANG_KEY = 'mailpanel-lang';
// 日期本地化用的 locale（与界面语言一致）
const LOCALES = { 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW', en: 'en-CA' };

const I18N = {
  'zh-Hans': {
    // 通用
    'app.defaultTitle': '邮件收件箱',
    'common.loading': '加载中…',
    'common.refresh': '刷新',
    'common.save': '保存',
    'common.saving': '保存中…',
    'common.copy': '复制',
    'common.delete': '删除',
    'common.close': '关闭',
    'common.reset': '重置',
    'common.unset': '未设置',
    'common.online': '在线',
    'common.offline': '离线',
    // 主题 / 语言
    'theme.toggle': '切换白天 / 黑夜模式',
    'theme.toDark': '已切换到黑夜模式',
    'theme.toLight': '已切换到白天模式',
    'lang.select': '选择语言',
    'lang.list': '语言',
    'lang.switched': '语言已切换为简体中文',
    // API / 剪贴板 / 提示
    'api.failed': '请求失败 (HTTP {status})',
    'toast.copied': '已复制到剪贴板',
    'toast.copyFailed': '复制失败，请手动选择',
    'toast.deleted': '已删除',
    // 认证
    'auth.title': '登录邮件收件箱',
    'auth.sub': '使用管理员分配的账号登录。管理员必须启用二级认证；普通用户可以先跳过，稍后在「设置」中开启。',
    'auth.setupNeeded': '系统尚未初始化。请先在部署环境运行 scripts/create-admin.mjs 创建第一个管理员账号。',
    'auth.login': '登录',
    'auth.loggingIn': '登录中…',
    'auth.backToLogin': '返回登录',
    'field.email': '邮箱',
    'field.password': '密码',
    'field.name': '名称',
    'field.role': '角色',
    // 二级认证
    'totp.title': '二级认证',
    'totp.sub': '打开身份验证器 App，输入当前 6 位验证码。',
    'totp.code': '6 位验证码',
    'totp.recoveryCode': '恢复码（XXXX-XXXX）',
    'totp.useRecovery': '使用一次性恢复码',
    'totp.submit': '验证并登录',
    'totp.verifying': '验证中…',
    // 2FA 绑定
    'setup.title': '设置二级认证',
    'setup.sub': '用身份验证器 App（Google Authenticator、Microsoft Authenticator、1Password 等）扫描二维码，绑定后输入 6 位验证码即可启用。',
    'setup.required': '管理员账号必须启用二级认证，启用后才能进入面板。',
    'setup.optional': '二级认证尚未启用。你可以现在启用，也可以跳过，稍后在「设置」中开启。',
    'setup.skip': '跳过，稍后设置',
    'setup.skipping': '正在跳过…',
    'setup.code': '输入 App 中的 6 位验证码',
    'setup.generate': '生成二维码',
    'setup.generating': '生成中…',
    'setup.enable': '启用二级认证',
    'setup.secret': '手动密钥：{secret}',
    // 恢复码
    'recovery.title': '保存恢复码',
    'recovery.sub': '这些恢复码只显示一次。丢失手机时可用其中任意一个登录，每个只能用一次。',
    'recovery.copyAll': '复制全部',
    'recovery.ack': '我已将恢复码保存到安全的地方',
    'recovery.done': '我已保存，进入收件箱',
    // 致命错误
    'fatal.title': '无法加载',
    'fatal.retry': '重试',
    // 顶栏
    'nav.inbox': '收件箱',
    'nav.domains': '域名',
    'nav.users': '用户',
    'nav.audit': '审计',
    'nav.settings': '设置',
    'role.admin': '管理员',
    'role.user': '用户',
    'nav.logout': '退出',
    // 收件箱
    'inbox.allMail': '全部邮件',
    'inbox.sidebarTitle': '域名与收件箱',
    'inbox.sidebarSub': '多个域名共用一个收件箱（{n} 个域名）',
    'inbox.anyPrefix': '任意前缀都会被接收。收件地址形如：',
    'inbox.search': '搜索收件人 / 发件人 / 主题 / 验证码',
    'inbox.empty': '还没有收到邮件',
    'inbox.emptyHint': '把任意前缀的地址填到注册表单里即可。',
    'inbox.meta.domain': '{name} · {n} 封',
    'inbox.meta.all': '全部域名 · {domains} 个域名 · {n} 封',
    'detail.select': '选择左侧邮件查看内容',
    // 邮件列表 / 详情
    'msg.noSubject': '(无主题)',
    'msg.unknownSender': '未知发件人',
    'detail.tab.text': '纯文本',
    'detail.tab.html': 'HTML 预览',
    'detail.tab.links': '链接 ({n})',
    'detail.noBody': '(无正文)',
    'detail.noHtml': '这封邮件没有 HTML 正文',
    'detail.noLinks': '没有提取到链接',
    'detail.received': '已接收',
    'detail.deleteConfirm': '确定删除这封邮件？',
    'detail.rcpt': '收件人',
    'detail.from': '发件人',
    'detail.time': '时间',
    'detail.size': '大小',
    'detail.codeHint': '自动提取的验证码',
    'detail.copyCode': '复制验证码',
    // 域名状态 / 任务状态
    'status.ready': '正常',
    'status.pending': '等待 NS',
    'status.misconfigured': '需处理',
    'status.disabled': '已停用',
    'request.pending': '排队中',
    'request.running': '执行中',
    'request.done': '完成',
    'request.error': '失败',
    'action.add': '添加',
    'action.refresh': '刷新',
    'action.cleanupMx': '清理 MX',
    'action.disable': '停用',
    // 域名管理
    'domains.title': '域名管理',
    'domains.runnerOnline': '本地执行器在线：域名操作会排队，通常 5–10 秒完成。API Token 只保存在 NAS 本地，不上云。',
    'domains.runnerOffline': '本地执行器离线：任务会排队，执行器恢复后自动处理。API Token 只保存在 NAS 本地。',
    'domains.add': '添加域名',
    'domains.addHint': '提交给 NAS 本地执行器：自动启用 Email Routing + catch-all，Token 不上云',
    'domains.submit': '提交添加任务',
    'domains.submitting': '提交中…',
    'domains.queued': '已提交，等待本地执行器处理',
    'domains.list': '已接入域名',
    'domains.requests': '最近任务',
    'domains.empty': '还没有接入任何域名',
    'domains.noRequests': '暂无任务',
    'domains.catchOn': '开',
    'domains.catchOff': '关',
    'domains.cleanupMx': '清理旧 MX',
    'domains.disable': '停用',
    'domains.remove': '移除',
    'domains.removeConfirm': '从面板移除 {name}？\n\n注意：这不会删除 Cloudflare 中的 MX 记录；如需彻底停用请先点“停用”。',
    'domains.col.domain': '域名',
    'domains.col.status': '状态',
    'domains.col.catchAll': 'catch-all',
    'domains.col.mail': '邮件',
    'domains.col.lastCheck': '最后检查',
    'domains.col.issue': '问题',
    'domains.col.actions': '操作',
    'requests.col.time': '时间',
    'requests.col.domain': '域名',
    'requests.col.action': '动作',
    'requests.col.status': '状态',
    'requests.col.result': '结果',
    'toast.removed': '已移除',
    // 用户管理
    'users.title': '用户管理',
    'users.heading': '用户',
    'users.new': '新建用户',
    'users.empty': '还没有用户',
    'users.grants': '{domains} 域名 / {addresses} 地址',
    'users.totpOn': '已启用',
    'users.totpSkipped': '已跳过',
    'users.totpOff': '未设置',
    'users.active': '正常',
    'users.disabled': '已禁用',
    'users.grant': '授权',
    'users.reset2fa': '重置 2FA',
    'users.enable': '启用',
    'users.disable': '禁用',
    'users.col.account': '账号',
    'users.col.role': '角色',
    'users.col.2fa': '2FA',
    'users.col.access': '权限',
    'users.col.status': '状态',
    'users.col.lastLogin': '最后登录',
    'users.col.actions': '操作',
    // 新建用户
    'create.title': '新建用户',
    'create.name': '显示名称（可选）',
    'create.roleUser': '普通用户',
    'create.password': '留空则自动生成',
    'create.submit': '创建',
    'create.creating': '创建中…',
    'create.created': '用户已创建',
    'create.account': '账号：{email}',
    'create.initialPw': '初始密码：{password}\n\n请通过安全渠道发给对方；管理员首次登录必须绑定 2FA，普通用户可以选择跳过。',
    'create.copyCreds': '复制账号密码',
    'create.creds': '账号：{email}\n密码：{password}',
    // 授权弹窗
    'grants.title': '授权：{email}',
    'grants.allAddresses': '{name}（全部位址）',
    'grants.domainLevel': '域名级权限（可看该域名下所有邮件）',
    'grants.addressLevel': '地址级权限（只匹配指定收件人；* 结尾表示前缀）',
    'grants.placeholder': '每行一条，例如：\nfoo@example.com\nreg*@example.com',
    'grants.save': '保存授权',
    'grants.errAt': '地址规则需要包含 @域名：{line}',
    'grants.errDomain': '未知域名：{name}',
    'toast.grantsSaved': '授权已保存',
    'users.reset2faConfirm': '重置 {email} 的二级认证？\n对方下次登录时需要重新绑定。',
    'toast.reset': '已重置',
    'toast.enabled': '已启用',
    'toast.disabled': '已禁用',
    'users.deleteConfirm': '删除用户 {email}？此操作不可恢复。',
    // 审计
    'audit.title': '审计日志',
    'audit.recent': '最近事件',
    'audit.empty': '暂无事件',
    'audit.col.time': '时间',
    'audit.col.user': '用户',
    'audit.col.action': '动作',
    'audit.col.detail': '详情',
    'audit.col.ip': 'IP',
    // 设置
    'settings.title': '设置',
    'settings.panel': '面板设置',
    'settings.panelName': '面板名称',
    'settings.retention': '邮件保留天数',
    'settings.twofa': '二级认证',
    'settings.twofaOn': '二级认证已启用。登录时需要输入身份验证器中的 6 位验证码。',
    'settings.twofaOff': '二级认证未启用。',
    'settings.twofaRequired': '管理员账号必须启用二级认证。',
    'settings.twofaOptional': '普通用户可以选择不开启；建议开启以保护收件箱。',
    'settings.twofaEnable': '启用二级认证',
    'toast.saved': '已保存',
    'settings.info': '系统信息',
    'settings.profile': '账户资料',
    'settings.displayName': '显示名称',
    'settings.loginEmail': '登录邮箱（账户名）',
    'settings.currentPwHint': '当前密码（修改账户资料需要验证）',
    'settings.profileHint': '登录邮箱就是账户名；修改后下次登录请使用新邮箱。',
    'settings.saveProfile': '保存账户资料',
    'toast.profileUpdated': '账户资料已更新',
    'settings.changePw': '修改密码',
    'settings.pwMismatch': '两次输入的新密码不一致',
    'settings.changing': '修改中…',
    'settings.pwChanged': '密码已修改，其他设备上的会话已退出',
    'settings.currentPw': '当前密码',
    'settings.newPw': '新密码（至少 12 位，含字母和数字）',
    'settings.confirmPw': '确认新密码',
    'settings.workerName': 'Worker 名称',
    'settings.cfAccount': 'Cloudflare 账号',
    'settings.domainMgmt': '域名管理',
    'settings.localQueue': '本地队列（API Token 不上云）',
    'settings.runner': '本地执行器',
    'settings.lastHeartbeat': '最后心跳',
    'settings.inboxUrl': '收件箱地址',
    // 服务端 / NAS 执行器文本（见 localizeServerText；未命中任何规则时原样显示）
    'srv.dupTask': '该域名已有任务在处理中',
    'srv.queuedAdd': '已提交添加任务，等待本地执行器处理',
    'srv.queuedRefreshLong': '已提交刷新任务，等待本地执行器处理',
    'srv.queuedRefresh': '已提交刷新任务',
    'srv.queuedCleanup': '已提交清理旧 MX 任务',
    'srv.queuedDisable': '已提交停用任务',
    'srv.errJson': '请求格式错误（需要 JSON）',
    'srv.errTooLarge': '请求体过大',
    'srv.errParse': 'JSON 解析失败',
    'srv.errUnauthorized': '未登录',
    'srv.errNeed2fa': '请先完成二级认证设置',
    'srv.errAdmin2fa': '管理员账号必须启用二级认证',
    'srv.errForbidden': '需要管理员权限',
    'srv.errOrigin': 'Origin 校验失败',
    'srv.errCsrf': 'CSRF 校验失败，请刷新页面',
    'srv.errCurrentPw': '当前密码错误',
    'srv.errBadEmail': '登录邮箱格式不正确',
    'srv.errEmailTaken': '该邮箱已被其他账号使用',
    'srv.err2faOn': '二级认证已启用',
    'srv.errQrFirst': '请先获取二维码',
    'srv.errBadCode': '验证码错误',
    'srv.errBadDomain': '域名格式不正确，请输入例如 example.com',
    'srv.errDomain404': '域名不存在',
    'srv.errRetention': '保留天数需在 1-3650 之间',
    'srv.errCredentials': '邮箱或密码错误',
    'srv.errSession': '登录会话已过期，请重新输入密码',
    'srv.errAccount': '账号状态异常',
    'srv.errCodeUsed': '验证码错误或已使用',
    'srv.errServer': '服务器内部错误',
    'srv.errCf': 'Cloudflare：{message}',
    'srv.errRateEmail': '该邮箱失败次数过多，请 15 分钟后再试',
    'srv.errRateIp': '该 IP 失败次数过多，请 15 分钟后再试',
    'srv.logDomain': '域名: {name}',
    'srv.logStatus': '状态: {status}',
    'srv.logCatchAll': 'catch-all: {value}',
    'srv.logNs': 'NS: {list}',
    'srv.logStaleMx': '旧 MX: {list}',
    'srv.logIssue': '问题: {text}',
    'srv.logError': '错误: {text}',
    'srv.logDisabled': '已停用 {name} 的 catch-all（不会删除 DNS 记录）',
    'srv.logDone': '完成',
    'srv.logExit': '退出码 {code}',
    'srv.issueWaiting': '等待 NS 生效',
    'srv.issueWaitingRegistrar': '等待域名注册商修改 NS 生效',
    'srv.issueNotActive': '域名尚未在 Cloudflare 激活，请先修改 NS',
    'srv.issueNonCfMx': '存在非 Cloudflare MX：{list}',
    'srv.issueRoutingOff': 'Email Routing 未启用',
    'srv.issueCatchAllOff': 'catch-all 未启用',
    'srv.issueZoneNotFound': 'Cloudflare 中找不到域名 {name}',
    'srv.issueUnknownCmd': '未知命令: {cmd}',
    'srv.issueStaleMx': '旧 MX 记录未清理：{list}',
    'srv.errCfApi': 'Cloudflare API：{message}',
    'srv.errDomainRead': '读取域名失败：{message}',
    'srv.errCatchAllDisable': '停用 catch-all 失败：{message}',
    'srv.errEmailFormat': '邮箱格式不正确',
    'srv.errEmailExists': '该邮箱已存在',
    'srv.errUser404': '用户不存在',
    'srv.errLastAdmin': '不能移除最后一个管理员',
    'srv.errDisableSelf': '不能禁用自己',
    'srv.errDeleteSelf': '不能删除自己',
    'srv.errLastAdminDelete': '不能删除最后一个管理员',
    'srv.errMsg404': '邮件不存在',
    'srv.errMsgForbiddenView': '无权查看该邮件',
    'srv.errMsgForbiddenDelete': '无权删除该邮件',
    'srv.errGrantDomain': '域名不存在：{id}',
    'srv.errGrantAddress': '地址规则不合法：{pattern}',
    'srv.errPwShort': '密码至少需要 12 个字符',
    'srv.errPwLong': '密码过长',
    'srv.errPwChars': '密码需要同时包含字母和数字',
    'srv.errCodeFormat': '验证码格式错误',
    'srv.errMissingDomain': '缺少域名参数',
  },

  'zh-Hant': {
    // 通用
    'app.defaultTitle': '郵件收件匣',
    'common.loading': '載入中…',
    'common.refresh': '重新整理',
    'common.save': '儲存',
    'common.saving': '儲存中…',
    'common.copy': '複製',
    'common.delete': '刪除',
    'common.close': '關閉',
    'common.reset': '重設',
    'common.unset': '未設定',
    'common.online': '線上',
    'common.offline': '離線',
    // 主題 / 語言
    'theme.toggle': '切換白天 / 黑夜模式',
    'theme.toDark': '已切換為黑夜模式',
    'theme.toLight': '已切換為白天模式',
    'lang.select': '選擇語言',
    'lang.list': '語言',
    'lang.switched': '語言已切換為繁體中文',
    // API / 剪貼簿 / 提示
    'api.failed': '請求失敗 (HTTP {status})',
    'toast.copied': '已複製到剪貼簿',
    'toast.copyFailed': '複製失敗，請手動選取',
    'toast.deleted': '已刪除',
    // 認證
    'auth.title': '登入郵件收件匣',
    'auth.sub': '使用管理員指派的帳號登入。管理員必須啟用兩步驟驗證；一般使用者可以先略過，稍後在「設定」中開啟。',
    'auth.setupNeeded': '系統尚未初始化。請先在部署環境執行 scripts/create-admin.mjs 建立第一個管理員帳號。',
    'auth.login': '登入',
    'auth.loggingIn': '登入中…',
    'auth.backToLogin': '返回登入',
    'field.email': '電子郵件',
    'field.password': '密碼',
    'field.name': '名稱',
    'field.role': '角色',
    // 兩步驟驗證
    'totp.title': '兩步驟驗證',
    'totp.sub': '開啟驗證器 App，輸入目前的 6 位驗證碼。',
    'totp.code': '6 位驗證碼',
    'totp.recoveryCode': '恢復碼（XXXX-XXXX）',
    'totp.useRecovery': '使用一次性恢復碼',
    'totp.submit': '驗證並登入',
    'totp.verifying': '驗證中…',
    // 2FA 綁定
    'setup.title': '設定兩步驟驗證',
    'setup.sub': '用驗證器 App（Google Authenticator、Microsoft Authenticator、1Password 等）掃描 QR Code，綁定後輸入 6 位驗證碼即可啟用。',
    'setup.required': '管理員帳號必須啟用兩步驟驗證，啟用後才能進入面板。',
    'setup.optional': '兩步驟驗證尚未啟用。你可以現在啟用，也可以略過，稍後在「設定」中開啟。',
    'setup.skip': '略過，稍後設定',
    'setup.skipping': '正在略過…',
    'setup.code': '輸入 App 中的 6 位驗證碼',
    'setup.generate': '產生 QR Code',
    'setup.generating': '產生中…',
    'setup.enable': '啟用兩步驟驗證',
    'setup.secret': '手動金鑰：{secret}',
    // 恢復碼
    'recovery.title': '儲存恢復碼',
    'recovery.sub': '這些恢復碼只顯示一次。遺失手機時可用其中任意一個登入，每個只能使用一次。',
    'recovery.copyAll': '複製全部',
    'recovery.ack': '我已將恢復碼儲存到安全的地方',
    'recovery.done': '我已儲存，進入收件匣',
    // 致命錯誤
    'fatal.title': '無法載入',
    'fatal.retry': '重試',
    // 頂欄
    'nav.inbox': '收件匣',
    'nav.domains': '網域',
    'nav.users': '使用者',
    'nav.audit': '稽核',
    'nav.settings': '設定',
    'role.admin': '管理員',
    'role.user': '使用者',
    'nav.logout': '登出',
    // 收件匣
    'inbox.allMail': '全部郵件',
    'inbox.sidebarTitle': '網域與收件匣',
    'inbox.sidebarSub': '多個網域共用一個收件匣（{n} 個網域）',
    'inbox.anyPrefix': '任意前綴都會被接收。收件位址形如：',
    'inbox.search': '搜尋收件人 / 寄件者 / 主旨 / 驗證碼',
    'inbox.empty': '還沒有收到郵件',
    'inbox.emptyHint': '把任意前綴的地址填入註冊表單即可。',
    'inbox.meta.domain': '{name} · {n} 封',
    'inbox.meta.all': '全部網域 · {domains} 個網域 · {n} 封',
    'detail.select': '選擇左側郵件查看內容',
    // 郵件列表 / 詳情
    'msg.noSubject': '(無主旨)',
    'msg.unknownSender': '未知寄件者',
    'detail.tab.text': '純文字',
    'detail.tab.html': 'HTML 預覽',
    'detail.tab.links': '連結 ({n})',
    'detail.noBody': '(無內文)',
    'detail.noHtml': '這封郵件沒有 HTML 內文',
    'detail.noLinks': '沒有擷取到連結',
    'detail.received': '已接收',
    'detail.deleteConfirm': '確定刪除這封郵件？',
    'detail.rcpt': '收件人',
    'detail.from': '寄件者',
    'detail.time': '時間',
    'detail.size': '大小',
    'detail.codeHint': '自動擷取的驗證碼',
    'detail.copyCode': '複製驗證碼',
    // 網域狀態 / 任務狀態
    'status.ready': '正常',
    'status.pending': '等待 NS',
    'status.misconfigured': '需處理',
    'status.disabled': '已停用',
    'request.pending': '排隊中',
    'request.running': '執行中',
    'request.done': '完成',
    'request.error': '失敗',
    'action.add': '新增',
    'action.refresh': '重新整理',
    'action.cleanupMx': '清理 MX',
    'action.disable': '停用',
    // 網域管理
    'domains.title': '網域管理',
    'domains.runnerOnline': '本機執行器線上：網域操作會排隊，通常 5–10 秒完成。API Token 只保存在 NAS 本機，不上雲。',
    'domains.runnerOffline': '本機執行器離線：任務會排隊，執行器恢復後自動處理。API Token 只保存在 NAS 本機。',
    'domains.add': '新增網域',
    'domains.addHint': '提交給 NAS 本機執行器：自動啟用 Email Routing + catch-all，Token 不上雲',
    'domains.submit': '提交新增任務',
    'domains.submitting': '提交中…',
    'domains.queued': '已提交，等待本機執行器處理',
    'domains.list': '已接入網域',
    'domains.requests': '最近任務',
    'domains.empty': '還沒有接入任何網域',
    'domains.noRequests': '暫無任務',
    'domains.catchOn': '開',
    'domains.catchOff': '關',
    'domains.cleanupMx': '清理舊 MX',
    'domains.disable': '停用',
    'domains.remove': '移除',
    'domains.removeConfirm': '從面板移除 {name}？\n\n注意：這不會刪除 Cloudflare 中的 MX 記錄；如需徹底停用請先點「停用」。',
    'domains.col.domain': '網域',
    'domains.col.status': '狀態',
    'domains.col.catchAll': 'catch-all',
    'domains.col.mail': '郵件',
    'domains.col.lastCheck': '最後檢查',
    'domains.col.issue': '問題',
    'domains.col.actions': '操作',
    'requests.col.time': '時間',
    'requests.col.domain': '網域',
    'requests.col.action': '動作',
    'requests.col.status': '狀態',
    'requests.col.result': '結果',
    'toast.removed': '已移除',
    // 使用者管理
    'users.title': '使用者管理',
    'users.heading': '使用者',
    'users.new': '新增使用者',
    'users.empty': '還沒有使用者',
    'users.grants': '{domains} 網域 / {addresses} 位址',
    'users.totpOn': '已啟用',
    'users.totpSkipped': '已略過',
    'users.totpOff': '未設定',
    'users.active': '正常',
    'users.disabled': '已停用',
    'users.grant': '授權',
    'users.reset2fa': '重設 2FA',
    'users.enable': '啟用',
    'users.disable': '停用',
    'users.col.account': '帳號',
    'users.col.role': '角色',
    'users.col.2fa': '2FA',
    'users.col.access': '權限',
    'users.col.status': '狀態',
    'users.col.lastLogin': '最後登入',
    'users.col.actions': '操作',
    // 新增使用者
    'create.title': '新增使用者',
    'create.name': '顯示名稱（選填）',
    'create.roleUser': '一般使用者',
    'create.password': '留空則自動產生',
    'create.submit': '建立',
    'create.creating': '建立中…',
    'create.created': '使用者已建立',
    'create.account': '帳號：{email}',
    'create.initialPw': '初始密碼：{password}\n\n請透過安全管道發給對方；管理員首次登入必須綁定 2FA，一般使用者可以選擇略過。',
    'create.copyCreds': '複製帳號密碼',
    'create.creds': '帳號：{email}\n密碼：{password}',
    // 授權彈窗
    'grants.title': '授權：{email}',
    'grants.allAddresses': '{name}（全部地址）',
    'grants.domainLevel': '網域層級權限（可檢視該網域下所有郵件）',
    'grants.addressLevel': '位址層級權限（只比對指定收件人；* 結尾表示前綴）',
    'grants.placeholder': '每行一筆，例如：\nfoo@example.com\nreg*@example.com',
    'grants.save': '儲存授權',
    'grants.errAt': '位址規則需要包含 @網域：{line}',
    'grants.errDomain': '未知網域：{name}',
    'toast.grantsSaved': '授權已儲存',
    'users.reset2faConfirm': '重設 {email} 的兩步驟驗證？\n對方下次登入時需要重新綁定。',
    'toast.reset': '已重設',
    'toast.enabled': '已啟用',
    'toast.disabled': '已停用',
    'users.deleteConfirm': '刪除使用者 {email}？此操作無法復原。',
    // 稽核
    'audit.title': '稽核日誌',
    'audit.recent': '最近事件',
    'audit.empty': '暫無事件',
    'audit.col.time': '時間',
    'audit.col.user': '使用者',
    'audit.col.action': '動作',
    'audit.col.detail': '詳情',
    'audit.col.ip': 'IP',
    // 設定
    'settings.title': '設定',
    'settings.panel': '面板設定',
    'settings.panelName': '面板名稱',
    'settings.retention': '郵件保留天數',
    'settings.twofa': '兩步驟驗證',
    'settings.twofaOn': '兩步驟驗證已啟用。登入時需要輸入驗證器中的 6 位驗證碼。',
    'settings.twofaOff': '兩步驟驗證未啟用。',
    'settings.twofaRequired': '管理員帳號必須啟用兩步驟驗證。',
    'settings.twofaOptional': '一般使用者可以選擇不開啟；建議開啟以保護收件匣。',
    'settings.twofaEnable': '啟用兩步驟驗證',
    'toast.saved': '已儲存',
    'settings.info': '系統資訊',
    'settings.profile': '帳號資料',
    'settings.displayName': '顯示名稱',
    'settings.loginEmail': '登入信箱（帳號名稱）',
    'settings.currentPwHint': '目前密碼（修改帳號資料需要驗證）',
    'settings.profileHint': '登入信箱就是帳號名稱；修改後下次登入請使用新信箱。',
    'settings.saveProfile': '儲存帳號資料',
    'toast.profileUpdated': '帳號資料已更新',
    'settings.changePw': '變更密碼',
    'settings.pwMismatch': '兩次輸入的新密碼不一致',
    'settings.changing': '變更中…',
    'settings.pwChanged': '密碼已變更，其他裝置上的工作階段已登出',
    'settings.currentPw': '目前密碼',
    'settings.newPw': '新密碼（至少 12 位，含字母和數字）',
    'settings.confirmPw': '確認新密碼',
    'settings.workerName': 'Worker 名稱',
    'settings.cfAccount': 'Cloudflare 帳號',
    'settings.domainMgmt': '網域管理',
    'settings.localQueue': '本機佇列（API Token 不上雲）',
    'settings.runner': '本機執行器',
    'settings.lastHeartbeat': '最後心跳',
    'settings.inboxUrl': '收件匣位址',
    // 伺服器 / NAS 執行器文字（見 localizeServerText；未命中任何規則時原樣顯示）
    'srv.dupTask': '該網域已有任務在處理中',
    'srv.queuedAdd': '已提交新增任務，等待本機執行器處理',
    'srv.queuedRefreshLong': '已提交重新整理任務，等待本機執行器處理',
    'srv.queuedRefresh': '已提交重新整理任務',
    'srv.queuedCleanup': '已提交清理舊 MX 任務',
    'srv.queuedDisable': '已提交停用任務',
    'srv.errJson': '請求格式錯誤（需要 JSON）',
    'srv.errTooLarge': '請求內容過大',
    'srv.errParse': 'JSON 解析失敗',
    'srv.errUnauthorized': '未登入',
    'srv.errNeed2fa': '請先完成兩步驟驗證設定',
    'srv.errAdmin2fa': '管理員帳號必須啟用兩步驟驗證',
    'srv.errForbidden': '需要管理員權限',
    'srv.errOrigin': 'Origin 驗證失敗',
    'srv.errCsrf': 'CSRF 驗證失敗，請重新整理頁面',
    'srv.errCurrentPw': '目前密碼錯誤',
    'srv.errBadEmail': '登入信箱格式不正確',
    'srv.errEmailTaken': '該信箱已被其他帳號使用',
    'srv.err2faOn': '兩步驟驗證已啟用',
    'srv.errQrFirst': '請先產生 QR Code',
    'srv.errBadCode': '驗證碼錯誤',
    'srv.errBadDomain': '網域格式不正確，請輸入例如 example.com',
    'srv.errDomain404': '網域不存在',
    'srv.errRetention': '保留天數需在 1-3650 之間',
    'srv.errCredentials': '信箱或密碼錯誤',
    'srv.errSession': '登入工作階段已過期，請重新輸入密碼',
    'srv.errAccount': '帳號狀態異常',
    'srv.errCodeUsed': '驗證碼錯誤或已使用',
    'srv.errServer': '伺服器內部錯誤',
    'srv.errCf': 'Cloudflare：{message}',
    'srv.errRateEmail': '該信箱失敗次數過多，請 15 分鐘後再試',
    'srv.errRateIp': '該 IP 失敗次數過多，請 15 分鐘後再試',
    'srv.logDomain': '網域: {name}',
    'srv.logStatus': '狀態: {status}',
    'srv.logCatchAll': 'catch-all: {value}',
    'srv.logNs': 'NS: {list}',
    'srv.logStaleMx': '舊 MX: {list}',
    'srv.logIssue': '問題: {text}',
    'srv.logError': '錯誤: {text}',
    'srv.logDisabled': '已停用 {name} 的 catch-all（不會刪除 DNS 記錄）',
    'srv.logDone': '完成',
    'srv.logExit': '結束碼 {code}',
    'srv.issueWaiting': '等待 NS 生效',
    'srv.issueWaitingRegistrar': '等待網域註冊商修改 NS 生效',
    'srv.issueNotActive': '網域尚未在 Cloudflare 啟用，請先修改 NS',
    'srv.issueNonCfMx': '存在非 Cloudflare MX：{list}',
    'srv.issueRoutingOff': 'Email Routing 未啟用',
    'srv.issueCatchAllOff': 'catch-all 未啟用',
    'srv.issueZoneNotFound': 'Cloudflare 中找不到網域 {name}',
    'srv.issueUnknownCmd': '未知指令: {cmd}',
    'srv.issueStaleMx': '舊 MX 記錄未清理：{list}',
    'srv.errCfApi': 'Cloudflare API：{message}',
    'srv.errDomainRead': '讀取網域失敗：{message}',
    'srv.errCatchAllDisable': '停用 catch-all 失敗：{message}',
    'srv.errEmailFormat': '信箱格式不正確',
    'srv.errEmailExists': '該信箱已存在',
    'srv.errUser404': '使用者不存在',
    'srv.errLastAdmin': '不能移除最後一個管理員',
    'srv.errDisableSelf': '不能停用自己',
    'srv.errDeleteSelf': '不能刪除自己',
    'srv.errLastAdminDelete': '不能刪除最後一個管理員',
    'srv.errMsg404': '郵件不存在',
    'srv.errMsgForbiddenView': '無權檢視該郵件',
    'srv.errMsgForbiddenDelete': '無權刪除該郵件',
    'srv.errGrantDomain': '網域不存在：{id}',
    'srv.errGrantAddress': '位址規則不合法：{pattern}',
    'srv.errPwShort': '密碼至少需要 12 個字元',
    'srv.errPwLong': '密碼過長',
    'srv.errPwChars': '密碼需要同時包含字母和數字',
    'srv.errCodeFormat': '驗證碼格式錯誤',
    'srv.errMissingDomain': '缺少網域參數',
  },

  en: {
    // common
    'app.defaultTitle': 'Mail inbox',
    'common.loading': 'Loading…',
    'common.refresh': 'Refresh',
    'common.save': 'Save',
    'common.saving': 'Saving…',
    'common.copy': 'Copy',
    'common.delete': 'Delete',
    'common.close': 'Close',
    'common.reset': 'Reset',
    'common.unset': 'Not set',
    'common.online': 'Online',
    'common.offline': 'Offline',
    // theme / language
    'theme.toggle': 'Toggle light / dark mode',
    'theme.toDark': 'Switched to dark mode',
    'theme.toLight': 'Switched to light mode',
    'lang.select': 'Select language',
    'lang.list': 'Language',
    'lang.switched': 'Language switched to English',
    // API / clipboard / toast
    'api.failed': 'Request failed (HTTP {status})',
    'toast.copied': 'Copied to clipboard',
    'toast.copyFailed': 'Copy failed — please select manually',
    'toast.deleted': 'Deleted',
    // auth
    'auth.title': 'Sign in to your inbox',
    'auth.sub': 'Sign in with the account your administrator gave you. Administrators must enable two-factor authentication; regular users can skip it for now and turn it on later under Settings.',
    'auth.setupNeeded': 'This panel is not initialized yet. Run scripts/create-admin.mjs in the deployment environment to create the first admin account.',
    'auth.login': 'Sign in',
    'auth.loggingIn': 'Signing in…',
    'auth.backToLogin': 'Back to sign in',
    'field.email': 'Email',
    'field.password': 'Password',
    'field.name': 'Name',
    'field.role': 'Role',
    // two-factor
    'totp.title': 'Two-factor authentication',
    'totp.sub': 'Open your authenticator app and enter the current 6-digit code.',
    'totp.code': '6-digit code',
    'totp.recoveryCode': 'Recovery code (XXXX-XXXX)',
    'totp.useRecovery': 'Use a one-time recovery code',
    'totp.submit': 'Verify and sign in',
    'totp.verifying': 'Verifying…',
    // 2FA setup
    'setup.title': 'Set up two-factor authentication',
    'setup.sub': 'Scan the QR code with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, etc.), then enter the 6-digit code it shows to finish binding.',
    'setup.required': 'Administrator accounts must enable two-factor authentication before the panel can be used.',
    'setup.optional': 'Two-factor authentication is not enabled yet. You can enable it now, or skip it and turn it on later under Settings.',
    'setup.skip': 'Skip for now',
    'setup.skipping': 'Skipping…',
    'setup.code': 'Enter the 6-digit code from your app',
    'setup.generate': 'Generate QR code',
    'setup.generating': 'Generating…',
    'setup.enable': 'Enable two-factor',
    'setup.secret': 'Manual key: {secret}',
    // recovery codes
    'recovery.title': 'Save your recovery codes',
    'recovery.sub': 'These recovery codes are shown only once. If you lose your phone you can sign in with any one of them, and each works only once.',
    'recovery.copyAll': 'Copy all',
    'recovery.ack': 'I saved my recovery codes somewhere safe',
    'recovery.done': "I've saved them — open my inbox",
    // fatal
    'fatal.title': 'Failed to load',
    'fatal.retry': 'Retry',
    // topbar
    'nav.inbox': 'Inbox',
    'nav.domains': 'Domains',
    'nav.users': 'Users',
    'nav.audit': 'Audit',
    'nav.settings': 'Settings',
    'role.admin': 'Administrator',
    'role.user': 'User',
    'nav.logout': 'Sign out',
    // inbox
    'inbox.allMail': 'All mail',
    'inbox.sidebarTitle': 'Domains & inbox',
    'inbox.sidebarSub': 'One inbox shared by {n} domains',
    'inbox.sidebarSub#one': 'One inbox shared by {n} domain',
    'inbox.anyPrefix': 'Any prefix is accepted. Addresses look like:',
    'inbox.search': 'Search recipient / sender / subject / code',
    'inbox.empty': 'No messages yet',
    'inbox.emptyHint': 'Just use any prefix of the address in a signup form.',
    'inbox.meta.domain': '{name} · {n} messages',
    'inbox.meta.domain#one': '{name} · {n} message',
    'inbox.meta.all': 'All domains · {domains} domains · {n} messages',
    'inbox.meta.all#one': 'All domains · {domains} domains · {n} message',
    'detail.select': 'Select a message on the left to read it',
    // message list / detail
    'msg.noSubject': '(no subject)',
    'msg.unknownSender': 'Unknown sender',
    'detail.tab.text': 'Plain text',
    'detail.tab.html': 'HTML preview',
    'detail.tab.links': 'Links ({n})',
    'detail.noBody': '(no body)',
    'detail.noHtml': 'This message has no HTML body',
    'detail.noLinks': 'No links found',
    'detail.received': 'Received',
    'detail.deleteConfirm': 'Delete this message?',
    'detail.rcpt': 'To',
    'detail.from': 'From',
    'detail.time': 'Date',
    'detail.size': 'Size',
    'detail.codeHint': 'Auto-extracted code',
    'detail.copyCode': 'Copy code',
    // domain / task status
    'status.ready': 'Active',
    'status.pending': 'Waiting for NS',
    'status.misconfigured': 'Needs attention',
    'status.disabled': 'Disabled',
    'request.pending': 'Queued',
    'request.running': 'Running',
    'request.done': 'Done',
    'request.error': 'Failed',
    'action.add': 'Add',
    'action.refresh': 'Refresh',
    'action.cleanupMx': 'Clean up MX',
    'action.disable': 'Disable',
    // domain admin
    'domains.title': 'Domain management',
    'domains.runnerOnline': 'Local runner online: domain actions are queued and usually finish in 5–10 seconds. The API token stays on the NAS and never leaves it.',
    'domains.runnerOffline': 'Local runner offline: tasks are queued and processed automatically once the runner is back. The API token stays on the NAS.',
    'domains.add': 'Add domain',
    'domains.addHint': 'Sent to the NAS local runner: enables Email Routing + catch-all automatically, token never leaves the NAS',
    'domains.submit': 'Queue add task',
    'domains.submitting': 'Submitting…',
    'domains.queued': 'Submitted — waiting for the local runner',
    'domains.list': 'Connected domains',
    'domains.requests': 'Recent tasks',
    'domains.empty': 'No domains connected yet',
    'domains.noRequests': 'No tasks',
    'domains.catchOn': 'On',
    'domains.catchOff': 'Off',
    'domains.cleanupMx': 'Clean up old MX',
    'domains.disable': 'Disable',
    'domains.remove': 'Remove',
    'domains.removeConfirm': 'Remove {name} from the panel?\n\nNote: this does not delete the MX records in Cloudflare; to disable it for good, click "Disable" first.',
    'domains.col.domain': 'Domain',
    'domains.col.status': 'Status',
    'domains.col.catchAll': 'catch-all',
    'domains.col.mail': 'Mail',
    'domains.col.lastCheck': 'Last check',
    'domains.col.issue': 'Issue',
    'domains.col.actions': 'Actions',
    'requests.col.time': 'Time',
    'requests.col.domain': 'Domain',
    'requests.col.action': 'Action',
    'requests.col.status': 'Status',
    'requests.col.result': 'Result',
    'toast.removed': 'Removed',
    // user admin
    'users.title': 'User management',
    'users.heading': 'Users',
    'users.new': 'New user',
    'users.empty': 'No users yet',
    'users.grants': '{domains} domains / {addresses} addresses',
    'users.totpOn': 'Enabled',
    'users.totpSkipped': 'Skipped',
    'users.totpOff': 'Not set',
    'users.active': 'Active',
    'users.disabled': 'Disabled',
    'users.grant': 'Grants',
    'users.reset2fa': 'Reset 2FA',
    'users.enable': 'Enable',
    'users.disable': 'Disable',
    'users.col.account': 'Account',
    'users.col.role': 'Role',
    'users.col.2fa': '2FA',
    'users.col.access': 'Access',
    'users.col.status': 'Status',
    'users.col.lastLogin': 'Last sign-in',
    'users.col.actions': 'Actions',
    // create user
    'create.title': 'New user',
    'create.name': 'Display name (optional)',
    'create.roleUser': 'Regular user',
    'create.password': 'Leave blank to auto-generate',
    'create.submit': 'Create',
    'create.creating': 'Creating…',
    'create.created': 'User created',
    'create.account': 'Account: {email}',
    'create.initialPw': 'Initial password: {password}\n\nSend it over a secure channel; administrators must bind 2FA on first sign-in, while regular users can skip it.',
    'create.copyCreds': 'Copy credentials',
    'create.creds': 'Account: {email}\nPassword: {password}',
    // grants modal
    'grants.title': 'Grants: {email}',
    'grants.allAddresses': '{name} (all addresses)',
    'grants.domainLevel': 'Domain access (can read all mail for this domain)',
    'grants.addressLevel': 'Address access (specific recipients only; trailing * matches a prefix)',
    'grants.placeholder': 'One per line, e.g.\nfoo@example.com\nreg*@example.com',
    'grants.save': 'Save grants',
    'grants.errAt': 'Address rule must include @domain: {line}',
    'grants.errDomain': 'Unknown domain: {name}',
    'toast.grantsSaved': 'Grants saved',
    'users.reset2faConfirm': 'Reset two-factor authentication for {email}?\nThey will need to bind it again on the next sign-in.',
    'toast.reset': 'Reset',
    'toast.enabled': 'Enabled',
    'toast.disabled': 'Disabled',
    'users.deleteConfirm': 'Delete user {email}? This cannot be undone.',
    // audit
    'audit.title': 'Audit log',
    'audit.recent': 'Recent events',
    'audit.empty': 'No events yet',
    'audit.col.time': 'Time',
    'audit.col.user': 'User',
    'audit.col.action': 'Action',
    'audit.col.detail': 'Detail',
    'audit.col.ip': 'IP',
    // settings
    'settings.title': 'Settings',
    'settings.panel': 'Panel settings',
    'settings.panelName': 'Panel name',
    'settings.retention': 'Message retention (days)',
    'settings.twofa': 'Two-factor authentication',
    'settings.twofaOn': 'Two-factor authentication is on. You will be asked for the 6-digit code from your authenticator when signing in.',
    'settings.twofaOff': 'Two-factor authentication is off.',
    'settings.twofaRequired': 'Administrator accounts must enable two-factor authentication.',
    'settings.twofaOptional': 'Regular users can leave it off; turning it on helps protect your inbox.',
    'settings.twofaEnable': 'Enable two-factor',
    'toast.saved': 'Saved',
    'settings.info': 'System info',
    'settings.profile': 'Account profile',
    'settings.displayName': 'Display name',
    'settings.loginEmail': 'Sign-in email (account name)',
    'settings.currentPwHint': 'Current password (required to save changes)',
    'settings.profileHint': 'Your sign-in email is your account name; use the new one the next time you sign in.',
    'settings.saveProfile': 'Save profile',
    'toast.profileUpdated': 'Profile updated',
    'settings.changePw': 'Change password',
    'settings.pwMismatch': 'The two new passwords do not match',
    'settings.changing': 'Updating…',
    'settings.pwChanged': 'Password changed; other sessions have been signed out',
    'settings.currentPw': 'Current password',
    'settings.newPw': 'New password (12+ characters, letters and numbers)',
    'settings.confirmPw': 'Confirm new password',
    'settings.workerName': 'Worker name',
    'settings.cfAccount': 'Cloudflare account',
    'settings.domainMgmt': 'Domain management',
    'settings.localQueue': 'Local queue (API token stays off-cloud)',
    'settings.runner': 'Local runner',
    'settings.lastHeartbeat': 'Last heartbeat',
    'settings.inboxUrl': 'Inbox URL',
    // backend / NAS runner text (see localizeServerText); falls back to the original
    'srv.dupTask': 'A task for this domain is already running',
    'srv.queuedAdd': 'Submitted — waiting for the local runner',
    'srv.queuedRefreshLong': 'Refresh task submitted, waiting for the local runner',
    'srv.queuedRefresh': 'Refresh task submitted',
    'srv.queuedCleanup': 'Old MX cleanup task submitted',
    'srv.queuedDisable': 'Disable task submitted',
    'srv.errJson': 'Invalid request format (JSON required)',
    'srv.errTooLarge': 'Request body too large',
    'srv.errParse': 'Failed to parse JSON',
    'srv.errUnauthorized': 'Not signed in',
    'srv.errNeed2fa': 'Finish setting up two-factor authentication first',
    'srv.errAdmin2fa': 'Administrator accounts must enable two-factor authentication',
    'srv.errForbidden': 'Administrator permission required',
    'srv.errOrigin': 'Origin check failed',
    'srv.errCsrf': 'CSRF check failed — please refresh the page',
    'srv.errCurrentPw': 'Current password is incorrect',
    'srv.errBadEmail': 'Invalid sign-in email format',
    'srv.errEmailTaken': 'That email is already used by another account',
    'srv.err2faOn': 'Two-factor authentication is already enabled',
    'srv.errQrFirst': 'Generate the QR code first',
    'srv.errBadCode': 'Invalid code',
    'srv.errBadDomain': 'Invalid domain — enter something like example.com',
    'srv.errDomain404': 'Domain not found',
    'srv.errRetention': 'Retention must be between 1 and 3650 days',
    'srv.errCredentials': 'Incorrect email or password',
    'srv.errSession': 'Sign-in session expired — enter your password again',
    'srv.errAccount': 'Account state is invalid',
    'srv.errCodeUsed': 'Invalid or already-used code',
    'srv.errServer': 'Internal server error',
    'srv.errCf': 'Cloudflare: {message}',
    'srv.errRateEmail': 'Too many failed attempts for this email — try again in 15 minutes',
    'srv.errRateIp': 'Too many failed attempts from this IP — try again in 15 minutes',
    'srv.logDomain': 'Domain: {name}',
    'srv.logStatus': 'Status: {status}',
    'srv.logCatchAll': 'catch-all: {value}',
    'srv.logNs': 'NS: {list}',
    'srv.logStaleMx': 'Old MX: {list}',
    'srv.logIssue': 'Issue: {text}',
    'srv.logError': 'Error: {text}',
    'srv.logDisabled': 'Disabled catch-all for {name} (DNS records are not deleted)',
    'srv.logDone': 'Done',
    'srv.logExit': 'Exit code {code}',
    'srv.issueWaiting': 'Waiting for NS to take effect',
    'srv.issueWaitingRegistrar': 'Waiting for your registrar to apply the NS change',
    'srv.issueNotActive': 'Domain is not active in Cloudflare yet — update the NS records first',
    'srv.issueNonCfMx': 'Non-Cloudflare MX records: {list}',
    'srv.issueRoutingOff': 'Email Routing is not enabled',
    'srv.issueCatchAllOff': 'catch-all is not enabled',
    'srv.issueZoneNotFound': 'Zone not found in Cloudflare: {name}',
    'srv.issueUnknownCmd': 'Unknown command: {cmd}',
    'srv.issueStaleMx': 'Old MX records not cleaned up: {list}',
    'srv.errCfApi': 'Cloudflare API: {message}',
    'srv.errDomainRead': 'Failed to read domain: {message}',
    'srv.errCatchAllDisable': 'Failed to disable catch-all: {message}',
    'srv.errEmailFormat': 'Invalid email format',
    'srv.errEmailExists': 'That email already exists',
    'srv.errUser404': 'User not found',
    'srv.errLastAdmin': 'Cannot remove the last administrator',
    'srv.errDisableSelf': 'You cannot disable your own account',
    'srv.errDeleteSelf': 'You cannot delete your own account',
    'srv.errLastAdminDelete': 'Cannot delete the last administrator',
    'srv.errMsg404': 'Message not found',
    'srv.errMsgForbiddenView': 'You are not allowed to read this message',
    'srv.errMsgForbiddenDelete': 'You are not allowed to delete this message',
    'srv.errGrantDomain': 'Domain not found: {id}',
    'srv.errGrantAddress': 'Invalid address rule: {pattern}',
    'srv.errPwShort': 'Password must be at least 12 characters',
    'srv.errPwLong': 'Password is too long',
    'srv.errPwChars': 'Password must contain both letters and digits',
    'srv.errCodeFormat': 'Invalid code format',
    'srv.errMissingDomain': 'Missing domain argument',
  },
};

function detectLang() {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (LANGS.some((l) => l.code === saved)) return saved;
  } catch { /* localStorage 不可用 */ }
  return 'zh-Hans';
}

let LANG = detectLang();

function currentLang() {
  return LANG;
}

// 取词条：{var} 占位符；vars.n === 1 时优先用 `key#one`（英文单复数）
function t(key, vars = {}) {
  const dict = I18N[LANG] || I18N['zh-Hans'];
  const pluralKey = vars.n != null && Number(vars.n) === 1 ? `${key}#one` : '';
  let s = (pluralKey && dict[pluralKey]) || dict[key];
  if (s == null) s = (pluralKey && I18N['zh-Hans'][pluralKey]) || I18N['zh-Hans'][key] || key;
  return String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
}

// 当前视图的重绘入口（切换语言时调用；各渲染函数在结束时登记自己）
let redraw = null;
function setRedraw(fn) {
  redraw = fn;
}

// 面板名：内置默认名跟随当前语言显示；管理员自定义过的名字原样显示
const DEFAULT_PANEL_TITLES = new Set(Object.keys(I18N).map((k) => I18N[k]['app.defaultTitle']));
function panelTitle(raw) {
  const name = String(raw ?? '').trim();
  return !name || DEFAULT_PANEL_TITLES.has(name) ? t('app.defaultTitle') : name;
}

// ---------------------------------------------------------------------------
// 服务端文本 → 当前语言
// 这些字串由 src/index.js 与 NAS 执行器（scripts/）生成并存进 D1（域名 last_error、
// 任务结果、API 回执/报错）。前端不改 API 契约，只在显示时做映射；
// 任何没命中规则的文本原样输出，绝不吃掉后端给的内容。
// ---------------------------------------------------------------------------

// 整句精确匹配
const SERVER_TEXT = {
  // 域名操作回执
  '该域名已有任务在处理中': 'srv.dupTask',
  '已提交添加任务，等待本地执行器处理': 'srv.queuedAdd',
  '已提交刷新任务，等待本地执行器处理': 'srv.queuedRefreshLong',
  '已提交刷新任务': 'srv.queuedRefresh',
  '已提交清理旧 MX 任务': 'srv.queuedCleanup',
  '已提交停用任务': 'srv.queuedDisable',
  // 接口报错
  '请求格式错误（需要 JSON）': 'srv.errJson',
  '请求体过大': 'srv.errTooLarge',
  'JSON 解析失败': 'srv.errParse',
  '未登录': 'srv.errUnauthorized',
  '请先完成二级认证设置': 'srv.errNeed2fa',
  '需要管理员权限': 'srv.errForbidden',
  'Origin 校验失败': 'srv.errOrigin',
  'CSRF 校验失败，请刷新页面': 'srv.errCsrf',
  '当前密码错误': 'srv.errCurrentPw',
  '登录邮箱格式不正确': 'srv.errBadEmail',
  '该邮箱已被其他账号使用': 'srv.errEmailTaken',
  '二级认证已启用': 'srv.err2faOn',
  '请先获取二维码': 'srv.errQrFirst',
  '验证码错误': 'srv.errBadCode',
  '域名格式不正确，请输入例如 example.com': 'srv.errBadDomain',
  '域名不存在': 'srv.errDomain404',
  '保留天数需在 1-3650 之间': 'srv.errRetention',
  '邮箱或密码错误': 'srv.errCredentials',
  '登录会话已过期，请重新输入密码': 'srv.errSession',
  '账号状态异常': 'srv.errAccount',
  '验证码错误或已使用': 'srv.errCodeUsed',
  '服务器内部错误': 'srv.errServer',
  '该邮箱失败次数过多，请 15 分钟后再试': 'srv.errRateEmail',
  '该 IP 失败次数过多，请 15 分钟后再试': 'srv.errRateIp',
  // 执行器 / 域名状态
  '等待 NS 生效': 'srv.issueWaiting',
  '等待域名注册商修改 NS 生效': 'srv.issueWaitingRegistrar',
  '域名尚未在 Cloudflare 激活，请先修改 NS': 'srv.issueNotActive',
  '域名尚未在 Cloudflare 激活，请先到注册商修改 NS': 'srv.issueNotActive',
  'Email Routing 未启用': 'srv.issueRoutingOff',
  'catch-all 未启用': 'srv.issueCatchAllOff',
  '完成': 'srv.logDone',
};

// 带变量的句子 / 执行器输出的多行格式
const SERVER_PATTERNS = [
  [/^域名: (.*)$/, (m) => t('srv.logDomain', { name: m[1] })],
  [/^状态: (.*)$/, (m) => t('srv.logStatus', { status: statusText(m[1]) })],
  [/^catch-all: (开|关)$/, (m) => t('srv.logCatchAll', { value: m[1] === '开' ? t('domains.catchOn') : t('domains.catchOff') })],
  [/^NS: (.*)$/, (m) => t('srv.logNs', { list: m[1] })],
  [/^旧 MX: (.*)$/, (m) => t('srv.logStaleMx', { list: m[1] })],
  [/^问题: (.*)$/, (m) => t('srv.logIssue', { text: localizeServerLine(m[1]) })],
  [/^错误: (.*)$/, (m) => t('srv.logError', { text: localizeServerLine(m[1]) })],
  [/^已停用 (.*) 的 catch-all（不会删除 DNS 记录）$/, (m) => t('srv.logDisabled', { name: m[1] })],
  [/^退出码 (\d+)$/, (m) => t('srv.logExit', { code: m[1] })],
  [/^Cloudflare：([\s\S]*)$/, (m) => t('srv.errCf', { message: m[1] })],
  [/^Cloudflare 中找不到域名 (.*)$/, (m) => t('srv.issueZoneNotFound', { name: m[1] })],
  [/^未知命令: (.*)$/, (m) => t('srv.issueUnknownCmd', { cmd: m[1] })],
  [/^存在非 Cloudflare MX：([\s\S]*)$/, (m) => t('srv.issueNonCfMx', { list: m[1] })],
  [/^旧 MX 记录未清理：([\s\S]*)$/, (m) => t('srv.issueStaleMx', { list: m[1] })],
  // 旧版 Worker 写过的长句
  [/^检测到 \d+ 条非 Cloudflare MX（([\s\S]*)），邮件可能仍投递到旧服务器$/, (m) => t('srv.issueNonCfMx', { list: m[1] })],
];

function localizeServerLine(text) {
  const line = String(text ?? '');
  const s = line.trim();
  if (!s) return line;
  const key = SERVER_TEXT[s];
  if (key) return t(key);
  for (const [re, fn] of SERVER_PATTERNS) {
    const m = s.match(re);
    if (m) return fn(m);
  }
  return line;
}

// 后端/执行器写入 D1 的「状态 code」（语言无关，三套界面都要翻译）
const SERVER_CODES = {
  ns_pending: 'srv.issueWaiting',
  ns_not_active: 'srv.issueNotActive',
  routing_off: 'srv.issueRoutingOff',
  catch_all_off: 'srv.issueCatchAllOff',
};

// 接口错误 code → 词条（见 src/*.js 的 AppError 第三参数）
const API_ERROR_KEYS = {
  bad_json: 'srv.errJson',
  too_large: 'srv.errTooLarge',
  parse_failed: 'srv.errParse',
  unauthorized: 'srv.errUnauthorized',
  needs_2fa: 'srv.errNeed2fa',
  admin_2fa_required: 'srv.errAdmin2fa',
  forbidden: 'srv.errForbidden',
  bad_origin: 'srv.errOrigin',
  csrf_failed: 'srv.errCsrf',
  bad_credentials: 'srv.errCredentials',
  session_expired: 'srv.errSession',
  account_state: 'srv.errAccount',
  code_used: 'srv.errCodeUsed',
  bad_code: 'srv.errBadCode',
  totp_format: 'srv.errCodeFormat',
  bad_email: 'srv.errBadEmail',
  email_format: 'srv.errEmailFormat',
  email_taken: 'srv.errEmailTaken',
  email_exists: 'srv.errEmailExists',
  current_password: 'srv.errCurrentPw',
  pw_short: 'srv.errPwShort',
  pw_long: 'srv.errPwLong',
  pw_chars: 'srv.errPwChars',
  twofa_on: 'srv.err2faOn',
  qr_required: 'srv.errQrFirst',
  bad_domain: 'srv.errBadDomain',
  domain_not_found: 'srv.errDomain404',
  bad_retention: 'srv.errRetention',
  server_error: 'srv.errServer',
  cf_error: 'srv.errCf',
  cf_api: 'srv.errCfApi',
  domain_read_failed: 'srv.errDomainRead',
  catchall_disable_failed: 'srv.errCatchAllDisable',
  rate_email: 'srv.errRateEmail',
  rate_ip: 'srv.errRateIp',
  message_not_found: 'srv.errMsg404',
  message_forbidden_view: 'srv.errMsgForbiddenView',
  message_forbidden_delete: 'srv.errMsgForbiddenDelete',
  user_not_found: 'srv.errUser404',
  last_admin: 'srv.errLastAdmin',
  disable_self: 'srv.errDisableSelf',
  delete_self: 'srv.errDeleteSelf',
  last_admin_delete: 'srv.errLastAdminDelete',
  grant_domain_not_found: 'srv.errGrantDomain',
  grant_address_invalid: 'srv.errGrantAddress',
  method_not_allowed: '',
  not_found: '',
  bad_token: '',
  no_admin: '',
};

// 域名操作回执 code → 词条
const API_MESSAGE_KEYS = {
  'domain.task_exists': 'srv.dupTask',
  'domain.queued_add': 'srv.queuedAdd',
  'domain.queued_refresh': 'srv.queuedRefresh',
  'domain.queued_cleanup': 'srv.queuedCleanup',
  'domain.queued_disable': 'srv.queuedDisable',
};

// 执行器 JSON 里的错误 code → 词条
const RUNNER_ERROR_KEYS = {
  zone_not_found: 'srv.issueZoneNotFound',
  invalid_domain: 'srv.errBadDomain',
  missing_domain: 'srv.errMissingDomain',
  unknown_command: 'srv.issueUnknownCmd',
};

// 接口错误 → 当前语言；没有 code 时退回文本映射
function apiErrorText(code, params, fallbackText) {
  const key = code ? API_ERROR_KEYS[code] : '';
  if (key) return t(key, params || {});
  return localizeServerText(fallbackText) || '';
}

// 域名操作回执 → 当前语言
function apiMessageText(res) {
  const key = API_MESSAGE_KEYS[res?.code];
  if (key) return t(key, res?.params || {});
  return localizeServerText(res?.message) || '';
}

// 多行执行器输出逐行映射；status code 三套皮肤都要翻译
function localizeServerText(text) {
  if (text == null) return text;
  const str = String(text);
  if (!str) return str;
  const codeKey = SERVER_CODES[str];
  if (codeKey) return t(codeKey);
  if (str.startsWith('non_cf_mx:')) return t('srv.issueNonCfMx', { list: str.slice('non_cf_mx:'.length) });
  if (LANG === 'zh-Hans') return str;
  return str.split('\n').map(localizeServerLine).join('\n');
}

// 执行器新格式（--json）：单行 JSON → 多行可读文本
function runnerResultText(o) {
  const lines = [t('srv.logDomain', { name: o.domain || '—' })];
  if (o.ok) {
    if (o.status) lines.push(t('srv.logStatus', { status: statusText(o.status) }));
    lines.push(t('srv.logCatchAll', { value: o.catch_all ? t('domains.catchOn') : t('domains.catchOff') }));
    if (Array.isArray(o.nameservers) && o.nameservers.length) {
      lines.push(t('srv.logNs', { list: o.nameservers.join(', ') }));
    }
    if (Array.isArray(o.stale_mx) && o.stale_mx.length) {
      lines.push(t('srv.logStaleMx', {
        list: o.stale_mx.map((x) => `${x?.priority ?? ''} ${x?.content ?? ''}`.trim()).join(', '),
      }));
    }
    if (o.issue) lines.push(t('srv.logIssue', { text: localizeServerText(o.issue) }));
  } else {
    const key = o.error_code ? RUNNER_ERROR_KEYS[o.error_code] : '';
    const detail = (key ? t(key, o.error_params || {}) : '') || localizeServerText(o.message) || '—';
    lines.push(t('srv.logError', { text: detail }));
  }
  return lines.join('\n');
}

// 任务结果列：新数据是 JSON，老数据是中文文本
function taskResultText(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return '—';
  if (raw.startsWith('{')) {
    try {
      const o = JSON.parse(raw);
      if (o && o.v === 1) return runnerResultText(o);
    } catch { /* 不是执行器 JSON，按旧文本走 */ }
  }
  return localizeServerText(raw) || '—';
}

document.documentElement.lang = LANG;

// ---------------------------------------------------------------------------
// Pixel art（内联 SVG，不引任何外部资源；CSP 无 font-src，故数字也用位图字库）
// ---------------------------------------------------------------------------

const PX_NS = 'http://www.w3.org/2000/svg';

// 5×7 位图字库：验证码、计数等数字/字母用
const PX_FONT = {
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['#####', '...#.', '..#..', '...#.', '....#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
  '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
};

// 像素贴纸
const PX_ART = {
  envelope: [
    '.kkkkkkkkkk.',
    'kwwwwwwwwwwk',
    'kwkwwwwwwkwk',
    'kwwkwwwwkwwk',
    'kwwwkwwkwwwk',
    'kwwwwkkwwwwk',
    'kwwwwwwwwwwk',
    'kwwwwwwwwwwk',
    '.kkkkkkkkkk.',
  ],
  search: [
    '.kkkk....',
    'k....k...',
    'k....k...',
    'k....k...',
    '.kkkk....',
    '....kk...',
    '.....kk..',
    '......kk.',
  ],
  star: [
    '....kkkk....',
    '..kkyyyykk..',
    '.kyyywwyyyk.',
    '.kyywwwwyyk.',
    'kyywwwwwwyyk',
    'kyywwwwwwyyk',
    '.kyywwwwyyk.',
    '.kyyywwyyyk.',
    '..kkyyyykk..',
    '....kkkk....',
  ],
  // 专属 LOGO：红顶邮筒（投信口 + 黄标签 + 两只脚），配色取自面板自身
  mailbox: [
    '................',
    '...kkkkkkkkk...',
    '..krrrrrrrrrk..',
    '.krrrrrrrrrrrk.',
    '.krrrrrrrrrrrk.',
    '.kkkkkkkkkkkkk.',
    '.kwwwwwwwwwwwk.',
    '.kwkkkkkkkkkwk.',
    '.kwwwwwwwwwwwk.',
    '.kwwyyyyyywwwk.',
    '.kwwwwwwwwwwwk.',
    '.kwwwwwwwwwwwk.',
    '.kkkkkkkkkkkkk.',
    '....ww...ww....',
    '...www...www...',
    '................',
  ],
  // 白天 / 黑夜切换图标（右上角按钮用）
  sun: [
    '.....y.....',
    '..y..y..y..',
    '...yyyyy...',
    '..yyyyyyy..',
    '..yyyyyyy..',
    'yy.yyyyy.yy',
    '..yyyyyyy..',
    '..yyyyyyy..',
    '...yyyyy...',
    '..y..y..y..',
    '.....y.....',
  ],
  moon: [
    '....mmmm...',
    '...mmmm....',
    '..mmm......',
    '..mmm......',
    '.mmm.......',
    '.mmm.......',
    '.mmm.......',
    '..mmm......',
    '..mmm......',
    '...mmmm....',
    '....mmmm...',
  ],
  // 语言下拉用：地球 / 下拉箭头 / 选中对勾
  globe: [
    '...kkkkk...',
    '..k.....k..',
    '.k...k...k.',
    '.k...k...k.',
    'k....k....k',
    'kkkkkkkkkkk',
    'k....k....k',
    '.k...k...k.',
    '.k...k...k.',
    '..k.....k..',
    '...kkkkk...',
  ],
  chevron: [
    'kkkkkkk',
    '.kkkkk.',
    '..kkk..',
    '...k...',
  ],
  check: [
    '......k',
    '.....kk',
    'k...kk.',
    'kk.kk..',
    '.kkk...',
    '..k....',
  ],
};

function pxPath(rows, color) {
  let d = '';
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (row[x] !== color) { x += 1; continue; }
      let run = 1;
      while (x + run < row.length && row[x + run] === color) run += 1;
      d += `M${x} ${y}h${run}v1h${-run}z`;
      x += run;
    }
  });
  return d || 'M0 0';
}

function pixelSvg(rows, { px = 2, palette = {}, cls = '' } = {}) {
  const h = rows.length;
  const w = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const svg = document.createElementNS(PX_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('width', String(w * px));
  svg.setAttribute('height', String(h * px));
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', cls ? `px ${cls}` : 'px');
  for (const c of new Set(rows.join(''))) {
    if (c === '.' || c === ' ') continue;
    const p = document.createElementNS(PX_NS, 'path');
    p.setAttribute('d', pxPath(rows, c));
    p.style.fill = palette[c] || 'currentColor';
    svg.append(p);
  }
  return svg;
}

function pixelArt(name, opts = {}) {
  return pixelSvg(PX_ART[name], opts);
}

function pixelText(text, { px = 8, gap = 2 } = {}) {
  const chars = [...String(text ?? '').toUpperCase()].filter((c) => c !== ' ');
  if (!chars.length) return el('span');
  const rows = Array.from({ length: 7 }, () => '');
  chars.forEach((ch, i) => {
    const g = PX_FONT[ch] || PX_FONT['?'];
    for (let r = 0; r < 7; r += 1) rows[r] += (i ? '.'.repeat(gap) : '') + g[r];
  });
  return pixelSvg(rows, { px, palette: { '#': 'currentColor' } });
}

const INK = 'var(--px-ink)';
const PAPER = 'var(--px-plate)';
const YELLOW = 'var(--px-yellow)';
const RED = 'var(--px-red)';
const LOGO_PALETTE = { k: INK, r: RED, w: PAPER, y: YELLOW };

// ---------------------------------------------------------------------------
// 主题：白天 / 黑夜（CSS 已按 data-theme 与系统偏好切换，这里只管手动选择与持久化）
// ---------------------------------------------------------------------------

const THEME_KEY = 'mailpanel-theme';

try {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved;
} catch { /* 隐私模式下 localStorage 不可用，退回系统偏好 */ }

function currentTheme() {
  const attr = document.documentElement.dataset.theme;
  if (attr === 'light' || attr === 'dark') return attr;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function toggleTheme() {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
  toast(next === 'dark' ? t('theme.toDark') : t('theme.toLight'));
}

function themeToggle() {
  return el('button', {
    class: 'theme-toggle',
    type: 'button',
    title: t('theme.toggle'),
    'aria-label': t('theme.toggle'),
    onclick: toggleTheme,
  },
    pixelArt('sun', { px: 2, cls: 'ico-sun', palette: { y: YELLOW } }),
    pixelArt('moon', { px: 2, cls: 'ico-moon', palette: { m: PAPER } }),
  );
}

function pixelEnvelope(px) {
  return pixelArt('envelope', { px, palette: { k: 'var(--px-muted)', w: 'var(--px-surface-2)' } });
}

// ---------------------------------------------------------------------------
// 语言下拉（简体中文 / 繁體中文 / English）
// 负责「选择 + 持久化 + 写 <html lang> + 切换后整屏重绘」；文案全部走 t()
// ---------------------------------------------------------------------------

function setLang(code) {
  if (!LANGS.some((l) => l.code === code)) return;
  if (code !== LANG) {
    LANG = code;
    document.documentElement.lang = code;
    try { localStorage.setItem(LANG_KEY, code); } catch { /* ignore */ }
    // 一次性弹窗里的表单文案会随语言变，直接关掉，避免留下旧语言的弹窗
    document.querySelectorAll('.modal-back').forEach((n) => n.remove());
    closeLangMenu = null;
    if (redraw) redraw();
  }
  toast(t('lang.switched'));
}

// 同一时刻只允许一个语言菜单打开；监听器只注册一次，避免顶栏重建时泄漏
let closeLangMenu = null;
document.addEventListener('click', () => { if (closeLangMenu) closeLangMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && closeLangMenu) closeLangMenu(); });

function langSwitch() {
  let open = false;
  const label = el('span', { class: 'lang-label' });
  const btn = el('button', {
    class: 'lang-btn',
    type: 'button',
    title: t('lang.select'),
    'aria-haspopup': 'listbox',
    'aria-expanded': 'false',
    'aria-label': t('lang.select'),
  },
    pixelArt('globe', { px: 2, palette: { k: 'currentColor' } }),
    label,
    pixelArt('chevron', { px: 2, cls: 'lang-caret', palette: { k: 'currentColor' } }),
  );
  const list = el('div', { class: 'lang-list', role: 'listbox', 'aria-label': t('lang.list') });
  const wrap = el('div', { class: 'lang' }, btn, list);

  function render() {
    const cur = currentLang();
    label.textContent = LANGS.find((l) => l.code === cur).label;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    wrap.classList.toggle('open', open);
    clear(list).append(...LANGS.map((l) => el('button', {
      class: `lang-item${l.code === cur ? ' active' : ''}`,
      type: 'button',
      role: 'option',
      'aria-selected': l.code === cur ? 'true' : 'false',
      onclick: (e) => { e.stopPropagation(); setLang(l.code); setOpen(false); },
    },
      el('span', {}, l.label),
      l.code === cur ? pixelArt('check', { px: 2, palette: { k: 'currentColor' } }) : null,
    )));
  }

  function setOpen(v) {
    open = v;
    closeLangMenu = v ? () => setOpen(false) : null;
    render();
  }

  btn.addEventListener('click', (e) => { e.stopPropagation(); setOpen(!open); });
  render();
  return wrap;
}

function detailEmpty() {
  return el('div', { class: 'detail-empty' },
    el('div', {},
      pixelEnvelope(5),
      el('div', {}, t('detail.select')),
    ));
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

// needs_2fa 只排一次重定向：同一屏可能并发好几个请求，全都 403 时不要连刷 init()
let setupRedirectTimer = null;
let setupRedirectDepth = 0;

function scheduleSetupRedirect() {
  if (setupRedirectTimer != null) return;
  // 安全阀：init() 成功后计数归零，所以正常流程碰不到这个上限
  if (setupRedirectDepth >= 3) return;
  setupRedirectDepth += 1;
  setupRedirectTimer = setTimeout(() => {
    setupRedirectTimer = null;
    init();
  }, 0);
}

async function api(path, opts = {}) {
  const headers = new Headers(opts.headers || {});
  const method = (opts.method || 'GET').toUpperCase();
  let body = opts.body;
  if (body !== undefined && !(body instanceof FormData) && typeof body !== 'string') {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(body);
  }
  if (state.csrf && method !== 'GET') headers.set('X-CSRF-Token', state.csrf);
  const res = await fetch(path, { credentials: 'same-origin', ...opts, method, headers, body });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const code = data?.code || '';
    const err = new Error(apiErrorText(code, data?.params, data?.error) || t('api.failed', { status: res.status }));
    err.status = res.status;
    err.code = code;
    // 被提升为管理员 / 2FA 被重置：任何接口返回 needs_2fa 都自动回到绑定页。
    // 防死循环：init() 里的 /api/me 不会返回 needs_2fa；多次并发失败只排一次重定向。
    // 注意 admin_2fa_required 是「跳过」按钮的校验错误，不跳转。
    if (code === 'needs_2fa') scheduleSetupRedirect();
    throw err;
  }
  return data;
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

function fmtTime(ts) {
  if (!ts) return '—';
  const d = new Date(Number(ts) * 1000);
  // 统一成 "2026-12-05 21:18:42"：去掉 locale 在日期与时间之间的逗号，
  // 否则英文/en-CA 的 "2026-12-05, 21:18:42" 会在窄列里断成两行
  return d.toLocaleString(LOCALES[LANG] || 'zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).replace(/,\s*/g, ' ');
}

function fmtSize(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / 1024 / 1024).toFixed(1)} MB`;
}

function statusText(status) {
  const key = { ready: 'status.ready', pending: 'status.pending', misconfigured: 'status.misconfigured', disabled: 'status.disabled' }[status];
  return key ? t(key) : (status || '—');
}

function statusBadge(status) {
  return el('span', { class: `badge ${status || ''}` }, statusText(status));
}

function toast(msg, isErr = false) {
  const old = document.querySelector('.toast');
  if (old) old.remove();
  const node = el('div', { class: `toast${isErr ? ' err' : ''}` }, msg);
  document.body.append(node);
  setTimeout(() => node.remove(), 3200);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast(t('toast.copied'));
  } catch {
    const ta = el('textarea', { style: 'position:fixed;left:-9999px' });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    try { document.execCommand('copy'); toast(t('toast.copied')); } catch { toast(t('toast.copyFailed'), true); }
    ta.remove();
  }
}

// ---------------------------------------------------------------------------
// Auth views
// ---------------------------------------------------------------------------

function authCard(...children) {
  return el('div', { class: 'auth-wrap' },
    // 登录 / 2FA 页也要能切语言和明暗（否则未登录用户没法把界面切成英文）
    el('div', { class: 'auth-tools' }, langSwitch(), themeToggle()),
    el('div', { class: 'card' }, el('div', { class: 'card-screen' }, ...children)));
}

function renderLogin(needsSetup = false) {
  app.className = '';
  document.title = t('app.defaultTitle');
  setRedraw(() => renderLogin(needsSetup));
  const err = el('div', { class: 'alert', style: 'display:none' });
  const email = el('input', { class: 'input', type: 'email', autocomplete: 'username', placeholder: 'you@example.com', required: true });
  const password = el('input', { class: 'input', type: 'password', autocomplete: 'current-password', placeholder: t('field.password'), required: true });
  const submit = el('button', { class: 'btn primary block', type: 'submit' }, t('auth.login'));
  const form = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      err.style.display = 'none';
      submit.disabled = true;
      submit.textContent = t('auth.loggingIn');
      try {
        const res = await api('/api/login', { method: 'POST', body: { email: email.value.trim(), password: password.value } });
        if (res.totp_required) {
          renderTotp(res.challenge);
        } else if (res.needs_2fa_setup) {
          state.csrf = res.csrf || '';
          state.me = res.user || null;
          render2faSetup(res.twofa_required !== false);
        } else {
          await init();
        }
      } catch (ex) {
        err.textContent = ex.message;
        err.style.display = '';
      } finally {
        submit.disabled = false;
        submit.textContent = t('auth.login');
      }
    },
  },
    el('div', { class: 'field' }, el('label', {}, t('field.email')), email),
    el('div', { class: 'field' }, el('label', {}, t('field.password')), password),
    submit,
  );

  const children = [
    el('div', { class: 'brand-mark' }, pixelArt('mailbox', { px: 3, palette: LOGO_PALETTE })),
    el('h1', {}, t('auth.title')),
    el('p', { class: 'sub' }, t('auth.sub')),
  ];
  if (needsSetup) {
    children.push(el('div', { class: 'alert info' }, t('auth.setupNeeded')));
  }
  children.push(err, form);
  app.replaceChildren(authCard(...children));
}

function renderTotp(challenge) {
  app.className = '';
  document.title = t('totp.title');
  setRedraw(() => renderTotp(challenge));
  const err = el('div', { class: 'alert', style: 'display:none' });
  const code = el('input', { class: 'input mono', inputmode: 'numeric', autocomplete: 'one-time-code', placeholder: t('totp.code'), maxlength: '9', required: true });
  const recovery = el('input', { type: 'checkbox' });
  const submit = el('button', { class: 'btn primary block', type: 'submit' }, t('totp.submit'));
  recovery.addEventListener('change', () => {
    code.placeholder = recovery.checked ? t('totp.recoveryCode') : t('totp.code');
    code.inputMode = recovery.checked ? 'text' : 'numeric';
  });
  const form = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      err.style.display = 'none';
      submit.disabled = true;
      submit.textContent = t('totp.verifying');
      try {
        await api('/api/login/totp', { method: 'POST', body: { challenge, code: code.value.trim() } });
        await init();
      } catch (ex) {
        err.textContent = ex.message;
        err.style.display = '';
      } finally {
        submit.disabled = false;
        submit.textContent = t('totp.submit');
      }
    },
  },
    el('div', { class: 'field' }, el('label', {}, t('totp.title')), code),
    el('label', { class: 'row small muted' }, recovery, t('totp.useRecovery')),
    submit,
  );
  app.replaceChildren(authCard(
    el('div', { class: 'brand-mark' }, '2FA'),
    el('h1', {}, t('totp.title')),
    el('p', { class: 'sub' }, t('totp.sub')),
    err,
    form,
    el('div', { class: 'divider' }),
    el('button', { class: 'btn ghost block', onclick: () => renderLogin() }, t('auth.backToLogin')),
  ));
}

// 语言切换会重绘整个 2FA 绑定页；把已生成的二维码/密钥缓存下来，重绘后原样恢复
let faSetupCache = null;

// required=true：管理员强制绑定（没有跳过入口）；required=false：普通用户可跳过
function render2faSetup(required = false) {
  app.className = '';
  document.title = t('setup.title');
  setRedraw(() => render2faSetup(required));
  const err = el('div', { class: 'alert', style: 'display:none' });
  const qrBox = el('div', { class: 'qr-box' });
  const secretBox = el('div', { class: 'mono small muted', style: 'word-break:break-all' });
  const code = el('input', { class: 'input mono', inputmode: 'numeric', placeholder: t('setup.code'), maxlength: '6' });
  const enableBtn = el('button', { class: 'btn primary block', type: 'submit' }, t('setup.enable'));
  const setupBtn = el('button', { class: 'btn block', type: 'button' }, t('setup.generate'));

  const showQr = (qr, secret) => {
    qrBox.innerHTML = qr;
    secretBox.textContent = t('setup.secret', { secret });
    setupBtn.style.display = 'none';
  };
  if (faSetupCache) showQr(faSetupCache.qr, faSetupCache.secret);

  setupBtn.addEventListener('click', async () => {
    err.style.display = 'none';
    setupBtn.disabled = true;
    setupBtn.textContent = t('setup.generating');
    try {
      const res = await api('/api/2fa/setup', { method: 'POST' });
      faSetupCache = { qr: res.qr, secret: res.secret };
      showQr(res.qr, res.secret);
      code.focus();
    } catch (ex) {
      err.textContent = ex.message;
      err.style.display = '';
      setupBtn.disabled = false;
      setupBtn.textContent = t('setup.generate');
    }
  });

  const form = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      err.style.display = 'none';
      enableBtn.disabled = true;
      enableBtn.textContent = t('totp.verifying');
      try {
        const res = await api('/api/2fa/enable', { method: 'POST', body: { code: code.value.trim() } });
        faSetupCache = null;
        renderRecovery(res.recovery_codes);
      } catch (ex) {
        err.textContent = ex.message;
        err.style.display = '';
        enableBtn.disabled = false;
        enableBtn.textContent = t('setup.enable');
      }
    },
  }, code, el('div', { style: 'height:10px' }), enableBtn);

  const children = [
    el('div', { class: 'brand-mark' }, '2FA'),
    el('h1', {}, t('setup.title')),
    el('p', { class: 'sub' }, t('setup.sub')),
    el('div', { class: 'alert info' }, required ? t('setup.required') : t('setup.optional')),
    err,
    setupBtn,
    qrBox,
    secretBox,
    el('div', { class: 'divider' }),
    form,
  ];

  // 普通用户才给「跳过」：管理员必须绑定，不能有任何跳过入口
  if (!required) {
    const skipBtn = el('button', { class: 'btn ghost block', type: 'button' }, t('setup.skip'));
    skipBtn.addEventListener('click', async () => {
      err.style.display = 'none';
      skipBtn.disabled = true;
      skipBtn.textContent = t('setup.skipping');
      try {
        await api('/api/2fa/skip', { method: 'POST' });
        faSetupCache = null;
        await init();
      } catch (ex) {
        err.textContent = ex.message;
        err.style.display = '';
        skipBtn.disabled = false;
        skipBtn.textContent = t('setup.skip');
      }
    });
    children.push(el('div', { class: 'divider' }), skipBtn);
  }

  app.replaceChildren(authCard(...children));
}

function renderRecovery(codes) {
  app.className = '';
  document.title = t('recovery.title');
  setRedraw(() => renderRecovery(codes));
  const list = el('div', { class: 'mono', style: 'display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:14px 0' },
    ...codes.map((c) => el('div', { class: 'link-row' }, c)));
  const ack = el('input', { type: 'checkbox' });
  const done = el('button', { class: 'btn primary block', type: 'button', disabled: true }, t('recovery.done'));
  ack.addEventListener('change', () => { done.disabled = !ack.checked; });
  done.addEventListener('click', () => init());
  app.replaceChildren(authCard(
    el('div', { class: 'brand-mark' }, '✓'),
    el('h1', {}, t('recovery.title')),
    el('p', { class: 'sub' }, t('recovery.sub')),
    list,
    el('div', { class: 'row' },
      el('button', { class: 'btn small', type: 'button', onclick: () => copyText(codes.join('\n')) }, t('recovery.copyAll')),
    ),
    el('label', { class: 'row small muted', style: 'margin:16px 0' }, ack, t('recovery.ack')),
    done,
  ));
}

// ---------------------------------------------------------------------------
// App shell
// ---------------------------------------------------------------------------

function applyMe(me) {
  state.me = me.user;
  state.csrf = me.csrf;
  state.panelName = me.panel_name || '';
  state.retentionDays = me.retention_days || 90;
  state.domains = me.domains || [];
  state.stats = me.stats || { total: 0, today: 0, domains: 0 };
  state.runnerOnline = !!me.runner_online;
  document.title = panelTitle(state.panelName);
}

async function init() {
  try {
    const me = await api('/api/me');
    applyMe(me);
    setupRedirectDepth = 0;
    if (me.needs_2fa_setup) {
      render2faSetup(me.twofa_required !== false);
      return;
    }
    state.view = 'inbox';
    renderApp();
  } catch (e) {
    if (e.status === 401) {
      let needsSetup = false;
      try { needsSetup = !!(await api('/api/setup/status')).needs_setup; } catch { /* ignore */ }
      renderLogin(needsSetup);
    } else {
      renderFatal(e);
    }
  }
}

function renderFatal(e) {
  app.className = '';
  document.title = t('fatal.title');
  setRedraw(() => renderFatal(e));
  app.replaceChildren(authCard(
    el('div', { class: 'brand-mark' }, '!'),
    el('h1', {}, t('fatal.title')),
    el('div', { class: 'alert' }, e.message || String(e)),
    el('button', { class: 'btn block', onclick: () => location.reload() }, t('fatal.retry')),
  ));
}

function topbar() {
  const navItems = [
    ['inbox', t('nav.inbox')],
    ...(state.me.role === 'admin'
      ? [['admin-domains', t('nav.domains')], ['admin-users', t('nav.users')], ['admin-audit', t('nav.audit')]]
      : []),
    // 设置页所有角色都要有（启用 2FA / 改资料 / 改密码）
    ['settings', t('nav.settings')],
  ];
  const nav = el('nav', { class: 'nav' },
    ...navItems.map(([key, label]) => el('button', {
      class: state.view === key ? 'active' : '',
      onclick: () => { state.view = key; renderApp(); },
    }, label)));
  return el('header', { class: 'topbar' },
    el('div', { class: 'brand' },
      el('div', { class: 'logo' }, pixelArt('mailbox', { px: 2, palette: LOGO_PALETTE })),
      el('span', { class: 'full' }, panelTitle(state.panelName)),
    ),
    nav,
    el('div', { class: 'spacer' }),
    langSwitch(),
    themeToggle(),
    el('div', { class: 'userbox' },
      el('div', { class: 'avatar' }, (state.me.name || state.me.email || '?').slice(0, 1).toUpperCase()),
      el('div', { class: 'who' },
        el('b', {}, state.me.name || state.me.email),
        el('span', {}, state.me.role === 'admin' ? t('role.admin') : t('role.user')),
      ),
      el('button', {
        class: 'btn small ghost',
        onclick: async () => {
          try { await api('/api/logout', { method: 'POST' }); } catch { /* ignore */ }
          location.reload();
        },
      }, t('nav.logout')),
    ),
  );
}

function renderApp() {
  app.className = '';
  setRedraw(renderApp);
  document.title = panelTitle(state.panelName);
  // 普通用户不该停留在管理页（例如角色被降级后按了旧链接）
  if (state.me?.role !== 'admin' && String(state.view).startsWith('admin-')) state.view = 'inbox';
  if (state.view === 'inbox') {
    app.replaceChildren(el('div', { class: 'app app-inbox' }, topbar(), inboxLayout()));
    loadMessages();
    return;
  }
  const views = {
    'admin-domains': renderAdminDomains,
    'admin-users': renderAdminUsers,
    'admin-audit': renderAdminAudit,
    settings: renderSettings,
  };
  const fn = views[state.view] || renderAdminDomains;
  app.replaceChildren(el('div', { class: 'app' }, topbar(), fn()));
  if (state.view === 'admin-domains') loadAdminDomains();
  if (state.view === 'admin-users') { loadAdminUsers(); fetchAdminDomains().catch(() => {}); }
  if (state.view === 'admin-audit') loadAudit();
  if (state.view === 'settings') loadSettings();
}

// ---------------------------------------------------------------------------
// Inbox
// ---------------------------------------------------------------------------

function domainDot(status) {
  return el('span', { class: `dot ${status || ''}` });
}

function inboxMetaText(total) {
  if (state.filterDomain) {
    const d = state.domains.find((x) => x.id === state.filterDomain);
    return t('inbox.meta.domain', { name: d?.name || '—', n: total });
  }
  return t('inbox.meta.all', { domains: state.domains.length, n: total });
}

function inboxLayout() {
  const domains = el('div', { class: 'domain-list' },
    el('button', {
      class: `domain-item${state.filterDomain === '' ? ' active' : ''}`,
      onclick: () => { state.filterDomain = ''; state.selected = null; renderApp(); },
    },
      el('span', { class: 'dot ready' }),
      el('span', { class: 'name' }, t('inbox.allMail')),
      el('span', { class: 'count' }, pixelText(String(state.stats.total || 0), { px: 2 })),
    ),
    ...state.domains.map((d) => el('button', {
      class: `domain-item${state.filterDomain === d.id ? ' active' : ''}`,
      onclick: () => { state.filterDomain = d.id; state.selected = null; renderApp(); },
      title: `${d.name} · ${statusText(d.status)}`,
    },
      domainDot(d.status),
      el('span', { class: 'name' }, d.name),
      el('span', { class: 'count' }, pixelText(String(d.message_count || 0), { px: 2 })),
    )),
  );

  const sidebar = el('aside', { class: 'sidebar' },
    el('h3', {}, t('inbox.sidebarTitle')),
    el('div', { class: 'small muted', style: 'padding:0 8px 8px' }, t('inbox.sidebarSub', { n: state.domains.length })),
    domains,
    el('div', { class: 'divider' }),
    el('div', { class: 'small muted', style: 'padding:0 8px' },
      t('inbox.anyPrefix'),
      el('div', { class: 'mono', style: 'margin-top:6px;color:var(--px-link)' }, `abc123@${state.domains[0]?.name || 'example.com'}`),
    ),
  );

  const search = el('input', {
    class: 'input',
    placeholder: t('inbox.search'),
    value: state.query,
  });
  let timer = null;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.query = search.value.trim(); loadMessages(); }, 300);
  });

  const toolbar = el('div', { class: 'toolbar' },
    el('div', { class: 'search' }, pixelArt('search', { px: 2, palette: { k: 'var(--px-muted)' } }), search),
    el('div', { class: 'meta' }, inboxMetaText(state.total)),
    el('button', { class: 'btn small', onclick: () => { state.query = ''; state.filterDomain = ''; renderApp(); } }, t('common.reset')),
  );

  const list = el('div', { class: 'msg-list', id: 'msg-list' });
  const detail = el('div', { class: 'detail', id: 'msg-detail' }, detailEmpty());

  return el('div', { class: 'layout' },
    sidebar,
    el('main', { class: 'main' }, toolbar, el('div', { class: 'content' }, list, detail)),
  );
}

async function loadMessages() {
  const list = document.getElementById('msg-list');
  const meta = document.querySelector('.toolbar .meta');
  if (!list) return;
  list.replaceChildren(el('div', { class: 'empty' }, t('common.loading')));
  try {
    const params = new URLSearchParams({ limit: '60' });
    if (state.filterDomain) params.set('domain_id', state.filterDomain);
    if (state.query) params.set('q', state.query);
    const res = await api('/api/messages?' + params.toString());
    state.messages = res.messages || [];
    state.total = res.total || 0;
    if (meta) meta.textContent = inboxMetaText(res.total);
    renderMessageList();
    if (state.selected) {
      const still = state.messages.find((m) => m.id === state.selected.id);
      if (still) renderDetail(state.selected); else { state.selected = null; renderDetail(null); }
    }
  } catch (e) {
    if (e.status === 401) { renderLogin(); return; }
    list.replaceChildren(el('div', { class: 'empty' }, e.message));
  }
}

function renderMessageList() {
  const list = document.getElementById('msg-list');
  if (!list) return;
  if (!state.messages.length) {
    list.replaceChildren(el('div', { class: 'empty' },
      pixelEnvelope(4),
      t('inbox.empty'),
      el('div', { class: 'small muted', style: 'margin-top:6px' }, t('inbox.emptyHint')),
    ));
    return;
  }
  list.replaceChildren(...state.messages.map((m) => el('button', {
    class: `msg-row${state.selected?.id === m.id ? ' active' : ''}`,
    onclick: () => selectMessage(m.id),
  },
    el('div', { class: 'line1' },
      el('span', { class: 'rcpt', title: m.rcpt }, m.rcpt),
      el('span', { class: 'time' }, fmtTime(m.received_at)),
    ),
    el('div', { class: 'subject', title: m.subject }, m.subject || t('msg.noSubject')),
    el('div', { class: 'from', title: m.mail_from }, m.mail_from || t('msg.unknownSender')),
    el('div', { class: 'row', style: 'margin-top:5px;gap:6px' },
      el('span', { class: 'badge' }, m.domain_name),
      m.code ? el('span', { class: 'code-chip' }, m.code) : null,
      el('span', { class: 'small muted' }, fmtSize(m.raw_size)),
    ),
  )));
}

async function selectMessage(id) {
  try {
    const res = await api('/api/messages/' + encodeURIComponent(id));
    state.selected = res.message;
    renderMessageList();
    renderDetail(state.selected);
  } catch (e) {
    toast(e.message, true);
  }
}

function renderDetail(msg) {
  const box = document.getElementById('msg-detail');
  if (!box) return;
  if (!msg) {
    box.replaceChildren(detailEmpty());
    return;
  }
  const links = Array.isArray(msg.links) ? msg.links : [];
  let tab = 'text';

  const body = el('div');
  const tabs = el('div', { class: 'tabs' });
  const textBtn = el('button', { class: 'active' }, t('detail.tab.text'));
  const htmlBtn = el('button', {}, t('detail.tab.html'));
  const linkBtn = el('button', {}, t('detail.tab.links', { n: links.length }));
  const renderTab = () => {
    textBtn.className = tab === 'text' ? 'active' : '';
    htmlBtn.className = tab === 'html' ? 'active' : '';
    linkBtn.className = tab === 'links' ? 'active' : '';
    if (tab === 'text') {
      body.replaceChildren(el('pre', { class: 'body-text' }, msg.text_body || t('detail.noBody')));
    } else if (tab === 'html') {
      if (!msg.html_body) {
        body.replaceChildren(el('div', { class: 'empty' }, t('detail.noHtml')));
      } else {
        const frame = el('iframe', { class: 'frame', sandbox: '', referrerpolicy: 'no-referrer' });
        frame.srcdoc = htmlDoc(msg.html_body);
        body.replaceChildren(frame);
      }
    } else {
      if (!links.length) {
        body.replaceChildren(el('div', { class: 'empty' }, t('detail.noLinks')));
      } else {
        body.replaceChildren(el('div', { class: 'links' }, ...links.map((u) => el('div', { class: 'link-row' },
          el('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, u),
          el('button', { class: 'btn small', onclick: () => copyText(u) }, t('common.copy')),
        ))));
      }
    }
  };
  textBtn.addEventListener('click', () => { tab = 'text'; renderTab(); });
  htmlBtn.addEventListener('click', () => { tab = 'html'; renderTab(); });
  linkBtn.addEventListener('click', () => { tab = 'links'; renderTab(); });
  tabs.append(textBtn, htmlBtn, linkBtn);

  const head = el('div', { class: 'detail-inner' },
    el('div', { class: 'row' },
      el('span', { class: 'badge ready' }, t('detail.received')),
      el('span', { class: 'badge' }, msg.domain_name),
      el('div', { class: 'spacer', style: 'flex:1' }),
      el('button', {
        class: 'btn small danger',
        onclick: async () => {
          if (!confirm(t('detail.deleteConfirm'))) return;
          try {
            await api('/api/messages/' + encodeURIComponent(msg.id), { method: 'DELETE' });
            state.selected = null;
            toast(t('toast.deleted'));
            loadMessages();
          } catch (e) { toast(e.message, true); }
        },
      }, t('common.delete')),
    ),
    el('h2', {}, msg.subject || t('msg.noSubject')),
    el('div', { class: 'meta-grid' },
      el('b', {}, t('detail.rcpt')), el('span', { class: 'mono' }, msg.rcpt),
      el('b', {}, t('detail.from')), el('span', {}, msg.mail_from || '—'),
      el('b', {}, t('detail.time')), el('span', {}, fmtTime(msg.received_at)),
      el('b', {}, t('detail.size')), el('span', {}, fmtSize(msg.raw_size)),
      el('b', {}, 'Message-ID'), el('span', { class: 'mono small' }, msg.message_id || '—'),
    ),
  );

  if (msg.code) {
    head.append(el('div', { class: 'code-box' },
      pixelArt('star', { px: 4, cls: 'sticker', palette: { k: INK, y: YELLOW, w: PAPER } }),
      el('div', { class: 'code-screen' },
        el('div', { class: 'hint' }, t('detail.codeHint')),
        el('div', { class: 'code' },
          pixelText(msg.code, { px: 8 }),
          el('span', { class: 'sr-only' }, msg.code),
        ),
      ),
      el('div', { class: 'code-plate' },
        el('button', { class: 'btn primary', onclick: () => copyText(msg.code) }, t('detail.copyCode')),
      ),
    ));
  }

  head.append(tabs, body);
  renderTab();
  box.replaceChildren(head);
}

function htmlDoc(html) {
  const safe = sanitizeHtml(html);
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:;"><style>body{font:14px/1.55 -apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;color:#172033;background:#fff;margin:14px;word-break:break-word}a{color:#2563eb}img{max-width:100%}</style></head><body>${safe}</body></html>`;
}

function sanitizeHtml(html) {
  let s = String(html || '');
  s = s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  s = s.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
  s = s.replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '');
  s = s.replace(/<object\b[^>]*>[\s\S]*?<\/object>/gi, '');
  s = s.replace(/<embed\b[^>]*>/gi, '');
  s = s.replace(/<link\b[^>]*>/gi, '');
  s = s.replace(/<meta\b[^>]*>/gi, '');
  s = s.replace(/<base\b[^>]*>/gi, '');
  s = s.replace(/<form\b[^>]*>[\s\S]*?<\/form>/gi, '');
  s = s.replace(/<img\b[^>]*>/gi, '');
  s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  s = s.replace(/(href|src|action)\s*=\s*("javascript:[^"]*"|'javascript:[^']*'|javascript:[^\s>]+)/gi, '$1="#"');
  s = s.replace(/<a\b[^>]*>/gi, '<span>');
  s = s.replace(/<\/a>/gi, '</span>');
  return s;
}

// ---------------------------------------------------------------------------
// Admin: domains
// ---------------------------------------------------------------------------

function adminPage(title, ...children) {
  return el('div', { class: 'admin-wrap' },
    el('div', { class: 'admin-head' }, el('h1', {}, title)),
    ...children,
  );
}

function runnerBannerText() {
  return state.runnerOnline ? t('domains.runnerOnline') : t('domains.runnerOffline');
}

function updateRunnerBanner() {
  const b = document.getElementById('runner-banner');
  if (!b) return;
  b.className = `alert ${state.runnerOnline ? 'ok' : 'info'}`;
  b.textContent = runnerBannerText();
}

function renderAdminDomains() {
  const page = adminPage(t('domains.title'));
  const banner = el('div', { class: `alert ${state.runnerOnline ? 'ok' : 'info'}`, id: 'runner-banner' }, runnerBannerText());
  page.append(banner);

  const input = el('input', { class: 'input', placeholder: 'example.com', style: 'max-width:320px' });
  const addBtn = el('button', { class: 'btn primary', type: 'submit' }, t('domains.submit'));
  const msg = el('div', { class: 'alert', style: 'display:none' });
  const form = el('form', {
    class: 'panel',
    onsubmit: async (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      msg.style.display = 'none';
      addBtn.disabled = true;
      addBtn.textContent = t('domains.submitting');
      try {
        const res = await api('/api/admin/domains', { method: 'POST', body: { name } });
        msg.className = 'alert ok';
        msg.textContent = apiMessageText(res) || t('domains.queued');
        msg.style.display = '';
        input.value = '';
        await loadAdminDomains();
        pollDomains();
      } catch (ex) {
        msg.className = 'alert';
        msg.textContent = ex.message;
        msg.style.display = '';
      } finally {
        addBtn.disabled = false;
        addBtn.textContent = t('domains.submit');
      }
    },
  },
    el('div', { class: 'panel-head' }, el('h2', {}, t('domains.add')), el('span', { class: 'small muted' }, t('domains.addHint'))),
    el('div', { class: 'panel-body' },
      el('div', { class: 'row' }, input, addBtn),
      el('div', { style: 'height:10px' }),
      msg,
    ),
  );
  page.append(form);

  const tableBox = el('div', { class: 'panel' },
    el('div', { class: 'panel-head' }, el('h2', {}, t('domains.list')), el('button', { class: 'btn small', onclick: () => loadAdminDomains() }, t('common.refresh'))),
    el('div', { class: 'panel-body', id: 'admin-domains-body' }, el('div', { class: 'empty' }, t('common.loading'))),
  );
  page.append(tableBox);

  const requestsBox = el('div', { class: 'panel' },
    el('div', { class: 'panel-head' }, el('h2', {}, t('domains.requests')), el('button', { class: 'btn small', onclick: () => loadDomainRequests() }, t('common.refresh'))),
    el('div', { class: 'panel-body', id: 'domain-requests-body' }, el('div', { class: 'empty' }, t('common.loading'))),
  );
  page.append(requestsBox);
  return page;
}

async function fetchAdminDomains() {
  const res = await api('/api/admin/domains');
  state.adminDomains = res.domains || [];
  state.runnerOnline = !!res.runner_online;
  updateRunnerBanner();
  return state.adminDomains;
}

async function loadAdminDomains() {
  const box = document.getElementById('admin-domains-body');
  if (!box) return;
  try {
    await fetchAdminDomains();
    renderAdminDomainsTable(box);
    loadDomainRequests();
  } catch (e) {
    box.replaceChildren(el('div', { class: 'empty' }, e.message));
  }
}

function requestStatusBadge(status) {
  const map = { pending: ['pending', 'request.pending'], running: ['pending', 'request.running'], done: ['ready', 'request.done'], error: ['bad', 'request.error'] };
  const [cls, key] = map[status] || ['', ''];
  return el('span', { class: `badge ${cls}` }, key ? t(key) : (status || '—'));
}

function actionLabel(action) {
  const key = { add: 'action.add', refresh: 'action.refresh', 'cleanup-mx': 'action.cleanupMx', disable: 'action.disable' }[action];
  return key ? t(key) : action;
}

function renderAdminDomainsTable(box) {
  if (!state.adminDomains.length) {
    box.replaceChildren(el('div', { class: 'empty' }, t('domains.empty')));
    return;
  }
  const rows = state.adminDomains.map((d) => {
    const busy = !!d.pending_request;
    return el('tr', {},
      el('td', {}, el('b', {}, d.name), d.nameservers?.length ? el('div', { class: 'small muted mono' }, d.nameservers.join(', ')) : null),
      el('td', {},
        el('div', { class: 'badge-stack' },
          statusBadge(d.status),
          busy ? el('span', { class: 'badge pending' }, d.pending_request.status === 'running' ? t('request.running') : t('request.pending')) : null,
        ),
      ),
      el('td', {}, d.catch_all ? el('span', { class: 'badge ready' }, t('domains.catchOn')) : el('span', { class: 'badge' }, t('domains.catchOff'))),
      el('td', {}, String(d.message_count || 0)),
      el('td', {}, fmtTime(d.last_checked_at)),
      el('td', {}, d.last_error ? el('span', { class: 'small', style: 'color:var(--px-danger)' }, localizeServerText(d.last_error)) : el('span', { class: 'small muted' }, '—')),
      el('td', {}, el('div', { class: 'actions' },
        el('button', { class: 'btn small', disabled: busy, onclick: () => domainAction(d.id, 'refresh') }, t('action.refresh')),
        d.last_error && /MX/i.test(d.last_error) ? el('button', { class: 'btn small', disabled: busy, onclick: () => domainAction(d.id, 'cleanup-mx') }, t('domains.cleanupMx')) : null,
        d.status !== 'disabled' ? el('button', { class: 'btn small', disabled: busy, onclick: () => domainAction(d.id, 'disable') }, t('domains.disable')) : null,
        el('button', {
          class: 'btn small danger',
          onclick: async () => {
            if (!confirm(t('domains.removeConfirm', { name: d.name }))) return;
            try {
              await api('/api/admin/domains/' + encodeURIComponent(d.id), { method: 'DELETE' });
              toast(t('toast.removed'));
              await loadAdminDomains();
              await refreshMeDomains();
            } catch (e) { toast(e.message, true); }
          },
        }, t('domains.remove')),
      )),
    );
  });
  box.replaceChildren(el('div', { class: 'table-wrap' }, el('table', {},
    el('thead', {}, el('tr', {},
      el('th', {}, t('domains.col.domain')), el('th', {}, t('domains.col.status')), el('th', {}, t('domains.col.catchAll')), el('th', {}, t('domains.col.mail')),
      el('th', {}, t('domains.col.lastCheck')), el('th', {}, t('domains.col.issue')), el('th', {}, t('domains.col.actions')),
    )),
    el('tbody', {}, ...rows),
  )));
}

async function loadDomainRequests() {
  const box = document.getElementById('domain-requests-body');
  if (!box) return;
  try {
    const res = await api('/api/admin/domain-requests');
    state.domainRequests = res.requests || [];
    state.runnerOnline = !!res.runner_online;
    updateRunnerBanner();
    if (!state.domainRequests.length) {
      box.replaceChildren(el('div', { class: 'empty' }, t('domains.noRequests')));
      return;
    }
    box.replaceChildren(el('div', { class: 'table-wrap' }, el('table', {},
      el('thead', {}, el('tr', {},
        el('th', {}, t('requests.col.time')), el('th', {}, t('requests.col.domain')), el('th', {}, t('requests.col.action')), el('th', {}, t('requests.col.status')), el('th', {}, t('requests.col.result')),
      )),
      el('tbody', {}, ...state.domainRequests.map((r) => el('tr', {},
        el('td', { class: 'small' }, fmtTime(r.created_at)),
        el('td', {}, el('b', {}, r.domain)),
        el('td', {}, actionLabel(r.action)),
        el('td', {}, requestStatusBadge(r.status)),
        // 执行器输出是多行的，pre-line 保留换行，读起来才像日志而不是一长串
        el('td', { class: 'small mono', style: 'max-width:420px;word-break:break-all;white-space:pre-line' }, taskResultText(r.message)),
      ))),
    )));
  } catch (e) {
    box.replaceChildren(el('div', { class: 'empty' }, e.message));
  }
}

function pollDomains(durationMs = 30000) {
  const started = Date.now();
  const timer = setInterval(async () => {
    if (Date.now() - started > durationMs) { clearInterval(timer); return; }
    await loadAdminDomains();
    if (!state.adminDomains.some((d) => d.pending_request)) clearInterval(timer);
  }, 3000);
}

async function domainAction(id, action) {
  try {
    const res = await api(`/api/admin/domains/${encodeURIComponent(id)}/${action}`, { method: 'POST' });
    toast(apiMessageText(res) || t('domains.queued'));
    await loadAdminDomains();
    pollDomains();
  } catch (e) {
    toast(e.message, true);
  }
}

async function refreshMeDomains() {
  try {
    const me = await api('/api/me');
    applyMe(me);
  } catch { /* ignore */ }
}

// ---------------------------------------------------------------------------
// Admin: users
// ---------------------------------------------------------------------------

function renderAdminUsers() {
  const page = adminPage(t('users.title'));
  const panel = el('div', { class: 'panel' },
    el('div', { class: 'panel-head' },
      el('h2', {}, t('users.heading')),
      el('div', { class: 'row' },
        el('button', { class: 'btn small', onclick: () => loadAdminUsers() }, t('common.refresh')),
        el('button', { class: 'btn primary small', onclick: () => openCreateUser() }, t('users.new')),
      ),
    ),
    el('div', { class: 'panel-body', id: 'admin-users-body' }, el('div', { class: 'empty' }, t('common.loading'))),
  );
  page.append(panel);
  return page;
}

async function loadAdminUsers() {
  const box = document.getElementById('admin-users-body');
  if (!box) return;
  try {
    const res = await api('/api/admin/users');
    state.users = res.users || [];
    renderUsersTable(box);
  } catch (e) {
    box.replaceChildren(el('div', { class: 'empty' }, e.message));
  }
}

function renderUsersTable(box) {
  if (!state.users.length) {
    box.replaceChildren(el('div', { class: 'empty' }, t('users.empty')));
    return;
  }
  const rows = state.users.map((u) => el('tr', {},
    el('td', {}, el('b', {}, u.email), el('div', { class: 'small muted' }, u.name || '—')),
    el('td', {}, u.role === 'admin' ? el('span', { class: 'badge ready' }, t('role.admin')) : el('span', { class: 'badge' }, t('role.user'))),
    el('td', {}, u.totp_enabled
      ? el('span', { class: 'badge ready' }, t('users.totpOn'))
      : u.totp_skipped_at
        ? el('span', { class: 'badge pending' }, t('users.totpSkipped'))
        : el('span', { class: 'badge pending' }, t('users.totpOff'))),
    el('td', {}, t('users.grants', { domains: u.domain_count || 0, addresses: u.address_count || 0 })),
    el('td', {}, u.disabled ? el('span', { class: 'badge bad' }, t('users.disabled')) : el('span', { class: 'badge ready' }, t('users.active'))),
    el('td', {}, fmtTime(u.last_login_at)),
    el('td', {}, el('div', { class: 'actions' },
      el('button', { class: 'btn small', onclick: () => openGrants(u) }, t('users.grant')),
      el('button', { class: 'btn small', onclick: () => resetUser2fa(u) }, t('users.reset2fa')),
      el('button', { class: 'btn small', onclick: () => toggleUser(u) }, u.disabled ? t('users.enable') : t('users.disable')),
      el('button', { class: 'btn small danger', onclick: () => removeUser(u) }, t('common.delete')),
    )),
  ));
  box.replaceChildren(el('div', { class: 'table-wrap' }, el('table', {},
    el('thead', {}, el('tr', {},
      el('th', {}, t('users.col.account')), el('th', {}, t('users.col.role')), el('th', {}, t('users.col.2fa')), el('th', {}, t('users.col.access')),
      el('th', {}, t('users.col.status')), el('th', {}, t('users.col.lastLogin')), el('th', {}, t('users.col.actions')),
    )),
    el('tbody', {}, ...rows),
  )));
}

function modal(title, body, footer) {
  const back = el('div', { class: 'modal-back' },
    el('div', { class: 'modal' },
      el('div', { class: 'modal-head' }, el('h3', {}, title), el('button', { class: 'btn small ghost', onclick: () => back.remove() }, t('common.close'))),
      el('div', { class: 'modal-body' }, body),
      footer ? el('div', { class: 'modal-foot' }, footer) : null,
    ),
  );
  document.body.append(back);
  return back;
}

function openCreateUser() {
  const email = el('input', { class: 'input', type: 'email', placeholder: 'user@example.com' });
  const name = el('input', { class: 'input', placeholder: t('create.name') });
  const role = el('select', { class: 'select' }, el('option', { value: 'user' }, t('create.roleUser')), el('option', { value: 'admin' }, t('role.admin')));
  const password = el('input', { class: 'input', placeholder: t('create.password'), autocomplete: 'new-password' });
  const err = el('div', { class: 'alert', style: 'display:none' });
  const submit = el('button', { class: 'btn primary', type: 'submit' }, t('create.submit'));
  const form = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      err.style.display = 'none';
      submit.disabled = true;
      submit.textContent = t('create.creating');
      try {
        const res = await api('/api/admin/users', {
          method: 'POST',
          body: { email: email.value.trim(), name: name.value.trim(), role: role.value, password: password.value || undefined },
        });
        back.remove();
        modal(t('create.created'), el('div', { class: 'stack' },
          el('div', { class: 'alert ok' }, t('create.account', { email: res.user.email })),
          el('div', { class: 'alert info' }, t('create.initialPw', { password: res.password })),
          el('div', { class: 'row' }, el('button', { class: 'btn small', onclick: () => copyText(t('create.creds', { email: res.user.email, password: res.password })) }, t('create.copyCreds'))),
        ));
        loadAdminUsers();
      } catch (ex) {
        err.textContent = ex.message;
        err.style.display = '';
        submit.disabled = false;
        submit.textContent = t('create.submit');
      }
    },
  },
    el('div', { class: 'form-grid' },
      el('div', { class: 'field' }, el('label', {}, t('field.email')), email),
      el('div', { class: 'field' }, el('label', {}, t('field.name')), name),
      el('div', { class: 'field' }, el('label', {}, t('field.role')), role),
      el('div', { class: 'field' }, el('label', {}, t('field.password')), password),
    ),
    err,
    el('div', { class: 'row', style: 'justify-content:flex-end' }, submit),
  );
  const back = modal(t('create.title'), form);
}

async function openGrants(user) {
  let data;
  try {
    data = await api(`/api/admin/users/${encodeURIComponent(user.id)}/grants`);
  } catch (e) {
    toast(e.message, true);
    return;
  }
  if (!state.adminDomains.length) {
    try { await fetchAdminDomains(); } catch { /* ignore */ }
  }
  const selected = new Set(data.domains || []);
  const checks = state.adminDomains.map((d) => {
    const cb = el('input', { type: 'checkbox' });
    cb.checked = selected.has(d.id);
    cb.dataset.domainId = d.id;
    return { d, cb, node: el('label', {}, cb, t('grants.allAddresses', { name: d.name })) };
  });
  const addressArea = el('textarea', {
    class: 'textarea',
    placeholder: t('grants.placeholder'),
  });
  addressArea.value = (data.addresses || []).map((a) => `${a.pattern_display || a.pattern}@${state.adminDomains.find((d) => d.id === a.domain_id)?.name || ''}`).join('\n');
  const err = el('div', { class: 'alert', style: 'display:none' });
  const save = el('button', { class: 'btn primary', type: 'button' }, t('grants.save'));
  const back = modal(t('grants.title', { email: user.email }), el('div', { class: 'stack' },
    el('div', {},
      el('div', { class: 'small muted', style: 'margin-bottom:6px' }, t('grants.domainLevel')),
      el('div', { class: 'checklist' }, ...checks.map((c) => c.node)),
    ),
    el('div', {},
      el('div', { class: 'small muted', style: 'margin-bottom:6px' }, t('grants.addressLevel')),
      addressArea,
    ),
    err,
  ), save);

  save.addEventListener('click', async () => {
    err.style.display = 'none';
    save.disabled = true;
    save.textContent = t('common.saving');
    try {
      const domains = checks.filter((c) => c.cb.checked).map((c) => c.d.id);
      const addresses = [];
      for (const line of addressArea.value.split('\n').map((s) => s.trim()).filter(Boolean)) {
        const at = line.lastIndexOf('@');
        if (at < 1) throw new Error(t('grants.errAt', { line }));
        const local = line.slice(0, at);
        const domainName = line.slice(at + 1).toLowerCase();
        const d = state.adminDomains.find((x) => x.name === domainName);
        if (!d) throw new Error(t('grants.errDomain', { name: domainName }));
        addresses.push({ domain_id: d.id, pattern: local });
      }
      await api(`/api/admin/users/${encodeURIComponent(user.id)}/grants`, { method: 'PUT', body: { domains, addresses } });
      back.remove();
      toast(t('toast.grantsSaved'));
      loadAdminUsers();
    } catch (ex) {
      err.textContent = ex.message;
      err.style.display = '';
    } finally {
      save.disabled = false;
      save.textContent = t('grants.save');
    }
  });
}

async function resetUser2fa(user) {
  if (!confirm(t('users.reset2faConfirm', { email: user.email }))) return;
  try {
    await api(`/api/admin/users/${encodeURIComponent(user.id)}/reset-2fa`, { method: 'POST' });
    toast(t('toast.reset'));
    loadAdminUsers();
  } catch (e) { toast(e.message, true); }
}

async function toggleUser(user) {
  try {
    await api(`/api/admin/users/${encodeURIComponent(user.id)}`, { method: 'PATCH', body: { disabled: !user.disabled } });
    toast(user.disabled ? t('toast.enabled') : t('toast.disabled'));
    loadAdminUsers();
  } catch (e) { toast(e.message, true); }
}

async function removeUser(user) {
  if (!confirm(t('users.deleteConfirm', { email: user.email }))) return;
  try {
    await api(`/api/admin/users/${encodeURIComponent(user.id)}`, { method: 'DELETE' });
    toast(t('toast.deleted'));
    loadAdminUsers();
  } catch (e) { toast(e.message, true); }
}

// ---------------------------------------------------------------------------
// Admin: audit
// ---------------------------------------------------------------------------

function renderAdminAudit() {
  const page = adminPage(t('audit.title'));
  const panel = el('div', { class: 'panel' },
    el('div', { class: 'panel-head' }, el('h2', {}, t('audit.recent')), el('button', { class: 'btn small', onclick: () => loadAudit() }, t('common.refresh'))),
    el('div', { class: 'panel-body', id: 'audit-body' }, el('div', { class: 'empty' }, t('common.loading'))),
  );
  page.append(panel);
  return page;
}

async function loadAudit() {
  const box = document.getElementById('audit-body');
  if (!box) return;
  try {
    const res = await api('/api/admin/audit?limit=200');
    state.audit = res.events || [];
    if (!state.audit.length) {
      box.replaceChildren(el('div', { class: 'empty' }, t('audit.empty')));
      return;
    }
    box.replaceChildren(el('div', { class: 'table-wrap' }, el('table', {},
      el('thead', {}, el('tr', {},
        el('th', {}, t('audit.col.time')), el('th', {}, t('audit.col.user')), el('th', {}, t('audit.col.action')), el('th', {}, t('audit.col.detail')), el('th', {}, t('audit.col.ip')),
      )),
      el('tbody', {}, ...state.audit.map((e) => el('tr', {},
        el('td', { class: 'small' }, fmtTime(e.created_at)),
        el('td', { class: 'small' }, e.user_email || e.user_id || '—'),
        el('td', {}, el('span', { class: 'badge' }, e.action)),
        el('td', { class: 'small mono', style: 'max-width:420px;word-break:break-all' }, e.detail || '—'),
        el('td', { class: 'small mono' }, e.ip || '—'),
      ))),
    )));
  } catch (e) {
    box.replaceChildren(el('div', { class: 'empty' }, e.message));
  }
}

// ---------------------------------------------------------------------------
// Settings（所有角色；管理员额外有面板设置 / 系统信息）
// ---------------------------------------------------------------------------

// 二级认证面板：普通用户也能在这里随时启用
function twofaPanel() {
  const me = state.me || {};
  const on = !!me.totp_enabled;
  const isAdmin = me.role === 'admin';
  // 未启用时的补充说明：管理员必须开启；普通用户可选（之前跳过过的标注一下）
  const note = on
    ? null
    : (isAdmin ? t('settings.twofaRequired') : t('settings.twofaOptional'));
  return el('div', { class: 'panel', id: 'settings-2fa' },
    el('div', { class: 'panel-head' }, el('h2', {}, t('settings.twofa'))),
    el('div', { class: 'panel-body' },
      el('div', { class: 'row' },
        on
          ? el('span', { class: 'badge ready' }, t('users.totpOn'))
          : el('span', { class: 'badge pending' }, t('users.totpOff')),
        on ? null : el('button', {
          class: 'btn small primary',
          type: 'button',
          onclick: () => render2faSetup(isAdmin),
        }, t('settings.twofaEnable')),
        !on && me.totp_skipped_at ? el('span', { class: 'badge' }, t('users.totpSkipped')) : null,
      ),
      el('div', { class: 'small muted', style: 'margin-top:10px' }, on ? t('settings.twofaOn') : t('settings.twofaOff')),
      note ? el('div', { class: 'small muted', style: 'margin-top:4px' }, note) : null,
    ),
  );
}

// 面板设置：仅管理员（普通用户请求 /api/admin/settings 会被 403）
function panelSettingsForm() {
  const panelName = el('input', { class: 'input', id: 'setting-panel-name' });
  const retention = el('input', { class: 'input', id: 'setting-retention', type: 'number', min: '1', max: '3650' });
  const msg = el('div', { class: 'alert', style: 'display:none' });
  const save = el('button', { class: 'btn primary', type: 'submit' }, t('common.save'));
  const form = el('form', {
    class: 'panel',
    onsubmit: async (e) => {
      e.preventDefault();
      msg.style.display = 'none';
      save.disabled = true;
      save.textContent = t('common.saving');
      try {
        await api('/api/admin/settings', {
          method: 'PUT',
          body: { panel_name: panelName.value.trim(), retention_days: Number(retention.value) },
        });
        msg.className = 'alert ok';
        msg.textContent = t('toast.saved');
        msg.style.display = '';
        await refreshMeDomains();
        document.title = panelTitle(panelName.value.trim());
      } catch (ex) {
        msg.className = 'alert';
        msg.textContent = ex.message;
        msg.style.display = '';
      } finally {
        save.disabled = false;
        save.textContent = t('common.save');
      }
    },
  },
    el('div', { class: 'panel-head' }, el('h2', {}, t('settings.panel'))),
    el('div', { class: 'panel-body' },
      el('div', { class: 'form-grid' },
        el('div', { class: 'field' }, el('label', {}, t('settings.panelName')), panelName),
        el('div', { class: 'field' }, el('label', {}, t('settings.retention')), retention),
      ),
      msg,
      el('div', { class: 'row', style: 'justify-content:flex-end' }, save),
    ),
  );
  return form;
}

function settingsInfoPanel() {
  return el('div', { class: 'panel' },
    el('div', { class: 'panel-head' }, el('h2', {}, t('settings.info'))),
    el('div', { class: 'panel-body', id: 'settings-info' }, el('div', { class: 'empty' }, t('common.loading'))),
  );
}

function renderSettings() {
  const page = adminPage(t('settings.title'));
  // 二级认证最醒目：放最上面（所有角色）
  page.append(twofaPanel());
  // 面板名称 / 保留天数 / 系统信息只有管理员有
  if (state.me?.role === 'admin') {
    page.append(panelSettingsForm());
    page.append(settingsInfoPanel());
  }

  const profileName = el('input', { class: 'input', value: state.me?.name || '' });
  const profileEmail = el('input', { class: 'input', type: 'email', value: state.me?.email || '' });
  const profilePw = el('input', { class: 'input', type: 'password', autocomplete: 'current-password' });
  const profileMsg = el('div', { class: 'alert', style: 'display:none' });
  const profileBtn = el('button', { class: 'btn primary', type: 'submit' }, t('settings.saveProfile'));
  const profileForm = el('form', {
    class: 'panel',
    onsubmit: async (e) => {
      e.preventDefault();
      profileMsg.style.display = 'none';
      profileBtn.disabled = true;
      profileBtn.textContent = t('common.saving');
      try {
        const res = await api('/api/account/profile', {
          method: 'POST',
          body: {
            name: profileName.value.trim(),
            email: profileEmail.value.trim(),
            current_password: profilePw.value,
          },
        });
        state.me = res.user;
        toast(t('toast.profileUpdated'));
        await refreshMeDomains();
        renderApp();
      } catch (ex) {
        profileMsg.className = 'alert';
        profileMsg.textContent = ex.message;
        profileMsg.style.display = '';
        profileBtn.disabled = false;
        profileBtn.textContent = t('settings.saveProfile');
      }
    },
  },
    el('div', { class: 'panel-head' }, el('h2', {}, t('settings.profile'))),
    el('div', { class: 'panel-body' },
      el('div', { class: 'form-grid' },
        el('div', { class: 'field' }, el('label', {}, t('settings.displayName')), profileName),
        el('div', { class: 'field' }, el('label', {}, t('settings.loginEmail')), profileEmail),
        el('div', { class: 'field full' }, el('label', {}, t('settings.currentPwHint')), profilePw),
      ),
      el('div', { class: 'small muted', style: 'margin-bottom:10px' }, t('settings.profileHint')),
      profileMsg,
      el('div', { class: 'row', style: 'justify-content:flex-end' }, profileBtn),
    ),
  );
  page.append(profileForm);

  const currentPw = el('input', { class: 'input', type: 'password', autocomplete: 'current-password' });
  const newPw = el('input', { class: 'input', type: 'password', autocomplete: 'new-password' });
  const confirmPw = el('input', { class: 'input', type: 'password', autocomplete: 'new-password' });
  const pwMsg = el('div', { class: 'alert', style: 'display:none' });
  const pwBtn = el('button', { class: 'btn primary', type: 'submit' }, t('settings.changePw'));
  const pwForm = el('form', {
    class: 'panel',
    onsubmit: async (e) => {
      e.preventDefault();
      pwMsg.style.display = 'none';
      if (newPw.value !== confirmPw.value) {
        pwMsg.className = 'alert';
        pwMsg.textContent = t('settings.pwMismatch');
        pwMsg.style.display = '';
        return;
      }
      pwBtn.disabled = true;
      pwBtn.textContent = t('settings.changing');
      try {
        await api('/api/account/password', {
          method: 'POST',
          body: { current_password: currentPw.value, new_password: newPw.value },
        });
        pwMsg.className = 'alert ok';
        pwMsg.textContent = t('settings.pwChanged');
        pwMsg.style.display = '';
        currentPw.value = '';
        newPw.value = '';
        confirmPw.value = '';
      } catch (ex) {
        pwMsg.className = 'alert';
        pwMsg.textContent = ex.message;
        pwMsg.style.display = '';
      } finally {
        pwBtn.disabled = false;
        pwBtn.textContent = t('settings.changePw');
      }
    },
  },
    el('div', { class: 'panel-head' }, el('h2', {}, t('settings.changePw'))),
    el('div', { class: 'panel-body' },
      el('div', { class: 'form-grid' },
        el('div', { class: 'field' }, el('label', {}, t('settings.currentPw')), currentPw),
        el('div', { class: 'field' }, el('label', {}, t('settings.newPw')), newPw),
        el('div', { class: 'field' }, el('label', {}, t('settings.confirmPw')), confirmPw),
      ),
      pwMsg,
      el('div', { class: 'row', style: 'justify-content:flex-end' }, pwBtn),
    ),
  );
  page.append(pwForm);
  return page;
}

async function loadSettings() {
  const box = document.getElementById('settings-info');
  // 普通用户没有 settings-info，也绝不能去请求管理员接口（403 会显示在页面上）
  if (!box) return;
  if (state.me?.role !== 'admin') return;
  const panelName = document.getElementById('setting-panel-name');
  const retention = document.getElementById('setting-retention');
  try {
    const s = await api('/api/admin/settings');
    if (panelName) panelName.value = panelTitle(s.panel_name);
    if (retention) retention.value = s.retention_days || 90;
    box.replaceChildren(el('div', { class: 'kv' },
      el('b', {}, t('settings.workerName')), el('span', { class: 'mono' }, s.worker_name || '—'),
      el('b', {}, t('settings.cfAccount')), el('span', { class: 'mono' }, s.account_id || t('common.unset')),
      el('b', {}, t('settings.domainMgmt')), el('span', {}, t('settings.localQueue')),
      el('b', {}, t('settings.runner')), el('span', {}, s.runner_online ? el('span', { class: 'badge ready' }, t('common.online')) : el('span', { class: 'badge bad' }, t('common.offline'))),
      el('b', {}, t('settings.lastHeartbeat')), el('span', {}, fmtTime(s.runner_last_seen)),
      el('b', {}, t('settings.inboxUrl')), el('span', { class: 'mono' }, location.origin),
    ));
  } catch (e) {
    box.replaceChildren(el('div', { class: 'empty' }, e.message));
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

// index.html 里的占位文案是中文；先把启动占位换成当前语言，避免英文界面闪一下中文
app.textContent = t('common.loading');
init();
