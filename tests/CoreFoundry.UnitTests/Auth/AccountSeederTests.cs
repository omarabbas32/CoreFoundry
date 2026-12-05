using CoreFoundry.Application.Auth;
using CoreFoundry.Application.Common;
using Shouldly;

namespace CoreFoundry.UnitTests.Auth;

public sealed class AccountSeederTests
{
    private const string Email = "owner@example.com";
    private const string Password = "initial-account-secret";
    private readonly AuthHarness _auth = new();
    private static CancellationToken Ct => TestContext.Current.CancellationToken;
    private AccountSeeder Seeder => new(_auth.Users, _auth.Hasher, _auth.UnitOfWork);

    [Fact]
    public async Task Creates_a_normalized_account_with_a_hash_and_no_tokens()
    {
        var result = await Seeder.SeedAsync("  OWNER@Example.com ", Password, Ct);

        result.Created.ShouldBeTrue();
        result.User.Email.ShouldBe(Email);
        result.User.Id.ShouldBeGreaterThan(0);
        var user = _auth.Users.All.ShouldHaveSingleItem();
        user.PasswordHash.ShouldNotBe(Password);
        _auth.Hasher.Verify(user.PasswordHash, Password).ShouldBe(PasswordCheck.Success);
        _auth.Tokens.All.ShouldBeEmpty();
    }

    [Fact]
    public async Task Repeated_seed_preserves_existing_credentials_and_does_not_write()
    {
        var first = await Seeder.SeedAsync(Email, Password, Ct);
        var saves = _auth.UnitOfWork.SaveCount;
        var hashes = _auth.Hasher.HashCalls;

        var repeated = await Seeder.SeedAsync("OWNER@example.com", "a-different-password", Ct);

        repeated.ShouldBe(new AccountSeedResult(false, first.User));
        _auth.Users.All.ShouldHaveSingleItem();
        _auth.UnitOfWork.SaveCount.ShouldBe(saves);
        _auth.Hasher.HashCalls.ShouldBe(hashes);
        (await _auth.Service.LoginAsync(Email, Password, Ct)).User.ShouldBe(first.User);
        await Should.ThrowAsync<AuthenticationFailedException>(() =>
            _auth.Service.LoginAsync(Email, "a-different-password", Ct));
    }

    [Theory]
    [InlineData("not-an-email", Password)]
    [InlineData(Email, "short")]
    [InlineData(Email, "")]
    public async Task Invalid_credentials_do_not_create_an_account(string email, string password)
    {
        await Should.ThrowAsync<ValidationFailedException>(() => Seeder.SeedAsync(email, password, Ct));

        _auth.Users.All.ShouldBeEmpty();
        _auth.UnitOfWork.SaveCount.ShouldBe(0);
        _auth.Hasher.HashCalls.ShouldBe(0);
    }
}
