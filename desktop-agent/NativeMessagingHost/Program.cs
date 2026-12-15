using System.Buffers.Binary;
using System.Net.Http.Json;
using System.Text.Json;
using Luvetha.Agent.Core;

const int MaximumMessageBytes = 1_048_576;
var input = Console.OpenStandardInput();
var output = Console.OpenStandardOutput();
using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
var api = new DeviceApiClient(http);

while (true)
{
    var frame = await ReadFrameAsync(input, MaximumMessageBytes);
    if (frame is null) break;
    object reply;
    try
    {
        using var message = JsonDocument.Parse(frame);
        var root = message.RootElement;
        if (root.ValueKind == JsonValueKind.Object && root.EnumerateObject().Count() == 2 &&
            root.TryGetProperty("protocol", out var protocol) && protocol.GetInt32() == 1 &&
            root.TryGetProperty("type", out var type) && type.GetString() == "get-browser-policy")
        {
            var policy = await api.GetPolicyAsync(CancellationToken.None);
            reply = new { policy = policy.Policy, exception = policy.Exception };
        }
        else
        {
            var request = BrowserActivityProtocol.Parse(frame);
            var accepted = await api.ForwardBrowserActivityAsync(request, CancellationToken.None);
            reply = new { acceptedEventIds = accepted };
        }
    }
    catch (Exception)
    {
        await Console.Error.WriteLineAsync("Native messaging request failed; the extension will retain its queue and last valid policy.");
        reply = new { acceptedEventIds = Array.Empty<Guid>() };
    }

    var response = JsonSerializer.SerializeToUtf8Bytes(reply);
    await WriteFrameAsync(output, response, MaximumMessageBytes);
}

static async Task<byte[]?> ReadFrameAsync(Stream input, int maximumBytes)
{
    var header = new byte[4];
    var first = await input.ReadAsync(header.AsMemory(0, 4));
    if (first == 0) return null;
    await ReadExactlyAsync(input, header.AsMemory(first, 4 - first));
    var length = BinaryPrimitives.ReadUInt32LittleEndian(header);
    if (length == 0 || length > maximumBytes)
    throw new InvalidDataException("Native message size is outside the allowed range.");
    var message = new byte[length];
    await ReadExactlyAsync(input, message);
    return message;
}

static async Task ReadExactlyAsync(Stream input, Memory<byte> destination)
{
    var offset = 0;
    while (offset < destination.Length)
    {
        var count = await input.ReadAsync(destination[offset..]);
        if (count == 0) throw new EndOfStreamException("Native message frame ended early.");
        offset += count;
    }
}

static async Task WriteFrameAsync(Stream output, byte[] message, int maximumBytes)
{
    if (message.Length > maximumBytes) throw new InvalidDataException("Native response is too large.");
    var header = new byte[4];
    BinaryPrimitives.WriteUInt32LittleEndian(header, (uint)message.Length);
    await output.WriteAsync(header);
    await output.WriteAsync(message);
    await output.FlushAsync();
}
