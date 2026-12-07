@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   SuperStar 学习助手 - Electron 桌面端
echo ============================================
if not exist "node_modules\electron\dist\electron.exe" (
  echo [1/3] 未找到 Electron 运行时，尝试从本地缓存/网络安装...
  node scripts\launch.js --install-only
  if errorlevel 1 (
    echo.
    echo 启动失败：请先执行 npm install 安装 Electron，或确认网络可用。
    pause
    exit /b 1
  )
)
echo [2/3] 启动应用...
node scripts\launch.js
if errorlevel 1 (
  echo.
  echo 应用异常退出。可查看 data\backend.log 或运行 npm run check 排查。
  pause
)