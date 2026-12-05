using System.Diagnostics;
using System.Net.Http.Json;
using CoreFoundry.Api.Auth;
using CoreFoundry.Application.Auth;
using CoreFoundry.Infrastructure;
using CoreFoundry.Infrastructure.Persistence;
using CoreFoundry.IntegrationTests.Infrastructure;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shouldly;

namespace CoreFoundry.IntegrationTests.Auth;

[Collection(TestDatabaseGroup.Name)]
public sealed class AccountBootstrapTests(TestDatabaseApi api)
{
    private const string Password = "test-bootstrap-password";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Migration_and_seeding_can_be_repeated_without_losing_the_account_or_resetting_its_password()
    {
        api.SkipIfUnavailable();
        const string email = "bootstrap-owner@example.com";
        var first = await SeedAsync(email, Password);
        first.Created.ShouldBeTrue();

        await api.Services.MigrateMetadataDatabaseAsync();
        var repeated = await SeedAsync("BOOTSTRAP-owner@example.com", "different-bootstrap-password");
        repeated.ShouldBe(new AccountSeedResult(false, first.User));

        await using var scope = api.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<MetadataDbContext>();
        (await db.Database.GetPendingMigrationsAsync(Ct)).ShouldBeEmpty();
        (await db.Users.CountAsync(user => user.Email == email, Ct)).ShouldBe(1);
        var stored = await db.Users.SingleAsync(user => user.Email == email, Ct);
        stored.PasswordHash.ShouldNotBe(Password);
        scope.ServiceProvider.GetRequiredService<IPasswordHasher>().Verify(stored.PasswordHash, Password)
            .ShouldBe(PasswordCheck.Success);
        (await db.RefreshTokens.AnyAsync(token => token.UserId == stored.Id, Ct)).ShouldBeFalse();

        using var client = api.CreateHttpsClient();
        using var response = await client.PostAsJsonAsync(
            new Uri("/api/auth/login", UriKind.Relative), new LoginRequest(email, Password), Ct);
        response.EnsureSuccessStatusCode();
        (await ApiDriver.ReadAsync<AuthResponse>(response)).User.Id.ShouldBe(first.User.Id);
    }

    [Fact]
    public async Task Concurrent_seeds_create_only_one_account_and_keep_the_winning_password()
    {
        api.SkipIfUnavailable();
        const string email = "bootstrap-concurrent@example.com";
        const string otherPassword = "another-bootstrap-password";

        var results = await Task.WhenAll(SeedAsync(email, Password), SeedAsync(email, otherPassword));

        results.Count(result => result.Created).ShouldBe(1);
        results[0].User.ShouldBe(results[1].User);
        await using var scope = api.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<MetadataDbContext>();
        (await db.Users.CountAsync(user => user.Email == email, Ct)).ShouldBe(1);
        var user = await db.Users.SingleAsync(user => user.Email == email, Ct);
        var winningPassword = results[0].Created ? Password : otherPassword;
        scope.ServiceProvider.GetRequiredService<IPasswordHasher>().Verify(user.PasswordHash, winningPassword)
            .ShouldBe(PasswordCheck.Success);
    }

    private async Task<AccountSeedResult> SeedAsync(string email, string password)
    {
        await using var scope = api.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<AccountSeeder>().SeedAsync(email, password, Ct);
    }

    [Fact]
    public async Task Startup_bootstrap_creates_an_account_before_serving_login_requests()
    {
        api.SkipIfUnavailable();
        const string email = "bootstrap-startup@example.com";
        using var seededApi = api.WithWebHostBuilder(builder =>
        {
            builder.UseSetting("Bootstrap:Enabled", "true");
            builder.UseSetting("Bootstrap:Email", email);
            builder.UseSetting("Bootstrap:Password", Password);
        });
        using var client = seededApi.CreateClient();
        using var response = await client.PostAsJsonAsync(
            new Uri("/api/auth/login", UriKind.Relative), new LoginRequest(email, Password), Ct);

        response.EnsureSuccessStatusCode();
        (await ApiDriver.ReadAsync<AuthResponse>(response)).User.Email.ShouldBe(email);
    }

    [Theory]
    [InlineData("migrate", false)]
    [InlineData("seed-account", true)]
    public async Task Container_commands_exit_without_starting_a_server_and_only_seed_when_requested(string command, bool shouldSeed)
    {
        api.SkipIfUnavailable();
        var email = $"bootstrap-command-{command}@example.com";
        await using var scope = api.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<MetadataDbContext>();
        // Use only the fixture's dedicated database, never the developer's normal metadata database.
        db.Database.GetDbConnection().Database.ShouldBe(TestDatabaseApi.DatabaseName);
        var start = new ProcessStartInfo("dotnet")
        {
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            WorkingDirectory = AppContext.BaseDirectory,
        };
        start.ArgumentList.Add(typeof(Program).Assembly.Location);
        start.ArgumentList.Add(command);
        start.Environment["ASPNETCORE_ENVIRONMENT"] = "Production";
        start.Environment["DOTNET_ENVIRONMENT"] = "Production";
        start.Environment["ConnectionStrings__Metadata"] = db.Database.GetConnectionString();
        start.Environment["ConnectionStrings__Engine"] = api.EngineConnectionString;
        start.Environment["Database__MigrateOnStartup"] = "false";
        start.Environment["Bootstrap__Enabled"] = "true";
        start.Environment["Bootstrap__Email"] = email;
        start.Environment["Bootstrap__Password"] = Password;
        start.Environment["Logging__LogLevel__Default"] = "Warning";

        using var process = Process.Start(start) ?? throw new InvalidOperationException("Couldn't start the deployment command.");
        var output = process.StandardOutput.ReadToEndAsync(Ct);
        var error = process.StandardError.ReadToEndAsync(Ct);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(Ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(30));
        try
        {
            await process.WaitForExitAsync(timeout.Token);
        }
        catch (OperationCanceledException)
        {
            process.Kill(entireProcessTree: true);
            throw;
        }

        process.ExitCode.ShouldBe(0);
        (await output).ShouldNotContain(Password);
        (await error).ShouldNotContain(Password);
        (await db.Users.AnyAsync(user => user.Email == email, Ct)).ShouldBe(shouldSeed);
        (await db.Database.GetPendingMigrationsAsync(Ct)).ShouldBeEmpty();
    }
}
