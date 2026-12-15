using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace Luvetha.Agent.Core;

public sealed record BrowserActivityItem(Guid EventId, string Browser, string Domain, DateTimeOffset StartedAt, DateTimeOffset EndedAt);
public sealed record BrowserActivityRequest(int Protocol, string Type, IReadOnlyList<BrowserActivityItem> Items);
public sealed record BrowserActivityReply(IReadOnlyList<Guid> AcceptedEventIds);
internal sealed record ApiBrowserActivityReply(IReadOnlyList<Guid> AcceptedEventIds);
public sealed record ActivitySessionItem(Guid EventId, string Kind, DateTimeOffset StartedAt, DateTimeOffset EndedAt);
public sealed record ApplicationActivityItem(Guid EventId, string ExecutableName, DateTimeOffset StartedAt, DateTimeOffset EndedAt);
public sealed record DeviceScreenshotItem(Guid EventId, DateTimeOffset CapturedAt, byte[] ImageData);
public sealed record DevicePolicyViolationItem(Guid EventId, string Reason, DateTimeOffset OccurredAt);
public sealed record DevicePolicySnapshot(string Id, string Name, string Scope, int Version, int IdleThresholdSeconds, int WarningSeconds, bool AutoLock, bool CaptureScreenshots, int ScreenshotIntervalSeconds, IReadOnlyList<string> WebsiteAllowlist, IReadOnlyList<string> WebsiteBlocklist, IReadOnlyList<string> ApplicationAllowlist, IReadOnlyList<string> ApplicationBlocklist, JsonElement? WorkingHours);
public sealed record DevicePolicyReply(DevicePolicySnapshot? Policy, DevicePolicyException? Exception);
public sealed record DevicePolicyException(string Reason, DateTimeOffset ExpiresAt);
public sealed record DeviceHeartbeat(long Sequence, string EmployeePresence, string AgentVersion);
public sealed record RemoteDeviceCommand(string Id, string Type, DateTimeOffset ExpiresAt);
internal sealed record ApiAcceptedEvents(IReadOnlyList<Guid> AcceptedEventIds);

public static partial class BrowserActivityProtocol
{
    private static readonly JsonSerializerOptions StrictJson = new(JsonSerializerDefaults.Web)
    {
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        PropertyNameCaseInsensitive = false
    };

    [GeneratedRegex("^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$", RegexOptions.CultureInvariant)]
    private static partial Regex LabelPattern();

    public static BrowserActivityRequest Parse(ReadOnlySpan<byte> json)
    {
        var request = JsonSerializer.Deserialize<BrowserActivityRequest>(json, StrictJson)
            ?? throw new InvalidDataException("Empty native message.");
        if (request.Protocol != 1 || request.Type != "browser-activity-batch" || request.Items.Count is < 1 or > 50)
            throw new InvalidDataException("Unsupported native message.");
        var seen = new HashSet<Guid>();
        foreach (var item in request.Items)
        {
            if (item.EventId == Guid.Empty || !seen.Add(item.EventId)) throw new InvalidDataException("Invalid or duplicate event ID.");
            if (item.Browser is not ("CHROME" or "EDGE")) throw new InvalidDataException("Unsupported browser.");
            ValidateDomain(item.Domain);
            if (item.EndedAt <= item.StartedAt || item.EndedAt - item.StartedAt > TimeSpan.FromHours(2))
                throw new InvalidDataException("Invalid browser activity interval.");
            if (item.EndedAt > DateTimeOffset.UtcNow.AddMinutes(5)) throw new InvalidDataException("Future browser activity is invalid.");
        }
        return request;
    }

    public static void ValidateDomain(string domain)
    {
        if (string.IsNullOrWhiteSpace(domain) || domain.Length > 253 || domain != domain.ToLowerInvariant() || domain.EndsWith('.'))
            throw new InvalidDataException("Only a normalized hostname is accepted.");
        foreach (var label in domain.Split('.'))
            if (label.Length is < 1 or > 63 || !LabelPattern().IsMatch(label))
                throw new InvalidDataException("Only a hostname is accepted; URL paths and queries are not allowed.");
    }
}

public sealed class DeviceApiClient(HttpClient httpClient)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task<IReadOnlyList<Guid>> ForwardBrowserActivityAsync(BrowserActivityRequest request, CancellationToken cancellationToken)
    {
        ConfigureAuthentication();
        using var response = await httpClient.PostAsJsonAsync("api/device/browser-activity", new { items = request.Items }, JsonOptions, cancellationToken);
        response.EnsureSuccessStatusCode();
        var result = await response.Content.ReadFromJsonAsync<ApiBrowserActivityReply>(JsonOptions, cancellationToken);
        var sent = request.Items.Select(item => item.EventId).ToHashSet();
        return (result?.AcceptedEventIds ?? []).Where(sent.Contains).Distinct().ToArray();
    }

    public async Task<DevicePolicyReply> GetPolicyAsync(CancellationToken cancellationToken)
    {
        ConfigureAuthentication();
        return await httpClient.GetFromJsonAsync<DevicePolicyReply>("api/device/policy", JsonOptions, cancellationToken)
            ?? throw new InvalidDataException("Policy response was empty.");
    }

    public async Task AcknowledgePolicyAsync(string? policyId, int version, CancellationToken cancellationToken)
    {
        ConfigureAuthentication();
        using var response = await httpClient.PostAsJsonAsync("api/device/policy/ack", new { policyId, version }, JsonOptions, cancellationToken);
        response.EnsureSuccessStatusCode();
    }

    public async Task SendHeartbeatAsync(DeviceHeartbeat heartbeat, CancellationToken cancellationToken)
    {
        ConfigureAuthentication();
        using var response = await httpClient.PostAsJsonAsync("api/device/heartbeat", heartbeat, JsonOptions, cancellationToken);
        response.EnsureSuccessStatusCode();
    }

    public async Task<RemoteDeviceCommand?> GetNextCommandAsync(CancellationToken cancellationToken)
    {
        ConfigureAuthentication();
        var result = await httpClient.GetFromJsonAsync<ApiDeviceCommandReply>("api/device/commands/next", JsonOptions, cancellationToken);
        return result?.Command;
    }

    public async Task AcknowledgeCommandAsync(string commandId, bool succeeded, string result, CancellationToken cancellationToken)
    {
        ConfigureAuthentication();
        using var response = await httpClient.PostAsJsonAsync($"api/device/commands/{Uri.EscapeDataString(commandId)}/ack", new { status = succeeded ? "ACKNOWLEDGED" : "FAILED", result }, JsonOptions, cancellationToken);
        response.EnsureSuccessStatusCode();
    }

    public async Task<IReadOnlyList<Guid>> SendActivitySessionsAsync(IReadOnlyList<ActivitySessionItem> items, CancellationToken cancellationToken)
    {
        if (items.Count is < 1 or > 100) throw new ArgumentOutOfRangeException(nameof(items));
        ConfigureAuthentication();
        using var response = await httpClient.PostAsJsonAsync("api/device/activity-sessions", new { items }, JsonOptions, cancellationToken);
        response.EnsureSuccessStatusCode();
        var result = await response.Content.ReadFromJsonAsync<ApiAcceptedEvents>(JsonOptions, cancellationToken);
        var sent = items.Select(item => item.EventId).ToHashSet();
        return (result?.AcceptedEventIds ?? []).Where(sent.Contains).Distinct().ToArray();
    }

    public async Task<IReadOnlyList<Guid>> SendApplicationActivityAsync(IReadOnlyList<ApplicationActivityItem> items, CancellationToken cancellationToken)
    {
        if (items.Count is < 1 or > 100) throw new ArgumentOutOfRangeException(nameof(items));
        ConfigureAuthentication();
        using var response = await httpClient.PostAsJsonAsync("api/device/application-activity", new { items }, JsonOptions, cancellationToken);
        response.EnsureSuccessStatusCode();
        var result = await response.Content.ReadFromJsonAsync<ApiAcceptedEvents>(JsonOptions, cancellationToken);
        var sent = items.Select(item => item.EventId).ToHashSet();
        return (result?.AcceptedEventIds ?? []).Where(sent.Contains).Distinct().ToArray();
    }

    public async Task SendScreenshotAsync(DeviceScreenshotItem screenshot, CancellationToken cancellationToken)
    {
        if (screenshot.EventId == Guid.Empty || screenshot.ImageData.Length is < 4 or > 1_000_000) throw new ArgumentOutOfRangeException(nameof(screenshot));
        ConfigureAuthentication();
        var body = new { eventId = screenshot.EventId, capturedAt = screenshot.CapturedAt, imageBase64 = Convert.ToBase64String(screenshot.ImageData) };
        using var response = await httpClient.PostAsJsonAsync("api/device/screenshots", body, JsonOptions, cancellationToken);
        response.EnsureSuccessStatusCode();
    }

    public async Task SendPolicyViolationAsync(DevicePolicyViolationItem item, CancellationToken cancellationToken)
    {
        ConfigureAuthentication();
        using var response = await httpClient.PostAsJsonAsync("api/device/policy-violations", new { items = new[] { item } }, JsonOptions, cancellationToken);
        response.EnsureSuccessStatusCode();
    }

    private void ConfigureAuthentication()
    {
        var credentials = DeviceCredentialStore.Load();
        var baseAddress = new Uri(credentials.ApiBaseUrl.TrimEnd('/') + "/");
        if (httpClient.BaseAddress is null) httpClient.BaseAddress = baseAddress;
        else if (httpClient.BaseAddress != baseAddress) throw new InvalidOperationException("The API base URL cannot change after the client starts.");
        httpClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Device", credentials.DeviceSecret);
    }

    private sealed record ApiDeviceCommandReply(RemoteDeviceCommand? Command);
}
