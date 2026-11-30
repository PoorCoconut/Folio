using Folio.Canvas;

namespace Folio.Services;

/// <summary>Where a stored image or video can be loaded from.</summary>
/// <param name="Path">Where the file lives in cloud storage. Null for guests and for linked pictures.</param>
public sealed record MediaRef(string Id, string FullUrl, string ThumbUrl, string? Path = null, string? ThumbPath = null);

/// <summary>
/// Turns a freshly imported file into something a block can point at.
/// Guests keep the file in the browser; signed-in people have it uploaded to their private storage.
/// </summary>
public interface IMediaStore
{
    Task<MediaRef> StoreAsync(IngestItemDto item);
}
