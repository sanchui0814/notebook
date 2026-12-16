import type { MouseEvent as ReactMouseEvent } from 'react';
import type { Item } from '../lib/types';
import { useNotebook } from '../state/notebook';
import { Icon } from './Icon';

export function Sidebar() {
  const nb = useNotebook();
  const collapsed = nb.layout.sidebarCollapsed;

  const dirs = nb.sorted(
    nb.items.filter((x) => nb.live(x) && x.type === 'directory'),
  );

  const menuAt = (item: Item, e: ReactMouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    nb.openFolderMenu(item, e.clientX, e.clientY);
  };

  const rowActions = (item: Item) => (
    <span className="row-actions">
      {item.type === 'directory' && (
        <span
          className="icon-button"
          title="New Note"
          onClick={(e) => {
            e.stopPropagation();
            nb.newNote(item.id);
          }}
        >
          <Icon name="plus" size={13} />
        </span>
      )}
      <span
        className="icon-button"
        onClick={(e) => {
          e.stopPropagation();
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          nb.openFolderMenu(item, r.left, r.bottom + 4);
        }}
      >
        <Icon name="ellipsis" size={13} />
      </span>
    </span>
  );

  return (
    <>
      {collapsed && (
        <div className="pane-rail">
          <button
            className="icon-button rail-btn"
            title="Expand directories"
            onClick={() => nb.updateLayout({ sidebarCollapsed: false })}
          >
            <Icon name="panelExpand" size={16} />
          </button>
        </div>
      )}

      <div className="pane-content" id="sidebarContent">
        {!collapsed && (
          <div className="sidebar-section-label">
            <span>Directories</span>
            <span className="header-actions">
              <span className="icon-button" title="New Directory" onClick={() => nb.newTopDirectory()}>
                <Icon name="plus" size={15} />
              </span>
              <span
                className="icon-button"
                title="Hide directories"
                onClick={() => nb.updateLayout({ sidebarCollapsed: true })}
              >
                <Icon name="panelCollapse" size={15} />
              </span>
            </span>
          </div>
        )}

        <div className="scroll-body">
          {dirs.length === 0 && !collapsed && (
            <div className="empty-state">
              <div className="empty-title">No directories</div>
            </div>
          )}
          {dirs.map((dir) => {
            const open = nb.expanded.has(dir.id);
            const subs = nb.sorted(
              nb.items.filter(
                (x) => nb.live(x) && x.type === 'subdirectory' && x.parentId === dir.id,
              ),
            );
            const selected = nb.view === 'main' && nb.folderId === dir.id;
            return (
              <div key={dir.id}>
                <button
                  className={`tree-row dir ${selected ? 'selected' : ''}`}
                  title={dir.name}
                  onClick={() => nb.openFolder(dir.id)}
                  onContextMenu={(e) => menuAt(dir, e)}
                >
                  <span
                    className={`chevron ${open ? 'open' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      nb.toggleExpanded(dir.id);
                    }}
                  >
                    <Icon name="chevronRight" size={11} />
                  </span>
                  <span className="tree-icon">
                    <Icon name="folderFill" size={16} />
                  </span>
                  <span className="tree-name">{dir.name}</span>
                  {rowActions(dir)}
                </button>

                {open &&
                  subs.map((sub) => {
                    const subSelected = nb.view === 'main' && nb.folderId === sub.id;
                    return (
                      <button
                        key={sub.id}
                        className={`tree-row sub ${subSelected ? 'selected' : ''}`}
                        title={sub.name}
                        style={{ paddingLeft: 30 }}
                        onClick={() => nb.openFolder(sub.id)}
                        onContextMenu={(e) => menuAt(sub, e)}
                      >
                        <span className="chevron placeholder">
                          <Icon name="chevronRight" size={11} />
                        </span>
                        <span className="tree-icon">
                          <Icon name="folderFill" size={16} />
                        </span>
                        <span className="tree-name">{sub.name}</span>
                        {rowActions(sub)}
                      </button>
                    );
                  })}
              </div>
            );
          })}
        </div>

        <div className="sidebar-footer">
          <button
            className={`tree-row trash-row ${nb.view === 'trash' ? 'selected' : ''}`}
            title="Trash"
            onClick={() => nb.openTrash()}
          >
            <span className="chevron placeholder" />
            <span className="tree-icon">
              <Icon name="trash" size={16} />
            </span>
            <span className="tree-name">Trash</span>
            {nb.trashCount > 0 && <span className="badge">{nb.trashCount}</span>}
          </button>
          <button
            className="tree-row"
            style={{ marginTop: 2 }}
            title="Password"
            onClick={() => nb.openChangePassword()}
          >
            <span className="chevron placeholder" />
            <span className="tree-icon">
              <Icon name="lock" size={16} />
            </span>
            <span className="tree-name" style={{ color: 'var(--text-tertiary)' }}>
              Password
            </span>
          </button>
        </div>
      </div>
    </>
  );
}
