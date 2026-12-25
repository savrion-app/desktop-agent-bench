$ErrorActionPreference='Stop'
. "$PSScriptRoot/savrion-panel.ps1"
function New-FixtureRow($Kind,$Label,$Focus=$false) {
    [pscustomobject]@{Kind=$Kind;Label=$Label;Enabled=$true;Hidden=$false;Password=$false;Focusable=$Focus}
}
$draft=New-FixtureRow Edit 'New chat' $true
$head=New-FixtureRow Text 'What do you want to work on?'
$pair=@($head,$draft)
$script:cases=0
function Confirm-Panel($Rows,$Expected,$Hint='') {
    $script:cases++
    $r=Get-SavrionPanel -Items $Rows
    if (($r.Keys -join ',') -cne 'newChatEdit,firstChatHeading,searchEdit,otherEdit,onboarding,modal,password,ambiguous,candidate,verified') {throw 'schema'}
    foreach ($v in $r.Values) {if ($v -isnot [bool]) {throw 'boolean'}}
    if ($r.candidate -ne $Expected -or $r.verified -or ($Hint -and !$r[$Hint])) {throw "case $script:cases"}
}
Confirm-Panel $pair $true 'firstChatHeading'
Confirm-Panel ($pair+(New-FixtureRow Button 'Install Claude Code')) $true
Confirm-Panel ($pair+(New-FixtureRow Button 'Sign in')) $true
Confirm-Panel @($draft) $false 'newChatEdit'
Confirm-Panel @($head) $false 'firstChatHeading'
Confirm-Panel @() $false
Confirm-Panel ($pair+$head) $false 'ambiguous'
Confirm-Panel ($pair+$draft) $false 'ambiguous'
foreach ($name in 'New chat ','new chat','New chat search','Follow-up draft','New task in sample','Message','fixture-private') {
    Confirm-Panel @($head,(New-FixtureRow Edit $name $true)) $false 'otherEdit'
}
foreach ($name in 'Search','Filter tasks','Find in chat') {
    Confirm-Panel ($pair+(New-FixtureRow Edit $name $true)) $false 'searchEdit'
}
foreach ($name in 'Start empty','Choose what to bring','Looking for your projects','Skip for now','Continue with GitHub') {
    Confirm-Panel ($pair+(New-FixtureRow Button $name)) $false 'onboarding'
}
foreach ($kind in 'Window','Dialog','Menu') {Confirm-Panel ($pair+(New-FixtureRow $kind '')) $false 'modal'}
$dialog=New-FixtureRow Group ''
$dialog|Add-Member NoteProperty Dialog $true
Confirm-Panel ($pair+$dialog) $false 'modal'
$dialog.Dialog='false'
Confirm-Panel ($pair+$dialog) $false
foreach ($flag in 'Enabled','Focusable','Hidden','Password') {
    $row=New-FixtureRow Edit 'New chat' $true
    $row.$flag=!$row.$flag
    Confirm-Panel @($head,$row) $false
}
$secret=New-FixtureRow Edit 'fixture-private' $true
$secret.Password=$true
Confirm-Panel ($pair+$secret) $false 'password'
$secret.Hidden=$true
Confirm-Panel ($pair+$secret) $true
Confirm-Panel ($pair+@{Label='New chat'}) $false
Confirm-Panel ($pair+@($head)*4000) $false
Confirm-Panel @(@{Kind='Text';Label=$head.Label;Focusable=$false;Hidden=$false;Enabled=$true;Password=$false},$draft) $true
"PASS $script:cases synthetic Savrion panel checks"
