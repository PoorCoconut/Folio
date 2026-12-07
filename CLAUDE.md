# Folio: notes for Claude

Read this first. It is the memory of a long build (phases 1 to 4) so a new session does not have to
rediscover it. Keep it up to date: when you change an architecture rule or finish a feature, edit it.

## What Folio is

A reference-board app for artists, in the spirit of PureRef and Miro: an endless canvas where you drop
images, videos and text notes, arrange them, and keep boards in folders. Boards are saved per person.
Anyone can use it as a **guest** (boards stay in their browser); signing in saves boards to a database.

- Blazor **WebAssembly Standalone**, .NET 10. Static files only. Hosted free on Cloudflare (static).
- Supabase for accounts, database and file storage. The browser talks to it directly with the public key.
- No server code of our own. Security is Row Level Security in `supabase/schema.sql`.
- The person asked for a **studio / drafting-table look**, not a generic "vibe-coded" one (see Design).

History worth knowing: it began as Blazor Web App (Server). That cannot run on Vercel, GitHub Pages or
Cloudflare's free tier, so it was switched to standalone WebAssembly. Do not suggest going back.

## Status

| Phase | Content | State |
|---|---|---|
| 1 | Shell: sidebar tree, tabs, title-block status bar, themes, preferences | done |
| 2 | Canvas: pan, zoom, select, move, resize, grid and snap, undo and redo | done |
| 3 | Image, video and text blocks, paste and drop import, inspector, context menu, rotate, crop, board rename and description | done |
| 3.1 | Live inspector numbers, text sizing rules, flip shortcuts, pause button | done |
| 4 | Guest mode (IndexedDB), sign-in and register, Supabase database and storage, guest-to-account import | done, **Supabase side never run against a real project by me** |
| 5a | Customizable controls, part a: actions and bindings in `controls.js`, `canvas.js` routed through it, no UI | done (JS tested) |
| next | Customizable controls, parts b and c (settings dialog, sync, presets); see the last section | not started |

Not built yet: share button (the tables and policies exist), cleaning up files of deleted blocks,
off-screen culling, resizing or rotating several blocks at once, board and folder delete in the UI,
folder nesting in the UI (the model supports it).

## The rules that keep this codebase working

**1. JS owns the pointer. C# owns the data.**
`wwwroot/js/canvas.js` handles pan, zoom, drag, resize, rotate, marquee, keys, paste, drop. While a gesture
runs it moves DOM elements directly (smooth), then reports the result once on release (`OnMoved`,
`OnResized`...). C# updates the model and re-renders to the same values. While a gesture runs it also
streams `OnLive` (throttled to one per frame) so the inspector numbers move too.

**2. Blazor and JS must not fight over the same DOM attributes.**
- JS may write only `left/top/width/height` on a block element during a gesture (Blazor writes the same
  properties, so they agree afterwards), and `data-playing`, `data-editing` and `src` on an `<img>`.
- JS never touches `class` or `transform` on blocks. State flows to JS through `data-*` attributes that
  Blazor renders: `data-id, data-kind, data-rot, data-crop, data-locked, data-autow, data-fixedh`.
- The `.overlay` div (selection boxes, handles, dimension lines, text editor, hidden text measurer) is
  filled by JS only. Blazor never renders children into it.
- After every Blazor render `BoardCanvas` calls `refresh()` in JS, which re-reads positions.

**3. Blocks are immutable records.** An edit replaces the block with a changed copy. `BoardSession` keeps
undo as `Edit(Removed, Added)` pairs. `ShouldRender` in `BlockHost` skips blocks whose reference is unchanged.

**4. Three ways to change a block, and when to use each**
- `Session.Update/Move/Resize/Add/Remove/Reorder`: one undo step.
- `Session.Preview(...)` then `Session.CommitPreview()`: live feedback (inspector fields, sliders) as one
  undo step. Any other edit, undo, redo or closing the tab commits a pending preview first.
- `Session.AutoSize(...)`: size corrections measured by the browser (text hugging). **Not** an undo step.

**5. Everything behind an interface.** `IBoardRepository` (guest, Supabase, and a router that picks by
sign-in state), `IMediaStore`, `IAuthService`. Components never know which one is active.

**7. Input goes through `controls.js`.** `canvas.js` never checks a key, button or modifier itself. It asks
`ctl.matchKey(e)`, `matchWheel(e)`, `matchPointer(e, context, held)` or `ctl.modifier(id, e)` and then does
the returned action. A new shortcut is one entry in `ACTIONS` plus a `case` in `canvas.js`. `setControls(json)`
(on the object `create` returns) applies a person's overrides; C# does not call it yet (part b).

**6. New kinds of block** are one folder under `BlockTypes/` (view component, optional inspector
component, `IBlockType`) plus one line in `Program.cs`. Nothing else should need touching.

## Block data (`Block.Data`, a JSON object)

Common to all kinds: `opacity` (0 to 1), `flipH`, `flipV`, `grayscale`.

| Kind | Keys |
|---|---|
| image | `mediaId, src*, thumb*, nw, nh, name, linked, cx, cy, cw, ch` (crop, fractions), `path, thumbPath` (cloud storage) |
| video | `mediaId, src*, poster*, nw, nh, duration, name, sound, path, thumbPath` |
| text | `text, size, weight, align, color, autoW, fixedH` |

`*` = runtime only. Stripped by `ForStorage()` before saving and re-added on load (fresh blob URL for guests,
signed URL for accounts). Numbers are always stored as doubles. Always validate values that end up in CSS
(`TextView` checks colour with a regex, clamps size) because shared boards mean data may not be ours.

Text sizing rules: `autoW` = box grows sideways as you type (set for notes made by double-click, cleared by
dragging a side handle or typing a width). Height is the text's height unless `fixedH` is set, in which
case it is a minimum, never less than the text needs. Width is never below the longest word. The browser
measures with a hidden element and reports `OnTextFit`.

## Files

```
Models/            Board, Folder, Block, BlockData (typed JSON access), Preferences, BoardRole
BlockTypes/        IBlockType, BlockRegistry, BlockSizing; Image/ Video/ Text/ (view + inspector + type)
Canvas/            BoardCanvas (the stage; all JS interop), BlockHost, Inspector, NumberField,
                   ContextMenu, CanvasDtos
Shell/             Sidebar tree, TabBar, StatusBar (the "title block"), PreferencesPanel,
                   AccountMenu, ImportGuestDialog, BoardDetailsPanel, NoticeHost, Icon
Layout/            MainLayout (waits for auth, prefs, boards before showing anything), AuthLayout
Pages/             Home (auto-opens a board), BoardPage, Login, Register, NotFound
Services/          WorkspaceState (tree, tabs, sessions), Boards/BoardSession (blocks, undo, autosave),
                   Guest/ (IndexedDB), Cloud/ (Supabase REST), RoutedBoardRepository, GuestImporter,
                   Theming/, NoticeService, JsonDefaults
wwwroot/js/        canvas.js, controls.js (actions, default bindings, matching; no DOM), ingest.js (import,
                   thumbnails, upload), guestdb.js, folio.js (theme, kv)
wwwroot/css/       themes.css (tokens), base.css, shell.css, canvas.css
supabase/          schema.sql: tables, grants, RLS policies, storage bucket
tools/browser-tests/   headless-Chromium tests for the JS (see Testing)
SETUP.md           how the owner connects Supabase
```

## Guests, accounts and storage

- App start: `MainLayout` awaits `Auth.InitAsync`, prefs, and the board tree, then renders. `Home` opens the
  latest board (or creates "My first board") once per start.
- **Guest**: `GuestBoardRepository` keeps folders and boards in memory and writes through to IndexedDB
  (`guestdb.js`). Blocks and media blobs live in IndexedDB too. Blob URLs die on reload, so blocks are
  re-pointed at fresh URLs by `mediaId` when a board loads. If IndexedDB is refused, it silently works from memory.
- **Account**: `SupabaseBoardRepository` talks to PostgREST with `HttpClient` (no Supabase package). Blocks
  upsert in chunks of 200 (`on_conflict=id`), load in pages of 1000. Pictures are uploaded by `ingest.js`
  (`uploadMedia`) to the private bucket `media` at `{userId}/{mediaId}/full.ext` and `thumb.webp`, then
  opened with signed URLs valid 8 hours.
- **Sign in or out**: `Workspace.FlushAllAsync()` first (save pending changes to the side they were made on),
  switch auth, then `Workspace.ResetAsync()`. After signing in, `GuestImporter` offers to copy guest boards
  across with new ids and uploads their media, then clears the guest data.
- Keys: classic `eyJ...` anon keys are also sent as Bearer when signed out; newer `sb_publishable_...` keys are
  sent only in `apikey`.
- Errors: repositories throw `SupabaseException` with a readable message; `WorkspaceState` shows it through
  `NoticeService`; `BoardSession` shows "Save failed, retrying" and keeps the work to retry.

**Lesson learned:** "permission denied for table boards" means missing `GRANT`, not RLS. New Supabase
projects do not grant table access to `authenticated` automatically. `schema.sql` now grants it. If you add a
table, add its grant and its policies in the same change.

## Design system

- Flat and technical. 1px hairlines, 2px radius, no gradients, no glows, no blur. One soft drop shadow only on popovers and menus.
- Tokens in `themes.css`: `--canvas --panel --raised --line --line-strong --ink --ink-dim --ink-faint --accent --accent-ink`.
  Four presets (Graphite default, Slate, Vellum, Blueprint) plus a free accent with a contrast warning.
  The accent is a cozy sage green (`#8fb996` on Graphite). `ThemePresets` in `Models/Preferences.cs` mirrors the CSS values: change both.
- The status bar is laid out like a drawing's **title block** (small label above value, ruled cells). Selected
  blocks get hairline **dimension lines** with end ticks. Keep these two signature details.
- Type: DIN-like stack (Barlow Semi Condensed, Bahnschrift, DIN Alternate, Segoe UI). Sentence case. No all-caps labels.
- Text contrast: use `--ink-dim` for secondary text, never `--ink-faint` for anything that must be read.

## Controls today (defaults in `wwwroot/js/controls.js`)

| Input | Action |
|---|---|
| Wheel | Zoom toward cursor |
| Middle-drag, or Space + drag | Pan |
| Ctrl + wheel | Pan up and down |
| Shift or Ctrl+Shift + wheel | Pan left and right |
| Trackpad mode (a preference) | Scroll pans, pinch (Ctrl + wheel) zooms |
| Click, Shift-click | Select, toggle |
| Drag empty space | Marquee |
| Drag block | Move (Alt flips snapping) |
| Drag handle | Resize (corners keep proportions, Shift frees) |
| Drag round handle | Rotate (Shift snaps to 15 degrees) |
| Double-click empty space | New text note |
| Double-click text, or Enter | Edit text (Ctrl+Enter saves, Esc cancels) |
| Right-click | Context menu |
| Arrows, Shift+arrows | Nudge 1 px, one grid cell |
| Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z | Undo, redo |
| Ctrl+D, Delete | Duplicate, delete |
| Ctrl+A, F, Ctrl+0 | Select all, fit, reset view |
| Shift+H, Shift+V | Flip horizontally, vertically |
| Esc | Cancel gesture, leave crop, clear selection |

Shortcut text is also written by hand in: `BoardCanvas.BuildMenu`, `Inspector.razor` titles, `README.md`, and this file.

## Testing

- **There is no .NET SDK in the sandbox.** The C# and Razor have never been compiled by me. Expect a build error
  or two per delivery and ask the owner to paste `dotnet run` output. Be extra careful with Razor syntax:
  prefer methods over lambdas with braces inside attributes, avoid `$"..."` inside `@( )`.
- The **JavaScript is tested** in headless Chromium: `tools/browser-tests/run.sh` (about 180 checks: canvas, text
  rules, import, video, guest IndexedDB incl. reload, upload against a fake network). Harness pages in
  `tools/browser-tests/pages` imitate what Blazor renders and record every call that would go to C#.
- When you change `canvas.js`, `ingest.js` or `guestdb.js`, run them and add checks for what you changed.
  Look at a screenshot for anything visual. These tests cannot cover Blazor wiring, undo through `BoardSession`,
  or Supabase. Say so honestly in the hand-off.
- Supabase has never been exercised for real (no network in the sandbox). The REST calls follow the documented API.

## Delivering changes (the owner applies them by hand)

- Hand over a zip with the files **at the zip root**, no wrapping folder (a wrapper folder once produced a
  nested `Folio\Folio\Folio` and 40 build errors).
- **Exclude** `Folio.csproj`, `Properties/`, and `wwwroot/appsettings.json` (it holds their URL and key).
- A zip cannot delete files. List every file the owner must delete by hand (a stale `Placeholder` block type once broke the build).
- Present the zip with the file tool. Keep the closing message short: what changed, what to delete, what is untested.

## How to work with this owner

- They like design questions asked **before** big features, with sensible defaults offered ("your call" is common).
- They dislike generic, glowing, "AI-looking" UI. Dark neutral, quiet, technical.
- They test by running it and sending screenshots or build logs. Respond to those directly.
- **Long single turns get cut off and need several "continue"s.** To avoid that: do one feature or tweak list per
  turn; write many files per tool call; keep explanations in the final message short; do not re-read or
  re-print large files; run the browser tests once at the end rather than repeatedly. For a big feature,
  split it ("part a: refactor, part b: UI") and say what comes next.
- Be honest about what is untested. Do not claim the C# works.

## Gotchas learned the hard way

- After a pointer press the canvas holds **pointer capture**, so `click` and `dblclick` report the canvas as
  `event.target`. Hit-test with `document.elementFromPoint` instead.
- Re-rendering an `<input type="number">` while typing must not overwrite what is typed. Raw values during live
  edits; tidy (normalize an angle, clamp) on commit.
- Short text boxes (under 40 px tall) still need their left and right handles.
- A note that grows sideways cannot wrap; switch it to wrapping when a resize starts so the preview wraps from the first move.
- `layout` sizes (`offsetWidth`, `scrollHeight`) ignore the board's zoom transform; use them for world units.
- Do not render children into JS-owned containers; do not put JS-owned elements under `.world` (Blazor owns its children).
- `Dictionary<,>.GetValueOrDefault`, `Chunk`, collection expressions (`[]`) are fine on .NET 10. Avoid `Select(Guid.Parse)` (use a lambda).

## Next feature: customizable controls

**Request (from the owner's client):** let people change the controls in the settings, so they can build a
workflow that is easy for them to follow. The owner was not sure how this works in an app like this. It is a
standard pattern, described here.

### How it works

Today every input is hard-coded in `canvas.js` (`onWheel`, `onPointerDown`, `onKeyDown`). To make controls
customizable, move from "if key is Z then undo" to **actions and bindings**:

- An **action** is something the app can do, with a stable id: `edit.undo`, `view.fit`, `block.flipH`,
  `view.zoom`, `view.pan`, `select.marquee`, `block.duplicate`...
- A **binding** says which input triggers it. Three kinds:
  - *key*: a key plus modifiers (Ctrl, Shift, Alt, Meta)
  - *wheel*: a modifier combination plus scrolling (zoom, pan up/down, pan left/right)
  - *pointer*: a mouse button (left, middle, right) plus modifiers, as a drag or a click (pan by right-drag, for instance)
- **Defaults** live in one place (a `defaults` table). A person's settings store only what they **changed**, so new
  default actions appear automatically later and "reset" just deletes the override.
- `canvas.js` asks a small `controls` module "which action does this event mean?" instead of checking keys itself.
  C# pushes the current config in with `setControls(json)`, the same way `setTrackpad` works.

### Proposed design

1. **Action registry** (`wwwroot/js/controls.js`): action id, label, group (View, Selection, Edit, Arrange, Text),
   default bindings, and which kinds of binding are allowed. Matching functions: `matchKey(e)`, `matchWheel(e)`,
   `matchPointer(e)` returning an action id or null.
2. **Store keys with `event.code`** (physical position, so it works on any keyboard layout) and show a friendly
   name through `navigator.keyboard.getLayoutMap()` where available.
3. **Settings dialog** replacing the small Preferences popover: tabs *Appearance* (current theme and accent) and
   *Controls*. Controls tab: searchable list grouped by area; each row shows its bindings as chips; "Change"
   listens for the next key, click or scroll; conflicts are detected and the person chooses *swap*, *replace* or
   *cancel*; per-row reset and "Reset all"; a warning for keys the browser reserves (Ctrl+W, Ctrl+T...) and for
   Esc, which always cancels.
4. **Presets**: "Folio default", "Trackpad" (replaces today's separate trackpad flag, keeping old saved prefs working),
   and a "PureRef-like" one if the client wants it. Plus **export and import as JSON** so a workflow can be shared.
5. **Persistence**: add `controls` to `Preferences`. Guests: localStorage (like theme). Accounts: a new
   `user_settings(user_id primary key, controls jsonb, theme jsonb)` table in `schema.sql` with its **grant and
   RLS policy**, loaded after sign-in.
6. **Everything that prints a shortcut reads from the config**: context menu labels, inspector tooltips, a help
   list. No more hand-written shortcut text.
7. Typing in a text box must never trigger shortcuts (already true: `onKeyDown` ignores nested targets).

### Build in this order (one per turn)

a. **DONE.** `controls.js` holds the registry and defaults; `canvas.js` routes through it; no UI. The 180 old
   browser checks pass unchanged, plus 85 new ones in `controls.test.mjs`.
   How matching works (keep it when building the UI): a binding is `{type:'key'|'wheel'|'pointer'|'modifier', ...}`.
   Keys: `mod` (Ctrl or Cmd) must match exactly, `shift` and `alt` are "required when set, ignored otherwise".
   Wheel and pointer: every modifier is "required when set". The most specific match wins (so Ctrl+Shift+Z is redo).
   Overrides are `{actionId: [bindings]}`; an empty list unbinds; `ui.cancel` (Esc) is `fixed`. Hold-type keys
   (`view.panHold` = Space) make a pointer binding with `hold: 'view.panHold'` match. Gesture modifiers
   (`select.add`, `snap.toggle`, `resize.free`, `rotate.snap`) are `modifier` bindings. Double-click and
   right-click are still fixed (`text.create`, `menu.open` exist only so help lists can show them).
   Known small changes from before: Ctrl+Space and Cmd+wheel no longer behave as plain Space and plain
   wheel; Cmd+wheel now counts as Ctrl+wheel. Letters follow the printed letter on any Latin layout.
   Part b still has to: send `ctl` overrides from C# (`setControls`), print shortcuts from the config
   (context menu labels in `BoardCanvas.BuildMenu`, `Inspector.razor` titles), and add right-drag pan only
   together with suppressing the context menu for that drag.
b. Settings dialog and rebinding UI with local persistence, conflict handling, reset.
c. Account sync (`user_settings` + SQL grants and policy) and presets, import and export.

### Questions to ask the owner before starting (offer defaults)

- Which controls does the client most want to change: keyboard shortcuts, mouse buttons (for example pan with
  right-drag), scroll behaviour, or all of them? (Default: all.)
- One set of controls per person, or several named **profiles** to switch between? (Default: one, plus presets.)
- Should modifier keys used while dragging (Alt for snap, Shift to free a resize) be rebindable too? (Default: yes.)
- Should "workflow" also include which panels show by default, such as the inspector? (Default: no, controls only.)

### Done means

Default behaviour unchanged with no config; any action can be rebound and the change works at once and after
a reload; conflicts cannot silently break an action; reset works; signed-in people get their controls on a new
device; browser tests cover rebinding for key, wheel and pointer bindings.
