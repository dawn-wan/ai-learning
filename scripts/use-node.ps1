# Usage: . .\scripts\use-node.ps1
# Puts the Node version from .nvmrc first in PATH for this terminal only.
# The global version selected by "nvm use" is not changed.
$version = (Get-Content (Join-Path $PSScriptRoot '..\.nvmrc') -Raw).Trim()
$dir = Join-Path $env:NVM_HOME "v$version"
if (-not (Test-Path (Join-Path $dir 'node.exe'))) {
    Write-Error "Node $version not found in $dir. Run: nvm install $version"
    return
}
$env:Path = "$dir;$env:Path"
Write-Host "node $(node -v) (this terminal only)"
