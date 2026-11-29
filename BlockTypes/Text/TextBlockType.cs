using System.Text.Json.Nodes;
using Folio.Models;

namespace Folio.BlockTypes.Text;

public sealed class TextBlockType : IBlockType
{
    public const double DefaultSize = 24;
    public const double DefaultWidth = 280;

    public string Kind => BlockKinds.Text;
    public string DisplayName => "Text";
    public Type ViewComponent => typeof(TextView);
    public Type? InspectorComponent => typeof(TextInspector);

    /// <param name="autoWidth">
    /// True for a note typed on the board: the box grows sideways as you type. False for pasted text,
    /// which wraps at a fixed width. Dragging a side handle turns auto width off.
    /// </param>
    public static Block Create(Guid boardId, string text, double x, double y, int z, double size = DefaultSize, bool autoWidth = false)
    {
        var lines = Math.Max(1, text.Split('\n').Length);
        var data = new JsonObject { ["text"] = text, ["size"] = size };
        if (autoWidth) data["autoW"] = true;
        var width = autoWidth ? Math.Ceiling(size * 2) : DefaultWidth;
        return new Block(Guid.NewGuid(), boardId, BlockKinds.Text, x, y, width, Math.Ceiling(size * 1.3 * lines), 0, z, false, data);
    }
}
