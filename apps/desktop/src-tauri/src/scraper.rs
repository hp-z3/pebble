use reqwest::Client;
use scraper::{Html, Selector};
use std::time::Duration;
use url::Url;

const MAX_BODY_CHARS: usize = 6000;
const USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Pebble/0.1";

#[derive(Debug, Clone, Default)]
pub struct ScrapedPage {
    pub title: Option<String>,
    pub description: Option<String>,
    pub image: Option<String>,
    pub text: String,
}

fn meta_content(doc: &Html, selector_str: &str) -> Option<String> {
    let sel = Selector::parse(selector_str).ok()?;
    for el in doc.select(&sel) {
        if let Some(val) = el.value().attr("content") {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

fn resolve_url(base: &str, raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return Some(trimmed.to_string());
    }
    let base_url = Url::parse(base).ok()?;
    base_url.join(trimmed).ok().map(|u| u.to_string())
}

fn truncate_chars(input: &str, max_chars: usize) -> String {
    let mut chars = input.chars();
    let truncated: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{truncated}...")
    } else {
        truncated
    }
}

fn collapse_whitespace(input: &str) -> String {
    let mut out = String::with_capacity(input.len().min(MAX_BODY_CHARS + 64));
    let mut last_was_space = true;
    for ch in input.chars() {
        if ch.is_whitespace() {
            if !last_was_space {
                out.push(' ');
                last_was_space = true;
            }
        } else {
            out.push(ch);
            last_was_space = false;
        }
    }
    out.trim().to_string()
}

fn extract_readable_text(doc: &Html) -> String {
    let skip_tags = [
        "script", "style", "noscript", "svg", "nav", "footer", "header", "aside", "iframe",
    ];
    let root_selectors = ["article", "main", "body"];

    let mut chosen = None;
    for sel_str in root_selectors {
        if let Ok(sel) = Selector::parse(sel_str) {
            if let Some(el) = doc.select(&sel).next() {
                chosen = Some(el);
                break;
            }
        }
    }

    let mut buf = String::new();
    if let Some(root) = chosen {
        collect_text(root, &skip_tags, &mut buf);
    } else {
        for text in doc.root_element().text() {
            buf.push_str(text);
            buf.push(' ');
        }
    }
    let collapsed = collapse_whitespace(&buf);
    truncate_chars(&collapsed, MAX_BODY_CHARS)
}

fn collect_text(node: scraper::ElementRef<'_>, skip_tags: &[&str], out: &mut String) {
    use scraper::Node;
    for child in node.children() {
        match child.value() {
            Node::Text(t) => {
                out.push_str(t.text.as_ref());
                out.push(' ');
            }
            Node::Element(el) => {
                let tag = el.name().to_ascii_lowercase();
                if skip_tags.contains(&tag.as_str()) {
                    continue;
                }
                if let Some(el_ref) = scraper::ElementRef::wrap(child) {
                    collect_text(el_ref, skip_tags, out);
                }
            }
            _ => {}
        }
    }
}

pub fn parse_html(html: &str, base_url: &str) -> ScrapedPage {
    let doc = Html::parse_document(html);

    let title = meta_content(&doc, r#"meta[property="og:title"]"#)
        .or_else(|| meta_content(&doc, r#"meta[name="twitter:title"]"#))
        .or_else(|| {
            let sel = Selector::parse("title").ok()?;
            let t = doc.select(&sel).next()?.text().collect::<String>();
            let collapsed = collapse_whitespace(&t);
            if collapsed.is_empty() {
                None
            } else {
                Some(collapsed)
            }
        });

    let description = meta_content(&doc, r#"meta[property="og:description"]"#)
        .or_else(|| meta_content(&doc, r#"meta[name="twitter:description"]"#))
        .or_else(|| meta_content(&doc, r#"meta[name="description"]"#));

    let image = meta_content(&doc, r#"meta[property="og:image"]"#)
        .or_else(|| meta_content(&doc, r#"meta[name="twitter:image"]"#))
        .and_then(|raw| resolve_url(base_url, &raw));

    let text = extract_readable_text(&doc);

    ScrapedPage {
        title,
        description,
        image,
        text,
    }
}

pub async fn fetch_and_parse(raw_url: &str) -> Result<ScrapedPage, String> {
    let parsed = Url::parse(raw_url).map_err(|e| format!("Invalid URL: {e}"))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Only http/https URLs can be scraped".to_string());
    }

    let client = Client::builder()
        .timeout(Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::limited(5))
        .user_agent(USER_AGENT)
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {e}"))?;

    let resp = client
        .get(parsed.clone())
        .send()
        .await
        .map_err(|e| format!("Failed to fetch URL: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("HTTP error {}", resp.status()));
    }

    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    if !content_type.is_empty()
        && !content_type.contains("text/html")
        && !content_type.contains("application/xhtml")
        && !content_type.contains("text/plain")
    {
        return Ok(ScrapedPage {
            title: parsed.path_segments().and_then(|mut s| s.next_back()).map(|s| s.to_string()),
            description: Some(format!("Non-HTML resource ({content_type})")),
            image: if content_type.starts_with("image/") {
                Some(parsed.to_string())
            } else {
                None
            },
            text: String::new(),
        });
    }

    let body = resp
        .text()
        .await
        .map_err(|e| format!("Failed to read response body: {e}"))?;

    if content_type.contains("text/plain") {
        return Ok(ScrapedPage {
            title: None,
            description: None,
            image: None,
            text: truncate_chars(&collapse_whitespace(&body), MAX_BODY_CHARS),
        });
    }

    Ok(parse_html(&body, parsed.as_str()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_og_meta_and_strips_boilerplate() {
        let html = r#"
        <!doctype html>
        <html>
          <head>
            <title>Fallback Title</title>
            <meta property="og:title" content="Pebble 知识库" />
            <meta name="description" content="个人 AI 收藏工具" />
            <meta property="og:image" content="/assets/cover.png" />
            <style>.hidden { display: none; }</style>
            <script>console.log("secret noise");</script>
          </head>
          <body>
            <nav>Home About Pricing</nav>
            <main>
              <article>
                <h1>欢迎使用 Pebble</h1>
                <p>这是一个基于 Git 的轻量个人收藏夹。</p>
                <script>alert("ignore me");</script>
              </article>
            </main>
            <footer>Copyright 2026</footer>
          </body>
        </html>
        "#;
        let page = parse_html(html, "https://pebble.dev/docs/intro");
        assert_eq!(page.title.as_deref(), Some("Pebble 知识库"));
        assert_eq!(page.description.as_deref(), Some("个人 AI 收藏工具"));
        assert_eq!(
            page.image.as_deref(),
            Some("https://pebble.dev/assets/cover.png")
        );
        assert!(page.text.contains("欢迎使用 Pebble"));
        assert!(page.text.contains("轻量个人收藏夹"));
        assert!(!page.text.contains("secret noise"));
        assert!(!page.text.contains("ignore me"));
        assert!(!page.text.contains("Home About Pricing"));
        assert!(!page.text.contains("Copyright 2026"));
    }

    #[test]
    fn truncates_long_text_on_char_boundaries() {
        let long_cjk = "收藏".repeat(4000);
        let html = format!("<html><body><p>{long_cjk}</p></body></html>");
        let page = parse_html(&html, "https://example.com");
        assert!(page.text.chars().count() <= MAX_BODY_CHARS + 3);
        assert!(page.text.ends_with("..."));
    }
}
