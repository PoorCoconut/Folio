using Folio.Models;

namespace Folio.Services;

public enum SaveState { Idle, Pending, Saving, Saved, Failed }

public enum ReorderOp { Front, Forward, Backward, Back }

/// <summary>
/// The live contents of one open board: its blocks, the undo/redo history, and autosave.
/// Every change is an <see cref="Edit"/> (blocks removed, blocks added). A move is "remove the old
/// block, add the new one", a delete is "remove", a paste is "add". One shape covers undo for all.
/// </summary>
public sealed class BoardSession
{
    private const int HistoryLimit = 200;
    private const int SaveDelayMs = 800;

    private sealed record Edit(IReadOnlyList<Block> Removed, IReadOnlyList<Block> Added);

    private readonly IBoardRepository _repo;
    private readonly Dictionary<Guid, Block> _blocks = new();
    private readonly Dictionary<Guid, Block> _dirty = new();
    private readonly HashSet<Guid> _deleted = new();
    private readonly List<Edit> _undo = [];
    private readonly List<Edit> _redo = [];
    private List<Block>? _sorted;
    private CancellationTokenSource? _saveCts;
    private Dictionary<Guid, Block>? _previewBase;

    private BoardSession(Guid boardId, IBoardRepository repo, IEnumerable<Block> blocks)
    {
        BoardId = boardId;
        _repo = repo;
        foreach (var b in blocks) _blocks[b.Id] = b;
    }

    public static async Task<BoardSession> LoadAsync(Guid boardId, IBoardRepository repo) =>
        new(boardId, repo, await repo.GetBlocksAsync(boardId));

    public Guid BoardId { get; }

    public SaveState State { get; private set; } = SaveState.Idle;

    /// <summary>Raised whenever blocks change, including by undo and redo.</summary>
    public event Action? Changed;

    public event Action? StatusChanged;

    public bool CanUndo => _undo.Count > 0;
    public bool CanRedo => _redo.Count > 0;

    /// <summary>Blocks in paint order (lowest Z first).</summary>
    public IReadOnlyList<Block> Blocks =>
        _sorted ??= _blocks.Values.OrderBy(b => b.Z).ThenBy(b => b.Id).ToList();

    public int NextZ => _blocks.Count == 0 ? 0 : _blocks.Values.Max(b => b.Z) + 1;

    public Block? Get(Guid id) => _blocks.GetValueOrDefault(id);

    // ---- edits ------------------------------------------------------------------------------

    public void Move(IEnumerable<(Guid Id, double X, double Y)> moves)
    {
        var before = new List<Block>();
        var after = new List<Block>();
        foreach (var (id, x, y) in moves)
        {
            if (!_blocks.TryGetValue(id, out var b) || b.Locked) continue;
            if (b.X == x && b.Y == y) continue;
            before.Add(b);
            after.Add(b with { X = x, Y = y });
        }
        Apply(before, after);
    }

    public void Resize(IEnumerable<(Guid Id, double X, double Y, double W, double H)> rects)
    {
        var before = new List<Block>();
        var after = new List<Block>();
        foreach (var (id, x, y, w, h) in rects)
        {
            if (!_blocks.TryGetValue(id, out var b) || b.Locked) continue;
            if (b.X == x && b.Y == y && b.W == w && b.H == h) continue;
            before.Add(b);
            after.Add(b with { X = x, Y = y, W = Math.Max(1, w), H = Math.Max(1, h) });
        }
        Apply(before, after);
    }

    /// <summary>
    /// Changes blocks in one undoable step. Unlike <see cref="Move"/> this ignores the lock, so the
    /// inspector can unlock a block and edit its properties.
    /// </summary>
    public void Update(IEnumerable<Guid> ids, Func<Block, Block> change)
    {
        var before = new List<Block>();
        var after = new List<Block>();
        foreach (var id in ids)
        {
            if (!_blocks.TryGetValue(id, out var b)) continue;
            var next = change(b);
            if (ReferenceEquals(next, b)) continue;
            before.Add(b);
            after.Add(next);
        }
        Apply(before, after);
    }

    /// <summary>Changes the paint order of the given blocks relative to the rest.</summary>
    public void Reorder(IEnumerable<Guid> ids, ReorderOp op)
    {
        var chosen = ids.ToHashSet();
        var order = Blocks.ToList();
        if (order.Count < 2 || !order.Any(b => chosen.Contains(b.Id))) return;

        switch (op)
        {
            case ReorderOp.Front:
                order = order.Where(b => !chosen.Contains(b.Id)).Concat(order.Where(b => chosen.Contains(b.Id))).ToList();
                break;
            case ReorderOp.Back:
                order = order.Where(b => chosen.Contains(b.Id)).Concat(order.Where(b => !chosen.Contains(b.Id))).ToList();
                break;
            case ReorderOp.Forward:
                for (var i = order.Count - 2; i >= 0; i--)
                    if (chosen.Contains(order[i].Id) && !chosen.Contains(order[i + 1].Id))
                        (order[i], order[i + 1]) = (order[i + 1], order[i]);
                break;
            case ReorderOp.Backward:
                for (var i = 1; i < order.Count; i++)
                    if (chosen.Contains(order[i].Id) && !chosen.Contains(order[i - 1].Id))
                        (order[i], order[i - 1]) = (order[i - 1], order[i]);
                break;
        }

        var before = new List<Block>();
        var after = new List<Block>();
        for (var i = 0; i < order.Count; i++)
        {
            if (order[i].Z == i) continue;
            before.Add(_blocks[order[i].Id]);
            after.Add(order[i] with { Z = i });
        }
        Apply(before, after);
    }

    /// <summary>
    /// Shows a change straight away without recording it. Call repeatedly while a slider or number
    /// field is being adjusted, then <see cref="CommitPreview"/> once to make it a single undo step.
    /// </summary>
    public void Preview(IEnumerable<Guid> ids, Func<Block, Block> change)
    {
        var changed = false;
        foreach (var id in ids)
        {
            if (!_blocks.TryGetValue(id, out var b)) continue;
            var next = change(b);
            if (next == b) continue;

            _previewBase ??= new Dictionary<Guid, Block>();
            _previewBase.TryAdd(id, b);
            _blocks[id] = next;
            changed = true;
        }

        if (!changed) return;
        _sorted = null;
        Changed?.Invoke();
    }

    /// <summary>Turns whatever <see cref="Preview"/> has shown into one undoable edit.</summary>
    public void CommitPreview()
    {
        if (_previewBase is null) return;
        var original = _previewBase;
        _previewBase = null;

        var before = new List<Block>();
        var after = new List<Block>();
        foreach (var (id, was) in original)
        {
            if (!_blocks.TryGetValue(id, out var now) || now == was) continue;
            before.Add(was);
            after.Add(now);
        }
        if (before.Count == 0) return;

        var edit = new Edit(before, after);
        _undo.Add(edit);
        if (_undo.Count > HistoryLimit) _undo.RemoveAt(0);
        _redo.Clear();
        AfterChange(edit);
    }

    /// <summary>
    /// Adjusts block sizes that the browser measured (text hugging its content). Not an undo step:
    /// it is a consequence of the content, so it follows undo and redo by itself.
    /// </summary>
    public void AutoSize(IEnumerable<(Guid Id, double W, double H)> sizes)
    {
        var changed = false;
        foreach (var (id, w, h) in sizes)
        {
            if (!_blocks.TryGetValue(id, out var b)) continue;
            if (Math.Abs(b.W - w) < 0.5 && Math.Abs(b.H - h) < 0.5) continue;

            var next = b with { W = w, H = h };
            _blocks[id] = next;
            _dirty[id] = next;
            _deleted.Remove(id);
            changed = true;
        }

        if (!changed) return;
        _sorted = null;
        Changed?.Invoke();
        ScheduleSave();
    }

    public void Add(IEnumerable<Block> blocks) => Apply([], blocks.ToList());

    public void Remove(IEnumerable<Guid> ids)
    {
        var gone = ids.Select(Get).OfType<Block>().ToList();
        Apply(gone, []);
    }

    public IReadOnlyList<Block> Duplicate(IEnumerable<Guid> ids, double offset)
    {
        var source = ids.Select(Get).OfType<Block>().OrderBy(b => b.Z).ToList();
        var z = NextZ;
        var copies = source
            .Select(b => b with { Id = Guid.NewGuid(), X = b.X + offset, Y = b.Y + offset, Z = z++, Locked = false })
            .ToList();
        Apply([], copies);
        return copies;
    }

    public bool Undo()
    {
        CommitPreview();
        if (_undo.Count == 0) return false;
        var edit = _undo[^1];
        _undo.RemoveAt(_undo.Count - 1);
        Run(edit, forward: false);
        _redo.Add(edit);
        AfterChange(edit);
        return true;
    }

    public bool Redo()
    {
        CommitPreview();
        if (_redo.Count == 0) return false;
        var edit = _redo[^1];
        _redo.RemoveAt(_redo.Count - 1);
        Run(edit, forward: true);
        _undo.Add(edit);
        AfterChange(edit);
        return true;
    }

    private void Apply(IReadOnlyList<Block> removed, IReadOnlyList<Block> added)
    {
        CommitPreview();
        if (removed.Count == 0 && added.Count == 0) return;

        var edit = new Edit(removed, added);
        Run(edit, forward: true);
        _undo.Add(edit);
        if (_undo.Count > HistoryLimit) _undo.RemoveAt(0);
        _redo.Clear();
        AfterChange(edit);
    }

    private void Run(Edit edit, bool forward)
    {
        var remove = forward ? edit.Removed : edit.Added;
        var add = forward ? edit.Added : edit.Removed;
        foreach (var b in remove) _blocks.Remove(b.Id);
        foreach (var b in add) _blocks[b.Id] = b;
    }

    private void AfterChange(Edit edit)
    {
        foreach (var id in edit.Removed.Concat(edit.Added).Select(b => b.Id).Distinct())
        {
            if (_blocks.TryGetValue(id, out var block))
            {
                _dirty[id] = block;
                _deleted.Remove(id);
            }
            else
            {
                _dirty.Remove(id);
                _deleted.Add(id);
            }
        }

        _sorted = null;
        Changed?.Invoke();
        ScheduleSave();
    }

    // ---- autosave ---------------------------------------------------------------------------

    private void ScheduleSave()
    {
        SetState(SaveState.Pending);
        _saveCts?.Cancel();
        _saveCts = new CancellationTokenSource();
        _ = SaveAfterDelayAsync(_saveCts.Token);
    }

    private async Task SaveAfterDelayAsync(CancellationToken ct)
    {
        try
        {
            await Task.Delay(SaveDelayMs, ct);
        }
        catch (OperationCanceledException)
        {
            return;
        }
        await FlushAsync();
    }

    public async Task FlushAsync()
    {
        if (_dirty.Count == 0 && _deleted.Count == 0) return;

        var upserts = _dirty.Values.ToList();
        var deletes = _deleted.ToList();
        _dirty.Clear();
        _deleted.Clear();
        SetState(SaveState.Saving);

        try
        {
            if (upserts.Count > 0) await _repo.UpsertBlocksAsync(upserts);
            if (deletes.Count > 0) await _repo.DeleteBlocksAsync(deletes);
            SetState(_dirty.Count > 0 || _deleted.Count > 0 ? SaveState.Pending : SaveState.Saved);
        }
        catch
        {
            // Put the work back so the next flush retries it, without overwriting newer edits.
            foreach (var b in upserts) _dirty.TryAdd(b.Id, b);
            foreach (var id in deletes) if (!_blocks.ContainsKey(id)) _deleted.Add(id);
            SetState(SaveState.Failed);
        }
    }

    /// <summary>Called when the tab closes: stop waiting and save now.</summary>
    public async Task CloseAsync()
    {
        CommitPreview();
        _saveCts?.Cancel();
        await FlushAsync();
    }

    private void SetState(SaveState state)
    {
        if (State == state) return;
        State = state;
        StatusChanged?.Invoke();
    }
}
