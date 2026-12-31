use crate::models::{normalize_item_type, AppConfig, PebbleItem};
use reqwest::Client;
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnrichResult {
    #[serde(alias = "type", alias = "item_type", default = "default_enrich_type")]
    pub item_type: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub summary: String,
    #[serde(alias = "use_cases", default)]
    pub use_cases: Vec<String>,
    #[serde(default)]
    pub tags: Vec<String>,
}

fn default_enrich_type() -> String {
    "snippet".to_string()
}

fn endpoint_url(base_url: &str, path: &str) -> String {
    let base = base_url.trim().trim_end_matches('/');
    let p = path.trim_start_matches('/');
    format!("{base}/{p}")
}

fn build_client(timeout_secs: u64) -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| format!("Failed to build AI HTTP client: {e}"))
}

/// Strip markdown code fences (```json ... ```) and locate the outermost JSON object.
pub fn extract_json_object(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let without_fence = if trimmed.starts_with("```") {
        let after_first = trimmed.find('\n').map(|i| &trimmed[i + 1..]).unwrap_or(trimmed);
        if let Some(end_idx) = after_first.rfind("```") {
            after_first[..end_idx].trim()
        } else {
            after_first.trim()
        }
    } else {
        trimmed
    };

    let start = without_fence
        .find('{')
        .ok_or_else(|| "AI response did not contain a JSON object".to_string())?;

    let mut depth = 0usize;
    let mut in_string = false;
    let mut escaped = false;
    for (offset, ch) in without_fence[start..].char_indices() {
        if in_string {
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_string = false;
            }
            continue;
        }
        match ch {
            '"' => in_string = true,
            '{' => depth += 1,
            '}' => {
                depth -= 1;
                if depth == 0 {
                    let end = start + offset + 1;
                    return Ok(without_fence[start..end].to_string());
                }
            }
            _ => {}
        }
    }

    Err("Unbalanced JSON object in AI response".to_string())
}

pub fn parse_enrich_response(raw: &str) -> Result<EnrichResult, String> {
    let json_str = extract_json_object(raw)?;
    let mut parsed: EnrichResult = serde_json::from_str(&json_str)
        .map_err(|e| format!("Failed to parse AI enrich JSON: {e}"))?;
    parsed.item_type = normalize_item_type(&parsed.item_type);
    parsed.title = parsed.title.trim().to_string();
    parsed.summary = parsed.summary.trim().to_string();
    parsed.tags = parsed
        .tags
        .into_iter()
        .map(|t| t.trim().trim_start_matches('#').to_string())
        .filter(|t| !t.is_empty())
        .take(6)
        .collect();
    parsed.use_cases = parsed
        .use_cases
        .into_iter()
        .map(|u| u.trim().to_string())
        .filter(|u| !u.is_empty())
        .take(5)
        .collect();
    Ok(parsed)
}

async fn chat_completion(
    base_url: &str,
    api_key: &str,
    model: &str,
    messages: Value,
    temperature: f64,
    max_tokens: Option<u32>,
) -> Result<String, String> {
    if api_key.trim().is_empty() {
        return Err("AI API key is not configured".to_string());
    }
    if base_url.trim().is_empty() {
        return Err("AI API base URL is not configured".to_string());
    }
    let client = build_client(45)?;
    let url = endpoint_url(base_url, "chat/completions");

    let mut payload = json!({
        "model": model.trim(),
        "messages": messages,
        "temperature": temperature
    });
    if let Some(mt) = max_tokens {
        payload["max_tokens"] = json!(mt);
    }

    let resp = client
        .post(&url)
        .bearer_auth(api_key.trim())
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("AI request failed: {e}"))?;

    let status = resp.status();
    let text = resp
        .text()
        .await
        .map_err(|e| format!("Failed to read AI response: {e}"))?;

    if !status.is_success() {
        let preview: String = text.chars().take(300).collect();
        return Err(format!("AI API returned HTTP {status}: {preview}"));
    }

    let parsed: Value =
        serde_json::from_str(&text).map_err(|e| format!("Invalid AI JSON response: {e}"))?;

    let content = parsed
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "AI response missing choices[0].message.content".to_string())?;

    Ok(content.trim().to_string())
}

pub async fn enrich_item(
    config: &AppConfig,
    item: &PebbleItem,
    image_data_url: Option<&str>,
) -> Result<EnrichResult, String> {
    let use_vision = image_data_url.is_some() && !config.vision_model.trim().is_empty();
    let model = if use_vision {
        config.vision_model.as_str()
    } else {
        config.chat_model.as_str()
    };

    let system_prompt = r#"你是 Pebble 个人知识收藏助手。请分析用户收藏的内容（网页、文章、软件、图片或文本片段），输出严格的 JSON 对象，不要附加任何解释或 Markdown 代码块：
{
  "itemType": "website | article | image | software | snippet",
  "title": "简短清晰的标题（保留专有名词原名）",
  "summary": "1-2 句话中文核心摘要，说明它是什么、核心亮点",
  "useCases": ["什么时候会用到它（1-3 条简短场景）"],
  "tags": ["2-5 个简洁检索标签，优先中文或常见英文技术词"]
}"#;

    let content_preview: String = item.content.chars().take(3500).collect();
    let text_prompt = format!(
        "当前类型提示: {}\nURL: {}\n当前标题: {}\n用户备注: {}\n抓取内容/正文:\n{}",
        item.item_type,
        item.url.as_deref().unwrap_or("(无)"),
        item.title,
        if item.note.trim().is_empty() {
            "(无)"
        } else {
            item.note.trim()
        },
        if content_preview.trim().is_empty() {
            "(无)"
        } else {
            content_preview.trim()
        }
    );

    let user_content = if use_vision {
        json!([
            { "type": "text", "text": text_prompt },
            { "type": "image_url", "image_url": { "url": image_data_url.unwrap() } }
        ])
    } else {
        json!(text_prompt)
    };

    let messages = json!([
        { "role": "system", "content": system_prompt },
        { "role": "user", "content": user_content }
    ]);

    let raw = chat_completion(
        &config.chat_api_base_url,
        &config.chat_api_key,
        model,
        messages,
        0.2,
        Some(700),
    )
    .await?;

    parse_enrich_response(&raw)
}

pub async fn embed_text(config: &AppConfig, text: &str) -> Option<Vec<f32>> {
    if !config.embedding_enabled {
        return None;
    }
    let base_url = if config.embedding_api_base_url.trim().is_empty() {
        &config.chat_api_base_url
    } else {
        &config.embedding_api_base_url
    };
    let api_key = if config.embedding_api_key.trim().is_empty() {
        &config.chat_api_key
    } else {
        &config.embedding_api_key
    };
    let model = if config.embedding_model.trim().is_empty() {
        "text-embedding-3-small"
    } else {
        config.embedding_model.trim()
    };

    if base_url.trim().is_empty() || api_key.trim().is_empty() || text.trim().is_empty() {
        return None;
    }

    let input: String = text.chars().take(4000).collect();
    let client = build_client(20).ok()?;
    let url = endpoint_url(base_url, "embeddings");
    let resp = client
        .post(&url)
        .bearer_auth(api_key.trim())
        .json(&json!({
            "model": model,
            "input": input
        }))
        .send()
        .await
        .ok()?;

    if !resp.status().is_success() {
        return None;
    }
    let body: Value = resp.json().await.ok()?;
    let arr = body.pointer("/data/0/embedding")?.as_array()?;
    let vec: Vec<f32> = arr
        .iter()
        .filter_map(|v| v.as_f64().map(|f| f as f32))
        .collect();
    if vec.is_empty() {
        None
    } else {
        Some(vec)
    }
}

pub async fn ask_ai(
    config: &AppConfig,
    question: &str,
    sources: &[PebbleItem],
) -> Result<String, String> {
    if config.chat_api_key.trim().is_empty() {
        return Ok(format!(
            "尚未配置 AI API Key（请前往设置 → AI 模型填写）。根据本地检索，为你找到 {} 条相关收藏，请查看下方来源卡片。",
            sources.len()
        ));
    }

    let mut context = String::new();
    for (idx, item) in sources.iter().enumerate() {
        let content_snip: String = item.content.chars().take(400).collect();
        context.push_str(&format!(
            "[{}] 标题: {} | 类型: {} | URL: {}\n摘要: {}\n适用场景: {}\n标签: {}\n备注: {}\n内容节选: {}\n\n",
            idx + 1,
            item.title,
            item.item_type,
            item.url.as_deref().unwrap_or("无"),
            item.summary,
            item.use_cases.join("；"),
            item.tags.join(", "),
            item.note,
            content_snip
        ));
    }

    let system_prompt = "你是 Pebble 个人收藏夹的问答助手。请严格基于用户提供的收藏记录回答问题，用简洁友好的中文作答，并用 [1]、[2] 标注引用的收藏编号。如果收藏中没有直接匹配的条目，请坦诚说明并给出最接近的推荐。";
    let user_prompt = format!("用户问题：{question}\n\n检索到的相关收藏：\n{context}");

    let messages = json!([
        { "role": "system", "content": system_prompt },
        { "role": "user", "content": user_prompt }
    ]);

    chat_completion(
        &config.chat_api_base_url,
        &config.chat_api_key,
        &config.chat_model,
        messages,
        0.3,
        Some(800),
    )
    .await
}

pub async fn test_connection(base_url: &str, api_key: &str, model: &str) -> Result<String, String> {
    let messages = json!([
        { "role": "user", "content": "请回复 OK 表示连接正常。" }
    ]);
    chat_completion(base_url, api_key, model, messages, 0.0, Some(32)).await
}

pub fn item_embedding_text(item: &PebbleItem) -> String {
    format!(
        "{}\n{}\n{}\n{}\n{}\n{}",
        item.title,
        item.summary,
        item.use_cases.join(" "),
        item.tags.join(" "),
        item.note,
        item.content.chars().take(1500).collect::<String>()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_and_parses_fenced_json() {
        let raw = r##"好的，下面是分析结果：
```json
{
  "itemType": "website",
  "title": "Lucide Icons",
  "summary": "开源简洁的 SVG 图标库 {支持 React}。",
  "useCases": ["前端界面图标设计"],
  "tags": ["#图标", "前端", "SVG"]
}
```
希望对你有帮助！"##;
        let res = parse_enrich_response(raw).expect("should parse fenced JSON");
        assert_eq!(res.item_type, "website");
        assert_eq!(res.title, "Lucide Icons");
        assert!(res.summary.contains("{支持 React}"));
        assert_eq!(res.use_cases, vec!["前端界面图标设计"]);
        assert_eq!(res.tags, vec!["图标", "前端", "SVG"]);
    }

    #[test]
    fn handles_plain_json_with_snake_case_aliases() {
        let raw = r#"{"type":"invalid_type","title":"Test","summary":"Desc","use_cases":["A"],"tags":["t1"]}"#;
        let res = parse_enrich_response(raw).expect("should parse");
        assert_eq!(res.item_type, "snippet");
        assert_eq!(res.use_cases, vec!["A"]);
    }

    #[test]
    fn endpoint_url_trims_slashes() {
        assert_eq!(
            endpoint_url("https://api.openai.com/v1///", "/chat/completions"),
            "https://api.openai.com/v1/chat/completions"
        );
    }
}
