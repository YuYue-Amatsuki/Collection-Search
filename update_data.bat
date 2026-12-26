@echo off
rem ============================================================
rem  One-click update of all SaltNet collection-site data from
rem  the game files.
rem    1) check Python deps, HCA decoder and ffmpeg
rem    2) build_catalog.py        rebuild catalog.json + WebP (cached)
rem    3) build_fonts.py          subset display fonts to WOFF2 for used glyphs
rem    4) build_voices.py         decode partner voices to MP3 (changed banks only)
rem    5) build_catalog.py --skip-images   index the voices in catalog.json
rem
rem  Usage:
rem    update_data.bat                       default game path
rem    update_data.bat D:\maimai\Package\Sinmai_Data\StreamingAssets
rem    update_data.bat --force               ignore caches, re-decode everything
rem    update_data.bat --no-open             do not open the site afterwards
rem ============================================================
chcp 65001 >nul
setlocal EnableDelayedExpansion
cd /d "%~dp0"

set "GAME_ROOT=C:\Users\24551\Saved Games\SDGB\SDGB1.60\Package\Sinmai_Data\StreamingAssets"
set "FORCE="
set "VFORCE="
set "OPEN=1"
:parse
if "%~1"=="" goto parsed
if /i "%~1"=="--force" (
    set "FORCE=--force-images"
    set "VFORCE=--force"
    shift
    goto parse
)
if /i "%~1"=="--no-open" (
    set "OPEN="
    shift
    goto parse
)
set "GAME_ROOT=%~1"
shift
goto parse
:parsed

echo.
echo ===== SaltNet collection data update =====
echo Game data: %GAME_ROOT%
if not exist "%GAME_ROOT%\A000\title" (
    echo [ERROR] A000\title not found. Point the script at Sinmai_Data\StreamingAssets.
    pause
    exit /b 1
)

echo.
echo [1/4] Checking Python and dependencies
python -c "import UnityPy, PIL" >nul 2>&1
if errorlevel 1 (
    echo Installing build dependencies UnityPy / Pillow ...
    python -m pip install -r site\tools\requirements-build.txt
    if errorlevel 1 (
        echo [ERROR] dependency installation failed
        pause
        exit /b 1
    )
)
python -c "import UnityPy, PIL; print('  UnityPy', UnityPy.__version__, '/ Pillow', PIL.__version__)"
if not exist "site\tools\hca\hca2wav.exe" (
    echo HCA decoder missing, compiling ...
    call site\tools\build_hca.bat
    if errorlevel 1 (
        echo [ERROR] HCA decoder build failed; partner voices cannot be updated
        pause
        exit /b 1
    )
)
where ffmpeg >nul 2>&1
if errorlevel 1 (
    echo   ffmpeg: not in PATH, build_voices.py will try bundled copies
) else (
    echo   ffmpeg: found in PATH
)

echo.
echo [2/5] Rebuilding catalog and images
python site\tools\build_catalog.py --data-root "%GAME_ROOT%" %FORCE%
if errorlevel 1 (
    echo [ERROR] catalog build failed
    pause
    exit /b 1
)

echo.
echo [3/5] Subsetting display fonts (WOFF2)
python site\tools\build_fonts.py
if errorlevel 1 (
    echo [WARN] font subsetting failed; existing WOFF2 fonts are kept
)

echo.
echo [4/5] Decoding partner voices
python site\tools\build_voices.py --sound-data "%GAME_ROOT%\A000\SoundData" --skip-existing %VFORCE%
if errorlevel 1 (
    echo [WARN] voice decoding failed; previously decoded clips are kept
)

echo.
echo [5/5] Indexing voices in the catalog
python site\tools\build_catalog.py --data-root "%GAME_ROOT%" --skip-images
if errorlevel 1 (
    echo [ERROR] catalog rebuild failed
    pause
    exit /b 1
)

echo.
echo ===== Update finished =====
echo catalog: site\data\catalog.json (full) + meta.json + categories\*.json (runtime)
echo images : site\assets\      voices: site\assets\partner-voice\      fonts: site\vendor\fonts\*.woff2
echo Run "git status" to review the changes before committing.
if defined OPEN (
    echo Opening site preview ...
    start "SaltNet preview" cmd /c "cd /d site && node server.mjs --open"
)
endlocal
