/** @odoo-module **/

import { Component, useState, useRef, onWillStart, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Custom-styled Add/Edit Fill-up page (Simply Fleet reference look).
   Replaces the native ir.actions.act_window form for simply.fleet.fuel.log
   create/edit. Mirrors sf_service_form.js's structure.

   Only the small, well-defined pieces of fuel_log.py's server-side
   @api.onchange logic are replicated here (previous-odometer lookup,
   fuel-type defaulting, the 25,000km replacement-warning threshold) —
   copied directly from the same source so behavior matches. Server-computed
   fields (total_amount, mileage) are never sent in the save payload; the
   model recomputes them correctly after create/write regardless of what
   the form shows live. */

/* Matches the reference app: only these two fuel types are offered here. */
const FUEL_TYPES = [
    { value: "petrol", label: "Gas/Petrol" },
    { value: "diesel", label: "Diesel" },
];

/* Both map to "petrol_pump" — this form has no tanker-selection UI, and
   "diesel_tanker" as station_type would silently trigger the separate
   simply_fleet_diesel_tanker addon's inventory deduction/stock check
   against a random tanker record, which doesn't apply to fill-ups made
   through this general external-station form. */
const FUEL_TO_STATION = { diesel: "petrol_pump", petrol: "petrol_pump" };

/* Vehicle status badge shown in the vehicle dropdown — driven by
   simply.fleet.vehicle.state, not the archive (active) flag. */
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

let _attachSeq = 1;

class SfFillupFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_fillup_form_root">
    <div class="sf-hdr">
        <button class="sf-mob-back-btn sf-mob-only" t-on-click="onCancel" aria-label="Back">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Fill-up' : 'Add Fill-up'"/></span>
        </div>
        <div class="sf-hdr-right">
            <span class="sf-mob-gear-btn sf-mob-only" aria-label="Settings">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
            </span>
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
        <!-- Mobile-only vehicle bar — reuses the same dropdown state/panel
             as the desktop field below (see .sf-dd-wrap there); it's a
             sibling trigger, not a duplicate panel. -->
        <div class="sf-mob-veh-bar sf-mob-only" t-on-click="onToggleVehicleDropdown">
            <span class="sf-mob-veh-icon"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:22px;height:22px;"/></span>
            <span class="sf-mob-veh-name"><t t-esc="selectedVehicle ? selectedVehicle.name : 'Select vehicle'"/></span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
        </div>

        <!-- Mobile-only — decorative for now, no OCR service wired up yet. -->
        <div class="sf-mob-ai-scan sf-mob-only" t-on-click="onClickAiScan">
            <span class="sf-mob-ai-scan-icon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V5a2 2 0 0 1 2-2h2"/><path d="M4 17v2a2 2 0 0 0 2 2h2"/><path d="M16 3h2a2 2 0 0 1 2 2v2"/><path d="M16 21h2a2 2 0 0 0 2-2v-2"/><line x1="7" y1="12" x2="17" y2="12"/></svg>
            </span>
            <div class="sf-mob-ai-scan-text">
                <div class="sf-mob-ai-scan-title">AI Scan Receipt</div>
                <div class="sf-mob-ai-scan-sub">Auto-fill form by scanning your fill-up receipt</div>
            </div>
            <span class="sf-mob-ai-scan-sparkle">&#10022;</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
        </div>

        <div class="sf-card sf-form-card">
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

            <t t-if="state.form.vehicle_id || isMobileView">
                <div class="sf-form-grid sf-form-grid-3">
                    <div class="sf-form-2col-fields">
                        <div class="sf-mob-section-card">
                        <div class="sf-mob-section-title sf-mob-section-title-first sf-mob-only">Fill-up Details</div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Date</label>
                            <div class="sf-cal-wrap">
                                <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onToggleFillupDateCalendar">
                                    <span t-att-class="dateValue ? '' : 'sf-cal-placeholder'"><t t-esc="fillupDateCalendarDisplay || 'Date'"/></span>
                                    <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                </button>
                                <t t-if="state.showFillupDateCalendar">
                                    <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                        <div class="sf-cal-header">
                                            <span class="sf-cal-title"><t t-esc="fillupDateCalendarLabel"/></span>
                                            <button type="button" class="sf-cal-nav" t-on-click="onFillupDateCalendarNextMonth">&#8250;</button>
                                        </div>
                                        <div class="sf-cal-dropdown-row">
                                            <select class="sf-cal-select" t-on-change="onFillupDateCalendarMonthSelect">
                                                <t t-foreach="fillupDateCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                                    <option t-att-value="mo.value" t-att-selected="mo.value === state.fillupDateCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                                </t>
                                            </select>
                                            <select class="sf-cal-select" t-on-change="onFillupDateCalendarYearSelect">
                                                <t t-foreach="fillupDateCalendarYearOptions" t-as="yr" t-key="yr">
                                                    <option t-att-value="yr" t-att-selected="yr === state.fillupDateCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                                </t>
                                            </select>
                                        </div>
                                        <div class="sf-cal-weekdays">
                                            <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                        </div>
                                        <div class="sf-cal-grid">
                                            <t t-foreach="fillupDateCalendarDays" t-as="c" t-key="c_index">
                                                <button type="button"
                                                        t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === dateValue ? ' sf-cal-day-selected' : '')"
                                                        t-att-disabled="c.muted"
                                                        t-on-click="() => this.onSelectFillupDate(c.iso)">
                                                    <t t-esc="c.day"/>
                                                </button>
                                            </t>
                                        </div>
                                    </div>
                                </t>
                            </div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Time</label>
                            <input class="sf-form-input" type="time" t-att-value="timeValue" t-on-change="onTimeChange"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Odometer</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.odometer ? 'sf-input-invalid' : ''" type="number" placeholder="Odometer" t-att-value="state.form.odometer" t-on-input="onOdometerChange"/>
                                <span class="sf-input-suffix sf-mob-odo-suffix">Km</span>
                            </div>
                            <div class="sf-task-recurring-hint" style="margin-left:0;">
                                <t t-if="state.form.previous_odometer">
                                    Last Odo: <t t-esc="state.form.previous_odometer"/> Km
                                    <t t-if="state.form.previous_odometer_date"> (Dt: <t t-esc="state.form.previous_odometer_date"/>)</t>
                                </t>
                                <t t-else=""><span class="sf-mob-hide-text">No previous fill-up recorded for this vehicle.</span></t>
                            </div>
                            <t t-if="showHighOdometerWarning">
                                <div class="sf-required-msg">Unusually high odometer reading detected. Kindly validate for accuracy.</div>
                            </t>
                            <t t-if="odometerConflictMessage">
                                <div class="sf-required-msg"><t t-esc="odometerConflictMessage"/></div>
                            </t>
                            <t t-if="state.attemptedSave and !state.form.odometer">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Quantity</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.liters ? 'sf-input-invalid' : ''" type="number" placeholder="Quantity" t-att-value="state.form.liters" t-on-input="(ev) => this.onField('liters', ev.target.value)"/>
                                <span class="sf-input-suffix sf-mob-qty-suffix" t-on-click.stop="onToggleQtyUnitDropdown"><t t-esc="qtyUnitShort"/><svg class="sf-mob-only" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></span>
                                <t t-if="state.showQtyUnitDropdown">
                                    <div class="sf-mob-qty-unit-panel sf-mob-only" t-on-click.stop="() => {}">
                                        <t t-foreach="qtyUnitOptions" t-as="u" t-key="u">
                                            <div class="sf-mob-qty-unit-item" t-att-class="u === state.qtyUnit ? 'sf-mob-qty-unit-item-active' : ''" t-on-click="() => this.onSelectQtyUnit(u)"><t t-esc="u"/></div>
                                        </t>
                                    </div>
                                </t>
                            </div>
                            <t t-if="state.attemptedSave and !state.form.liters">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        <div class="sf-form-field sf-form-field-span2 sf-mob-only">
                            <t t-if="state.mobInfoTooltip === 'partial'">
                                <div class="sf-mob-info-banner">A partial tank fill-up is when the tank is not filled to the brim. The efficiency against this record will be shown as 'n/a' until a full tank fill-up is performed.</div>
                            </t>
                            <div class="sf-mf-checkbox-row2 sf-mob-checkbox-row">
                                <label>
                                    <input type="checkbox" t-att-checked="state.form.fill_type === 'partial'" t-on-change="onTogglePartialTank"/>
                                    Partial Tank
                                </label>
                                <button type="button" class="sf-info-icon-wrap" t-on-click="() => this.onToggleMobInfo('partial')">
                                    <i class="fa fa-info-circle sf-info-icon"/>
                                </button>
                            </div>
                        </div>
                        <div class="sf-form-field sf-form-field-span2 sf-mob-only">
                            <t t-if="state.mobInfoTooltip === 'missed'">
                                <div class="sf-mob-info-banner">Select this option when you have missed recording one or more of your previous fill ups.</div>
                            </t>
                            <div class="sf-mf-checkbox-row2 sf-mob-checkbox-row">
                                <label>
                                    <input type="checkbox" t-att-checked="state.form.missed_previous_fillup" t-on-change="(ev) => this.onField('missed_previous_fillup', ev.target.checked)"/>
                                    Missed Previous Fill Up
                                </label>
                                <button type="button" class="sf-info-icon-wrap" t-on-click="() => this.onToggleMobInfo('missed')">
                                    <i class="fa fa-info-circle sf-info-icon"/>
                                </button>
                            </div>
                        </div>
                        <div class="sf-form-field sf-form-field-span2 sf-mob-only">
                            <label class="sf-form-label">Filled By</label>
                            <div class="sf-mob-filled-by-row">
                                <span class="sf-mob-filled-by-name"><t t-esc="selectedDriverName || 'Not set'"/></span>
                                <a class="sf-mob-filled-by-change" t-on-click="onToggleDriverDropdown">Change</a>
                            </div>
                            <t t-if="state.showDriverDropdown">
                                <div class="sf-dd-panel sf-mob-only" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                                    <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                                    <div class="sf-dd-title">Select user</div>
                                    <div class="sf-dd-search">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                        <input type="text" t-att-value="state.driverSearchText" t-on-input="onDriverSearchInput" placeholder="Search" autofocus="autofocus"/>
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
                            <t t-if="state.attemptedSave and !state.form.driver_id">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        </div>
                        <div class="sf-mob-section-card">
                        <div class="sf-mob-section-title sf-mob-only">Cost Information</div>
                        <div class="sf-form-field">
                            <label class="sf-form-label"><t t-esc="isMobileView ? 'Price/Ltr' : 'Cost/unit Ltr'"/></label>
                            <input class="sf-form-input" type="number" placeholder="Cost/unit Ltr" t-att-value="state.form.price_per_liter" t-on-input="(ev) => this.onField('price_per_liter', ev.target.value)"/>
                            <span class="sf-mob-currency-suffix sf-mob-only">INR</span>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Total Cost</label>
                            <input class="sf-form-input" type="text" readonly="readonly" placeholder="Total Cost" t-att-value="totalAmountDisplay"/>
                            <span class="sf-mob-currency-suffix sf-mob-only">INR</span>
                        </div>
                        <div class="sf-form-field sf-mob-only">
                            <label class="sf-form-label">Transaction Type</label>
                            <button type="button" class="sf-form-select sf-mob-txn-toggle" t-on-click.stop="onToggleTxnTypeDropdown">
                                <t t-esc="selectedTxnTypeName"/>
                            </button>
                            <t t-if="state.showTxnTypeDropdown">
                                <div class="sf-mob-inline-panel" t-on-click.stop="() => {}">
                                    <t t-foreach="state.transactionTypes" t-as="tt" t-key="tt.id">
                                        <div class="sf-mob-inline-panel-item" t-att-class="this.isSel(tt.id, state.form.transaction_type_id) ? 'sf-mob-inline-panel-item-active' : ''" t-on-click="() => this.onSelectTxnType(tt.id)"><t t-esc="tt.name"/></div>
                                    </t>
                                </div>
                            </t>
                        </div>
                        <t t-if="showMobCardNumberField">
                            <div class="sf-form-field sf-mob-only">
                                <label class="sf-form-label"><t t-esc="mobCardNumberPlaceholder"/></label>
                                <input class="sf-form-input" type="text" placeholder=" " t-att-inputmode="isMobCardNumberDigitsOnly ? 'numeric' : 'text'" t-att-maxlength="isMobCardNumberMax4 ? 4 : null" t-att-value="state.form.card_number" t-on-input="onMobCardNumberInput"/>
                            </div>
                        </t>

                        </div>
                        <div class="sf-mob-section-card">
                        <div class="sf-mob-section-title sf-mob-only">Fuel Information</div>
                        <div class="sf-form-field sf-desktop-only">
                            <label class="sf-form-label">Fuel Type</label>
                            <select class="sf-form-select" t-on-change="onFuelTypeChange">
                                <t t-foreach="fuelTypes" t-as="ft" t-key="ft.value">
                                    <option t-att-value="ft.value" t-att-selected="ft.value === state.form.fuel_type"><t t-esc="ft.label"/></option>
                                </t>
                            </select>
                        </div>
                        <div class="sf-form-field sf-desktop-only">
                            <label class="sf-form-label">Octane</label>
                            <input class="sf-form-input" type="text" placeholder="Octane" t-att-value="state.form.octane" t-on-input="(ev) => this.onField('octane', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-mob-fueltype-field sf-mob-only">
                            <label class="sf-form-label">Fuel Type</label>
                            <button type="button" class="sf-form-select sf-mob-txn-toggle" t-on-click.stop="onToggleFuelTypeDropdown">
                                <t t-esc="selectedFuelTypeLabel"/>
                            </button>
                            <t t-if="state.showFuelTypeDropdown">
                                <div class="sf-mob-inline-panel" t-on-click.stop="() => {}">
                                    <t t-foreach="fuelTypes" t-as="ft" t-key="ft.value">
                                        <div class="sf-mob-inline-panel-item" t-att-class="ft.value === state.form.fuel_type ? 'sf-mob-inline-panel-item-active' : ''" t-on-click="() => this.onSelectFuelType(ft.value)"><t t-esc="ft.label"/></div>
                                    </t>
                                </div>
                            </t>
                        </div>
                        <t t-if="state.form.fuel_type === 'petrol'">
                            <div class="sf-form-field sf-mob-fueltype-field sf-mob-only">
                                <label class="sf-form-label">Octane</label>
                                <input class="sf-form-input" type="text" inputmode="numeric" placeholder=" " t-att-value="state.form.octane" t-on-input="onMobOctaneInput"/>
                            </div>
                        </t>

                        <div class="sf-form-field sf-mob-fuelbrand-field">
                            <label class="sf-form-label">Fuel Brand</label>
                            <input class="sf-form-input" type="text" placeholder="Fuel Brand" t-att-value="state.form.fuel_brand" t-on-input="(ev) => this.onField('fuel_brand', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-mob-fillingstation-field">
                            <label class="sf-form-label">Filling Station</label>
                            <input class="sf-form-input" type="text" placeholder="Filling Station" t-att-value="state.form.filling_station" t-on-input="(ev) => this.onField('filling_station', ev.target.value)"/>
                        </div>
                        <div class="sf-mob-filling-hint sf-mob-only">Filling station names are automatically filled in the paid version.</div>

                        <div class="sf-form-field sf-desktop-only">
                            <label class="sf-form-label">Transaction Type</label>
                            <select class="sf-form-select" t-on-change="(ev) => this.onField('transaction_type_id', ev.target.value)">
                                <option value="">Select transaction type</option>
                                <t t-foreach="state.transactionTypes" t-as="tt" t-key="tt.id">
                                    <option t-att-value="tt.id" t-att-selected="this.isSel(tt.id, state.form.transaction_type_id)"><t t-esc="tt.name"/></option>
                                </t>
                            </select>
                        </div>
                        <div class="sf-form-field sf-desktop-only">
                            <label class="sf-form-label"><t t-esc="cardNumberMeta.label"/></label>
                            <input class="sf-form-input" type="text" t-att-placeholder="cardNumberMeta.placeholder" t-att-value="state.form.card_number" t-on-input="(ev) => this.onField('card_number', ev.target.value)"/>
                        </div>

                        <div class="sf-form-field sf-desktop-only">
                            <label class="sf-form-label">Filled By
                                <span class="sf-info-icon-wrap" data-sf-tooltip="This list contains all the users assigned to this vehicle + all the admins in the organization">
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

                        </div>
                        <div class="sf-mob-section-card">
                        <div class="sf-mob-section-title sf-mob-only">Comments &amp; Attachments</div>
                        <div class="sf-form-field sf-form-field-span2">
                            <label class="sf-form-label sf-mob-hide-text">Comments</label>
                            <textarea class="sf-form-textarea" t-att-placeholder="isMobileView ? 'Add comments...' : 'Comments'" t-on-input="(ev) => this.onField('notes', ev.target.value)"><t t-esc="state.form.notes"/></textarea>
                        </div>

                        <div class="sf-form-field sf-form-field-span2">
                            <div class="sf-attach-label-row">
                                <label class="sf-form-label">Attachments</label>
                                <t t-if="state.form.attachments.length">
                                    <span class="sf-attach-count-badge"><t t-esc="state.form.attachments.length"/></span>
                                </t>
                            </div>
                            <div class="sf-attach-dropzone sf-desktop-only"
                                 t-on-dragover.prevent="() => {}"
                                 t-on-drop.prevent="onAttachmentDrop"
                                 t-on-click="onClickAttachmentZone">
                                <span>Drag &amp; drop your files here <a class="sf-attach-browse-link" t-on-click.stop="onClickAttachmentZone">or click to select file</a></span>
                            </div>
                            <button type="button" class="sf-mob-attach-btn sf-mob-only" t-on-click="onClickAttachmentZone">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
                                <span class="sf-mob-attach-plus">+</span>
                            </button>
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

                    <div class="sf-form-col">
                        <div class="sf-form-field">
                            <label class="sf-mf-checkbox-row2">
                                <input type="checkbox" t-att-checked="state.form.fill_type === 'partial'" t-on-change="onTogglePartialTank"/>
                                Partial Tank
                            </label>
                            <div class="sf-task-recurring-hint">A partial tank fill-up is when the tank is not filled to the brim. The efficiency against this record will be shown as - until a full tank fill-up is performed.</div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-mf-checkbox-row2">
                                <input type="checkbox" t-att-checked="state.form.missed_previous_fillup" t-on-change="(ev) => this.onField('missed_previous_fillup', ev.target.checked)"/>
                                Missed Previous Fill Up
                            </label>
                            <div class="sf-task-recurring-hint">Select this option when you have missed recording one or more of your previous fill ups.</div>
                        </div>

                    </div>
                </div>
            </t>
        </div>
        <t t-if="state.showVehicleDropdown or state.showDriverDropdown">
            <div class="sf-dd-backdrop sf-mob-only"/>
        </t>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        this.attachmentInputRef = useRef("attachmentInput");
        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap")) {
                this.state.showVehicleDropdown = false;
            }
            if (!ev.target.closest(".sf-cal-wrap")) this.state.showFillupDateCalendar = false;
            if (!ev.target.closest(".sf-mob-filled-by-row")) this.state.showDriverDropdown = false;
            if (!ev.target.closest(".sf-info-icon-wrap")) this.state.mobInfoTooltip = null;
            if (!ev.target.closest(".sf-mob-qty-suffix") && !ev.target.closest(".sf-mob-qty-unit-panel")) this.state.showQtyUnitDropdown = false;
            if (!ev.target.closest(".sf-mob-txn-toggle") && !ev.target.closest(".sf-mob-inline-panel")) {
                this.state.showTxnTypeDropdown = false;
                this.state.showFuelTypeDropdown = false;
            }
        });

        /* Mobile bottom-sheet drag (vehicle/driver pickers) — imperative,
           not state-driven, so dragging stays smooth. Mirrors the same
           pattern in sf_fillup_shell.js. */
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
            transactionTypes: [],
            showVehicleDropdown: false,
            vehicleSearchText: "",
            showDriverDropdown: false,
            dropdownExpanded: false,
            /* 'partial' | 'missed' | null — which mobile info banner (tap
               the (i) icon) is currently shown, since :hover tooltips
               don't work on touch. */
            mobInfoTooltip: null,
            driverSearchText: "",
            showTxnTypeDropdown: false,
            showFuelTypeDropdown: false,
            /* Display label only — Liters is the only unit actually stored
               (fuel_log.py has no unit field); picking Gallons here just
               changes the suffix text, it doesn't convert the value. */
            qtyUnit: "Liters",
            showQtyUnitDropdown: false,
            attemptedSave: false,
            showFillupDateCalendar: false,
            fillupDateCalendarMonth: new Date(),
            form: {
                vehicle_id: "",
                datetime: this._nowLocal(),
                station_type: "petrol_pump",
                filling_station: "",
                transaction_type_id: "",
                card_number: "",
                fuel_brand: "",
                octane: "",
                fuel_type: "diesel",
                fill_type: "full",
                missed_previous_fillup: false,
                liters: "",
                price_per_liter: "",
                driver_id: "",
                odometer: "",
                previous_odometer: 0,
                previous_odometer_date: "",
                previous_odometer_display: "",
                lastServiceOdometer: 0,
                lastServiceDisplay: "",
                is_odometer_replaced: false,
                odometer_replacement_reason: "",
                odometer_replacement_notes: "",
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
        const [vehicles, drivers, transactionTypes] = await Promise.all([
            this.orm.searchRead(
                "simply.fleet.vehicle",
                [],
                ["id", "name", "vehicle_type_id", "state"],
                { limit: 0, context: { active_test: false } }
            ),
            this.orm.searchRead("hr.employee", [["job_title", "ilike", "driver"]], ["id", "name", "work_email"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.transaction.type", [], ["id", "name"], { limit: 0 }),
        ]);
        this.state.vehicles = vehicles.map(v => ({
            ...v,
            type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
        }));
        this.state.drivers = drivers;
        this.state.transactionTypes = transactionTypes;

        if (this.state.resId) {
            const [rec] = await this.orm.read("simply.fleet.fuel.log", [this.state.resId], [
                "vehicle_id", "datetime", "station_type", "filling_station", "transaction_type_id",
                "card_number", "fuel_brand", "octane", "fuel_type", "fill_type", "missed_previous_fillup",
                "liters", "price_per_liter", "driver_id", "odometer", "previous_odometer",
                "is_odometer_replaced", "odometer_replacement_reason", "odometer_replacement_notes",
                "notes", "attachment_ids",
            ]);
            Object.assign(this.state.form, {
                vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : "",
                datetime: rec.datetime ? this._toLocalInput(rec.datetime) : this.state.form.datetime,
                station_type: rec.station_type || this.state.form.station_type,
                filling_station: rec.filling_station || "",
                transaction_type_id: Array.isArray(rec.transaction_type_id) ? rec.transaction_type_id[0] : "",
                card_number: rec.card_number || "",
                fuel_brand: rec.fuel_brand || "",
                octane: rec.octane || "",
                fuel_type: rec.fuel_type || "",
                fill_type: rec.fill_type || "full",
                missed_previous_fillup: rec.missed_previous_fillup || false,
                liters: rec.liters || "",
                price_per_liter: rec.price_per_liter || "",
                driver_id: Array.isArray(rec.driver_id) ? rec.driver_id[0] : "",
                odometer: rec.odometer || "",
                previous_odometer: rec.previous_odometer || 0,
                is_odometer_replaced: rec.is_odometer_replaced || false,
                odometer_replacement_reason: rec.odometer_replacement_reason || "",
                odometer_replacement_notes: rec.odometer_replacement_notes || "",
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
            await this._recomputePreviousOdometer();
        } else {
            const cash = transactionTypes.find(tt => (tt.name || "").toLowerCase() === "cash");
            if (cash) this.state.form.transaction_type_id = cash.id;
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

    /* Desktop still requires a vehicle before showing the field sections
       (unchanged, original behavior) — on mobile the reference shows all
       fields immediately, vehicle or not, so this gate is skipped there. */
    get isMobileView() {
        return window.innerWidth <= 767;
    }

    get selectedVehicle() {
        return this.state.vehicles.find(v => this.isSel(v.id, this.state.form.vehicle_id));
    }
    get filteredVehicles() {
        const kw = (this.state.vehicleSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.vehicles;
        return this.state.vehicles.filter(v => (v.name || "").toLowerCase().includes(kw));
    }
    vehicleStatusMeta(v) { return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active; }
    get fuelTypes() { return FUEL_TYPES; }

    /* Label/placeholder for the field next to Transaction Type change to
       match what's actually being recorded — a check has a check number,
       not a card number. */
    get cardNumberMeta() {
        const tt = this.state.transactionTypes.find(t => this.isSel(t.id, this.state.form.transaction_type_id));
        const name = (tt && tt.name || "").trim().toLowerCase();
        if (name === "check") return { label: "Check Number", placeholder: "Check Number" };
        if (name === "fuel card") return { label: "Card Number", placeholder: "Fuel card number" };
        if (name === "debit card") return { label: "Card Number", placeholder: "Debit card number" };
        if (name === "credit card") return { label: "Card Number", placeholder: "Credit card number" };
        return { label: "Card Number", placeholder: "Card Number" };
    }
    /* Mobile only — shown next to Transaction Type whenever it's not
       Cash, hidden entirely for Cash. */
    get showMobCardNumberField() {
        const tt = this.state.transactionTypes.find(t => this.isSel(t.id, this.state.form.transaction_type_id));
        return !!tt && (tt.name || "").trim().toLowerCase() !== "cash";
    }
    get mobCardNumberPlaceholder() {
        const tt = this.state.transactionTypes.find(t => this.isSel(t.id, this.state.form.transaction_type_id));
        const name = (tt && tt.name || "").trim().toLowerCase();
        if (name === "check") return "Check number";
        if (name === "fuel card") return "Card number";
        return "Card# (last 4)";
    }
    /* Credit/Debit card and Check number are all digits-only — Credit/
       Debit additionally cap at 4 digits (last-4 only); Check number has
       no length cap. Fuel card number stays free/alphanumeric. */
    get isMobCardNumberDigitsOnly() {
        const tt = this.state.transactionTypes.find(t => this.isSel(t.id, this.state.form.transaction_type_id));
        const name = (tt && tt.name || "").trim().toLowerCase();
        return name === "credit card" || name === "debit card" || name === "check";
    }
    get isMobCardNumberMax4() {
        const tt = this.state.transactionTypes.find(t => this.isSel(t.id, this.state.form.transaction_type_id));
        const name = (tt && tt.name || "").trim().toLowerCase();
        return name === "credit card" || name === "debit card";
    }
    onMobCardNumberInput(ev) {
        let value = ev.target.value;
        if (this.isMobCardNumberDigitsOnly) {
            value = value.replace(/\D/g, "");
            if (this.isMobCardNumberMax4) value = value.slice(0, 4);
            ev.target.value = value;
        }
        this.state.form.card_number = value;
    }
    onMobOctaneInput(ev) {
        const value = ev.target.value.replace(/\D/g, "");
        ev.target.value = value;
        this.state.form.octane = value;
    }

    get totalAmountDisplay() {
        const liters = parseFloat(this.state.form.liters) || 0;
        const price = parseFloat(this.state.form.price_per_liter) || 0;
        const total = liters * price;
        return total ? total.toFixed(2) : "";
    }
    /* Mirrors the "unusually large odometer jump" threshold already noted
       (but never surfaced) in fuel_log.py's _check_odometer. */
    get showHighOdometerWarning() {
        const odo = parseFloat(this.state.form.odometer) || 0;
        const prev = parseFloat(this.state.form.previous_odometer) || 0;
        if (!odo || !prev) return false;
        return (odo - prev) > 2000;
    }
    /* Mirrors fuel_log.py's backward-odometer check (blocks any backward
       entry, regardless of magnitude — no UI opt-out via is_odometer_replaced)
       combined with the cross-check against the vehicle's latest Service
       record. Both conflicts point at "the odometer must not go below the
       highest existing reading" — showing them separately when both apply
       is redundant, so only the more restrictive (higher) one is surfaced. */
    get odometerConflictMessage() {
        if (this.state.form.is_odometer_replaced) return "";
        const odo = parseFloat(this.state.form.odometer) || 0;
        if (!odo) return "";
        const prevFillup = parseFloat(this.state.form.previous_odometer) || 0;
        const prevService = this.state.form.lastServiceOdometer || 0;
        let conflict = 0, conflictDisplay = "";
        if (prevFillup > conflict) { conflict = prevFillup; conflictDisplay = this.state.form.previous_odometer_display; }
        if (prevService > conflict) { conflict = prevService; conflictDisplay = this.state.form.lastServiceDisplay; }
        if (!conflict || odo >= conflict) return "";
        return "You cannot enter " + Math.round(odo) + ". A record with " +
            conflict.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
            " exists on " + conflictDisplay + " in Fill-ups.";
    }

    onField(key, value) { this.state.form[key] = value; }

    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleDropdown = !this.state.showVehicleDropdown;
        this.state.vehicleSearchText = "";
        this.state.dropdownExpanded = false;
    }
    onVehicleSearchInput(ev) { this.state.vehicleSearchText = ev.target.value; }

    get selectedDriverName() {
        const d = this.state.drivers.find(x => this.isSel(x.id, this.state.form.driver_id));
        return d ? d.name : "";
    }
    onToggleDriverDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showDriverDropdown = !this.state.showDriverDropdown;
        this.state.dropdownExpanded = false;
        this.state.driverSearchText = "";
    }
    onDriverSearchInput(ev) { this.state.driverSearchText = ev.target.value; }
    get filteredDrivers() {
        const kw = (this.state.driverSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.drivers;
        return this.state.drivers.filter(d =>
            (d.name || "").toLowerCase().includes(kw) || (d.work_email || "").toLowerCase().includes(kw)
        );
    }
    onSelectDriver(id) {
        this.state.form.driver_id = id;
        this.state.showDriverDropdown = false;
    }
    onToggleMobInfo(key) {
        this.state.mobInfoTooltip = this.state.mobInfoTooltip === key ? null : key;
    }
    get qtyUnitOptions() { return ["Liters", "Gallons (US)", "Gallons (UK)"]; }
    /* Suffix badge stays compact regardless of which unit is picked —
       the dropdown list itself still shows the full names. */
    get qtyUnitShort() {
        return { "Liters": "Ltr", "Gallons (US)": "Gal(US)", "Gallons (UK)": "Gal(UK)" }[this.state.qtyUnit] || "Ltr";
    }
    onToggleQtyUnitDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showQtyUnitDropdown = !this.state.showQtyUnitDropdown;
    }
    onSelectQtyUnit(u) {
        this.state.qtyUnit = u;
        this.state.showQtyUnitDropdown = false;
    }
    get selectedTxnTypeName() {
        const tt = this.state.transactionTypes.find(t => this.isSel(t.id, this.state.form.transaction_type_id));
        return tt ? tt.name : "Select transaction type";
    }
    onToggleTxnTypeDropdown() {
        this.state.showTxnTypeDropdown = !this.state.showTxnTypeDropdown;
    }
    onSelectTxnType(id) {
        this.state.form.transaction_type_id = id;
        this.state.form.card_number = "";
        this.state.showTxnTypeDropdown = false;
    }

    /* Mobile bottom-sheet drag handle — see the _ddDragMove/_ddDragUp
       bound in setup(). */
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

    /* AI Scan Receipt — visual only for now, no OCR/AI service wired up. */
    onClickAiScan() {
        this.notification.add("Coming soon", { type: "info" });
    }

    /* Mirrors fuel_log.py's _onchange_vehicle_id: default fuel type from
       the vehicle's primary fuel type, then recompute previous odometer. */
    async onSelectVehicleFromDropdown(id) {
        this.state.form.vehicle_id = id;
        this.state.showVehicleDropdown = false;
        /* Fuel Type is left as-is (defaults to "diesel") — it no longer
           follows the vehicle's own fuel type record, since the user picks
           it manually here regardless of which vehicle is selected. */
        await this._recomputePreviousOdometer();
    }

    /* state.form.datetime is stored as "YYYY-MM-DDTHH:MM" (datetime-local
       format); the reference layout shows Date and Time as two separate
       inputs, so split/rejoin around that single stored value. */
    get dateValue() { return (this.state.form.datetime || "").slice(0, 10); }
    get timeValue() { return (this.state.form.datetime || "").slice(11, 16); }
    async onDateChange(ev) {
        this.state.form.datetime = ev.target.value + "T" + (this.timeValue || "00:00");
        await this._recomputePreviousOdometer();
    }
    async onTimeChange(ev) {
        this.state.form.datetime = (this.dateValue || this._nowLocal().slice(0, 10)) + "T" + ev.target.value;
        await this._recomputePreviousOdometer();
    }

    /* Custom calendar dropdown for Date (native <input type="date"> replaced
       with the reference dropdown pattern used across the module). */
    get fillupDateCalendarDisplay() {
        if (!this.dateValue) return "";
        const d = new Date(this.dateValue + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${dd}-${mm}-${d.getFullYear()}`;
    }
    get fillupDateCalendarLabel() {
        return this.state.fillupDateCalendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    get fillupDateCalendarMonthOptions() {
        return SF_CAL_MONTH_NAMES.map((name, i) => ({ value: i, label: name }));
    }
    get fillupDateCalendarYearOptions() {
        return sfCalYearOptions(this.state.fillupDateCalendarMonth.getFullYear());
    }
    onFillupDateCalendarMonthSelect(ev) {
        const m = this.state.fillupDateCalendarMonth;
        this.state.fillupDateCalendarMonth = new Date(m.getFullYear(), parseInt(ev.target.value), 1);
    }
    onFillupDateCalendarYearSelect(ev) {
        const m = this.state.fillupDateCalendarMonth;
        this.state.fillupDateCalendarMonth = new Date(parseInt(ev.target.value), m.getMonth(), 1);
    }
    get fillupDateCalendarDays() {
        const view = this.state.fillupDateCalendarMonth;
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
    onToggleFillupDateCalendar(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showFillupDateCalendar) { this.state.showFillupDateCalendar = false; return; }
        const base = this.dateValue ? new Date(this.dateValue + "T00:00:00") : new Date();
        this.state.fillupDateCalendarMonth = new Date(base.getFullYear(), base.getMonth(), 1);
        this.state.showFillupDateCalendar = true;
    }
    onFillupDateCalendarNextMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.fillupDateCalendarMonth;
        this.state.fillupDateCalendarMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    async onSelectFillupDate(iso) {
        if (!iso) return;
        this.state.form.datetime = iso + "T" + (this.timeValue || "00:00");
        await this._recomputePreviousOdometer();
        this.state.showFillupDateCalendar = false;
    }

    onOdometerChange(ev) {
        this.state.form.odometer = ev.target.value;
    }

    /* Station Type has no field of its own on this form (matching the
       reference layout), but is still required server-side — keep it in
       sync with the fuel type being filled so the stored value stays
       meaningful (mirrors fuel_log.py's diesel_tanker/petrol_pump split). */
    onFuelTypeChange(ev) {
        this.state.form.fuel_type = ev.target.value;
        this.state.form.station_type = FUEL_TO_STATION[this.state.form.fuel_type] || this.state.form.station_type;
    }
    get selectedFuelTypeLabel() {
        const ft = this.fuelTypes.find(f => f.value === this.state.form.fuel_type);
        return ft ? ft.label : "Select fuel type";
    }
    onToggleFuelTypeDropdown() {
        this.state.showFuelTypeDropdown = !this.state.showFuelTypeDropdown;
    }
    onSelectFuelType(value) {
        this.state.form.fuel_type = value;
        this.state.form.station_type = FUEL_TO_STATION[value] || this.state.form.station_type;
        this.state.showFuelTypeDropdown = false;
    }

    /* Mirrors fuel_log.py's _compute_previous_odometer: most recent prior
       fuel log for this vehicle with a positive odometer reading. */
    async _recomputePreviousOdometer() {
        if (!this.state.form.vehicle_id || !this.state.form.datetime) {
            this.state.form.previous_odometer = 0;
            this.state.form.previous_odometer_date = "";
            this.state.form.previous_odometer_display = "";
            this.state.form.lastServiceOdometer = 0;
            this.state.form.lastServiceDisplay = "";
            return;
        }
        const serverDatetime = this.state.form.datetime.replace("T", " ") + ":00";
        const domain = [
            ["vehicle_id", "=", parseInt(this.state.form.vehicle_id)],
            ["datetime", "<", serverDatetime],
            ["odometer", ">", 0],
        ];
        if (this.state.resId) domain.push(["id", "!=", this.state.resId]);

        const [prevLogs, lastServices] = await Promise.all([
            this.orm.searchRead(
                "simply.fleet.fuel.log", domain, ["odometer", "datetime"], { order: "datetime desc, id desc", limit: 1 }
            ),
            /* Mirrors fuel_log.py's cross-check against Service records:
               a fuel log's odometer must not be behind the last recorded
               service reading up to this fill's own date. */
            this.orm.searchRead(
                "simply.fleet.vehicle.service",
                [
                    ["vehicle_id", "=", parseInt(this.state.form.vehicle_id)],
                    ["state", "!=", "cancelled"],
                    ["service_date", "<=", this.dateValue || this._nowLocal().slice(0, 10)],
                ],
                ["odometer_at_service", "service_date", "service_time"],
                { order: "service_date desc, id desc", limit: 1 }
            ),
        ]);

        this.state.form.previous_odometer = prevLogs.length ? prevLogs[0].odometer : 0;
        this.state.form.previous_odometer_date = prevLogs.length ? this._formatDate(prevLogs[0].datetime) : "";
        this.state.form.previous_odometer_display = prevLogs.length ? this._formatDateTime(prevLogs[0].datetime) : "";

        if (lastServices.length) {
            const s = lastServices[0];
            let display = this._formatServiceDate(s.service_date);
            if (s.service_time) display += ", " + this._to12h(s.service_time);
            this.state.form.lastServiceOdometer = s.odometer_at_service;
            this.state.form.lastServiceDisplay = display;
        } else {
            this.state.form.lastServiceOdometer = 0;
            this.state.form.lastServiceDisplay = "";
        }
    }

    _formatDate(serverDatetime) {
        if (!serverDatetime) return "";
        const d = new Date(serverDatetime.replace(" ", "T") + "Z");
        if (isNaN(d)) return "";
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }

    _formatDateTime(serverDatetime) {
        if (!serverDatetime) return "";
        const d = new Date(serverDatetime.replace(" ", "T") + "Z");
        if (isNaN(d)) return "";
        const datePart = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
        const timePart = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
        return datePart + ", " + timePart;
    }

    /* service_date is a plain Date (no timezone) — build the local Date
       directly from its Y-M-D components instead of routing through UTC
       parsing, which could shift it to the wrong calendar day. */
    _formatServiceDate(dateStr) {
        if (!dateStr) return "";
        const [y, m, d] = dateStr.split("-").map(Number);
        const dt = new Date(y, m - 1, d);
        if (isNaN(dt)) return "";
        return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }

    /* service_time may already be stored as either 24h ("14:30") or
       12h ("2:30 PM") text — normalize to 12h for display. */
    _to12h(value) {
        if (!value) return "";
        const m24 = value.match(/^(\d{1,2}):(\d{2})$/);
        if (m24) {
            let h = parseInt(m24[1]);
            const min = m24[2];
            const ampm = h >= 12 ? "PM" : "AM";
            h = h % 12;
            if (h === 0) h = 12;
            return h + ":" + min + " " + ampm;
        }
        if (/^\d{1,2}:\d{2}\s*(AM|PM)$/i.test(value)) return value;
        return value;
    }

    onTogglePartialTank(ev) {
        this.state.form.fill_type = ev.target.checked ? "partial" : "full";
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
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_fillup_shell" });
    }

    async onSave() {
        this.state.attemptedSave = true;
        const f = this.state.form;
        if (!parseFloat(f.odometer) || !parseFloat(f.liters) || !f.driver_id) {
            return;
        }
        if (this.odometerConflictMessage) {
            return;
        }
        const vals = {
            vehicle_id: f.vehicle_id ? parseInt(f.vehicle_id) : false,
            datetime: f.datetime ? f.datetime.replace("T", " ") + ":00" : false,
            station_type: f.station_type || false,
            filling_station: f.filling_station || false,
            transaction_type_id: f.transaction_type_id ? parseInt(f.transaction_type_id) : false,
            card_number: f.card_number || false,
            fuel_brand: f.fuel_brand || false,
            octane: f.octane || false,
            fuel_type: f.fuel_type || false,
            fill_type: f.fill_type || "full",
            missed_previous_fillup: f.missed_previous_fillup,
            liters: parseFloat(f.liters) || 0,
            price_per_liter: parseFloat(f.price_per_liter) || 0,
            driver_id: f.driver_id ? parseInt(f.driver_id) : false,
            odometer: parseFloat(f.odometer) || 0,
            is_odometer_replaced: f.is_odometer_replaced,
            odometer_replacement_reason: f.odometer_replacement_reason || false,
            odometer_replacement_notes: f.odometer_replacement_notes || false,
            notes: f.notes || false,
        };

        let resId = this.state.resId;
        const isNew = !resId;
        if (resId) {
            await this.orm.write("simply.fleet.fuel.log", [resId], vals);
        } else {
            const created = await this.orm.create("simply.fleet.fuel.log", [vals]);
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
                    res_model: "simply.fleet.fuel.log",
                    res_id: resId,
                }]);
                newIds.push(created[0]);
            }
            await this.orm.write("simply.fleet.fuel.log", [resId], {
                attachment_ids: [[6, 0, existingIds.concat(newIds)]],
            });
        }

        const closeNotif = this.notification.add(
            isNew ? "Fill-up added successfully" : "Fill-up updated successfully",
            { type: "success" }
        );
        setTimeout(closeNotif, 3000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_fillup_shell" });
    }
}

registry.category("actions").add("sf_fillup_form", SfFillupFormView);
