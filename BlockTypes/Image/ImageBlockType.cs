using System.Text.Json.Nodes;
using Folio.Canvas;
using Folio.Models;
using Folio.Services;

namespace Folio.BlockTypes.Image;

/// <summary>The visible part of an image, as fractions of the whole picture.</summary>
public readonly record struct ImageCrop(double X, double Y, double W, double H)
{
    public static ImageCrop Of(Block b)
    {
        var w = Math.Clamp(b.Num("cw", 1), 0.02, 1);
        var h = Math.Clamp(b.Num("ch", 1), 0.02, 1);
        return new ImageCrop(Math.Clamp(b.Num("cx", 0), 0, 1 - w), Math.Clamp(b.Num("cy", 0), 0, 1 - h), w, h);
    }

    public bool IsFull => X == 0 && Y == 0 && W >= 1 && H >= 1;
}

public sealed class ImageBlockType : IBlockType
{
    public string Kind => BlockKinds.Image;
    public string DisplayName => "Image";
    public Type ViewComponent => typeof(ImageView);
    public Type? InspectorComponent => typeof(ImageInspector);

    public static Block Create(Guid boardId, IngestItemDto item, MediaRef media, double x, double y, int z)
    {
        var (w, h) = BlockSizing.Fit(item.Width, item.Height, 360);
        var data = new JsonObject
        {
            ["mediaId"] = media.Id,
            ["src"] = media.FullUrl,
            ["thumb"] = media.ThumbUrl,
            ["nw"] = item.Width,
            ["nh"] = item.Height,
            ["name"] = item.Name ?? "",
        };
        if (item.Linked) data["linked"] = true;
        if (media.Path is not null) data["path"] = media.Path;
        if (media.ThumbPath is not null) data["thumbPath"] = media.ThumbPath;
        return new Block(Guid.NewGuid(), boardId, BlockKinds.Image, x, y, w, h, 0, z, false, data);
    }

    /// <summary>Resize so the visible part shows at the picture's own pixel size, around the same centre.</summary>
    public static Block OriginalSize(Block b)
    {
        var c = ImageCrop.Of(b);
        var w = Math.Max(8, b.Num("nw", b.W) * c.W);
        var h = Math.Max(8, b.Num("nh", b.H) * c.H);
        return b with { X = b.X + (b.W - w) / 2, Y = b.Y + (b.H - h) / 2, W = w, H = h };
    }

    /// <summary>Show the whole picture again, with every pixel staying exactly where it is on the board.</summary>
    public static Block ResetCrop(Block b)
    {
        var c = ImageCrop.Of(b);
        var imgW = b.W / c.W;
        var imgH = b.H / c.H;

        // Centre of the whole image, in the block's own (rotated) frame, measured from the block's centre.
        var lcx = -b.W / 2 - c.X * imgW + imgW / 2;
        var lcy = -b.H / 2 - c.Y * imgH + imgH / 2;
        var t = b.Rotation * Math.PI / 180;
        var cos = Math.Cos(t);
        var sin = Math.Sin(t);
        var ncx = b.X + b.W / 2 + lcx * cos - lcy * sin;
        var ncy = b.Y + b.H / 2 + lcx * sin + lcy * cos;

        return (b with { X = ncx - imgW / 2, Y = ncy - imgH / 2, W = imgW, H = imgH })
            .WithoutData("cx").WithoutData("cy").WithoutData("cw").WithoutData("ch");
    }
}
