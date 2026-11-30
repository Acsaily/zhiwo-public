use std::{
    io::{BufRead, BufReader},
    os::windows::process::CommandExt,
    path::PathBuf,
    process::{Child, ChildStdin, Command, Stdio},
    sync::Mutex,
};

const CREATE_NO_WINDOW: u32 = 0x08000000;
const SERVER_SRC: &str = "unconfigured-personal-server-src";
pub const ARCHIVE_DATASET: &str = "phone-restore-rehearsal";
pub const DAILY_DATASET: &str = "waketime-daily";
pub const REVIEW_CONFIG: &str = "unconfigured-provider.json";

static DAILY_TOKEN: Mutex<Option<String>> = Mutex::new(None);
static ARCHIVE: Mutex<Option<ArchiveProcess>> = Mutex::new(None);

struct ArchiveProcess {
    child: Child,
    _keepalive: ChildStdin,
    address: ArchiveAddress,
}

#[derive(Clone, serde::Deserialize)]
pub struct ArchiveAddress {
    pub port: u16,
    pub token: String,
}

pub fn node_path() -> Result<PathBuf, String> {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .map(|path| path.join("Programs/nodejs/node.exe"))
        .filter(|path| path.is_absolute() && path.is_file())
        .ok_or_else(|| "个人服务器的本机运行程序暂时不可用。".into())
}

pub fn review_entry() -> PathBuf {
    PathBuf::from(SERVER_SRC).join("waketime-review-configured.mts")
}

fn valid_token(value: &str) -> bool {
    (32..=256).contains(&value.len())
        && value.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

pub fn daily_token() -> Result<String, String> {
    let problem = || "无法读取清醒时光的电脑访问凭据，请检查个人服务器。".to_string();
    let mut cached = DAILY_TOKEN.lock().map_err(|_| problem())?;
    if let Some(value) = cached.as_ref() { return Ok(value.clone()); }
    let value = read_local_computer_token("unconfigured-waketime-credentials.xml").ok_or_else(problem)?;
    *cached = Some(value.clone());
    Ok(value)
}

pub fn read_local_computer_token(path: &str) -> Option<String> {
    let powershell = std::env::var_os("SystemRoot").map(PathBuf::from)
        .map(|path| path.join("System32/WindowsPowerShell/v1.0/powershell.exe"))?;
    let result = Command::new(powershell)
        .args(["-NoProfile", "-NonInteractive", "-Command",
            "$ErrorActionPreference='Stop'; $saved=Import-Clixml -LiteralPath $env:ZHIWO_COMPUTER_CREDENTIAL_FILE; [Console]::WriteLine([System.Net.NetworkCredential]::new('', $saved.computer).Password)"])
        .env("ZHIWO_COMPUTER_CREDENTIAL_FILE", path)
        .creation_flags(CREATE_NO_WINDOW)
        .output().ok()?;
    let value = std::str::from_utf8(&result.stdout).ok()?.trim();
    (result.status.success() && valid_token(value)).then(|| value.to_owned())
}

pub fn invalidate_daily_token() {
    if let Ok(mut cached) = DAILY_TOKEN.lock() { *cached = None; }
}

pub fn archive_address() -> Result<ArchiveAddress, String> {
    let problem = || "只读历史归档暂时无法打开，请检查已校验的历史备份。".to_string();
    let mut running = ARCHIVE.lock().map_err(|_| problem())?;
    if let Some(current) = running.as_mut() {
        if matches!(current.child.try_wait(), Ok(None)) { return Ok(current.address.clone()); }
    }
    *running = None;
    let mut child = Command::new(node_path()?).arg(PathBuf::from(SERVER_SRC).join("zhiwo-release-archive.mts"))
        .env_remove("NODE_OPTIONS")
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn().map_err(|_| problem())?;
    let address = (|| {
        let mut reply = String::new();
        BufReader::new(child.stdout.take().ok_or_else(problem)?).read_line(&mut reply).map_err(|_| problem())?;
        let address: ArchiveAddress = serde_json::from_str(&reply).map_err(|_| problem())?;
        if address.port < 1024 || !valid_token(&address.token) { return Err(problem()); }
        let keepalive = child.stdin.take().ok_or_else(problem)?;
        Ok((address, keepalive))
    })();
    match address {
        Ok((address, keepalive)) => {
            *running = Some(ArchiveProcess { child, _keepalive: keepalive, address: address.clone() });
            Ok(address)
        }
        Err(error) => {
            let _ = child.kill();
            let _ = child.wait();
            Err(error)
        }
    }
}
