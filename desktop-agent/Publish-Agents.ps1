param(
    [string]$DotnetExecutable
)

$ErrorActionPreference = 'Stop'
if (-not $DotnetExecutable) {
    $dotnetCommand = Get-Command dotnet -ErrorAction SilentlyContinue
    if ($dotnetCommand) { $DotnetExecutable = $dotnetCommand.Source }
    else { $DotnetExecutable = Join-Path $env:ProgramFiles 'dotnet\dotnet.exe' }
}
if (-not (Test-Path -LiteralPath $DotnetExecutable -PathType Leaf)) {
    throw 'Install the .NET 10 SDK or pass -DotnetExecutable with its absolute path.'
}

$packageDirectory = Join-Path $PSScriptRoot '.packages'
$packageFeed = Join-Path $PSScriptRoot '.nuget-feed'
$restoreConfiguration = Join-Path $packageDirectory 'NuGet.Config'
New-Item -ItemType Directory -Path $packageDirectory, $packageFeed -Force | Out-Null
Get-ChildItem $packageDirectory -Recurse -Filter '*.nupkg' | Where-Object { $_.DirectoryName -ne $packageFeed } | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $packageFeed $_.Name) -Force
}
$escapedPackageFeed = [System.Security.SecurityElement]::Escape([System.IO.Path]::GetFullPath($packageFeed))
$packageSource = if (Get-ChildItem $packageFeed -Filter '*.nupkg' -File | Select-Object -First 1) {
    "<add key=`"local`" value=`"$escapedPackageFeed`"/>"
} else {
    '<add key="nuget.org" value="https://api.nuget.org/v3/index.json"/>'
}
$restoreConfigContent = "<?xml version=`"1.0`" encoding=`"utf-8`"?><configuration><packageSources><clear/>$packageSource</packageSources></configuration>"
[System.IO.File]::WriteAllText($restoreConfiguration, $restoreConfigContent, [System.Text.UTF8Encoding]::new($false))
foreach ($projectName in @('EnrollmentTool', 'SessionAgent', 'NativeMessagingHost')) {
    $projectFile = Join-Path $PSScriptRoot "$projectName\$projectName.csproj"
    $outputDirectory = Join-Path $PSScriptRoot "artifacts\win-x64\$projectName"
    & $DotnetExecutable restore $projectFile -r win-x64 --packages $packageDirectory --configfile $restoreConfiguration -p:SelfContained=true -p:NuGetAudit=false
    if ($LASTEXITCODE -ne 0) { throw "Dependency restore failed for $projectName." }
    & $DotnetExecutable publish $projectFile -c Release -r win-x64 --self-contained true --no-restore --output $outputDirectory
    if ($LASTEXITCODE -ne 0) { throw "Publish failed for $projectName." }
}
$artifactRoot = Join-Path $PSScriptRoot 'artifacts'
$stage = Join-Path $artifactRoot '.package-stage'
$archive = Join-Path $artifactRoot 'Luvetha-Windows-Agent-win-x64.zip'
$artifactFullPath = [System.IO.Path]::GetFullPath($artifactRoot).TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
$stageFullPath = [System.IO.Path]::GetFullPath($stage)
if (-not $stageFullPath.StartsWith($artifactFullPath, [System.StringComparison]::OrdinalIgnoreCase)) { throw 'Package staging directory must remain inside the artifacts directory.' }
if (Test-Path -LiteralPath $stageFullPath) { Remove-Item -LiteralPath $stageFullPath -Recurse -Force }
New-Item -ItemType Directory -Path (Join-Path $stage 'artifacts\win-x64') -Force | Out-Null
foreach ($directory in @('EnrollmentTool', 'SessionAgent', 'NativeMessagingHost')) {
    Copy-Item -LiteralPath (Join-Path $artifactRoot "win-x64\$directory") -Destination (Join-Path $stage 'artifacts\win-x64') -Recurse -Force
}
foreach ($file in @('Install-EmployeeAgent.ps1', 'Install-SessionAgent.ps1', 'Uninstall-SessionAgent.ps1', 'Install-NativeMessagingHost.ps1', 'Uninstall-NativeMessagingHost.ps1', 'Windows-Employee-Quickstart.md')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $stage -Force
}
if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive -Force }
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $archive -CompressionLevel Optimal
Remove-Item -LiteralPath $stageFullPath -Recurse -Force
Write-Output "Windows clients published and packaged: $archive. Enrollment requires an administrator-issued one-time token."
