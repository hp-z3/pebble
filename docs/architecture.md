# Pebble 架构设计

本文档说明 Pebble 的数据存储协议、检索设计与跨端同步流程。

## 1. 设计目标

- **Local-First & Git-Backed**：所有收藏数据均为可读、可编辑的纯文本 Markdown 文件，托管在用户私有的 GitHub 仓库中。
- **零中心化后端**：不依赖任何第三方 SaaS 服务器，桌面端直接与本地仓库 / GitHub 通信，手机端通过 Cloudflare Workers（免费额度即可覆盖日常使用）直连 GitHub REST API。
- **Schema 强一致**：Rust 桌面端（`serde_yaml`）与 TypeScript Worker 共用完全一致的 YAML Frontmatter 字段与文件命名规则。

## 2. 目录与文件命名

Vault 仓库目录结构：

```text
pebble-vault/
├── items/
│   └── 2026/
│       └── 12/
│           ├── 20261231150000-a1b2c3.md
│           └── 20261231150512-9f0e1d.md
└── assets/
    └── 2026/
        └── 12/
            └── 20261231150000-a1b2c3.png
```

- **ID 规则**：UTC 时间戳 + 6 位随机小写十六进制，格式 `YYYYMMDDHHmmss-<6 hex>`。
  - 天然按时间有序，无需中心化发号器。
  - 即使多端离线同时创建，也几乎不可能发生文件名冲突。
- **图片资源**：统一按 `assets/YYYY/MM/<id>.<ext>` 存放，Markdown Frontmatter 中通过相对路径 `image: "assets/YYYY/MM/<id>.<ext>"` 引用。

## 3. Markdown + YAML Frontmatter 协议

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 是 | 唯一 ID（`YYYYMMDDHHmmss-<6 hex>`） |
| `type` | enum | 是 | `website` / `article` / `image` / `software` / `snippet` |
| `title` | string | 是 | 简洁标题 |
| `url` | string | 否 | 原始网页链接 |
| `summary` | string | 是 | AI 生成或兜底摘要 |
| `use_cases` | string[] | 是 | 适用场景列表 |
| `tags` | string[] | 是 | 标签列表 |
| `image` | string | 否 | 关联图片相对路径 |
| `source` | string | 是 | 来源（如 `wecom`、`desktop`） |
| `status` | string | 是 | `pending` / `enriching` / `ready` / `error` |
| `created_at` | string | 是 | ISO-8601 UTC（无毫秒） |
| `updated_at` | string | 是 | ISO-8601 UTC（无毫秒） |

所有 YAML 字符串字段均采用双引号转义（`\\`、`\"`、`\r`、`\n`、`\t`），确保含冒号、引号、换行的中文或 URL 内容都能被 Rust `serde_yaml` 严格解析。

正文固定包含两个二级标题：

- `## Note`：用户随手输入的原始备注。
- `## Content`：抓取到的网页正文摘录或 Vision AI 生成的图片描述。

## 4. 企业微信 Bot（路线 B：零服务器 Cloudflare Workers）

### 为什么不直接用主动推送？

企业微信自建应用的主动发消息接口要求配置**企业可信 IP 白名单**，这对没有固定公网 IP 的个人用户不友好；同时回调接口要求 **5 秒内返回 200**。

### 解决方案

1. **GET `/wecom/callback`**：校验 `msg_signature`、`timestamp`、`nonce`、`echostr`，用 `EncodingAESKey` 解密后原样返回明文 `echostr`。
2. **POST `/wecom/callback`**：
   - 验签并解密消息 XML（支持 `text`、`link`、`image`）。
   - **立即（<1s）**构造加密的**被动回复 XML**（`✅ 已收进 Pebble，后台正在 AI 解析并同步到 GitHub...`），直接返回 `200 OK`。
   - 将真正耗时的任务放进 `ctx.waitUntil(...)` 后台执行：
     1. 网页抓取（支持可选 `JINA_READER_ENABLED` 兜底）或图片下载；
     2. 调用 OpenAI 兼容 Chat / Vision 接口生成结构化元数据（失败则优雅降级，不丢数据）；
     3. 通过 GitHub REST Contents API（`PUT /repos/{owner}/{repo}/contents/{path}`）依次提交图片（如有）与 `.md` 文件。

### 纯 Web Crypto 加密实现要点

企业微信使用的 AES-256-CBC 帧格式为：

```text
random(16 bytes) + msg_len(4 bytes, BE uint32) + msg(UTF-8) + receiveid(CorpId UTF-8)
```

并使用 **32 字节块大小的 PKCS#7 填充**。由于 Web Crypto `crypto.subtle` 的 `AES-CBC` 默认按 16 字节块执行 PKCS#7 填充：

- **加密时**：先对帧执行 32 字节 PKCS#7 填充，再调用 `crypto.subtle.encrypt`，最后丢弃末尾多出的 16 字节加密填充块。
- **解密时**：取密文最后 16 字节作为 IV，对 16 字节的 `0x10` 伪块做一次 CBC 加密得到合成填充块并拼接到密文末尾，使 `crypto.subtle.decrypt` 顺利通过 16 字节填充校验，随后再执行 32 字节 PKCS#7 去填充与 `CorpId` 校验。

## 5. 桌面端混合检索设计

桌面端在本地维护 SQLite 索引（从 Vault 目录的 `.md` 文件增量构建与重建）：

- **结构化过滤**：按 `type`、`tags`、`source`、`status`、`created_at` 快速筛选。
- **全文检索（FTS5）**：覆盖 `title`、`summary`、`use_cases`、`tags`、`note`、`content`，配合中文分词/子串匹配实现毫秒级响应。
- **扩展预留**：后续可在同一索引层叠加本地/远程 Embedding 向量，实现关键词 + 语义的混合召回与重排。

## 6. 同步流程

1. 手机端通过企业微信发消息 -> Worker 异步 commit 新文件到 GitHub `main` 分支。
2. 桌面端启动或点击同步 -> 执行 Git 拉取（或通过 API 增量拉取新 commit），检测新增/变更的 `.md` 文件并更新本地 SQLite 索引。
3. 桌面端新增或编辑收藏 -> 写回 `.md` 文件 -> Git commit & push 回仓库。
