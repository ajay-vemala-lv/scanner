param([switch]$RemoveDeviceCredential)

$chromeKey = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.luvetha.workforce_agent'
$edgeKey = 'HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.luvetha.workforce_agent'
$manifestPath = Join-Path $env:LOCALAPPDATA 'Luvetha\Workforce\com.luvetha.workforce_agent.json'
Remove-Item -LiteralPath $chromeKey -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $edgeKey -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $manifestPath -Force -ErrorAction SilentlyContinue
if ($RemoveDeviceCredential) {
    $credentialPath = Join-Path $env:LOCALAPPDATA 'Luvetha\Workforce\device-credential.bin'
    Remove-Item -LiteralPath $credentialPath -Force -ErrorAction SilentlyContinue
}
Write-Output 'Native messaging host registration removed for the current Windows user.'
