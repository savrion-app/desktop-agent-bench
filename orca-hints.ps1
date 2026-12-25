# English Orca v1.4.323 control names. No UI calls or editor values.
function Get-OrcaHints([object[]]$Items){
    $flags=[ordered]@{
        orcaWelcomeHint=$false
        orcaChoiceHint=$false
        orcaChatLabelHint=$false
        orcaSearchHint=$false
        orcaWorkspaceNameHint=$false
        orcaAttachHint=$false
        orcaSendHint=$false
        orcaLandingHint=$false
    }
    foreach($item in $Items){
        if($item.Hidden -or $item.Password -or !$item.Enabled){continue}
        if($item.Kind -ceq 'Edit' -and !$item.Focusable){continue}
        if($item.Kind -cnotin 'Edit','Text','Group','Button'){continue}
        $name=$item.Label
        if($name -isnot [string]){continue}
        if($item.Kind -ceq 'Edit'){
            if($name.Equals('Ask anything, @ to mention files, / for commands')){$flags.orcaChatLabelHint=$true}
            if([array]::IndexOf(@('Search languages','Search models','Search all models and agents','Search bots','Search workspaces','Search projects...'),$name) -ge 0){$flags.orcaSearchHint=$true}
            if([array]::IndexOf(@('Workspace name','Workspace name [Optional]','Create From','Create From [Optional]'),$name) -ge 0){$flags.orcaWorkspaceNameHint=$true}
        }elseif($item.Kind -ceq 'Button'){
            if($name.Equals('Attach file')){$flags.orcaAttachHint=$true}
            if($name.Equals('Send')){$flags.orcaSendHint=$true}
        }elseif($item.Kind -ceq 'Group'){
            if($name.Equals('Orca onboarding')){$flags.orcaWelcomeHint=$true}
            if($name.Equals('Chat or Terminal')){$flags.orcaChoiceHint=$true}
        }elseif($item.Kind -ceq 'Text'){
            if($name.Equals('Welcome to Orca',[StringComparison]::OrdinalIgnoreCase)){$flags.orcaWelcomeHint=$true}
            if($name.Equals('Add a project to get started.')){$flags.orcaLandingHint=$true}
        }
    }
    return $flags
}
