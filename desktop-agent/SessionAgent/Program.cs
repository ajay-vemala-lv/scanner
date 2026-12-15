using System.Diagnostics;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using Luvetha.Agent.Core;
using DrawingEncoder = System.Drawing.Imaging.Encoder;

namespace Luvetha.Agent.SessionAgent;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        using var instanceMutex = new Mutex(true, @"Local\Luvetha.Scanner.SessionAgent", out var firstInstance);
        if (!firstInstance) return;
        ApplicationConfiguration.Initialize();
        Application.Run(new AgentWindow());
    }
}

internal sealed class AgentWindow : Form
{
    private const int WmWtsSessionChange = 0x02B1;
    private const int WtsSessionLock = 0x7;
    private const int WtsSessionUnlock = 0x8;
    private readonly NotifyIcon _tray;
    private readonly System.Windows.Forms.Timer _timer;
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(12) };
    private readonly DeviceApiClient _api;
    private readonly OfflineActivityQueue _outbox = new();
    private readonly ApplicationActivityTracker _applications;
    private readonly SequenceCounter _sequence = new();
    private DevicePolicySnapshot? _policy;
    private DateTimeOffset _lastPolicySync = DateTimeOffset.MinValue;
    private DateTimeOffset _lastHeartbeat = DateTimeOffset.MinValue;
    private DateTimeOffset _lastCommandPoll = DateTimeOffset.MinValue;
    private DateTimeOffset _lastScreenshotCapture = DateTimeOffset.UtcNow;
    private DateTimeOffset _stateStarted = DateTimeOffset.UtcNow;
    private string _activityKind = "ACTIVE";
    private bool _deviceLocked;
    private bool _warningShown;
    private bool _lockedByPolicy;
    private bool _tickRunning;
    private bool _closing;
    private bool _closeReady;
    private Task _currentTick = Task.CompletedTask;
    private Task _syncTask = Task.CompletedTask;
    private Task<bool>? _lockTask;
    private DateTimeOffset _lastSyncAttempt = DateTimeOffset.MinValue;
    private string? _syncProblem;
    private bool _localProblem;
    private TaskCompletionSource<bool>? _lockConfirmation;
    private string _foregroundApp = "Unknown application";
    private string _lastApplicationWarning = "";
    private DateTimeOffset _lastApplicationWarningAt = DateTimeOffset.MinValue;
    private DateTimeOffset _lastViolationAt = DateTimeOffset.MinValue;
    private DateTimeOffset _lastViolationAttemptAt = DateTimeOffset.MinValue;
    private string _lastViolationApplication = "";
    private readonly Queue<DevicePolicyViolationItem> _pendingViolations = new();

    public AgentWindow()
    {
        _api = new DeviceApiClient(_http);
        _applications = new ApplicationActivityTracker(_outbox.EnqueueApplicationAsync);
        var trayMenu = new ContextMenuStrip();
        trayMenu.Items.Add("Monitoring status", null, (_, _) => ShowStatus());
        trayMenu.Items.Add("Exit agent", null, (_, _) => Close());
        _tray = new NotifyIcon
        {
            Icon = SystemIcons.Application,
            Text = "Luvetha monitoring is active",
            Visible = true,
            ContextMenuStrip = trayMenu
        };
        _timer = new System.Windows.Forms.Timer { Interval = 1000 };
        _timer.Tick += (_, _) => { if (!_tickRunning && !_closing) _currentTick = TickAsync(); };
        Text = "Luvetha Session Agent";
        ShowInTaskbar = false;
        WindowState = FormWindowState.Minimized;
        FormBorderStyle = FormBorderStyle.FixedToolWindow;
        Load += (_, _) => { Hide(); _timer.Start(); };
        FormClosing += HandleFormClosing;
        WTSRegisterSessionNotification(Handle, 0);
        _tray.ShowBalloonTip(6000, "Luvetha monitoring active", "This managed device records work activity. Screenshots are captured only when an administrator enables them in device policy.", ToolTipIcon.Info);
    }

    protected override void WndProc(ref Message message)
    {
        if (message.Msg == WmWtsSessionChange)
        {
            var change = message.WParam.ToInt32();
            _deviceLocked = change == WtsSessionLock || (change != WtsSessionUnlock && _deviceLocked);
            if (change == WtsSessionUnlock)
            {
                _deviceLocked = false;
                _lockedByPolicy = false;
                _warningShown = false;
            }
            if (change == WtsSessionLock) _lockConfirmation?.TrySetResult(true);
        }
        base.WndProc(ref message);
    }

    private async Task TickAsync()
    {
        if (_tickRunning) return;
        _tickRunning = true;
        try
        {
            var now = DateTimeOffset.UtcNow;
            var idle = InputIdle.SecondsSinceInput();
            _foregroundApp = ForegroundApplication.ReadExecutableName();
            var idleThreshold = _policy?.IdleThresholdSeconds ?? 300;
            var warningSeconds = _policy?.WarningSeconds ?? 30;
            var nextKind = _deviceLocked || idle >= idleThreshold ? "IDLE" : "ACTIVE";
            // Persist app samples before doing any network work. Failed policy/heartbeat calls must not stop collection.
            await _applications.ObserveAsync(nextKind == "ACTIVE" ? _foregroundApp : "", now);
            if (nextKind != _activityKind || now - _stateStarted >= TimeSpan.FromMinutes(1)) await TransitionAsync(nextKind, now);
            if (!_deviceLocked) EnforceApplicationPolicy(_foregroundApp, now);

            if (!_deviceLocked && idleThreshold > 0 && idle >= Math.Max(0, idleThreshold - warningSeconds) && idle < idleThreshold && !_warningShown)
            {
                _warningShown = true;
                _tray.ShowBalloonTip(6000, "Workstation will lock soon", $"Your device has been idle. Move the mouse or use the keyboard to stay signed in.", ToolTipIcon.Warning);
            }
            if (idle < Math.Max(0, idleThreshold - warningSeconds)) _warningShown = false;
            if (!_deviceLocked && _policy?.AutoLock == true && idle >= idleThreshold && !_lockedByPolicy && (_lockTask?.IsCompleted ?? true))
            {
                _lockTask = ApplyIdleLockAsync();
            }
            var screenshotInterval = TimeSpan.FromSeconds(_policy?.ScreenshotIntervalSeconds ?? 300);
            if (!_deviceLocked && _policy?.CaptureScreenshots == true && now - _lastScreenshotCapture >= screenshotInterval)
            {
                _lastScreenshotCapture = now;
                try
                {
                    var screenshot = ScreenshotCapture.CapturePrimaryMonitorJpeg();
                    await _outbox.EnqueueScreenshotAsync(new DeviceScreenshotItem(Guid.NewGuid(), now, screenshot), CancellationToken.None);
                    Array.Clear(screenshot, 0, screenshot.Length);
                }
                catch (Exception error) when (error is HttpRequestException or TaskCanceledException or ExternalException or InvalidOperationException)
                {
                    Debug.WriteLine($"Screenshot capture/upload failed: {error.GetType().Name}");
                }
            }
            _localProblem = false;
            if (_syncTask.IsCompleted && now - _lastSyncAttempt >= TimeSpan.FromSeconds(10))
            {
                _lastSyncAttempt = now;
                _syncTask = SynchronizeAsync();
            }
            UpdateTrayStatus();
        }
        catch (FileNotFoundException)
        {
            _tray.Text = "Luvetha · enrollment required";
        }
        catch (HttpRequestException)
        {
            _tray.Text = "Luvetha · offline, queueing activity";
        }
        catch (TaskCanceledException)
        {
            _tray.Text = "Luvetha · network timeout, queueing activity";
        }
        catch (Exception error)
        {
            _localProblem = true;
            _tray.Text = "Luvetha · local activity needs attention";
            Debug.WriteLine($"Agent tick failed: {error.GetType().Name}");
        }
        finally { _tickRunning = false; }
    }

    private async Task<bool> ApplyIdleLockAsync()
    {
        var locked = await RequestAndConfirmLockAsync();
        if (locked) _lockedByPolicy = true;
        return locked;
    }

    private async Task SynchronizeAsync()
    {
        _syncProblem = null;
        // App uploads get their own attempt even if another endpoint fails or times out.
        await TrySynchronizeAsync("application activity", FlushApplicationsAsync);
        if (!_closing) await TrySynchronizeAsync("activity sessions", FlushSessionsAsync);
        var now = DateTimeOffset.UtcNow;
        if (!_closing && now - _lastHeartbeat >= TimeSpan.FromSeconds(30))
        {
            _lastHeartbeat = now;
            await TrySynchronizeAsync("heartbeat", () => _api.SendHeartbeatAsync(new DeviceHeartbeat(_sequence.Next(), _deviceLocked ? "LOCKED" : _activityKind, "0.1.0"), CancellationToken.None));
        }
        if (!_closing && now - _lastPolicySync >= TimeSpan.FromSeconds(30))
        {
            _lastPolicySync = now;
            await TrySynchronizeAsync("policy", () => SyncPolicyAsync(now));
        }
        if (!_closing && now - _lastCommandPoll >= TimeSpan.FromSeconds(10))
        {
            _lastCommandPoll = now;
            await TrySynchronizeAsync("commands", () => ProcessRemoteCommandAsync(DateTimeOffset.UtcNow));
        }
        if (!_closing) await TrySynchronizeAsync("policy violations", () => FlushPolicyViolationAsync(DateTimeOffset.UtcNow));
        if (!_closing) await TrySynchronizeAsync("screenshots", FlushScreenshotsAsync);
        if (!_closing) UpdateTrayStatus();
    }

    private async Task TrySynchronizeAsync(string operation, Func<Task> action)
    {
        try { await action(); }
        catch (FileNotFoundException) { _syncProblem = "enrollment required"; }
        catch (HttpRequestException error)
        {
            _syncProblem ??= error.StatusCode == System.Net.HttpStatusCode.Unauthorized
                ? "device credentials rejected" : "upload pending, retrying";
            Debug.WriteLine($"{operation} sync deferred: {error.StatusCode?.ToString() ?? "network"}");
        }
        catch (TaskCanceledException) { _syncProblem ??= "network timeout, retrying"; }
        catch (Exception error)
        {
            _syncProblem ??= "upload needs attention";
            Debug.WriteLine($"{operation} sync failed: {error.GetType().Name}");
        }
    }

    private void UpdateTrayStatus()
    {
        _tray.Text = "Luvetha · " + (_localProblem ? "local activity needs attention" : _syncProblem
            ?? (_deviceLocked ? "locked" : _activityKind.ToLowerInvariant()));
    }

    private async void HandleFormClosing(object? sender, FormClosingEventArgs e)
    {
        if (_closeReady) return;
        e.Cancel = true;
        if (_closing) return;
        _closing = true;
        _timer.Stop();
        try
        {
            await _currentTick;
            // Finish the last interval on normal Exit. Uploads can resume from the durable queue next launch.
            await _applications.CompleteAsync(DateTimeOffset.UtcNow);
            await TransitionAsync(_activityKind, DateTimeOffset.UtcNow);
        }
        catch (Exception error)
        {
            Debug.WriteLine($"Final activity checkpoint failed: {error.GetType().Name}");
            if (e.CloseReason == CloseReason.UserClosing)
            {
                MessageBox.Show("The last activity interval could not be saved locally. The agent will remain open so it can retry. Check free disk space and your Windows profile permissions.", "Luvetha activity needs attention", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                _closing = false;
                _timer.Start();
                return;
            }
        }
        _lockConfirmation?.TrySetResult(false);
        _http.CancelPendingRequests();
        await _syncTask;
        _tray.Visible = false;
        _http.Dispose();
        _closeReady = true;
        Close();
    }

    private async Task ProcessRemoteCommandAsync(DateTimeOffset now)
    {
        var command = await _api.GetNextCommandAsync(CancellationToken.None);
        if (command is null) return;
        if (command.ExpiresAt <= now || command.Type != "LOCK_WORKSTATION")
        {
            await _api.AcknowledgeCommandAsync(command.Id, false, "Command expired or unsupported", CancellationToken.None);
            return;
        }
        var locked = await RequestAndConfirmLockAsync();
        await _api.AcknowledgeCommandAsync(command.Id, locked, locked ? "Windows session lock confirmed" : "Windows did not confirm the session lock", CancellationToken.None);
    }

    private async Task<bool> RequestAndConfirmLockAsync()
    {
        if (_deviceLocked) return true;
        var confirmation = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        _lockConfirmation = confirmation;
        if (!LockWorkStation()) { _lockConfirmation = null; return false; }
        try { return await confirmation.Task.WaitAsync(TimeSpan.FromSeconds(15)); }
        catch (TimeoutException) { return false; }
        finally { if (ReferenceEquals(_lockConfirmation, confirmation)) _lockConfirmation = null; }
    }

    private async Task SyncPolicyAsync(DateTimeOffset now)
    {
        try
        {
            var reply = await _api.GetPolicyAsync(CancellationToken.None);
            _policy = reply.Exception is null ? reply.Policy : null;
            await _api.AcknowledgePolicyAsync(_policy?.Id, _policy?.Version ?? 0, CancellationToken.None);
            _lastPolicySync = now;
        }
        catch (HttpRequestException error) when (error.StatusCode == System.Net.HttpStatusCode.Unauthorized)
        {
            _policy = null;
            _lastPolicySync = now;
        }
        catch (HttpRequestException) { /* Keep the last authenticated policy while temporarily offline. */ }
    }

    private async Task FlushOutboxAsync()
    {
        var items = await _outbox.ReadBatchAsync(50, CancellationToken.None);
        if (items.Count > 0)
        {
            var acknowledged = await _api.SendActivitySessionsAsync(items, CancellationToken.None);
            await _outbox.AcknowledgeAsync(acknowledged, CancellationToken.None);
        }
        var applications = await _outbox.ReadApplicationBatchAsync(50, CancellationToken.None);
        if (applications.Count > 0)
        {
            var acknowledged = await _api.SendApplicationActivityAsync(applications, CancellationToken.None);
            await _outbox.AcknowledgeApplicationsAsync(acknowledged, CancellationToken.None);
        }
        var screenshots = await _outbox.ReadScreenshotBatchAsync(1, CancellationToken.None);
        foreach (var screenshot in screenshots)
        {
            try { await _api.SendScreenshotAsync(screenshot, CancellationToken.None); }
            catch (HttpRequestException error) when (error.StatusCode == System.Net.HttpStatusCode.Forbidden)
            {
                Debug.WriteLine("Queued screenshot discarded because current device policy does not allow upload.");
            }
            await _outbox.AcknowledgeScreenshotAsync(screenshot.EventId, CancellationToken.None);
            Array.Clear(screenshot.ImageData, 0, screenshot.ImageData.Length);
        }
    }

    private void TrackForegroundApplication(string executableName, DateTimeOffset now)
    {
        if (string.Equals(executableName, _applicationName, StringComparison.OrdinalIgnoreCase) && now - _applicationStarted < TimeSpan.FromMinutes(1)) return;
        if (_applicationName.Length > 0 && now > _applicationStarted)
        {
            var item = new ApplicationActivityItem(Guid.NewGuid(), _applicationName, _applicationStarted, now);
            _ = _outbox.EnqueueApplicationAsync(item, CancellationToken.None).ContinueWith(task =>
            {
                if (task.Exception is not null) Debug.WriteLine($"Application outbox write failed: {task.Exception.GetBaseException().GetType().Name}");
            }, TaskScheduler.Default);
        }
        _applicationName = executableName;
        _applicationStarted = now;
    }

    private void EnforceApplicationPolicy(string executableName, DateTimeOffset now)
    {
        if (_policy is null || executableName.Length == 0) { _lastViolationApplication = ""; return; }
        var blocked = _policy.ApplicationBlocklist.Contains(executableName, StringComparer.OrdinalIgnoreCase)
            || (_policy.ApplicationAllowlist.Count > 0 && !_policy.ApplicationAllowlist.Contains(executableName, StringComparer.OrdinalIgnoreCase));
        if (!blocked) { _lastViolationApplication = ""; return; }

        if (!string.Equals(_lastViolationApplication, executableName, StringComparison.OrdinalIgnoreCase)
            || now - _lastViolationAt >= TimeSpan.FromMinutes(5))
        {
            _lastViolationApplication = executableName;
            _lastViolationAt = now;
            if (_pendingViolations.Count < 50) _pendingViolations.Enqueue(new DevicePolicyViolationItem(Guid.NewGuid(), $"Restricted foreground application: {executableName}", now));
        }

        if (!string.Equals(_lastApplicationWarning, executableName, StringComparison.OrdinalIgnoreCase)
            || now - _lastApplicationWarningAt >= TimeSpan.FromSeconds(30))
        {
            _lastApplicationWarning = executableName;
            _lastApplicationWarningAt = now;
            _tray.ShowBalloonTip(6000, "Application restricted by company policy", $"{executableName} will be asked to close. Save your work in permitted applications.", ToolTipIcon.Warning);
        }

        // CloseMainWindow asks the foreground app to exit cleanly. Windows application
        // control (AppLocker/WDAC) is needed to prevent relaunch or enforce background apps.
        try
        {
            var processId = ForegroundApplication.ReadProcessId();
            if (processId > 0)
            {
                using var process = Process.GetProcessById(processId);
                if (!process.HasExited && process.MainWindowHandle != IntPtr.Zero) process.CloseMainWindow();
            }
        }
        catch (ArgumentException) { }
        catch (InvalidOperationException) { }
    }

    private async Task FlushPolicyViolationAsync(DateTimeOffset now)
    {
        if (_pendingViolations.Count == 0 || now - _lastViolationAttemptAt < TimeSpan.FromSeconds(30)) return;
        _lastViolationAttemptAt = now;
        try
        {
            await _api.SendPolicyViolationAsync(_pendingViolations.Peek(), CancellationToken.None);
            _pendingViolations.Dequeue();
        }
        catch (HttpRequestException error)
        {
            Debug.WriteLine($"Policy violation upload deferred: {error.StatusCode?.ToString() ?? "network"}");
        }
    }

    private void Transition(string newKind, DateTimeOffset? at = null)
    {
        var now = at ?? DateTimeOffset.UtcNow;
        if (now <= _stateStarted) return;
        var ended = new ActivitySessionItem(Guid.NewGuid(), _activityKind, _stateStarted, now);
        _ = _outbox.EnqueueAsync(ended, CancellationToken.None).ContinueWith(task =>
        {
            if (task.Exception is not null) Debug.WriteLine($"Outbox write failed: {task.Exception.GetBaseException().GetType().Name}");
        }, TaskScheduler.Default);
        _activityKind = newKind;
        _stateStarted = now;
    }

    private void ShowStatus()
    {
        var status = _deviceLocked ? "Locked" : _activityKind == "IDLE" ? "Idle" : "Active";
        MessageBox.Show($"Monitoring status: {status}\nForeground application: {_foregroundApp}\nPolicy: {_policy?.Name ?? "Default device settings"}\nScreenshots: {(_policy?.CaptureScreenshots == true ? $"every {_policy.ScreenshotIntervalSeconds} seconds while unlocked" : "disabled by policy")}\n\nOnly application executable names and active/idle intervals are recorded. Keystrokes and window titles are not collected.", "Luvetha workforce agent", MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    [DllImport("wtsapi32.dll", SetLastError = true)] private static extern bool WTSRegisterSessionNotification(IntPtr windowHandle, int flags);
    [DllImport("wtsapi32.dll", SetLastError = true)] private static extern bool WTSUnRegisterSessionNotification(IntPtr windowHandle);
    [DllImport("user32.dll", SetLastError = true)] private static extern bool LockWorkStation();

    protected override void Dispose(bool disposing)
    {
        if (disposing) { WTSUnRegisterSessionNotification(Handle); _tray.Dispose(); _timer.Dispose(); }
        base.Dispose(disposing);
    }
}

internal static class ScreenshotCapture
{
    public static byte[] CapturePrimaryMonitorJpeg()
    {
        var bounds = Screen.PrimaryScreen?.Bounds ?? throw new InvalidOperationException("No primary display is available.");
        var scale = Math.Min(1d, 1440d / bounds.Width);
        var width = Math.Max(1, (int)Math.Round(bounds.Width * scale));
        var height = Math.Max(1, (int)Math.Round(bounds.Height * scale));
        using var source = new Bitmap(bounds.Width, bounds.Height);
        using (var sourceGraphics = Graphics.FromImage(source))
            sourceGraphics.CopyFromScreen(bounds.Left, bounds.Top, 0, 0, bounds.Size);
        using var bitmap = new Bitmap(width, height);
        using (var graphics = Graphics.FromImage(bitmap))
        {
            graphics.CompositingQuality = CompositingQuality.HighSpeed;
            graphics.InterpolationMode = InterpolationMode.HighQualityBilinear;
            graphics.SmoothingMode = SmoothingMode.None;
            graphics.DrawImage(source, 0, 0, width, height);
        }

        var encoder = ImageCodecInfo.GetImageEncoders().First(codec => codec.FormatID == ImageFormat.Jpeg.Guid);
        foreach (var quality in new long[] { 55, 40, 25 })
        {
            using var output = new MemoryStream();
            using var parameters = new EncoderParameters(1);
            parameters.Param[0] = new EncoderParameter(DrawingEncoder.Quality, quality);
            bitmap.Save(output, encoder, parameters);
            if (output.Length <= 1_000_000) return output.ToArray();
        }
        throw new InvalidOperationException("The screenshot is larger than the 1 MB upload limit.");
    }
}

internal static class InputIdle
{
    [StructLayout(LayoutKind.Sequential)] private struct LastInputInfo { public uint Size; public uint Tick; }
    [DllImport("user32.dll", SetLastError = true)] private static extern bool GetLastInputInfo(ref LastInputInfo info);

    public static int SecondsSinceInput()
    {
        var info = new LastInputInfo { Size = (uint)Marshal.SizeOf<LastInputInfo>() };
        if (!GetLastInputInfo(ref info)) return 0;
        var elapsed = unchecked((uint)Environment.TickCount - info.Tick);
        return (int)Math.Min(int.MaxValue, elapsed / 1000);
    }
}

internal static class ForegroundApplication
{
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

    public static string ReadExecutableName()
    {
        try
        {
            _ = GetWindowThreadProcessId(GetForegroundWindow(), out var processId);
            if (processId == 0) return "Unknown application";
            using var process = Process.GetProcessById((int)processId);
            return process.ProcessName + ".exe";
        }
        catch { return "Restricted application"; }
    }

    public static int ReadProcessId()
    {
        _ = GetWindowThreadProcessId(GetForegroundWindow(), out var processId);
        return processId <= int.MaxValue ? (int)processId : 0;
    }
}

internal sealed class SequenceCounter
{
    private readonly string _path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Luvetha", "Workforce", "heartbeat-sequence.txt");
    private long _last;

    public long Next()
    {
        Directory.CreateDirectory(Path.GetDirectoryName(_path)!);
        if (_last == 0 && long.TryParse(File.Exists(_path) ? File.ReadAllText(_path) : null, out var saved)) _last = saved;
        _last = Math.Max(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), _last + 1);
        var temporary = _path + ".tmp";
        File.WriteAllText(temporary, _last.ToString(System.Globalization.CultureInfo.InvariantCulture));
        File.Move(temporary, _path, overwrite: true);
        return _last;
    }
}
