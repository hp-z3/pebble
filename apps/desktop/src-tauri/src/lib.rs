mod ai;
mod config;
mod db;
mod git_sync;
mod models;
mod scraper;
mod storage;

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use chrono::Utc;
use db::Database;
use image::{ImageBuffer, Rgba};
use models::{
    normalize_item_type, AppConfig, AskAiResponse, CaptureInput, ClipboardPreview, PebbleItem,
    SearchHit, SearchQuery, SyncStatus, VaultStats,
};
use std::io::Cursor;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, State, WindowEvent};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_opener::OpenerExt;
use url::Url;

const EVENT_ITEM_UPDATED: &str = "pebble:item-updated";
const TRAY_ICON_PNG: &[u8] = include_bytes!("../icons/32x32.png");

struct SyncRuntimeState {
    is_syncing: bool,
    last_synced_at: Option<String>,
    last_error: Option<String>,
    last_sync_instant: Option<Instant>,
}

pub struct AppState {
    config: Mutex<AppConfig>,
    db: Mutex<Database>,
    sync_state: Mutex<SyncRuntimeState>,
    config_path: PathBuf,
    thumbs_dir: PathBuf,
}

fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

fn is_http_url(raw: &str) -> bool {
    Url::parse(raw.trim())
        .map(|u| matches!(u.scheme(), "http" | "https") && u.host_str().is_some())
        .unwrap_or(false)
}

fn infer_title(item_type: &str, url: Option<&str>, text: Option<&str>, note: Option<&str>) -> String {
    if let Some(u) = url {
        if let Ok(parsed) = Url::parse(u) {
            if let Some(host) = parsed.host_str() {
                return host.trim_start_matches("www.").to_string();
            }
        }
        return u.chars().take(60).collect();
    }
    if let Some(t) = text.filter(|s| !s.trim().is_empty()) {
        let first_line = t.trim().lines().next().unwrap_or(t.trim());
        return first_line.chars().take(60).collect();
    }
    if let Some(n) = note.filter(|s| !s.trim().is_empty()) {
        let first_line = n.trim().lines().next().unwrap_or(n.trim());
        return first_line.chars().take(60).collect();
    }
    match item_type {
        "image" => "图片收藏".to_string(),
        "software" => "软件收藏".to_string(),
        "website" => "网页收藏".to_string(),
        "article" => "文章收藏".to_string(),
        _ => "未命名收藏".to_string(),
    }
}

fn spawn_enrich_task(app: AppHandle, state: Arc<AppState>, item_id: String) {
    tauri::async_runtime::spawn(async move {
        let (cfg, mut item) = {
            let cfg = state.config.lock().unwrap().clone();
            let item = match state.db.lock().unwrap().get_item(&item_id) {
                Ok(Some(it)) => it,
                _ => return,
            };
            (cfg, item)
        };

        let vault = config::vault_root(&cfg);
        let mut had_error = false;

        // 1. Scrape URL metadata & readable text if present.
        if let Some(url_str) = item.url.clone() {
            if is_http_url(&url_str) {
                match scraper::fetch_and_parse(&url_str).await {
                    Ok(page) => {
                        if let Some(t) = page.title.filter(|s| !s.trim().is_empty()) {
                            item.title = t;
                        }
                        if item.summary.trim().is_empty() {
                            if let Some(d) = page.description.as_ref().filter(|s| !s.trim().is_empty()) {
                                item.summary = d.clone();
                            }
                        }
                        if item.image.is_none() {
                            item.image = page.image;
                        }
                        if !page.text.trim().is_empty() {
                            item.content = page.text;
                        } else if let Some(d) = page.description {
                            if item.content.trim().is_empty() {
                                item.content = d;
                            }
                        }
                    }
                    Err(err) => {
                        log::warn!("Scrape failed for {url_str}: {err}");
                        if item.content.trim().is_empty() {
                            had_error = true;
                        }
                    }
                }
            }
        }

        // 2. Call AI chat/vision model to enrich metadata if API key configured.
        let image_data_url = item
            .image
            .as_deref()
            .and_then(|img| storage::read_image_data_url(&vault, img));

        if !cfg.chat_api_key.trim().is_empty() {
            match ai::enrich_item(&cfg, &item, image_data_url.as_deref()).await {
                Ok(enriched) => {
                    item.item_type = enriched.item_type;
                    if !enriched.title.is_empty() {
                        item.title = enriched.title;
                    }
                    if !enriched.summary.is_empty() {
                        item.summary = enriched.summary;
                    }
                    if !enriched.use_cases.is_empty() {
                        item.use_cases = enriched.use_cases;
                    }
                    if !enriched.tags.is_empty() {
                        item.tags = enriched.tags;
                    }
                    had_error = false;
                }
                Err(err) => {
                    log::warn!("AI enrich failed for {item_id}: {err}");
                    had_error = true;
                }
            }
        }

        item.status = if had_error && item.summary.trim().is_empty() {
            "error".to_string()
        } else {
            "ready".to_string()
        };
        item.updated_at = now_iso();

        // 3. Persist updated Markdown & SQLite index.
        let saved_path = match storage::write_item(&vault, &item) {
            Ok(p) => p,
            Err(e) => {
                log::error!("Failed to persist enriched item {item_id}: {e}");
                return;
            }
        };
        if let Err(e) = state.db.lock().unwrap().upsert_item(&item, &saved_path) {
            log::error!("Failed to update SQLite for {item_id}: {e}");
        }

        // 4. Optional embedding generation (never blocks item readiness on failure).
        if cfg.embedding_enabled {
            let emb_text = ai::item_embedding_text(&item);
            if let Some(vec) = ai::embed_text(&cfg, &emb_text).await {
                let model = if cfg.embedding_model.trim().is_empty() {
                    "text-embedding-3-small"
                } else {
                    cfg.embedding_model.trim()
                };
                let _ = state.db.lock().unwrap().upsert_embedding(&item.id, model, &vec);
            }
        }

        // 5. Notify UI live.
        storage::attach_image_data_url(&vault, &mut item);
        let _ = app.emit(EVENT_ITEM_UPDATED, &item);
    });
}

fn perform_sync(state: &Arc<AppState>) -> Result<SyncStatus, String> {
    let cfg = {
        let mut sync = state.sync_state.lock().unwrap();
        if sync.is_syncing {
            let cfg = state.config.lock().unwrap().clone();
            return Ok(git_sync::current_status(
                &cfg,
                sync.last_synced_at.clone(),
                sync.last_error.clone(),
                true,
            ));
        }
        sync.is_syncing = true;
        state.config.lock().unwrap().clone()
    };

    let result = git_sync::sync_vault(&cfg);

    // Rebuild index after sync so newly pulled WeCom items appear automatically!
    if result.is_ok() {
        let vault = config::vault_root(&cfg);
        let _ = state.db.lock().unwrap().rebuild_index(&vault);
    }

    let mut sync = state.sync_state.lock().unwrap();
    sync.is_syncing = false;
    sync.last_sync_instant = Some(Instant::now());
    match result {
        Ok(ts) => {
            sync.last_synced_at = Some(ts);
            sync.last_error = None;
        }
        Err(err) => {
            sync.last_error = Some(err);
        }
    }

    Ok(git_sync::current_status(
        &cfg,
        sync.last_synced_at.clone(),
        sync.last_error.clone(),
        false,
    ))
}

fn show_quick_capture_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("quick-capture") {
        if let Ok(Some(monitor)) = win.current_monitor().or_else(|_| win.primary_monitor()) {
            let m_pos = monitor.position();
            let m_size = monitor.size();
            let w_size = win
                .outer_size()
                .unwrap_or(tauri::PhysicalSize::new(560, 280));
            let x = m_pos.x + (m_size.width as i32 - w_size.width as i32) / 2;
            let y = m_pos.y + (m_size.height as f64 * 0.22) as i32;
            let _ = win.set_position(PhysicalPosition::new(x, y));
        }
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn toggle_quick_capture(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("quick-capture") {
        if win.is_visible().unwrap_or(false) {
            let _ = win.hide();
        } else {
            show_quick_capture_window(app);
        }
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn register_capture_shortcut(app: &AppHandle, shortcut: &str) -> Result<(), String> {
    let trimmed = shortcut.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    gs.on_shortcut(trimmed, move |app_handle, _shortcut, event| {
        if event.state() == ShortcutState::Pressed {
            toggle_quick_capture(app_handle);
        }
    })
    .map_err(|e| format!("Failed to register shortcut '{trimmed}': {e}"))
}

fn load_tray_icon() -> Result<tauri::image::Image<'static>, String> {
    let decoded = image::load_from_memory(TRAY_ICON_PNG)
        .map_err(|e| format!("Failed to decode tray icon: {e}"))?
        .to_rgba8();
    let (w, h) = decoded.dimensions();
    Ok(tauri::image::Image::new_owned(decoded.into_raw(), w, h))
}

fn setup_tray(app: &AppHandle) -> Result<(), String> {
    let quick_item = MenuItem::with_id(app, "quick-capture", "Quick Capture", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let open_item = MenuItem::with_id(app, "open-main", "Open Pebble", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let sync_item = MenuItem::with_id(app, "sync-now", "Sync Now", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let sep = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)
        .map_err(|e| e.to_string())?;

    let menu = Menu::with_items(app, &[&quick_item, &open_item, &sync_item, &sep, &quit_item])
        .map_err(|e| e.to_string())?;

    let icon = load_tray_icon()?;
    TrayIconBuilder::with_id("pebble-tray")
        .icon_templated(icon)
        .tooltip("Pebble")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app_handle, event| match event.id().as_ref() {
            "quick-capture" => show_quick_capture_window(app_handle),
            "open-main" => show_main_window(app_handle),
            "sync-now" => {
                if let Some(state) = app_handle.try_state::<Arc<AppState>>() {
                    let st = state.inner().clone();
                    tauri::async_runtime::spawn_blocking(move || {
                        let _ = perform_sync(&st);
                    });
                }
            }
            "quit" => {
                app_handle.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_quick_capture(tray.app_handle());
            }
        })
        .build(app)
        .map_err(|e| format!("Failed to create tray icon: {e}"))?;

    Ok(())
}

// ---------------------------------------------------------------------------
// 19 IPC Commands (exact contract)
// ---------------------------------------------------------------------------

#[tauri::command]
fn get_config(state: State<'_, Arc<AppState>>) -> Result<AppConfig, String> {
    Ok(state.config.lock().unwrap().clone())
}

#[tauri::command]
fn save_config(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    config: AppConfig,
) -> Result<AppConfig, String> {
    let old_shortcut = state.config.lock().unwrap().shortcut.clone();
    let saved = config::save_config(&state.config_path, &config)?;
    let vault = config::vault_root(&saved);
    let _ = std::fs::create_dir_all(&vault);
    *state.config.lock().unwrap() = saved.clone();

    if old_shortcut != saved.shortcut {
        if let Err(e) = register_capture_shortcut(&app, &saved.shortcut) {
            log::warn!("{e}");
        }
    }
    Ok(saved)
}

#[tauri::command]
async fn list_items(
    state: State<'_, Arc<AppState>>,
    item_type: Option<String>,
    tag: Option<String>,
    limit: Option<usize>,
    offset: Option<usize>,
) -> Result<Vec<PebbleItem>, String> {
    let st = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let vault = config::vault_root(&st.config.lock().unwrap());
        let mut items = st.db.lock().unwrap().list_items(
            item_type.as_deref(),
            tag.as_deref(),
            limit,
            offset,
        )?;
        for item in &mut items {
            storage::attach_thumbnail_data_url(&vault, &st.thumbs_dir, item);
        }
        Ok(items)
    })
    .await
    .map_err(|e| format!("list_items task failed: {e}"))?
}

#[tauri::command]
fn get_item(state: State<'_, Arc<AppState>>, id: String) -> Result<PebbleItem, String> {
    let vault = config::vault_root(&state.config.lock().unwrap());
    let mut item = state
        .db
        .lock()
        .unwrap()
        .get_item(&id)?
        .ok_or_else(|| format!("Item not found: {id}"))?;
    storage::attach_image_data_url(&vault, &mut item);
    Ok(item)
}

#[tauri::command]
async fn capture_item(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    input: CaptureInput,
) -> Result<PebbleItem, String> {
    let cfg = state.config.lock().unwrap().clone();
    let vault = config::vault_root(&cfg);
    let now = Utc::now();
    let ts = now.to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    let id = storage::generate_item_id(now);

    let url = input
        .url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let text = input
        .text
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let note = input
        .note
        .as_deref()
        .map(str::trim)
        .unwrap_or("")
        .to_string();

    let (resolved_url, resolved_text) = if url.is_none() {
        if let Some(ref t) = text {
            if is_http_url(t) && !t.contains('\n') {
                (Some(t.clone()), None)
            } else {
                (None, text.clone())
            }
        } else {
            (None, None)
        }
    } else {
        (url, text)
    };

    let image_rel = if let Some(b64) = input.image_base64.as_deref().filter(|s| !s.trim().is_empty()) {
        Some(storage::save_image_base64(
            &vault,
            &id,
            &ts,
            b64,
            input.image_ext.as_deref(),
        )?)
    } else {
        None
    };

    let inferred_type = if let Some(explicit) = input
        .item_type
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("auto"))
    {
        normalize_item_type(explicit)
    } else if image_rel.is_some() {
        "image".to_string()
    } else if resolved_url.is_some() {
        "website".to_string()
    } else {
        "snippet".to_string()
    };

    let title = infer_title(
        &inferred_type,
        resolved_url.as_deref(),
        resolved_text.as_deref(),
        if note.is_empty() { None } else { Some(&note) },
    );

    let should_enrich = resolved_url.is_some() || !cfg.chat_api_key.trim().is_empty();
    let status = if should_enrich { "enriching" } else { "ready" };

    let source = match input.source.as_deref() {
        Some("wecom") => "wecom".to_string(),
        _ => "desktop".to_string(),
    };

    let mut item = PebbleItem {
        id: id.clone(),
        item_type: inferred_type,
        title,
        url: resolved_url,
        summary: String::new(),
        use_cases: Vec::new(),
        tags: Vec::new(),
        image: image_rel,
        image_data_url: None,
        source,
        status: status.to_string(),
        note,
        content: resolved_text.unwrap_or_default(),
        created_at: ts.clone(),
        updated_at: ts,
    };

    let file_path = storage::write_item(&vault, &item)?;
    state.db.lock().unwrap().upsert_item(&item, &file_path)?;

    if should_enrich {
        spawn_enrich_task(app.clone(), state.inner().clone(), id);
    }

    storage::attach_image_data_url(&vault, &mut item);
    let _ = app.emit(EVENT_ITEM_UPDATED, &item);
    Ok(item)
}

#[tauri::command]
fn update_item(
    state: State<'_, Arc<AppState>>,
    id: String,
    title: Option<String>,
    summary: Option<String>,
    tags: Option<Vec<String>>,
    use_cases: Option<Vec<String>>,
    note: Option<String>,
) -> Result<PebbleItem, String> {
    let cfg = state.config.lock().unwrap().clone();
    let vault = config::vault_root(&cfg);
    let mut item = state
        .db
        .lock()
        .unwrap()
        .get_item(&id)?
        .ok_or_else(|| format!("Item not found: {id}"))?;

    if let Some(t) = title {
        item.title = t.trim().to_string();
    }
    if let Some(s) = summary {
        item.summary = s.trim().to_string();
    }
    if let Some(ts) = tags {
        item.tags = ts
            .into_iter()
            .map(|t| t.trim().trim_start_matches('#').to_string())
            .filter(|t| !t.is_empty())
            .collect();
    }
    if let Some(uc) = use_cases {
        item.use_cases = uc
            .into_iter()
            .map(|u| u.trim().to_string())
            .filter(|u| !u.is_empty())
            .collect();
    }
    if let Some(n) = note {
        item.note = n;
    }
    item.updated_at = now_iso();

    let file_path = storage::write_item(&vault, &item)?;
    state.db.lock().unwrap().upsert_item(&item, &file_path)?;
    storage::attach_image_data_url(&vault, &mut item);
    Ok(item)
}

#[tauri::command]
fn delete_item(state: State<'_, Arc<AppState>>, id: String) -> Result<(), String> {
    let vault = config::vault_root(&state.config.lock().unwrap());
    let (item, file_path) = {
        let db = state.db.lock().unwrap();
        let item = db
            .get_item(&id)?
            .ok_or_else(|| format!("Item not found: {id}"))?;
        let fp = db.delete_item(&id)?;
        (item, fp)
    };
    storage::delete_item_files(&vault, &item, file_path.as_deref())?;
    if let Some(img) = item.image.as_deref() {
        storage::remove_cached_thumbnail(&state.thumbs_dir, img);
    }
    Ok(())
}

#[tauri::command]
async fn re_enrich_item(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    id: String,
) -> Result<PebbleItem, String> {
    let vault = config::vault_root(&state.config.lock().unwrap());
    let mut item = state
        .db
        .lock()
        .unwrap()
        .get_item(&id)?
        .ok_or_else(|| format!("Item not found: {id}"))?;
    item.status = "enriching".to_string();
    item.updated_at = now_iso();

    let file_path = storage::write_item(&vault, &item)?;
    state.db.lock().unwrap().upsert_item(&item, &file_path)?;
    storage::attach_image_data_url(&vault, &mut item);
    let _ = app.emit(EVENT_ITEM_UPDATED, &item);

    spawn_enrich_task(app, state.inner().clone(), id);
    Ok(item)
}

#[tauri::command]
async fn search_items(
    state: State<'_, Arc<AppState>>,
    query: SearchQuery,
) -> Result<Vec<SearchHit>, String> {
    let cfg = state.config.lock().unwrap().clone();
    let vault = config::vault_root(&cfg);

    let q_emb = if cfg.embedding_enabled && !query.query.trim().is_empty() {
        ai::embed_text(&cfg, &query.query).await
    } else {
        None
    };

    let st = state.inner().clone();
    let hits = tauri::async_runtime::spawn_blocking(move || {
        let mut hits = st.db.lock().unwrap().search(&query, q_emb.as_deref())?;
        for hit in &mut hits {
            storage::attach_thumbnail_data_url(&vault, &st.thumbs_dir, &mut hit.item);
        }
        Ok::<Vec<SearchHit>, String>(hits)
    })
    .await
    .map_err(|e| format!("search_items task failed: {e}"))??;
    Ok(hits)
}

#[tauri::command]
async fn ask_ai(
    state: State<'_, Arc<AppState>>,
    question: String,
    limit: Option<usize>,
) -> Result<AskAiResponse, String> {
    let cfg = state.config.lock().unwrap().clone();
    let vault = config::vault_root(&cfg);
    let k = limit.unwrap_or(6).clamp(1, 20);

    let q_emb = if cfg.embedding_enabled && !question.trim().is_empty() {
        ai::embed_text(&cfg, &question).await
    } else {
        None
    };

    let st = state.inner().clone();
    let question_for_ai = question.clone();
    let sources = tauri::async_runtime::spawn_blocking(move || {
        let mut hits = st.db.lock().unwrap().search(
            &SearchQuery {
                query: question,
                item_type: None,
                tag: None,
                limit: Some(k),
            },
            q_emb.as_deref(),
        )?;

        // Fallback to recent items if keyword/vector matched nothing so Ask AI still has context.
        if hits.is_empty() {
            let recent = st
                .db
                .lock()
                .unwrap()
                .list_items(None, None, Some(k), Some(0))?;
            hits = recent
                .into_iter()
                .map(|item| SearchHit {
                    item,
                    score: 0.0,
                    match_type: "recent".to_string(),
                })
                .collect();
        }

        let mut sources: Vec<PebbleItem> = hits.into_iter().map(|h| h.item).collect();
        for s in &mut sources {
            storage::attach_thumbnail_data_url(&vault, &st.thumbs_dir, s);
        }
        Ok::<Vec<PebbleItem>, String>(sources)
    })
    .await
    .map_err(|e| format!("ask_ai retrieval failed: {e}"))??;

    let answer = ai::ask_ai(&cfg, &question_for_ai, &sources).await?;
    Ok(AskAiResponse { answer, sources })
}

#[tauri::command]
fn get_stats(state: State<'_, Arc<AppState>>) -> Result<VaultStats, String> {
    state.db.lock().unwrap().get_stats()
}

#[tauri::command]
async fn sync_now(state: State<'_, Arc<AppState>>) -> Result<SyncStatus, String> {
    let st = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || perform_sync(&st))
        .await
        .map_err(|e| format!("Sync task failed: {e}"))?
}

#[tauri::command]
fn get_sync_status(state: State<'_, Arc<AppState>>) -> Result<SyncStatus, String> {
    let cfg = state.config.lock().unwrap().clone();
    let sync = state.sync_state.lock().unwrap();
    Ok(git_sync::current_status(
        &cfg,
        sync.last_synced_at.clone(),
        sync.last_error.clone(),
        sync.is_syncing,
    ))
}

#[tauri::command]
fn rebuild_index(state: State<'_, Arc<AppState>>) -> Result<usize, String> {
    let vault = config::vault_root(&state.config.lock().unwrap());
    state.db.lock().unwrap().rebuild_index(&vault)
}

#[tauri::command]
async fn test_ai_connection(
    base_url: String,
    api_key: String,
    model: String,
) -> Result<String, String> {
    ai::test_connection(&base_url, &api_key, &model).await
}

#[tauri::command]
fn read_clipboard_preview(app: AppHandle) -> Result<ClipboardPreview, String> {
    let mut preview = ClipboardPreview::default();

    if let Ok(text) = app.clipboard().read_text() {
        let trimmed = text.trim();
        if !trimmed.is_empty() {
            if is_http_url(trimmed) && !trimmed.contains('\n') {
                preview.url = Some(trimmed.to_string());
            }
            preview.text = Some(trimmed.to_string());
        }
    }

    if let Ok(img) = app.clipboard().read_image() {
        let width = img.width();
        let height = img.height();
        let rgba = img.rgba().to_vec();
        if width > 0 && height > 0 && rgba.len() == (width * height * 4) as usize {
            if let Some(buf) = ImageBuffer::<Rgba<u8>, Vec<u8>>::from_raw(width, height, rgba) {
                let mut png_bytes = Cursor::new(Vec::new());
                if buf.write_to(&mut png_bytes, image::ImageFormat::Png).is_ok() {
                    let b64 = BASE64_STANDARD.encode(png_bytes.into_inner());
                    preview.image_base64 = Some(format!("data:image/png;base64,{b64}"));
                }
            }
        }
    }

    Ok(preview)
}

#[tauri::command]
fn hide_quick_capture(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("quick-capture") {
        let _ = win.hide();
    }
    Ok(())
}

#[tauri::command]
fn open_main_window(app: AppHandle) -> Result<(), String> {
    show_main_window(&app);
    Ok(())
}

#[tauri::command]
fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !is_http_url(trimmed) {
        return Err("Only http/https URLs are supported".to_string());
    }
    app.opener()
        .open_url(trimmed, None::<&str>)
        .map_err(|e| format!("Failed to open URL: {e}"))
}

// ---------------------------------------------------------------------------
// App Entrypoint
// ---------------------------------------------------------------------------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let config_path = config::default_config_path();
    let cfg = config::load_config(&config_path).unwrap_or_default();
    let vault = config::vault_root(&cfg);
    let _ = std::fs::create_dir_all(&vault);

    let db_path = config::default_db_path();
    let thumbs_dir = config::default_thumbs_dir();
    let db = Database::open(&db_path).expect("Failed to initialize Pebble SQLite index");
    let _ = db.rebuild_index(&vault);

    let state = Arc::new(AppState {
        config: Mutex::new(cfg.clone()),
        db: Mutex::new(db),
        sync_state: Mutex::new(SyncRuntimeState {
            is_syncing: false,
            last_synced_at: None,
            last_error: None,
            last_sync_instant: None,
        }),
        config_path,
        thumbs_dir,
    });

    let bg_state = state.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(state)
        .setup(move |app| {
            let handle = app.handle();
            if let Err(e) = setup_tray(handle) {
                log::warn!("Tray setup warning: {e}");
            }
            let initial_shortcut = bg_state.config.lock().unwrap().shortcut.clone();
            if let Err(e) = register_capture_shortcut(handle, &initial_shortcut) {
                log::warn!("{e}");
            }

            // Hide main window to tray when closed instead of quitting the menu bar app.
            if let Some(main_win) = app.get_webview_window("main") {
                let win_clone = main_win.clone();
                main_win.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = win_clone.hide();
                    }
                });
            }

            // Background auto-sync timer.
            let sync_state = bg_state.clone();
            tauri::async_runtime::spawn(async move {
                let mut ticker = tokio::time::interval(Duration::from_secs(60));
                ticker.tick().await; // skip immediate tick at startup
                loop {
                    ticker.tick().await;
                    let should_sync = {
                        let cfg = sync_state.config.lock().unwrap();
                        if cfg.auto_sync_minutes == 0 || cfg.git_remote_url.trim().is_empty() {
                            false
                        } else {
                            let sync = sync_state.sync_state.lock().unwrap();
                            if sync.is_syncing {
                                false
                            } else {
                                match sync.last_sync_instant {
                                    None => true,
                                    Some(last) => {
                                        last.elapsed() >= Duration::from_secs(cfg.auto_sync_minutes * 60)
                                    }
                                }
                            }
                        }
                    };
                    if should_sync {
                        let st = sync_state.clone();
                        let _ = tauri::async_runtime::spawn_blocking(move || {
                            let _ = perform_sync(&st);
                        })
                        .await;
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_config,
            save_config,
            list_items,
            get_item,
            capture_item,
            update_item,
            delete_item,
            re_enrich_item,
            search_items,
            ask_ai,
            get_stats,
            sync_now,
            get_sync_status,
            rebuild_index,
            test_ai_connection,
            read_clipboard_preview,
            hide_quick_capture,
            open_main_window,
            open_external_url,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Pebble desktop application")
        .run(|app_handle, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                show_main_window(app_handle);
            }
            let _ = (&app_handle, &event);
        });
}
