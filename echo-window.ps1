param([long]$Window,[int]$Owner,[ValidateRange(0,5)][int]$Lane=0)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
if($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
   $env:GITHUB_REPOSITORY -cne 'savrion-app/desktop-agent-bench' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or
   $env:GITHUB_REF -cne 'refs/heads/main' -or $env:SAV_REPLAY -cne '1' -or $env:SAV_ECHO -cne '1' -or
   !$Window -or $Owner -le 0){exit 10}
$stage=20
try{
    Add-Type -AssemblyName WindowsBase,UIAutomationClient,UIAutomationTypes
    . "$PSScriptRoot/draft-focus.ps1"
    $answer='Synthetic lane one is ready'
    $marker='say: Synthetic lane one is ready'
    if($Lane){
        if($env:SAV_FIVE -cne '1'){exit 10}
        . "$PSScriptRoot/five-fixture.ps1"
        $marker=Get-LaneMarker $Lane
    }
    function Get-Key($node){
        $key=$node.GetRuntimeId() -join ','
        if(!$key){throw 'key'}
        return $key
    }
    function Read-Echo([string]$expected,[bool]$result){
        if(![DraftWindow]::Active([IntPtr]$Window,$Owner)){throw 'window'}
        $root=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]$Window)
        if($root.Current.ProcessId -ne $Owner -or $root.Current.IsOffscreen -or !$root.Current.IsEnabled){throw 'owner'}
        $nodes=$root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
        if(!$nodes.Count -or $nodes.Count -gt 4000){throw 'tree'}
        $found=@{}
        $reply=$question=0
        foreach($node in $nodes){
            $c=$node.Current
            if($c.IsPassword){throw 'private'}
            if($c.IsOffscreen -or $c.BoundingRectangle.IsEmpty -or $c.BoundingRectangle.Width -le 0 -or $c.BoundingRectangle.Height -le 0){continue}
            $kind=$c.ControlType.ProgrammaticName.Split('.')[-1]
            if($kind -in 'Menu','Window','Dialog','AlertDialog'){throw 'overlay'}
            if($result){
                if($kind -eq 'Text' -and $c.Name -ceq $answer){$reply++}
                if($kind -eq 'Text' -and $c.Name -ceq $marker){$question++}
                continue
            }
            $tag=$null
            if($kind -eq 'Document'){$tag='doc'}
            if($kind -eq 'Edit'){
                if($c.Name -cne 'New chat' -or !$c.IsEnabled -or !$c.IsKeyboardFocusable){throw 'edit'}
                $tag='editor'
            }
            if($Lane -le 1 -and $kind -eq 'Text' -and $c.Name -ceq 'What do you want to work on?'){$tag='heading'}
            if($kind -eq 'Button'){
                if($c.Name -ceq 'Folder: No folder'){$tag='folder'}
                if($c.Name -clike 'Model: *'){
                    if($c.Name -cne 'Model: Recording. Setting: Full access'){throw 'model'}
                    $tag='recording'
                }
                if($c.Name -ceq 'Send'){$tag='send'}
            }
            if($tag){
                if($found.ContainsKey($tag)){throw 'duplicate'}
                $found[$tag]=$node
            }
        }
        if($result){return ($question -ge 1 -and $reply -eq 1)}
        $ids=@(Get-Key $root)
        $walker=[Windows.Automation.TreeWalker]::RawViewWalker
        $required=@('doc','editor','folder','recording','send')
        if($Lane -le 1){$required+='heading'}
        foreach($k in $required){
            if(!$found.ContainsKey($k)){throw 'missing'}
            $cursor=$found[$k]
            $ids+=Get-Key $cursor
            $inside=$k -eq 'doc'
            for($i=0;$i -lt 50;$i++){
                $cursor=$walker.GetParent($cursor)
                $key=Get-Key $cursor
                if($key -ceq $ids[1]){$inside=$true}
                if($key -ceq $ids[0]){break}
            }
            if(!$inside -or $key -cne $ids[0]){throw 'tree'}
        }
        $value=$found.editor.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern)
        if($value.Current.IsReadOnly){exit 32}
        if(!$value.Current.Value.Equals($expected)){exit 33}
        if(
           (Read-DraftFocus $found.editor $Window $Owner) -cne 'F'){throw 'value'}
        return @{identity=$ids -join '|';pattern=$value;button=$found.send}
    }
    if($Lane -gt 1){
        $stage=30
        function Read-NewTask {
            $r=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]$Window)
            if($r.Current.ProcessId -ne $Owner -or $r.Current.IsOffscreen -or !$r.Current.IsEnabled){throw 'owner'}
            $nodes=$r.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
            if(!$nodes.Count -or $nodes.Count -gt 4000){throw 'tree'}
            $new=$null
            foreach($n in $nodes){
                $c=$n.Current
                if($c.IsPassword){throw 'private'}
                if($c.IsOffscreen){continue}
                $k=$c.ControlType.ProgrammaticName.Split('.')[-1]
                if($k -in 'Menu','Window','Dialog','AlertDialog'){throw 'overlay'}
                if($k -eq 'Button' -and $c.Name -cmatch '^New task( Ctrl[ +]?N)?$'){
                    if($new -or !$c.IsEnabled -or !$c.IsKeyboardFocusable){throw 'button'}
                    $new=$n
                }
            }
            if(!$new){exit 31}
            return $new
        }
        $old=Get-Key (Read-NewTask)
        Start-Sleep -Milliseconds 300
        $new=Read-NewTask
        if((Get-Key $new) -cne $old -or ![DraftWindow]::Active([IntPtr]$Window,$Owner)){throw 'changed'}
        $new.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
        Start-Sleep -Milliseconds 750
    }
    $stage=21
    $first=Read-Echo '' $false
    Start-Sleep -Milliseconds 550
    $stage=22
    $empty=Read-Echo '' $false
    if($first.identity -cne $empty.identity){throw 'changed'}
    $stage=23
    $empty.pattern.SetValue($marker)
    foreach($pass in 24,25){
        $stage=$pass
        Start-Sleep -Milliseconds 550
        $ready=Read-Echo $marker $false
        if($ready.identity -cne $empty.identity){exit 34}
        if(!$ready.button.Current.IsEnabled){exit 35}
    }
    $stage=26
    $action=$ready.button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
    if(![DraftWindow]::Active([IntPtr]$Window,$Owner) -or !$ready.pattern.Current.Value.Equals($marker)){throw 'changed'}
    $action.Invoke()
    if($Lane){Write-Output 'lane-dispatched';exit 0}
    $stage=27
    for($i=0;$i -lt 16;$i++){
        Start-Sleep -Milliseconds 600
        if(Read-Echo '' $true){
            $stage=28
            Start-Sleep -Milliseconds 550
            if(!(Read-Echo '' $true)){throw 'changed'}
            Write-Output 'reply-verified'
            exit 0
        }
    }
    exit 29
}catch{exit $stage}
