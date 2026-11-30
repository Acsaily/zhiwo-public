//! Resolve a binding in the committed archive before handing a target to Windows.
use serde_json::Value;
use std::{collections::HashSet,path::{Path,PathBuf}};
fn id(v:&Value)->Result<&str,String>{v.as_str().filter(|s|!s.trim().is_empty()).ok_or_else(||"资料编号无效".into())}
fn local_path(s:&str)->Result<&Path,String>{
    let bytes=s.as_bytes();
    if bytes.len()<3 || !bytes[0].is_ascii_alphabetic() || bytes[1]!=b':' || !matches!(bytes[2],b'\\'|b'/')
        || s[2..].contains([':', '*','?', '"','<','>','|']) || s.chars().any(char::is_control) || s.split(['\\','/']).any(|c|c=="..") {
        return Err("资料需要完整的本机磁盘路径".into());
    }
    Ok(Path::new(s))
}
fn target(r:&Value)->Result<PathBuf,String>{
    match r["provider"].as_str(){
        Some("local")=>Ok(local_path(id(&r["locator"]["path"])?)?.into()),
        Some("feishu"|"web")=>{
            let url=url::Url::parse(id(&r["locator"]["url"])?).map_err(|_|"资料网址无效")?;
            if !matches!(url.scheme(),"http"|"https") || url.host_str().is_none() || !url.username().is_empty() || url.password().is_some(){return Err("仅支持 HTTP(S) 资料网址".into());}
            Ok(PathBuf::from(url.as_str()))
        },
        _=>Err("未知资料类型".into())
    }
}
pub fn validate(h:&Value)->Result<(),String>{
    let mut rs=HashSet::new();let mut bs=HashSet::new();
    for r in h["resources"].as_array().ok_or("资料列表缺失")?{
        if !rs.insert(id(&r["id"])?) {return Err("资料编号重复".into());} target(r)?;
    }
    for b in h["bindings"].as_array().ok_or("资料关联缺失")?{
        let o=&b["owner"];id(&o["id"])?;
        if !bs.insert(id(&b["id"])?) || !rs.contains(id(&b["resourceId"])?) ||
           !matches!((o["source"].as_str(),o["kind"].as_str()),(Some("attention"),Some("skill"|"node"))|(Some("quests"),Some("task"))|(Some("adventures"),Some("project"))) ||
           !b["note"].is_string() || !b["tags"].as_array().is_some_and(|ts|ts.iter().all(Value::is_string)) {return Err("资料关联格式不正确".into());}
    }
    Ok(())
}
pub fn resolve(json:&str,binding:&str,resource:&str)->Result<PathBuf,String>{
    let p:Value=serde_json::from_str(json).map_err(|_|"无法读取当前存档")?;
    let h=&p["data"]["resourceHub"];
    h["bindings"].as_array().and_then(|bs|bs.iter().find(|b|b["id"]==binding && b["resourceId"]==resource)).ok_or("资料关联已变更，请重新展开任务")?;
    let r=h["resources"].as_array().and_then(|rs|rs.iter().find(|r|r["id"]==resource)).ok_or("资料不存在")?;
    let path=target(r)?;
    if r["provider"]!="local"{return Ok(path);}
    let canonical=dunce::canonicalize(path).map_err(|_|"找不到资料，可能已移动或磁盘未连接。可在编辑中更新地址")?;
    local_path(canonical.to_str().ok_or("路径无法识别")?)?;
    if canonical.is_dir(){return Ok(canonical);}
    let ext=canonical.extension().and_then(|e|e.to_str()).unwrap_or("").to_ascii_lowercase();
    if canonical.is_file() && matches!(ext.as_str(),"pdf"|"txt"|"md"|"doc"|"docx"|"xlsx"|"xls"|"ppt"|"pptx"|"csv"|"png"|"jpg"|"jpeg"|"webp"|"gif"|"mp3"|"mp4"|"m4v"|"mkv"|"wav"|"mov"|"srt"|"vtt"|"step"|"stp"|"sldprt"|"sldasm"|"slddrw"|"dwg"|"dxf"|"stl"|"obj"){return Ok(canonical);}
    Err("此文件类型暂不支持直接打开，可关联所在文件夹".into())
}
