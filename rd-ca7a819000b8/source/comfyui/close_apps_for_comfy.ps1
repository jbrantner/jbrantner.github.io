<#
  close_apps_for_comfy.ps1  -  free RAM and GPU before ComfyUI starts.
  The Render Deck agent runs this (with -NoLaunch) whenever the app Starts or Restarts ComfyUI.

  What it closes:
    1. Every app with a window on your desktop, EXCEPT the keep list below
       (Chrome, Claude, ComfyUI, Explorer, Dropbox, consoles, system stuff).
       Apps are asked to close politely, like clicking X. If one shows
       "save changes?", it is left open and reported, never force-killed
       (unless you run with -Force).
    2. Known background GPU/RAM hogs that have no window (Steam, Epic,
       Discord, game launchers...). These are closed for sure.

  It NEVER touches: anything in C:\Windows, other users' or system
  processes, Explorer, Dropbox, Tailscale, NVIDIA/Intel/audio drivers,
  python (ComfyUI + Render Deck helper/agent), PowerShell/Terminal, Claude.

  Usage:
    .\Close-AppsForComfy.ps1 -DryRun        # only shows what would close
    .\Close-AppsForComfy.ps1                # close apps, then start ComfyUI
    .\Close-AppsForComfy.ps1 -NoLaunch      # close apps only
    .\Close-AppsForComfy.ps1 -Force         # also force-close apps that
                                            #   didn't close (LOSES unsaved work)
#>
param(
  [switch]$DryRun,
  [switch]$NoLaunch,
  [switch]$Force,
  [int]$WaitSeconds = 10
)

$ErrorActionPreference = 'SilentlyContinue'

# ---------- edit these lists if you like (process names, no .exe) ----------

# Never closed. Wildcards OK.
$Keep = @(
  # you asked for these
  'chrome', 'claude', 'Claude*', 'ComfyUI*', 'Comfy*',
  # ComfyUI engine + Render Deck helper/agent
  'python', 'pythonw', 'python3*', 'uv', 'uvx', 'git', 'node', 'ffmpeg', 'ffprobe',
  # file sync + network
  'Dropbox*', 'tailscale*', 'tailscale-ipn',
  # Windows shell
  'explorer', 'ShellExperienceHost', 'StartMenuExperienceHost', 'SearchHost',
  'SearchApp', 'TextInputHost', 'ApplicationFrameHost', 'SystemSettings',
  'LockApp', 'Widgets', 'WidgetService', 'PhoneExperienceHost', 'ctfmon',
  'sihost', 'RuntimeBroker', 'dllhost', 'taskhostw', 'Taskmgr',
  'SecurityHealthSystray', 'msedgewebview2', 'CrossDeviceResume',
  # consoles (this script, the helper's window)
  'powershell', 'pwsh', 'cmd', 'conhost', 'WindowsTerminal', 'OpenConsole',
  # drivers / hardware control (GPU, audio, laptop keys/fans)
  'NVIDIA*', 'nv*', 'igfx*', 'Intel*', 'IntelGraphics*', 'RtkAudUService64',
  'Realtek*', 'audiodg', 'ArmouryCrate*', 'ArmourySocketServer', 'asus*',
  'ROGLiveService', 'AcPowerNotification', 'OneApp.IGCC.WinService'
)

# Background apps closed even with no window (they hold GPU/RAM in the tray).
$Hogs = @(
  'steam', 'steamwebhelper',
  'EpicGamesLauncher', 'EpicWebHelper', 'EpicOnlineServicesUserHelper',
  'Discord', 'Battle.net', 'EADesktop', 'EABackgroundService',
  'GalaxyClient', 'GalaxyClient Helper', 'upc', 'UplayWebCore',
  'RiotClientServices', 'RiotClientUx', 'Overwolf', 'Spotify',
  'ms-teams', 'Teams', 'RazerCortex*', 'CortexLauncher*',
  'ollama', 'ollama app',   # Ollama keeps AI models in GPU memory
  'Wallpaper32', 'Wallpaper64', 'wallpaperservice32'
)

# ---------------------------------------------------------------------------

function Test-Match($name, $list) {
  foreach ($p in $list) { if ($name -like $p) { return $true } }
  return $false
}

$me        = $PID
$mySession = (Get-Process -Id $PID).SessionId
$winDir    = $env:WINDIR.TrimEnd('\') + '\'

# GPU memory per process (best effort; shows what's using the card)
$gpuMB = @{}
try {
  (Get-Counter '\GPU Process Memory(*)\Dedicated Usage' -ErrorAction Stop).CounterSamples |
    ForEach-Object {
      if ($_.InstanceName -match 'pid_(\d+)_') {
        $id = [int]$Matches[1]
        $gpuMB[$id] = [math]::Round(($gpuMB[$id] + $_.CookedValue / 1MB), 0)
      }
    }
} catch {}

$all = Get-Process | Where-Object {
  $_.Id -ne $me -and $_.SessionId -eq $mySession -and $_.Id -gt 4
}

$targets = foreach ($p in $all) {
  $path = $p.Path
  if (-not $path) { continue }                          # can't see path = system/protected
  if ($path.StartsWith($winDir, 'OrdinalIgnoreCase')) { continue }
  if (Test-Match $p.ProcessName $Keep) { continue }

  $isHog     = Test-Match $p.ProcessName $Hogs
  $hasWindow = $p.MainWindowHandle -ne [IntPtr]::Zero
  if (-not ($isHog -or $hasWindow)) { continue }

  [pscustomobject]@{
    Name   = $p.ProcessName
    Id     = $p.Id
    RAM_MB = [math]::Round($p.WorkingSet64 / 1MB, 0)
    GPU_MB = [int]$gpuMB[$p.Id]
    Kind   = if ($isHog) { 'background hog' } else { 'app window' }
    Title  = $p.MainWindowTitle
    Proc   = $p
  }
}

if (-not $targets) {
  Write-Host "Nothing to close. You're already clean." -ForegroundColor Green
} else {
  $ram = ($targets | Measure-Object RAM_MB -Sum).Sum
  $gpu = ($targets | Measure-Object GPU_MB -Sum).Sum
  Write-Host ""
  Write-Host ("{0} to close  (~{1} MB RAM, ~{2} MB GPU)" -f `
    $(if ($DryRun) { 'WOULD CLOSE' } else { 'Closing' }), $ram, $gpu) -ForegroundColor Yellow
  $targets | Sort-Object RAM_MB -Descending |
    Format-Table Name, Id, RAM_MB, GPU_MB, Kind, Title -AutoSize | Out-String | Write-Host
}

# Show what is still holding the GPU that we keep (for your info)
$keptGpu = $all | Where-Object { $gpuMB[$_.Id] -ge 200 -and -not ($targets.Id -contains $_.Id) } |
  ForEach-Object { [pscustomobject]@{ Name = $_.ProcessName; Id = $_.Id; GPU_MB = $gpuMB[$_.Id] } }
if ($keptGpu) {
  Write-Host "Kept, still using GPU memory:" -ForegroundColor DarkGray
  $keptGpu | Sort-Object GPU_MB -Descending | Format-Table -AutoSize | Out-String | Write-Host
}

if ($DryRun) {
  Write-Host "Dry run: nothing was closed." -ForegroundColor Cyan
  if ($Host.Name -eq 'ConsoleHost') { Read-Host "Press Enter to close this window" | Out-Null }
  return
}

if ($targets) {
  # Steam shuts down cleanly if asked
  $steam = $targets | Where-Object Name -eq 'steam' | Select-Object -First 1
  if ($steam -and $steam.Proc.Path) { Start-Process $steam.Proc.Path -ArgumentList '-shutdown' }

  foreach ($t in $targets) { [void]$t.Proc.CloseMainWindow() }

  $deadline = (Get-Date).AddSeconds($WaitSeconds)
  do {
    Start-Sleep -Milliseconds 500
    $left = $targets | Where-Object { -not $_.Proc.HasExited }
  } while ($left -and (Get-Date) -lt $deadline)

  foreach ($t in $left) {
    if ($t.Kind -eq 'background hog' -or $Force) {
      Stop-Process -Id $t.Id -Force
      Write-Host ("Force-closed {0} ({1})" -f $t.Name, $t.Id)
    } else {
      Write-Host ("Left open (maybe asking to save): {0} - {1}" -f $t.Name, $t.Title) -ForegroundColor Magenta
    }
  }
  # steamwebhelper & friends respawn children; sweep once more
  Get-Process -Name steam, steamwebhelper, EpicWebHelper -ErrorAction SilentlyContinue |
    Where-Object SessionId -eq $mySession | Stop-Process -Force
  Write-Host "Done closing." -ForegroundColor Green
}

if (-not $NoLaunch) {
  if (Get-Process -Name 'ComfyUI*' -ErrorAction SilentlyContinue) {
    Write-Host "ComfyUI is already running."
  } else {
    $exe = @(
      "$env:LOCALAPPDATA\Programs\Comfy Desktop\ComfyUI.exe",
      "$env:LOCALAPPDATA\Programs\Comfy Desktop\Comfy Desktop.exe",
      "$env:LOCALAPPDATA\Programs\@comfyorgcomfyui-electron\ComfyUI.exe",
      "$env:LOCALAPPDATA\Programs\ComfyUI\ComfyUI.exe"
    ) | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $exe) {
      $exe = Get-ChildItem "$env:LOCALAPPDATA\Programs\Comfy Desktop" -Filter *.exe -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -notmatch 'uninstall|update' } | Select-Object -First 1 -ExpandProperty FullName
    }
    if ($exe) { Write-Host "Starting ComfyUI..."; Start-Process $exe }
    else { Write-Host "Couldn't find ComfyUI's exe; start it yourself." -ForegroundColor Red }
  }
}
Start-Sleep -Seconds 3
