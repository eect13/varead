mod commands;
mod error;
mod state;

use state::{WindowGeometry, read_window_geometry, write_window_geometry_atomic};
use tauri::{Emitter, Manager, PhysicalPosition, PhysicalSize, WindowEvent};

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
        .setup(|app| {
            if let (Ok(data_dir), Some(window)) =
                (app.path().app_data_dir(), app.get_webview_window("main"))
            {
                if let Some(geom) = read_window_geometry(&data_dir) {
                    let w = geom.width.max(640);
                    let h = geom.height.max(480);
                    let _ = window.set_size(PhysicalSize::new(w, h));
                    let on_screen = window
                        .available_monitors()
                        .ok()
                        .map(|monitors| {
                            monitors.iter().any(|m| {
                                let mp = m.position();
                                let ms = m.size();
                                let right = geom.x.saturating_add(w as i32);
                                let bottom = geom.y.saturating_add(h as i32);
                                let m_right = mp.x.saturating_add(ms.width as i32);
                                let m_bottom = mp.y.saturating_add(ms.height as i32);
                                geom.x < m_right - 40
                                    && right > mp.x + 40
                                    && geom.y < m_bottom - 40
                                    && bottom > mp.y + 40
                            })
                        })
                        .unwrap_or(false);
                    if on_screen {
                        let _ = window.set_position(PhysicalPosition::new(geom.x, geom.y));
                    }
                    if geom.maximized {
                        let _ = window.maximize();
                    }
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let WindowEvent::CloseRequested { .. } = event {
                if let Ok(data_dir) = window.app_handle().path().app_data_dir() {
                    let maximized = window.is_maximized().unwrap_or(false);
                    if let (Ok(pos), Ok(size)) = (window.outer_position(), window.inner_size()) {
                        let prev = read_window_geometry(&data_dir);
                        let geom = if maximized {
                            WindowGeometry {
                                x: prev.as_ref().map(|p| p.x).unwrap_or(pos.x),
                                y: prev.as_ref().map(|p| p.y).unwrap_or(pos.y),
                                width: prev.as_ref().map(|p| p.width).unwrap_or(size.width.max(640)),
                                height: prev.as_ref().map(|p| p.height).unwrap_or(size.height.max(480)),
                                maximized: true,
                            }
                        } else {
                            WindowGeometry {
                                x: pos.x,
                                y: pos.y,
                                width: size.width.max(640),
                                height: size.height.max(480),
                                maximized: false,
                            }
                        };
                        let _ = write_window_geometry_atomic(&data_dir, &geom);
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::read_document_meta,
            commands::read_document_binary,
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
