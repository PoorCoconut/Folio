using System.Text.Json;
using Microsoft.JSInterop;

namespace Folio.Services;

/// <summary>Sign-in with Supabase Auth over its REST API. The session is kept in the browser so it survives a refresh.</summary>
public sealed class SupabaseAuthService(SupabaseApi api, IJSRuntime js) : IAuthService
{
    private const string StorageKey = "folio.session";
    private const long RefreshMarginSeconds = 60;

    private sealed record StoredSession(string AccessToken, string RefreshToken, long ExpiresAt, string UserId, string Email);

    private readonly SemaphoreSlim _refreshLock = new(1, 1);
    private StoredSession? _session;
    private Task? _init;

    public bool IsAvailable => api.IsConfigured;

    public bool IsSignedIn => _session is not null;

    public AuthUser? User => _session is null ? null : new AuthUser(_session.UserId, _session.Email);

    public event Action? Changed;

    private static long Now => DateTimeOffset.UtcNow.ToUnixTimeSeconds();

    public Task InitAsync() => _init ??= InitCoreAsync();

    private async Task InitCoreAsync()
    {
        if (!IsAvailable) return;

        try
        {
            var raw = await js.InvokeAsync<string?>("folio.kv.get", StorageKey);
            if (string.IsNullOrWhiteSpace(raw)) return;

            _session = JsonSerializer.Deserialize<StoredSession>(raw, JsonDefaults.Options);
            if (_session is not null && _session.ExpiresAt - Now < RefreshMarginSeconds)
                await RefreshAsync();
        }
        catch
        {
            _session = null;
        }
    }

    public async Task<string?> SignInAsync(string email, string password)
    {
        if (!IsAvailable) return "Accounts are not set up for this copy of Folio yet.";

        try
        {
            var body = await api.SendAsync(api.Request(HttpMethod.Post, "/auth/v1/token?grant_type=password", null,
                new { email = email.Trim(), password }));
            var session = ParseSession(body);
            if (session is null) return "Signing in did not work. Please try again.";
            await SetSessionAsync(session);
            return null;
        }
        catch (SupabaseException ex)
        {
            return ex.Message;
        }
        catch (HttpRequestException)
        {
            return "Could not reach the server. Check your connection and the Supabase URL.";
        }
    }

    public async Task<SignUpResult> SignUpAsync(string email, string password)
    {
        if (!IsAvailable) return new SignUpResult("Accounts are not set up for this copy of Folio yet.", false);

        try
        {
            var body = await api.SendAsync(api.Request(HttpMethod.Post, "/auth/v1/signup", null,
                new { email = email.Trim(), password }));

            // With email confirmation off, Supabase signs the new person straight in.
            var session = ParseSession(body);
            if (session is not null)
            {
                await SetSessionAsync(session);
                return new SignUpResult(null, false);
            }
            return new SignUpResult(null, true);
        }
        catch (SupabaseException ex)
        {
            return new SignUpResult(ex.Message, false);
        }
        catch (HttpRequestException)
        {
            return new SignUpResult("Could not reach the server. Check your connection and the Supabase URL.", false);
        }
    }

    public async Task SignOutAsync()
    {
        var token = _session?.AccessToken;
        if (token is not null)
        {
            try
            {
                await api.SendAsync(api.Request(HttpMethod.Post, "/auth/v1/logout", token));
            }
            catch
            {
                // Signing out locally is what matters.
            }
        }
        await ClearAsync();
    }

    public async Task<string?> GetAccessTokenAsync()
    {
        if (_session is null) return null;
        if (_session.ExpiresAt - Now > RefreshMarginSeconds) return _session.AccessToken;

        await _refreshLock.WaitAsync();
        try
        {
            if (_session is not null && _session.ExpiresAt - Now <= RefreshMarginSeconds) await RefreshAsync();
            return _session?.AccessToken;
        }
        finally
        {
            _refreshLock.Release();
        }
    }

    private async Task RefreshAsync()
    {
        if (_session is null) return;
        try
        {
            var body = await api.SendAsync(api.Request(HttpMethod.Post, "/auth/v1/token?grant_type=refresh_token", null,
                new { refresh_token = _session.RefreshToken }));
            var next = ParseSession(body);
            if (next is null) throw new SupabaseException("Could not refresh the session.", 401);
            await SetSessionAsync(next, announce: false);
        }
        catch (SupabaseException ex) when (ex.Status is 400 or 401 or 403)
        {
            // The sign-in has expired for good.
            await ClearAsync();
        }
        catch (HttpRequestException)
        {
            // Offline for a moment: keep the session and try again on the next request.
        }
    }

    private static StoredSession? ParseSession(string body)
    {
        using var doc = JsonDocument.Parse(body);
        var root = doc.RootElement;
        if (!root.TryGetProperty("access_token", out var access) || access.ValueKind != JsonValueKind.String) return null;
        if (!root.TryGetProperty("user", out var user)) return null;

        var refresh = root.TryGetProperty("refresh_token", out var r) ? r.GetString() ?? "" : "";
        var expiresIn = root.TryGetProperty("expires_in", out var e) && e.TryGetInt64(out var seconds) ? seconds : 3600;
        var id = user.TryGetProperty("id", out var idElement) ? idElement.GetString() ?? "" : "";
        var email = user.TryGetProperty("email", out var emailElement) ? emailElement.GetString() ?? "" : "";
        if (id.Length == 0) return null;

        return new StoredSession(access.GetString()!, refresh, Now + expiresIn, id, email);
    }

    private async Task SetSessionAsync(StoredSession session, bool announce = true)
    {
        _session = session;
        try
        {
            await js.InvokeVoidAsync("folio.kv.set", StorageKey, JsonSerializer.Serialize(session, JsonDefaults.Options));
        }
        catch
        {
            // Not being able to remember the session just means signing in again next visit.
        }
        if (announce) Changed?.Invoke();
    }

    private async Task ClearAsync()
    {
        _session = null;
        try
        {
            await js.InvokeVoidAsync("folio.kv.remove", StorageKey);
        }
        catch
        {
            // Nothing more to do.
        }
        Changed?.Invoke();
    }
}
