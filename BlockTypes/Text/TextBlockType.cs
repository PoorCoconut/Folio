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

    public static Block Create(Guid boardId, string text, double x, double y, int z, double size = DefaultSize)
    {
        var lines = Math.Max(1, text.Split('\n').Length);
        var data = new JsonObject { ["text"] = text, ["size"] = size };
        return new Block(Guid.NewGuid(), boardId, BlockKinds.Text, x, y, DefaultWidth, Math.Ceiling(size * 1.3 * lines), 0, z, false, data);
    }
}
