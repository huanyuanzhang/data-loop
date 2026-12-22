param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("install", "uninstall")]
  [string]$Action,

  [Parameter(Mandatory = $true)]
  [string]$BinDir
)

$ErrorActionPreference = "Stop"

function Normalize-PathValue([string]$Value) {
  try {
    return [System.IO.Path]::GetFullPath($Value).TrimEnd('\')
  } catch {
    return $Value.TrimEnd('\')
  }
}

$target = Normalize-PathValue $BinDir
$current = [Environment]::GetEnvironmentVariable("Path", "User")
$entries = @(
  $current -split ';' |
    ForEach-Object { $_.Trim() } |
    Where-Object { $_ -ne "" }
)

$entries = @(
  $entries | Where-Object { (Normalize-PathValue $_) -ine $target }
)

if ($Action -eq "install") {
  $entries += $target
}

[Environment]::SetEnvironmentVariable("Path", ($entries -join ';'), "User")
