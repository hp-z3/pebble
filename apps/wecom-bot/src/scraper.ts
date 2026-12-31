import type { DownloadedImage, ScrapedContent } from "./types";

const URL_REGEX = /https?:\/\/[^\s<>"'，。；！？、（）【】]+/i;
const TRAILING_PUNCT_REGEX = /[),.;:!?\]}>"'，。；！？、]+$/;

export function extractUrlAndNote(text: string): {
  url?: string;
  note: string;
} {
  const trimmed = text.trim();
  const match = trimmed.match(URL_REGEX);
  if (!match) {
    return { note: trimmed };
  }

  const rawUrl = match[0].replace(TRAILING_PUNCT_REGEX, "");
  const withoutUrl = trimmed
    .replace(match[0], "")
    .replace(/\s+([，。；！？、,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
  return {
    url: rawUrl,
    note: withoutUrl,
  };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, num: string) =>
      String.fromCodePoint(parseInt(num, 10))
    );
}

function extractMetaContent(html: string, nameOrProp: string): string {
  const escaped = nameOrProp.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(
      `<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']*)["']`,
      "i"
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']*)["'][^>]+(?:name|property)=["']${escaped}["']`,
      "i"
    ),
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) {
      return decodeHtmlEntities(match[1].trim());
    }
  }
  return "";
}

function stripHtmlToText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

export async function scrapeUrl(
  url: string,
  options?: { jinaReaderEnabled?: boolean; timeoutMs?: number }
): Promise<ScrapedContent> {
  const timeoutMs = options?.timeoutMs ?? 10000;
  const maxTextLen = 4000;
  let title = "";
  let description = "";
  let text = "";

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (compatible; PebbleBot/1.0; +https://github.com/hp-z3/pebble)",
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8",
        },
        redirect: "follow",
      });
      if (response.ok) {
        const html = await response.text();
        const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        title =
          extractMetaContent(html, "og:title") ||
          (titleMatch ? decodeHtmlEntities(titleMatch[1].trim()) : "");
        description =
          extractMetaContent(html, "og:description") ||
          extractMetaContent(html, "description");
        text = stripHtmlToText(html).slice(0, maxTextLen);
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Fall through to optional Jina Reader fallback
  }

  if (options?.jinaReaderEnabled && text.length < 200) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const jinaUrl = `https://r.jina.ai/${url}`;
        const jinaRes = await fetch(jinaUrl, {
          signal: controller.signal,
          headers: { Accept: "text/plain" },
        });
        if (jinaRes.ok) {
          const jinaText = (await jinaRes.text()).trim();
          if (jinaText.length > text.length) {
            text = jinaText.slice(0, maxTextLen);
            if (!title) {
              const titleLine = jinaText.match(/^Title:\s*(.+)$/m);
              if (titleLine) title = titleLine[1].trim();
            }
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Keep whatever we extracted so far
    }
  }

  return {
    title,
    description,
    text,
    sourceUrl: url,
  };
}

export function detectImageExt(mimeType: string, url: string): string {
  const lowerMime = mimeType.toLowerCase();
  if (lowerMime.includes("png")) return "png";
  if (lowerMime.includes("jpeg") || lowerMime.includes("jpg")) return "jpg";
  if (lowerMime.includes("webp")) return "webp";
  if (lowerMime.includes("gif")) return "gif";
  if (lowerMime.includes("svg")) return "svg";

  const urlMatch = url.match(/\.(png|jpe?g|webp|gif|svg)(?:\?|$)/i);
  if (urlMatch) {
    const ext = urlMatch[1].toLowerCase();
    return ext === "jpeg" ? "jpg" : ext;
  }

  return "png";
}

export async function downloadImage(
  picUrl: string,
  timeoutMs = 15000
): Promise<DownloadedImage> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(picUrl, {
      signal: controller.signal,
      redirect: "follow",
    });
    if (!response.ok) {
      throw new Error(`Failed to download image: HTTP ${response.status}`);
    }
    const mimeType = response.headers.get("content-type") ?? "image/png";
    const buffer = await response.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const ext = detectImageExt(mimeType, picUrl);
    return {
      bytes,
      mimeType: mimeType.split(";")[0].trim() || "image/png",
      ext,
    };
  } finally {
    clearTimeout(timer);
  }
}
