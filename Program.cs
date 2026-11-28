using Microsoft.AspNetCore.Components.Web;
using Microsoft.AspNetCore.Components.WebAssembly.Hosting;
using Folio;
using Folio.BlockTypes;
using Folio.BlockTypes.Placeholder;
using Folio.Services;

var builder = WebAssemblyHostBuilder.CreateDefault(args);
builder.RootComponents.Add<App>("#app");
builder.RootComponents.Add<HeadOutlet>("head::after");

builder.Services.AddScoped(sp => new HttpClient { BaseAddress = new Uri(builder.HostEnvironment.BaseAddress) });

// Supabase connection comes from wwwroot/appsettings.json. Leave it empty and Folio runs in demo mode.
var supabase = new SupabaseOptions(
    builder.Configuration["Supabase:Url"],
    builder.Configuration["Supabase:AnonKey"]);
builder.Services.AddSingleton(supabase);

// Phase 4 swaps this for the Supabase implementation when supabase.IsConfigured is true.
builder.Services.AddSingleton<IBoardRepository, InMemoryBoardRepository>();

// Every kind of block registers here. Phase 3 adds image, video and text.
builder.Services.AddSingleton(new BlockRegistry().Add(new PlaceholderBlockType()));

builder.Services.AddScoped<PreferencesService>();
builder.Services.AddScoped<WorkspaceState>();

await builder.Build().RunAsync();
