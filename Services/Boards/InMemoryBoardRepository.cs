using System.Text.Json.Nodes;
using Folio.Models;

namespace Folio.Services;

/// <summary>Demo storage. Everything is lost on refresh, which the status bar says out loud.</summary>
public sealed class InMemoryBoardRepository : IBoardRepository
{
    private readonly List<Folder> _folders = [];
    private readonly List<Board> _boards = [];
    private readonly List<Block> _blocks = [];

    public InMemoryBoardRepository()
    {
        var characters = new Folder(Guid.NewGuid(), null, "Characters", 0);
        var environments = new Folder(Guid.NewGuid(), null, "Environments", 1);
        _folders.AddRange([characters, environments]);

        _boards.AddRange(
        [
            NewBoard("Fox in red hoodie", characters.Id, 0),
            NewBoard("Rabbit concept", characters.Id, 1),
            NewBoard("Forest canopy", environments.Id, 0),
            NewBoard("Scratch", null, 0),
        ]);

        // A few labels on the first board so the canvas has something to show.
        var first = _boards[0].Id;
        _boards[0] = _boards[0] with { Description = "Reference pass for the red hoodie fox" };
        _blocks.AddRange(
        [
            Label(first, "Main concept", 80, 80, 36, 0),
            Label(first, "Style guide", 80, 200, 28, 1),
            Label(first, "Posing", 80, 300, 28, 2),
        ]);
    }

    private static Block Label(Guid boardId, string text, double x, double y, double size, int z) =>
        new(Guid.NewGuid(), boardId, BlockKinds.Text, x, y, 320, Math.Ceiling(size * 1.3), 0, z, false,
            new JsonObject { ["text"] = text, ["size"] = size, ["autoW"] = true });

    private static Board NewBoard(string name, Guid? folderId, int sort) =>
        new(Guid.NewGuid(), folderId, name, sort, Viewport.Home, GridSettings.Default, DateTimeOffset.UtcNow);

    public Task<IReadOnlyList<Folder>> GetFoldersAsync() => Task.FromResult<IReadOnlyList<Folder>>(_folders.ToList());

    public Task<IReadOnlyList<Board>> GetBoardsAsync() => Task.FromResult<IReadOnlyList<Board>>(_boards.ToList());

    public Task<Folder> CreateFolderAsync(string name, Guid? parentId)
    {
        var folder = new Folder(Guid.NewGuid(), parentId, name, _folders.Count(f => f.ParentId == parentId));
        _folders.Add(folder);
        return Task.FromResult(folder);
    }

    public Task<Board> CreateBoardAsync(string name, Guid? folderId)
    {
        var board = NewBoard(name, folderId, _boards.Count(b => b.FolderId == folderId));
        _boards.Add(board);
        return Task.FromResult(board);
    }

    public Task RenameFolderAsync(Guid id, string name)
    {
        var i = _folders.FindIndex(f => f.Id == id);
        if (i >= 0) _folders[i] = _folders[i] with { Name = name };
        return Task.CompletedTask;
    }

    public Task RenameBoardAsync(Guid id, string name)
    {
        var i = _boards.FindIndex(b => b.Id == id);
        if (i >= 0) _boards[i] = _boards[i] with { Name = name, UpdatedAt = DateTimeOffset.UtcNow };
        return Task.CompletedTask;
    }

    public Task UpdateBoardAsync(Board board)
    {
        var i = _boards.FindIndex(b => b.Id == board.Id);
        if (i >= 0) _boards[i] = board with { UpdatedAt = DateTimeOffset.UtcNow };
        return Task.CompletedTask;
    }

    public Task<IReadOnlyList<Block>> GetBlocksAsync(Guid boardId) =>
        Task.FromResult<IReadOnlyList<Block>>(_blocks.Where(b => b.BoardId == boardId).ToList());

    public Task UpsertBlocksAsync(IReadOnlyList<Block> blocks)
    {
        foreach (var block in blocks)
        {
            var i = _blocks.FindIndex(b => b.Id == block.Id);
            if (i >= 0) _blocks[i] = block;
            else _blocks.Add(block);
        }
        return Task.CompletedTask;
    }

    public Task DeleteBlocksAsync(IReadOnlyList<Guid> ids)
    {
        _blocks.RemoveAll(b => ids.Contains(b.Id));
        return Task.CompletedTask;
    }

    public Task DeleteFolderAsync(Guid id)
    {
        _folders.RemoveAll(f => f.Id == id);
        return Task.CompletedTask;
    }

    public Task DeleteBoardAsync(Guid id)
    {
        _boards.RemoveAll(b => b.Id == id);
        _blocks.RemoveAll(b => b.BoardId == id);
        return Task.CompletedTask;
    }
}
