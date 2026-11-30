//! Open only an existing saved task reference, never a frontend-supplied command/URL.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Component, Path, PathBuf};

pub const MECHANICAL_ROOT: &str = "unconfigured-mechanical-materials";
#[derive(Clone)]
pub struct ResourcePolicy {
    pub roots: Vec<PathBuf>,
    pub verify_only: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TaskResourceRequest {
    pub task_id: String,
    pub reference_index: usize,
    pub resource_kind: String,
    pub expected_path: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedResource {
    pub file_name: String,
    pub opened: bool,
    pub verified_only: bool,
}

pub fn resolve(
    json: &str,
    request: &TaskResourceRequest,
    roots: &[PathBuf],
) -> Result<PathBuf, String> {
    let pack: Value = serde_json::from_str(json).map_err(|_| "当前存档无法读取，未打开文件")?;
    let attention=pack["schema"].as_u64().is_some_and(|v|v>=18);
    let business=pack["schema"].as_u64().is_some_and(|v|v>=19);
    let skill_nodes=pack["data"]["attention"]["nodes"].as_array();
    let old_nodes=pack["data"]["quests"]["nodes"].as_array();
    let n=skill_nodes.into_iter().flatten().filter(|_|attention).chain(old_nodes.into_iter().flatten().filter(|_|!attention||business)).find(|n|n["id"].as_str()==Some(&request.task_id)).ok_or("任务已变化，请重新打开详情")?;
    let r = n["mechanicalCourseReferences"]
        .as_array()
        .and_then(|rs| rs.get(request.reference_index))
        .ok_or("任务资料引用已变化，请重新打开详情")?;
    let (field, extensions, folder): (&str, &[&str], bool) =
        match (r["kind"].as_str(), request.resource_kind.as_str()) {
            (Some("course"), "video") => (
                "videoPath",
                &["mp4", "m4v", "mkv", "avi", "mov", "wmv", "webm"],
                false,
            ),
            (Some("course"), "transcript") => ("transcriptPath", &["txt", "md", "srt", "vtt"], false),
            // 打开文件夹不新增存档字段：只从已保存的课程视频路径推导父目录。
            (Some("course"), "folder") => (
                "videoPath",
                &["mp4", "m4v", "mkv", "avi", "mov", "wmv", "webm"],
                true,
            ),
            (Some("handbook"), "handbook") => ("path", &["pdf"], false),
            _ => return Err("不支持的任务资料类型，未打开文件".into()),
        };
    let raw = r[field]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or("此任务没有对应资料路径")?;
    if raw != request.expected_path {
        return Err("资料路径已变化，请重新打开任务详情".into());
    }
    let path = Path::new(raw);
    if raw.chars().any(|c| c.is_control())
        || !path.is_absolute()
        || path.components().any(|c| c == Component::ParentDir)
    {
        return Err("资料路径必须是本机绝对文件路径，不能包含上级目录或控制字符".into());
    }
    #[cfg(target_os = "windows")]
    if raw.len() < 3
        || !raw.as_bytes()[0].is_ascii_alphabetic()
        || raw.as_bytes()[1] != b':'
        || ![b'/', b'\\'].contains(&raw.as_bytes()[2])
        || raw[2..].contains(':')
    {
        return Err("只允许本机磁盘上的资料文件，不接受网络、设备路径或附加数据流".into());
    }
    let allowed_extension = |p: &Path| {
        p.extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| extensions.iter().any(|x| x.eq_ignore_ascii_case(e)))
    };
    if !allowed_extension(path) {
        return Err("资料文件类型不受支持；不会执行程序、快捷方式或脚本".into());
    }
    // 文件类资料必须真实存在且是文件；文件夹只要求视频路径的父目录存在且是目录。
    // 视频被改名或暂时缺失时仍允许打开所在文件夹，方便用户自行查找。
    let canonical = if folder {
        let parent = path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .ok_or("课程视频路径没有可打开的文件夹")?;
        let dir = dunce::canonicalize(parent).map_err(|e| {
            format!(
                "找不到或无法访问课程文件夹，可能已移动或磁盘未连接：{}（{}）",
                parent.display(),
                e
            )
        })?;
        if !dir.is_dir() {
            return Err("课程视频所在路径不是文件夹，未打开".into());
        }
        dir
    } else {
        let file = dunce::canonicalize(path).map_err(|e| {
            format!(
                "找不到或无法访问资料文件，可能已移动或磁盘未连接：{}（{}）",
                path.display(),
                e
            )
        })?;
        if !file.is_file() || !allowed_extension(&file) {
            return Err("资料目标不是支持的文件，未打开".into());
        }
        file
    };
    if !roots
        .iter()
        .filter_map(|r| dunce::canonicalize(r).ok())
        .any(|root| canonical.starts_with(root))
    {
        return Err(if folder {
            "课程视频所在文件夹不在已允许的机械资料目录内，未打开；请检查课程路径".into()
        } else {
            "资料不在已允许的机械资料目录内，未打开；请检查课程路径".into()
        });
    }
    Ok(canonical)
}

pub fn open(path: PathBuf, verify_only: bool) -> Result<OpenedResource, String> {
    let file_name = path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    if verify_only {
        return Ok(OpenedResource {
            file_name,
            opened: false,
            verified_only: true,
        });
    }
    // A fresh thread owns its COM apartment; no shell string, parameters or URL.
    std::thread::spawn(move || shell_open(&path))
        .join()
        .map_err(|_| "系统打开服务异常，请重试")??;
    Ok(OpenedResource {
        file_name,
        opened: true,
        verified_only: false,
    })
}
#[cfg(target_os = "windows")]
fn shell_open(path: &Path) -> Result<(), String> {
    use std::{ffi::c_void, os::windows::ffi::OsStrExt, ptr};
    #[link(name = "ole32")]
    unsafe extern "system" {
        fn CoInitializeEx(reserved: *mut c_void, flags: u32) -> i32;
        fn CoUninitialize();
    }
    #[link(name = "shell32")]
    unsafe extern "system" {
        fn ShellExecuteW(
            hwnd: *mut c_void,
            operation: *const u16,
            file: *const u16,
            parameters: *const u16,
            directory: *const u16,
            show: i32,
        ) -> *mut c_void;
    }
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let verb = [111u16, 112, 101, 110, 0];
    let hr = unsafe { CoInitializeEx(ptr::null_mut(), 6) };
    if hr < 0 {
        return Err(format!("Windows文件打开服务未就绪（{hr:#x}）"));
    }
    let code = unsafe {
        ShellExecuteW(
            ptr::null_mut(),
            verb.as_ptr(),
            wide.as_ptr(),
            ptr::null(),
            ptr::null(),
            1,
        )
    } as isize;
    unsafe {
        CoUninitialize();
    }
    if code > 32 {
        return Ok(());
    }
    Err(match code {
        2 | 3 => "文件已移动或磁盘未连接，请检查任务资料路径".into(),
        27 | 31 => "Windows没有此类文件的默认应用，请先设置默认播放器／阅读器后重试".into(),
        5 => "Windows拒绝访问此文件，请检查文件权限".into(),
        _ => format!("Windows未能打开文件（错误码{code}），请检查默认应用和文件状态"),
    })
}
#[cfg(not(target_os = "windows"))]
fn shell_open(_: &Path) -> Result<(), String> {
    Err("当前仅支持Windows桌面打开资料".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample(path: &Path) -> String {
        serde_json::json!({"data":{"quests":{"nodes":[{"id":"t1","mechanicalCourseReferences":[{"kind":"course","videoPath":path,"transcriptPath":path.with_extension("txt")}]}]}}}).to_string()
    }
    fn request(path: &Path) -> TaskResourceRequest {
        TaskResourceRequest {
            task_id: "t1".into(),
            reference_index: 0,
            resource_kind: "video".into(),
            expected_path: path.to_string_lossy().into_owned(),
        }
    }
    #[test]
    fn saved_reference_and_unicode_filename_are_opened_without_uri_decoding() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("课程 空格 #100% & 甲.mp4");
        std::fs::write(&path, b"synthetic").unwrap();
        let found = resolve(&sample(&path), &request(&path), &[dir.path().into()]).unwrap();
        assert_eq!(found, dunce::canonicalize(&path).unwrap());
        assert!(open(found, true).unwrap().verified_only);
    }
    #[test]
    fn forged_stale_missing_and_unsafe_references_are_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sample.mp4");
        std::fs::write(&path, b"synthetic").unwrap();
        let json = sample(&path);
        let mut r = request(&path);
        r.task_id = "missing".into();
        assert!(resolve(&json, &r, &[dir.path().into()]).is_err());
        r = request(&path);
        r.reference_index = 9;
        assert!(resolve(&json, &r, &[dir.path().into()]).is_err());
        r = request(&path);
        r.expected_path = "other.mp4".into();
        assert!(resolve(&json, &r, &[dir.path().into()]).is_err());
        for name in ["bad.exe", "bad.lnk", "bad.cmd", "bad.ps1", "bad.url"] {
            let p = dir.path().join(name);
            std::fs::write(&p, b"synthetic").unwrap();
            assert!(resolve(&sample(&p), &request(&p), &[dir.path().into()]).is_err());
        }
        let missing = dir.path().join("missing.mp4");
        assert!(
            resolve(&sample(&missing), &request(&missing), &[dir.path().into()])
                .unwrap_err()
                .contains("找不到")
        );
        let outside = tempfile::tempdir().unwrap();
        assert!(resolve(&json, &request(&path), &[outside.path().into()]).is_err());
    }
    #[test]
    fn schema18_resolves_saved_attention_reference_instead_of_old_task_table() {
        let dir=tempfile::tempdir().unwrap();
        let path=dir.path().join("新任务课程.mp4");std::fs::write(&path,b"synthetic").unwrap();
        let old:Value=serde_json::from_str(&sample(&path)).unwrap();
        let pack=serde_json::json!({"schema":18,"data":{"quests":{"nodes":[]},"attention":{"nodes":old["data"]["quests"]["nodes"].clone()}}});
        let found=resolve(&pack.to_string(),&request(&path),&[dir.path().into()]).unwrap();
        assert_eq!(found,dunce::canonicalize(&path).unwrap());
        let mut forged=request(&path);forged.expected_path="other.mp4".into();
        assert!(resolve(&pack.to_string(),&forged,&[dir.path().into()]).is_err());
    }
    #[test]
    fn transcript_pdf_and_traversal_checks() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("课.mp4");
        let txt = path.with_extension("txt");
        std::fs::write(&txt, b"synthetic").unwrap();
        let mut r = request(&txt);
        r.resource_kind = "transcript".into();
        assert!(resolve(&sample(&path), &r, &[dir.path().into()]).is_ok());
        let pdf = path.with_extension("pdf");
        std::fs::write(&pdf, b"synthetic").unwrap();
        let json=serde_json::json!({"data":{"quests":{"nodes":[{"id":"t1","mechanicalCourseReferences":[{"kind":"handbook","path":pdf}]}]}}}).to_string();
        r = request(&pdf);
        r.resource_kind = "handbook".into();
        assert!(resolve(&json, &r, &[dir.path().into()]).is_ok());
        let traversal = dir.path().join("child/../课.mp4");
        assert!(resolve(
            &sample(&traversal),
            &request(&traversal),
            &[dir.path().into()]
        )
        .is_err());
    }
    #[test]
    fn folder_opens_saved_course_video_parent_and_requires_directory() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("课程 空格 #100% & 甲");
        std::fs::create_dir_all(&folder).unwrap();
        let video = folder.join("第1课.mp4");
        // 视频文件暂不存在也允许打开它所在的文件夹，方便用户自行查找。
        let mut r = request(&video);
        r.resource_kind = "folder".into();
        let found = resolve(&sample(&video), &r, &[dir.path().into()]).unwrap();
        assert_eq!(found, dunce::canonicalize(&folder).unwrap());
        assert_eq!(open(found, true).unwrap().file_name, "课程 空格 #100% & 甲");
        // 请求父目录而不是已保存的 videoPath：按引用过期拒绝。
        let mut wrong = request(&folder);
        wrong.resource_kind = "folder".into();
        assert!(resolve(&sample(&video), &wrong, &[dir.path().into()]).is_err());
        // 父目录不存在。
        let missing = dir.path().join("不存在/课程.mp4");
        let mut m = request(&missing);
        m.resource_kind = "folder".into();
        assert!(resolve(&sample(&missing), &m, &[dir.path().into()])
            .unwrap_err()
            .contains("找不到"));
        // 父目录越界。
        let outside = tempfile::tempdir().unwrap();
        assert!(resolve(&sample(&video), &r, &[outside.path().into()])
            .unwrap_err()
            .contains("目录内"));
        // 原始视频扩展名仍按白名单拒绝。
        let exe = folder.join("bad.exe");
        std::fs::write(&exe, b"synthetic").unwrap();
        let mut e = request(&exe);
        e.resource_kind = "folder".into();
        assert!(resolve(&sample(&exe), &e, &[dir.path().into()])
            .unwrap_err()
            .contains("文件类型"));
        // handbook 引用不支持 folder。
        let pdf = folder.join("手册.pdf");
        std::fs::write(&pdf, b"%PDF-synthetic").unwrap();
        let hj = serde_json::json!({"data":{"quests":{"nodes":[{"id":"t1","mechanicalCourseReferences":[{"kind":"handbook","path":pdf}]}]}}}).to_string();
        let mut hf = request(&pdf);
        hf.resource_kind = "folder".into();
        assert!(resolve(&hj, &hf, &[dir.path().into()]).is_err());
        // 视频父路径实际是普通文件。
        let plain = folder.join("普通文件");
        std::fs::write(&plain, b"synthetic").unwrap();
        let nested = plain.join("x.mp4");
        let mut n = request(&nested);
        n.resource_kind = "folder".into();
        assert!(resolve(&sample(&nested), &n, &[dir.path().into()]).is_err());
    }
}
