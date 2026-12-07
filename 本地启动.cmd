@echo off
setlocal
cd /d "%~dp0"

rem 优先用 PATH 里的 node，其次常见安装位置（不写死某台机器）
set "NODE=node"
where node.exe >nul 2>&1 && goto NODE_OK
set "NODE="
if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
:NODE_OK
if not defined NODE goto NO_NODE

if not exist "my-keys.env" goto AFTER_ENV
for /f "usebackq eol=# tokens=1,* delims==" %%a in ("my-keys.env") do call :SETENV "%%a" "%%b"
:AFTER_ENV

echo.
echo  ==================================================
echo    GoScout  本地运行
echo  ==================================================
echo.

if defined ZHIHU_ACCESS_SECRET goto ASK_GLM
echo  知乎开放平台 Access Secret
echo  （直接回车 = 跑示例数据，不调真实检索）
set /p "ZHIHU_ACCESS_SECRET=  Secret: "
echo.

:ASK_GLM
if not defined ZHIHU_ACCESS_SECRET goto AFTER_ASK
if defined GLM_API_KEY goto AFTER_ASK
echo  智谱 GLM API Key（只用于上传产品图识别，可留空）
set /p "GLM_API_KEY=  GLM Key: "
echo.

:AFTER_ASK
if not defined PORT set "PORT=3000"

if defined ZHIHU_ACCESS_SECRET (set "MODE=真实检索（会消耗知乎额度）") else (set "MODE=示例数据（不消耗额度，不出网检索）")
if defined GLM_API_KEY (set "IMGMODE=开启（智谱 GLM-4V-Flash）") else (set "IMGMODE=关闭（上传图片会提示未配置，可继续手填）")

echo  --------------------------------------------------
echo   模式   : %MODE%
echo   识图   : %IMGMODE%
echo   地址   : http://127.0.0.1:%PORT%/
echo  --------------------------------------------------
echo.
echo   这个窗口就是服务端，别关；关掉即停止。
echo   浏览器会在 2 秒后自动打开。
echo.

rem ---------- 3.5 端口占用检查 ----------
netstat -ano | findstr /c:":%PORT%" | findstr /c:"LISTENING" >nul 2>&1
if errorlevel 1 goto PORT_FREE
echo.
echo  [!] 端口 %PORT% 已被占用。可能上一次的服务还在跑。
echo      先关掉那个窗口；或把 my-keys.env 的 PORT 改成 3001 再启动。
echo.
pause
exit /b 1
:PORT_FREE
start "" /min cmd /c "for /l %%i in (1,1,180) do (timeout /t 1 >nul & netstat -ano | findstr /c:":%PORT%" | findstr /c:"LISTENING" >nul && (start http://127.0.0.1:%PORT%/ & exit))"
set NODE_NO_WINDOWS_HIDE=1
"%NODE%" server.mjs

echo.
echo  服务已停止。
pause
exit /b 0

:SETENV
set "%~1=%~2"
goto :eof

:NO_NODE
echo.
echo  [x] 没找到 Node.js。
echo      请先安装 Node.js，或把 node.exe 所在目录加进 PATH 后重试。
echo.
pause
exit /b 1
