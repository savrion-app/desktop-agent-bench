# Synthetic only, no native API calls. Compile both sources in memory using PowerShell 7.
$ErrorActionPreference = 'Stop'
$src = Get-Content -Raw (Join-Path $PSScriptRoot 'windows-fast.cs')
$fixture = @'
namespace SavrionTrial {
    public sealed class ChangingSource : ISource {
        int checks;
        public uint Root { get { return 11; } }
        public long RootBirth { get { return 10; } }
        public void Dispose() {}
        public string Fault;
        public Roster Members() {
            int step=checks++ / 2;
            uint ever=(uint)(2+step);
            if (Fault=="race" && checks==4) ever++;
            if (Fault=="rollback" && step==2) ever=2;
            if (Fault=="missing-start" && step==2) ever=3;
            var ids = step==1 ? new uint[]{11} : new uint[]{11,12};
            long cpu = Fault=="cpu" && step==2 ? 0 : 500+step*2000000;
            // A one-tick decline from scan 1 close to scan 2 open, despite rising opening values.
            if (Fault=="between" && checks==4) cpu+=2000001;
            return new Roster(ever,ids) { JobTicks=cpu };
        }
        public Member Read(uint id) { return new Member(id==11?10:9,0,500); }
        public static Result Trial(string fault) {
            double now=0;
            return Observer.RunJob(new ChangingSource {Fault=fault},2,1000,()=>now,ms=>now+=ms);
        }
    }
    public sealed class FakeSource : ISource {
        int checks;
        public double Now;
        public string Fault;
        public uint Root { get { return 11; } }
        public long RootBirth { get { return 10; } }
        public void Dispose() {}
        public Roster Members() {
            ++checks;
            if (checks == 6) {
                if (Fault == "lost") return new Roster(4, new uint[] {11});
                if (Fault == "duplicate") return new Roster(4, new uint[] {11,11});
                if (Fault == "replacement") return new Roster(4, new uint[] {11,13});
                if (Fault == "fleeting") return new Roster(5, new uint[] {11,12});
            }
            return new Roster(4, checks % 2 == 0 ? new uint[] {11,12} : new uint[] {12,11});
        }
        public Member Read(uint id) {
            Now += 2;
            long born = id == 11 ? 10 : 9; // Earlier child creation is legitimate after launcher handoffs.
            if (Fault == "wrong-root" && id == 11) born++;
            if (checks == 5 && id == 12) {
                if (Fault == "reuse") born++;
                if (Fault == "missing") throw new Exception("sensitive path and command");
                if (Fault == "overrun") Now += 1200;
                if (Fault == "rollback") return new Member(born, 1, 200);
                if (Fault == "invalid") return new Member(born, 10000000, -1);
            }
            return new Member(born, checks == 1 ? 500 : 1000500, id == 11 ? 5000000000L : 200);
        }
        public static Result Trial(string fault) {
            var f = new FakeSource { Fault = fault };
            return Observer.Run(f, 2, 1000, () => f.Now, ms => f.Now += ms + (f.checks == 2 ? 100 : 0));
        }
    }
}
'@
if (!('SavrionTrial.FakeSource' -as [type])) { Add-Type -TypeDefinition ($src + [Environment]::NewLine + $fixture) }
$ok = [SavrionTrial.FakeSource]::Trial('')
$job = [SavrionTrial.ChangingSource]::Trial('')
if (!$job.Eligible -or $job.Processes -ne 2 -or $job.CpuPercentOneCore -ne 20 -or $job.Samples[0].PrivateCommittedBytes -ne 500 -or
    $job.MaxPrivateCommittedBytes -ne 1000 -or $job.Samples[1].NewProcesses -ne 1) {throw 'Job accounting failed'}
foreach ($fault in 'race','rollback','cpu','missing-start','between'){
    $bad=[SavrionTrial.ChangingSource]::Trial($fault)
    if ($fault -eq 'between' -and ($bad.Failure -ne 'counters' -or $bad.FailureIndex -ne 2 -or $bad.Samples.Count -ne 1)){throw $fault}
    if ($bad.Eligible -or $null -ne $bad.CpuPercentOneCore -or $null -ne $bad.MaxPrivateCommittedBytes){throw $fault}
}
if (!$ok.Eligible -or $ok.Processes -ne 2 -or $ok.Samples.Count -ne 2 -or
    $ok.MaxPrivateCommittedBytes -ne 5000000200 -or $ok.CpuPercentOneCore -ne 10 -or
    $ok.Samples[0].ElapsedMs -ne 1100 -or $ok.Samples[1].ElapsedMs -ne 900 -or
    $ok.BaselineScanMs -ne 4) { throw 'Synthetic steady trial failed' }
$cases = @{
    'wrong-root' = 'identity'
    reuse = 'identity'
    lost = 'membership'
    duplicate = 'membership'
    replacement = 'membership'
    fleeting = 'membership'
    missing = 'read'
    rollback = 'counters'
    invalid = 'counters'
    overrun = 'timing'
}
foreach ($key in $cases.Keys) {
    $r = [SavrionTrial.FakeSource]::Trial($key)
    $index = if ($key -eq 'wrong-root') { 0 } else { 2 }
    if ($r.Eligible -or $r.Failure -ne $cases[$key] -or $r.FailureIndex -ne $index -or
        $r.Samples.Count -ne [Math]::Max(0, $index - 1) -or $null -ne $r.CpuPercentOneCore -or
        $null -ne $r.MaxPrivateCommittedBytes -or ($r | ConvertTo-Json -Depth 4) -match 'sensitive|path|command|pid|born') {
        throw "Expected sanitized rejection for $key"
    }
}
'PASS synthetic steady and changing trials and 15 failure cases. Windows calls were not executed.'
