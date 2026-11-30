using Folio.Models;

namespace Folio.Services;

/// <summary>
/// Everything the app needs from storage. Guests use a copy kept in the browser;
/// signed-in people use the Supabase database. No component knows which.
/// </summary>
public interface IBoardRepository
{
    Task<IReadOnlyList<Folder>> GetFoldersAsync();
    Task<IReadOnlyList<Board>> GetBoardsAsync();

    Task<Folder> CreateFolderAsync(string name, Guid? parentId);
    Task<Board> CreateBoardAsync(string name, Guid? folderId);

    Task RenameFolderAsync(Guid id, string name);
    Task RenameBoardAsync(Guid id, string name);
    Task UpdateBoardAsync(Board board);

    Task DeleteFolderAsync(Guid id);
    Task DeleteBoardAsync(Guid id);

    Task<IReadOnlyList<Block>> GetBlocksAsync(Guid boardId);
    Task UpsertBlocksAsync(IReadOnlyList<Block> blocks);
    Task DeleteBlocksAsync(IReadOnlyList<Guid> ids);
}
