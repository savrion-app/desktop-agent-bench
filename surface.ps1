param([long]$Window,[int]$Owner,[ValidateSet('savrion','t3','orca')][string]$PanelProduct)
$ErrorActionPreference='Stop'
function Get-SurfaceSummary([object[]]$Items){
    $seen=$edits=$matchesFound=$documents=0
    $signin=$project=$setup=$skip=$later=$withoutAgent=$withoutProject=$newChat=$false
    foreach($item in $Items){
        if($item.Hidden){continue}
        $seen++
        if($item.Password){$signin=$true;continue}
        if($item.Kind -eq 'Document'){$documents++}
        if(!$item.Enabled){continue}
        $label=$item.Label.Trim()
        if($item.Kind -eq 'Edit' -and $item.Focusable){
            $edits++
            if($label -eq 'New chat'){$newChat=$true}
            if($label -eq 'New chat' -or $label -match '^(message|prompt|chat input|ask anything|send a message|what do you want to work on)\b'){$matchesFound++}
        }
        if($item.Kind -eq 'Button'){
            if($label -eq 'Skip for now'){$skip=$true}
            if($label -eq 'Set up later'){$later=$true}
            if($label -eq 'Start without an agent'){$withoutAgent=$true}
            if($label -eq 'Start without a project'){$withoutProject=$true}
        }
        if($item.Kind -in 'Button','Text','Hyperlink','Group'){
            if($label -match '^(sign in|log in|continue with (google|github)|create an account)\b'){$signin=$true}
            if($label -match '^(open|choose|select|add) (a |an )?(project|folder|repository|repo)\b'){$project=$true}
            if($label -match '^(welcome to|set up|connect your|install (claude code|codex)|get started)\b'){$setup=$true}
        }
    }
    $state=if(!$seen){'unknown'}elseif($signin){'signin'}elseif($setup){'setup'}elseif($matchesFound -gt 1){'ambiguous'}elseif($matchesFound){'candidate'}elseif($project){'project'}else{'other'}
    [ordered]@{state=$state;verified=$false;visible=$seen;editors=$edits;documents=$documents;candidates=$matchesFound;signinHint=$signin;setupHint=$setup;projectHint=$project;skipHint=$skip;laterHint=$later;withoutAgentHint=$withoutAgent;withoutProjectHint=$withoutProject;newChatHint=$newChat}
}
if($MyInvocation.InvocationName -eq '.'){return}
try {
    if($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_REPOSITORY -ne 'savrion-app/desktop-agent-bench' -or
       $env:GITHUB_EVENT_NAME -ne 'workflow_dispatch' -or $env:GITHUB_REF -ne 'refs/heads/main' -or !$Window -or !$Owner){throw 'scope'}
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    $root=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]$Window)
    if($root.Current.ProcessId -ne $Owner){throw 'window'}
    $scope=[Windows.Automation.TreeScope]::Descendants
    $first=$root.FindAll($scope,[Windows.Automation.Condition]::TrueCondition).Count
    Start-Sleep -Seconds 3
    $nodes=$root.FindAll($scope,[Windows.Automation.Condition]::TrueCondition)
    if($nodes.Count -gt 4000){throw 'limit'}
    $items=@(foreach($node in $nodes){
        $c=$node.Current
        if($c.IsOffscreen -or $c.BoundingRectangle.IsEmpty -or $c.BoundingRectangle.Width -le 0 -or $c.BoundingRectangle.Height -le 0){continue}
        $private=$c.IsPassword
        $kind=$c.ControlType.ProgrammaticName.Split('.')[-1]
        $label=if(!$private -and $c.IsEnabled -and (($kind -eq 'Edit' -and $c.IsKeyboardFocusable) -or $kind -in 'Button','Text','Hyperlink','Group')){[string]$c.Name}else{''}
        [pscustomobject]@{Kind=$kind;Label=$label;Password=$private;Focusable=$c.IsKeyboardFocusable;Enabled=$c.IsEnabled;Hidden=$false}
    })
    if($root.Current.ProcessId -ne $Owner){throw 'window'}
    $summary=Get-SurfaceSummary -Items $items
    $summary.firstRawCount=$first
    $summary.secondRawCount=$nodes.Count
    $summary.buttons=@($items|Where-Object Kind -eq 'Button').Count
    $summary.texts=@($items|Where-Object Kind -eq 'Text').Count
    # Optional second line. Retain the original summary for callers without a product.
    if($PanelProduct){
        $panel=switch -CaseSensitive ($PanelProduct){
            'savrion' {
                . "$PSScriptRoot/savrion-panel.ps1"
                Get-SavrionPanel -Items $items
            }
            'orca' {
                . "$PSScriptRoot/orca-hints.ps1"
                $hints=Get-OrcaHints -Items $items
                $hints.Add('verified',$false)
                $hints
            }
            't3' {
                . "$PSScriptRoot/t3-panel.ps1"
                Get-T3PanelEvidence -Root $root -Nodes $nodes -Owner $Owner
            }
            default {throw 'product'}
        }
        if($root.Current.ProcessId -ne $Owner){throw 'window'}
    }
    $summary | ConvertTo-Json -Compress
    if($PanelProduct){$panel | ConvertTo-Json -Compress}
}catch{exit 1}
