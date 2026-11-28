namespace Folio.Models;

/// <summary>
/// Per-person settings. Stored in the browser now and in Supabase later.
/// <see cref="Accent"/> is null while the preset's own accent is in use.
/// </summary>
public sealed record Preferences(string? Preset, string? Accent, string? AccentInk, bool TrackpadMode)
{
    public static Preferences Default { get; } = new("graphite", null, null, false);
}

/// <summary>Swatch values mirror wwwroot/css/themes.css. Keep the two in sync.</summary>
public sealed record ThemePreset(string Id, string Name, string Canvas, string Panel, string Accent);

public static class ThemePresets
{
    public static IReadOnlyList<ThemePreset> All { get; } =
    [
        new("graphite", "Graphite", "#26282b", "#1f2124", "#8fb996"),
        new("slate", "Slate", "#232a33", "#1b2128", "#4cb8a8"),
        new("vellum", "Vellum", "#dcdfe3", "#eceef0", "#3f7d4e"),
        new("blueprint", "Blueprint", "#163253", "#102640", "#ffb454"),
    ];

    public static ThemePreset Default => All[0];

    public static ThemePreset? Find(string? id) => All.FirstOrDefault(p => p.Id == id);
}
