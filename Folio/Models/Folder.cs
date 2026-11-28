namespace Folio.Models;

/// <summary>A folder in the board tree. Folders can nest through <see cref="ParentId"/>.</summary>
public sealed record Folder(Guid Id, Guid? ParentId, string Name, int SortOrder);
