$ErrorActionPreference='Stop'
$files=@('windows-fast.cs','job-launch.cs','visible-window.cs','graceful-close.cs')
$src=($files | ForEach-Object {Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot $_)}) -join [Environment]::NewLine
$mock=@'
namespace SavrionTrial {
    public static class CloseTests {
        const long key=0x10055;
        static int tests;
        static void Assert(bool b) { if(!b) throw new Exception("case "+(tests+1)); tests++; }
        static WindowInfo Win(long h=key,uint pid=77) => new WindowInfo {
            Key=h, Pid=pid, Monitor=true, Visible=true, X2=10, Y2=10 };
        static bool Sole(params WindowInfo[] w)=>WindowObserver.SoleTarget(new List<WindowInfo>(w),77,key);
        static WindowReport Success(out long observed) {
            var t=new WindowTrace(77);
            for(int i=0;i<=2000;i+=20) t.Sample(i,i+1,new List<WindowInfo>{Win()});
            observed=t.FirstKey;
            return t.R;
        }
        public static int Run() {
            tests=0;
            Assert(Sole(Win()));
            Assert(!Sole());
            Assert(!Sole(Win(key+1)));
            Assert(!Sole(Win(key,78)));
            Assert(!Sole(Win(),Win(key+1)));
            Assert(!Sole(Win(),Win(key+1,78)));
            var hidden=Win(); hidden.Visible=false;
            Assert(!Sole(hidden));
            var live=new Roster(2,new uint[]{77,78});
            var snapshot=WindowObserver.Snapshot(77,key,true,live,new List<WindowInfo>{hidden},live);
            Assert(snapshot.OriginalWindow=="hidden" && snapshot.ActiveProcesses==2 && snapshot.EligibleWindows==0);
            Assert(WindowObserver.HiddenOnly(snapshot));
            Assert(!WindowObserver.HiddenOnly(null));
            Assert(!WindowObserver.HiddenOnly(WindowObserver.Snapshot(77,key,true,live,new List<WindowInfo>{Win()},live)));
            Assert(!WindowObserver.HiddenOnly(WindowObserver.Snapshot(77,key,true,live,new List<WindowInfo>{hidden,Win(key+1)},live)));
            Assert(!WindowObserver.HiddenOnly(WindowObserver.Snapshot(77,key,true,live,new List<WindowInfo>(),live)));
            Assert(WindowObserver.Snapshot(77,key,true,live,new List<WindowInfo>{Win()},live).OriginalWindow=="eligible");
            var left=new Roster(2,new uint[]{78});
            var survivor=WindowObserver.Snapshot(77,key,false,left,null,left);
            Assert(!survivor.RootRunning && survivor.ActiveProcesses==1 && survivor.EligibleWindows==null);
            Assert(WindowObserver.Snapshot(77,key,true,live,new List<WindowInfo>(),live).OriginalWindow=="absent");
            foreach(var bad in new[]{left,new Roster(3,new uint[]{77,78}),new Roster(2,new uint[]{77,77})}) {
                try { WindowObserver.Snapshot(77,key,true,live,new List<WindowInfo>(),bad); throw new Exception(); }
                catch(InvalidOperationException) { tests++; }
            }
            Assert(Sole(Win(),hidden));
            var ok=Success(out long real);
            Assert(real==key && ok.ConfirmedMs==501 && ok.FollowUpMs==2001);
            Assert(WindowObserver.SameRestoredWindow(ok,real,key));
            Assert(!WindowObserver.SameRestoredWindow(ok,real,key+1));
            Assert(!WindowObserver.SameRestoredWindow(ok,0,0));
            var stable=Success(out long same);
            Assert(WindowObserver.Matches(ok,real,stable,same));
            Assert(!WindowObserver.Matches(ok,real,stable,same+1));
            stable.FirstScanPositive=false;
            Assert(!WindowObserver.Matches(ok,real,stable,same));
            stable.FirstScanPositive=true;
            stable.EarlierUncertain=true;
            Assert(!WindowObserver.Matches(ok,real,stable,same));
            stable.EarlierUncertain=false;
            var replaced=Success(out _);
            replaced.Replaced=true;
            Assert(!WindowObserver.Matches(replaced,real,stable,same));
            var t=new WindowTrace(77);
            var tool=Win(key+1); tool.Tool=true;
            t.Sample(0,1,new List<WindowInfo>{hidden,tool});
            for(int i=20;i<=2020;i+=20) t.Sample(i,i+1,new List<WindowInfo>{Win()});
            Assert(t.FirstKey==key && t.R.Milestones.FirstCandidateHiddenMs==1);
            Assert(t.R.Milestones.ToolMs==1 && t.R.Milestones.OnscreenMs==21);
            Assert(!Sole(tool) && Sole(Win(),tool));
            int sent=0,queries=0;
            bool Verify((uint,uint) first,(uint,uint) last,bool eligible=true,bool live=true) {
                sent=queries=0;
                return WindowObserver.VerifiedPost(77,()=>queries++==0?first:last,()=>eligible,
                    ()=>{ if(!live) throw new InvalidOperationException(); },()=>{ sent++;return true; });
            }
            Assert(Verify((5,77),(5,77))&&sent==1);
            Assert(!Verify((0,77),(0,77))&&sent==0);
            Assert(!Verify((5,78),(5,78))&&sent==0);
            Assert(!Verify((5,77),(6,77))&&sent==0);
            Assert(!Verify((5,77),(5,78))&&sent==0);
            Assert(!Verify((5,77),(5,77),false)&&sent==0);
            try { Verify((5,77),(5,77),true,false); throw new Exception(); }
            catch(InvalidOperationException) { Assert(sent==0); }
            long time=0;
            var empty=new Roster(2,Array.Empty<uint>());
            var busy=new Roster(2,new uint[]{80});
            string Try(WindowReport r,Func<int?> exit,Func<Roster> members,bool posted=true,long h=key) {
                sent=queries=0; time=0;
                return WindowObserver.CloseOnce(r,h,()=>{sent++;return posted;},exit,
                    ()=>{queries++;return members();},()=>time,()=>time+=50);
            }
            Assert(Try(ok,()=>0,()=>empty)=="drained" && sent==1 && queries==6 && time==250);
            Assert(Try(ok,()=>time<200?(int?)null:0,()=>time<400?busy:empty)=="drained" && time==650);
            Assert(Try(ok,()=>null,()=>empty)=="incomplete" && time==10000 && sent==1 && queries==0);
            Assert(Try(ok,()=>0,()=>busy)=="incomplete" && sent==1);
            Assert(Try(ok,()=>0,()=>time>=9800?empty:busy)=="incomplete");
            Assert(Try(ok,()=>0,()=>queries>1?busy:empty)=="job-changed");
            Assert(Try(ok,()=>0,()=>queries>1?new Roster(3,Array.Empty<uint>()):empty)=="job-changed");
            Assert(Try(ok,()=>0,()=>new Roster(0,Array.Empty<uint>()))=="invalid-job");
            Assert(Try(ok,()=>7,()=>empty)=="abnormal-exit" && queries==0);
            Assert(Try(ok,()=>0,()=>empty,false)=="close-refused" && sent==1 && queries==0);
            Assert(Try(ok,()=>0,()=>empty,true,65535)=="ineligible" && sent==0);
            foreach(var change in new Action<WindowReport>[] {
                x=>x.Outcome="root-exited",x=>x.Cutoff=true,x=>x.ConfirmedMs=null,
                x=>x.InitialContinuousAtFollowUp=false,x=>x.Replaced=true,x=>x.Interrupted=true,
                x=>x.Ambiguous=1,x=>x.ChildEligible=true,x=>x.FollowUpMs=null
            }) {
                var r=Success(out _); change(r);
                Assert(Try(r,()=>0,()=>empty)=="ineligible"&&sent==0);
            }
            return tests;
        }
    }
}
'@
Add-Type -TypeDefinition ($src+[Environment]::NewLine+$mock)
"Passed $([SavrionTrial.CloseTests]::Run()) offline close and drain checks"
