# Internal formatter. Dot-source after the joint source set has compiled.
function ConvertTo-JointProductJson {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][SavrionTrial.JointTrial]$Trial,
        [Parameter(Mandatory)][string]$Product,
        [Parameter(Mandatory)][string]$Version,
        [Parameter(Mandatory)][int]$PeriodMs,
        [Parameter(Mandatory)][string]$OsVersion
    )
    $versions=@{savrion='v0.2.0'; t3='v0.1.17'; orca='v1.4.323'}
    if (!([string[]]@("savrion","t3","orca")).Contains($Product) -or
        ![string]::Equals($Version,$versions[$Product],[StringComparison]::Ordinal) -or

        ![string]::Equals($OsVersion,'10.0.26100.0',[StringComparison]::Ordinal) -or
        $PeriodMs -notin 1000,5000 -or $Trial.RequestedIntervals -ne 60 -or $Trial.IntervalMs -ne $PeriodMs) {
        throw 'Joint protocol mismatch.'
    }
    $samples=$null
    if ($Trial.Complete) {
        if ($Trial.Samples.Count -ne 60 -or $null -ne $Trial.FailureIndex -or
            $Trial.LogicalProcessors -le 0 -or $Trial.BaselineProcesses -le 0 -or
            $null -eq $Trial.BaselineScanMs) {throw 'Invalid joint trial.'}
        $samples=@(foreach ($s in $Trial.Samples) {
            if ($null -eq $s -or $s.CpuTicks100ns -cnotmatch '\A(?:0|[1-9][0-9]{0,18})\z' -or
                $s.PrivateWorkingSetBytes -le 0 -or $s.ActiveProcesses -le 0 -or
                ![double]::IsFinite($s.ElapsedMs) -or $s.ElapsedMs -le 0 -or
                ![double]::IsFinite($s.ScanMs) -or $s.ScanMs -lt 0) {throw 'Invalid joint sample.'}
            [ordered]@{
                ElapsedMs=$s.ElapsedMs; ScanMs=$s.ScanMs; CpuTicks100ns=$s.CpuTicks100ns
                PrivateWorkingSetBytes=$s.PrivateWorkingSetBytes
                ActiveProcesses=$s.ActiveProcesses; NewProcesses=$s.NewProcesses
            }
        })
    } else {
        $allowed=[string[]]@('control','window','read','capacity','counters','membership','identity','resident','timing','incomplete')
        if (!$allowed.Contains($Trial.Failure) -or $null -ne $Trial.Samples -or
            ($null -eq $Trial.FailureIndex -and $Trial.Failure -notin 'control','window','read','incomplete') -or
            ($null -ne $Trial.FailureIndex -and $Trial.Failure -in 'control','window','incomplete') -or
            $null -ne $Trial.LogicalProcessors -or $null -ne $Trial.BaselineProcesses -or
            $null -ne $Trial.BaselineScanMs -or
            ($null -ne $Trial.FailureIndex -and ($Trial.FailureIndex -lt 0 -or $Trial.FailureIndex -gt 60))) {
            throw 'Invalid joint failure.'
        }
    }
    $record=[ordered]@{
        accounting='job-joint-ws-cpu-v1'; product=$Product; version=$Version; os=$OsVersion
        intervals=60; intervalMs=$PeriodMs; screenVerified=$false; comparable=$false
        trial=[ordered]@{
            Accounting=$Trial.Accounting; Comparable=$false; ScreenVerified=$false; Complete=$Trial.Complete
            Failure=$Trial.Failure; FailureIndex=$Trial.FailureIndex
            RequestedIntervals=60; IntervalMs=$PeriodMs
            LogicalProcessors=$Trial.LogicalProcessors; BaselineProcesses=$Trial.BaselineProcesses
            BaselineScanMs=$Trial.BaselineScanMs; Samples=$samples
        }
    }
    $record | ConvertTo-Json -Compress -Depth 6
}
