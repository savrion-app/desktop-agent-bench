# A fixed local value round trip. No keyboard events, focus requests or button actions.
function Test-DraftCycle([scriptblock]$Inspect,[scriptblock]$Wait) {
    $expected=$null
    foreach($step in 'initial','write','retained','cleared','settled'){
        if($step -ne 'initial'){& $Wait}
        $s=& $Inspect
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
        if($step -eq 'write'){try{$s.Pattern.SetValue('x')}catch{throw 'write-error'}}
        if($step -eq 'retained'){try{$s.Pattern.SetValue('')}catch{throw 'clear-error'}}
    }
}
