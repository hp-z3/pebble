use crate::config;
use crate::models::{AppConfig, SyncStatus};
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use chrono::Utc;
use std::fs;
use std::path::Path;
use std::process::Command;

fn sanitize_output(text: &str, token: &str) -> String {
    if token.trim().is_empty() {
        return text.trim().to_string();
    }
    text.replace(token.trim(), "***").trim().to_string()
}

fn run_git(
    repo: &Path,
    args: &[&str],
    token: Option<&str>,
) -> Result<String, String> {
    let mut cmd = Command::new("git");
    cmd.current_dir(repo).env("GIT_TERMINAL_PROMPT", "0");

    let secret = token.map(|s| s.trim()).filter(|s| !s.is_empty());
    if let Some(tok) = secret {
        // Inject PAT only for this ephemeral command so it is never stored in .git/config.
        let basic = BASE64_STANDARD.encode(format!("x-access-token:{tok}"));
        cmd.arg("-c")
            .arg(format!("http.extraHeader=AUTHORIZATION: basic {basic}"));
    }

    cmd.args(args);
    let output = cmd
        .output()
        .map_err(|e| format!("Failed to invoke git: {e}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    let combined = if stderr.trim().is_empty() {
        stdout.clone()
    } else if stdout.trim().is_empty() {
        stderr.clone()
    } else {
        format!("{stdout}\n{stderr}")
    };

    if output.status.success() {
        Ok(stdout.trim().to_string())
    } else {
        let safe = secret
            .map(|t| sanitize_output(&combined, t))
            .unwrap_or_else(|| combined.trim().to_string());
        Err(safe)
    }
}

pub fn count_pending_changes(repo: &Path) -> usize {
    if !repo.join(".git").exists() {
        return 0;
    }
    match run_git(repo, &["status", "--porcelain"], None) {
        Ok(out) => out.lines().filter(|l| !l.trim().is_empty()).count(),
        Err(_) => 0,
    }
}

fn ensure_repo_initialized(repo: &Path, cfg: &AppConfig) -> Result<(), String> {
    fs::create_dir_all(repo).map_err(|e| format!("Failed to create vault directory: {e}"))?;
    let branch = if cfg.git_branch.trim().is_empty() {
        "main"
    } else {
        cfg.git_branch.trim()
    };

    if !repo.join(".git").exists() {
        run_git(repo, &["init", "-b", branch], None)
            .or_else(|_| {
                run_git(repo, &["init"], None)?;
                run_git(repo, &["checkout", "-B", branch], None)
            })?;
    }

    // Ensure local commit identity exists so commits work on fresh systems.
    if run_git(repo, &["config", "--get", "user.name"], None).unwrap_or_default().is_empty() {
        let _ = run_git(repo, &["config", "user.name", "Pebble"], None);
    }
    if run_git(repo, &["config", "--get", "user.email"], None).unwrap_or_default().is_empty() {
        let _ = run_git(repo, &["config", "user.email", "pebble@local"], None);
    }

    // Keep .git/config free of embedded tokens.
    let remote = cfg.git_remote_url.trim();
    if !remote.is_empty() {
        let existing = run_git(repo, &["remote", "get-url", "origin"], None);
        match existing {
            Ok(curr) => {
                if curr.trim() != remote {
                    run_git(repo, &["remote", "set-url", "origin", remote], None)?;
                }
            }
            Err(_) => {
                run_git(repo, &["remote", "add", "origin", remote], None)?;
            }
        }
    }

    Ok(())
}

pub fn current_status(
    cfg: &AppConfig,
    last_synced_at: Option<String>,
    last_error: Option<String>,
    is_syncing: bool,
) -> SyncStatus {
    let repo = config::vault_root(cfg);
    let configured = !cfg.git_remote_url.trim().is_empty();
    let pending_changes = count_pending_changes(&repo);
    SyncStatus {
        configured,
        repo_path: repo.to_string_lossy().to_string(),
        remote_url: cfg.git_remote_url.clone(),
        pending_changes,
        last_synced_at,
        last_error,
        is_syncing,
    }
}

pub fn sync_vault(cfg: &AppConfig) -> Result<String, String> {
    let repo = config::vault_root(cfg);
    let branch = if cfg.git_branch.trim().is_empty() {
        "main"
    } else {
        cfg.git_branch.trim()
    };
    let remote = cfg.git_remote_url.trim();
    let token = if cfg.git_token.trim().is_empty() {
        None
    } else {
        Some(cfg.git_token.as_str())
    };

    ensure_repo_initialized(&repo, cfg)?;

    // Stage and commit local changes first.
    run_git(&repo, &["add", "-A"], None)?;
    let pending = count_pending_changes(&repo);
    if pending > 0 {
        let stamp = Utc::now().format("%Y-%m-%d %H:%M:%S UTC");
        let msg = format!("pebble: sync {stamp}");
        run_git(&repo, &["commit", "-m", &msg], None)?;
    }

    if remote.is_empty() {
        return Err("尚未配置远端 Git 仓库地址，请先填写并保存远程仓库 URL".to_string());
    }

    // Pull remote updates gracefully (empty remote or missing branch is fine on first push).
    if let Err(pull_err) =
        run_git(&repo, &["pull", "--rebase", "--autostash", "origin", branch], token)
    {
        let lower = pull_err.to_lowercase();
        let benign_first_push = lower.contains("couldn't find remote ref")
            || lower.contains("no such ref")
            || (lower.contains("remote branch") && lower.contains("not found"));
        if !benign_first_push {
            return Err(format!("Git pull failed: {pull_err}"));
        }
    }

    // Only push if we have at least one commit.
    let has_head = run_git(&repo, &["rev-parse", "--verify", "HEAD"], None).is_ok();
    if has_head {
        run_git(&repo, &["push", "-u", "origin", branch], token)
            .map_err(|e| format!("Git push failed: {e}"))?;
    }

    Ok(Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true))
}
