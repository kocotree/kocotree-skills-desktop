use serde_json::{json, Value};
use std::{
    fs,
    io::Write,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager};
static WRITE_LOCK: Mutex<()> = Mutex::new(());
static LAST_FRONTEND: AtomicU64 = AtomicU64::new(0);
pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

pub fn record(app: &AppHandle, stage: &str, details: Value) -> Result<(), String> {
    let row = json!({"utcEpochSeconds":now(), "pid":std::process::id(), "build":option_env!("GITHUB_SHA").unwrap_or("local"), "stage":stage, "details":details});
    log::info!("desktop-auth-v2: {}", row);
    let _guard = WRITE_LOCK
        .lock()
        .map_err(|_| "diagnostic lock unavailable")?;
    let dir = app.path().app_log_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join("login-diagnostics.jsonl");
    if fs::metadata(&path)
        .map(|m| m.len() > 2_000_000)
        .unwrap_or(false)
    {
        let _ = fs::remove_file(dir.join("login-diagnostics.previous.jsonl"));
        fs::rename(&path, dir.join("login-diagnostics.previous.jsonl"))
            .map_err(|e| e.to_string())?;
    }
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|e| e.to_string())?;
    writeln!(file, "{}", row).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn desktop_diagnostic(app: AppHandle, stage: String, details: Value) -> Result<(), String> {
    if stage.len() > 80
        || !stage
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_')
        || details.to_string().len() > 12000
    {
        return Err("diagnostic too large or invalid".into());
    }
    LAST_FRONTEND.store(now(), Ordering::Relaxed);
    record(&app, &stage, details)
}

#[tauri::command]
pub fn probe_auth_event(app: AppHandle, probe: u32) -> Result<(), String> {
    record(&app, "probe_emit", json!({"probe":probe}))?;
    app.emit("desktop-auth-diagnostic-probe", probe)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn export_login_diagnostics(app: AppHandle, frontend: String) -> Result<String, String> {
    if frontend.len() > 512_000 {
        return Err("诊断缓存过大".into());
    }
    let logs = app.path().app_log_dir().map_err(|e| e.to_string())?;
    let desktop = app.path().desktop_dir().map_err(|e| e.to_string())?;
    let dest = desktop.join(format!("Kocotree-login-diagnostics-{}", now()));
    fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
    for entry in fs::read_dir(logs).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name();
        // Export only v2 diagnostics; legacy application logs can contain OAuth codes.
        if name.to_string_lossy().starts_with("login-diagnostics") && entry.path().is_file() {
            fs::copy(entry.path(), dest.join(name)).map_err(|e| e.to_string())?;
        }
    }
    fs::write(dest.join("frontend-diagnostics.json"), frontend).map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().to_string())
}

pub fn startup(app: &AppHandle) {
    let _ = record(
        app,
        "native_startup",
        json!({"version":app.package_info().version.to_string(), "os":std::env::consts::OS,"arch":std::env::consts::ARCH,"exe":std::env::current_exe().ok(),"logDir":app.path().app_log_dir().ok(),"diagnosticsRevision":2,"webviewVersion":tauri::webview_version().ok()}),
    );
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let result = std::process::Command::new("reg.exe")
            .args(["query", r"HKCR\kocotree-skills\shell\open\command", "/ve"])
            .creation_flags(0x08000000)
            .output();
        let details = match result {
            Ok(output) => {
                let text = String::from_utf8_lossy(&output.stdout);
                let command = text.split("REG_SZ").nth(1).unwrap_or("").trim();
                let end = command
                    .to_ascii_lowercase()
                    .find(".exe")
                    .map(|i| i + 4)
                    .unwrap_or(0);
                let executable = command.get(..end).unwrap_or("").trim_start_matches('"');
                json!({"querySucceeded":output.status.success(),"registeredExecutable":executable,"matchesRunningExecutable":std::env::current_exe().map(|p|p.to_string_lossy().eq_ignore_ascii_case(executable)).unwrap_or(false)})
            }
            Err(_) => json!({"querySucceeded":false}),
        };
        let _ = record(app, "windows_protocol_handler", details);
    }
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(30));
        let last = LAST_FRONTEND.load(Ordering::Relaxed);
        let _ = record(
            &app,
            "native_watchdog",
            json!({"frontendEverSeen":last != 0,"frontendSilentSeconds":if last==0 {Value::Null} else {json!(now().saturating_sub(last))},"mainWindowExists":app.get_webview_window("main").is_some()}),
        );
    });
}

#[tauri::command]
pub async fn diagnostic_health_check(app: AppHandle) -> Result<(), String> {
    let endpoint = format!(
        "{}/health",
        option_env!("VITE_API_BASE_URL")
            .unwrap_or("https://skills-api.kktree.cn")
            .trim_end_matches('/')
    );
    let start = std::time::Instant::now();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| "health client initialization failed")?;
    let details = match client.get(&endpoint).send().await {
        Ok(response) => {
            json!({"status":response.status().as_u16(),"elapsedMs":start.elapsed().as_millis()})
        }
        Err(error) => {
            let mut cause: Option<&(dyn std::error::Error + 'static)> = Some(&error);
            let mut description = String::new();
            while let Some(e) = cause {
                description.push_str(&e.to_string().to_lowercase());
                cause = e.source();
            }
            json!({"failed":true,"timeout":error.is_timeout(),"connect":error.is_connect(),"request":error.is_request(),"dns":description.contains("dns") || description.contains("resolve"),"tls":description.contains("certificate") || description.contains("tls"),"proxy":description.contains("proxy"),"refused":description.contains("refused"),"elapsedMs":start.elapsed().as_millis()})
        }
    };
    record(&app, "native_health_result", details)
}
