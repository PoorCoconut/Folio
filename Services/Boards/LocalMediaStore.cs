using Folio.Canvas;

namespace Folio.Services;

/// <summary>Demo storage: the browser keeps the file and hands out blob: URLs. Lost on refresh.</summary>
public sealed class LocalMediaStore : IMediaStore
{
    public Task<MediaRef> StoreAsync(IngestItemDto item)
    {
        var full = item.FullUrl ?? "";
        var thumb = string.IsNullOrEmpty(item.ThumbUrl) ? full : item.ThumbUrl;
        return Task.FromResult(new MediaRef(item.MediaId ?? Guid.NewGuid().ToString(), full, thumb));
    }
}
