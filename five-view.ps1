param([long]$Window,[int]$Owner)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
if($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
   $env:GITHUB_REPOSITORY -cne 'savrion-app/desktop-agent-bench' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or
   $env:GITHUB_REF -cne 'refs/heads/main' -or $env:SAV_REPLAY -cne '1' -or $env:SAV_ECHO -cne '1' -or
   $env:SAV_FIVE -cne '1' -or !$Window -or $Owner -le 0){exit 10}
$stage=40
try{
    Add-Type -AssemblyName WindowsBase,UIAutomationClient,UIAutomationTypes
    . "$PSScriptRoot/draft-focus.ps1"
    . "$PSScriptRoot/five-fixture.ps1"
    function Read-LaneView([int]$lane,[bool]$select){
        if(![DraftWindow]::Active([IntPtr]$Window,$Owner)){throw 'window'}
        $root=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]$Window)
        if($root.Current.ProcessId -ne $Owner -or $root.Current.IsOffscreen -or !$root.Current.IsEnabled){throw 'owner'}
        $nodes=$root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
        if(!$nodes.Count -or $nodes.Count -gt 4000){throw 'tree'}
        $buttons=@{}
        $length=0
        $expected=(Get-LaneMarker $lane).Substring(5)
        foreach($node in $nodes){
            $c=$node.Current
            if($c.IsPassword){throw 'private'}
            if($c.IsOffscreen -or $c.BoundingRectangle.IsEmpty){continue}
            $kind=$c.ControlType.ProgrammaticName.Split('.')[-1]
            if($kind -in 'Menu','Window','Dialog','AlertDialog'){throw 'overlay'}
            if($select -and $kind -eq 'Button' -and $c.Name -cmatch '^say: Synthetic lane ([1-5]) (blue ){6}blue\u2026( .*)?$'){
                $id=[int]$Matches[1]
                if($buttons.ContainsKey($id) -or !$c.IsEnabled){throw 'duplicate'}
                $buttons[$id]=$node
            }
            if(!$select -and $kind -eq 'Text' -and $c.Name -cmatch "^Synthetic lane $lane (blue )*blue *\z"){
                $part=$c.Name.TrimEnd()
                if($length -or !$expected.StartsWith($part,[StringComparison]::Ordinal)){throw 'prefix'}
                $length=$part.Length
            }
        }
        if(!$select){return $length}
        if($buttons.Count -ne 5){exit (50+$buttons.Count)}
        return $buttons[$lane]
    }
    foreach($lane in 1..5){
        $stage=41
        $key=(Read-LaneView $lane $true).GetRuntimeId() -join ','
        Start-Sleep -Milliseconds 100
        $button=Read-LaneView $lane $true
        if(!$key -or ($button.GetRuntimeId() -join ',') -cne $key -or ![DraftWindow]::Active([IntPtr]$Window,$Owner)){throw 'changed'}
        $stage=42
        $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
        $stage=43
        for($pass=0;$pass -lt 6;$pass++){
            Start-Sleep -Milliseconds 300
            $len=Read-LaneView $lane $false
            if($len){break}
        }
        if(!$len){exit (60+$lane)}
        Write-Output $len
    }
}catch{exit $stage}
