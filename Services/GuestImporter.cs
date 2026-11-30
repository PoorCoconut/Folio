using Folio.Models;

namespace Folio.Services;

/// <summary>
/// After a guest signs in, offers to copy the boards they made as a guest into their account.
/// Everything gets new ids, so importing never collides with anything already in the account.
/// </summary>
public sealed class GuestImporter(
    GuestBoardRepository guest,
    GuestStore store,
    SupabaseBoardRepository cloud,
    SupabaseMediaStore media)
{
    public bool PromptOpen { get; private set; }

    public event Action? Changed;

    /// <summary>True when the guest made something worth keeping: more than the empty starter board.</summary>
    public async Task<bool> HasGuestDataAsync()
    {
        if (!await guest.HasDataAsync()) return false;
        if ((await guest.GetFoldersAsync()).Count > 0 || (await guest.GetBoardsAsync()).Count > 1) return true;

        try
        {
            return (await guest.GetAllBlocksAsync()).Count > 0;
        }
        catch
        {
            return false;
        }
    }

    public async Task<int> CountBoardsAsync() => (await guest.GetBoardsAsync()).Count;

    public void OpenPrompt()
    {
        PromptOpen = true;
        Changed?.Invoke();
    }

    public void ClosePrompt()
    {
        PromptOpen = false;
        Changed?.Invoke();
    }

    /// <returns>How many pictures or videos could not be uploaded.</returns>
    public async Task<int> ImportAsync(Action<string>? progress = null)
    {
        var folders = (await guest.GetFoldersAsync()).ToList();
        var boards = (await guest.GetBoardsAsync()).ToList();
        var blocks = await guest.GetAllBlocksAsync();
        var failedMedia = 0;

        // Folders first, parents before their children.
        var folderMap = new Dictionary<Guid, Guid>();
        var waiting = folders.ToList();
        for (var pass = 0; waiting.Count > 0 && pass < 20; pass++)
        {
            foreach (var f in waiting.ToList())
            {
                if (f.ParentId is { } parent && !folderMap.ContainsKey(parent)) continue;
                var created = await cloud.CreateFolderAsync(f.Name, f.ParentId is { } p ? folderMap[p] : null);
                folderMap[f.Id] = created.Id;
                waiting.Remove(f);
            }
        }

        var boardMap = new Dictionary<Guid, Guid>();
        var done = 0;
        foreach (var b in boards)
        {
            progress?.Invoke($"Importing board {++done} of {boards.Count}");
            Guid? folder = b.FolderId is { } fid && folderMap.TryGetValue(fid, out var nf) ? nf : null;
            var created = await cloud.CreateBoardAsync(b.Name, folder);
            await cloud.UpdateBoardAsync(created with { View = b.View, Grid = b.Grid, Description = b.Description });
            boardMap[b.Id] = created.Id;
        }

        var uploaded = new Dictionary<string, UploadResult?>();
        foreach (var group in blocks.GroupBy(x => x.BoardId))
        {
            if (!boardMap.TryGetValue(group.Key, out var newBoard)) continue;

            var copies = new List<Block>();
            foreach (var block in group)
            {
                var copy = block with { Id = Guid.NewGuid(), BoardId = newBoard };

                if (copy.Str("mediaId") is { } mediaId && !copy.Flag("linked"))
                {
                    if (!uploaded.TryGetValue(mediaId, out var result))
                    {
                        try
                        {
                            progress?.Invoke("Uploading pictures and videos");
                            result = await store.LoadMediaAsync(mediaId) ? await media.UploadAsync(mediaId) : null;
                        }
                        catch
                        {
                            result = null;
                        }
                        uploaded[mediaId] = result;
                    }

                    if (result is null)
                    {
                        failedMedia++;
                    }
                    else
                    {
                        copy = copy.WithData("path", result.Path);
                        copy = result.ThumbPath is null ? copy : copy.WithData("thumbPath", result.ThumbPath);
                    }
                }
                copies.Add(copy);
            }
            await cloud.UpsertBlocksAsync(copies);
        }

        await store.ClearAllAsync();
        guest.Invalidate();
        return failedMedia;
    }
}
