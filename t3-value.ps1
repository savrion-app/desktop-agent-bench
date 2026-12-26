# Tiptap can expose a terminal paragraph break even before the first edit.
# Only allow one structural separator on a new disposable scratch draft.
function Test-ScratchValue([scriptblock]$Inspect,[scriptblock]$Wait,[hashtable]$Stamp=$null) {
    $id=$null
    $initialValue=$null
    $textInitial=$null
    foreach($phase in 'initial','write','retained','cleared','settled'){
        if($phase -ne 'initial'){& $Wait}
        $s=& $Inspect
        if($null -ne $Stamp -and $Stamp.ContainsKey('observe')){
            $focusSample=& $Stamp.observe $s.Editor
            if($Stamp.ContainsKey('key') -and ($focusSample -isnot [string] -or !$focusSample.Equals('F'))){throw 'focus'}
            $Stamp.trace+=$focusSample
        }
        if(!$s -or $s.Safe -isnot [bool] -or !$s.Safe -or !$s.Identity -or $s.Identity -isnot [string] -or
           ($id -and !$id.Equals($s.Identity))){throw 'identity'}
        $id=$s.Identity
        $c=$s.Pattern.Current
        if($c.IsReadOnly -isnot [bool] -or $c.IsReadOnly){throw 'readonly'}
        $v=$c.Value
        $t=$s.Text.DocumentRange.GetText(8)
        if($v -isnot [string] -or $t -isnot [string]){throw 'format'}
        if($phase -eq 'initial'){
            if($v -cnotin @('',"`r","`n","`r`n") -or $t -cnotin @('',"`r","`n","`r`n")){throw 'unexpected-initial'}
            $initialValue=$v
            $textInitial=$t
        }
        if($phase -eq 'retained'){
            if((!$v.Equals('x') -and !$v.Equals('x'+$initialValue)) -or
               (!$t.Equals('x') -and !$t.Equals('x'+$textInitial))){throw 'retention'}
            if($null -ne $Stamp){$Stamp.retained=[Diagnostics.Stopwatch]::GetTimestamp()}
            try{$s.Pattern.SetValue('')}catch{throw 'clear'}
        }else{
            if(!$v.Equals($initialValue) -or !$t.Equals($textInitial)){throw "mismatch-$phase"}
            if($phase -eq 'write'){try{
                if($null -ne $Stamp){$Stamp.start=[Diagnostics.Stopwatch]::GetTimestamp()}
                if($null -ne $Stamp -and $Stamp.ContainsKey('key')){
                    if($Stamp.trace -cne 'FF'){throw 'focus'}
                    & $Stamp.key $s
                    if(!$Stamp.seen){throw 'missing'}
                }else{$s.Pattern.SetValue('x')}
                if($null -ne $Stamp){$Stamp.returned=[Diagnostics.Stopwatch]::GetTimestamp()}
            }catch{throw 'write'}}
        }
    }
}
