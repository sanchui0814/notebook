import type { Item } from '../lib/types';
import { fmtCard, previewText, snapPath } from '../lib/format';
import { useNotebook } from '../state/notebook';
import { Icon } from './Icon';

export function NoteList() {
  const nb = useNotebook();
  if (nb.view === 'trash') return <TrashList />;
  return <MainList />;
}

function MainList() {
  const nb = useNotebook();
  const folder = nb.byId(nb.folderId);

  if (!folder) {
    return (
      <div className="pane-content">
        <div className="empty-state">
          <div className="empty-title">No folder selected</div>
          <div className="empty-hint">Pick a directory in the sidebar.</div>
        </div>
      </div>
    );
  }

  const notes = nb.sorted(
    nb.items.filter((x) => nb.live(x) && x.type === 'note' && x.parentId === folder.id),
  );

  return (
    <div className="pane-content">
      <div className="pane-header">
        <div>
          <div className="pane-title">{folder.name}</div>
          <div className="pane-subtitle">
            {notes.length} note{notes.length === 1 ? '' : 's'}
          </div>
        </div>
        <span className="header-actions" style={{ marginLeft: 'auto' }}>
          <span
            className="icon-button"
            title="New Note"
            style={{ width: 26, height: 26 }}
            onClick={() => nb.newNote(folder.id)}
          >
            <Icon name="plus" size={16} />
          </span>
          <span
            className="icon-button"
            title="Hide note list"
            style={{ width: 26, height: 26 }}
            onClick={() => nb.updateLayout({ listCollapsed: true })}
          >
            <Icon name="panelCollapse" size={16} />
          </span>
        </span>
      </div>
      <div className="scroll-body">
        {notes.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">
              <Icon name="note" size={34} />
            </div>
            <div className="empty-title">No notes here yet</div>
            <div className="empty-hint">
              Create a note with the + button above. New notes save automatically.
            </div>
          </div>
        ) : (
          notes.map((note) => <NoteCard key={note.id} note={note} />)
        )}
      </div>
    </div>
  );
}

function NoteCard({ note }: { note: Item }) {
  const nb = useNotebook();
  const preview = previewText(note);
  return (
    <button
      className={`note-card ${nb.noteId === note.id ? 'selected' : ''}`}
      onClick={() => nb.openNote(note.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        nb.openNoteMenu(note, e.clientX, e.clientY);
      }}
    >
      <div className="card-top">
        <span className="card-title">{note.name}</span>
        <span className="card-date">{fmtCard(note.updatedAt)}</span>
      </div>
      <div className={`card-preview ${preview ? '' : 'empty'}`}>
        {preview ? preview.slice(0, 160) : 'No additional text'}
      </div>
    </button>
  );
}

function TrashList() {
  const nb = useNotebook();
  const container = nb.folderId ? nb.byId(nb.folderId) : null;

  const trashed = nb.sorted(
    nb.items.filter((x) => {
      if (x.deletedAt == null) return false;
      return container ? x.parentId === container.id : true;
    }),
  );

  return (
    <div className="pane-content">
      <div className="pane-header">
        {container ? (
          <span
            className="icon-button"
            title="Back"
            style={{ width: 26, height: 26 }}
            onClick={() => nb.trashBack()}
          >
            <Icon name="back" size={16} />
          </span>
        ) : (
          <span className="tree-icon" style={{ color: 'var(--text-tertiary)' }}>
            <Icon name="trash" size={16} />
          </span>
        )}
        <div>
          <div className="pane-title">{container ? container.name : 'Trash'}</div>
          <div className="pane-subtitle">
            {trashed.length} item{trashed.length === 1 ? '' : 's'}
          </div>
        </div>
        <span
          className="icon-button"
          title="Hide note list"
          style={{ marginLeft: 'auto', width: 26, height: 26 }}
          onClick={() => nb.updateLayout({ listCollapsed: true })}
        >
          <Icon name="panelCollapse" size={16} />
        </span>
      </div>
      <div className="scroll-body">
        {trashed.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">
              <Icon name="trash" size={34} />
            </div>
            <div className="empty-title">Trash is empty</div>
            <div className="empty-hint">
              Deleted items stay here until you restore or permanently delete them.
            </div>
          </div>
        ) : (
          trashed.map((item) => <TrashCard key={item.id} item={item} />)
        )}
      </div>
    </div>
  );
}

function TrashCard({ item }: { item: Item }) {
  const nb = useNotebook();
  const isNote = item.type === 'note';
  const preview = previewText(item);
  const selected = nb.noteId === item.id || nb.folderId === item.id;

  return (
    <button
      className={`note-card ${selected ? 'selected' : ''}`}
      onClick={() =>
        isNote ? nb.openTrashNote(item.id) : nb.openTrashFolder(item.id)
      }
      onContextMenu={(e) => {
        e.preventDefault();
        nb.openTrashMenu(item, e.clientX, e.clientY);
      }}
    >
      <div className="card-top">
        <span className="card-title">{item.name}</span>
        <span className="card-date">{fmtCard(item.deletedAt)}</span>
      </div>
      {isNote ? (
        <div className={`card-preview ${preview ? '' : 'empty'}`}>
          {preview ? preview.slice(0, 160) : 'No additional text'}
        </div>
      ) : (
        <div className="card-path">
          {nb.items.filter((x) => x.deletedAt != null && x.parentId === item.id).length} item(s)
          inside
        </div>
      )}
      <span className="card-kind">
        <Icon name={isNote ? 'note' : 'folderFill'} size={12} /> {item.type}
      </span>
      <div className="card-path">was in: {snapPath(item)}</div>
    </button>
  );
}
