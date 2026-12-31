import type { AccentColor, ItemType, ThemeMode } from "../types/pebble";

export interface TypeMeta {
  type: ItemType;
  label: string;
  shortLabel: string;
  dotClass: string;
  tintBg: string;
  iconColor: string;
  accentBar: string;
}

export const ITEM_TYPE_ORDER: ItemType[] = [
  "website",
  "article",
  "image",
  "software",
  "snippet",
];

// Fresh, lively jewel micro-tints
export const TYPE_META: Record<ItemType, TypeMeta> = {
  website: {
    type: "website",
    label: "网站",
    shortLabel: "网站",
    dotClass: "bg-sky-500",
    tintBg: "bg-sky-500/12 text-sky-600 dark:bg-sky-400/15 dark:text-sky-300",
    iconColor: "text-sky-500 dark:text-sky-400",
    accentBar: "bg-sky-400/75",
  },
  article: {
    type: "article",
    label: "文章",
    shortLabel: "文章",
    dotClass: "bg-orange-400",
    tintBg:
      "bg-orange-400/14 text-orange-600 dark:bg-orange-400/15 dark:text-orange-300",
    iconColor: "text-orange-500 dark:text-orange-400",
    accentBar: "bg-gradient-to-b from-amber-400 to-orange-400",
  },
  image: {
    type: "image",
    label: "图片",
    shortLabel: "图片",
    dotClass: "bg-rose-400",
    tintBg:
      "bg-rose-400/13 text-rose-600 dark:bg-rose-400/15 dark:text-rose-300",
    iconColor: "text-rose-500 dark:text-rose-400",
    accentBar: "bg-rose-400/75",
  },
  software: {
    type: "software",
    label: "软件",
    shortLabel: "软件",
    dotClass: "bg-emerald-500",
    tintBg:
      "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300",
    iconColor: "text-emerald-600 dark:text-emerald-400",
    accentBar: "bg-emerald-400/75",
  },
  snippet: {
    type: "snippet",
    label: "片段",
    shortLabel: "片段",
    dotClass: "bg-violet-500",
    tintBg:
      "bg-violet-500/12 text-violet-600 dark:bg-violet-400/15 dark:text-violet-300",
    iconColor: "text-violet-500 dark:text-violet-400",
    accentBar: "bg-violet-400/75",
  },
};

export interface AccentOption {
  id: AccentColor;
  label: string;
  swatch: string;
  darkSwatch: string;
}

// Warm Lightbulb Gold ("暖光金") first as signature default
export const ACCENT_OPTIONS: AccentOption[] = [
  { id: "amber", label: "暖光金", swatch: "#f59e0b", darkSwatch: "#fbbf24" },
  { id: "ocean", label: "蔚蓝", swatch: "#0071e3", darkSwatch: "#4da3ff" },
  { id: "forest", label: "青黛", swatch: "#0e7c5b", darkSwatch: "#3cd09e" },
  { id: "violet", label: "鸢尾", swatch: "#6246ea", darkSwatch: "#a892ff" },
  { id: "slate", label: "曜灰", swatch: "#18181b", darkSwatch: "#e5e7eb" },
];

export function applyThemeAndAccent(theme: ThemeMode, accent: AccentColor) {
  const root = document.documentElement;
  root.setAttribute("data-accent", accent);

  const prefersDark =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const shouldBeDark = theme === "dark" || (theme === "system" && prefersDark);

  root.classList.toggle("dark", shouldBeDark);
}

export function extractDomain(url?: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function getDomainMonogram(
  url?: string | null,
  fallbackTitle?: string
): string {
  const domain = extractDomain(url);
  if (domain) {
    const head = domain.split(".")[0];
    return head.slice(0, 1).toUpperCase();
  }
  return (fallbackTitle?.trim().slice(0, 1) || "P").toUpperCase();
}

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return "从未";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;

  const diffMs = Date.now() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 45) return "刚刚";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay}天前`;

  return date.toLocaleDateString("zh-CN", {
    month: "short",
    day: "numeric",
  });
}

export function looksLikeUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  return /^https?:\/\/\S+/i.test(trimmed);
}
