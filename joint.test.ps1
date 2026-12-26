# Default is in-memory synthetic checks only. Native mode requires a disposable runner.
param([string]$Toolkit=$PSScriptRoot,[switch]$SyntheticJob)
$ErrorActionPreference='Stop'
$root=$Toolkit
$source=foreach ($file in 'windows-fast.cs','job-launch.cs','resident.cs') {
    Get-Content -Raw -LiteralPath (Join-Path $root $file)
}
$fixture=@"
namespace SavrionTrial {
    public sealed class JointFake : ISource {
        readonly string fault;
        int reads,closes,rosters,capacityChecks;
        double now;
        public JointFake(string fault){this.fault=fault;}
        public uint Root=>567891;
        public long RootBirth=>87654321;
        public void Dispose()=>throw new Exception("borrowed");
        public Member Read(uint id)=>throw new Exception("extra read");
        const long origin=9007199254740993L;
        public Roster Members(){
            bool closing=rosters%2==1;
            int step=rosters++/2;
            uint[] ids=step==0 ? new uint[]{Root,2} : step==1 ? new uint[]{Root} : new uint[]{3,Root};
            uint ever=step<2 ? 2u : 4u;
            long ticks=origin+(step==0?0:step==1?156250:468751);
            if(fault=="zero")ticks=origin;
            if(fault=="minute")ticks=origin+step*156250L;
            if(fault=="rollback" && step==2)ticks=origin+156251;
            if(fault=="impossible" && step==2)ticks+=80000000;
            if(fault=="root" && step==2)ids=new uint[]{3};
            if(fault=="reuse" && step==2)ids=new uint[]{Root,2};
            if(fault=="missing-start" && step==2)ever=2;
            if(step==2 && closing) {
                if(fault=="race")ever++;
                if(fault=="duplicate")ids=new uint[]{Root,Root};
                if(fault=="late")now+=1001;
            }
            return new Roster(ever,ids){JobTicks=ticks+(closing && fault!="zero"?1:0)};
        }
        (Member,long) ReadCombined(uint id){
            reads++;
            now+=0.1;
            long born=id==Root ? RootBirth : 1;
            long ws=id==Root ? 5000000000L : id==2 ? 50 : 77;
            if(rosters==5){
                if(fault=="reuse" && id==2)born++;
                if(fault=="read")throw new Exception("PRIVATE_NAME");
                if(fault=="negative")ws=-1;
                if(fault=="oversize")ws=9007199254740991L;
                if(fault=="empty")ws=0;
                if(fault=="identity" && id==Root)born++;
            }
            return (new Member(born,2,9000000000L),ws);
        }
        long Close(Roster r) {
            closes++;
            if(fault=="close" && closes==3)throw new Exception("PRIVATE_NAME");
            if(fault=="close-rollback" && closes==3)return r.JobTicks-1;
            return r.JobTicks+(fault=="zero"?0:1);
        }
        int Cores(){
            capacityChecks++;
            return fault=="cores" && capacityChecks==6?8:4;
        }
        public static JointTrial Trial(string name){
            var f=new JointFake(name);
            int count=name=="minute"?60:2;
            var result=JointObserver.Run(f,f.ReadCombined,f.Close,f.Cores,count,1000,()=>f.now,ms=>f.now+=ms);
            if(result.Complete && (f.reads!=2*count+1 || f.rosters!=2*(count+1) || f.closes!=count+1 || f.capacityChecks!=2*(count+1)))
                throw new Exception("unexpected scan count");
            return result;
        }
    }
}
"@
Add-Type -TypeDefinition (($source+@((Get-Content -Raw "$PSScriptRoot/joint.cs"),(Get-Content -Raw "$PSScriptRoot/joint-control.cs"),$fixture)) -join [Environment]::NewLine)
$ok=[SavrionTrial.JointFake]::Trial('ok')
if (!$ok.Complete -or $ok.Comparable -or $ok.ScreenVerified -or $ok.LogicalProcessors -ne 4 -or
    $ok.BaselineProcesses -ne 2 -or $ok.Samples.Count -ne 2 -or $ok.BaselineScanMs -ne 0.2) {throw 'complete'}
$a,$b=$ok.Samples
if ($a.PrivateWorkingSetBytes -ne 5000000000L -or $b.PrivateWorkingSetBytes -ne 5000000077L -or
    $a.CpuTicks100ns -cne '156250' -or $b.CpuTicks100ns -cne '312501' -or
    $a.NewProcesses -ne 0 -or $b.NewProcesses -ne 2 -or $a.ActiveProcesses -ne 1 -or $b.ActiveProcesses -ne 2) {throw 'alignment'}
$json=$ok | ConvertTo-Json -Compress -Depth 6
if ($json -notmatch '"CpuTicks100ns":"312501"' -or $json -match '567891|87654321|PRIVATE_NAME|Commit|Born|Pid') {throw 'privacy'}
$zero=[SavrionTrial.JointFake]::Trial('zero')
if (!$zero.Complete -or $zero.Samples[1].CpuTicks100ns -cne '0') {throw 'zero'}
$faults=@{
    rollback='counters'; impossible='capacity'; root='membership'; reuse='identity'
    'missing-start'='membership'; race='membership'; duplicate='membership'; late='timing'
    read='read'; negative='resident'; oversize='resident'; empty='resident'
    identity='identity'; close='read'; 'close-rollback'='counters'; cores='capacity'
}
foreach($entry in $faults.GetEnumerator()) {
    $bad=[SavrionTrial.JointFake]::Trial($entry.Key)
    if($bad.Complete -or $bad.Failure -cne $entry.Value -or $bad.FailureIndex -ne 2 -or
        $null -ne $bad.Samples -or $null -ne $bad.BaselineScanMs -or
        ($bad | ConvertTo-Json -Compress) -match 'PRIVATE_NAME|567891|87654321') {throw $entry.Key}
}
$minute=[SavrionTrial.JointFake]::Trial('minute')
if(!$minute.Complete -or $minute.Samples.Count -ne 60 -or
   ($minute.Samples | Where-Object {$_.CpuTicks100ns -cne '156250'})) { throw 'minute' }
'19 synthetic cases passed. One combined member read per active process per scan.'
[SavrionTrial.JointControl]::CheckSyntheticSignals()
$worker=Get-Content -Raw -LiteralPath "$PSScriptRoot/joint-worker.cs"
Add-Type -TypeDefinition $worker
'PASS joint synthetic CPU and private working set reference checks'
if(!$SyntheticJob){return}
if(!$IsWindows -or ![Environment]::Is64BitProcess -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
   $env:GITHUB_REPOSITORY -ne 'savrion-app/desktop-agent-bench' -or
   $env:GITHUB_EVENT_NAME -ne 'workflow_dispatch' -or $env:GITHUB_REF -ne 'refs/heads/main' -or
   [Environment]::OSVersion.Version.Build -ne 26100){throw 'Use a disposable Windows 2025 pilot runner.'}
$null=[SavrionTrial.JobSource]::RequireEx2()
$build=Join-Path $PSScriptRoot ([guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $build
$app=$null
try {
    Set-Content -LiteralPath "$build/worker.cs" -Value $worker
    $start=[Diagnostics.ProcessStartInfo]::new("$env:SystemRoot/Microsoft.NET/Framework64/v4.0.30319/csc.exe")
    $start.WorkingDirectory=$build
    $start.CreateNoWindow=$true
    $start.UseShellExecute=$false
    $start.Arguments='/nologo /noconfig /r:System.dll /platform:x64 /target:exe /out:worker.exe worker.cs'
    $p=[Diagnostics.Process]::Start($start)
    try { $p.WaitForExit(); if($p.ExitCode){throw 'worker compilation'} } finally { $p.Dispose() }
    $runtime=Join-Path $build 'worker.exe'
    $app=[SavrionTrial.Launch]::new($runtime)
    $ready=$false
    while($app.Clock.ElapsedMilliseconds -lt 10000){
        try {
            $counts=$app.Source.ControlCounts($runtime)
            if($counts[0] -eq 2 -and $counts[2] -eq 0 -and
                [IO.File]::Exists("$runtime.ready0") -and [IO.File]::Exists("$runtime.ready1")){
                $ready=$true
                break
            }
        } catch { } # startup only
        Start-Sleep -Milliseconds 50
    }
    if(!$ready){throw 'worker startup'}
    [SavrionTrial.JointControl]::Verify($app,$runtime,(2+$counts[1]))
    if(($app.Source.ControlCounts($runtime) -join ',') -ne ($counts -join ',')){throw 'changed controls'}
    'PASS joint native control, 2 synthetic workers, 8 intervals, CPU and private working set corroborated'
} finally {
    if($app){$app.Dispose()}
    foreach($name in 'worker.exe','worker.cs','worker.exe.ready0','worker.exe.ready1','worker.exe.go','worker.exe.done0','worker.exe.done1'){
        $path=Join-Path $build $name
        for($i=0;(Test-Path -LiteralPath $path) -and $i -lt 50;$i++){
            try {Remove-Item -LiteralPath $path} catch {Start-Sleep -Milliseconds 50}
        }
    }
    [IO.Directory]::Delete($build,$false)
}
