import { analyzeImageWithAi, analyzeTextWithAi } from "./ai";
import { commitFileToGitHub, utf8ToBase64 } from "./github";
import {
  formatIsoUtc,
  formatPebbleMarkdown,
  generateItemId,
  getItemPaths,
} from "./markdown";
import { downloadImage, extractUrlAndNote, scrapeUrl } from "./scraper";
import type { Env, PebbleItem, PebbleItemType, WeComMessage } from "./types";
import {
  bytesToBase64,
  decryptWeComMessage,
  encryptWeComMessage,
  generateSignature,
  verifySignature,
} from "./wecom-crypto";
import {
  buildEncryptedReplyXml,
  buildTextReplyXml,
  parseWeComXml,
} from "./xml";

function buildQuickReplyPreview(msg: WeComMessage): string {
  switch (msg.msgType) {
    case "image":
      return "✅ 已收进 Pebble（图片），后台正在 AI 识别并同步到 GitHub...";
    case "link": {
      const label = msg.title || msg.url || "链接";
      return `✅ 已收进 Pebble：${label.slice(0, 60)}\n后台正在 AI 解析并同步到 GitHub...`;
    }
    case "text": {
      const content = (msg.content ?? "").trim();
      const { url } = extractUrlAndNote(content);
      if (url) {
        return `✅ 已收进 Pebble：${url.slice(0, 60)}\n后台正在 AI 解析并同步到 GitHub...`;
      }
      const snippet = content.slice(0, 50) || "笔记";
      return `✅ 已收进 Pebble：${snippet}\n后台正在 AI 解析并同步到 GitHub...`;
    }
    default:
      return `✅ 已收到消息类型 ${msg.msgType}，暂仅支持文字、链接和图片。`;
  }
}

export async function processMessageAsync(
  env: Env,
  msg: WeComMessage,
  now = new Date()
): Promise<PebbleItem | null> {
  if (msg.msgType !== "text" && msg.msgType !== "link" && msg.msgType !== "image") {
    return null;
  }

  const id = generateItemId(now);
  const createdAt = formatIsoUtc(now);
  const branch = env.GITHUB_BRANCH || "main";
  const jinaReaderEnabled = env.JINA_READER_ENABLED === "true";

  if (msg.msgType === "image") {
    if (!msg.picUrl) {
      throw new Error("Image message missing PicUrl");
    }

    const image = await downloadImage(msg.picUrl);
    const imageBase64 = bytesToBase64(image.bytes);
    const { itemPath, assetPath } = getItemPaths(id, now, image.ext);

    const analysis = await analyzeImageWithAi(env, {
      imageBase64,
      mimeType: image.mimeType,
      note: msg.content,
    });

    const updatedAt = formatIsoUtc(new Date());
    const item: PebbleItem = {
      id,
      type: analysis.itemType,
      title: analysis.title,
      summary: analysis.summary,
      useCases: analysis.useCases,
      tags: analysis.tags,
      image: assetPath,
      source: "wecom",
      status: "ready",
      createdAt,
      updatedAt,
      note: msg.content ?? "",
      content: analysis.contentDescription ?? "",
    };

    if (assetPath) {
      await commitFileToGitHub({
        token: env.GITHUB_TOKEN,
        repo: env.GITHUB_REPO,
        branch,
        path: assetPath,
        contentBase64: imageBase64,
        message: `chore(pebble): add image ${id}`,
      });
    }

    const markdown = formatPebbleMarkdown(item);
    await commitFileToGitHub({
      token: env.GITHUB_TOKEN,
      repo: env.GITHUB_REPO,
      branch,
      path: itemPath,
      contentBase64: utf8ToBase64(markdown),
      message: `feat(pebble): stash ${item.type} "${item.title.slice(0, 40)}"`,
    });

    return item;
  }

  // Text or Link message
  let url: string | undefined;
  let note = "";
  let fallbackTitle = "";
  let fallbackType: PebbleItemType = "snippet";
  let scrapedTitle = "";
  let scrapedDescription = "";
  let scrapedText = "";

  if (msg.msgType === "link") {
    url = msg.url?.trim();
    scrapedTitle = msg.title?.trim() ?? "";
    scrapedDescription = msg.description?.trim() ?? "";
    fallbackTitle = scrapedTitle || url || "未命名链接";
    fallbackType = "website";
  } else {
    const extracted = extractUrlAndNote(msg.content ?? "");
    url = extracted.url;
    note = extracted.note;
    fallbackTitle = note.slice(0, 40) || url || "随手记";
    fallbackType = url ? "website" : "snippet";
  }

  if (url) {
    const scraped = await scrapeUrl(url, { jinaReaderEnabled });
    scrapedTitle = scrapedTitle || scraped.title;
    scrapedDescription = scrapedDescription || scraped.description;
    scrapedText = scraped.text;
    if (!fallbackTitle || fallbackTitle === url) {
      fallbackTitle = scrapedTitle || url;
    }
  }

  const analysis = await analyzeTextWithAi(env, {
    fallbackType,
    fallbackTitle,
    url,
    note,
    scrapedTitle,
    scrapedDescription,
    scrapedText,
  });

  const { itemPath } = getItemPaths(id, now);
  const updatedAt = formatIsoUtc(new Date());

  const contentSections: string[] = [];
  if (scrapedTitle) contentSections.push(scrapedTitle);
  if (scrapedDescription) contentSections.push(scrapedDescription);
  if (scrapedText) contentSections.push(scrapedText);

  const item: PebbleItem = {
    id,
    type: analysis.itemType,
    title: analysis.title,
    url,
    summary: analysis.summary,
    useCases: analysis.useCases,
    tags: analysis.tags,
    source: "wecom",
    status: "ready",
    createdAt,
    updatedAt,
    note,
    content: contentSections.join("\n\n") || note,
  };

  const markdown = formatPebbleMarkdown(item);
  await commitFileToGitHub({
    token: env.GITHUB_TOKEN,
    repo: env.GITHUB_REPO,
    branch,
    path: itemPath,
    contentBase64: utf8ToBase64(markdown),
    message: `feat(pebble): stash ${item.type} "${item.title.slice(0, 40)}"`,
  });

  return item;
}

async function handleVerifyCallback(
  url: URL,
  env: Env
): Promise<Response> {
  const msgSignature = url.searchParams.get("msg_signature") ?? "";
  const timestamp = url.searchParams.get("timestamp") ?? "";
  const nonce = url.searchParams.get("nonce") ?? "";
  const echostr = url.searchParams.get("echostr") ?? "";

  if (!msgSignature || !timestamp || !nonce || !echostr) {
    return new Response("Missing required query parameters", { status: 400 });
  }

  const valid = await verifySignature(
    env.WECOM_TOKEN,
    timestamp,
    nonce,
    echostr,
    msgSignature
  );
  if (!valid) {
    return new Response("Invalid signature", { status: 403 });
  }

  try {
    const plaintext = await decryptWeComMessage(
      env.WECOM_ENCODING_AES_KEY,
      env.WECOM_CORP_ID,
      echostr
    );
    return new Response(plaintext, {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  } catch (err) {
    console.error("Failed to decrypt echostr:", err);
    return new Response("Decryption failed", { status: 400 });
  }
}

async function handlePostCallback(
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext
): Promise<Response> {
  const msgSignature = url.searchParams.get("msg_signature") ?? "";
  const timestamp = url.searchParams.get("timestamp") ?? "";
  const nonce = url.searchParams.get("nonce") ?? "";

  if (!msgSignature || !timestamp || !nonce) {
    return new Response("Missing required query parameters", { status: 400 });
  }

  const rawBody = await request.text();
  const outer = parseWeComXml(rawBody);
  if (!outer.encrypt) {
    return new Response("Missing Encrypt field in XML body", { status: 400 });
  }

  const valid = await verifySignature(
    env.WECOM_TOKEN,
    timestamp,
    nonce,
    outer.encrypt,
    msgSignature
  );
  if (!valid) {
    return new Response("Invalid signature", { status: 403 });
  }

  let decryptedXml: string;
  try {
    decryptedXml = await decryptWeComMessage(
      env.WECOM_ENCODING_AES_KEY,
      env.WECOM_CORP_ID,
      outer.encrypt
    );
  } catch (err) {
    console.error("Failed to decrypt message:", err);
    return new Response("Decryption failed", { status: 400 });
  }

  const msg = parseWeComXml(decryptedXml);

  // Run scraping + AI analysis + GitHub commit asynchronously so WeCom gets <1s 200 OK
  ctx.waitUntil(
    processMessageAsync(env, msg).catch((err) => {
      console.error("Background Pebble processing failed:", err);
    })
  );

  // Build immediate encrypted passive XML reply (no active push API / IP whitelist needed)
  const replyContent = buildQuickReplyPreview(msg);
  const replyPlainXml = buildTextReplyXml({
    toUser: msg.fromUserName,
    fromUser: msg.toUserName,
    createTime: Math.floor(Date.now() / 1000),
    content: replyContent,
  });

  const encryptedReply = await encryptWeComMessage(
    env.WECOM_ENCODING_AES_KEY,
    env.WECOM_CORP_ID,
    replyPlainXml
  );
  const replySignature = await generateSignature(
    env.WECOM_TOKEN,
    timestamp,
    nonce,
    encryptedReply
  );
  const responseXml = buildEncryptedReplyXml({
    encrypt: encryptedReply,
    signature: replySignature,
    timestamp,
    nonce,
  });

  return new Response(responseXml, {
    status: 200,
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext
  ): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health" && request.method === "GET") {
      return Response.json({ ok: true, service: "pebble-wecom-bot" });
    }

    if (url.pathname === "/wecom/callback") {
      if (request.method === "GET") {
        return handleVerifyCallback(url, env);
      }
      if (request.method === "POST") {
        return handlePostCallback(request, url, env, ctx);
      }
      return new Response("Method Not Allowed", { status: 405 });
    }

    return new Response("Not Found", { status: 404 });
  },
};
