//! Fixed-directory, verified Online Backup API snapshots. Never copy a live DB file.
use crate::repository::{checksum, read_saved, sql_error, validate_pack, LabResult, SavedPack};
use rusqlite::{backup::Backup, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
    time::Duration,
};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseBackup {
    pub id: String,
    pub database_file: String,
    pub database_version: i64,
    pub revision: i64,
    pub snapshots: i64,
    pub created_ms: i64,
    pub bytes: u64,
    pub checksum: String,
    pub reason: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VerifiedBackup {
    pub backup: DatabaseBackup,
    pub saved: SavedPack,
}
static SERIAL: AtomicU64 = AtomicU64::new(0);

pub fn file_hash(path: &Path) -> LabResult<String> {
    let mut file = fs::File::open(path).map_err(|_| "无法读取备份文件")?;
    let mut digest = Sha256::new();
    let mut buf = [0_u8; 65536];
    loop {
        let n = file.read(&mut buf).map_err(|_| "备份读取中断")?;
        if n == 0 {
            break;
        }
        digest.update(&buf[..n]);
    }
    Ok(format!("{:x}", digest.finalize()))
}
pub fn write_new(path: &Path, bytes: &[u8]) -> LabResult<()> {
    let mut f = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|_| "文件未创建，未覆盖任何文件")?;
    f.write_all(bytes)
        .and_then(|_| f.sync_all())
        .map_err(|_| "文件未完整写入；未更改当前存档".into())
}
fn read_only(path: &Path) -> LabResult<Connection> {
    Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(sql_error)
}
pub fn verify_connection(conn: &Connection) -> LabResult<(i64, i64, SavedPack)> {
    let version: i64 = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(sql_error)?;
    if !(1..=11).contains(&version) {
        return Err("备份数据库版本不受支持，拒绝恢复".into());
    }
    let integrity: String = conn
        .query_row("PRAGMA integrity_check", [], |r| r.get(0))
        .map_err(sql_error)?;
    if integrity != "ok" {
        return Err("数据库完整性检查失败".into());
    }
    if conn
        .prepare("PRAGMA foreign_key_check")
        .map_err(sql_error)?
        .exists([])
        .map_err(sql_error)?
    {
        return Err("数据库关联校验失败".into());
    }
    let mut stmt = conn
        .prepare("SELECT revision,task_count,diary_count FROM snapshots ORDER BY revision")
        .map_err(sql_error)?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })
        .map_err(sql_error)?;
    let mut count = 0;
    for row in rows {
        let (rev, tasks, diaries) = row.map_err(sql_error)?;
        let s = read_saved(conn, rev)?.ok_or("快照丢失")?;
        let p = validate_pack(&s.json)?;
        if crate::repository::task_projection(&p["data"]).len() as i64
            != tasks
            || p["data"]["diary"].as_array().unwrap().len() as i64 != diaries
        {
            return Err("快照计数不匹配".into());
        }
        if let Some(source) = s.source_json.as_deref() {
            if serde_json::from_str::<serde_json::Value>(source.trim_start_matches('\u{feff}'))
                .is_err()
            {
                return Err("导入原件损坏".into());
            }
        }
        count += 1;
    }
    if version >= 2 {
        let mut sources = conn
            .prepare("SELECT hash,raw FROM import_sources")
            .map_err(sql_error)?;
        let mut rows = sources.query([]).map_err(sql_error)?;
        while let Some(row) = rows.next().map_err(sql_error)? {
            let hash: String = row.get(0).map_err(sql_error)?;
            let raw: String = row.get(1).map_err(sql_error)?;
            if checksum(&raw) != hash {
                return Err("导入原件校验不匹配".into());
            }
        }
    }
    let revision: i64 = conn
        .query_row("SELECT revision FROM active WHERE singleton=1", [], |r| {
            r.get(0)
        })
        .map_err(sql_error)?;
    let saved = read_saved(conn, revision)?.ok_or("当前快照缺失")?;
    let pack = validate_pack(&saved.json)?;
    let data = &pack["data"];
    let task_values = crate::repository::task_projection(data);
    // Validate the search projections as well as the canonical document.
    for (table, values) in [
        (
            "task_rows",
            task_values.iter().collect::<Vec<_>>(),
        ),
        (
            "diary_rows",
            data["diary"].as_array().unwrap().iter().collect::<Vec<_>>(),
        ),
    ] {
        let actual: i64 = conn
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))
            .map_err(sql_error)?;
        if actual != values.len() as i64 {
            return Err("查询索引计数与整包不一致".into());
        }
        for v in values {
            let raw: String = conn
                .query_row(
                    &format!("SELECT payload FROM {table} WHERE id=?1"),
                    [v["id"].as_str().unwrap()],
                    |r| r.get(0),
                )
                .map_err(sql_error)?;
            if serde_json::from_str::<serde_json::Value>(&raw).map_err(|_| "查询索引损坏")? != *v
            {
                return Err("查询索引与整包不一致".into());
            }
        }
    }
    let bad_tasks:i64=conn.query_row("SELECT COUNT(*) FROM task_rows WHERE name IS NOT COALESCE(json_extract(payload,'$.n'),'') OR done IS NOT COALESCE(json_extract(payload,'$.done'),0) OR parent IS NOT json_extract(payload,'$.parent') OR plan IS NOT json_extract(payload,'$.plan') OR plan_period IS NOT json_extract(payload,'$.planPeriod') OR plan_order IS NOT json_extract(payload,'$.planOrder') OR quadrant IS NOT json_extract(payload,'$.quadrant') OR project_id IS NOT json_extract(payload,'$.projectId')",[],|r|r.get(0)).map_err(sql_error)?;
    let bad_diaries:i64=conn.query_row("SELECT COUNT(*) FROM diary_rows WHERE date IS NOT json_extract(payload,'$.date') OR title IS NOT json_extract(payload,'$.title') OR body IS NOT json_extract(payload,'$.body') OR updated_at IS NOT json_extract(payload,'$.updatedAt')",[],|r|r.get(0)).map_err(sql_error)?;
    if bad_tasks + bad_diaries != 0 {
        return Err("查询字段与整包不一致".into());
    }
    Ok((version, count, saved))
}
pub fn backup_connection(
    conn: &Connection,
    root: &Path,
    reason: &str,
) -> LabResult<DatabaseBackup> {
    let dir = root.join("database-backups");
    fs::create_dir_all(&dir).map_err(|_| "无法创建独立数据库备份目录")?;
    let created = crate::repository::now_ms();
    let id = format!(
        "db-{created}-{}-{}.sqlite3",
        std::process::id(),
        SERIAL.fetch_add(1, Ordering::SeqCst)
    );
    let final_path = dir.join(&id);
    let partial = dir.join(format!("{id}.partial"));
    write_new(&partial, b"")?;
    let mut target = Connection::open(&partial).map_err(sql_error)?;
    {
        let backup = Backup::new(conn, &mut target).map_err(sql_error)?;
        // Bounded retry loop: a busy writer must not hang the UI forever.
        for step in 0..6000 {
            if matches!(
                backup.step(256).map_err(sql_error)?,
                rusqlite::backup::StepResult::Done
            ) {
                break;
            }
            if step == 5999 {
                return Err("备份等待超时；当前数据库未更改，未完成文件不列为有效备份".into());
            }
            std::thread::sleep(Duration::from_millis(2));
        }
    }
    target
        .execute_batch("PRAGMA journal_mode=DELETE;")
        .map_err(sql_error)?;
    let (version, snapshots, saved) = verify_connection(&target)?;
    target.close().map_err(|_| "备份连接未正常关闭")?;
    fs::OpenOptions::new()
        .write(true)
        .open(&partial)
        .and_then(|f| f.sync_all())
        .map_err(|_| "备份未同步到磁盘")?;
    let info = DatabaseBackup {
        id: id.clone(),
        database_file: final_path.display().to_string(),
        database_version: version,
        revision: saved.revision,
        snapshots,
        created_ms: created,
        bytes: fs::metadata(&partial)
            .map_err(|_| "备份状态读取失败")?
            .len(),
        checksum: file_hash(&partial)?,
        reason: reason.into(),
    };
    // Atomic no-clobber publication on the same local filesystem. A manifest is
    // published last; partial files are never offered as restorable backups.
    fs::hard_link(&partial, &final_path).map_err(|_| "无法发布独立备份；当前库未更改")?;
    write_new(
        &dir.join(format!("{id}.json")),
        &serde_json::to_vec_pretty(&info).map_err(|_| "备份清单生成失败")?,
    )?;
    let _ = fs::remove_file(&partial); // Only the exact temporary file created above.
    Ok(info)
}
fn backup_path(root: &Path, id: &str) -> LabResult<PathBuf> {
    if !id.starts_with("db-")
        || !id.ends_with(".sqlite3")
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'.')
    {
        return Err("无效备份编号；只接受本机备份列表中的文件".into());
    }
    let dir = root
        .join("database-backups")
        .canonicalize()
        .map_err(|_| "备份目录不存在")?;
    let path = dir.join(id);
    if fs::symlink_metadata(&path)
        .map_err(|_| "备份不存在")?
        .file_type()
        .is_symlink()
    {
        return Err("不接受符号链接备份".into());
    }
    let canonical = path.canonicalize().map_err(|_| "无法定位备份")?;
    if canonical.parent() != Some(dir.as_path()) {
        return Err("备份不在允许目录内".into());
    }
    Ok(canonical)
}
pub fn list_backups(root: &Path) -> LabResult<Vec<DatabaseBackup>> {
    let dir = root.join("database-backups");
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut list = vec![];
    for entry in fs::read_dir(&dir)
        .map_err(|_| "无法读取备份列表")?
        .flatten()
    {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.ends_with(".sqlite3.json") {
            continue;
        }
        if let Ok(raw) = fs::read(entry.path()) {
            if let Ok(mut info) = serde_json::from_slice::<DatabaseBackup>(&raw) {
                if let Ok(path) = backup_path(root, &info.id) {
                    info.database_file = path.display().to_string();
                    list.push(info);
                }
            }
        }
    }
    list.sort_by_key(|b| std::cmp::Reverse(b.created_ms));
    Ok(list)
}
pub fn verify_backup(root: &Path, id: &str) -> LabResult<VerifiedBackup> {
    let path = backup_path(root, id)?;
    let raw = fs::read(root.join("database-backups").join(format!("{id}.json")))
        .map_err(|_| "备份缺少完成清单；拒绝恢复")?;
    let mut info: DatabaseBackup = serde_json::from_slice(&raw).map_err(|_| "备份清单损坏")?;
    if info.id != id
        || fs::metadata(&path).map_err(|_| "无法读取备份")?.len() != info.bytes
        || file_hash(&path)? != info.checksum
    {
        return Err("备份文件校验不匹配；当前存档未改变".into());
    }
    let conn = read_only(&path)?;
    let (version, snapshots, saved) = verify_connection(&conn)?;
    if info.database_version != version
        || info.snapshots != snapshots
        || info.revision != saved.revision
    {
        return Err("备份清单与内容不一致".into());
    }
    info.database_file = path.display().to_string();
    Ok(VerifiedBackup {
        backup: info,
        saved,
    })
}
