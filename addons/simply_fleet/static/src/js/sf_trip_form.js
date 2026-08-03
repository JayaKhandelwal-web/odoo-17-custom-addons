/** @odoo-module **/

import { Component, useState, useRef, onWillStart, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Custom-styled Add/Edit Trip page (Simply Fleet reference look).
   Replaces the native ir.actions.act_window form for simply.fleet.trip
   create/edit. Mirrors sf_fillup_form.js's structure (previous-odometer
   lookup, attachment upload) plus a 4-tab layout (Trip Details / Trip
   Fill-ups / Trip Expenses / Trip Income) matching the reference app.
   Trip Expenses and Trip Income have no backing model in this codebase yet,
   so those two tabs are read-only placeholders — only Trip Details and
   Trip Fill-ups (read from the real simply.fleet.fuel.log records for this
   vehicle within the trip's time window) are functional. */

/* Vehicle status badge shown in the vehicle dropdown — driven by
   simply.fleet.vehicle.state, not the archive (active) flag. */
const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};

let _attachSeq = 1;

class SfTripFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_trip_form_root">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Trip' : 'Add Trip'"/></span>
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
            <div class="sf-trip-mode-toggle">
                <button type="button" class="sf-trip-mode-btn" t-att-class="state.form.mode === 'log' ? 'sf-trip-mode-btn-active' : ''" t-on-click="() => this.onSetMode('log')">Log Trip</button>
                <button type="button" class="sf-trip-mode-btn" t-att-class="state.form.mode === 'schedule' ? 'sf-trip-mode-btn-active' : ''" t-on-click="() => this.onSetMode('schedule')">Schedule Trip</button>
            </div>
            <div class="sf-trip-tabs">
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'details' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('details')">
                    Trip Details
                    <t t-if="this.hasDetailsError()">
                        <i class="fa fa-exclamation-triangle sf-tab-error-icon" title="This tab has required or invalid fields"/>
                    </t>
                </button>
                <t t-if="state.form.vehicle_id">
                    <button type="button" class="sf-tab" t-att-class="state.activeTab === 'fillups' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('fillups')">Trip Fill-ups (<t t-esc="state.fillups.length"/>)</button>
                    <button type="button" class="sf-tab" t-att-class="state.activeTab === 'expenses' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('expenses')">Trip Expenses (0)</button>
                    <button type="button" class="sf-tab" t-att-class="state.activeTab === 'income' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('income')">Trip Income (0)</button>
                </t>
            </div>

            <div class="sf-trip-form-body">
            <t t-if="state.activeTab === 'details'">
            <t t-if="state.form.vehicle_id">
                <div class="sf-trip-asset-tripby-row">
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
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Trip By
                            <span class="sf-info-icon-wrap" t-on-mouseenter="onInfoIconEnter" t-on-mouseleave="onInfoIconLeave">
                                <i class="fa fa-info-circle sf-info-icon"/>
                            </span>
                        </label>
                        <select class="sf-form-select" t-on-change="(ev) => this.onField('driver_id', ev.target.value)">
                            <option value="">Select driver</option>
                            <t t-foreach="state.drivers" t-as="d" t-key="d.id">
                                <option t-att-value="d.id" t-att-selected="this.isSel(d.id, state.form.driver_id)"><t t-esc="d.name"/></option>
                            </t>
                        </select>
                    </div>
                </div>
            </t>
            <t t-else="">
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
                </div>
            </t>

            <t t-if="state.form.vehicle_id">

                <div class="sf-form-grid sf-form-grid-3">
                    <div class="sf-form-2col-fields">
                        <div class="sf-form-field">
                            <label class="sf-form-label">Departure Date and Time</label>
                            <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.departure_datetime ? 'sf-input-invalid' : ''" type="datetime-local" t-att-value="state.form.departure_datetime" t-on-change="onDepartureChange"/>
                            <t t-if="state.attemptedSave and !state.form.departure_datetime">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Arrival Date and Time</label>
                            <input class="sf-form-input" type="datetime-local" t-att-value="state.form.arrival_datetime" t-on-change="(ev) => this.onField('arrival_datetime', ev.target.value)"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Departure Location</label>
                            <input class="sf-form-input" type="text" placeholder="Departure Location" t-att-value="state.form.departure_location" t-on-input="(ev) => this.onField('departure_location', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Arrival Location</label>
                            <input class="sf-form-input" type="text" placeholder="Arrival Location" t-att-value="state.form.arrival_location" t-on-input="(ev) => this.onField('arrival_location', ev.target.value)"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Starting Odo</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.start_odo ? 'sf-input-invalid' : ''" type="number" placeholder="Starting Odo" t-att-value="state.form.start_odo" t-on-input="(ev) => this.onField('start_odo', ev.target.value)" t-on-change="onStartOdoChange"/>
                                <span class="sf-input-suffix">Km</span>
                            </div>
                            <t t-if="state.attemptedSave and !state.form.start_odo">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                            <t t-if="state.startOdoConflict">
                                <div class="sf-error-msg"><t t-esc="state.startOdoConflict"/></div>
                            </t>
                            <div class="sf-task-recurring-hint" style="margin-left:0;">
                                <t t-if="state.form.previous_odo">
                                    Last Odo: <t t-esc="state.form.previous_odo"/> Km
                                    <t t-if="state.form.previous_odo_date"> (Dt: <t t-esc="state.form.previous_odo_date"/>)</t>
                                </t>
                                <t t-else="">No previous trip recorded for this vehicle.</t>
                            </div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Ending Odo</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" t-att-class="(this.isEndingOdoUnusual() or this.isEndingOdoInvalid()) ? 'sf-input-invalid' : ''" type="number" placeholder="Ending Odo" t-att-value="state.form.end_odo" t-on-input="(ev) => this.onField('end_odo', ev.target.value)"/>
                                <span class="sf-input-suffix">Km</span>
                            </div>
                            <t t-if="this.isEndingOdoInvalid()">
                                <div class="sf-warning-msg">Ending Odo must be greater than Starting Odo</div>
                            </t>
                            <t t-if="this.isEndingOdoUnusual()">
                                <div class="sf-warning-msg">Unusually high odometer reading detected. Kindly validate for accuracy.</div>
                            </t>
                        </div>

                        <div class="sf-form-field-span2 sf-distance-hr"></div>
                        <div class="sf-form-field sf-distance-row-spacing">
                            <label class="sf-form-label">Distance Travelled</label>
                            <div class="sf-log-detail-value"><t t-esc="distanceDisplay"/></div>
                        </div>
                        <div class="sf-form-field sf-distance-row-spacing">
                            <label class="sf-form-label">Total Time</label>
                            <div class="sf-log-detail-value"><t t-esc="durationDisplay"/></div>
                        </div>

                        <div class="sf-form-field sf-form-field-span2">
                            <label class="sf-form-label">Average Speed
                                <span class="sf-info-icon-wrap" data-sf-tooltip="Average Speed is automatically calculated from the mobile app">
                                    <i class="fa fa-info-circle sf-info-icon"/>
                                </span>
                            </label>
                            <div class="sf-log-detail-value"><t t-esc="avgSpeedDisplay"/></div>
                        </div>

                        <div class="sf-form-field sf-form-field-span2">
                            <label class="sf-form-label">Comments</label>
                            <textarea class="sf-form-textarea" placeholder="Comments" t-on-input="(ev) => this.onField('notes', ev.target.value)"><t t-esc="state.form.notes"/></textarea>
                        </div>

                        <div class="sf-form-field sf-form-field-span2">
                            <div class="sf-attach-label-row">
                                <label class="sf-form-label">Attachments</label>
                                <t t-if="state.form.attachments.length">
                                    <span class="sf-attach-count-badge"><t t-esc="state.form.attachments.length"/></span>
                                </t>
                            </div>
                            <div class="sf-attach-dropzone"
                                 t-on-dragover.prevent="() => {}"
                                 t-on-drop.prevent="onAttachmentDrop"
                                 t-on-click="onClickAttachmentZone">
                                <span>Drag &amp; drop your files here <a class="sf-attach-browse-link" t-on-click.stop="onClickAttachmentZone">or click to select file</a></span>
                            </div>
                            <input type="file" multiple="multiple" class="sf-attach-file-input" t-ref="attachmentInput" t-on-change="onAttachmentFileChange" style="display:none;"/>
                            <t t-if="state.form.attachments.length">
                                <div class="sf-attach-list">
                                    <t t-foreach="state.form.attachments" t-as="att" t-key="att.key">
                                        <div class="sf-attach-item">
                                            <span class="sf-attach-item-name"><t t-esc="att.name"/></span>
                                            <span class="sf-attach-item-remove" t-on-click="() => this.onRemoveAttachment(att.key)">&#10005;</span>
                                        </div>
                                    </t>
                                </div>
                            </t>
                        </div>
                    </div>
                </div>
            </t>
            </t>

            <t t-if="state.activeTab === 'fillups'">
                <t t-if="!state.resId">
                    <div class="sf-empty-desc" style="padding:20px 0;">Save the trip first to see fill-ups made during this trip here.</div>
                </t>
                <t t-elif="state.fillups.length === 0">
                    <div class="sf-empty-desc" style="padding:20px 0;">No fill-ups recorded during this trip's time window.</div>
                </t>
                <t t-else="">
                    <div class="sf-table-wrapper">
                        <table class="sf-tbl">
                            <thead>
                                <tr class="sf-col-row">
                                    <th class="sf-th-date">Date</th>
                                    <th class="sf-th-cost">Quantity</th>
                                    <th class="sf-th-cost">Total Cost</th>
                                </tr>
                            </thead>
                            <tbody>
                                <t t-foreach="state.fillups" t-as="f" t-key="f.id">
                                    <tr class="sf-row">
                                        <td class="sf-td-date"><t t-esc="f.date_display"/></td>
                                        <td class="sf-td-cost"><t t-esc="f.quantity_display"/></td>
                                        <td class="sf-td-cost"><t t-esc="f.cost_display"/></td>
                                    </tr>
                                </t>
                            </tbody>
                        </table>
                    </div>
                </t>
            </t>

            <t t-if="state.activeTab === 'expenses'">
                <div class="sf-empty-desc" style="padding:20px 0;">Expense tracking is not available yet.</div>
            </t>

            <t t-if="state.activeTab === 'income'">
                <div class="sf-empty-desc" style="padding:20px 0;">Income tracking is not available yet.</div>
            </t>
            </div>
        </div>
    </t>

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
        this.user = useService("user");
        this.attachmentInputRef = useRef("attachmentInput");
        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap")) {
                this.state.showVehicleDropdown = false;
            }
        });

        const params = this.props.action && this.props.action.params || {};
        this.state = useState({
            loading: true,
            resId: params.resId || false,
            activeTab: "details",
            vehicles: [],
            drivers: [],
            fillups: [],
            showVehicleDropdown: false,
            vehicleSearchText: "",
            attemptedSave: false,
            startOdoConflict: null,
            tooltipVisible: false,
            tooltipTop: 0,
            tooltipLeft: 0,
            form: {
                vehicle_id: "",
                mode: "log",
                status: "in_progress",
                departure_datetime: this._nowLocal(),
                departure_location: "",
                arrival_datetime: "",
                arrival_location: "",
                start_odo: "",
                end_odo: "",
                previous_odo: 0,
                previous_odo_date: "",
                driver_id: "",
                notes: "",
                attachments: [],
            },
        });

        onWillStart(async () => { await this._load(); });
    }

    _nowLocal() {
        const d = new Date();
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        return d.toISOString().slice(0, 16);
    }

    async _load() {
        const [vehicles, drivers] = await Promise.all([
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
        this.state.drivers = drivers;

        if (this.state.resId) {
            const [rec] = await this.orm.read("simply.fleet.trip", [this.state.resId], [
                "vehicle_id", "status", "departure_datetime", "departure_location",
                "arrival_datetime", "arrival_location", "start_odo", "end_odo",
                "driver_id", "notes", "attachment_ids",
            ]);
            Object.assign(this.state.form, {
                vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : "",
                mode: ["draft", "cancelled"].includes(rec.status) ? "schedule" : "log",
                status: rec.status || "draft",
                departure_datetime: rec.departure_datetime ? this._toLocalInput(rec.departure_datetime) : this.state.form.departure_datetime,
                departure_location: rec.departure_location || "",
                arrival_datetime: rec.arrival_datetime ? this._toLocalInput(rec.arrival_datetime) : "",
                arrival_location: rec.arrival_location || "",
                start_odo: rec.start_odo || "",
                end_odo: rec.end_odo || "",
                driver_id: Array.isArray(rec.driver_id) ? rec.driver_id[0] : "",
                notes: rec.notes || "",
            });
            if (rec.attachment_ids && rec.attachment_ids.length) {
                const attRecs = await this.orm.read("ir.attachment", rec.attachment_ids, ["name"]);
                this.state.form.attachments = attRecs.map(a => ({
                    key: "a" + (_attachSeq++),
                    id: a.id,
                    name: a.name,
                    isNew: false,
                }));
            }
            await this._recomputePreviousOdo();
            await this._loadFillups();
        } else {
            /* Default "Trip By" to the current user's linked employee, matching
               the reference app showing the logged-in user pre-selected. */
            const me = drivers.find(d => Array.isArray(d.user_id) && d.user_id[0] === this.user.userId);
            if (me) this.state.form.driver_id = me.id;
        }

        this.state.loading = false;
    }

    /* datetime field comes back as "YYYY-MM-DD HH:MM:SS" (UTC); the
       datetime-local input needs "YYYY-MM-DDTHH:MM" in local time. */
    _toLocalInput(serverDatetime) {
        const d = new Date(serverDatetime.replace(" ", "T") + "Z");
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        return d.toISOString().slice(0, 16);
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

    onSelectTab(tab) { this.state.activeTab = tab; }

    /* "Log Trip" records a trip that's happening/already happened (defaults
       to Ongoing); "Schedule Trip" plans one ahead of time (defaults to
       Scheduled). */
    onSetMode(mode) {
        this.state.form.mode = mode;
        this.state.form.status = mode === "schedule" ? "draft" : "in_progress";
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

    async onSelectVehicleFromDropdown(id) {
        this.state.form.vehicle_id = id;
        this.state.showVehicleDropdown = false;
        await this._recomputePreviousOdo();
    }

    async onDepartureChange(ev) {
        this.state.form.departure_datetime = ev.target.value;
        await this._recomputePreviousOdo();
    }

    /* Mirrors sf_fillup_form.js's _recomputePreviousOdometer: most recent
       prior trip for this vehicle (by departure time), used for the
       "Last Odo" hint next to Starting Odo. */
    async _recomputePreviousOdo() {
        if (!this.state.form.vehicle_id || !this.state.form.departure_datetime) {
            this.state.form.previous_odo = 0;
            this.state.form.previous_odo_date = "";
            return;
        }
        const serverDatetime = this.state.form.departure_datetime.replace("T", " ") + ":00";
        const domain = [
            ["vehicle_id", "=", parseInt(this.state.form.vehicle_id)],
            ["departure_datetime", "<", serverDatetime],
        ];
        if (this.state.resId) domain.push(["id", "!=", this.state.resId]);

        const prevTrips = await this.orm.searchRead(
            "simply.fleet.trip", domain, ["start_odo", "end_odo", "departure_datetime"],
            { order: "departure_datetime desc, id desc", limit: 1 }
        );
        if (prevTrips.length) {
            const p = prevTrips[0];
            this.state.form.previous_odo = p.end_odo || p.start_odo || 0;
            this.state.form.previous_odo_date = this._formatDate(p.departure_datetime);
        } else {
            this.state.form.previous_odo = 0;
            this.state.form.previous_odo_date = "";
        }
    }

    /* Loads fuel logs made for this vehicle within the trip's departure/
       arrival window, for the read-only Trip Fill-ups tab. */
    async _loadFillups() {
        const f = this.state.form;
        if (!f.vehicle_id || !f.departure_datetime) { this.state.fillups = []; return; }
        const domain = [
            ["vehicle_id", "=", parseInt(f.vehicle_id)],
            ["datetime", ">=", f.departure_datetime.replace("T", " ") + ":00"],
        ];
        if (f.arrival_datetime) domain.push(["datetime", "<=", f.arrival_datetime.replace("T", " ") + ":00"]);
        const records = await this.orm.searchRead(
            "simply.fleet.fuel.log", domain, ["datetime", "liters", "total_amount", "currency_id"],
            { order: "datetime asc", limit: 0 }
        );
        this.state.fillups = records.map(r => {
            const currencyName = Array.isArray(r.currency_id) ? r.currency_id[1] : "INR";
            return {
                ...r,
                date_display: this._formatDateTime(r.datetime),
                quantity_display: r.liters ? (r.liters.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " Ltr") : "-",
                cost_display: r.total_amount ? (r.total_amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " " + currencyName) : "-",
            };
        });
    }

    /* Get last odometer reading from fuel logs instead of trips */
    async _recomputePreviousOdo() {
        if (!this.state.form.vehicle_id || !this.state.form.departure_datetime) {
            this.state.form.previous_odo = 0;
            this.state.form.previous_odo_date = "";
            return;
        }
        const serverDatetime = this.state.form.departure_datetime.replace("T", " ") + ":00";
        const domain = [
            ["vehicle_id", "=", parseInt(this.state.form.vehicle_id)],
            ["datetime", "<", serverDatetime],
        ];

        const prevLogs = await this.orm.searchRead(
            "simply.fleet.fuel.log", domain, ["odometer", "datetime"],
            { order: "datetime desc, id desc", limit: 1 }
        );
        if (prevLogs.length) {
            const p = prevLogs[0];
            this.state.form.previous_odo = p.odometer || 0;
            this.state.form.previous_odo_date = this._formatDate(p.datetime);
        } else {
            this.state.form.previous_odo = 0;
            this.state.form.previous_odo_date = "";
        }
    }

    _formatDate(serverDatetime) {
        if (!serverDatetime) return "";
        const d = new Date(serverDatetime.replace(" ", "T") + "Z");
        if (isNaN(d)) return "";
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }
    _formatDateTime(serverDatetime) {
        if (!serverDatetime) return "-";
        const d = new Date(serverDatetime.replace(" ", "T") + "Z");
        if (isNaN(d)) return "-";
        const datePart = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
        const timePart = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
        return datePart + ", " + timePart;
    }

    /* ── Live-computed summary fields (distance / duration / speed) ──── */
    get distanceDisplay() {
        const start = parseFloat(this.state.form.start_odo) || 0;
        const end = parseFloat(this.state.form.end_odo) || 0;
        const dist = Math.max(end - start, 0);
        return dist.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 1 }) + " Km";
    }
    get durationHours() {
        const dep = this.state.form.departure_datetime;
        const arr = this.state.form.arrival_datetime;
        if (!dep || !arr) return 0;
        const d1 = new Date(dep);
        const d2 = new Date(arr);
        if (isNaN(d1) || isNaN(d2) || d2 <= d1) return 0;
        return (d2 - d1) / (1000 * 60 * 60);
    }
    get durationDisplay() {
        const hrs = this.durationHours;
        if (!hrs) return "-";
        const h = Math.floor(hrs);
        const m = Math.round((hrs - h) * 60);
        return (h ? h + "h " : "") + m + "m";
    }
    get avgSpeedDisplay() {
        const start = parseFloat(this.state.form.start_odo) || 0;
        const end = parseFloat(this.state.form.end_odo) || 0;
        const dist = Math.max(end - start, 0);
        const hrs = this.durationHours;
        const speed = hrs ? dist / hrs : 0;
        return speed.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 1 }) + " Km/hr";
    }

    onClickAttachmentZone() {
        if (this.attachmentInputRef.el) this.attachmentInputRef.el.click();
    }
    onAttachmentDrop(ev) {
        const files = ev.dataTransfer && ev.dataTransfer.files;
        if (files && files.length) this._addAttachmentFiles(files);
    }
    onAttachmentFileChange(ev) {
        const files = ev.target.files;
        if (files && files.length) this._addAttachmentFiles(files);
        ev.target.value = "";
    }
    _addAttachmentFiles(fileList) {
        Array.from(fileList).forEach(file => {
            const reader = new FileReader();
            reader.onload = () => {
                this.state.form.attachments.push({
                    key: "a" + (_attachSeq++),
                    id: false,
                    name: file.name,
                    data: reader.result,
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
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_trip_shell" });
    }

    async onSave() {
        this.state.attemptedSave = true;
        const f = this.state.form;
        if (!f.departure_datetime || !f.start_odo) {
            return;
        }
        const formatDatetime = (dt) => {
            if (!dt) return false;
            if (typeof dt !== 'string') return false;
            // Ensure format is YYYY-MM-DDTHH:MM or YYYY-MM-DD HH:MM
            if (dt.includes("T")) {
                return dt.replace("T", " ") + (dt.includes(":") && dt.split(":").length === 2 ? ":00" : "");
            } else if (dt.includes(" ")) {
                return dt.includes(":") && dt.split(":").length === 2 ? dt + ":00" : dt;
            }
            return false;
        };

        const vals = {
            vehicle_id: f.vehicle_id ? parseInt(f.vehicle_id) : false,
            status: f.status || "draft",
            departure_datetime: formatDatetime(f.departure_datetime),
            departure_location: f.departure_location || false,
            arrival_datetime: formatDatetime(f.arrival_datetime),
            arrival_location: f.arrival_location || false,
            start_odo: parseFloat(f.start_odo) || 0,
            end_odo: parseFloat(f.end_odo) || 0,
            driver_id: f.driver_id ? parseInt(f.driver_id) : false,
            notes: f.notes || false,
        };

        let resId = this.state.resId;
        const isNew = !resId;
        if (resId) {
            await this.orm.write("simply.fleet.trip", [resId], vals);
        } else {
            const created = await this.orm.create("simply.fleet.trip", [vals]);
            resId = created[0];
        }

        const newFiles = this.state.form.attachments.filter(a => a.isNew);
        const existingIds = this.state.form.attachments.filter(a => !a.isNew).map(a => a.id);
        if (newFiles.length || this.state.resId) {
            const newIds = [];
            for (const att of newFiles) {
                const created = await this.orm.create("ir.attachment", [{
                    name: att.name,
                    datas: att.data.split(",")[1],
                    res_model: "simply.fleet.trip",
                    res_id: resId,
                }]);
                newIds.push(created[0]);
            }
            await this.orm.write("simply.fleet.trip", [resId], {
                attachment_ids: [[6, 0, existingIds.concat(newIds)]],
            });
        }

        const closeNotif = this.notification.add(
            isNew ? "Trip added successfully" : "Trip updated successfully",
            { type: "success" }
        );
        setTimeout(closeNotif, 3000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_trip_shell" });
    }

    hasDetailsError() {
        if (this.state.attemptedSave && !this.state.form.departure_datetime) return true;
        if (this.state.attemptedSave && !this.state.form.start_odo) return true;
        if (this.state.startOdoConflict) return true;
        if (this.isEndingOdoInvalid()) return true;
        if (this.isEndingOdoUnusual()) return true;
        return false;
    }

    isEndingOdoInvalid() {
        const start = parseFloat(this.state.form.start_odo) || 0;
        const end = parseFloat(this.state.form.end_odo) || 0;
        if (!end) return false;
        return end <= start;
    }

    isEndingOdoUnusual() {
        const start = parseFloat(this.state.form.start_odo) || 0;
        const end = parseFloat(this.state.form.end_odo) || 0;
        if (!end || end <= start) return false;
        const difference = end - start;
        return difference > 2000;
    }

    async onStartOdoChange(ev) {
        this.onField('start_odo', ev.target.value);
        await this.checkStartOdoConflict();
    }

    async checkStartOdoConflict() {
        const vehicleId = this.state.form.vehicle_id;
        const startOdo = parseFloat(this.state.form.start_odo) || 0;

        if (!vehicleId || !startOdo) {
            this.state.startOdoConflict = null;
            return;
        }

        const fuelLogs = await this.orm.searchRead(
            "simply.fleet.fuel.log",
            [["vehicle_id", "=", parseInt(vehicleId)], ["odometer", ">", startOdo]],
            ["odometer", "datetime"],
            { order: "datetime desc", limit: 1 }
        );

        if (fuelLogs.length > 0) {
            const log = fuelLogs[0];
            const dateStr = this._formatDateTime(log.datetime);
            this.state.startOdoConflict = `You cannot enter ${startOdo}. A record with ${log.odometer} exists on ${dateStr} in Fill-ups.`;
        } else {
            this.state.startOdoConflict = null;
        }
    }

}

registry.category("actions").add("sf_trip_form", SfTripFormView);
