// Append after windows-fast.cs in a fresh x64 PowerShell 7 process on a disposable
// Windows runner. The caller supplies a trusted, already verified local executable.
namespace SavrionTrial {
    using System.IO;
    using System.Text;
    using System.ComponentModel;

    public sealed class Launch : IDisposable {
        public Process Root { get; private set; }
        public JobSource Source { get; private set; }
        public Stopwatch Clock { get; private set; } = new Stopwatch();
        SafeFileHandle job;

        [StructLayout(LayoutKind.Sequential)]
        struct Startup {
            public uint Size;
            public IntPtr Reserved, Desktop, Title;
            public uint X, Y, Width, Height, Cols, Lines, Fill, Flags;
            public ushort Show, ReservedSize;
            public IntPtr ReservedData, Input, Output, Error, Attributes;
        }
        [StructLayout(LayoutKind.Sequential)]
        struct Created {
            public IntPtr Process, Thread;
            public uint ProcessId, ThreadId;
        }
        [StructLayout(LayoutKind.Sequential)]
        struct Security {
            public uint Size;
            public IntPtr Descriptor;
            public int Inherit;
        }
        [DllImport("kernel32.dll", SetLastError=true)] static extern SafeFileHandle CreateJobObjectW(IntPtr attributes, IntPtr name);
        [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetInformationJobObject(SafeFileHandle h, int kind, byte[] info, uint length);
        [DllImport("kernel32.dll", SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr bytes);
        [DllImport("kernel32.dll", SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr key, IntPtr data, IntPtr bytes, IntPtr previous, IntPtr returned);
        [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
        [DllImport("kernel32.dll", SetLastError=true, ExactSpelling=true, CharSet=CharSet.Unicode)]
        static extern SafeFileHandle CreateFileW(string path, uint access, uint share, ref Security sa, uint open, uint flags, IntPtr template);
        [DllImport("kernel32.dll", SetLastError=true, ExactSpelling=true, CharSet=CharSet.Unicode)]
        static extern bool CreateProcessW(string exe, StringBuilder cmd, IntPtr ps, IntPtr ts, bool inherit, uint flags,
            IntPtr env, string cwd, ref Startup startup, out Created child);
        [DllImport("kernel32.dll", SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
        [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
        static void Require(bool ok) {
            if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error(), "Isolated Windows launch failed.");
        }

        static string EnvironmentBlock(bool webViewDiscovery,string replayData) {
            var vars = new SortedDictionary<string,string>(StringComparer.OrdinalIgnoreCase);
            foreach (var key in new[] { "SystemRoot", "windir", "SystemDrive", "TEMP", "TMP", "USERPROFILE",
                "LOCALAPPDATA", "APPDATA", "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432",
                "CommonProgramFiles", "CommonProgramFiles(x86)", "CommonProgramW6432", "PUBLIC",
                "OS", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "HOMEDRIVE", "HOMEPATH" }) {
                var value = Environment.GetEnvironmentVariable(key);
                if (!String.IsNullOrEmpty(value)) vars.Add(key,value);
            }
            vars["PATH"] = Environment.SystemDirectory + ";" + Environment.GetFolderPath(Environment.SpecialFolder.Windows);
            vars["ComSpec"] = Path.Combine(Environment.SystemDirectory,"cmd.exe");
            vars["DO_NOT_TRACK"] = "1";
            vars["ORCA_TELEMETRY_DISABLED"] = "1";
            if(webViewDiscovery) vars["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"]="--force-renderer-accessibility";
            if(replayData!=null) {
                vars["SAVRION_DATA"]=replayData;
                if(Environment.GetEnvironmentVariable("SAV_FIVE")=="1") vars["SAVRION_FAKE_SPEED"]="0.04";
                vars["SAVRION_FAKE_STARTS"]=Path.Combine(replayData,"replay-starts");
            }
            var block = new StringBuilder();
            foreach (var pair in vars) block.Append(pair.Key).Append('=').Append(pair.Value).Append('\0');
            return block.ToString(); // StringToHGlobalUni adds the second NUL.
        }
        public Launch(string absoluteExe) : this(absoluteExe,false,false) {}
        public Launch(string absoluteExe,bool webViewDiscovery,bool electronDiscovery)
            : this(absoluteExe,webViewDiscovery,electronDiscovery,false) {}
        public static Launch Replay(string absoluteExe,string data) {
            if(Environment.GetEnvironmentVariable("SAV_REPLAY")!="1" ||
               Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted" ||
               !String.Equals(Path.GetFileName(absoluteExe),"savrion.exe",StringComparison.OrdinalIgnoreCase) ||
               !Path.IsPathFullyQualified(data) || !Directory.Exists(data) || Directory.GetFileSystemEntries(data).Length!=0)
                throw new InvalidOperationException();
            return new Launch(absoluteExe,false,false,false,data);
        }
        public static Launch Activation(string absoluteExe) =>
            new Launch(absoluteExe,false,false,true);
        private Launch(string absoluteExe,bool webViewDiscovery,bool electronDiscovery,bool pinBeforeResume,string replayData=null) {
            if(webViewDiscovery && electronDiscovery) throw new ArgumentException();
            if (!OperatingSystem.IsWindows() || IntPtr.Size != 8 || String.IsNullOrWhiteSpace(absoluteExe) ||
                !Path.IsPathFullyQualified(absoluteExe) || absoluteExe.Length < 4 || absoluteExe[1] != ':' ||
                absoluteExe.IndexOfAny(new[]{'"','\0'}) >= 0 ||
                !String.Equals(Path.GetExtension(absoluteExe),".exe",StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Expected a local absolute Windows executable.");
            var exe = Path.GetFullPath(absoluteExe);
            var command = new StringBuilder("\"" + exe + "\"");
            if(replayData!=null) command.Append(" --fake");
            if(electronDiscovery) command.Append(" --force-renderer-accessibility");
            var cwd = Path.GetDirectoryName(exe);
            var zero = IntPtr.Zero;
            IntPtr list = zero, bytes = zero, values = zero, env = zero;
            bool initialized = false;
            Created child = default;
            try {
                job = CreateJobObjectW(zero,zero);
                Require(!job.IsInvalid);
                // JOBOBJECT_EXTENDED_LIMIT_INFORMATION, x64. No breakaway permission.
                var limits = new byte[144];
                BitConverter.GetBytes(0x2000u).CopyTo(limits,16); // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
                Require(SetInformationJobObject(job,9,limits,(uint)limits.Length));
                var security = new Security { Size=(uint)Marshal.SizeOf<Security>(), Inherit=1 };
                using var sink = CreateFileW("NUL",0xc0000000,3,ref security,3,0,zero);
                Require(!sink.IsInvalid);
                InitializeProcThreadAttributeList(zero,2,0,ref bytes);
                Require(bytes.ToInt64()>0);
                list = Marshal.AllocHGlobal(bytes);
                Require(InitializeProcThreadAttributeList(list,2,0,ref bytes));
                initialized = true;
                values = Marshal.AllocHGlobal(2*IntPtr.Size);
                Marshal.WriteIntPtr(values,job.DangerousGetHandle());
                Marshal.WriteIntPtr(values,IntPtr.Size,sink.DangerousGetHandle());
                // JOB_LIST binds the process before any user code runs. Only NUL is inherited.
                Require(UpdateProcThreadAttribute(list,0,(IntPtr)0x2000d,values,(IntPtr)IntPtr.Size,zero,zero));
                Require(UpdateProcThreadAttribute(list,0,(IntPtr)0x20002,values+IntPtr.Size,(IntPtr)IntPtr.Size,zero,zero));
                var startup = new Startup { Size=(uint)Marshal.SizeOf<Startup>(), Attributes=list, Flags=0x100,
                    Input=sink.DangerousGetHandle(), Output=sink.DangerousGetHandle(), Error=sink.DangerousGetHandle() };
                env = Marshal.StringToHGlobalUni(EnvironmentBlock(webViewDiscovery,replayData));
                // No console. GUI visibility remains under the application’s control.
                Clock.Start();
                Require(CreateProcessW(exe,command,zero,zero,true,0x08000000|0x80000|0x400|4,env,cwd,ref startup,out child));
                Root = Process.GetProcessById(checked((int)child.ProcessId));
                Source = new JobSource(job.DangerousGetHandle(),child.Process);
                // A second invocation can finish before the first poll. Keep its process
                // object open while suspended, so ExitCode still refers to this instance.
                if(pinBeforeResume) Require(!Root.SafeHandle.IsInvalid);
                Require(ResumeThread(child.Thread)==1);
            } catch {
                Dispose();
                throw;
            } finally {
                if (child.Thread!=zero) CloseHandle(child.Thread);
                if (child.Process!=zero) CloseHandle(child.Process);
                if (initialized) DeleteProcThreadAttributeList(list);
                Marshal.FreeHGlobal(list);
                Marshal.FreeHGlobal(values);
                Marshal.FreeHGlobal(env);
            }
        }
        public void Dispose() {
            Clock.Stop();
            try { job?.Dispose(); } // Last private job handle owns only this trial tree.
            finally { Source?.Dispose(); Root?.Dispose(); }
        }
    }
}
