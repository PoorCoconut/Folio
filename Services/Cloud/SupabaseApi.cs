using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace Folio.Services;

public sealed class SupabaseException(string message, int status = 0) : Exception(message)
{
    public int Status { get; } = status;
}

/// <summary>A thin wrapper over Supabase's REST endpoints. It only adds the key, the token and the error handling.</summary>
public sealed class SupabaseApi(SupabaseOptions options, HttpClient http)
{
    public bool IsConfigured => options.IsConfigured;

    public string BaseUrl => (options.Url ?? "").Trim().TrimEnd('/');

    public string AnonKey => (options.AnonKey ?? "").Trim();

    public HttpRequestMessage Request(HttpMethod method, string path, string? token, object? json = null, string? prefer = null)
    {
        var request = new HttpRequestMessage(method, BaseUrl + path);
        request.Headers.TryAddWithoutValidation("apikey", AnonKey);

        // Classic anon keys are JWTs and can stand in for a sign-in token. Newer "publishable" keys
        // (sb_publishable_...) are not JWTs and are sent only in the apikey header.
        var bearer = token ?? (AnonKey.StartsWith("eyJ", StringComparison.Ordinal) ? AnonKey : null);
        if (bearer is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", bearer);
        if (prefer is not null) request.Headers.TryAddWithoutValidation("Prefer", prefer);
        if (json is not null) request.Content = JsonContent.Create(json, mediaType: null, options: JsonDefaults.Options);
        return request;
    }

    public async Task<string> SendAsync(HttpRequestMessage request)
    {
        using var response = await http.SendAsync(request);
        var body = await response.Content.ReadAsStringAsync();
        if (!response.IsSuccessStatusCode)
            throw new SupabaseException(ReadError(body, (int)response.StatusCode), (int)response.StatusCode);
        return body;
    }

    private static string ReadError(string body, int status)
    {
        try
        {
            using var doc = JsonDocument.Parse(body);
            foreach (var key in new[] { "error_description", "msg", "message", "error" })
            {
                if (doc.RootElement.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.String
                    && !string.IsNullOrWhiteSpace(value.GetString()))
                    return value.GetString()!;
            }
        }
        catch (JsonException)
        {
            // Not JSON; fall through to the status.
        }
        return status switch
        {
            401 or 403 => "You are not allowed to do that. Try signing in again.",
            404 => "Not found. Has the database been set up with supabase/schema.sql?",
            _ => $"The server replied with an error ({status}).",
        };
    }
}
