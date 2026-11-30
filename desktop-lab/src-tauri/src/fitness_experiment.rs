use serde_json::Value;
use std::time::Duration;

pub fn integrated_release() -> bool {
    option_env!("ZHIWO_FITNESS_INTEGRATED") == Some("1") && crate::waketime_query::integrated_release()
}

pub async fn request(action: String, payload: Option<Value>) -> Result<Value, String> {
    let smoke = std::env::var("ZHIWO_LAB_SMOKE").as_deref() == Ok("1");
    let fixture = smoke && (crate::waketime_query::experiment_mode() ||
        (integrated_release() && std::env::var("ZHIWO_FITNESS_FIXTURE").as_deref() == Ok("1")));
    let daily = integrated_release() && !smoke && !crate::waketime_query::experiment_mode();
    if !fixture && !daily { return Err("训练同步入口暂未启用。".into()); }
    let (route, method) = match (action.as_str(), payload.is_some()) {
        ("snapshot", false) => ("snapshot", reqwest::Method::GET),
        ("weekly", false) => ("weekly", reqwest::Method::GET),
        ("publish", true) => ("plans", reqwest::Method::POST),
        ("save-workbench", true) => ("workbench", reqwest::Method::POST),
        _ => return Err("不支持的训练操作。".into()),
    };
    let port = if daily { 8797 } else {
        std::env::var("ZHIWO_EXPERIMENT_FITNESS_PORT").ok()
            .and_then(|port| port.parse::<u16>().ok())
            .filter(|port| *port >= 1024 && !(8786..=8789).contains(port) && !(8797..=8799).contains(port))
            .ok_or("请通过知我实验入口启动训练账本。")?
    };
    let token = if daily {
        crate::waketime_release::read_local_computer_token("unconfigured-fitness-credentials.xml")
    } else { std::env::var("ZHIWO_EXPERIMENT_FITNESS_TOKEN").ok() }
        .filter(|value| value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .ok_or("训练账本凭据不可用。")?;
    let client = reqwest::Client::builder().no_proxy()
        .redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(5)).build()
        .map_err(|_| "无法初始化本机健身查询。")?;
    let mut request = client.request(method, format!("http://127.0.0.1:{port}/v1/fitness/{route}")).bearer_auth(token);
    if let Some(value) = payload {
        let body = value.to_string();
        if body.len() > 128 * 1024 { return Err("训练课表过大。".into()); }
        request = request.header(reqwest::header::CONTENT_TYPE, "application/json").body(body);
    }
    let mut response = request.send().await.map_err(|_| "训练账本暂不可用。")?;
    let status = response.status();
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "无法读取健身试验账本。")? {
        if bytes.len() + chunk.len() > 8 * 1024 * 1024 { return Err("训练账本返回的数据过大。".into()); }
        bytes.extend_from_slice(&chunk);
    }
    let data: Value = serde_json::from_slice(&bytes).map_err(|_| "健身试验账本响应无效。")?;
    if !status.is_success() {
        return Err(data["message"].as_str().unwrap_or("健身试验账本拒绝了操作。").into());
    }
    if daily && action == "snapshot" && data["daily"] != true { return Err("训练账本的运行模式不匹配。".into()); }
    Ok(data)
}
