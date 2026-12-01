# IDE

A JetBrains-style code editor that lives in a Herdr pane beside your terminals. Files open in tabs with Darcula syntax colors; a search dialog finds files, symbols and text across the project; go to declaration and find usages work from the keyboard. It is built for reading and small edits next to an agent, not as a replacement for a full IDE.

The full behavior, item by item with what has and has not been verified, is in `docs/spec.md`. This recipe is the short version.

**What you see:**

The editor pane, top to bottom:

1. Tab strip, 32px. File tabs on the left (scrolls sideways; a tab shows `parent/name` when two share a name; `●` when modified, `×` otherwise). Six text buttons on the right: Project, Files, Symbols, Find in Files, Structure, Save.
2. Breadcrumb, 22px: `relative/path › Class › method()` on the left, `line:column` on the right.
3. Command bar, only when open: find and replace, go to line, or a filterable list (file structure and completion share it; rows 22px, list at most 264px tall).
4. Conflict banner, only when the file was deleted on disk or changed on disk under unsaved edits.
5. Body: project tree (230px, toggles) and the editor.
6. Results panel, 230px, only when open: usages or several declaration candidates, one row each with kind, `file:line` and the line's text.
7. Status bar, 20px: a message or the project path, then `saved` / `modified` / `saving…`, then the language.

With no file open the body shows the project folder name and ten shortcut hints.

The search dialog is 860px wide and 0.74 of the window tall: a row of four modes (Files, Symbols, Find in Files, Recent) with the project path, the input, a results list with 24px rows, a 9-line preview of the selected result, and a hint row.

Dark themes use Darcula syntax colors (`#CC7832` keywords, `#6A8759` strings, `#808080` comments, `#FFC66D` functions, `#6897BB` numbers, `#9876AA` constants). Kind labels in lists use fixed colors (`#6897BB` types, `#FFC66D` functions and call sites, `#9876AA` constants) and text-search matches are highlighted `#32593D`. Everything else takes the Herdr theme's colors.

**How it behaves:**

This mod shows no agent status.

Editor commands, each reachable as `ide.<name>`:

| Command | Key | What it does |
| --- | --- | --- |
| `save` | cmd-s | Save |
| `close` | cmd-w | Close the tab; a modified tab warns first |
| `find` / `replace` | cmd-f / cmd-r | Find bar, with a replace row for `replace` |
| `findNext` / `findPrev` | cmd-g / cmd-shift-g | Next / previous match |
| `goto` | cmd-l | Go to `line[:column]` |
| `structure` | cmd-f12 | File structure list |
| `complete` | ctrl-space | Completion list |
| `definition` | cmd-b | Go to declaration |
| `usages` | alt-f7, shift-f12 | Find usages |
| `back` / `forward` | cmd-[ / cmd-] | Jump history |
| `comment` | cmd-/ | Toggle line comment |
| `duplicate` | cmd-d | Duplicate line |
| `deleteLine` | cmd-backspace | Delete line |
| `moveUp` / `moveDown` | alt-shift-up / alt-shift-down | Move line |
| `prevTab` / `nextTab` | cmd-shift-[ / cmd-shift-] | Switch tab |
| `tree` | cmd-1 | Toggle the project tree |
| `copyPath` | cmd-shift-c | Copy `relative/path:line` |
| `files` / `symbols` / `text` / `recent` | toolbar buttons (none for `recent`) | Open the search dialog in that mode |

Escape closes the command bar, then the results panel.

Global keys: cmd-shift-e splits an editor to the right of the current pane; cmd-shift-o, cmd-o, cmd-shift-f and cmd-e open the search dialog on files, symbols, text and recent files.

Go to declaration: a `$variable` jumps to its first occurrence in the enclosing function (or lists its occurrences if the cursor is already there). Anything else is looked up in the project's CodeGraph index by exact name, falling back to an `rg` guess at declaration lines. Candidates narrow by what precedes the word: `$this` / `self` / `static` keeps the current file, a class name keeps symbols qualified by it, `new` keeps classes. One candidate opens directly; several go to the results panel.

Find usages: a `$variable` lists its occurrences in the enclosing function. Anything else merges call sites from the index (first, with exact positions) and whole-word, case-sensitive `rg` hits, without repeating a `file:line`.

Completion offers words of three or more characters from the current file, most frequent first, then symbol names from the index. It appears in the command bar, not at the cursor.

Files: nothing over 1 MiB or containing a NUL byte opens. Indentation is detected per file (hard tabs, 2 or 4 spaces). Saving refuses to write when the file changed on disk since it was read. The active tab's file is checked every 2 seconds: with no unsaved edits it reloads in place, otherwise the banner offers `Load disk version` or `Overwrite with mine`.

One editor pane is registered per project root. Opening a file from the search dialog or a terminal link goes to that pane, or opens a new tab named `IDE · <folder>` when there is none. Open tabs, the active tab and the tree toggle are restored per root (at most 12 tabs).

Search dialog: Tab and Shift-Tab switch modes. Files is a fuzzy match over `rg --files` (300 results, cached 30 seconds). Symbols needs two characters and asks the index (80 results). Find in Files needs two characters and runs `rg` (400 results) with case, whole-word and regex toggles. Recent lists files opened in this root. Enter or a click opens the result.

**Built from:**

- `mods/ide/`: `main.js` picks the view from `props().view` (`"search"` is the dialog, anything else the editor pane); `editor.js`, `search.js`, `lib.js`, `link.js`; `mod.json` with `"place": "none"`, `"focusable": true`, `link_handlers` and five `palette` entries.
- `mods/ide-files`, `ide-symbols`, `ide-text`, `ide-recent`: 1×1 popups that call `openOverlay({ mod: "ide", kind: "dialog", frame: "none", width: 860, height: 0.74, props: { view: "search", mode } })` and close themselves. A key can open a mod by name but cannot pass props.
- Editor pane props: `{ root }`. Search dialog props: `{ view: "search", mode, root?, seed? }`.
- From `gpui-kit`: `View`, `div`.
- From `gpui-base`: `Editor`, `EditorState`, `Input`, `InputState`, `ScrollHandle`, `v_flex`, `h_flex`.
- From `herdr`: `exec`, `readTextFile`, `writeTextFile`, `nextCommand`, `openOverlay`, `closeOverlay`, `panes`, `focused`, `shared`, `setShared`, `run`, `props`, `theme`, `settings`, `window`, `checking`.
- App commands it runs: `tab.new`, `tab.select`, `pane.focus`.
- Programs it runs: `rg`, `codegraph` (`query`, `callers`, with `--json`), `git rev-parse --show-toplevel`, `git ls-files`, `ls -1Ap`, `test -d`, `sh -c` (to pipe `rg` into `head`).
- Shared state: `ide.panes` (root → pane id), `ide.open` (the latest open request), `ide.recent` (root → up to 40 paths). localStorage: `ide.tabs:<root>`.
- `keys.json`: five `global` keys and a 23-key `mod:ide` section mirroring the `KEYS` array in `editor.js`.
- No art. No network access.

**Watch out:**

- `init(props, cx)` receives `undefined` as its first argument on this Herdr version. Read `props()` from `"herdr"`.
- A mod cannot learn its own pane id. Each editor claims the `ide` pane nobody else has registered, on a 400ms timer.
- `EditorState` exposes no cursor screen position, text decorations, click position or gutter marks. A popup at the cursor, cmd-click navigation, error squiggles, inlay hints and scripted multi-cursor are not possible.
- `set_selected_range` scrolls only until the target is barely visible. Select a line 12 below, then 6 above, then the target, 35ms apart, to land it inside the view.
- `InputState.set_value` does not reliably fire `change`. Compare the stored query with the input before stepping through matches.
- A list with `overflow_y_scrollbar` needs an explicit height; `max_h` collapses it to zero.
- Decide "modified" by comparing the buffer with the last disk content, not by a flag.
- Always pipe `rg` through `head`: a common word otherwise prints the whole repository.
- The same key can arrive twice, as a key-context action and through `keys.json`. Drop a repeat of the same command within 60ms.
- Changing a shortcut means changing both `KEYS` in `editor.js` and the `mod:ide` section of `keys.json`.
- Herdr adds the mod to `link_handlers` only on the personal layout showing when it first sees the mod. Other layouts need it added by hand.
- Not verified on the original build: real key presses and mouse clicks, replace and replace all, the two conflict buttons, cmd-clicked terminal links, light themes. `docs/spec.md` lists known issues.

**Done when:**

Each check uses `herdr-app do` and `herdr-app shot`; keys cannot be sent.

- `herdr-app check` passes for all five mods and `herdr-app status` shows no errors.
- `pane.split` with `{"direction":"right","mod":"ide","props":{"root":"/path/to/project"}}` shows the editor pane, and a PHP file in it is colored.
- The breadcrumb shows the path, class and method under the cursor, with `line:column`.
- `ide.structure` lists the file's classes and functions with the entry at the cursor selected.
- `ide.definition` on a method call opens the declaring file at the right line; on an ambiguous name it lists candidates narrowed by the class before `::` or `->`.
- `ide.usages` on a function shows index call sites followed by text hits; on a `$variable` it shows only occurrences in the enclosing function.
- `ide.complete` lists words from the file.
- `ide.find` shows a match count; `ide.duplicate`, `ide.comment`, `ide.moveUp` and `ide.moveDown` change the buffer; `ide.save` writes the file.
- Changing an open, unmodified file on disk reloads it in the editor within a few seconds.
- `ide.tree` shows the project tree.
- `mod.open` with `{"name":"ide-files"}` shows the search dialog; each of the four modes returns results with a preview.
- Opening a file through the dialog lands in the existing editor pane for that root.
