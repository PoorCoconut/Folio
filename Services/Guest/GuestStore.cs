using System.Text.Json;
using Microsoft.JSInterop;

namespace Folio.Services;

/// <summary>Talks to wwwroot/js/guestdb.js: the guest's boards, kept in this browser's IndexedDB.</summary>
public sealed class GuestStore(IJSRuntime js)
{
    private IJSObjectReference? _module;

    private async ValueTask<IJSObjectReference> ModuleAsync() =>
        _module ??= await js.InvokeAsync<IJSObjectReference>("import", "./js/guestdb.js");

    public async Task<bool> IsAvailableAsync()
    {
        try
        {
            return await (await ModuleAsync()).InvokeAsync<bool>("isAvailable");
        }
        catch
        {
            return false;
        }
    }

    public async Task<List<T>> GetAllAsync<T>(string store)
    {
        var json = await (await ModuleAsync()).InvokeAsync<string>("getAll", store);
        return JsonSerializer.Deserialize<List<T>>(json, JsonDefaults.Options) ?? [];
    }

    public async Task<List<T>> GetBlocksAsync<T>(Guid boardId)
    {
        var json = await (await ModuleAsync()).InvokeAsync<string>("getBlocks", boardId.ToString());
        return JsonSerializer.Deserialize<List<T>>(json, JsonDefaults.Options) ?? [];
    }

    public async Task PutAsync<T>(string store, T value) =>
        await (await ModuleAsync()).InvokeVoidAsync("put", store, JsonSerializer.Serialize(value, JsonDefaults.Options));

    public async Task PutManyAsync<T>(string store, IReadOnlyCollection<T> values)
    {
        if (values.Count == 0) return;
        await (await ModuleAsync()).InvokeVoidAsync("putMany", store, JsonSerializer.Serialize(values, JsonDefaults.Options));
    }

    public async Task RemoveManyAsync(string store, IReadOnlyCollection<Guid> ids)
    {
        if (ids.Count == 0) return;
        await (await ModuleAsync()).InvokeVoidAsync("removeMany", store, JsonSerializer.Serialize(ids.Select(i => i.ToString())));
    }

    public async Task RemoveBlocksOfBoardAsync(Guid boardId) =>
        await (await ModuleAsync()).InvokeVoidAsync("removeBlocksOfBoard", boardId.ToString());

    public async Task ClearAllAsync() => await (await ModuleAsync()).InvokeVoidAsync("clearAll");

    public async Task<bool> PutMediaAsync(string mediaId) =>
        await (await ModuleAsync()).InvokeAsync<bool>("putMedia", mediaId);

    public async Task<bool> LoadMediaAsync(string mediaId) =>
        await (await ModuleAsync()).InvokeAsync<bool>("loadMedia", mediaId);

    public async Task<Dictionary<string, MediaUrls>> MediaUrlsAsync(IReadOnlyCollection<string> ids)
    {
        if (ids.Count == 0) return [];
        var json = await (await ModuleAsync()).InvokeAsync<string>("mediaUrls", JsonSerializer.Serialize(ids));
        return JsonSerializer.Deserialize<Dictionary<string, MediaUrls>>(json, JsonDefaults.Options) ?? [];
    }
}

public sealed record MediaUrls(string Full, string Thumb);
