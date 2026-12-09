use tauri::Manager;
mod auth_callback;
mod diagnostics;
mod installer;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
                auth_callback::forward_desktop_auth_callback(app, &argv);
                auth_callback::focus_main_window(app);
            }))
            .plugin(tauri_plugin_process::init())
            .plugin(tauri_plugin_updater::Builder::new().build());
    }

    builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .max_file_size(5_000_000)
                .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepSome(3))
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            diagnostics::desktop_diagnostic,
            diagnostics::probe_auth_event,
            diagnostics::diagnostic_health_check,
            diagnostics::export_login_diagnostics,
            auth_callback::begin_desktop_auth_callback,
            auth_callback::log_desktop_auth_stage,
            installer::get_agent_installation_status,
            installer::install_skill,
            installer::package_local_skill,
            installer::record_local_skill_publication,
            installer::sync_local_skill_metadata,
            installer::clear_local_skill_publication,
            installer::scan_local_skills,
            installer::adopt_local_skill,
            installer::set_local_skill_enabled,
            installer::remove_local_skill,
            installer::remove_local_skill_entries
        ])
        .setup(|app| { diagnostics::startup(app.handle()); Ok(()) })
        .on_page_load(|webview, payload| {
            let _ = diagnostics::record(webview.app_handle(), "native_page_load", serde_json::json!({"event":format!("{:?}",payload.event()),"window":webview.label(),"scheme":payload.url().scheme(),"host":payload.url().host_str(),"path":payload.url().path()}));
        })
        .append_invoke_initialization_script(include_str!("diagnostic-bootstrap.js"))
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
