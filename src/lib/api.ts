// Thin wrappers over the Tauri commands exposed by src-tauri/src/commands.rs.
import { invoke } from '@tauri-apps/api/core';
import type { Item } from './types';

export const api = {
  getLockState: () => invoke<boolean>('get_lock_state'),
  unlock: (password: string) => invoke<boolean>('unlock', { password }),
  changePassword: (oldPassword: string, newPassword: string) =>
    invoke<void>('change_password', { oldPassword, newPassword }),

  listItems: () => invoke<Item[]>('list_items'),
  createDirectory: () => invoke<Item>('create_directory'),
  createSubdirectory: (parentId: string) =>
    invoke<Item>('create_subdirectory', { parentId }),
  createNote: (parentId?: string | null) =>
    invoke<Item>('create_note', { parentId: parentId ?? null }),
  renameItem: (id: string, name: string) =>
    invoke<Item>('rename_item', { id, name }),
  // Absent fields are sent as null so Rust maps them to Option::None.
  saveNote: (id: string, patch: { title?: string; content?: string }) =>
    invoke<void>('save_note', {
      id,
      title: patch.title ?? null,
      content: patch.content ?? null,
    }),
  softDelete: (id: string) => invoke<void>('soft_delete', { id }),
  restore: (id: string) => invoke<void>('restore', { id }),
  purge: (id: string) => invoke<void>('purge', { id }),
  moveItem: (id: string, targetId: string | null) =>
    invoke<void>('move_item', { id, targetId }),
};
