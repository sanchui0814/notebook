import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { fmtFull } from '../lib/format';
import { renderMarkdown } from '../lib/markdown';
import { useNotebook } from '../state/notebook';
import { useOverlays } from '../state/overlays';
import { Icon } from './Icon';

type SaveState = 'idle' | 'saving' | 'saved';

const EMPTY_BODY =
  '<p style="color:var(--text-tertiary)">No additional text</p>';

export function Editor() {
  const nb = useNotebook();
  const { toast } = useOverlays();
  const note = nb.noteId ? nb.byId(nb.noteId) : undefined;

  const [body, setBody] = useState('');
  const [title, setTitle] = useState('');
  const [saveState, setSaveState] = useState<SaveState>('idle');

  const bodyRef = useRef(body);
  bodyRef.current = body;
  const titleRef = useRef(title);
  titleRef.current = title;
  const bodyDirtyRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const noteIdRef = useRef<string | null>(null);
  const editModeRef = useRef(false);
  editModeRef.current = nb.editMode;
  const titleInputRef = useRef<HTMLInputElement>(null);
  const bodyInputRef = useRef<HTMLTextAreaElement>(null);
  const prevNoteIdRef = useRef<string | null>(null);

  // Load drafts when the note or mode changes. Background refreshes must not
  // reset the draft, so only these two values are dependencies.
  useEffect(() => {
    const current = nb.noteId ? nb.byId(nb.noteId) : undefined;
    setBody(current?.content ?? '');
    setTitle(current?.name ?? '');
    setSaveState('idle');
    bodyDirtyRef.current = false;
    noteIdRef.current = nb.noteId;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nb.noteId, nb.editMode]);

  // Focus the title for a freshly created note, the body for an Edit toggle.
  useEffect(() => {
    if (!nb.editMode) return;
    const switchedNote = prevNoteIdRef.current !== nb.noteId;
    prevNoteIdRef.current = nb.noteId;
    const t = window.setTimeout(() => {
      if (switchedNote) titleInputRef.current?.focus();
      else bodyInputRef.current?.focus();
    }, 0);
    return () => clearTimeout(t);
  }, [nb.editMode, nb.noteId]);

  const commitTitle = async () => {
    const id = noteIdRef.current;
    if (!id || !editModeRef.current) return;
    const stored = nb.byId(id);
    const value = titleRef.current.trim();
    if (!stored) return;
    if (!value || value === stored.name) {
      setTitle(stored.name);
      return;
    }
    await api.saveNote(id, { title: value });
    await nb.refresh();
    const after = (await api.listItems()).find((x) => x.id === id);
    if (!after) return;
    if (after.name !== value) {
      toast(`Title kept as “${after.name}” — note titles must be unique.`, 'error');
    }
    setTitle(after.name);
  };
  const commitTitleRef = useRef(commitTitle);
  commitTitleRef.current = commitTitle;

  // Register the flush used before any navigation / mode switch.
  useEffect(() => {
    nb.registerFlush(async () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const id = noteIdRef.current;
      if (!id || !editModeRef.current) return;
      await commitTitleRef.current();
      if (bodyDirtyRef.current) {
        await api.saveNote(id, { content: bodyRef.current });
        bodyDirtyRef.current = false;
        setSaveState('saved');
      }
    });
    return () => nb.registerFlush(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onBodyInput = (value: string) => {
    setBody(value);
    bodyDirtyRef.current = true;
    setSaveState('saving');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(async () => {
      const id = noteIdRef.current;
      if (!id) return;
      await api.saveNote(id, { content: bodyRef.current });
      bodyDirtyRef.current = false;
      setSaveState('saved');
      await nb.refresh();
      window.setTimeout(() => setSaveState('idle'), 1500);
    }, 500);
  };

  const previewHtml = useMemo(
    () => renderMarkdown(body) || EMPTY_BODY,
    [body],
  );

  if (!note) {
    return (
      <div className="empty-state" style={{ height: '100%' }}>
        <div className="empty-icon">
          <Icon name="note" size={34} />
        </div>
        <div className="empty-title">No note selected</div>
        <div className="empty-hint">
          Choose a note from the list, or create one with New Note.
        </div>
      </div>
    );
  }

  /* Trash note: read-only preview with restore / purge. */
  if (note.deletedAt != null) {
    const rendered = renderMarkdown(note.content || '') || EMPTY_BODY;
    return (
      <>
        <div className="editor-head">
          <div className="editor-head-top">
            <div className="title-display">{note.name}</div>
          </div>
          <div className="editor-meta">
            <span>Created {fmtFull(note.createdAt)}</span>
            <span>·</span>
            <span>Deleted {fmtFull(note.deletedAt)}</span>
          </div>
        </div>
        <div className="readonly-banner" style={{ marginTop: 10 }}>
          <Icon name="info" size={14} /> This note is in Trash — preview is read-only.
        </div>
        <div
          className="preview-scroll markdown-body"
          style={{ paddingTop: 14 }}
          dangerouslySetInnerHTML={{ __html: rendered }}
        />
        <div
          style={{
            display: 'flex',
            gap: 8,
            justifyContent: 'flex-end',
            padding: '14px 28px 20px',
            borderTop: '0.5px solid var(--divider)',
          }}
        >
          <button className="btn danger" onClick={() => nb.purgeItem(note)}>
            <Icon name="xmark" size={14} /> Delete Permanently
          </button>
          <button className="btn primary" onClick={() => nb.restoreItem(note)}>
            <Icon name="restore" size={14} /> Restore
          </button>
        </div>
      </>
    );
  }

  if (!nb.editMode) {
    const rendered = renderMarkdown(note.content || '') || EMPTY_BODY;
    return (
      <>
        <div className="editor-head">
          <div className="editor-head-top">
            <div className="title-display">{note.name}</div>
            <button className="btn secondary" onClick={() => nb.setEditMode(true)}>
              <Icon name="squarePencil" size={14} /> Edit
            </button>
          </div>
          <div className="editor-meta">
            <span>Created {fmtFull(note.createdAt)}</span>
            <span>·</span>
            <span>Updated {fmtFull(note.updatedAt)}</span>
          </div>
        </div>
        <div
          className="preview-scroll markdown-body"
          dangerouslySetInnerHTML={{ __html: rendered }}
        />
      </>
    );
  }

  return (
    <>
      <div className="editor-head">
        <div className="editor-head-top">
          <input
            ref={titleInputRef}
            className="title-input"
            value={title}
            placeholder="Title"
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => commitTitle()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                (e.target as HTMLInputElement).blur();
              }
            }}
          />
          <button className="btn primary" onClick={() => nb.setEditMode(false)}>
            <Icon name="check" size={14} /> Done
          </button>
        </div>
        <div className="editor-meta">
          <span>Created {fmtFull(note.createdAt)}</span>
          <span>·</span>
          <span>Updated {fmtFull(note.updatedAt)}</span>
          {saveState !== 'idle' && (
            <span className={`save-state ${saveState === 'saving' ? 'saving' : ''}`}>
              · {saveState === 'saving' ? 'Saving…' : 'Saved'}
            </span>
          )}
        </div>
      </div>
      <div className="split">
        <div
          className="preview-scroll markdown-body"
          dangerouslySetInnerHTML={{ __html: previewHtml }}
        />
        <div className="split-divider" />
        <div className="editor-source">
          <textarea
            ref={bodyInputRef}
            spellCheck={false}
            value={body}
            placeholder={
              '# Start writing in Markdown\n\nSupports **bold**, *italics*, lists, links, code blocks and more.'
            }
            onChange={(e) => onBodyInput(e.target.value)}
          />
        </div>
      </div>
    </>
  );
}
