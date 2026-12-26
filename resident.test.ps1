param([string]$Toolkit=$PSScriptRoot,[switch]$SyntheticJob)
$ErrorActionPreference='Stop'
$main=foreach($name in 'windows-fast.cs','job-launch.cs'){
    Get-Content -Raw -LiteralPath (Join-Path $Toolkit $name)
}
$fake=@'
namespace SavrionTrial {
    public sealed class ResidentFake : ISource {
        int checks;
        double now;
        string fault;
        public uint Root=>11;
        public long RootBirth=>100;
        public void Dispose(){}
        public Roster Members(){
            int step=checks++/2;
            uint ever=step<2?2u:3u;
            uint[] ids=step==0?new uint[]{12,11}:step==1?new uint[]{11}:new uint[]{11,13};
            if(checks==6) {
                if(fault=="transient") ever++;
                if(fault=="gone") ids=new uint[]{11};
                if(fault=="duplicate") ids=new uint[]{11,11};
                if(fault=="late") now+=1001;
            }
            if(step==2 && fault=="reuse") ids=new uint[]{11,12};
            return new Roster(ever,ids){JobTicks=checks*100};
        }
        public Member Read(uint id){
            long birth=100;
            if(fault=="reuse" && id==12 && checks==5) birth++;
            if(fault=="root" && id==11) birth++;
            return new Member(birth,1,700);
        }
        long ReadWs(uint id,long born){
            if(checks==5 && id==13) {
                if(fault=="missing") throw new Exception("sensitive exception");
                if(fault=="negative") return -1;
                if(fault=="overflow") return long.MaxValue;
            }
            return id==11?5000000000L:id==12?42:99;
        }
        void Close(Roster r){if(checks==6 && fault=="late-accounting")throw new Exception();}
        public static ResidentTrial Run(string fault){
            var f=new ResidentFake{fault=fault};
            return ResidentObserver.Run(f,f.ReadWs,f.Close,2,1000,()=>f.now,ms=>f.now+=ms);
        }
        public static void Fields(){
            const long n=16777216;
            if(!JobSource.Signal(n,0,n,n) || JobSource.Signal(n,0,0,0) ||
                JobSource.Signal(n,n,0,n) || JobSource.Signal(n,0,n,0) ||
                JobSource.Signal(0,0,n,n) || JobSource.Signal(n,0,n*2,n) ||
                JobSource.Signal(n,-n,n,n)) throw new Exception("signal checks");
            byte[] data=new byte[96];
            BitConverter.GetBytes(96u).CopyTo(data,0);
            BitConverter.GetBytes(5500000000L).CopyTo(data,16);
            BitConverter.GetBytes(9300000000L).CopyTo(data,72);
            BitConverter.GetBytes(5100000000L).CopyTo(data,80);
            if(JobSource.Decode(data)!=5100000000L)throw new Exception();
            foreach(int offset in new[]{0,16,80}){
                byte[] bad=(byte[])data.Clone();
                BitConverter.GetBytes(-1L).CopyTo(bad,offset);
                try {JobSource.Decode(bad);}catch(InvalidOperationException){continue;}
                throw new Exception();
            }
        }
    }
}
'@
Add-Type -TypeDefinition (($main+@((Get-Content -Raw -LiteralPath "$PSScriptRoot/resident.cs"),$fake)) -join [Environment]::NewLine)
[SavrionTrial.ResidentFake]::Fields()
$ok=[SavrionTrial.ResidentFake]::Run('')
if(!$ok.Complete -or $ok.Samples.Count -ne 2 -or $ok.Samples[0].PrivateWorkingSetBytes -ne 5000000000L -or
   $ok.Samples[1].PrivateWorkingSetBytes -ne 5000000099L -or $ok.Samples[1].ActiveProcesses -ne 2){throw 'totals'}
$cases=@{transient='membership';gone='membership';duplicate='membership';late='timing';reuse='identity';root='identity'
    missing='read';negative='read';overflow='read';'late-accounting'='read'}
foreach($fault in $cases.Keys){
    $r=[SavrionTrial.ResidentFake]::Run($fault)
    if($r.Complete -or $null -ne $r.Samples -or $r.Failure -ne $cases[$fault] -or
        ($r|ConvertTo-Json -Compress) -match 'sensitive|[Pp][Ii][Dd]|[Bb]orn|CommittedBytes'){throw $fault}
}
'PASS EX2 signal checks, changing roster, baseline exclusion, 10 rejected series'
if(!$SyntheticJob){return}
$null=[SavrionTrial.JobSource]::RequireEx2()
$build=Join-Path $PSScriptRoot ([guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $build
$app=$null
try {
    $worker=@'
using System;
class Synthetic {
    static void Main(string[] args) {
        byte[] pages=new byte[4194304];
        for(int i=0;i<pages.Length;i+=4096) pages[i]=1;
        if(args.Length==0) {
            var p=new System.Diagnostics.ProcessStartInfo(
                System.Reflection.Assembly.GetExecutingAssembly().Location,"child");
            p.UseShellExecute=false;
            p.CreateNoWindow=true;
            System.Diagnostics.Process.Start(p).Dispose();
        } else {
            System.IO.File.WriteAllText(System.Reflection.Assembly.GetExecutingAssembly().Location+".ready","ready");
        }
        System.Threading.Thread.Sleep(30000);
        GC.KeepAlive(pages);
    }
}
'@
    Set-Content -LiteralPath "$build/worker.cs" -Value $worker
    $start=[Diagnostics.ProcessStartInfo]::new("$env:SystemRoot/Microsoft.NET/Framework64/v4.0.30319/csc.exe")
    $start.WorkingDirectory=$build
    $start.CreateNoWindow=$true
    $start.UseShellExecute=$false
    $start.Arguments='/nologo /noconfig /r:System.dll /platform:x64 /target:exe /out:worker.exe worker.cs'
    $p=[Diagnostics.Process]::Start($start)
    try {$p.WaitForExit(); if($p.ExitCode){throw 'worker compilation'}} finally {$p.Dispose()}
    $runtime=Join-Path $build 'worker.exe'
    $app=[SavrionTrial.Launch]::new($runtime)
    $workerReady=$false
    while($app.Clock.ElapsedMilliseconds -lt 10000){
        try {
            $counts=$app.Source.ControlCounts($runtime)
            if($counts[0] -eq 2 -and $counts[2] -eq 0 -and
                [IO.File]::Exists("$runtime.ready")){$workerReady=$true;break}
        } catch { } # startup only, membership can change during launch
        Start-Sleep -Milliseconds 50
    }
    if(!$workerReady){throw 'worker startup'}
    $expected=2+$counts[1]
    $r=[SavrionTrial.ResidentObserver]::Observe($app,3,300)
    if(($app.Source.ControlCounts($runtime) -join ',') -ne ($counts -join ',')){throw 'changed controls'}
    if(!$r.Complete -or $r.Samples.Count -ne 3){throw ('native observation '+$r.Failure)}
    foreach($s in $r.Samples){
        if($s.ActiveProcesses -ne $expected -or $s.PrivateWorkingSetBytes -lt 8388608){
            throw "tree coverage members=$($s.ActiveProcesses) bytes=$($s.PrivateWorkingSetBytes)"
        }
    }
    $legacy=[SavrionTrial.Observer]::ObserveJob($app.Source,2,300)
    if(!$legacy.Eligible -or $legacy.Samples.Count -ne 2 -or
        ($legacy | ConvertTo-Json -Depth 4) -match 'PrivateWorkingSet'){throw 'legacy'}
    "PASS native synthetic job, 2 workers, $($counts[1]) console hosts, 3 samples, separate legacy observation"
} finally {
    if($app){$app.Dispose()}
    foreach($file in 'worker.exe','worker.cs','worker.exe.ready'){
        $path=Join-Path $build $file
        for($i=0;(Test-Path -LiteralPath $path) -and $i -lt 50;$i++){
            try {Remove-Item -LiteralPath $path} catch {Start-Sleep -Milliseconds 50}
        }
    }
    [IO.Directory]::Delete($build,$false)
}
