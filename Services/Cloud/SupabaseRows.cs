using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace Folio.Services;

// Shapes of the database rows, as PostgREST sends them (snake_case column names).

internal sealed class FolderRow
{
    [JsonPropertyName("id")] public Guid Id { get; set; }
    [JsonPropertyName("parent_id")] public Guid? ParentId { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("sort_order")] public int SortOrder { get; set; }
}

internal sealed class ViewRow
{
    [JsonPropertyName("x")] public double X { get; set; }
    [JsonPropertyName("y")] public double Y { get; set; }
    [JsonPropertyName("zoom")] public double Zoom { get; set; } = 1;
}

internal sealed class GridRow
{
    [JsonPropertyName("style")] public string Style { get; set; } = "dots";
    [JsonPropertyName("size")] public int Size { get; set; } = 24;
    [JsonPropertyName("snap")] public bool Snap { get; set; } = true;
}

internal sealed class BoardRow
{
    [JsonPropertyName("id")] public Guid Id { get; set; }
    [JsonPropertyName("folder_id")] public Guid? FolderId { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("description")] public string? Description { get; set; }
    [JsonPropertyName("sort_order")] public int SortOrder { get; set; }
    [JsonPropertyName("view")] public ViewRow? View { get; set; }
    [JsonPropertyName("grid")] public GridRow? Grid { get; set; }
    [JsonPropertyName("updated_at")] public DateTimeOffset UpdatedAt { get; set; }
}

internal sealed class BlockRow
{
    [JsonPropertyName("id")] public Guid Id { get; set; }
    [JsonPropertyName("board_id")] public Guid BoardId { get; set; }
    [JsonPropertyName("kind")] public string Kind { get; set; } = "";
    [JsonPropertyName("x")] public double X { get; set; }
    [JsonPropertyName("y")] public double Y { get; set; }
    [JsonPropertyName("w")] public double W { get; set; }
    [JsonPropertyName("h")] public double H { get; set; }
    [JsonPropertyName("rotation")] public double Rotation { get; set; }
    [JsonPropertyName("z")] public int Z { get; set; }
    [JsonPropertyName("locked")] public bool Locked { get; set; }
    [JsonPropertyName("data")] public JsonObject? Data { get; set; }
}
