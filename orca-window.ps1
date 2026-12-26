param([long]$Window,[int]$Owner)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
try{
    if($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
       $env:GITHUB_REPOSITORY -cne 'savrion-app/desktop-agent-bench' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or
       $env:GITHUB_REF -cne 'refs/heads/main' -or $env:ORCA_WIZARD -cne '1' -or !$Window -or $Owner -le 0){exit 20}
    Add-Type -AssemblyName WindowsBase,UIAutomationClient,UIAutomationTypes
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class OrcaOwner {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern IntPtr GetLastActivePopup(IntPtr hwnd);
}
'@
    $tree=[Windows.Automation.TreeWalker]::RawViewWalker
    function Identity($element){
        $id=$element.GetRuntimeId() -join ','
        if(!$id -or $element.Current.ProcessId -ne $Owner){throw 'identity'}
        return $id
    }
    function Check-Owner {
        $process.Refresh()
        if([OrcaOwner]::GetForegroundWindow().ToInt64() -ne $Window -or
           [OrcaOwner]::GetLastActivePopup([IntPtr]$Window).ToInt64() -ne $Window -or
           $process.HasExited -or $process.MainWindowHandle.ToInt64() -ne $Window){throw 'owner'}
    }
    function Read-Wizard{
        Check-Owner
        $root=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]$Window)
        if((Identity $root) -cne $initial -or !$root.Current.IsEnabled -or $root.Current.IsOffscreen){throw 'root'}
        $nodes=$root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
        if(!$nodes.Count){return $null}
        if($nodes.Count -gt 4000){exit 21}
        $ids=@{}
        $controls=@{}
        $edits=@()
        foreach($n in $nodes){
            $c=$n.Current
            $kind=$c.ControlType.ProgrammaticName.Split('.')[-1]
            if($c.ProcessId -ne $Owner){exit 22}
            if($c.IsPassword){exit 37}
            $rect=$c.BoundingRectangle
            $visible=!$c.IsOffscreen -and !$rect.IsEmpty -and $rect.Width -gt 0 -and $rect.Height -gt 0
            $key=''
            if($kind -eq 'Button' -and ([string]$c.Name).Trim() -ieq 'Set up later'){
                if(!$visible -or !$c.IsEnabled -or !$c.IsKeyboardFocusable -or $c.Name -cne 'Set up later'){exit 23}
                $key='later'
            }
            if(!$visible){continue}
            if($kind -eq 'Document'){$key='document'}
            if($kind -eq 'Edit'){$edits+=$n}
            if($kind -in 'Group','Window','Dialog' -and $c.Name -ceq 'Orca onboarding'){$key='wizard'}
            elseif($kind -in 'Window','Dialog','Menu','AlertDialog'){
                exit (38+[array]::IndexOf(@('Window','Dialog','Menu','AlertDialog'),$kind))
            }
            if($kind -eq 'Group' -and $c.Name -ceq 'Chat or Terminal'){$key='choice'}
            if($kind -eq 'Text' -and $c.Name -ieq 'Welcome to Orca'){$key='welcome'}
            # The Windows footer can include its visible shortcut in the accessible name.
            if($kind -eq 'Button' -and $c.Name -cin 'Continue','Continue Ctrl','ContinueCtrl'){$key='continue'}
            if($key){
                if($ids.ContainsKey($key)){exit 24}
                $ids[$key]=Identity $n
                $controls[$key]=$n
            }
        }
        foreach($key in 'document','wizard','choice','later','continue'){
            if(!$ids.ContainsKey($key)){exit (25+[array]::IndexOf(@('document','wizard','choice','later','continue'),$key))}
        }
        foreach($key in 'choice','later','continue'){
            $cursor=$controls[$key]
            $chain=@()
            for($d=0;$d -lt 48;$d++){
                $cursor=$tree.GetParent($cursor)
                $chain+=Identity $cursor
                if($chain[-1] -ceq $initial){break}
            }
            if($chain[-1] -cne $initial -or $ids.wizard -cnotin $chain -or $ids.document -cnotin $chain){exit 30}
            $ids["chain$key"]=$chain -join '/'
        }
        foreach($edit in $edits){
            $cursor=$edit
            for($d=0;$d -lt 48;$d++){
                $cursor=$tree.GetParent($cursor)
                $id=Identity $cursor
                if($id -ceq $ids.wizard){exit 31}
                if($id -ceq $initial){break}
            }
            if($id -cne $initial){exit 32}
        }
        $button=$controls.later
        $pattern=$button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
        $bounds=$button.Current.BoundingRectangle
        $point=[Windows.Point]::new($bounds.X+$bounds.Width/2,$bounds.Y+$bounds.Height/2)
        $hit=[Windows.Automation.AutomationElement]::FromPoint($point)
        $matched=$false
        for($d=0;$d -lt 12;$d++){
            $id=Identity $hit
            if($id -ceq $ids.later){$matched=$true;break}
            if($id -ceq $initial){break}
            $hit=$tree.GetParent($hit)
        }
        Check-Owner
        if(!$matched -or !$pattern -or (Identity $button) -cne $ids.later -or $button.Current.Name -cne 'Set up later'){exit 33}
        return (($ids.GetEnumerator()|Sort-Object Key|ForEach-Object {$_.Key+'='+$_.Value}) -join '|')
    }
    $process=[Diagnostics.Process]::GetProcessById($Owner)
    $startRoot=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]$Window)
    $initial=Identity $startRoot
    $null=$startRoot.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
    for($attempt=0;$attempt -lt 6;$attempt++){
        Start-Sleep -Seconds 3
        $a=Read-Wizard
        if($a){break}
    }
    if(!$a){exit 34}
    Start-Sleep -Milliseconds 650
    $b=Read-Wizard
    if($a -cne $b){exit 35}
    exit 0
}catch{exit 36}
