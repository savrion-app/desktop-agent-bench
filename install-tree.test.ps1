$ErrorActionPreference='Stop'
. "$PSScriptRoot/install-tree.ps1"
function Assert-Rejection([scriptblock]$Action) {
    try { & $Action | Out-Null } catch { return }
    throw 'Unexpected success'
}
$base = [IO.Directory]::CreateTempSubdirectory('bench-install-').FullName
$part = Join-Path $base 'folder [1]'
$file = Join-Path $part '.data'
$empty = Join-Path $base 'empty'
$other = Join-Path $base 'renamed'
$link = Join-Path $base 'alias'
try {
    Assert-Rejection { Read-InstallTree $base }
    [IO.Directory]::CreateDirectory($part) | Out-Null
    [IO.File]::WriteAllBytes($empty,[byte[]]@())
    Assert-Rejection { Read-InstallTree $base }
    [IO.File]::WriteAllBytes($file,[byte[]](1,2,3))
    if ($IsWindows) { [IO.File]::SetAttributes($file,[IO.FileAttributes]::Hidden) }
    $a=Read-InstallTree $base
    $result=Compare-InstallScans $a (Read-InstallTree $base)
    if ($result.files -ne 2 -or $result.logicalBytes -ne 3 -or $result.Count -ne 2) { throw 'Wrong totals' }
    [IO.File]::Move($empty,$other)
    Assert-Rejection { Compare-InstallScans $a (Read-InstallTree $base) }
    [IO.File]::Move($other,$empty)
    [IO.File]::WriteAllBytes($empty,[byte[]](1,2))
    Assert-Rejection { Compare-InstallScans $a (Read-InstallTree $base) }
    if ($IsWindows) {
        New-Item -ItemType Junction -Path $link -Target $part | Out-Null
        Assert-Rejection { Read-InstallTree $base }
        Assert-Rejection { Read-InstallTree $link }
    }
} finally {
    if ([IO.Directory]::Exists($link)) { [IO.Directory]::Delete($link) }
    foreach ($f in $empty,$other,$file) { [IO.File]::Delete($f) }
    if ([IO.Directory]::Exists($part)) { [IO.Directory]::Delete($part) }
    [IO.Directory]::Delete($base)
}
Write-Output 'PASS install directory checks'
