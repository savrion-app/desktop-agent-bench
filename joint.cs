// Append to windows-fast.cs, job-launch.cs and resident.cs in a separate build.
namespace SavrionTrial {
    public sealed partial class JobSource {
        // This replaces the ordinary 80-byte read for this mode only.
        internal (Member member,long resident) ReadJoint(uint id) {
            if (disposed) throw new InvalidOperationException();
            if (!handles.TryGetValue(id,out var handle)) {
                handle=OpenProcess(0x00100410,false,id);
                if (handle.IsInvalid) {handle.Dispose();throw new InvalidOperationException();}
                handles.Add(id,handle);
            }
            Check(handle.DangerousGetHandle());
            Array.Fill(ex2,(byte)255);
            BitConverter.GetBytes(96u).CopyTo(ex2,0);
            var h=handle.DangerousGetHandle();
            if (GetProcessId(h)!=id || !GetProcessTimes(h,out long born,out _,out long kernel,out long user)
                || !K32GetProcessMemoryInfo(h,ex2,96)) throw new InvalidOperationException();
            Check(h);
            return (new Member(born,checked(kernel+user),BitConverter.ToInt64(ex2,72)), Decode(ex2));
        }
        internal long CloseJoint(Roster roster) {
            CheckClosingCounts(roster);
            return checked(BitConverter.ToInt64(accounting,0)+BitConverter.ToInt64(accounting,8));
        }
    }

    public sealed class JointSample {
        public double ElapsedMs, ScanMs;
        public string CpuTicks100ns;
        public long PrivateWorkingSetBytes;
        public int ActiveProcesses;
        public uint NewProcesses;
    }
    public sealed class JointTrial {
        public string Accounting => "job-joint-ws-cpu-v1";
        public bool Comparable => false;
        public bool ScreenVerified => false;
        public bool Complete => Failure==null && Samples!=null;
        public string Failure;
        public int? FailureIndex;
        public int RequestedIntervals,IntervalMs;
        public int? LogicalProcessors, BaselineProcesses;
        public double? BaselineScanMs;
        public List<JointSample> Samples;
    }

    public sealed class JointObserver : ISource {
        readonly ISource source;
        readonly Func<uint,(Member member,long resident)> read;
        readonly Func<Roster,long> close;
        readonly Func<int> capacity;
        readonly List<(long ticks,long ws)> points = new();
        int cores;
        long lastCheck,opening,bytes;
        bool scanning;
        string failure;

        JointObserver(ISource source,Func<uint,(Member,long)> read,Func<Roster,long> close,Func<int> capacity) {
            this.source=source;this.read=read;this.close=close;this.capacity=capacity;
        }
        public uint Root=>source.Root;
        public long RootBirth=>source.RootBirth;
        public void Dispose() {} // the caller retains ownership
        void Require(bool ok,string category) {
            if(!ok) {failure=category;throw new InvalidOperationException();}
        }

        public Roster Members() {
            int n=capacity();
            if(!scanning && points.Count==0) cores=n;
            Require(n>0 && n==cores,"capacity");
            var roster=source.Members();
            if(!scanning) {
                Require(roster.JobTicks>=lastCheck,"counters");
                opening=roster.JobTicks;
                bytes=0;
            } else {
                lastCheck=close(roster);
                Require(lastCheck>=roster.JobTicks,"counters");
                Require(bytes>0 && bytes<=9007199254740991L,"resident");
                points.Add((opening,bytes));
            }
            scanning=!scanning;
            return roster;
        }
        public Member Read(uint id) {
            var point=read(id);
            Require(point.resident>=0 && point.resident<=9007199254740991L-bytes,"resident");
            bytes+=point.resident;
            return point.member;
        }

        internal static JointTrial Run(ISource source,Func<uint,(Member,long)> read,Func<Roster,long> close,
                Func<int> capacity,int count,int delay,Func<double> now,Action<int> sleep) {
            var tap=new JointObserver(source,read,close,capacity);
            var r=Observer.RunJob(tap,count,delay,now,sleep);
            var trial=new JointTrial {RequestedIntervals=count,IntervalMs=delay};
            if(!r.Eligible || tap.points.Count!=count+1) {
                trial.Failure=tap.failure??r.Failure??"incomplete";
                trial.FailureIndex=r.FailureIndex;
                return trial;
            }
            var samples=new List<JointSample>(count);
            for(int i=0;i<count;i++) {
                var s=r.Samples[i];
                var end=tap.points[i+1];
                long ticks=end.ticks-tap.points[i].ticks;
                // CPU endpoints occur during scans. Include the entire final scan
                // in the upper envelope, but do not use that width as elapsed time.
                if (ticks/10000.0!=s.CpuMs || ticks/10000.0>(s.ElapsedMs+s.ScanMs)*tap.cores+1e-7) {
                    trial.Failure="capacity";trial.FailureIndex=i+1;return trial;
                }
                samples.Add(new JointSample {
                    ElapsedMs=s.ElapsedMs, ScanMs=s.ScanMs, ActiveProcesses=s.ActiveProcesses,
                    NewProcesses=s.NewProcesses, PrivateWorkingSetBytes=end.ws,
                    CpuTicks100ns=ticks.ToString(System.Globalization.CultureInfo.InvariantCulture)
                });
            }
            trial.LogicalProcessors=tap.cores;trial.BaselineProcesses=r.Processes;
            trial.BaselineScanMs=r.BaselineScanMs;trial.Samples=samples;
            return trial;
        }

        // Opt-in only. Does not launch applications. Call at the designated measurement boundary.
        public static JointTrial Observe(Launch launch,int count,int delay) {
            JointTrial Fail(string reason)=>new JointTrial {RequestedIntervals=count,IntervalMs=delay,Failure=reason};
            string category="control";
            try {
                JobSource.RequireEx2();
                category="window";
                launch.Root.Refresh();
                var window=launch.Root.MainWindowHandle;
                if(launch.Root.HasExited || window==IntPtr.Zero) return Fail(category);
                category="read";
                var source=launch.Source;
                var clock=Stopwatch.StartNew();
                var result=Run(source,source.ReadJoint,source.CloseJoint,()=>Environment.ProcessorCount,
                    count,delay,()=>clock.Elapsed.TotalMilliseconds,ms=>Thread.Sleep(ms));
                if(!result.Complete) return result;
                category="window";
                launch.Root.Refresh();
                if(launch.Root.HasExited || launch.Root.MainWindowHandle!=window) return Fail(category);
                return result;
            } catch(Exception) { return Fail(category); }
        }
    }
}
