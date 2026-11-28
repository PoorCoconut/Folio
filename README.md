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

## Layout

- `Models/`    plain records: Board, Folder, Block, Preferences, BoardRole
- `Services/`  storage interface + in-memory demo, workspace state, theme preferences
- `Shell/`     sidebar tree, tabs, title-block status bar, preferences popover
- `Layout/`    MainLayout (the shell frame)
- `Pages/`     Home, BoardPage, NotFound
- `wwwroot/css/themes.css`  theme tokens (four presets)
