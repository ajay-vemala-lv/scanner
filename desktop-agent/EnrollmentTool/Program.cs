using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Luvetha.Agent.Core;

Console.WriteLine("Luvetha Workforce device enrollment");
Console.Write("API base URL (HTTPS required): ");
var apiBaseUrl = Console.ReadLine()?.Trim().TrimEnd('/') ?? "";
Console.Write("One-time enrollment token: ");
var enrollmentToken = ReadSecret();
if (string.IsNullOrWhiteSpace(enrollmentToken)) return Fail("Enrollment token is required.");

try
{
    var inventory = WindowsDeviceInventory.Capture();
    var jsonOptions = new JsonSerializerOptions(JsonSerializerDefaults.Web) { DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };
    using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(20) };
    var uri = new Uri(apiBaseUrl + "/api/device/enroll", UriKind.Absolute);
    if (uri.Scheme != Uri.UriSchemeHttps && !(uri.IsLoopback && uri.Scheme == Uri.UriSchemeHttp)) return Fail("Use HTTPS, except for loopback development.");
    using var response = await http.PostAsJsonAsync(uri, new
    {
        enrollmentToken,
        name = Environment.MachineName,
        osName = inventory.OsName,
        osVersion = inventory.OsVersion,
        manufacturer = inventory.Manufacturer,
        model = inventory.Model,
        processor = inventory.Processor,
        ramBytes = inventory.RamBytes,
        storageBytes = inventory.StorageBytes,
        agentVersion = "0.1.0"
    }, jsonOptions);
    if (!response.IsSuccessStatusCode) return Fail($"Enrollment failed with HTTP {(int)response.StatusCode}. Ask an administrator to issue a new token if it expired.");
    var result = await response.Content.ReadFromJsonAsync<EnrollmentResponse>() ?? throw new InvalidDataException("The enrollment response was empty.");
    DeviceCredentialStore.Save(new DeviceCredentials(apiBaseUrl, result.DeviceId, result.DeviceSecret));
    Console.WriteLine($"This device is registered with {result.OrganizationName}.");
    Console.WriteLine("The device credential is stored protected for this Windows user. Keep this user profile and device secured.");
    return 0;
}
catch (Exception)
{
    return Fail("Enrollment could not complete. Check the API URL and connection, then contact IT support.");
}

static string ReadSecret()
{
    var chars = new List<char>();
    while (true)
    {
        var key = Console.ReadKey(intercept: true);
        if (key.Key == ConsoleKey.Enter) { Console.WriteLine(); break; }
        if (key.Key == ConsoleKey.Backspace && chars.Count > 0) { chars.RemoveAt(chars.Count - 1); continue; }
        if (!char.IsControl(key.KeyChar)) chars.Add(key.KeyChar);
    }
    return new string(chars.ToArray());
}

static int Fail(string message)
{
    Console.Error.WriteLine(message);
    return 1;
}

sealed record EnrollmentResponse(string DeviceId, string DeviceSecret, string OrganizationName, DateTimeOffset RegisteredAt);
