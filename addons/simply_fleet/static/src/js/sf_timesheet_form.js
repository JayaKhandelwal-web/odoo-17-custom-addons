/** @odoo-module **/

import { Component, useState, useRef, onWillStart, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Custom-styled Add/Edit Daily Timesheet page (Simply Fleet reference look).
   Replaces the native ir.actions.act_window form for
   simply.fleet.daily.timesheet create/edit. Mirrors sf_mileage_form.js's
   structure. Matches the reference app exactly: only "Asset" is shown until
   a vehicle is picked, at which point Driver/Operator (defaulted to the
   current user, like sf_trip_form.js's "Trip By" default), Date, Time and
   Attachments reveal themselves. */

const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};

const SF_CAL_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function sfCalYearOptions() {
    /* Future dates are not allowed (like the reference app), so years stop at the current one. */
    const years = [];
    const cur = new Date().getFullYear();
    for (let y = cur - 10; y <= cur; y++) years.push(y);
    return years;
}
const SF_FILE_ACCEPT = "image/*, .doc, .docx, .pdf";
function sfIso(y, m, d) {
    return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

let _attachSeq = 1;

class SfTimesheetFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_timesheet_form_root">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Timesheet' : 'Add Timesheet'"/></span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-save-btn" t-att-disabled="!state.form.vehicle_id" t-on-click="onSave">Save</button>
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
                    <label class="sf-form-label">Asset</label>
                    <div class="sf-dd-wrap">
                        <button type="button" class="sf-form-select sf-dd-toggle" t-on-click="onToggleVehicleDropdown">
                            <span><t t-esc="selectedVehicle ? selectedVehicle.name : 'Search vehicles'"/></span>
                        </button>
                        <t t-if="state.showVehicleDropdown">
                            <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                <div class="sf-dd-search">
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                    <input type="text" t-att-value="state.vehicleSearchText" t-on-input="onVehicleSearchInput" placeholder="Search" autofocus="autofocus"/>
                                    <t t-if="state.vehicleSearchText">
                                        <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearVehicleSearch" aria-label="Clear search">&#10005;</button>
                                    </t>
                                </div>
                                <div class="sf-dd-group-head">
                                    <span class="sf-dd-group-chip">Vehicles</span>
                                    <div class="sf-dd-group-note">Small Equipment isn't supported on this screen.</div>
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
                        <label class="sf-form-label">Driver/Operator</label>
                        <div class="sf-dd-wrap">
                            <button type="button" class="sf-form-select sf-dd-toggle" t-att-class="state.attemptedSave and !state.form.employee_id ? 'sf-input-invalid' : ''" t-on-click="onToggleDriverDropdown">
                                <span><t t-esc="selectedDriver ? selectedDriver.name : 'Select driver/operator'"/></span>
                            </button>
                            <t t-if="state.showDriverDropdown">
                                <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                    <div class="sf-dd-search">
                                        <input type="text" t-att-value="state.driverSearchText" t-on-input="onDriverSearchInput" placeholder="Search" autofocus="autofocus"/>
                                        <t t-if="state.driverSearchText">
                                            <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearDriverSearch" aria-label="Clear search">&#10005;</button>
                                        </t>
                                    </div>
                                    <div class="sf-dd-list">
                                        <t t-foreach="filteredDrivers" t-as="e" t-key="e.id">
                                            <div class="sf-dd-item" t-att-class="this.isSel(e.id, state.form.employee_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectDriver(e.id)">
                                                <t t-esc="e.name"/>
                                            </div>
                                        </t>
                                        <t t-if="filteredDrivers.length === 0">
                                            <div class="sf-dd-empty">No matches</div>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                        <t t-if="state.attemptedSave and !state.form.employee_id">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>
                </t>
            </div>

            <t t-if="state.form.vehicle_id">
                <div class="sf-mileage-top-row">
                    <div class="sf-form-field sf-form-field-vehicle">
                        <label class="sf-form-label">Date</label>
                        <div class="sf-cal-wrap">
                            <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onToggleTimesheetDateCalendar">
                                <span t-att-class="state.form.date ? '' : 'sf-cal-placeholder'"><t t-esc="timesheetDateCalendarDisplay || 'Date'"/></span>
                                <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                            </button>
                            <t t-if="state.showTimesheetDateCalendar">
                                <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                    <div class="sf-cal-header">
                                        <span class="sf-cal-title"><t t-esc="timesheetDateCalendarLabel"/></span>
                                        <t t-if="timesheetDateCalendarCanGoNext">
                                            <button type="button" class="sf-cal-nav" t-on-click="onTimesheetDateCalendarNextMonth">&#8250;</button>
                                        </t>
                                    </div>
                                    <div class="sf-cal-dropdown-row">
                                        <select class="sf-cal-select" t-on-change="onTimesheetDateCalendarMonthSelect">
                                            <t t-foreach="timesheetDateCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                                <option t-att-value="mo.value" t-att-selected="mo.value === state.timesheetDateCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                            </t>
                                        </select>
                                        <select class="sf-cal-select" t-on-change="onTimesheetDateCalendarYearSelect">
                                            <t t-foreach="timesheetDateCalendarYearOptions" t-as="yr" t-key="yr">
                                                <option t-att-value="yr" t-att-selected="yr === state.timesheetDateCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                            </t>
                                        </select>
                                    </div>
                                    <div class="sf-cal-weekdays">
                                        <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                    </div>
                                    <div class="sf-cal-grid">
                                        <t t-foreach="timesheetDateCalendarDays" t-as="c" t-key="c_index">
                                            <button type="button"
                                                    t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.form.date ? ' sf-cal-day-selected' : '')"
                                                    t-att-disabled="c.muted"
                                                    t-on-click="() => this.onSelectTimesheetDate(c.iso)">
                                                <t t-esc="c.day"/>
                                            </button>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>
                    <div class="sf-form-field sf-form-field-vehicle">
                        <label class="sf-form-label">Time</label>
                        <input class="sf-form-input" type="time" t-att-value="state.form.time" t-on-change="(ev) => this.onField('time', ev.target.value)"/>
                    </div>
                </div>

                <div class="sf-form-field sf-mileage-comments-field">
                    <label class="sf-form-label">Attachments</label>
                    <div class="sf-ts-attach-box" t-on-click="onClickAttachmentZone">
                        <t t-if="!state.form.attachments.length">
                            <button type="button" class="sf-ts-attach-add-btn" t-on-click.stop="onClickAttachmentZone">
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                            </button>
                        </t>
                        <t t-else="">
                            <div class="sf-ts-attach-grid">
                                <t t-foreach="state.form.attachments" t-as="att" t-key="att.key">
                                    <div class="sf-ts-attach-chip" t-att-class="att.src ? 'sf-ts-attach-thumb' : ''">
                                        <t t-if="att.src">
                                            <img class="sf-ts-attach-img" t-att-src="att.src" t-att-alt="att.name"/>
                                        </t>
                                        <t t-else="">
                                            <span class="sf-ts-attach-chip-name"><t t-esc="att.name"/></span>
                                        </t>
                                        <span class="sf-ts-attach-chip-remove" t-on-click.stop="() => this.onRemoveAttachment(att.key)">&#10005;</span>
                                    </div>
                                </t>
                                <button type="button" class="sf-ts-attach-add-btn" t-on-click.stop="onClickAttachmentZone">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                                </button>
                            </div>
                        </t>
                    </div>
                    <input type="file" multiple="multiple" accept="image/*, .doc, .docx, .pdf" class="sf-attach-file-input" t-ref="attachmentInput" t-on-change="onAttachmentFileChange" style="display:none;"/>
                    <t t-if="state.attemptedSave and !state.form.attachments.length">
                        <div class="sf-required-msg">Atleast one document is required</div>
                    </t>
                </div>
            </t>
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        this.user = useService("user");
        this.attachmentInputRef = useRef("attachmentInput");
        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap")) {
                this.state.showVehicleDropdown = false;
                this.state.showDriverDropdown = false;
            }
            if (!ev.target.closest(".sf-cal-wrap")) this.state.showTimesheetDateCalendar = false;
        });

        const params = this.props.action && this.props.action.params || {};
        this.state = useState({
            loading: true,
            resId: params.resId || false,
            vehicles: [],
            employees: [],
            showVehicleDropdown: false,
            vehicleSearchText: "",
            showDriverDropdown: false,
            driverSearchText: "",
            attemptedSave: false,
            showTimesheetDateCalendar: false,
            timesheetDateCalendarMonth: new Date(),
            form: {
                vehicle_id: "",
                employee_id: "",
                date: this._todayLocal(),
                time: this._nowTimeLocal(),
                attachments: [],
            },
        });

        onWillStart(async () => { await this._load(); });
    }

    _todayLocal() {
        const d = new Date();
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        return d.toISOString().slice(0, 10);
    }
    _nowTimeLocal() {
        const d = new Date();
        return d.toTimeString().slice(0, 5);
    }

    async _load() {
        const [vehicles, employees] = await Promise.all([
            this.orm.searchRead(
                "simply.fleet.vehicle",
                [],
                ["id", "name", "vehicle_type_id", "state"],
                { limit: 0, context: { active_test: false } }
            ),
            this.orm.searchRead(
                "hr.employee",
                ["|", ["job_title", "ilike", "driver"], ["user_id", "=", this.user.userId]],
                ["id", "name", "user_id"],
                { limit: 0 }
            ),
        ]);
        this.state.vehicles = vehicles.map(v => ({
            ...v,
            type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
        }));
        this.state.employees = employees;

        if (this.state.resId) {
            const [rec] = await this.orm.read("simply.fleet.daily.timesheet", [this.state.resId], [
                "vehicle_id", "employee_id", "date", "time", "attachment_ids",
            ]);
            Object.assign(this.state.form, {
                vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : "",
                employee_id: Array.isArray(rec.employee_id) ? rec.employee_id[0] : "",
                date: rec.date || this.state.form.date,
                time: rec.time || this.state.form.time,
            });
            if (rec.attachment_ids && rec.attachment_ids.length) {
                const attRecs = await this.orm.read("ir.attachment", rec.attachment_ids, ["name", "mimetype"]);
                this.state.form.attachments = attRecs.map(a => ({
                    key: "a" + (_attachSeq++),
                    id: a.id,
                    name: a.name,
                    src: (a.mimetype || "").startsWith("image/") ? `/web/image/${a.id}` : "",
                    isNew: false,
                }));
            }
        } else {
            /* Default Driver/Operator to the current user's linked employee,
               matching the reference app showing the logged-in user
               pre-selected as soon as a vehicle is picked. */
            const me = employees.find(e => Array.isArray(e.user_id) && e.user_id[0] === this.user.userId);
            if (me) this.state.form.employee_id = me.id;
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

    onField(key, value) { this.state.form[key] = value; }

    /* Custom calendar dropdown for Date (native <input type="date"> replaced
       with the reference dropdown pattern used across the module). */
    get timesheetDateCalendarDisplay() {
        if (!this.state.form.date) return "";
        const d = new Date(this.state.form.date + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${dd}-${mm}-${d.getFullYear()}`;
    }
    get timesheetDateCalendarLabel() {
        return this.state.timesheetDateCalendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    get timesheetDateCalendarMonthOptions() {
        return SF_CAL_MONTH_NAMES.map((name, i) => ({ value: i, label: name }));
    }
    get timesheetDateCalendarYearOptions() {
        return sfCalYearOptions();
    }
    get timesheetDateCalendarCanGoNext() {
        const m = this.state.timesheetDateCalendarMonth;
        const now = new Date();
        return m.getFullYear() < now.getFullYear() ||
            (m.getFullYear() === now.getFullYear() && m.getMonth() < now.getMonth());
    }
    _clampMonth(year, month) {
        const now = new Date();
        if (year > now.getFullYear() || (year === now.getFullYear() && month > now.getMonth())) {
            return new Date(now.getFullYear(), now.getMonth(), 1);
        }
        return new Date(year, month, 1);
    }
    onTimesheetDateCalendarMonthSelect(ev) {
        const m = this.state.timesheetDateCalendarMonth;
        this.state.timesheetDateCalendarMonth = this._clampMonth(m.getFullYear(), parseInt(ev.target.value));
    }
    onTimesheetDateCalendarYearSelect(ev) {
        const m = this.state.timesheetDateCalendarMonth;
        this.state.timesheetDateCalendarMonth = this._clampMonth(parseInt(ev.target.value), m.getMonth());
    }
    get timesheetDateCalendarDays() {
        const view = this.state.timesheetDateCalendarMonth;
        const year = view.getFullYear();
        const month = view.getMonth();
        const firstDay = new Date(year, month, 1);
        const startOffset = firstDay.getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const todayIso = this._todayLocal();
        const cells = [];
        /* Days of the neighbouring months fill the week rows (selectable unless in the future). */
        for (let i = startOffset; i > 0; i--) {
            const dt = new Date(year, month, 1 - i);
            const iso = sfIso(dt.getFullYear(), dt.getMonth(), dt.getDate());
            cells.push({ day: dt.getDate(), muted: iso > todayIso, iso });
        }
        for (let d = 1; d <= daysInMonth; d++) {
            const iso = sfIso(year, month, d);
            cells.push({ day: d, muted: iso > todayIso, iso });
        }
        let nextDay = 1;
        while (cells.length % 7 !== 0) {
            const dt = new Date(year, month + 1, nextDay++);
            const iso = sfIso(dt.getFullYear(), dt.getMonth(), dt.getDate());
            cells.push({ day: dt.getDate(), muted: iso > todayIso, iso });
        }
        return cells;
    }
    onToggleTimesheetDateCalendar(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showTimesheetDateCalendar) { this.state.showTimesheetDateCalendar = false; return; }
        const base = this.state.form.date ? new Date(this.state.form.date + "T00:00:00") : new Date();
        this.state.timesheetDateCalendarMonth = new Date(base.getFullYear(), base.getMonth(), 1);
        this.state.showTimesheetDateCalendar = true;
    }
    onTimesheetDateCalendarNextMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.timesheetDateCalendarMonth;
        this.state.timesheetDateCalendarMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    onSelectTimesheetDate(iso) {
        if (!iso || iso > this._todayLocal()) return;
        this.onField("date", iso);
        this.state.showTimesheetDateCalendar = false;
    }

    get selectedDriver() {
        return this.state.employees.find(e => this.isSel(e.id, this.state.form.employee_id));
    }
    get filteredDrivers() {
        const kw = (this.state.driverSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.employees;
        return this.state.employees.filter(e => (e.name || "").toLowerCase().includes(kw));
    }
    onToggleDriverDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showDriverDropdown = !this.state.showDriverDropdown;
        this.state.showVehicleDropdown = false;
        this.state.driverSearchText = "";
    }
    onDriverSearchInput(ev) { this.state.driverSearchText = ev.target.value; }
    onClearDriverSearch() { this.state.driverSearchText = ""; }
    onSelectDriver(id) {
        this.state.form.employee_id = id;
        this.state.showDriverDropdown = false;
    }

    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showDriverDropdown = false;
        this.state.showVehicleDropdown = !this.state.showVehicleDropdown;
        this.state.vehicleSearchText = "";
    }
    onVehicleSearchInput(ev) { this.state.vehicleSearchText = ev.target.value; }
    onClearVehicleSearch() { this.state.vehicleSearchText = ""; }

    onSelectVehicleFromDropdown(id) {
        this.state.form.vehicle_id = id;
        this.state.showVehicleDropdown = false;
    }

    /* ── Attachments ──────────────────────────────────────────── */
    onClickAttachmentZone() {
        if (this.attachmentInputRef.el) this.attachmentInputRef.el.click();
    }
    onAttachmentFileChange(ev) {
        const files = ev.target.files;
        if (files && files.length) this._addAttachmentFiles(files);
    }
    _addAttachmentFiles(fileList) {
        Array.from(fileList).forEach(file => {
            if (!/^image\//.test(file.type) && !/\.(doc|docx|pdf)$/i.test(file.name)) return;
            const reader = new FileReader();
            reader.onload = () => {
                this.state.form.attachments.push({
                    key: "a" + (_attachSeq++),
                    name: file.name,
                    data: reader.result.split(",")[1],
                    src: file.type.startsWith("image/") ? reader.result : "",
                    isNew: true,
                });
            };
            reader.readAsDataURL(file);
        });
    }
    onRemoveAttachment(key) {
        const idx = this.state.form.attachments.findIndex(a => a.key === key);
        if (idx !== -1) this.state.form.attachments.splice(idx, 1);
    }

    async onCancel() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_timesheet_shell" });
    }

    async onSave() {
        this.state.attemptedSave = true;
        const f = this.state.form;
        if (!f.vehicle_id) return;
        if (!f.employee_id) return;
        if (!f.attachments.length) return;

        const newFiles = f.attachments.filter(a => a.isNew);
        const existingIds = f.attachments.filter(a => !a.isNew).map(a => a.id);
        let newIds = [];
        if (newFiles.length) {
            newIds = await Promise.all(newFiles.map(async (file) => {
                const createdAtt = await this.orm.create("ir.attachment", [{
                    name: file.name,
                    datas: file.data,
                    res_model: "simply.fleet.daily.timesheet",
                    res_id: this.state.resId || false,
                }]);
                return createdAtt[0];
            }));
        }

        const vals = {
            vehicle_id: parseInt(f.vehicle_id),
            employee_id: parseInt(f.employee_id),
            date: f.date || false,
            time: f.time || false,
            attachment_ids: [[6, 0, existingIds.concat(newIds)]],
        };

        let resId = this.state.resId;
        const isNew = !resId;
        if (resId) {
            await this.orm.write("simply.fleet.daily.timesheet", [resId], vals);
        } else {
            const created = await this.orm.create("simply.fleet.daily.timesheet", [vals]);
            resId = created[0];
        }

        const closeNotif = this.notification.add(
            isNew ? "Timesheet added successfully" : "Timesheet updated successfully",
            { type: "success", sticky: false }
        );
        setTimeout(() => {
            try {
                if (typeof closeNotif === "function") closeNotif();
                else if (closeNotif && typeof closeNotif.close === "function") closeNotif.close();
            } catch (e) { /* no-op */ }
        }, 2000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_timesheet_shell" });
    }
}

registry.category("actions").add("sf_timesheet_form", SfTimesheetFormView);
