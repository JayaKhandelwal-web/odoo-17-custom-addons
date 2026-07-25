/** @odoo-module **/

import { Component, useState, onWillStart, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Custom-styled Add/Edit Daily Mileage page (Simply Fleet reference look).
   Replaces the native ir.actions.act_window form for simply.fleet.mileage
   create/edit. Mirrors sf_fillup_form.js's structure. */

const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};

class SfMileageFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_mileage_form_root">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Mileage' : 'Add Mileage'"/></span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-save-btn" t-on-click="onSave">Save</button>
            <button class="sf-cancel-btn" t-on-click="onCancel">Cancel</button>
        </div>
    </div>

    <t t-if="state.loading">
        <div class="sf-card sf-form-card">
            <div class="sf-loading">Loading&#8230;</div>
        </div>
    </t>
    <t t-else="">
        <div class="sf-card sf-form-card">
            <div class="sf-mileage-top-row">
                <div class="sf-form-field sf-form-field-vehicle">
                    <label class="sf-form-label">Vehicle</label>
                    <div class="sf-dd-wrap">
                        <button type="button" class="sf-form-select sf-dd-toggle" t-on-click="onToggleVehicleDropdown">
                            <span><t t-esc="selectedVehicle ? selectedVehicle.name : 'Search vehicles'"/></span>
                        </button>
                        <t t-if="state.showVehicleDropdown">
                            <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                <div class="sf-dd-search">
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                    <input type="text" t-att-value="state.vehicleSearchText" t-on-input="onVehicleSearchInput" placeholder="Search" autofocus="autofocus"/>
                                </div>
                                <div class="sf-dd-list">
                                    <t t-foreach="filteredVehicles" t-as="v" t-key="v.id">
                                        <div class="sf-dd-item sf-dd-veh-item" t-att-class="this.isSel(v.id, state.form.vehicle_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleFromDropdown(v.id)">
                                            <div class="sf-dd-veh-info">
                                                <div class="sf-dd-veh-name"><t t-esc="v.name"/></div>
                                                <div class="sf-dd-veh-type"><t t-esc="v.type_name"/></div>
                                            </div>
                                            <span t-att-class="'sf-dd-status ' + this.vehicleStatusMeta(v).cls"><t t-esc="this.vehicleStatusMeta(v).label"/></span>
                                        </div>
                                    </t>
                                    <t t-if="filteredVehicles.length === 0">
                                        <div class="sf-dd-empty">No matches</div>
                                    </t>
                                </div>
                            </div>
                        </t>
                    </div>
                    <t t-if="state.attemptedSave and !state.form.vehicle_id">
                        <div class="sf-required-msg">This is required</div>
                    </t>
                </div>

                <t t-if="state.form.vehicle_id">
                    <div class="sf-form-field sf-form-field-vehicle">
                        <label class="sf-form-label">Entered By
                            <span class="sf-info-icon-wrap" t-on-mouseenter="onInfoIconEnter" t-on-mouseleave="onInfoIconLeave">
                                <i class="fa fa-info-circle sf-info-icon"/>
                            </span>
                        </label>
                        <select class="sf-form-select" t-att-class="state.attemptedSave and !state.form.driver_id ? 'sf-input-invalid' : ''" t-on-change="(ev) => this.onField('driver_id', ev.target.value)">
                            <option value="">Select driver</option>
                            <t t-foreach="state.drivers" t-as="d" t-key="d.id">
                                <option t-att-value="d.id" t-att-selected="this.isSel(d.id, state.form.driver_id)"><t t-esc="d.name"/></option>
                            </t>
                        </select>
                        <t t-if="state.attemptedSave and !state.form.driver_id">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>
                </t>
            </div>

            <t t-if="state.form.vehicle_id">
                <div class="sf-form-field sf-form-field-vehicle">
                    <label class="sf-form-label">Date</label>
                    <input class="sf-form-input" type="date" t-att-value="state.form.date" t-on-change="(ev) => this.onField('date', ev.target.value)"/>
                </div>

                <div class="sf-mileage-odo-row">
                    <div class="sf-form-field sf-form-field-vehicle">
                        <label class="sf-form-label">Starting Odo</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" t-att-class="((state.attemptedSave and !state.form.showDistanceInput and !state.form.start_km) or startOdoConflictMessage) ? 'sf-input-invalid' : ''" type="number" placeholder="Starting Odo" t-att-value="state.form.start_km" t-att-disabled="state.form.showDistanceInput" t-on-input="(ev) => this.onField('start_km', ev.target.value)"/>
                            <span class="sf-input-suffix">Km</span>
                        </div>
                        <t t-if="lastOdoHint">
                            <div class="sf-task-recurring-hint" style="margin-left:0;"><t t-esc="lastOdoHint"/></div>
                        </t>
                        <t t-if="showHighStartOdoWarning">
                            <div class="sf-required-msg">Unusually high odometer reading detected. Kindly validate for accuracy.</div>
                        </t>
                        <t t-if="state.attemptedSave and !state.form.showDistanceInput and !state.form.start_km">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                        <t t-if="startOdoConflictMessage">
                            <div class="sf-required-msg"><t t-esc="startOdoConflictMessage"/></div>
                        </t>
                    </div>
                    <div class="sf-form-field sf-form-field-vehicle">
                        <label class="sf-form-label">Ending Odo</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" t-att-class="odometerConflictMessage ? 'sf-input-invalid' : ''" type="number" placeholder="Ending Odo" t-att-value="state.form.end_km" t-att-disabled="state.form.showDistanceInput" t-on-input="(ev) => this.onField('end_km', ev.target.value)"/>
                            <span class="sf-input-suffix">Km</span>
                        </div>
                        <t t-if="odometerConflictMessage">
                            <div class="sf-required-msg"><t t-esc="odometerConflictMessage"/></div>
                        </t>
                    </div>
                    <label class="sf-mf-checkbox-row2">
                        <input type="checkbox" t-att-checked="state.form.showDistanceInput" t-on-change="onToggleDistanceMode"/>
                        Enter total distance driven
                    </label>
                </div>

                <t t-if="state.form.showDistanceInput">
                    <div class="sf-form-field sf-form-field-vehicle">
                        <label class="sf-form-label">Distance</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.distance ? 'sf-input-invalid' : ''" type="number" placeholder="Distance" t-att-value="state.form.distance" t-on-input="onDistanceChange"/>
                            <span class="sf-input-suffix">Km</span>
                        </div>
                        <t t-if="state.attemptedSave and !state.form.distance">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>
                </t>

                <div class="sf-form-field sf-mileage-comments-field">
                    <label class="sf-form-label">Comments</label>
                    <textarea class="sf-form-textarea" placeholder="Comments" t-on-input="(ev) => this.onField('comments', ev.target.value)"><t t-esc="state.form.comments"/></textarea>
                </div>
            </t>
        </div>
    </t>

    <!-- Rendered with position:fixed (viewport-relative) rather than the
         CSS ::after/data-tooltip approach — the Entered By field sits at
         the very top of .sf-form-card, which is a scroll container
         (overflow-y: auto), so a tooltip positioned above the icon via
         bottom:100% gets clipped by that container's own top edge. -->
    <t t-if="state.tooltipVisible">
        <div class="sf-sf-tooltip-fixed" t-att-style="tooltipStyle">
            This list contains all the users assigned to this vehicle + all the admins in the organization
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap")) {
                this.state.showVehicleDropdown = false;
            }
        });

        const params = this.props.action && this.props.action.params || {};
        this.state = useState({
            loading: true,
            resId: params.resId || false,
            vehicles: [],
            drivers: [],
            showVehicleDropdown: false,
            vehicleSearchText: "",
            attemptedSave: false,
            tooltipVisible: false,
            tooltipTop: 0,
            tooltipLeft: 0,
            form: {
                vehicle_id: "",
                driver_id: "",
                date: this._todayLocal(),
                start_km: "",
                end_km: "",
                comments: "",
                showDistanceInput: false,
                distance: "",
                lastOdoValue: null,
                lastOdoDate: "",
                lastOdoSource: "",
            },
        });

        onWillStart(async () => { await this._load(); });
    }

    _todayLocal() {
        const d = new Date();
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        return d.toISOString().slice(0, 10);
    }

    async _load() {
        const [vehicles, drivers] = await Promise.all([
            this.orm.searchRead(
                "simply.fleet.vehicle",
                [],
                ["id", "name", "vehicle_type_id", "state", "driver_id", "initial_odometer"],
                { limit: 0, context: { active_test: false } }
            ),
            this.orm.searchRead("hr.employee", [["job_title", "ilike", "driver"]], ["id", "name"], { limit: 0 }),
        ]);
        this.state.vehicles = vehicles.map(v => ({
            ...v,
            type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
        }));
        this.state.drivers = drivers;

        if (this.state.resId) {
            const [rec] = await this.orm.read("simply.fleet.mileage", [this.state.resId], [
                "vehicle_id", "driver_id", "date", "start_km", "end_km", "comments",
            ]);
            Object.assign(this.state.form, {
                vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : "",
                driver_id: Array.isArray(rec.driver_id) ? rec.driver_id[0] : "",
                date: rec.date || this.state.form.date,
                start_km: rec.start_km || "",
                end_km: rec.end_km || "",
                comments: rec.comments || "",
            });
        }

        this.state.loading = false;
    }

    isSel(id, formVal) { return String(id) === String(formVal); }

    get selectedVehicle() {
        return this.state.vehicles.find(v => this.isSel(v.id, this.state.form.vehicle_id));
    }
    get filteredVehicles() {
        const kw = (this.state.vehicleSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.vehicles;
        return this.state.vehicles.filter(v => (v.name || "").toLowerCase().includes(kw));
    }
    vehicleStatusMeta(v) { return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active; }

    get lastOdoHint() {
        if (this.state.form.lastOdoValue === null) return "";
        const val = this.state.form.lastOdoValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        if (!this.state.form.lastOdoDate) return "No previous odometer recorded for this vehicle.";
        return "Last Odo: " + val + " Km (Dt: " + this.state.form.lastOdoDate + ")";
    }
    /* Starting Odo must not go behind the vehicle's last known reading —
       mirrors the same "can't enter a lower value" check already surfaced
       on the Fill-up form's Odometer field. */
    get startOdoConflictMessage() {
        if (!this.state.form.lastOdoDate) return "";
        if (this.state.form.start_km === "") return "";
        const start = parseFloat(this.state.form.start_km) || 0;
        if (start >= this.state.form.lastOdoValue) return "";
        const val = this.state.form.lastOdoValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return "You cannot enter " + Math.round(start) + ". A record with " +
            val + " exists on " + this.state.form.lastOdoDate + " in " + this.state.form.lastOdoSource + ".";
    }
    /* Non-blocking heads-up (unlike startOdoConflictMessage, which blocks
       Save) whenever Starting Odo is entered above the last known reading
       at all — asks the user to double-check before saving. */
    get showHighStartOdoWarning() {
        if (this.state.form.lastOdoValue === null) return false;
        if (this.state.form.start_km === "") return false;
        const start = parseFloat(this.state.form.start_km) || 0;
        return start > this.state.form.lastOdoValue;
    }
    get odometerConflictMessage() {
        const start = parseFloat(this.state.form.start_km) || 0;
        const end = parseFloat(this.state.form.end_km) || 0;
        if (!end || !start) return "";
        if (end < start) return "Ending Odo must be greater than or equal to Starting Odo";
        return "";
    }

    onField(key, value) { this.state.form[key] = value; }

    /* "Enter total distance driven" toggle: freezes Starting/Ending Odo
       empty and disabled (submitted as start_km=0, end_km=distance on
       Save — see onSave) so the user can log a trip's distance directly
       when they don't know the exact odometer readings. */
    onToggleDistanceMode(ev) {
        this.state.form.showDistanceInput = ev.target.checked;
        if (this.state.form.showDistanceInput) {
            this.state.form.start_km = "";
            this.state.form.end_km = "";
            this.state.form.distance = "";
        }
    }
    onDistanceChange(ev) {
        this.state.form.distance = ev.target.value;
    }

    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleDropdown = !this.state.showVehicleDropdown;
        this.state.vehicleSearchText = "";
    }
    onVehicleSearchInput(ev) { this.state.vehicleSearchText = ev.target.value; }

    onInfoIconEnter(ev) {
        const rect = ev.currentTarget.getBoundingClientRect();
        this.state.tooltipTop = rect.top;
        this.state.tooltipLeft = rect.left;
        this.state.tooltipVisible = true;
    }
    onInfoIconLeave() {
        this.state.tooltipVisible = false;
    }
    get tooltipStyle() {
        return "left:" + this.state.tooltipLeft + "px; bottom:" + (window.innerHeight - this.state.tooltipTop + 9) + "px;";
    }

    /* Mirrors mileage.py's _onchange_vehicle_id: default driver from the
       vehicle's assigned driver, and starting odometer from the last known
       reading (previous mileage entry, else last fuel log, else initial). */
    async onSelectVehicleFromDropdown(id) {
        this.state.form.vehicle_id = id;
        this.state.showVehicleDropdown = false;
        await this._recomputeDefaults();
    }

    /* Starting Odo is left for the user to type in — only the "Last Odo"
       hint is pre-computed, as a reference for what they probably should
       enter (matches the reference app: the field itself stays empty). */
    async _recomputeDefaults() {
        const vehicle = this.selectedVehicle;
        if (!vehicle) return;
        this.state.form.driver_id = Array.isArray(vehicle.driver_id) ? vehicle.driver_id[0] : "";

        const domain = [["vehicle_id", "=", parseInt(this.state.form.vehicle_id)]];
        if (this.state.resId) domain.push(["id", "!=", this.state.resId]);
        const lastEntry = await this.orm.searchRead(
            "simply.fleet.mileage", domain, ["end_km", "date"], { order: "date desc, id desc", limit: 1 }
        );
        if (lastEntry.length) {
            this.state.form.lastOdoValue = lastEntry[0].end_km;
            this.state.form.lastOdoDate = this._formatDatePart(lastEntry[0].date);
            this.state.form.lastOdoSource = "Daily Mileage";
            return;
        }
        const lastFuelLog = await this.orm.searchRead(
            "simply.fleet.fuel.log",
            [["vehicle_id", "=", parseInt(this.state.form.vehicle_id)]],
            ["odometer", "datetime"], { order: "datetime desc", limit: 1 }
        );
        if (lastFuelLog.length) {
            this.state.form.lastOdoSource = "Fill-ups";
            this.state.form.lastOdoValue = lastFuelLog[0].odometer;
            this.state.form.lastOdoDate = this._formatDatePart((lastFuelLog[0].datetime || "").slice(0, 10));
        } else {
            this.state.form.lastOdoValue = vehicle.initial_odometer || 0;
            this.state.form.lastOdoDate = "";
        }
    }

    _formatDatePart(dateStr) {
        if (!dateStr) return "";
        const [y, m, d] = dateStr.split("-").map(Number);
        const dt = new Date(y, m - 1, d);
        if (isNaN(dt)) return "";
        return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }

    async onCancel() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_mileage_shell" });
    }

    async onSave() {
        this.state.attemptedSave = true;
        const f = this.state.form;
        if (!f.vehicle_id) return;
        if (!f.driver_id) return;
        if (!f.showDistanceInput && !parseFloat(f.start_km)) return;
        if (f.showDistanceInput && !parseFloat(f.distance)) return;
        if (this.startOdoConflictMessage) return;
        if (this.odometerConflictMessage) return;

        const vals = {
            vehicle_id: parseInt(f.vehicle_id),
            driver_id: f.driver_id ? parseInt(f.driver_id) : false,
            date: f.date || false,
            start_km: f.showDistanceInput ? 0 : (parseFloat(f.start_km) || 0),
            end_km: f.showDistanceInput ? (parseFloat(f.distance) || 0) : (parseFloat(f.end_km) || 0),
            comments: f.comments || false,
        };

        let resId = this.state.resId;
        const isNew = !resId;
        if (resId) {
            await this.orm.write("simply.fleet.mileage", [resId], vals);
        } else {
            const created = await this.orm.create("simply.fleet.mileage", [vals]);
            resId = created[0];
        }

        const closeNotif = this.notification.add(
            isNew ? "Daily Mileage added successfully" : "Daily Mileage updated successfully",
            { type: "success", sticky: false }
        );
        /* Defensive against the close handle's exact shape — some Odoo
           versions return a plain function, others an object with a
           .close() method. Whichever it turns out to be, the previous
           version's bare setTimeout(closeNotif, ms) silently failed to
           invoke it correctly, so the toast sat at Odoo's own (much
           longer, ~20s) default dismiss time instead. */
        setTimeout(() => {
            try {
                if (typeof closeNotif === "function") closeNotif();
                else if (closeNotif && typeof closeNotif.close === "function") closeNotif.close();
            } catch (e) { /* no-op */ }
        }, 2000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_mileage_shell" });
    }
}

registry.category("actions").add("sf_mileage_form", SfMileageFormView);
