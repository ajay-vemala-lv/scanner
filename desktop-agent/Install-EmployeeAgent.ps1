$ErrorActionPreference = 'Stop'

$enrollmentTool = Join-Path $PSScriptRoot 'artifacts\win-x64\EnrollmentTool\EnrollmentTool.exe'
$sessionAgent = Join-Path $PSScriptRoot 'artifacts\win-x64\SessionAgent\SessionAgent.exe'
$sessionInstaller = Join-Path $PSScriptRoot 'Install-SessionAgent.ps1'
foreach ($path in @($enrollmentTool, $sessionAgent, $sessionInstaller)) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Required agent file is missing: $path" }
}

Write-Output 'This visible workforce agent records application and active/idle intervals. Screenshots are off until enabled in company policy.'
Write-Output 'Enrollment will ask for the company HTTPS API address and a one-time token from your administrator.'
& $enrollmentTool
if ($LASTEXITCODE -ne 0) { throw 'Device enrollment did not complete. The Session Agent was not installed.' }

& $sessionInstaller -AgentExecutable $sessionAgent
Start-ScheduledTask -TaskName 'Luvetha Workforce Session Agent'
Write-Output 'Enrollment and installation are complete. The agent is running in the current Windows user session and will start at sign-in.'
