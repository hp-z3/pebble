use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const VALID_ITEM_TYPES: &[&str] = &["website", "article", "image", "software", "snippet"];

pub fn normalize_item_type(raw: &str) -> String {
    let lower = raw.trim().to_ascii_lowercase();
    if VALID_ITEM_TYPES.contains(&lower.as_str()) {
        lower
    } else {
        "snippet".to_string()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PebbleItem {
    pub id: String,
    pub item_type: String,
    pub title: String,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub summary: String,
    #[serde(default)]
    pub use_cases: Vec<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub image: Option<String>,
    #[serde(default)]
    pub image_data_url: Option<String>,
    pub source: String,
    pub status: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub content: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureInput {
    #[serde(default)]
    pub item_type: Option<String>,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub image_base64: Option<String>,
    #[serde(default)]
    pub image_ext: Option<String>,
    #[serde(default)]
    pub source: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchQuery {
    #[serde(default)]
    pub query: String,
    #[serde(default)]
    pub item_type: Option<String>,
    #[serde(default)]
    pub tag: Option<String>,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub item: PebbleItem,
    pub score: f64,
    pub match_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AskAiResponse {
    pub answer: String,
    pub sources: Vec<PebbleItem>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    pub configured: bool,
    pub repo_path: String,
    pub remote_url: String,
    pub pending_changes: usize,
    pub last_synced_at: Option<String>,
    pub last_error: Option<String>,
    pub is_syncing: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub vault_path: String,
    #[serde(default)]
    pub git_remote_url: String,
    #[serde(default = "default_git_branch")]
    pub git_branch: String,
    #[serde(default)]
    pub git_token: String,
    #[serde(default = "default_auto_sync_minutes")]
    pub auto_sync_minutes: u64,
    #[serde(default = "default_chat_base_url")]
    pub chat_api_base_url: String,
    #[serde(default)]
    pub chat_api_key: String,
    #[serde(default = "default_chat_model")]
    pub chat_model: String,
    #[serde(default = "default_vision_model")]
    pub vision_model: String,
    #[serde(default)]
    pub embedding_enabled: bool,
    #[serde(default)]
    pub embedding_api_base_url: String,
    #[serde(default)]
    pub embedding_api_key: String,
    #[serde(default = "default_embedding_model")]
    pub embedding_model: String,
    #[serde(default = "default_shortcut")]
    pub shortcut: String,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_accent")]
    pub accent: String,
    #[serde(default = "default_card_density")]
    pub card_density: String,
}

fn default_git_branch() -> String {
    "main".to_string()
}
fn default_auto_sync_minutes() -> u64 {
    5
}
fn default_chat_base_url() -> String {
    "https://api.openai.com/v1".to_string()
}
fn default_chat_model() -> String {
    "gpt-4o-mini".to_string()
}
fn default_vision_model() -> String {
    "gpt-4o-mini".to_string()
}
fn default_embedding_model() -> String {
    "text-embedding-3-small".to_string()
}
fn default_shortcut() -> String {
    "CommandOrControl+Shift+S".to_string()
}
fn default_theme() -> String {
    "system".to_string()
}
fn default_accent() -> String {
    "amber".to_string()
}
fn default_card_density() -> String {
    "comfortable".to_string()
}

impl Default for AppConfig {
    fn default() -> Self {
        let vault_path = dirs::home_dir()
            .map(|h| h.join("PebbleVault"))
            .unwrap_or_else(|| std::path::PathBuf::from("PebbleVault"))
            .to_string_lossy()
            .to_string();
        Self {
            vault_path,
            git_remote_url: String::new(),
            git_branch: default_git_branch(),
            git_token: String::new(),
            auto_sync_minutes: default_auto_sync_minutes(),
            chat_api_base_url: default_chat_base_url(),
            chat_api_key: String::new(),
            chat_model: default_chat_model(),
            vision_model: default_vision_model(),
            embedding_enabled: false,
            embedding_api_base_url: String::new(),
            embedding_api_key: String::new(),
            embedding_model: default_embedding_model(),
            shortcut: default_shortcut(),
            theme: default_theme(),
            accent: default_accent(),
            card_density: default_card_density(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagCount {
    pub tag: String,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultStats {
    pub total: usize,
    pub by_type: HashMap<String, usize>,
    pub tags: Vec<TagCount>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardPreview {
    pub text: Option<String>,
    pub url: Option<String>,
    pub image_base64: Option<String>,
}
