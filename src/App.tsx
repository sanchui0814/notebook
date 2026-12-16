import { Editor } from './components/Editor';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Icon } from './components/Icon';
import { NoteList } from './components/NoteList';
import { Resizer } from './components/Resizer';
import { Sidebar } from './components/Sidebar';
import { Unlock } from './components/Unlock';
import { NotebookProvider, useNotebook } from './state/notebook';
import { OverlayHost, OverlayProvider } from './state/overlays';

function Shell() {
  const nb = useNotebook();
  const { layout } = nb;

  if (!nb.unlocked) return <Unlock />;

  return (
    <>
      <div className="panes">
        <aside
          id="sidebar"
          className={`sidebar ${layout.sidebarCollapsed ? 'collapsed' : ''}`}
          style={
            layout.sidebarCollapsed
              ? undefined
              : { width: layout.sidebarW, flexBasis: `${layout.sidebarW}px` }
          }
        >
          <Sidebar />
        </aside>
        <Resizer which="sidebar" />

        <section
          id="listPane"
          className={`list-pane ${layout.listCollapsed ? 'collapsed' : ''}`}
          style={
            layout.listCollapsed
              ? undefined
              : { width: layout.listW, flexBasis: `${layout.listW}px` }
          }
        >
          <NoteList />
        </section>
        <Resizer which="list" />

        <section
          id="editorPane"
          className={`editor-pane ${layout.listCollapsed ? 'list-collapsed' : ''}`}
        >
          <button
            className="edge-expand"
            title="Show note list"
            onClick={() => nb.updateLayout({ listCollapsed: false })}
          >
            <Icon name="chevronRight" size={13} />
          </button>
          <div className="editor-body" id="editorBody">
            <Editor />
          </div>
        </section>
      </div>

      {/* Inside both providers: modal content may consume NotebookContext. */}
      <OverlayHost />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <OverlayProvider>
        <NotebookProvider>
          <Shell />
        </NotebookProvider>
      </OverlayProvider>
    </ErrorBoundary>
  );
}
