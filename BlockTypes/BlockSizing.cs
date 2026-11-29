namespace Folio.BlockTypes;

public static class BlockSizing
{
    /// <summary>Default on-board size for media: natural size, shrunk to fit a square, never tiny.</summary>
    public static (double W, double H) Fit(double width, double height, double max)
    {
        if (width <= 0 || height <= 0) return (max, Math.Round(max * 0.75));

        var longest = Math.Max(width, height);
        var scale = Math.Min(1.0, max / longest);
        if (longest * scale < 48) scale = 48 / longest;
        return (Math.Round(width * scale), Math.Round(height * scale));
    }

    /// <summary>Only allow URLs a block can safely point at. Shared boards mean data may not be ours.</summary>
    public static string SafeUrl(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return "";
        return url.StartsWith("blob:", StringComparison.OrdinalIgnoreCase)
               || url.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
               || url.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
               || url.StartsWith("data:image/", StringComparison.OrdinalIgnoreCase)
            ? url
            : "";
    }
}
