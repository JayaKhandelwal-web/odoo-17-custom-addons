# deploy.ps1
# Clears the Odoo asset cache and restarts the web container.
# Optional: -Module <name> runs the module update first.
#
# Examples:
#   .\deploy.ps1                      (JS/CSS change only)
#   .\deploy.ps1 -Module simply_fleet (Python or XML change)

param(
    [string]$Module = ""
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

# Find docker (fallback path from the rules)
$docker = "docker"
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    $docker = "C:\Program Files\Docker\Docker\resources\bin\docker.exe"
}
if (-not (Test-Path $docker) -and -not (Get-Command $docker -ErrorAction SilentlyContinue)) {
    Write-Host "Docker not found. Start Docker Desktop and try again." -ForegroundColor Red
    exit 1
}

# Step 1 (optional): update the module
if ($Module -ne "") {
    Write-Host "Updating module: $Module ..." -ForegroundColor Cyan
    & $docker compose exec web odoo -c /etc/odoo/odoo.conf -d odoo17 -u $Module --stop-after-init
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Module update failed. Stopping. Check the log above." -ForegroundColor Red
        exit 1
    }
}

# Step 2: clear the asset cache (old CSS/JS)
Write-Host "Clearing asset cache ..." -ForegroundColor Cyan
& $docker compose exec db psql -U odoo -d odoo17 -c "delete from ir_attachment where url like '/web/assets/%';"
if ($LASTEXITCODE -ne 0) {
    Write-Host "Cache clear failed. Stopping." -ForegroundColor Red
    exit 1
}

# Step 3: restart the web container
Write-Host "Restarting web ..." -ForegroundColor Cyan
& $docker compose restart web
if ($LASTEXITCODE -ne 0) {
    Write-Host "Restart failed." -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "Done. Open http://localhost:8069 in Incognito to check the change." -ForegroundColor Green
