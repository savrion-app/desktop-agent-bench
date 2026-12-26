// Test harness only. Never include these reference reads in a product observation.
namespace SavrionTrial {
    public static class JointControl {
        const long Touch=2L*16*1024*1024;
        const long Slack=4L*1024*1024;
        const long TickTolerance=2*156250L;
        static void Check(bool good) {
            if(!good) throw new InvalidOperationException("Joint control rejected.");
        }

        // Sum process kernel + user times and the original resident read.
        // Hold the original job, identities and lifetime count across both references.
        static (long cpu,long bytes) Reference(JobSource source,Roster expected) {
            long cpu=0,bytes=0,commit=0;
            foreach(uint id in expected.Ids) {
                var m=source.Read(id);
                cpu=checked(cpu+m.Cpu);
                commit=checked(commit+m.Bytes);
                bytes=checked(bytes+source.PrivateResident(id,m.Born));
            }
            var end=source.Members();
            source.CheckClosingCounts(end);
            Check(end.Ever==expected.Ever && end.Ids.Length==expected.Ids.Length &&
                new HashSet<uint>(end.Ids).SetEquals(expected.Ids));
            Check(commit-bytes>=Touch);
            return (cpu,bytes);
        }

        static bool Signals(long captured,long reference,long before,long after,long min,long max) {
            // Both workers perform 300 ms of CPU work after the baseline.
            return reference>=5500000 && captured>=5500000 &&
                Math.Abs(captured-reference)<=TickTolerance &&
                before>=Touch && after>=Touch && min>=Touch && max>=min &&
                Math.Abs(before-after)<=Slack &&
                min>=Math.Min(before,after)-Slack && max<=Math.Max(before,after)+Slack;
        }
        public static void CheckSyntheticSignals() {
            const long cpu=6250000, memory=Touch+12000000;
            Check(Signals(cpu,cpu,memory,memory,memory,memory));
            Check(!Signals(0,0,memory,memory,memory,memory));
            Check(!Signals(cpu,cpu+TickTolerance+1,memory,memory,memory,memory));
            Check(!Signals(cpu,cpu,memory,memory,Touch-1,memory));
            Check(!Signals(cpu,cpu,memory,memory,memory,memory+Slack+1));
            Check(!Signals(cpu,cpu,memory,memory+Slack+1,memory,memory));
        }

        // No root window is expected for a CREATE_NO_WINDOW console fixture.
        public static void Verify(Launch launch,string runtime,int expected) {
            var source=launch.Source;
            var baseline=source.Members();
            Check(baseline.Ids.Length==expected);
            var prior=Reference(source,baseline);
            bool signaled=false;
            var watch=Stopwatch.StartNew();
            var result=JointObserver.Run(source,source.ReadJoint,source.CloseJoint,
                ()=>Environment.ProcessorCount,8,500,()=>watch.Elapsed.TotalMilliseconds,ms=>{
                    if(!signaled) {
                        System.IO.File.WriteAllText(runtime+".go","go");
                        signaled=true;
                    }
                    Thread.Sleep(ms);
                });
            Check(result.Complete && result.BaselineProcesses==expected && result.Samples.Count==8);
            Check(System.IO.File.Exists(runtime+".done0") && System.IO.File.Exists(runtime+".done1"));
            var after=Reference(source,baseline);
            long cpu=0, min=long.MaxValue, max=0;
            foreach(var item in result.Samples) {
                Check(item.NewProcesses==0 && item.ActiveProcesses==expected);
                min=Math.Min(min,item.PrivateWorkingSetBytes);
                max=Math.Max(max,item.PrivateWorkingSetBytes);
                cpu=checked(cpu+long.Parse(item.CpuTicks100ns,System.Globalization.CultureInfo.InvariantCulture));
            }
            Check(Signals(cpu,after.cpu-prior.cpu,prior.bytes,after.bytes,min,max));
        }
    }
}
