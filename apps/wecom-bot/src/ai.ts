import type { AiAnalysisResult, Env, PebbleItemType } from "./types";

const VALID_TYPES = new Set<PebbleItemType>([
  "website",
  "article",
  "image",
  "software",
  "snippet",
]);

function normalizeItemType(raw: unknown, fallback: PebbleItemType): PebbleItemType {
  if (typeof raw === "string") {
    const lower = raw.trim().toLowerCase() as PebbleItemType;
    if (VALID_TYPES.has(lower)) return lower;
  }
  return fallback;
}

function normalizeStringArray(raw: unknown, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean)
    .slice(0, maxLen);
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    const firstBrace = candidate.indexOf("{");
    const lastBrace = candidate.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        const parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
        return parsed && typeof parsed === "object"
          ? (parsed as Record<string, unknown>)
          : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

const SYSTEM_PROMPT = [
  "你是 Pebble 个人知识收藏助手。请分析用户收藏的内容（网页、链接、软件工具、笔记或图片），并仅输出严格的 JSON 对象，不要包含多余解释。",
  "JSON 字段：",
  '- itemType: 只能是 "website" | "article" | "image" | "software" | "snippet" 之一',
  "- title: 简洁准确的中文或原名标题（不超过 40 字）",
  "- summary: 一两句精炼中文摘要，说明它是什么、有什么核心价值",
  "- useCases: 字符串数组（1~3 条），说明适用场景",
  "- tags: 字符串数组（2~5 个简短中文或英文标签）",
  "- contentDescription: 如果是图片，补充详细的图片内容文字描述（含可见文字/界面/要点）；否则可省略",
].join("\n");

export async function analyzeTextWithAi(
  env: Env,
  params: {
    fallbackType: PebbleItemType;
    fallbackTitle: string;
    url?: string;
    note?: string;
    scrapedTitle?: string;
    scrapedDescription?: string;
    scrapedText?: string;
  }
): Promise<AiAnalysisResult> {
  const fallback: AiAnalysisResult = {
    itemType: params.fallbackType,
    title: params.fallbackTitle.slice(0, 80) || "未命名收藏",
    summary:
      params.scrapedDescription ||
      params.note ||
      (params.url ? `已收藏链接：${params.url}` : "已收进 Pebble 收藏夹。"),
    useCases: [],
    tags: [params.fallbackType],
  };

  if (!env.AI_API_KEY) {
    return fallback;
  }

  const baseUrl = (env.AI_API_BASE_URL || "https://api.openai.com/v1").replace(
    /\/+$/,
    ""
  );
  const model = env.AI_CHAT_MODEL || "gpt-4o-mini";

  const userPrompt = [
    params.url ? `URL: ${params.url}` : "",
    params.scrapedTitle ? `网页标题: ${params.scrapedTitle}` : "",
    params.scrapedDescription ? `网页描述: ${params.scrapedDescription}` : "",
    params.note ? `用户备注: ${params.note}` : "",
    params.scrapedText ? `正文摘录:\n${params.scrapedText.slice(0, 3000)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.AI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
      }),
    });

    if (!response.ok) {
      return fallback;
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) return fallback;

    const parsed = extractJsonObject(content);
    if (!parsed) return fallback;

    return {
      itemType: normalizeItemType(parsed.itemType, params.fallbackType),
      title:
        typeof parsed.title === "string" && parsed.title.trim()
          ? parsed.title.trim()
          : fallback.title,
      summary:
        typeof parsed.summary === "string" && parsed.summary.trim()
          ? parsed.summary.trim()
          : fallback.summary,
      useCases: normalizeStringArray(parsed.useCases, 5),
      tags: normalizeStringArray(parsed.tags, 8),
    };
  } catch {
    return fallback;
  }
}

export async function analyzeImageWithAi(
  env: Env,
  params: {
    imageBase64: string;
    mimeType: string;
    note?: string;
  }
): Promise<AiAnalysisResult> {
  const fallback: AiAnalysisResult = {
    itemType: "image",
    title: params.note?.slice(0, 40) || "企业微信收藏图片",
    summary: params.note || "通过企业微信收藏的图片，AI 暂未生成摘要。",
    useCases: [],
    tags: ["图片"],
    contentDescription: "",
  };

  if (!env.AI_API_KEY) {
    return fallback;
  }

  const baseUrl = (env.AI_API_BASE_URL || "https://api.openai.com/v1").replace(
    /\/+$/,
    ""
  );
  const model = env.AI_VISION_MODEL || env.AI_CHAT_MODEL || "gpt-4o-mini";
  const dataUri = `data:${params.mimeType};base64,${params.imageBase64}`;

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.AI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: params.note
                  ? `请分析这张用户收藏的图片，并提取关键信息。用户备注：${params.note}`
                  : "请分析这张用户收藏的图片，识别主要内容、软件/工具名称或可见文字，并提取关键信息。",
              },
              {
                type: "image_url",
                image_url: { url: dataUri },
              },
            ],
          },
        ],
      }),
    });

    if (!response.ok) {
      return fallback;
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) return fallback;

    const parsed = extractJsonObject(content);
    if (!parsed) return fallback;

    return {
      itemType: normalizeItemType(parsed.itemType, "image"),
      title:
        typeof parsed.title === "string" && parsed.title.trim()
          ? parsed.title.trim()
          : fallback.title,
      summary:
        typeof parsed.summary === "string" && parsed.summary.trim()
          ? parsed.summary.trim()
          : fallback.summary,
      useCases: normalizeStringArray(parsed.useCases, 5),
      tags: normalizeStringArray(parsed.tags, 8),
      contentDescription:
        typeof parsed.contentDescription === "string"
          ? parsed.contentDescription.trim()
          : "",
    };
  } catch {
    return fallback;
  }
}
