use crate::models::{normalize_item_type, PebbleItem};
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use chrono::{DateTime, Utc};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};

/// YAML frontmatter schema shared 1:1 with the WeCom Cloudflare Worker bot.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Frontmatter {
    id: String,
    #[serde(rename = "type", default = "default_type")]
    item_type: String,
    #[serde(default)]
    title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    url: Option<String>,
    #[serde(default)]
    summary: String,
    #[serde(default)]
    use_cases: Vec<String>,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    image: Option<String>,
    #[serde(default = "default_source")]
    source: String,
    #[serde(default = "default_status")]
    status: String,
    #[serde(default)]
    created_at: String,
    #[serde(default)]
    updated_at: String,
}

fn default_type() -> String {
    "snippet".to_string()
}
fn default_source() -> String {
    "desktop".to_string()
}
fn default_status() -> String {
    "ready".to_string()
}

pub fn generate_item_id(now: DateTime<Utc>) -> String {
    let mut bytes = [0u8; 3];
    rand::thread_rng().fill_bytes(&mut bytes);
    let hex = format!("{:02x}{:02x}{:02x}", bytes[0], bytes[1], bytes[2]);
    format!("{}-{hex}", now.format("%Y%m%d%H%M%S"))
}

pub fn is_safe_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 80
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn is_safe_relative_path(rel: &str) -> bool {
    let path = Path::new(rel);
    if path.is_absolute() {
        return false;
    }
    path.components()
        .all(|c| matches!(c, Component::Normal(_)))
}

fn year_month_from_iso(iso: &str) -> (String, String) {
    if let Ok(dt) = DateTime::parse_from_rfc3339(iso) {
        let utc = dt.with_timezone(&Utc);
        return (utc.format("%Y").to_string(), utc.format("%m").to_string());
    }
    let now = Utc::now();
    (now.format("%Y").to_string(), now.format("%m").to_string())
}

pub fn item_rel_path(id: &str, created_at: &str) -> String {
    let (year, month) = year_month_from_iso(created_at);
    format!("items/{year}/{month}/{id}.md")
}

pub fn item_file_path(vault: &Path, id: &str, created_at: &str) -> PathBuf {
    vault.join(item_rel_path(id, created_at))
}

pub fn normalize_image_ext(ext: Option<&str>, data_url_prefix: Option<&str>) -> String {
    let candidate = ext
        .map(|s| s.trim().trim_start_matches('.').to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            let p = data_url_prefix?.to_ascii_lowercase();
            if p.contains("image/jpeg") || p.contains("image/jpg") {
                Some("jpg".to_string())
            } else if p.contains("image/webp") {
                Some("webp".to_string())
            } else if p.contains("image/gif") {
                Some("gif".to_string())
            } else if p.contains("image/svg") {
                Some("svg".to_string())
            } else {
                Some("png".to_string())
            }
        })
        .unwrap_or_else(|| "png".to_string());

    match candidate.as_str() {
        "jpeg" => "jpg".to_string(),
        "png" | "jpg" | "webp" | "gif" | "svg" => candidate,
        _ => "png".to_string(),
    }
}

pub fn mime_from_path(path: &str) -> &'static str {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else if lower.ends_with(".gif") {
        "image/gif"
    } else if lower.ends_with(".svg") {
        "image/svg+xml"
    } else {
        "image/png"
    }
}

/// Decodes raw base64 or a `data:image/...;base64,...` URI and writes it under
/// `<vault>/assets/YYYY/MM/<id>.<ext>`. Returns the relative vault path.
pub fn save_image_base64(
    vault: &Path,
    id: &str,
    created_at: &str,
    raw_base64: &str,
    ext_hint: Option<&str>,
) -> Result<String, String> {
    if !is_safe_id(id) {
        return Err("Invalid item id".to_string());
    }
    let trimmed = raw_base64.trim();
    let (prefix, b64_payload) = if let Some(comma_idx) = trimmed.find(',') {
        if trimmed[..comma_idx].starts_with("data:") {
            (Some(&trimmed[..comma_idx]), trimmed[comma_idx + 1..].trim())
        } else {
            (None, trimmed)
        }
    } else {
        (None, trimmed)
    };

    let cleaned: String = b64_payload
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect();
    let bytes = BASE64_STANDARD
        .decode(cleaned)
        .map_err(|e| format!("Invalid image base64: {e}"))?;

    let ext = normalize_image_ext(ext_hint, prefix);
    let (year, month) = year_month_from_iso(created_at);
    let rel = format!("assets/{year}/{month}/{id}.{ext}");
    let abs = vault.join(&rel);
    if let Some(parent) = abs.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create assets directory: {e}"))?;
    }
    fs::write(&abs, &bytes).map_err(|e| format!("Failed to write image asset: {e}"))?;
    Ok(rel)
}

pub fn serialize_item_markdown(item: &PebbleItem) -> Result<String, String> {
    let fm = Frontmatter {
        id: item.id.clone(),
        item_type: normalize_item_type(&item.item_type),
        title: item.title.clone(),
        url: item.url.as_ref().filter(|s| !s.trim().is_empty()).cloned(),
        summary: item.summary.clone(),
        use_cases: item.use_cases.clone(),
        tags: item.tags.clone(),
        image: item
            .image
            .as_ref()
            .filter(|s| !s.trim().is_empty())
            .cloned(),
        source: if item.source.trim().is_empty() {
            "desktop".to_string()
        } else {
            item.source.clone()
        },
        status: if item.status.trim().is_empty() {
            "ready".to_string()
        } else {
            item.status.clone()
        },
        created_at: item.created_at.clone(),
        updated_at: item.updated_at.clone(),
    };

    let yaml = serde_yaml::to_string(&fm)
        .map_err(|e| format!("Failed to serialize frontmatter YAML: {e}"))?;
    let yaml_trimmed = yaml.trim_end();

    let note = item.note.trim();
    let content = item.content.trim();

    let mut out = format!("---\n{yaml_trimmed}\n---\n");
    out.push_str("\n## Note\n");
    if !note.is_empty() {
        out.push_str(note);
        out.push('\n');
    }
    out.push_str("\n## Content\n");
    if !content.is_empty() {
        out.push_str(content);
        out.push('\n');
    }
    Ok(out)
}

pub fn parse_item_markdown(raw: &str) -> Result<PebbleItem, String> {
    let normalized = raw.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let rest = normalized
        .strip_prefix("---\n")
        .ok_or_else(|| "Missing opening YAML frontmatter delimiter '---'".to_string())?;

    let (yaml_part, body_part) = if let Some(idx) = rest.find("\n---\n") {
        (&rest[..idx], &rest[idx + 5..])
    } else if let Some(stripped) = rest.strip_suffix("\n---") {
        (stripped, "")
    } else {
        return Err("Missing closing YAML frontmatter delimiter '---'".to_string());
    };

    let fm: Frontmatter = serde_yaml::from_str(yaml_part)
        .map_err(|e| format!("Failed to parse YAML frontmatter: {e}"))?;

    let (note, content) = parse_body_sections(body_part);
    let now_iso = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);

    Ok(PebbleItem {
        id: fm.id,
        item_type: normalize_item_type(&fm.item_type),
        title: fm.title,
        url: fm.url.filter(|s| !s.trim().is_empty()),
        summary: fm.summary,
        use_cases: fm.use_cases,
        tags: fm.tags,
        image: fm.image.filter(|s| !s.trim().is_empty()),
        image_data_url: None,
        source: if fm.source == "wecom" {
            "wecom".to_string()
        } else {
            "desktop".to_string()
        },
        status: fm.status,
        note,
        content,
        created_at: if fm.created_at.is_empty() {
            now_iso.clone()
        } else {
            fm.created_at
        },
        updated_at: if fm.updated_at.is_empty() {
            now_iso
        } else {
            fm.updated_at
        },
    })
}

fn parse_body_sections(body: &str) -> (String, String) {
    let mut note_lines: Vec<&str> = Vec::new();
    let mut content_lines: Vec<&str> = Vec::new();
    let mut loose_lines: Vec<&str> = Vec::new();

    #[derive(Clone, Copy, PartialEq)]
    enum Section {
        None,
        Note,
        Content,
    }

    let mut current = Section::None;
    for line in body.lines() {
        let trimmed = line.trim();
        if trimmed.eq_ignore_ascii_case("## Note") {
            current = Section::Note;
            continue;
        }
        if trimmed.eq_ignore_ascii_case("## Content") {
            current = Section::Content;
            continue;
        }
        match current {
            Section::None => loose_lines.push(line),
            Section::Note => note_lines.push(line),
            Section::Content => content_lines.push(line),
        }
    }

    let note = note_lines.join("\n").trim().to_string();
    let mut content = content_lines.join("\n").trim().to_string();
    if content.is_empty() && note.is_empty() {
        content = loose_lines.join("\n").trim().to_string();
    }
    (note, content)
}

pub fn write_item(vault: &Path, item: &PebbleItem) -> Result<PathBuf, String> {
    if !is_safe_id(&item.id) {
        return Err("Invalid item id".to_string());
    }
    let path = item_file_path(vault, &item.id, &item.created_at);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create items directory: {e}"))?;
    }
    let md = serialize_item_markdown(item)?;
    fs::write(&path, md).map_err(|e| format!("Failed to write item markdown: {e}"))?;
    Ok(path)
}

pub fn attach_image_data_url(vault: &Path, item: &mut PebbleItem) {
    if item.image_data_url.is_some() {
        return;
    }
    let Some(img) = item.image.as_deref() else {
        return;
    };
    let trimmed = img.trim();
    if trimmed.is_empty() {
        return;
    }
    if trimmed.starts_with("data:") {
        item.image_data_url = Some(trimmed.to_string());
        return;
    }
    if trimmed.starts_with("assets/") && is_safe_relative_path(trimmed) {
        let abs = vault.join(trimmed);
        if let Ok(bytes) = fs::read(&abs) {
            let mime = mime_from_path(trimmed);
            let encoded = BASE64_STANDARD.encode(&bytes);
            item.image_data_url = Some(format!("data:{mime};base64,{encoded}"));
        }
    }
}

use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, Rgb, RgbImage};
use std::io::Cursor;

const THUMB_MAX_WIDTH: u32 = 640;
const THUMB_JPEG_QUALITY: u8 = 82;

fn thumbnail_cache_path(thumbs_dir: &Path, rel: &str) -> PathBuf {
    let safe_name = rel.replace(['/', '\\'], "_");
    thumbs_dir.join(format!("{safe_name}.jpg"))
}

fn flatten_to_rgb8(img: DynamicImage) -> RgbImage {
    if !img.color().has_alpha() {
        return img.to_rgb8();
    }
    let rgba = img.to_rgba8();
    let (w, h) = rgba.dimensions();
    let mut rgb = RgbImage::new(w, h);
    for (x, y, px) in rgba.enumerate_pixels() {
        let a = px[3] as u32;
        let inv = 255 - a;
        let r = ((px[0] as u32 * a + 255 * inv) / 255) as u8;
        let g = ((px[1] as u32 * a + 255 * inv) / 255) as u8;
        let b = ((px[2] as u32 * a + 255 * inv) / 255) as u8;
        rgb.put_pixel(x, y, Rgb([r, g, b]));
    }
    rgb
}

/// Attaches a cached static JPEG thumbnail (`<= 640px` wide, quality `82`) for fast list/search
/// rendering without decoding multi-megabyte animated GIFs on the masonry wall.
/// Falls back to `attach_image_data_url` for non-raster formats (e.g. SVG).
pub fn attach_thumbnail_data_url(vault: &Path, thumbs_dir: &Path, item: &mut PebbleItem) {
    if item.image_data_url.is_some() {
        return;
    }
    let Some(img_ref) = item.image.as_deref() else {
        return;
    };
    let trimmed = img_ref.trim().to_string();
    if trimmed.is_empty() {
        return;
    }
    if trimmed.starts_with("data:") {
        item.image_data_url = Some(trimmed);
        return;
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return;
    }
    if !trimmed.starts_with("assets/") || !is_safe_relative_path(&trimmed) {
        return;
    }

    let src = vault.join(&trimmed);
    if !src.exists() {
        return;
    }

    let cache_path = thumbnail_cache_path(thumbs_dir, &trimmed);
    let src_mtime = fs::metadata(&src).and_then(|m| m.modified()).ok();
    let cache_fresh = match (fs::metadata(&cache_path).and_then(|m| m.modified()).ok(), src_mtime) {
        (Some(cm), Some(sm)) => cm >= sm,
        (Some(_), None) => true,
        _ => false,
    };

    if cache_fresh {
        if let Ok(bytes) = fs::read(&cache_path) {
            if !bytes.is_empty() {
                let encoded = BASE64_STANDARD.encode(&bytes);
                item.image_data_url = Some(format!("data:image/jpeg;base64,{encoded}"));
                return;
            }
        }
    }

    // Cache miss: decode (first static frame for GIFs), resize if wider than 640px, encode JPEG.
    let decoded = match image::open(&src) {
        Ok(d) => d,
        Err(_) => {
            attach_image_data_url(vault, item);
            return;
        }
    };

    let resized = if decoded.width() > THUMB_MAX_WIDTH {
        let target_h = ((decoded.height() as u64 * THUMB_MAX_WIDTH as u64)
            / decoded.width() as u64)
            .max(1) as u32;
        decoded.resize_exact(THUMB_MAX_WIDTH, target_h, FilterType::Triangle)
    } else {
        decoded
    };

    let rgb = flatten_to_rgb8(resized);
    let mut buf = Cursor::new(Vec::new());
    let mut encoder = JpegEncoder::new_with_quality(&mut buf, THUMB_JPEG_QUALITY);
    if encoder
        .encode(
            rgb.as_raw(),
            rgb.width(),
            rgb.height(),
            image::ExtendedColorType::Rgb8,
        )
        .is_err()
    {
        attach_image_data_url(vault, item);
        return;
    }

    let jpeg_bytes = buf.into_inner();
    if fs::create_dir_all(thumbs_dir).is_ok() {
        let _ = fs::write(&cache_path, &jpeg_bytes);
    }

    let encoded = BASE64_STANDARD.encode(&jpeg_bytes);
    item.image_data_url = Some(format!("data:image/jpeg;base64,{encoded}"));
}

pub fn remove_cached_thumbnail(thumbs_dir: &Path, image_ref: &str) {
    let trimmed = image_ref.trim();
    if trimmed.starts_with("assets/") && is_safe_relative_path(trimmed) {
        let cache_path = thumbnail_cache_path(thumbs_dir, trimmed);
        if cache_path.exists() {
            let _ = fs::remove_file(cache_path);
        }
    }
}

pub fn read_image_data_url(vault: &Path, image_ref: &str) -> Option<String> {
    let trimmed = image_ref.trim();
    if trimmed.starts_with("data:") {
        return Some(trimmed.to_string());
    }
    if trimmed.starts_with("assets/") && is_safe_relative_path(trimmed) {
        let abs = vault.join(trimmed);
        if let Ok(bytes) = fs::read(&abs) {
            let mime = mime_from_path(trimmed);
            let encoded = BASE64_STANDARD.encode(&bytes);
            return Some(format!("data:{mime};base64,{encoded}"));
        }
    }
    None
}

pub fn delete_item_files(vault: &Path, item: &PebbleItem, file_path: Option<&str>) -> Result<(), String> {
    if let Some(fp) = file_path {
        let p = Path::new(fp);
        if p.exists() {
            fs::remove_file(p).map_err(|e| format!("Failed to remove markdown file: {e}"))?;
        }
    } else {
        let p = item_file_path(vault, &item.id, &item.created_at);
        if p.exists() {
            fs::remove_file(p).map_err(|e| format!("Failed to remove markdown file: {e}"))?;
        }
    }
    if let Some(img) = item.image.as_deref() {
        if img.starts_with("assets/") && is_safe_relative_path(img) {
            let abs = vault.join(img);
            if abs.exists() {
                let _ = fs::remove_file(abs);
            }
        }
    }
    Ok(())
}

/// Recursively scan `<vault>/items/**/*.md` and return parsed `(PebbleItem, file_path)` tuples.
pub fn scan_vault_items(vault: &Path) -> Result<Vec<(PebbleItem, PathBuf)>, String> {
    let items_dir = vault.join("items");
    if !items_dir.exists() {
        return Ok(Vec::new());
    }
    let mut results = Vec::new();
    let mut stack = vec![items_dir];
    while let Some(dir) = stack.pop() {
        let entries = match fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
            } else if path.extension().and_then(|e| e.to_str()) == Some("md") {
                if let Ok(raw) = fs::read_to_string(&path) {
                    if let Ok(item) = parse_item_markdown(&raw) {
                        results.push((item, path));
                    }
                }
            }
        }
    }
    results.sort_by(|a, b| b.0.created_at.cmp(&a.0.created_at));
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn markdown_round_trip_with_chinese_and_special_chars() {
        let item = PebbleItem {
            id: "20261231150000-a1b2c3".to_string(),
            item_type: "website".to_string(),
            title: "Lucide Icons: 简洁图标库 \"v1\"".to_string(),
            url: Some("https://lucide.dev/icons?q=star".to_string()),
            summary: "免费开源的简洁 SVG 图标库，支持 React/Vue/Svelte。".to_string(),
            use_cases: vec![
                "前端 UI 界面开发找图标".to_string(),
                "替代笨重的字体图标: 减小体积".to_string(),
            ],
            tags: vec!["图标".to_string(), "前端".to_string(), "SVG".to_string()],
            image: Some("assets/2026/12/20261231150000-a1b2c3.png".to_string()),
            image_data_url: None,
            source: "wecom".to_string(),
            status: "ready".to_string(),
            note: "群里看到的，做 Pebble 桌面端时可以用。\n第二行备注。".to_string(),
            content: "Beautiful & consistent icon toolkit made by the community.".to_string(),
            created_at: "2026-12-31T15:00:00Z".to_string(),
            updated_at: "2026-12-31T15:00:05Z".to_string(),
        };

        let md = serialize_item_markdown(&item).expect("serialize should succeed");
        assert!(md.contains("type: website") || md.contains("type: \"website\""));
        assert!(md.contains("use_cases:"));
        assert!(md.contains("created_at:"));
        assert!(md.contains("## Note"));
        assert!(md.contains("## Content"));

        let parsed = parse_item_markdown(&md).expect("parse should succeed");
        assert_eq!(parsed, item);
    }

    #[test]
    fn parses_wecom_bot_yaml_and_missing_sections() {
        let wecom_md = r#"---
id: "20261231150000-deadbe"
type: "article"
title: "Rust FTS5 实战指南"
url: "https://example.com/rust-fts5"
summary: "介绍如何在 SQLite 中结合 FTS5 与向量检索。"
use_cases:
  - "构建本地搜索引擎"
tags:
  - "Rust"
  - "SQLite"
source: "wecom"
status: "ready"
created_at: "2026-12-31T15:00:00Z"
updated_at: "2026-12-31T15:00:05Z"
---

## Note
值得一读
"#;
        let parsed = parse_item_markdown(wecom_md).expect("parse wecom yaml");
        assert_eq!(parsed.id, "20261231150000-deadbe");
        assert_eq!(parsed.item_type, "article");
        assert_eq!(parsed.source, "wecom");
        assert_eq!(parsed.note, "值得一读");
        assert_eq!(parsed.content, "");
        assert_eq!(parsed.image, None);
    }

    #[test]
    fn saves_image_and_attaches_data_url() {
        let tmp = tempdir().unwrap();
        let tiny_png_b64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
        let rel = save_image_base64(
            tmp.path(),
            "20261231150000-abcdef",
            "2026-12-31T15:00:00Z",
            tiny_png_b64,
            None,
        )
        .expect("save image");
        assert_eq!(rel, "assets/2026/12/20261231150000-abcdef.png");
        assert!(tmp.path().join(&rel).exists());

        let mut item = PebbleItem {
            id: "20261231150000-abcdef".to_string(),
            item_type: "image".to_string(),
            title: "Test".to_string(),
            url: None,
            summary: String::new(),
            use_cases: vec![],
            tags: vec![],
            image: Some(rel),
            image_data_url: None,
            source: "desktop".to_string(),
            status: "ready".to_string(),
            note: String::new(),
            content: String::new(),
            created_at: "2026-12-31T15:00:00Z".to_string(),
            updated_at: "2026-12-31T15:00:00Z".to_string(),
        };
        attach_image_data_url(tmp.path(), &mut item);
        assert!(item
            .image_data_url
            .as_deref()
            .unwrap_or("")
            .starts_with("data:image/png;base64,"));
    }

    #[test]
    fn scans_vault_markdown_files() {
        let tmp = tempdir().unwrap();
        let item = PebbleItem {
            id: "20261231120000-112233".to_string(),
            item_type: "software".to_string(),
            title: "Raycast".to_string(),
            url: Some("https://raycast.com".to_string()),
            summary: "macOS 启动器神器".to_string(),
            use_cases: vec!["效率工具".to_string()],
            tags: vec!["macOS".to_string()],
            image: None,
            image_data_url: None,
            source: "desktop".to_string(),
            status: "ready".to_string(),
            note: String::new(),
            content: String::new(),
            created_at: "2026-12-31T12:00:00Z".to_string(),
            updated_at: "2026-12-31T12:00:00Z".to_string(),
        };
        write_item(tmp.path(), &item).unwrap();
        let scanned = scan_vault_items(tmp.path()).unwrap();
        assert_eq!(scanned.len(), 1);
        assert_eq!(scanned[0].0.id, item.id);
    }

    #[test]
    fn generates_and_reuses_resized_jpeg_thumbnail_cache() {
        let vault_tmp = tempdir().unwrap();
        let thumbs_tmp = tempdir().unwrap();

        let rel = "assets/2026/12/20261231150000-bigimg.png";
        let abs = vault_tmp.path().join(rel);
        fs::create_dir_all(abs.parent().unwrap()).unwrap();

        // Create a 1200x800 RGBA PNG (wider than 640px).
        let img = image::RgbaImage::from_fn(1200, 800, |x, y| {
            image::Rgba([(x % 255) as u8, (y % 255) as u8, 180, 200])
        });
        img.save(&abs).expect("save source png");

        let mut item = PebbleItem {
            id: "20261231150000-bigimg".to_string(),
            item_type: "image".to_string(),
            title: "Big".to_string(),
            url: None,
            summary: String::new(),
            use_cases: vec![],
            tags: vec![],
            image: Some(rel.to_string()),
            image_data_url: None,
            source: "desktop".to_string(),
            status: "ready".to_string(),
            note: String::new(),
            content: String::new(),
            created_at: "2026-12-31T15:00:00Z".to_string(),
            updated_at: "2026-12-31T15:00:00Z".to_string(),
        };

        attach_thumbnail_data_url(vault_tmp.path(), thumbs_tmp.path(), &mut item);
        let data_url = item
            .image_data_url
            .clone()
            .expect("thumbnail data url should be set");
        let b64 = data_url
            .strip_prefix("data:image/jpeg;base64,")
            .expect("should be jpeg data url");
        let bytes = BASE64_STANDARD.decode(b64).expect("valid base64");
        let decoded = image::load_from_memory(&bytes).expect("valid jpeg");
        assert_eq!(decoded.width(), 640);
        assert_eq!(decoded.height(), 426);

        let cache_file = thumbnail_cache_path(thumbs_tmp.path(), rel);
        assert!(cache_file.exists());
        let first_mtime = fs::metadata(&cache_file).unwrap().modified().unwrap();

        // Second call must hit the cache (mtime unchanged, exact same bytes returned).
        let mut item2 = item.clone();
        item2.image_data_url = None;
        std::thread::sleep(std::time::Duration::from_millis(20));
        attach_thumbnail_data_url(vault_tmp.path(), thumbs_tmp.path(), &mut item2);
        let second_mtime = fs::metadata(&cache_file).unwrap().modified().unwrap();
        assert_eq!(first_mtime, second_mtime);
        assert_eq!(item2.image_data_url.as_deref(), Some(data_url.as_str()));
    }
}
