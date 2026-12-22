mod commands;
mod error;
mod state;

use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            let files = commands::collect_valid_launch_paths(argv.into_iter().skip(1));
            if !files.is_empty() {
                let _ = app.emit("varead://open-files", files);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            commands::read_document_bytes,
            commands::load_app_state,
            commands::save_app_state,
            commands::check_files_exist,
            commands::get_launch_files,
            commands::save_ai_api_key,
            commands::load_ai_api_key,
            commands::delete_ai_api_key,
            commands::save_tts_api_key,
            commands::load_tts_api_key,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Varead desktop application");
}
