# SuperStar 学习助手 — 后端环境安装脚本
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "Python:"
python --version
if ($LASTEXITCODE -ne 0) {
    Write-Host "未找到 Python，请安装 Python 3.10+ 并勾选 Add to PATH。" -ForegroundColor Red
    exit 1
}

$venv = Join-Path $root ".venv"
if (-not (Test-Path $venv)) {
    Write-Host "创建虚拟环境 .venv ..."
    python -m venv $venv
}

$python = Join-Path $venv "Scripts\python.exe"
if (-not (Test-Path $python)) {
    Write-Host "虚拟环境创建失败。" -ForegroundColor Red
    exit 1
}

Write-Host "安装后端依赖..."
& $python -m pip install --upgrade pip
& $python -m pip install -r (Join-Path $root "backend\requirements.txt")
if ($LASTEXITCODE -ne 0) {
    Write-Host "依赖安装失败，请检查网络或代理。" -ForegroundColor Red
    exit 1
}

Write-Host "执行后端离线测试..."
& $python (Join-Path $root "tests\test_server.py")
& $python (Join-Path $root "tests\test_engine.py")
if ($LASTEXITCODE -ne 0) {
    Write-Host "测试失败。" -ForegroundColor Red
    exit 1
}

Write-Host "后端环境已就绪。运行 npm start 或 start.bat 启动应用。" -ForegroundColor Green