param([switch]$Close,[switch]$Memory)
$ErrorActionPreference='Stop'
if (-not $IsWindows -or [IntPtr]::Size -ne 8 -or -not [Environment]::UserInteractive -or
    $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:GITHUB_ACTIONS -cne 'true' -or
    $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or $env:GITHUB_REF -cne 'refs/heads/main' -or
    $env:GITHUB_REPOSITORY -cne 'savrion-app/desktop-agent-bench' -or
    $env:WINDOW_OBSERVER_DISPOSABLE -cne '1' -or -not $env:RUNNER_TEMP) {
    throw 'Disposable hosted workflow required.'
}
$run=$null
$compiler=$null
$stage='compile'
try {
    $files=@('windows-fast.cs','job-launch.cs','visible-window.cs')
    $fixture='window-fixture.cs'
    if($Close){
        if($env:WINDOW_RELAUNCH_DISPOSABLE -cne '1'){throw 'Missing opt-in'}
        $files+='graceful-close.cs'
        if($Memory){$files+=@('resident.cs','after-close.cs')}
        $fixture='close-fixture.cs'
    }
    $source=($files | ForEach-Object {
        Get-Content -LiteralPath (Join-Path $PSScriptRoot $_) -Raw
    }) -join [Environment]::NewLine
    Add-Type -TypeDefinition $source
    [SavrionTrial.WindowObserver]::RequireHosted()
    if($Memory){$null=[SavrionTrial.JobSource]::RequireEx2()}
    $dir=Join-Path $env:RUNNER_TEMP ([guid]::NewGuid().ToString('N'))
    $null=New-Item -ItemType Directory -Path $dir
    $exe=Join-Path $dir 'fixture.exe'
    $config=[Diagnostics.ProcessStartInfo]::new()
    $config.FileName=Join-Path $env:SystemRoot 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    $config.CreateNoWindow=$true
    $config.UseShellExecute=$false
    $config.RedirectStandardOutput=$true
    $config.RedirectStandardError=$true
    foreach($part in @('/nologo','/target:winexe','/platform:x64','/define:DISPOSABLE_RUNNER',
        '/r:System.Windows.Forms.dll','/r:System.Drawing.dll',"/out:$exe",(Join-Path $PSScriptRoot $fixture))) {
        $config.ArgumentList.Add($part)
    }
    $compiler=[Diagnostics.Process]::Start($config)
    $outTask=$compiler.StandardOutput.ReadToEndAsync()
    $errTask=$compiler.StandardError.ReadToEndAsync()
    if(-not $compiler.WaitForExit(30000) -or $compiler.ExitCode -ne 0) { throw 'compile' }
    $null=New-Item -ItemType File -Path (Join-Path $dir 'hosted-smoke-only')
    if($Close){
        foreach($mode in 'exit','ignore','hide','linger'){
            $stage=$mode
            [IO.File]::WriteAllText((Join-Path $dir 'scenario'),$mode)
            $run=[SavrionTrial.Launch]::new($exe)
            $gate=[SavrionTrial.WindowObserver]::ObserveThenClose($run,($mode -eq 'exit'))
            $gate | ConvertTo-Json -Compress -Depth 4
            $expected=if($mode -eq 'exit'){'drained'}else{'incomplete'}
            $states=@{hide='hidden';ignore='eligible';linger='root-exited'}
            if($mode -ne 'exit' -and ($gate.AfterTimeout.OriginalWindow -cne $states[$mode] -or
                $gate.AfterTimeout.ActiveProcesses -lt 1)){throw 'Unexpected timeout state'}
            if($Memory){
                $reading=[SavrionTrial.AfterClose]::Capture($run,$gate,10)
                $reading | ConvertTo-Json -Compress
                if(($reading.PrivateResidentBytes -eq 0) -ne ($mode -eq 'exit') -or
                    $reading.RootRunning -ne ($mode -in 'ignore','hide')){throw 'Wrong memory state'}
                if($mode -eq 'linger' -and $env:REPEAT_MINUTE -ceq '1'){
                    $late=[SavrionTrial.AfterClose]::Capture($run,$gate,60)
                    if(![SavrionTrial.AfterClose]::ConfirmExit($run,$late)){throw 'Late exit not confirmed'}
                    'Synthetic delayed exit confirmed at one minute'
                }
            }
            if($gate.Outcome -cne $expected -or
                [IO.File]::ReadAllText((Join-Path $dir 'requested')) -cne $mode -or
                $run.Root.HasExited -ne ($mode -in 'exit','linger')){throw 'Wrong outcome'}
            $run.Dispose()
            $run=$null
        }
        'Synthetic close checks passed'
        return
    }
    $stage='launch'
    $run=[SavrionTrial.Launch]::new($exe)
    $before=[Diagnostics.Stopwatch]::GetTimestamp()
    $elapsed=$run.Clock.Elapsed.TotalMilliseconds
    $after=[Diagnostics.Stopwatch]::GetTimestamp()
    $stage='observe'
    $report=[SavrionTrial.WindowObserver]::Observe($run)
    $report | ConvertTo-Json -Compress
    $stage='markers'
    # The fixture still owns a write handle while its second window is visible.
    $stream=[IO.File]::Open((Join-Path $dir 'ticks.bin'),[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::ReadWrite)
    try {
        if ($stream.Length -ne 16) { throw 'markers' }
        $ticks=[byte[]]::new(16)
        $stream.ReadExactly($ticks,0,16)
    } finally { $stream.Dispose() }
    $stage='evidence'
    $scale=1000.0/[Diagnostics.Stopwatch]::Frequency
    $earliest=$elapsed+([BitConverter]::ToInt64($ticks,0)-$after)*$scale
    $latest=$elapsed+([BitConverter]::ToInt64($ticks,8)-$before)*$scale
    if ($null -eq $report.Milestones.OffscreenMs -or $report.Milestones.OffscreenMs -ge $earliest -or
        $report.Milestones.OnscreenMs -ne $report.FirstObservedMs -or
        $report.Outcome -ne 'observed' -or $report.Cutoff -or $report.FirstObservedMs -lt $earliest -or
        $report.FirstObservedMs -ge $latest -or -not $report.Replaced -or $report.InitialContinuousAtFollowUp -ne $false -or
        $null -eq $report.ConfirmedMs -or $null -eq $report.FollowUpMs -or $report.ChildEligible -or
        $report.Unknown -or $report.EarlierUncertain -or $report.FirstScanPositive -or $report.MaxGapMs -gt 60 -or
        $report.MaxScanMs -gt 60 -or $report.ConfirmedMs -ge $latest -or $report.Comparable) {
        throw 'evidence'
    }
    'Synthetic window observation passed'
} catch {
    throw "Synthetic window check failed at $stage. Withhold results."
} finally {
    if($null -ne $run) { $run.Dispose() }
    if($null -ne $compiler) { $compiler.Dispose() }
}
