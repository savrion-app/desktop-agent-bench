$ErrorActionPreference='Stop'
$files=@('windows-fast.cs','job-launch.cs','visible-window.cs','graceful-close.cs','resident.cs','after-close.cs')
$src=($files | ForEach-Object {Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot $_)}) -join [Environment]::NewLine
$mock=@'
namespace SavrionTrial {
    public sealed class AfterFake : ISource {
        public static bool Confirm(string mode) {
            long ms=0;
            var reading=new AfterClose {TargetSeconds=mode=="early"?10:60,LifetimeCount=2,
                RootRunning=mode=="live",ActiveProcesses=mode=="busy"?1:0};
            return AfterClose.Empty(reading,mode=="bad"?4:0,
                ()=>new Roster(mode=="added" && ms>0?3u:2u,mode=="returned" && ms>0?new uint[]{8}:Array.Empty<uint>()),
                ()=>ms,()=>ms+=mode=="late"?1100:50);
        }
        public uint Root=>7;
        public long RootBirth=>21;
        public void Dispose()=>throw new Exception();
        int reads;
        string mode;
        public Member Read(uint id)=>new Member(mode=="reuse"?22:21,0,512);
        public Roster Members(){
            bool late=reads++>0;
            if(mode=="empty") return new Roster(2,Array.Empty<uint>());
            if(mode=="child") return new Roster(2,new uint[]{9});
            if(mode=="duplicate") return new Roster(2,new uint[]{7,7});
            if(mode=="replaced" && late) return new Roster(2,new uint[]{7,10});
            return new Roster(mode=="added" && late?3u:2u,new uint[]{7,9});
        }
        public static AfterClose Test(string mode) {
            var f=new AfterFake {mode=mode};
            return AfterClose.Sample(f,(id,birth)=>mode=="negative"?-1:mode=="zero"?0:4096,
                a=>{if(mode=="race") throw new InvalidOperationException();},
                ()=>mode!="empty" && mode!="child" && mode!="missing",
                ()=>mode=="early"?9500:mode=="late"?11001:10005,10);
        }
    }
}
'@
Add-Type -TypeDefinition ($src+[Environment]::NewLine+$mock)
foreach($entry in @{empty=0;child=4096;live=8192}.GetEnumerator()){
    $r=[SavrionTrial.AfterFake]::Test($entry.Key)
    if($r.PrivateResidentBytes -ne $entry.Value -or $r.ActiveProcesses*4096 -ne $entry.Value -or
       $r.RootRunning -ne ($entry.Key -eq 'live')){throw 'Wrong total'}
}
foreach($mode in 'negative','zero','early','late','added','duplicate','replaced','race','reuse','missing'){
    try{$null=[SavrionTrial.AfterFake]::Test($mode)}catch [InvalidOperationException]{continue}
    throw "Accepted $mode"
}
foreach($mode in 'ok','early','live','busy','bad','added','returned','late'){
    if([SavrionTrial.AfterFake]::Confirm($mode) -ne ($mode -eq 'ok')){throw "Bad late exit $mode"}
}
'Passed 21 post-close memory checks'
