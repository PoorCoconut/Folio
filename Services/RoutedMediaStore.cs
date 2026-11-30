using Folio.Canvas;

namespace Folio.Services;

public sealed class RoutedMediaStore(IAuthService auth, GuestMediaStore guest, SupabaseMediaStore cloud) : IMediaStore
{
    public Task<MediaRef> StoreAsync(IngestItemDto item) =>
        (auth.IsSignedIn ? (IMediaStore)cloud : guest).StoreAsync(item);
}
