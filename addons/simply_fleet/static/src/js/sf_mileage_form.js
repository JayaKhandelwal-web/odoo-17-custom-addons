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

const SF_CAL_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function sfCalYearOptions(centerYear) {
    const years = [];
    for (let y = centerYear - 5; y <= centerYear + 10; y++) years.push(y);
    return years;
}

class SfMileageFormView extends Component {
    static components = {};

    get commentsPlaceholder() {
        return window.innerWidth < 768 ? "Add comments..." : "Comments";
    }

    static template = xml`
<div class="sf-inspection-page" id="sf_mileage_form_root">
    <div class="sf-hdr">
        <button class="sf-mob-back-btn sf-mob-only" t-on-click="onCancel" aria-label="Back">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Mileage' : 'Add Mileage'"/></span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-save-btn" t-att-class="state.saving ? 'sf-save-btn-saving' : ''" t-att-disabled="state.saving" t-on-click="onSave">Save</button>
            <t t-if="state.resId">
                <span class="sf-mob-delete-btn sf-mob-only" aria-label="Delete" t-on-click="onOpenDeleteConfirm">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
                </span>
            </t>
            <button class="sf-cancel-btn" t-on-click="onCancel">Cancel</button>
        </div>
    </div>

    <t t-if="state.loading">
        <div class="sf-card sf-form-card">
            <div class="sf-loading">Loading&#8230;</div>
        </div>
    </t>
    <t t-else="">
        <!-- Mobile-only vehicle bar — reuses the same dropdown state/panel
             as the desktop field below (see .sf-dd-wrap there); it's a
             sibling trigger, not a duplicate panel. -->
        <div class="sf-mob-veh-bar sf-mob-only" t-on-click="onToggleVehicleDropdown">
            <span class="sf-mob-veh-icon"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:22px;height:22px;"/></span>
            <span class="sf-mob-veh-name"><t t-esc="selectedVehicle ? selectedVehicle.name : 'Select vehicle'"/></span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
        </div>

        <div class="sf-card sf-form-card">
            <div class="sf-mob-section-card">
            <div class="sf-mob-section-title sf-mob-only">Mileage Details</div>
            <div class="sf-mileage-top-row">
                <div class="sf-form-field sf-form-field-vehicle">
                    <label class="sf-form-label">Vehicle</label>
                    <div class="sf-dd-wrap">
                        <button type="button" class="sf-form-select sf-dd-toggle" t-on-click="onToggleVehicleDropdown">
                            <span><t t-esc="selectedVehicle ? selectedVehicle.name : 'Search vehicles'"/></span>
                        </button>
                        <t t-if="state.showVehicleDropdown">
                            <div class="sf-dd-panel" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                                <div class="sf-dd-handle-wrap sf-mob-only" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                                <div class="sf-dd-title sf-mob-only">All vehicles</div>
                                <div class="sf-dd-search">
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                    <input type="text" t-att-value="state.vehicleSearchText" t-on-input="onVehicleSearchInput" placeholder="Search" autofocus="autofocus"/>
                                    <label class="sf-dd-search-label">Search</label>
                                    <t t-if="state.vehicleSearchText">
                                        <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearVehicleSearch" aria-label="Clear search">&#10005;</button>
                                    </t>
                                </div>
                                <div class="sf-dd-list">
                                    <t t-foreach="filteredVehicles" t-as="v" t-key="v.id">
                                        <div class="sf-dd-item sf-dd-veh-item" t-att-class="this.isSel(v.id, state.form.vehicle_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleFromDropdown(v.id)">
                                            <span class="sf-dd-veh-icon"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:20px;height:20px;"/></span>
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
                        <div class="sf-required-msg sf-desktop-only">This is required</div>
                    </t>
                </div>

                    <div class="sf-form-field sf-form-field-vehicle sf-desktop-only">
                        <label class="sf-form-label">Entered By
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

                    <div class="sf-form-field sf-form-field-vehicle sf-mob-only sf-mileage-enteredby-field">
                        <label class="sf-form-label">Entered by</label>
                        <div class="sf-mob-filled-by-row">
                            <span class="sf-mob-filled-by-name"><t t-esc="selectedDriverName || 'Unassigned User'"/></span>
                            <a class="sf-mob-filled-by-change" t-on-click="onToggleDriverDropdown">Change</a>
                        </div>
                        <t t-if="state.showDriverDropdown">
                            <div class="sf-dd-backdrop sf-mob-only" t-att-class="state.closingDriverDropdown ? 'sf-dd-closing' : ''" t-on-click="closeDriverDropdown"/>
                            <div class="sf-dd-panel sf-mob-only" t-att-class="(state.dropdownExpanded ? 'sf-dd-expanded' : '') + (state.closingDriverDropdown ? ' sf-dd-closing' : '')" t-on-click.stop="() => {}">
                                <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                                <div class="sf-dd-title">Select user</div>
                                <div class="sf-dd-search">
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                    <input type="text" t-att-value="state.driverSearchText" t-on-input="onDriverSearchInput" placeholder="Search" autofocus="autofocus"/>
                                    <label class="sf-dd-search-label">Search</label>
                                    <t t-if="state.driverSearchText">
                                        <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearDriverSearch" aria-label="Clear search">&#10005;</button>
                                    </t>
                                </div>
                                <div class="sf-dd-list">
                                    <t t-foreach="filteredDrivers" t-as="d" t-key="d.id">
                                        <div class="sf-dd-item sf-mob-driver-item" t-att-class="this.isSel(d.id, state.form.driver_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectDriver(d.id)">
                                            <span class="sf-mob-driver-avatar">
                                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                                            </span>
                                            <span class="sf-mob-driver-info">
                                                <span class="sf-mob-driver-name"><t t-esc="d.name"/></span>
                                                <t t-if="d.work_email">
                                                    <span class="sf-mob-driver-email"><t t-esc="d.work_email"/></span>
                                                </t>
                                            </span>
                                        </div>
                                    </t>
                                    <t t-if="filteredDrivers.length === 0">
                                        <div class="sf-dd-empty">No matches</div>
                                    </t>
                                </div>
                            </div>
                        </t>
                    </div>
            </div>

                <div class="sf-form-field sf-form-field-vehicle sf-mileage-date-field">
                    <label class="sf-form-label">Date</label>
                    <div class="sf-cal-wrap">
                        <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onToggleMileageDateCalendar">
                            <span t-att-class="state.form.date ? '' : 'sf-cal-placeholder'"><t t-esc="mileageDateCalendarDisplay || 'Date'"/></span>
                            <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                        </button>
                        <t t-if="state.showMileageDateCalendar">
                            <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                <div class="sf-cal-header">
                                    <span class="sf-cal-title"><t t-esc="mileageDateCalendarLabel"/></span>
                                    <button type="button" class="sf-cal-nav" t-on-click="onMileageDateCalendarNextMonth">&#8250;</button>
                                </div>
                                <div class="sf-cal-dropdown-row">
                                    <select class="sf-cal-select" t-on-change="onMileageDateCalendarMonthSelect">
                                        <t t-foreach="mileageDateCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                            <option t-att-value="mo.value" t-att-selected="mo.value === state.mileageDateCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                        </t>
                                    </select>
                                    <select class="sf-cal-select" t-on-change="onMileageDateCalendarYearSelect">
                                        <t t-foreach="mileageDateCalendarYearOptions" t-as="yr" t-key="yr">
                                            <option t-att-value="yr" t-att-selected="yr === state.mileageDateCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                        </t>
                                    </select>
                                </div>
                                <div class="sf-cal-weekdays">
                                    <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                </div>
                                <div class="sf-cal-grid">
                                    <t t-foreach="mileageDateCalendarDays" t-as="c" t-key="c_index">
                                        <button type="button"
                                                t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.form.date ? ' sf-cal-day-selected' : '')"
                                                t-att-disabled="c.muted"
                                                t-on-click="() => this.onSelectMileageDate(c.iso)">
                                            <t t-esc="c.day"/>
                                        </button>
                                    </t>
                                </div>
                            </div>
                        </t>
                    </div>
                </div>
            </div>

            <div class="sf-mob-section-card">
            <div class="sf-mob-section-title sf-mob-only">Odometer Reading</div>
                <div class="sf-mileage-odo-row">
                    <div class="sf-form-field sf-form-field-vehicle">
                        <label class="sf-form-label">Starting Odo</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" t-att-class="((state.attemptedSave and !state.form.showDistanceInput and !state.form.start_km) or startOdoConflictMessage) ? 'sf-input-invalid' : ''" type="number" placeholder="Starting Odo" t-att-value="state.form.start_km" t-att-disabled="state.form.showDistanceInput" t-on-input="(ev) => this.onField('start_km', ev.target.value)"/>
                            <span class="sf-input-suffix"><span class="sf-desktop-only">Km</span><span class="sf-mob-only">Kilometers</span></span>
                        </div>
                        <t t-if="lastOdoHint and !state.form.showDistanceInput and !state.resId">
                            <div class="sf-task-recurring-hint" style="margin-left:0;"><t t-esc="lastOdoHint"/></div>
                        </t>
                        <t t-if="showHighStartOdoWarning and !state.resId">
                            <div class="sf-required-msg">Unusually high odometer reading detected. Kindly validate for accuracy.</div>
                        </t>
                        <t t-if="state.attemptedSave and !state.form.showDistanceInput and !state.form.start_km">
                            <div class="sf-required-msg sf-desktop-only">This is required</div>
                        </t>
                        <t t-if="startOdoConflictMessage">
                            <div class="sf-required-msg"><t t-esc="startOdoConflictMessage"/></div>
                        </t>
                    </div>
                    <div class="sf-form-field sf-form-field-vehicle sf-mileage-ending-odo-field">
                        <label class="sf-form-label">Ending Odo</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" t-att-class="odometerConflictMessage ? 'sf-input-invalid' : ''" type="number" placeholder="Ending Odo" t-att-value="state.form.end_km" t-att-disabled="state.form.showDistanceInput" t-on-input="(ev) => this.onField('end_km', ev.target.value)"/>
                            <span class="sf-input-suffix"><span class="sf-desktop-only">Km</span><span class="sf-mob-only">Kilometers</span></span>
                        </div>
                        <!-- Editing an existing (non-distance) record shows the
                             "Last Odo" hint/warning here instead of under
                             Starting Odo — both fields already hold real saved
                             values on edit, unlike a new entry where Starting
                             Odo is the one being actively filled in. -->
                        <t t-if="lastOdoHint and !state.form.showDistanceInput and state.resId">
                            <div class="sf-task-recurring-hint" style="margin-left:0;"><t t-esc="lastOdoHint"/></div>
                        </t>
                        <t t-if="showHighStartOdoWarning and state.resId">
                            <div class="sf-required-msg">Unusually high odometer reading detected. Kindly validate for accuracy.</div>
                        </t>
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
                    <div class="sf-form-field sf-form-field-vehicle sf-mileage-distance-field">
                        <label class="sf-form-label">Distance</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.distance ? 'sf-input-invalid' : ''" type="number" placeholder="Distance" t-att-value="state.form.distance" t-on-input="onDistanceChange"/>
                            <span class="sf-input-suffix"><span class="sf-desktop-only">Km</span><span class="sf-mob-only">Kilometers</span></span>
                        </div>
                        <t t-if="lastOdoHint">
                            <div class="sf-task-recurring-hint" style="margin-left:0;"><t t-esc="lastOdoHint"/></div>
                        </t>
                        <t t-if="showHighDistanceWarning">
                            <div class="sf-required-msg">Unusually high odometer reading detected. Kindly validate for accuracy.</div>
                        </t>
                        <t t-if="state.attemptedSave and !state.form.distance">
                            <div class="sf-required-msg sf-desktop-only">This is required</div>
                        </t>
                    </div>
                </t>
            </div>

            <div class="sf-mob-section-card">
            <div class="sf-mob-section-title sf-mob-only">Comments</div>
                <div class="sf-form-field sf-mileage-comments-field">
                    <label class="sf-form-label"><span class="sf-desktop-only">Comments</span><span class="sf-mob-only">Add comments...</span></label>
                    <textarea class="sf-form-textarea" t-att-placeholder="commentsPlaceholder" t-on-input="(ev) => this.onField('comments', ev.target.value)"><t t-esc="state.form.comments"/></textarea>
                </div>
            </div>
        </div>
        <t t-if="state.showVehicleDropdown">
            <div class="sf-dd-backdrop sf-mob-only"/>
        </t>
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
    <t t-if="state.saving">
        <div class="sf-saving-overlay sf-mob-only">
            <div class="sf-saving-bar"/>
        </div>
    </t>
    <t t-if="state.showDeleteConfirm">
        <div class="sf-mob-delete-overlay" t-on-click="onCloseDeleteConfirm">
            <div class="sf-mob-delete-dialog" t-on-click.stop="() => {}">
                <div class="sf-mob-delete-icon">
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#f5a623" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-mob-delete-title">Are you sure?</div>
                <div class="sf-mob-delete-text">This action cannot be undone. All values and associated fields will be lost</div>
                <div class="sf-mob-delete-actions">
                    <button class="sf-mob-delete-btn-no" t-on-click="onCloseDeleteConfirm">No</button>
                    <button class="sf-mob-delete-btn-yes" t-on-click="onConfirmDeleteMileage">Yes, delete it</button>
                </div>
            </div>
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap") && !ev.target.closest(".sf-mob-veh-bar")) {
                this.state.showVehicleDropdown = false;
            }
            if (!ev.target.closest(".sf-mob-filled-by-row") && !ev.target.closest(".sf-dd-panel")) {
                this.closeDriverDropdown();
            }
            if (!ev.target.closest(".sf-cal-wrap")) this.state.showMileageDateCalendar = false;
        });

        /* Mobile bottom-sheet drag (vehicle picker) — imperative, not
           state-driven, so dragging stays smooth (no re-render per
           pointermove). Bound once here so add/removeEventListener see
           the same function reference. */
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
                this.state.showDriverDropdown = false;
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
            drivers: [],
            showVehicleDropdown: false,
            vehicleSearchText: "",
            showDriverDropdown: false,
            closingDriverDropdown: false,
            driverSearchText: "",
            dropdownExpanded: false,
            attemptedSave: false,
            saving: false,
            showDeleteConfirm: false,
            showMileageDateCalendar: false,
            mileageDateCalendarMonth: new Date(),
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
            this.orm.searchRead("hr.employee", [["job_title", "ilike", "driver"]], ["id", "name", "work_email"], { limit: 0 }),
        ]);
        this.state.vehicles = vehicles.map(v => ({
            ...v,
            type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
        }));
        this.state.drivers = drivers;

        if (this.state.resId) {
            const [rec] = await this.orm.read("simply.fleet.mileage", [this.state.resId], [
                "vehicle_id", "driver_id", "date", "start_km", "end_km", "distance", "comments", "is_distance_entry",
            ]);
            Object.assign(this.state.form, {
                vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : "",
                driver_id: Array.isArray(rec.driver_id) ? rec.driver_id[0] : "",
                date: rec.date || this.state.form.date,
                comments: rec.comments || "",
                showDistanceInput: !!rec.is_distance_entry,
                /* Distance-mode records store 0/distance in start_km/end_km
                   (see onSave) — only surface them in the Starting/Ending
                   Odo fields when the record was actually entered that way,
                   otherwise route the value into the Distance field instead. */
                start_km: rec.is_distance_entry ? "" : (rec.start_km || ""),
                end_km: rec.is_distance_entry ? "" : (rec.end_km || ""),
                distance: rec.is_distance_entry ? (rec.distance || "") : "",
            });
            /* "Last Odo" hint/warning only otherwise gets computed when the
               user re-picks a vehicle from the dropdown — an edit load
               never triggers that, so without this the hint/warning simply
               never showed on an existing record. */
            if (this.state.form.vehicle_id) await this._recomputeLastOdo();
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
    /* Same non-blocking heads-up as Starting Odo, but for the Distance
       field — the value entered there is saved straight into end_km
       (see onSave), so it's checked against the last known reading the
       same way. */
    get showHighDistanceWarning() {
        if (this.state.form.lastOdoValue === null) return false;
        if (this.state.form.distance === "") return false;
        const distance = parseFloat(this.state.form.distance) || 0;
        return distance > this.state.form.lastOdoValue;
    }
    get odometerConflictMessage() {
        const start = parseFloat(this.state.form.start_km) || 0;
        const end = parseFloat(this.state.form.end_km) || 0;
        if (!end || !start) return "";
        if (end < start) return "Ending Odo must be greater than or equal to Starting Odo";
        return "";
    }

    onField(key, value) { this.state.form[key] = value; }

    /* Custom calendar dropdown for Date (native <input type="date"> replaced
       with the reference dropdown pattern used across the module). */
    get mileageDateCalendarDisplay() {
        if (!this.state.form.date) return "";
        const d = new Date(this.state.form.date + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${dd}-${mm}-${d.getFullYear()}`;
    }
    get mileageDateCalendarLabel() {
        return this.state.mileageDateCalendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    get mileageDateCalendarMonthOptions() {
        return SF_CAL_MONTH_NAMES.map((name, i) => ({ value: i, label: name }));
    }
    get mileageDateCalendarYearOptions() {
        return sfCalYearOptions(this.state.mileageDateCalendarMonth.getFullYear());
    }
    onMileageDateCalendarMonthSelect(ev) {
        const m = this.state.mileageDateCalendarMonth;
        this.state.mileageDateCalendarMonth = new Date(m.getFullYear(), parseInt(ev.target.value), 1);
    }
    onMileageDateCalendarYearSelect(ev) {
        const m = this.state.mileageDateCalendarMonth;
        this.state.mileageDateCalendarMonth = new Date(parseInt(ev.target.value), m.getMonth(), 1);
    }
    get mileageDateCalendarDays() {
        const view = this.state.mileageDateCalendarMonth;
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
    onToggleMileageDateCalendar(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showMileageDateCalendar) { this.state.showMileageDateCalendar = false; return; }
        const base = this.state.form.date ? new Date(this.state.form.date + "T00:00:00") : new Date();
        this.state.mileageDateCalendarMonth = new Date(base.getFullYear(), base.getMonth(), 1);
        this.state.showMileageDateCalendar = true;
    }
    onMileageDateCalendarNextMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.mileageDateCalendarMonth;
        this.state.mileageDateCalendarMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    onSelectMileageDate(iso) {
        if (!iso) return;
        this.onField("date", iso);
        this.state.showMileageDateCalendar = false;
    }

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
        this.state.dropdownExpanded = false;
    }
    onVehicleSearchInput(ev) { this.state.vehicleSearchText = ev.target.value; }
    onClearVehicleSearch() { this.state.vehicleSearchText = ""; }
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

    get selectedDriverName() {
        const d = this.state.drivers.find(x => this.isSel(x.id, this.state.form.driver_id));
        return d ? d.name : "";
    }
    /* Slides up on open (CSS animation, fires on mount) and slides down
       on close — .sf-dd-closing plays the reverse animation, then the
       sheet unmounts once it finishes, instead of vanishing instantly. */
    closeDriverDropdown() {
        if (!this.state.showDriverDropdown || this.state.closingDriverDropdown) return;
        this.state.closingDriverDropdown = true;
        setTimeout(() => {
            this.state.showDriverDropdown = false;
            this.state.closingDriverDropdown = false;
        }, 200);
    }
    onToggleDriverDropdown(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showDriverDropdown) { this.closeDriverDropdown(); return; }
        this.state.showDriverDropdown = true;
        this.state.dropdownExpanded = false;
        this.state.driverSearchText = "";
    }
    onDriverSearchInput(ev) { this.state.driverSearchText = ev.target.value; }
    onClearDriverSearch() { this.state.driverSearchText = ""; }
    get filteredDrivers() {
        const kw = (this.state.driverSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.drivers;
        return this.state.drivers.filter(d => (d.name || "").toLowerCase().includes(kw));
    }
    onSelectDriver(id) {
        this.state.form.driver_id = id;
        this.closeDriverDropdown();
    }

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
        await this._recomputeLastOdo();
    }

    /* Same "last known odometer" lookup as _recomputeDefaults, split out
       so _load() can call it when opening an existing record for edit —
       without touching driver_id, which must stay whatever was actually
       saved on the record, not reset to the vehicle's current default. */
    async _recomputeLastOdo() {
        const vehicle = this.selectedVehicle;
        if (!vehicle) return;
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

    onOpenDeleteConfirm() {
        this.state.showDeleteConfirm = true;
    }
    onCloseDeleteConfirm() {
        this.state.showDeleteConfirm = false;
    }
    async onConfirmDeleteMileage() {
        this.state.showDeleteConfirm = false;
        await this.orm.unlink("simply.fleet.mileage", [this.state.resId]);
        const closeNotif = this.notification.add("Daily Mileage Deleted", { type: "success" });
        setTimeout(closeNotif, 3000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_mileage_shell" });
    }

    async onSave() {
        this.state.attemptedSave = true;
        const f = this.state.form;
        /* Surfaced one at a time, in field order, so the user isn't hit
           with every "This is required" message at once — fix the first,
           save again, see the next. Each repeated Save click closes the
           previous validation toast first so they don't stack up. Same
           recipe as the Fill-up form's onSave. */
        if (this._closeValidationNotif) { this._closeValidationNotif(); this._closeValidationNotif = null; }
        if (!f.vehicle_id) {
            this._closeValidationNotif = this.notification.add("Please select a vehicle", { type: "danger" });
            return;
        }
        if (!f.showDistanceInput && !parseFloat(f.start_km)) {
            this._closeValidationNotif = this.notification.add("Odometer cannot be empty", { type: "danger" });
            return;
        }
        if (f.showDistanceInput && !parseFloat(f.distance)) {
            this._closeValidationNotif = this.notification.add("Distance cannot be empty", { type: "danger" });
            return;
        }
        if (this.startOdoConflictMessage) {
            this._closeValidationNotif = this.notification.add(this.startOdoConflictMessage, { type: "danger" });
            return;
        }
        if (this.odometerConflictMessage) {
            this._closeValidationNotif = this.notification.add(this.odometerConflictMessage, { type: "danger" });
            return;
        }

        this.state.saving = true;
        /* Local saves usually resolve almost instantly, which meant the
           overlay set/unset within the same paint frame and never actually
           became visible — give the browser one tick to render it before
           firing the real save request (same trick Fill-up's onSave uses). */
        await new Promise(resolve => setTimeout(resolve, 400));

        const vals = {
            vehicle_id: parseInt(f.vehicle_id),
            driver_id: f.driver_id ? parseInt(f.driver_id) : false,
            date: f.date || false,
            start_km: f.showDistanceInput ? 0 : (parseFloat(f.start_km) || 0),
            end_km: f.showDistanceInput ? (parseFloat(f.distance) || 0) : (parseFloat(f.end_km) || 0),
            is_distance_entry: f.showDistanceInput,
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
