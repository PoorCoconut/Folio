namespace Folio.BlockTypes;

/// <summary>
/// Describes one kind of block. To add a new kind: write a view component with a
/// <c>[Parameter] Block Block</c>, implement this interface, and register it in Program.cs.
/// </summary>
public interface IBlockType
{
    /// <summary>Stored in <c>Block.Kind</c>. Never rename once boards exist.</summary>
    string Kind { get; }

    string DisplayName { get; }

    /// <summary>Razor component that renders the block's content.</summary>
    Type ViewComponent { get; }

    double DefaultWidth { get; }

    double DefaultHeight { get; }
}
