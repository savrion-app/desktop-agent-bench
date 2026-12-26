param([string]$Toolkit = $PSScriptRoot)
$ErrorActionPreference='Stop'
$files=@((Join-Path $Toolkit windows-fast.cs),(Join-Path $Toolkit job-launch.cs),(Join-Path $PSScriptRoot visible-window.cs))
$src=($files | ForEach-Object {Get-Content -Raw -LiteralPath $_}) -join [Environment]::NewLine
$tests=@"
namespace SavrionTrial {
    public static class WindowTests {
        static int passed;
        static void Assert(bool b) { if(!b) throw new Exception("case "+(passed+1)); passed++; }
        static void Reject(Action a) {
            try { a(); } catch(InvalidOperationException) { passed++; return; }
            throw new Exception("invalid identity accepted");
        }
        static WindowInfo Good(long key=1,uint pid=1) =>
            new WindowInfo { Key=key,Pid=pid,Visible=true,Monitor=true,X1=-100,Y1=50,X2=-300,Y2=100 };
        static List<WindowInfo> Set(params WindowInfo[] w)=>new List<WindowInfo>(w);
        public static int Run() {
            passed=0;
            var yes=Good();
            var phases=new WindowTrace(1);
            phases.Sample(0,1,Set(Good(2,2)));
            Assert(phases.R.Milestones.AnyMs==null);
            var phase=yes; phase.Visible=false;
            phases.Sample(20,21,Set(phase));
            Assert(phases.R.Milestones.AnyMs==21 && phases.R.Milestones.VisibleMs==null);
            phase=yes; phase.Iconic=true;
            phases.Sample(40,41,Set(phase));
            Assert(phases.R.Milestones.VisibleMs==41 && phases.R.Milestones.NotMinimizedMs==null);
            phase=yes; phase.Monitor=false;
            phases.Sample(60,61,Set(phase));
            Assert(phases.R.Milestones.OffscreenMs==61 && phases.R.Milestones.OnscreenMs==null);
            phases.Sample(80,81,Set(yes));
            Assert(phases.R.Milestones.OnscreenMs==81 && phases.R.Milestones.AnyMs==21);
            Assert(phases.R.Milestones.FirstCandidateHiddenMs==21);
            var split=new WindowTrace(1);
            var other=Good(2); other.Visible=false;
            var foreign=Good(1,2); foreign.Visible=false;
            var helper=Good(3); helper.Tool=true;
            split.Sample(0,1,Set(other,foreign,helper));
            Assert(split.R.Milestones.ToolMs==1 && split.R.Milestones.OwnedMs==null);
            helper.Tool=false; helper.Owned=true; helper.Child=true;
            split.Sample(20,21,Set(helper));
            Assert(split.R.Milestones.ChildMs==21 && split.R.Milestones.OwnedMs==21);
            split.Sample(40,41,Set(yes));
            Assert(split.R.Milestones.FirstCandidateHiddenMs==null && split.R.FirstObservedMs==41);
            Assert(yes.Eligible);
            var no=yes; no.Child=true; Assert(!no.Eligible);
            no=yes; no.Tool=true; Assert(!no.Eligible);
            no=yes; no.Visible=false; Assert(!no.Eligible);
            no=yes; no.Iconic=true; Assert(!no.Eligible);
            no=yes; no.Owned=true; Assert(!no.Eligible);
            no=yes; no.Monitor=false; Assert(!no.Eligible);
            no=yes; no.Cloaked=true; Assert(!no.Eligible);
            no=yes; no.X2=no.X1; Assert(!no.Eligible);
            no=yes; no.Y2=no.Y1; Assert(!no.Eligible);

            var ids=new HashSet<uint>{1,2};
            Func<WindowObserver.Visit,bool> enumerate=v=>v((IntPtr)1,IntPtr.Zero) &&
                v((IntPtr)2,IntPtr.Zero) && v((IntPtr)3,IntPtr.Zero);
            int inspected=0;
            Func<IntPtr,uint,WindowInfo> inspect=(h,p)=>{ inspected++; return Good(h.ToInt64(),p); };
            Func<IntPtr,uint> owner=h=>(uint)h.ToInt64();
            Func<uint,long> check=p=>p==1 ? 10 : p==2 ? 20 : throw new Exception("foreign inspection");
            var list=WindowObserver.Scan(1,10,ids,check,enumerate,owner,inspect);
            Assert(inspected==2 && list.Count==2);
            Reject(()=>WindowObserver.Scan(1,11,ids,check,enumerate,owner,inspect));
            Reject(()=>WindowObserver.Scan(1,10,new HashSet<uint>{2},check,enumerate,owner,inspect));
            Reject(()=>WindowObserver.Scan(1,10,ids,check,v=>false,owner,inspect));
            Reject(()=>WindowObserver.Scan(1,10,ids,check,enumerate,owner,(h,p)=>throw new InvalidOperationException()));
            int reads=0;
            Reject(()=>WindowObserver.Scan(1,10,ids,check,enumerate,h=>++reads>3 ? 9 : owner(h),inspect));
            reads=0;
            Reject(()=>WindowObserver.Scan(1,10,ids,p=>p==2 && ++reads==2 ? 99 : check(p),enumerate,owner,inspect));
            reads=0;
            Reject(()=>WindowObserver.Scan(1,10,ids,p=>p==1 && ++reads==4 ? 99 : check(p),enumerate,owner,inspect));
            Reject(()=>WindowObserver.Scan(1,10,ids,p=>p==2 ? throw new InvalidOperationException() : check(p),enumerate,owner,inspect));

            var t=new WindowTrace(1);
            t.Sample(0,1,Set(no));
            t.Sample(20,21,null);
            t.Sample(40,41,Set(yes,Good(2)));
            t.Sample(60,61,list);
            Assert(t.R.FirstObservedMs==61 && t.R.FirstStartMs==60 && t.R.NegativeEndMs==1 &&
                t.R.EarlierUncertain && t.R.Unknown==1 && t.R.Ambiguous==1 && t.R.ChildEligible);
            for(int i=80;i<=2060;i+=20) t.Sample(i,i+1,Set(Good(4)));
            Assert(t.R.Replaced && t.R.Interrupted && t.R.ConfirmedMs==581 && t.R.PersistentStartMs==81 &&
                t.R.InitialContinuousAtFollowUp==false && t.R.FirstObservedMs==61 && t.R.Outcome=="observed");
            t=new WindowTrace(1);
            for(int i=0;i<=2000;i+=20) t.Sample(i,i+1,Set(yes));
            Assert(t.R.FirstScanPositive && t.R.InitialContinuousAtFollowUp==true && t.R.ConfirmedMs==501 &&
                !t.R.Comparable && t.R.InputReadiness=="unmeasured" && t.R.FirstPaint=="unmeasured");
            t=new WindowTrace(1);
            t.Sample(0,1,Set(yes));
            t.Sample(20,21,Set());
            for(int i=40;i<=540;i+=20) t.Sample(i,i+1,Set(yes));
            Assert(t.R.Interrupted && !t.R.Replaced && t.R.PersistentStartMs==41);
            t=new WindowTrace(1);
            t.Sample(0,1,Set(yes));
            for(int i=100;i<=600;i+=20) t.Sample(i,i+1,Set(yes));
            Assert(t.R.MaxGapMs==100 && t.R.Interrupted && t.R.PersistentStartMs==101);
            t=new WindowTrace(1);
            t.Sample(29999,30001,Set(yes));
            Assert(t.R.Cutoff && t.R.FirstObservedMs==null && t.R.Outcome=="timeout");
            t=new WindowTrace(1);
            t.Sample(29999,30000,Set(Good(1,2)));
            Assert(t.R.Outcome=="child-only" && t.R.FirstObservedMs==null);
            t=new WindowTrace(1);
            t.Sample(29999,30000,null);
            Assert(t.R.Outcome=="indeterminate");
            t=new WindowTrace(1);
            t.Sample(29999,30000,Set(yes,Good(2)));
            Assert(t.R.Outcome=="ambiguous");
            t=new WindowTrace(1);
            t.Sample(29999,30000,Set(yes));
            Assert(t.R.Cutoff && t.R.InitialContinuousAtFollowUp==null);
            t=new WindowTrace(1);
            t.Sample(1,2,Set());
            foreach(double bad in new double[]{1,double.NaN,double.PositiveInfinity}) {
                try { t.Sample(bad,3,Set()); throw new Exception("invalid clock accepted"); }
                catch(ArgumentException) { passed++; }
            }
            return passed;
        }
    }
}
"@
Add-Type -TypeDefinition ($src+[Environment]::NewLine+$tests)
"Passed $([SavrionTrial.WindowTests]::Run()) simulated window checks"
