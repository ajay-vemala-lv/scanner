param(
    [Parameter(Mandatory = $true)][string]$NativeHostExe,
    [Parameter(Mandatory = $true)][string]$ChromeExtensionId,
    [Parameter(Mandatory = $true)][string]$EdgeExtensionId
)

$resolvedExe = (Resolve-Path -LiteralPath $NativeHostExe).Path
if (-not (Test-Path -LiteralPath $resolvedExe -PathType Leaf)) { throw "Native host executable not found." }
foreach ($extensionId in @($ChromeExtensionId, $EdgeExtensionId)) {
    if ($extensionId -notmatch '^[a-p]{32}$') { throw "Extension IDs must be 32 lowercase a-p characters." }
}

$manifestPath = Join-Path $env:LOCALAPPDATA 'Luvetha\Workforce\com.luvetha.workforce_agent.json'
$manifestDirectory = Split-Path -Parent $manifestPath
New-Item -ItemType Directory -Force -Path $manifestDirectory | Out-Null
$manifest = @{
    name = 'com.luvetha.workforce_agent'
    description = 'Luvetha Workforce authenticated browser activity relay'
    path = $resolvedExe
    type = 'stdio'
    allowed_origins = @("chrome-extension://$ChromeExtensionId/", "chrome-extension://$EdgeExtensionId/")
} | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText($manifestPath, $manifest, [System.Text.UTF8Encoding]::new($false))

$chromeKey = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.luvetha.workforce_agent'
$edgeKey = 'HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.luvetha.workforce_agent'
New-Item -Path $chromeKey -Force | Out-Null
Set-Item -Path $chromeKey -Value $manifestPath
New-Item -Path $edgeKey -Force | Out-Null
Set-Item -Path $edgeKey -Value $manifestPath
Write-Output "Native messaging host registered for the current Windows user."
