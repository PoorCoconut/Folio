namespace Folio.Services;

/// <summary>Read from wwwroot/appsettings.json. While empty, Folio runs in demo mode.</summary>
public sealed record SupabaseOptions(string? Url, string? AnonKey)
{
    public bool IsConfigured => !string.IsNullOrWhiteSpace(Url) && !string.IsNullOrWhiteSpace(AnonKey);
}
