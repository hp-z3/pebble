import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import {
  escapeYamlString,
  formatPebbleMarkdown,
  generateItemId,
  getItemPaths,
} from "../src/markdown";
import { extractUrlAndNote } from "../src/scraper";
import type { Env } from "../src/types";
import {
  decryptWeComMessage,
  encryptWeComMessage,
  generateSignature,
  pkcs7Pad32,
  pkcs7Unpad32,
  verifySignature,
} from "../src/wecom-crypto";
import {
  buildEncryptedReplyXml,
  buildTextReplyXml,
  parseWeComXml,
} from "../src/xml";

// 43-char Base64 EncodingAESKey (32 random bytes without trailing '=')
const TEST_AES_KEY = "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG";
const TEST_CORP_ID = "ww1234567890abcdef";
const TEST_TOKEN = "pebble_test_token";

function createTestEnv(overrides: Partial<Env> = {}): Env {
  return {
    WECOM_CORP_ID: TEST_CORP_ID,
    WECOM_TOKEN: TEST_TOKEN,
    WECOM_ENCODING_AES_KEY: TEST_AES_KEY,
    GITHUB_TOKEN: "ghp_test_token",
    GITHUB_REPO: "demo/pebble-vault",
    GITHUB_BRANCH: "main",
    AI_API_BASE_URL: "https://api.example.com/v1",
    AI_API_KEY: "sk-test",
    AI_CHAT_MODEL: "gpt-4o-mini",
    AI_VISION_MODEL: "gpt-4o-mini",
    JINA_READER_ENABLED: "false",
    ...overrides,
  };
}

function createMockCtx() {
  const promises: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(p: Promise<unknown>) {
      promises.push(p);
    },
    passThroughOnException() {},
  } as unknown as ExecutionContext;
  return { ctx, promises };
}

function decodeBase64Utf8(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

describe("WeCom Crypto (Pure Web Crypto API)", () => {
  it("pads and unpads 32-byte PKCS#7 blocks including exact multiples of 32", () => {
    for (const len of [0, 1, 15, 16, 31, 32, 33, 63, 64]) {
      const input = new Uint8Array(len).map((_, i) => i % 256);
      const padded = pkcs7Pad32(input);
      expect(padded.length % 32).toBe(0);
      expect(padded.length).toBeGreaterThan(input.length);
      const unpadded = pkcs7Unpad32(padded);
      expect(unpadded).toEqual(input);
    }
  });

  it("verifies SHA-1 signatures accurately", async () => {
    const timestamp = "1735657200";
    const nonce = "nonce123";
    const encrypt = "abcEncryptedPayload==";
    const sig = await generateSignature(TEST_TOKEN, timestamp, nonce, encrypt);

    expect(
      await verifySignature(TEST_TOKEN, timestamp, nonce, encrypt, sig)
    ).toBe(true);
    expect(
      await verifySignature(
        TEST_TOKEN,
        timestamp,
        nonce,
        encrypt,
        sig.toUpperCase()
      )
    ).toBe(true);
    expect(
      await verifySignature(TEST_TOKEN, timestamp, nonce, encrypt, "deadbeef")
    ).toBe(false);
  });

  it("round-trips ASCII, multi-byte Chinese UTF-8, and 32-byte boundary payloads", async () => {
    const cases = [
      "ok",
      "你好，Pebble 个人 AI 收藏夹！🚀",
      "a".repeat(12), // 16 + 4 + 12 + 18 = 50 bytes
      "x".repeat(26), // 16 + 4 + 26 + 18 = 64 bytes (exact multiple of 32!)
      "中".repeat(50),
      "<xml><Content><![CDATA[https://lucide.dev 图标库]]></Content></xml>",
    ];

    for (const plaintext of cases) {
      const encrypted = await encryptWeComMessage(
        TEST_AES_KEY,
        TEST_CORP_ID,
        plaintext
      );
      const decrypted = await decryptWeComMessage(
        TEST_AES_KEY,
        TEST_CORP_ID,
        encrypted
      );
      expect(decrypted).toBe(plaintext);
    }
  });

  it("rejects decryption when CorpId does not match", async () => {
    const encrypted = await encryptWeComMessage(
      TEST_AES_KEY,
      TEST_CORP_ID,
      "secret"
    );
    await expect(
      decryptWeComMessage(TEST_AES_KEY, "ww_wrong_corp_id", encrypted)
    ).rejects.toThrow(/CorpId mismatch/);
  });
});

describe("XML parsing and reply generation", () => {
  it("parses WeCom text, link, and image XML messages", () => {
    const textXml = `<xml>
      <ToUserName><![CDATA[wwcorp]]></ToUserName>
      <FromUserName><![CDATA[zhangsan]]></FromUserName>
      <CreateTime>1735657200</CreateTime>
      <MsgType><![CDATA[text]]></MsgType>
      <Content><![CDATA[https://lucide.dev 好用]]></Content>
      <MsgId>12345</MsgId>
      <AgentID>1000002</AgentID>
    </xml>`;
    const parsed = parseWeComXml(textXml);
    expect(parsed.msgType).toBe("text");
    expect(parsed.fromUserName).toBe("zhangsan");
    expect(parsed.content).toBe("https://lucide.dev 好用");
    expect(parsed.createTime).toBe("1735657200");

    const linkXml = `<xml>
      <ToUserName><![CDATA[wwcorp]]></ToUserName>
      <FromUserName><![CDATA[zhangsan]]></FromUserName>
      <CreateTime>1735657200</CreateTime>
      <MsgType><![CDATA[link]]></MsgType>
      <Title><![CDATA[Lucide Icons]]></Title>
      <Description><![CDATA[Clean SVG icons]]></Description>
      <Url><![CDATA[https://lucide.dev]]></Url>
    </xml>`;
    const parsedLink = parseWeComXml(linkXml);
    expect(parsedLink.msgType).toBe("link");
    expect(parsedLink.title).toBe("Lucide Icons");
    expect(parsedLink.url).toBe("https://lucide.dev");
  });

  it("escapes ]]> inside CDATA when building passive replies", () => {
    const reply = buildTextReplyXml({
      toUser: "user1",
      fromUser: "corp1",
      createTime: 1735657200,
      content: "test ]]> value",
    });
    expect(reply).toContain("<MsgType><![CDATA[text]]></MsgType>");
    expect(reply).toContain("]]]]><![CDATA[>");
  });
});

describe("URL extraction and Pebble Markdown formatting", () => {
  it("extracts URL and trailing/leading user note", () => {
    const res = extractUrlAndNote("这个图标库不错 https://lucide.dev/icons，前端必备");
    expect(res.url).toBe("https://lucide.dev/icons");
    expect(res.note).toBe("这个图标库不错，前端必备");
  });

  it("generates UTC item ID and matching vault paths", () => {
    const fixedDate = new Date("2026-12-31T15:00:00Z");
    const id = generateItemId(fixedDate);
    expect(id).toMatch(/^20261231150000-[0-9a-f]{6}$/);

    const paths = getItemPaths(id, fixedDate, "png");
    expect(paths.itemPath).toBe(`items/2026/12/${id}.md`);
    expect(paths.assetPath).toBe(`assets/2026/12/${id}.png`);
  });

  it("escapes quotes, colons, backslashes, and newlines in YAML frontmatter", () => {
    expect(escapeYamlString('a "b": c\\d\ne')).toBe('"a \\"b\\": c\\\\d\\ne"');

    const md = formatPebbleMarkdown({
      id: "20261231150000-a1b2c3",
      type: "website",
      title: 'Lucide: "Icons" \\ Pro',
      url: "https://lucide.dev",
      summary: "第一行摘要\n第二行摘要",
      useCases: ["前端 UI 界面开发找图标"],
      tags: ["图标", "前端"],
      image: "assets/2026/12/20261231150000-a1b2c3.png",
      source: "wecom",
      status: "ready",
      createdAt: "2026-12-31T15:00:00Z",
      updatedAt: "2026-12-31T15:00:05Z",
      note: "用户随手记的备注",
      content: "抓取的正文摘要",
    });

    expect(md).toContain('id: "20261231150000-a1b2c3"');
    expect(md).toContain('type: "website"');
    expect(md).toContain('title: "Lucide: \\"Icons\\" \\\\ Pro"');
    expect(md).toContain('summary: "第一行摘要\\n第二行摘要"');
    expect(md).toContain("use_cases:\n  - \"前端 UI 界面开发找图标\"");
    expect(md).toContain("tags:\n  - \"图标\"\n  - \"前端\"");
    expect(md).toContain('image: "assets/2026/12/20261231150000-a1b2c3.png"');
    expect(md).toContain('source: "wecom"');
    expect(md).toContain('status: "ready"');
    expect(md).toContain("## Note\n用户随手记的备注");
    expect(md).toContain("## Content\n抓取的正文摘要");
  });
});

describe("Cloudflare Worker endpoints", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("responds to GET /health", async () => {
    const { ctx } = createMockCtx();
    const res = await worker.fetch(
      new Request("https://bot.example.com/health"),
      createTestEnv(),
      ctx
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, service: "pebble-wecom-bot" });
  });

  it("verifies GET /wecom/callback and returns decrypted echostr", async () => {
    const env = createTestEnv();
    const { ctx } = createMockCtx();
    const plainEcho = "hello_wecom_verify_123";
    const echostr = await encryptWeComMessage(
      TEST_AES_KEY,
      TEST_CORP_ID,
      plainEcho
    );
    const timestamp = "1735657200";
    const nonce = "abc";
    const sig = await generateSignature(TEST_TOKEN, timestamp, nonce, echostr);

    const url = new URL("https://bot.example.com/wecom/callback");
    url.searchParams.set("msg_signature", sig);
    url.searchParams.set("timestamp", timestamp);
    url.searchParams.set("nonce", nonce);
    url.searchParams.set("echostr", echostr);

    const res = await worker.fetch(new Request(url.toString()), env, ctx);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(plainEcho);
  });

  it("handles POST text callback with immediate encrypted reply and background GitHub commit", async () => {
    const env = createTestEnv();
    const { ctx, promises } = createMockCtx();
    const githubCommits: Array<{ url: string; content: string }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const targetUrl = String(input);
      if (targetUrl === "https://lucide.dev") {
        return new Response(
          "<html><head><title>Lucide</title><meta name='description' content='Open-source icons'/></head><body><p>Beautiful icons for web apps.</p></body></html>",
          { status: 200, headers: { "Content-Type": "text/html" } }
        );
      }
      if (targetUrl.includes("/chat/completions")) {
        return Response.json({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  itemType: "website",
                  title: "Lucide Icons",
                  summary: "开源简洁 SVG 图标库。",
                  useCases: ["前端 UI 开发"],
                  tags: ["图标", "前端"],
                }),
              },
            },
          ],
        });
      }
      if (targetUrl.startsWith("https://api.github.com/repos/")) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        githubCommits.push({
          url: targetUrl,
          content: decodeBase64Utf8(body.content),
        });
        return Response.json({ content: { path: "ok" } }, { status: 201 });
      }
      return new Response("unexpected", { status: 500 });
    });

    const incomingPlain = `<xml>
      <ToUserName><![CDATA[${TEST_CORP_ID}]]></ToUserName>
      <FromUserName><![CDATA[alice]]></FromUserName>
      <CreateTime>1735657200</CreateTime>
      <MsgType><![CDATA[text]]></MsgType>
      <Content><![CDATA[https://lucide.dev 好用图标库]]></Content>
    </xml>`;
    const encrypted = await encryptWeComMessage(
      TEST_AES_KEY,
      TEST_CORP_ID,
      incomingPlain
    );
    const timestamp = "1735657200";
    const nonce = "xyz";
    const sig = await generateSignature(TEST_TOKEN, timestamp, nonce, encrypted);
    const bodyXml = buildEncryptedReplyXml({
      encrypt: encrypted,
      signature: sig,
      timestamp,
      nonce,
    });

    const url = new URL("https://bot.example.com/wecom/callback");
    url.searchParams.set("msg_signature", sig);
    url.searchParams.set("timestamp", timestamp);
    url.searchParams.set("nonce", nonce);

    const res = await worker.fetch(
      new Request(url.toString(), { method: "POST", body: bodyXml }),
      env,
      ctx
    );

    expect(res.status).toBe(200);
    const replyOuter = parseWeComXml(await res.text());
    expect(replyOuter.encrypt).toBeTruthy();

    const decryptedReply = await decryptWeComMessage(
      TEST_AES_KEY,
      TEST_CORP_ID,
      replyOuter.encrypt!
    );
    expect(decryptedReply).toContain("已收进 Pebble");

    // Wait for ctx.waitUntil background task
    await Promise.all(promises);

    expect(githubCommits).toHaveLength(1);
    expect(githubCommits[0].url).toContain(
      "api.github.com/repos/demo/pebble-vault/contents/items/"
    );
    expect(githubCommits[0].content).toContain('title: "Lucide Icons"');
    expect(githubCommits[0].content).toContain('url: "https://lucide.dev"');
    expect(githubCommits[0].content).toContain("好用图标库");
  });

  it("handles POST image callback, commits image asset + markdown, and falls back gracefully when AI fails", async () => {
    const env = createTestEnv();
    const { ctx, promises } = createMockCtx();
    const githubCommits: Array<{ url: string; body: Record<string, string> }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const targetUrl = String(input);
      if (targetUrl.startsWith("https://wecom.example.com/img.png")) {
        return new Response(new Uint8Array([137, 80, 78, 71]), {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }
      if (targetUrl.includes("/chat/completions")) {
        return new Response("upstream error", { status: 500 });
      }
      if (targetUrl.startsWith("https://api.github.com/repos/")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, string>;
        githubCommits.push({ url: targetUrl, body });
        return Response.json({}, { status: 201 });
      }
      return new Response("unexpected", { status: 500 });
    });

    const incomingPlain = `<xml>
      <ToUserName><![CDATA[${TEST_CORP_ID}]]></ToUserName>
      <FromUserName><![CDATA[alice]]></FromUserName>
      <CreateTime>1735657200</CreateTime>
      <MsgType><![CDATA[image]]></MsgType>
      <PicUrl><![CDATA[https://wecom.example.com/img.png]]></PicUrl>
      <MediaId><![CDATA[media_123]]></MediaId>
    </xml>`;
    const encrypted = await encryptWeComMessage(
      TEST_AES_KEY,
      TEST_CORP_ID,
      incomingPlain
    );
    const timestamp = "1735657201";
    const nonce = "img1";
    const sig = await generateSignature(TEST_TOKEN, timestamp, nonce, encrypted);

    const url = new URL("https://bot.example.com/wecom/callback");
    url.searchParams.set("msg_signature", sig);
    url.searchParams.set("timestamp", timestamp);
    url.searchParams.set("nonce", nonce);

    const res = await worker.fetch(
      new Request(url.toString(), {
        method: "POST",
        body: buildEncryptedReplyXml({
          encrypt: encrypted,
          signature: sig,
          timestamp,
          nonce,
        }),
      }),
      env,
      ctx
    );

    expect(res.status).toBe(200);
    await Promise.all(promises);

    // First commit: image asset, second commit: markdown item
    expect(githubCommits).toHaveLength(2);
    expect(githubCommits[0].url).toContain("/contents/assets/");
    expect(githubCommits[0].url).toMatch(/\.png$/);
    expect(githubCommits[1].url).toContain("/contents/items/");
    const md = decodeBase64Utf8(githubCommits[1].body.content);
    expect(md).toContain('type: "image"');
    expect(md).toContain('source: "wecom"');
    expect(md).toContain('image: "assets/');
  });
});
