# GitHub 仓库与同步配置指南

Pebble 将你收藏的每一条内容保存为纯文本 **Markdown + YAML Frontmatter** 文件（以及 `assets/` 下的图片），直接托管在你自己的 **GitHub 仓库**中。本文带你 5 分钟完成从建仓、生成 Token 到桌面端首次同步与多端协作的全流程。

---

## 为什么用 GitHub 仓库做底座？

- **单条一文件，几乎零冲突**：每条收藏对应独立的 `items/YYYY/MM/<id>.md`，多台设备同时新增也不会相互覆盖。
- **免费且自带版本历史**：所有修改、删除、整理都有完整 Git commit 记录，误删随时可回溯。
- **零厂商锁定**：即使某天不用 Pebble，用 Obsidian、VS Code 或任何文本编辑器都能直接阅读和搜索你的全部收藏。
- **公开 / 私有自由选择**：既可以建私有仓库保存个人资料，也可以建公开仓库做成个人知识库。
- **天然打通多端**：桌面端与 [企业微信 Bot](./wecom-bot-setup.md) 共用同一个 GitHub 仓库，手机发链接、电脑直接看。

---

## 第一步：新建 GitHub 数据仓库

1. 登录 GitHub，点击右上角 **`+` → `New repository`**。
2. 填写仓库信息：
   - **Repository name**：例如 `pebble-vault`
   - **Visibility**：推荐选择 **Private**（私有），保护个人收藏与截图隐私；如需公开分享也可选 **Public**。
   - **Initialize this repository with**：**不要勾选** `Add a README file`、`.gitignore` 或 `license`（保持完全空仓库，首次推送最顺畅）。
3. 点击 **Create repository**，记录页面上显示的仓库 HTTPS 地址：

```text
https://github.com/<你的用户名>/pebble-vault.git
```

---

## 第二步：生成 GitHub Personal Access Token

推荐使用权限最小、安全性更高的 **Fine-grained Personal Access Token**：

1. 打开 **GitHub → 右上角头像 → Settings → Developer settings → Personal access tokens → Fine-grained tokens**。
2. 点击 **Generate new token**：
   - **Token name**：填写易于识别的名称，例如 `pebble-desktop`
   - **Expiration**：按需选择（例如 `90 days` 或 `1 year`；到期前续期即可）
   - **Repository access**：选择 **`Only select repositories`**，仅勾选刚才创建的 `pebble-vault`（最小权限原则，即便泄漏也不影响其他仓库）
   - **Permissions → Repository permissions → `Contents`**：下拉选择 **`Read and write`**
3. 拉到页面底部点击 **Generate token**，立即复制生成的 Token（形如 `github_pat_...`），它只会显示这一次。

> **备选方案：Classic Token**
>
> 如果你更习惯旧版 Token，也可在 **Tokens (classic)** 中新建，勾选 **`repo`**（私有仓库）或 **`public_repo`**（仅公开仓库）权限后复制生成的 `ghp_...`。

---

## 第三步：在 Pebble 桌面端完成配置

1. 打开 Pebble 桌面端，按下 **`⌘,`**（macOS）或点击窗口中的 **设置（⚙）** 按钮。
2. 切换到 **Git 仓库** 标签页，逐项对照填写：

| 配置项 | 填写示例 | 说明 |
| --- | --- | --- |
| **本地仓库路径** | `~/PebbleVault` | 默认位于用户主目录下；如果你已有克隆好的仓库，可选择该目录 |
| **远程仓库地址** | `https://github.com/<你的用户名>/pebble-vault.git` | 填写第一步创建的 HTTPS 地址 |
| **分支名** | `main` | 与 GitHub 仓库默认分支保持一致 |
| **GitHub Token** | `github_pat_...` | 粘贴第二步生成的 Token |
| **自动同步间隔** | `60`（秒） | 桌面端会按间隔在后台自动拉取与推送变更；设为较长值可减少网络请求 |

3. 点击 **保存设置**。

> **安全性说明**
>
> Pebble 在执行 `git` 推送/拉取时，仅通过单次命令的临时 `http.extraHeader` 传递 Token，**不会将 Token 明文写入 `.git/config` 或远程仓库 URL 中**。

---

## 第四步：首次推送 & 多设备同步

### 1. 首次推送（本地已有收藏）

如果你已经在本地收集了内容（例如批量导入的 Markdown 收藏）：

1. 在 Pebble 中点击 **立即同步**。
2. Pebble 会自动完成以下动作：
   - 若本地目录尚未初始化 Git 仓库，自动执行 `git init`；
   - 自动提交 `items/` 与 `assets/` 中的新增/修改文件；
   - 推送到你在设置中填写的远端 `main` 分支。
3. 刷新 GitHub 仓库页面，确认能看到 `items/YYYY/MM/*.md`（及 `assets/` 图片）。

### 2. 换新电脑 / 第二台设备同步

1. 在新设备上安装 Pebble。
2. 任选其一方式：
   - **方式 A（推荐）**：直接打开 Pebble → **设置 → Git 仓库**，填入相同的远程仓库地址、分支名和 Token，点击 **立即同步**；
   - **方式 B**：先手动执行 `git clone https://github.com/<你的用户名>/pebble-vault.git ~/PebbleVault`，再在 Pebble 中确认路径与 Token。
3. 同步完成后，点击设置中的 **重建本地索引**，所有收藏会立即出现在列表与搜索中。

### 3. 与企业微信 Bot 共用同一仓库

Pebble 的 [企业微信自建应用 Bot（Cloudflare Workers）](./wecom-bot-setup.md) 也直接向同一个 GitHub 仓库提交新收藏：

- 只需要在 Cloudflare Worker 的环境变量中填写同一个 `GITHUB_REPO`（格式 `owner/repo`）、`GITHUB_BRANCH`（`main`）和具备该仓库 `Contents: Read and write` 权限的 `GITHUB_TOKEN`。
- 手机微信发出去的网址、笔记、截图，会在后台自动提交到 `items/` 与 `assets/`；桌面端下一次自动同步（或手动点「立即同步」）即可拉取到本地并建立检索索引。

---

## 常见问题排查（FAQ）

### Q1：建仓库时不小心勾选了 README，首次同步冲突怎么办？

若远端已有初始 commit（例如 `README.md`），首次拉取/推送可能提示不相关历史。可在本地仓库目录执行一次合并或允许不相关历史：

```bash
cd ~/PebbleVault
git pull origin main --allow-unrelated-histories --no-rebase
git push -u origin main
```

完成后回到 Pebble 正常使用「立即同步」即可。

### Q2：推送提示 `403` / `Authentication failed` / 鉴权失败

请依次检查：
- Token 是否已过期，或是否误复制了多余空格；
- Fine-grained Token 是否勾选了对应的 `pebble-vault` 仓库，且 **Contents** 权限为 **`Read and write`**；
- 远程仓库地址是否为正确的 HTTPS 地址（不要使用 `git@github.com:...` SSH 地址搭配 Token）。

### Q3：国内访问 GitHub 慢或连接超时

如果你本地有代理工具，可为 Git 配置 HTTP 代理（端口按你的实际代理软件修改）：

```bash
git config --global http.proxy http://127.0.0.1:7890
git config --global https.proxy http://127.0.0.1:7890
```

如需取消代理：

```bash
git config --global --unset http.proxy
git config --global --unset https.proxy
```

### Q4：手动往 `~/PebbleVault/items/` 放入 `.md` 文件后界面没显示

Pebble 桌面端使用本地 SQLite FTS5 索引加速检索。手动批量新增或覆盖文件后，前往 **设置 → 重建本地索引**（或重启 Pebble）即可立即扫描并更新全部条目。
