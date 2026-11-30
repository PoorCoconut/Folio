namespace Folio.Services;

public sealed record AuthUser(string Id, string Email);

public sealed record SignUpResult(string? Error, bool NeedsConfirmation);

/// <summary>Who is using Folio. Without a sign-in they are a guest, whose boards stay on this device.</summary>
public interface IAuthService
{
    /// <summary>False until a Supabase URL and key are in wwwroot/appsettings.json.</summary>
    bool IsAvailable { get; }

    bool IsSignedIn { get; }

    AuthUser? User { get; }

    event Action? Changed;

    Task InitAsync();

    /// <returns>An error message to show, or null on success.</returns>
    Task<string?> SignInAsync(string email, string password);

    Task<SignUpResult> SignUpAsync(string email, string password);

    Task SignOutAsync();

    /// <summary>A current access token, refreshed first if it is about to expire. Null when signed out.</summary>
    Task<string?> GetAccessTokenAsync();
}
