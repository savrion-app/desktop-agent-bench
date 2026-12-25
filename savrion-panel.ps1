# Copied surface.ps1 rows only. A candidate is a label pair, never input verification.
function Get-SavrionPanel {
    param($Items)
    Set-StrictMode -Version Latest
    $ErrorActionPreference='Stop'
    $empty=[ordered]@{
        newChatEdit=$false; firstChatHeading=$false; searchEdit=$false; otherEdit=$false
        onboarding=$false; modal=$false; password=$false; ambiguous=$false
        candidate=$false; verified=$false
    }
    try {
        if ($Items -isnot [array] -or $Items.Count -gt 4000) {return $empty}
        $r=[ordered]@{}
        foreach ($key in $empty.Keys) {$r[$key]=$false}
        $edits=$heads=$drafts=0
        foreach ($item in $Items) {
            if ($item -isnot [hashtable] -and $item -isnot [pscustomobject]) {return $empty}
            if ($item -isnot [hashtable]) {
                foreach ($prop in $item.PSObject.Properties) {
                    if ($prop.MemberType -ne 'NoteProperty') {return $empty}
                }
            }
            foreach ($flag in 'Hidden','Enabled','Focusable','Password') {
                if ($item.$flag -isnot [bool]) {return $empty}
            }
            if ($item.Hidden) {continue}
            if ($item.Password) {$r.password=$true; continue}
            if ($item.Kind -isnot [string] -or $item.Label -isnot [string]) {return $empty}
            $keys=if ($item -is [hashtable]) {$item.Keys} else {$item.PSObject.Properties.Name}
            if ($keys -contains 'Dialog') {
                if ($item.Dialog -isnot [bool]) {return $empty}
                if ($item.Dialog) {$r.modal=$true}
            }
            if ($item.Kind -in 'Window','Dialog','AlertDialog','Menu') {$r.modal=$true}
            if ($item.Kind -eq 'Edit') {
                $edits++
                if ($item.Enabled -and $item.Focusable -and $item.Label.Equals('New chat')) {
                    $drafts++
                } elseif ($item.Label -match '^\s*(search|find|filter)\b') {
                    $r.searchEdit=$true
                } else {$r.otherEdit=$true}
                continue
            }
            if (!$item.Enabled) {continue}
            if ($item.Kind -eq 'Text' -and !$item.Focusable -and
                $item.Label.Equals('What do you want to work on?')) {$heads++}
            if ($item.Kind -in 'Button','Text','Hyperlink','Group' -and
                $item.Label -match '^(Looking for your projects|Choose what to bring|Bring (it|them) over|Start empty|Welcome to|Get started|Skip for now|Set up later|Start without an? (agent|project)|Continue with (Google|GitHub)|Create an account)\b') {
                $r.onboarding=$true
            }
        }
        $r.newChatEdit=($drafts -eq 1)
        $r.firstChatHeading=($heads -eq 1)
        $r.ambiguous=($edits -gt 1 -or $heads -gt 1)
        $r.candidate=($r.newChatEdit -and $r.firstChatHeading -and !$r.ambiguous -and
            !$r.onboarding -and !$r.modal -and !$r.password)
        return $r
    } catch {return $empty}
}
