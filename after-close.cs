// Count only members of the original private job. Its root can already have exited.
namespace SavrionTrial {
    public sealed class AfterClose {
        public int TargetSeconds, ActiveProcesses;
        public double ElapsedMs, ScanMs;
        public bool RootRunning;
        public long PrivateResidentBytes;
        internal uint LifetimeCount;

        internal static AfterClose Sample(ISource source, Func<uint,long,long> read,
            Action<Roster> verify, Func<bool> running, Func<double> clock,int seconds) {
            double begin=clock();
            bool live=running();
            var before=source.Members();
            var ids=new HashSet<uint>(before.Ids);
            if(ids.Count!=before.Ids.Length || ids.Contains(0) || before.Ever==0 || before.Ever<ids.Count ||
               ids.Contains(source.Root)!=live) throw new InvalidOperationException();
            long sum=0;
            foreach(uint id in before.Ids) {
                var member=source.Read(id);
                if(member.Born<=0 || (id==source.Root && member.Born!=source.RootBirth)) throw new InvalidOperationException();
                long value=read(id,member.Born);
                if(value<0) throw new InvalidOperationException();
                sum=checked(sum+value);
            }
            var after=source.Members();
            verify(after);
            if(before.Ever!=after.Ever || after.Ids.Length!=ids.Count || !ids.SetEquals(after.Ids) ||
                running()!=live || sum>9007199254740991L || (sum==0 && ids.Count>0)) throw new InvalidOperationException();
            double end=clock();
            if(!double.IsFinite(begin) || !double.IsFinite(end) || begin<seconds*1000 || end<begin ||
               end>seconds*1000+1000) throw new InvalidOperationException();
            return new AfterClose {TargetSeconds=seconds,ElapsedMs=begin,ScanMs=end-begin,LifetimeCount=after.Ever,
                RootRunning=live,ActiveProcesses=ids.Count,PrivateResidentBytes=sum};
        }

        internal static bool Empty(AfterClose reading,int? exitCode,Func<Roster> members,
            Func<long> clock,Action pause) {
            if(reading.TargetSeconds!=60 || reading.RootRunning || reading.ActiveProcesses!=0 ||
               reading.PrivateResidentBytes!=0 || reading.LifetimeCount==0 || exitCode!=0) return false;
            long start=clock();
            for(;;) {
                var now=members();
                if(now.Ever!=reading.LifetimeCount || now.Ids.Length!=0) return false;
                long elapsed=clock()-start;
                if(elapsed<0 || elapsed>1000) return false;
                if(elapsed>=250) return true;
                pause();
            }
        }

        public static bool ConfirmExit(Launch app,AfterClose reading) {
            WindowObserver.RequireHosted();
            try {
                return Empty(reading,app.Root.HasExited?app.Root.ExitCode:(int?)null,
                    app.Source.Members,()=>app.Clock.ElapsedMilliseconds,()=>Thread.Sleep(50));
            } finally { GC.KeepAlive(app); }
        }

        public static AfterClose Capture(Launch app,CloseReport gate,int seconds) {
            WindowObserver.RequireHosted();
            if(Environment.GetEnvironmentVariable("WINDOW_RELAUNCH_DISPOSABLE")!="1" ||
                (seconds!=10 && seconds!=60) || (!gate.Drained && gate.Outcome!="incomplete") || gate.RequestMs==null ||
                !app.Clock.IsRunning) throw new InvalidOperationException();
            double Time()=>app.Clock.Elapsed.TotalMilliseconds-gate.RequestMs.Value;
            while(Time()<seconds*1000) Thread.Sleep(10);
            var job=app.Source;
            try {
                bool Running() {
                    if(!app.Root.HasExited) return true;
                    if(app.Root.ExitCode!=0) throw new InvalidOperationException();
                    return false;
                }
                var result=Sample(job,job.PrivateResident,job.CheckClosingCounts,Running,Time,seconds);
                if(gate.Drained && result.ActiveProcesses!=0) throw new InvalidOperationException();
                return result;
            } finally { GC.KeepAlive(app); }
        }
    }
}
