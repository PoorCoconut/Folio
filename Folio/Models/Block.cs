using System.Text.Json.Nodes;

namespace Folio.Models;

/// <summary>
/// One item on a board. Position, size and ordering are common to every kind of block;
/// everything type-specific (image url, text, colour...) lives in <see cref="Data"/> so a new
/// block type needs no schema change.
/// </summary>
public sealed record Block(
    Guid Id,
    Guid BoardId,
    string Kind,
    double X,
    double Y,
    double W,
    double H,
    double Rotation,
    int Z,
    bool Locked,
    JsonObject? Data);
