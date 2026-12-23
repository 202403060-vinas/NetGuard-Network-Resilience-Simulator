@echo off
title NetGuard - Network Resilience Simulator
cls

:menu
echo ======================================================================
echo           NETGUARD: SELF-HEALING NETWORK RESILIENCE SIMULATOR
echo ======================================================================
echo  1. Interactive C++ Engine CLI (tick, fail, status, report)
echo  2. Multi-Scenario Benchmark Suite (Python runner - 5 scenarios)
echo  3. Run Scripted Demo (demo_script.txt)
echo  4. Open Interactive Web Dashboard in Browser (http://localhost:5500)
echo  5. Launch Spring Boot REST API + C++ Backend (http://localhost:8080)
echo  6. Test C++ Bridge JSON Output (netguard_bridge.exe)
echo  7. Recompile C++ Engine Binaries
echo  8. Exit
echo ======================================================================
set /p choice="Enter your choice (1-8): "

if "%choice%"=="1" goto cli
if "%choice%"=="2" goto scenarios
if "%choice%"=="3" goto demo
if "%choice%"=="4" goto dashboard
if "%choice%"=="5" goto backend
if "%choice%"=="6" goto bridge
if "%choice%"=="7" goto compile
if "%choice%"=="8" goto end

echo Invalid selection. Please choose 1 to 8.
pause
goto menu

:cli
cls
echo Starting Interactive C++ Engine CLI...
echo Type 'help' for command list, or try: tick 5, status, fail 1, report
cd engine
.\netguard.exe
cd ..
pause
goto menu

:scenarios
cls
echo Running Multi-Scenario Resilience Benchmark Suite...
python run_scenarios.py
pause
goto menu

:demo
cls
echo Executing Scripted Demo (demo_script.txt)...
cd engine
powershell -Command "Get-Content demo_script.txt | .\netguard.exe"
cd ..
pause
goto menu

:dashboard
cls
echo Opening NetGuard Dashboard in default browser...
start http://localhost:5500
echo Dashboard opened at http://localhost:5500
pause
goto menu

:backend
cls
echo Starting Spring Boot Backend (MongoDB + C++ bridge)...
cd backend
if exist target\netguard-backend-1.0.0.jar (
    java -jar target\netguard-backend-1.0.0.jar
) else (
    call .\mvnw.cmd spring-boot:run
)
cd ..
pause
goto menu

:bridge
cls
echo Testing C++ Bridge Engine with sample command sequence...
cd engine
powershell -Command "'tick 10`nfail 1`ntick 2' | Out-File -Encoding ascii tmp_bridge.txt; .\netguard_bridge.exe --commands-file tmp_bridge.txt; Remove-Item tmp_bridge.txt"
cd ..
pause
goto menu

:compile
cls
echo Rebuilding NetGuard C++ Engine and Bridge...
cd engine
g++ -std=c++14 -O2 -o netguard.exe simulator.cpp topology.cpp main.cpp
g++ -std=c++14 -O2 -o netguard_bridge.exe simulator.cpp topology.cpp bridge_main.cpp
echo Build completed successfully.
cd ..
pause
goto menu

:end
exit /b 0
