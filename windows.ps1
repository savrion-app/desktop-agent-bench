# Windows only. Supply the PID of your already running isolated test instance.
# Start after the same externally timed settling period in both arms. One baseline
# plus Samples intervals. Redirect stdout to capture a single JSON object.
# Private committed bytes exclude shared mappings and can include paged-out memory.
# Compare only isolated, matched trees. PID alone cannot prove launch identity.
# Uses live descendants. Exits between observations can hide CPU time, and a process
# that starts and exits within one interval can escape observation entirely.
[CmdletBinding()]
param(
    $RootPid,
    $Samples = 60,
    $IntervalMs = 1000
)

function Read-BenchCounters([string]$Filter) {
    $fields = 'ProcessId','ParentProcessId','CreationDate','KernelModeTime','UserModeTime','PrivatePageCount'
    Get-CimInstance -ClassName Win32_Process -Property $fields -Filter $Filter -ErrorAction Stop
}

function Confirm-BenchParents($Ids, $Tree, [scriptblock]$Read) {
    $filterText = ($Ids | ForEach-Object { "ProcessId=$_" }) -join ' OR '
    $found = @{}
    foreach ($row in @(& $Read $filterText)) {
        $key = [int]$row.ProcessId
        if ($key -notin $Ids -or $row.CreationDate.ToUniversalTime().Ticks -ne $Tree[$key].born) {
            throw 'identity'
        }
        $found[$key] = $true
    }
    if ($found.Count -ne $Ids.Count) { throw 'identity' }
}

function Get-BenchTree([int]$Root, [scriptblock]$Read, $Expected = $null) {
    $queue = @(& $Read "ProcessId=$Root")
    if ($queue.Count -ne 1 -or $queue[0].ProcessId -ne $Root) { throw 'identity' }
    if ($null -ne $Expected -and $queue[0].CreationDate.ToUniversalTime().Ticks -ne $Expected) { throw 'identity' }
    $tree = @{}
    while ($queue.Count) {
        $parents = @()
        foreach ($p in $queue) {
            $id = [int]$p.ProcessId
            if ($tree.ContainsKey($id) -or $null -eq $p.CreationDate) { throw 'identity' }
            $born = $p.CreationDate.ToUniversalTime().Ticks
            if ($id -ne $Root) {
                $parent = $tree[[int]$p.ParentProcessId]
                if (!$parent -or $born -lt $parent.born) { continue }
            }
            if ($null -eq $p.KernelModeTime -or $null -eq $p.UserModeTime -or $null -eq $p.PrivatePageCount) {
                throw 'counters'
            }
            $tree[$id] = @{
                born = $born
                cpu = [long]$p.KernelModeTime + [long]$p.UserModeTime
                bytes = [long]$p.PrivatePageCount
            }
            $parents += $id
        }
        $queue = @()
        # Bound each WMI expression without limiting the number of descendants.
        for ($i = 0; $i -lt $parents.Count; $i += 32) {
            $last = [math]::Min($i + 31, $parents.Count - 1)
            $batch = @($parents[$i..$last])
            $expression = ($batch | ForEach-Object { "ParentProcessId=$_" }) -join ' OR '
            $children = @(& $Read $expression)
            Confirm-BenchParents $batch $tree $Read
            $queue += $children
        }
    }
    Confirm-BenchParents @($Root) $tree $Read
    return $tree
}

function Measure-BenchDelta($Before, $After, [int]$Root, [double]$Elapsed, [int]$Cores) {
    if ($Before[$Root].born -ne $After[$Root].born) { throw 'identity' }
    if ($Elapsed -le 0) { throw 'timing' }
    [long]$bytes = 0
    [long]$ticks = 0
    [long]$firstSeen = 0
    $new = 0
    foreach ($id in $After.Keys) {
        $current = $After[$id]
        $bytes += $current.bytes
        $old = $Before[$id]
        if ($old -and $old.born -eq $current.born) {
            if ($current.cpu -lt $old.cpu) { throw 'counters' }
            $ticks += $current.cpu - $old.cpu
        } else {
            # Never charge historical CPU to this interval.
            $new++
            $firstSeen += $current.cpu
        }
    }
    $lost = $Before.Count - $After.Count + $new
    $cpuMs = $ticks / 10000.0
    $one = 100 * $cpuMs / $Elapsed
    [pscustomobject]@{
        elapsedMs = $Elapsed
        processCount = $After.Count
        newProcesses = $new
        departedProcesses = $lost
        privateBytes = $bytes
        cpuMs = $cpuMs
        cpuPercentOneCore = $one
        firstSeenLifetimeCpuMs = $firstSeen / 10000.0
        cpuPercentObserverCapacity = $one / $Cores
        stableMembership = ($new -eq 0 -and $lost -eq 0)
    }
}

function Invoke-BenchObservation([int]$Root, [int]$Count, [int]$Delay,
    [scriptblock]$Reader = { param($Filter) Read-BenchCounters $Filter },
    [scriptblock]$Now = { $clock.Elapsed.TotalMilliseconds },
    [scriptblock]$Sleep = { param($Ms) Start-Sleep -Milliseconds $Ms }) {
    $cores = [Environment]::ProcessorCount
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $report = [ordered]@{
        logicalProcessors = $cores
        normalization = 'Environment.ProcessorCount available to observer'
        memoryMetric = 'private committed bytes at scan endpoints'
        requestedIntervalMs = $Delay
        requestedDurationMs = [long]$Count * $Delay
        complete = $false
        eligible = $false
        baseline = $null
        samples = [Collections.Generic.List[object]]::new()
        failures = [Collections.Generic.List[object]]::new()
        summary = $null
    }
    $expectedRoot = $null
    $stats = @{ queries = 0 }
    $read = { param($Query) $stats.queries++; & $Reader $Query }
    $n = 0
    try {
        $origin = & $Now
        for ($n = 0; $n -le $Count; $n++) {
            $deadline = [double]$n * $Delay
            $remaining = $deadline - ((& $Now) - $origin)
            if ($remaining -gt 0) { & $Sleep ([math]::Ceiling($remaining)) }
            $start = (& $Now) - $origin
            $stats.queries = 0
            $current = Get-BenchTree $Root $read $expectedRoot
            $end = (& $Now) - $origin
            $scan = [ordered]@{
                startMs = $start
                endMs = $end
                queryCount = $stats.queries
                overrunMs = [math]::Max(0.0, ($end - $deadline - $Delay))
            }
            if ($n -eq 0) {
                $expectedRoot = $current[$Root].born
                $report.baseline = $scan
            } else {
                $delta = Measure-BenchDelta $previous $current $Root ($start - $last) $cores
                $delta | Add-Member -NotePropertyName scan -NotePropertyValue $scan
                $report.samples.Add($delta)
                if (!$delta.stableMembership) { $report.failures.Add(@{ index = $n; category = 'membership' }) }
            }
            if ($scan.overrunMs -gt 0) { $report.failures.Add(@{ index = $n; category = 'overrun' }) }
            $previous = $current
            $last = $start
        }
        $report.complete = $true
        if (!$report.failures.Count) {
            $elapsed = ($report.samples | Measure-Object elapsedMs -Sum).Sum
            $cpu = ($report.samples | Measure-Object cpuMs -Sum).Sum
            $sorted = @($report.samples.privateBytes | Sort-Object)
            $middle = [int][math]::Floor($Count / 2)
            $median = $sorted[$middle]
            if ($Count % 2 -eq 0) { $median = ($median + $sorted[$middle - 1]) / 2.0 }
            $report.summary = @{
                elapsedMs = $elapsed
                cpuPercentOneCore = 100 * $cpu / $elapsed
                cpuPercentObserverCapacity = 100 * $cpu / $elapsed / $cores
                medianPrivateBytes = $median
                maxPrivateBytes = $sorted[-1]
                scanWallMs = $report.baseline.endMs - $report.baseline.startMs +
                    (($report.samples | ForEach-Object { $_.scan.endMs - $_.scan.startMs }) | Measure-Object -Sum).Sum
            }
            $report.eligible = $true
        }
    } catch {
        $category = switch -CaseSensitive ($_.Exception.Message) {
            'identity' { 'identity' }
            'counters' { 'counters' }
            'timing' { 'timing' }
            default { 'query' }
        }
        $report.failures.Add(@{ index = $n; category = $category })
    }
    [pscustomobject]$report
}

# The test seam is internal. PowerShell script parameters expose no timing overrides.
function Invoke-BenchCli($RootPid, $Samples, $IntervalMs, [hashtable]$Adapters = @{}) {
    try {
        # Validate supplied values here so conversion errors cannot echo arguments.
        foreach ($value in @($RootPid, $Samples, $IntervalMs)) {
            if ($value -is [array] -or [string]$value -cnotmatch '^[1-9][0-9]{0,9}\z' -or
                [long]$value -gt [int]::MaxValue) {
                return @{ code = 1; json = '{"error":"Expected a positive test PID, sample count and interval."}' }
            }
        }
        $result = Invoke-BenchObservation -Root $RootPid -Count $Samples -Delay $IntervalMs @Adapters
        return @{ code = [int](!$result.eligible); json = ($result | ConvertTo-Json -Depth 6 -Compress) }
    } catch {
        return @{ code = 1; json = '{"error":"Observation failed. Check test PID, process lifetime and counter access."}' }
    }
}

if ($MyInvocation.InvocationName -ne '.') {
    $reply = Invoke-BenchCli $RootPid $Samples $IntervalMs
    $reply.json
    exit $reply.code
}
