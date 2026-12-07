using System.Text.Json;
using Microsoft.JSInterop;

namespace Folio.Services;

/// <summary>
/// The person's changed controls (see wwwroot/js/controls.js). Only what they changed is stored, as a
/// JSON object of action id to bindings; the empty string means "all defaults". Kept in the browser's
/// localStorage for now. All the logic (describing, conflicts, resetting) lives in JavaScript and this
/// class just carries the text between the dialog, the canvas and storage.
/// </summary>
public sealed class ControlsService(IJSRuntime js)
{
    private const string StorageKey = "folio.controls";

    private IJSObjectReference? _ui;
    private Task? _init;
    private Dictionary<string, string> _labels = [];

    /// <summary>JSON text of the changed controls, or "" for defaults.</summary>
    public string Overrides { get; private set; } = "";

    public event Action? Changed;

    public async ValueTask<IJSObjectReference> ModuleAsync() =>
        _ui ??= await js.InvokeAsync<IJSObjectReference>("import", "./js/controls-ui.js");

    /// <summary>Loads the saved controls once. Safe to call from several places.</summary>
    public Task InitAsync() => _init ??= LoadAsync();

    /// <summary>Shortcut text for an action, such as "Ctrl+D". Empty if it has none.</summary>
    public string Shortcut(string actionId) => _labels.GetValueOrDefault(actionId, "");

    public async Task SetAsync(string overrides)
    {
        Overrides = overrides ?? "";
        try
        {
            if (Overrides.Length == 0) await js.InvokeVoidAsync("folio.kv.remove", StorageKey);
            else await js.InvokeVoidAsync("folio.kv.set", StorageKey, Overrides);
        }
        catch
        {
            // Storage refused: the change still applies until the page is closed.
        }

        await RefreshLabelsAsync();
        Changed?.Invoke();
    }

    private async Task LoadAsync()
    {
        try
        {
            var ui = await ModuleAsync();
            var raw = await js.InvokeAsync<string?>("folio.kv.get", StorageKey);
            Overrides = await ui.InvokeAsync<string>("sanitize", raw ?? "");
        }
        catch
        {
            Overrides = "";
        }

        await RefreshLabelsAsync();
        Changed?.Invoke();
    }

    private async Task RefreshLabelsAsync()
    {
        try
        {
            var ui = await ModuleAsync();
            var raw = await ui.InvokeAsync<string>("labels", Overrides);
            _labels = JsonSerializer.Deserialize<Dictionary<string, string>>(raw) ?? [];
        }
        catch
        {
            _labels = [];
        }
    }
}

// What controls-ui.js sends back for the Controls tab. Names match its JSON (camelCase).
public sealed record ControlChip(int Index, string Text);

public sealed record ControlRow(
    string Id, string Label, string[] Kinds, bool Rebindable, bool Changed, string Note, List<ControlChip> Bindings);

public sealed record ControlGroup(string Name, List<ControlRow> Rows);

public sealed record ControlConflict(string Id, string Label, string Text);

public sealed record ControlPlan(
    string Status, string? Overrides, string? SwapOverrides, string? Message, List<ControlConflict>? Conflicts);
