use std::{
    io::Write,
    os::windows::process::CommandExt,
    path::PathBuf,
    process::{Command, Stdio},
    sync::Mutex,
    time::Duration,
};
use crate::waketime_release;

const MAX_RESPONSE_BYTES: usize = 8 * 1024 * 1024;
const CREATE_NO_WINDOW: u32 = 0x08000000;
static REVIEW_IN_PROGRESS: Mutex<()> = Mutex::new(());

pub fn archive_mode() -> bool {
    std::env::var("ZHIWO_WAKETIME_ARCHIVE").as_deref() == Ok("1")
}

pub fn live_mode() -> bool {
    archive_mode() && std::env::var("ZHIWO_WAKETIME_LIVE").as_deref() == Ok("1")
}

pub fn plans_enabled() -> bool {
    experiment_mode() || (live_mode() && std::env::var("ZHIWO_WAKETIME_PLANS").as_deref() == Ok("1"))
}

pub fn experiment_mode() -> bool {
    option_env!("ZHIWO_DESKTOP_EXPERIMENT") == Some("1")
}

pub fn integrated_release() -> bool {
    option_env!("ZHIWO_WAKETIME_INTEGRATED") == Some("1")
}

fn fixture_mode() -> bool {
    experiment_mode() || (integrated_release() && std::env::var("ZHIWO_LAB_SMOKE").as_deref() == Ok("1"))
}

fn uses_formal_service() -> bool {
    integrated_release() && !fixture_mode()
}

fn review_config() -> Option<PathBuf> {
    if uses_formal_service() { return Some(PathBuf::from(waketime_release::REVIEW_CONFIG)); }
    std::env::var_os("ZHIWO_REVIEW_PROVIDER_FILE").map(PathBuf::from)
}

fn valid_id(value: &str) -> bool {
    !value.is_empty() && value.len() <= 80
        && value.as_bytes()[0].is_ascii_alphanumeric()
        && value.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
}

pub async fn list(cursor: Option<String>, archive: bool) -> Result<serde_json::Value, String> {
    if cursor.as_ref().is_some_and(|cursor| cursor.is_empty() || cursor.len() > 256
        || !cursor.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))) {
        return Err("日期分页无效。".into());
    }
    query(None, cursor.as_deref(), archive).await
}

pub async fn detail(cycle_id: String, archive: bool) -> Result<serde_json::Value, String> {
    if !valid_id(&cycle_id) {
        return Err("周期编号无效。".into());
    }
    query(Some(&cycle_id), None, archive).await
}

pub async fn weekly(start: Option<String>) -> Result<serde_json::Value, String> {
    let mut url = endpoint("weekly", None)?;
    if let Some(value) = start {
        if !valid_week_start(&value) {
            return Err("请选择有效的周起始日期。".into());
        }
        url.query_pairs_mut().append_pair("start", &value);
    }
    request(url, reqwest::Method::GET, None).await
}

fn valid_week_start(value: &str) -> bool {
    value.len() == 10 && value.bytes().enumerate().all(|(index, byte)| {
        if index == 4 || index == 7 { byte == b'-' } else { byte.is_ascii_digit() }
    })
}

pub async fn weekly_for_view(start: Option<String>) -> Result<serde_json::Value, String> {
    let mut week = weekly(start).await?;
    if experiment_mode() || integrated_release() {
        let directory = review_config();
        if let (Some(config), Some(start)) = (directory, week["start"].as_str().filter(|value| valid_week_start(value))) {
            if let Some(parent) = config.parent() {
                let path = parent.join("reviews").join(format!("{start}.json"));
                if let Ok(text) = std::fs::read_to_string(path) {
                    if let Ok(review) = serde_json::from_str::<serde_json::Value>(&text) {
                        if review["source"]["start"].as_str() == Some(start) {
                            week["lastReview"] = review;
                        }
                    }
                }
            }
        }
    }
    Ok(week)
}

pub async fn review(start: String) -> Result<serde_json::Value, String> {
    if !live_mode() && !experiment_mode() && !integrated_release() {
        return Err("AI 复盘可在清醒时光同步入口使用。".into());
    }
    let weekly = weekly(Some(start)).await?;
    tauri::async_runtime::spawn_blocking(move || run_review(weekly)).await
        .map_err(|_| "无法启动本机 AI 复盘。".to_string())?
}

fn run_review(weekly: serde_json::Value) -> Result<serde_json::Value, String> {
    let _permit = REVIEW_IN_PROGRESS.try_lock().map_err(|_| "本机 AI 正在处理另一份周报。")?;
    let config_path = |key| std::env::var_os(key).map(PathBuf::from).filter(|path| path.is_absolute())
        .ok_or_else(|| "本机 AI 复盘缺少运行配置。".to_string());
    let (launcher, entry) = if uses_formal_service() {
        (waketime_release::node_path()?, waketime_release::review_entry())
    } else {
        (config_path("ZHIWO_WAKETIME_REVIEW_NODE")?, config_path("ZHIWO_WAKETIME_REVIEW_ENTRY")?)
    };
    let input = serde_json::to_vec(&weekly).map_err(|_| "无法准备周报。")?;
    let mut command = Command::new(launcher);
    if let Some(file) = review_config() { command.env("ZHIWO_REVIEW_PROVIDER_FILE", file); }
    let mut helper = command.arg(entry)
        .env_remove("WAKETIME_DEV_TOKEN").env_remove("WAKETIME_MOBILE_LAB_TOKEN")
        .env_remove("ZHIWO_EXPERIMENT_MOBILE_TOKEN").env_remove("ZHIWO_EXPERIMENT_ARCHIVE_TOKEN")
        .env_remove("WAKETIME_LAN_PFX_PASSWORD")
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn().map_err(|_| "无法启动本机 AI 复盘。")?;
    let write = helper.stdin.take().ok_or_else(|| "无法传入周报。".to_string())
        .and_then(|mut pipe| pipe.write_all(&input).map_err(|_| "无法传入周报。".to_string()));
    if let Err(error) = write {
        let _ = helper.kill();
        let _ = helper.wait();
        return Err(error);
    }
    let output = helper.wait_with_output().map_err(|_| "无法读取本机 AI 复盘。")?;
    let reply: serde_json::Value = serde_json::from_slice(&output.stdout).map_err(|_| "本机 AI 返回格式不正确。")?;
    if let Some(error) = reply.get("error").and_then(serde_json::Value::as_str) {
        return Err(error.to_owned());
    }
    if !output.status.success() {
        return Err("本机 AI 未能完成复盘。".into());
    }
    reply.get("result").cloned().ok_or_else(|| "本机 AI 没有返回复盘。".into())
}

pub async fn plans() -> Result<serde_json::Value, String> {
    request(endpoint("plans", None)?, reqwest::Method::GET, None).await
}

pub async fn save_draft(plan_id: String, draft: serde_json::Value) -> Result<serde_json::Value, String> {
    request(endpoint("plans", Some(&plan_id))?, reqwest::Method::PUT, Some(draft)).await
}

pub async fn publish_plan(plan_id: String, version: u64) -> Result<serde_json::Value, String> {
    request(
        endpoint("plans", Some(&plan_id))?, reqwest::Method::POST,
        Some(serde_json::json!({ "version": version })),
    ).await
}

pub async fn receive_experiment_plans() -> Result<usize, String> {
    if !experiment_mode() { return Err("仅实验版可模拟手机收取。".into()); }
    let mut url = experiment_url("ZHIWO_EXPERIMENT_MOBILE_PORT")?;
    url.set_path("/v1/waketime/mobile-plans");
    let credential = "ZHIWO_EXPERIMENT_MOBILE_TOKEN";
    let response = request_with_credential(url.clone(), reqwest::Method::GET, None, credential).await?;
    let items = response.get("items").and_then(serde_json::Value::as_array)
        .ok_or("手机方案返回的格式不正确。")?;
    let mut received = 0;
    for item in items {
        if item.get("receivedAtMs").is_some_and(|time| !time.is_null()) { continue; }
        let id = item.get("planId").and_then(serde_json::Value::as_str).filter(|id| valid_id(id))
            .ok_or("手机方案编号无效。")?;
        let version = item.get("version").and_then(serde_json::Value::as_u64)
            .ok_or("手机方案版本无效。")?;
        let mut plan_url = url.clone();
        plan_url.path_segments_mut().map_err(|_| "本机查询配置无效。")?.push(id);
        request_with_credential(plan_url, reqwest::Method::POST,
            Some(serde_json::json!({ "version": version })), credential).await?;
        received += 1;
    }
    Ok(received)
}

async fn query(cycle: Option<&str>, cursor: Option<&str>, archive: bool) -> Result<serde_json::Value, String> {
    let formal_archive = if archive && uses_formal_service() {
        Some(tauri::async_runtime::spawn_blocking(waketime_release::archive_address).await
            .map_err(|_| "无法启动只读历史归档。")??)
    } else { None };
    let mut url = if let Some(address) = &formal_archive {
        dataset_endpoint(address.port, waketime_release::ARCHIVE_DATASET, "cycles", cycle)?
    } else if archive {
        experiment_endpoint("cycles", cycle, true)?
    } else { endpoint("cycles", cycle)? };
    if cycle.is_none() {
        url.query_pairs_mut().append_pair("limit", "100");
    }
    if let Some(cursor) = cursor {
        url.query_pairs_mut().append_pair("cursor", cursor);
    }
    if let Some(address) = formal_archive {
        return request_with_token(url, reqwest::Method::GET, None, address.token).await;
    }
    if archive {
        request_with_credential(url, reqwest::Method::GET, None, "ZHIWO_EXPERIMENT_ARCHIVE_TOKEN").await
    } else { request(url, reqwest::Method::GET, None).await }
}

fn experiment_url(key: &str) -> Result<url::Url, String> {
    if !fixture_mode() { return Err("此入口仅用于实验账本。".into()); }
    let port = std::env::var(key).ok().and_then(|value| value.parse::<u16>().ok())
        .filter(|port| *port >= 1024 && !(8786..=8789).contains(port))
        .ok_or("实验账本未启动。请从桌面快捷方式打开知我实验版。")?;
    url::Url::parse(&format!("http://127.0.0.1:{port}/")).map_err(|_| "实验账本配置无效。".into())
}

fn experiment_endpoint(resource: &str, id: Option<&str>, archive: bool) -> Result<url::Url, String> {
    let dataset = if archive { "zhiwo-experiment-archive" } else { "zhiwo-experiment-sync" };
    let key = if archive { "ZHIWO_EXPERIMENT_ARCHIVE_PORT" } else { "ZHIWO_EXPERIMENT_SYNC_PORT" };
    let mut url = experiment_url(key)?;
    url.set_path(&format!("/v1/waketime/datasets/{dataset}/{resource}"));
    if let Some(value) = id {
        if !valid_id(value) { return Err("记录或方案编号无效。".into()); }
        url.path_segments_mut().map_err(|_| "本机查询配置无效。")?.push(value);
    }
    Ok(url)
}

fn endpoint(resource: &str, id: Option<&str>) -> Result<url::Url, String> {
    if fixture_mode() { return experiment_endpoint(resource, id, false); }
    if uses_formal_service() { return dataset_endpoint(8786, waketime_release::DAILY_DATASET, resource, id); }
    let dataset = std::env::var("WAKETIME_DATASET_ID").map_err(|_| "还未设置清醒时光数据集。")?;
    if !valid_id(&dataset) {
        return Err("数据集编号无效。".into());
    }
    let inspector = std::env::var_os("ZHIWO_WAKETIME_ARCHIVE_TEST_PORT").is_some();
    let port = if live_mode() {
        if inspector && std::env::var("ZHIWO_WAKETIME_REVIEW_FIXTURE").as_deref() == Ok("1") { 8789 } else { 8786 }
    } else if archive_mode() {
        if inspector { 8789 } else { 8788 }
    } else { 8786 };
    dataset_endpoint(port, &dataset, resource, id)
}

fn dataset_endpoint(port: u16, dataset: &str, resource: &str, id: Option<&str>) -> Result<url::Url, String> {
    let mut url = url::Url::parse(&format!("http://127.0.0.1:{port}/v1/waketime/datasets/{dataset}/{resource}"))
        .map_err(|_| "本机查询配置无效。")?;
    if let Some(value) = id {
        if !valid_id(value) {
            return Err("记录或方案编号无效。".into());
        }
        url.path_segments_mut().map_err(|_| "本机查询配置无效。")?.push(value);
    }
    Ok(url)
}

async fn request(url: url::Url, method: reqwest::Method, body: Option<serde_json::Value>) -> Result<serde_json::Value, String> {
    if uses_formal_service() {
        let token = tauri::async_runtime::spawn_blocking(waketime_release::daily_token).await
            .map_err(|_| "无法读取清醒时光的电脑访问凭据。")??;
        let result = request_with_token(url, method, body, token).await;
        if result.as_ref().is_err_and(|error| error == "本机访问凭据无效。") {
            waketime_release::invalidate_daily_token();
        }
        return result;
    }
    request_with_credential(url, method, body, "WAKETIME_DEV_TOKEN").await
}

async fn request_with_credential(url: url::Url, method: reqwest::Method, body: Option<serde_json::Value>, credential: &str) -> Result<serde_json::Value, String> {
    let token = std::env::var(credential).map_err(|_| "还未设置本机查询凭据。")?;
    request_with_token(url, method, body, token).await
}

async fn request_with_token(url: url::Url, method: reqwest::Method, body: Option<serde_json::Value>, token: String) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(4))
        .build()
        .map_err(|_| "本机查询工具启动失败。")?;
    let mut pending = client.request(method, url).bearer_auth(token);
    if let Some(data) = body {
        pending = pending.header(reqwest::header::CONTENT_TYPE, "application/json").body(data.to_string());
    }
    let mut response = pending.send().await.map_err(|_| "个人服务器暂时不可达，请重试。")?;
    match response.status().as_u16() {
        200 | 201 => {},
        400 => return Err("请核对方案日期、标题和正文。".into()),
        401 => return Err("本机访问凭据无效。".into()),
        404 => return Err("还没有找到这份清醒时光记录或方案。".into()),
        409 => return Err("方案已有更新，请重新读取核对。".into()),
        _ => return Err("个人服务器处理失败，请重试。".into()),
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "读取服务器响应失败。")? {
        if chunk.len() > MAX_RESPONSE_BYTES - bytes.len() {
            return Err("服务器响应超出读取上限。".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| "服务器返回的数据格式不正确。".into())
}
