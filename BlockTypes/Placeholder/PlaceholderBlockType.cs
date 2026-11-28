using Folio.Models;

namespace Folio.BlockTypes.Placeholder;

/// <summary>A drafting-style "image goes here" frame. Stands in until real block types arrive.</summary>
public sealed class PlaceholderBlockType : IBlockType
{
    public string Kind => BlockKinds.Placeholder;
    public string DisplayName => "Sample block";
    public Type ViewComponent => typeof(PlaceholderView);
    public double DefaultWidth => 160;
    public double DefaultHeight => 120;
}
