/** @odoo-module **/

import { Component, useState, useRef, useEffect, onWillStart, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { session } from "@web/session";

/* For now nobody may delete fill-ups or their files, Administrators included (the server enforces it too).
   Set to true, together with ALLOW_ADMIN_FUEL_LOG_DELETE in models/fuel_log_audit.py, to let Administrators delete again. */
const FUEL_LOG_DELETE_ENABLED = false;

/* Fill-up times are always shown and entered in Indian Standard Time (UTC+5:30),
   whatever timezone the device is set to; the server stores UTC. */
const IST_OFFSET_MIN = 330;
/* "YYYY-MM-DD HH:MM:SS" (UTC, from the server) -> Date shifted so its UTC fields read as IST */
function serverToIstDate(s) {
    const t = Date.parse(String(s).replace(" ", "T") + "Z");
    return isNaN(t) ? null : new Date(t + IST_OFFSET_MIN * 60000);
}
/* "YYYY-MM-DDTHH:MM" typed in IST -> "YYYY-MM-DD HH:MM:00" in UTC for the server */
function istInputToServer(v) {
    const t = Date.parse(v + ":00Z");
    if (isNaN(t)) return v.replace("T", " ") + ":00";
    return new Date(t - IST_OFFSET_MIN * 60000).toISOString().slice(0, 19).replace("T", " ");
}
function istNowInput() {
    return new Date(Date.now() + IST_OFFSET_MIN * 60000).toISOString().slice(0, 16);
}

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
    { value: "petrol", label: "Petrol" },
    { value: "diesel", label: "Diesel" },
    { value: "cng", label: "CNG" },
    { value: "def", label: "DEF/AdBlue" },
];

const FUEL_TO_STATION = { petrol: "petrol_pump", cng: "petrol_pump", def: "petrol_pump" };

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
            <t t-if="!state.resId">
                <span class="sf-mob-gear-btn sf-mob-only" aria-label="Settings" t-on-click="onOpenSettingsSheet">
                    <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor"><path d="M19.14,12.94c0.04,-0.3 0.06,-0.61 0.06,-0.94c0,-0.32 -0.02,-0.64 -0.07,-0.94l2.03,-1.58c0.18,-0.14 0.23,-0.41 0.12,-0.61l-1.92,-3.32c-0.12,-0.22 -0.37,-0.29 -0.59,-0.22l-2.39,0.96c-0.5,-0.38 -1.03,-0.7 -1.62,-0.94L14.4,2.81c-0.04,-0.24 -0.24,-0.41 -0.48,-0.41h-3.84c-0.24,0 -0.43,0.17 -0.47,0.41L9.25,5.35C8.66,5.59 8.12,5.92 7.63,6.29L5.24,5.33c-0.22,-0.08 -0.47,0 -0.59,0.22L2.74,8.87C2.62,9.08 2.66,9.34 2.86,9.48l2.03,1.58C4.84,11.36 4.8,11.69 4.8,12s0.02,0.64 0.07,0.94l-2.03,1.58c-0.18,0.14 -0.23,0.41 -0.12,0.61l1.92,3.32c0.12,0.22 0.37,0.29 0.59,0.22l2.39,-0.96c0.5,0.38 1.03,0.7 1.62,0.94l0.36,2.54c0.05,0.24 0.24,0.41 0.48,0.41h3.84c0.24,0 0.44,-0.17 0.47,-0.41l0.36,-2.54c0.59,-0.24 1.13,-0.56 1.62,-0.94l2.39,0.96c0.22,0.08 0.47,0 0.59,-0.22l1.92,-3.32c0.12,-0.22 0.07,-0.47 -0.12,-0.61L19.14,12.94z M12,15.6c-1.98,0 -3.6,-1.62 -3.6,-3.6s1.62,-3.6 3.6,-3.6s3.6,1.62 3.6,3.6S13.98,15.6 12,15.6z"/></svg>
                </span>
            </t>
            <button class="sf-save-btn" t-att-class="state.saving ? 'sf-save-btn-saving' : ''" t-att-disabled="state.saving" t-on-click="onSave">Save</button>
            <t t-if="state.resId and isAdminUser">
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
                                <label class="sf-dd-search-label">Search</label>
                                <t t-if="state.vehicleSearchText">
                                    <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearVehicleSearch" aria-label="Clear search">&#10005;</button>
                                </t>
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
                                    <div class="sf-cal-panel sf-cal-v2" t-on-click.stop="() => {}">
                                        <div class="sf-cal-v2-head">
                                            <button type="button" class="sf-cal-v2-nav sf-cal-v2-prev" t-on-click="onFillupDateCalendarPrevMonth">&#8249;</button>
                                            <button type="button" class="sf-cal-v2-nav sf-cal-v2-next" t-on-click="onFillupDateCalendarNextMonth">&#8250;</button>
                                            <div class="sf-cal-v2-title"><t t-esc="fillupDateCalendarLabel"/></div>
                                            <div class="sf-cal-v2-selects">
                                                <select class="sf-cal-v2-select" t-on-change="onFillupDateCalendarMonthSelect">
                                                    <t t-foreach="fillupDateCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                                        <option t-att-value="mo.value" t-att-selected="mo.value === state.fillupDateCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                                    </t>
                                                </select>
                                                <select class="sf-cal-v2-select" t-on-change="onFillupDateCalendarYearSelect">
                                                    <t t-foreach="fillupDateCalendarYearOptions" t-as="yr" t-key="yr">
                                                        <option t-att-value="yr" t-att-selected="yr === state.fillupDateCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                                    </t>
                                                </select>
                                            </div>
                                            <div class="sf-cal-v2-weekdays">
                                                <span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span><span>Su</span>
                                            </div>
                                        </div>
                                        <div class="sf-cal-v2-grid">
                                            <t t-foreach="fillupDateCalendarDays" t-as="c" t-key="c_index">
                                                <button type="button"
                                                        t-att-class="'sf-cal-v2-day' + (c.muted ? ' sf-cal-v2-day-out' : '') + (c.iso === dateValue ? ' sf-cal-v2-day-selected' : '')"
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
                            <input type="time" class="sf-form-input sf-time-native" t-att-value="timeValue" t-on-change="onTimeChange"/>
                        </div>

                        <div class="sf-form-field" t-att-class="(state.form.previous_odometer or showHighOdometerWarning) ? ('sf-mob-odo-has-hint' + (showHighOdometerWarning ? ' sf-mob-odo-warn' : '')) : ''">
                            <label class="sf-form-label"><t t-esc="state.entryMode === 'trip' ? 'Trip Distance' : 'Odometer'"/></label>
                            <div class="sf-input-suffix-wrap">
                                <t t-if="state.entryMode === 'trip'">
                                    <input class="sf-form-input" t-att-class="((state.attemptedSave and !state.form.odometer) or showHighOdometerWarning) ? 'sf-input-invalid' : ''" t-att-disabled="state.saving" type="number" placeholder="Trip Distance" t-att-value="state.tripDistanceValue" t-on-input="onTripDistanceChange"/>
                                </t>
                                <t t-else="">
                                    <input class="sf-form-input" t-att-class="((state.attemptedSave and !state.form.odometer) or showHighOdometerWarning) ? 'sf-input-invalid' : ''" t-att-disabled="state.saving" type="number" placeholder="Odometer" t-att-value="state.form.odometer" t-on-input="onOdometerChange"/>
                                </t>
                                <span class="sf-input-suffix sf-mob-odo-suffix">Km</span>
                            </div>
                            <div class="sf-task-recurring-hint sf-desktop-only" style="margin-left:0;">
                                <t t-if="state.form.previous_odometer">
                                    Last Odo: <t t-esc="state.form.previous_odometer"/> Km
                                    <t t-if="state.form.previous_odometer_date"> (Dt: <t t-esc="state.form.previous_odometer_date"/>)</t>
                                </t>
                                <t t-else=""><span class="sf-mob-hide-text">No previous fill-up recorded for this vehicle.</span></t>
                            </div>
                            <t t-if="showHighOdometerWarning">
                                <div class="sf-required-msg sf-desktop-only">Unusually high odometer reading detected. Kindly validate for accuracy.</div>
                            </t>
                            <div class="sf-odo-hint-below sf-mob-only">
                                <div class="sf-task-recurring-hint" t-att-class="showHighOdometerWarning ? 'sf-hint-danger' : ''" style="margin-left:0;">
                                    <t t-if="state.form.previous_odometer">
                                        Last Odo: <t t-esc="state.form.previous_odometer"/> Km
                                        <t t-if="state.form.previous_odometer_date"> (Dt: <t t-esc="state.form.previous_odometer_date"/>)</t>
                                    </t>
                                    <t t-else=""><span class="sf-mob-hide-text">No previous fill-up recorded for this vehicle.</span></t>
                                </div>
                                <t t-if="showHighOdometerWarning">
                                    <div class="sf-required-msg">Unusually high odometer reading detected. Kindly validate for accuracy.</div>
                                </t>
                            </div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Quantity</label>
                            <div class="sf-input-suffix-wrap">
                                <t t-if="isMobileView">
                                    <textarea class="sf-form-input sf-autogrow-input" rows="1" inputmode="decimal" t-ref="quantityField" t-att-class="state.attemptedSave and !state.form.liters ? 'sf-input-invalid' : ''" t-att-disabled="state.saving" placeholder="Quantity" t-on-input="(ev) => this.onField('liters', ev.target.value)"><t t-esc="state.form.liters"/></textarea>
                                </t>
                                <t t-else="">
                                    <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.liters ? 'sf-input-invalid' : ''" t-att-disabled="state.saving" type="number" placeholder="Quantity" t-att-value="state.form.liters" t-on-input="(ev) => this.onField('liters', ev.target.value)"/>
                                </t>
                                <span class="sf-input-suffix sf-mob-qty-suffix" t-on-click.stop="onToggleQtyUnitDropdown"><t t-esc="qtyUnitShort"/></span>
                                <t t-if="state.showQtyUnitDropdown">
                                    <div class="sf-mob-qty-unit-panel sf-mob-only" t-on-click.stop="() => {}">
                                        <t t-foreach="qtyUnitOptions" t-as="u" t-key="u">
                                            <div class="sf-mob-qty-unit-item" t-att-class="u === state.qtyUnit ? 'sf-mob-qty-unit-item-active' : ''" t-on-click="() => this.onSelectQtyUnit(u)"><t t-esc="u"/></div>
                                        </t>
                                    </div>
                                    <div class="sf-qty-unit-desktop-panel sf-desktop-only" t-on-click.stop="() => {}">
                                        <t t-foreach="qtyUnitOptions" t-as="u" t-key="u">
                                            <div class="sf-qty-unit-desktop-item" t-att-class="u === state.qtyUnit ? 'sf-qty-unit-desktop-item-active' : ''" t-on-click="() => this.onSelectQtyUnit(u)"><t t-esc="u"/></div>
                                        </t>
                                    </div>
                                </t>
                            </div>
                        </div>
                        <div class="sf-form-field sf-form-field-span2 sf-mob-only">
                            <t t-if="state.mobInfoTooltip === 'partial'">
                                <div class="sf-mob-info-banner">A partial tank fill-up is when the tank is not filled to the brim. For Petrol the efficiency is calculated from the previous Petrol fill-up; for other fuels it is shown as 'n/a' until a full tank fill-up is performed.</div>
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
                                <!-- Set automatically to the person who creates the fill-up; it cannot be changed here. -->
                                <span class="sf-mob-filled-by-name"><t t-esc="selectedDriverName || 'Unassigned User'"/></span>
                            </div>
                        </div>

                        </div>
                        <div class="sf-mob-section-card">
                        <div class="sf-mob-section-title sf-mob-only">Cost Information</div>
                        <div class="sf-form-field">
                            <label class="sf-form-label"><t t-esc="isMobileView ? 'Price/' + qtyUnitShort : 'Cost/unit ' + qtyUnitShort"/></label>
                            <t t-if="isMobileView">
                                <textarea class="sf-form-input sf-autogrow-input" rows="1" inputmode="decimal" t-ref="priceField" t-att-placeholder="'Cost/unit ' + qtyUnitShort" t-att-class="state.attemptedSave and costUnitRequired and !state.form.price_per_liter ? 'sf-input-invalid' : ''" t-on-input="(ev) => this.onField('price_per_liter', ev.target.value)"><t t-esc="state.form.price_per_liter"/></textarea>
                            </t>
                            <t t-else="">
                                <input class="sf-form-input" type="number" t-att-placeholder="'Cost/unit ' + qtyUnitShort" t-att-class="state.attemptedSave and costUnitRequired and !state.form.price_per_liter ? 'sf-input-invalid' : ''" t-att-value="state.form.price_per_liter" t-on-input="(ev) => this.onField('price_per_liter', ev.target.value)"/>
                            </t>
                            <span class="sf-mob-currency-suffix sf-mob-only">INR</span>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Total Cost</label>
                            <t t-if="isMobileView">
                                <textarea class="sf-form-input sf-autogrow-input" rows="1" t-ref="totalCostField" readonly="readonly" placeholder="Total Cost"><t t-esc="totalAmountDisplay"/></textarea>
                            </t>
                            <t t-else="">
                                <input class="sf-form-input" type="text" readonly="readonly" placeholder="Total Cost" t-att-value="totalAmountDisplay"/>
                            </t>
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


                        </div>
                        <div class="sf-mob-section-card">
                        <div class="sf-mob-section-title sf-mob-only">Fuel Information</div>
                        <div class="sf-form-field sf-desktop-only">
                            <label class="sf-form-label">Fuel Type</label>
                            <t t-if="fuelTypeLocked">
                                <div class="sf-form-input sf-fuel-type-locked"><t t-esc="selectedFuelTypeLabel"/></div>
                            </t>
                            <t t-else="">
                                <select class="sf-form-select" t-on-change="onFuelTypeChange">
                                    <t t-if="!state.form.fuel_type">
                                        <option value="" selected="selected">Select Fuel Type</option>
                                    </t>
                                    <t t-foreach="availableFuelTypes" t-as="ft" t-key="ft.value">
                                        <option t-att-value="ft.value" t-att-selected="ft.value === state.form.fuel_type"><t t-esc="ft.label"/></option>
                                    </t>
                                </select>
                            </t>
                        </div>

                        <div class="sf-form-field sf-mob-fueltype-field sf-mob-only">
                            <label class="sf-form-label">Fuel Type</label>
                            <t t-if="fuelTypeLocked">
                                <div class="sf-form-input sf-fuel-type-locked"><t t-esc="selectedFuelTypeLabel"/></div>
                            </t>
                            <t t-else="">
                                <button type="button" class="sf-form-select sf-mob-txn-toggle" t-on-click.stop="onToggleFuelTypeDropdown">
                                    <t t-esc="selectedFuelTypeLabel"/>
                                </button>
                                <t t-if="state.showFuelTypeDropdown">
                                    <div class="sf-mob-inline-panel" t-on-click.stop="() => {}">
                                        <t t-foreach="availableFuelTypes" t-as="ft" t-key="ft.value">
                                            <div class="sf-mob-inline-panel-item" t-att-class="ft.value === state.form.fuel_type ? 'sf-mob-inline-panel-item-active' : ''" t-on-click="() => this.onSelectFuelType(ft.value)"><t t-esc="ft.label"/></div>
                                        </t>
                                    </div>
                                </t>

                            </t>
                        </div>


                        <t t-if="state.form.fuel_type === 'diesel'">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Fuel Station Type</label>
                                <select class="sf-form-select" t-on-change="onStationTypeChange">
                                    <option value="" t-att-selected="!state.form.station_type">Select Station Type</option>
                                    <option value="petrol_pump" t-att-selected="state.form.station_type === 'petrol_pump'">Petrol Pump</option>
                                    <option value="diesel_tanker" t-att-selected="state.form.station_type === 'diesel_tanker'">Diesel Tanker</option>
                                </select>
                            </div>
                        </t>

                        <div class="sf-form-field sf-mob-fuelbrand-field">
                            <label class="sf-form-label">Fuel Brand</label>
                            <t t-if="isMobileView">
                                <textarea class="sf-form-input sf-autogrow-input" rows="1" t-ref="fuelBrandField" placeholder="Fuel Brand" t-on-input="(ev) => this.onField('fuel_brand', ev.target.value)"><t t-esc="state.form.fuel_brand"/></textarea>
                            </t>
                            <t t-else="">
                                <input class="sf-form-input" type="text" placeholder="Fuel Brand" t-att-value="state.form.fuel_brand" t-on-input="(ev) => this.onField('fuel_brand', ev.target.value)"/>
                            </t>
                        </div>
                        <div class="sf-form-field sf-mob-fillingstation-field">
                            <label class="sf-form-label">Filling Station</label>
                            <t t-if="isMobileView">
                                <textarea class="sf-form-input sf-autogrow-input" rows="1" t-ref="fillingStationField" placeholder="Filling Station" t-on-input="(ev) => this.onField('filling_station', ev.target.value)"><t t-esc="state.form.filling_station"/></textarea>
                            </t>
                            <t t-else="">
                                <input class="sf-form-input" type="text" placeholder="Filling Station" t-att-value="state.form.filling_station" t-on-input="(ev) => this.onField('filling_station', ev.target.value)"/>
                            </t>
                        </div>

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
                            <label class="sf-form-label">Filled By
                                <span class="sf-info-icon-wrap" data-sf-tooltip="The person who performed this fill-up">
                                    <i class="fa fa-info-circle sf-info-icon"/>
                                </span>
                            </label>
                            <!-- Set automatically to the person who creates the fill-up; it cannot be changed here. -->
                            <div class="sf-form-input sf-fuel-type-locked"><t t-esc="selectedDriverName || 'Unassigned User'"/></div>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Driver
                                <span class="sf-info-icon-wrap" data-sf-tooltip="The employee who was driving the vehicle">
                                    <i class="fa fa-info-circle sf-info-icon"/>
                                </span>
                            </label>
                            <div class="sf-dd-wrap sf-dd-wrap-driver">
                                <button type="button" class="sf-form-select sf-dd-toggle" t-att-class="state.attemptedSave and !state.form.vehicle_driver_id ? 'sf-input-invalid' : ''" t-on-click="onToggleVehicleDriverDropdown">
                                    <span><t t-esc="selectedVehicleDriverName || 'Select driver'"/></span>
                                </button>
                                <t t-if="state.showVehicleDriverDropdown">
                                    <div class="sf-dd-panel" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                                        <div class="sf-dd-handle-wrap sf-mob-only" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                                        <div class="sf-dd-title sf-mob-only">All drivers</div>
                                        <div class="sf-dd-search">
                                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                            <input type="text" t-att-value="state.vehicleDriverSearchText" t-on-input="onVehicleDriverSearchInput" placeholder="Search" autofocus="autofocus"/>
                                            <label class="sf-dd-search-label">Search</label>
                                            <t t-if="state.vehicleDriverSearchText">
                                                <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearVehicleDriverSearch" aria-label="Clear search">&#10005;</button>
                                            </t>
                                        </div>
                                        <div class="sf-dd-list">
                                            <t t-foreach="filteredVehicleDrivers" t-as="d" t-key="d.id">
                                                <div class="sf-dd-item" t-att-class="this.isSel(d.id, state.form.vehicle_driver_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleDriver(d.id)">
                                                    <div class="sf-dd-veh-info"><div class="sf-dd-veh-name"><t t-esc="d.name"/></div></div>
                                                </div>
                                            </t>
                                            <t t-if="filteredVehicleDrivers.length === 0">
                                                <div class="sf-dd-empty">No matches</div>
                                            </t>
                                        </div>
                                    </div>
                                </t>
                            </div>
                        </div>

                        </div>
                        <div class="sf-mob-section-card">
                        <div class="sf-mob-section-title sf-mob-only">Comments &amp; Attachments</div>
                        <div class="sf-form-field sf-form-field-span2">
                            <label class="sf-form-label"><t t-esc="isMobileView ? 'Add comments...' : 'Comments'"/></label>
                            <textarea class="sf-form-textarea" t-ref="commentsTextarea" t-att-placeholder="isMobileView ? 'Add comments...' : 'Comments'" t-on-input="(ev) => this.onField('notes', ev.target.value)"><t t-esc="state.form.notes"/></textarea>
                        </div>

                        <div class="sf-form-field sf-form-field-span2">
                            <div class="sf-attach-label-row">
                                <label class="sf-form-label">Attachments<t t-if="!state.resId"><span class="sf-fu-required"> *</span></t></label>
                            </div>
                            <div class="sf-attach-dropzone sf-attach-dropzone-fu sf-desktop-only"
                                 t-att-class="state.form.attachments.length ? 'sf-fu-has-files' : ''"
                                 t-on-dragover.prevent="() => {}"
                                 t-on-drop.prevent="onAttachmentDrop"
                                 t-on-click="onAttachmentZoneClick">
                                <t t-if="!state.form.attachments.length">
                                    <span>Drag &amp; drop your files here <a class="sf-attach-browse-link" t-on-click.stop="onClickAttachmentZone">or click to select file</a></span>
                                </t>
                                <t t-else="">
                                    <div class="sf-fu-thumbs">
                                        <t t-foreach="state.form.attachments" t-as="att" t-key="att.key">
                                            <div class="sf-fu-thumb" t-att-class="att.pending ? 'sf-att-pending' : ''" t-att-title="att.name">
                                                <img t-if="this.isImageAttachment(att)" class="sf-fu-thumb-img" t-att-src="this.attachmentThumb(att)" t-att-alt="att.name" t-on-click.stop="() => this.onOpenDesktopAttachment(att)"/>
                                                <div t-else="" class="sf-fu-thumb-file" t-on-click.stop="() => this.onOpenDesktopAttachment(att)"><span t-esc="att.name"/></div>
                                                <span t-if="att.isNew or att.pending or isAdminUser" class="sf-fu-thumb-x" title="Remove" t-on-click.stop="() => this.onAskRemoveAttachment(att.key)">&#10005;</span>
                                            </div>
                                        </t>
                                        <button type="button" class="sf-fu-thumb-add" title="Add more files" t-on-click.stop="onClickAttachmentZone">
                                            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="7.5" x2="12" y2="16.5"/><line x1="7.5" y1="12" x2="16.5" y2="12"/></svg>
                                        </button>
                                    </div>
                                </t>
                            </div>
                            <div class="sf-mob-attach-row sf-mob-only">
                                <t t-foreach="state.form.attachments" t-as="att" t-key="att.key">
                                    <span class="sf-mob-attach-wrap" t-att-class="att.pending ? 'sf-att-pending' : ''">
                                        <img class="sf-mob-attach-thumb" t-att-src="this.attachmentThumb(att)" t-att-alt="att.name" t-on-click="() => this.onViewAttachment(att)"/>
                                        <span class="sf-att-pending-tag" t-if="att.pending">Uploading&#8230;</span>
                                    </span>
                                </t>
                                <button type="button" class="sf-mob-attach-btn" t-on-click="onClickMobAttachButton">
                                    <svg width="40" height="40" viewBox="0 0 48 48" fill="none">
                                        <rect x="4" y="14" width="24" height="24" rx="2" fill="#000000"/>
                                        <path d="M9 32l5.5-7 3.5 4 4.5-6 6.5 9H9z" fill="#ffffff"/>
                                        <circle cx="34" cy="12" r="9" fill="#ffffff"/>
                                        <line x1="34" y1="7" x2="34" y2="17" stroke="#000000" stroke-width="3" stroke-linecap="round"/>
                                        <line x1="29" y1="12" x2="39" y2="12" stroke="#000000" stroke-width="3" stroke-linecap="round"/>
                                    </svg>
                                </button>
                            </div>
                            <input type="file" multiple="multiple" accept="image/*, .doc, .docx, .pdf" class="sf-attach-file-input" t-ref="attachmentInput" t-on-change="onAttachmentFileChange" style="display:none;"/>
                            <input type="file" accept="image/*" capture="environment" class="sf-attach-file-input" t-ref="attachmentInputCamera" t-on-change="onAttachmentFileChange" style="display:none;"/>
                            <input type="file" accept="image/*" multiple="multiple" class="sf-attach-file-input" t-ref="attachmentInputGallery" t-on-change="onAttachmentFileChange" style="display:none;"/>
                        </div>
                        <t t-if="state.resId and state.history.count">
                        <div class="sf-form-field-span2 sf-fu-history">
                            <div class="sf-fu-history-title">Change history (<t t-esc="state.history.count"/> change<t t-if="state.history.count !== 1">s</t> made so far)</div>
                            <t t-foreach="state.history.entries" t-as="h" t-key="h_index">
                                <div class="sf-fu-history-item">
                                    <div class="sf-fu-history-head"><b><t t-esc="h.who"/></b> &#183; <t t-esc="h.when"/></div>
                                    <t t-foreach="h.changes" t-as="c" t-key="c_index">
                                        <div class="sf-fu-history-line"><t t-esc="c.label"/>: <span class="sf-fu-history-old"><t t-esc="c.old"/></span> &#8594; <b><t t-esc="c.new"/></b></div>
                                    </t>
                                </div>
                            </t>
                        </div>
                        </t>
                        <div class="sf-form-field-span2 sf-fu-history" t-if="state.resId and !state.history.count">
                            <div class="sf-fu-history-title">Change history</div>
                            <div class="sf-task-recurring-hint" style="margin-left:0;">No changes made since this entry was created.</div>
                        </div>
                        </div>
                    </div>

                    <div class="sf-form-col">
                        <div class="sf-form-field">
                            <label class="sf-mf-checkbox-row2">
                                <input type="checkbox" t-att-checked="state.form.fill_type === 'partial'" t-on-change="onTogglePartialTank"/>
                                Partial Tank
                            </label>
                            <div class="sf-task-recurring-hint">A partial tank fill-up is when the tank is not filled to the brim. For Petrol the efficiency is calculated from the previous Petrol fill-up; for other fuels it is shown as - until a full tank fill-up is performed.</div>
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
        <t t-if="state.showVehicleDropdown or state.showDriverDropdown or state.showVehicleDriverDropdown">
            <div class="sf-dd-backdrop sf-mob-only"/>
        </t>
        <t t-if="state.showSettingsSheet">
            <div class="sf-dd-backdrop sf-mob-only" t-on-click="onCloseSettingsSheet"/>
            <div class="sf-mob-settings-sheet sf-mob-only">
                <div class="sf-dd-handle-wrap" t-on-click="onCloseSettingsSheet"><div class="sf-dd-handle"/></div>
                <div class="sf-mob-settings-title">Value to enter during Fill-up</div>
                <div class="sf-mf-radio-group">
                    <label class="sf-mf-radio-row">
                        <input type="radio" name="sf-entry-mode" t-att-checked="state.entryMode === 'odometer'" t-on-change="() => this.onSetEntryMode('odometer')"/>
                        Odometer
                    </label>
                    <label class="sf-mf-radio-row">
                        <input type="radio" name="sf-entry-mode" t-att-checked="state.entryMode === 'trip'" t-on-change="() => this.onSetEntryMode('trip')"/>
                        Trip Distance
                    </label>
                </div>
                <div class="sf-mob-settings-divider"/>
                <label class="sf-mf-checkbox-row2">
                    <input type="checkbox" t-att-checked="state.copyFromPrevious" t-on-change="onToggleCopyFromPrevious"/>
                    Copy values from previous Fill-up
                </label>
            </div>
        </t>
        <t t-if="state.showAddReceiptSheet">
            <div class="sf-dd-backdrop sf-mob-only" t-on-click="onCloseAddReceiptSheet"/>
            <div class="sf-mob-settings-sheet sf-mob-receipt-sheet sf-mob-only">
                <div class="sf-dd-handle-wrap" t-on-click="onCloseAddReceiptSheet"><div class="sf-dd-handle"/></div>
                <div class="sf-mob-settings-title">Add Receipt</div>
                <div class="sf-mob-receipt-option" t-on-click="onClickTakePhoto">
                    <span class="sf-mob-receipt-icon">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#112b3c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
                    </span>
                    <div class="sf-mob-receipt-text">
                        <div class="sf-mob-receipt-title">Take Photo</div>
                        <div class="sf-mob-receipt-sub">Capture with camera</div>
                    </div>
                </div>
                <div class="sf-mob-receipt-option" t-on-click="onClickChooseGallery">
                    <span class="sf-mob-receipt-icon">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#112b3c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                    </span>
                    <div class="sf-mob-receipt-text">
                        <div class="sf-mob-receipt-title">Choose from Gallery</div>
                        <div class="sf-mob-receipt-sub">Select an image</div>
                    </div>
                </div>
                <div class="sf-mob-receipt-option" t-on-click="onClickUploadFile">
                    <span class="sf-mob-receipt-icon">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#112b3c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                    </span>
                    <div class="sf-mob-receipt-text">
                        <div class="sf-mob-receipt-title">Upload File</div>
                        <div class="sf-mob-receipt-sub">PDF or document</div>
                    </div>
                </div>
            </div>
        </t>
        <t t-if="state.imageViewer">
            <div class="sf-imgv-overlay" t-on-click="onCloseImageViewer">
                <div class="sf-imgv-box" t-on-click.stop="() => {}">
                    <span class="sf-imgv-close" t-on-click="onCloseImageViewer">&#10005;</span>
                    <div class="sf-imgv-toolbar">
                        <button class="sf-imgv-btn" title="Zoom In" t-on-click="onImageZoomIn"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg></button>
                        <button class="sf-imgv-btn" title="Zoom Out" t-on-click="onImageZoomOut"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/></svg></button>
                        <button class="sf-imgv-btn" title="Reset" t-on-click="onImageReset"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg></button>
                        <button class="sf-imgv-btn" title="Rotate" t-on-click="onImageRotate"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg></button>
                        <button class="sf-imgv-btn" title="Download" t-on-click="onImageDownload"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></button>
                    </div>
                    <div class="sf-imgv-frame">
                        <img class="sf-imgv-img" t-att-src="state.imageViewer.src" t-att-alt="state.imageViewer.name"
                             t-attf-style="transform: scale({{state.imageViewer.zoom}}) rotate({{state.imageViewer.rotate}}deg);"/>
                    </div>
                </div>
            </div>
        </t>
        <t t-if="state.viewingAttachment">
            <div class="sf-mob-attach-viewer sf-mob-only">
                <div class="sf-mob-attach-viewer-toolbar">
                    <button type="button" class="sf-mob-attach-viewer-btn" aria-label="Share" t-on-click="onShareAttachment">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#112b3c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
                    </button>
                    <button t-if="state.viewingAttachment.isNew or state.viewingAttachment.pending or isAdminUser" type="button" class="sf-mob-attach-viewer-btn" aria-label="Delete" t-on-click="onDeleteViewingAttachment">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#112b3c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                    </button>
                    <button type="button" class="sf-mob-attach-viewer-btn" aria-label="Close" t-on-click="onCloseAttachmentViewer">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#112b3c" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                </div>
                <div class="sf-mob-attach-viewer-frame">
                    <img t-att-src="this.attachmentSrc(state.viewingAttachment)" t-att-alt="state.viewingAttachment.name"/>
                </div>
            </div>
        </t>
        <t t-if="state.removeAttKey !== null">
            <div class="sf-fu-delete-overlay" t-on-click="onCancelRemoveAttachment">
                <div class="sf-fu-delete-dialog" t-on-click.stop="() => {}">
                    <div class="sf-fu-delete-icon">
                        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#f5a623" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div class="sf-fu-delete-title">Are you sure?</div>
                    <div class="sf-fu-delete-text">Do you want to remove this attachment?</div>
                    <div class="sf-fu-delete-actions">
                        <button class="sf-fu-delete-btn-no" t-on-click="onCancelRemoveAttachment">No</button>
                        <button class="sf-fu-delete-btn-yes" t-on-click="onConfirmRemoveAttachment">Yes, remove it</button>
                    </div>
                </div>
            </div>
        </t>
        <t t-if="state.showDeleteConfirm">
            <div class="sf-fu-delete-overlay" t-on-click="onCloseDeleteConfirm">
                <div class="sf-fu-delete-dialog" t-on-click.stop="() => {}">
                    <div class="sf-fu-delete-icon">
                        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#f5a623" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div class="sf-fu-delete-title">Are you sure?</div>
                    <div class="sf-fu-delete-text">This action cannot be undone. All values and associated fields will be lost</div>
                    <div class="sf-fu-delete-actions">
                        <button class="sf-fu-delete-btn-no" t-on-click="onCloseDeleteConfirm">No</button>
                        <button class="sf-fu-delete-btn-yes" t-on-click="onConfirmDeleteFillup">Yes, delete it</button>
                    </div>
                </div>
            </div>
        </t>
        <t t-if="state.tankerAlert">
            <div class="sf-tkalert-overlay">
                <div class="sf-tkalert-dialog" role="alertdialog" aria-modal="true" aria-labelledby="sf_tkalert_title">
                    <div class="sf-tkalert-icon">
                        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#f5a623" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div class="sf-tkalert-title" id="sf_tkalert_title">Remaining fuel in Diesel Tanker</div>
                    <t t-if="state.tankerAlert.tankers.length">
                        <div class="sf-tkalert-list">
                            <t t-foreach="state.tankerAlert.tankers" t-as="tk" t-key="tk.id">
                                <div class="sf-tkalert-row">
                                    <span class="sf-tkalert-name" t-esc="tk.name"/>
                                    <span class="sf-tkalert-lit"><t t-esc="this.fmtTankerLitres(tk.current_fuel_level)"/> L</span>
                                </div>
                            </t>
                        </div>
                    </t>
                    <t t-else="">
                        <div class="sf-tkalert-text">No active diesel tanker was found.</div>
                    </t>
                    <div class="sf-tkalert-actions">
                        <button type="button" class="sf-tkalert-ok" t-on-click="onTankerAlertOk">OK</button>
                    </div>
                </div>
            </div>
        </t>
        <t t-if="state.saving">
            <div class="sf-saving-overlay sf-mob-only">
                <div class="sf-saving-bar"/>
            </div>
        </t>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        this.uploadQueue = useService("sf_upload_queue");
        this.attachmentInputRef = useRef("attachmentInput");
        this.attachmentInputCameraRef = useRef("attachmentInputCamera");
        this.attachmentInputGalleryRef = useRef("attachmentInputGallery");
        this.commentsTextareaRef = useRef("commentsTextarea");
        /* Comments grows with its content instead of clipping/hiding text
           past a fixed height (the CSS box has overflow:hidden so JS has
           to drive the actual pixel height) — re-measured whenever notes
           changes, whether typed, loaded from an existing record, or set
           programmatically (Copy from previous, AI scan). Caps at ~5
           lines; past that it stops growing and scrolls internally
           instead (the caret naturally stays in view as you keep typing,
           scrolling earlier lines up and out of sight at the top). */
        useEffect(
            () => {
                const el = this.commentsTextareaRef.el;
                if (!el) return;
                const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 18;
                const maxHeight = Math.round(lineHeight * 5) + 4;
                el.style.height = "auto";
                const needed = el.scrollHeight;
                if (needed > maxHeight) {
                    el.style.height = maxHeight + "px";
                    el.style.overflowY = "auto";
                } else {
                    el.style.height = needed + "px";
                    el.style.overflowY = "hidden";
                }
            },
            () => [this.state.form.notes]
        );
        /* Odometer/Quantity/Price/Total Cost (mobile) — same "grow with
           content" treatment as Comments, but uncapped: a very long
           number just keeps pushing the box taller across more lines
           instead of stopping and scrolling (there's no realistic upper
           bound on digits the way there is on free-text comments). */
        this.quantityFieldRef = useRef("quantityField");
        this.priceFieldRef = useRef("priceField");
        this.totalCostFieldRef = useRef("totalCostField");
        this.cardNumberFieldRef = useRef("cardNumberField");
        this.octaneFieldRef = useRef("octaneField");
        this.fuelBrandFieldRef = useRef("fuelBrandField");
        this.fillingStationFieldRef = useRef("fillingStationField");
        const autoGrow = (ref) => {
            const el = ref.el;
            if (!el) return;
            el.style.height = "auto";
            el.style.height = el.scrollHeight + "px";
        };
        /* Same idea as Comments' 5-line cap, just a different line count —
           grows normally up to maxLines, then stops and scrolls instead
           (caret stays in view, earlier lines scroll out of sight). */
        const autoGrowCapped = (ref, maxLines) => {
            const el = ref.el;
            if (!el) return;
            const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 18;
            const maxHeight = Math.round(lineHeight * maxLines) + 4;
            el.style.height = "auto";
            const needed = el.scrollHeight;
            if (needed > maxHeight) {
                el.style.height = maxHeight + "px";
                el.style.overflowY = "auto";
            } else {
                el.style.height = needed + "px";
                el.style.overflowY = "hidden";
            }
        };
        useEffect(() => autoGrow(this.quantityFieldRef), () => [this.state.form.liters]);
        useEffect(() => autoGrow(this.priceFieldRef), () => [this.state.form.price_per_liter]);
        useEffect(() => autoGrow(this.totalCostFieldRef), () => [this.totalAmountDisplay]);
        useEffect(() => autoGrow(this.cardNumberFieldRef), () => [this.state.form.card_number]);
        useEffect(() => autoGrow(this.octaneFieldRef), () => [this.state.form.octane]);
        useEffect(() => autoGrow(this.fuelBrandFieldRef), () => [this.state.form.fuel_brand]);
        useEffect(() => autoGrowCapped(this.fillingStationFieldRef, 2), () => [this.state.form.filling_station]);
        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap") && !ev.target.closest(".sf-mob-veh-bar")) {
                this.state.showVehicleDropdown = false;
            }
            if (!ev.target.closest(".sf-cal-wrap")) this.state.showFillupDateCalendar = false;
            if (!ev.target.closest(".sf-time-picker-wrap")) this.state.showTimePicker = false;
            if (!ev.target.closest(".sf-mob-filled-by-row")) this.state.showDriverDropdown = false;
            if (!ev.target.closest(".sf-dd-wrap-driver")) this.state.showVehicleDriverDropdown = false;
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
                this.state.showVehicleDriverDropdown = false;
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
            tankers: [],
            drivers: [],
            transactionTypes: [],
            showVehicleDropdown: false,
            vehicleSearchText: "",
            showDriverDropdown: false,
            showVehicleDriverDropdown: false,
            vehicleDriverSearchText: "",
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
            showTimePicker: false,
            showSettingsSheet: false,
            saving: false,
            showDeleteConfirm: false,
            tankerAlert: null,
            showAddReceiptSheet: false,
            viewingAttachment: null,
            imageViewer: null,
            removeAttKey: null,
            entryMode: "odometer",
            tripDistanceValue: "",
            copyFromPrevious: false,
            history: { count: 0, entries: [] },
            form: {
                vehicle_id: "",
                datetime: this._nowLocal(),
                station_type: "",
                diesel_tanker_id: "",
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
                vehicle_driver_id: "",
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
        return istNowInput();
    }

    async _load() {
        /* Open the saved entry in the same moment as the lists below (one wait, not two). */
        const bundleP = this.state.resId ? this.orm.call("simply.fleet.fuel.log", "sf_entry_bundle", [this.state.resId, [
                "vehicle_id", "datetime", "station_type", "diesel_tanker_id", "filling_station", "transaction_type_id",
                "card_number", "fuel_brand", "octane", "fuel_type", "fill_type", "missed_previous_fillup",
                "liters", "price_per_liter", "driver_id", "vehicle_driver_id", "odometer", "previous_odometer",
                "is_odometer_replaced", "odometer_replacement_reason", "odometer_replacement_notes",
                "notes", "attachment_ids",
            ]]) : null;
        const [vehicles, drivers, transactionTypes, tankers] = await Promise.all([
            this.orm.searchRead(
                "simply.fleet.vehicle",
                [],
                ["id", "name", "vehicle_type_id", "state", "active", "initial_odometer", "fuel_type", "dual_fuel", "fuel_type_secondary", "has_def", "driver_id"],
                { limit: 0, context: { active_test: false } }
            ),
            this.orm.searchRead("hr.employee", [], ["id", "name", "work_email", "user_id"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.transaction.type", [], ["id", "name"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.diesel.tanker", [["active", "=", true]], ["id", "name", "current_fuel_level", "capacity", "state"], { limit: 0 }),
        ]);
        this.state.vehicles = vehicles.map(v => ({
            ...v,
            type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
        }));
        this.state.drivers = drivers;
        /* Same order as the reference form. */
        const TXN_ORDER = ["Cash", "Debit card", "Credit card", "Check", "Fuel card"];
        const txnRank = (t) => { const i = TXN_ORDER.indexOf(t.name); return i === -1 ? TXN_ORDER.length : i; };
        this.state.transactionTypes = transactionTypes.slice().sort((a, b) => txnRank(a) - txnRank(b));
        /* New fill-ups default "Filled By" to the signed-in user, like the reference. */
        if (!this.state.resId && !this.state.form.driver_id) {
            const me = drivers.find((d) => Array.isArray(d.user_id) && d.user_id[0] === session.uid);
            if (me) {
                this.state.form.driver_id = me.id;
            } else {
                // No employee record yet for this user: create it, so "Filled By" is always them.
                try {
                    const emp = await this.orm.call("simply.fleet.fuel.log", "sf_current_employee", []);
                    this.state.drivers.push(emp);
                    this.state.form.driver_id = emp.id;
                } catch (e) { /* the server fills it in on save */ }
            }
        }
        this.state.tankers = tankers;

        if (this.state.resId) {
            const bundle = await bundleP;
            const rec = bundle.rec;
            /* Editing is not allowed for inactive vehicles (same rule as the
               list screen): silently go back instead of opening the form. */
            const recVeh = this.state.vehicles.find(v => Array.isArray(rec.vehicle_id) && v.id === rec.vehicle_id[0]);
            if (recVeh && (recVeh.active === false || recVeh.state === "inactive")) {
                await this.action.doAction({ type: "ir.actions.client", tag: "sf_fillup_shell" });
                return;
            }
            this._origDatetime = rec.datetime ? this._toLocalInput(rec.datetime) : null;
            this.state.history = bundle.history || this.state.history;
            Object.assign(this.state.form, {
                vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : "",
                datetime: rec.datetime ? this._toLocalInput(rec.datetime) : this.state.form.datetime,
                station_type: rec.station_type || this.state.form.station_type,
                diesel_tanker_id: Array.isArray(rec.diesel_tanker_id) ? rec.diesel_tanker_id[0] : "",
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
                vehicle_driver_id: Array.isArray(rec.vehicle_driver_id) ? rec.vehicle_driver_id[0] : "",
                odometer: rec.odometer || "",
                previous_odometer: rec.previous_odometer || 0,
                is_odometer_replaced: rec.is_odometer_replaced || false,
                odometer_replacement_reason: rec.odometer_replacement_reason || "",
                odometer_replacement_notes: rec.odometer_replacement_notes || "",
                notes: rec.notes || "",
            });
            if (bundle.attachments.length) {
                const attRecs = bundle.attachments;
                this._origAttIds = attRecs.map(a => a.id);
                this.state.form.attachments = attRecs.map(a => ({
                    key: "a" + (_attachSeq++),
                    id: a.id,
                    name: a.name,
                    isNew: false,
                }));
            }
            /* Files saved in this browser but still uploading in the background
               show on the entry straight away, marked "uploading". */
            try {
                const pend = await this.uploadQueue.getPending("simply.fleet.fuel.log", this.state.resId);
                for (const pf of pend) {
                    this.state.form.attachments.push({
                        key: "a" + (_attachSeq++), id: false, name: pf.name, data: pf.data,
                        mimetype: pf.mimetype, isNew: false, pending: true,
                    });
                }
            } catch (e) { /* queue unavailable: nothing to show */ }
            await this._recomputePreviousOdometer();
        } else {
            /* The reference opens a new fill-up with "Credit card" preselected. */
            const credit = transactionTypes.find(tt => (tt.name || "").toLowerCase() === "credit card");
            if (credit) this.state.form.transaction_type_id = credit.id;
        }

        this.state.loading = false;
    }

    /* datetime field comes back as "YYYY-MM-DD HH:MM:SS" (UTC); the
       datetime-local input needs "YYYY-MM-DDTHH:MM" in local time. */
    _toLocalInput(serverDatetime) {
        const d = serverToIstDate(serverDatetime);
        return d ? d.toISOString().slice(0, 16) : "";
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
        /* Archived vehicles are not offered for new entries (that is how duplicate
           vehicles got fill-ups); the vehicle already on an opened record stays listed. */
        const cur = this.state.form.vehicle_id;
        const list = this.state.vehicles.filter(v => v.active !== false || this.isSel(v.id, cur));
        if (!kw) return list;
        return list.filter(v => (v.name || "").toLowerCase().includes(kw));
    }
    vehicleStatusMeta(v) { return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active; }
    get fuelTypes() { return FUEL_TYPES; }
    /* True when the selected vehicle has a fixed single fuel type — the dropdown
       is replaced with a read-only display. False for dual-fuel vehicles (user
       must pick which fuel they filled) and when no vehicle is selected. */
    get fuelTypeLocked() {
        const v = this.selectedVehicle;
        if (!v || !v.fuel_type) return false;
        // Dual-fuel or DEF-enabled diesel: user must pick, so not locked
        if (v.dual_fuel || v.has_def) return false;
        return true;
    }
    /* Restrict dropdown to only the fuel types the vehicle actually uses. */
    get availableFuelTypes() {
        const v = this.selectedVehicle;
        if (v && v.dual_fuel && v.fuel_type && v.fuel_type_secondary) {
            const allowed = new Set([v.fuel_type, v.fuel_type_secondary]);
            return FUEL_TYPES.filter(ft => allowed.has(ft.value));
        }
        if (v && v.has_def && v.fuel_type === 'diesel') {
            return FUEL_TYPES.filter(ft => ft.value === 'diesel' || ft.value === 'def');
        }
        return FUEL_TYPES;
    }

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
    /* Cost/unit is mandatory for every fill-up, whatever the fuel - except when the fuel comes
       from the company's own diesel tanker (Fuel Station Type = Diesel Tanker), which has no pump price. */
    get costUnitRequired() {
        return this.state.form.station_type !== "diesel_tanker";
    }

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
        this.state.showVehicleDriverDropdown = false;
        this.state.vehicleSearchText = "";
        this.state.dropdownExpanded = false;
    }
    onVehicleSearchInput(ev) { this.state.vehicleSearchText = ev.target.value; }
    onClearVehicleSearch() { this.state.vehicleSearchText = ""; }

    /* Driver (who was driving) - searchable picker, same look as the Vehicle picker. */
    get selectedVehicleDriverName() {
        const d = this.state.drivers.find(x => this.isSel(x.id, this.state.form.vehicle_driver_id));
        return d ? d.name : "";
    }
    onToggleVehicleDriverDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleDriverDropdown = !this.state.showVehicleDriverDropdown;
        this.state.showVehicleDropdown = false;
        this.state.dropdownExpanded = false;
        this.state.vehicleDriverSearchText = "";
    }
    onVehicleDriverSearchInput(ev) { this.state.vehicleDriverSearchText = ev.target.value; }
    onClearVehicleDriverSearch() { this.state.vehicleDriverSearchText = ""; }
    get filteredVehicleDrivers() {
        const kw = (this.state.vehicleDriverSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.drivers;
        return this.state.drivers.filter(d =>
            (d.name || "").toLowerCase().includes(kw) || (d.work_email || "").toLowerCase().includes(kw)
        );
    }
    onSelectVehicleDriver(id) {
        this.state.form.vehicle_driver_id = id;
        this.state.showVehicleDriverDropdown = false;
    }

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
    onClearDriverSearch() { this.state.driverSearchText = ""; }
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
    get qtyUnitOptions() { return ["Liters", "Kilograms"]; }
    /* Suffix badge stays compact regardless of which unit is picked —
       the dropdown list itself still shows the full names. */
    get qtyUnitShort() {
        // CNG is bought by weight (Kg); every other fuel by volume (Ltr).
        return this.state.form.fuel_type === "cng" ? "Kg" : "Ltr";
    }
    onToggleQtyUnitDropdown(ev) {
        // The unit follows the fuel type, so there is nothing to pick.
        if (ev) ev.stopPropagation();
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
        const v = this.state.vehicles.find(x => x.id === id);
        // A new fill-up starts with the vehicle's assigned driver (still changeable).
        if (v && !this.state.resId && !this.state.form.vehicle_driver_id && Array.isArray(v.driver_id)) {
            this.state.form.vehicle_driver_id = v.driver_id[0];
        }
        if (v && v.fuel_type) {
            // Dual-fuel or DEF: leave blank so user must pick which they filled
            this.state.form.fuel_type = (v.dual_fuel || v.has_def) ? "" : v.fuel_type;
        }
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

    /* Custom time picker (clock icon dropdown) */
    get timeDisplay12h() {
        const t = this.timeValue; // "HH:MM"
        if (!t) return "-- : -- --";
        const [hStr, mStr] = t.split(":");
        let h = parseInt(hStr);
        const ampm = h >= 12 ? "PM" : "AM";
        if (h === 0) h = 12;
        else if (h > 12) h -= 12;
        return `${String(h).padStart(2, "0")}:${mStr} ${ampm}`;
    }
    get timePickerHour() {
        const t = this.timeValue;
        if (!t) return "12";
        let h = parseInt(t.split(":")[0]);
        if (h === 0) h = 12;
        else if (h > 12) h -= 12;
        return String(h).padStart(2, "0");
    }
    get timePickerMinute() {
        const t = this.timeValue;
        if (!t) return "00";
        return t.split(":")[1] || "00";
    }
    get timePickerAmPm() {
        const t = this.timeValue;
        if (!t) return "AM";
        return parseInt(t.split(":")[0]) >= 12 ? "PM" : "AM";
    }
    onToggleTimePicker() {
        this.state.showTimePicker = !this.state.showTimePicker;
    }
    _setTime(h24, min) {
        const hh = String(h24).padStart(2, "0");
        const mm = String(min).padStart(2, "0");
        this.state.form.datetime = (this.dateValue || this._nowLocal().slice(0, 10)) + "T" + hh + ":" + mm;
    }
    onTimePickerStep(part, dir) {
        const t = this.timeValue || "00:00";
        let [h, m] = t.split(":").map(Number);
        if (part === "hour") {
            // work in 12h space
            let h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
            const isPm = h >= 12;
            h12 = ((h12 - 1 + dir + 12) % 12) + 1;
            h = isPm ? (h12 === 12 ? 12 : h12 + 12) : (h12 === 12 ? 0 : h12);
        } else {
            m = (m + dir + 60) % 60;
        }
        this._setTime(h, m);
    }
    onTimePickerAmPm(ampm) {
        const t = this.timeValue || "00:00";
        let [h, m] = t.split(":").map(Number);
        const curAmPm = h >= 12 ? "PM" : "AM";
        if (ampm !== curAmPm) {
            h = ampm === "PM" ? (h === 0 ? 12 : h + 12) : (h === 12 ? 0 : h - 12);
        }
        this._setTime(h, m);
    }

    /* Custom calendar dropdown for Date (native <input type="date"> replaced
       with the reference dropdown pattern used across the module). */
    get fillupDateCalendarDisplay() {
        if (!this.dateValue) return "";
        const d = new Date(this.dateValue + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${dd}/${mm}/${d.getFullYear()}`;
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
        /* Monday-first, always 6 rows; days of the neighbouring months are
           shown and selectable like the reference date picker. */
        const view = this.state.fillupDateCalendarMonth;
        const year = view.getFullYear();
        const month = view.getMonth();
        const startOffset = (new Date(year, month, 1).getDay() + 6) % 7;
        const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        const cells = [];
        for (let i = 0; i < 42; i++) {
            const d = new Date(year, month, 1 - startOffset + i);
            cells.push({ day: d.getDate(), muted: d.getMonth() !== month, iso: iso(d) });
        }
        return cells;
    }
    onToggleFillupDateCalendar(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showFillupDateCalendar) { this.state.showFillupDateCalendar = false; return; }
        const base = this.dateValue ? new Date(this.dateValue + "T00:00:00") : new Date();
        this.state.fillupDateCalendarMonth = new Date(base.getFullYear(), base.getMonth(), 1);
        this.state.showFillupDateCalendar = true;
    }
    onFillupDateCalendarPrevMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.fillupDateCalendarMonth;
        this.state.fillupDateCalendarMonth = new Date(m.getFullYear(), m.getMonth() - 1, 1);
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

    onOpenSettingsSheet() {
        this.state.showSettingsSheet = true;
    }
    onCloseSettingsSheet() {
        this.state.showSettingsSheet = false;
    }
    /* Trip Distance is only an alternate entry mode for the same Odometer
       field — the actual stored/validated value is always the absolute
       odometer reading (previous_odometer + entered trip distance), so
       every existing validation/save path downstream is untouched. */
    onSetEntryMode(mode) {
        this.state.entryMode = mode;
        if (mode === "trip") {
            const prev = parseFloat(this.state.form.previous_odometer) || 0;
            const odo = parseFloat(this.state.form.odometer) || 0;
            this.state.tripDistanceValue = odo > prev ? String(odo - prev) : "";
        }
    }
    onTripDistanceChange(ev) {
        this.state.tripDistanceValue = ev.target.value;
        const prev = parseFloat(this.state.form.previous_odometer) || 0;
        const trip = parseFloat(ev.target.value) || 0;
        this.state.form.odometer = trip > 0 ? prev + trip : "";
    }
    /* Convenience prefill — copies the previous fill-up's station/fuel/
       payment details (never date, odometer or notes) into the current
       form so repeat fill-ups at the same station need less retyping. */
    async onToggleCopyFromPrevious(ev) {
        this.state.copyFromPrevious = ev.target.checked;
        if (!ev.target.checked || !this.state.form.vehicle_id) return;
        const domain = [["vehicle_id", "=", parseInt(this.state.form.vehicle_id)]];
        if (this.state.resId) domain.push(["id", "!=", this.state.resId]);
        const prevLogs = await this.orm.searchRead(
            "simply.fleet.fuel.log", domain,
            ["filling_station", "transaction_type_id", "card_number", "fuel_brand", "octane", "fuel_type", "station_type", "price_per_liter"],
            { order: "datetime desc, id desc", limit: 1 }
        );
        if (!prevLogs.length) return;
        const p = prevLogs[0];
        Object.assign(this.state.form, {
            filling_station: p.filling_station || this.state.form.filling_station,
            transaction_type_id: Array.isArray(p.transaction_type_id) ? p.transaction_type_id[0] : this.state.form.transaction_type_id,
            card_number: p.card_number || this.state.form.card_number,
            fuel_brand: p.fuel_brand || this.state.form.fuel_brand,
            octane: p.octane || this.state.form.octane,
            fuel_type: p.fuel_type || this.state.form.fuel_type,
            station_type: p.station_type || this.state.form.station_type,
            price_per_liter: p.price_per_liter || this.state.form.price_per_liter,
        });
    }

    onStationTypeChange(ev) {
        const previous = this.state.form.station_type;
        this.state.form.station_type = ev.target.value;
        if (ev.target.value !== 'diesel_tanker') {
            this.state.form.diesel_tanker_id = "";
        } else if (previous !== 'diesel_tanker') {
            this._showTankerAlert();
        }
    }

    /** Choosing "Diesel Tanker" shows how much fuel is left in each tanker.
     *  The dialog blocks the form until the user presses OK. */
    async _showTankerAlert() {
        let tankers = this.state.tankers || [];
        try {
            tankers = await this.orm.searchRead(
                "simply.fleet.diesel.tanker", [["active", "=", true]],
                ["id", "name", "current_fuel_level", "capacity", "state"], { order: "name", limit: 0 }
            );
            this.state.tankers = tankers;
        } catch (e) { /* fall back to the list loaded with the form */ }
        let best = null;
        for (const t of tankers) {
            if (!best || (t.current_fuel_level || 0) > (best.current_fuel_level || 0)) best = t;
        }
        /* One default tanker (the one fuel is taken from): show just that one. */
        this.state.tankerAlert = { tankers: best ? [best] : [] };
    }
    onTankerAlertOk() {
        this.state.tankerAlert = null;
    }
    fmtTankerLitres(n) {
        return (n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    onFuelTypeChange(ev) {
        this.state.form.fuel_type = ev.target.value;
        this.state.form.station_type = FUEL_TO_STATION[this.state.form.fuel_type] || "";
        this.state.form.diesel_tanker_id = "";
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
        const serverDatetime = istInputToServer(this.state.form.datetime);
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

        /* Mirrors fuel_log.py's own fallback: with no prior fill-up on
           record, the vehicle's initial odometer is the baseline instead
           of showing nothing. */
        const vehicle = this.state.vehicles.find(v => v.id === parseInt(this.state.form.vehicle_id));
        this.state.form.previous_odometer = prevLogs.length ? prevLogs[0].odometer : (vehicle ? vehicle.initial_odometer || 0 : 0);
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
        const d = serverToIstDate(serverDatetime);
        if (!d) return "";
        return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    }

    _formatDateTime(serverDatetime) {
        if (!serverDatetime) return "";
        const d = serverToIstDate(serverDatetime);
        if (!d) return "";
        const datePart = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
        const timePart = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC" });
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
    /* Mobile "+" button opens the Add Receipt sheet (Take Photo / Choose
       from Gallery / Upload File) instead of going straight to a native
       file picker — each option triggers its own hidden input pre-set
       with the right accept/capture attributes. */
    onClickMobAttachButton() {
        this.state.showAddReceiptSheet = true;
    }
    onCloseAddReceiptSheet() {
        this.state.showAddReceiptSheet = false;
    }
    onClickTakePhoto() {
        this.state.showAddReceiptSheet = false;
        if (this.attachmentInputCameraRef.el) this.attachmentInputCameraRef.el.click();
    }
    onClickChooseGallery() {
        this.state.showAddReceiptSheet = false;
        if (this.attachmentInputGalleryRef.el) this.attachmentInputGalleryRef.el.click();
    }
    onClickUploadFile() {
        this.state.showAddReceiptSheet = false;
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
    /* Removing a file always asks first. */
    onAskRemoveAttachment(key) { this.state.removeAttKey = key; }
    onCancelRemoveAttachment() { this.state.removeAttKey = null; }
    onConfirmRemoveAttachment() {
        const key = this.state.removeAttKey;
        this.state.removeAttKey = null;
        if (key == null) return;
        if (this.state.viewingAttachment && this.state.viewingAttachment.key === key) this.state.viewingAttachment = null;
        this.onRemoveAttachment(key);
    }
    onRemoveAttachment(key) {
        const idx = this.state.form.attachments.findIndex(a => a.key === key);
        if (idx !== -1) {
            const att = this.state.form.attachments[idx];
            if (att.pending && this.state.resId) {
                this.uploadQueue.removePending("simply.fleet.fuel.log", this.state.resId, att.name);
            }
            this.state.form.attachments.splice(idx, 1);
        }
    }

    /* New (unsaved) attachments only carry the base64 data URL read at
       upload time; existing ones (loaded from the record) only carry an
       ir.attachment id, so the image is fetched from /web/image. */
    attachmentSrc(att) {
        return (att.isNew || att.pending) ? att.data : `/web/image/${att.id}`;
    }
    /* Small preview for the thumbnail row; the full-size photo is only loaded when it is tapped. */
    attachmentThumb(att) {
        return (att.isNew || att.pending) ? att.data : `/web/image/${att.id}/256x256`;
    }
    isImageAttachment(att) {
        return /\.(jpe?g|png|gif|webp|bmp|heic)$/i.test(att.name || "") || /^data:image\//.test(att.data || "") || !!att.id && !/\.(pdf|docx?)$/i.test(att.name || "");
    }
    /* Clicking the empty box opens the file picker; once files are shown only the + button does. */
    onAttachmentZoneClick() {
        if (!this.state.form.attachments.length) this.onClickAttachmentZone();
    }
    onOpenDesktopAttachment(att) {
        if (!this.isImageAttachment(att)) {
            const url = (att.isNew || att.pending) ? att.data : `/web/content/${att.id}?download=true`;
            const a = document.createElement("a");
            a.href = url; a.download = att.name || "file"; document.body.appendChild(a); a.click(); a.remove();
            return;
        }
        this.state.imageViewer = { name: att.name, src: this.attachmentSrc(att), zoom: 1, rotate: 0 };
    }
    onCloseImageViewer() { this.state.imageViewer = null; }
    onImageZoomIn() { const v = this.state.imageViewer; if (v) v.zoom = Math.min(v.zoom + 0.25, 3); }
    onImageZoomOut() { const v = this.state.imageViewer; if (v) v.zoom = Math.max(v.zoom - 0.25, 0.5); }
    onImageReset() { const v = this.state.imageViewer; if (v) { v.zoom = 1; v.rotate = 0; } }
    onImageRotate() { const v = this.state.imageViewer; if (v) v.rotate = (v.rotate + 90) % 360; }
    onImageDownload() {
        const v = this.state.imageViewer;
        if (!v) return;
        const a = document.createElement("a");
        a.href = v.src; a.download = v.name || "image"; document.body.appendChild(a); a.click(); a.remove();
    }
    onViewAttachment(att) {
        this.state.viewingAttachment = att;
    }
    onCloseAttachmentViewer() {
        this.state.viewingAttachment = null;
    }
    /* Only an Administrator may delete saved fill-ups and their files (the server enforces it). */
    get isAdminUser() { return FUEL_LOG_DELETE_ENABLED && !!session.is_admin; }
    onDeleteViewingAttachment() {
        if (!this.state.viewingAttachment) return;
        this.onAskRemoveAttachment(this.state.viewingAttachment.key);
    }
    async onShareAttachment() {
        const att = this.state.viewingAttachment;
        if (!att) return;
        const url = att.isNew ? att.data : `${window.location.origin}/web/image/${att.id}`;
        if (navigator.share) {
            try { await navigator.share({ title: att.name, url }); } catch (e) { /* user cancelled */ }
        } else {
            window.open(url, "_blank");
        }
    }

    async onCancel() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_fillup_shell" });
    }

    onOpenDeleteConfirm() {
        this.state.showDeleteConfirm = true;
    }
    onCloseDeleteConfirm() {
        this.state.showDeleteConfirm = false;
    }
    async onConfirmDeleteFillup() {
        this.state.showDeleteConfirm = false;
        await this.orm.unlink("simply.fleet.fuel.log", [this.state.resId]);
        const closeNotif = this.notification.add("FillUp Deleted", { type: "success" });
        setTimeout(closeNotif, 3000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_fillup_shell" });
    }

    async onSave() {
        this.state.attemptedSave = true;
        const f = this.state.form;
        /* Surfaced one at a time, in field order, so the user isn't hit
           with every "This is required" message at once — fix the first,
           save again, see the next. Each repeated Save click closes the
           previous validation toast first so they don't stack up. */
        if (this._closeValidationNotif) { this._closeValidationNotif(); this._closeValidationNotif = null; }
        if (!f.vehicle_id) {
            this._closeValidationNotif = this.notification.add("Please select a vehicle", { type: "danger" });
            return;
        }
        if (!parseFloat(f.odometer)) {
            this._closeValidationNotif = this.notification.add("Odometer cannot be empty", { type: "danger" });
            return;
        }
        if (this.odometerConflictMessage) {
            this._closeValidationNotif = this.notification.add(this.odometerConflictMessage, { type: "danger" });
            return;
        }
        if (!parseFloat(f.liters)) {
            this._closeValidationNotif = this.notification.add("Qty need a valid value", { type: "danger" });
            return;
        }
        if (!f.fuel_type) {
            this._closeValidationNotif = this.notification.add("Please select a Fuel Type", { type: "danger" });
            return;
        }
        if (f.fuel_type === 'diesel' && !f.station_type) {
            this._closeValidationNotif = this.notification.add("Please select a Fuel Station Type", { type: "danger" });
            return;
        }
        if (this.costUnitRequired && !parseFloat(f.price_per_liter)) {
            this._closeValidationNotif = this.notification.add("Please enter the Cost/unit", { type: "danger" });
            return;
        }
        if (!f.vehicle_driver_id) {
            this._closeValidationNotif = this.notification.add("Please select the Driver", { type: "danger" });
            return;
        }
        if (!this.state.resId && !(this.state.form.attachments && this.state.form.attachments.length)) {
            this._closeValidationNotif = this.notification.add("Please add at least one attachment (receipt / bill)", { type: "danger" });
            return;
        }
        this.state.saving = true;
        /* Local saves usually resolve almost instantly, which meant the
           shimmer set/unset within the same paint frame and never actually
           became visible — give the browser one tick to render it before
           firing the real save request. */
        await new Promise(resolve => setTimeout(resolve, 400));
        const vals = {
            vehicle_id: f.vehicle_id ? parseInt(f.vehicle_id) : false,
            datetime: f.datetime ? istInputToServer(f.datetime) : false,
            station_type: f.station_type || false,
            diesel_tanker_id: f.diesel_tanker_id ? parseInt(f.diesel_tanker_id) : false,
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
            vehicle_driver_id: f.vehicle_driver_id ? parseInt(f.vehicle_driver_id) : false,
            odometer: parseFloat(f.odometer) || 0,
            is_odometer_replaced: f.is_odometer_replaced,
            odometer_replacement_reason: f.odometer_replacement_reason || false,
            odometer_replacement_notes: f.odometer_replacement_notes || false,
            notes: f.notes || false,
        };

        let resId = this.state.resId;
        const isNew = !resId;
        /* the date and time of an entry only change when a person changes them */
        if (resId && f.datetime === this._origDatetime) delete vals.datetime;
        try {
            if (resId) {
                await this.orm.write("simply.fleet.fuel.log", [resId], vals);
            } else {
                const created = await this.orm.create("simply.fleet.fuel.log", [vals]);
                resId = created[0];
            }

            const newFiles = this.state.form.attachments.filter(a => a.isNew);
            const keptIds = this.state.form.attachments.filter(a => !a.isNew && !a.pending).map(a => a.id);
            /* Attachments removed while editing: unlink them now (quick). */
            const removedIds = (this._origAttIds || []).filter(id => !keptIds.includes(id));
            if (removedIds.length && !isNew) {
                await this.orm.write("simply.fleet.fuel.log", [resId], {
                    attachment_ids: removedIds.map(id => [3, id]),
                });
            }
            /* New files: keep them safely in the browser and upload in the
               background, so the entry is saved now and the user can carry on
               (a refresh or a slow network can no longer lose the attachment). */
            if (newFiles.length) {
                await this.uploadQueue.enqueue({
                    model: "simply.fleet.fuel.log",
                    resId,
                    files: newFiles,
                    label: "fill-up #" + resId,
                    linkMethod: "sf_link_attachment",
                });
            }
        } finally {
            this.state.saving = false;
        }

        const closeNotif = this.notification.add(
            (isNew ? "FillUp Added" : "FillUp Updated") + (this.state.form.attachments.some(a => a.isNew) ? " - attachments are uploading in the background" : ""),
            { type: "success" }
        );
        setTimeout(closeNotif, 3000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_fillup_shell" });
    }
}

registry.category("actions").add("sf_fillup_form", SfFillupFormView);
