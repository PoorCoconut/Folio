namespace Folio.Models;

public enum GridStyle { Dots, Lines, None }

/// <summary>Pan and zoom state of a board, saved with it so a board reopens where you left it.</summary>
public readonly record struct Viewport(double X, double Y, double Zoom)
{
    public static Viewport Home => new(0, 0, 1);
}

public sealed record GridSettings(GridStyle Style, int Size, bool Snap)
{
    public static GridSettings Default => new(GridStyle.Dots, 24, true);
}

public sealed record Board(
    Guid Id,
    Guid? FolderId,
    string Name,
    int SortOrder,
    Viewport View,
    GridSettings Grid,
    DateTimeOffset UpdatedAt,
    string? Description = null);
