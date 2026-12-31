import type { AppConfig, PebbleItem, SyncStatus } from "../types/pebble";

function svgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// Crisp architectural dark product mockup artwork for Linear cover
const linearCover = svgDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 480">
  <defs>
    <linearGradient id="lbg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#090a0f"/>
      <stop offset="50%" stop-color="#111322"/>
      <stop offset="100%" stop-color="#191a30"/>
    </linearGradient>
    <radialGradient id="lglow" cx="68%" cy="18%" r="60%">
      <stop offset="0%" stop-color="#6e7bf2" stop-opacity="0.34"/>
      <stop offset="55%" stop-color="#4f46e5" stop-opacity="0.08"/>
      <stop offset="100%" stop-color="#090a0f" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="lrim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="rgba(255,255,255,0.22)"/>
      <stop offset="100%" stop-color="rgba(255,255,255,0.04)"/>
    </linearGradient>
  </defs>
  <rect width="800" height="480" fill="url(#lbg)"/>
  <rect width="800" height="480" fill="url(#lglow)"/>
  <g transform="translate(88 76)">
    <rect width="624" height="340" rx="22" fill="rgba(16,18,27,0.82)" stroke="url(#lrim)" stroke-width="1.2"/>
    <rect x="0" y="0" width="168" height="340" rx="22" fill="rgba(255,255,255,0.025)"/>
    <line x1="168" y1="0" x2="168" y2="340" stroke="rgba(255,255,255,0.07)"/>
    <circle cx="28" cy="28" r="5" fill="rgba(255,255,255,0.18)"/>
    <circle cx="46" cy="28" r="5" fill="rgba(255,255,255,0.12)"/>
    <circle cx="64" cy="28" r="5" fill="rgba(255,255,255,0.12)"/>
    <rect x="24" y="64" width="120" height="28" rx="8" fill="rgba(110,123,242,0.18)" stroke="rgba(110,123,242,0.32)"/>
    <rect x="38" y="75" width="66" height="6" rx="3" fill="#c7d2fe"/>
    <rect x="30" y="116" width="84" height="6" rx="3" fill="rgba(255,255,255,0.22)"/>
    <rect x="30" y="144" width="102" height="6" rx="3" fill="rgba(255,255,255,0.14)"/>
    <rect x="30" y="172" width="76" height="6" rx="3" fill="rgba(255,255,255,0.14)"/>
    <rect x="30" y="200" width="90" height="6" rx="3" fill="rgba(255,255,255,0.1)"/>
    <rect x="200" y="34" width="160" height="10" rx="5" fill="rgba(255,255,255,0.86)"/>
    <rect x="200" y="56" width="240" height="6" rx="3" fill="rgba(255,255,255,0.28)"/>
    <g transform="translate(200 92)">
      <rect width="392" height="58" rx="12" fill="rgba(255,255,255,0.035)" stroke="rgba(255,255,255,0.07)"/>
      <circle cx="24" cy="29" r="7" fill="none" stroke="#818cf8" stroke-width="2"/>
      <rect x="44" y="20" width="174" height="7" rx="3.5" fill="rgba(255,255,255,0.78)"/>
      <rect x="44" y="34" width="110" height="5" rx="2.5" fill="rgba(255,255,255,0.26)"/>
      <rect x="318" y="19" width="54" height="20" rx="10" fill="rgba(129,140,248,0.16)"/>
    </g>
    <g transform="translate(200 162)">
      <rect width="392" height="58" rx="12" fill="rgba(255,255,255,0.025)" stroke="rgba(255,255,255,0.055)"/>
      <circle cx="24" cy="29" r="7" fill="#34d399" fill-opacity="0.2" stroke="#34d399" stroke-width="2"/>
      <rect x="44" y="20" width="212" height="7" rx="3.5" fill="rgba(255,255,255,0.68)"/>
      <rect x="44" y="34" width="142" height="5" rx="2.5" fill="rgba(255,255,255,0.22)"/>
      <rect x="328" y="19" width="44" height="20" rx="10" fill="rgba(52,211,153,0.14)"/>
    </g>
    <g transform="translate(200 232)">
      <rect width="392" height="58" rx="12" fill="rgba(255,255,255,0.02)" stroke="rgba(255,255,255,0.045)"/>
      <circle cx="24" cy="29" r="7" fill="none" stroke="rgba(255,255,255,0.3)" stroke-width="2"/>
      <rect x="44" y="20" width="150" height="7" rx="3.5" fill="rgba(255,255,255,0.52)"/>
      <rect x="44" y="34" width="186" height="5" rx="2.5" fill="rgba(255,255,255,0.18)"/>
    </g>
  </g>
</svg>
`);

// Warm minimalist editorial art-gallery UI screenshot for Image item
const galleryScreenshot = svgDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 620">
  <defs>
    <linearGradient id="paper" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f7f1e8"/>
      <stop offset="52%" stop-color="#f2e6dc"/>
      <stop offset="100%" stop-color="#e9dfd9"/>
    </linearGradient>
    <radialGradient id="sun" cx="76%" cy="22%" r="48%">
      <stop offset="0%" stop-color="#f4b68c" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#f4b68c" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="arch" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#2c3e50"/>
      <stop offset="100%" stop-color="#4a6073"/>
    </linearGradient>
  </defs>
  <rect width="720" height="620" fill="url(#paper)"/>
  <rect width="720" height="620" fill="url(#sun)"/>
  <rect x="64" y="54" width="592" height="512" rx="28" fill="#ffffff" fill-opacity="0.92" stroke="rgba(24,24,27,0.06)"/>
  <circle cx="98" cy="86" r="5.5" fill="#e5d5c5"/>
  <circle cx="116" cy="86" r="5.5" fill="#d9c6b4"/>
  <circle cx="134" cy="86" r="5.5" fill="#cbb7a4"/>
  <rect x="96" y="122" width="248" height="310" rx="20" fill="url(#arch)"/>
  <circle cx="220" cy="238" r="52" fill="#f2d6bc" fill-opacity="0.9"/>
  <path d="M96 368 Q170 302 252 356 T344 338 L344 432 L96 432 Z" fill="#1d2b38" fill-opacity="0.65"/>
  <rect x="372" y="122" width="252" height="132" rx="18" fill="#f7f4ef"/>
  <rect x="396" y="150" width="96" height="10" rx="5" fill="#1f1e1c" fill-opacity="0.82"/>
  <rect x="396" y="176" width="188" height="7" rx="3.5" fill="#8b857e" fill-opacity="0.5"/>
  <rect x="396" y="194" width="154" height="7" rx="3.5" fill="#8b857e" fill-opacity="0.35"/>
  <rect x="396" y="218" width="64" height="16" rx="8" fill="#e8ddd0"/>
  <rect x="372" y="274" width="118" height="158" rx="18" fill="#f0eae2"/>
  <circle cx="431" cy="336" r="28" fill="#c97b5d" fill-opacity="0.8"/>
  <rect x="401" y="388" width="60" height="7" rx="3.5" fill="#4f4944" fill-opacity="0.5"/>
  <rect x="506" y="274" width="118" height="158" rx="18" fill="#e9efe9"/>
  <circle cx="565" cy="336" r="28" fill="#5c8a72" fill-opacity="0.78"/>
  <rect x="535" y="388" width="60" height="7" rx="3.5" fill="#3a4a41" fill-opacity="0.5"/>
  <rect x="96" y="460" width="528" height="74" rx="16" fill="#faf8f5" stroke="rgba(24,24,27,0.05)"/>
  <circle cx="136" cy="497" r="14" fill="#18181b"/>
  <circle cx="174" cy="497" r="14" fill="#c97b5d"/>
  <circle cx="212" cy="497" r="14" fill="#5c8a72"/>
  <circle cx="250" cy="497" r="14" fill="#3a5266"/>
  <circle cx="288" cy="497" r="14" fill="#e8ddd0"/>
  <rect x="456" y="491" width="136" height="12" rx="6" fill="#18181b" fill-opacity="0.1"/>
</svg>
`);

const now = Date.now();
const minsAgo = (m: number) => new Date(now - m * 60_000).toISOString();

export const INITIAL_MOCK_CONFIG: AppConfig = {
  vaultPath: "~/PebbleVault",
  gitRemoteUrl: "https://github.com/you/pebble-vault.git",
  gitBranch: "main",
  gitToken: "",
  autoSyncMinutes: 5,
  chatApiBaseUrl: "https://api.openai.com/v1",
  chatApiKey: "",
  chatModel: "gpt-4o-mini",
  visionModel: "gpt-4o-mini",
  embeddingEnabled: false,
  embeddingApiBaseUrl: "https://api.openai.com/v1",
  embeddingApiKey: "",
  embeddingModel: "text-embedding-3-small",
  shortcut: "CommandOrControl+Shift+S",
  theme: "system",
  accent: "amber",
  cardDensity: "comfortable",
};

export const INITIAL_MOCK_SYNC_STATUS: SyncStatus = {
  configured: true,
  repoPath: "~/PebbleVault",
  remoteUrl: "https://github.com/you/pebble-vault.git",
  pendingChanges: 0,
  lastSyncedAt: minsAgo(3),
  lastError: null,
  isSyncing: false,
};

export const INITIAL_MOCK_ITEMS: PebbleItem[] = [
  {
    id: "20261231141022-a81f3c",
    itemType: "website",
    title: "Linear — 现代软件设计与协作的方法论参考",
    url: "https://linear.app/method",
    summary:
      "展示高密度但克制的界面层级、微妙边框与键盘优先交互节奏，是打造桌面效率工具的经典参照。",
    useCases: [
      "设计桌面端工具类产品的侧边栏、命令面板与快捷键体验",
      "制定低噪声、高对比度的暗色与浅色视觉规范",
    ],
    tags: ["设计灵感", "UI规范", "效率工具", "Linear"],
    image: null,
    imageDataUrl: linearCover,
    source: "desktop",
    status: "ready",
    note: "非常喜欢它的边框透明度、圆角比例和顶部微光边缘。",
    content:
      "The Linear Method outlines principles for building software with speed, craft, and purpose: momentum over bureaucracy, keyboard-first ergonomics, and crisp visual hierarchy.",
    createdAt: minsAgo(18),
    updatedAt: minsAgo(17),
  },
  {
    id: "20261231113510-f29d04",
    itemType: "article",
    title: "Local-First Software: You Own Your Data, in spite of the Cloud",
    url: "https://www.inkandswitch.com/local-first/",
    summary:
      "Ink & Switch 经典长文，系统阐述本地优先软件的七大原则：离线可用、即时响应、跨设备同步与数据长期拥有权。",
    useCases: [
      "规划个人知识库存储架构（Markdown + Git）",
      "撰写方案解释为何将索引置于本地 SQLite 而非仓库",
    ],
    tags: ["架构设计", "Local-First", "长文精选"],
    image: null,
    imageDataUrl: null,
    source: "wecom",
    status: "ready",
    note: "微信收藏的深度长文，第 4 节关于可移植性的思考值得反复读。",
    content:
      "In this essay we propose seven ideals for local-first software: no spinners, your work is not trapped on one device, the network is optional, seamless collaboration, the long now, security and privacy by default, and you retain ultimate ownership and control.",
    createdAt: minsAgo(140),
    updatedAt: minsAgo(135),
  },
  {
    id: "20261230204208-7c1b9e",
    itemType: "image",
    title: "暖调纸面与鼠尾草绿配色灵感板",
    url: null,
    summary:
      "融合暖石底色、深海蓝与陶土橙的画廊风界面截图，大留白与克制圆角让信息卡片极具呼吸感。",
    useCases: [
      "浅色主题调色与卡片投影层级参考",
      "设计个人产品主页或知识库画廊视觉风格",
    ],
    tags: ["配色方案", "设计灵感", "画廊风"],
    image: "assets/2026/12/20261230204208-7c1b9e.png",
    imageDataUrl: galleryScreenshot,
    source: "wecom",
    status: "ready",
    note: "企业微信直接发图归档，浅色模式照着这个气质调出来的。",
    content:
      "Warm alabaster editorial palette combining terracotta, sage green, slate blue, and obsidian typography.",
    createdAt: minsAgo(820),
    updatedAt: minsAgo(815),
  },
  {
    id: "20261229182044-9b44e0",
    itemType: "snippet",
    title: "Git 无冲突变基同步与待提交计数",
    url: null,
    summary:
      "多端共用 Markdown Git 仓库时，用 autostash 变基保持提交历史干净且不丢失本地草稿。",
    useCases: [
      "桌面端与企业微信机器人并发写入同一个仓库",
      "写自动化同步脚本或排查仓库状态",
    ],
    tags: ["Git", "命令行", "效率工具"],
    image: null,
    imageDataUrl: null,
    source: "desktop",
    status: "ready",
    note: "Pebble 同步引擎直接用了这组参数。",
    content: `git pull --rebase --autostash origin main\n\n# 统计当前待同步变动\ngit status --porcelain | wc -l`,
    createdAt: minsAgo(1520),
    updatedAt: minsAgo(1515),
  },
  {
    id: "20261230150851-3e5a12",
    itemType: "software",
    title: "Raycast — 可编程的 macOS 极速启动器",
    url: "https://www.raycast.com",
    summary:
      "极具工艺感的效率启动器，支持全局快捷键浮窗、剪贴板历史、窗口管理与自定义扩展命令。",
    useCases: [
      "新 Mac 装机必备软件清单",
      "参考菜单栏 Quick Capture 悬浮窗的呼出与秒关手感",
    ],
    tags: ["macOS", "效率工具", "装机必备"],
    image: null,
    imageDataUrl: null,
    source: "desktop",
    status: "ready",
    note: "Quicklink 和 Esc 秒关的反馈非常干脆。",
    content:
      "Raycast is a blazingly fast, totally extendable launcher for macOS.",
    createdAt: minsAgo(2260),
    updatedAt: minsAgo(2250),
  },
  {
    id: "20261228101500-51d2a7",
    itemType: "website",
    title: "Tailwind CSS v4 — CSS-first 样式引擎",
    url: "https://tailwindcss.com/blog/tailwindcss-v4",
    summary:
      "全新的 Oxide 引擎与原生 CSS 变量 @theme 配置，搭配 Vite 实现毫秒级热更新与清爽的多主题切换。",
    useCases: [
      "搭建 React + Vite + Tauri 桌面应用设计系统",
      "用 data-accent 与 CSS 自定义属性管理多套主题色",
    ],
    tags: ["前端", "Tailwind", "设计系统"],
    image: null,
    imageDataUrl: null,
    source: "wecom",
    status: "ready",
    note: "Pebble 的 5 套强调色就是靠 v4 + @theme 干净落地的。",
    content:
      "Tailwind CSS v4.0 introduces a high-performance Rust-based engine, zero-config content detection, and CSS-first configuration using @theme.",
    createdAt: minsAgo(4320),
    updatedAt: minsAgo(4310),
  },
];
