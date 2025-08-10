@echo off
title Email Automation Tool
echo.
echo ============================================
echo    Email Automation Tool - Simple Launcher
echo ============================================
echo.

REM Check if Node.js is installed
node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo ERROR: Node.js is not installed or not in PATH
    echo Please install Node.js from https://nodejs.org/
    pause
    exit /b 1
)

REM Check if the main script exists
if not exist "EmailBisonNEW1.js" (
    echo ERROR: EmailBisonNEW1.js not found in current directory
    echo Make sure you're running this from the correct folder
    pause
    exit /b 1
)

REM Check if node_modules exists, if not run npm install
if not exist "node_modules" (
    echo Installing dependencies...
    npm install puppeteer-core csv-parser
    if %errorlevel% neq 0 (
        echo ERROR: Failed to install dependencies
        pause
        exit /b 1
    )
    echo Dependencies installed successfully.
)

echo Node.js detected. Script ready to run.
echo.
echo INSTRUCTIONS:
echo 1. Make sure AdsPower is running
echo 2. Prepare your CSV file with email accounts
echo 3. Have your sequencer login details ready
echo.

:input
echo ============================================
echo Enter the required information:
echo ============================================

set /p profileId="AdsPower Profile ID: "
if "%profileId%"=="" (
    echo Profile ID cannot be empty!
    goto input
)

set /p csvFile="CSV File Path (drag and drop file here): "
if "%csvFile%"=="" (
    echo CSV file path cannot be empty!
    goto input
)
REM Remove quotes if present
set csvFile=%csvFile:"=%

set /p sequencerDomain="Sequencer Domain (e.g., send.slicey.ai): "
if "%sequencerDomain%"=="" (
    echo Sequencer domain cannot be empty!
    goto input
)

set /p sequencerEmail="Sequencer Email: "
if "%sequencerEmail%"=="" (
    echo Sequencer email cannot be empty!
    goto input
)

set /p sequencerPassword="Sequencer Password: "
if "%sequencerPassword%"=="" (
    echo Sequencer password cannot be empty!
    goto input
)

set /p universalPassword="Universal Email Password: "
if "%universalPassword%"=="" (
    echo Universal email password cannot be empty!
    goto input
)

REM Window title will be updated by the script to show email domain

echo.
echo ============================================
echo Starting Email Automation...
echo ============================================
echo Profile ID: %profileId%
echo CSV File: %csvFile%
echo Sequencer Domain: %sequencerDomain%
echo Sequencer Email: %sequencerEmail%
echo.

REM Run the automation
node EmailBisonNEW1.js "%profileId%" "%csvFile%" "%sequencerDomain%" "%sequencerEmail%" "%sequencerPassword%" "%universalPassword%"

echo.
echo ============================================
echo Automation completed!
echo ============================================
pause