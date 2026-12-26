$ErrorActionPreference='Stop'
. "$PSScriptRoot/t3-value.ps1"
function Invoke-ScratchFixture($v,$t,$fault,$index){
    $pattern=[pscustomobject]@{Current=[pscustomobject]@{IsReadOnly=$false;Value=$v};Writes=@();V=$v;T=$t;Readback=$t}
    $pattern|Add-Member ScriptMethod SetValue {param([string]$x) $this.Writes+=$x;$this.Current.Value=$x+$this.V;$this.Readback=$x+$this.T}
    $pattern|Add-Member ScriptMethod GetText {param($n) $this.Readback}
    $s=[pscustomobject]@{Identity='one';Editor='fixture';Safe=$true;Pattern=$pattern;Text=@{DocumentRange=$pattern};N=0}
    $initial='root-id'
    $inspect={
        if($initial -cne 'root-id'){throw 'root scope lost'}
        $s.N++
        if($s.N -eq $index){
            switch($fault){
                'identity' {$s.Identity='changed'}
                'unsafe' {$s.Safe=$false}
                'readonly' {$pattern.Current.IsReadOnly=$true}
                'value' {$pattern.Current.Value=" `n"}
                'text' {$pattern.Readback="`n`n"}
            }
        }
        $s
    }
    $failed=$false
    $stamp=@{trace='';observe={param($element) if($element -cne 'fixture'){throw 'wrong editor'}; 'F'}}
    try {Test-ScratchValue $inspect {} $stamp}catch{$failed=$true}
    if(!$failed -and ($stamp.trace -cne 'FFFFF' -or $stamp.start -le 0 -or $stamp.start -gt $stamp.returned -or $stamp.returned -gt $stamp.retained)){throw 'timestamps'}
    if($failed -ne ($index -gt 0)){throw 'wrong verdict'}
    $expected=if($index -in 1,2){0}elseif($index -eq 3){1}else{2}
    if($pattern.Writes.Count -ne $expected -or ($expected -and $pattern.Writes[0] -cne 'x') -or
        ($expected -eq 2 -and $pattern.Writes[1] -cne '')){throw 'unexpected write'}
}
foreach($v in '',"`r","`n","`r`n"){
    foreach($t in '',"`r","`n","`r`n"){Invoke-ScratchFixture $v $t none 0}
}
foreach($i in 1..5){
    foreach($fault in 'unsafe','readonly','value','text','identity'){
        if($i -ne 1 -or $fault -ne 'identity'){Invoke-ScratchFixture "`n" "`r`n" $fault $i}
    }
}
'PASS 40 scratch editor checks'
