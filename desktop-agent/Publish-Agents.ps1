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
$nugetConfiguration = Join-Path $PSScriptRoot 'NuGet.Config'
foreach ($projectName in @('EnrollmentTool', 'SessionAgent', 'NativeMessagingHost')) {
    $projectFile = Join-Path $PSScriptRoot "$projectName\$projectName.csproj"
    $outputDirectory = Join-Path $PSScriptRoot "artifacts\win-x64\$projectName"
    & $DotnetExecutable restore $projectFile -r win-x64 --packages $packageDirectory --configfile $nugetConfiguration -p:SelfContained=true
    if ($LASTEXITCODE -ne 0) { throw "Dependency restore failed for $projectName." }
    & $DotnetExecutable publish $projectFile -c Release -r win-x64 --self-contained true --no-restore --output $outputDirectory
    if ($LASTEXITCODE -ne 0) { throw "Publish failed for $projectName." }
}
Write-Output 'Windows clients published under desktop-agent\artifacts\win-x64. Enrollment and starting the SessionAgent are separate manual steps.'
