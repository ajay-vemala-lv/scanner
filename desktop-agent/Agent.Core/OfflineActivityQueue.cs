using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Data.Sqlite;

namespace Luvetha.Agent.Core;

/// <summary>Durable session-event outbox. Payloads are protected with current-user DPAPI before SQLite writes them.</summary>
public sealed class OfflineActivityQueue
{
    private readonly string _databasePath;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public OfflineActivityQueue(string? databasePath = null)
    {
        _databasePath = databasePath ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Luvetha", "Workforce", "activity-outbox.sqlite3");
    }

    public async Task EnqueueAsync(ActivitySessionItem item, CancellationToken cancellationToken)
    {
        if (item.EventId == Guid.Empty || item.Kind is not ("ACTIVE" or "IDLE") || item.EndedAt <= item.StartedAt || item.EndedAt - item.StartedAt > TimeSpan.FromHours(24) || item.EndedAt > DateTimeOffset.UtcNow.AddMinutes(5))
            throw new InvalidDataException("Invalid activity event.");
        var plain = JsonSerializer.SerializeToUtf8Bytes(item, JsonOptions);
        byte[] protectedPayload;
        try { protectedPayload = CurrentUserDpapi.Protect(plain); }
        finally { CryptographicOperations.ZeroMemory(plain); }
        try
        {
            await _gate.WaitAsync(cancellationToken);
            try
            {
                await using var connection = await OpenAsync(cancellationToken);
                await using var command = connection.CreateCommand();
                command.CommandText = "INSERT OR IGNORE INTO activity_outbox(event_id, payload, created_utc) VALUES ($id, $payload, $created)";
                command.Parameters.AddWithValue("$id", item.EventId.ToString("D"));
                command.Parameters.AddWithValue("$payload", protectedPayload);
                command.Parameters.AddWithValue("$created", DateTimeOffset.UtcNow.ToString("O"));
                await command.ExecuteNonQueryAsync(cancellationToken);
            }
            finally { _gate.Release(); }
        }
        finally { CryptographicOperations.ZeroMemory(protectedPayload); }
    }

    public async Task<IReadOnlyList<ActivitySessionItem>> ReadBatchAsync(int limit = 50, CancellationToken cancellationToken = default)
    {
        if (limit is < 1 or > 100) throw new ArgumentOutOfRangeException(nameof(limit));
        await _gate.WaitAsync(cancellationToken);
        try
        {
            await using var connection = await OpenAsync(cancellationToken);
            await using var command = connection.CreateCommand();
            command.CommandText = "SELECT payload FROM activity_outbox ORDER BY created_utc, event_id LIMIT $limit";
            command.Parameters.AddWithValue("$limit", limit);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            var items = new List<ActivitySessionItem>(limit);
            while (await reader.ReadAsync(cancellationToken))
            {
                var encrypted = (byte[])reader[0];
                var plain = CurrentUserDpapi.Unprotect(encrypted);
                CryptographicOperations.ZeroMemory(encrypted);
                try
                {
                    var item = JsonSerializer.Deserialize<ActivitySessionItem>(plain, JsonOptions)
                        ?? throw new InvalidDataException("Stored activity event is empty.");
                    items.Add(item);
                }
                finally { CryptographicOperations.ZeroMemory(plain); }
            }
            return items;
        }
        finally { _gate.Release(); }
    }

    public async Task AcknowledgeAsync(IReadOnlyCollection<Guid> eventIds, CancellationToken cancellationToken)
    {
        if (eventIds.Count == 0) return;
        await _gate.WaitAsync(cancellationToken);
        try
        {
            await using var connection = await OpenAsync(cancellationToken);
            await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
            foreach (var eventId in eventIds.Distinct())
            {
                await using var command = connection.CreateCommand();
                command.Transaction = (SqliteTransaction)transaction;
                command.CommandText = "DELETE FROM activity_outbox WHERE event_id = $id";
                command.Parameters.AddWithValue("$id", eventId.ToString("D"));
                await command.ExecuteNonQueryAsync(cancellationToken);
            }
            await transaction.CommitAsync(cancellationToken);
        }
        finally { _gate.Release(); }
    }

    public async Task EnqueueApplicationAsync(ApplicationActivityItem item, CancellationToken cancellationToken)
    {
        if (item.EventId == Guid.Empty || item.ExecutableName.Length is < 5 or > 160 || !item.ExecutableName.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) || item.ExecutableName.IndexOfAny([Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar, ':', '*', '?', '"', '<', '>', '|']) >= 0 || item.ExecutableName.Any(char.IsControl) || item.EndedAt <= item.StartedAt || item.EndedAt - item.StartedAt > TimeSpan.FromHours(24) || item.EndedAt > DateTimeOffset.UtcNow.AddMinutes(5))
            throw new InvalidDataException("Invalid application activity event.");
        var plain = JsonSerializer.SerializeToUtf8Bytes(item, JsonOptions);
        byte[] protectedPayload;
        try { protectedPayload = CurrentUserDpapi.Protect(plain); }
        finally { CryptographicOperations.ZeroMemory(plain); }
        try
        {
            await _gate.WaitAsync(cancellationToken);
            try
            {
                await using var connection = await OpenAsync(cancellationToken);
                await using var command = connection.CreateCommand();
                command.CommandText = "INSERT OR IGNORE INTO application_outbox(event_id, payload, created_utc) VALUES ($id, $payload, $created)";
                command.Parameters.AddWithValue("$id", item.EventId.ToString("D"));
                command.Parameters.AddWithValue("$payload", protectedPayload);
                command.Parameters.AddWithValue("$created", DateTimeOffset.UtcNow.ToString("O"));
                await command.ExecuteNonQueryAsync(cancellationToken);
            }
            finally { _gate.Release(); }
        }
        finally { CryptographicOperations.ZeroMemory(protectedPayload); }
    }

    public async Task<IReadOnlyList<ApplicationActivityItem>> ReadApplicationBatchAsync(int limit = 50, CancellationToken cancellationToken = default)
    {
        if (limit is < 1 or > 100) throw new ArgumentOutOfRangeException(nameof(limit));
        await _gate.WaitAsync(cancellationToken);
        try
        {
            await using var connection = await OpenAsync(cancellationToken);
            await using var command = connection.CreateCommand();
            command.CommandText = "SELECT payload FROM application_outbox ORDER BY created_utc, event_id LIMIT $limit";
            command.Parameters.AddWithValue("$limit", limit);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            var items = new List<ApplicationActivityItem>(limit);
            while (await reader.ReadAsync(cancellationToken))
            {
                var encrypted = (byte[])reader[0];
                var plain = CurrentUserDpapi.Unprotect(encrypted);
                CryptographicOperations.ZeroMemory(encrypted);
                try { items.Add(JsonSerializer.Deserialize<ApplicationActivityItem>(plain, JsonOptions) ?? throw new InvalidDataException("Stored application event is empty.")); }
                finally { CryptographicOperations.ZeroMemory(plain); }
            }
            return items;
        }
        finally { _gate.Release(); }
    }

    public async Task AcknowledgeApplicationsAsync(IReadOnlyCollection<Guid> eventIds, CancellationToken cancellationToken)
    {
        if (eventIds.Count == 0) return;
        await _gate.WaitAsync(cancellationToken);
        try
        {
            await using var connection = await OpenAsync(cancellationToken);
            await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
            foreach (var eventId in eventIds.Distinct())
            {
                await using var command = connection.CreateCommand();
                command.Transaction = (SqliteTransaction)transaction;
                command.CommandText = "DELETE FROM application_outbox WHERE event_id = $id";
                command.Parameters.AddWithValue("$id", eventId.ToString("D"));
                await command.ExecuteNonQueryAsync(cancellationToken);
            }
            await transaction.CommitAsync(cancellationToken);
        }
        finally { _gate.Release(); }
    }

    public async Task EnqueueScreenshotAsync(DeviceScreenshotItem item, CancellationToken cancellationToken)
    {
        if (item.EventId == Guid.Empty || item.ImageData.Length is < 4 or > 1_000_000 || item.ImageData[0] != 0xff || item.ImageData[1] != 0xd8 || item.ImageData[^2] != 0xff || item.ImageData[^1] != 0xd9 || item.CapturedAt > DateTimeOffset.UtcNow.AddMinutes(5))
            throw new InvalidDataException("Invalid device screenshot.");
        var protectedPayload = CurrentUserDpapi.Protect(item.ImageData);
        try
        {
            await _gate.WaitAsync(cancellationToken);
            try
            {
                await using var connection = await OpenAsync(cancellationToken);
                await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
                await using (var insert = connection.CreateCommand())
                {
                    insert.Transaction = (SqliteTransaction)transaction;
                    insert.CommandText = "INSERT OR IGNORE INTO screenshot_outbox(event_id, payload, captured_utc) VALUES ($id, $payload, $captured)";
                    insert.Parameters.AddWithValue("$id", item.EventId.ToString("D"));
                    insert.Parameters.AddWithValue("$payload", protectedPayload);
                    insert.Parameters.AddWithValue("$captured", item.CapturedAt.ToString("O"));
                    await insert.ExecuteNonQueryAsync(cancellationToken);
                }
                await using (var trim = connection.CreateCommand())
                {
                    trim.Transaction = (SqliteTransaction)transaction;
                    trim.CommandText = "DELETE FROM screenshot_outbox WHERE event_id NOT IN (SELECT event_id FROM screenshot_outbox ORDER BY captured_utc DESC LIMIT 24)";
                    await trim.ExecuteNonQueryAsync(cancellationToken);
                }
                await transaction.CommitAsync(cancellationToken);
            }
            finally { _gate.Release(); }
        }
        finally { CryptographicOperations.ZeroMemory(protectedPayload); }
    }

    public async Task<IReadOnlyList<DeviceScreenshotItem>> ReadScreenshotBatchAsync(int limit = 1, CancellationToken cancellationToken = default)
    {
        if (limit is < 1 or > 4) throw new ArgumentOutOfRangeException(nameof(limit));
        await _gate.WaitAsync(cancellationToken);
        try
        {
            await using var connection = await OpenAsync(cancellationToken);
            await using var command = connection.CreateCommand();
            command.CommandText = "SELECT event_id, payload, captured_utc FROM screenshot_outbox ORDER BY captured_utc, event_id LIMIT $limit";
            command.Parameters.AddWithValue("$limit", limit);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            var items = new List<DeviceScreenshotItem>(limit);
            while (await reader.ReadAsync(cancellationToken))
            {
                var encrypted = (byte[])reader[1];
                var plain = CurrentUserDpapi.Unprotect(encrypted);
                CryptographicOperations.ZeroMemory(encrypted);
                try { items.Add(new DeviceScreenshotItem(Guid.Parse(reader.GetString(0)), DateTimeOffset.Parse(reader.GetString(2), System.Globalization.CultureInfo.InvariantCulture), plain.ToArray())); }
                finally { CryptographicOperations.ZeroMemory(plain); }
            }
            return items;
        }
        finally { _gate.Release(); }
    }

    public async Task AcknowledgeScreenshotAsync(Guid eventId, CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            await using var connection = await OpenAsync(cancellationToken);
            await using var command = connection.CreateCommand();
            command.CommandText = "DELETE FROM screenshot_outbox WHERE event_id = $id";
            command.Parameters.AddWithValue("$id", eventId.ToString("D"));
            await command.ExecuteNonQueryAsync(cancellationToken);
        }
        finally { _gate.Release(); }
    }

    private async Task<SqliteConnection> OpenAsync(CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(_databasePath)!);
        var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = _databasePath, Mode = SqliteOpenMode.ReadWriteCreate, Cache = SqliteCacheMode.Shared }.ToString());
        await connection.OpenAsync(cancellationToken);
        await using var command = connection.CreateCommand();
        command.CommandText = "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS activity_outbox(event_id TEXT PRIMARY KEY, payload BLOB NOT NULL, created_utc TEXT NOT NULL); CREATE TABLE IF NOT EXISTS application_outbox(event_id TEXT PRIMARY KEY, payload BLOB NOT NULL, created_utc TEXT NOT NULL); CREATE TABLE IF NOT EXISTS screenshot_outbox(event_id TEXT PRIMARY KEY, payload BLOB NOT NULL, captured_utc TEXT NOT NULL);";
        await command.ExecuteNonQueryAsync(cancellationToken);
        return connection;
    }
}
