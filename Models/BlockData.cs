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

    public static Block WithoutData(this Block b, string key) => b.SetData(key, null);

    private static Block SetData(this Block b, string key, JsonNode? value)
    {
        var data = b.Data is null ? new JsonObject() : (JsonObject)b.Data.DeepClone();
        if (value is null) data.Remove(key);
        else data[key] = value;
        return b with { Data = data };
    }
}
