# Restart Odoo Script for Windows

Write-Host "Starting Odoo restart process..." -ForegroundColor Green

# Step 1: Stop Docker containers
Write-Host "`n[1/4] Stopping Docker containers..." -ForegroundColor Yellow
docker-compose down

# Step 2: Wait for Docker to settle
Write-Host "`n[2/4] Waiting for system to settle (15 seconds)..." -ForegroundColor Yellow
Start-Sleep -Seconds 15

# Step 3: Start Docker containers fresh
Write-Host "`n[3/4] Starting Docker containers..." -ForegroundColor Yellow
docker-compose up -d

# Step 4: Wait for Odoo to be ready
Write-Host "`n[4/4] Waiting for Odoo to start (30 seconds)..." -ForegroundColor Yellow
Start-Sleep -Seconds 30

# Final message
Write-Host "`n✅ Odoo is restarting!" -ForegroundColor Green
Write-Host "Access it at: http://localhost:8069" -ForegroundColor Cyan
Write-Host "`nRefresh your browser with Ctrl+Shift+R to clear cache and load the latest changes." -ForegroundColor Cyan
