$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

Write-Host '============================================================' -ForegroundColor Cyan
Write-Host '  임초롱Tr. 물리 · C:\SCAN 자동채점 10초 원클릭 설치' -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host ''

$installDir = Join-Path $env:USERPROFILE '.cms-sci-scan-watcher'
$nodeDir = Join-Path $installDir 'node'
$watcherDst = Join-Path $installDir 'sci-scan-watcher.mjs'
$startupDir = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
$vbsPath = Join-Path $startupDir 'CMS_물리_스캔자동감시.vbs'
$uninstallPath = Join-Path $installDir '물리_스캔자동감시_해제.cmd'
$scanDir = 'C:\SCAN'

New-Item -ItemType Directory -Path $installDir -Force | Out-Null
try {
  New-Item -ItemType Directory -Path $scanDir -Force | Out-Null
} catch {
  $scanDir = Join-Path $env:USERPROFILE 'SCAN'
  New-Item -ItemType Directory -Path $scanDir -Force | Out-Null
}
New-Item -ItemType Directory -Path (Join-Path $scanDir '채점완료') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $scanDir '기타(스캔)') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $scanDir '확인필요') -Force | Out-Null

function Test-GoodNode([string]$exePath) {
  if (-not $exePath -or -not (Test-Path $exePath)) { return $false }
  try {
    $v = (& $exePath -v 2>$null)
    if ($v -and ($v.Trim() -match '^v(\d+)\.')) { return ([int]$Matches[1] -ge 18) }
  } catch {}
  return $false
}

$candidates = @()
try { $cmd = Get-Command node -ErrorAction SilentlyContinue; if ($cmd -and $cmd.Source) { $candidates += $cmd.Source } } catch {}
$candidates += (Join-Path $nodeDir 'node.exe')
$candidates += (Join-Path $env:ProgramFiles 'nodejs\node.exe')
if (${env:ProgramFiles(x86)}) { $candidates += (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe') }
if ($env:LOCALAPPDATA) { $candidates += (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe') }

$nodeExe = ''
foreach ($c in $candidates) {
  if (Test-GoodNode $c) { $nodeExe = $c; break }
}

if (-not $nodeExe) {
  Write-Host '[1/4] Node.js가 없어 휴대용 실행 엔진을 자동 설치합니다 (관리자 권한 불필요, 약 15초)...' -ForegroundColor Yellow
  $ltsVer = 'v22.14.0'
  try {
    $wcIdx = New-Object Net.WebClient
    $wcIdx.Encoding = [Text.Encoding]::UTF8
    $idxJson = $wcIdx.DownloadString('https://nodejs.org/dist/index.json') | ConvertFrom-Json
    $ltsItem = $idxJson | Where-Object { $_.lts -and $_.lts -ne $false } | Select-Object -First 1
    if ($ltsItem -and $ltsItem.version) { $ltsVer = [string]$ltsItem.version }
  } catch {}
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'win-arm64' } elseif ([Environment]::Is64BitOperatingSystem) { 'win-x64' } else { 'win-x86' }
  $zipUrl = "https://nodejs.org/dist/$ltsVer/node-$ltsVer-$arch.zip"
  $zipPath = Join-Path $env:TEMP 'cms-sci-node-lts.zip'
  $tmpDir = Join-Path $env:TEMP ('cms-sci-node-ext-' + [Guid]::NewGuid().ToString('N').Substring(0,8))
  Write-Host "      다운로드 중: $zipUrl"
  $wcZip = New-Object Net.WebClient
  $wcZip.DownloadFile($zipUrl, $zipPath)
  Expand-Archive -Path $zipPath -DestinationPath $tmpDir -Force
  $inner = Get-ChildItem -Path $tmpDir -Directory | Select-Object -First 1
  if (Test-Path $nodeDir) { Remove-Item -Path $nodeDir -Recurse -Force -ErrorAction SilentlyContinue }
  if ($inner) { Move-Item -Path $inner.FullName -Destination $nodeDir -Force } else { Move-Item -Path $tmpDir -Destination $nodeDir -Force }
  Remove-Item -Path $zipPath -Force -ErrorAction SilentlyContinue
  Remove-Item -Path $tmpDir -Recurse -Force -ErrorAction SilentlyContinue
  $nodeExe = Join-Path $nodeDir 'node.exe'
  if (-not (Test-GoodNode $nodeExe)) { throw '휴대용 Node.js 설치에 실패했습니다. https://nodejs.org 에서 LTS를 설치한 뒤 다시 실행해 주세요.' }
  Write-Host "      완료: $ltsVer ($arch)" -ForegroundColor Green
} else {
  $nv = (& $nodeExe -v).Trim()
  Write-Host "[1/4] Node.js 확인 완료 ($nv)" -ForegroundColor Green
}

Write-Host '[2/4] 최신 스캔 자동감시 프로그램 다운로드 중...' -ForegroundColor Yellow
$wcScr = New-Object Net.WebClient
$wcScr.Encoding = [Text.Encoding]::UTF8
$ts = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$watcherUrl = 'https://cholonglim.github.io/tools/sci-scan-watcher.mjs?t=' + $ts
$watcherCode = $wcScr.DownloadString($watcherUrl)
if (-not $watcherCode -or $watcherCode.Length -lt 1000) { throw '감시 스크립트 다운로드에 실패했습니다.' }
[IO.File]::WriteAllText($watcherDst, $watcherCode, (New-Object Text.UTF8Encoding($false)))
Write-Host "      저장 완료: $watcherDst" -ForegroundColor Green

Write-Host '[3/4] 백그라운드 자동감시 및 부팅 자동실행 등록 중...' -ForegroundColor Yellow
try {
  Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*sci-scan-watcher.mjs*' } | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  }
} catch {}
Start-Sleep -Milliseconds 500

$vbsCmd = '"""' + $nodeExe.Replace('"', '""') + '"" ""' + $watcherDst.Replace('"', '""') + '"" --dir ""' + $scanDir.Replace('"', '""') + '"" --port 43822"'
$vbsLines = @(
  'Set WshShell = CreateObject("WScript.Shell")',
  ('WshShell.Run ' + $vbsCmd + ', 0, False')
)
New-Item -ItemType Directory -Path $startupDir -Force | Out-Null
[IO.File]::WriteAllText($vbsPath, ($vbsLines -join "`r`n"), [Text.Encoding]::Unicode)

$unLines = @(
  '@echo off',
  'chcp 65001 >nul',
  'if exist "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\CMS_물리_스캔자동감시.vbs" del /F /Q "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\CMS_물리_스캔자동감시.vbs"',
  'powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like ''*sci-scan-watcher.mjs*'' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }" >nul 2>&1',
  'echo [완료] 물리 스캔 자동감시가 해제되었습니다.',
  'pause'
)
[IO.File]::WriteAllText($uninstallPath, ($unLines -join "`r`n"), (New-Object Text.UTF8Encoding($false)))

Start-Process -FilePath 'wscript.exe' -ArgumentList @('//nologo', $vbsPath)

Write-Host '[4/4] 로컬 브릿지 연결 확인 중 (http://127.0.0.1:43822/status)...' -ForegroundColor Yellow
$ok = $false
for ($i = 0; $i -lt 16; $i++) {
  Start-Sleep -Milliseconds 500
  try {
    $resp = Invoke-RestMethod -Uri 'http://127.0.0.1:43822/status' -TimeoutSec 2
    if ($resp -and $resp.ok) { $ok = $true; break }
  } catch {}
}

if ($ok) {
  Write-Host ''
  Write-Host '============================================================' -ForegroundColor Green
  Write-Host '  [설치 및 연결 완료!] C:\SCAN 자동채점이 활성화되었습니다.' -ForegroundColor Green
  Write-Host "   - 감시 폴더 : $scanDir (하위 폴더 포함)" -ForegroundColor Green
  Write-Host '   - 로컬 주소 : http://127.0.0.1:43822/status' -ForegroundColor Green
  Write-Host "   - 로그 파일 : $(Join-Path $installDir 'watcher.log')" -ForegroundColor Green
  Write-Host '   - 재부팅 시에도 백그라운드로 자동 실행됩니다.' -ForegroundColor Green
  Write-Host '============================================================' -ForegroundColor Green
  Write-Host ''
  Write-Host '웹 브라우저의 [C:\SCAN 로컬 폴더 자동감시]가 2초 안에 초록색으로 자동 변경됩니다.'
  Start-Sleep -Seconds 3
} else {
  Write-Host '[경고] 감시 프로그램은 등록되었으나 43822 포트 응답이 지연되고 있습니다.' -ForegroundColor Red
  Write-Host '잠시 후 브라우저에서 [새로고침] 버튼을 눌러 확인해 주세요.'
  Read-Host '엔터를 누르면 창을 닫습니다'
}