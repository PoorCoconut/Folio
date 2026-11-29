using Folio.Models;
using Microsoft.AspNetCore.Components;

namespace Folio.Services;

/// <summary>
/// The shell's shared state: the board tree, which boards are open as tabs, which tab is active,
/// the live session (blocks, undo history) of each open board, and whether the sidebar is collapsed.
/// Components listen to <see cref="Changed"/> and re-render.
/// </summary>
public sealed class WorkspaceState(IBoardRepository repo, NavigationManager nav)
{
    private readonly List<Guid> _tabs = [];
    private readonly HashSet<Guid> _expanded = [];
    private readonly Dictionary<Guid, Task<BoardSession>> _sessionTasks = new();
    private readonly Dictionary<Guid, BoardSession> _sessions = new();
    private readonly HashSet<Guid> _dirtyBoards = [];
    private List<Folder> _folders = [];
    private List<Board> _boards = [];
    private Task? _loading;
    private CancellationTokenSource? _boardSaveCts;

    public event Action? Changed;

    public IReadOnlyList<Folder> Folders => _folders;
    public IReadOnlyList<Board> Boards => _boards;

    public IReadOnlyList<Board> OpenTabs =>
        _tabs.Select(id => _boards.FirstOrDefault(b => b.Id == id)).OfType<Board>().ToList();

    public Guid? ActiveBoardId { get; private set; }

    public Board? ActiveBoard => ActiveBoardId is { } id ? _boards.FirstOrDefault(b => b.Id == id) : null;

    public BoardSession? ActiveSession =>
        ActiveBoardId is { } id && _sessions.TryGetValue(id, out var s) ? s : null;

    public bool SidebarCollapsed { get; private set; }

    public Guid? RenamingId { get; private set; }

    // ---- loading --------------------------------------------------------------------------

    public Task EnsureLoadedAsync() => _loading ??= LoadAsync();

    private async Task LoadAsync()
    {
        _folders = (await repo.GetFoldersAsync()).ToList();
        _boards = (await repo.GetBoardsAsync()).ToList();
        foreach (var f in _folders) _expanded.Add(f.Id);
        Changed?.Invoke();
    }

    // ---- sessions -------------------------------------------------------------------------

    /// <summary>The live contents of a board, loaded once and kept while its tab stays open.</summary>
    public Task<BoardSession?> GetSessionAsync(Guid id) => GetSessionCoreAsync(id);

    private async Task<BoardSession?> GetSessionCoreAsync(Guid id)
    {
        if (_boards.All(b => b.Id != id)) return null;
        if (!_sessionTasks.TryGetValue(id, out var task))
        {
            task = LoadSessionAsync(id);
            _sessionTasks[id] = task;
        }
        return await task;
    }

    private async Task<BoardSession> LoadSessionAsync(Guid id)
    {
        var session = await BoardSession.LoadAsync(id, repo);
        session.StatusChanged += OnSessionStatus;
        _sessions[id] = session;
        return session;
    }

    private void OnSessionStatus() => Changed?.Invoke();

    private void DisposeSession(Guid id)
    {
        _sessionTasks.Remove(id);
        if (_sessions.Remove(id, out var session))
        {
            session.StatusChanged -= OnSessionStatus;
            _ = session.CloseAsync();
        }
    }

    // ---- tree -----------------------------------------------------------------------------

    public IEnumerable<Folder> ChildFolders(Guid? parentId) =>
        _folders.Where(f => f.ParentId == parentId).OrderBy(f => f.SortOrder).ThenBy(f => f.Name);

    public IEnumerable<Board> BoardsIn(Guid? folderId) =>
        _boards.Where(b => b.FolderId == folderId).OrderBy(b => b.SortOrder).ThenBy(b => b.Name);

    public bool IsExpanded(Guid folderId) => _expanded.Contains(folderId);

    public void ToggleFolder(Guid folderId)
    {
        if (!_expanded.Remove(folderId)) _expanded.Add(folderId);
        Changed?.Invoke();
    }

    public void ToggleSidebar()
    {
        SidebarCollapsed = !SidebarCollapsed;
        Changed?.Invoke();
    }

    // ---- tabs -----------------------------------------------------------------------------

    /// <summary>Marks a board active and makes sure it has a tab. Does not navigate.</summary>
    public void Activate(Guid id)
    {
        if (_boards.All(b => b.Id != id))
        {
            ActiveBoardId = null;
        }
        else
        {
            if (!_tabs.Contains(id)) _tabs.Add(id);
            ActiveBoardId = id;
        }
        Changed?.Invoke();
    }

    public void Deactivate()
    {
        if (ActiveBoardId is null) return;
        ActiveBoardId = null;
        Changed?.Invoke();
    }

    public void OpenBoard(Guid id)
    {
        Activate(id);
        nav.NavigateTo($"board/{id}");
    }

    public void CloseTab(Guid id)
    {
        var index = _tabs.IndexOf(id);
        if (index < 0) return;
        _tabs.RemoveAt(index);
        DisposeSession(id);

        if (ActiveBoardId == id)
        {
            if (_tabs.Count > 0)
            {
                OpenBoard(_tabs[Math.Min(index, _tabs.Count - 1)]);
                return;
            }
            ActiveBoardId = null;
            nav.NavigateTo("");
        }
        Changed?.Invoke();
    }

    // ---- create and rename ----------------------------------------------------------------

    public async Task CreateBoardAsync(Guid? folderId)
    {
        var board = await repo.CreateBoardAsync("Untitled board", folderId);
        _boards.Add(board);
        if (folderId is { } fid) _expanded.Add(fid);
        RenamingId = board.Id;
        OpenBoard(board.Id);
    }

    public async Task CreateFolderAsync(Guid? parentId)
    {
        var folder = await repo.CreateFolderAsync("New folder", parentId);
        _folders.Add(folder);
        _expanded.Add(folder.Id);
        if (parentId is { } pid) _expanded.Add(pid);
        RenamingId = folder.Id;
        Changed?.Invoke();
    }

    public void BeginRename(Guid id)
    {
        RenamingId = id;
        Changed?.Invoke();
    }

    public void CancelRename()
    {
        RenamingId = null;
        Changed?.Invoke();
    }

    public async Task CommitRenameAsync(Guid id, string name)
    {
        name = name.Trim();
        RenamingId = null;

        if (name.Length > 0)
        {
            var fi = _folders.FindIndex(f => f.Id == id);
            if (fi >= 0)
            {
                if (_folders[fi].Name != name)
                {
                    _folders[fi] = _folders[fi] with { Name = name };
                    await repo.RenameFolderAsync(id, name);
                }
            }
            else
            {
                var bi = _boards.FindIndex(b => b.Id == id);
                if (bi >= 0 && _boards[bi].Name != name)
                {
                    _boards[bi] = _boards[bi] with { Name = name, UpdatedAt = DateTimeOffset.UtcNow };
                    await repo.RenameBoardAsync(id, name);
                }
            }
        }

        Changed?.Invoke();
    }

    // ---- board settings -------------------------------------------------------------------

    public async Task UpdateBoardDetailsAsync(Guid id, string name, string? description)
    {
        var i = _boards.FindIndex(b => b.Id == id);
        if (i < 0) return;

        name = name.Trim();
        if (name.Length == 0) name = _boards[i].Name;
        description = string.IsNullOrWhiteSpace(description) ? null : description.Trim();
        if (_boards[i].Name == name && _boards[i].Description == description) return;

        var next = _boards[i] with { Name = name, Description = description, UpdatedAt = DateTimeOffset.UtcNow };
        _boards[i] = next;
        Changed?.Invoke();
        await repo.UpdateBoardAsync(next);
    }

    public Task SetGridStyleAsync(GridStyle style) =>
        UpdateActiveGridAsync(g => g with { Style = style });

    public Task SetSnapAsync(bool snap) =>
        UpdateActiveGridAsync(g => g with { Snap = snap });

    private async Task UpdateActiveGridAsync(Func<GridSettings, GridSettings> change)
    {
        if (ActiveBoardId is not { } id) return;
        var i = _boards.FindIndex(b => b.Id == id);
        if (i < 0) return;

        var next = _boards[i] with { Grid = change(_boards[i].Grid) };
        _boards[i] = next;
        Changed?.Invoke();
        await repo.UpdateBoardAsync(next);
    }

    /// <summary>
    /// Remembers where a board was panned and zoomed to. Saved quietly after a pause and
    /// deliberately does not raise <see cref="Changed"/>, since panning must not re-render the shell.
    /// </summary>
    public void SetView(Guid id, Viewport view)
    {
        var i = _boards.FindIndex(b => b.Id == id);
        if (i < 0) return;

        _boards[i] = _boards[i] with { View = view };
        _dirtyBoards.Add(id);

        _boardSaveCts?.Cancel();
        _boardSaveCts = new CancellationTokenSource();
        _ = SaveBoardsLaterAsync(_boardSaveCts.Token);
    }

    private async Task SaveBoardsLaterAsync(CancellationToken ct)
    {
        try
        {
            await Task.Delay(800, ct);
        }
        catch (OperationCanceledException)
        {
            return;
        }

        var ids = _dirtyBoards.ToList();
        _dirtyBoards.Clear();
        foreach (var id in ids)
        {
            var board = _boards.FirstOrDefault(b => b.Id == id);
            if (board is not null) await repo.UpdateBoardAsync(board);
        }
    }
}
