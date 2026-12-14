# CLAUDE.md

Rules for Claude in this repo. Read these first, every chat.

---

## 1. HOW TO WORK

1. Work only on the module or screen I name. Do not start the next one. Stop and wait.
2. If my request is unclear, ask one short question before building. Do not guess.
3. Before any change, commit what exists so I can undo with one command.
4. Do every item I list. At the end, give a numbered list: done / not done for each item.
5. Never say "done" until verified. If you could not verify, say so.
6. Do not touch modules I did not name. simply_fleet and transporters are separate.
7. Reuse existing patterns from earlier modules (bottom sheet, search box, banner, dropdown, header, icons). Search the code and copy them. Do not invent new ones.
8. Reply short. Explain only if I ask.

---

## 2. ENVIRONMENT

- Repo root: `C:\Users\windows\Desktop\Claude`. Edit only under `addons/`.
- Docker project root is this repo root (NOT Antigravity). Containers: `claude-web-1`, `claude-db-1`.
- Odoo: http://localhost:8069, database `odoo17`. If another database opens, stop and tell me.
- If docker is not found, use `C:\Program Files\Docker\Docker\resources\bin\docker.exe`.
- Keep 10 GB free on C:. Ask before any big download or install.

---

## 3. DEPLOY after every change

- **JS/CSS only:**
  ```
  docker compose exec db psql -U odoo -d odoo17 -c "delete from ir_attachment where url like '/web/assets/%';"
  docker compose restart web
  ```
- **Python or XML change:**
  ```
  docker compose exec web odoo -c /etc/odoo/odoo.conf -d odoo17 -u <module> --stop-after-init
  ```
  then run the cache clear and restart above.
- A plain restart is not enough: Odoo caches old CSS/JS. Tell me to check in Incognito.

---

## 4. VERIFY before "done"

- Confirm the new code is really served. Check the log for errors. Check every item I listed, one by one.
- After editing an OWL XML template inside a `.js` file, validate it with a real XML parser (Python `xml.etree.ElementTree.fromstring`). Counting tags is not enough.
- Do not click around in Chrome to test unless I ask. I review in my own browser.

---

## 5. DESIGN RULES (always apply)

- Mobile changes must never change the desktop view. New mobile elements are hidden by default and shown only in mobile (`.sf-mob-only` for Simply Fleet).
- Every bottom sheet is draggable, opens in the middle, can drag to full, and has no blank white area below the list.
- Every search box shows a cross when typing. The cross only clears text, never closes the sheet.
- Placeholder floats to the box border when typing. No second label inside the box.
- Dropdowns look like the Transaction Type dropdown in Fill-ups.
- Errors: red, below the box.
- Messages (saved / deleted / error): full-width black banner at the bottom.
- Number fields: no up/down arrows. Units (km, ltr, INR) appear only after typing, with no background.
- Time picker: use the clock style already built.
- Delete icon: white icon, same as other modules.
- Simply Fleet ticks are `#14325c`. Transporters ticks and accents are orange.
- Transporters: no gap above the header or below the footer. Header and footer are fixed. Lines are `#d1d5db`. Icons come with text.
- Vehicle icon, All assets / All groups bar, menu icon and filter icon are the same in every module.
- Hamburger must not overlap the back arrow.
- Mobile visual or structural tweaks: apply to all simply_fleet mobile pages, not only the one I named.

---

## 6. COPYING A REAL APP OR WEBSITE

- Use the real app's own resources (colours, sizes, layouts, text), not only screenshots.
- Click every element yourself and write down what happens, then build it.
- Compare layout, colours, sizes, icons, hover, click, dropdowns, errors, empty and saved states.
- One screen at a time. At the end, list what is still different. Do not say "same" unless compared.

---

## 7. GIT

- Commit before and after each change. Short message: module + what changed.
- **simply_fleet:** push to my branch. Do not merge into `base` unless I say so.
- **transporters:** when I say "push", push the transporters branch AND merge only the `addons/transporters` module into `base`. Never include simply_fleet files.
- After pushing, run `git log -1` and tell me the branch and commit.
- Other people also edit this repo. Run `git status` before trusting an old assumption.
- Team: Team Leader annapurna0026-dev. Developers naman7077-dev, RajaKumar829891, Rituraj200221. GitHub repo `naman7077-dev/odoo-17-custom-addons`.

---

## 8. DAILY SUMMARY

- When I ask for a "work update": about 10 short bullets, format `Module - what changed`. No explanation.

---

## 9. DO NOT

- Do not store real passwords or keys.
- Do not install big tools without asking and stating the size.
- Do not run jobs that may fill the disk.

---

## 10. PROJECT REFERENCE (kept from the old CLAUDE.md)

### Docker commands
```
docker compose up -d
docker compose restart web
docker compose logs -f web
docker compose down
```
The `addons/` folder is mounted into the container at `/mnt/extra-addons`.

### simply_fleet architecture

**Location:** `addons/simply_fleet/`

| File | Model(s) | Purpose |
|------|----------|---------|
| `vehicle.py` | `simply.fleet.vehicle`, `VehicleType`, `VehicleGroup` | Vehicle info, fuel type, dual_fuel toggle, helper/driver, odometer |
| `fuel_log.py` | `simply.fleet.fuel.log` | Fuel fill records; dual-fuel aware |
| `document.py` | `simply.fleet.document`, `DocumentName`, `IssuingAuthority`, `DocumentReminder` | Vehicle documents, expiry, reminders |
| `vehicle_service.py` | `simply.fleet.vehicle.service`, `VehicleServiceLine` | Service records, task lines, parts/labour, photos |
| `service_task.py` | `simply.fleet.service.task` | Service task catalogue |
| `service_template.py` | `simply.fleet.service.template` | Template bundles of service tasks |
| `service_station.py` | `simply.fleet.service.station` | Service station master data |
| `inspection.py` | inspection models | Inspection workflow (draft → in_progress → completed/failed) |
| `work_order.py` | Work order model | Inspection-based work orders with parts |
| `battery.py` / `tyre.py` | Battery and tyre tracking | Component lifecycle |
| `hr_extend.py` | Extends `hr.employee` | `is_fleet_manager` flag |
| `fleet_manager_assignment.py` | Fleet manager ↔ vehicle group | |
| `ir_attachment_compress.py` | Overrides `ir.attachment` | Compresses images >200 KB |
| `odometer_photo_viewer.py` | `simply.fleet.odometer.photo.viewer` | Odometer photos linked to fuel logs |
| `task_photo_wizard.py` | `simply.fleet.task.photo.wizard` | Photo upload for service line tasks |
| `barcode_wizard.py` | Barcode scan wizard | |

**Security:** groups in `security/simply_fleet_security.xml` (User: read-only; Manager: full CRUD). Access rules in `security/ir.model.access.csv`. After adding a new model you MUST add an access row there and restart.

**Views:** `simply_fleet_views.xml`, `vehicle_mobile_views.xml`, `fuel_log_mobile_views.xml`, `simply_fleet_menus.xml`, `vehicle_service_views.xml`, `odometer_photo_viewer_views.xml`, `task_photo_wizard_views.xml`.

**Static assets (`static/src/`):** `css/mobile_styles.css`, `css/service_styles.css`, `css/vehicle_kanban.css`, `css/inspection_kanban.css`, `js/vehicle_form_ui.js` (floating Discard button, vanilla JS, loaded in `web.assets_backend`), `js/barcode_handler.js`, `js/odometer_upload.js`, `js/mobile_view.js`.

**Key patterns:**
- Dual fuel: `vehicle.dual_fuel` controls `fuel_type_secondary`. Fuel log shows a banner when the vehicle is dual-fuel.
- Fleet manager check: `fuel_log.is_fleet_manager` is for view `invisible=` logic only. Never rely on it for security. Use record rules and groups.
- Mobile views: Odoo 17 does not switch views by device. Separate mobile view records are registered in the manifest; `mobile_view.js` switches them.
- `hooks.py` seeds document names and issuing authorities, and creates default transaction types.

### Other active addons
- `dark_mode_knk` (dark theme; `control_buttons.css` restyles Save/Discard)
- `zk_iclock_attendance` (ZKTeco attendance)
- `fleet_booking` (vehicle booking)
- `simply_fleet_dashboard` / `simply_fleet_performance_addon` (reporting)
- `transporters` (see the Transporters rules in section 5 and section 7)
