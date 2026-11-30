mod attention;
mod avatar_resources;
mod forum;
mod maintenance;
mod practice;
mod repository;
mod task_resources;
mod linked_resources;
#[cfg(feature = "desktop")]
mod waketime_query;
#[cfg(feature = "desktop")]
mod waketime_release;
#[cfg(feature = "desktop")]
mod fitness_experiment;
pub use maintenance::{DatabaseBackup, VerifiedBackup};
pub use repository::*;

#[cfg(feature = "desktop")]
mod desktop {
    use super::*;
    use std::sync::Mutex;
    use tauri::{Manager, State, WebviewUrl, WebviewWindowBuilder};

    struct LabState(Mutex<Repository>);
    struct StartupFailure(Option<String>);
    struct AvatarRoot {
        root: std::path::PathBuf,
        legacy: Vec<std::path::PathBuf>,
    }
    #[cfg(target_os = "windows")]
    fn check_legacy_instance() -> Result<(), String> {
        use std::os::windows::process::CommandExt;
        let tool = std::path::PathBuf::from(
            std::env::var_os("SystemRoot").ok_or("无法定位Windows系统目录")?,
        )
        .join("System32/tasklist.exe");
        let out = std::process::Command::new(tool)
            .args([
                "/FI",
                "IMAGENAME eq zhiwo-desktop-lab.exe",
                "/FO",
                "CSV",
                "/NH",
            ])
            .creation_flags(0x08000000)
            .output()
            .map_err(|_| "无法检查旧版桌面程序，请先确认旧版已退出")?;
        if !out.status.success() {
            return Err("无法检查旧版桌面程序，请先确认旧版已退出".into());
        }
        for line in String::from_utf8_lossy(&out.stdout).lines() {
            let fields: Vec<_> = line.trim().split("\",\"").collect();
            if fields.len() > 1
                && fields[0]
                    .trim_matches('"')
                    .eq_ignore_ascii_case("zhiwo-desktop-lab.exe")
            {
                let pid = fields[1]
                    .trim_matches('"')
                    .parse::<u32>()
                    .map_err(|_| "无法识别正在运行的桌面程序")?;
                if pid != std::process::id() {
                    return Err("检测到另一个知我桌面进程。请先在旧版确认保存并退出，再重新打开新版；本次尚未升级或写入存档".into());
                }
            }
        }
        Ok(())
    }
    #[tauri::command]
    fn lab_startup_error(state: State<StartupFailure>) -> Option<String> {
        state.0.clone()
    }
    #[tauri::command]
    async fn lab_waketime_cycles(cursor: Option<String>, archive: Option<bool>) -> Result<serde_json::Value, String> {
        crate::waketime_query::list(cursor, archive.unwrap_or(false)).await
    }
    #[tauri::command]
    async fn lab_waketime_cycle(cycle_id: String, archive: Option<bool>) -> Result<serde_json::Value, String> {
        crate::waketime_query::detail(cycle_id, archive.unwrap_or(false)).await
    }
    #[tauri::command]
    async fn lab_waketime_week(start: Option<String>) -> Result<serde_json::Value, String> {
        crate::waketime_query::weekly_for_view(start).await
    }

    #[tauri::command]
    async fn lab_waketime_review(start: String) -> Result<serde_json::Value, String> {
        crate::waketime_query::review(start).await
    }

    #[tauri::command]
    fn lab_waketime_plans_enabled() -> bool {
        crate::waketime_query::plans_enabled()
    }
    #[tauri::command]
    async fn lab_waketime_plans() -> Result<serde_json::Value, String> {
        crate::waketime_query::plans().await
    }
    #[tauri::command]
    async fn lab_waketime_save_draft(plan_id: String, draft: serde_json::Value) -> Result<serde_json::Value, String> {
        crate::waketime_query::save_draft(plan_id, draft).await
    }
    #[tauri::command]
    async fn lab_waketime_publish_plan(plan_id: String, version: u64) -> Result<serde_json::Value, String> {
        crate::waketime_query::publish_plan(plan_id, version).await
    }

    #[tauri::command]
    async fn lab_waketime_experiment_receive() -> Result<usize, String> {
        crate::waketime_query::receive_experiment_plans().await
    }
    #[tauri::command]
    async fn lab_fitness_experiment(action: String, payload: Option<serde_json::Value>) -> Result<serde_json::Value, String> {
        crate::fitness_experiment::request(action, payload).await
    }
    #[tauri::command]
    fn lab_set_zoom(window: tauri::WebviewWindow, scale: f64) -> Result<f64, String> {
        let scale = scale.clamp(0.6, 2.0);
        window.set_zoom(scale).map_err(|e| format!("界面缩放失败：{e}"))?;
        Ok(scale)
    }
    #[tauri::command]
    async fn lab_open_linked_resource(binding_id:String,resource_id:String,app:tauri::AppHandle,policy:State<'_,crate::task_resources::ResourcePolicy>)->Result<crate::task_resources::OpenedResource,String>{
        let verify=policy.verify_only;
        tauri::async_runtime::spawn_blocking(move ||{
            let saved=app.state::<LabState>().0.lock().map_err(|_|"本机存档暂不可用")?.load()?.ok_or("请先保存资料")?;
            crate::task_resources::open(crate::linked_resources::resolve(&saved.json,&binding_id,&resource_id)?,verify)
        }).await.map_err(|_|"资料打开服务异常")?
    }
    #[tauri::command]
    async fn lab_open_task_resource(
        request: crate::task_resources::TaskResourceRequest,
        state: State<'_, LabState>,
        policy: State<'_, crate::task_resources::ResourcePolicy>,
    ) -> Result<crate::task_resources::OpenedResource, String> {
        let saved = state
            .0
            .lock()
            .map_err(|_| "本机存档暂不可用")?
            .load()?
            .ok_or("当前没有已保存的任务")?;
        let roots = policy.roots.clone();
        let verify_only = policy.verify_only;
        tauri::async_runtime::spawn_blocking(move || {
            let path = crate::task_resources::resolve(&saved.json, &request, &roots)?;
            crate::task_resources::open(path, verify_only)
        })
        .await
        .map_err(|_| "资料打开服务异常")?
    }
    #[tauri::command]
    async fn lab_avatar_location(
        app: tauri::AppHandle,
        state: State<'_, AvatarRoot>,
        profile_id: Option<String>,
    ) -> Result<crate::avatar_resources::AvatarLocation, String> {
        let location = crate::avatar_resources::locate_profile(&state.root, &state.legacy,profile_id.as_deref().unwrap_or("default"))?;
        for file in &location.files {
            app.asset_protocol_scope()
                .allow_file(file)
                .map_err(|e| format!("本机形象只读权限未就绪：{e}"))?;
        }
        Ok(location)
    }
    #[tauri::command]
    fn lab_avatar_profiles(state:State<'_,AvatarRoot>)->Result<Vec<crate::avatar_resources::AvatarChoice>,String>{crate::avatar_resources::choices(&state.root,&state.legacy)}
    #[tauri::command]
    fn lab_avatar_disabled_profiles(state:State<'_,AvatarRoot>)->Vec<crate::avatar_resources::AvatarChoice>{crate::avatar_resources::disabled_profiles(&state.root)}
    #[tauri::command]
    fn lab_avatar_disable_mod(state:State<'_,AvatarRoot>,id:String)->Result<String,String>{crate::avatar_resources::disable_mod(&state.root,&id)}
    #[tauri::command]
    fn lab_avatar_enable_mod(state:State<'_,AvatarRoot>,id:String)->Result<String,String>{crate::avatar_resources::enable_mod(&state.root,&id)}
    #[tauri::command]
    fn lab_open_avatar_mods(state:State<'_,AvatarRoot>)->Result<String,String>{
        let dir=crate::avatar_resources::mods_root(&state.root);
        std::fs::create_dir_all(&dir).map_err(|e|format!("无法建立模型文件夹：{e}"))?;
        #[cfg(windows)]
        std::process::Command::new("explorer").arg(&dir).spawn().map_err(|e|format!("无法打开模型文件夹：{e}"))?;
        Ok(dir.to_string_lossy().to_string())
    }

    // Even read locks may wait behind a save; never wait on the window thread.
    #[tauri::command(async)]
    fn lab_status(state: State<LabState>) -> Result<LabStatus, String> {
        state
            .0
            .lock()
            .map_err(|_| "实验库正在恢复，请重启验证台".to_owned())?
            .status()
    }
    #[tauri::command(async)]
    fn lab_load(state: State<LabState>) -> Result<Option<SavedPack>, String> {
        state
            .0
            .lock()
            .map_err(|_| "实验库不可用".to_owned())?
            .load()
    }
    #[tauri::command(async)]
    fn lab_save(
        state: State<LabState>,
        json: String,
        expected_revision: i64,
        source_json: Option<String>,
        operations: Option<String>,
    ) -> Result<SavedPack, String> {
        state.0.lock().map_err(|_| "实验库不可用".to_owned())?.save_client(
            &json,
            expected_revision,
            source_json.as_deref(),
            operations.as_deref(),
        )
    }
    #[tauri::command(async)]
    fn lab_history(state: State<LabState>, before: Option<i64>) -> Result<HistoryPage, String> {
        state
            .0
            .lock()
            .map_err(|_| "实验库不可用".to_owned())?
            .history_page(before, 20)
    }
    #[tauri::command(async)]
    fn lab_restore(
        state: State<LabState>,
        revision: i64,
        expected_revision: i64,
    ) -> Result<SavedPack, String> {
        state
            .0
            .lock()
            .map_err(|_| "实验库不可用".to_owned())?
            .restore(revision, expected_revision)
    }
    #[tauri::command(async)]
    fn lab_search_diary(state: State<LabState>, query: String) -> Result<Vec<DiaryHit>, String> {
        state
            .0
            .lock()
            .map_err(|_| "实验库不可用".to_owned())?
            .search_diary(&query)
    }
    #[tauri::command(async)]
    fn lab_backup(state: State<LabState>) -> Result<BackupInfo, String> {
        state
            .0
            .lock()
            .map_err(|_| "实验库不可用".to_owned())?
            .backup()
    }
    #[tauri::command]
    async fn lab_database_backup(state: State<'_, LabState>) -> Result<DatabaseBackup, String> {
        state
            .0
            .lock()
            .map_err(|_| "本机库不可用")?
            .database_backup("manual")
    }
    #[tauri::command]
    async fn lab_database_backups(
        state: State<'_, LabState>,
    ) -> Result<Vec<DatabaseBackup>, String> {
        state
            .0
            .lock()
            .map_err(|_| "本机库不可用")?
            .database_backups()
    }
    #[tauri::command]
    async fn lab_verify_backup(
        state: State<'_, LabState>,
        id: String,
    ) -> Result<VerifiedBackup, String> {
        state
            .0
            .lock()
            .map_err(|_| "本机库不可用")?
            .verify_backup(&id)
    }
    #[tauri::command]
    async fn lab_restore_backup(
        state: State<'_, LabState>,
        id: String,
        expected_revision: i64,
    ) -> Result<SavedPack, String> {
        state
            .0
            .lock()
            .map_err(|_| "本机库不可用")?
            .restore_backup(&id, expected_revision)
    }
    #[tauri::command(async)]
    fn lab_history_policy(state: State<LabState>) -> Result<HistoryPolicy, String> {
        state.0.lock().map_err(|_| "本机库不可用")?.history_policy()
    }
    #[tauri::command(async)]
    fn lab_set_history_policy(state: State<LabState>, policy: HistoryPolicy) -> Result<(), String> {
        state
            .0
            .lock()
            .map_err(|_| "本机库不可用")?
            .set_history_policy(policy)
    }
    #[tauri::command(async)]
    fn lab_cleanup_plan(state: State<LabState>) -> Result<CleanupPlan, String> {
        state.0.lock().map_err(|_| "本机库不可用")?.cleanup_plan()
    }
    #[tauri::command]
    async fn lab_cleanup_history(
        state: State<'_, LabState>,
        expected_revision: i64,
    ) -> Result<CleanupResult, String> {
        state
            .0
            .lock()
            .map_err(|_| "本机库不可用")?
            .cleanup_history(expected_revision)
    }

    pub fn run() {
        // Tests have their own DB/profile and must never collide with the user's
        // normal instance. Production always registers the single-instance gate.
        let archive = crate::waketime_query::archive_mode();
        let live = crate::waketime_query::live_mode();
        if option_env!("ZHIWO_WAKETIME_HISTORY_ONLY") == Some("1") && !archive {
            return;
        }
        let smoke = std::env::var("ZHIWO_LAB_SMOKE").as_deref() == Ok("1");
        let experiment = crate::waketime_query::experiment_mode();
        let integrated = crate::waketime_query::integrated_release();
        if experiment && (!smoke || archive) { std::process::exit(2); }
        if experiment {
            let allowed = std::path::Path::new("unconfigured-personal-server-experiment");
            let root = std::env::var_os("ZHIWO_LAB_SMOKE_ROOT").map(std::path::PathBuf::from);
            if !root.is_some_and(|path| path.starts_with(allowed) && path.ends_with("desktop")
                && path.components().all(|part| !matches!(part, std::path::Component::ParentDir))) {
                std::process::exit(2);
            }
        }
        let diagnose_avatar = std::env::args().any(|arg| arg == "--diagnose-avatar");
        let mut context = tauri::generate_context!();
        if archive {
            context.config_mut().identifier = if live { "local.zhiwo.waketime-sync" } else { "local.zhiwo.waketime-history" }.into();
            tauri::Builder::default()
                .invoke_handler(tauri::generate_handler![lab_waketime_cycles, lab_waketime_cycle, lab_waketime_week, lab_waketime_review, lab_waketime_plans_enabled, lab_waketime_plans, lab_waketime_save_draft, lab_waketime_publish_plan])
                .setup(move |app| {
                    let profile = std::env::var_os("ZHIWO_WAKETIME_ARCHIVE_PROFILE")
                        .map(std::path::PathBuf::from).filter(|path| path.is_absolute())
                        .ok_or("历史查看缺少独立 WebView 目录")?;
                    let inspector = std::env::var("ZHIWO_WAKETIME_ARCHIVE_TEST_PORT").ok();
                    let label = if live { "waketime-sync" } else { "waketime-history" };
                    let mut window = WebviewWindowBuilder::new(app, label, WebviewUrl::App("waketime-history.html".into()))
                        .title(if live { "知我 · 清醒时光同步" } else { "知我 · 清醒时光历史（只读）" })
                        .inner_size(1040.0, 780.0).min_inner_size(480.0, 520.0)
                        .data_directory(profile)
                        .visible(inspector.is_none())
                        .on_navigation(|url| url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost"));
                    if let Some(port) = inspector {
                        let port = port.parse::<u16>()?;
                        window = window.additional_browser_args(&format!("--remote-debugging-port={port} --remote-debugging-address=127.0.0.1"));
                    }
                    window.build()?;
                    Ok(())
                })
                .run(context)
                .expect("清醒时光历史窗口启动失败");
            return;
        }
        if smoke {
            let root = std::env::var("ZHIWO_LAB_SMOKE_ROOT").expect("隔离测试缺少目录");
            context.config_mut().identifier = format!(
                "local.zhiwo.smoke.{}",
                &crate::repository::checksum(&root)[..16]
            );
        }
        let mut builder = tauri::Builder::default();
        if !diagnose_avatar {
            builder = builder.plugin(tauri_plugin_single_instance::init(move |app, _, _| {
                if let Some(window) = app.get_webview_window("lab") {
                    if !smoke || experiment {
                        let _ = window.unminimize();
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                }
            }));
        }
        builder
            .invoke_handler(tauri::generate_handler![lab_startup_error,lab_status, lab_load, lab_save, lab_history, lab_restore, lab_search_diary, lab_backup, lab_avatar_location,lab_avatar_profiles,lab_avatar_disabled_profiles,lab_avatar_disable_mod,lab_avatar_enable_mod,lab_open_avatar_mods,lab_database_backup,lab_database_backups,lab_verify_backup,lab_restore_backup,lab_history_policy,lab_set_history_policy,lab_cleanup_plan,lab_cleanup_history,lab_open_task_resource,lab_open_linked_resource,lab_set_zoom,lab_waketime_cycles,lab_waketime_cycle,lab_waketime_plans,lab_waketime_save_draft,lab_waketime_publish_plan,lab_waketime_week,lab_waketime_review,lab_waketime_experiment_receive,lab_fitness_experiment])
            .setup(move |app| {
                let smoke = std::env::var("ZHIWO_LAB_SMOKE").as_deref() == Ok("1");
                let visible_smoke = smoke && std::env::var("ZHIWO_LAB_SMOKE_VISIBLE").as_deref() == Ok("1");
                let root = if smoke {
                    std::env::var_os("ZHIWO_LAB_SMOKE_ROOT").map(std::path::PathBuf::from)
                        .ok_or("隔离测试缺少实验目录")?
                } else { app.path().app_local_data_dir()? };
                if std::env::args().any(|arg|arg=="--diagnose-avatar") {
                    let avatar=root.join("avatar-local");
                    let probes=[avatar.join("core/live2dcubismcore.min.js"),avatar.join("core").join("live2dcubismcore.min.js"),avatar.join("miku/miku.model3.json"),avatar.join("miku").join("miku.model3.json")];
                    let report=serde_json::json!({"root":root,"avatar":avatar,"cwd":std::env::current_dir().ok(),"exe":std::env::current_exe().ok(),"checks":probes.iter().map(|p|serde_json::json!({"path":p,"metadata":match std::fs::metadata(p){Ok(m)=>format!("file={},bytes={}",m.is_file(),m.len()),Err(e)=>format!("{e:?}")}})).collect::<Vec<_>>() });
                    println!("{report}");
                    if std::env::args().any(|arg|arg=="--save-avatar-diagnostic") {
                        let folder=root.join("avatar-diagnostics");std::fs::create_dir_all(&folder)?;
                        crate::maintenance::write_new(&folder.join(format!("probe-{}-{}.json",crate::repository::now_ms(),std::process::id())),report.to_string().as_bytes()).map_err(std::io::Error::other)?;
                    }
                    app.handle().exit(0);return Ok(());
                }
                match Repository::open(&root) {
                    Ok(repo)=>{app.manage(LabState(Mutex::new(repo)));app.manage(StartupFailure(None));},
                    Err(message)=>{app.manage(StartupFailure(Some(format!("本机存档未能安全打开：{message}。未重建或重置存档，请保留原文件及备份。目录：{}",root.display()))));}
                }
                let avatar_root=if smoke {std::env::var_os("ZHIWO_LAB_AVATAR_ROOT").map(std::path::PathBuf::from).unwrap_or(root.join("avatar-local"))} else {root.join("avatar-local")};
                // Avatar command validates and grants only the hash-checked
                // manifest files, on a worker rather than the WebView callback.
                let legacy=if smoke{std::env::var_os("ZHIWO_LAB_AVATAR_LEGACY_ROOT").map(std::path::PathBuf::from).into_iter().collect()}else{Vec::new()};
                app.manage(AvatarRoot{root:avatar_root,legacy});
                let mut resource_roots=vec![std::path::PathBuf::from(crate::task_resources::MECHANICAL_ROOT)];
                if smoke {resource_roots.push(root.join("resource-files"));}
                app.manage(crate::task_resources::ResourcePolicy{roots:resource_roots,verify_only:smoke&&std::env::var("ZHIWO_TEST_RESOURCE_OPEN").as_deref()!=Ok("1")});
                let (window_w,window_h)=std::env::var("ZHIWO_LAB_WINDOW_SIZE").ok().and_then(|raw|{
                    let mut parts=raw.split('x');
                    let w=parts.next()?.trim().parse::<f64>().ok()?;
                    let h=parts.next()?.trim().parse::<f64>().ok()?;
                    (parts.next().is_none()&&(1000.0..=7680.0).contains(&w)&&(720.0..=4320.0).contains(&h)).then_some((w,h))
                }).unwrap_or((1440.0,1000.0));
                let mut window = WebviewWindowBuilder::new(app, "lab", WebviewUrl::App("index.html".into()))
                    .title(if experiment { "知我实验版 · 0.17.0-beta.2" } else if smoke { "知我 · 独立试验" } else { concat!("知我 · ", env!("CARGO_PKG_VERSION"), " 本机桌面版") })
                    .inner_size(window_w, window_h).min_inner_size(1000.0, 720.0)
                                        .data_directory(root.join("webview"))
                    .visible(!smoke || visible_smoke)
                    .on_navigation(|url| url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost"));
                if experiment {
                    window = window.initialization_script("window.zhiwoExperiment = true;");
                } else if integrated {
                    window = window.initialization_script("window.zhiwoIntegrated = true;");
                    if crate::fitness_experiment::integrated_release() &&
                        (!smoke || std::env::var("ZHIWO_FITNESS_FIXTURE").as_deref() == Ok("1")) {
                        window = window.initialization_script("window.zhiwoFitnessIntegrated = true;");
                    }
                }
                if smoke && !visible_smoke {
                    let port = std::env::var("ZHIWO_LAB_CDP_PORT")?.parse::<u16>()?;
                    window = window.additional_browser_args(&format!("--remote-debugging-port={port} --remote-debugging-address=127.0.0.1 --use-fake-device-for-media-stream --use-fake-ui-for-media-stream"));
                }
                window.build()?;
                Ok(())
            })
            .run(context)
            .expect("桌面验证台启动失败；原网页存档未改变");
    }
}

#[cfg(feature = "desktop")]
pub use desktop::run;
