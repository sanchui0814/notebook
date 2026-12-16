use rusqlite::{params, Connection, Row};
use std::path::Path;

use crate::models::{Item, ItemType, SnapNode};
use crate::AppError;

/// Thin SQLite wrapper. The whole app uses two tables:
/// `items` stores directories, subdirectories, and notes; `settings` stores
/// key/value app state such as the password hash.
pub struct Repo {
    conn: Connection,
}

impl Repo {
    pub fn open(path: &Path) -> Result<Self, AppError> {
        let conn = Connection::open(path)?;
        let repo = Self { conn };
        repo.init_schema()?;
        Ok(repo)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, AppError> {
        let conn = Connection::open_in_memory()?;
        let repo = Self { conn };
        repo.init_schema()?;
        Ok(repo)
    }

    fn init_schema(&self) -> Result<(), AppError> {
        self.conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS items (
                id         TEXT PRIMARY KEY,
                type       TEXT NOT NULL,
                name       TEXT NOT NULL,
                parent_id  TEXT,
                is_default INTEGER NOT NULL DEFAULT 0,
                deleted_at INTEGER,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                content    TEXT,
                snap       TEXT NOT NULL DEFAULT '[]'
            );
            CREATE INDEX IF NOT EXISTS idx_items_type ON items(type);
            CREATE INDEX IF NOT EXISTS idx_items_parent ON items(parent_id);
            CREATE INDEX IF NOT EXISTS idx_items_deleted ON items(deleted_at);
            CREATE INDEX IF NOT EXISTS idx_items_updated ON items(updated_at);

            CREATE TABLE IF NOT EXISTS settings (
                key   TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            "#,
        )?;
        Ok(())
    }

    pub fn all(&self) -> Result<Vec<Item>, AppError> {
        let mut stmt = self
            .conn
            .prepare("SELECT * FROM items ORDER BY created_at ASC, rowid ASC")?;
        let rows = stmt.query_map([], row_to_item)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn upsert(&self, item: &Item) -> Result<(), AppError> {
        self.upsert_many(&[item])
    }

    pub fn upsert_many(&self, items: &[&Item]) -> Result<(), AppError> {
        let tx = self.conn.unchecked_transaction()?;
        {
            let mut stmt = tx.prepare(
                r#"
                INSERT INTO items (id, type, name, parent_id, is_default, deleted_at,
                                   created_at, updated_at, content, snap)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                ON CONFLICT(id) DO UPDATE SET
                    type = excluded.type,
                    name = excluded.name,
                    parent_id = excluded.parent_id,
                    is_default = excluded.is_default,
                    deleted_at = excluded.deleted_at,
                    created_at = excluded.created_at,
                    updated_at = excluded.updated_at,
                    content = excluded.content,
                    snap = excluded.snap
                "#,
            )?;
            for it in items {
                let snap = serde_json::to_string(&it.snap)?;
                stmt.execute(params![
                    it.id,
                    it.typ.as_str(),
                    it.name,
                    it.parent_id,
                    it.is_default as i64,
                    it.deleted_at,
                    it.created_at,
                    it.updated_at,
                    it.content,
                    snap,
                ])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn delete(&self, id: &str) -> Result<(), AppError> {
        self.conn.execute("DELETE FROM items WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>, AppError> {
        let mut stmt = self.conn.prepare("SELECT value FROM settings WHERE key = ?1")?;
        let mut rows = stmt.query(params![key])?;
        match rows.next()? {
            Some(row) => Ok(Some(row.get(0)?)),
            None => Ok(None),
        }
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<(), AppError> {
        self.conn.execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }
}

fn row_to_item(row: &Row<'_>) -> rusqlite::Result<Item> {
    let typ_s: String = row.get("type")?;
    let snap_s: String = row.get("snap")?;
    let is_default: i64 = row.get("is_default")?;
    Ok(Item {
        id: row.get("id")?,
        typ: ItemType::parse(&typ_s),
        name: row.get("name")?,
        parent_id: row.get("parent_id")?,
        is_default: is_default != 0,
        deleted_at: row.get("deleted_at")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
        content: row.get("content")?,
        snap: serde_json::from_str::<Vec<SnapNode>>(&snap_s).unwrap_or_default(),
    })
}
