import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api } from '../lib/api';
import type { Item, LayoutState } from '../lib/types';
import { DEFAULT_LAYOUT } from '../lib/types';
import { useOverlays, type MenuItemDef } from './overlays';
import { MovePicker } from '../components/dialogs/MovePicker';
import { ChangePasswordDialog } from '../components/dialogs/ChangePassword';

const LAYOUT_KEY = 'notebook-layout';

type View = 'main' | 'trash';

interface NotebookValue {
  items: Item[];
  view: View;
  folderId: string | null;
  noteId: string | null;
  editMode: boolean;
  expanded: Set<string>;
  layout: LayoutState;
  unlocked: boolean;

  live: (x?: Item | null) => boolean;
  byId: (id: string | null) => Item | undefined;
  sorted: (arr: Item[]) => Item[];
  trashCount: number;

  unlockWith: (password: string) => Promise<boolean>;
  refresh: () => Promise<void>;
  updateLayout: (patch: Partial<LayoutState>) => void;
  registerFlush: (fn: (() => Promise<void>) | null) => void;

  toggleExpanded: (id: string) => void;
  openFolder: (id: string) => Promise<void>;
  openNote: (id: string) => Promise<void>;
  openTrash: () => Promise<void>;
  openTrashNote: (id: string) => Promise<void>;
  openTrashFolder: (id: string) => Promise<void>;
  trashBack: () => Promise<void>;

  setEditMode: (on: boolean) => Promise<void>;
  newTopDirectory: () => Promise<void>;
  newSub: (parentId: string) => Promise<void>;
  newNote: (parentId?: string | null) => Promise<void>;
  rename: (item: Item, isFresh?: boolean) => Promise<void>;
  remove: (item: Item) => Promise<void>;
  restoreItem: (item: Item) => Promise<void>;
  purgeItem: (item: Item) => Promise<void>;
  openMovePicker: (item: Item) => void;
  openFolderMenu: (item: Item, x: number, y: number) => void;
  openNoteMenu: (item: Item, x: number, y: number) => void;
  openTrashMenu: (item: Item, x: number, y: number) => void;
  openChangePassword: () => void;
}

const NotebookContext = createContext<NotebookValue | null>(null);

export function useNotebook(): NotebookValue {
  const ctx = useContext(NotebookContext);
  if (!ctx) throw new Error('useNotebook must be used inside <NotebookProvider>');
  return ctx;
}

function loadLayout(): LayoutState {
  try {
    return { ...DEFAULT_LAYOUT, ...JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}') };
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

export function NotebookProvider({ children }: { children: ReactNode }) {
  const overlays = useOverlays();
  const [items, setItems] = useState<Item[]>([]);
  const [view, setView] = useState<View>('main');
  const [folderId, setFolderId] = useState<string | null>(null);
  const [noteId, setNoteId] = useState<string | null>(null);
  const [editMode, setEditModeState] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [layout, setLayout] = useState<LayoutState>(loadLayout);
  const [unlocked, setUnlocked] = useState(false);
  const flushRef = useRef<(() => Promise<void>) | null>(null);

  const live = useCallback((x?: Item | null) => !!x && x.deletedAt == null, []);
  const byId = useCallback((id: string | null) => items.find((x) => x.id === id), [items]);
  const sorted = useCallback(
    (arr: Item[]) => [...arr].sort((a, b) => b.updatedAt - a.updatedAt),
    [],
  );
  const trashCount = useMemo(() => items.filter((x) => x.deletedAt != null).length, [items]);

  const registerFlush = useCallback((fn: (() => Promise<void>) | null) => {
    flushRef.current = fn;
  }, []);
  const flush = useCallback(async () => {
    if (flushRef.current) await flushRef.current();
  }, []);

  const refresh = useCallback(async () => {
    setItems(await api.listItems());
  }, []);

  const updateLayout = useCallback((patch: Partial<LayoutState>) => {
    setLayout((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const unlockWith = useCallback(
    async (password: string) => {
      const ok = await api.unlock(password);
      if (!ok) return false;
      setUnlocked(true);
      const all = await api.listItems();
      setItems(all);
      const def = all.find((x) => x.deletedAt == null && x.isDefault) ?? all[0];
      if (def) {
        setFolderId(def.id);
        setExpanded(new Set([def.id]));
      }
      return true;
    },
    [],
  );

  const toggleExpanded = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const openFolder = useCallback(
    async (id: string) => {
      await flush();
      setView('main');
      setFolderId(id);
      setNoteId(null);
      setEditModeState(false);
      await refresh();
    },
    [flush, refresh],
  );

  const openNote = useCallback(
    async (id: string) => {
      await flush();
      const note = items.find((x) => x.id === id);
      setView('main');
      setEditModeState(false);
      setNoteId(id);
      if (note) setFolderId(note.parentId);
      await refresh();
    },
    [flush, items, refresh],
  );

  const openTrash = useCallback(
    async () => {
      await flush();
      setView('trash');
      setFolderId(null);
      setNoteId(null);
      setEditModeState(false);
      await refresh();
    },
    [flush, refresh],
  );

  const openTrashNote = useCallback(
    async (id: string) => {
      setEditModeState(false);
      setNoteId(id);
      await refresh();
    },
    [refresh],
  );

  const openTrashFolder = useCallback(
    async (id: string) => {
      setFolderId(id);
      setNoteId(null);
      await refresh();
    },
    [refresh],
  );

  const trashBack = useCallback(async () => {
    setFolderId(null);
    setNoteId(null);
    await refresh();
  }, [refresh]);

  const setEditMode = useCallback(
    async (on: boolean) => {
      if (on) {
        setEditModeState(true);
      } else {
        await flush();
        setEditModeState(false);
        await refresh();
      }
    },
    [flush, refresh],
  );

  const rename = useCallback(
    async (item: Item, isFresh = false) => {
      const name = await overlays.prompt({
        title: `Rename ${item.type}`,
        message: isFresh ? 'Name the new item.' : 'Enter a new name.',
        value: item.name,
        okText: 'Save',
      });
      if (name == null) return;
      try {
        await api.renameItem(item.id, name);
      } catch (e) {
        overlays.toast(String(e), 'error');
      }
      await refresh();
    },
    [overlays, refresh],
  );

  const newTopDirectory = useCallback(async () => {
    const dir = await api.createDirectory();
    setExpanded((prev) => new Set(prev).add(dir.id));
    await refresh();
    const fresh = (await api.listItems()).find((x) => x.id === dir.id);
    if (fresh) await rename(fresh, true);
  }, [refresh, rename]);

  const newSub = useCallback(
    async (parentId: string) => {
      const sub = await api.createSubdirectory(parentId);
      setExpanded((prev) => new Set(prev).add(parentId));
      await refresh();
      const fresh = (await api.listItems()).find((x) => x.id === sub.id);
      if (fresh) await rename(fresh, true);
    },
    [refresh, rename],
  );

  const newNote = useCallback(
    async (parentId?: string | null) => {
      const note = await api.createNote(parentId ?? null);
      const parent = items.find((x) => x.id === note.parentId);
      setView('main');
      if (parent) setFolderId(parent.id);
      setNoteId(note.id);
      setEditModeState(true);
      if (parent?.type === 'directory') {
        setExpanded((prev) => new Set(prev).add(parent.id));
      }
      await refresh();
    },
    [items, refresh],
  );

  const remove = useCallback(
    async (item: Item) => {
      const ok = await overlays.confirm({
        title: `Delete “${item.name}”?`,
        message:
          item.type === 'note'
            ? 'The note will be moved to Trash. You can restore it later.'
            : 'The folder and everything inside it will be moved to Trash. You can restore them later.',
      });
      if (!ok) return;
      try {
        await api.softDelete(item.id);
      } catch (e) {
        overlays.toast(String(e), 'error');
        return;
      }
      if (noteId === item.id) setNoteId(null);
      if (folderId === item.id) {
        const all = await api.listItems();
        const fallback =
          all.find((x) => x.deletedAt == null && x.isDefault && x.type === 'directory') ??
          all.find((x) => x.deletedAt == null && x.type === 'directory');
        setFolderId(fallback?.id ?? null);
      }
      overlays.toast(`Moved “${item.name}” to Trash`);
      await refresh();
    },
    [folderId, noteId, overlays, refresh],
  );

  const restoreItem = useCallback(
    async (item: Item) => {
      await api.restore(item.id);
      overlays.toast(`Restored “${item.name}”`);
      setView('main');
      setFolderId(null);
      setNoteId(null);
      await refresh();
    },
    [overlays, refresh],
  );

  const purgeItem = useCallback(
    async (item: Item) => {
      const ok = await overlays.confirm({
        title: `Permanently delete “${item.name}”?`,
        message:
          'This cannot be undone.' +
          (item.type !== 'note' ? ' Items inside it will also be deleted.' : ''),
        okText: 'Delete Permanently',
      });
      if (!ok) return;
      await api.purge(item.id);
      setNoteId((prev) => (prev === item.id ? null : prev));
      setFolderId((prev) => (prev === item.id ? null : prev));
      overlays.toast('Permanently deleted');
      await refresh();
    },
    [overlays, refresh],
  );

  const openMovePicker = useCallback(
    (item: Item) => {
      overlays.showModal(<MovePicker item={item} />);
    },
    [overlays],
  );

  const openChangePassword = useCallback(() => {
    overlays.showModal(<ChangePasswordDialog />);
  }, [overlays]);

  /* ---------------- context menus ---------------- */

  const folderMenu = useCallback(
    (item: Item, x: number, y: number) => {
      const menu: MenuItemDef[] = [];
      if (item.type === 'directory') {
        menu.push(
          { label: 'New Subdirectory', icon: 'folderPlus', action: () => newSub(item.id) },
          { label: 'New Note', icon: 'docPlus', action: () => newNote(item.id) },
          { separator: true },
        );
      } else {
        menu.push({ label: 'New Note', icon: 'docPlus', action: () => newNote(item.id) }, { separator: true });
      }
      menu.push(
        { label: 'Rename', icon: 'squarePencil', action: () => rename(item) },
        { label: 'Move to…', icon: 'arrowRight', action: () => openMovePicker(item) },
        { separator: true },
        { label: 'Delete', icon: 'trash', danger: true, action: () => remove(item) },
      );
      overlays.openMenu(x, y, menu);
    },
    [newNote, newSub, openMovePicker, overlays, remove, rename],
  );

  const noteMenu = useCallback(
    (item: Item, x: number, y: number) => {
      overlays.openMenu(x, y, [
        { label: 'Rename', icon: 'squarePencil', action: () => rename(item) },
        { label: 'Move to…', icon: 'arrowRight', action: () => openMovePicker(item) },
        { separator: true },
        { label: 'Delete', icon: 'trash', danger: true, action: () => remove(item) },
      ]);
    },
    [openMovePicker, overlays, remove, rename],
  );

  const trashMenu = useCallback(
    (item: Item, x: number, y: number) => {
      overlays.openMenu(x, y, [
        { label: 'Restore', icon: 'restore', action: () => restoreItem(item) },
        { separator: true },
        { label: 'Delete Permanently', icon: 'xmark', danger: true, action: () => purgeItem(item) },
      ]);
    },
    [overlays, purgeItem, restoreItem],
  );

  const value: NotebookValue = {
    items,
    view,
    folderId,
    noteId,
    editMode,
    expanded,
    layout,
    unlocked,
    live,
    byId,
    sorted,
    trashCount,
    unlockWith,
    refresh,
    updateLayout,
    registerFlush,
    toggleExpanded,
    openFolder,
    openNote,
    openTrash,
    openTrashNote,
    openTrashFolder,
    trashBack,
    setEditMode,
    newTopDirectory,
    newSub,
    newNote,
    rename,
    remove,
    restoreItem,
    purgeItem,
    openMovePicker,
    openFolderMenu: folderMenu,
    openNoteMenu: noteMenu,
    openTrashMenu: trashMenu,
    openChangePassword,
  };

  return <NotebookContext.Provider value={value}>{children}</NotebookContext.Provider>;
}
