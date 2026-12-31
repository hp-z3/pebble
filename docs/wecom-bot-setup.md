# 企业微信自建应用 Bot 部署指南（Cloudflare Workers）

本教程带你从零部署 Pebble 的企业微信收藏 Bot：无需购买服务器、无需固定公网 IP、无需备案域名。

---

## 步骤 1：准备 GitHub 私有收藏仓库与 Token

1. 在 GitHub 创建一个私有仓库，例如 `your-username/pebble-vault`（初始化一个空 `README.md` 即可，确保默认分支为 `main`）。
2. 前往 **GitHub Settings → Developer settings → Personal access tokens → Fine-grained tokens**，点击 **Generate new token**：
   - **Repository access**：仅选择刚创建的 `pebble-vault` 仓库。
   - **Permissions → Repository permissions → Contents**：选择 **Read and write**。
3. 复制生成的 Token（形如 `github_pat_...` 或 `ghp_...`），稍后配置为 `GITHUB_TOKEN`。

---

## 步骤 2：部署 Cloudflare Worker

1. 确保本地已安装 Node.js 20+ 与 `pnpm`。
2. 进入 Bot 目录并安装依赖：

```bash
cd apps/wecom-bot
pnpm install
```

3. 登录 Cloudflare（免费账号即可）：

```bash
pnpm wrangler login
```

4. 先配置 GitHub 与 AI 的 Secret（企业微信回调的 3 个 Secret 下一步拿到后填入）：

```bash
pnpm wrangler secret put GITHUB_TOKEN      # 上一步生成的 GitHub Token
pnpm wrangler secret put GITHUB_REPO       # 例如: your-username/pebble-vault
pnpm wrangler secret put AI_API_KEY        # 你的 OpenAI 兼容 API Key
```

> 如需使用非 OpenAI 官方地址或自定义模型，可编辑 `apps/wecom-bot/wrangler.toml` 中的 `[vars]`：
> - `AI_API_BASE_URL`（如 `https://api.deepseek.com/v1`、`https://dashscope.aliyuncs.com/compatible-mode/v1`）
> - `AI_CHAT_MODEL`（文本解析模型）
> - `AI_VISION_MODEL`（图片识别模型）
> - `JINA_READER_ENABLED`（设为 `"true"` 可在网页抓取内容过少时启用 Jina Reader 兜底）

5. 部署 Worker：

```bash
pnpm run deploy
```

部署成功后，终端会输出类似地址：

```text
https://pebble-wecom-bot.<your-subdomain>.workers.dev
```

访问 `https://<你的Worker地址>/health`，看到 `{"ok":true,"service":"pebble-wecom-bot"}` 即表示服务已上线。

---

## 步骤 3：创建企业微信自建应用

1. 打开 [企业微信管理后台](https://work.weixin.qq.com/)（个人用户可直接免费注册一个企业）。
2. 在 **我的企业 → 企业信息** 中复制 **企业 ID**（即 `WECOM_CORP_ID`）。
3. 进入 **应用管理 → 自建 → 创建应用**：
   - 名称填写 `Pebble`，上传任意图标，可见范围选择你自己。
4. 创建完成后，进入应用详情页，找到 **接收消息 → 设置 API 接收**：
   - **URL**：填写 `https://<你的Worker地址>/wecom/callback`
   - **Token**：点击「随机获取」并记录（即 `WECOM_TOKEN`）
   - **EncodingAESKey**：点击「随机获取」并记录（43 位字符串，即 `WECOM_ENCODING_AES_KEY`）
5. 先**不要**点保存，回到终端把这 3 个 Secret 写入 Worker：

```bash
pnpm wrangler secret put WECOM_CORP_ID
pnpm wrangler secret put WECOM_TOKEN
pnpm wrangler secret put WECOM_ENCODING_AES_KEY
```

6. 回到企业微信后台点击「保存」。企业微信会向 `/wecom/callback` 发送 GET 验签请求，Worker 解密返回 `echostr` 后即可通过验证。

---

## 步骤 4：开启微信插件（在手机微信里直接使用）

1. 在企业微信管理后台进入 **我的企业 → 微信插件**。
2. 用你的个人微信扫描页面上的二维码关注。
3. 打开微信 → **通讯录 → 我的企业**，找到 **Pebble** 应用并置顶聊天。
4. 现在你可以直接向它发送：
   - **网址 / 带备注的网址**：`https://lucide.dev 好用的图标库`
   - **纯文字灵感 / 软件推荐**：`Raycast - Mac 效率启动器`
   - **分享的公众号/网页卡片**（`link` 消息）
   - **截图或照片**（`image` 消息，自动调用 Vision 模型识别并保存原图到 `assets/`）

---

## 常见问题排查

- **保存 API 接收时提示「URL 验证失败」**
  - 检查 Worker 的 `WECOM_CORP_ID`、`WECOM_TOKEN`、`WECOM_ENCODING_AES_KEY` 是否与后台完全一致（无多余空格）。
  - 可用 `pnpm wrangler tail` 实时查看 Worker 请求日志。
- **收到「已收进 Pebble」，但 GitHub 仓库没有新文件**
  - 使用 `pnpm wrangler tail` 查看后台异步任务报错。
  - 确认 `GITHUB_REPO` 格式为 `owner/repo`（不含 `https://github.com/`），且 `GITHUB_TOKEN` 拥有该仓库 `Contents: Read and write` 权限，分支名与 `GITHUB_BRANCH` 一致。
- **AI 接口超时或额度用完会不会丢消息？**
  - 不会。AI 解析失败时，Worker 会自动降级生成包含原始链接/备注/图片路径的 Markdown 文件并正常提交到 GitHub。
