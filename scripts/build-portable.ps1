# Build a portable Windows distribution of SuperStar Desktop.
# Output:
#   dist/SuperStar-学习助手-win32-x64/          (portable folder)
#   dist/SuperStar-学习助手-win32-x64.zip       (portable zip)
param(
  [switch]$SkipBackendBuild
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$dist = Join-Path $root "dist"
$appName = "SuperStar-学习助手-win32-x64"
$appDir = Join-Path $dist $appName
$buildDir = Join-Path $root "build"
$backendDist = Join-Path $buildDir "backend-dist\superstar-backend"

$backendExe = Join-Path $backendDist "superstar-backend.exe"
if (-not $SkipBackendBuild -or -not (Test-Path $backendExe)) {
  Write-Host "== 1/5 构建后端 (PyInstaller) =="
  $built = $false
  for ($attempt = 1; $attempt -le 2; $attempt++) {
    python -m PyInstaller --noconfirm --onedir --name superstar-backend `
      --distpath (Join-Path $buildDir "backend-dist") `
      --workpath (Join-Path $buildDir "backend-work") `
      --specpath $buildDir `
      --paths (Join-Path $root "backend") `
      --add-data ((Join-Path $root "backend\resource") + ";resource") `
      --collect-submodules uvicorn `
      --collect-submodules fastapi `
      --collect-submodules pydantic `
      --collect-submodules fontTools `
      --collect-submodules openai `
      --hidden-import uvicorn.logging `
      --hidden-import uvicorn.loops.auto `
      --hidden-import uvicorn.protocols.http.auto `
      --hidden-import uvicorn.protocols.websockets.auto `
      --hidden-import uvicorn.lifespan.on `
      (Join-Path $root "backend\server.py")
    if ($LASTEXITCODE -eq 0 -and (Test-Path $backendExe)) { $built = $true; break }
    Write-Warning "PyInstaller 第 $attempt 次构建失败（可能是杀毒软件短暂锁定 exe），3 秒后重试..."
    Start-Sleep -Seconds 3
  }
  if (-not $built) { throw "PyInstaller 构建失败" }
} else {
  Write-Host "== 1/5 使用已有后端构建 =="
}

Write-Host "== 2/5 复制 Electron 运行时 =="
if (Test-Path $appDir) { Remove-Item -Recurse -Force $appDir }
New-Item -ItemType Directory -Force -Path $appDir | Out-Null
Copy-Item -Path (Join-Path $root "node_modules\electron\dist\*") -Destination $appDir -Recurse -Force
$defaultApp = Join-Path $appDir "resources\default_app.asar"
if (Test-Path $defaultApp) { Remove-Item -Force $defaultApp }
Rename-Item -Path (Join-Path $appDir "electron.exe") -NewName "SuperStar.exe"

Write-Host "== 3/5 组装 app 资源 =="
$appRes = Join-Path $appDir "resources\app"
New-Item -ItemType Directory -Force -Path $appRes | Out-Null
Copy-Item -Path (Join-Path $root "package.json") -Destination (Join-Path $appRes "package.json") -Force
Copy-Item -Path (Join-Path $root "electron") -Destination $appRes -Recurse -Force
Copy-Item -Path (Join-Path $root "renderer") -Destination $appRes -Recurse -Force

$backendFallback = Join-Path $appDir "resources\backend"
Copy-Item -Path (Join-Path $root "backend") -Destination $backendFallback -Recurse -Force
Get-ChildItem $backendFallback -Recurse -Directory -Filter "__pycache__" -ErrorAction SilentlyContinue |
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue

$backendRuntime = Join-Path $appDir "resources\backend-runtime"
Copy-Item -Path $backendDist -Destination $backendRuntime -Recurse -Force

Write-Host "== 4/5 写入启动说明 =="
$readme = @"
SuperStar 学习助手 · Windows 便携版
====================================

1. 双击 SuperStar.exe 启动。
2. 如果启动后立即闪退（受限/远程桌面环境），请双击“启动（兼容模式）.bat”。
3. 首次运行如遇 Windows SmartScreen，请选择“更多信息” -> “仍要运行”。

数据目录
--------
%APPDATA%\SuperStar 学习助手

说明
----
- 本便携版已内置后端运行环境，不需要安装 Python。
- 首次登录后会自动获取学习通课程 ID 与章节进度。
- 题库、通知、账号密码等配置均保存在上述数据目录。
- 本项目仅供学习交流，请遵守学校与平台规定。
"@
Set-Content -Path (Join-Path $appDir "使用说明.txt") -Value $readme -Encoding UTF8
$compat = @"
@echo off
cd /d "%~dp0"
start "" "%~dp0SuperStar.exe" --no-sandbox --disable-gpu
"@
Set-Content -Path (Join-Path $appDir "启动（兼容模式）.bat") -Value $compat -Encoding OEM

Write-Host "== 5/5 压缩发布包 =="
$pkgVersion = (Get-Content (Join-Path $root "package.json") -Raw | ConvertFrom-Json).version
$zipPath = Join-Path $dist ("SuperStar-Desktop-win32-x64-v" + $pkgVersion + ".zip")
if (Test-Path $zipPath) { Remove-Item -Force $zipPath }
Compress-Archive -Path (Join-Path $appDir "*") -DestinationPath $zipPath -CompressionLevel Optimal

Write-Host ""
Write-Host "打包完成：" -ForegroundColor Green
Write-Host "  文件夹: $appDir"
Write-Host "  压缩包: $zipPath"
Write-Host "  大小:   $([math]::Round((Get-Item $zipPath).Length / 1MB, 1)) MB"
