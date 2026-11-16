/** @odoo-module **/

import { Component, useState, useRef, useExternalListener, onWillStart, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Custom-styled Add/Edit Issue page (Simply Fleet reference look).
   Replaces the native ir.actions.act_window form for simply.fleet.issue
   create/edit. Only "Asset" is shown until a vehicle is picked (searchable
   dropdown, mirrors sf_timesheet_form.js); once picked, a main column
   (Odometer, Issue, Issue Description, Reported Date/Time, Reported By/
   Source, Comments, Attachments) and a right sidebar (Status, Priority,
   Asset Out of Service) reveal themselves, matching the reference app. */

const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};
const STATUS_META = {
    open: { label: "Open", cls: "sf-badge-info" },
    in_progress: { label: "In Progress", cls: "sf-badge-warning" },
    closed: { label: "Closed", cls: "sf-badge-success" },
};

const SF_CAL_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function sfCalYearOptions(centerYear) {
    const years = [];
    for (let y = centerYear - 5; y <= centerYear + 10; y++) years.push(y);
    return years;
}

let _attachSeq = 1;

class SfIssueFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_issue_form_root">
    <div class="sf-hdr">
        <button class="sf-mob-back-btn sf-mob-only" t-on-click="onCancel" aria-label="Back">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Issue' : 'Add Issue'"/></span>
        </div>
        <div class="sf-hdr-right">
            <t t-if="state.resId">
                <div class="sf-hdr-dd-wrap sf-desktop-only">
                    <button class="sf-cancel-btn sf-hdr-dd-btn" t-on-click.stop="onToggleCloseMenu">
                        Close Issue
                        <svg class="sf-cat-chevron" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                    </button>
                    <t t-if="state.showCloseMenu">
                        <div class="sf-log-detail-more-menu sf-hdr-dd-menu" t-on-click.stop="() => {}">
                            <div class="sf-log-detail-more-item" t-on-click="onCloseIssueOnly">Close Issue</div>
                            <div class="sf-log-detail-more-item" t-on-click="onCloseWithServiceEntry">Close with Service Entry</div>
                        </div>
                    </t>
                </div>
                <button class="sf-cancel-btn sf-desktop-only" t-on-click="onHeaderCreateWorkOrder">Create Work Order</button>
            </t>
            <button class="sf-save-btn" t-att-disabled="!state.form.vehicle_id" t-on-click="onSave">Save</button>
            <button class="sf-cancel-btn sf-desktop-only" t-on-click="onCancel">Cancel</button>
        </div>
    </div>

    <t t-if="state.loading">
        <div class="sf-card sf-form-card">
            <div class="sf-loading">Loading&#8230;</div>
        </div>
    </t>
    <t t-else="">
        <!-- Mobile-only vehicle bar — reuses the same dropdown state/panel
             as the desktop Asset field below. -->
        <div class="sf-mob-veh-bar sf-mob-only" t-on-click="onToggleVehicleDropdown">
            <span class="sf-mob-veh-icon"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:22px;height:22px;"/></span>
            <span class="sf-mob-veh-name"><t t-esc="selectedVehicle ? selectedVehicle.name : 'Select vehicle'"/></span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
        </div>

        <!-- Mobile-only status/priority chip row, always visible even
             before a vehicle is picked (mirrors the native app's Add
             Issue screen showing Status/Priority up top). -->
        <t t-if="state.resId">
            <div class="sf-mob-only sf-issue-mob-status-row">
                <span t-attf-class="sf-badge {{statusMeta.cls}}"><t t-esc="statusMeta.label"/></span>
            </div>
        </t>

        <div class="sf-card sf-form-card">
            <div class="sf-issue-form-layout">
                <div class="sf-issue-form-main">
                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Asset</label>
                            <div class="sf-dd-wrap">
                                <button type="button" class="sf-form-select sf-dd-toggle" t-on-click="onToggleVehicleDropdown">
                                    <span><t t-esc="selectedVehicle ? selectedVehicle.name : 'Search assets'"/></span>
                                </button>
                                <t t-if="state.showVehicleDropdown">
                                    <div class="sf-dd-backdrop sf-mob-only" t-on-click="onToggleVehicleDropdown"/>
                                    <div class="sf-dd-panel" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                                        <div class="sf-dd-handle-wrap sf-mob-only" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                                        <div class="sf-dd-title sf-mob-only">All vehicles</div>
                                        <div class="sf-dd-search">
                                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                            <input type="text" t-att-value="state.vehicleSearchText" t-on-input="onVehicleSearchInput" placeholder="Search" autofocus="autofocus"/>
                                            <label class="sf-dd-search-label sf-mob-only">Search</label>
                                            <t t-if="state.vehicleSearchText">
                                                <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearVehicleSearch" aria-label="Clear search">&#10005;</button>
                                            </t>
                                        </div>
                                        <div class="sf-dd-list">
                                            <t t-foreach="filteredVehicles" t-as="v" t-key="v.id">
                                                <div class="sf-dd-item sf-dd-veh-item" t-att-class="this.isSel(v.id, state.form.vehicle_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleFromDropdown(v.id)">
                                                    <span class="sf-dd-veh-icon sf-mob-only"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:20px;height:20px;"/></span>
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
                                <label class="sf-form-label">Odometer</label>
                                <div class="sf-input-suffix-wrap">
                                    <input class="sf-form-input" t-att-class="state.attemptedSave and state.form.odometer === '' ? 'sf-input-invalid' : ''" type="number" placeholder="Odometer" t-att-value="state.form.odometer" t-on-input="(ev) => this.onField('odometer', ev.target.value)"/>
                                    <span class="sf-input-suffix">Km</span>
                                </div>
                                <t t-if="lastOdoHint">
                                    <div class="sf-task-recurring-hint" style="margin-left:0;"><t t-esc="lastOdoHint"/></div>
                                </t>
                                <t t-if="showHighOdometerWarning">
                                    <div class="sf-required-msg">Unusually high odometer reading detected. Kindly validate for accuracy.</div>
                                </t>
                                <t t-if="odometerConflictMessage">
                                    <div class="sf-required-msg"><t t-esc="odometerConflictMessage"/></div>
                                </t>
                                <t t-if="state.attemptedSave and state.form.odometer === ''">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>
                        </t>
                    </div>

                    <t t-if="state.form.vehicle_id">
                        <div class="sf-mileage-top-row">
                            <div class="sf-form-field sf-form-field-vehicle">
                                <label class="sf-form-label">Issue</label>
                                <input class="sf-form-input" type="text" t-att-class="state.attemptedSave and !state.form.name ? 'sf-input-invalid' : ''" t-att-value="state.form.name" t-on-input="(ev) => this.onField('name', ev.target.value)" placeholder="Issue Name"/>
                                <t t-if="state.attemptedSave and !state.form.name">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>
                        </div>

                        <div class="sf-mileage-top-row">
                            <div class="sf-form-field sf-mileage-comments-field">
                                <label class="sf-form-label">Issue Description</label>
                                <input class="sf-form-input" type="text" t-att-value="state.form.description" t-on-input="(ev) => this.onField('description', ev.target.value)" placeholder="Describe the issue"/>
                            </div>
                        </div>

                        <div class="sf-mileage-top-row">
                            <div class="sf-form-field sf-form-field-vehicle">
                                <label class="sf-form-label">Reported Date</label>
                                <div class="sf-cal-wrap">
                                    <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onToggleReportedDateCalendar">
                                        <span t-att-class="state.form.reported_date ? '' : 'sf-cal-placeholder'"><t t-esc="reportedDateCalendarDisplay || 'dd/mm/yyyy'"/></span>
                                        <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                    </button>
                                    <t t-if="state.showReportedDateCalendar">
                                        <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                            <div class="sf-cal-header">
                                                <span class="sf-cal-title"><t t-esc="reportedDateCalendarLabel"/></span>
                                                <button type="button" class="sf-cal-nav" t-on-click="onReportedDateCalendarNextMonth">&#8250;</button>
                                            </div>
                                            <div class="sf-cal-dropdown-row">
                                                <select class="sf-cal-select" t-on-change="onReportedDateCalendarMonthSelect">
                                                    <t t-foreach="reportedDateCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                                        <option t-att-value="mo.value" t-att-selected="mo.value === state.reportedDateCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                                    </t>
                                                </select>
                                                <select class="sf-cal-select" t-on-change="onReportedDateCalendarYearSelect">
                                                    <t t-foreach="reportedDateCalendarYearOptions" t-as="yr" t-key="yr">
                                                        <option t-att-value="yr" t-att-selected="yr === state.reportedDateCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                                    </t>
                                                </select>
                                            </div>
                                            <div class="sf-cal-weekdays">
                                                <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                            </div>
                                            <div class="sf-cal-grid">
                                                <t t-foreach="reportedDateCalendarDays" t-as="c" t-key="c_index">
                                                    <button type="button"
                                                            t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.form.reported_date ? ' sf-cal-day-selected' : '')"
                                                            t-att-disabled="c.muted"
                                                            t-on-click="() => this.onSelectReportedDate(c.iso)">
                                                        <t t-esc="c.day"/>
                                                    </button>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                            </div>
                            <div class="sf-form-field sf-form-field-vehicle">
                                <label class="sf-form-label">Reported Time</label>
                                <input class="sf-form-input" type="time" t-att-value="state.form.reported_time" t-on-change="(ev) => this.onField('reported_time', ev.target.value)"/>
                            </div>
                        </div>

                        <div class="sf-mileage-top-row">
                            <div class="sf-form-field sf-form-field-vehicle">
                                <label class="sf-form-label">Reported By</label>
                                <select class="sf-form-select" t-on-change="(ev) => this.onField('reported_by_id', ev.target.value)">
                                    <t t-foreach="state.users" t-as="u" t-key="u.id">
                                        <option t-att-value="u.id" t-att-selected="this.isSel(u.id, state.form.reported_by_id)"><t t-esc="u.name"/></option>
                                    </t>
                                </select>
                            </div>
                            <div class="sf-form-field sf-form-field-vehicle">
                                <label class="sf-form-label">Source</label>
                                <div class="sf-form-input" style="background:#f7f8fa;color:#6c757d;display:flex;align-items:center;"><t t-esc="sourceLabel"/></div>
                            </div>
                        </div>

                        <div class="sf-form-field sf-mileage-comments-field">
                            <label class="sf-form-label">Comments</label>
                            <input class="sf-form-input" type="text" t-att-value="state.form.comments" t-on-input="(ev) => this.onField('comments', ev.target.value)" placeholder="Comments"/>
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
                                            <div class="sf-ts-attach-chip">
                                                <span class="sf-ts-attach-chip-name"><t t-esc="att.name"/></span>
                                                <span class="sf-ts-attach-chip-remove" t-on-click.stop="() => this.onRemoveAttachment(att.key)">&#10005;</span>
                                            </div>
                                        </t>
                                        <button type="button" class="sf-ts-attach-add-btn" t-on-click.stop="onClickAttachmentZone">
                                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                                        </button>
                                    </div>
                                </t>
                            </div>
                            <input type="file" multiple="multiple" class="sf-attach-file-input" t-ref="attachmentInput" t-on-change="onAttachmentFileChange" style="display:none;"/>
                        </div>
                    </t>
                </div>

                <t t-if="state.form.vehicle_id">
                <div class="sf-issue-form-side">
                    <div class="sf-form-field sf-desktop-only">
                        <label class="sf-form-label">Status</label>
                        <div>
                            <span t-attf-class="sf-badge {{statusMeta.cls}}"><t t-esc="statusMeta.label"/></span>
                        </div>
                    </div>
                    <div class="sf-form-field sf-issue-priority-field">
                        <label class="sf-form-label">Priority</label>
                        <select class="sf-form-select" t-att-class="state.attemptedSave and !state.form.priority ? 'sf-input-invalid' : ''" t-on-change="(ev) => this.onField('priority', ev.target.value)">
                            <option value="" t-att-selected="state.form.priority === ''">Select Priority</option>
                            <option value="low" t-att-selected="state.form.priority === 'low'">Low</option>
                            <option value="medium" t-att-selected="state.form.priority === 'medium'">Medium</option>
                            <option value="high" t-att-selected="state.form.priority === 'high'">High</option>
                        </select>
                        <t t-if="state.attemptedSave and !state.form.priority">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>
                    <label class="sf-issue-oos-toggle-row">
                        <span class="sf-issue-oos-switch">
                            <input type="checkbox" t-att-checked="state.form.out_of_service" t-on-change="(ev) => this.onField('out_of_service', ev.target.checked)"/>
                            <span class="sf-issue-oos-slider"></span>
                        </span>
                        Asset out of service
                    </label>
                </div>
                </t>
            </div>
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
            if (!ev.target.closest(".sf-cal-wrap")) {
                this.state.showReportedDateCalendar = false;
            }
            if (!ev.target.closest(".sf-hdr-dd-wrap")) {
                this.state.showCloseMenu = false;
            }
        });

        /* Mobile bottom-sheet drag for the vehicle picker — imperative,
           not state-driven, so dragging stays smooth. Copied verbatim
           from sf_vehicle_renewal_form.js. */
        this._ddDragMove = (ev) => {
            if (!this._ddDragPanel) return;
            const dy = ev.clientY - this._ddDragStartY;
            const vh = window.innerHeight;
            const newHeight = Math.max(vh * 0.3, Math.min(vh * 0.94, this._ddDragStartHeight - dy));
            this._ddDragPanel.style.height = newHeight + "px";
        };
        this._ddDragUp = () => {
            window.removeEventListener("pointermove", this._ddDragMove);
            window.removeEventListener("pointerup", this._ddDragUp);
            const panel = this._ddDragPanel;
            this._ddDragPanel = null;
            if (!panel) return;
            panel.classList.remove("sf-dd-dragging");
            const vh = window.innerHeight;
            const h = panel.getBoundingClientRect().height;
            panel.style.height = "";
            if (h < vh * 0.32) {
                this.state.showVehicleDropdown = false;
                this.state.dropdownExpanded = false;
            } else {
                this.state.dropdownExpanded = h > vh * 0.72;
            }
        };

        const params = this.props.action && this.props.action.params || {};
        this.state = useState({
            loading: true,
            resId: params.resId || false,
            vehicles: [],
            users: [],
            showVehicleDropdown: false,
            dropdownExpanded: false,
            vehicleSearchText: "",
            showReportedDateCalendar: false,
            reportedDateCalendarMonth: new Date(),
            attemptedSave: false,
            showCloseMenu: false,
            form: {
                vehicle_id: "",
                name: "",
                description: "",
                priority: "",
                reported_date: this._todayLocal(),
                reported_time: this._nowTimeLocal(),
                reported_by_id: "",
                odometer: "",
                close_date: "",
                out_of_service: false,
                comments: "",
                attachments: [],
                lastOdoValue: null,
                lastOdoDate: "",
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
        const [vehicles, users] = await Promise.all([
            this.orm.searchRead(
                "simply.fleet.vehicle",
                [],
                ["id", "name", "vehicle_type_id", "state", "initial_odometer"],
                { limit: 0, context: { active_test: false } }
            ),
            this.orm.searchRead(
                "res.users",
                [["share", "=", false]],
                ["id", "name"],
                { limit: 0 }
            ),
        ]);
        this.state.vehicles = vehicles.map(v => ({
            ...v,
            type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
        }));
        this.state.users = users;

        if (this.state.resId) {
            const [rec] = await this.orm.read("simply.fleet.issue", [this.state.resId], [
                "vehicle_id", "name", "description", "status", "priority", "reported_date",
                "reported_time", "reported_by_id", "odometer", "close_date", "out_of_service",
                "comments", "attachment_ids",
            ]);
            Object.assign(this.state.form, {
                vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : "",
                name: rec.name || "",
                description: rec.description || "",
                status: rec.status || "open",
                priority: rec.priority || "",
                reported_date: rec.reported_date || this.state.form.reported_date,
                reported_time: rec.reported_time || this.state.form.reported_time,
                reported_by_id: Array.isArray(rec.reported_by_id) ? rec.reported_by_id[0] : (rec.reported_by_id || ""),
                odometer: rec.odometer || "",
                close_date: rec.close_date || "",
                out_of_service: !!rec.out_of_service,
                comments: rec.comments || "",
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
            if (this.state.form.vehicle_id) await this._recomputeLastOdo();
        } else {
            const me = users.find(u => u.id === this.user.userId);
            if (me) this.state.form.reported_by_id = me.id;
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

    get statusMeta() {
        if (!this.state.resId) return { label: "New", cls: "sf-badge-info" };
        return STATUS_META[this.state.form.status] || STATUS_META.open;
    }
    get sourceLabel() {
        const u = this.state.users.find(x => this.isSel(x.id, this.state.form.reported_by_id));
        return "Added via website by " + (u ? u.name : "-");
    }

    get lastOdoHint() {
        if (this.state.form.lastOdoValue === null) return "";
        const val = this.state.form.lastOdoValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        if (!this.state.form.lastOdoDate) return "No previous odometer recorded for this vehicle.";
        return "Last Odo: " + val + " Km (Dt: " + this.state.form.lastOdoDate + ")";
    }
    get showHighOdometerWarning() {
        const odo = parseFloat(this.state.form.odometer) || 0;
        const prev = this.state.form.lastOdoValue || 0;
        if (!odo || !prev) return false;
        return (odo - prev) > 2000;
    }
    get odometerConflictMessage() {
        const odo = parseFloat(this.state.form.odometer) || 0;
        if (!odo) return "";
        const prev = this.state.form.lastOdoValue || 0;
        if (!prev || odo >= prev) return "";
        return "You cannot enter " + Math.round(odo) + ". A record with " +
            prev.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
            " exists on " + this.state.form.lastOdoDate + " in Fill-ups.";
    }
    async _recomputeLastOdo() {
        const lastFuelLog = await this.orm.searchRead(
            "simply.fleet.fuel.log",
            [["vehicle_id", "=", parseInt(this.state.form.vehicle_id)]],
            ["odometer", "date"], { order: "date desc, id desc", limit: 1 }
        );
        if (lastFuelLog.length) {
            this.state.form.lastOdoValue = lastFuelLog[0].odometer;
            this.state.form.lastOdoDate = this._formatDatePart(lastFuelLog[0].date);
        } else {
            const vehicle = this.selectedVehicle;
            this.state.form.lastOdoValue = (vehicle && vehicle.initial_odometer) || 0;
            this.state.form.lastOdoDate = "";
        }
    }
    _formatDatePart(dateStr) {
        if (!dateStr) return "";
        const d = new Date(dateStr + "T00:00:00");
        if (isNaN(d)) return "";
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }

    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleDropdown = !this.state.showVehicleDropdown;
        this.state.vehicleSearchText = "";
        this.state.dropdownExpanded = false;
    }
    onDdHandlePointerDown(ev) {
        const panel = ev.currentTarget.closest(".sf-dd-panel");
        if (!panel) return;
        ev.preventDefault();
        this._ddDragPanel = panel;
        this._ddDragStartY = ev.clientY;
        this._ddDragStartHeight = panel.getBoundingClientRect().height;
        panel.classList.add("sf-dd-dragging");
        window.addEventListener("pointermove", this._ddDragMove);
        window.addEventListener("pointerup", this._ddDragUp);
    }
    onVehicleSearchInput(ev) { this.state.vehicleSearchText = ev.target.value; }
    onClearVehicleSearch() { this.state.vehicleSearchText = ""; }
    async onSelectVehicleFromDropdown(id) {
        this.state.form.vehicle_id = id;
        this.state.showVehicleDropdown = false;
        await this._recomputeLastOdo();
    }

    onField(key, value) { this.state.form[key] = value; }

    /* ── Custom calendar for Reported Date ───────────────────────── */
    get reportedDateCalendarDisplay() {
        const v = this.state.form.reported_date;
        if (!v) return "";
        const d = new Date(v + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${dd}/${mm}/${d.getFullYear()}`;
    }
    get reportedDateCalendarLabel() {
        return this.state.reportedDateCalendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    get reportedDateCalendarMonthOptions() {
        return SF_CAL_MONTH_NAMES.map((name, i) => ({ value: i, label: name }));
    }
    get reportedDateCalendarYearOptions() {
        return sfCalYearOptions(this.state.reportedDateCalendarMonth.getFullYear());
    }
    onReportedDateCalendarMonthSelect(ev) {
        const m = this.state.reportedDateCalendarMonth;
        this.state.reportedDateCalendarMonth = new Date(m.getFullYear(), parseInt(ev.target.value), 1);
    }
    onReportedDateCalendarYearSelect(ev) {
        const m = this.state.reportedDateCalendarMonth;
        this.state.reportedDateCalendarMonth = new Date(parseInt(ev.target.value), m.getMonth(), 1);
    }
    get reportedDateCalendarDays() {
        const view = this.state.reportedDateCalendarMonth;
        const year = view.getFullYear();
        const month = view.getMonth();
        const firstDay = new Date(year, month, 1);
        const startOffset = firstDay.getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const cells = [];
        for (let i = 0; i < startOffset; i++) cells.push({ day: "", muted: true, iso: null });
        for (let d = 1; d <= daysInMonth; d++) {
            const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            cells.push({ day: d, muted: false, iso });
        }
        while (cells.length % 7 !== 0) cells.push({ day: "", muted: true, iso: null });
        return cells;
    }
    onToggleReportedDateCalendar(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showReportedDateCalendar) { this.state.showReportedDateCalendar = false; return; }
        const base = this.state.form.reported_date ? new Date(this.state.form.reported_date + "T00:00:00") : new Date();
        this.state.reportedDateCalendarMonth = new Date(base.getFullYear(), base.getMonth(), 1);
        this.state.showReportedDateCalendar = true;
    }
    onReportedDateCalendarNextMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.reportedDateCalendarMonth;
        this.state.reportedDateCalendarMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    onSelectReportedDate(iso) {
        if (!iso) return;
        this.onField("reported_date", iso);
        this.state.showReportedDateCalendar = false;
    }

    /* ── Attachments ──────────────────────────────────────────── */
    onClickAttachmentZone() {
        if (this.attachmentInputRef.el) this.attachmentInputRef.el.click();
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
                    name: file.name,
                    data: reader.result.split(",")[1],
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
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_issue_shell" });
    }

    onToggleCloseMenu() { this.state.showCloseMenu = !this.state.showCloseMenu; }

    onCloseIssueOnly() {
        this.state.showCloseMenu = false;
        if (!this.state.resId) return;
        this.state.form.status = "closed";
    }

    onCloseWithServiceEntry() {
        this.state.showCloseMenu = false;
        if (!this.state.resId) return;
        this.state.form.status = "closed";
    }

    async onHeaderCreateWorkOrder() {
        if (!this.state.resId) return;
        await this.action.doAction({
            type: "ir.actions.client",
            tag: "sf_work_order_form",
            params: {
                vehicleId: parseInt(this.state.form.vehicle_id),
                issueIds: [this.state.resId],
                notes: "Created for Issue " + this.state.form.name,
            },
        });
    }

    async onSave() {
        this.state.attemptedSave = true;
        const f = this.state.form;
        if (!f.vehicle_id) return;
        if (!f.name) return;
        if (f.odometer === "") return;
        if (!f.priority) return;
        if (this.odometerConflictMessage) return;

        const newFiles = f.attachments.filter(a => a.isNew);
        const existingIds = f.attachments.filter(a => !a.isNew).map(a => a.id);
        let newIds = [];
        if (newFiles.length) {
            newIds = await Promise.all(newFiles.map(async (file) => {
                const createdAtt = await this.orm.create("ir.attachment", [{
                    name: file.name,
                    datas: file.data,
                    res_model: "simply.fleet.issue",
                    res_id: this.state.resId || false,
                }]);
                return createdAtt[0];
            }));
        }

        const vals = {
            vehicle_id: parseInt(f.vehicle_id),
            name: f.name,
            status: f.status || undefined,
            description: f.description || false,
            priority: f.priority || "not_set",
            reported_date: f.reported_date || false,
            reported_time: f.reported_time || false,
            reported_by_id: f.reported_by_id ? parseInt(f.reported_by_id) : false,
            odometer: f.odometer !== "" ? parseFloat(f.odometer) : 0,
            close_date: f.close_date || false,
            out_of_service: f.out_of_service,
            comments: f.comments || false,
            attachment_ids: [[6, 0, existingIds.concat(newIds)]],
        };

        let resId = this.state.resId;
        const isNew = !resId;
        if (resId) {
            await this.orm.write("simply.fleet.issue", [resId], vals);
        } else {
            const created = await this.orm.create("simply.fleet.issue", [vals]);
            resId = created[0];
        }

        const closeNotif = this.notification.add(
            isNew ? "Issue added successfully" : "Issue updated successfully",
            { type: "success", sticky: false }
        );
        setTimeout(() => {
            try {
                if (typeof closeNotif === "function") closeNotif();
                else if (closeNotif && typeof closeNotif.close === "function") closeNotif.close();
            } catch (e) { /* no-op */ }
        }, 2000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_issue_shell" });
    }
}

registry.category("actions").add("sf_issue_form", SfIssueFormView);
