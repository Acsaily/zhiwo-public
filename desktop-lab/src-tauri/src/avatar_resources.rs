//! One resolver for local approved resources: native paths, checked containment,
//! manifest hashes, and actionable I/O errors rather than misleading bools.
use serde::Serialize;
use std::path::{Path, PathBuf};
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AvatarLocation {
    pub core_path: PathBuf,
    pub model_path: PathBuf,
    pub resource_origin: String,
    pub migration_warning: Option<String>,
    pub profile_id: String,
    pub display_name: String,
    pub actions: serde_json::Value,
    pub watermark: serde_json::Value,
    pub credits: String,
    #[serde(skip)]
    root: PathBuf,
    #[serde(skip)]
    pub files: Vec<PathBuf>,
}
fn resource_path(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let mut path = root.to_owned();
    for part in relative.split(['/', '\\']) {
        if part.is_empty() || part == "." || part == ".." || part.contains(':') {
            return Err("本机形象清单包含不安全路径，未放开资源权限".into());
        }
        path.push(part);
    }
    let canonical = dunce::canonicalize(&path).map_err(|e| {
        format!(
            "形象文件无法读取：{}（{}）；请保留存档，不要重置。",
            path.display(),
            e
        )
    })?;
    if !canonical.starts_with(root) || !canonical.is_file() {
        return Err("形象文件不在允许的本机资源目录内".into());
    }
    Ok(canonical)
}
pub fn locate(root: &Path) -> Result<AvatarLocation, String> {
    let root = dunce::canonicalize(root).map_err(|e| {
        format!(
            "本机形象目录无法读取：{}（{}）。只影响小人，不影响存档。",
            root.display(),
            e
        )
    })?;
    let manifest_path = root.join("manifest.json");
    let raw = std::fs::read(&manifest_path)
        .map_err(|e| format!("无法读取形象清单：{}（{}）", manifest_path.display(), e))?;
    if raw.len() > 256 * 1024 {
        return Err("形象清单超过本机保护上限".into());
    }
    let manifest: serde_json::Value =
        serde_json::from_slice(&raw).map_err(|_| "本机形象清单不是有效JSON")?;
    let names = manifest["files"]
        .as_array()
        .filter(|a| !a.is_empty() && a.len() <= 512)
        .ok_or("本机形象清单缺少文件列表")?;
    let records = manifest["records"]
        .as_array()
        .ok_or("本机形象清单缺少原件校验记录")?;
    let mut files = Vec::new();
    for value in names {
        let name = value.as_str().ok_or("形象文件名无效")?;
        let file = resource_path(&root, name)?;
        let expected = records
            .iter()
            .find(|r| r["file"] == name)
            .and_then(|r| r["sha256"].as_str())
            .ok_or("形象清单中存在未校验的文件")?;
        let actual = crate::maintenance::file_hash(&file).map_err(|_| {
            format!(
                "形象文件无法读取并校验：{}。只影响小人，不影响存档。",
                file.display()
            )
        })?;
        if actual != expected {
            return Err(format!(
                "本机形象文件校验不一致：{name}。没有修改模型或存档，请保留原文件。"
            ));
        }
        files.push(file);
    }
    let core = resource_path(&root, manifest["coreFile"].as_str().unwrap_or("core/live2dcubismcore.min.js"))?;
    let model = resource_path(&root, manifest["modelFile"].as_str().unwrap_or("miku/miku.model3.json"))?;
    if !files.contains(&core) || !files.contains(&model) {
        return Err("本机形象清单未包含Core或模型，未额外放开文件访问".into());
    }
    Ok(AvatarLocation {
        core_path: core,
        model_path: model,
        resource_origin: "app-data".into(),
        migration_warning: None,
        profile_id: "default".into(),
        display_name: manifest["name"].as_str().unwrap_or("Miku").into(),
        actions: manifest["actions"].clone(),
        watermark: manifest["watermark"].clone(),
        credits: manifest["credits"].as_str().unwrap_or("绘制：玄宝酱 · 建模：怂怂koe").into(),
        root,
        files,
    })
}

#[derive(serde::Deserialize)]
struct LocalProfile {id:String,name:String,root:PathBuf}
#[derive(serde::Serialize)]
#[serde(rename_all="camelCase")]
pub struct AvatarChoice {pub id:String,pub name:String}
fn valid_mod_id(id:&str)->bool{!id.is_empty()&&id.len()<=64&&id.bytes().all(|c|c.is_ascii_alphanumeric()||c==b'-'||c==b'_')}
pub fn mods_root(primary:&Path)->PathBuf{
    primary.parent().map(|p|p.join("mods").join("avatars")).unwrap_or_else(||primary.join("mods").join("avatars"))
}
fn disabled_root(primary:&Path)->PathBuf{
    primary.parent().map(|p|p.join("mods").join("disabled")).unwrap_or_else(||primary.join("mods").join("disabled"))
}
/// Folder-per-model discovery: a mod is any directory under mods/avatars with a manifest.json.
/// Listing never hashes files; locate() still verifies every file when the model is used.
fn mod_profiles(primary:&Path)->Vec<(String,String,PathBuf)>{
    let root=mods_root(primary);let mut out=Vec::new();let Ok(entries)=std::fs::read_dir(&root) else{return out};
    for entry in entries.flatten().take(64){
        if !entry.file_type().map(|t|t.is_dir()).unwrap_or(false){continue;}
        let id=entry.file_name().to_string_lossy().to_string();if !valid_mod_id(&id){continue;}
        let dir=entry.path();
        let Ok(raw)=std::fs::read(dir.join("manifest.json")) else{continue;};
        let name=serde_json::from_slice::<serde_json::Value>(&raw).ok()
            .and_then(|m|m["name"].as_str().map(str::to_owned)).unwrap_or_else(||id.clone());
        out.push((id,name,dir));
    }
    out.sort_by(|a,b|a.0.cmp(&b.0));out
}
pub fn disable_mod(primary:&Path,id:&str)->Result<String,String>{
    if id=="default"||!valid_mod_id(id){return Err("内置模型或无效编号不能停用".into());}
    let root=mods_root(primary);let from=root.join(id);let to=disabled_root(primary).join(id);
    if !from.is_dir(){return Err("模型不在 mods 目录内".into());}
    let canon_root=dunce::canonicalize(&root).map_err(|e|format!("模型目录无法读取：{e}"))?;
    let canon_from=dunce::canonicalize(&from).map_err(|e|format!("模型目录无法读取：{e}"))?;
    if !canon_from.starts_with(&canon_root){return Err("模型目录越界，未移动".into());}
    if to.exists(){return Err("停用目录已有同名模型，未覆盖".into());}
    std::fs::create_dir_all(to.parent().ok_or("停用目录无效")?).map_err(|e|format!("无法建立停用目录：{e}"))?;
    std::fs::rename(&from,&to).map_err(|e|format!("停用模型失败：{e}"))?;
    Ok(to.to_string_lossy().to_string())
}
pub fn enable_mod(primary:&Path,id:&str)->Result<String,String>{
    if !valid_mod_id(id){return Err("模型编号无效".into());}
    let from=disabled_root(primary).join(id);let to=mods_root(primary).join(id);
    if !from.is_dir(){return Err("停用目录里没有这个模型".into());}
    if to.exists(){return Err("mods 目录已有同名模型，未覆盖".into());}
    std::fs::create_dir_all(to.parent().ok_or("模型目录无效")?).map_err(|e|format!("无法建立模型目录：{e}"))?;
    std::fs::rename(&from,&to).map_err(|e|format!("启用模型失败：{e}"))?;
    Ok(to.to_string_lossy().to_string())
}
pub fn disabled_profiles(primary:&Path)->Vec<AvatarChoice>{
    let root=disabled_root(primary);let mut out=Vec::new();let Ok(entries)=std::fs::read_dir(&root) else{return out};
    for entry in entries.flatten().take(64){
        if !entry.file_type().map(|t|t.is_dir()).unwrap_or(false){continue;}
        let id=entry.file_name().to_string_lossy().to_string();if !valid_mod_id(&id){continue;}
        if !entry.path().join("manifest.json").is_file(){continue;}
        out.push(AvatarChoice{id:id.clone(),name:id});
    }
    out.sort_by(|a,b|a.id.cmp(&b.id));out
}
fn registered_profiles(primary:&Path,legacy:&[PathBuf])->Result<Vec<LocalProfile>,String>{
    let candidates=std::iter::once(primary).chain(legacy.iter().map(|p|p.as_path()));
    for root in candidates {
        let Some(parent)=root.parent() else {continue};let file=parent.join("avatar-profiles.json");
        if !file.exists(){continue;}
        let raw=std::fs::read(&file).map_err(|_|"本机模型列表无法读取")?;
        if raw.len()>64*1024{return Err("本机模型列表超长".into());}
        let profiles:Vec<LocalProfile>=serde_json::from_slice(&raw).map_err(|_|"本机模型列表格式不正确")?;
        let mut ids=std::collections::HashSet::new();
        if profiles.len()>32{return Err("本机模型列表过长".into());}
        for p in &profiles{if p.id.is_empty()||p.id.len()>64||!p.id.bytes().all(|c|c.is_ascii_alphanumeric()||c==b'-'||c==b'_')||!ids.insert(&p.id)||p.name.trim().is_empty()||!p.root.is_absolute(){return Err("本机模型编号、名称或目录无效".into());}}
        return Ok(profiles);
    }
    Ok(vec![])
}
pub fn choices(primary:&Path,legacy:&[PathBuf])->Result<Vec<AvatarChoice>,String>{
    let profiles=registered_profiles(primary,legacy)?;
    let mut out=vec![AvatarChoice{id:"default".into(),name:"Miku".into()}];
    let mut ids=std::collections::HashSet::from(["default".to_string()]);
    for (id,name,_) in mod_profiles(primary){if ids.insert(id.clone()){out.push(AvatarChoice{id,name});}}
    for p in profiles{if ids.insert(p.id.clone()){out.push(AvatarChoice{id:p.id,name:p.name});}}
    Ok(out)
}
pub fn locate_profile(primary:&Path,legacy:&[PathBuf],id:&str)->Result<AvatarLocation,String>{
    if let Some((_,name,dir))=mod_profiles(primary).into_iter().find(|m|m.0==id){
        let mut location=locate(&dir)?;location.profile_id=id.to_string();location.display_name=name;location.resource_origin="mod".into();return Ok(location);
    }
    let profiles=registered_profiles(primary,legacy)?;
    if let Some(p)=profiles.iter().find(|p|p.id==id){let mut location=locate(&p.root)?;location.profile_id=p.id.clone();location.display_name=p.name.clone();location.resource_origin="registered-local".into();return Ok(location);}
    if id=="default"{return locate_with_legacy(primary,legacy);}
    Err("模型不在本机已登记列表内，原模型保持不变".into())
}

/// Only known Codex MSIX legacy profiles are candidates; never search arbitrary
/// user folders or change the business database path.
pub fn codex_legacy_roots(local_data: &Path) -> Vec<PathBuf> {
    let mut roots = vec![];
    if let Ok(entries) = std::fs::read_dir(local_data.join("Packages")) {
        for entry in entries.flatten().take(4096) {
            if entry
                .file_name()
                .to_string_lossy()
                .starts_with("OpenAI.Codex_")
            {
                roots.push(
                    entry
                        .path()
                        .join("LocalCache")
                        .join("Local")
                        .join("local.zhiwo.desktop-lab")
                        .join("avatar-local"),
                );
            }
        }
    }
    roots.sort();
    roots
}
fn copy_to_primary(source: &AvatarLocation, primary: &Path) -> Result<AvatarLocation, String> {
    std::fs::create_dir_all(primary).map_err(|e| format!("无法创建独立形象目录：{e}"))?;
    let destination =
        dunce::canonicalize(primary).map_err(|e| format!("无法定位独立形象目录：{e}"))?;
    for file in &source.files {
        let relative = file
            .strip_prefix(&source.root)
            .map_err(|_| "旧形象资源越界")?;
        let target = destination.join(relative);
        let parent = target.parent().ok_or("形象目标路径无效")?;
        std::fs::create_dir_all(parent).map_err(|e| format!("无法建立形象子目录：{e}"))?;
        if !dunce::canonicalize(parent)
            .map_err(|e| e.to_string())?
            .starts_with(&destination)
        {
            return Err("形象目标目录越界，未复制".into());
        }
        let bytes = std::fs::read(file).map_err(|e| format!("旧资源读取失败：{e}"))?;
        if target.exists() {
            if crate::maintenance::file_hash(&target)? != crate::maintenance::file_hash(file)? {
                return Err("目标形象已有不同文件，保留原件，未覆盖".into());
            }
        } else {
            crate::maintenance::write_new(&target, &bytes)?;
        }
    }
    // Publish the manifest last; interrupted copies never masquerade as ready.
    let manifest = std::fs::read(source.root.join("manifest.json")).map_err(|e| e.to_string())?;
    let target = destination.join("manifest.json");
    if !target.exists() {
        crate::maintenance::write_new(&target, &manifest)?;
    }
    let mut ready = locate(primary)?;
    ready.resource_origin = "migrated-codex-legacy".into();
    Ok(ready)
}
pub fn locate_with_legacy(primary: &Path, legacy: &[PathBuf]) -> Result<AvatarLocation, String> {
    match locate(primary) {
        Ok(mut ready) => {
            if ready.root.to_string_lossy().contains("OpenAI.Codex_") {
                ready.resource_origin = "codex-virtualized".into();
            }
            return Ok(ready);
        }
        Err(error) => {
            // An identical valid manifest may have only a subset of its files.
            // Repair missing files, but never bypass a corrupt/different target.
            let target_manifest = primary.join("manifest.json");
            let existing = if target_manifest.exists() {
                match std::fs::read(&target_manifest)
                    .ok()
                    .and_then(|raw| serde_json::from_slice::<serde_json::Value>(&raw).ok())
                {
                    Some(value) => Some(value),
                    None => return Err(error),
                }
            } else {
                None
            };
            for root in legacy {
                if let Ok(mut source) = locate(root) {
                    if let Some(ref existing) = existing {
                        let source_manifest = std::fs::read(source.root.join("manifest.json"))
                            .ok()
                            .and_then(|raw| serde_json::from_slice::<serde_json::Value>(&raw).ok());
                        if source_manifest.as_ref() != Some(existing) {
                            continue;
                        }
                    }
                    return match copy_to_primary(&source, primary) {
                        Ok(ready) => Ok(ready),
                        Err(warning) => {
                            if existing.is_some() {
                                return Err(error);
                            }
                            source.resource_origin = "codex-legacy".into();
                            source.migration_warning = Some(warning);
                            Ok(source)
                        }
                    };
                }
            }
            Err(error)
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn registered_profile_selection_checks_ids_hashes_and_keeps_default_resources() {
        let dir=tempfile::tempdir().unwrap();let primary=dir.path().join("app/avatar-local");let profile=dir.path().join("sakura");
        fixture(&profile);std::fs::create_dir_all(primary.parent().unwrap()).unwrap();
        let registry=primary.parent().unwrap().join("avatar-profiles.json");
        std::fs::write(&registry,serde_json::json!([{"id":"sakura","name":"Sakura","root":profile}]).to_string()).unwrap();
        let listed=choices(&primary,&[]).unwrap();assert_eq!(listed.len(),2);assert_eq!(listed[0].id,"default");
        let location=locate_profile(&primary,&[],"sakura").unwrap();assert_eq!(location.profile_id,"sakura");assert_eq!(location.resource_origin,"registered-local");
        assert!(locate_profile(&primary,&[],"../outside").is_err());
        std::fs::write(profile.join("miku/miku.model3.json"),"corrupt").unwrap();assert!(locate_profile(&primary,&[],"sakura").is_err());
        assert!(!primary.exists());
    }
    #[test]
    fn profile_registry_falls_back_only_to_supplied_legacy_locations() {
        let dir=tempfile::tempdir().unwrap();let primary=dir.path().join("app/avatar-local");let legacy=dir.path().join("legacy/avatar-local");let profile=dir.path().join("teto");
        fixture(&profile);std::fs::create_dir_all(legacy.parent().unwrap()).unwrap();
        std::fs::write(legacy.parent().unwrap().join("avatar-profiles.json"),serde_json::json!([{"id":"teto","name":"Teto","root":profile}]).to_string()).unwrap();
        assert!(locate_profile(&primary,&[],"teto").is_err());assert_eq!(locate_profile(&primary,&[legacy],"teto").unwrap().profile_id,"teto");
    }
    fn fixture(root: &Path) {
        let names = ["core/live2dcubismcore.min.js", "miku/miku.model3.json"];
        let mut records = vec![];
        for name in names {
            let p = name
                .split('/')
                .fold(root.to_owned(), |p, part| p.join(part));
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(&p, name).unwrap();
            records
                .push(serde_json::json!({"file":name,"sha256":crate::repository::checksum(name)}));
        }
        std::fs::write(
            root.join("manifest.json"),
            serde_json::json!({"files":names,"records":records}).to_string(),
        )
        .unwrap();
    }
    #[test]
    fn mods_folder_discovery_disable_and_enable_keep_manifest() {
        let dir=tempfile::tempdir().unwrap();
        let primary=dir.path().join("app/avatar-local");
        std::fs::create_dir_all(&primary).unwrap();
        let sakura=mods_root(&primary).join("sakura");
        std::fs::create_dir_all(&sakura).unwrap();
        fixture(&sakura);
        let mut manifest: serde_json::Value=serde_json::from_slice(&std::fs::read(sakura.join("manifest.json")).unwrap()).unwrap();
        manifest["name"]=serde_json::json!("樱花 Miku");
        std::fs::write(sakura.join("manifest.json"),manifest.to_string()).unwrap();
        let listed=choices(&primary,&[]).unwrap();
        assert!(listed.iter().any(|c|c.id=="sakura"&&c.name=="樱花 Miku"));
        assert_eq!(locate_profile(&primary,&[],"sakura").unwrap().resource_origin,"mod");
        disable_mod(&primary,"sakura").unwrap();
        assert!(!sakura.exists());
        assert!(disabled_profiles(&primary).iter().any(|c|c.id=="sakura"));
        assert!(locate_profile(&primary,&[],"sakura").is_err());
        enable_mod(&primary,"sakura").unwrap();
        assert!(mods_root(&primary).join("sakura").exists());
        assert!(disable_mod(&primary,"default").is_err());
        assert!(disable_mod(&primary,"../outside").is_err());
    }
    #[test]
    fn native_and_verbatim_paths_use_same_manifest_and_files() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("形象 空格");
        std::fs::create_dir(&root).unwrap();
        fixture(&root);
        let normal = locate(&root).unwrap();
        let canonical = std::fs::canonicalize(&root).unwrap();
        let extended = locate(&canonical).unwrap();
        assert_eq!(normal.core_path, extended.core_path);
        assert_eq!(normal.model_path, extended.model_path);
        assert_eq!(normal.files.len(), 2);
    }
    #[test]
    fn missing_corrupt_and_escape_are_explained_without_modifying_files() {
        let dir = tempfile::tempdir().unwrap();
        fixture(dir.path());
        let core = dir.path().join("core").join("live2dcubismcore.min.js");
        std::fs::write(&core, "damaged synthetic core").unwrap();
        assert!(locate(dir.path()).err().unwrap().contains("校验不一致"));
        assert_eq!(
            std::fs::read_to_string(&core).unwrap(),
            "damaged synthetic core"
        );
        std::fs::remove_file(&core).unwrap();
        assert!(locate(dir.path()).err().unwrap().contains("无法读取"));
        assert!(resource_path(dir.path(), "../lab.sqlite3").is_err());
        assert!(resource_path(dir.path(), "C:\\secret").is_err());
    }
    #[test]
    fn codex_msix_legacy_is_migrated_to_empty_normal_profile_not_database() {
        let dir = tempfile::tempdir().unwrap();
        let local = dir.path().join("Local");
        let legacy = local.join(
            "Packages/OpenAI.Codex_fixture/LocalCache/Local/local.zhiwo.desktop-lab/avatar-local",
        );
        std::fs::create_dir_all(&legacy).unwrap();
        fixture(&legacy);
        let primary = local.join("local.zhiwo.desktop-lab/avatar-local");
        std::fs::create_dir_all(primary.parent().unwrap()).unwrap();
        let db = primary.parent().unwrap().join("lab.sqlite3");
        std::fs::write(&db, "unchanged synthetic database marker").unwrap();
        let ready = locate_with_legacy(&primary, &codex_legacy_roots(&local)).unwrap();
        assert_eq!(ready.resource_origin, "migrated-codex-legacy");
        assert!(ready.root.starts_with(&primary));
        assert!(locate(&legacy).is_ok());
        assert!(locate(&primary).is_ok());
        assert_eq!(
            std::fs::read_to_string(db).unwrap(),
            "unchanged synthetic database marker"
        );
        std::fs::remove_file(primary.join("core/live2dcubismcore.min.js")).unwrap();
        assert_eq!(
            locate_with_legacy(&primary, &[legacy.clone()])
                .unwrap()
                .resource_origin,
            "migrated-codex-legacy"
        );
        std::fs::write(
            primary.join("core/live2dcubismcore.min.js"),
            "modified synthetic file",
        )
        .unwrap();
        assert!(locate_with_legacy(&primary, &[legacy]).is_err());
        assert_eq!(
            std::fs::read_to_string(primary.join("core/live2dcubismcore.min.js")).unwrap(),
            "modified synthetic file"
        );
    }
}
