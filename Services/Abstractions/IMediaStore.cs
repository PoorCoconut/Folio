using Folio.Canvas;

namespace Folio.Services;

/// <summary>Where a stored image or video can be loaded from.</summary>
public sealed record MediaRef(string Id, string FullUrl, string ThumbUrl);

/// <summary>
/// Turns a freshly imported file into something a block can point at.
/// The demo version keeps the file in the browser; the Supabase version uploads it to Storage.
/// </summary>
public interface IMediaStore
{
    Task<MediaRef> StoreAsync(IngestItemDto item);
}
