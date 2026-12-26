param([Parameter(Mandatory)][ValidateSet('savrion','t3','orca')][string]$Product,[switch]$Discovery,[switch]$Diagnostic,[switch]$InstallOnly,[switch]$Resident,[switch]$Extended)
if($Extended -and (!$Resident -or [Environment]::OSVersion.Version.Build -ne 26100)){throw 'Extended mode requires resident on Server 2025.'}
if(([int][bool]$Discovery + [int][bool]$Diagnostic + [int][bool]$InstallOnly + [int][bool]$Resident) -gt 1){throw 'Select one mode only.'}
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
if(!$IsWindows -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
   $env:GITHUB_REPOSITORY -ne 'savrion-app/desktop-agent-bench' -or
   $env:GITHUB_EVENT_NAME -ne 'workflow_dispatch' -or $env:GITHUB_REF -ne 'refs/heads/main'){
    throw 'Only run this pilot in the manual public hosted workflow.'
}
$joint=$env:JOINT -ceq 'true'
if($joint -and !$Extended){throw 'Joint mode requires extended resident.'}
function Write-PanelEvidence($app,[long]$window,$Product,$phase){
    $probe=[Diagnostics.ProcessStartInfo]::new("$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe")
    $probe.Arguments="-NoProfile -NonInteractive -File ./surface.ps1 -Window $window -Owner $($app.Root.Id) -PanelProduct $Product"
    $probe.WorkingDirectory=$PWD.Path
    $probe.UseShellExecute=$false
    $probe.CreateNoWindow=$true
    $probe.RedirectStandardOutput=$true
    $probe.RedirectStandardError=$true
    $check=[Diagnostics.Process]::Start($probe)
    try {
        $out=$check.StandardOutput.ReadToEndAsync()
        $check.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null) | Out-Null
        if(!$check.WaitForExit(30000)){$check.Kill($true);throw 'timeout'}
        if($check.ExitCode){throw 'failed'}
        . ./surface-guard.ps1
        . ./panel-guard.ps1
        $record=ConvertTo-SafeDiscovery -Raw $out.Result -Product $Product
    } finally { $check.Dispose() }
    $app.Root.Refresh()
    if($app.Root.HasExited -or $app.Root.MainWindowHandle.ToInt64() -ne $window){throw 'changed'}
    Write-Output ($phase+'SURFACE '+$record.surface)
    Write-Output ($phase+'PANEL '+$record.panel)
}
$state='setup'
$visible=$env:WINDOW_OBSERVER_DISPOSABLE -ceq '1'
$replayMode=$env:SAV_REPLAY -ceq '1'
if($replayMode -and (!$visible -or $Product -cne 'savrion' -or [Environment]::OSVersion.Version.Build -ne 26100 -or
    $env:WINDOW_RELAUNCH_DISPOSABLE -eq '1' -or $env:DRAFT_CYCLE -eq '1' -or $env:STARTUP_TRACE -cne 'none')){
    throw 'Wrong replay mode'
}
$draft=$env:DRAFT_CYCLE -ceq '1'
$orcaWizard=$env:ORCA_WIZARD -ceq '1'
if($orcaWizard -and (!$visible -or $Product -cne 'orca' -or $env:WINDOW_RELAUNCH_DISPOSABLE -eq '1' -or
    $env:STARTUP_TRACE -cne 'none' -or $env:GITHUB_ACTIONS -cne 'true')){throw 'Wrong Orca mode'}
$setupT3=$env:T3_SETUP -ceq '1'
$scratchT3=$env:T3_SCRATCH -ceq '1'
$markerT3=$env:T3_MARKER -ceq '1'
$draftIdle=$env:DRAFT_IDLE -ceq '1'
$draftTime=$env:DRAFT_TIME -ceq '1'
$draftKey=$env:DRAFT_KEY -ceq '1'
if($draftKey -and !$draftTime){throw 'Invalid key mode'}
if($draftTime){
    if($draftIdle -or $env:DRAFT_RETURN -ceq '1' -or (!$draft -and !$markerT3) -or
       [Environment]::OSVersion.Version.Build -ne 26100){throw 'Bad timing mode'}
    . "$PSScriptRoot/draft-time.ps1"
}
$returnDraft=$env:DRAFT_RETURN -ceq '1'
$restore=$env:SAV_RESTORE -ceq '1'
if($restore -and (!$returnDraft -or !$draft -or $Product -cne 'savrion')){throw 'Wrong activation mode'}
if($returnDraft -and ($draftIdle -or (!$draft -and !$markerT3) -or [Environment]::OSVersion.Version.Build -ne 26100)){
    throw 'Draft return requires one guarded edit on Server 2025.'
}
if($draftIdle -and ((!$draft -and !$markerT3) -or [Environment]::OSVersion.Version.Build -ne 26100)){
    throw 'Draft idle requires a guarded edit on Server 2025.'
}
if($markerT3 -and !$scratchT3){throw 'Wrong marker mode'}
if($scratchT3 -and !$setupT3){throw 'Wrong scratch mode'}
if($setupT3 -and (!$visible -or $Product -cne 't3' -or $env:WINDOW_RELAUNCH_DISPOSABLE -eq '1' -or
    $env:STARTUP_TRACE -cne 'none' -or $env:GITHUB_ACTIONS -cne 'true')){throw 'Wrong setup mode'}
if($draft -and (!$visible -or $Product -cne 'savrion' -or $env:WINDOW_RELAUNCH_DISPOSABLE -eq '1' -or
    $env:STARTUP_TRACE -cne 'none' -or $env:GITHUB_ACTIONS -cne 'true')){throw 'Wrong draft mode'}
$startup=$env:STARTUP_TRACE -cin 'early','late'
if($startup -and (!$visible -or $Product -ne 'savrion' -or $env:WINDOW_RELAUNCH_DISPOSABLE -eq '1')){throw 'Invalid startup session'}
$repeat=$env:WINDOW_RELAUNCH_DISPOSABLE -ceq '1'
$afterClose=$env:AFTER_CLOSE -ceq '1'
$repeatMinute=$env:REPEAT_MINUTE -ceq '1'
if($repeatMinute -and !$afterClose){throw 'Requires post-close observation'}
if($afterClose -and (!$repeat -or [Environment]::OSVersion.Version.Build -ne 26100)){throw 'Invalid post-close mode'}
if($repeat -and !$visible){throw 'Repeat launch requires the window probe.'}
if($visible -and ($Resident -or $InstallOnly -or $Diagnostic -or $Discovery)){throw 'Window checks run separately.'}
$app=$null
try {
    $spec=(Get-Content ./pilot.json -Raw | ConvertFrom-Json).$Product
    $row=(Get-Content ./downloads.json -Raw | ConvertFrom-Json).rows[$spec.index]
    if($env:T3_FOLLOWUP){
        if($env:T3_FOLLOWUP -cne '0.1.18' -or $Product -cne 't3' -or $setupT3 -or
           !($InstallOnly -or $repeatMinute)){throw 'Invalid follow-up'}
        $row.tag='v0.1.18'
        $row.asset='T3-Code-0.1.18-x64.exe'
        $row.bytes=435886144
        $row.release='https://github.com/pingdotgg/t3code/releases/tag/v0.1.18'
        $spec.sha='e1081e9bf16df07e0db2b3bd590081a57af90f6439c8d815442aaf3059ef9397'
    }
    if($orcaWizard -and ($row.tag -cne 'v1.4.323' -or $spec.sha -cne 'eb0bcb801d48458f4be079677072821d0cc90f09254e61c173cec2a11f188b15')){throw 'Review wizard first'}
    if($draft -and $row.tag -cne 'v0.2.0'){throw 'Review the new composer first'}
    if($setupT3 -and ($row.tag -cne 'v0.1.17' -or $spec.sha -cne 'f880fbfe8fad8b880a751d4e658ba4e6ca5a4a3129a3f3b3748a1181790263e1')){throw 'Review setup first'}
    if($row.repo -ne @{savrion='savrion-app/savrion';t3='pingdotgg/t3code';orca='stablyai/orca'}[$Product]){throw 'product'}
    $base=Join-Path $env:RUNNER_TEMP ('trial-'+[guid]::NewGuid().ToString('N').Substring(0,8))
    if($base -match '\s' -or $base.Length -gt 68){throw 'directory'}
    New-Item $base -ItemType Directory | Out-Null
    $installer=Join-Path $base 'setup.exe'
    $dest=Join-Path $base 'app'
    $state='compile'
    $sources=@('windows-fast.cs','job-launch.cs')
    if($Diagnostic){$sources+=@('diagnostic-cpu.cs','diagnostic-bridge.cs')}
    if($Resident -or $draftIdle -or $env:SAV_FIVE -ceq '1'){$sources+='resident.cs'}
    if($joint -or $draftIdle -or $env:SAV_FIVE -ceq '1'){$sources+='joint.cs'}
    if($visible){$sources+='visible-window.cs'}
    if($startup){$sources+=@('diagnostic-cpu.cs','diagnostic-bridge.cs','startup-members.cs')}
    if($repeat -or $returnDraft){$sources+='graceful-close.cs'}
    if($afterClose -or $returnDraft){$sources+=@('resident.cs','after-close.cs')}
    Add-Type -TypeDefinition (($sources | ForEach-Object {Get-Content -LiteralPath $_ -Raw}) -join [Environment]::NewLine)
    if($Diagnostic){. ./diagnostic-functions.ps1}
    if($visible){[SavrionTrial.WindowObserver]::RequireHosted()}
    if($Resident -or $afterClose -or $draftIdle -or $returnDraft -or $env:SAV_FIVE -ceq '1'){
        $state='EX2 smoke'
        $null=[SavrionTrial.JobSource]::RequireEx2()
    }
    $state='download'
    $url='https://github.com/'+$row.repo+'/releases/download/'+$row.tag+'/'+$row.asset
    Invoke-WebRequest -Uri $url -OutFile $installer -TimeoutSec 180
    $state='integrity'
    if((Get-Item $installer).Length -ne $row.bytes -or (Get-FileHash $installer).Hash -ne $spec.sha){throw 'artifact'}
    Write-Output "Verified $Product $($row.tag), $($row.bytes) bytes."
    $state='install'
    $setup=[Diagnostics.ProcessStartInfo]::new($installer)
    $setup.UseShellExecute=$false
    $setup.CreateNoWindow=$true
    $setup.RedirectStandardOutput=$true
    $setup.RedirectStandardError=$true
    $setup.Environment.Clear()
    foreach($key in 'TEMP','TMP','SystemRoot','windir','ProgramFiles','ProgramFiles(x86)','ProgramData','LOCALAPPDATA','APPDATA','USERPROFILE','SystemDrive','ComSpec','PUBLIC','USERNAME','PROCESSOR_ARCHITECTURE'){
        $value=[Environment]::GetEnvironmentVariable($key)
        if($value){$setup.Environment[$key]=$value}
    }
    $setup.Environment['PATH']=[Environment]::SystemDirectory+';'+$env:windir
    $setup.Arguments="/S /D=$dest"
    $setup.WorkingDirectory=$base
    $p=[Diagnostics.Process]::Start($setup)
    $p.StandardOutput.BaseStream.CopyToAsync([IO.Stream]::Null) | Out-Null
    $p.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null) | Out-Null
    if(!$p.WaitForExit(150000)){$p.Kill($true);throw 'timeout'}
    Write-Output "Installer exit $($p.ExitCode)"
    if($p.ExitCode -ne 0){throw 'exit'}
    $p.Dispose()
    $state='installed executable'
    $choices=@($spec.exe)
    if($Product -eq 't3'){$choices+=@('T3 Code (Beta).exe','t3code.exe')}
    $files=@(Get-ChildItem -LiteralPath $dest -File -Filter '*.exe' | Where-Object {$choices -contains $_.Name})
    if($files.Count -ne 1){throw 'ambiguous'}
    $exe=$files[0].FullName
    if($Product -ne 'savrion' -and !(Test-Path -LiteralPath (Join-Path $dest 'resources/app.asar') -PathType Leaf)){throw 'payload'}
    $version=$files[0].VersionInfo.ProductVersion
    foreach($field in 'ProductVersion','FileVersion'){
        $number=$files[0].VersionInfo.$field
        if($number -notmatch '^[0-9]{1,6}(\.[0-9]{1,6}){1,3}\z'){$number='unavailable'}
        Write-Output "$field $number"
    }
    if($Product -eq 'orca' -and $row.tag -ceq 'v1.4.323' -and
        $version -ceq '1.4.0.0' -and $files[0].VersionInfo.FileVersion -ceq '1.4.0'){
        $state='packaged version'
        & node ./package-version.mjs (Join-Path $dest 'resources/app.asar')
        if($LASTEXITCODE -ne 0){throw 'package'}
    } elseif($version -notmatch ('^'+[regex]::Escape($row.tag.TrimStart('v'))+'($|[.+-])')){$state='version mismatch';throw 'version'}
    $state='unexpected auto-start'
    if(Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($exe)) -ErrorAction SilentlyContinue | Where-Object {$_.Path -eq $exe}){throw 'already running'}
    if ($InstallOnly) {
        $state='install directory inventory'
        . ./install-tree.ps1
        $before=Read-InstallTree $dest
        Start-Sleep -Seconds 2
        $inventory=Compare-InstallScans $before (Read-InstallTree $dest)
        if(Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($exe)) -ErrorAction SilentlyContinue | Where-Object {$_.Path -eq $exe}){throw 'already running'}
        $inventory.schema='install-folder-v1'
        $inventory.product=$Product
        $inventory.version=$row.tag
        $inventory.installerBytes=$row.bytes
        $inventory.sha256=$spec.sha
        Write-Output ('FOLDER '+($inventory | ConvertTo-Json -Compress))
        return
    }
    if($repeat -or $returnDraft){
        $state='prelaunch inventory'
        . ./install-tree.ps1
        $before=Read-InstallTree $dest
        $payload=@($exe)
        if($Product -ne 'savrion'){$payload+=Join-Path $dest 'resources/app.asar'}
        $original=(Get-FileHash -LiteralPath $payload -Algorithm SHA256).Hash -join ','
    }
    $state='launch'
    if($orcaWizard -and (Test-Path -LiteralPath (Join-Path $env:APPDATA 'Orca'))){throw 'Existing data directory'}
    if($replayMode){
        if($row.tag -cne 'v0.2.0' -or $spec.sha -cne '4e60adb1b1be51a4b463b3e4c7b35a8d72d45d7437be47fee2eafcafb3ab466f'){throw 'version'}
        $dataPath=Join-Path $base 'fresh-replay'
        $null=New-Item $dataPath -ItemType Directory
        $app=[SavrionTrial.Launch]::Replay($exe,$dataPath)
    }else{$app=[SavrionTrial.Launch]::new($exe,($Discovery -and $Product -eq 'savrion'),($orcaWizard -or $setupT3 -or ($Discovery -and $Product -ne 'savrion')))}
    if($repeat){
        $state='close eligibility'
        $gate=[SavrionTrial.WindowObserver]::ObserveThenClose($app,$true)
        $data=[ordered]@{schema='close-v2';product=$Product;version=$row.tag;os=[Environment]::OSVersion.Version.ToString()
            comparable=$false;first=$gate.Trial;recheckStartMs=$gate.RecheckStartMs;recheck=$gate.Recheck;close=$gate.Outcome
            afterTimeout=$gate.AfterTimeout;second=$null}
        $restart=$gate.Drained -and !$afterClose
        if($afterClose){
            $state='post-close memory'
            $data.schema='after-close-v1'
            if($repeatMinute){$data.schema='repeat-minute-v1';$data.confirmedExit=$false}
            if($gate.Drained -or $gate.Outcome -eq 'incomplete'){
                $data.readings=@([SavrionTrial.AfterClose]::Capture($app,$gate,10)
                    [SavrionTrial.AfterClose]::Capture($app,$gate,60))
                if($repeatMinute){
                    $restart=[SavrionTrial.AfterClose]::ConfirmExit($app,$data.readings[1])
                    $data.confirmedExit=$restart
                }
            }
        }
        if($restart){
            $app.Dispose()
            $app=$null
            $state='version recheck'
            $null=Compare-InstallScans $before (Read-InstallTree $dest)
            if(((Get-FileHash -LiteralPath $payload -Algorithm SHA256).Hash -join ',') -cne $original){throw 'payload changed'}
            $state='repeat observation'
            $app=[SavrionTrial.Launch]::new($exe)
            $data.second=[SavrionTrial.WindowObserver]::Observe($app)
        }
        Write-Output ('CLOSESCAN '+($data|ConvertTo-Json -Compress -Depth 6))
        if($gate.Outcome -notin 'drained','incomplete','ineligible'){throw 'unexpected close result'}
        if($restart -and ($data.second.Outcome -ne 'observed' -or $data.second.Cutoff -or
            $null -eq $data.second.ConfirmedMs)){throw 'unconfirmed repeat'}
        return
    }
    if($visible){
        $state='window observation'
        if($startup -and $env:STARTUP_TRACE -ceq 'late'){
            while(($left=4000-$app.Clock.Elapsed.TotalMilliseconds) -gt 0){[Threading.Thread]::Sleep([int][Math]::Ceiling($left))}
        }
        $pollStart=$app.Clock.Elapsed.TotalMilliseconds
        $report=[SavrionTrial.WindowObserver]::Observe($app)
        $data=[ordered]@{product=$Product;version=$row.tag;os=[Environment]::OSVersion.Version.ToString();observation=$report}
        if($startup){
            $state='startup membership'
            $data.mode=$env:STARTUP_TRACE
            $data.pollRequestedMs=$pollStart
            $data.snapshotMs=$app.Clock.Elapsed.TotalMilliseconds
            $data.members=$app.Source.StartupMembers($exe)
            Write-Output ('STARTTRACE '+($data|ConvertTo-Json -Compress -Depth 6))
        }else{Write-Output ('WINDOWSCAN '+($data|ConvertTo-Json -Compress -Depth 4))}
        $state=if($report.Outcome -eq 'timeout'){'window timeout'}else{'window confirmation'}
        if($report.Outcome -ne 'observed' -or $report.Cutoff -or $null -eq $report.ConfirmedMs){throw 'unconfirmed window'}
        if($replayMode){
            $state='replay engine'
            Start-Sleep -Seconds 8
            $app.Root.Refresh()
            $window=$app.Root.MainWindowHandle.ToInt64()
            if(!$window -or $app.Root.HasExited -or !(Get-ChildItem -LiteralPath $dataPath -Force)){throw 'initialization'}
            $engine=Join-Path $dest 'savrion-engine.exe'
            $members=@(Get-CimInstance Win32_Process -Filter "Name='savrion-engine.exe'" | Where-Object {
                $_.ExecutablePath -eq $engine -and $_.ParentProcessId -eq $app.Root.Id -and
                $_.ProcessId -in $app.Source.Members().Ids -and $_.CommandLine -cmatch '(?:^| )--fake(?: |$)'
            })
            if($members.Count -ne 1){throw 'engine'}
            $null=$app.Source.Read($members[0].ProcessId)
            $state='replay surface'
            if($env:SAV_FIVE -ceq '1'){
                . ./five-fixture.ps1
                $laneMap=@{}
                foreach($lane in 1..5){
                    $state="lane $lane identity"
                    $app.Root.Refresh()
                    if($app.Root.HasExited -or $app.Root.MainWindowHandle.ToInt64() -ne $window -or $members[0].ProcessId -notin $app.Source.Members().Ids){throw 'changed'}
                    $state="lane $lane dispatch"
                    $dispatch=& "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -File ./echo-window.ps1 -Window $window -Owner $app.Root.Id -Lane $lane 2>$null
                    $resultCode=$LASTEXITCODE
                    if($resultCode -in (20..39)){$state="lane $lane guard $resultCode"}
                    if($resultCode -ne 0 -or $dispatch -cne 'lane-dispatched'){throw 'lane'}
                    $state="lane $lane evidence"
                    $active=$false
                    for($pass=0;$pass -lt 12;$pass++){
                        Start-Sleep -Milliseconds 400
                        try{
                            $chats=@(Read-FixtureChats $dataPath)
                            Confirm-Streams $chats $lane $false
                            $active=$true
                            break
                        }catch{}
                    }
                    if(!$active){throw 'no active lane'}
                    foreach($c in $chats){
                        if($laneMap.ContainsKey($c.Lane) -and $laneMap[$c.Lane] -cne $c.Chat){throw 'chat'}
                        $laneMap[$c.Lane]=$c.Chat
                    }
                }
                function Read-Prefixes {
                    $prefixes=@(& "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -File ./five-view.ps1 -Window $window -Owner $app.Root.Id 2>$null)
                    if($LASTEXITCODE -ne 0 -or $prefixes.Count -ne 5){
                        if($LASTEXITCODE -in 40..65){Write-Output "prefix guard $LASTEXITCODE" | Out-Host}
                        throw 'readback'
                    }
                    foreach($p in $prefixes){
                        if($p -cnotmatch '^[1-9][0-9]{1,2}$'){throw 'length'}
                        [int]$p
                    }
                }
                $state='five partial replies before'
                Start-Sleep -Seconds 21
                $beforeLengths=@(Read-Prefixes)
                $state='five replay measurement'
                $trial=[SavrionTrial.JointObserver]::Observe($app,15,1000)
                if(!$trial.Complete){throw 'measurement'}
                $state='five partial replies after'
                $afterLengths=@(Read-Prefixes)
                foreach($i in 0..4){if($afterLengths[$i] -le $beforeLengths[$i]){throw 'no growth'}}
                $state='five still active'
                $after=@(Read-FixtureChats $dataPath)
                Confirm-Streams $after 5 $false
                foreach($c in $after){if($laneMap[$c.Lane] -cne $c.Chat){throw 'chat'}}
                $state='five replies'
                $complete=$false
                for($pass=0;$pass -lt 130;$pass++){
                    Start-Sleep -Seconds 1
                    try{
                        $chats=@(Read-FixtureChats $dataPath)
                        Confirm-Streams $chats 5 $true
                        $complete=$true
                        break
                    }catch{}
                }
                if(!$complete){throw 'completion'}
                foreach($c in $chats){if($laneMap[$c.Lane] -cne $c.Chat){throw 'chat'}}
                $app.Root.Refresh()
                if($app.Root.HasExited -or $app.Root.MainWindowHandle.ToInt64() -ne $window -or $members[0].ProcessId -notin $app.Source.Members().Ids){throw 'changed'}
                $out=[ordered]@{schema='sav-five-v2';version=$row.tag;synthetic=$true;comparable=$false;verifiedReplies=5;beforeLengths=$beforeLengths;afterLengths=$afterLengths;trial=$trial}
                Write-Output ('FIVETRIAL '+($out|ConvertTo-Json -Compress -Depth 6))
                return
            }
            if($env:SAV_ECHO -ceq '1'){
                $state='scripted reply'
                $evidence=& "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -File ./echo-window.ps1 -Window $window -Owner $app.Root.Id 2>$null
                $resultCode=$LASTEXITCODE
                if($resultCode -in (20..39)){$state="scripted guard $resultCode"}
                if($resultCode -ne 0 -or $evidence -cne 'reply-verified'){throw 'reply'}
                $app.Root.Refresh()
                if($app.Root.HasExited -or $app.Root.MainWindowHandle.ToInt64() -ne $window -or $members[0].ProcessId -notin $app.Source.Members().Ids){throw 'changed'}
                if(!(Test-Path -LiteralPath (Join-Path $dataPath 'replay-starts') -PathType Leaf)){throw 'no replay'}
                Write-Output 'REPLAYECHO one fixed synthetic response verified twice, no provider comparison'
                return
            }
            $info=& "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -File ./replay-panel.ps1 -Window $window -Owner $app.Root.Id 2>$null
            if($LASTEXITCODE -ne 0 -or $info -isnot [string] -or $info -cnotmatch '\A[01]{12}\z'){throw 'surface'}
            $app.Root.Refresh()
            if($app.Root.HasExited -or $app.Root.MainWindowHandle.ToInt64() -ne $window -or $members[0].ProcessId -notin $app.Source.Members().Ids){throw 'changed'}
            Write-Output "REPLAYCHECK engine fake, fresh data, two stable panel observations $info"
            return
        }
        if($draft -or $setupT3 -or $orcaWizard){
            $state='editor or onboarding ownership'
            $helper=if($setupT3){'t3-setup.ps1'}elseif($orcaWizard){'orca-window.ps1'}else{'draft-window.ps1'}
            if(!$draftTime){Start-Sleep -Seconds $(if($setupT3 -or $orcaWizard){30}else{10})}
            $app.Root.Refresh()
            $window=$app.Root.MainWindowHandle.ToInt64()
            if(!$window -or $app.Root.HasExited){throw 'closed'}
            $last=if($scratchT3){3}elseif($setupT3){2}else{0}
            $endPhase=$last+[int]($draftIdle -or $returnDraft)
            for($phase=0;$phase -le $endPhase;$phase++){
                $recheck=$phase -gt $last
                if($recheck -and $returnDraft){
                    $state='draft close'
                    $app.Root.Refresh()
                    if($app.Root.HasExited -or $app.Root.MainWindowHandle.ToInt64() -ne $window){throw 'changed'}
                    $env:WINDOW_RELAUNCH_DISPOSABLE='1'
                    $gate=[SavrionTrial.WindowObserver]::CloseEditedDraft($app)
                    if($gate.Outcome -notin 'drained','incomplete'){throw 'close refused'}
                    $state='draft exit confirmation'
                    $reading=[SavrionTrial.AfterClose]::Capture($app,$gate,60)
                    $ended=[SavrionTrial.AfterClose]::ConfirmExit($app,$reading)
                    $record=[ordered]@{schema='draft-return-v1';product=$Product;version=$row.tag;close=$gate.Outcome;
                        confirmedExit=$ended;atTimeout=$gate.AfterTimeout;afterMinute=$reading;comparable=$false}
                    Write-Output ('DRAFTCLOSE '+($record|ConvertTo-Json -Compress -Depth 4))
                    if(!$ended -and !$restore){return}
                    if($restore -and ($ended -or !$reading.RootRunning)){throw 'not running'}
                    $state='draft version recheck'
                    $null=Compare-InstallScans $before (Read-InstallTree $dest)
                    if(((Get-FileHash -LiteralPath $payload -Algorithm SHA256).Hash -join ',') -cne $original){throw 'payload changed'}
                    if($restore){
                        $state='hidden window recheck'
                        if(![SavrionTrial.WindowObserver]::CanReactivate($app,$gate)){throw 'not hidden'}
                        $state='tray activation'
                        $activation=[SavrionTrial.Launch]::Activation($exe)
                        try{
                            $state='tray window identity'
                            $second=[SavrionTrial.WindowObserver]::ObserveReactivation($app,$gate,$activation)
                            Write-Output ('TRAYTRACE '+($second|ConvertTo-Json -Compress -Depth 4))
                            $state='second instance exit'
                            if(!$activation.Root.WaitForExit(10000)){throw 'second process'}
                            $state='second instance exit status'
                            if($activation.Root.ExitCode -ne 0){throw 'second process'}
                            $state='second instance job'
                            $firstRoster=$activation.Source.Members()
                            Start-Sleep -Milliseconds 300
                            $lastRoster=$activation.Source.Members()
                            if($firstRoster.Ever -lt 1 -or $firstRoster.Ids.Length -or $lastRoster.Ids.Length -or
                                $firstRoster.Ever -ne $lastRoster.Ever){throw 'second job'}
                        }finally{$activation.Dispose()}
                        if($second.InitialContinuousAtFollowUp -ne $true -or $second.EarlierUncertain){
                            Write-Output 'Tray timing withheld. Continue only the read-only editor check.'
                        }else{Write-Output 'Tray window continuous through follow-up.'}
                    }else{
                        $app.Dispose()
                        $app=$null
                        $state='draft return observation'
                        $app=[SavrionTrial.Launch]::new($exe,$false,$setupT3)
                        $second=[SavrionTrial.WindowObserver]::Observe($app)
                        Write-Output ('RETURNWINDOW '+($second|ConvertTo-Json -Compress -Depth 4))
                    }
                    if($second.Outcome -ne 'observed' -or $second.Cutoff -or $null -eq $second.ConfirmedMs){throw 'unconfirmed'}
                    $app.Root.Refresh()
                    if($restore -and $app.Root.MainWindowHandle.ToInt64() -ne $window){throw 'replacement'}
                    $window=$app.Root.MainWindowHandle.ToInt64()
                    if(!$window -or $app.Root.HasExited){throw 'closed'}
                    $state='restored editor'
                }elseif($recheck){
                    $state='settle after cleared draft'
                    Start-Sleep -Seconds 150
                    $app.Root.Refresh()
                    if($app.Root.HasExited -or $app.Root.MainWindowHandle.ToInt64() -ne $window){throw 'changed'}
                    $state='draft resource sample'
                    . ./joint-product-format.ps1
                    $trial=[SavrionTrial.JointObserver]::Observe($app,60,5000)
                    if(!$trial.Complete){throw 'incomplete'}
                    $app.Root.Refresh()
                    if($app.Root.HasExited -or $app.Root.MainWindowHandle.ToInt64() -ne $window){throw 'changed'}
                    $state='read-only draft recheck'
                }elseif($phase){
                    if(!$draftTime){Start-Sleep -Seconds 7}
                    $app.Root.Refresh()
                    if($app.Root.HasExited -or $app.Root.MainWindowHandle.ToInt64() -ne $window){throw 'changed'}
                }
                $probe=[Diagnostics.ProcessStartInfo]::new("$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe")
                $probe.Arguments="-NoProfile -NonInteractive -File ./$helper -Window $window -Owner $($app.Root.Id)"
                if($setupT3){
                    $probe.Arguments+=" -StepIndex $([Math]::Min($phase,$last))"
                    # Read verifies membership and retains each process handle until disposal.
                    $births=foreach($memberId in $app.Source.Members().Ids){
                        $born=$app.Source.Read($memberId).Born
                        "$memberId/$born"
                    }
                    $probe.Environment['T3_TRIAL_BIRTHS']=$births -join ','
                }
                if($recheck){$probe.Arguments+=' -ReadOnly'}
                $probe.UseShellExecute=$false
                $probe.CreateNoWindow=$true
                $probe.RedirectStandardOutput=$true
                $probe.RedirectStandardError=$true
                $timed=$draftTime -and $phase -eq $last
                if($timed){
                    if(!$app.Clock.IsRunning){throw 'clock'}
                    $begin=[Diagnostics.Stopwatch]::GetTimestamp()
                    $origin=$begin-$app.Clock.ElapsedTicks
                }
                $check=[Diagnostics.Process]::Start($probe)
                try{
                    if($timed){$receipt=$check.StandardOutput.ReadToEndAsync()}
                    else{$null=$check.StandardOutput.BaseStream.CopyToAsync([IO.Stream]::Null)}
                    $null=$check.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null)
                    if(!$check.WaitForExit($(if($setupT3){50000}else{30000}))){$check.Kill($true);throw 'timeout'}
                    if($timed){$finish=[Diagnostics.Stopwatch]::GetTimestamp()}
                    $noScratch=$setupT3 -and !$scratchT3 -and $phase -eq 2 -and $check.ExitCode -eq 29
                    if($check.ExitCode -and !$noScratch){
                        if($orcaWizard -and $check.ExitCode -in (20..41)){$state="Orca wizard check $($check.ExitCode)"}
                        if($setupT3 -and ($check.ExitCode -eq 20 -or ($check.ExitCode -ge 2000 -and $check.ExitCode -lt 5800))){$state="T3 setup guard $($check.ExitCode)"}
                        if($check.ExitCode -in 10,12,13,14,15,16){$state="draft guard $($check.ExitCode)"}
                        if($draftKey -and $check.ExitCode -in (6001..6022)){$state="key guard $($check.ExitCode)"}
                        throw 'failed'
                    }
                    if($timed){
                        $state='draft timing'
                        if(!$receipt.Wait(2000)){throw 'receipt'}
                        if($draftKey){$times=Read-KeyTiming $receipt.Result $origin $begin $finish ([Diagnostics.Stopwatch]::Frequency)}
                        else{$times=Read-DraftTiming $receipt.Result $origin $begin $finish ([Diagnostics.Stopwatch]::Frequency)}
                    }
                }finally{$check.Dispose()}
                $app.Root.Refresh()
                if($app.Root.HasExited -or $app.Root.MainWindowHandle.ToInt64() -ne $window){throw 'changed'}
            }
            if($returnDraft){
                if($restore){Write-Output 'TRAYEDITOR writable empty representation observed twice after reactivation, keyboard readiness unmeasured'}
                else{Write-Output 'RETURNEDITOR writable empty representation observed twice after relaunch, keyboard readiness unmeasured'}
                return
            }
            if($draftIdle){
                $sample=ConvertTo-JointProductJson -Trial $trial -Product $Product -Version $row.tag -PeriodMs 5000 -OsVersion ([Environment]::OSVersion.Version.ToString())
                $evidence=[ordered]@{schema='draft-idle-v1';settleSeconds=150;forcedAccessibility=$setupT3;
                    scratchProject=$scratchT3;editorRechecked=$true;comparable=$false;measurement=($sample|ConvertFrom-Json)}
                Write-Output ('DRAFTIDLE '+($evidence|ConvertTo-Json -Compress -Depth 9))
            }
            if($orcaWizard){
                Write-Output 'ORCAWIZARD stable optional button, no visible editor inside the wizard, no action taken'
                Write-PanelEvidence $app $window $Product 'WIZARD-'
            }
            elseif($draftTime){
                $result=[ordered]@{schema='draft-time-v1';product=$Product;version=$row.tag;
                    forcedAccessibility=$setupT3;scratch=$scratchT3;comparable=$false;
                    keyboardMeasured=$false;timing=$times}
                if($draftKey){
                    $result.schema='draft-key-v1'
                    $result.Remove('keyboardMeasured')
                    $result.unicodePairVerified=$true
                    Write-Output ('DRAFTKEY '+($result|ConvertTo-Json -Compress))
                }else{Write-Output ('DRAFTTIME '+($result|ConvertTo-Json -Compress))}
            }
            elseif($markerT3){Write-Output 'T3DRAFT scratch value retained and cleared, keyboard and persistence unverified'}
            elseif($scratchT3){Write-Output 'T3SCRATCH stable Message New thread edit, writable ValuePattern, no input attempted'}
            elseif($setupT3){Write-Output "T3SETUP home observed, scratch option detected: $(!$noScratch)"}
            else{Write-Output 'DRAFT local value retained and cleared, keyboard and persistence unverified'}
        }
        return
    }
    $first=$null
    while($app.Clock.ElapsedMilliseconds -lt 30000){
        $app.Root.Refresh()
        if($app.Root.HasExited){throw 'closed'}
        if($app.Root.MainWindowHandle -ne [IntPtr]::Zero){$first=$app.Clock.Elapsed.TotalMilliseconds;break}
        Start-Sleep -Milliseconds 20
    }
    if($null -eq $first){$state='no root window';throw 'window'}
    Write-Output "First root window observed after $([math]::Round($first)) ms. Input readiness unknown."
    if($Discovery){
        $state='read-only window discovery'
        Start-Sleep -Seconds 30
        $app.Root.Refresh()
        $window=$app.Root.MainWindowHandle.ToInt64()
        if($app.Root.HasExited -or !$window){throw 'closed'}
        Write-PanelEvidence $app $window $Product ''
        return
    }
    $state='settle'
    Start-Sleep -Seconds 150
    $app.Root.Refresh()
    if($app.Root.HasExited -or $app.Root.MainWindowHandle -eq [IntPtr]::Zero){throw 'closed'}
    $measuredWindow=$app.Root.MainWindowHandle
    $state='sample'
    if($Diagnostic){
        $state='CPU diagnostic'
        $json=Invoke-CpuDiagnostic -Launch $app -VerifiedRootPath $exe
        $app.Root.Refresh()
        if($app.Root.HasExited -or $app.Root.MainWindowHandle -ne $measuredWindow){throw 'window changed'}
        Write-Output "CPUDIAG $json"
        if(!($json | ConvertFrom-Json).complete){throw 'incomplete'}
        return
    }
    if($Resident){
        if($joint){
            $state='joint CPU and private working set'
            & ./joint-product.ps1 -Launch $app -Product $Product -Version $row.tag -MeasuredWindow $measuredWindow -Extended
            $state='post-sample panel'
            Write-PanelEvidence $app ($measuredWindow.ToInt64()) $Product 'END-'
            return
        }
        $state='private working set'
        $period=if($Extended){5000}else{1000}
        $trial=[SavrionTrial.ResidentObserver]::Observe($app,60,$period)
        $app.Root.Refresh()
        if($app.Root.HasExited -or $app.Root.MainWindowHandle -ne $measuredWindow){throw 'window changed'}
        $data=[ordered]@{accounting='job-private-ws-v1';product=$Product;version=$row.tag;os=[Environment]::OSVersion.Version.ToString()
            intervals=60;intervalMs=$period;screenVerified=$false;comparable=$false;trial=$trial}
        if($Extended){$data.accounting='job-private-ws-long-v1'}
        Write-Output ('JOBPRIVATEWS '+($data | ConvertTo-Json -Compress -Depth 6))
        if(!$trial.Complete){throw 'incomplete'}
        return
    }
    $trial=[SavrionTrial.Observer]::ObserveJob($app.Source,60,1000)
    $app.Root.Refresh()
    if($app.Root.HasExited -or $app.Root.MainWindowHandle -ne $measuredWindow){throw 'window changed'}
    $trial=$trial | Select-Object Processes,RequestedIntervals,IntervalMs,BaselineScanMs,Failure,FailureIndex,CpuPercentOneCore,MaxPrivateCommittedBytes,Eligible,@{n='Samples';e={,@($_.Samples | Select-Object ElapsedMs,ScanMs,CpuMs,PrivateCommittedBytes,ActiveProcesses,NewProcesses)}}
    $data=[ordered]@{product=$Product;version=$row.tag;os=[Environment]::OSVersion.Version.ToString();cores=[Environment]::ProcessorCount;firstRootWindowMs=$first;screenVerified=$false;comparable=$false;trial=$trial}
    $data.accounting='job-v1'
    Write-Output ('JOBPILOT '+($data | ConvertTo-Json -Compress -Depth 6))
    if(!$trial.Eligible){throw 'invalid'}
} catch {
    Write-Output "Pilot incomplete at $state. Withhold comparison."
    exit 1
} finally {
    if($app){$app.Dispose()}
}
