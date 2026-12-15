namespace Luvetha.Agent.Core;

/// <summary>Turns foreground samples into intervals and retains failed outbox writes for retry.</summary>
public sealed class ApplicationActivityTracker(Func<ApplicationActivityItem, CancellationToken, Task> persist)
{
    private readonly Queue<ApplicationActivityItem> _pending = new();
    private string _executable = "";
    private DateTimeOffset _started;
    private DateTimeOffset _lastObserved;

    public async Task ObserveAsync(string executableName, DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        var executable = IsExecutableName(executableName) ? executableName : "";
        // A suspended process cannot observe activity. Do not attribute a sleep/resume gap to the last app.
        if (_lastObserved != default && (now < _lastObserved || now - _lastObserved > TimeSpan.FromSeconds(10)))
        {
            EndInterval(_lastObserved.AddSeconds(1));
            _executable = "";
            _started = now;
        }
        if (!string.Equals(executable, _executable, StringComparison.OrdinalIgnoreCase)
            || now - _started >= TimeSpan.FromMinutes(1))
        {
            EndInterval(now);
            _executable = executable;
            _started = now;
        }
        _lastObserved = now;
        await PersistPendingAsync(cancellationToken);
    }

    public async Task CompleteAsync(DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        var end = _lastObserved != default && now - _lastObserved > TimeSpan.FromSeconds(10)
            ? _lastObserved.AddSeconds(1) : now;
        EndInterval(end);
        _executable = "";
        _started = now;
        _lastObserved = now;
        await PersistPendingAsync(cancellationToken);
    }

    public static bool IsExecutableName(string value) => value.Length is >= 5 and <= 160
        && value.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)
        && value.IndexOfAny(['\\', '/', ':', '*', '?', '"', '<', '>', '|']) < 0
        && !value.Any(char.IsControl);

    private void EndInterval(DateTimeOffset endedAt)
    {
        if (_executable.Length > 0 && endedAt > _started)
            _pending.Enqueue(new ApplicationActivityItem(Guid.NewGuid(), _executable, _started, endedAt));
    }

    private async Task PersistPendingAsync(CancellationToken cancellationToken)
    {
        while (_pending.Count > 0)
        {
            // Preserve the event ID if a write commits but acknowledgement fails: SQLite insertion is idempotent.
            await persist(_pending.Peek(), cancellationToken);
            _pending.Dequeue();
        }
    }
}
