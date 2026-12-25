// Optional bridge. Requires adding partial to JobSource in an isolated build.
namespace SavrionTrial {
    public sealed partial class JobSource {
        CpuGroup ImageGroup(uint id, string rootPath) {
            var handle = handles[id]; // just read and verified by JobSource.Read
            var image = new System.Text.StringBuilder(32768);
            uint length = (uint)image.Capacity;
            if (!QueryFullProcessImageNameW(handle, 0, image, ref length) || length == 0)
                throw new InvalidOperationException();
            Check(handle.DangerousGetHandle());
            return CpuAttribution.ClassifyImage(rootPath, image.ToString());
        }

        public CpuDiagnostic DiagnoseCpu(string verifiedRootPath, int count, int delay) {
            var clock = Stopwatch.StartNew();
            return CpuAttribution.Run(this, id => ImageGroup(id, verifiedRootPath),
                count, delay, () => clock.Elapsed.TotalMilliseconds, ms => Thread.Sleep(ms));
        }
    }
}
namespace SavrionTrial {
    public static class CpuDiagnosticRun {
        // Borrow an existing launcher for the whole call. No PID or handle accepted.
        public static CpuDiagnostic Observe(Launch launch, string verifiedRootPath, int count, int delay) {
            if (launch?.Source == null || !System.IO.Path.IsPathFullyQualified(verifiedRootPath ?? ""))
                return new CpuDiagnostic { Observation = new Result {
                    RequestedIntervals=count, IntervalMs=delay, Failure="arguments", FailureIndex=0
                }};
            return launch.Source.DiagnoseCpu(verifiedRootPath,count,delay);
        }
    }
}
