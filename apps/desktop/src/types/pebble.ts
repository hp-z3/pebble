export type ItemType = "website" | "article" | "image" | "software" | "snippet";

export type ItemSource = "desktop" | "wecom";

export type ItemStatus = "pending" | "enriching" | "ready" | "error";

export type ThemeMode = "system" | "light" | "dark";

export type AccentColor = "slate" | "ocean" | "forest" | "amber" | "violet";

export type CardDensity = "comfortable" | "compact";

export interface PebbleItem {
  id: string;
  itemType: ItemType;
  title: string;
  url?: string | null;
  summary: string;
  useCases: string[];
  tags: string[];
  image?: string | null;
  imageDataUrl?: string | null;
  source: ItemSource;
  status: ItemStatus;
  note: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface CaptureInput {
  itemType?: ItemType;
  url?: string;
  text?: string;
  note?: string;
  imageBase64?: string;
  imageExt?: string;
  source?: ItemSource;
}

export interface SearchQuery {
  query: string;
  itemType?: string;
  tag?: string;
  limit?: number;
}

export interface SearchHit {
  item: PebbleItem;
  score: number;
  matchType: "hybrid" | "fts" | "vector" | "recent";
}

export interface AskAiResponse {
  answer: string;
  sources: PebbleItem[];
}

export interface SyncStatus {
  configured: boolean;
  repoPath: string;
  remoteUrl: string;
  pendingChanges: number;
  lastSyncedAt?: string | null;
  lastError?: string | null;
  isSyncing: boolean;
}

export interface AppConfig {
  vaultPath: string;
  gitRemoteUrl: string;
  gitBranch: string;
  gitToken: string;
  autoSyncMinutes: number;
  chatApiBaseUrl: string;
  chatApiKey: string;
  chatModel: string;
  visionModel: string;
  embeddingEnabled: boolean;
  embeddingApiBaseUrl: string;
  embeddingApiKey: string;
  embeddingModel: string;
  shortcut: string;
  theme: ThemeMode;
  accent: AccentColor;
  cardDensity: CardDensity;
}

export interface TagCount {
  tag: string;
  count: number;
}

export interface VaultStats {
  total: number;
  byType: Record<string, number>;
  tags: TagCount[];
}

export interface ClipboardPreview {
  text?: string | null;
  url?: string | null;
  imageBase64?: string | null;
}
