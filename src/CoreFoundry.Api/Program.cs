using System.Text.Json;
using System.Text.Json.Serialization;
using CoreFoundry.Api;
using CoreFoundry.Api.Auth;
using CoreFoundry.Api.Authorization;
using CoreFoundry.Api.Errors;
using CoreFoundry.Api.Projects;
using CoreFoundry.Application;
using CoreFoundry.Application.Auth;
using CoreFoundry.Application.Demo;
using CoreFoundry.Infrastructure;
using CoreFoundry.Infrastructure.Auth;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Options;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers()
    .AddJsonOptions(options => options.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
builder.Services.AddOpenApi();
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<ApiExceptionHandler>();

builder.Services.AddApplication();
builder.Services.AddInfrastructure(builder.Configuration);

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer();
builder.Services.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
    .Configure<IOptions<JwtOptions>>((bearer, jwt) =>
    {
        bearer.TokenValidationParameters = jwt.Value.CreateValidationParameters();
        bearer.MapInboundClaims = false; // keep "sub"/"email" as-is
    });
builder.Services.AddHttpContextAccessor();
builder.Services.AddProjectAuthorization();
builder.Services.AddCoreFoundryRateLimiting(builder.Configuration);
builder.Services.AddHostedService<ProjectRecoveryService>();

const string WebCorsPolicy = "web";
builder.Services.AddCors(options => options.AddPolicy(WebCorsPolicy, policy => policy
    .WithOrigins(builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [])
    .AllowAnyHeader()
    .AllowAnyMethod()
    .AllowCredentials()));

// The web app proxies /api to this service, so the client IP arrives in X-Forwarded-For.
// Only loopback proxies are trusted by default, so a remote caller can't spoof its IP.
// In Docker Compose the web container is the proxy and the API isn't published, so every caller is a
// trusted proxy (ForwardedHeaders:TrustAllProxies). Never set it when the API is reachable directly.
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    if (builder.Configuration.GetValue<bool>("ForwardedHeaders:TrustAllProxies"))
    {
        options.KnownIPNetworks.Clear();
        options.KnownProxies.Clear();
    }
});

var app = builder.Build();

// The migrate command works in the runtime-only container and exits before serving traffic.
var migrateOnly = args is ["migrate"];
var seedAccountOnly = args is ["seed-account"];
if (migrateOnly || seedAccountOnly || app.Configuration.GetValue<bool>("Database:MigrateOnStartup"))
{
    BootstrapLog.MigrationsStarting(app.Logger);
    await app.Services.MigrateMetadataDatabaseAsync();
    BootstrapLog.MigrationsCompleted(app.Logger);
}

if (migrateOnly)
{
    await app.DisposeAsync();
    return;
}

if (seedAccountOnly || app.Configuration.GetValue<bool>("Bootstrap:Enabled"))
{
    var email = app.Configuration["Bootstrap:Email"]
        ?? throw new InvalidOperationException("Set Bootstrap__Email to seed the initial account.");
    var password = app.Configuration["Bootstrap:Password"]
        ?? throw new InvalidOperationException("Set Bootstrap__Password to seed the initial account.");
    await using var scope = app.Services.CreateAsyncScope();
    var result = await scope.ServiceProvider.GetRequiredService<AccountSeeder>().SeedAsync(email, password, CancellationToken.None);
    BootstrapLog.AccountSeeded(app.Logger, result.Created);
}

if (seedAccountOnly)
{
    await app.DisposeAsync();
    return;
}

// `dotnet run -- seed` (or `docker compose exec api dotnet CoreFoundry.Api.dll seed`): add the demo data and exit.
if (args is ["seed"])
{
    await using var scope = app.Services.CreateAsyncScope();
    var result = await scope.ServiceProvider.GetRequiredService<DemoSeeder>().SeedAsync(CancellationToken.None);
    Console.WriteLine(result.Seeded
        ? $"Demo data added: project \"{DemoSeeder.ProjectName}\" (id {result.ProjectId}) with {result.SampleRows} sample rows. " +
          $"Sign in as {DemoSeeder.OwnerEmail} or {DemoSeeder.DeveloperEmail}, password {DemoSeeder.Password}."
        : $"Nothing to do: {DemoSeeder.OwnerEmail} already exists.");
    return;
}

app.UseForwardedHeaders();

app.UseExceptionHandler();
app.UseStatusCodePages();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.UseCors(WebCorsPolicy);
app.UseAuthentication();
// After authentication, so the assistant policy can partition by user (the auth policy partitions by IP either way).
app.UseRateLimiter();
app.UseAuthorization();

// Liveness: the process is up. No dependencies, so it works without a database.
app.MapHealthChecks("/health/live", new HealthCheckOptions
{
    Predicate = _ => false,
    ResponseWriter = WriteHealthResponse,
});

// Readiness: both MySQL accounts can connect.
app.MapHealthChecks("/health", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains(CoreFoundry.Infrastructure.DependencyInjection.ReadyTag),
    ResponseWriter = WriteHealthResponse,
});

app.MapControllers();

app.Run();

static Task WriteHealthResponse(HttpContext context, HealthReport report)
{
    context.Response.ContentType = "application/json";
    return JsonSerializer.SerializeAsync(context.Response.Body, new
    {
        status = report.Status.ToString(),
        checks = report.Entries.ToDictionary(
            entry => entry.Key,
            entry => new { status = entry.Value.Status.ToString(), description = entry.Value.Description }),
    }, JsonSerializerOptions.Web);
}

// Exposed for WebApplicationFactory<Program> in integration tests.
public partial class Program;
