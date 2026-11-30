//! Ordinary-task effort ledger, distinct from achievement and daily completions.
use crate::repository::{valid_date, LabResult};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

fn eligible(t: &Value) -> bool {
    t["kind"] == "task"
        && t["daily"] != true
        && t.get("dailyParentId").is_none()
        && t.get("practiceParentId").is_none()
}
pub fn validate(d: &Value, nodes: &[Value]) -> LabResult<()> {
    if d["quests"]["practiceVersion"] != 1 {
        return Err("修炼账本版本缺失".into());
    }
    let records = d["quests"]["practiceRecords"]
        .as_array()
        .ok_or("修炼账本缺失")?;
    let by_id: HashMap<&str, &Value> = nodes
        .iter()
        .filter_map(|n| n["id"].as_str().map(|id| (id, n)))
        .collect();
    for n in nodes {
        if let Some(parent) = n.get("practiceParentId") {
            let t = parent
                .as_str()
                .and_then(|id| by_id.get(id))
                .ok_or("修炼安排任务不存在")?;
            if !eligible(t)
                || n["kind"] != "task"
                || !n["parent"].is_null()
                || n["independent"] != true
                || n["xp"] != 0
                || n["done"] != false
                || n["projectId"] != t["projectId"]
                || n.get("dailyParentId").is_some()
                || n["daily"] == true
                || n["plan"]
                    .as_str()
                    .is_some_and(|s| !s.is_empty() && !valid_date(s))
                || n.get("planPeriod").is_some_and(|v| {
                    !matches!(
                        v.as_str(),
                        Some("morning" | "afternoon" | "evening" | "unspecified")
                    )
                })
                || n.get("planOrder")
                    .is_some_and(|v| v.as_f64().is_none_or(|x| !x.is_finite() || x < 0.0))
            {
                return Err("修炼安排类型、归属或排期无效".into());
            }
        }
    }
    let mut ids = HashSet::new();
    for r in records {
        let id = r["id"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("修炼记录ID无效")?;
        let t = r["taskId"]
            .as_str()
            .and_then(|id| by_id.get(id))
            .ok_or("修炼记录任务不存在")?;
        if !ids.insert(id)
            || !eligible(t)
            || r["date"].as_str().is_none_or(|s| !valid_date(s))
            || !matches!(r["count"].as_u64(), Some(1..=999))
            || !r["note"].is_string()
            || !r["createdAt"].is_string()
            || r.get("voided").is_some_and(|v| !v.is_boolean())
        {
            return Err("修炼记录字段、日期或次数无效".into());
        }
        if let Some(schedule) = r.get("scheduleId") {
            let o = schedule
                .as_str()
                .and_then(|id| by_id.get(id))
                .ok_or("修炼关联安排不存在")?;
            if o["practiceParentId"] != r["taskId"] {
                return Err("修炼记录与安排串联错误".into());
            }
        }
    }
    Ok(())
}
