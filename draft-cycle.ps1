# A fixed local value round trip. No keyboard events, focus requests or button actions.
function Test-DraftCycle([scriptblock]$Inspect,[scriptblock]$Wait,[hashtable]$Stamp=$null) {
    $expected=$null
    foreach($step in 'initial','write','retained','cleared','settled'){
        if($step -ne 'initial'){& $Wait}
        $s=& $Inspect
        if($null -ne $Stamp -and $Stamp.ContainsKey('observe')){
            $Stamp.trace+=(& $Stamp.observe $s.Editor)
        }
        if(!$s -or !$s.Identity -or $s.Identity -isnot [string] -or
           ($null -ne $expected -and !$expected.Equals($s.Identity)) -or
           $s.Safe -isnot [bool] -or !$s.Safe){throw 'identity'}
        $expected=$s.Identity
        $value=if($step -eq 'retained'){'x'}else{''}
        $current=$s.Pattern.Current
        if($current.IsReadOnly -isnot [bool] -or $current.IsReadOnly){throw 'value'}
        $actual=$current.Value
        if($actual -isnot [string]){throw 'value'}
        if(!$actual.Equals($value)){
            if($actual -cin "`r","`n","`r`n"){throw "separator-$step"}
            throw "value-$step"
        }
        if($step -eq 'write'){try{
                if($null -ne $Stamp){$Stamp.start=[Diagnostics.Stopwatch]::GetTimestamp()}
                $s.Pattern.SetValue('x')
                if($null -ne $Stamp){$Stamp.returned=[Diagnostics.Stopwatch]::GetTimestamp()}
            }catch{throw 'write-error'}}
        if($step -eq 'retained'){if($null -ne $Stamp){$Stamp.retained=[Diagnostics.Stopwatch]::GetTimestamp()}
            try{$s.Pattern.SetValue('')}catch{throw 'clear-error'}}
    }
}
