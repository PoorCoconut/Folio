using System.Text.Json;
using Folio.Models;

namespace Folio.Services;

/// <summary>A signed-in person's boards, in the Supabase database (see supabase/schema.sql).</summary>
public sealed class SupabaseBoardRepository(SupabaseApi api, IAuthService auth) : IBoardRepository
{
    private const int PageSize = 1000;
    private const int UpsertChunk = 200;
    private const int DeleteChunk = 100;
    private const int SignedUrlSeconds = 8 * 60 * 60;

    private string Owner => auth.User?.Id ?? throw new SupabaseException("You are signed out. Please sign in again.", 401);

    private async Task<string> SendAsync(HttpMethod method, string path, object? json = null, string? prefer = null)
    {
        var token = await auth.GetAccessTokenAsync()
            ?? throw new SupabaseException("You are signed out. Please sign in again.", 401);
        return await api.SendAsync(api.Request(method, path, token, json, prefer));
    }

    private static T Read<T>(string body) =>
        JsonSerializer.Deserialize<T>(body, JsonDefaults.Options) ?? throw new SupabaseException("The server sent something unexpected.");

    // ---- folders and boards -----------------------------------------------------------------

    public async Task<IReadOnlyList<Folder>> GetFoldersAsync()
    {
        var body = await SendAsync(HttpMethod.Get,
            $"/rest/v1/folders?select=id,parent_id,name,sort_order&owner_id=eq.{Owner}&order=sort_order.asc");
        return Read<List<FolderRow>>(body).Select(r => new Folder(r.Id, r.ParentId, r.Name, r.SortOrder)).ToList();
    }

    public async Task<IReadOnlyList<Board>> GetBoardsAsync()
    {
        var body = await SendAsync(HttpMethod.Get,
            $"/rest/v1/boards?select=id,folder_id,name,description,sort_order,view,grid,updated_at&owner_id=eq.{Owner}&order=sort_order.asc");
        return Read<List<BoardRow>>(body).Select(ToBoard).ToList();
    }

    private static Board ToBoard(BoardRow r)
    {
        var view = r.View is null ? Viewport.Home : new Viewport(r.View.X, r.View.Y, r.View.Zoom > 0 ? r.View.Zoom : 1);
        var grid = GridSettings.Default;
        if (r.Grid is not null)
        {
            var style = Enum.TryParse<GridStyle>(r.Grid.Style, ignoreCase: true, out var s) ? s : GridStyle.Dots;
            grid = new GridSettings(style, Math.Max(1, r.Grid.Size), r.Grid.Snap);
        }
        return new Board(r.Id, r.FolderId, r.Name, r.SortOrder, view, grid, r.UpdatedAt, r.Description);
    }

    public async Task<Folder> CreateFolderAsync(string name, Guid? parentId)
    {
        var id = Guid.NewGuid();
        await SendAsync(HttpMethod.Post, "/rest/v1/folders",
            new { id, name, parent_id = parentId, sort_order = 0 }, "return=minimal");
        return new Folder(id, parentId, name, 0);
    }

    public async Task<Board> CreateBoardAsync(string name, Guid? folderId)
    {
        var id = Guid.NewGuid();
        await SendAsync(HttpMethod.Post, "/rest/v1/boards",
            new { id, name, folder_id = folderId, sort_order = 0 }, "return=minimal");
        return new Board(id, folderId, name, 0, Viewport.Home, GridSettings.Default, DateTimeOffset.UtcNow);
    }

    public Task RenameFolderAsync(Guid id, string name) =>
        SendAsync(HttpMethod.Patch, $"/rest/v1/folders?id=eq.{id}", new { name }, "return=minimal");

    public Task RenameBoardAsync(Guid id, string name) =>
        SendAsync(HttpMethod.Patch, $"/rest/v1/boards?id=eq.{id}", new { name, updated_at = DateTimeOffset.UtcNow }, "return=minimal");

    public Task UpdateBoardAsync(Board board) =>
        SendAsync(HttpMethod.Patch, $"/rest/v1/boards?id=eq.{board.Id}", new
        {
            name = board.Name,
            description = board.Description,
            folder_id = board.FolderId,
            sort_order = board.SortOrder,
            view = new { x = board.View.X, y = board.View.Y, zoom = board.View.Zoom },
            grid = new { style = board.Grid.Style.ToString().ToLowerInvariant(), size = board.Grid.Size, snap = board.Grid.Snap },
            updated_at = DateTimeOffset.UtcNow,
        }, "return=minimal");

    public Task DeleteFolderAsync(Guid id) => SendAsync(HttpMethod.Delete, $"/rest/v1/folders?id=eq.{id}");

    public Task DeleteBoardAsync(Guid id) => SendAsync(HttpMethod.Delete, $"/rest/v1/boards?id=eq.{id}");

    // ---- blocks -----------------------------------------------------------------------------

    public async Task<IReadOnlyList<Block>> GetBlocksAsync(Guid boardId)
    {
        var rows = new List<BlockRow>();
        for (var offset = 0; ; offset += PageSize)
        {
            var body = await SendAsync(HttpMethod.Get,
                $"/rest/v1/blocks?select=*&board_id=eq.{boardId}&order=z.asc&limit={PageSize}&offset={offset}");
            var page = Read<List<BlockRow>>(body);
            rows.AddRange(page);
            if (page.Count < PageSize) break;
        }

        var blocks = rows
            .Select(r => new Block(r.Id, r.BoardId, r.Kind, r.X, r.Y, r.W, r.H, r.Rotation, r.Z, r.Locked, r.Data))
            .ToList();
        return await WithSignedUrlsAsync(blocks);
    }

    public async Task UpsertBlocksAsync(IReadOnlyList<Block> blocks)
    {
        foreach (var chunk in blocks.Chunk(UpsertChunk))
        {
            var rows = chunk.Select(b => new
            {
                id = b.Id,
                board_id = b.BoardId,
                kind = b.Kind,
                x = b.X,
                y = b.Y,
                w = b.W,
                h = b.H,
                rotation = b.Rotation,
                z = b.Z,
                locked = b.Locked,
                data = Stored(b).Data,
                updated_at = DateTimeOffset.UtcNow,
            }).ToList();

            await SendAsync(HttpMethod.Post, "/rest/v1/blocks?on_conflict=id", rows, "resolution=merge-duplicates,return=minimal");
        }
    }

    public async Task DeleteBlocksAsync(IReadOnlyList<Guid> ids)
    {
        foreach (var chunk in ids.Chunk(DeleteChunk))
            await SendAsync(HttpMethod.Delete, $"/rest/v1/blocks?id=in.({string.Join(",", chunk)})");
    }

    /// <summary>Temporary picture URLs are not saved. A block with a storage path is found again by that path.</summary>
    private static Block Stored(Block b) => b.Str("path") is null ? b : b.ForStorage();

    // ---- pictures and videos live in a private bucket, so they are opened with short-lived signed links ----

    private async Task<IReadOnlyList<Block>> WithSignedUrlsAsync(List<Block> blocks)
    {
        var paths = new HashSet<string>();
        foreach (var b in blocks)
        {
            if (b.Str("path") is { } p) paths.Add(p);
            if (b.Str("thumbPath") is { } t) paths.Add(t);
        }
        if (paths.Count == 0) return blocks;

        var signed = new Dictionary<string, string>();
        foreach (var chunk in paths.Chunk(100))
        {
            var body = await SendAsync(HttpMethod.Post, "/storage/v1/object/sign/media",
                new { expiresIn = SignedUrlSeconds, paths = chunk });

            using var doc = JsonDocument.Parse(body);
            foreach (var item in doc.RootElement.EnumerateArray())
            {
                var path = item.TryGetProperty("path", out var pe) ? pe.GetString() : null;
                var url = item.TryGetProperty("signedURL", out var ue) && ue.ValueKind == JsonValueKind.String ? ue.GetString() : null;
                if (path is not null && url is not null) signed[path] = Absolute(url);
            }
        }

        return blocks.Select(b =>
        {
            if (b.Str("path") is not { } path || !signed.TryGetValue(path, out var full)) return b;
            var thumb = b.Str("thumbPath") is { } tp && signed.TryGetValue(tp, out var t) ? t : full;
            return b.WithUrls(full, thumb);
        }).ToList();
    }

    private string Absolute(string url)
    {
        if (url.StartsWith("http", StringComparison.OrdinalIgnoreCase)) return url;
        return url.StartsWith("/storage/v1", StringComparison.Ordinal)
            ? api.BaseUrl + url
            : api.BaseUrl + "/storage/v1" + url;
    }
}
