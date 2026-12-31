import type { WeComMessage } from "./types";

function escapeCdata(value: string): string {
  return value.replace(/\]\]>/g, "]]]]><![CDATA[>");
}

/**
 * Extracts a single XML tag's value from flat WeCom XML.
 * Supports both `<Tag><![CDATA[...]]></Tag>` and `<Tag>value</Tag>`.
 */
export function extractXmlTag(xml: string, tag: string): string | undefined {
  const cdataRegex = new RegExp(
    `<${tag}>\\s*<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>\\s*</${tag}>`
  );
  const cdataMatch = xml.match(cdataRegex);
  if (cdataMatch) {
    return cdataMatch[1];
  }

  const plainRegex = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`);
  const plainMatch = xml.match(plainRegex);
  if (plainMatch) {
    return plainMatch[1].trim();
  }

  return undefined;
}

export function parseWeComXml(xml: string): WeComMessage {
  return {
    toUserName: extractXmlTag(xml, "ToUserName") ?? "",
    fromUserName: extractXmlTag(xml, "FromUserName") ?? "",
    createTime: extractXmlTag(xml, "CreateTime") ?? "",
    msgType: extractXmlTag(xml, "MsgType") ?? "",
    content: extractXmlTag(xml, "Content"),
    msgId: extractXmlTag(xml, "MsgId"),
    agentId: extractXmlTag(xml, "AgentID"),
    encrypt: extractXmlTag(xml, "Encrypt"),
    title: extractXmlTag(xml, "Title"),
    description: extractXmlTag(xml, "Description"),
    url: extractXmlTag(xml, "Url"),
    picUrl: extractXmlTag(xml, "PicUrl"),
    mediaId: extractXmlTag(xml, "MediaId"),
  };
}

export function buildTextReplyXml(params: {
  toUser: string;
  fromUser: string;
  createTime: number;
  content: string;
}): string {
  return [
    "<xml>",
    `<ToUserName><![CDATA[${escapeCdata(params.toUser)}]]></ToUserName>`,
    `<FromUserName><![CDATA[${escapeCdata(params.fromUser)}]]></FromUserName>`,
    `<CreateTime>${params.createTime}</CreateTime>`,
    "<MsgType><![CDATA[text]]></MsgType>",
    `<Content><![CDATA[${escapeCdata(params.content)}]]></Content>`,
    "</xml>",
  ].join("\n");
}

export function buildEncryptedReplyXml(params: {
  encrypt: string;
  signature: string;
  timestamp: string;
  nonce: string;
}): string {
  return [
    "<xml>",
    `<Encrypt><![CDATA[${escapeCdata(params.encrypt)}]]></Encrypt>`,
    `<MsgSignature><![CDATA[${escapeCdata(params.signature)}]]></MsgSignature>`,
    `<TimeStamp>${params.timestamp}</TimeStamp>`,
    `<Nonce><![CDATA[${escapeCdata(params.nonce)}]]></Nonce>`,
    "</xml>",
  ].join("\n");
}
