# Synthetic only. Neither CIM nor actual process counters are read.
param([switch]$RealClock)
$ErrorActionPreference = 'Stop'
$observer = Join-Path $PSScriptRoot 'windows.ps1'
. $observer -RootPid 10
function Read-BenchCounters { throw 'Unexpected real query' }
function Assert-BenchResult($Condition, $Message) {
    if (!$Condition) { throw $Message }
}
function New-BenchFixture($Id, $Parent, $Start, $Cpu, $Bytes) {
    [pscustomobject]@{
        ProcessId = $Id
        ParentProcessId = $Parent
        CreationDate = ([datetime]'2026-01-01').AddSeconds($Start)
        UserModeTime = $Cpu
        KernelModeTime = 10000
        PrivatePageCount = $Bytes
    }
}
# Stub every call through the external script, including the optional timing lane.
function Get-CimInstance {
    param($ClassName, $Property, $Filter, $ErrorAction)
    if ($Filter -eq 'ProcessId=10') { New-BenchFixture 10 5 1 200000 100 }
}
if ($RealClock) {
    $json = & $observer -RootPid 10 -Samples 1 -IntervalMs 100
    $status = $LASTEXITCODE
    $result = $json | ConvertFrom-Json
    if ($result.failures.category -contains 'overrun') {
        throw "Infrastructure failure: the real-clock CLI missed its deadline. $json"
    }
    Assert-BenchResult ($status -eq 0 -and $result.eligible -and $result.summary.medianPrivateBytes -eq 100 -and $result.samples.Count -eq 1) 'Real-clock CLI'
    'PASS real-clock CLI with synthetic counters'
    return
}
$fakeRead = {
    param($Filter)
    foreach ($row in $fixture) {
        if (($Filter -split ' OR ') -contains "ProcessId=$($row.ProcessId)" -or
            ($Filter -split ' OR ') -contains "ParentProcessId=$($row.ParentProcessId)") { $row }
    }
}
$fixture = @(
    New-BenchFixture 10 5 1 200000 5000000000
    New-BenchFixture 11 10 2 300000 200
    New-BenchFixture 12 11 3 400000 300
    New-BenchFixture 13 10 0 999999 999
    New-BenchFixture 14 99 5 999999 999
)
$first = Get-BenchTree 10 $fakeRead
Assert-BenchResult ($first.Count -eq 3 -and $first.ContainsKey(12)) 'Descendant selection failed'
$fixture[0].UserModeTime += 200000
$fixture[1].KernelModeTime += 300000
$fixture[2] = New-BenchFixture 12 11 7 90000 400
$next = Get-BenchTree 10 $fakeRead
$d = Measure-BenchDelta $first $next 10 1000 4
Assert-BenchResult ($d.cpuMs -eq 50 -and $d.cpuPercentOneCore -eq 5 -and $d.cpuPercentObserverCapacity -eq 1.25) 'CPU units'
Assert-BenchResult (!$d.stableMembership -and $d.firstSeenLifetimeCpuMs -eq 10) 'Lifetime CPU separated'
Assert-BenchResult ($d.privateBytes -eq 5000000600) 'Private bytes'
Assert-BenchResult ($d.newProcesses -eq 1 -and $d.departedProcesses -eq 1) 'Child PID reuse'
$next[10].born++
$refused = $false
try { $null = Measure-BenchDelta $first $next 10 1000 4 } catch { $refused = $_.Exception.Message -eq 'identity' }
Assert-BenchResult $refused 'Root PID reuse must stop sampling'
$missing = $false
try { $null = Get-BenchTree 404 $fakeRead } catch { $missing = $_.Exception.Message -eq 'identity' }
Assert-BenchResult $missing 'Missing root must fail'
$time = @{ ms = 0; sleeps = 0 }
$nowFake = { $time.ms }
$sleepFake = { param($ms) $time.ms += $ms; $time.sleeps++ }
$recycle = {
    param($filter)
    if ($filter -eq 'ParentProcessId=11') { $fixture[1].CreationDate = $fixture[1].CreationDate.AddSeconds(1) }
    if ($filter -eq 'ParentProcessId=12') { throw 'Descended into recycled branch' }
    & $fakeRead $filter
}
$r = Invoke-BenchObservation 10 1 1000 $recycle $nowFake $sleepFake
Assert-BenchResult (!$r.complete -and $r.failures[0].category -eq 'identity' -and !$r.samples.Count) 'Parent reuse'

$fixture = @(New-BenchFixture 10 5 1 200000 100)
foreach ($case in 'rootReuse','finalExit','missing','backwards','private') {
    $time = @{ ms = 0; sleeps = 0; reads = 0 }
    $broken = {
        param($filter)
        $time.reads++
        $p = New-BenchFixture 10 5 1 200000 100
        if ($time.reads -ge 9) {
            switch ($case) {
                'rootReuse' { $p.CreationDate = $p.CreationDate.AddSeconds(1) }
                'finalExit' { if ($time.reads -eq 12) { return } }
                'missing' { $p.PrivatePageCount = $null }
                'backwards' { $p.UserModeTime = 0 }
                'private' { throw 'PRIVATE_SENTINEL X:\private\path' }
            }
        }
        if ($filter -eq 'ProcessId=10') { $p }
    }
    $r = Invoke-BenchObservation 10 2 1000 $broken $nowFake $sleepFake
    Assert-BenchResult (!$r.complete -and !$r.eligible -and !$r.summary -and $r.samples.Count -eq 1 -and $r.failures[0].index -eq 2) $case
    if ($case -eq 'rootReuse') { Assert-BenchResult ($time.reads -eq 9) 'Do not traverse recycled root' }
    Assert-BenchResult (($r | ConvertTo-Json -Depth 6) -notmatch 'PRIVATE_SENTINEL|path|command|pid|creationdate|processid') 'No private metadata'
}

$time = @{ ms = 0; sleeps = 0 }
$churn = {
    param($filter)
    & $fakeRead $filter
    if ($time.sleeps -eq 1 -and $filter -in 'ParentProcessId=10','ProcessId=11') { New-BenchFixture 11 10 2 99990000 222 }
}
$r = Invoke-BenchObservation 10 2 1000 $churn $nowFake $sleepFake
Assert-BenchResult ($r.complete -and !$r.eligible -and !$r.summary -and $r.failures.Count -eq 2) 'Churn rejected'
Assert-BenchResult ($r.samples[0].firstSeenLifetimeCpuMs -eq 10000 -and $r.samples[0].cpuMs -eq 0 -and $r.samples[1].departedProcesses -eq 1) 'Missed helper lifetime'

$fixture += @(11..43 | ForEach-Object { New-BenchFixture $_ 10 3 10000 100 })
$time = @{ ms = 0; sleeps = 0 }
$uneven = {
    param($filter)
    $time.ms += 1 + $time.sleeps
    & $fakeRead $filter
}
$lateWake = {
    param($ms)
    $time.ms += $ms
    $time.sleeps++
    if ($time.sleeps -eq 1) { $time.ms += 100; $fixture[0].UserModeTime += 2000000 }
    $fixture[0].PrivatePageCount += 100
}
$r = Invoke-BenchObservation 10 2 1000 $uneven $nowFake $lateWake
Assert-BenchResult ($r.eligible -and $r.baseline.queryCount -eq 8 -and $r.samples[0].processCount -eq 34) '33-parent batching'
Assert-BenchResult ($r.samples[0].elapsedMs -eq 1100 -and $r.samples[1].elapsedMs -eq 900 -and $r.summary.scanWallMs -eq 48) 'Anchored deadlines'
Assert-BenchResult ($r.summary.cpuPercentOneCore -eq 10 -and $r.summary.medianPrivateBytes -eq 3550 -and $r.summary.maxPrivateBytes -eq 3600) 'Weighted CPU and endpoint bytes'
$r = Invoke-BenchObservation 10 1 5 $uneven $nowFake $sleepFake
Assert-BenchResult (!$r.eligible -and !$r.summary -and $r.failures[0].category -eq 'overrun') 'Reject overruns'
# Validate the exact output path independent of host scheduling, including exit status.
$fixture = @(New-BenchFixture 10 5 1 200000 100)
$time = @{ ms = 0; sleeps = 0 }
$adapters = @{ Reader = $fakeRead; Now = $nowFake; Sleep = $sleepFake }
$success = Invoke-BenchCli 10 1 100 $adapters
$result = $success.json | ConvertFrom-Json
Assert-BenchResult ($success.code -eq 0 -and $result.eligible -and $result.summary.medianPrivateBytes -eq 100 -and $result.samples.Count -eq 1 -and $result.summary.elapsedMs -eq 100) 'Synthetic CLI'
$unavailable = Invoke-BenchCli 404 1 100 $adapters
Assert-BenchResult ($unavailable.code -eq 1 -and ($unavailable.json | ConvertFrom-Json).failures[0].category -eq 'identity') 'Invalid scan exit status'
$adapters.Sleep = { param($ms) $time.ms += $ms + 101 }
$late = Invoke-BenchCli 10 1 100 $adapters
$missed = $late.json | ConvertFrom-Json
Assert-BenchResult ($late.code -eq 1 -and !$missed.eligible -and !$missed.summary -and $missed.failures[0].category -eq 'overrun' -and $missed.samples[0].scan.overrunMs -eq 1) 'Serialized overrun'
$rejected = & $observer -RootPid 'PRIVATE_SENTINEL'
Assert-BenchResult ($LASTEXITCODE -eq 1 -and $rejected -notmatch 'PRIVATE_SENTINEL' -and ($rejected | ConvertFrom-Json).error) 'Sanitized parameter rejection'
'PASS synthetic process identity, CPU, memory, churn, deadlines, batches, privacy and failures'
