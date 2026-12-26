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
        if($current.IsReadOnly -isnot [bool] -or $current.IsReadOnly -or
           $current.Value -isnot [string] -or !$current.Value.Equals($value)){throw 'value'}
        if($step -eq 'write'){$s.Pattern.SetValue('x')}
        if($step -eq 'retained'){$s.Pattern.SetValue('')}
    }
}
