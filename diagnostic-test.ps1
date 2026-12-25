# Synthetic only. Test fixture is appended during the in-memory compile.
$ErrorActionPreference = 'Stop'
$fixture = @"
namespace SavrionTrial {
    public sealed class CpuFixture : ISource {
        readonly string fault;
        int reads;
        double now;
        int step => (reads-1)/2;
        public CpuFixture(string fault) { this.fault = fault; }
        public uint Root => 456781;
        public long RootBirth => 78901234;
        public void Dispose() => throw new Exception("borrowed");
        public Roster Members() {
            reads++;
            uint[] ids = { Root, 2, 3, 4, 5, 8, step == 1 ? 7u : 6u };
            uint ever = (uint)(7+step*2);
            if (fault == "race" && reads == 6) ever++;
            long ticks = 1000 + step*30;
            if (fault == "overlap" && step == 2) ticks -= 20;
            if (fault == "between" && reads == 4) ticks += 40;
            if (fault == "zero") ticks = 0;
            if (fault == "max") ticks = step == 0 ? 0 : long.MaxValue;
            return new Roster(ever,ids) {JobTicks=ticks};
        }
        CpuGroup Classify(uint id) {
            if (step == 2 && id == 6 && fault == "private") throw new Exception("PRIVATE_NAME");
            if (fault == "enum") return (CpuGroup)700;
            if (id == Root || (step > 0 && (id < 6 || id == 8))) throw new Exception("redundant query");
            string image = id switch {
                2 => @"C:\APP\a.EXE", 3 => @"C:\app\msedgewebview2.exe",
                4 => @"C:\app\savrion-engine.exe", 5 => @"C:\app\CONHOST.EXE",
                _ => @"C:\PRIVATE_NAME\a.exe" };
            return CpuAttribution.ClassifyImage(@"c:\app\a.exe",image);
        }
        public Member Read(uint id) {
            if (fault == "read" && step == 2) throw new Exception("PRIVATE_NAME");
            if (fault == "late" && step == 2) now+=200;
            long birth = id==Root ? RootBirth : id;
            if (fault == "reuse" && step == 2 && id == 2) birth++;
            long cpu = id == 7 ? 1 : id == 6 ? 0 : 100 + step*(id == Root ? 1 : (long)id);
            if (fault == "rollback" && id == 3 && step == 2) cpu=1;
            if (fault == "zero") cpu=0;
            if (fault == "max") cpu = id == Root && step > 0 ? long.MaxValue : 0;
            return new Member(birth,cpu,9);
        }
        public static CpuDiagnostic Run(string fault) {
            var f = new CpuFixture(fault);
            return CpuAttribution.Run(f,f.Classify,2,1000,()=>f.now,ms=>f.now+=ms);
        }
    }
}
namespace SavrionTrial {
    public sealed class SkewFixture : ISource {
        const long tick=156250; // illustrative counter increment, in 100ns units
        int calls, boundary;
        double time;
        public uint Root => 1;
        public long RootBirth => 123;
        public void Dispose() {}
        public Roster Members() {
            int scan=calls/2;
            bool closing=(calls++%2)==1;
            return new Roster(1,new uint[]{Root}) {
                JobTicks=scan>boundary || (closing && scan==boundary) ? tick : 0
            };
        }
        public Member Read(uint id) {
            time+=0.1;
            return new Member(RootBirth, (calls-1)/2>=boundary ? tick : 0, 4096);
        }
        public static CpuDiagnostic Run(int boundary) {
            var f=new SkewFixture { boundary=boundary };
            return CpuAttribution.Run(f, id=>CpuGroup.Other, 60,1000,()=>f.time,ms=>f.time+=ms);
        }
    }
}
"@
$parts = foreach ($part in 'windows-fast.cs','job-launch.cs','diagnostic-cpu.cs','diagnostic-bridge.cs') {
    Get-Content -LiteralPath (Join-Path $PSScriptRoot $part) -Raw
}
Add-Type -TypeDefinition (($parts + $fixture) -join [Environment]::NewLine)
. "$PSScriptRoot/diagnostic-functions.ps1"
foreach ($case in 'steady','zero','max','overlap','between','rollback','private','enum','read','race','reuse','late') {
    $r = [SavrionTrial.CpuFixture]::Run($case)
    if (($r | ConvertTo-Json -Depth 8) -match 'PRIVATE_NAME|456781|78901234|\.exe') { throw "Privacy $case" }
    $original = @{ between='counters'; read='read'; race='membership'; reuse='identity'; late='timing' }[$case]
    $extra = @{ between='counters'; rollback='counters'; private='classification'; enum='classification'; reuse='identity' }[$case]
    if ($r.Observation.Failure -ne $original -or $r.Failure -ne $extra) { throw "Failure $case" }
    if ($original -and ($r.Observation.FailureIndex -ne 2 -or $r.Observation.Eligible)) { throw "Observer $case" }
    if (!$original -and !$r.Observation.Eligible) { throw "Unexpected observer failure $case" }
    if ($extra -and $r.FailureIndex -ne $(if ($case -eq 'enum'){0}else{2})) { throw "Diagnostic $case" }
    if ($original -or $extra) {
        if ($r.Complete -or $r.Intervals.Count -ne $(if ($case -eq 'enum'){0}else{1})) { throw "Prefix $case" }
    } elseif (!$r.Complete -or $r.Intervals.Count -ne 2) { throw "Completion $case" }
    $json = ConvertTo-CpuDiagnosticJson -Report $r
    if ($json -match 'PRIVATE_NAME|456781|78901234|\.exe|Intervals":\[') { throw "Internal data $case" }
    $aggregate = $json | ConvertFrom-Json
    if ($case -eq 'zero' -and (!$aggregate.membershipChanged -or !$aggregate.uncertain)) {throw 'Churn hidden'}
    if ($aggregate.complete -ne $r.Complete -or $aggregate.observerFailure -ne $original -or $aggregate.diagnosticFailure -ne $extra) { throw "Export $case" }
    if (!$r.Complete -and ($null -ne $aggregate.ticks100ns -or !$aggregate.uncertain)) { throw "Partial totals $case" }
    if ($case -eq 'steady' -and ($aggregate.ticks100ns.Residual -ne '14' -or $aggregate.ticks100ns.Job -ne '60')) { throw 'Totals' }
    if ($case -eq 'overlap' -and ($aggregate.ticks100ns.Residual -ne '-6' -or $aggregate.negativeIntervals -ne 1 -or !$aggregate.uncertain)) { throw 'Overlap' }
    if ($case -eq 'max' -and $aggregate.ticks100ns.Root -cne '9223372036854775807') { throw 'Precision' }
    foreach ($s in $r.Intervals) {
        if ($s.Job -ne ($s.Root+$s.SameImage+$s.WebView+$s.Engine+$s.ConsoleHost+$s.Other+$s.Residual)) { throw "Budget $case" }
        if ($case -eq 'steady' -and (($s.Job,$s.Root,$s.SameImage,$s.WebView,$s.Engine,$s.ConsoleHost,$s.Other,$s.Residual -join ',') -ne '30,1,2,3,4,5,8,7')) { throw 'Attribution' }
    }
}
foreach ($boundary in 0,30,60) {
    $report = [SavrionTrial.SkewFixture]::Run($boundary)
    $export = ConvertTo-CpuDiagnosticJson -Report $report | ConvertFrom-Json
    $totals = $export.ticks100ns
    if (!$export.complete -or !$export.uncertain -or !$export.counterMovedDuringScan -or $export.attributedIntervals -ne 60) { throw "Skew $boundary" }
    $expected = @{0='156250';30='0';60='-156250'}[$boundary]
    if ($totals.Residual -ne $expected -or [decimal]$totals.ResidualLow -gt 0 -or [decimal]$totals.ResidualHigh -lt 0) { throw "Envelope $boundary" }
    if ($boundary -eq 30 -and ($export.negativeIntervals -ne 1 -or $totals.ResidualHigh -ne '0' -or $totals.ResidualLow -ne '0')) { throw 'Cancellation' }
}
$bad = [SavrionTrial.CpuDiagnosticRun]::Observe($null,'',2,1000)
if ($bad.Observation.Failure -ne 'arguments') { throw 'Invalid launcher' }
$bad.Observation.Failure = 'PRIVATE_NAME'
$bad.Failure = 'PRIVATE_NAME'
$masked = ConvertTo-CpuDiagnosticJson -Report $bad | ConvertFrom-Json
if ($masked.observerFailure -ne 'withheld' -or $masked.diagnosticFailure -ne 'withheld') { throw 'Masking' }
'16 synthetic cases passed'
