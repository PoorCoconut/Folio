using System.Text.Json;
using System.Text.Json.Serialization;

namespace Folio.Services;

/// <summary>One set of JSON rules for everything that is saved: guest storage and the database.</summary>
public static class JsonDefaults
{
    public static readonly JsonSerializerOptions Options = Create();

    private static JsonSerializerOptions Create()
    {
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        options.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase));
        return options;
    }
}
