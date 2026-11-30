using Folio.Canvas;
using Microsoft.JSInterop;

namespace Folio.Services;

public sealed record UploadResult(string Path, string? ThumbPath);

/// <summary>Uploads pictures and videos to the signed-in person's own folder in the private "media" bucket.</summary>
public sealed class SupabaseMediaStore(SupabaseApi api, IAuthService auth, IJSRuntime js) : IMediaStore
{
    private IJSObjectReference? _ingest;

    public async Task<MediaRef> StoreAsync(IngestItemDto item)
    {
        var full = item.FullUrl ?? "";
        var thumb = string.IsNullOrEmpty(item.ThumbUrl) ? full : item.ThumbUrl;
        var id = item.MediaId ?? Guid.NewGuid().ToString();

        // A link to a picture on another site has nothing to upload.
        if (item.Linked || item.MediaId is null) return new MediaRef(id, full, thumb);

        var uploaded = await UploadAsync(item.MediaId);
        return new MediaRef(id, full, thumb, uploaded?.Path, uploaded?.ThumbPath);
    }

    /// <summary>Uploads a file the browser is holding (just imported, or loaded back from guest storage).</summary>
    public async Task<UploadResult?> UploadAsync(string mediaId)
    {
        var token = await auth.GetAccessTokenAsync()
            ?? throw new SupabaseException("You are signed out. Please sign in again.", 401);
        var owner = auth.User?.Id ?? throw new SupabaseException("You are signed out. Please sign in again.", 401);

        _ingest ??= await js.InvokeAsync<IJSObjectReference>("import", "./js/ingest.js");
        try
        {
            return await _ingest.InvokeAsync<UploadResult?>("uploadMedia", mediaId,
                new { url = api.BaseUrl, anonKey = api.AnonKey, token, ownerId = owner });
        }
        catch (JSException ex)
        {
            throw new SupabaseException(ex.Message.Split('\n')[0]);
        }
    }
}
