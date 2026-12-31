use crate::models::{PebbleItem, SearchHit, SearchQuery, TagCount, VaultStats};
use crate::storage;
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

pub struct Database {
    conn: Connection,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create DB directory: {e}"))?;
        }
        let conn =
            Connection::open(path).map_err(|e| format!("Failed to open SQLite database: {e}"))?;
        let db = Self { conn };
        db.init_schema()?;
        Ok(db)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory()
            .map_err(|e| format!("Failed to open in-memory SQLite: {e}"))?;
        let db = Self { conn };
        db.init_schema()?;
        Ok(db)
    }

    fn init_schema(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                r#"
                PRAGMA journal_mode = WAL;
                PRAGMA synchronous = NORMAL;

                CREATE TABLE IF NOT EXISTS items (
                    id TEXT PRIMARY KEY,
                    item_type TEXT NOT NULL,
                    title TEXT NOT NULL,
                    url TEXT,
                    summary TEXT NOT NULL DEFAULT '',
                    use_cases_json TEXT NOT NULL DEFAULT '[]',
                    tags_json TEXT NOT NULL DEFAULT '[]',
                    image TEXT,
                    source TEXT NOT NULL DEFAULT 'desktop',
                    status TEXT NOT NULL DEFAULT 'ready',
                    note TEXT NOT NULL DEFAULT '',
                    content TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    file_path TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_items_created_at ON items(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_items_type ON items(item_type);

                CREATE VIRTUAL TABLE IF NOT EXISTS items_fts USING fts5(
                    item_id UNINDEXED,
                    title,
                    summary,
                    use_cases,
                    tags,
                    note,
                    content,
                    url,
                    tokenize = 'unicode61'
                );

                CREATE TABLE IF NOT EXISTS item_embeddings (
                    item_id TEXT PRIMARY KEY,
                    model TEXT NOT NULL,
                    dims INTEGER NOT NULL,
                    vector BLOB NOT NULL
                );
                "#,
            )
            .map_err(|e| format!("Failed to initialize database schema: {e}"))
    }

    pub fn upsert_item(&self, item: &PebbleItem, file_path: &Path) -> Result<(), String> {
        let use_cases_json =
            serde_json::to_string(&item.use_cases).map_err(|e| e.to_string())?;
        let tags_json = serde_json::to_string(&item.tags).map_err(|e| e.to_string())?;
        let use_cases_text = item.use_cases.join(" ");
        let tags_text = item.tags.join(" ");
        let url_text = item.url.clone().unwrap_or_default();
        let fp = file_path.to_string_lossy().to_string();

        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("Failed to start transaction: {e}"))?;

        tx.execute(
            r#"
            INSERT INTO items (
                id, item_type, title, url, summary, use_cases_json, tags_json,
                image, source, status, note, content, created_at, updated_at, file_path
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
            ON CONFLICT(id) DO UPDATE SET
                item_type = excluded.item_type,
                title = excluded.title,
                url = excluded.url,
                summary = excluded.summary,
                use_cases_json = excluded.use_cases_json,
                tags_json = excluded.tags_json,
                image = excluded.image,
                source = excluded.source,
                status = excluded.status,
                note = excluded.note,
                content = excluded.content,
                created_at = excluded.created_at,
                updated_at = excluded.updated_at,
                file_path = excluded.file_path
            "#,
            params![
                item.id,
                item.item_type,
                item.title,
                item.url,
                item.summary,
                use_cases_json,
                tags_json,
                item.image,
                item.source,
                item.status,
                item.note,
                item.content,
                item.created_at,
                item.updated_at,
                fp,
            ],
        )
        .map_err(|e| format!("Failed to upsert item: {e}"))?;

        tx.execute("DELETE FROM items_fts WHERE item_id = ?1", params![item.id])
            .map_err(|e| format!("Failed to clear old FTS row: {e}"))?;
        tx.execute(
            r#"
            INSERT INTO items_fts (item_id, title, summary, use_cases, tags, note, content, url)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
            "#,
            params![
                item.id,
                item.title,
                item.summary,
                use_cases_text,
                tags_text,
                item.note,
                item.content,
                url_text,
            ],
        )
        .map_err(|e| format!("Failed to insert FTS row: {e}"))?;

        tx.commit()
            .map_err(|e| format!("Failed to commit transaction: {e}"))
    }

    pub fn upsert_embedding(
        &self,
        item_id: &str,
        model: &str,
        vector: &[f32],
    ) -> Result<(), String> {
        let blob = encode_vector(vector);
        self.conn
            .execute(
                r#"
                INSERT INTO item_embeddings (item_id, model, dims, vector)
                VALUES (?1, ?2, ?3, ?4)
                ON CONFLICT(item_id) DO UPDATE SET
                    model = excluded.model,
                    dims = excluded.dims,
                    vector = excluded.vector
                "#,
                params![item_id, model, vector.len() as i64, blob],
            )
            .map_err(|e| format!("Failed to store embedding: {e}"))?;
        Ok(())
    }

    pub fn delete_item(&self, id: &str) -> Result<Option<String>, String> {
        let file_path: Option<String> = self
            .conn
            .query_row(
                "SELECT file_path FROM items WHERE id = ?1",
                params![id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("Failed to lookup item file_path: {e}"))?;

        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("Failed to start transaction: {e}"))?;
        tx.execute("DELETE FROM items WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM items_fts WHERE item_id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM item_embeddings WHERE item_id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;

        Ok(file_path)
    }

    pub fn get_item(&self, id: &str) -> Result<Option<PebbleItem>, String> {
        self.conn
            .query_row(
                r#"
                SELECT id, item_type, title, url, summary, use_cases_json, tags_json,
                       image, source, status, note, content, created_at, updated_at
                FROM items WHERE id = ?1
                "#,
                params![id],
                row_to_item,
            )
            .optional()
            .map_err(|e| format!("Failed to fetch item: {e}"))
    }

    pub fn list_items(
        &self,
        item_type: Option<&str>,
        tag: Option<&str>,
        limit: Option<usize>,
        offset: Option<usize>,
    ) -> Result<Vec<PebbleItem>, String> {
        let mut stmt = self
            .conn
            .prepare(
                r#"
                SELECT id, item_type, title, url, summary, use_cases_json, tags_json,
                       image, source, status, note, content, created_at, updated_at
                FROM items
                ORDER BY created_at DESC, id DESC
                "#,
            )
            .map_err(|e| format!("Failed to prepare list query: {e}"))?;

        let rows = stmt
            .query_map([], row_to_item)
            .map_err(|e| format!("Failed to query items: {e}"))?;

        let type_filter = item_type
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty() && s != "all");
        let tag_filter = tag
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        let mut filtered = Vec::new();
        for row in rows {
            let item = row.map_err(|e| e.to_string())?;
            if let Some(ref tf) = type_filter {
                if item.item_type.to_ascii_lowercase() != *tf {
                    continue;
                }
            }
            if let Some(ref tagf) = tag_filter {
                if !item.tags.iter().any(|t| t.to_ascii_lowercase() == *tagf) {
                    continue;
                }
            }
            filtered.push(item);
        }

        let start = offset.unwrap_or(0).min(filtered.len());
        let max = limit.unwrap_or(200);
        Ok(filtered.into_iter().skip(start).take(max).collect())
    }

    pub fn rebuild_index(&self, vault: &Path) -> Result<usize, String> {
        let scanned = storage::scan_vault_items(vault)?;
        let valid_ids: HashSet<String> = scanned.iter().map(|(it, _)| it.id.clone()).collect();

        // Remove stale entries not present on disk
        let existing_ids: Vec<String> = {
            let mut stmt = self
                .conn
                .prepare("SELECT id FROM items")
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| r.get::<_, String>(0))
                .map_err(|e| e.to_string())?;
            rows.filter_map(Result::ok).collect()
        };
        for id in existing_ids {
            if !valid_ids.contains(&id) {
                let _ = self.delete_item(&id);
            }
        }

        let mut count = 0;
        for (item, path) in scanned {
            self.upsert_item(&item, &path)?;
            count += 1;
        }
        Ok(count)
    }

    pub fn get_stats(&self) -> Result<VaultStats, String> {
        let items = self.list_items(None, None, Some(100_000), Some(0))?;
        let mut by_type: HashMap<String, usize> = HashMap::new();
        let mut tag_map: HashMap<String, usize> = HashMap::new();

        for item in &items {
            *by_type.entry(item.item_type.clone()).or_insert(0) += 1;
            for tag in &item.tags {
                let trimmed = tag.trim();
                if !trimmed.is_empty() {
                    *tag_map.entry(trimmed.to_string()).or_insert(0) += 1;
                }
            }
        }

        let mut tags: Vec<TagCount> = tag_map
            .into_iter()
            .map(|(tag, count)| TagCount { tag, count })
            .collect();
        tags.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.tag.cmp(&b.tag)));

        Ok(VaultStats {
            total: items.len(),
            by_type,
            tags,
        })
    }

    /// Hybrid search combining SQLite FTS5 BM25 (+ CJK LIKE fallback) and cosine vector similarity.
    pub fn search(
        &self,
        query: &SearchQuery,
        query_embedding: Option<&[f32]>,
    ) -> Result<Vec<SearchHit>, String> {
        let limit = query.limit.unwrap_or(50).clamp(1, 200);
        let q = query.query.trim();
        let type_filter = query
            .item_type
            .as_deref()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty() && s != "all");
        let tag_filter = query
            .tag
            .as_deref()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        if q.is_empty() {
            let items = self.list_items(type_filter.as_deref(), tag_filter.as_deref(), Some(limit), Some(0))?;
            return Ok(items
                .into_iter()
                .map(|item| SearchHit {
                    item,
                    score: 1.0,
                    match_type: "recent".to_string(),
                })
                .collect());
        }

        // 1. Lexical scores via FTS5 BM25
        let mut lex_scores: HashMap<String, f64> = HashMap::new();
        if let Some(fts_expr) = build_fts_query(q) {
            if let Ok(mut stmt) = self.conn.prepare(
                r#"
                SELECT item_id, bm25(items_fts, 0.0, 5.0, 3.0, 2.5, 4.0, 2.0, 1.0, 2.0) AS rank
                FROM items_fts
                WHERE items_fts MATCH ?1
                ORDER BY rank ASC
                LIMIT 200
                "#,
            ) {
                if let Ok(rows) = stmt.query_map(params![fts_expr], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, f64>(1)?))
                }) {
                    for row in rows.flatten() {
                        let (id, bm25_rank) = row;
                        // SQLite bm25 returns negative numbers where more negative = better match.
                        let rel = (-bm25_rank).max(0.001);
                        lex_scores.insert(id, rel);
                    }
                }
            }
        }

        // 2. Fallback / supplement with LIKE substring scoring (crucial for CJK & partial terms)
        if lex_scores.is_empty() || contains_cjk(q) {
            let terms = split_query_terms(q);
            let like_scores = self.like_search_scores(&terms)?;
            for (id, score) in like_scores {
                lex_scores
                    .entry(id)
                    .and_modify(|existing| {
                        if score > *existing {
                            *existing = score;
                        }
                    })
                    .or_insert(score);
            }
        }

        normalize_scores(&mut lex_scores);

        // 3. Vector similarity scores if query embedding is available
        let mut vec_scores: HashMap<String, f64> = HashMap::new();
        let has_vector = if let Some(qvec) = query_embedding {
            if !qvec.is_empty() {
                let mut stmt = self
                    .conn
                    .prepare("SELECT item_id, dims, vector FROM item_embeddings")
                    .map_err(|e| e.to_string())?;
                let rows = stmt
                    .query_map([], |row| {
                        Ok((
                            row.get::<_, String>(0)?,
                            row.get::<_, i64>(1)?,
                            row.get::<_, Vec<u8>>(2)?,
                        ))
                    })
                    .map_err(|e| e.to_string())?;

                for row in rows.flatten() {
                    let (id, dims, blob) = row;
                    if dims as usize != qvec.len() {
                        continue;
                    }
                    let emb = decode_vector(&blob);
                    let sim = cosine_similarity(qvec, &emb);
                    if sim > 0.15 {
                        vec_scores.insert(id, sim);
                    }
                }
                !vec_scores.is_empty()
            } else {
                false
            }
        } else {
            false
        };

        normalize_scores(&mut vec_scores);

        // 4. Combine candidate IDs
        let mut all_ids: HashSet<String> = lex_scores.keys().cloned().collect();
        all_ids.extend(vec_scores.keys().cloned());

        let mut scored: Vec<(PebbleItem, f64, String)> = Vec::new();
        for id in all_ids {
            let Some(item) = self.get_item(&id)? else {
                continue;
            };
            if let Some(ref tf) = type_filter {
                if item.item_type.to_ascii_lowercase() != *tf {
                    continue;
                }
            }
            if let Some(ref tagf) = tag_filter {
                if !item.tags.iter().any(|t| t.to_ascii_lowercase() == *tagf) {
                    continue;
                }
            }

            let ls = lex_scores.get(&id).copied().unwrap_or(0.0);
            let vs = vec_scores.get(&id).copied().unwrap_or(0.0);

            let (final_score, match_type) = if has_vector {
                let mt = if vs > 0.0 && ls > 0.0 {
                    "hybrid"
                } else if vs > 0.0 {
                    "vector"
                } else {
                    "fts"
                };
                (0.55 * vs + 0.45 * ls, mt.to_string())
            } else {
                (ls, "fts".to_string())
            };

            scored.push((item, final_score, match_type));
        }

        scored.sort_by(|a, b| {
            b.1.partial_cmp(&a.1)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| b.0.created_at.cmp(&a.0.created_at))
        });

        Ok(scored
            .into_iter()
            .take(limit)
            .map(|(item, score, match_type)| SearchHit {
                item,
                score: (score * 1000.0).round() / 1000.0,
                match_type,
            })
            .collect())
    }

    fn like_search_scores(&self, terms: &[String]) -> Result<HashMap<String, f64>, String> {
        let mut scores: HashMap<String, f64> = HashMap::new();
        if terms.is_empty() {
            return Ok(scores);
        }

        let mut stmt = self
            .conn
            .prepare(
                r#"
                SELECT id, title, summary, use_cases_json, tags_json, note, content, COALESCE(url, '')
                FROM items
                "#,
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, String>(7)?,
                ))
            })
            .map_err(|e| e.to_string())?;

        for row in rows.flatten() {
            let (id, title, summary, use_cases, tags, note, content, url) = row;
            let title_l = title.to_lowercase();
            let summary_l = summary.to_lowercase();
            let use_cases_l = use_cases.to_lowercase();
            let tags_l = tags.to_lowercase();
            let note_l = note.to_lowercase();
            let content_l = content.to_lowercase();
            let url_l = url.to_lowercase();

            let mut total = 0.0;
            for term in terms {
                let t = term.to_lowercase();
                if t.is_empty() {
                    continue;
                }
                if title_l.contains(&t) {
                    total += 5.0;
                }
                if tags_l.contains(&t) {
                    total += 4.0;
                }
                if summary_l.contains(&t) {
                    total += 3.0;
                }
                if use_cases_l.contains(&t) {
                    total += 2.5;
                }
                if note_l.contains(&t) {
                    total += 2.0;
                }
                if url_l.contains(&t) {
                    total += 2.0;
                }
                if content_l.contains(&t) {
                    total += 1.0;
                }
            }
            if total > 0.0 {
                scores.insert(id, total);
            }
        }
        Ok(scores)
    }
}

fn row_to_item(row: &rusqlite::Row<'_>) -> rusqlite::Result<PebbleItem> {
    let use_cases_json: String = row.get(5)?;
    let tags_json: String = row.get(6)?;
    let use_cases: Vec<String> = serde_json::from_str(&use_cases_json).unwrap_or_default();
    let tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();

    Ok(PebbleItem {
        id: row.get(0)?,
        item_type: row.get(1)?,
        title: row.get(2)?,
        url: row.get(3)?,
        summary: row.get(4)?,
        use_cases,
        tags,
        image: row.get(7)?,
        image_data_url: None,
        source: row.get(8)?,
        status: row.get(9)?,
        note: row.get(10)?,
        content: row.get(11)?,
        created_at: row.get(12)?,
        updated_at: row.get(13)?,
    })
}

fn split_query_terms(q: &str) -> Vec<String> {
    let mut terms: Vec<String> = q
        .split(|c: char| c.is_whitespace() || matches!(c, ',' | '，' | '。' | ';' | '；' | '/' | '\\' | '|' | ':'))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if terms.is_empty() && !q.trim().is_empty() {
        terms.push(q.trim().to_string());
    }
    terms
}

fn build_fts_query(raw: &str) -> Option<String> {
    let terms = split_query_terms(raw);
    let escaped: Vec<String> = terms
        .into_iter()
        .map(|t| t.replace('"', ""))
        .filter(|t| !t.is_empty())
        .map(|t| format!("\"{t}\""))
        .collect();
    if escaped.is_empty() {
        None
    } else {
        Some(escaped.join(" OR "))
    }
}

fn contains_cjk(s: &str) -> bool {
    s.chars().any(|c| {
        matches!(
            c as u32,
            0x4E00..=0x9FFF | 0x3400..=0x4DBF | 0x3040..=0x30FF | 0xAC00..=0xD7AF
        )
    })
}

fn normalize_scores(map: &mut HashMap<String, f64>) {
    let max_val = map
        .values()
        .copied()
        .fold(0.0_f64, |acc, v| if v > acc { v } else { acc });
    if max_val > 0.0 {
        for v in map.values_mut() {
            *v /= max_val;
        }
    }
}

pub fn encode_vector(vec: &[f32]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(vec.len() * 4);
    for &f in vec {
        bytes.extend_from_slice(&f.to_le_bytes());
    }
    bytes
}

pub fn decode_vector(bytes: &[u8]) -> Vec<f32> {
    bytes
        .chunks_exact(4)
        .map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect()
}

pub fn cosine_similarity(a: &[f32], b: &[f32]) -> f64 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    let mut dot = 0.0_f64;
    let mut na = 0.0_f64;
    let mut nb = 0.0_f64;
    for (&x, &y) in a.iter().zip(b.iter()) {
        let xf = x as f64;
        let yf = y as f64;
        dot += xf * yf;
        na += xf * xf;
        nb += yf * yf;
    }
    let denom = na.sqrt() * nb.sqrt();
    if denom == 0.0 {
        0.0
    } else {
        dot / denom
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn sample_item(id: &str, item_type: &str, title: &str, summary: &str, tags: Vec<&str>) -> PebbleItem {
        PebbleItem {
            id: id.to_string(),
            item_type: item_type.to_string(),
            title: title.to_string(),
            url: Some(format!("https://example.com/{id}")),
            summary: summary.to_string(),
            use_cases: vec!["日常开发".to_string()],
            tags: tags.into_iter().map(|s| s.to_string()).collect(),
            image: None,
            image_data_url: None,
            source: "desktop".to_string(),
            status: "ready".to_string(),
            note: String::new(),
            content: String::new(),
            created_at: "2026-12-31T10:00:00Z".to_string(),
            updated_at: "2026-12-31T10:00:00Z".to_string(),
        }
    }

    #[test]
    fn fts5_and_cjk_fallback_search() {
        let db = Database::open_in_memory().unwrap();
        let a = sample_item(
            "1",
            "website",
            "Lucide Icons",
            "免费开源的 SVG 图标库",
            vec!["图标", "前端"],
        );
        let b = sample_item(
            "2",
            "software",
            "Raycast",
            "高效 macOS 启动器与剪贴板工具",
            vec!["macOS", "效率"],
        );
        db.upsert_item(&a, &PathBuf::from("items/2026/12/1.md")).unwrap();
        db.upsert_item(&b, &PathBuf::from("items/2026/12/2.md")).unwrap();

        // English FTS5 query
        let hits = db
            .search(
                &SearchQuery {
                    query: "Lucide".to_string(),
                    ..Default::default()
                },
                None,
            )
            .unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].item.id, "1");
        assert_eq!(hits[0].match_type, "fts");

        // CJK substring query (where unicode61 alone would miss!)
        let cjk_hits = db
            .search(
                &SearchQuery {
                    query: "图标库".to_string(),
                    ..Default::default()
                },
                None,
            )
            .unwrap();
        assert_eq!(cjk_hits.len(), 1);
        assert_eq!(cjk_hits[0].item.id, "1");
    }

    #[test]
    fn hybrid_vector_and_fts_ranking() {
        let db = Database::open_in_memory().unwrap();
        let a = sample_item("1", "website", "Icons Tool", "svg vector icons", vec!["ui"]);
        let b = sample_item("2", "website", "Design System", "typography colors", vec!["design"]);
        let c = sample_item("3", "software", "Compiler", "rust build tool", vec!["rust"]);
        db.upsert_item(&a, &PathBuf::from("1.md")).unwrap();
        db.upsert_item(&b, &PathBuf::from("2.md")).unwrap();
        db.upsert_item(&c, &PathBuf::from("3.md")).unwrap();

        db.upsert_embedding("1", "test", &[0.9, 0.1, 0.0]).unwrap();
        db.upsert_embedding("2", "test", &[0.85, 0.15, 0.0]).unwrap();
        db.upsert_embedding("3", "test", &[0.0, 0.0, 1.0]).unwrap();

        let hits = db
            .search(
                &SearchQuery {
                    query: "icons".to_string(),
                    ..Default::default()
                },
                Some(&[1.0, 0.0, 0.0]),
            )
            .unwrap();

        assert_eq!(hits[0].item.id, "1");
        assert_eq!(hits[0].match_type, "hybrid");
        assert_eq!(hits[1].item.id, "2");
        assert_eq!(hits[1].match_type, "vector");
        assert!(hits[0].score > hits[1].score);
    }

    #[test]
    fn stats_and_filters_work() {
        let db = Database::open_in_memory().unwrap();
        let a = sample_item("1", "website", "A", "", vec!["rust", "tool"]);
        let b = sample_item("2", "article", "B", "", vec!["rust"]);
        db.upsert_item(&a, &PathBuf::from("1.md")).unwrap();
        db.upsert_item(&b, &PathBuf::from("2.md")).unwrap();

        let stats = db.get_stats().unwrap();
        assert_eq!(stats.total, 2);
        assert_eq!(stats.by_type.get("website").copied(), Some(1));
        assert_eq!(stats.tags[0].tag, "rust");
        assert_eq!(stats.tags[0].count, 2);

        let filtered = db.list_items(Some("article"), Some("rust"), None, None).unwrap();
        assert_eq!(filtered.len(), 1);
        assert_eq!(filtered[0].id, "2");
    }
}
