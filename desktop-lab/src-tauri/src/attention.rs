//! Validate the persisted attention graph/ledger independently of the renderer.
use crate::repository::{valid_date, LabResult};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
fn arr<'a>(v: &'a Value, key: &str) -> LabResult<&'a Vec<Value>> {
    v[key].as_array().ok_or_else(|| format!("注意力容器缺失：{key}"))
}
fn role(v: &Value) -> bool { matches!(v.as_str(), Some("survey" | "execute" | "summary")) }
pub fn validate(d: &Value) -> LabResult<()> {
    let s=&d["attention"];
    if s["version"] != 1 || s["seq"].as_u64().is_none() || !d["legacyAttention"].is_object() {
        return Err("注意力版本或原资料归档缺失".into());
    }
    let mut all=HashSet::new();
    for key in ["daos","skills","nodes","plans","records"] {
        for n in arr(s,key)? {
            let id=n["id"].as_str().filter(|s|!s.is_empty()).ok_or("注意力编号无效")?;
            if !all.insert(id) {return Err("注意力编号重复".into());}
        }
    }
    let daos:HashSet<_>=arr(s,"daos")?.iter().filter_map(|n|n["id"].as_str()).collect();
    if !s["lifecycleVersion"].is_null() && s["lifecycleVersion"]!=1 {return Err("道状态版本无效".into());}
    let mut inactive_skills=HashSet::new();
    let valid_stamp=|v:&Value|v.as_str().is_some_and(|x|x.get(..10).is_some_and(valid_date));
    for d in arr(s,"daos")? {
        let state=d["state"].as_str().unwrap_or("active");
        if !matches!(state,"active"|"paused"|"deleted") || (s["lifecycleVersion"]==1 && (d["state"].as_str().is_none() || d["name"].as_str().is_none_or(|n|n.trim().is_empty()))) {return Err("道状态或名称无效".into());}
        if state=="paused" && !valid_stamp(&d["pausedAt"]) {return Err("暂止日期缺失".into());}
        if state=="deleted" && (!valid_stamp(&d["deletedAt"]) || !matches!(d["previousState"].as_str(),Some("active"|"paused")) || (d["previousState"]=="paused" && !valid_stamp(&d["pausedAt"]))) {return Err("回收状态缺失".into());}
        if state!="active" {for k in arr(s,"skills")? {if k["daoId"]==d["id"] {inactive_skills.insert(k["id"].as_str().unwrap());}}}
    }
    let skills:HashSet<_>=arr(s,"skills")?.iter().filter_map(|n|n["id"].as_str()).collect();
    for n in arr(s,"skills")? {
        if n["daoId"].as_str().is_none_or(|i|!daos.contains(i)) || n["name"].as_str().is_none_or(|s|s.trim().is_empty()) {return Err("神通归属或名称无效".into());}
    }
    if s["projects"] != d["adventures"] {return Err("项目与注意力项目索引不一致".into());}
    let mut project_ids=HashSet::new();
    for p in arr(s,"projects")? {
        let i=p["id"].as_str().filter(|x|!x.is_empty()).ok_or("项目编号无效")?;
        if !project_ids.insert(i) || !p["title"].is_string() || !p["logs"].is_array() {return Err("项目字段无效".into());}
    }
    let nodes:HashMap<_,_>=arr(s,"nodes")?.iter().map(|n|(n["id"].as_str().unwrap(),n)).collect();
    for n in nodes.values() {
        if s["taskScope"]=="skill" && n["skillId"].as_str().is_none() {return Err("三分类任务只能属于神通".into());}
        if n["projectId"].as_str().is_some_and(|i|!project_ids.contains(i)){return Err("任务项目不存在".into());}
        if !matches!(n["kind"].as_str(),Some("task"|"milestone")) || n["title"].as_str().is_none_or(|s|s.trim().is_empty()) || !n["done"].is_boolean() || n["skillId"].as_str().is_some_and(|i|!skills.contains(i)) || (n["kind"]=="task" && !role(&n["role"])) {return Err("注意力节点字段无效".into());}
        for key in ["fromId","milestoneId"] {
            let mut cur=*n;let mut seen=HashSet::new();seen.insert(n["id"].as_str().unwrap());
            while let Some(i)=cur[key].as_str() {
                let p=nodes.get(i).ok_or("注意力连线缺失")?;
                if !seen.insert(i) || p["skillId"]!=n["skillId"] || (n["deletedAt"].is_null() && !p["deletedAt"].is_null()) || (key=="milestoneId" && p["kind"]!="milestone") {return Err("注意力连线成环或归属无效".into());}
                cur=p;
            }
        }
    }
    let plans:HashMap<_,_>=arr(s,"plans")?.iter().map(|p|(p["id"].as_str().unwrap(),p)).collect();
    for p in plans.values() {
        if p["taskId"].as_str().and_then(|i|nodes.get(i)).is_none_or(|n|n["kind"]!="task") || p["date"].as_str().is_none_or(|x|!valid_date(x)) || !matches!(p["slot"].as_str(),Some("morning"|"afternoon"|"evening"|"unspecified")) || p["order"].as_f64().is_none_or(|n|!n.is_finite()) {return Err("注意力安排无效".into());}
    }
    let mut used=HashSet::new();
    for r in arr(s,"records")? {
        if s["taskScope"]=="skill" && r["taskId"].as_str().and_then(|i|nodes.get(i)).is_some_and(|n| n["skillId"]!=r["skillId"]) {return Err("神通投入归属不一致".into());}
        if r["taskId"].as_str().and_then(|i|nodes.get(i)).is_none_or(|n|n["kind"]!="task") || r["skillId"].as_str().is_some_and(|i|!skills.contains(i)) || r["date"].as_str().is_none_or(|x|!valid_date(x)) || !matches!(r["count"].as_u64(),Some(1..=999)) || !matches!(r["xp"].as_u64(),Some(0..=300)) || !r["void"].is_boolean() || !role(&r["role"]) || (r["imported"]==true && r["xp"]!=0) {return Err("注意力投入记录无效".into());}
        if let Some(i)=r["planId"].as_str() {
            let p=plans.get(i).ok_or("投入安排缺失")?;
            if p["taskId"]!=r["taskId"] || (r["void"]!=true && !used.insert(i)) {return Err("安排串联或重复推进".into());}
        }
    }
    let mut queued=HashSet::new();
    for v in arr(s,"queuedTaskIds")? {
        let i=v.as_str().ok_or("待排编号无效")?;
        let n=nodes.get(i).ok_or("待排任务缺失")?;
        if !queued.insert(i) || n["kind"]!="task" || n["skillId"].as_str().is_none() || !n["deletedAt"].is_null() || n["skillId"].as_str().is_some_and(|i|inactive_skills.contains(i)) {return Err("待排引用无效".into());}
    }
    if let Some(list)=s["queuedAffairIds"].as_array(){
        if list.len()>500{return Err("事务待排过长".into());}
        let mut seen=HashSet::new();
        for v in list{
            let i=v.as_str().filter(|x|!x.is_empty()&&x.len()<=120).ok_or("事务待排编号无效")?;
            if !seen.insert(i){return Err("事务待排重复".into());}
        }
    }
    if d["businessTasksVersion"]!=1 && (d["quests"]["nodes"].as_array().is_none_or(|a|!a.is_empty()) || d["quests"]["dailyRecords"].as_array().is_none_or(|a|!a.is_empty()) || d["quests"]["practiceRecords"].as_array().is_none_or(|a|!a.is_empty())) {return Err("新格式不可同时运行旧任务账本".into());}
    Ok(())
}
