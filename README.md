# Folio

Reference boards for artists. Blazor WebAssembly (standalone), .NET 10.

## Run

    dotnet run

## Connect Supabase (later)

Open `wwwroot/appsettings.json` and paste the two values from
Supabase > Project Settings > API:

    "Supabase": { "Url": "https://xxxx.supabase.co", "AnonKey": "eyJ..." }

Only the public anon key goes here. Row Level Security protects the data.
While both are empty, Folio runs in demo mode with in-memory sample boards.

## Using the canvas

| Input | Action |
|---|---|
| Wheel | Zoom toward the cursor |
| Middle-drag, or Space + drag | Pan |
| Ctrl + wheel | Pan up and down |
| Shift (or Ctrl + Shift) + wheel | Pan left and right |
| Click, Shift-click | Select, add to selection |
| Drag on empty space | Marquee select |
| Drag a block | Move (Alt toggles snapping for that drag) |
| Drag a handle | Resize (corners keep proportions, Shift frees them) |
| Arrows, Shift + arrows | Nudge 1 px, nudge one grid cell |
| Ctrl + Z, Ctrl + Y or Ctrl + Shift + Z | Undo, redo |
| Ctrl + D, Delete | Duplicate, delete |
| Ctrl + A, F, Ctrl + 0 | Select all, fit view, reset view |
| Double-click empty space | Add a sample block (temporary, until phase 3) |

Trackpad mode (Preferences): scroll pans, pinch zooms.

## Layout

- `Models/`    plain records: Board, Folder, Block, Preferences, BoardRole
- `Services/`  storage interface + in-memory demo, workspace state, theme preferences
- `Canvas/`    BoardCanvas (the stage), BlockHost (one block)
- `BlockTypes/` registry + one folder per kind of block
- `Shell/`     sidebar tree, tabs, title-block status bar, preferences popover
- `Layout/`    MainLayout (the shell frame)
- `Pages/`     Home, BoardPage, NotFound
- `wwwroot/js/canvas.js`    pan, zoom, selection, drag, resize, keys
- `wwwroot/css/themes.css`  theme tokens (four presets)
