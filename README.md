# NoteBook — desktop app

NoteBook is a local macOS notes app with a three-level hierarchy:
**Directory → Subdirectory → Note**. It is built with **Tauri + React + SQLite**.

- **macOS only**, English UI, all data stays on this machine.
- Local, unencrypted SQLite database; Markdown source editing with live preview.
- Cold-start password lock; change password from the sidebar.
- No cloud sync, accounts, search, attachments, or syntax highlighting.

## Features

- Directories can contain subdirectories and notes; a subdirectory can contain
  only notes. The app always keeps at least one top-level directory, starting
  with `Default`.
- Three-pane layout: directory tree, direct-child note list, and editor.
  Pane widths and collapse state persist across launches.
- Notes have a title and Markdown body. Opening a note shows a preview;
  **Edit** switches to a split view (preview + source).
- Create, rename, move, and soft-delete items from the sidebar, list, and
  context menus. Deleted items go to **Trash**, where they can be restored or
  permanently deleted.
- Every cold launch asks for the password. The default is `123456` until you
  change it.

Out of scope: calendar views, drag-and-drop reordering, import/export, full-text
search, multi-window, themes, image/attachment support, and database encryption.

## Requirements

- Node.js 18+ and npm
- Rust stable (via rustup) — Tauri pulls the rest of the toolchain
- macOS 13+ with Xcode Command Line Tools

## Run in development

```bash
npm install
npm run tauri dev
```

Vite serves the frontend on `http://localhost:1420` and Tauri opens the app
window. Frontend edits hot-reload; Rust edits trigger a rebuild and restart.

Frontend-only work (without the native shell) can use `npm run dev`, but
`invoke()` calls only exist inside Tauri. Opening `http://localhost:1420` in a
plain browser shows the lock screen with an explicit "running outside the
desktop app" notice instead of a password form — the IPC bridge
(`window.__TAURI_INTERNALS__`) is undefined there, so unlock only works in the
webview opened by `npm run tauri dev`.

## Production build

```bash
npm run tauri build
```

Type-checks (`tsc --noEmit`), builds the Vite bundle, compiles the Rust binary,
and produces a `.app` / `.dmg` under `src-tauri/target/release/bundle/`:

- `macos/NoteBook.app` — the application bundle
- `dmg/NoteBook_<version>_aarch64.dmg` — drag-to-Applications installer image

### Code signing and Gatekeeper

`tauri.conf.json` sets `bundle.macOS.signingIdentity` to `"-"`, so the bundle is
**ad-hoc signed with the Hardened Runtime** — it carries a complete bundle
signature (`codesign --verify --deep --strict` passes) but no Developer ID and
no notarization ticket. On this machine the app opens normally. On another Mac,
Gatekeeper blocks the first launch; the user right-clicks the app → **Open**
(or runs `xattr -dr com.apple.quarantine NoteBook.app`) to allow it.

For public distribution, replace `"-"` with a **Developer ID Application**
identity and notarize via `notarytool` (Apple Developer account required);
`spctl --assess` only returns success after notarization, so its rejection of
an ad-hoc build is expected.

## Tests

```bash
# Rust domain rules against an in-memory SQLite database
cargo test --manifest-path src-tauri/Cargo.toml

# Frontend type-check + production bundle
npm run build
```

The Rust tests cover bootstrap/seeding, naming rules, rename validation, soft
delete with default reassignment, move/demotion guards, trash restore with
placeholder merge, cascade restore, cascade purge, autosave title rules, and
password seeding / lock enforcement.

## Architecture

```
notebook/
├── src/                      React + TypeScript frontend (Vite)
│   ├── main.tsx              entry; CSS imports
│   ├── App.tsx               three-pane shell, resizers, lock gating
│   ├── components/
│   │   ├── Sidebar.tsx       directory tree; 56px icon rail when collapsed
│   │   ├── NoteList.tsx      main list + trash list
│   │   ├── Editor.tsx        preview-first; split edit; debounced autosave
│   │   ├── Resizer.tsx       pointer-capture drag resizers
│   │   ├── Unlock.tsx        cold-start password screen
│   │   ├── Icon.tsx          inline SVG icon set (no icon dependency)
│   │   └── dialogs/          MovePicker, ChangePassword
│   ├── state/
│   │   ├── notebook.tsx      domain state, all commands, navigation, flush
│   │   └── overlays.tsx      toast / context menu / modal / confirm / prompt
│   ├── lib/                  api (invoke wrappers), markdown renderer, format
│   └── styles/               layered CSS (tokens / layout / components / markdown)
└── src-tauri/                Rust backend
    ├── src/
    │   ├── lib.rs            Tauri builder, DB open, seeding, handlers
    │   ├── commands.rs       13 invoke commands + lock guard (AtomicBool)
    │   ├── domain.rs         all business rules; in-memory-tested
    │   ├── db.rs             rusqlite Repo (schema, upsert, settings)
    │   ├── models.rs         Item / SnapNode serde models
    │   ├── password.rs       Argon2id hashing and verification
    │   └── error.rs          AppError → invoke rejection string
    ├── icons/                generated app icon set
    └── tauri.conf.json
```

### Frontend ↔ backend contract

Every data call goes through `src/lib/api.ts`, a thin wrapper over Tauri
`invoke`. Command names are snake_case in Rust and invoked by the same strings
from TypeScript; arguments are camelCase and serde maps them back.

### Lock model

The backend starts **locked on every cold launch** (`AtomicBool`, in-memory
only). Every data command passes through `AppState::guard()` and is rejected
with `App is locked.` until `unlock` succeeds; only `get_lock_state` and
`unlock` are reachable while locked. Closing the window fully exits the app, so
relaunching always requires the password again.

### Autosave and navigation

The editor is preview-first. Editing switches to a split view (preview left,
Markdown source right). Titles commit only on blur or Enter — never mid-typing
— and body changes save 500 ms after the last keystroke, showing
`Saving…` / `Saved`. Before any navigation or mode switch the registered flush
callback forces the pending title and body saves through, so no keystroke is
lost.

## Data location

| Thing | Location |
| --- | --- |
| SQLite database | `~/Library/Application Support/com.notebook.desktop/notebook.db` |
| Pane widths / collapse state | browser localStorage key `notebook-layout` |

The database is a single file: delete it to reset the app (it is recreated and
reseeded with a `Default` directory on next launch).

## Password

- Default password: **`123456`**
- Stored as an Argon2id hash in the `settings` table — the plaintext is never written.
- Change it via the gear button in the sidebar footer (current password required).
- There is **no recovery path**: forgetting the password means deleting the
  database file above.
- The password gates app access only; the database itself is not encrypted.

## Icons

`scripts/gen-icon.mjs` is a dependency-free Node script that hand-encodes a
1024×1024 PNG (zlib + CRC), which `npx tauri icon` then turns into the full
`src-tauri/icons/` set. Regenerate after changing the glyph:

```bash
node scripts/gen-icon.mjs
npx tauri icon src-tauri/icons/source.png
```

## License

MIT. See [LICENSE](LICENSE).
