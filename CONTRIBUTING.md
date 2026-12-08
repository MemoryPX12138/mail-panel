# 参与贡献

欢迎 Issue / PR。改动前请先读 [`docs/开发文档.md`](docs/开发文档.md)。

## 本地开发

```bash
npm install
npm run db:local          # 建本地 D1 表
npm run seed:demo         # 写入演示域名与邮件（只写本地库）
npm run dev               # http://127.0.0.1:8787
```

- 前端是**纯原生** HTML/CSS/ES module，无框架、无构建步骤，改完刷新即可。
- 生产 CSP 不允许外部字体/脚本，新增资源请自带并确认不违反 `public/index.html` 里的 CSP。
- 提交前跑 `npm run check`（语法检查）和 `npm run build`（打包自检）。

## 代码约定

- 后端错误统一 `throw new AppError(中文兜底文案, status, 稳定 code)`；前端按 `code` 取多语言文案。
- 所有写接口必须走 CSRF + Origin 校验。
- 不要在代码、注释、示例、测试数据里写真实域名、真实邮箱、真实 IP、真实账号。
- 演示数据请使用 `example.com` / `example.net` / `test.local` 与文档保留地址段（`192.0.2.0/24`、`198.51.100.0/24`、`203.0.113.0/24`）。

## 提交信息

使用 Conventional Commits 风格，例如 `feat: 支持按地址规则授权`、`fix: 修复 2FA 恢复码重复使用`。
