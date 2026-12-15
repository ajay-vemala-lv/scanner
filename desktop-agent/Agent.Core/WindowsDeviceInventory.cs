using System.Management;
using EnumerationOptions = System.Management.EnumerationOptions;

namespace Luvetha.Agent.Core;

public sealed record WindowsDeviceInventory(
    string OsName,
    string OsVersion,
    string? Manufacturer,
    string? Model,
    string? Processor,
    long? RamBytes,
    long? StorageBytes)
{
    public static WindowsDeviceInventory Capture()
    {
        var computer = QueryFirst(
            "SELECT Manufacturer, Model, TotalPhysicalMemory FROM Win32_ComputerSystem");
        var os = QueryFirst(
            "SELECT Caption, Version, BuildNumber FROM Win32_OperatingSystem");
        var processor = QueryFirst("SELECT Name FROM Win32_Processor");
        var storage = QuerySum(
            "SELECT Size FROM Win32_LogicalDisk WHERE DriveType = 3", "Size");

        var displayName = GetString(os, "Caption") ?? "Windows";
        var version = GetString(os, "Version");
        var build = GetString(os, "BuildNumber");

        return new WindowsDeviceInventory(
            displayName,
            string.Join(" ", new[] { version, build }
                .Where(value => !string.IsNullOrWhiteSpace(value))),
            GetString(computer, "Manufacturer"),
            GetString(computer, "Model"),
            GetString(processor, "Name"),
            GetInt64(computer, "TotalPhysicalMemory"),
            storage);
    }

    private static ManagementObjectSearcher CreateSearcher(string query)
    {
        return new ManagementObjectSearcher(query)
        {
            Options = new EnumerationOptions
            {
                Timeout = TimeSpan.FromSeconds(8),
                ReturnImmediately = true,
                Rewindable = false
            }
        };
    }

    private static IReadOnlyDictionary<string, string?>? QueryFirst(string query)
    {
        try
        {
            using var searcher = CreateSearcher(query);
            using var results = searcher.Get();

            foreach (ManagementBaseObject item in results)
            {
                using (item)
                {
                    return item.Properties
                        .Cast<PropertyData>()
                        .ToDictionary(
                            property => property.Name,
                            property => property.Value?.ToString(),
                            StringComparer.OrdinalIgnoreCase);
                }
            }
        }
        catch (ManagementException) { }
        catch (UnauthorizedAccessException) { }
        catch (PlatformNotSupportedException) { }

        return null;
    }

    private static long? QuerySum(string query, string property)
    {
        try
        {
            using var searcher = CreateSearcher(query);
            using var results = searcher.Get();

            long total = 0;
            var found = false;

            foreach (ManagementBaseObject item in results)
            {
                using (item)
                {
                    if (!long.TryParse(item[property]?.ToString(), out var size)
                        || size <= 0)
                    {
                        continue;
                    }

                    total = checked(total + size);
                    found = true;
                }
            }

            return found ? total : null;
        }
        catch (ManagementException) { return null; }
        catch (UnauthorizedAccessException) { return null; }
        catch (OverflowException) { return null; }
        catch (PlatformNotSupportedException) { return null; }
    }

    private static string? GetString(
        IReadOnlyDictionary<string, string?>? item,
        string property) =>
        item is not null
        && item.TryGetValue(property, out var value)
        && !string.IsNullOrWhiteSpace(value)
            ? value.Trim()
            : null;

    private static long? GetInt64(
        IReadOnlyDictionary<string, string?>? item,
        string property) =>
        item is not null
        && item.TryGetValue(property, out var value)
        && long.TryParse(value, out var number)
        && number > 0
            ? number
            : null;
}