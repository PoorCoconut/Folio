using System.Text.Json;
using Folio.Models;
using Microsoft.JSInterop;

namespace Folio.Services;

/// <summary>
/// Holds the person's theme and navigation preferences. They persist in the browser's
/// localStorage and are applied to the page by wwwroot/js/folio.js (which also applies them
/// before first paint, so there is no flash of the wrong theme).
/// </summary>
public sealed class PreferencesService(IJSRuntime js)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private bool _loaded;

    public Preferences Current { get; private set; } = Preferences.Default;

    public event Action? Changed;

    public async Task InitAsync()
    {
        if (_loaded) return;
        _loaded = true;

        try
        {
            var raw = await js.InvokeAsync<string?>("folio.prefs.load");
            if (!string.IsNullOrWhiteSpace(raw))
                Current = JsonSerializer.Deserialize<Preferences>(raw, Json) ?? Preferences.Default;
        }
        catch
        {
            Current = Preferences.Default;
        }

        if (ThemePresets.Find(Current.Preset) is null)
            Current = Current with { Preset = ThemePresets.Default.Id };

        Changed?.Invoke();
    }

    public Task SetPresetAsync(string id) => UpdateAsync(Current with { Preset = id });

    public Task SetAccentAsync(string? hex) =>
        UpdateAsync(Current with { Accent = hex, AccentInk = hex is null ? null : ColorMath.InkFor(hex) });

    public Task SetTrackpadModeAsync(bool on) => UpdateAsync(Current with { TrackpadMode = on });

    private async Task UpdateAsync(Preferences next)
    {
        Current = next;
        Changed?.Invoke();
        await js.InvokeVoidAsync("folio.prefs.save", JsonSerializer.Serialize(next, Json));
    }
}
