using CoreFoundry.Application.Common;
using CoreFoundry.Domain.Users;

namespace CoreFoundry.Application.Auth;

public sealed record AccountSeedResult(bool Created, UserDto User);

/// <summary>Creates the deployment's initial account without issuing tokens or changing existing credentials.</summary>
public sealed class AccountSeeder(IUserRepository users, IPasswordHasher passwordHasher, IUnitOfWork unitOfWork)
{
    public async Task<AccountSeedResult> SeedAsync(string email, string password, CancellationToken cancellationToken)
    {
        var normalizedEmail = AuthService.ValidateEmail(email);
        AuthService.ValidatePassword(password);

        if (await users.FindByEmailAsync(normalizedEmail, cancellationToken) is { } existing)
        {
            return Result(existing, created: false);
        }

        var user = new User(normalizedEmail, passwordHasher.Hash(password));
        users.Add(user);
        try
        {
            await unitOfWork.SaveChangesAsync(cancellationToken);
        }
        catch (ConflictException)
        {
            // Another deployment may have inserted this email after the initial lookup.
            var winner = await users.FindByEmailAsync(normalizedEmail, cancellationToken);
            if (winner is null)
            {
                throw;
            }

            return Result(winner, created: false);
        }

        return Result(user, created: true);
    }

    private static AccountSeedResult Result(User user, bool created) => new(created, new UserDto(user.Id, user.Email));
}
