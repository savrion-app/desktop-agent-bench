param([long]$Window,[int]$Owner)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
if($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
   $env:GITHUB_REPOSITORY -cne 'savrion-app/desktop-agent-bench' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or
   $env:GITHUB_REF -cne 'refs/heads/main' -or $env:SAV_REPLAY -cne '1' -or !$Window -or $Owner -le 0){exit 10}
try{
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    function Read-Panel {
        $root=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]$Window)
        if($root.Current.ProcessId -ne $Owner -or $root.Current.IsOffscreen){throw 'owner'}
        $nodes=$root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
        if(!$nodes.Count -or $nodes.Count -gt 4000){throw 'tree'}
        $flags=@(0,0,0,0,0,0,0,0,0,0,0,0)
        foreach($node in $nodes){
            $c=$node.Current
            if($c.IsPassword){throw 'private'}
            if($c.IsOffscreen -or $c.BoundingRectangle.IsEmpty -or $c.BoundingRectangle.Width -le 0 -or $c.BoundingRectangle.Height -le 0){continue}
            $k=$c.ControlType.ProgrammaticName.Split('.')[-1]
            if($k -in 'Menu','Window','Dialog'){throw 'overlay'}
            if($k -notin 'Edit','Text','Button','Group'){continue}
            $name=$c.Name
            if($k -eq 'Edit' -and $name -ceq 'New chat' -and $c.IsEnabled -and $c.IsKeyboardFocusable){$flags[0]++}
            if($name -ceq 'What do you want to work on?'){$flags[1]++}
            if($name -ceq 'Test agent'){$flags[2]++}
            if($name -cmatch '(?i)\bno folder\b'){$flags[3]++}
            if($k -ne 'Button'){continue}
            if($name -cmatch '^Model: '){$flags[4]++}
            if($name -cmatch '^Model: Recording\. Setting: (Ask me|Full access|Automatic|Plan first)$'){$flags[5]++}
            if($name -cmatch '^Send( |$)'){$flags[6]++}
            if($name -cmatch '^Model: .+\. Setting: Ask me$'){$flags[7]++}
            if($name -ceq 'Model: Recording. Setting: Full access'){$flags[8]++}
            if($name -ceq 'Model: Recording. Setting: Automatic'){$flags[9]++}
            if($name -ceq 'Model: Recording. Setting: Plan first'){$flags[10]++}
            if($name -cmatch '^New (task|chat)( |$)'){$flags[11]++}
        }
        ($flags|ForEach-Object {[int]($_ -eq 1)}) -join ''
    }
    $a=Read-Panel
    Start-Sleep -Milliseconds 650
    if($a -cne (Read-Panel)){exit 11}
    Write-Output $a
}catch{exit 12}
