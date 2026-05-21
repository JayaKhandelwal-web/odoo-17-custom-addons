# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is an **Odoo 17 custom addons** repository. The primary module under active development is **`simply_fleet`** — a vehicle fleet management system. The live Odoo instance runs via Docker on **localhost:8069** from the project root (`C:\Users\windows\Desktop\Antigravity\` on Windows).

**Team:**
- Team Leader: annapurna0026-dev
- Developers: naman7077-dev, RajaKumar829891, Rituraj200221

**GitHub repo:** `naman7077-dev/odoo-17-custom-addons`

---

## Docker / Runtime Commands

```bash
# Start Odoo
docker compose up -d

# Restart Odoo web container (after model/view changes)
docker compose restart web

# View live logs
docker compose logs -f web

# Stop everything
docker compose down
```

The `addons/` folder is bind-mounted into the container at `/mnt/extra-addons`. After any Python model change, the container must be restarted and the module updated in Odoo (`-u simply_fleet`).

To update a module from the command line:
```bash
docker compose exec web odoo -c /etc/odoo/odoo.conf -u simply_fleet --stop-after-init
```

---

## Git / Branch Workflow

The default working branch is `claude/awesome-bartik-2ea7dc`. Feature branches follow the pattern `feature/<description>`.

The **`base`** branch is the main integration branch — `auto-deploy.sh` watches it and auto-restarts Docker on new commits. The GitHub Actions workflow (`.github/workflows/auto-merge.yml`) auto-merges non-claude branches into `claude/awesome-bartik-2ea7dc`.

```bash
# Daily sync
git pull origin base

# Push a feature branch
git checkout -b feature/<name>
git push -u origin feature/<name>
```

---

## simply_fleet Module Architecture

**Location:** `addons/simply_fleet/`

### Core Models (`models/`)

| File | Model(s) | Purpose |
|------|----------|---------|
| `vehicle.py` | `simply.fleet.vehicle`, `VehicleType`, `VehicleGroup` | Central model — vehicle info, fuel type, dual_fuel toggle, helper/driver assignment, odometer |
| `fuel_log.py` | `simply.fleet.fuel.log` | Fuel fill records; dual-fuel-aware (reads `is_dual_fuel_vehicle` from vehicle) |
| `document.py` | `simply.fleet.document`, `DocumentName`, `IssuingAuthority`, `DocumentReminder` | Vehicle documents with expiry tracking and automated reminders |
| `vehicle_service.py` | `simply.fleet.vehicle.service`, `VehicleServiceLine` | Service/maintenance records with task lines, parts/labour costs, photo attachments |
| `service_task.py` | `simply.fleet.service.task` | Catalogue of service task types |
| `service_template.py` | `simply.fleet.service.template` | Template bundles of service tasks |
| `service_station.py` | `simply.fleet.service.station` | Service station/garage master data |
| `inspection.py` | `simply.fleet.vehicle.inspection`, inspection lines/schedule/template | Vehicle inspection workflow (draft → in_progress → completed/failed) |
| `work_order.py` | Work order model | Inspection-based work orders with parts management |
| `battery.py` / `tyre.py` | Battery and tyre tracking | Component lifecycle tracking |
| `hr_extend.py` | Extends `hr.employee` | Adds `is_fleet_manager` flag |
| `fleet_manager_assignment.py` | Fleet manager ↔ vehicle group assignment | |
| `ir_attachment_compress.py` | Overrides `ir.attachment` | Auto-compresses image uploads |
| `odometer_photo_viewer.py` | `simply.fleet.odometer.photo.viewer` | Stores odometer photos linked to fuel logs |
| `task_photo_wizard.py` | `simply.fleet.task.photo.wizard` | Wizard to upload photos to service line tasks |
| `barcode_wizard.py` | Barcode scan wizard | |

### Security Model

Two groups defined in `security/simply_fleet_security.xml`:
- **User** (`group_simply_fleet_user`): read-only on vehicles, read-only on fuel logs
- **Manager** (`group_simply_fleet_manager`): full CRUD on vehicles, fuel logs, documents, etc.

Access rules are in `security/ir.model.access.csv`.

### Views (`views/`)

- `simply_fleet_views.xml` — main vehicle form/tree/kanban + fuel log form (includes dual-fuel alert banner)
- `vehicle_mobile_views.xml` — mobile kanban for vehicles
- `fuel_log_mobile_views.xml` — mobile kanban for fuel logs
- `simply_fleet_menus.xml` — all menus and window actions (also contains inspection views)
- `vehicle_service_views.xml` — service log form/tree
- `odometer_photo_viewer_views.xml` / `task_photo_wizard_views.xml` — photo upload wizards

### Static Assets (`static/src/`)

| File | Purpose |
|------|---------|
| `css/mobile_styles.css` | Mobile kanban styles for Documents, Vehicles, Fuel Logs |
| `css/service_styles.css` | Service module styles |
| `css/vehicle_kanban.css` | Vehicle kanban card styles |
| `css/inspection_kanban.css` | Inspection kanban card styles |
| `js/vehicle_form_ui.js` | Injects a floating "Discard" proxy button in all form views (global) |
| `js/barcode_handler.js` | Barcode scanning integration |
| `js/odometer_upload.js` | Odometer photo upload JS |
| `js/mobile_view.js` | Mobile view switching logic |

`vehicle_form_ui.js` uses vanilla JS (no OWL) — it observes DOM mutations to inject a fixed-position Discard button. Loaded via `web.assets_backend`.

### Key Design Patterns

**Dual Fuel:** `vehicle.dual_fuel` (Boolean toggle) controls visibility of `fuel_type_secondary`. The fuel log model has `is_dual_fuel_vehicle` (computed from vehicle) and shows an info banner when the vehicle is dual-fuel, allowing per-fill fuel type selection.

**Fleet Manager check:** `fuel_log.is_fleet_manager` is a computed invisible field used inside view `invisible=` expressions for readonly logic. Never rely on Python-side `is_fleet_manager` for security — use record rules and groups.

**Mobile views:** Odoo 17 does not natively switch views by device. Mobile kanban views are separate view records registered in the manifest. View switching between mobile/desktop is handled by `mobile_view.js`.

**Post-init hook:** `hooks.py` seeds `simply.fleet.document.name` and `simply.fleet.issuing.authority` from existing document data, and creates default transaction types.

**Image compression:** `ir_attachment_compress.py` overrides `ir.attachment.create()` to compress images >200 KB automatically.

---

## Other Active Addons

- **`dark_mode_knk`** — Dark mode theme. Its `control_buttons.css` was customised to restyle Save/Discard buttons globally.
- **`zk_iclock_attendance`** — ZKTeco biometric attendance integration.
- **`fleet_booking`** — Vehicle booking/reservation module.
- **`simply_fleet_dashboard`** / **`simply_fleet_performance_addon`** — Reporting/analytics addons for simply_fleet.

---

## Applying Module Changes in Odoo

After editing Python models or XML views:
1. `docker compose restart web` — for view-only XML changes
2. Use Odoo's **Settings → Activate Developer Mode → Update Apps** for model changes, or run:
   ```bash
   docker compose exec web odoo -c /etc/odoo/odoo.conf -u simply_fleet --stop-after-init
   ```
3. Clear browser cache if JS/CSS assets are not updating.

After adding a new model, you **must** add an access rule row in `security/ir.model.access.csv` and restart.
