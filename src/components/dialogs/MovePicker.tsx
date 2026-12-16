import { useMemo, useState } from 'react';
import { api } from '../../lib/api';
import type { Item } from '../../lib/types';
import { useNotebook } from '../../state/notebook';
import { useOverlays } from '../../state/overlays';
import { Icon, type IconName } from '../Icon';

interface Target {
  id: string | null;
  name: string;
  kind: 'root' | 'directory' | 'subdirectory';
  indent?: boolean;
}

function findChain(items: Item[], root: Item): Set<string> {
  const ids = new Set<string>();
  const walk = (node: Item) => {
    ids.add(node.id);
    items
      .filter((x) => x.deletedAt == null && x.parentId === node.id)
      .forEach(walk);
  };
  walk(root);
  return ids;
}

export function MovePicker({ item }: { item: Item }) {
  const nb = useNotebook();
  const { closeModal, toast } = useOverlays();
  const [picked, setPicked] = useState<string | null>(
    item.type === 'subdirectory'
      ? null
      : nb.items
          .filter((t) => t.id !== item.parentId)
          .map((t) => t.id)[0] ?? null,
  );
  const [busy, setBusy] = useState(false);

  const targets = useMemo<Target[]>(() => {
    const out: Target[] = [];
    const dirs = nb.sorted(
      nb.items.filter((x) => x.deletedAt == null && x.type === 'directory'),
    );

    if (item.type === 'subdirectory') {
      out.push({ id: null, name: 'Top Level (make it a directory)', kind: 'root' });
    }

    for (const dir of dirs) {
      if (item.type === 'directory') {
        if (dir.id === item.id) continue;
        if (findChain(nb.items, item).has(dir.id)) continue;
      }
      out.push({ id: dir.id, name: dir.name, kind: 'directory' });

      if (item.type !== 'directory') {
        const subs = nb.sorted(
          nb.items.filter(
            (x) => x.deletedAt == null && x.type === 'subdirectory' && x.parentId === dir.id,
          ),
        );
        for (const sub of subs) {
          out.push({ id: sub.id, name: sub.name, kind: 'subdirectory', indent: true });
        }
      }
    }
    return out;
  }, [item, nb]);

  const submit = async () => {
    setBusy(true);
    try {
      await api.moveItem(item.id, picked);
      toast(`Moved “${item.name}”`);
      await nb.refresh();
      closeModal();
    } catch (e) {
      toast(String(e), 'error');
      setBusy(false);
    }
  };

  const iconFor = (kind: Target['kind']): IconName =>
    kind === 'subdirectory' ? 'folderFill' : 'folder';

  return (
    <div className="modal-overlay" onPointerDown={(e) => e.target === e.currentTarget && closeModal()}>
      <div className="modal" role="dialog" aria-modal="true">
        <div className="modal-head">
          <div className="modal-title">Move “{item.name}” to…</div>
          <div className="modal-message">
            {item.type === 'directory'
              ? 'Moving a directory into another one turns it into a subdirectory. Directories that already contain subdirectories cannot be moved.'
              : 'Choose a destination folder.'}
          </div>
        </div>
        <div className="modal-body">
          <div className="target-list">
            {targets.map((t) => {
              const id = t.id ?? '';
              const isCurrent = t.id === item.parentId;
              return (
                <button
                  key={id || 'root'}
                  className={`target-row ${t.kind === 'root' ? 'target-root' : ''} ${
                    picked === t.id ? 'picked' : ''
                  }`}
                  style={t.indent ? { paddingLeft: 26 } : undefined}
                  disabled={isCurrent}
                  onClick={() => setPicked(t.id)}
                >
                  <span className="tree-icon">
                    <Icon name={iconFor(t.kind)} size={15} />
                  </span>
                  <span>{t.name}</span>
                  {isCurrent && (
                    <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-tertiary)' }}>
                      current
                    </span>
                  )}
                  <span className="target-check">
                    <Icon name="check" size={14} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn secondary" onClick={closeModal} disabled={busy}>
            Cancel
          </button>
          <button className="btn primary" onClick={submit} disabled={busy}>
            Move
          </button>
        </div>
      </div>
    </div>
  );
}
