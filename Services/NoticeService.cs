namespace Folio.Services;

/// <summary>A short message shown to the person, such as "Could not save". Clears itself.</summary>
public sealed class NoticeService
{
    private CancellationTokenSource? _cts;

    public string? Current { get; private set; }

    public event Action? Changed;

    public void Show(string message, int milliseconds = 5000)
    {
        _cts?.Cancel();
        _cts = new CancellationTokenSource();
        Current = message;
        Changed?.Invoke();
        _ = ClearLaterAsync(milliseconds, _cts.Token);
    }

    public void Clear()
    {
        _cts?.Cancel();
        Current = null;
        Changed?.Invoke();
    }

    private async Task ClearLaterAsync(int milliseconds, CancellationToken ct)
    {
        try
        {
            await Task.Delay(milliseconds, ct);
        }
        catch (OperationCanceledException)
        {
            return;
        }
        Current = null;
        Changed?.Invoke();
    }
}
