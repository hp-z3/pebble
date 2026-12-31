import type { PebbleItem } from "./types";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function randomHex6(): string {
  const bytes = new Uint8Array(3);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Generates Pebble item ID in UTC: YYYYMMDDHHmmss-<6 lowercase hex>
 */
export function generateItemId(date = new Date()): string {
  const stamp = [
    date.getUTCFullYear(),
    pad2(date.getUTCMonth() + 1),
    pad2(date.getUTCDate()),
    pad2(date.getUTCHours()),
    pad2(date.getUTCMinutes()),
    pad2(date.getUTCSeconds()),
  ].join("");
  return `${stamp}-${randomHex6()}`;
}

/**
 * Formats ISO-8601 UTC timestamp without milliseconds: YYYY-MM-DDTHH:mm:ssZ
 */
export function formatIsoUtc(date = new Date()): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(
    date.getUTCDate()
  )}T${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(
    date.getUTCSeconds()
  )}Z`;
}

export function getItemPaths(
  id: string,
  date = new Date(),
  imageExt?: string
): { itemPath: string; assetPath?: string } {
  const year = String(date.getUTCFullYear());
  const month = pad2(date.getUTCMonth() + 1);
  return {
    itemPath: `items/${year}/${month}/${id}.md`,
    assetPath: imageExt ? `assets/${year}/${month}/${id}.${imageExt}` : undefined,
  };
}

/**
 * Escapes a string as a safe double-quoted YAML scalar compatible with Rust serde_yaml.
 */
export function escapeYamlString(value: string): string {
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t");
  return `"${escaped}"`;
}

function formatYamlList(key: string, items: string[]): string[] {
  if (items.length === 0) {
    return [`${key}: []`];
  }
  return [
    `${key}:`,
    ...items.map((item) => `  - ${escapeYamlString(item)}`),
  ];
}

/**
 * Formats the exact shared Pebble Markdown + YAML Frontmatter file.
 * Matches the schema expected by `apps/desktop` (Rust `serde_yaml`).
 */
export function formatPebbleMarkdown(item: PebbleItem): string {
  const lines: string[] = [
    "---",
    `id: ${escapeYamlString(item.id)}`,
    `type: ${escapeYamlString(item.type)}`,
    `title: ${escapeYamlString(item.title)}`,
  ];

  if (item.url) {
    lines.push(`url: ${escapeYamlString(item.url)}`);
  }

  lines.push(`summary: ${escapeYamlString(item.summary)}`);
  lines.push(...formatYamlList("use_cases", item.useCases));
  lines.push(...formatYamlList("tags", item.tags));

  if (item.image) {
    lines.push(`image: ${escapeYamlString(item.image)}`);
  }

  lines.push(`source: ${escapeYamlString(item.source)}`);
  lines.push(`status: ${escapeYamlString(item.status)}`);
  lines.push(`created_at: ${escapeYamlString(item.createdAt)}`);
  lines.push(`updated_at: ${escapeYamlString(item.updatedAt)}`);
  lines.push("---", "");

  lines.push("## Note");
  lines.push(item.note.trim());
  lines.push("");

  lines.push("## Content");
  lines.push(item.content.trim());
  lines.push("");

  return lines.join("\n");
}
