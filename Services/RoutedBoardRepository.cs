using Folio.Models;

namespace Folio.Services;

/// <summary>Uses the account's database when someone is signed in, and the guest's own device otherwise.</summary>
public sealed class RoutedBoardRepository(IAuthService auth, GuestBoardRepository guest, SupabaseBoardRepository cloud) : IBoardRepository
{
    private IBoardRepository Current => auth.IsSignedIn ? cloud : guest;

    public Task<IReadOnlyList<Folder>> GetFoldersAsync() => Current.GetFoldersAsync();
    public Task<IReadOnlyList<Board>> GetBoardsAsync() => Current.GetBoardsAsync();
    public Task<Folder> CreateFolderAsync(string name, Guid? parentId) => Current.CreateFolderAsync(name, parentId);
    public Task<Board> CreateBoardAsync(string name, Guid? folderId) => Current.CreateBoardAsync(name, folderId);
    public Task RenameFolderAsync(Guid id, string name) => Current.RenameFolderAsync(id, name);
    public Task RenameBoardAsync(Guid id, string name) => Current.RenameBoardAsync(id, name);
    public Task UpdateBoardAsync(Board board) => Current.UpdateBoardAsync(board);
    public Task DeleteFolderAsync(Guid id) => Current.DeleteFolderAsync(id);
    public Task DeleteBoardAsync(Guid id) => Current.DeleteBoardAsync(id);
    public Task<IReadOnlyList<Block>> GetBlocksAsync(Guid boardId) => Current.GetBlocksAsync(boardId);
    public Task UpsertBlocksAsync(IReadOnlyList<Block> blocks) => Current.UpsertBlocksAsync(blocks);
    public Task DeleteBlocksAsync(IReadOnlyList<Guid> ids) => Current.DeleteBlocksAsync(ids);
}
