$ErrorActionPreference='Stop'
. "$PSScriptRoot/draft-cycle.ps1"
function Invoke-Fixture($fault,$index){
    $pattern=[pscustomobject]@{Current=[pscustomobject]@{IsReadOnly=$false;Value=''};Writes=@()}
    $pattern|Add-Member ScriptMethod SetValue {param([string]$v) $this.Writes+=$v; $this.Current.Value=$v}
    $sample=[pscustomobject]@{Identity='one';Editor='fixture';Safe=$true;Pattern=$pattern;N=0}
    $inspect={
        $sample.N++
        if($sample.N -eq $index){
            switch($fault){
                'identity' {$sample.Identity='two'}
                'unsafe' {$sample.Safe=$false}
                'readonly' {$pattern.Current.IsReadOnly=$true}
                'changed' {$pattern.Current.Value='other'}
            }
        }
        $sample
    }
    $failed=$false
    $stamp=@{trace='';observe={param($element) if($element -cne 'fixture'){throw 'wrong editor'}; 'F'}}
    try {Test-DraftCycle $inspect {} $stamp}catch{$failed=$true}
    if(!$failed -and ($stamp.trace -cne 'FFFFF' -or $stamp.start -le 0 -or $stamp.start -gt $stamp.returned -or $stamp.returned -gt $stamp.retained)){throw 'timestamps'}
    if($failed -ne ($index -gt 0)){throw 'wrong verdict'}
    $expected=if($index -in 1,2){0}elseif($index -eq 3){1}else{2}
    if($pattern.Writes.Count -ne $expected -or ($expected -and $pattern.Writes[0] -cne 'x') -or
        ($expected -eq 2 -and $pattern.Writes[1] -cne '')){throw 'unexpected write'}
}
Invoke-Fixture none 0
foreach($i in 1..5){
    foreach($fault in 'unsafe','readonly','changed','identity'){
        if($i -ne 1 -or $fault -ne 'identity'){Invoke-Fixture $fault $i}
    }
}
'PASS 20 synthetic draft cycles'
