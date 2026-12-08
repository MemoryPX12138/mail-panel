# 安全策略

这个项目保管的是「验证码」——它在很多场景下等同于账号的第二把钥匙。请认真对待下面的约定。

## 报告漏洞

- 请**不要**在公开 Issue 里贴出可复现的攻击细节、真实域名、Cookie、Token。
- 私下联系维护者（GitHub 个人主页邮箱 / Security Advisories 的 “Report a vulnerability”），附上复现步骤和影响范围。
- 我们会在确认后尽快修复，并在 Release Notes 中致谢（如果你愿意）。

## 部署者必须遵守的三条红线

1. **不要提交密钥。** `cf_token.txt`、`.dev.vars`、`wrangler.toml` 里的真实 `database_id` / `CF_ACCOUNT_ID` 都不该出现在公开仓库。本仓库的 `.gitignore` 已经覆盖，但仍请自查 `git status`。
2. **管理员必须启用 TOTP。** 这是代码里的强制逻辑，不要为了省事改掉。
3. **怀疑泄露立即轮换。** Cloudflare Dashboard 删除旧 Token → 新建 Token → 更新本地 `cf_token.txt`；同时重置面板管理员密码与会话。

## 已知边界

- 邮件正文存放在 Cloudflare D1（平台侧静态加密），不是「只存在本地」。
- 面板只做「收信 + 查看」，不做发信，也不提供 IMAP/POP3。
- `.xyz` 等域名可能被部分服务风控，这与本项目的安全性无关。
