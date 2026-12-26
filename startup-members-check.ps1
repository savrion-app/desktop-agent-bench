$ErrorActionPreference='Stop'
$files='windows-fast.cs','job-launch.cs','visible-window.cs','diagnostic-cpu.cs','diagnostic-bridge.cs','startup-members.cs'
$src=($files|ForEach-Object {Get-Content -LiteralPath (Join-Path $PSScriptRoot $_) -Raw}) -join [Environment]::NewLine
Add-Type -TypeDefinition ($src + [Environment]::NewLine + @'
namespace SavrionTrial {
    public sealed class BirthFixture : ISource {
        public uint Root=>1;
        public long RootBirth=>10000;
        int n, fault;
        public BirthFixture(int scenario){fault=scenario;}
        public Roster Members(){
            bool changed=n++!=0;
            return new Roster(changed && fault==1?6u:5u,new uint[]{1,2,3,
                changed && fault==2?5u:fault==3?3u:4u});
        }
        public Member Read(uint id)=>new Member(id==1?(fault==4?20000:10000):
            fault==5?5000:10000+(5-id)*10000,0,0);
        public void Dispose(){}
        public static object Test(){
            for(int i=1;i<=5;i++){
                try {JobSource.BirthSummary(new BirthFixture(i),id=>CpuGroup.Other);}
                catch(InvalidOperationException){continue;}
                throw new Exception("Invalid membership accepted");
            }
            return JobSource.BirthSummary(new BirthFixture(0),id=>id==3?CpuGroup.Engine:CpuGroup.WebView);
        }
    }
}
'@)
$r=[SavrionTrial.BirthFixture]::Test()|ConvertTo-Json -Depth 6 -Compress
if($r -cne '{"active":4,"exited":1,"survivorBirthOffsetsMs":{"Engine":[2.0],"WebView":[1.0,3.0]}}'){throw 'Synthetic offsets failed'}
'PASS startup membership and clock checks'
