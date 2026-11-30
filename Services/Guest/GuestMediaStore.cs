using Folio.Canvas;

namespace Folio.Services;

/// <summary>Guests keep their pictures and videos in the browser, next to their boards.</summary>
public sealed class GuestMediaStore(GuestStore store) : IMediaStore
{
    public async Task<MediaRef> StoreAsync(IngestItemDto item)
    {
        var full = item.FullUrl ?? "";
        var thumb = string.IsNullOrEmpty(item.ThumbUrl) ? full : item.ThumbUrl;
        var id = item.MediaId ?? Guid.NewGuid().ToString();

        if (!item.Linked && item.MediaId is not null)
        {
            try
            {
                await store.PutMediaAsync(item.MediaId);
            }
            catch
            {
                // Could not keep it for later; it still works for this visit.
            }
        }

        return new MediaRef(id, full, thumb);
    }
}
