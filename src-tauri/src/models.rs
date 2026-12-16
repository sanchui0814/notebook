use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ItemType {
    Directory,
    Subdirectory,
    Note,
}

impl ItemType {
    pub fn as_str(self) -> &'static str {
        match self {
            ItemType::Directory => "directory",
            ItemType::Subdirectory => "subdirectory",
            ItemType::Note => "note",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s {
            "subdirectory" => ItemType::Subdirectory,
            "note" => ItemType::Note,
            _ => ItemType::Directory,
        }
    }
}

/// Ancestor snapshot captured when an item is soft-deleted.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapNode {
    pub id: String,
    #[serde(rename = "type")]
    pub typ: ItemType,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: String,
    #[serde(rename = "type")]
    pub typ: ItemType,
    pub name: String,
    pub parent_id: Option<String>,
    pub is_default: bool,
    pub deleted_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    pub snap: Vec<SnapNode>,
}
