//! 诸世论道：本机日期身份、跨日回复方向、三票同意/三票不通过打回、
//! 当天改票（只保存最终票）、只读回收站与事务内表决变更校验。
use crate::repository::{valid_date, LabResult};
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
const REASON_MAX: usize = 500;
const DELETE_REASON_MAX: usize = 2000;
const SUMMARY_MAX: usize = 2000;
const RELEASE_MAX: usize = 64;
const MAX_OPS: usize = 20;
/// 生产环境必须使用本机可信日期校验申请/表决日期，不能只相信前端自报的 operations。
/// 原生隔离测试（ZHIWO_LAB_SMOKE=1，与模拟麦克风同一类测试开关）允许在测试 WebView 内
/// 模拟日期推进；正常启动不设置该变量，因此测试能力不会向真实使用开放。
fn simulated_clock() -> bool {
    std::env::var("ZHIWO_LAB_SMOKE").as_deref() == Ok("1")
}
#[cfg(windows)]
pub(crate) fn local_date() -> Option<String> {
    #[repr(C)]
    struct SystemTime {
        w_year: u16,
        w_month: u16,
        w_day_of_week: u16,
        w_day: u16,
        w_hour: u16,
        w_minute: u16,
        w_second: u16,
        w_milliseconds: u16,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetLocalTime(lp_system_time: *mut SystemTime);
    }
    let mut value = std::mem::MaybeUninit::<SystemTime>::uninit();
    unsafe { GetLocalTime(value.as_mut_ptr()) };
    let value = unsafe { value.assume_init() };
    if value.w_year < 2000 || value.w_month == 0 || value.w_day == 0 {
        return None;
    }
    Some(format!(
        "{:04}-{:02}-{:02}",
        value.w_year, value.w_month, value.w_day
    ))
}
#[cfg(not(windows))]
pub(crate) fn local_date() -> Option<String> {
    None
}
fn date(v: &Value) -> LabResult<&str> {
    v.as_str()
        .filter(|s| valid_date(s))
        .ok_or_else(|| "论道日期无效".into())
}
fn identity(v: &Value) -> LabResult<&str> {
    let d = date(&v["date"])?;
    if v["author"].as_str() != Some(&d[2..].replace('-', "")) {
        return Err("论道身份与日期不符".into());
    }
    Ok(d)
}
fn text(v: &Value, max: usize) -> bool {
    v.as_str()
        .is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= max)
}
fn same_trim(v: &Value) -> Option<&str> {
    let s = v.as_str()?;
    if s.trim() != s {
        return None;
    }
    Some(s)
}
fn is_object(v: &Value) -> bool {
    v.is_object()
}
fn approval_count(request: &Value) -> Option<usize> {
    request["approvals"].as_array().map(|a| a.len())
}
fn pending(request: &Value) -> bool {
    is_object(request) && approval_count(request).is_some_and(|n| n < 3)
}
fn completed(request: &Value) -> bool {
    is_object(request) && approval_count(request) == Some(3)
}
fn deleted(post: &Value) -> bool {
    completed(&post["deletion"])
}
fn implemented(post: &Value) -> bool {
    !deleted(post) && completed(&post["implemented"])
}
fn vote_ok(v: &Value, request_date: &str, approval: bool) -> bool {
    let Some(day) = identity(v).ok() else {
        return false;
    };
    if day <= request_date {
        return false;
    }
    let Ok(map) = v.as_object().ok_or(()) else {
        return false;
    };
    if approval {
        return map.keys().all(|k| k == "date" || k == "author");
    }
    if map
        .keys()
        .any(|k| !matches!(k.as_str(), "date" | "author" | "reason"))
    {
        return false;
    }
    match map.get("reason") {
        None => true,
        Some(reason) => text(reason, REASON_MAX) && same_trim(reason).is_some(),
    }
}
fn request_ok(request: &Value, kind: &str) -> bool {
    if identity(request).is_err() {
        return false;
    }
    let Some(map) = request.as_object() else {
        return false;
    };
    let allowed: &[&str] = if kind == "deletion" {
        &["requestId", "date", "author", "reason", "approvals", "rejections"]
    } else {
        &["requestId", "date", "author", "summary", "releaseVersion", "approvals", "rejections"]
    };
    if map.keys().any(|k| !allowed.contains(&k.as_str())) {
        return false;
    }
    if let Some(id) = map.get("requestId") {
        let valid = id
            .as_str()
            .is_some_and(|s| !s.trim().is_empty() && s.len() <= 120);
        if !valid {
            return false;
        }
    }
    if kind == "deletion" {
        if !text(&request["reason"], DELETE_REASON_MAX) || same_trim(&request["reason"]).is_none() {
            return false;
        }
    } else {
        if !text(&request["summary"], SUMMARY_MAX) || same_trim(&request["summary"]).is_none() {
            return false;
        }
        if let Some(release) = map.get("releaseVersion") {
            let valid = text(release, RELEASE_MAX) && same_trim(release).is_some();
            if !valid {
                return false;
            }
        }
    }
    let Some(approvals) = request["approvals"].as_array() else {
        return false;
    };
    let request_day = request["date"].as_str().unwrap_or("");
    let rejections = match map.get("rejections") {
        None => &[][..],
        Some(v) => match v.as_array() {
            Some(a) => a.as_slice(),
            None => return false,
        },
    };
    if approvals.len() > 3 || rejections.len() > 3 {
        return false;
    }
    let mut seen = HashSet::new();
    for a in approvals {
        if !vote_ok(a, request_day, true) || !seen.insert(a["date"].as_str().unwrap_or("").to_owned())
        {
            return false;
        }
    }
    for r in rejections {
        if !vote_ok(r, request_day, false) || !seen.insert(r["date"].as_str().unwrap_or("").to_owned())
        {
            return false;
        }
    }
    if rejections.len() == 3 {
        return false;
    }
    if approvals.len() == 3 {
        if rejections.len() > 2 {
            return false;
        }
        let third = approvals[2]["date"].as_str().unwrap_or("");
        if rejections.iter().any(|r| r["date"].as_str().unwrap_or("") >= third) {
            return false;
        }
    } else if approvals.len() > 2 || rejections.len() > 2 {
        return false;
    }
    true
}
fn valid_reply(r: &Value) -> bool {
    let Some(map) = r.as_object() else {
        return false;
    };
    map.keys()
        .all(|k| matches!(k.as_str(), "id" | "targetId" | "date" | "author" | "body"))
        && text(&r["body"], 10000)
}
fn valid_like(v: &Value) -> bool {
    let Some(map) = v.as_object() else {
        return false;
    };
    map.keys()
        .all(|k| matches!(k.as_str(), "targetId" | "date" | "author" | "value"))
        && matches!(v["value"].as_i64(), Some(1 | -1))
}
fn validate_v1(f: &Value) -> LabResult<()> {
    if f["version"] != 1 {
        return Err("诸世论道版本无效".into());
    }
    let posts = f["posts"].as_array().ok_or("论道帖容器缺失")?;
    let removed = f["removed"].as_array().ok_or("封帖记录缺失")?;
    let mut ids = HashSet::new();
    let request = |r: &Value, post_date: &str, complete: bool| -> LabResult<()> {
        let d = identity(r)?;
        let a = r["approvals"].as_array().ok_or("裁决清单缺失")?;
        if d < post_date
            || !text(&r["reason"], DELETE_REASON_MAX)
            || a.len() > if complete { 3 } else { 2 }
            || (complete && a.len() != 3)
        {
            return Err("删帖申请或票数无效".into());
        }
        let mut seen = HashSet::new();
        for v in a {
            let day = identity(v)?;
            if day <= d || !seen.insert(day.to_owned()) {
                return Err("裁决须来自申请之后的不同日期".into());
            }
        }
        Ok(())
    };
    for p in posts {
        let id = p["id"].as_str().filter(|s| !s.is_empty()).ok_or("帖子ID无效")?;
        let day = identity(p)?;
        if !ids.insert(id.to_owned()) || !text(&p["title"], 120) || !text(&p["body"], 30000) {
            return Err("帖子字段或ID无效".into());
        }
        if p.get("deletion").is_some() {
            request(&p["deletion"], day, false)?;
        }
        let mut targets = HashMap::from([(id.to_owned(), day.to_owned())]);
        for r in p["replies"].as_array().ok_or("回复容器缺失")? {
            let rid = r["id"].as_str().filter(|s| !s.is_empty()).ok_or("回复ID无效")?;
            let rd = identity(r)?;
            let target = r["targetId"]
                .as_str()
                .and_then(|s| targets.get(s))
                .ok_or("回复楼层不存在或次序错误")?;
            if !ids.insert(rid.to_owned()) || rd <= target.as_str() || !text(&r["body"], 10000) {
                return Err("不能由过去或同日身份回复、回帖损坏".into());
            }
            targets.insert(rid.to_owned(), rd.to_owned());
        }
        let mut votes = HashSet::new();
        for v in p["votes"].as_array().ok_or("表态容器缺失")? {
            let vd = identity(v)?;
            let t = v["targetId"].as_str().ok_or("表态目标无效")?.to_owned();
            let td = targets.get(&t).ok_or("表态目标不存在")?.clone();
            if vd < td.as_str() || !matches!(v["value"].as_i64(), Some(1 | -1)) || !votes.insert((t, vd.to_owned())) {
                return Err("表态日期、值或每日唯一性无效".into());
            }
        }
    }
    for r in removed {
        let id = r["id"].as_str().filter(|s| !s.is_empty()).ok_or("封帖ID无效")?;
        let pd = date(&r["postDate"])?;
        let rd = date(&r["date"])?;
        request(&r["deletion"], pd, true)?;
        if !ids.insert(id.to_owned())
            || r["deletion"]["approvals"][2]["date"].as_str() != Some(rd)
            || r.as_object().is_none_or(|o| {
                o.keys()
                    .any(|k| !matches!(k.as_str(), "id" | "postDate" | "date" | "deletion"))
            })
        {
            return Err("封帖记录无效或仍包含正文".into());
        }
    }
    Ok(())
}
fn validate_v2(f: &Value) -> LabResult<()> {
    if f["version"] != 2 {
        return Err("诸世论道版本无效".into());
    }
    let posts = f["posts"].as_array().ok_or("论道帖容器缺失")?;
    let removed = f["removed"].as_array().ok_or("历史删除凭据缺失")?;
    let mut ids = HashSet::new();
    for p in posts {
        let id = p["id"].as_str().filter(|s| !s.is_empty()).ok_or("帖子ID无效")?;
        identity(p)?;
        if !ids.insert(id.to_owned()) || !text(&p["title"], 120) || !text(&p["body"], 30000) {
            return Err("帖子字段或ID无效".into());
        }
        if p.as_object().is_none_or(|o| {
            o.keys().any(|k| {
                !matches!(
                    k.as_str(),
                    "id" | "date" | "author" | "title" | "body" | "replies" | "votes" | "deletion" | "implemented"
                )
            })
        }) {
            return Err("帖子包含未知字段".into());
        }
        let p_deleted = deleted(p);
        let p_implemented = implemented(p);
        if p.get("deletion").is_some() && !request_ok(&p["deletion"], "deletion") {
            return Err("删帖裁决记录无效".into());
        }
        if p.get("implemented").is_some() && !request_ok(&p["implemented"], "implementation") {
            return Err("已实现裁决记录无效".into());
        }
        if pending(&p["deletion"]) && pending(&p["implemented"]) {
            return Err("同一帖子不能同时存在两个未完成裁决".into());
        }
        let day = date(&p["date"])?.to_owned();
        let mut targets = HashMap::from([(id.to_owned(), day)]);
        for r in p["replies"].as_array().ok_or("回复容器缺失")? {
            let rid = r["id"].as_str().filter(|s| !s.is_empty()).ok_or("回复ID无效")?;
            let rd = identity(r)?;
            let target = r["targetId"]
                .as_str()
                .and_then(|s| targets.get(s))
                .ok_or("回复楼层不存在或次序错误")?;
            if !ids.insert(rid.to_owned()) || rd < target.as_str() || !valid_reply(r) {
                return Err("不能由过去或同日身份回复、回帖损坏".into());
            }
            targets.insert(rid.to_owned(), rd.to_owned());
        }
        let mut votes = HashSet::new();
        for v in p["votes"].as_array().ok_or("表态容器缺失")? {
            let vd = identity(v)?;
            let t = v["targetId"].as_str().ok_or("表态目标无效")?.to_owned();
            let td = targets.get(&t).ok_or("表态目标不存在")?.clone();
            if vd < td.as_str() || !valid_like(v) || !votes.insert((t, vd.to_owned())) {
                return Err("表态日期、值或每日唯一性无效".into());
            }
        }
        if p_deleted {
            let delete_date = p["deletion"]["approvals"][2]["date"].as_str().unwrap_or("");
            if p.get("implemented").is_some() && !p_implemented {
                return Err("已删除帖子不能保留未完成的已实现申请".into());
            }
            if p_implemented {
                let done = p["implemented"]["approvals"][2]["date"].as_str().unwrap_or("");
                if p["deletion"]["date"].as_str().unwrap_or("") < done {
                    return Err("已实现记录晚于删帖申请".into());
                }
            }
            for r in p["replies"].as_array().unwrap() {
                if r["date"].as_str().unwrap_or("") > delete_date {
                    return Err("已删除帖子不能再新增回复".into());
                }
            }
            for v in p["votes"].as_array().unwrap() {
                if v["date"].as_str().unwrap_or("") > delete_date {
                    return Err("已删除帖子不能再新增表态".into());
                }
            }
        } else if p_implemented {
            if p.get("deletion").is_some() {
                let done = p["implemented"]["approvals"][2]["date"].as_str().unwrap_or("");
                if p["deletion"]["date"].as_str().unwrap_or("") < done {
                    return Err("删帖申请早于已实现完成日期".into());
                }
            }
        }
    }
    for r in removed {
        let id = r["id"].as_str().filter(|s| !s.is_empty()).ok_or("历史删除ID无效")?;
        let pd = date(&r["postDate"])?;
        let rd = date(&r["date"])?;
        if !ids.insert(id.to_owned()) {
            return Err("历史删除ID重复".into());
        }
        if r.as_object().is_none_or(|o| {
            o.keys()
                .any(|k| !matches!(k.as_str(), "id" | "postDate" | "date" | "deletion"))
        }) {
            return Err("历史删除凭据包含未知字段".into());
        }
        let d = &r["deletion"];
        if !is_object(d) {
            return Err("历史删除裁决缺失".into());
        }
        let dd = identity(d)?;
        let approvals = d["approvals"].as_array().ok_or("历史删除票数缺失")?;
        if dd < pd
            || !text(&d["reason"], DELETE_REASON_MAX)
            || approvals.len() != 3
            || d.as_object().is_none_or(|o| {
                o.keys()
                    .any(|k| !matches!(k.as_str(), "date" | "author" | "reason" | "approvals"))
            })
        {
            return Err("历史删除凭据无效".into());
        }
        let mut seen = HashSet::new();
        for a in approvals {
            let day = identity(a)?;
            if day <= dd || !seen.insert(day.to_owned()) {
                return Err("历史删除票数无效".into());
            }
        }
        if r["date"].as_str() != approvals[2]["date"].as_str() || r["date"].as_str() != Some(rd) {
            return Err("历史删除完成日期不一致".into());
        }
    }
    Ok(())
}
pub fn validate(d: &Value) -> LabResult<()> {
    match d["forum"]["version"].as_u64() {
        Some(1) => validate_v1(&d["forum"]),
        Some(2) => validate_v2(&d["forum"]),
        _ => Err("诸世论道版本缺失".into()),
    }
}
fn quorum(post: &Value) -> Value {
    json!({
        "deletion": post.get("deletion").cloned().unwrap_or(Value::Null),
        "implemented": post.get("implemented").cloned().unwrap_or(Value::Null),
    })
}
fn vote_entry(day: &str, reason: Option<&str>) -> Value {
    let author = day[2..].replace('-', "");
    match reason {
        Some(reason) => json!({"date": day, "author": author, "reason": reason}),
        None => json!({"date": day, "author": author}),
    }
}
fn op_text(op: &Value, key: &str, max: usize) -> LabResult<String> {
    let raw = op[key].as_str().ok_or("表决说明缺失")?;
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().count() > max {
        return Err("表决说明为空或超长".into());
    }
    Ok(trimmed.to_owned())
}
/// 在保存提交前，用“旧存档 + 本次表决操作”重算期望的裁决状态，并与新整包比较。
/// 任何未由本次合法表决解释的裁决变化都会被拒绝；已删除帖子的全部内容必须保持不变。
pub fn validate_transition(old: &Value, new: &Value, operations: Option<&str>) -> LabResult<()> {
    let today = if simulated_clock() {
        None
    } else {
        Some(local_date().ok_or("无法读取本机日期，拒绝写入论道裁决")?)
    };
    validate_transition_inner(old, new, operations, today.as_deref())
}
fn validate_transition_inner(
    old: &Value,
    new: &Value,
    operations: Option<&str>,
    today: Option<&str>,
) -> LabResult<()> {
    if old["version"] != 2 || new["version"] != 2 {
        return Ok(());
    }
    let ops: Vec<Value> = match operations {
        None => vec![],
        Some(raw) if raw.trim().is_empty() => vec![],
        Some(raw) => serde_json::from_str(raw).map_err(|_| "表决操作凭据无法解析")?,
    };
    if ops.len() > MAX_OPS {
        return Err("单次保存的表决操作过多".into());
    }
    let old_posts = old["posts"].as_array().ok_or("旧论道帖容器缺失")?;
    let new_posts = new["posts"].as_array().ok_or("新论道帖容器缺失")?;
    if old["removed"] != new["removed"] {
        return Err("历史删除凭据不允许修改".into());
    }
    let mut working: BTreeMap<String, Value> = BTreeMap::new();
    let mut old_by_id: HashMap<String, Value> = HashMap::new();
    for p in old_posts {
        let id = p["id"].as_str().ok_or("旧帖子ID缺失")?.to_owned();
        old_by_id.insert(id.clone(), p.clone());
        working.insert(id, p.clone());
    }
    let mut new_by_id: HashMap<String, Value> = HashMap::new();
    for p in new_posts {
        let id = p["id"].as_str().ok_or("新帖子ID缺失")?.to_owned();
        new_by_id.insert(id, p.clone());
    }
    for id in old_by_id.keys() {
        if !new_by_id.contains_key(id) {
            return Err("论道帖子不能从存档中移除".into());
        }
    }
    for (id, p) in &new_by_id {
        if !old_by_id.contains_key(id) {
            let mut fresh = p.clone();
            if let Some(obj) = fresh.as_object_mut() {
                obj.remove("deletion");
                obj.remove("implemented");
            }
            working.insert(id.clone(), fresh);
        }
    }
    let check_day = |day: &str| -> LabResult<()> {
        if let Some(today) = today {
            if day != today {
                return Err("表决或申请日期必须为当前本机日期".into());
            }
        }
        Ok(())
    };
    for op in &ops {
        let action = op["action"].as_str().ok_or("表决操作类型缺失")?;
        let post_id = op["postId"].as_str().ok_or("表决操作缺少帖子")?;
        let post = working.get_mut(post_id).ok_or("表决操作指向不存在的帖子")?;
        match action {
            "request" => {
                let kind = op["kind"].as_str().ok_or("申请类型缺失")?;
                let day = op["date"]
                    .as_str()
                    .filter(|s| valid_date(s))
                    .ok_or("申请日期无效")?
                    .to_owned();
                check_day(&day)?;
                if deleted(post) {
                    return Err("已删除帖子不能再申请裁决".into());
                }
                if pending(&post["deletion"]) || pending(&post["implemented"]) {
                    return Err("同一帖子已有未完成裁决".into());
                }
                let request_id = op["requestId"]
                    .as_str()
                    .filter(|s| !s.trim().is_empty() && s.len() <= 120)
                    .ok_or("申请编号无效")?
                    .to_owned();
                let author = day[2..].replace('-', "");
                let already_implemented = completed(&post["implemented"]);
                let obj = post.as_object_mut().ok_or("帖子结构无效")?;
                if kind == "deletion" {
                    let reason = op_text(op, "reason", DELETE_REASON_MAX)?;
                    obj.insert(
                        "deletion".into(),
                        json!({"requestId": request_id, "date": day, "author": author, "reason": reason, "approvals": [], "rejections": []}),
                    );
                } else if kind == "implementation" {
                    if already_implemented {
                        return Err("帖子已经标记为已实现".into());
                    }
                    let summary = op_text(op, "summary", SUMMARY_MAX)?;
                    let mut request = Map::new();
                    request.insert("requestId".into(), json!(request_id));
                    request.insert("date".into(), json!(day));
                    request.insert("author".into(), json!(author));
                    request.insert("summary".into(), json!(summary));
                    if let Some(release) = op.get("releaseVersion").and_then(|v| v.as_str()) {
                        let trimmed = release.trim();
                        if trimmed.is_empty() || trimmed.chars().count() > RELEASE_MAX {
                            return Err("版本号无效".into());
                        }
                        request.insert("releaseVersion".into(), json!(trimmed));
                    }
                    request.insert("approvals".into(), json!([]));
                    request.insert("rejections".into(), json!([]));
                    obj.insert("implemented".into(), Value::Object(request));
                } else {
                    return Err("申请类型无效".into());
                }
            }
            "vote" => {
                let kind = op["kind"].as_str().ok_or("表决类型缺失")?;
                let key = if kind == "deletion" {
                    "deletion"
                } else if kind == "implementation" {
                    "implemented"
                } else {
                    return Err("表决类型无效".into());
                };
                let day = op["date"]
                    .as_str()
                    .filter(|s| valid_date(s))
                    .ok_or("表决日期无效")?
                    .to_owned();
                check_day(&day)?;
                let vote = op["vote"].as_str().ok_or("表决选项缺失")?;
                if !matches!(vote, "approve" | "reject") {
                    return Err("表决选项无效".into());
                }
                if !pending(&post[key]) {
                    return Err("表决目标不在待裁决状态".into());
                }
                if day.as_str() <= post[key]["date"].as_str().unwrap_or("") {
                    return Err("申请日当天不计票，且须晚于申请日期".into());
                }
                // 改票必须保留被修改那一票的日期：只能改今日票，且今日必须已有该票。
                // 昨日打开的旧界面跨日提交时，原票日期与今日不符会被拒绝，不能伪装成今日新投。
                let edit_date = op
                    .get("editDate")
                    .and_then(|v| v.as_str())
                    .map(str::to_owned);
                if let Some(edit_date) = &edit_date {
                    let acting_today = today.unwrap_or(day.as_str());
                    if edit_date != acting_today {
                        return Err("只能修改今日的表决；昨日表决已锁定".into());
                    }
                }
                let mut had_today = false;
                for field in ["approvals", "rejections"] {
                    if let Some(list) = post[key][field].as_array() {
                        if list.iter().any(|v| v["date"].as_str() == Some(day.as_str())) {
                            had_today = true;
                        }
                    }
                }
                match (edit_date.as_ref(), had_today) {
                    (Some(_), false) => return Err("不存在可修改的今日表决".into()),
                    (None, true) => {
                        return Err("修改今日表决必须保留原表决日期，不能当作新投票".into())
                    }
                    _ => {}
                }
                let reason = if vote == "reject" {
                    match op.get("reason") {
                        None => None,
                        Some(_) => Some(op_text(op, "reason", REASON_MAX)?),
                    }
                } else {
                    if op.get("reason").is_some() {
                        return Err("同意票不能携带理由".into());
                    }
                    None
                };
                let obj = post.as_object_mut().ok_or("帖子结构无效")?;
                let request = obj
                    .get_mut(key)
                    .and_then(|v| v.as_object_mut())
                    .ok_or("裁决记录缺失")?;
                for field in ["approvals", "rejections"] {
                    if !request.contains_key(field) {
                        request.insert(field.into(), json!([]));
                    }
                    if let Some(list) = request.get_mut(field).and_then(|v| v.as_array_mut()) {
                        list.retain(|v| v["date"].as_str() != Some(day.as_str()));
                    }
                }
                if vote == "approve" {
                    request["approvals"]
                        .as_array_mut()
                        .unwrap()
                        .push(vote_entry(&day, None));
                } else {
                    request["rejections"]
                        .as_array_mut()
                        .unwrap()
                        .push(vote_entry(&day, reason.as_deref()));
                }
                let approve_len = request["approvals"].as_array().map(|a| a.len()).unwrap_or(0);
                let reject_len = request["rejections"].as_array().map(|a| a.len()).unwrap_or(0);
                if reject_len >= 3 {
                    obj.remove(key);
                } else if approve_len > 3 || reject_len > 2 {
                    return Err("表决票数非法".into());
                }
            }
            _ => return Err("未知表决操作".into()),
        }
    }
    for (id, new_post) in &new_by_id {
        let work = working.get(id).ok_or("表决目标缺失")?;
        if quorum(work) != quorum(new_post) {
            return Err("论道裁决变更缺少合法表决凭据".into());
        }
        if let Some(old_post) = old_by_id.get(id) {
            if deleted(old_post) && old_post != new_post {
                return Err("已删除帖子的内容必须保持不变".into());
            }
        }
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    fn v1_sample() -> Value {
        json!({"forum":{"version":1,"posts":[{"id":"p","date":"2026-10-17","author":"261017","title":"合成帖","body":"你好，未来的我","replies":[{"id":"r","targetId":"p","date":"2026-10-18","author":"261018","body":"我收到了"}],"votes":[]}],"removed":[]}})
    }
    fn v2_sample() -> Value {
        json!({"forum":{"version":2,"posts":[{"id":"p","date":"2026-10-17","author":"261017","title":"合成帖","body":"你好，未来的我","replies":[],"votes":[]}],"removed":[]}})
    }
    fn transition(old: Value, new: Value, ops: Value) -> LabResult<()> {
        validate_transition_inner(&old["forum"], &new["forum"], Some(&ops.to_string()), None)
    }
    fn request_op() -> Value {
        json!([{"action":"request","kind":"implementation","postId":"p","requestId":"req-1","date":"2026-10-18","summary":"0.8.0 已加入表决","releaseVersion":"0.8.0"}])
    }
    #[test]
    fn v1_and_v2_roundtrip_and_direction() {
        let got = validate(&v1_sample());
        assert!(got.is_ok(), "{got:?}");
        let got = validate(&v2_sample());
        assert!(got.is_ok(), "{got:?}");
        // v2：当天回复与同日楼中楼合法（用户2026-10-18追加规则）；早于目标仍拒绝。
        let mut d = v2_sample();
        d["forum"]["posts"][0]["replies"] = json!([
            {"id":"r","targetId":"p","date":"2026-10-18","author":"261018","body":"回复"},
            {"id":"r2","targetId":"r","date":"2026-10-18","author":"261018","body":"同日楼中楼"}
        ]);
        assert!(validate(&d).is_ok());
        let mut early = v2_sample();
        early["forum"]["posts"][0]["replies"] = json!([
            {"id":"e","targetId":"p","date":"2026-10-16","author":"261016","body":"早于目标"}
        ]);
        assert!(validate(&early).is_err());
        // v1 历史数据仍按当时规则严格校验，同日回复不能伪装成旧档。
        let mut v1 = v1_sample();
        v1["forum"]["posts"][0]["replies"].as_array_mut().unwrap().push(json!({"id":"same","targetId":"p","date":"2026-10-17","author":"261017","body":"同日"}));
        assert!(validate(&v1).is_err());
    }
    #[test]
    fn request_and_votes_need_limits() {
        let mut d = v2_sample();
        d["forum"]["posts"][0]["implemented"] = json!({"requestId":"rq","date":"2026-10-18","author":"261018","summary":"一句话","approvals":[],"rejections":[]});
        assert!(validate(&d).is_ok());
        d["forum"]["posts"][0]["implemented"]["approvals"] = json!([
            {"date":"2026-10-19","author":"261019"},
            {"date":"2026-10-20","author":"261020"},
            {"date":"2026-10-21","author":"261021"}
        ]);
        assert!(validate(&d).is_ok());
        d["forum"]["posts"][0]["implemented"]["rejections"] = json!([{"date":"2026-10-21","author":"261021","reason":"晚于第三票"}]);
        assert!(validate(&d).is_err());
        // 不通过理由 500 码点可以、501 拒绝；三票不通过必须已经打回，不能残留在存档里。
        let mut reason = v2_sample();
        reason["forum"]["posts"][0]["implemented"] = json!({"requestId":"rq","date":"2026-10-18","author":"261018","summary":"一句话","approvals":[{"date":"2026-10-21","author":"261021"}],"rejections":[{"date":"2026-10-20","author":"261020","reason":"😀".repeat(500)}]});
        assert!(validate(&reason).is_ok());
        reason["forum"]["posts"][0]["implemented"]["rejections"][0]["reason"] = json!("😀".repeat(501));
        assert!(validate(&reason).is_err());
        let mut three = v2_sample();
        three["forum"]["posts"][0]["deletion"] = json!({"requestId":"rq","date":"2026-10-18","author":"261018","reason":"过期","approvals":[],"rejections":[
            {"date":"2026-10-19","author":"261019"},{"date":"2026-10-20","author":"261020"},{"date":"2026-10-21","author":"261021"}]});
        assert!(validate(&three).is_err());
    }
    #[test]
    fn transition_requires_declared_votes() {
        let old = v2_sample();
        let made = request_op();
        let mut new = old.clone();
        new["forum"]["posts"][0]["implemented"] = json!({"requestId":"req-1","date":"2026-10-18","author":"261018","summary":"0.8.0 已加入表决","releaseVersion":"0.8.0","approvals":[],"rejections":[]});
        assert!(transition(old.clone(), new.clone(), made).is_ok());
        assert!(transition(old.clone(), new.clone(), json!([])).is_err());
        assert!(transition(new.clone(), old.clone(), json!([])).is_err());
        let mut voted = new.clone();
        voted["forum"]["posts"][0]["implemented"]["rejections"] =
            json!([{"date":"2026-10-19","author":"261019","reason":"还不完整"}]);
        let vote_op = json!([{"action":"vote","kind":"implementation","postId":"p","vote":"reject","date":"2026-10-19","reason":"还不完整"}]);
        assert!(transition(new.clone(), voted.clone(), vote_op).is_ok());
        let changed = json!([{"action":"vote","kind":"implementation","postId":"p","vote":"approve","date":"2026-10-19","editDate":"2026-10-19"}]);
        let mut approved = new.clone();
        approved["forum"]["posts"][0]["implemented"]["approvals"] =
            json!([{"date":"2026-10-19","author":"261019"}]);
        assert!(transition(voted.clone(), approved, changed).is_ok());
    }
    #[test]
    fn third_rejection_removes_request_and_frozen_deleted_stays() {
        let base = v2_sample();
        let mut two = base.clone();
        two["forum"]["posts"][0]["deletion"] = json!({"requestId":"rq","date":"2026-10-18","author":"261018","reason":"过期","approvals":[],"rejections":[
            {"date":"2026-10-19","author":"261019"},
            {"date":"2026-10-20","author":"261020"}]});
        let third = json!([{"action":"vote","kind":"deletion","postId":"p","vote":"reject","date":"2026-10-21"}]);
        assert!(transition(two.clone(), base.clone(), third).is_ok());
        let mut deleted_post = base.clone();
        let mut post = deleted_post["forum"]["posts"][0].clone();
        post["deletion"] = json!({"requestId":"rq","date":"2026-10-18","author":"261018","reason":"过期","approvals":[
            {"date":"2026-10-19","author":"261019"},{"date":"2026-10-20","author":"261020"},{"date":"2026-10-21","author":"261021"}],"rejections":[]});
        deleted_post["forum"]["posts"][0] = post.clone();
        let ops = json!([
            {"action":"request","kind":"deletion","postId":"p","requestId":"rq","date":"2026-10-18","reason":"过期"},
            {"action":"vote","kind":"deletion","postId":"p","vote":"approve","date":"2026-10-19"},
            {"action":"vote","kind":"deletion","postId":"p","vote":"approve","date":"2026-10-20"},
            {"action":"vote","kind":"deletion","postId":"p","vote":"approve","date":"2026-10-21"}]);
        assert!(transition(base.clone(), deleted_post.clone(), ops).is_ok());
        assert!(validate(&deleted_post).is_ok());
        let mut tampered = deleted_post.clone();
        tampered["forum"]["posts"][0]["title"] = json!("改标题");
        assert!(transition(deleted_post.clone(), tampered, json!([])).is_err());
    }

    #[test]
    fn transition_enforces_current_local_date_outside_test_simulation() {
        let old = v2_sample();
        let made = json!([{"action":"request","kind":"implementation","postId":"p","requestId":"req-1","date":"2026-10-18","summary":"0.8.0 已加入表决"}]);
        let mut new = old.clone();
        new["forum"]["posts"][0]["implemented"] = json!({"requestId":"req-1","date":"2026-10-18","author":"261018","summary":"0.8.0 已加入表决","approvals":[],"rejections":[]});
        assert!(validate_transition_inner(&old["forum"], &new["forum"], Some(&made.to_string()), Some("2026-10-18")).is_ok());
        assert!(validate_transition_inner(&old["forum"], &new["forum"], Some(&made.to_string()), Some("2026-10-19")).is_err());
        assert!(validate_transition_inner(&old["forum"], &new["forum"], Some(&made.to_string()), Some("2026-10-17")).is_err());
    }
    #[test]
    fn new_post_cannot_smuggle_quorum_and_batch_stops_after_terminal() {
        let old = v2_sample();
        let mut smuggled = old.clone();
        smuggled["forum"]["posts"].as_array_mut().unwrap().push(json!({
            "id":"new","date":"2026-10-17","author":"261017","title":"夹带","body":"正文","replies":[],"votes":[],
            "implemented":{"requestId":"rq","date":"2026-10-18","author":"261018","summary":"伪造","approvals":[{"date":"2026-10-19","author":"261019"},{"date":"2026-10-20","author":"261020"},{"date":"2026-10-21","author":"261021"}],"rejections":[]}
        }));
        assert!(validate_transition_inner(&old["forum"], &smuggled["forum"], Some("[]"), None).is_err());
        let mut terminal_ops = vec![
            json!({"action":"request","kind":"deletion","postId":"p","requestId":"rq","date":"2026-10-18","reason":"过期"}),
            json!({"action":"vote","kind":"deletion","postId":"p","vote":"approve","date":"2026-10-19"}),
            json!({"action":"vote","kind":"deletion","postId":"p","vote":"approve","date":"2026-10-20"}),
            json!({"action":"vote","kind":"deletion","postId":"p","vote":"approve","date":"2026-10-21"}),
            json!({"action":"vote","kind":"deletion","postId":"p","vote":"reject","date":"2026-10-22"})
        ];
        let mut completed = old.clone();
        completed["forum"]["posts"][0]["deletion"] = json!({"requestId":"rq","date":"2026-10-18","author":"261018","reason":"过期","approvals":[{"date":"2026-10-19","author":"261019"},{"date":"2026-10-20","author":"261020"},{"date":"2026-10-21","author":"261021"}],"rejections":[]});
        let ops = Value::Array(terminal_ops.drain(..).collect());
        assert!(validate_transition_inner(&old["forum"], &completed["forum"], Some(&ops.to_string()), None).is_err());
    }

    #[test]
    fn vote_edit_requires_today_original_and_same_day() {
        let mut old = v2_sample();
        old["forum"]["posts"][0]["implemented"] = json!({"requestId":"rq","date":"2026-10-18","author":"261018","summary":"实现说明","approvals":[{"date":"2026-10-19","author":"261019"}],"rejections":[]});
        let edited = json!([{"action":"vote","kind":"implementation","postId":"p","vote":"reject","date":"2026-10-19","editDate":"2026-10-19","reason":"改判"}]);
        let mut new = old.clone();
        new["forum"]["posts"][0]["implemented"]["approvals"] = json!([]);
        new["forum"]["posts"][0]["implemented"]["rejections"] = json!([{"date":"2026-10-19","author":"261019","reason":"改判"}]);
        assert!(validate_transition_inner(&old["forum"], &new["forum"], Some(&edited.to_string()), Some("2026-10-19")).is_ok());
        let missing = json!([{"action":"vote","kind":"implementation","postId":"p","vote":"reject","date":"2026-10-19","reason":"改判"}]);
        assert!(validate_transition_inner(&old["forum"], &new["forum"], Some(&missing.to_string()), Some("2026-10-19")).is_err());
        let stale = json!([{"action":"vote","kind":"implementation","postId":"p","vote":"reject","date":"2026-10-20","editDate":"2026-10-19","reason":"隔夜"}]);
        assert!(validate_transition_inner(&old["forum"], &new["forum"], Some(&stale.to_string()), Some("2026-10-20")).is_err());
        let phantom = json!([{"action":"vote","kind":"implementation","postId":"p","vote":"reject","date":"2026-10-20","editDate":"2026-10-20"}]);
        let mut added = old.clone();
        added["forum"]["posts"][0]["implemented"]["rejections"] = json!([{"date":"2026-10-20","author":"261020"}]);
        assert!(validate_transition_inner(&old["forum"], &added["forum"], Some(&phantom.to_string()), Some("2026-10-20")).is_err());
        let fresh = json!([{"action":"vote","kind":"implementation","postId":"p","vote":"reject","date":"2026-10-20"}]);
        assert!(validate_transition_inner(&old["forum"], &added["forum"], Some(&fresh.to_string()), Some("2026-10-20")).is_ok());
    }

    #[test]
    fn reply_target_chain_must_be_acyclic_and_reach_post() {
        let base = v2_sample();
        let mut ok = base.clone();
        ok["forum"]["posts"][0]["replies"] = json!([
            {"id":"a","targetId":"p","date":"2026-10-18","author":"261018","body":"同日一层"},
            {"id":"b","targetId":"a","date":"2026-10-18","author":"261018","body":"同日二层"},
            {"id":"c","targetId":"b","date":"2026-10-18","author":"261018","body":"同日三层"}
        ]);
        assert!(validate(&ok).is_ok());
        let mut self_ref = base.clone();
        self_ref["forum"]["posts"][0]["replies"] = json!([{"id":"a","targetId":"a","date":"2026-10-18","author":"261018","body":"自引用"}]);
        assert!(validate(&self_ref).is_err());
        let mut mutual = base.clone();
        mutual["forum"]["posts"][0]["replies"] = json!([
            {"id":"a","targetId":"b","date":"2026-10-18","author":"261018","body":"互引A"},
            {"id":"b","targetId":"a","date":"2026-10-18","author":"261018","body":"互引B"}
        ]);
        assert!(validate(&mutual).is_err());
        let mut forward = base.clone();
        forward["forum"]["posts"][0]["replies"] = json!([
            {"id":"a","targetId":"b","date":"2026-10-18","author":"261018","body":"向前引用"},
            {"id":"b","targetId":"p","date":"2026-10-18","author":"261018","body":"后层"}
        ]);
        assert!(validate(&forward).is_err());
        let mut missing = base.clone();
        missing["forum"]["posts"][0]["replies"] = json!([{"id":"a","targetId":"missing","date":"2026-10-18","author":"261018","body":"缺目标"}]);
        assert!(validate(&missing).is_err());
    }
}
