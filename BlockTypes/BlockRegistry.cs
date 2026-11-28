using System.Diagnostics.CodeAnalysis;

namespace Folio.BlockTypes;

public sealed class BlockRegistry
{
    private readonly Dictionary<string, IBlockType> _types = new();

    public IEnumerable<IBlockType> All => _types.Values;

    public BlockRegistry Add(IBlockType type)
    {
        _types[type.Kind] = type;
        return this;
    }

    public bool TryGet(string kind, [NotNullWhen(true)] out IBlockType? type) =>
        _types.TryGetValue(kind, out type);
}
