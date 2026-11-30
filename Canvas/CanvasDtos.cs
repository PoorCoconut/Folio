namespace Folio.Canvas;

/// <summary>Sent from canvas.js when a drag finishes. Ids are block Guids as strings.</summary>
public sealed record MoveDto(string Id, double X, double Y);

/// <summary>Sent from canvas.js when a resize finishes.</summary>
public sealed record RectDto(string Id, double X, double Y, double W, double H, bool? FixedH = null, bool? FixedW = null);

/// <summary>A resize done in crop mode: the new frame plus the visible part of the image (fractions 0 to 1).</summary>
public sealed record CropDto(string Id, double X, double Y, double W, double H, double Cx, double Cy, double Cw, double Ch);

public sealed record RotateDto(string Id, double Rotation);

/// <summary>The numbers of the block being dragged, resized or rotated right now, before it is released.</summary>
public sealed record LiveDto(string Id, double X, double Y, double W, double H, double R);

/// <summary>The size a text block needs to hold its text, as measured by the browser.</summary>
public sealed record FitDto(string Id, double W, double H);

/// <summary>One imported thing. Images and videos carry URLs; text carries its text.</summary>
public sealed record IngestItemDto(
    string Kind,
    string? MediaId,
    string? Name,
    string? Mime,
    double Bytes,
    double Width,
    double Height,
    double Duration,
    string? FullUrl,
    string? ThumbUrl,
    bool Linked,
    string? Text);

/// <summary>Everything one paste or drop produced, plus the world point it landed at.</summary>
public sealed record IngestDto(double X, double Y, IngestItemDto[] Items);

public sealed record MenuItem(string Label, string Shortcut, Func<Task>? Action, bool Disabled = false, bool Separator = false)
{
    public static MenuItem Sep { get; } = new("", "", null, false, true);
}

public sealed record MenuState(double X, double Y, double WorldX, double WorldY, Guid? BlockId);

/// <summary>What an inspector panel needs from the canvas that hosts it.</summary>
public sealed class InspectorContext
{
    public required Services.BoardSession Session { get; init; }
    public required IReadOnlyList<Models.Block> Blocks { get; init; }
    public bool CropActive { get; init; }

    /// <summary>Set while a gesture is in progress, so the inspector can show numbers as they change.</summary>
    public LiveDto? Live { get; init; }
    public required Func<Task> ToggleCrop { get; init; }
}
