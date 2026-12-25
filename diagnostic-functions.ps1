function Invoke-CpuDiagnostic {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][SavrionTrial.Launch]$Launch,
        [Parameter(Mandatory)][string]$VerifiedRootPath,
        [int]$Count = 60,
        [int]$DelayMs = 1000
    )
    $report = [SavrionTrial.CpuDiagnosticRun]::Observe($Launch, $VerifiedRootPath, $Count, $DelayMs)
    ConvertTo-CpuDiagnosticJson -Report $report
}

function ConvertTo-CpuDiagnosticJson {
    [CmdletBinding()]
    param([Parameter(Mandatory)][SavrionTrial.CpuDiagnostic]$Report)
    $totals = $negativeIntervals = $movingBoundary = $membershipChanged = $null
    if ($Report.Complete) {
        $first = $Report.Intervals[0]
        $membershipChanged = $false
        $baseline = $Report.Observation.Processes
        foreach ($interval in $Report.Observation.Samples) {
            if ($interval.NewProcesses -gt 0 -or $interval.ActiveProcesses -ne $baseline) { $membershipChanged=$true }
        }
        $last = $Report.Intervals[-1]
        $negativeIntervals = 0
        $movingBoundary = $first.StartOpen -ne $first.StartClose
        foreach ($sample in $Report.Intervals) {
            if ($sample.Residual -lt 0) { $negativeIntervals++ }
            if ($sample.EndOpen -ne $sample.EndClose) { $movingBoundary = $true }
        }
        # Decimal strings keep exact 100 ns counts in JavaScript readers.
        $totals = [ordered]@{}
        foreach ($group in 'Job','Root','SameImage','WebView','Engine','ConsoleHost','Other','Residual') {
            [decimal]$ticks = 0
            foreach ($sample in $Report.Intervals) { $ticks += $sample.$group }
            $totals[$group] = $ticks.ToString([Globalization.CultureInfo]::InvariantCulture)
        }
        $totals.StartOpen = [string]$first.StartOpen
        $totals.StartClose = [string]$first.StartClose
        $totals.EndOpen = [string]$last.EndOpen
        $totals.EndClose = [string]$last.EndClose
        $signed = [decimal]$totals.Residual
        $totals.ResidualLow = [string]($signed - ($first.StartClose - $first.StartOpen))
        $totals.ResidualHigh = [string]($signed + ($last.EndClose - $last.EndOpen))
    }
    $observer = $Report.Observation
    $failure = $observer.Failure
    $diagnostic = $Report.Failure
    if ($null -ne $failure -and !([string[]]@("arguments","membership","identity","counters","timing","read")).Contains($failure)) { $failure = 'withheld' }
    if ($null -ne $diagnostic -and !([string[]]@("classification","identity","counters")).Contains($diagnostic)) { $diagnostic = 'withheld' }
    [ordered]@{
        schema = 'cpu-diagnostic-v1'
        complete = $Report.Complete
        requestedIntervals = $observer.RequestedIntervals
        intervalMs = $observer.IntervalMs
        observedIntervals = $observer.Samples.Count
        attributedIntervals = $Report.Intervals.Count
        observerFailure = $failure
        observerIndex = $observer.FailureIndex
        diagnosticFailure = $diagnostic
        diagnosticIndex = $Report.FailureIndex
        uncertain = (!$Report.Complete -or $movingBoundary -or $membershipChanged -or $negativeIntervals -gt 0 -or $signed -ne 0)
        membershipChanged = $membershipChanged
        negativeIntervals = $negativeIntervals
        counterMovedDuringScan = $movingBoundary
        ticks100ns = $totals
    } | ConvertTo-Json -Compress -Depth 3
}
