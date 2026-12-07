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

// Supabase connection comes from wwwroot/appsettings.json. Leave it empty and Folio works for guests only.
var supabase = new SupabaseOptions(
    builder.Configuration["Supabase:Url"],
    builder.Configuration["Supabase:AnonKey"]);
builder.Services.AddSingleton(supabase);
builder.Services.AddSingleton(sp => new SupabaseApi(supabase, new HttpClient()));

// Who is using Folio, and where their boards live: guests on this device, accounts in Supabase.
builder.Services.AddSingleton<IAuthService, SupabaseAuthService>();
builder.Services.AddSingleton<GuestStore>();
builder.Services.AddSingleton<GuestBoardRepository>();
builder.Services.AddSingleton<GuestMediaStore>();
builder.Services.AddSingleton<SupabaseBoardRepository>();
builder.Services.AddSingleton<SupabaseMediaStore>();
builder.Services.AddSingleton<IBoardRepository, RoutedBoardRepository>();
builder.Services.AddSingleton<IMediaStore, RoutedMediaStore>();
builder.Services.AddSingleton<GuestImporter>();
builder.Services.AddSingleton<NoticeService>();

// Every kind of block registers here. A new kind is one class, one view, and one line below.
builder.Services.AddSingleton(new BlockRegistry()
    .Add(new ImageBlockType())
    .Add(new VideoBlockType())
    .Add(new TextBlockType()));

builder.Services.AddScoped<PreferencesService>();
builder.Services.AddScoped<ControlsService>();
builder.Services.AddScoped<WorkspaceState>();

await builder.Build().RunAsync();
