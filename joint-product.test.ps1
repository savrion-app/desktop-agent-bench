# Fresh x64 PowerShell 7 process. Uses only synthetic cases, no native workers.
param([string]$Toolkit=$PSScriptRoot)
$ErrorActionPreference='Stop'
$null=& "$PSScriptRoot/joint.test.ps1" -Toolkit $Toolkit
. "$PSScriptRoot/joint-product-format.ps1"
$null=[ScriptBlock]::Create((Get-Content -Raw "$PSScriptRoot/joint-product.ps1"))
$argsGood=@{Product='savrion';Version='v0.2.0';PeriodMs=1000;OsVersion='10.0.26100.0'}
function Assert-JointRefusal($trial,$parameters) {
    $rejected=$false
    try {$null=ConvertTo-JointProductJson -Trial $trial @parameters} catch {$rejected=$true}
    if(!$rejected){throw 'Expected malformed export rejection.'}
}
foreach($entry in (@{savrion='v0.2.0';t3='v0.1.17';orca='v1.4.323'}).GetEnumerator()) {
    foreach($ms in 1000,5000) {
        $t=[SavrionTrial.JointFake]::Trial('minute')
        $t.IntervalMs=$ms
        if($ms -eq 5000){foreach($s in $t.Samples){$s.ElapsedMs+=4000}}
        $json=ConvertTo-JointProductJson -Trial $t -Product $entry.Key -Version $entry.Value -PeriodMs $ms -OsVersion '10.0.26100.0'
        $wire=$json | ConvertFrom-Json
        if ($wire.product -cne $entry.Key -or $wire.version -cne $entry.Value -or
            $wire.accounting -cne 'job-joint-ws-cpu-v1' -or $wire.trial.Accounting -cne $wire.accounting -or
            $wire.intervalMs -ne $ms -or $wire.trial.IntervalMs -ne $ms -or $wire.trial.LogicalProcessors -ne 4 -or
            $wire.trial.Samples.Count -ne 60 -or !$wire.trial.Complete -or $wire.comparable -or $wire.screenVerified -or
            $json -notmatch '"CpuTicks100ns":"156250"' -or $json -match '567891|87654321|[\r\n]|PRIVATE_NAME|Commit|Born|Pid') {
            throw 'Invalid serialized joint trial.'
        }
    }
}
foreach($category in 'window','control','read','incomplete','resident','capacity','identity','membership','timing','counters') {
    $failed=[SavrionTrial.JointTrial]::new()
    $failed.RequestedIntervals=60
    $failed.IntervalMs=1000
    $failed.Failure=$category
    if($category -notin 'window','control','read','incomplete'){$failed.FailureIndex=60}
    $wire=ConvertTo-JointProductJson -Trial $failed @argsGood | ConvertFrom-Json
    if($wire.trial.Complete -or $null -ne $wire.trial.Samples -or $wire.trial.Failure -cne $category -or
       $null -ne $wire.trial.LogicalProcessors -or $null -ne $wire.trial.BaselineScanMs){throw 'Failure leakage.'}
}
$failed.Failure='PRIVATE_NAME'
Assert-JointRefusal $failed $argsGood
foreach($key in 'Product','Version','OsVersion','PeriodMs'){
    $bad=$argsGood.Clone()
    $bad[$key]=if($key -eq 'PeriodMs'){999}else{'PRIVATE_NAME'}
    Assert-JointRefusal ([SavrionTrial.JointFake]::Trial('minute')) $bad
}
$t=[SavrionTrial.JointFake]::Trial('minute')
$t.Samples[0].CpuTicks100ns='PRIVATE_NAME'
Assert-JointRefusal $t $argsGood
$t.Samples.RemoveAt(0)
Assert-JointRefusal $t $argsGood
'PASS joint product serialization for three builds, two cadences, ten failure categories and seven invalid records'
