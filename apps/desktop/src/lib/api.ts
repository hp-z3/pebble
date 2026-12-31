import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AppConfig,
  AskAiResponse,
  CaptureInput,
  ClipboardPreview,
  ItemType,
  PebbleItem,
  SearchHit,
  SearchQuery,
  SyncStatus,
  VaultStats,
} from "../types/pebble";
import {
  INITIAL_MOCK_CONFIG,
  INITIAL_MOCK_ITEMS,
  INITIAL_MOCK_SYNC_STATUS,
} from "./mockData";
import { looksLikeUrl } from "./theme";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

// ---------- Browser Preview In-Memory Store ----------
let mockConfig: AppConfig = { ...INITIAL_MOCK_CONFIG };
let mockItems: PebbleItem[] = INITIAL_MOCK_ITEMS.map((item) => ({
  ...item,
  useCases: [...item.useCases],
  tags: [...item.tags],
}));
let mockSyncStatus: SyncStatus = { ...INITIAL_MOCK_SYNC_STATUS };
const mockListeners = new Set<(item: PebbleItem) => void>();

function emitMockItemUpdated(item: PebbleItem) {
  mockListeners.forEach((cb) => cb(cloneItem(item)));
}

function cloneItem(item: PebbleItem): PebbleItem {
  return {
    ...item,
    useCases: [...item.useCases],
    tags: [...item.tags],
  };
}

function generateMockId(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const rand = Math.random().toString(16).slice(2, 8).padEnd(6, "0");
  return `${stamp}-${rand}`;
}

function computeMockStats(items: PebbleItem[]): VaultStats {
  const byType: Record<string, number> = {};
  const tagMap = new Map<string, number>();

  for (const item of items) {
    byType[item.itemType] = (byType[item.itemType] ?? 0) + 1;
    for (const tag of item.tags) {
      tagMap.set(tag, (tagMap.get(tag) ?? 0) + 1);
    }
  }

  const tags = Array.from(tagMap.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, "zh-CN"));

  return {
    total: items.length,
    byType,
    tags,
  };
}

function inferMockType(input: CaptureInput): ItemType {
  if (input.itemType) return input.itemType;
  if (input.imageBase64) return "image";
  if (input.url && looksLikeUrl(input.url)) {
    if (/(blog|article|essay|posts|zhuanlan|juejin|medium\.com)/i.test(input.url)) {
      return "article";
    }
    return "website";
  }
  if (input.text && input.text.trim().length > 80) return "snippet";
  if (input.text && input.text.trim().split(/\s+/).length <= 3) return "software";
  return "snippet";
}

function scheduleMockEnrich(id: string) {
  window.setTimeout(() => {
    const idx = mockItems.findIndex((i) => i.id === id);
    if (idx === -1) return;
    const item = mockItems[idx];
    const enriched: PebbleItem = {
      ...item,
      status: "ready",
      summary:
        item.summary && !item.summary.startsWith("正在")
          ? item.summary
          : `已由 AI 完成解析：这条${item.itemType === "image" ? "图片" : item.itemType === "software" ? "软件" : item.itemType === "article" ? "文章" : item.itemType === "website" ? "网站" : "片段"}「${item.title}」适合随时检索和归档到个人知识库。`,
      useCases:
        item.useCases.length > 0
          ? item.useCases
          : [
              `在需要「${item.title.slice(0, 12)}」相关灵感或资料时快速找回`,
              "作为个人 Git 知识库中的长期参考卡片",
            ],
      tags:
        item.tags.length > 0
          ? item.tags
          : [
              item.itemType === "website"
                ? "网站"
                : item.itemType === "article"
                  ? "阅读"
                  : item.itemType === "image"
                    ? "图片"
                    : item.itemType === "software"
                      ? "软件"
                      : "片段",
              "AI归档",
            ],
      updatedAt: new Date().toISOString(),
    };
    mockItems[idx] = enriched;
    emitMockItemUpdated(enriched);
  }, 1400);
}

// ---------- Exact 19 IPC Commands ----------
export async function getConfig(): Promise<AppConfig> {
  if (!isTauriRuntime()) {
    return { ...mockConfig };
  }
  return invoke<AppConfig>("get_config");
}

export async function saveConfig(config: AppConfig): Promise<AppConfig> {
  if (!isTauriRuntime()) {
    mockConfig = { ...config };
    mockSyncStatus = {
      ...mockSyncStatus,
      configured: Boolean(config.gitRemoteUrl.trim()),
      repoPath: config.vaultPath,
      remoteUrl: config.gitRemoteUrl,
    };
    return { ...mockConfig };
  }
  return invoke<AppConfig>("save_config", { config });
}

export async function listItems(params?: {
  itemType?: string;
  tag?: string;
  limit?: number;
  offset?: number;
}): Promise<PebbleItem[]> {
  if (!isTauriRuntime()) {
    let items = [...mockItems];
    if (params?.itemType) {
      items = items.filter((i) => i.itemType === params.itemType);
    }
    if (params?.tag) {
      items = items.filter((i) => i.tags.includes(params.tag!));
    }
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const offset = params?.offset ?? 0;
    const limit = params?.limit ?? items.length;
    return items.slice(offset, offset + limit).map(cloneItem);
  }
  return invoke<PebbleItem[]>("list_items", {
    itemType: params?.itemType ?? null,
    tag: params?.tag ?? null,
    limit: params?.limit ?? null,
    offset: params?.offset ?? null,
  });
}

export async function getItem(id: string): Promise<PebbleItem> {
  if (!isTauriRuntime()) {
    const found = mockItems.find((i) => i.id === id);
    if (!found) throw new Error("未找到对应条目");
    return cloneItem(found);
  }
  return invoke<PebbleItem>("get_item", { id });
}

export async function captureItem(input: CaptureInput): Promise<PebbleItem> {
  if (!isTauriRuntime()) {
    const now = new Date().toISOString();
    const itemType = inferMockType(input);
    const trimmedUrl = input.url?.trim() || null;
    const trimmedText = input.text?.trim() || "";
    const title = trimmedUrl
      ? trimmedUrl.replace(/^https?:\/\/(www\.)?/, "").slice(0, 48)
      : trimmedText
        ? trimmedText.split("\n")[0].slice(0, 48)
        : input.imageBase64
          ? "新收藏的截图"
          : "未命名收藏";

    const imageDataUrl = input.imageBase64
      ? input.imageBase64.startsWith("data:")
        ? input.imageBase64
        : `data:image/${input.imageExt || "png"};base64,${input.imageBase64}`
      : null;

    const item: PebbleItem = {
      id: generateMockId(),
      itemType,
      title,
      url: trimmedUrl,
      summary: "正在后台使用 AI 提取摘要、标签与使用场景…",
      useCases: [],
      tags: [],
      image: input.imageBase64 ? `assets/preview.${input.imageExt || "png"}` : null,
      imageDataUrl,
      source: input.source ?? "desktop",
      status: "enriching",
      note: input.note?.trim() ?? "",
      content: trimmedText || trimmedUrl || "",
      createdAt: now,
      updatedAt: now,
    };

    mockItems = [item, ...mockItems];
    mockSyncStatus = {
      ...mockSyncStatus,
      pendingChanges: mockSyncStatus.pendingChanges + 1,
    };
    scheduleMockEnrich(item.id);
    return cloneItem(item);
  }
  return invoke<PebbleItem>("capture_item", { input });
}

export async function updateItem(params: {
  id: string;
  title?: string;
  summary?: string;
  tags?: string[];
  useCases?: string[];
  note?: string;
}): Promise<PebbleItem> {
  if (!isTauriRuntime()) {
    const idx = mockItems.findIndex((i) => i.id === params.id);
    if (idx === -1) throw new Error("未找到对应条目");
    const updated: PebbleItem = {
      ...mockItems[idx],
      title: params.title ?? mockItems[idx].title,
      summary: params.summary ?? mockItems[idx].summary,
      tags: params.tags ?? mockItems[idx].tags,
      useCases: params.useCases ?? mockItems[idx].useCases,
      note: params.note ?? mockItems[idx].note,
      updatedAt: new Date().toISOString(),
    };
    mockItems[idx] = updated;
    mockSyncStatus = {
      ...mockSyncStatus,
      pendingChanges: mockSyncStatus.pendingChanges + 1,
    };
    return cloneItem(updated);
  }
  return invoke<PebbleItem>("update_item", {
    id: params.id,
    title: params.title ?? null,
    summary: params.summary ?? null,
    tags: params.tags ?? null,
    useCases: params.useCases ?? null,
    note: params.note ?? null,
  });
}

export async function deleteItem(id: string): Promise<void> {
  if (!isTauriRuntime()) {
    mockItems = mockItems.filter((i) => i.id !== id);
    mockSyncStatus = {
      ...mockSyncStatus,
      pendingChanges: mockSyncStatus.pendingChanges + 1,
    };
    return;
  }
  return invoke<void>("delete_item", { id });
}

export async function reEnrichItem(id: string): Promise<PebbleItem> {
  if (!isTauriRuntime()) {
    const idx = mockItems.findIndex((i) => i.id === id);
    if (idx === -1) throw new Error("未找到对应条目");
    const enriching: PebbleItem = {
      ...mockItems[idx],
      status: "enriching",
      updatedAt: new Date().toISOString(),
    };
    mockItems[idx] = enriching;
    scheduleMockEnrich(id);
    return cloneItem(enriching);
  }
  return invoke<PebbleItem>("re_enrich_item", { id });
}

export async function searchItems(query: SearchQuery): Promise<SearchHit[]> {
  if (!isTauriRuntime()) {
    const q = query.query.trim().toLowerCase();
    let pool = [...mockItems];
    if (query.itemType) {
      pool = pool.filter((i) => i.itemType === query.itemType);
    }
    if (query.tag) {
      pool = pool.filter((i) => i.tags.includes(query.tag!));
    }
    if (!q) {
      return pool
        .slice(0, query.limit ?? 50)
        .map((item) => ({ item: cloneItem(item), score: 1, matchType: "recent" }));
    }

    const tokens = q.split(/\s+/).filter(Boolean);
    const hits: SearchHit[] = [];

    for (const item of pool) {
      const hay = [
        item.title,
        item.summary,
        item.useCases.join(" "),
        item.tags.join(" "),
        item.note,
        item.content,
        item.url ?? "",
      ]
        .join(" ")
        .toLowerCase();

      let score = 0;
      for (const token of tokens) {
        if (item.title.toLowerCase().includes(token)) score += 3;
        if (item.tags.some((t) => t.toLowerCase().includes(token))) score += 2.5;
        if (item.summary.toLowerCase().includes(token)) score += 2;
        if (item.useCases.some((u) => u.toLowerCase().includes(token))) score += 1.5;
        if (hay.includes(token)) score += 1;
      }

      if (score > 0) {
        const normalized = Math.min(0.99, 0.48 + score / 10);
        hits.push({
          item: cloneItem(item),
          score: normalized,
          matchType: mockConfig.embeddingEnabled ? "hybrid" : "fts",
        });
      }
    }

    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, query.limit ?? 30);
  }
  return invoke<SearchHit[]>("search_items", { query });
}

export async function askAi(
  question: string,
  limit = 5
): Promise<AskAiResponse> {
  if (!isTauriRuntime()) {
    const hits = await searchItems({ query: question, limit });
    const sources = (hits.length > 0 ? hits.map((h) => h.item) : mockItems.slice(0, 3)).slice(
      0,
      limit
    );
    await new Promise((r) => window.setTimeout(r, 450));
    const names = sources.map((s) => `「${s.title}」`).join("、");
    return {
      answer: `根据你的 Pebble 知识库，与「${question}」最相关的收藏有 ${sources.length} 条，主要包括 ${names}。\n\n建议优先查阅这些卡片的“适用场景”和个人笔记。当前处于浏览器预览模式，接入真实 OpenAI 兼容端点后，这里会由大模型生成完整的深度综合回答。`,
      sources,
    };
  }
  return invoke<AskAiResponse>("ask_ai", { question, limit });
}

export async function getStats(): Promise<VaultStats> {
  if (!isTauriRuntime()) {
    return computeMockStats(mockItems);
  }
  return invoke<VaultStats>("get_stats");
}

export async function syncNow(): Promise<SyncStatus> {
  if (!isTauriRuntime()) {
    mockSyncStatus = { ...mockSyncStatus, isSyncing: true, lastError: null };
    await new Promise((r) => window.setTimeout(r, 700));
    mockSyncStatus = {
      ...mockSyncStatus,
      isSyncing: false,
      pendingChanges: 0,
      lastSyncedAt: new Date().toISOString(),
      lastError: null,
    };
    return { ...mockSyncStatus };
  }
  return invoke<SyncStatus>("sync_now");
}

export async function getSyncStatus(): Promise<SyncStatus> {
  if (!isTauriRuntime()) {
    return { ...mockSyncStatus };
  }
  return invoke<SyncStatus>("get_sync_status");
}

export async function rebuildIndex(): Promise<number> {
  if (!isTauriRuntime()) {
    await new Promise((r) => window.setTimeout(r, 450));
    return mockItems.length;
  }
  return invoke<number>("rebuild_index");
}

export async function testAiConnection(
  baseUrl: string,
  apiKey: string,
  model: string
): Promise<string> {
  if (!isTauriRuntime()) {
    await new Promise((r) => window.setTimeout(r, 550));
    if (!baseUrl.trim()) throw new Error("请先填写 API Base URL");
    return `预览模式连接正常 (${model || "gpt-4o-mini"})`;
  }
  return invoke<string>("test_ai_connection", { baseUrl, apiKey, model });
}

export async function readClipboardPreview(): Promise<ClipboardPreview> {
  if (!isTauriRuntime()) {
    return { text: null, url: null, imageBase64: null };
  }
  return invoke<ClipboardPreview>("read_clipboard_preview");
}

export async function hideQuickCapture(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>("hide_quick_capture");
}

export async function openMainWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>("open_main_window");
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!isTauriRuntime()) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  return invoke<void>("open_external_url", { url });
}

export async function subscribeItemUpdated(
  handler: (item: PebbleItem) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    mockListeners.add(handler);
    return () => {
      mockListeners.delete(handler);
    };
  }
  return listen<PebbleItem>("pebble:item-updated", (event) => {
    handler(event.payload);
  });
}
