import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Icon, type IconName } from '../components/Icon';

export interface MenuItemDef {
  label?: string;
  icon?: IconName;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
  action?: () => void;
}

interface ConfirmOpts {
  title: string;
  message: string;
  okText?: string;
}

interface PromptOpts {
  title: string;
  message?: string;
  value?: string;
  okText?: string;
  placeholder?: string;
}

interface MenuState {
  x: number;
  y: number;
  items: MenuItemDef[];
}

interface ToastEntry {
  id: number;
  kind: 'info' | 'error';
  message: string;
}

interface OverlayValue {
  toast: (message: string, kind?: 'info' | 'error') => void;
  openMenu: (x: number, y: number, items: MenuItemDef[]) => void;
  showModal: (node: ReactNode) => void;
  closeModal: () => void;
  confirm: (opts: ConfirmOpts) => Promise<boolean>;
  prompt: (opts: PromptOpts) => Promise<string | null>;
  /** The active arbitrary modal node; rendered by <OverlayHost/>. */
  modal: ReactNode;
}

const OverlayContext = createContext<OverlayValue | null>(null);

export function useOverlays(): OverlayValue {
  const ctx = useContext(OverlayContext);
  if (!ctx) throw new Error('useOverlays must be used inside <OverlayProvider>');
  return ctx;
}

/**
 * Renders the active arbitrary modal. Must be mounted inside every context the
 * modal content may need (it sits below NotebookProvider in the tree), whereas
 * the provider itself sits above NotebookProvider.
 */
export function OverlayHost() {
  const { modal } = useOverlays();
  return <>{modal}</>;
}

export function OverlayProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [modal, setModal] = useState<ReactNode>(null);

  const toastId = useRef(0);
  const confirmResolver = useRef<((ok: boolean) => void) | null>(null);
  const promptResolver = useRef<((value: string | null) => void) | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmOpts | null>(null);
  const [promptState, setPromptState] = useState<(PromptOpts & { value: string }) | null>(null);

  const toast = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev, { id, kind, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2400);
  }, []);

  const openMenu = useCallback((x: number, y: number, items: MenuItemDef[]) => {
    setMenu({ x, y, items });
  }, []);

  const closeModal = useCallback(() => {
    setModal(null);
    setConfirmState(null);
    setPromptState(null);
  }, []);

  const showModal = useCallback((node: ReactNode) => {
    setModal(node);
  }, []);

  const confirm = useCallback(
    (opts: ConfirmOpts) =>
      new Promise<boolean>((resolve) => {
        confirmResolver.current = resolve;
        setConfirmState(opts);
      }),
    [],
  );

  const prompt = useCallback(
    (opts: PromptOpts) =>
      new Promise<string | null>((resolve) => {
        promptResolver.current = resolve;
        setPromptState({ ...opts, value: opts.value ?? '' });
      }),
    [],
  );

  const settleConfirm = (ok: boolean) => {
    confirmResolver.current?.(ok);
    confirmResolver.current = null;
    setConfirmState(null);
  };
  const settlePrompt = (value: string | null) => {
    promptResolver.current?.(value);
    promptResolver.current = null;
    setPromptState(null);
  };

  // Global Escape / outside-click handling for the context menu.
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null);
    };
    const onPointer = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.context-menu')) setMenu(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [menu]);

  return (
    <OverlayContext.Provider
      value={{ toast, openMenu, showModal, closeModal, confirm, prompt, modal }}
    >
      {children}

      {menu && <ContextMenu menu={menu} />}

      {confirmState && (
        <ModalShell onClose={() => settleConfirm(false)}>
          <div className="modal-head">
            <div className="modal-title">{confirmState.title}</div>
            <div className="modal-message">{confirmState.message}</div>
          </div>
          <div className="modal-foot">
            <button className="btn secondary" onClick={() => settleConfirm(false)}>
              Cancel
            </button>
            <button className="btn danger" onClick={() => settleConfirm(true)}>
              {confirmState.okText ?? 'Delete'}
            </button>
          </div>
        </ModalShell>
      )}

      {promptState && (
        <PromptDialog
          state={promptState}
          onCancel={() => settlePrompt(null)}
          onSubmit={(value) => settlePrompt(value)}
        />
      )}

      {/* Arbitrary modals are rendered by <OverlayHost/> instead, so they can
          consume contexts (e.g. NotebookContext) that live below this provider. */}

      <div className="toast-layer">
        {toasts.map((t) => (
          <div key={t.id} className={`toast${t.kind === 'error' ? ' error' : ''}`}>
            <Icon name={t.kind === 'error' ? 'info' : 'check'} size={15} />
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </OverlayContext.Provider>
  );
}

function ModalShell({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="modal-overlay"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true">
        {children}
      </div>
    </div>
  );
}

function PromptDialog({
  state,
  onCancel,
  onSubmit,
}: {
  state: PromptOpts & { value: string };
  onCancel: () => void;
  onSubmit: (value: string | null) => void;
}) {
  const [value, setValue] = useState(state.value);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const submit = () => {
    if (!value.trim()) {
      setError('Name cannot be empty.');
      return;
    }
    onSubmit(value.trim());
  };

  return (
    <ModalShell onClose={onCancel}>
      <div className="modal-head">
        <div className="modal-title">{state.title}</div>
        {state.message && <div className="modal-message">{state.message}</div>}
      </div>
      <div className="modal-body">
        <input
          ref={inputRef}
          className="text-input"
          value={value}
          placeholder={state.placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submit();
            }
          }}
        />
        {error && <div className="field-error">{error}</div>}
      </div>
      <div className="modal-foot">
        <button className="btn secondary" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn primary" onClick={submit}>
          {state.okText ?? 'Save'}
        </button>
      </div>
    </ModalShell>
  );
}

function ContextMenu({ menu }: { menu: MenuState }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });

  useEffect(() => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    setPos({
      left: Math.max(8, Math.min(menu.x, window.innerWidth - rect.width - 8)),
      top: Math.max(8, Math.min(menu.y, window.innerHeight - rect.height - 8)),
    });
  }, [menu.x, menu.y]);

  return (
    <div ref={ref} className="context-menu" style={{ left: pos.left, top: pos.top }}>
      {menu.items.map((it, i) =>
        it.separator ? (
          <div key={`sep-${i}`} className="menu-separator" />
        ) : (
          <button
            key={it.label}
            className={`menu-item${it.danger ? ' danger' : ''}`}
            disabled={it.disabled}
            onClick={() => {
              it.action?.();
            }}
          >
            <span className="menu-icon">{it.icon && <Icon name={it.icon} size={15} />}</span>
            <span className="menu-label">{it.label}</span>
          </button>
        ),
      )}
    </div>
  );
}
