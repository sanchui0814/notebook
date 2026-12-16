mod commands;
mod db;
mod domain;
mod error;
mod models;
mod password;

pub use error::AppError;

use std::sync::atomic::AtomicBool;
use std::sync::Mutex;

use tauri::Manager;

use commands::AppState;
use db::Repo;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("app data dir must resolve");
            std::fs::create_dir_all(&data_dir).expect("create app data dir");
            let db_path = data_dir.join("notebook.db");

            let repo = Repo::open(&db_path).expect("open sqlite database");
            domain::init(&repo).expect("seed default directory");
            commands::ensure_default_password(&repo).expect("seed default password");

            app.manage(AppState {
                repo: Mutex::new(repo),
                unlocked: AtomicBool::new(false),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_lock_state,
            commands::unlock,
            commands::change_password,
            commands::list_items,
            commands::create_directory,
            commands::create_subdirectory,
            commands::create_note,
            commands::rename_item,
            commands::save_note,
            commands::soft_delete,
            commands::restore,
            commands::purge,
            commands::move_item,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
