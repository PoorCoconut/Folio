using Folio.Models;

namespace Folio.Services;

/// <summary>
/// A guest's boards. They live in memory while the page is open and are written straight through to
/// the browser's IndexedDB, so they are still there next visit. If the browser refuses to store them
/// (some private windows do), Folio keeps working and the boards last until the page closes.
/// </summary>
public sealed class GuestBoardRepository(GuestStore store) : IBoardRepository
{
    private readonly List<Folder> _folders = [];
    private readonly List<Board> _boards = [];
    private Task? _loading;

    private Task EnsureLoadedAsync() => _loading ??= LoadAsync();

    private async Task LoadAsync()
    {
        try
        {
            _folders.AddRange(await store.GetAllAsync<Folder>("folders"));
            _boards.AddRange(await store.GetAllAsync<Board>("boards"));
        }
        catch
        {
            // Storage is unavailable: this visit works from memory only.
        }
    }

    /// <summary>Forget what was loaded, so the next read starts again from the browser's storage.</summary>
    public void Invalidate()
    {
        _loading = null;
        _folders.Clear();
        _boards.Clear();
    }

    public async Task<bool> HasDataAsync()
    {
        await EnsureLoadedAsync();
        return _folders.Count > 0 || _boards.Count > 0;
    }

    private static async Task Quietly(Func<Task> action)
    {
        try
        {
            await action();
        }
        catch
        {
            // Writing to browser storage failed. The change is still in memory for this visit.
        }
    }

    // ---- folders and boards -----------------------------------------------------------------

    public async Task<IReadOnlyList<Folder>> GetFoldersAsync()
    {
        await EnsureLoadedAsync();
        return _folders.ToList();
    }

    public async Task<IReadOnlyList<Board>> GetBoardsAsync()
    {
        await EnsureLoadedAsync();
        return _boards.ToList();
    }

    public async Task<Folder> CreateFolderAsync(string name, Guid? parentId)
    {
        await EnsureLoadedAsync();
        var folder = new Folder(Guid.NewGuid(), parentId, name, _folders.Count(f => f.ParentId == parentId));
        _folders.Add(folder);
        await Quietly(() => store.PutAsync("folders", folder));
        return folder;
    }

    public async Task<Board> CreateBoardAsync(string name, Guid? folderId)
    {
        await EnsureLoadedAsync();
        var board = new Board(Guid.NewGuid(), folderId, name, _boards.Count(b => b.FolderId == folderId),
            Viewport.Home, GridSettings.Default, DateTimeOffset.UtcNow);
        _boards.Add(board);
        await Quietly(() => store.PutAsync("boards", board));
        return board;
    }

    public async Task RenameFolderAsync(Guid id, string name)
    {
        await EnsureLoadedAsync();
        var i = _folders.FindIndex(f => f.Id == id);
        if (i < 0) return;
        _folders[i] = _folders[i] with { Name = name };
        var saved = _folders[i];
        await Quietly(() => store.PutAsync("folders", saved));
    }

    public async Task RenameBoardAsync(Guid id, string name)
    {
        await EnsureLoadedAsync();
        var i = _boards.FindIndex(b => b.Id == id);
        if (i < 0) return;
        _boards[i] = _boards[i] with { Name = name, UpdatedAt = DateTimeOffset.UtcNow };
        var saved = _boards[i];
        await Quietly(() => store.PutAsync("boards", saved));
    }

    public async Task UpdateBoardAsync(Board board)
    {
        await EnsureLoadedAsync();
        var i = _boards.FindIndex(b => b.Id == board.Id);
        if (i < 0) return;
        _boards[i] = board with { UpdatedAt = DateTimeOffset.UtcNow };
        var saved = _boards[i];
        await Quietly(() => store.PutAsync("boards", saved));
    }

    public async Task DeleteFolderAsync(Guid id)
    {
        await EnsureLoadedAsync();
        _folders.RemoveAll(f => f.Id == id);
        await Quietly(() => store.RemoveManyAsync("folders", [id]));
    }

    public async Task DeleteBoardAsync(Guid id)
    {
        await EnsureLoadedAsync();
        _boards.RemoveAll(b => b.Id == id);
        await Quietly(async () =>
        {
            await store.RemoveManyAsync("boards", [id]);
            await store.RemoveBlocksOfBoardAsync(id);
        });
    }

    // ---- blocks -----------------------------------------------------------------------------

    public async Task<IReadOnlyList<Block>> GetBlocksAsync(Guid boardId)
    {
        List<Block> blocks;
        try
        {
            blocks = await store.GetBlocksAsync<Block>(boardId);
        }
        catch
        {
            return [];
        }
        return await WithMediaUrlsAsync(blocks);
    }

    /// <summary>Every block of every board, for importing a guest's work into an account.</summary>
    public async Task<IReadOnlyList<Block>> GetAllBlocksAsync() => await store.GetAllAsync<Block>("blocks");

    public async Task UpsertBlocksAsync(IReadOnlyList<Block> blocks) =>
        await Quietly(() => store.PutManyAsync("blocks", blocks.Select(b => b.ForStorage()).ToList()));

    public async Task DeleteBlocksAsync(IReadOnlyList<Guid> ids) =>
        await Quietly(() => store.RemoveManyAsync("blocks", ids));

    /// <summary>Pictures from an earlier visit have dead blob: URLs, so give them fresh ones.</summary>
    private async Task<IReadOnlyList<Block>> WithMediaUrlsAsync(List<Block> blocks)
    {
        var ids = blocks.Select(b => b.Str("mediaId")).OfType<string>().Distinct().ToList();
        if (ids.Count == 0) return blocks;

        Dictionary<string, MediaUrls> urls;
        try
        {
            urls = await store.MediaUrlsAsync(ids);
        }
        catch
        {
            return blocks;
        }

        return blocks
            .Select(b => b.Str("mediaId") is { } id && !b.Flag("linked") && urls.TryGetValue(id, out var u)
                ? b.WithUrls(u.Full, u.Thumb)
                : b)
            .ToList();
    }
}
