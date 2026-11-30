use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

// Version 6 fences forum v2 quorum/vote changes from 0.7 writers; version 5 fenced forum v1,
// version 4 fenced practice records/occurrences, version 3 fenced daily.
// The table layout stays compatible, but old EXEs must refuse the new ledger.
const DATABASE_VERSION: i64 = 11;
const MAX_PACK_BYTES: usize = 32 * 1024 * 1024;
pub(crate) type LabResult<T> = Result<T, String>;
pub(crate) fn sql_error(_: rusqlite::Error) -> String {
    "实验库操作失败，未提交本次改动".into()
}
pub(crate) fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}
pub(crate) fn checksum(s: &str) -> String {
    format!("{:x}", Sha256::digest(s.as_bytes()))
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SavedPack {
    pub revision: i64,
    pub json: String,
    pub source_json: Option<String>,
    pub checksum: String,
    pub restored_from: Option<i64>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotInfo {
    pub revision: i64,
    pub created_ms: i64,
    pub checksum: String,
    pub task_count: i64,
    pub diary_count: i64,
    pub restored_from: Option<i64>,
    pub pinned: bool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LabStatus {
    pub database_version: i64,
    pub database_file: String,
    pub revision: i64,
    pub snapshots: i64,
    pub tasks: i64,
    pub diaries: i64,
    pub database_bytes: u64,
    pub history_bytes: i64,
    pub source_bytes: i64,
    pub backup_directory: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiaryHit {
    pub id: String,
    pub date: String,
    pub title: String,
    pub body: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub revision: i64,
    pub pack_file: String,
    pub original_file: Option<String>,
    pub checksum: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HistoryPolicy {
    pub keep_recent: usize,
    pub max_mi_b: usize,
    pub keep_daily_days: usize,
}
impl Default for HistoryPolicy {
    fn default() -> Self {
        Self {
            keep_recent: 100,
            max_mi_b: 128,
            keep_daily_days: 30,
        }
    }
}
impl HistoryPolicy {
    fn validate(&self) -> LabResult<()> {
        if !(1..=1000).contains(&self.keep_recent)
            || !(16..=4096).contains(&self.max_mi_b)
            || self.keep_daily_days > 365
        {
            return Err("历史策略范围：最近1～1000份，16～4096MiB，每日记录0～365天".into());
        }
        Ok(())
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPage {
    pub entries: Vec<SnapshotInfo>,
    pub has_more: bool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupPlan {
    pub revision: i64,
    pub remove_count: usize,
    pub retained_count: usize,
    pub reclaimable_bytes: i64,
    pub protected_count: usize,
    pub over_budget: bool,
    #[serde(skip)]
    remove: Vec<i64>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupResult {
    pub removed: usize,
    pub backup: crate::maintenance::DatabaseBackup,
    pub compacted: bool,
}

pub(crate) fn read_saved(conn: &Connection, revision: i64) -> LabResult<Option<SavedPack>> {
    let version: i64 = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(sql_error)?;
    let sql = if version == 1 {
        "SELECT revision,payload,source_json,checksum,restored_from,NULL FROM snapshots WHERE revision=?1"
    } else {
        "SELECT s.revision,s.payload,COALESCE(s.source_json,o.raw),s.checksum,s.restored_from,s.source_hash FROM snapshots s LEFT JOIN import_sources o ON o.hash=s.source_hash WHERE s.revision=?1"
    };
    let row = conn
        .query_row(sql, [revision], |r| {
            Ok((
                SavedPack {
                    revision: r.get(0)?,
                    json: r.get(1)?,
                    source_json: r.get(2)?,
                    checksum: r.get(3)?,
                    restored_from: r.get(4)?,
                },
                r.get::<_, Option<String>>(5)?,
            ))
        })
        .optional()
        .map_err(sql_error)?;
    if let Some((saved, hash)) = row {
        if checksum(&saved.json) != saved.checksum {
            return Err("快照校验不匹配，拒绝读取或自动修复".into());
        }
        if let Some(hash) = hash {
            if saved.source_json.as_deref().map(checksum).as_deref() != Some(hash.as_str()) {
                return Err("导入原件校验不匹配".into());
            }
        }
        Ok(Some(saved))
    } else {
        Ok(None)
    }
}

pub struct Repository {
    conn: Connection,
    root: PathBuf,
}
impl Repository {
    pub fn open(root: &Path) -> LabResult<Self> {
        fs::create_dir_all(root).map_err(|_| "无法建立独立实验目录")?;
        let mut conn = Connection::open(root.join("lab.sqlite3")).map_err(sql_error)?;
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(sql_error)?;
        if version > DATABASE_VERSION {
            return Err("实验数据库来自更新版本，拒绝降级覆盖".into());
        }
        conn.busy_timeout(Duration::from_secs(5))
            .map_err(sql_error)?;
        conn.execute_batch("PRAGMA foreign_keys=ON;")
            .map_err(sql_error)?;
        if version == 0 {
            let tx = conn.transaction().map_err(sql_error)?;
            tx.execute_batch("CREATE TABLE snapshots(
                revision INTEGER PRIMARY KEY AUTOINCREMENT, created_ms INTEGER NOT NULL,
                payload TEXT NOT NULL, source_json TEXT, checksum TEXT NOT NULL,
                task_count INTEGER NOT NULL, diary_count INTEGER NOT NULL,
                restored_from INTEGER REFERENCES snapshots(revision));
                CREATE TABLE active(singleton INTEGER PRIMARY KEY CHECK(singleton=1), revision INTEGER NOT NULL REFERENCES snapshots(revision));
                CREATE TABLE task_rows(id TEXT PRIMARY KEY, name TEXT NOT NULL, parent TEXT, done INTEGER NOT NULL,
                    plan TEXT, plan_period TEXT, plan_order REAL, quadrant TEXT, project_id TEXT, payload TEXT NOT NULL);
                CREATE TABLE diary_rows(id TEXT PRIMARY KEY, date TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
                    body TEXT NOT NULL, updated_at TEXT NOT NULL, payload TEXT NOT NULL);
                PRAGMA user_version=1;").map_err(sql_error)?;
            tx.commit().map_err(sql_error)?;
        }
        if version == 1 {
            // Validate and back up the exact old database BEFORE changing schema.
            let has_active: bool = conn
                .query_row("SELECT EXISTS(SELECT 1 FROM active)", [], |r| r.get(0))
                .map_err(sql_error)?;
            if has_active {
                crate::maintenance::backup_connection(&conn, root, "before-upgrade-v1-to-v2")?;
            }
        }
        if version < 2 {
            let tx = conn.transaction().map_err(sql_error)?;
            tx.execute_batch("CREATE TABLE import_sources(hash TEXT PRIMARY KEY,raw TEXT NOT NULL);
                ALTER TABLE snapshots ADD COLUMN source_hash TEXT REFERENCES import_sources(hash);
                ALTER TABLE snapshots ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
                CREATE TABLE history_policy(singleton INTEGER PRIMARY KEY CHECK(singleton=1),policy TEXT NOT NULL);").map_err(sql_error)?;
            let originals: Vec<String> = {
                let mut stmt = tx
                    .prepare(
                        "SELECT DISTINCT source_json FROM snapshots WHERE source_json IS NOT NULL",
                    )
                    .map_err(sql_error)?;
                let rows = stmt.query_map([], |r| r.get(0)).map_err(sql_error)?;
                rows.collect::<Result<_, _>>().map_err(sql_error)?
            };
            for raw in originals {
                let hash = checksum(&raw);
                tx.execute(
                    "INSERT INTO import_sources(hash,raw) VALUES(?1,?2)",
                    params![hash, raw],
                )
                .map_err(sql_error)?;
                tx.execute(
                    "UPDATE snapshots SET source_hash=?1,source_json=NULL WHERE source_json=?2",
                    params![hash, raw],
                )
                .map_err(sql_error)?;
            }
            tx.execute_batch("UPDATE snapshots SET pinned=1 WHERE revision=(SELECT MIN(revision) FROM snapshots) OR restored_from IS NOT NULL;
                UPDATE snapshots SET pinned=1 WHERE source_hash IS NOT NULL AND source_hash IS NOT (SELECT old.source_hash FROM snapshots old WHERE old.revision<snapshots.revision ORDER BY old.revision DESC LIMIT 1);
                PRAGMA user_version=2;").map_err(sql_error)?;
            tx.commit().map_err(sql_error)?;
        }
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;")
            .map_err(sql_error)?;
        let check: String = conn
            .query_row("PRAGMA quick_check", [], |r| r.get(0))
            .map_err(sql_error)?;
        if check != "ok" {
            return Err("实验库完整性检查失败；没有重建或覆盖数据库".into());
        }
        Ok(Self {
            conn,
            root: root.to_owned(),
        })
    }
    fn revision(&self) -> LabResult<i64> {
        Ok(self
            .conn
            .query_row("SELECT revision FROM active WHERE singleton=1", [], |r| {
                r.get(0)
            })
            .optional()
            .map_err(sql_error)?
            .unwrap_or(0))
    }
    pub fn status(&self) -> LabResult<LabStatus> {
        let count = |table: &str| {
            self.conn
                .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))
                .map_err(sql_error)
        };
        Ok(LabStatus {
            database_version: self
                .conn
                .query_row("PRAGMA user_version", [], |r| r.get(0))
                .map_err(sql_error)?,
            database_file: self.root.join("lab.sqlite3").display().to_string(),
            revision: self.revision()?,
            snapshots: count("snapshots")?,
            tasks: count("task_rows")?,
            diaries: count("diary_rows")?,
            database_bytes: ["lab.sqlite3", "lab.sqlite3-wal"]
                .iter()
                .filter_map(|n| fs::metadata(self.root.join(n)).ok())
                .map(|m| m.len())
                .sum(),
            history_bytes: self
                .conn
                .query_row(
                    "SELECT COALESCE(SUM(length(CAST(payload AS BLOB))),0) FROM snapshots",
                    [],
                    |r| r.get(0),
                )
                .map_err(sql_error)?,
            source_bytes: self
                .conn
                .query_row(
                    "SELECT COALESCE(SUM(length(CAST(raw AS BLOB))),0) FROM import_sources",
                    [],
                    |r| r.get(0),
                )
                .map_err(sql_error)?,
            backup_directory: self.root.join("database-backups").display().to_string(),
        })
    }
    fn get_snapshot(&self, revision: i64) -> LabResult<Option<SavedPack>> {
        read_saved(&self.conn, revision)
    }
    pub fn load(&self) -> LabResult<Option<SavedPack>> {
        self.get_snapshot(self.revision()?)
    }
    pub fn save(
        &mut self,
        json: &str,
        expected: i64,
        original: Option<&str>,
        restored_from: Option<i64>,
    ) -> LabResult<SavedPack> {
        self.save_marked(json, expected, original, restored_from, false)
    }
    /// 0.8 应用内普通保存入口：只接受当前业务 schema17，并附带本次表决操作；
    /// Rust 用“旧存档 + 操作”重算并校验裁决变更，历史格式只能走导入/恢复路径。
    pub fn save_client(
        &mut self,
        json: &str,
        expected: i64,
        original: Option<&str>,
        operations: Option<&str>,
    ) -> LabResult<SavedPack> {
        self.save_marked_ops(json, expected, original, None, false, operations, true)
    }
    fn save_marked(
        &mut self,
        json: &str,
        expected: i64,
        original: Option<&str>,
        restored_from: Option<i64>,
        force_pin: bool,
    ) -> LabResult<SavedPack> {
        self.save_marked_ops(json, expected, original, restored_from, force_pin, None, false)
    }
    fn save_marked_ops(
        &mut self,
        json: &str,
        expected: i64,
        original: Option<&str>,
        restored_from: Option<i64>,
        force_pin: bool,
        operations: Option<&str>,
        strict_schema: bool,
    ) -> LabResult<SavedPack> {
        let pack = validate_pack(json)?;
        let previous = self.load()?;
        if strict_schema {
            let new_schema = pack["schema"].as_u64().unwrap_or(0);
            if new_schema != 22 {
                return Err("正常保存必须使用当前业务格式 schema22；历史格式请通过导入或恢复处理".into());
            }
            if let Some(previous) = &previous {
                let old_schema = serde_json::from_str::<Value>(&previous.json)
                    .map_err(|_| "旧整包无法读取")?["schema"]
                    .as_u64()
                    .unwrap_or(0);
                if old_schema < 22
                    && operations.is_some_and(|raw| {
                        let raw = raw.trim();
                        !raw.is_empty() && raw != "[]"
                    })
                {
                    return Err("旧格式升级保存不能携带表决操作".into());
                }
            }
        }
        // 表决保护：仅当新旧整包都是 forum v2 的正常业务保存时，用操作凭据重算裁决变更；
        // 升级、导入与历史快照恢复走各自的受控路径，不套用本规则。
        if !force_pin && restored_from.is_none() && original.is_none() {
            if let Some(previous) = &previous {
                if previous.revision != expected {
                    return Err("存档已变化，未写入新的论道裁决".into());
                }
                let old_pack: Value =
                    serde_json::from_str(&previous.json).map_err(|_| "旧整包无法读取")?;
                if old_pack["schema"].as_u64().is_some_and(|v| v >= 17)
                    && pack["schema"].as_u64().is_some_and(|v| v >= 17)
                {
                    crate::forum::validate_transition(
                        &old_pack["data"]["forum"],
                        &pack["data"]["forum"],
                        operations,
                    )?;
                }
            }
        }
        let target_version = if pack["schema"] == 22 { 11 } else if pack["schema"] == 21 {
            10
        } else if pack["schema"] == 20 {
            9
        } else if pack["schema"] == 19 {
            8
        } else if pack["schema"] == 18 {
            7
        } else if pack["schema"] == 17 {
            6
        } else if pack["schema"] == 16 {
            5
        } else if pack["schema"] == 15 {
            4
        } else if pack["schema"] == 14 {
            3
        } else {
            2
        };
        let current_version: i64 = self
            .conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(sql_error)?;
        if pack["schema"].as_u64().unwrap_or(0) >= 14 {
            if let Some(old) = self.load()? {
                let db_version: i64 = self
                    .conn
                    .query_row("PRAGMA user_version", [], |r| r.get(0))
                    .map_err(sql_error)?;
                if serde_json::from_str::<Value>(&old.json).map_err(|_| "旧整包无法读取")?["schema"]
                    .as_u64()
                    .unwrap_or(0)
                    < pack["schema"].as_u64().unwrap_or(0)
                    || db_version < target_version
                {
                    if old.revision != expected {
                        return Err("存档已变化，未升级业务格式".into());
                    }
                    crate::maintenance::backup_connection(
                        &self.conn,
                        &self.root,
                        if pack["schema"] == 22 { "before-business-schema-22" } else if pack["schema"] == 21 {
                            "before-business-schema-21"
                        } else if pack["schema"] == 20 {
                            "before-business-schema-20"
                        } else if pack["schema"] == 19 {
                            "before-business-schema-19"
                        } else if pack["schema"] == 18 {
                            "before-business-schema-18"
                        } else if pack["schema"] == 17 {
                            "before-business-schema-17"
                        } else if pack["schema"] == 16 {
                            "before-business-schema-16"
                        } else if pack["schema"] == 15 {
                            "before-business-schema-15"
                        } else {
                            "before-business-schema-14"
                        },
                    )?;
                }
            }
        }
        if let Some(source) = original {
            if source.len() > MAX_PACK_BYTES
                || serde_json::from_str::<Value>(source.trim_start_matches('\u{feff}')).is_err()
            {
                return Err("导入原件不是有效JSON或超过实验版32MiB限制".into());
            }
        }
        let digest = checksum(json);
        // Revision checked inside the same SQLite write transaction, not just in the UI.
        let tx = self
            .conn
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(sql_error)?;
        let current: i64 = tx
            .query_row("SELECT revision FROM active WHERE singleton=1", [], |r| {
                r.get(0)
            })
            .optional()
            .map_err(sql_error)?
            .unwrap_or(0);
        if current != expected {
            return Err("实验存档已变化，请先重新载入；未覆盖较新的记录".into());
        }
        let data = &pack["data"];
        let tasks = task_projection(data);
        let diaries = data["diary"].as_array().unwrap();
        let source_hash = original.map(checksum);
        if let Some(source) = original {
            tx.execute(
                "INSERT OR IGNORE INTO import_sources(hash,raw) VALUES(?1,?2)",
                params![source_hash, source],
            )
            .map_err(sql_error)?;
            let stored: String = tx
                .query_row(
                    "SELECT raw FROM import_sources WHERE hash=?1",
                    [source_hash.as_deref()],
                    |r| r.get(0),
                )
                .map_err(sql_error)?;
            if stored != source {
                return Err("已有导入原件校验异常；未提交改动".into());
            }
        }
        let previous_source: Option<String> = tx
            .query_row(
                "SELECT source_hash FROM snapshots WHERE revision=?1",
                [current],
                |r| r.get(0),
            )
            .optional()
            .map_err(sql_error)?
            .flatten();
        let pinned =
            force_pin || current == 0 || restored_from.is_some() || previous_source != source_hash;
        tx.execute("INSERT INTO snapshots(created_ms,payload,source_hash,checksum,task_count,diary_count,restored_from,pinned) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
            params![now_ms(),json,source_hash,digest,tasks.len() as i64,diaries.len() as i64,restored_from,pinned]).map_err(sql_error)?;
        let revision = tx.last_insert_rowid();
        tx.execute("DELETE FROM task_rows WHERE id NOT IN (SELECT json_extract(value,'$.id') FROM json_each(?1))",[serde_json::to_string(&tasks).map_err(|_| "任务索引序列化失败")?]).map_err(sql_error)?;
        tx.execute("DELETE FROM diary_rows WHERE id NOT IN (SELECT json_extract(value,'$.id') FROM json_each(?1,'$.data.diary'))",[json]).map_err(sql_error)?;
        // Release changed unique dates before upserting (two entries may swap dates).
        tx.execute("DELETE FROM diary_rows WHERE id IN (SELECT json_extract(value,'$.id') FROM json_each(?1,'$.data.diary') WHERE json_extract(value,'$.date') IS NOT diary_rows.date AND json_extract(value,'$.id')=diary_rows.id)",[json]).map_err(sql_error)?;
        for n in tasks {
            tx.execute("INSERT INTO task_rows(id,name,parent,done,plan,plan_period,plan_order,quadrant,project_id,payload) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10) ON CONFLICT(id) DO UPDATE SET name=excluded.name,parent=excluded.parent,done=excluded.done,plan=excluded.plan,plan_period=excluded.plan_period,plan_order=excluded.plan_order,quadrant=excluded.quadrant,project_id=excluded.project_id,payload=excluded.payload WHERE task_rows.payload<>excluded.payload",
                params![n["id"].as_str(), n["n"].as_str().unwrap_or(""), n["parent"].as_str(), n["done"].as_bool().unwrap_or(false), n["plan"].as_str(), n["planPeriod"].as_str(), n["planOrder"].as_f64(), n["quadrant"].as_str(), n["projectId"].as_str(), n.to_string()]).map_err(sql_error)?;
        }
        for e in diaries {
            tx.execute("INSERT INTO diary_rows(id,date,title,body,updated_at,payload) VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(id) DO UPDATE SET date=excluded.date,title=excluded.title,body=excluded.body,updated_at=excluded.updated_at,payload=excluded.payload WHERE diary_rows.payload<>excluded.payload",
                params![e["id"].as_str(), e["date"].as_str(), e["title"].as_str(), e["body"].as_str(), e["updatedAt"].as_str(), e.to_string()]).map_err(sql_error)?;
        }
        tx.execute("INSERT INTO active(singleton,revision) VALUES(1,?1) ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision", [revision]).map_err(sql_error)?;
        if current_version < target_version {
            tx.pragma_update(None, "user_version", target_version)
                .map_err(sql_error)?;
        }
        tx.commit().map_err(sql_error)?;
        Ok(SavedPack {
            revision,
            json: json.into(),
            source_json: original.map(str::to_owned),
            checksum: digest,
            restored_from,
        })
    }
    pub fn history_page(&self, before: Option<i64>, limit: usize) -> LabResult<HistoryPage> {
        let limit = limit.clamp(1, 50);
        let mut stmt = self.conn.prepare("SELECT revision,created_ms,checksum,task_count,diary_count,restored_from,pinned FROM snapshots WHERE (?1 IS NULL OR revision<?1) ORDER BY revision DESC LIMIT ?2").map_err(sql_error)?;
        let rows = stmt
            .query_map(params![before, (limit + 1) as i64], |r| {
                Ok(SnapshotInfo {
                    revision: r.get(0)?,
                    created_ms: r.get(1)?,
                    checksum: r.get(2)?,
                    task_count: r.get(3)?,
                    diary_count: r.get(4)?,
                    restored_from: r.get(5)?,
                    pinned: r.get(6)?,
                })
            })
            .map_err(sql_error)?;
        let mut entries = rows.collect::<Result<Vec<_>, _>>().map_err(sql_error)?;
        let has_more = entries.len() > limit;
        entries.truncate(limit);
        Ok(HistoryPage { entries, has_more })
    }
    #[cfg(test)]
    pub fn history(&self) -> LabResult<Vec<SnapshotInfo>> {
        Ok(self.history_page(None, 50)?.entries)
    }
    pub fn restore(&mut self, revision: i64, expected: i64) -> LabResult<SavedPack> {
        let saved = self.get_snapshot(revision)?.ok_or("快照不存在")?;
        if self.revision()? != expected {
            return Err("存档已变化，请重新确认回档".into());
        }
        self.database_backup("before-history-restore")?;
        self.save(
            &saved.json,
            expected,
            saved.source_json.as_deref(),
            Some(revision),
        )
    }
    pub fn search_diary(&self, query: &str) -> LabResult<Vec<DiaryHit>> {
        let terms: Vec<&str> = query.split_whitespace().take(20).collect();
        let conditions: Vec<&str> = terms
            .iter()
            .map(|_| "instr(lower(title||char(10)||body||char(10)||date),lower(?))>0")
            .collect();
        let condition = if conditions.is_empty() {
            "1".into()
        } else {
            conditions.join(" AND ")
        };
        let sql = format!("SELECT id,date,title,body FROM diary_rows WHERE {condition} ORDER BY date DESC LIMIT 100");
        let mut stmt = self.conn.prepare(&sql).map_err(sql_error)?;
        let rows = stmt
            .query_map(params_from_iter(terms), |r| {
                Ok(DiaryHit {
                    id: r.get(0)?,
                    date: r.get(1)?,
                    title: r.get(2)?,
                    body: r.get(3)?,
                })
            })
            .map_err(sql_error)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(sql_error)
    }
    pub fn database_backup(&self, reason: &str) -> LabResult<crate::maintenance::DatabaseBackup> {
        crate::maintenance::backup_connection(&self.conn, &self.root, reason)
    }
    pub fn database_backups(&self) -> LabResult<Vec<crate::maintenance::DatabaseBackup>> {
        crate::maintenance::list_backups(&self.root)
    }
    pub fn verify_backup(&self, id: &str) -> LabResult<crate::maintenance::VerifiedBackup> {
        crate::maintenance::verify_backup(&self.root, id)
    }
    pub fn restore_backup(&mut self, id: &str, expected: i64) -> LabResult<SavedPack> {
        let verified = self.verify_backup(id)?;
        if self.revision()? != expected {
            return Err("当前存档已变化，请重新确认恢复".into());
        }
        self.database_backup("before-backup-restore")?;
        // Restore canonical content as a NEW revision, never swap an open DB or
        // erase its history. The physical backup keeps its complete old history.
        let saved = self.save_marked(
            &verified.saved.json,
            expected,
            verified.saved.source_json.as_deref(),
            None,
            true,
        )?;
        Ok(saved)
    }
    pub fn history_policy(&self) -> LabResult<HistoryPolicy> {
        let raw: Option<String> = self
            .conn
            .query_row(
                "SELECT policy FROM history_policy WHERE singleton=1",
                [],
                |r| r.get(0),
            )
            .optional()
            .map_err(sql_error)?;
        let policy = match raw {
            Some(raw) => serde_json::from_str(&raw).map_err(|_| "历史策略损坏；未自动清理")?,
            None => HistoryPolicy::default(),
        };
        policy.validate()?;
        Ok(policy)
    }
    pub fn set_history_policy(&self, policy: HistoryPolicy) -> LabResult<()> {
        policy.validate()?;
        let raw = serde_json::to_string(&policy).map_err(|_| "无法保存历史策略")?;
        self.conn.execute("INSERT INTO history_policy(singleton,policy) VALUES(1,?1) ON CONFLICT(singleton) DO UPDATE SET policy=excluded.policy",[raw]).map_err(sql_error)?;
        Ok(())
    }
    pub fn cleanup_plan(&self) -> LabResult<CleanupPlan> {
        let policy = self.history_policy()?;
        let current = self.revision()?;
        let mut stmt=self.conn.prepare("SELECT revision,created_ms,length(CAST(payload AS BLOB)),pinned,restored_from FROM snapshots ORDER BY revision DESC").map_err(sql_error)?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, bool>(3)?,
                    r.get::<_, Option<i64>>(4)?,
                ))
            })
            .map_err(sql_error)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(sql_error)?;
        let mut keep = HashSet::new();
        let mut days = HashSet::new();
        let cutoff = now_ms() - policy.keep_daily_days as i64 * 86_400_000;
        for &(id, time, _, pinned, _) in &rows {
            // Beijing calendar day, not UTC; only the latest per eligible day.
            if pinned
                || id == current
                || (policy.keep_daily_days > 0
                    && time >= cutoff
                    && days.insert((time + 28_800_000) / 86_400_000))
            {
                keep.insert(id);
            }
        }
        let protected = keep.len();
        let budget = policy.max_mi_b as i64 * 1024 * 1024;
        let mut used: i64 = rows
            .iter()
            .filter(|r| keep.contains(&r.0))
            .map(|r| r.2)
            .sum();
        let mut recent = 0;
        for &(id, _, bytes, _, _) in &rows {
            if !keep.contains(&id) && recent < policy.keep_recent && used + bytes <= budget {
                keep.insert(id);
                used += bytes;
                recent += 1;
            }
        }
        // Existing FK restore provenance must remain resolvable after cleanup.
        loop {
            let before = keep.len();
            for &(id, _, _, _, from) in &rows {
                if keep.contains(&id) {
                    if let Some(from) = from {
                        keep.insert(from);
                    }
                }
            }
            if before == keep.len() {
                break;
            }
        }
        let remove: Vec<i64> = rows
            .iter()
            .filter(|r| !keep.contains(&r.0))
            .map(|r| r.0)
            .collect();
        let reclaimed: i64 = rows
            .iter()
            .filter(|r| !keep.contains(&r.0))
            .map(|r| r.2)
            .sum();
        let retained: i64 = rows
            .iter()
            .filter(|r| keep.contains(&r.0))
            .map(|r| r.2)
            .sum();
        Ok(CleanupPlan {
            revision: current,
            remove_count: remove.len(),
            retained_count: keep.len(),
            reclaimable_bytes: reclaimed,
            protected_count: protected,
            over_budget: retained > budget,
            remove,
        })
    }
    pub fn cleanup_history(&mut self, expected: i64) -> LabResult<CleanupResult> {
        let plan = self.cleanup_plan()?;
        if plan.revision != expected {
            return Err("存档已变化，请重新预览历史整理".into());
        }
        if plan.remove_count == 0 {
            return Err("没有可整理的历史；未删除记录".into());
        }
        let backup = self.database_backup("before-history-cleanup")?;
        let tx = self
            .conn
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(sql_error)?;
        let current: i64 = tx
            .query_row("SELECT revision FROM active WHERE singleton=1", [], |r| {
                r.get(0)
            })
            .map_err(sql_error)?;
        if current != expected {
            return Err("备份期间存档已变化；未清理记录，请重新预览".into());
        }
        for id in &plan.remove {
            tx.execute("DELETE FROM snapshots WHERE revision=?1", [id])
                .map_err(sql_error)?;
        }
        tx.commit().map_err(sql_error)?;
        // A failed VACUUM does not undo the successful history cleanup. Free pages
        // remain reusable; report this distinctly rather than claiming failure.
        let compacted = self.conn.execute_batch("VACUUM;").is_ok();
        Ok(CleanupResult {
            removed: plan.remove_count,
            backup,
            compacted,
        })
    }
    pub fn backup(&self) -> LabResult<BackupInfo> {
        let saved = self.load()?.ok_or("实验库为空，先保存一份存档")?;
        let dir = self.root.join("backups");
        fs::create_dir_all(&dir).map_err(|_| "无法建立实验备份目录")?;
        let stem = format!("snapshot-{}-{}", saved.revision, now_ms());
        fn write_new(path: &Path, data: &str) -> LabResult<()> {
            let mut file = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(path)
                .map_err(|_| "备份文件未创建，未覆盖任何文件")?;
            file.write_all(data.as_bytes())
                .and_then(|_| file.sync_all())
                .map_err(|_| "备份未完整写入，数据库未改变".to_owned())
        }
        let pack_path = dir.join(format!("{stem}.json"));
        write_new(&pack_path, &saved.json)?;
        let original_path = if let Some(ref source) = saved.source_json {
            let path = dir.join(format!("{stem}-import-original.json"));
            write_new(&path, source)?;
            Some(path.display().to_string())
        } else {
            None
        };
        Ok(BackupInfo {
            revision: saved.revision,
            pack_file: pack_path.display().to_string(),
            original_file: original_path,
            checksum: saved.checksum,
        })
    }
}

pub(crate) fn valid_date(s: &str) -> bool {
    let parts: Vec<_> = s.split('-').collect();
    if parts.len() != 3
        || parts[0].len() != 4
        || parts[1].len() != 2
        || parts[2].len() != 2
        || !parts
            .iter()
            .all(|part| part.bytes().all(|b| b.is_ascii_digit()))
    {
        return false;
    }
    let values: Option<Vec<u32>> = parts.iter().map(|p| p.parse().ok()).collect();
    let Some(v) = values else {
        return false;
    };
    let (y, m, d) = (v[0], v[1], v[2]);
    if !(1..=12).contains(&m) || y == 0 {
        return false;
    }
    let leap = y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
    let max = [
        31,
        if leap { 29 } else { 28 },
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ][(m - 1) as usize];
    (1..=max).contains(&d)
}
fn validate_daily(d: &Value, nodes: &[Value]) -> LabResult<()> {
    if d["quests"]["dailyVersion"] != 1 {
        return Err("日常账本版本缺失".into());
    }
    let records = d["quests"]["dailyRecords"]
        .as_array()
        .ok_or("日常账本缺失")?;
    let by_id: std::collections::HashMap<&str, &Value> = nodes
        .iter()
        .filter_map(|n| n["id"].as_str().map(|id| (id, n)))
        .collect();
    let mut ids = HashSet::new();
    let mut linked = HashSet::new();
    for n in nodes {
        for key in ["daily", "leisure"] {
            if n.get(key).is_some_and(|v| !v.is_boolean()) {
                return Err("日常类型或休闲标签无效".into());
            }
        }
        if n["daily"] == true
            && (n["kind"] != "task"
                || n["independent"] != true
                || n["xp"] != 0
                || n["projectId"].as_str().is_none_or(|s| s.is_empty())
                || !d["adventures"]
                    .as_array()
                    .is_some_and(|items| items.iter().any(|a| a["id"] == n["projectId"]))
                || !n["parent"].is_null()
                || n.get("dailyParentId").is_some()
                || n["plan"].as_str().is_some_and(|s| !s.is_empty()))
        {
            return Err("日常定义不合法".into());
        }
        if n["leisure"] == true && n["daily"] != true && n.get("dailyParentId").is_none() {
            return Err("休闲标签归属无效".into());
        }
        if let Some(parent) = n.get("dailyParentId") {
            let t = parent
                .as_str()
                .and_then(|id| by_id.get(id))
                .ok_or("日常安排归属不存在")?;
            if t["daily"] != true
                || t.get("dailyParentId").is_some()
                || n["kind"] != "task"
                || !n["parent"].is_null()
                || n["projectId"] != t["projectId"]
                || n["independent"] != true
                || n["xp"] != 0
            {
                return Err("日常安排归属无效".into());
            }
        }
    }
    for r in records {
        let id = r["id"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("日常记录ID无效")?;
        let t = r["taskId"]
            .as_str()
            .and_then(|id| by_id.get(id))
            .ok_or("日常记录任务不存在")?;
        if !ids.insert(id)
            || t["daily"] != true
            || t.get("dailyParentId").is_some()
            || r["date"].as_str().is_none_or(|s| !valid_date(s))
            || !matches!(r["count"].as_u64(), Some(1..=999))
            || !r["note"].is_string()
            || !r["createdAt"].is_string()
            || r.get("voided").is_some_and(|v| !v.is_boolean())
        {
            return Err("日常记录字段无效".into());
        }
        if let Some(schedule) = r.get("scheduleId") {
            let id = schedule.as_str().ok_or("日常安排ID无效")?;
            let o = by_id.get(id).ok_or("日常安排不存在")?;
            if o["dailyParentId"] != r["taskId"] {
                return Err("日常记录串联错误".into());
            }
            if r["voided"] != true && (!linked.insert(id) || o["done"] != true) {
                return Err("日常安排重复计次或状态不一致".into());
            }
        }
    }
    for n in nodes {
        if n.get("dailyParentId").is_some()
            && n["done"] == true
            && !linked.contains(n["id"].as_str().unwrap_or(""))
        {
            return Err("已完成日常安排缺少记录".into());
        }
    }
    Ok(())
}
pub(crate) fn task_projection(d: &Value) -> Vec<Value> {
    let attention = d["attention"]["version"] == 1;
    let mut values:Vec<Value> = if attention { d["attention"]["nodes"].as_array().into_iter().flatten().filter(|n|n["kind"]=="task").map(|n|{let mut n=n.clone();n["n"]=n["title"].clone();n["parent"]=n["fromId"].clone();n}).collect() } else {vec![]};
    if !attention || d["businessTasksVersion"]==1 { values.extend(d["quests"]["nodes"].as_array().into_iter().flatten().filter(|n|n["kind"]=="task").cloned()); }
    values
}

pub fn validate_pack(json: &str) -> LabResult<Value> {
    if json.len() > MAX_PACK_BYTES {
        return Err("超过实验版32MiB限制；没有导入或丢弃内容".into());
    }
    let pack: Value = serde_json::from_str(json).map_err(|_| "存档JSON格式错误")?;
    if !matches!(pack["schema"].as_u64(), Some(13..=22)) {
        return Err("桌面库只接收验证后的schema13～22整包".into());
    }
    let d = &pack["data"];
    if !d["character"].is_object()
        || !d["axes"].is_array()
        || !d["talents"].is_object()
        || !d["events"].is_array()
        || d["lifeVersion"] != 1
    {
        return Err("整包缺少必要结构".into());
    }
    let nodes = d["quests"]["nodes"].as_array().ok_or("任务节点缺失")?;
    let mut ids = HashSet::new();
    for n in nodes {
        let id = n["id"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("任务ID缺失")?;
        if !ids.insert(id) {
            return Err("任务ID重复".into());
        }
    }
    if pack["schema"].as_u64().unwrap_or(0) >= 14 {
        validate_daily(d, nodes)?;
    }
    if pack["schema"].as_u64().unwrap_or(0) >= 15 {
        crate::practice::validate(d, nodes)?;
    }
    if pack["schema"].as_u64().unwrap_or(0) >= 16 {
        crate::forum::validate(d)?;
    }
    if pack["schema"].as_u64().is_some_and(|v|v>=18) { crate::attention::validate(d)?; }
    if pack["schema"]==22 {crate::linked_resources::validate(&d["resourceHub"])?;}
    if pack["schema"].as_u64().is_some_and(|v|v>=21) && d["attention"]["lifecycleVersion"]!=1 {return Err("道状态版本缺失".into());}
    if pack["schema"].as_u64().is_some_and(|v|v>=19) {
        if d["businessTasksVersion"]!=1 || d["attention"]["taskScope"]!="skill" {return Err("事务与神通分工版本缺失".into());}
        for n in d["attention"]["nodes"].as_array().unwrap() { if ids.contains(n["id"].as_str().unwrap()) {return Err("事务与神通节点编号冲突".into());} }
    }
    let diaries = d["diary"].as_array().ok_or("日记容器缺失")?;
    let (mut entry_ids, mut dates) = (HashSet::new(), HashSet::new());
    for e in diaries {
        let id = e["id"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("日记ID缺失")?;
        let date = e["date"]
            .as_str()
            .filter(|s| valid_date(s))
            .ok_or("日记日期无效")?;
        if !entry_ids.insert(id) || !dates.insert(date) {
            return Err("日记ID或日期重复".into());
        }
        if !e["title"].is_string()
            || e["body"].as_str().is_none_or(|s| s.trim().is_empty())
            || !e["createdAt"].is_string()
            || !e["updatedAt"].is_string()
        {
            return Err("日记字段不完整".into());
        }
    }
    Ok(pack)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn pack(body: &str) -> String {
        serde_json::json!({"schema":13,"savedAt":"2030-01-01","data":{"character":{},"axes":[],"talents":{},"events":[],"lifeVersion":1,"quests":{"nodes":[{"id":"task-1","kind":"task","n":"合成任务","done":false,"plan":"2030-01-02","planPeriod":"afternoon","planOrder":3,"quadrant":"q2","custom":{"keep":true}}]},"diary":[{"id":"d1","date":"2030-01-01","title":"SW 复盘","body":body,"createdAt":"2030-01-01T08:00","updatedAt":"2030-01-01T08:00"}],"futureCustomField":{"keep":"保留未知字段"}}}).to_string()
    }
    #[test]
    fn roundtrip_and_restart_keep_exact_full_json() {
        let dir = tempfile::tempdir().unwrap();
        let json = pack("关键日记\n不丢换行");
        {
            let mut r = Repository::open(dir.path()).unwrap();
            assert_eq!(
                r.save(&json, 0, Some("{\"schema\":12}"), None)
                    .unwrap()
                    .revision,
                1
            );
        }
        let r = Repository::open(dir.path()).unwrap();
        let s = r.load().unwrap().unwrap();
        assert_eq!(s.json, json);
        assert_eq!(s.source_json.as_deref(), Some("{\"schema\":12}"));
        assert_eq!(r.status().unwrap().tasks, 1);
    }
    #[test]
    fn stale_writer_cannot_overwrite() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        let first = r.save(&pack("第一版"), 0, None, None).unwrap();
        assert!(r.save(&pack("旧窗口覆盖"), 0, None, None).is_err());
        assert_eq!(r.load().unwrap().unwrap().json, first.json);
        assert_eq!(r.history().unwrap().len(), 1);
    }
    #[test]
    fn restore_appends_history_not_destructive() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        r.save(&pack("第一版"), 0, None, None).unwrap();
        r.save(&pack("第二版"), 1, None, None).unwrap();
        let s = r.restore(1, 2).unwrap();
        assert_eq!(s.revision, 3);
        assert_eq!(s.restored_from, Some(1));
        assert_eq!(s.json, pack("第一版"));
        assert_eq!(r.history().unwrap().len(), 3);
    }
    #[test]
    fn invalid_pack_never_changes_database() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        let first = r.save(&pack("原文"), 0, None, None).unwrap();
        for bad in ["{}", "not-json", "{\"schema\":14}"] {
            assert!(r.save(bad, 1, None, None).is_err());
        }
        assert_eq!(r.load().unwrap().unwrap().json, first.json);
    }
    #[test]
    fn duplicate_dates_and_ids_rejected() {
        let mut p: Value = serde_json::from_str(&pack("内容")).unwrap();
        let e = p["data"]["diary"][0].clone();
        p["data"]["diary"].as_array_mut().unwrap().push(e);
        assert!(validate_pack(&p.to_string()).is_err());
        assert!(!valid_date("2030-02-29"));
        assert!(!valid_date("2030-+1-01"));
        assert!(!valid_date("+230-01-01"));
        assert!(valid_date("2032-02-29"));
        let mut duplicate_task: Value = serde_json::from_str(&pack("内容")).unwrap();
        let node = duplicate_task["data"]["quests"]["nodes"][0].clone();
        duplicate_task["data"]["quests"]["nodes"]
            .as_array_mut()
            .unwrap()
            .push(node);
        assert!(validate_pack(&duplicate_task.to_string()).is_err());
    }
    #[test]
    fn sql_failure_rolls_back_snapshot_and_projections() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        r.save(&pack("原文"), 0, None, None).unwrap();
        r.conn.execute_batch("CREATE TRIGGER fail_diary BEFORE INSERT ON diary_rows BEGIN SELECT RAISE(ABORT,'test'); END;").unwrap();
        assert!(r.save(&pack("不该保存"), 1, None, None).is_err());
        assert_eq!(r.load().unwrap().unwrap().json, pack("原文"));
        assert_eq!(r.status().unwrap().snapshots, 1);
        assert_eq!(r.search_diary("原文").unwrap().len(), 1);
    }
    #[test]
    fn literal_keyword_search_not_sql_injection() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        r.save(&pack("图纸 尺寸 100% _"), 0, None, None).unwrap();
        assert_eq!(r.search_diary("sw 尺寸").unwrap().len(), 1);
        assert_eq!(r.search_diary("不存在").unwrap().len(), 0);
        assert_eq!(r.search_diary("%' OR 1=1 --").unwrap().len(), 0);
        assert_eq!(r.search_diary("100%").unwrap().len(), 1);
    }
    #[test]
    fn backup_has_verifiable_pack_and_original() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        let json = pack("备份内容");
        r.save(&json, 0, Some("{\"schema\":12}"), None).unwrap();
        let backup = r.backup().unwrap();
        assert_eq!(fs::read_to_string(&backup.pack_file).unwrap(), json);
        assert_eq!(
            checksum(&fs::read_to_string(&backup.pack_file).unwrap()),
            backup.checksum
        );
        assert_eq!(
            fs::read_to_string(backup.original_file.unwrap()).unwrap(),
            "{\"schema\":12}"
        );
    }
    #[test]
    fn future_database_not_downgraded() {
        let dir = tempfile::tempdir().unwrap();
        {
            let c = Connection::open(dir.path().join("lab.sqlite3")).unwrap();
            c.execute_batch("PRAGMA user_version=12").unwrap();
        }
        assert!(Repository::open(dir.path()).is_err());
        let c = Connection::open(dir.path().join("lab.sqlite3")).unwrap();
        assert_eq!(
            c.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            12
        );
    }
    #[test]
    fn large_synthetic_pack_search_and_restore() {
        let dir = tempfile::tempdir().unwrap();
        let mut p: Value = serde_json::from_str(&pack("合成正文")).unwrap();
        let diary = p["data"]["diary"][0].clone();
        let task = p["data"]["quests"]["nodes"][0].clone();
        p["data"]["diary"] = Value::Array(
            (0..1000)
                .map(|i| {
                    let mut e = diary.clone();
                    e["id"] = format!("d{i}").into();
                    e["date"] = format!("{:04}-01-01", 2030 + i).into();
                    e["body"] = format!("千篇验证{i} {}", "合成中文内容".repeat(300)).into();
                    e
                })
                .collect(),
        );
        p["data"]["quests"]["nodes"] = Value::Array(
            (0..3000)
                .map(|i| {
                    let mut n = task.clone();
                    n["id"] = format!("t{i}").into();
                    n
                })
                .collect(),
        );
        let json = p.to_string();
        assert!(json.len() > 5_000_000);
        let mut r = Repository::open(dir.path()).unwrap();
        r.save(&json, 0, None, None).unwrap();
        assert_eq!(r.status().unwrap().tasks, 3000);
        assert_eq!(r.status().unwrap().diaries, 1000);
        assert_eq!(r.search_diary("千篇验证999").unwrap().len(), 1);
        r.save(&pack("后来的版本"), 1, None, None).unwrap();
        assert_eq!(r.restore(1, 2).unwrap().json, json);
    }
    #[test]
    fn checksum_corruption_is_not_silently_repaired() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        r.save(&pack("原文"), 0, None, None).unwrap();
        r.conn
            .execute("UPDATE snapshots SET payload='{}' WHERE revision=1", [])
            .unwrap();
        assert!(r.load().is_err());
        assert!(r.restore(1, 1).is_err());
        assert_eq!(r.history().unwrap().len(), 1);
    }
    fn make_v1(r: &Repository) {
        r.conn.execute_batch("UPDATE snapshots SET source_json=(SELECT raw FROM import_sources WHERE hash=snapshots.source_hash);
            ALTER TABLE snapshots DROP COLUMN source_hash; ALTER TABLE snapshots DROP COLUMN pinned;
            DROP TABLE import_sources; DROP TABLE history_policy; PRAGMA user_version=1;").unwrap();
    }
    #[test]
    fn v1_upgrade_is_backed_up_and_deduplicates_without_losing_history() {
        let dir = tempfile::tempdir().unwrap();
        let original = "\n{\"schema\":12,\"custom\":true}\n";
        {
            let mut r = Repository::open(dir.path()).unwrap();
            r.save(&pack("旧档一"), 0, Some(original), None).unwrap();
            r.save(&pack("旧档二"), 1, Some(original), None).unwrap();
            make_v1(&r);
        }
        let r = Repository::open(dir.path()).unwrap();
        assert_eq!(r.status().unwrap().database_version, 2);
        assert_eq!(r.load().unwrap().unwrap().json, pack("旧档二"));
        assert_eq!(
            r.load().unwrap().unwrap().source_json.as_deref(),
            Some(original)
        );
        assert_eq!(r.get_snapshot(1).unwrap().unwrap().json, pack("旧档一"));
        let count: i64 = r
            .conn
            .query_row("SELECT COUNT(*) FROM import_sources", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1);
        let repeated: i64 = r
            .conn
            .query_row(
                "SELECT COUNT(*) FROM snapshots WHERE source_json IS NOT NULL",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(repeated, 0);
        let backups = r.database_backups().unwrap();
        assert_eq!(backups.len(), 1);
        let v = r.verify_backup(&backups[0].id).unwrap();
        assert_eq!(v.backup.database_version, 1);
        assert_eq!(v.backup.snapshots, 2);
        assert_eq!(v.saved.source_json.as_deref(), Some(original));
    }
    #[test]
    fn failed_preupgrade_backup_leaves_v1_untouched() {
        let dir = tempfile::tempdir().unwrap();
        {
            let mut r = Repository::open(dir.path()).unwrap();
            r.save(&pack("不可丢失"), 0, None, None).unwrap();
            make_v1(&r);
        }
        fs::write(
            dir.path().join("database-backups"),
            "synthetic blocked directory",
        )
        .unwrap();
        assert!(Repository::open(dir.path()).is_err());
        let conn = Connection::open(dir.path().join("lab.sqlite3")).unwrap();
        assert_eq!(
            conn.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            1
        );
        assert_eq!(
            read_saved(&conn, 1).unwrap().unwrap().json,
            pack("不可丢失")
        );
    }
    #[test]
    fn physical_backup_checks_wal_history_projection_and_restores_new_revision() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        r.save(&pack("WAL中的正文"), 0, Some("{}"), None).unwrap();
        let b = r.database_backup("test").unwrap();
        assert!(b.bytes > 0);
        let saved = r.verify_backup(&b.id).unwrap().saved;
        r.save(&pack("后来修改"), 1, Some("{}"), None).unwrap();
        let restored = r.restore_backup(&b.id, 2).unwrap();
        assert_eq!(restored.json, saved.json);
        assert_eq!(restored.source_json, saved.source_json);
        assert_eq!(restored.revision, 3);
        assert_eq!(r.status().unwrap().snapshots, 3);
        assert!(r
            .database_backups()
            .unwrap()
            .iter()
            .any(|b| b.reason == "before-backup-restore"));
        assert!(r.verify_backup("../lab.sqlite3").is_err());
        r.conn
            .execute("UPDATE diary_rows SET body='broken index'", [])
            .unwrap();
        assert!(r.database_backup("bad-projection").is_err());
        assert_eq!(r.database_backups().unwrap().len(), 2);
        let mut f = fs::OpenOptions::new()
            .append(true)
            .open(&b.database_file)
            .unwrap();
        f.write_all(b"broken backup").unwrap();
        drop(f);
        assert!(r.verify_backup(&b.id).is_err());
        assert!(r.restore_backup(&b.id, 3).is_err());
        assert_eq!(r.load().unwrap().unwrap().revision, 3);
    }
    #[test]
    fn paginated_history_cleanup_is_backed_up_and_preserves_active_and_restore_sources() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        for i in 0..8 {
            r.save(&pack(&format!("修订{i}")), i, None, None).unwrap();
        }
        let current = r.restore(3, 8).unwrap();
        let first = r.history_page(None, 3).unwrap();
        assert_eq!(first.entries.len(), 3);
        assert!(first.has_more);
        assert_eq!(
            r.history_page(Some(first.entries[2].revision), 3)
                .unwrap()
                .entries[0]
                .revision,
            6
        );
        r.set_history_policy(HistoryPolicy {
            keep_recent: 1,
            max_mi_b: 16,
            keep_daily_days: 0,
        })
        .unwrap();
        let plan = r.cleanup_plan().unwrap();
        assert!(plan.remove_count > 0);
        assert!(r.cleanup_history(8).is_err());
        let result = r.cleanup_history(9).unwrap();
        assert_eq!(result.removed, plan.remove_count);
        assert_eq!(
            r.verify_backup(&result.backup.id).unwrap().backup.snapshots,
            9
        );
        assert_eq!(r.load().unwrap().unwrap().json, current.json);
        assert!(r.get_snapshot(1).unwrap().is_some());
        assert!(r.get_snapshot(3).unwrap().is_some());
        assert!(r.get_snapshot(9).unwrap().is_some());
        assert_eq!(r.save(&pack("整理后"), 9, None, None).unwrap().revision, 10);
    }
    #[test]
    fn cleanup_backup_failure_cannot_delete_history() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        for i in 0..6 {
            r.save(&pack(&format!("历史{i}")), i, None, None).unwrap();
        }
        r.set_history_policy(HistoryPolicy {
            keep_recent: 1,
            max_mi_b: 16,
            keep_daily_days: 0,
        })
        .unwrap();
        fs::write(dir.path().join("database-backups"), "blocked").unwrap();
        assert!(r.cleanup_history(6).is_err());
        assert_eq!(r.status().unwrap().snapshots, 6);
        assert_eq!(r.load().unwrap().unwrap().json, pack("历史5"));
    }
    #[test]
    fn unchanged_projection_rows_are_not_rewritten_and_date_swaps_work() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        r.save(&pack("正文1"), 0, None, None).unwrap();
        r.conn.execute_batch("CREATE TABLE changed(kind TEXT); CREATE TRIGGER task_update AFTER UPDATE ON task_rows BEGIN INSERT INTO changed VALUES('task'); END; CREATE TRIGGER diary_update AFTER UPDATE ON diary_rows BEGIN INSERT INTO changed VALUES('diary'); END;").unwrap();
        r.save(&pack("正文2"), 1, None, None).unwrap();
        let changed: i64 = r
            .conn
            .query_row("SELECT COUNT(*) FROM changed WHERE kind='task'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(changed, 0);
        let changed: i64 = r
            .conn
            .query_row("SELECT COUNT(*) FROM changed WHERE kind='diary'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(changed, 1);
        let mut p: Value = serde_json::from_str(&pack("日期交换")).unwrap();
        let mut second = p["data"]["diary"][0].clone();
        second["id"] = "d2".into();
        second["date"] = "2030-01-02".into();
        p["data"]["diary"].as_array_mut().unwrap().push(second);
        r.save(&p.to_string(), 2, None, None).unwrap();
        p["data"]["diary"][0]["date"] = "2030-01-02".into();
        p["data"]["diary"][1]["date"] = "2030-01-01".into();
        r.save(&p.to_string(), 3, None, None).unwrap();
        assert!(crate::maintenance::verify_connection(&r.conn).is_ok());
    }
    #[test]
    fn sqlite_full_keeps_previous_snapshot_and_queries() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        let first = r.save(&pack("磁盘满之前"), 0, None, None).unwrap();
        let pages: i64 = r
            .conn
            .query_row("PRAGMA page_count", [], |r| r.get(0))
            .unwrap();
        r.conn.pragma_update(None, "max_page_count", pages).unwrap();
        assert!(r
            .save(&pack(&"合成空间不足".repeat(200000)), 1, None, None)
            .is_err());
        assert_eq!(r.load().unwrap().unwrap().json, first.json);
        assert_eq!(r.status().unwrap().snapshots, 1);
        assert_eq!(r.search_diary("磁盘满之前").unwrap().len(), 1);
    }
    #[test]
    fn migration_sql_failure_rolls_back_schema_and_sources_after_valid_backup() {
        let dir = tempfile::tempdir().unwrap();
        {
            let mut r = Repository::open(dir.path()).unwrap();
            r.save(&pack("迁移回滚"), 0, Some("{}"), None).unwrap();
            make_v1(&r);
            r.conn.execute_batch("CREATE TRIGGER fail_migrate BEFORE UPDATE ON snapshots BEGIN SELECT RAISE(ABORT,'synthetic migration failure'); END;").unwrap();
        }
        assert!(Repository::open(dir.path()).is_err());
        let c = Connection::open(dir.path().join("lab.sqlite3")).unwrap();
        assert_eq!(
            c.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            1
        );
        assert_eq!(
            read_saved(&c, 1).unwrap().unwrap().source_json.as_deref(),
            Some("{}")
        );
        assert_eq!(
            c.query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE name='import_sources'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            0
        );
        assert_eq!(
            crate::maintenance::list_backups(dir.path()).unwrap().len(),
            1
        );
    }
    #[test]
    fn cleanup_sql_failure_rolls_back_all_deletes() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        for i in 0..8 {
            r.save(&pack(&format!("清理回滚{i}")), i, None, None)
                .unwrap();
        }
        r.set_history_policy(HistoryPolicy {
            keep_recent: 1,
            max_mi_b: 16,
            keep_daily_days: 0,
        })
        .unwrap();
        r.conn.execute_batch("CREATE TRIGGER fail_cleanup BEFORE DELETE ON snapshots WHEN OLD.revision=4 BEGIN SELECT RAISE(ABORT,'synthetic cleanup failure'); END;").unwrap();
        assert!(r.cleanup_history(8).is_err());
        assert_eq!(r.status().unwrap().snapshots, 8);
        assert_eq!(r.load().unwrap().unwrap().json, pack("清理回滚7"));
        assert_eq!(r.database_backups().unwrap().len(), 1);
    }
    fn daily_pack() -> Value {
        let mut p: Value = serde_json::from_str(&pack("日常合成验证")).unwrap();
        p["schema"] = 14.into();
        p["data"]["adventures"] = serde_json::json!([{"id":"p1","state":"active"}]);
        p["data"]["quests"]["dailyVersion"] = 1.into();
        p["data"]["quests"]["nodes"].as_array_mut().unwrap().extend([
            serde_json::json!({"id":"daily1","kind":"task","parent":null,"projectId":"p1","independent":true,"xp":0,"daily":true,"leisure":true,"done":false,"n":"休闲样本"}),
            serde_json::json!({"id":"occ1","kind":"task","parent":null,"projectId":"p1","independent":true,"xp":0,"dailyParentId":"daily1","done":true,"n":"休闲样本","plan":"2030-01-02","planPeriod":"afternoon"})
        ]);
        p["data"]["quests"]["dailyRecords"] = serde_json::json!([{"id":"record1","taskId":"daily1","scheduleId":"occ1","date":"2030-01-02","count":2,"note":"本机合成","createdAt":"2030-01-02T15:00"}]);
        p
    }
    #[test]
    fn daily_schema_roundtrip_backs_up_legacy_before_commit() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        let old = r.save(&pack("旧格式"), 0, None, None).unwrap();
        let next = r
            .save(&daily_pack().to_string(), old.revision, None, None)
            .unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&r.load().unwrap().unwrap().json).unwrap()["data"]
                ["quests"]["dailyRecords"][0]["count"],
            2
        );
        let backups = r.database_backups().unwrap();
        assert_eq!(backups.len(), 1);
        assert_eq!(backups[0].reason, "before-business-schema-14");
        assert_eq!(backups[0].database_version, 2);
        assert_eq!(r.status().unwrap().database_version, 3);
        assert_eq!(
            r.verify_backup(&backups[0].id).unwrap().saved.json,
            old.json
        );
        drop(r);
        let r = Repository::open(dir.path()).unwrap();
        assert_eq!(r.load().unwrap().unwrap().json, next.json);
    }
    #[test]
    fn daily_schema_bad_records_never_replace_current_data() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        let saved = r.save(&daily_pack().to_string(), 0, None, None).unwrap();
        for mode in 0..7 {
            let mut p = daily_pack();
            match mode {
                0 => {
                    p["data"]["quests"]
                        .as_object_mut()
                        .unwrap()
                        .remove("dailyRecords");
                }
                1 => p["data"]["quests"]["dailyRecords"][0]["count"] = (-1).into(),
                2 => p["data"]["quests"]["dailyRecords"][0]["taskId"] = "missing".into(),
                3 => p["data"]["quests"]["nodes"][2]["done"] = false.into(),
                4 => {
                    let record = p["data"]["quests"]["dailyRecords"][0].clone();
                    p["data"]["quests"]["dailyRecords"]
                        .as_array_mut()
                        .unwrap()
                        .push(record);
                }
                5 => p["data"]["quests"]["nodes"][1]["leisure"] = "yes".into(),
                _ => p["schema"] = 15.into(),
            };
            assert!(r.save(&p.to_string(), saved.revision, None, None).is_err());
            assert_eq!(r.load().unwrap().unwrap().json, saved.json);
        }
    }
    #[test]
    fn daily_schema_backup_failure_keeps_legacy_payload() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        let saved = r.save(&pack("旧档保护"), 0, None, None).unwrap();
        fs::write(
            dir.path().join("database-backups"),
            "synthetic backup destination obstruction",
        )
        .unwrap();
        assert!(r
            .save(&daily_pack().to_string(), saved.revision, None, None)
            .is_err());
        assert_eq!(r.load().unwrap().unwrap().json, saved.json);
        assert_eq!(r.status().unwrap().snapshots, 1);
    }
    fn forum_pack() -> Value {
        let mut p = practice_pack();
        p["schema"] = 17.into();
        p["data"]["forum"] = serde_json::json!({"version":2,"posts":[],"removed":[]});
        p
    }
    #[test]
    fn client_save_cannot_downgrade_schema_or_bypass_quorum_checks() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        let base = attention_pack();
        let first = r.save_client(&base.to_string(), 0, None, None).unwrap();
        assert_eq!(r.status().unwrap().database_version, 11);
        let mut v16 = forum_pack();
        v16["schema"] = 16.into();
        v16["data"]["forum"] = serde_json::json!({"version":1,"posts":[],"removed":[]});
        assert!(r
            .save_client(&v16.to_string(), first.revision, None, None)
            .is_err());
        let mut v15 = forum_pack();
        v15["schema"] = 15.into();
        v15["data"]["forum"] = serde_json::json!({"version":1,"posts":[],"removed":[]});
        assert!(r
            .save_client(&v15.to_string(), first.revision, None, None)
            .is_err());
        assert_eq!(r.load().unwrap().unwrap().json, first.json);
        assert_eq!(r.status().unwrap().database_version, 11);
    }
    #[test]
    fn forum_upgrade_backup_writer_fence_and_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        let old = r.save(&practice_pack().to_string(), 0, None, None).unwrap();
        let saved = r
            .save(&forum_pack().to_string(), old.revision, None, None)
            .unwrap();
        assert_eq!(r.status().unwrap().database_version, 6);
        let backups = r.database_backups().unwrap();
        assert!(backups
            .iter()
            .any(|b| b.reason == "before-business-schema-17" && b.database_version == 4));
        drop(r);
        let mut r = Repository::open(dir.path()).unwrap();
        assert_eq!(r.load().unwrap().unwrap().json, saved.json);
        let mut bad = forum_pack();
        bad["data"]["forum"]["version"] = 9.into();
        assert!(r
            .save(&bad.to_string(), saved.revision, None, None)
            .is_err());
        assert_eq!(r.load().unwrap().unwrap().json, saved.json);
    }
    #[test]
    fn forum_quorum_changes_require_operations() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        let today = crate::forum::local_date().expect("本机日期");
        let author = today[2..].replace('-', "");
        let base = attention_pack();
        let first = r.save(&base.to_string(), 0, None, None).unwrap();
        let mut post = serde_json::json!({"id":"p","date":"2026-10-17","author":"261017","title":"合成帖","body":"你好，未来的我","replies":[],"votes":[]});
        let mut with_post = base.clone();
        with_post["data"]["forum"]["posts"] = serde_json::json!([post.clone()]);
        let second = r
            .save(&with_post.to_string(), first.revision, None, None)
            .unwrap();
        // 无操作凭据却出现申请：拒绝
        let mut requested = with_post.clone();
        post["implemented"] = serde_json::json!({"requestId":"req-1","date":today,"author":author,"summary":"0.8.0 已加入表决","approvals":[],"rejections":[]});
        requested["data"]["forum"]["posts"] = serde_json::json!([post.clone()]);
        assert!(r
            .save(&requested.to_string(), second.revision, None, None)
            .is_err());
        // 带申请凭据：通过
        let ops = serde_json::json!([{"action":"request","kind":"implementation","postId":"p","requestId":"req-1","date":today,"summary":"0.8.0 已加入表决"}]);
        let saved = r
            .save_client(
                &requested.to_string(),
                second.revision,
                None,
                Some(&ops.to_string()),
            )
            .unwrap();
        assert_eq!(r.status().unwrap().database_version, 11);
        assert_eq!(r.load().unwrap().unwrap().json, saved.json);
    }
    #[test]
    fn forum_backup_and_transaction_failure_keep_previous_pack() {
        for blocked_backup in [true, false] {
            let dir = tempfile::tempdir().unwrap();
            let mut r = Repository::open(dir.path()).unwrap();
            let old = r.save(&practice_pack().to_string(), 0, None, None).unwrap();
            if blocked_backup {
                std::fs::write(dir.path().join("database-backups"), "synthetic obstruction")
                    .unwrap();
            } else {
                r.conn.execute_batch("CREATE TRIGGER fail_forum BEFORE INSERT ON snapshots BEGIN SELECT RAISE(ABORT,'synthetic failure'); END").unwrap();
            }
            assert!(r
                .save(&forum_pack().to_string(), old.revision, None, None)
                .is_err());
            assert_eq!(r.load().unwrap().unwrap().json, old.json);
            assert_eq!(r.status().unwrap().database_version, 4);
        }
    }
    fn attention_pack() -> Value {
        let mut p=forum_pack();
        let original=p["data"]["quests"].clone();
        p["schema"]=22.into();p["data"]["resourceHub"]=serde_json::json!({"resources":[],"bindings":[]});
        p["data"]["businessTasksVersion"]=1.into();
        p["data"]["legacyAttention"]=serde_json::json!({"version":1,"quests":original});
        p["data"]["quests"]["nodes"]=serde_json::json!([]);
        p["data"]["quests"]["dailyRecords"]=serde_json::json!([]);
        p["data"]["quests"]["practiceRecords"]=serde_json::json!([]);
        p["data"]["adventures"]=serde_json::json!([]);
        p["data"]["attention"]=serde_json::json!({"version":1,"taskScope":"skill","seq":1,"lifecycleVersion":1,"daos":[{"id":"d","name":"合成道","state":"active"}],"skills":[{"id":"s","daoId":"d","name":"skill"}],"nodes":[{"id":"new-task","kind":"task","title":"新格式任务","role":"execute","done":false,"skillId":"s","fromId":null,"milestoneId":null}],"plans":[],"records":[],"queuedTaskIds":[],"projects":[]});
        p
    }
    #[test]
    fn dao_lifecycle_upgrade_preserves_schema20_backup_and_blocks_old_writer() {
        let dir=tempfile::tempdir().unwrap();let mut r=Repository::open(dir.path()).unwrap();
        let mut old=attention_pack();old["schema"]=20.into();old["data"]["attention"].as_object_mut().unwrap().remove("lifecycleVersion");
        old["data"]["attention"]["daos"][0].as_object_mut().unwrap().remove("state");
        let baseline=r.save(&old.to_string(),0,None,None).unwrap();assert_eq!(r.status().unwrap().database_version,9);
        let current=attention_pack();let saved=r.save_client(&current.to_string(),baseline.revision,None,None).unwrap();assert_eq!(r.status().unwrap().database_version,11);
        let backup=r.database_backups().unwrap().into_iter().find(|b|b.reason=="before-business-schema-22").unwrap();assert_eq!(r.verify_backup(&backup.id).unwrap().saved.json,baseline.json);
        assert!(r.save_client(&old.to_string(),saved.revision,None,None).is_err());assert_eq!(r.load().unwrap().unwrap().json,saved.json);
        let raw=r.database_backup("dao-lifecycle").unwrap();assert_eq!(r.verify_backup(&raw.id).unwrap().saved.json,saved.json);
    }
    #[test]
    fn dao_lifecycle_bad_state_or_inactive_queue_never_replaces_history() {
        let dir=tempfile::tempdir().unwrap();let mut r=Repository::open(dir.path()).unwrap();let p=attention_pack();let saved=r.save_client(&p.to_string(),0,None,None).unwrap();
        for mode in 0..5 {let mut bad=p.clone();match mode {
            0=>{bad["data"]["attention"].as_object_mut().unwrap().remove("lifecycleVersion");},
            1=>{bad["data"]["attention"]["daos"][0]["state"]="unknown".into();},
            2=>{bad["data"]["attention"]["daos"][0]["state"]="paused".into();},
            3=>{bad["data"]["attention"]["daos"][0]["state"]="deleted".into();bad["data"]["attention"]["daos"][0]["deletedAt"]="2030-01-08T08:00:00Z".into();},
            _=>{bad["data"]["attention"]["daos"][0]["state"]="paused".into();bad["data"]["attention"]["daos"][0]["pausedAt"]="2030-01-08T08:00:00Z".into();bad["data"]["attention"]["queuedTaskIds"]=serde_json::json!(["new-task"]);}
        }assert!(r.save_client(&bad.to_string(),saved.revision,None,None).is_err());assert_eq!(r.load().unwrap().unwrap().json,saved.json);}
    }
    #[test]
    fn business_and_skill_tasks_roundtrip_together_with_daily_ledger_and_projection() {
        let dir=tempfile::tempdir().unwrap();let mut r=Repository::open(dir.path()).unwrap();
        let mut p=attention_pack();let old=daily_pack();
        p["data"]["quests"]=old["data"]["quests"].clone();
        p["data"]["adventures"]=old["data"]["adventures"].clone();p["data"]["attention"]["projects"]=old["data"]["adventures"].clone();
        for key in ["adventures"] {for project in p["data"][key].as_array_mut().unwrap(){project["title"]="synthetic project".into();project["logs"]=serde_json::json!([]);}}
        p["data"]["attention"]["projects"]=p["data"]["adventures"].clone();
        p["data"]["quests"]["practiceVersion"]=1.into();p["data"]["quests"]["practiceRecords"]=serde_json::json!([]);
        let saved=r.save_client(&p.to_string(),0,None,None).unwrap();
        assert_eq!(r.status().unwrap().tasks,task_projection(&p["data"]).len() as i64);
        let backup=r.database_backup("mixed-task-test").unwrap();assert_eq!(r.verify_backup(&backup.id).unwrap().saved.json,saved.json);
        let mut bad=p.clone();bad["data"]["attention"]["nodes"][0]["skillId"]=Value::Null;assert!(r.save_client(&bad.to_string(),saved.revision,None,None).is_err());
        bad=p.clone();bad["data"]["attention"]["nodes"][0]["id"]=bad["data"]["quests"]["nodes"][0]["id"].clone();assert!(r.save_client(&bad.to_string(),saved.revision,None,None).is_err());
        assert_eq!(r.load().unwrap().unwrap().json,saved.json);
    }
    #[test]
    fn schema18_to20_upgrade_verifies_backup_and_blocks_previous_writer() {
        let dir=tempfile::tempdir().unwrap();let mut r=Repository::open(dir.path()).unwrap();
        let mut old=attention_pack();old["schema"]=18.into();old["data"].as_object_mut().unwrap().remove("businessTasksVersion");old["data"]["attention"].as_object_mut().unwrap().remove("taskScope");
        let baseline=r.save(&old.to_string(),0,None,None).unwrap();assert_eq!(r.status().unwrap().database_version,7);
        let saved=r.save_client(&attention_pack().to_string(),baseline.revision,None,None).unwrap();assert_eq!(r.status().unwrap().database_version,11);
        let backup=r.database_backups().unwrap().into_iter().find(|b|b.reason=="before-business-schema-22").unwrap();assert_eq!(backup.database_version,7);assert_eq!(r.verify_backup(&backup.id).unwrap().saved.json,baseline.json);
        assert!(r.save_client(&old.to_string(),saved.revision,None,None).is_err());
    }
    #[test]
    fn schema19_to20_upgrade_keeps_affair_queue_and_backup() {
        let dir=tempfile::tempdir().unwrap();let mut r=Repository::open(dir.path()).unwrap();
        let mut old=attention_pack();old["schema"]=19.into();
        let baseline=r.save(&old.to_string(),0,None,None).unwrap();assert_eq!(r.status().unwrap().database_version,8);
        let mut next=attention_pack();next["data"]["attention"]["queuedAffairIds"]=serde_json::json!(["q1"]);
        let saved=r.save_client(&next.to_string(),baseline.revision,None,None).unwrap();assert_eq!(r.status().unwrap().database_version,11);
        let backup=r.database_backups().unwrap().into_iter().find(|b|b.reason=="before-business-schema-22").unwrap();
        assert_eq!(backup.database_version,8);
        assert_eq!(r.verify_backup(&backup.id).unwrap().saved.json,baseline.json);
        assert!(r.save_client(&old.to_string(),saved.revision,None,None).is_err());
    }
    #[test]
    fn attention_upgrade_backup_projection_and_legacy_writer_fence() {
        let dir=tempfile::tempdir().unwrap();let mut r=Repository::open(dir.path()).unwrap();
        let old=r.save(&forum_pack().to_string(),0,None,None).unwrap();
        let pack=attention_pack();let saved=r.save_client(&pack.to_string(),old.revision,None,None).unwrap();
        assert_eq!(r.status().unwrap().database_version,11);
        assert!(r.database_backups().unwrap().iter().any(|b|b.reason=="before-business-schema-22"&&b.database_version==6));
        assert!(r.save_client(&forum_pack().to_string(),saved.revision,None,None).is_err());
        let backup=r.database_backup("attention-test").unwrap();
        assert_eq!(r.verify_backup(&backup.id).unwrap().saved.json,saved.json);
        assert_eq!(r.status().unwrap().tasks,1);
    }
    #[test]
    fn attention_duplicate_progress_and_imported_experience_rejected_without_overwrite() {
        let dir=tempfile::tempdir().unwrap();let mut r=Repository::open(dir.path()).unwrap();
        let mut pack=attention_pack();pack["data"]["attention"]["plans"]=serde_json::json!([{"id":"p1","taskId":"new-task","date":"2030-01-08","slot":"unspecified","order":1}]);
        let record=serde_json::json!({"id":"r1","taskId":"new-task","skillId":"s","date":"2030-01-08","role":"execute","count":1,"xp":0,"planId":"p1","void":false,"imported":true});
        pack["data"]["attention"]["records"]=serde_json::json!([record.clone()]);
        let saved=r.save_client(&pack.to_string(),0,None,None).unwrap();
        let mut bad=pack.clone();bad["data"]["attention"]["records"][0]["xp"]=100.into();
        assert!(r.save_client(&bad.to_string(),saved.revision,None,None).is_err());
        let mut duplicate=record;duplicate["id"]="r2".into();bad=pack;bad["data"]["attention"]["records"].as_array_mut().unwrap().push(duplicate);
        assert!(r.save_client(&bad.to_string(),saved.revision,None,None).is_err());
        assert_eq!(r.load().unwrap().unwrap().json,saved.json);
    }
    #[test]
    fn attention_backup_or_transaction_failure_keeps_schema17_and_database6() {
        for blocked_backup in [true,false] {
            let dir=tempfile::tempdir().unwrap();let mut r=Repository::open(dir.path()).unwrap();
            let old=r.save(&forum_pack().to_string(),0,None,None).unwrap();
            if blocked_backup {fs::write(dir.path().join("database-backups"),"blocked").unwrap();}
            else {r.conn.execute_batch("CREATE TRIGGER fail_attention BEFORE INSERT ON snapshots BEGIN SELECT RAISE(ABORT,'synthetic failure'); END").unwrap();}
            assert!(r.save_client(&attention_pack().to_string(),old.revision,None,None).is_err());
            assert_eq!(r.load().unwrap().unwrap().json,old.json);assert_eq!(r.status().unwrap().database_version,6);
        }
    }
    fn practice_pack() -> Value {
        let mut p = daily_pack();
        p["schema"] = 15.into();
        p["data"]["quests"]["practiceVersion"] = 1.into();
        p["data"]["quests"]["nodes"].as_array_mut().unwrap().push(serde_json::json!({"id":"practice-plan-1","kind":"task","parent":null,"independent":true,"practiceParentId":"task-1","n":"合成安排","xp":0,"done":false,"plan":"2030-01-02","planPeriod":"afternoon","planOrder":1}));
        p["data"]["quests"]["practiceRecords"] = serde_json::json!([{"id":"practice1","taskId":"task-1","scheduleId":"practice-plan-1","date":"2030-01-02","count":3,"note":"未达标的投入","createdAt":"2030-01-02T16:00"}]);
        p
    }
    #[test]
    fn practice_upgrade_is_backed_up_roundtrips_and_never_downgrades_writer_fence() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        let old = r.save(&daily_pack().to_string(), 0, None, None).unwrap();
        let saved = r
            .save(&practice_pack().to_string(), old.revision, None, None)
            .unwrap();
        assert_eq!(r.status().unwrap().database_version, 4);
        let backups = r.database_backups().unwrap();
        assert!(backups
            .iter()
            .any(|b| b.reason == "before-business-schema-15" && b.database_version == 3));
        let p: Value = serde_json::from_str(&saved.json).unwrap();
        assert_eq!(p["data"]["quests"]["practiceRecords"][0]["count"], 3);
        assert_eq!(p["data"]["quests"]["nodes"][0]["done"], false);
        r.restore(old.revision, saved.revision).unwrap();
        assert_eq!(r.status().unwrap().database_version, 4);
        drop(r);
        assert!(Repository::open(dir.path())
            .unwrap()
            .load()
            .unwrap()
            .is_some());
    }
    #[test]
    fn invalid_practice_records_and_cross_task_links_do_not_overwrite() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        let saved = r.save(&practice_pack().to_string(), 0, None, None).unwrap();
        for mode in 0..7 {
            let mut p = practice_pack();
            match mode {
                0 => {
                    p["data"]["quests"]
                        .as_object_mut()
                        .unwrap()
                        .remove("practiceRecords");
                }
                1 => p["data"]["quests"]["practiceRecords"][0]["count"] = 0.into(),
                2 => p["data"]["quests"]["practiceRecords"][0]["taskId"] = "missing".into(),
                3 => p["data"]["quests"]["practiceRecords"][0]["scheduleId"] = "occ1".into(),
                4 => p["data"]["quests"]["nodes"][3]["practiceParentId"] = "daily1".into(),
                5 => p["data"]["quests"]["practiceRecords"][0]["date"] = "2030-02-30".into(),
                _ => p["data"]["quests"]["nodes"][3]["xp"] = 3.into(),
            };
            assert!(r.save(&p.to_string(), saved.revision, None, None).is_err());
            assert_eq!(r.load().unwrap().unwrap().json, saved.json);
        }
    }
    #[test]
    fn practice_backup_or_transaction_failure_keeps_old_pack_and_version() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = Repository::open(dir.path()).unwrap();
        let old = r.save(&daily_pack().to_string(), 0, None, None).unwrap();
        fs::write(
            dir.path().join("database-backups"),
            b"synthetic obstruction",
        )
        .unwrap();
        assert!(r
            .save(&practice_pack().to_string(), old.revision, None, None)
            .is_err());
        assert_eq!(r.load().unwrap().unwrap().json, old.json);
        assert_eq!(r.status().unwrap().database_version, 3);
        let other = tempfile::tempdir().unwrap();
        let mut rr = Repository::open(other.path()).unwrap();
        let old = rr.save(&daily_pack().to_string(), 0, None, None).unwrap();
        rr.conn.execute_batch("CREATE TRIGGER block_practice BEFORE INSERT ON snapshots BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;").unwrap();
        assert!(rr
            .save(&practice_pack().to_string(), old.revision, None, None)
            .is_err());
        assert_eq!(rr.status().unwrap().database_version, 3);
        assert_eq!(rr.load().unwrap().unwrap().json, old.json);
    }
}
