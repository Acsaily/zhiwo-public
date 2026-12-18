use rusqlite::Connection;
use std::path::Path;
use std::sync::Mutex;

struct Store(Mutex<Connection>);

impl Store {
    fn open(folder: &Path) -> rusqlite::Result<Self> {
        let database = Connection::open(folder.join("offline.sqlite"))?;
        database.execute_batch(
            "CREATE TABLE IF NOT EXISTS workspace (
                id INTEGER PRIMARY KEY CHECK (id=1),
                revision INTEGER NOT NULL, body TEXT NOT NULL CHECK(json_valid(body))
             );
             INSERT OR IGNORE INTO workspace VALUES (1, 0, 'null');",
        )?;
        Ok(Self(Mutex::new(database)))
    }

    fn read(&self) -> Result<(i64, String), String> {
        self.0
            .lock()
            .map_err(|_| "数据库忙")?
            .query_row(
                "SELECT revision, body FROM workspace WHERE id=1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .map_err(|_| "本机数据库读取失败".into())
    }

    fn write(&self, revision: i64, body: &str) -> Result<i64, String> {
        let document: serde_json::Value = serde_json::from_str(body).map_err(|_| "存档格式错误")?;
        if !document["workorderBoard"]["tasks"].is_array() {
            return Err("缺少工单数据".into());
        }
        let changed = self
            .0
            .lock()
            .map_err(|_| "数据库忙")?
            .execute(
                "UPDATE workspace SET body=?1, revision=revision+1 WHERE id=1 AND revision=?2",
                (body, revision),
            )
            .map_err(|_| "未保存，请检查可用空间")?;
        if changed != 1 {
            return Err("数据已变更，请先备份再重启".into());
        }
        Ok(revision + 1)
    }
}

#[cfg(feature = "desktop")]
#[tauri::command]
fn load(state: tauri::State<'_, Store>) -> Result<(i64, String), String> {
    state.read()
}

#[cfg(feature = "desktop")]
#[tauri::command]
fn save(state: tauri::State<'_, Store>, revision: i64, body: String) -> Result<i64, String> {
    state.write(revision, &body)
}

#[cfg(feature = "desktop")]
pub fn run() {
    use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            let folder = if std::env::var_os("ZHIWO_PUBLIC_SMOKE").is_some() {
                std::env::temp_dir().join("public-smoke")
            } else {
                app.path().app_local_data_dir()?
            };
            std::fs::create_dir_all(&folder)?;
            app.manage(Store::open(&folder)?);
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("知我 · 离线版 0.18.5")
                .inner_size(1440.0, 900.0)
                .min_inner_size(960.0, 640.0)
                .data_directory(folder.join("webview"))
                .on_navigation(|url| url.host_str() == Some("tauri.localhost"))
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![load, save])
        .run(tauri::generate_context!())
        .expect("知我离线版启动失败");
}

#[cfg(test)]
mod tests {
    use super::*;
    const EXAMPLE: &str = r#"{"workorderBoard":{"tasks":[]}}"#;

    #[test]
    fn blank_and_reopen() {
        let folder = tempfile::tempdir().unwrap();
        let store = Store::open(folder.path()).unwrap();
        assert_eq!(store.read().unwrap(), (0, "null".into()));
        assert_eq!(store.write(0, EXAMPLE).unwrap(), 1);
        drop(store);
        assert_eq!(
            Store::open(folder.path()).unwrap().read().unwrap(),
            (1, EXAMPLE.into())
        );
    }

    #[test]
    fn stale_or_damaged_input_preserves_previous_save() {
        let folder = tempfile::tempdir().unwrap();
        let store = Store::open(folder.path()).unwrap();
        store.write(0, EXAMPLE).unwrap();
        assert!(store.write(0, EXAMPLE).is_err());
        assert!(store.write(1, "{").is_err());
        assert!(store.write(1, "{}").is_err());
        assert_eq!(store.read().unwrap(), (1, EXAMPLE.into()));
    }
}
