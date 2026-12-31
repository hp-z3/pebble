use crate::models::AppConfig;
use std::fs;
use std::path::{Path, PathBuf};

pub fn expand_tilde(path: &str) -> PathBuf {
    let trimmed = path.trim();
    if trimmed == "~" {
        if let Some(home) = dirs::home_dir() {
            return home;
        }
    }
    if let Some(rest) = trimmed.strip_prefix("~/") {
        if let Some(home) = dirs::home_dir() {
            return home.join(rest);
        }
    }
    PathBuf::from(trimmed)
}

pub fn default_config_path() -> PathBuf {
    if let Some(cfg) = dirs::config_dir() {
        cfg.join("pebble").join("config.json")
    } else if let Some(home) = dirs::home_dir() {
        home.join(".config").join("pebble").join("config.json")
    } else {
        PathBuf::from("config.json")
    }
}

pub fn default_db_path() -> PathBuf {
    if let Some(data) = dirs::data_local_dir() {
        data.join("dev.pebble.app").join("pebble_index.sqlite")
    } else if let Some(home) = dirs::home_dir() {
        home.join(".local")
            .join("share")
            .join("dev.pebble.app")
            .join("pebble_index.sqlite")
    } else {
        PathBuf::from("pebble_index.sqlite")
    }
}

pub fn default_thumbs_dir() -> PathBuf {
    if let Some(data) = dirs::data_local_dir() {
        data.join("dev.pebble.app").join("thumbs")
    } else if let Some(home) = dirs::home_dir() {
        home.join(".local")
            .join("share")
            .join("dev.pebble.app")
            .join("thumbs")
    } else {
        PathBuf::from("thumbs")
    }
}

pub fn load_config(path: &Path) -> Result<AppConfig, String> {
    if !path.exists() {
        let cfg = AppConfig::default();
        let _ = save_config(path, &cfg);
        return Ok(cfg);
    }
    let raw = fs::read_to_string(path).map_err(|e| format!("Failed to read config: {e}"))?;
    let mut cfg: AppConfig =
        serde_json::from_str(&raw).map_err(|e| format!("Failed to parse config JSON: {e}"))?;
    if cfg.vault_path.trim().is_empty() {
        cfg.vault_path = AppConfig::default().vault_path;
    }
    if cfg.git_branch.trim().is_empty() {
        cfg.git_branch = "main".to_string();
    }
    if cfg.shortcut.trim().is_empty() {
        cfg.shortcut = "CommandOrControl+Shift+S".to_string();
    }
    Ok(cfg)
}

pub fn save_config(path: &Path, config: &AppConfig) -> Result<AppConfig, String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create config directory: {e}"))?;
    }
    let mut normalized = config.clone();
    if normalized.vault_path.trim().is_empty() {
        normalized.vault_path = AppConfig::default().vault_path;
    }
    if normalized.git_branch.trim().is_empty() {
        normalized.git_branch = "main".to_string();
    }
    if normalized.shortcut.trim().is_empty() {
        normalized.shortcut = "CommandOrControl+Shift+S".to_string();
    }
    let json = serde_json::to_string_pretty(&normalized)
        .map_err(|e| format!("Failed to serialize config: {e}"))?;
    fs::write(path, json).map_err(|e| format!("Failed to write config: {e}"))?;

    // Restrict permissions on Unix because config can contain API keys / Git tokens.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }

    Ok(normalized)
}

pub fn vault_root(config: &AppConfig) -> PathBuf {
    expand_tilde(&config.vault_path)
}
