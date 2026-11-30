using System.Text.Json.Nodes;
using Folio.Canvas;
using Folio.Models;
using Folio.Services;

namespace Folio.BlockTypes.Video;

public sealed class VideoBlockType : IBlockType
{
    public string Kind => BlockKinds.Video;
    public string DisplayName => "Video";
    public Type ViewComponent => typeof(VideoView);
    public Type? InspectorComponent => typeof(VideoInspector);

    public static Block Create(Guid boardId, IngestItemDto item, MediaRef media, double x, double y, int z)
    {
        var (w, h) = BlockSizing.Fit(item.Width, item.Height, 360);
        var data = new JsonObject
        {
            ["mediaId"] = media.Id,
            ["src"] = media.FullUrl,
            ["poster"] = media.ThumbUrl,
            ["nw"] = item.Width,
            ["nh"] = item.Height,
            ["duration"] = item.Duration,
            ["name"] = item.Name ?? "",
        };
        if (media.Path is not null) data["path"] = media.Path;
        if (media.ThumbPath is not null) data["thumbPath"] = media.ThumbPath;
        return new Block(Guid.NewGuid(), boardId, BlockKinds.Video, x, y, w, h, 0, z, false, data);
    }
}
