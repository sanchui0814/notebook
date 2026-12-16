// Domain rules, ported one-to-one from the web MVP's js/model.js.
// All operations load the full item set, mutate it in memory and persist the
// dirty records — SQLite is the durable replacement for IndexedDB.

use std::collections::HashSet;
use uuid::Uuid;

use crate::db::Repo;
use crate::models::{Item, ItemType, SnapNode};
use crate::AppError;

#[derive(Clone, Copy, PartialEq)]
enum NameStyle {
    Count,
    Paren,
}

fn now_ms() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn uid() -> String {
    Uuid::new_v4().to_string()
}

fn is_live(x: &Item) -> bool {
    x.deleted_at.is_none()
}

fn make_record(typ: ItemType, name: &str, parent_id: Option<String>) -> Item {
    let ts = now_ms();
    Item {
        id: uid(),
        typ,
        name: name.to_string(),
        parent_id,
        is_default: false,
        deleted_at: None,
        created_at: ts,
        updated_at: ts,
        content: if typ == ItemType::Note {
            Some(String::new())
        } else {
            None
        },
        snap: Vec::new(),
    }
}

/* ---------------- naming ---------------- */

fn next_counted(base: &str, taken: impl Fn(&str) -> bool) -> String {
    if !taken(base) {
        return base.to_string();
    }
    let mut n = 2;
    loop {
        let cand = format!("{base} {n}");
        if !taken(&cand) {
            return cand;
        }
        n += 1;
    }
}

fn next_paren(base: &str, taken: impl Fn(&str) -> bool) -> String {
    if !taken(base) {
        return base.to_string();
    }
    let mut n = 1;
    loop {
        let cand = format!("{base} ({n})");
        if !taken(&cand) {
            return cand;
        }
        n += 1;
    }
}

fn unique_note_name(all: &[Item], base: &str, exclude: Option<&str>, style: NameStyle) -> String {
    let taken = |n: &str| {
        all.iter().any(|x| {
            is_live(x)
                && x.typ == ItemType::Note
                && !exclude.is_some_and(|e| x.id == e)
                && x.name == n
        })
    };
    match style {
        NameStyle::Count => next_counted(base, taken),
        NameStyle::Paren => next_paren(base, taken),
    }
}

fn unique_sibling_name(
    all: &[Item],
    typ: ItemType,
    parent: Option<&str>,
    base: &str,
    exclude: Option<&str>,
    style: NameStyle,
) -> String {
    let taken = |n: &str| {
        all.iter().any(|x| {
            is_live(x)
                && x.typ == typ
                && x.parent_id.as_deref() == parent
                && !exclude.is_some_and(|e| x.id == e)
                && x.name == n
        })
    };
    match style {
        NameStyle::Count => next_counted(base, taken),
        NameStyle::Paren => next_paren(base, taken),
    }
}

fn unique_top_dir_name(all: &[Item], base: &str, exclude: Option<&str>, style: NameStyle) -> String {
    let taken = |n: &str| {
        all.iter().any(|x| {
            is_live(x)
                && x.typ == ItemType::Directory
                && !exclude.is_some_and(|e| x.id == e)
                && x.name == n
        })
    };
    match style {
        NameStyle::Count => next_counted(base, taken),
        NameStyle::Paren => next_paren(base, taken),
    }
}

/* ---------------- tree helpers ---------------- */

fn snap_of(all: &[Item], item: &Item) -> Vec<SnapNode> {
    let mut chain = Vec::new();
    let mut cur_id = item.parent_id.clone();
    while let Some(pid) = cur_id {
        match all.iter().find(|x| x.id == pid) {
            Some(parent) => {
                chain.insert(
                    0,
                    SnapNode {
                        id: parent.id.clone(),
                        typ: parent.typ,
                        name: parent.name.clone(),
                    },
                );
                cur_id = parent.parent_id.clone();
            }
            None => break,
        }
    }
    chain
}

fn collect_subtree(all: &[Item], root_id: &str) -> Vec<String> {
    let mut out = vec![root_id.to_string()];
    let mut i = 0;
    while i < out.len() {
        let pid = out[i].clone();
        for child in all
            .iter()
            .filter(|c| is_live(c) && c.parent_id.as_deref() == Some(pid.as_str()))
        {
            if !out.contains(&child.id) {
                out.push(child.id.clone());
            }
        }
        i += 1;
    }
    out
}

fn is_descendant(all: &[Item], start_id: &str, ancestor_id: &str) -> bool {
    let mut cur = start_id.to_string();
    let mut guard = HashSet::new();
    while let Some(node) = all.iter().find(|x| x.id == cur) {
        match &node.parent_id {
            Some(pid) => {
                if !guard.insert(node.id.clone()) {
                    return false;
                }
                if pid == ancestor_id {
                    return true;
                }
                cur = pid.clone();
            }
            None => return false,
        }
    }
    false
}

fn in_subtree_of(all: &[Item], item: &Item, root_id: &str) -> bool {
    if item.parent_id.as_deref() == Some(root_id) {
        return true;
    }
    if is_descendant(all, &item.id, root_id) {
        return true;
    }
    item.snap.iter().any(|n| n.id == root_id)
}

/// Bumps updated_at on every live ancestor; returns the touched indices.
fn touch_ancestors(all: &mut [Item], start_id: &str, ts: i64) -> Vec<usize> {
    let mut touched = Vec::new();
    let mut cur_id = start_id.to_string();
    let mut guard = HashSet::new();
    loop {
        let parent_id = match all.iter().find(|x| x.id == cur_id) {
            Some(node) => match &node.parent_id {
                Some(pid) => pid.clone(),
                None => break,
            },
            None => break,
        };
        if !guard.insert(cur_id.clone()) {
            break;
        }
        match all.iter().position(|x| x.id == parent_id) {
            Some(idx) => {
                all[idx].updated_at = ts;
                touched.push(idx);
                cur_id = parent_id;
            }
            None => break,
        }
    }
    touched
}

/* ---------------- bootstrap ---------------- */

pub fn init(repo: &Repo) -> Result<Vec<Item>, AppError> {
    let all = repo.all()?;
    if all.is_empty() {
        let mut dir = make_record(ItemType::Directory, "Default", None);
        dir.is_default = true;
        repo.upsert(&dir)?;
        return Ok(vec![dir]);
    }
    Ok(all)
}

/* ---------------- creation ---------------- */

pub fn create_directory(repo: &Repo) -> Result<Item, AppError> {
    let mut all = repo.all()?;
    let name = unique_top_dir_name(&all, "New Folder", None, NameStyle::Count);
    let dir = make_record(ItemType::Directory, &name, None);
    all.push(dir.clone());
    repo.upsert(&dir)?;
    Ok(dir)
}

pub fn create_subdirectory(repo: &Repo, parent_id: &str) -> Result<Item, AppError> {
    let mut all = repo.all()?;
    let parent = all.iter().find(|x| x.id == parent_id);
    match parent {
        Some(p) if is_live(p) && p.typ == ItemType::Directory => {}
        _ => return Err(AppError::new("Subdirectories can only be created inside a directory.")),
    }

    let name = unique_sibling_name(
        &all,
        ItemType::Subdirectory,
        Some(parent_id),
        "New Folder",
        None,
        NameStyle::Count,
    );
    let sub = make_record(ItemType::Subdirectory, &name, Some(parent_id.to_string()));
    all.push(sub.clone());

    let ts = now_ms();
    if let Some(idx) = all.iter().position(|x| x.id == parent_id) {
        all[idx].updated_at = ts;
        repo.upsert_many(&[&sub, &all[idx]])?;
    } else {
        repo.upsert(&sub)?;
    }
    Ok(sub)
}

pub fn create_note(repo: &Repo, parent_id: Option<&str>) -> Result<Item, AppError> {
    let mut all = repo.all()?;

    let parent_idx = parent_id
        .and_then(|pid| all.iter().position(|x| x.id == pid && is_live(x)))
        .or_else(|| {
            all.iter()
                .position(|x| is_live(x) && x.is_default && x.typ == ItemType::Directory)
        })
        .or_else(|| {
            all.iter()
                .position(|x| is_live(x) && x.typ == ItemType::Directory)
        });

    let parent_idx = parent_idx.ok_or_else(|| AppError::new("No folder available for the note."))?;
    let parent_id = all[parent_idx].id.clone();

    let title = unique_note_name(&all, "Untitled", None, NameStyle::Count);
    let note = make_record(ItemType::Note, &title, Some(parent_id.clone()));
    all.push(note.clone());

    let ts = now_ms();
    all[parent_idx].updated_at = ts;
    repo.upsert_many(&[&note, &all[parent_idx]])?;
    Ok(note)
}

/* ---------------- rename & autosave ---------------- */

pub fn rename_item(repo: &Repo, id: &str, name: &str) -> Result<Item, AppError> {
    let clean = name.trim();
    if clean.is_empty() {
        return Err(AppError::new("Name cannot be empty."));
    }

    let mut all = repo.all()?;
    let idx = all
        .iter()
        .position(|x| x.id == id)
        .filter(|&i| is_live(&all[i]))
        .ok_or_else(|| AppError::new("Item not found."))?;

    let typ = all[idx].typ;
    let parent = all[idx].parent_id.clone();
    let duplicate = all.iter().any(|x| {
        is_live(x)
            && x.id != id
            && match typ {
                ItemType::Note => x.typ == ItemType::Note && x.name == clean,
                _ => x.typ == typ && x.parent_id == parent && x.name == clean,
            }
    });
    if duplicate {
        return Err(AppError::new(match typ {
            ItemType::Note => "A note with this title already exists.",
            _ => "An item with this name already exists here.",
        }));
    }

    all[idx].name = clean.to_string();
    all[idx].updated_at = now_ms();
    repo.upsert(&all[idx])?;
    Ok(all[idx].clone())
}

/// Autosave entry point. A conflicting/empty title is silently ignored while
/// the body is still saved — the UI only commits the title on blur.
pub fn save_note(
    repo: &Repo,
    id: &str,
    title: Option<&str>,
    content: Option<&str>,
) -> Result<(), AppError> {
    let mut all = repo.all()?;
    let idx = match all
        .iter()
        .position(|x| x.id == id && is_live(x) && x.typ == ItemType::Note)
    {
        Some(i) => i,
        None => return Ok(()),
    };

    let mut changed = false;
    if let Some(raw) = title {
        let clean = raw.trim();
        if !clean.is_empty() {
            let dup = all.iter().any(|x| {
                is_live(x) && x.typ == ItemType::Note && x.id != id && x.name == clean
            });
            if !dup && all[idx].name != clean {
                all[idx].name = clean.to_string();
                changed = true;
            }
        }
    }
    if let Some(body) = content {
        if all[idx].content.as_deref() != Some(body) {
            all[idx].content = Some(body.to_string());
            changed = true;
        }
    }
    if !changed {
        return Ok(());
    }

    let ts = now_ms();
    all[idx].updated_at = ts;
    let touched = touch_ancestors(&mut all, id, ts);
    let mut to_save: Vec<&Item> = vec![&all[idx]];
    for i in touched {
        to_save.push(&all[i]);
    }
    repo.upsert_many(&to_save)?;
    Ok(())
}

/* ---------------- soft delete ---------------- */

pub fn soft_delete(repo: &Repo, id: &str) -> Result<(), AppError> {
    let mut all = repo.all()?;
    if !all.iter().any(|x| x.id == id && is_live(x)) {
        return Ok(());
    }

    if all
        .iter()
        .any(|x| x.id == id && x.typ == ItemType::Directory)
    {
        let live_dirs = all
            .iter()
            .filter(|x| is_live(x) && x.typ == ItemType::Directory)
            .count();
        if live_dirs <= 1 {
            return Err(AppError::new("At least one directory must remain."));
        }
    }

    let ts = now_ms();
    let subtree_ids = collect_subtree(&all, id);
    for sid in &subtree_ids {
        let idx = all.iter().position(|x| &x.id == sid).unwrap();
        let snap = snap_of(&all, &all[idx].clone());
        all[idx].snap = snap;
        all[idx].deleted_at = Some(ts);
        all[idx].updated_at = ts;
    }

    // Reassign the default before the old one lands in trash.
    let had_default = subtree_ids
        .iter()
        .any(|sid| all.iter().any(|x| &x.id == sid && x.is_default));
    let mut fallback_idx = None;
    if had_default {
        if let Some(idx) = all
            .iter()
            .position(|x| is_live(x) && x.typ == ItemType::Directory)
        {
            all[idx].is_default = true;
            fallback_idx = Some(idx);
        }
    }

    let mut to_save: Vec<&Item> = subtree_ids
        .iter()
        .filter_map(|sid| all.iter().find(|x| &x.id == sid))
        .collect();
    if let Some(idx) = fallback_idx {
        if !to_save.iter().any(|x| x.id == all[idx].id) {
            to_save.push(&all[idx]);
        }
    }
    repo.upsert_many(&to_save)?;
    Ok(())
}

/* ---------------- restore ---------------- */

/// Creates a placeholder ancestor from a deletion snapshot and returns the
/// id that should be treated as the effective parent.
fn create_placeholder(
    all: &mut Vec<Item>,
    dirty: &mut HashSet<String>,
    node: &SnapNode,
    parent: Option<String>,
) -> String {
    match node.typ {
        ItemType::Directory => {
            if let Some(existing) = all
                .iter()
                .find(|x| is_live(x) && x.typ == ItemType::Directory && x.name == node.name)
            {
                return existing.id.clone();
            }
            let dir = make_record(ItemType::Directory, &node.name, None);
            let id = dir.id.clone();
            all.push(dir);
            dirty.insert(id.clone());
            id
        }
        ItemType::Subdirectory => {
            let parent_id = match parent {
                Some(pid) => pid,
                None => create_placeholder(
                    all,
                    dirty,
                    &SnapNode {
                        id: String::new(),
                        typ: ItemType::Directory,
                        name: "Recovered".to_string(),
                    },
                    None,
                ),
            };
            if let Some(existing) = all.iter().find(|x| {
                is_live(x)
                    && x.typ == ItemType::Subdirectory
                    && x.parent_id.as_deref() == Some(parent_id.as_str())
                    && x.name == node.name
            }) {
                return existing.id.clone();
            }
            let name = unique_sibling_name(
                all,
                ItemType::Subdirectory,
                Some(&parent_id),
                &node.name,
                None,
                NameStyle::Paren,
            );
            let sub = make_record(ItemType::Subdirectory, &name, Some(parent_id));
            let id = sub.id.clone();
            all.push(sub);
            dirty.insert(id.clone());
            id
        }
        ItemType::Note => {
            // Snapshots only contain folders, but stay total.
            let name = unique_note_name(all, &node.name, None, NameStyle::Paren);
            let note = make_record(ItemType::Note, &name, parent);
            let id = note.id.clone();
            all.push(note);
            dirty.insert(id.clone());
            id
        }
    }
}

fn merge_directory(
    all: &mut Vec<Item>,
    dirty: &mut HashSet<String>,
    removed: &mut HashSet<String>,
    deleted_id: &str,
    live_id: &str,
) -> Result<(), AppError> {
    let tied_ids: HashSet<String> = all
        .iter()
        .filter(|x| {
            x.deleted_at.is_some()
                && (x.id == deleted_id || x.snap.iter().any(|n| n.id == deleted_id))
        })
        .map(|x| x.id.clone())
        .collect();

    let live_name = all
        .iter()
        .find(|x| x.id == live_id)
        .map(|x| x.name.clone())
        .unwrap_or_default();

    // Rewrite snapshot references to point at the surviving directory.
    for x in all.iter_mut() {
        if x.id == deleted_id {
            continue;
        }
        for n in x.snap.iter_mut() {
            if n.id == deleted_id {
                n.id = live_id.to_string();
                n.typ = ItemType::Directory;
                n.name = live_name.clone();
            }
        }
    }

    let tops: Vec<String> = all
        .iter()
        .filter(|x| {
            tied_ids.contains(&x.id)
                && x.id != deleted_id
                && x.parent_id.as_deref() == Some(deleted_id)
        })
        .map(|x| x.id.clone())
        .collect();

    all.retain(|x| x.id != deleted_id);
    removed.insert(deleted_id.to_string());

    for top_id in tops {
        if let Some(it) = all.iter_mut().find(|x| x.id == top_id) {
            it.parent_id = Some(live_id.to_string());
        }
        restore_node(all, dirty, removed, &top_id)?;
    }
    Ok(())
}

fn restore_node(
    all: &mut Vec<Item>,
    dirty: &mut HashSet<String>,
    removed: &mut HashSet<String>,
    id: &str,
) -> Result<(), AppError> {
    if all
        .iter()
        .find(|x| x.id == id)
        .map(|x| x.deleted_at.is_none())
        .unwrap_or(true)
    {
        return Ok(());
    }

    // 1. Make sure every ancestor exists and is live.
    let snap = all
        .iter()
        .find(|x| x.id == id)
        .map(|x| x.snap.clone())
        .unwrap_or_default();
    let mut parent_id: Option<String> = None;
    for node in &snap {
        let effective = if !all.iter().any(|x| x.id == node.id) {
            create_placeholder(all, dirty, node, parent_id.clone())
        } else {
            if all
                .iter()
                .any(|x| x.id == node.id && x.deleted_at.is_some())
            {
                restore_node(all, dirty, removed, &node.id)?;
            }
            node.id.clone()
        };
        parent_id = Some(effective);
    }
    // An ancestor cascade may already have brought this item back.
    if all
        .iter()
        .find(|x| x.id == id)
        .map(|x| x.deleted_at.is_none())
        .unwrap_or(true)
    {
        return Ok(());
    }

    // 2. Resolve identity / naming.
    let typ = all.iter().find(|x| x.id == id).unwrap().typ;
    match typ {
        ItemType::Directory => {
            let name = all.iter().find(|x| x.id == id).unwrap().name.clone();
            let dup = all
                .iter()
                .find(|x| {
                    is_live(x)
                        && x.typ == ItemType::Directory
                        && x.id != id
                        && x.name == name
                })
                .map(|x| x.id.clone());
            if let Some(dup_id) = dup {
                merge_directory(all, dirty, removed, id, &dup_id)?;
                return Ok(());
            }
            if let Some(it) = all.iter_mut().find(|x| x.id == id) {
                it.parent_id = None;
            }
        }
        ItemType::Note => {
            let new_name = {
                let it = all.iter().find(|x| x.id == id).unwrap();
                unique_note_name(all, &it.name, Some(id), NameStyle::Paren)
            };
            let it = all.iter_mut().find(|x| x.id == id).unwrap();
            it.name = new_name;
            it.parent_id = parent_id.clone();
        }
        ItemType::Subdirectory => {
            let new_name = {
                let it = all.iter().find(|x| x.id == id).unwrap();
                unique_sibling_name(
                    all,
                    ItemType::Subdirectory,
                    parent_id.as_deref(),
                    &it.name,
                    Some(id),
                    NameStyle::Paren,
                )
            };
            let it = all.iter_mut().find(|x| x.id == id).unwrap();
            it.name = new_name;
            it.parent_id = parent_id.clone();
        }
    }

    let ts = now_ms();
    if let Some(it) = all.iter_mut().find(|x| x.id == id) {
        it.deleted_at = None;
        it.updated_at = ts;
    }
    dirty.insert(id.to_string());

    // 3. Bring back every related item still in trash.
    let followers: Vec<String> = all
        .iter()
        .filter(|x| x.deleted_at.is_some() && x.id != id && in_subtree_of(all, x, id))
        .map(|x| x.id.clone())
        .collect();
    for follower_id in followers {
        restore_node(all, dirty, removed, &follower_id)?;
    }
    Ok(())
}

pub fn restore(repo: &Repo, id: &str) -> Result<(), AppError> {
    let mut all = repo.all()?;
    if !all.iter().any(|x| x.id == id && x.deleted_at.is_some()) {
        return Ok(());
    }

    let mut dirty = HashSet::new();
    let mut removed = HashSet::new();
    restore_node(&mut all, &mut dirty, &mut removed, id)?;

    if !dirty.is_empty() {
        let to_save: Vec<&Item> = dirty
            .iter()
            .filter_map(|d| all.iter().find(|x| &x.id == d))
            .collect();
        repo.upsert_many(&to_save)?;
    }
    for rid in &removed {
        repo.delete(rid)?;
    }
    Ok(())
}

/* ---------------- permanent delete ---------------- */

/// Permanently deletes a trashed item plus every trashed descendant.
/// Descendants are reached through the live parent chain or deletion snapshots.
pub fn purge(repo: &Repo, id: &str) -> Result<(), AppError> {
    let all = repo.all()?;
    if !all
        .iter()
        .any(|x| x.id == id && x.deleted_at.is_some())
    {
        return Ok(());
    }

    let mut doomed: HashSet<String> = HashSet::from([id.to_string()]);
    let mut grew = true;
    while grew {
        grew = false;
        for x in &all {
            if x.deleted_at.is_none() || doomed.contains(&x.id) {
                continue;
            }
            let parent_doomed = x
                .parent_id
                .as_ref()
                .is_some_and(|p| doomed.contains(p));
            let snap_doomed = x.snap.iter().any(|n| doomed.contains(&n.id));
            if parent_doomed || snap_doomed {
                doomed.insert(x.id.clone());
                grew = true;
            }
        }
    }

    for d in &doomed {
        repo.delete(d)?;
    }
    Ok(())
}

/* ---------------- move ---------------- */

pub fn move_item(repo: &Repo, id: &str, target_id: Option<&str>) -> Result<(), AppError> {
    let mut all = repo.all()?;
    let idx = all
        .iter()
        .position(|x| x.id == id && is_live(x))
        .ok_or_else(|| AppError::new("Item not found."))?;
    let typ = all[idx].typ;

    match typ {
        ItemType::Note => {
            let target = match target_id {
                Some(tid) => all.iter().find(|x| {
                    x.id == tid
                        && is_live(x)
                        && matches!(x.typ, ItemType::Directory | ItemType::Subdirectory)
                }),
                None => return Err(AppError::new("Notes must live inside a folder.")),
            };
            let target = target.ok_or_else(|| AppError::new("Invalid destination."))?;
            if all[idx].parent_id.as_deref() == Some(target.id.as_str()) {
                return Ok(());
            }
            let new_name = unique_note_name(&all, &all[idx].name, Some(id), NameStyle::Paren);
            let target_id = target.id.clone();
            let it = &mut all[idx];
            it.name = new_name;
            it.parent_id = Some(target_id);
        }
        ItemType::Subdirectory => match target_id {
            None => {
                let new_name = unique_top_dir_name(&all, &all[idx].name, Some(id), NameStyle::Paren);
                let it = &mut all[idx];
                it.typ = ItemType::Directory;
                it.parent_id = None;
                it.name = new_name;
            }
            Some(tid) => {
                let target = all
                    .iter()
                    .find(|x| x.id == tid && is_live(x) && x.typ == ItemType::Directory)
                    .ok_or_else(|| {
                        AppError::new("Subdirectories can only move under a directory.")
                    })?;
                if Some(target.id.as_str()) == all[idx].parent_id.as_deref() {
                    return Ok(());
                }
                let new_name = unique_sibling_name(
                    &all,
                    ItemType::Subdirectory,
                    Some(&target.id),
                    &all[idx].name,
                    Some(id),
                    NameStyle::Paren,
                );
                let target_id = target.id.clone();
                let it = &mut all[idx];
                it.parent_id = Some(target_id);
                it.name = new_name;
            }
        },
        ItemType::Directory => {
            let tid = target_id.ok_or_else(|| AppError::new("Invalid destination."))?;
            if tid == id {
                return Err(AppError::new("Cannot move a folder into itself."));
            }
            if is_descendant(&all, tid, id) {
                return Err(AppError::new(
                    "Cannot move a folder into its own subfolder.",
                ));
            }
            let target = all
                .iter()
                .find(|x| x.id == tid && is_live(x) && x.typ == ItemType::Directory)
                .ok_or_else(|| AppError::new("Invalid destination."))?;
            let has_subs = all.iter().any(|x| {
                is_live(x) && x.typ == ItemType::Subdirectory && x.parent_id.as_deref() == Some(id)
            });
            if has_subs {
                return Err(AppError::new(
                    "This directory contains subdirectories and cannot be demoted.",
                ));
            }
            let new_name = unique_sibling_name(
                &all,
                ItemType::Subdirectory,
                Some(&target.id),
                &all[idx].name,
                Some(id),
                NameStyle::Paren,
            );
            let target_id = target.id.clone();
            let it = &mut all[idx];
            it.typ = ItemType::Subdirectory;
            it.parent_id = Some(target_id);
            it.name = new_name;
        }
    }

    let ts = now_ms();
    all[idx].updated_at = ts;
    let touched = touch_ancestors(&mut all, id, ts);
    let mut to_save: Vec<&Item> = vec![&all[idx]];
    for i in touched {
        to_save.push(&all[i]);
    }
    repo.upsert_many(&to_save)?;
    Ok(())
}

/* ---------------- tests (ported from demo/test/model.test.mjs) ---------------- */

#[cfg(test)]
mod tests {
    use super::*;

    fn reset() -> Repo {
        let repo = Repo::open_in_memory().expect("memory db");
        init(&repo).expect("seed");
        repo
    }

    fn all(repo: &Repo) -> Vec<Item> {
        repo.all().unwrap()
    }
    fn live(repo: &Repo) -> Vec<Item> {
        all(repo).into_iter().filter(is_live).collect()
    }
    fn trashed(repo: &Repo) -> Vec<Item> {
        all(repo)
            .into_iter()
            .filter(|x| x.deleted_at.is_some())
            .collect()
    }
    fn find<'a>(items: &'a [Item], pred: impl Fn(&Item) -> bool) -> Option<&'a Item> {
        items.iter().find(|x| pred(x))
    }
    fn find_mut_fabricated(repo: &Repo, id: &str, mutate: impl FnOnce(&mut Item)) -> Item {
        let mut item = all(repo).into_iter().find(|x| x.id == id).unwrap();
        mutate(&mut item);
        repo.upsert(&item).unwrap();
        item
    }

    #[test]
    fn bootstrap_and_creation() {
        let repo = reset();
        let seeded = all(&repo);
        assert_eq!(seeded.len(), 1);
        assert_eq!(seeded[0].name, "Default");
        assert!(seeded[0].is_default);

        let d2 = create_directory(&repo).unwrap();
        assert_eq!(d2.name, "New Folder");
        let d3 = create_directory(&repo).unwrap();
        assert_eq!(d3.name, "New Folder 2");

        let sub = create_subdirectory(&repo, &d2.id).unwrap();
        assert_eq!(sub.parent_id.as_deref(), Some(d2.id.as_str()));
        assert_eq!(sub.typ, ItemType::Subdirectory);

        let n1 = create_note(&repo, Some(&d2.id)).unwrap();
        assert_eq!(n1.name, "Untitled");
        let n2 = create_note(&repo, Some(&sub.id)).unwrap();
        assert_eq!(n2.name, "Untitled 2");
        let n3 = create_note(&repo, Some(&d3.id)).unwrap();
        assert_eq!(n3.name, "Untitled 3");
    }

    #[test]
    fn rename_rules() {
        let repo = reset();
        let d2 = create_directory(&repo).unwrap();
        let d3 = create_directory(&repo).unwrap();
        let n1 = create_note(&repo, Some(&d2.id)).unwrap();
        let n2 = create_note(&repo, Some(&d2.id)).unwrap();

        assert!(rename_item(&repo, &n1.id, &n2.name).is_err());
        assert!(rename_item(&repo, &d3.id, "   ").is_err());

        rename_item(&repo, &n1.id, "Meeting Notes").unwrap();
        let items = all(&repo);
        assert_eq!(find(&items, |x| x.id == n1.id).unwrap().name, "Meeting Notes");
    }

    #[test]
    fn soft_delete_and_default_reassignment() {
        let repo = reset();
        let d2 = create_directory(&repo).unwrap();
        let d3 = create_directory(&repo).unwrap();
        let _ = (d2.id.clone(), d3.id.clone());

        let def_id = find(&all(&repo), |x| x.is_default).unwrap().id.clone();
        soft_delete(&repo, &def_id).unwrap();
        assert!(find(&all(&repo), |x| x.id == def_id)
            .unwrap()
            .deleted_at
            .is_some());
        let live_items = live(&repo);
        let new_def = find(&live_items, |x| x.is_default);
        assert!(new_def.is_some());
        assert_ne!(new_def.unwrap().id, def_id);

        // Delete every remaining directory but one, then removing the last must fail.
        let mut other_dirs: Vec<String> = live(&repo)
            .iter()
            .filter(|x| x.typ == ItemType::Directory)
            .skip(1)
            .map(|x| x.id.clone())
            .collect();
        let keep = live(&repo)
            .iter()
            .find(|x| x.typ == ItemType::Directory)
            .unwrap()
            .id
            .clone();
        other_dirs.retain(|id| id != &keep);
        for id in other_dirs {
            soft_delete(&repo, &id).unwrap();
        }
        let only_dir = live(&repo)
            .iter()
            .find(|x| x.typ == ItemType::Directory)
            .unwrap()
            .id
            .clone();
        assert!(soft_delete(&repo, &only_dir).is_err());
    }

    #[test]
    fn move_rules() {
        let repo = reset();
        let work = create_directory(&repo).unwrap();
        rename_item(&repo, &work.id, "Work").unwrap();
        let home_id = find(&live(&repo), |x| x.is_default).unwrap().id.clone();
        let sub_a = create_subdirectory(&repo, &work.id).unwrap();
        let note_a = create_note(&repo, Some(&home_id)).unwrap();

        move_item(&repo, &note_a.id, Some(&sub_a.id)).unwrap();
        assert_eq!(
            find(&all(&repo), |x| x.id == note_a.id).unwrap().parent_id,
            Some(sub_a.id.clone())
        );

        move_item(&repo, &sub_a.id, Some(&home_id)).unwrap();
        assert_eq!(
            find(&all(&repo), |x| x.id == sub_a.id).unwrap().parent_id,
            Some(home_id.clone())
        );

        // Promotion with a name clash forces a (1) suffix.
        let clash = create_directory(&repo).unwrap();
        let sub_name = find(&all(&repo), |x| x.id == sub_a.id)
            .unwrap()
            .name
            .clone();
        rename_item(&repo, &clash.id, &sub_name).unwrap();
        move_item(&repo, &sub_a.id, None).unwrap();
        let items = all(&repo);
        let promoted = find(&items, |x| x.id == sub_a.id).unwrap();
        assert_eq!(promoted.typ, ItemType::Directory);
        assert_eq!(promoted.name, format!("{sub_name} (1)"));
    }

    #[test]
    fn demotion_rules() {
        let repo = reset();
        let big = create_directory(&repo).unwrap();
        let child_sub = create_subdirectory(&repo, &big.id).unwrap();
        let target_id = find(&live(&repo), |x| x.is_default).unwrap().id.clone();

        assert!(move_item(&repo, &big.id, Some(&target_id)).is_err());
        assert_eq!(
            find(&all(&repo), |x| x.id == big.id).unwrap().typ,
            ItemType::Directory
        );

        soft_delete(&repo, &child_sub.id).unwrap();
        move_item(&repo, &big.id, Some(&target_id)).unwrap();
        let items = all(&repo);
        let demoted = find(&items, |x| x.id == big.id).unwrap();
        assert_eq!(demoted.typ, ItemType::Subdirectory);
        assert_eq!(demoted.parent_id, Some(target_id.clone()));

        assert!(move_item(&repo, &target_id, Some(&big.id)).is_err());
    }

    #[test]
    fn restore_placeholder_and_merge() {
        let repo = reset();
        let proj = create_directory(&repo).unwrap();
        rename_item(&repo, &proj.id, "Projects").unwrap();
        let proj_sub = create_subdirectory(&repo, &proj.id).unwrap();
        let pn1 = create_note(&repo, Some(&proj_sub.id)).unwrap();
        rename_item(&repo, &pn1.id, "Spec").unwrap();
        let pn2 = create_note(&repo, Some(&proj.id)).unwrap();
        rename_item(&repo, &pn2.id, "Roadmap").unwrap();

        // Delete then purge the whole tree.
        soft_delete(&repo, &proj.id).unwrap();
        for id in [&proj.id, &proj_sub.id, &pn1.id, &pn2.id] {
            repo.delete(id).unwrap();
        }
        assert!(find(&all(&repo), |x| x.id == pn1.id).is_none());

        // A deleted note whose snapshot points at the purged tree.
        let default_id = find(&live(&repo), |x| x.is_default).unwrap().id.clone();
        let orphan = create_note(&repo, Some(&default_id)).unwrap();
        let sub_name = proj_sub.name.clone();
        find_mut_fabricated(&repo, &orphan.id, |o| {
            o.snap = vec![
                SnapNode {
                    id: proj.id.clone(),
                    typ: ItemType::Directory,
                    name: "Projects".to_string(),
                },
                SnapNode {
                    id: proj_sub.id.clone(),
                    typ: ItemType::Subdirectory,
                    name: sub_name.clone(),
                },
            ];
            o.deleted_at = Some(now_ms());
        });

        restore(&repo, &orphan.id).unwrap();
        let items = all(&repo);
        let restored_note = find(&items, |x| x.id == orphan.id).unwrap();
        assert!(restored_note.deleted_at.is_none());
        let placeholder_dir = find(&items, |x| {
            x.typ == ItemType::Directory && x.name == "Projects" && is_live(x)
        })
        .unwrap();
        let placeholder_sub = find(&items, |x| {
            x.typ == ItemType::Subdirectory && x.name == sub_name && is_live(x)
        })
        .unwrap();
        assert_eq!(placeholder_sub.parent_id, Some(placeholder_dir.id.clone()));
        assert_eq!(restored_note.parent_id, Some(placeholder_sub.id.clone()));

        // Merge into an existing live Projects directory with a title clash.
        let live_spec = create_note(&repo, Some(&placeholder_dir.id)).unwrap();
        rename_item(&repo, &live_spec.id, "Spec").unwrap();
        let default_id = find(&live(&repo), |x| x.is_default).unwrap().id.clone();
        let deleted_spec = create_note(&repo, Some(&default_id)).unwrap();
        rename_item(&repo, &deleted_spec.id, "Spec Old").unwrap();
        find_mut_fabricated(&repo, &deleted_spec.id, |d| {
            d.name = "Spec".to_string();
            d.snap = vec![SnapNode {
                id: "ghost-dir".to_string(),
                typ: ItemType::Directory,
                name: "Projects".to_string(),
            }];
            d.deleted_at = Some(now_ms());
        });

        restore(&repo, &deleted_spec.id).unwrap();
        let items = all(&repo);
        let merged = find(&items, |x| x.id == deleted_spec.id).unwrap();
        assert!(merged.deleted_at.is_none());
        assert_eq!(merged.parent_id, Some(placeholder_dir.id.clone()));
        assert_eq!(merged.name, "Spec (1)");
    }

    #[test]
    fn ancestor_cascade_restore() {
        let repo = reset();
        let cas = create_directory(&repo).unwrap();
        rename_item(&repo, &cas.id, "Cascade").unwrap();
        let cas_sub = create_subdirectory(&repo, &cas.id).unwrap();
        let cas_note = create_note(&repo, Some(&cas_sub.id)).unwrap();
        soft_delete(&repo, &cas.id).unwrap();
        assert!(trashed(&repo).len() >= 3);

        restore(&repo, &cas_note.id).unwrap();
        let items = all(&repo);
        assert!(find(&items, |x| x.id == cas.id).unwrap().deleted_at.is_none());
        assert!(find(&items, |x| x.id == cas_sub.id)
            .unwrap()
            .deleted_at
            .is_none());
        assert!(find(&items, |x| x.id == cas_note.id)
            .unwrap()
            .deleted_at
            .is_none());
        let live_items = live(&repo);
        assert_eq!(
            find(&live_items, |x| x.id == cas_note.id).unwrap().parent_id,
            Some(cas_sub.id.clone())
        );
    }

    #[test]
    fn purge_cascades_trashed_descendants() {
        let repo = reset();
        let dir = create_directory(&repo).unwrap();
        let sub = create_subdirectory(&repo, &dir.id).unwrap();
        let note = create_note(&repo, Some(&sub.id)).unwrap();
        soft_delete(&repo, &dir.id).unwrap();

        purge(&repo, &dir.id).unwrap();
        let remaining: Vec<String> = all(&repo).iter().map(|x| x.id.clone()).collect();
        assert!(!remaining.contains(&dir.id));
        assert!(!remaining.contains(&sub.id));
        assert!(!remaining.contains(&note.id));

        // Purging a live (non-trashed) item is a no-op.
        let repo2 = reset();
        let keep = find(&live(&repo2), |x| x.is_default).unwrap().id.clone();
        purge(&repo2, &keep).unwrap();
        assert!(find(&all(&repo2), |x| x.id == keep).is_some());
    }

    #[test]
    fn autosave_title_rules() {
        let repo = reset();
        let parent = find(&live(&repo), |x| x.is_default).unwrap().id.clone();
        let ta = create_note(&repo, Some(&parent)).unwrap();
        let tb = create_note(&repo, Some(&parent)).unwrap();
        rename_item(&repo, &ta.id, "Shared Title").unwrap();

        // Conflicting title via autosave must not throw and must keep the stored title.
        save_note(&repo, &tb.id, Some("Shared Title"), Some("body v1")).unwrap();
        let items = all(&repo);
        let tb_after = find(&items, |x| x.id == tb.id).unwrap();
        assert_ne!(tb_after.name, "Shared Title");
        assert_eq!(tb_after.content.as_deref(), Some("body v1"));

        // Content-only save leaves the title untouched.
        let title_before = tb_after.name.clone();
        save_note(&repo, &tb.id, None, Some("body v2")).unwrap();
        let items = all(&repo);
        let tb_later = find(&items, |x| x.id == tb.id).unwrap();
        assert_eq!(tb_later.name, title_before);
        assert_eq!(tb_later.content.as_deref(), Some("body v2"));

        // Once editing ends, a unique title commits normally.
        save_note(&repo, &tb.id, Some("A Proper Name"), None).unwrap();
        assert_eq!(
            find(&all(&repo), |x| x.id == tb.id).unwrap().name,
            "A Proper Name"
        );
    }
}
