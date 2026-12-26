# Call from the existing trusted pilot after settling and capturing $measuredWindow.
# Does not compile, download, install, launch, wait for a window or own the job.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][SavrionTrial.Launch]$Launch,
    [Parameter(Mandatory)][string]$Product,
    [Parameter(Mandatory)][string]$Version,
    [Parameter(Mandatory)][IntPtr]$MeasuredWindow,
    [switch]$Extended
)
$ErrorActionPreference='Stop'
if (!$IsWindows -or ![Environment]::Is64BitProcess -or
    [Environment]::OSVersion.Version.ToString() -cne '10.0.26100.0' -or
    $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
    $env:GITHUB_REPOSITORY -cne 'savrion-app/desktop-agent-bench' -or
    $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or $env:GITHUB_REF -cne 'refs/heads/main' -or
    $env:WINDOW_OBSERVER_DISPOSABLE -ceq '1') {throw 'Joint mode requires the dedicated hosted pilot.'}
. "$PSScriptRoot/joint-product-format.ps1"
$period=if($Extended){5000}else{1000}
function Test-JointWindow {
    try {
        $Launch.Root.Refresh()
        return $MeasuredWindow -ne [IntPtr]::Zero -and !$Launch.Root.HasExited -and
            $Launch.Root.MainWindowHandle -eq $MeasuredWindow
    } catch {return $false}
}
$trial=$null
if (Test-JointWindow) {
    $trial=[SavrionTrial.JointObserver]::Observe($Launch,60,$period)
    if ($trial.Complete -and !(Test-JointWindow)) {$trial=$null}
}
if ($null -eq $trial) {
    $trial=[SavrionTrial.JointTrial]::new()
    $trial.Failure='window'
    $trial.RequestedIntervals=60
    $trial.IntervalMs=$period
}
$json=ConvertTo-JointProductJson -Trial $trial -Product $Product -Version $Version -PeriodMs $period -OsVersion ([Environment]::OSVersion.Version.ToString())
Write-Output ('JOBJOINT '+$json)
if (!$trial.Complete) {throw 'Joint observation incomplete.'}
