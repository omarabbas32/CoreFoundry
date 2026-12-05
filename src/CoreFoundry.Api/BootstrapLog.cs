namespace CoreFoundry.Api;

internal static partial class BootstrapLog
{
    [LoggerMessage(Level = LogLevel.Information, Message = "Applying pending metadata database migrations.")]
    internal static partial void MigrationsStarting(ILogger logger);

    [LoggerMessage(Level = LogLevel.Information, Message = "Metadata database migrations completed.")]
    internal static partial void MigrationsCompleted(ILogger logger);

    [LoggerMessage(Level = LogLevel.Information, Message = "Initial account seed completed. Account created: {Created}.")]
    internal static partial void AccountSeeded(ILogger logger, bool created);
}
