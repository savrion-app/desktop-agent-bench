$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
. "$PSScriptRoot/orca-hints.ps1"
function New-OrcaFixture($Kind,$Label){
    [pscustomobject]@{Kind=$Kind;Label=$Label;Hidden=$false;Password=$false;Enabled=$true;Focusable=$true}
}
$cases=0
$keys='orcaWelcomeHint','orcaChoiceHint','orcaChatLabelHint','orcaSearchHint','orcaWorkspaceNameHint','orcaAttachHint','orcaSendHint','orcaLandingHint'
function Assert-OrcaFlags($Rows,[string[]]$Expected){
    $script:cases++
    $result=@(Get-OrcaHints -Items $Rows *>&1)
    if($result.Count -ne 1 -or $result[0] -isnot [Collections.Specialized.OrderedDictionary]){throw 'unexpected output'}
    $flags=$result[0]
    if($flags.Count -ne $keys.Count){throw 'unexpected schema'}
    foreach($key in $keys){
        if($flags[$key] -isnot [bool] -or $flags[$key] -ne ($key -cin $Expected)){throw "fixture $script:cases"}
    }
}
$rows=@(
    New-OrcaFixture Text 'WELCOME TO ORCA'
    New-OrcaFixture Group 'Chat or Terminal'
    New-OrcaFixture Edit 'Ask anything, @ to mention files, / for commands'
    New-OrcaFixture Edit 'Search languages'
    New-OrcaFixture Edit 'Workspace name [Optional]'
    New-OrcaFixture Button 'Attach file'
    New-OrcaFixture Button 'Send'
    New-OrcaFixture Text 'Add a project to get started.'
)
Assert-OrcaFlags @() @()
Assert-OrcaFlags $rows $keys
for($i=0;$i -lt $rows.Count;$i++){
    $row=$rows[$i]
    Assert-OrcaFlags @($row,$row) @($keys[$i])
    foreach($flag in 'Hidden','Password','Enabled'){
        $copy=$row.PSObject.Copy()
        $copy.$flag=!$copy.$flag
        Assert-OrcaFlags @($copy) @()
    }
    Assert-OrcaFlags @((New-OrcaFixture Document $row.Label)) @()
    Assert-OrcaFlags @((New-OrcaFixture $row.Kind ($row.Label+[char]0))) @()
    if($row.Kind -eq 'Edit'){
        $copy=$row.PSObject.Copy()
        $copy.Focusable=$false
        Assert-OrcaFlags @($copy) @()
    }
}
Assert-OrcaFlags @((New-OrcaFixture Group 'Orca onboarding')) @('orcaWelcomeHint')
Assert-OrcaFlags @((New-OrcaFixture Edit 'Create From')) @('orcaWorkspaceNameHint')
Assert-OrcaFlags @((New-OrcaFixture Edit 'Search models')) @('orcaSearchHint')
Assert-OrcaFlags @((New-OrcaFixture Edit 'synthetic-only'),(New-OrcaFixture Button 'Set up later'),(New-OrcaFixture Edit 'Ask anything')) @()
"PASS $cases synthetic Orca hint checks"
