using System.Text.Json;
using System.Text.Json.Nodes;

namespace Folio.Models;

/// <summary>
/// Typed access to <see cref="Block.Data"/>, the JSON bag that holds everything type-specific.
/// Writers return a new block (blocks are immutable) and always store numbers as doubles.
/// </summary>
public static class BlockData
{
    public static string? Str(this Block b, string key) =>
        b.Data?[key] is JsonValue v && v.TryGetValue(out string? s) ? s : null;

    public static double Num(this Block b, string key, double fallback)
    {
        if (b.Data?[key] is not JsonValue v) return fallback;
        if (v.TryGetValue(out double d)) return d;
        if (v.TryGetValue(out int i)) return i;
        if (v.TryGetValue(out long l)) return l;
        return fallback;
    }

    public static bool Flag(this Block b, string key) =>
        b.Data?[key] is JsonValue v && v.TryGetValue(out bool f) && f;

    public static Block WithData(this Block b, string key, double value) => b.SetData(key, JsonValue.Create(value));

    public static Block WithData(this Block b, string key, bool value) => b.SetData(key, JsonValue.Create(value));

    public static Block WithData(this Block b, string key, string value) => b.SetData(key, JsonValue.Create(value));

    /// <summary>
    /// Pictures and videos are found again by id (and storage path) when a board opens, with fresh URLs.
    /// The URLs a block carries while open are temporary, so they are not saved.
    /// </summary>
    public static Block ForStorage(this Block b)
    {
        if (b.Data is null || b.Str("mediaId") is null || b.Flag("linked")) return b;
        var data = (JsonObject)b.Data.DeepClone();
        data.Remove("src");
        data.Remove("thumb");
        data.Remove("poster");
        return b with { Data = data };
    }

    /// <summary>Gives an opened picture or video its working URLs.</summary>
    public static Block WithUrls(this Block b, string full, string thumb) =>
        b.Kind == BlockKinds.Video
            ? b.WithData("src", full).WithData("poster", thumb)
            : b.WithData("src", full).WithData("thumb", thumb);

    /// <summary>Stores a true flag, or removes the key when false so saved data stays tidy.</summary>
    public static Block WithFlag(this Block b, string key, bool on) =>
        on ? b.WithData(key, true) : b.WithoutData(key);

    public static Block WithoutData(this Block b, string key) => b.SetData(key, null);

    private static Block SetData(this Block b, string key, JsonNode? value)
    {
        var data = b.Data is null ? new JsonObject() : (JsonObject)b.Data.DeepClone();
        if (value is null) data.Remove(key);
        else data[key] = value;
        return b with { Data = data };
    }
}
