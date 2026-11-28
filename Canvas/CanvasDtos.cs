namespace Folio.Canvas;

/// <summary>Sent from canvas.js when a drag finishes. Ids are block Guids as strings.</summary>
public sealed record MoveDto(string Id, double X, double Y);

/// <summary>Sent from canvas.js when a resize finishes.</summary>
public sealed record RectDto(string Id, double X, double Y, double W, double H);
