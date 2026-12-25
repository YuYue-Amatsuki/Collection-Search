@echo off
rem Build site/tools/hca/hca2wav.exe with the Visual Studio Build Tools compiler.
rem clhca.c / clhca.h / clhca_data.h come from vgmstream (https://github.com/vgmstream/vgmstream,
rem src/coding/libs). hca2wav.c is a small driver that decodes every HCA stream in an AFS2 .awb.
chcp 65001 >nul
setlocal
set "VCVARS=%ProgramFiles(x86)%\Microsoft Visual Studio\2019\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
if not exist "%VCVARS%" (
  for /f "delims=" %%i in ('dir /b /s "%ProgramFiles(x86)%\Microsoft Visual Studio\*\*BuildTools\VC\Auxiliary\Build\vcvars64.bat" 2^>nul') do set "VCVARS=%%i"
)
if not exist "%VCVARS%" (
  echo [ERROR] vcvars64.bat not found. Install "Desktop development with C++" (MSVC Build Tools).
  exit /b 1
)
call "%VCVARS%" >nul
cd /d "%~dp0hca"
cl /nologo /O2 /std:c11 /TC /W0 /D_CRT_SECURE_NO_WARNINGS clhca.c hca2wav.c /Fe:hca2wav.exe
if errorlevel 1 exit /b 1
del /q clhca.obj hca2wav.obj >nul 2>&1
echo Built %CD%\hca2wav.exe
