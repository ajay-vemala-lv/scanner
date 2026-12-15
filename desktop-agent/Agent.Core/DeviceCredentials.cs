using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.Json;

namespace Luvetha.Agent.Core;

public sealed record DeviceCredentials(string ApiBaseUrl, string DeviceId, string DeviceSecret);

public static class DeviceCredentialStore
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly string CredentialPath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "Luvetha", "Workforce", "device-credential.bin");

    public static void Save(DeviceCredentials credentials)
    {
        Validate(credentials);
        var plain = JsonSerializer.SerializeToUtf8Bytes(credentials, JsonOptions);
        var protectedBytes = CurrentUserDpapi.Protect(plain);
        CryptographicOperations.ZeroMemory(plain);
        Directory.CreateDirectory(Path.GetDirectoryName(CredentialPath)!);
        var tempPath = CredentialPath + ".tmp";
        File.WriteAllBytes(tempPath, protectedBytes);
        CryptographicOperations.ZeroMemory(protectedBytes);
        File.Move(tempPath, CredentialPath, overwrite: true);
    }

    public static DeviceCredentials Load()
    {
        var protectedBytes = File.ReadAllBytes(CredentialPath);
        var plain = CurrentUserDpapi.Unprotect(protectedBytes);
        CryptographicOperations.ZeroMemory(protectedBytes);
        try
        {
            var credentials = JsonSerializer.Deserialize<DeviceCredentials>(plain, JsonOptions)
                ?? throw new InvalidDataException("Device credentials are empty.");
            Validate(credentials);
            return credentials;
        }
        finally { CryptographicOperations.ZeroMemory(plain); }
    }

    private static void Validate(DeviceCredentials credentials)
    {
        if (string.IsNullOrWhiteSpace(credentials.ApiBaseUrl) || !Uri.TryCreate(credentials.ApiBaseUrl, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttps && !(uri.IsLoopback && uri.Scheme == Uri.UriSchemeHttp)) ||
            !string.IsNullOrEmpty(uri.UserInfo) || !string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.Fragment))
            throw new InvalidDataException("API base URL must use HTTPS (HTTP is allowed only for loopback development). ");
        if (string.IsNullOrWhiteSpace(credentials.DeviceId) || string.IsNullOrWhiteSpace(credentials.DeviceSecret) || credentials.DeviceSecret.Length < 40)
            throw new InvalidDataException("Device credentials are invalid.");
    }
}

internal static class CurrentUserDpapi
{
    private const uint CryptProtectUiForbidden = 0x1;

    [StructLayout(LayoutKind.Sequential)]
    private struct DataBlob { public int Length; public IntPtr Data; }

    [DllImport("Crypt32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool CryptProtectData(ref DataBlob input, string? description, IntPtr entropy, IntPtr reserved, IntPtr prompt, uint flags, out DataBlob output);

    [DllImport("Crypt32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool CryptUnprotectData(ref DataBlob input, IntPtr description, IntPtr entropy, IntPtr reserved, IntPtr prompt, uint flags, out DataBlob output);

    [DllImport("Kernel32.dll", SetLastError = true)]
    private static extern IntPtr LocalFree(IntPtr memory);

    public static byte[] Protect(byte[] plain) => Transform(plain, protect: true);
    public static byte[] Unprotect(byte[] encrypted) => Transform(encrypted, protect: false);

    private static byte[] Transform(byte[] bytes, bool protect)
    {
        var inputMemory = Marshal.AllocHGlobal(bytes.Length);
        Marshal.Copy(bytes, 0, inputMemory, bytes.Length);
        var input = new DataBlob { Length = bytes.Length, Data = inputMemory };
        DataBlob output = default;
        try
        {
            var success = protect
                ? CryptProtectData(ref input, "Luvetha workforce device credential", IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, CryptProtectUiForbidden, out output)
                : CryptUnprotectData(ref input, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, CryptProtectUiForbidden, out output);
            if (!success) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            var result = new byte[output.Length];
            Marshal.Copy(output.Data, result, 0, output.Length);
            return result;
        }
        finally
        {
            Marshal.Copy(new byte[bytes.Length], 0, inputMemory, bytes.Length);
            Marshal.FreeHGlobal(inputMemory);
            if (output.Data != IntPtr.Zero)
            {
                Marshal.Copy(new byte[output.Length], 0, output.Data, output.Length);
                LocalFree(output.Data);
            }
        }
    }
}
