use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use tauri::State;

use crate::db::Repo;
use crate::domain;
use crate::models::Item;
use crate::password::{self, DEFAULT_PASSWORD};
use crate::AppError;

pub struct AppState {
    pub repo: Mutex<Repo>,
    /// Starts locked on every cold launch; only an unlock command flips it.
    pub unlocked: AtomicBool,
}

impl AppState {
    fn guard(&self) -> Result<std::sync::MutexGuard<'_, Repo>, AppError> {
        if !self.unlocked.load(Ordering::SeqCst) {
            return Err(AppError::new("App is locked."));
        }
        self.repo
            .lock()
            .map_err(|_| AppError::new("Storage lock poisoned."))
    }
}

#[tauri::command(rename_all = "camelCase")]
pub fn get_lock_state(state: State<'_, AppState>) -> bool {
    !state.unlocked.load(Ordering::SeqCst)
}

#[tauri::command(rename_all = "camelCase")]
pub fn unlock(state: State<'_, AppState>, password: String) -> Result<bool, AppError> {
    let repo = state
        .repo
        .lock()
        .map_err(|_| AppError::new("Storage lock poisoned."))?;
    let stored = repo
        .get_setting("password_hash")?
        .ok_or_else(|| AppError::new("Password is not configured."))?;
    let ok = password::verify_password(&password, &stored);
    if ok {
        state.unlocked.store(true, Ordering::SeqCst);
    }
    Ok(ok)
}

#[tauri::command(rename_all = "camelCase")]
pub fn change_password(
    state: State<'_, AppState>,
    old_password: String,
    new_password: String,
) -> Result<(), AppError> {
    let repo = state.guard()?;
    let stored = repo
        .get_setting("password_hash")?
        .ok_or_else(|| AppError::new("Password is not configured."))?;
    if !password::verify_password(&old_password, &stored) {
        return Err(AppError::new("The old password is incorrect."));
    }
    let clean = new_password.trim();
    if clean.is_empty() {
        return Err(AppError::new("The new password cannot be empty."));
    }
    let hash = password::hash_password(clean)?;
    repo.set_setting("password_hash", &hash)?;
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub fn list_items(state: State<'_, AppState>) -> Result<Vec<Item>, AppError> {
    let repo = state.guard()?;
    Ok(repo.all()?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn create_directory(state: State<'_, AppState>) -> Result<Item, AppError> {
    let repo = state.guard()?;
    domain::create_directory(&repo)
}

#[tauri::command(rename_all = "camelCase")]
pub fn create_subdirectory(
    state: State<'_, AppState>,
    parent_id: String,
) -> Result<Item, AppError> {
    let repo = state.guard()?;
    domain::create_subdirectory(&repo, &parent_id)
}

#[tauri::command(rename_all = "camelCase")]
pub fn create_note(
    state: State<'_, AppState>,
    parent_id: Option<String>,
) -> Result<Item, AppError> {
    let repo = state.guard()?;
    domain::create_note(&repo, parent_id.as_deref())
}

#[tauri::command(rename_all = "camelCase")]
pub fn rename_item(
    state: State<'_, AppState>,
    id: String,
    name: String,
) -> Result<Item, AppError> {
    let repo = state.guard()?;
    domain::rename_item(&repo, &id, &name)
}

#[tauri::command(rename_all = "camelCase")]
pub fn save_note(
    state: State<'_, AppState>,
    id: String,
    title: Option<String>,
    content: Option<String>,
) -> Result<(), AppError> {
    let repo = state.guard()?;
    domain::save_note(&repo, &id, title.as_deref(), content.as_deref())
}

#[tauri::command(rename_all = "camelCase")]
pub fn soft_delete(state: State<'_, AppState>, id: String) -> Result<(), AppError> {
    let repo = state.guard()?;
    domain::soft_delete(&repo, &id)
}

#[tauri::command(rename_all = "camelCase")]
pub fn restore(state: State<'_, AppState>, id: String) -> Result<(), AppError> {
    let repo = state.guard()?;
    domain::restore(&repo, &id)
}

#[tauri::command(rename_all = "camelCase")]
pub fn purge(state: State<'_, AppState>, id: String) -> Result<(), AppError> {
    let repo = state.guard()?;
    domain::purge(&repo, &id)
}

#[tauri::command(rename_all = "camelCase")]
pub fn move_item(
    state: State<'_, AppState>,
    id: String,
    target_id: Option<String>,
) -> Result<(), AppError> {
    let repo = state.guard()?;
    domain::move_item(&repo, &id, target_id.as_deref())
}

/// Seeds the default password hash when the settings table has none.
pub fn ensure_default_password(repo: &Repo) -> Result<(), AppError> {
    if repo.get_setting("password_hash")?.is_none() {
        let hash = password::hash_password(DEFAULT_PASSWORD)?;
        repo.set_setting("password_hash", &hash)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Repo;
    use crate::domain;

    #[test]
    fn seeded_password_verifies_and_guard_enforces_lock() {
        let repo = Repo::open_in_memory().unwrap();
        domain::init(&repo).unwrap();

        // First launch seeds the Argon2 hash of the default password.
        ensure_default_password(&repo).unwrap();
        let hash = repo
            .get_setting("password_hash")
            .unwrap()
            .expect("password hash seeded");
        assert!(password::verify_password(DEFAULT_PASSWORD, &hash));
        assert!(!password::verify_password("wrong-password", &hash));
        assert!(!password::verify_password(DEFAULT_PASSWORD, "not-a-phc-string"));

        // Idempotent: a second seed must not replace the existing hash.
        ensure_default_password(&repo).unwrap();
        assert_eq!(
            repo.get_setting("password_hash").unwrap().unwrap(),
            hash
        );

        // The cold-start state is locked; guard() only opens after unlock flips the flag.
        let state = AppState {
            repo: Mutex::new(repo),
            unlocked: AtomicBool::new(false),
        };
        assert!(state.guard().is_err(), "data access must be blocked while locked");
        state.unlocked.store(true, Ordering::SeqCst);
        let guard = state.guard().expect("guard opens once unlocked");
        assert!(guard.get_setting("password_hash").unwrap().is_some());
    }
}
