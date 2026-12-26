param([long]$Window,[int]$Owner,[switch]$ReadOnly)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
try {
    if($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
       $env:GITHUB_REPOSITORY -cne 'savrion-app/desktop-agent-bench' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or
       $env:GITHUB_REF -cne 'refs/heads/main' -or $env:DRAFT_CYCLE -cne '1' -or !$Window -or $Owner -le 0){exit 10}
    . "$PSScriptRoot/draft-cycle.ps1"
    . "$PSScriptRoot/savrion-panel.ps1"
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    $walker=[Windows.Automation.TreeWalker]::RawViewWalker
    function Key($node){
        $id=$node.GetRuntimeId() -join ','
        if(!$id){throw 'missing'}
        $id
    }
    function In-Document($node,$doc,$rootId){
        $found=$false
        for($i=0;$i -lt 40;$i++){
            $node=$walker.GetParent($node)
            $key=Key $node
            if($key -ceq $rootId){return $found}
            if($key -ceq $doc){$found=$true}
            if($node.Current.ControlType.ProgrammaticName -match 'Window|Menu|Dialog'){return $false}
        }
        return $false
    }
    function Inspect-Field([bool]$AllowEmpty=$false) {
        $root=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]$Window)
        if($root.Current.ProcessId -ne $Owner -or $root.Current.IsOffscreen){throw 'root'}
        $rootId=Key $root
        $nodes=$root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
        if(!$nodes.Count -and $AllowEmpty){return $null}
        if($nodes.Count -gt 4000){throw 'limit'}
        $edit=$heading=$doc=$null
        $items=@(foreach($node in $nodes){
            $c=$node.Current
            if($c.IsPassword){throw 'private'}
            $k=$c.ControlType.ProgrammaticName.Split('.')[-1]
            if($c.IsOffscreen -or $c.BoundingRectangle.IsEmpty -or $c.BoundingRectangle.Width -le 0 -or $c.BoundingRectangle.Height -le 0){continue}
            $label=if($k -in 'Edit','Text','Group','Button','Hyperlink'){[string]$c.Name}else{''}
            if($k -eq 'Document'){if($doc){throw 'duplicate'};$doc=Key $node}
            if($k -eq 'Edit'){$edit=$node}
            if($k -eq 'Text' -and $label.Equals('What do you want to work on?')){if($heading){throw 'duplicate'};$heading=$node}
            [pscustomobject]@{Hidden=$false;Password=$false;Kind=$k;Label=$label;Enabled=$c.IsEnabled;Focusable=$c.IsKeyboardFocusable}
        })
        if(!(Get-SavrionPanel -Items $items).candidate -or !$edit -or !$doc -or !$heading){throw 'candidate'}
        $pattern=$edit.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern)
        if(!$pattern -or !(In-Document $edit $doc $rootId) -or !(In-Document $heading $doc $rootId)){throw 'document'}
        $id=$rootId+'|'+$doc+'|'+(Key $heading)+'|'+(Key $edit)
        if($root.Current.ProcessId -ne $Owner -or $edit.Current.IsPassword -or $edit.Current.IsOffscreen -or
           !$edit.Current.IsEnabled -or !$edit.Current.IsKeyboardFocusable -or $edit.Current.Name -cne 'New chat'){throw 'changed'}
        [pscustomobject]@{Identity=$id;Editor=$edit;Safe=$true;Pattern=$pattern}
    }
    if($ReadOnly){
        $before=Inspect-Field
        if($before.Pattern.Current.IsReadOnly){throw 'candidate'}
        if($env:DRAFT_RETURN -ceq '1' -and !$before.Pattern.Current.Value.Equals('')){throw 'value'}
        Start-Sleep -Milliseconds 650
        $after=Inspect-Field
        if($after.Pattern.Current.IsReadOnly -or $before.Identity -cne $after.Identity){throw 'identity'}
        if($env:DRAFT_RETURN -ceq '1' -and !$after.Pattern.Current.Value.Equals('')){throw 'value'}
        exit 0
    }
    $stamp=if($env:DRAFT_TIME -ceq '1'){
        . "$PSScriptRoot/draft-focus.ps1"
        @{trace='';observe={param($element) Read-DraftFocus $element $Window $Owner}}
    }else{$null}
    if($env:DRAFT_KEY -ceq '1'){. "$PSScriptRoot/draft-key.ps1"}
    $poll=[pscustomobject]@{First=$null}
    if($null -ne $stamp){
        for($attempt=0;$attempt -lt 6;$attempt++){
            if($attempt){Start-Sleep -Seconds 3}
            $poll.First=Inspect-Field $true
            if($null -ne $poll.First){break}
        }
        if($null -eq $poll.First){throw 'candidate'}
    }
    Test-DraftCycle {
        if($null -ne $poll.First){$poll.First;$poll.First=$null}
        else{Inspect-Field}
    } {Start-Sleep -Milliseconds 550} $stamp
    if($env:DRAFT_KEY -ceq '1'){[Console]::WriteLine("key $($stamp.start) $($stamp.seen) $($stamp.retained) $($stamp.trace)")}
    elseif($null -ne $stamp){[Console]::WriteLine("ticks $($stamp.start) $($stamp.returned) $($stamp.retained) $($stamp.trace)")}
    exit 0
}catch{
    switch($_.Exception.Message){
        'candidate'{exit 12}
        'document'{exit 13}
        'identity'{exit 14}
        'value'{exit 15}
        default{exit 16}
    }
}
