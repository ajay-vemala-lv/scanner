param(
    [Parameter(Mandatory = $true)]
    [ValidateScript({ Test-Path -LiteralPath $_ -PathType Leaf })]
    [string]$AgentExecutable
)

$resolvedAgent = (Resolve-Path -LiteralPath $AgentExecutable).Path
$taskName = 'Luvetha Workforce Session Agent'
$action = New-ScheduledTaskAction -Execute $resolvedAgent
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Days 0)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Visible per-user Luvetha workforce activity agent for enrolled company devices.' -Force | Out-Null
Write-Output "Registered '$taskName' for the current interactive user. Sign out and back in, or start it from Task Scheduler."
