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
| Ctrl + V, or drop files | Add images and videos at the pointer |
| Paste text, or double-click empty space | Add a text block |
| Click, Shift-click | Select, add to selection |
| Drag on empty space | Marquee select |
| Drag a block | Move (Alt toggles snapping for that drag) |
| Drag a handle | Resize (corners keep proportions, Shift frees them) |
| Drag the round handle above a block | Rotate (Shift snaps to 15 degrees) |
| Double-click text, or Enter | Edit text (Ctrl+Enter or click away saves, Esc cancels) |
| Right-click | Context menu |
| Arrows, Shift + arrows | Nudge 1 px, nudge one grid cell |
| Ctrl + Z, Ctrl + Y or Ctrl + Shift + Z | Undo, redo |
| Ctrl + D, Delete | Duplicate, delete |
| Shift + H, Shift + V | Flip an image or video horizontally, vertically |
| Ctrl + A, F, Ctrl + 0 | Select all, fit view, reset view |

Select a block to open the inspector: position, size, angle, opacity, flip, order, lock,
and per-type controls (crop and grayscale for images, sound for video, font settings for text).
The pencil in the status bar renames a board and edits its description.
Trackpad mode (Preferences): scroll pans, pinch zooms.

Inspector fields and the opacity slider update the board live. Each adjustment is one undo step.

Text boxes hug their text: height always follows the content, and width never goes narrower than the
longest word. A note made by double-clicking grows sideways as you type; dragging its side handle
switches it to a fixed width that wraps.

In this demo build, imported images and videos live in the browser and are gone on refresh.

## Adding a new kind of block

1. Add a folder under `BlockTypes/` with a view component (`[Parameter] Block Block`).
2. Optionally add an inspector component (`[Parameter] InspectorContext Context`).
3. Implement `IBlockType` and register it in `Program.cs`.

## Layout

- `Models/`    plain records: Board, Folder, Block, Preferences, BoardRole
- `Services/`  storage interface + in-memory demo, workspace state, theme preferences
- `Canvas/`    BoardCanvas (the stage), BlockHost (one block)
- `BlockTypes/` registry + one folder per kind (Image, Video, Text)
- `Shell/`     sidebar tree, tabs, title-block status bar, preferences popover
- `Layout/`    MainLayout (the shell frame)
- `Pages/`     Home, BoardPage, NotFound
- `wwwroot/js/canvas.js`    pan, zoom, selection, drag, resize, rotate, crop, text editing, keys
- `wwwroot/js/ingest.js`    paste/drop import: thumbnails, video posters, size limits
- `wwwroot/css/themes.css`  theme tokens (four presets)
