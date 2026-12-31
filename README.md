# Pebble

![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)
![Tauri](https://img.shields.io/badge/Desktop-Tauri%20%2B%20Rust-orange.svg)
![Cloudflare Workers](https://img.shields.io/badge/Bot-Cloudflare%20Workers-f38020.svg)
![Storage: GitHub Markdown](https://img.shields.io/badge/Storage-GitHub%20Markdown-24292e.svg)

> 把随手丢进来的网址、工具、截图和灵感，变成可搜索、属于你自己的 GitHub 知识库。

**Pebble** 是一个开源的个人 AI 收藏与书签管理工具。所有收藏均以纯文本 **Markdown + YAML Frontmatter** 存储在你自己的 **GitHub 仓库**中，零厂商锁定，支持本地桌面端离线极速检索，也支持通过 **企业微信自建应用（微信插件）** 在手机端零服务器秒级收集。

---

## 核心特性

- **数据完全归你**：每条收藏就是一个 `.md` 文件，图片存放在 `assets/` 目录，使用 GitHub 仓库做免费、带版本历史的跨端同步。
- **桌面端极速收藏与检索**：基于 Tauri + Rust + SQLite FTS5，毫秒级模糊检索与标签筛选，支持自定义 OpenAI 兼容模型自动整理标题、摘要、使用场景与标签。
- **手机端零服务器微信收藏**：基于 **Cloudflare Workers** 部署企业微信回调 Bot，无需购买公网固定 IP VPS，无需配置可信 IP 白名单。
  - 利用企业微信 **被动回复 XML**（`< 1s` 返回确认）绕开 5 秒超时限制。
  - 耗时操作（抓取正文 / 下载图片 / AI 解析 / 提交 GitHub）全部放在 `ctx.waitUntil()` 异步执行。
- **纯 Web Crypto API**：WeCom 加解密（AES-256-CBC + 32 字节 PKCS#7 + SHA-1）完全基于标准 `crypto.subtle` 实现，零 Node 依赖。
- **AI 失败不丢数据**：即使上游模型超时或报错，原始链接、备注或图片也会以兜底结构安全提交到 GitHub。

---

## 整体架构

```mermaid
flowchart LR
    subgraph Mobile["手机端（微信 / 企业微信）"]
        W["企业微信自建应用<br/>(微信插件)"]
    end

    subgraph Edge["Cloudflare Workers (apps/wecom-bot)"]
        CB["GET/POST /wecom/callback"]
        BG["ctx.waitUntil()<br/>抓取 + AI 解析 + 提交"]
    end

    subgraph AI["OpenAI 兼容接口"]
        LLM["Chat / Vision 模型"]
    end

    subgraph Vault["GitHub 私有仓库"]
        MD["items/YYYY/MM/&lt;id&gt;.md"]
        IMG["assets/YYYY/MM/&lt;id&gt;.&lt;ext&gt;"]
    end

    subgraph Desktop["桌面端 (apps/desktop)"]
        APP["Tauri + Rust + SQLite"]
    end

    W -- "加密 XML" --> CB
    CB -- "被动 XML 确认 (&lt;1s)" --> W
    CB --> BG
    BG --> LLM
    BG -- "GitHub Contents API" --> MD
    BG -- "GitHub Contents API" --> IMG
    Vault -- "Git Pull / Sync" --> APP
```

---

## 数据格式

桌面端与 WeCom Bot 共享同一套 Markdown + YAML Frontmatter 协议：

- 条目路径：`items/YYYY/MM/<id>.md`（UTC 时间，`<id>` 为 `YYYYMMDDHHmmss-<6位小写hex>`）
- 图片路径：`assets/YYYY/MM/<id>.<ext>`

```markdown
---
id: "20261231150000-a1b2c3"
type: "website"
title: "Lucide Icons"
url: "https://lucide.dev"
summary: "免费开源的简洁 SVG 图标库，支持 React/Vue/Svelte 等前端框架。"
use_cases:
  - "前端 UI 界面开发找图标"
tags:
  - "图标"
  - "前端"
image: "assets/2026/12/20261231150000-a1b2c3.png"
source: "wecom"
status: "ready"
created_at: "2026-12-31T15:00:00Z"
updated_at: "2026-12-31T15:00:05Z"
---

## Note
用户随手记的备注

## Content
抓取的正文摘要或图片视觉描述
```

---

## 快速开始

### 1. 桌面端 (`apps/desktop`)

> 桌面端基于 Tauri + Rust 构建，详见 `apps/desktop` 目录。

```bash
cd apps/desktop
pnpm install
pnpm dlx @tauri-apps/cli dev
```

### 2. 企业微信 Bot (`apps/wecom-bot`)

```bash
cd apps/wecom-bot
pnpm install
cp .dev.vars.example .dev.vars
# 填写企业微信、GitHub、AI 相关环境变量

# 运行测试与类型检查
pnpm exec tsc --noEmit
pnpm test

# 部署到 Cloudflare Workers
pnpm wrangler secret put WECOM_CORP_ID
pnpm wrangler secret put WECOM_TOKEN
pnpm wrangler secret put WECOM_ENCODING_AES_KEY
pnpm wrangler secret put GITHUB_TOKEN
pnpm wrangler secret put GITHUB_REPO
pnpm wrangler secret put AI_API_KEY
pnpm run deploy
```

完整的企业微信建应用、绑定微信插件、GitHub PAT 与 Cloudflare 部署教程，请阅读 [docs/wecom-bot-setup.md](./docs/wecom-bot-setup.md)。

---

## 文档导航

- [GitHub 仓库与同步配置指南](./docs/git-vault-setup.md)（桌面端建仓、Token 生成、多端同步与 FAQ）
- [企业微信 Bot 部署指南](./docs/wecom-bot-setup.md)
- [系统架构与存储设计](./docs/architecture.md)

---

## Roadmap

- [x] 共享 Markdown + YAML Frontmatter 规范
- [x] 企业微信 Cloudflare Workers 零服务器 Bot（支持文字/链接/图片 + Vision AI）
- [x] Tauri 桌面端本地收藏、索引与检索
- [ ] 浏览器扩展（Chrome / Edge 一键收藏当前页）
- [ ] 语义向量检索与混合排序增强
- [ ] 定期整理与失效链接巡检

## License

[MIT](./LICENSE)
