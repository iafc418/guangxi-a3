@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Guangxi A3 Card Game

echo ================================================
echo   广西 A 3 联机扑克 - 一键启动
echo ================================================

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未找到 Node.js，请先安装 Node.js 24 或以上版本。
  echo         下载地址: https://nodejs.org
  pause
  exit /b 1
)
echo Node 版本:
node -v

where pnpm >nul 2>nul
if errorlevel 1 (
  echo [提示] 未找到 pnpm，正在通过 corepack 启用...
  corepack enable
  corepack prepare pnpm@12.14.0 --activate
)

if not exist "node_modules" (
  echo [1/3] 首次运行，正在安装依赖（需要联网，约 1-2 分钟）...
  call pnpm install
  if errorlevel 1 (
    echo [错误] 依赖安装失败，请检查网络后重试。
    pause
    exit /b 1
  )
) else (
  echo [1/3] 依赖已存在，跳过安装。
)

echo [2/3] 构建前端...
call pnpm build
if errorlevel 1 (
  echo [错误] 构建失败。
  pause
  exit /b 1
)

echo [3/3] 启动服务器...
echo.
echo   本机打开:   http://localhost:8787
echo   局域网朋友: http://本机IP:8787  (用 ipconfig 查本机 IP)
echo.
echo   关闭此窗口即停止服务器。
echo ================================================
start "" http://localhost:8787
call pnpm start
pause
