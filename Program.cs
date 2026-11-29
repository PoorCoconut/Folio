using Microsoft.AspNetCore.Components.Web;
using Microsoft.AspNetCore.Components.WebAssembly.Hosting;
using Folio;
using Folio.BlockTypes;
using Folio.BlockTypes.Image;
using Folio.BlockTypes.Text;
using Folio.BlockTypes.Video;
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

// Every kind of block registers here. A new kind is one class, one view, and one line below.
builder.Services.AddSingleton(new BlockRegistry()
    .Add(new ImageBlockType())
    .Add(new VideoBlockType())
    .Add(new TextBlockType()));

// Demo: files stay in the browser. Phase 4 swaps in a Supabase Storage uploader.
builder.Services.AddSingleton<IMediaStore, LocalMediaStore>();

builder.Services.AddScoped<PreferencesService>();
builder.Services.AddScoped<WorkspaceState>();

await builder.Build().RunAsync();
