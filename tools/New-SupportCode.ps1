<#
.SYNOPSIS
  VP Remote Support: make a one-off 6-digit code for a client.

.DESCRIPTION
  Sets a fresh random 6-digit invite code on the "Remote support" device group,
  shows it, copies it to the clipboard, and clears it after the expiry time so
  an old code can never be reused. Only the run-without-install support program
  is offered to the client (invite flag 1).

  Settings come from remote-support.json next to this script (written by the
  installer). The engineer's login is read from Windows Credential Manager style
  DPAPI file, never from this script.
#>
[CmdletBinding()]
param(
    [ValidateRange(1, 120)]
    [int]$ExpiryMinutes = 15,
    [switch]$NoWait
)

$ErrorActionPreference = 'Stop'
$CODE_LENGTH = 6
$GROUP_NAME = 'Remote support'
$INTERACTIVE_ONLY = 'interactiveonly'

function Get-Settings {
    $path = Join-Path $PSScriptRoot 'remote-support.json'
    if (-not (Test-Path $path)) { throw "Settings file not found: $path. Run the installer first." }
    $s = Get-Content $path -Raw | ConvertFrom-Json
    foreach ($k in 'serverUrl', 'meshctrl', 'user', 'secretFile') {
        if (-not $s.$k) { throw "Setting '$k' missing in $path" }
    }
    return $s
}

function Get-EngineerPassword([string]$secretFile) {
    if (-not (Test-Path $secretFile)) { throw "Saved login not found: $secretFile. Run the installer again." }
    $secure = Get-Content $secretFile | ConvertTo-SecureString   # DPAPI: only this Windows user can read it
    return [System.Net.NetworkCredential]::new('', $secure).Password
}

function New-RandomCode {
    $bytes = [byte[]]::new(4)
    [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
    $n = [BitConverter]::ToUInt32($bytes, 0) % [math]::Pow(10, $CODE_LENGTH)
    return ([int]$n).ToString().PadLeft($CODE_LENGTH, '0')
}

function Invoke-MeshCtrl([object]$s, [string]$password, [string[]]$cmdArgs) {
    $all = @($s.meshctrl, '--url', $s.serverUrl, '--loginuser', $s.user, '--loginpass', $password) + $cmdArgs
    $out = & node @all 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0 -or $out -match '(?i)error|invalid|denied|unable') {
        throw "MeshCentral refused the change: $($out.Trim())"
    }
    return $out.Trim()
}

function Set-GroupCode([object]$s, [string]$password, [string]$code) {
    # A code nobody can guess (64 hex chars) is how we "clear" it: meshctrl cannot empty the list.
    $args2 = @('editdevicegroup', '--group', $GROUP_NAME, '--invitecodes', $code, "--$INTERACTIVE_ONLY")
    Invoke-MeshCtrl $s $password $args2 | Out-Null
}

function New-DeadCode {
    $bytes = [byte[]]::new(32)
    [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
    return 'x' + [Convert]::ToHexString($bytes)
}

$settings = Get-Settings
$password = Get-EngineerPassword $settings.secretFile
$code = New-RandomCode

Set-GroupCode $settings $password $code
try { Set-Clipboard -Value $code } catch { Write-Warning 'Could not copy to clipboard.' }

$until = (Get-Date).AddMinutes($ExpiryMinutes).ToString('HH:mm')
Write-Host ''
Write-Host '  Client code:' -NoNewline
Write-Host ("  {0} {1}  " -f $code.Substring(0, 3), $code.Substring(3)) -ForegroundColor Black -BackgroundColor Yellow
Write-Host "  Copied. Valid until $until. Read it to the client."
Write-Host ''

if ($NoWait) { return }

Write-Host "  Keep this window open; the code is cleared at $until (or press Ctrl+C to clear now)."
try {
    Start-Sleep -Seconds ($ExpiryMinutes * 60)
} finally {
    Set-GroupCode $settings $password (New-DeadCode)
    Write-Host '  Code cleared.'
}
