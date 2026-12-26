# Standalone in a fresh x64 PowerShell 7 process. No PID input, installer or app.
param([string]$Toolkit=$PSScriptRoot)
$ErrorActionPreference='Stop'
$main=foreach($name in 'windows-fast.cs','job-launch.cs'){
    Get-Content -Raw -LiteralPath (Join-Path $Toolkit $name)
}
$src=($main+@((Get-Content -Raw -LiteralPath "$PSScriptRoot/resident.cs"))) -join [Environment]::NewLine
Add-Type -TypeDefinition $src
$d=[SavrionTrial.JobSource]::RequireEx2()
if($d.Count -ne 4){throw 'Missing EX2 evidence'}
"EX2 Windows $([Environment]::OSVersion.Version) allocation=16777216 commitRise=$($d[0]) earlyRise=$($d[1]) touchRise=$($d[2]) releaseDrop=$($d[3])"
'PASS EX2 private working set touch and release'
