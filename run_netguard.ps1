# NetGuard Interactive PowerShell Runner
Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host "          NETGUARD: SELF-HEALING NETWORK RESILIENCE SIMULATOR" -ForegroundColor Cyan
Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host " 1. Interactive C++ Engine CLI (tick, fail, status, report)"
Write-Host " 2. Multi-Scenario Benchmark Suite (Python runner - 5 scenarios)"
Write-Host " 3. Run Scripted Demo (demo_script.txt)"
Write-Host " 4. Open Interactive Web Dashboard in Browser (http://localhost:5500)"
Write-Host " 5. Launch Spring Boot REST API + C++ Backend (http://localhost:8080)"
Write-Host " 6. Test C++ Bridge JSON Output (netguard_bridge.exe)"
Write-Host " 7. Recompile C++ Engine Binaries"
Write-Host " 8. Exit"
Write-Host "======================================================================" -ForegroundColor Cyan

$choice = Read-Host "Enter your choice (1-8)"

switch ($choice) {
    "1" {
        Write-Host "`nStarting Interactive C++ Engine CLI..." -ForegroundColor Green
        Set-Location "$PSScriptRoot\engine"
        .\netguard.exe
        Set-Location "$PSScriptRoot"
    }
    "2" {
        Write-Host "`nRunning Multi-Scenario Resilience Benchmark Suite..." -ForegroundColor Green
        python "$PSScriptRoot\run_scenarios.py"
    }
    "3" {
        Write-Host "`nExecuting Scripted Demo (demo_script.txt)..." -ForegroundColor Green
        Set-Location "$PSScriptRoot\engine"
        Get-Content demo_script.txt | .\netguard.exe
        Set-Location "$PSScriptRoot"
    }
    "4" {
        Write-Host "`nOpening NetGuard Dashboard in default browser..." -ForegroundColor Green
        Start-Process "http://localhost:5500"
    }
    "5" {
        Write-Host "`nStarting Spring Boot Backend on http://localhost:8080..." -ForegroundColor Green
        Set-Location "$PSScriptRoot\backend"
        if (Test-Path "target\netguard-backend-1.0.0.jar") {
            java -jar target\netguard-backend-1.0.0.jar
        } else {
            .\mvnw.cmd spring-boot:run
        }
        Set-Location "$PSScriptRoot"
    }
    "6" {
        Write-Host "`nTesting C++ Bridge Engine with sample command sequence..." -ForegroundColor Green
        Set-Location "$PSScriptRoot\engine"
        @"
tick 10
fail 1
tick 2
"@ | Out-File -Encoding ascii tmp_bridge.txt
        .\netguard_bridge.exe --commands-file tmp_bridge.txt
        Remove-Item tmp_bridge.txt
        Set-Location "$PSScriptRoot"
    }
    "7" {
        Write-Host "`nRebuilding NetGuard C++ Engine and Bridge..." -ForegroundColor Green
        Set-Location "$PSScriptRoot\engine"
        g++ -std=c++14 -O2 -o netguard.exe simulator.cpp topology.cpp main.cpp
        g++ -std=c++14 -O2 -o netguard_bridge.exe simulator.cpp topology.cpp bridge_main.cpp
        Write-Host "Build completed successfully." -ForegroundColor Green
        Set-Location "$PSScriptRoot"
    }
    default {
        Write-Host "Exiting."
    }
}
