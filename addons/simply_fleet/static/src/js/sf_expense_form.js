/** @odoo-module **/

import { Component, useState, useRef, useEffect, onWillStart, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Custom-styled Add/Edit Expense page (Simply Fleet reference look).
   Replaces the native ir.actions.act_window form for
   simply.fleet.expense.log create/edit. Mirrors the "Trip Expenses" tab
   in sf_trip_form.js (same line-items box, task picker modal, tax/discount/
   grand total block, attachments dropzone) but as its own standalone page
   with an editable Vehicle field, since there's no parent trip here. The
   task picker draws from simply.fleet.service.task — same catalog Trip
   Expenses uses — rather than the separate (and empty) expense.task model,
   so it's populated with the same real task list already in use. */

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
let _lineSeq = 1;

class SfExpenseFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_expense_form_root">
    <div class="sf-hdr">
        <button class="sf-mob-back-btn sf-mob-only" t-on-click="onCancel" aria-label="Back">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Expense' : 'Add Expense'"/></span>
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
        <div class="sf-card sf-form-card sf-desktop-only">
            <div class="sf-mileage-odo-row">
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
                    <t t-if="state.attemptedSave and !state.form.vehicle_id">
                        <div class="sf-required-msg">This is required</div>
                    </t>
                </div>

                <t t-if="state.form.vehicle_id">
                    <div class="sf-form-field sf-form-field-vehicle">
                        <label class="sf-form-label">Odometer <span style="color:#dc3545;">*</span></label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" t-att-class="(odometerConflictMessage or showHighOdometerWarning) ? 'sf-input-invalid' : ''" type="number" placeholder="Odometer" t-att-disabled="state.form.no_mileage" t-att-value="state.form.odometer" t-on-input="(ev) => this.onField('odometer', ev.target.value)"/>
                            <span class="sf-input-suffix">Km</span>
                        </div>
                        <t t-if="!state.form.no_mileage">
                            <div class="sf-task-recurring-hint" style="margin-left:0;">
                                <t t-if="state.form.previous_odometer">
                                    Last Odo: <t t-esc="state.form.previous_odometer"/> Km
                                    <t t-if="state.form.previous_odometer_date"> (Dt: <t t-esc="state.form.previous_odometer_date"/>)</t>
                                </t>
                                <t t-else="">No previous fill-up recorded for this vehicle.</t>
                            </div>
                        </t>
                        <t t-if="showHighOdometerWarning">
                            <div class="sf-required-msg">Unusually high odometer reading detected. Kindly validate for accuracy.</div>
                        </t>
                        <t t-if="state.attemptedSave and !state.form.no_mileage and !state.form.odometer">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                        <t t-if="odometerConflictMessage">
                            <div class="sf-required-msg"><t t-esc="odometerConflictMessage"/></div>
                        </t>
                    </div>
                    <label class="sf-mf-checkbox-row2">
                        <input type="checkbox" t-att-checked="state.form.no_mileage" t-on-change="(ev) => this.onField('no_mileage', ev.target.checked)"/>
                        I don't want to enter the mileage
                    </label>
                </t>
            </div>

            <t t-if="state.form.vehicle_id">
            <div class="sf-mileage-top-row">
                <div class="sf-form-field sf-form-field-vehicle">
                    <label class="sf-form-label">Date</label>
                    <div class="sf-cal-wrap">
                        <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onToggleExpenseDateCalendar">
                            <span t-att-class="dateValue ? '' : 'sf-cal-placeholder'"><t t-esc="expenseDateCalendarDisplay || 'Date'"/></span>
                            <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                        </button>
                        <t t-if="state.showExpenseDateCalendar">
                            <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                <div class="sf-cal-header">
                                    <span class="sf-cal-title"><t t-esc="expenseDateCalendarLabel"/></span>
                                    <button type="button" class="sf-cal-nav" t-on-click="onExpenseDateCalendarNextMonth">&#8250;</button>
                                </div>
                                <div class="sf-cal-dropdown-row">
                                    <select class="sf-cal-select" t-on-change="onExpenseDateCalendarMonthSelect">
                                        <t t-foreach="expenseDateCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                            <option t-att-value="mo.value" t-att-selected="mo.value === state.expenseDateCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                        </t>
                                    </select>
                                    <select class="sf-cal-select" t-on-change="onExpenseDateCalendarYearSelect">
                                        <t t-foreach="expenseDateCalendarYearOptions" t-as="yr" t-key="yr">
                                            <option t-att-value="yr" t-att-selected="yr === state.expenseDateCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                        </t>
                                    </select>
                                </div>
                                <div class="sf-cal-weekdays">
                                    <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                </div>
                                <div class="sf-cal-grid">
                                    <t t-foreach="expenseDateCalendarDays" t-as="c" t-key="c_index">
                                        <button type="button"
                                                t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === dateValue ? ' sf-cal-day-selected' : '')"
                                                t-att-disabled="c.muted"
                                                t-on-click="() => this.onSelectExpenseDate(c.iso)">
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
                    <input class="sf-form-input" type="time" t-att-value="timeValue" t-on-change="onTimeChange"/>
                </div>
            </div>

            <div class="sf-mileage-top-row">
                <div class="sf-form-field sf-form-field-vehicle">
                    <label class="sf-form-label">Expense By</label>
                    <select class="sf-form-select" t-on-change="(ev) => this.onField('driver_id', ev.target.value)">
                        <option value="">Select...</option>
                        <t t-foreach="state.employees" t-as="e" t-key="e.id">
                            <option t-att-value="e.id" t-att-selected="this.isSel(e.id, state.form.driver_id)"><t t-esc="e.name"/></option>
                        </t>
                    </select>
                </div>
                <div class="sf-form-field sf-form-field-vehicle">
                    <label class="sf-form-label">Vendor</label>
                    <input class="sf-form-input" type="text" placeholder="Vendor" t-att-value="state.form.vendor" t-on-input="(ev) => this.onField('vendor', ev.target.value)"/>
                </div>
            </div>

            <div class="sf-form-field sf-form-field-span2">
                <label class="sf-form-label">Expenses <span style="color:#dc3545;">*</span></label>
                <div class="sf-expense-lines-box">
                    <div class="sf-expense-lines-hdr">
                        <span>Task Name</span>
                        <span>Total (INR)</span>
                    </div>
                    <t t-foreach="state.form.lines" t-as="line" t-key="line.key">
                        <div class="sf-expense-line-row">
                            <span class="sf-expense-line-name"><t t-esc="line.task_name"/></span>
                            <input class="sf-form-input" type="number" placeholder="0" t-att-value="line.total" t-on-input="(ev) => this.onLineField(line.key, 'total', ev.target.value)"/>
                            <span class="sf-expense-line-remove" t-on-click="() => this.onRemoveLine(line.key)">&#10005;</span>
                        </div>
                    </t>
                    <button type="button" class="sf-expense-add-line-btn" t-on-click="onOpenTaskPicker">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                        Add
                    </button>
                    <div class="sf-expense-lines-total">
                        <span>Total</span>
                        <span><t t-esc="linesTotal.toFixed(2)"/></span>
                    </div>
                </div>
            </div>

            <div class="sf-form-field sf-form-field-span2">
                <div class="sf-expense-totals-block">
                    <div class="sf-expense-totals-row">
                        <label class="sf-form-label">Tax</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" type="number" placeholder="" t-att-value="state.form.tax" t-on-input="(ev) => this.onField('tax', ev.target.value)"/>
                            <span class="sf-input-suffix">INR</span>
                        </div>
                    </div>
                    <div class="sf-expense-totals-row">
                        <label class="sf-form-label">Discount</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" type="number" placeholder="" t-att-value="state.form.discount" t-on-input="(ev) => this.onField('discount', ev.target.value)"/>
                            <span class="sf-input-suffix">INR</span>
                        </div>
                    </div>
                    <div class="sf-expense-totals-row sf-expense-grand-total">
                        <span>Grand Total</span>
                        <span><t t-esc="grandTotal.toFixed(2)"/> INR</span>
                    </div>
                </div>
            </div>

            <div class="sf-mileage-top-row">
                <div class="sf-form-field sf-form-field-vehicle">
                    <label class="sf-form-label">Transaction Type</label>
                    <select class="sf-form-select" t-on-change="onTransactionTypeChange">
                        <t t-foreach="state.transactionTypes" t-as="tt" t-key="tt.id">
                            <option t-att-value="tt.id" t-att-selected="this.isSel(tt.id, state.form.transaction_type_id)"><t t-esc="tt.name"/></option>
                        </t>
                    </select>
                </div>
                <div class="sf-form-field sf-form-field-vehicle">
                    <label class="sf-form-label"><t t-esc="cardNumberMeta.label"/></label>
                    <input class="sf-form-input" type="text" t-att-placeholder="cardNumberMeta.placeholder" t-att-value="state.form.card_number" t-att-disabled="cardNumberMeta.disabled" t-on-input="onCardNumberInput"/>
                </div>
            </div>

            <div class="sf-form-field sf-mileage-comments-field">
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
            </t>
        </div>

        <!-- ═══════════════ MOBILE — card-sectioned layout ═══════════════ -->
        <div class="sf-mob-veh-bar sf-mob-only" t-on-click="onToggleVehicleDropdown">
            <span class="sf-mob-veh-icon"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:22px;height:22px;"/></span>
            <span class="sf-mob-veh-name"><t t-esc="selectedVehicle ? selectedVehicle.name : 'Select vehicle'"/></span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
        </div>
        <t t-if="state.showVehicleDropdown">
            <div class="sf-dd-backdrop sf-mob-only" t-att-class="state.closingVehicleDropdown ? 'sf-dd-closing' : ''" t-on-click="closeVehicleDropdown"/>
            <div class="sf-dd-panel sf-mob-only" t-att-class="state.closingVehicleDropdown ? 'sf-dd-closing' : ''" t-on-click.stop="() => {}">
                <div class="sf-dd-handle-wrap"><div class="sf-dd-handle"/></div>
                <div class="sf-dd-title">All vehicles</div>
                <div class="sf-dd-search">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                    <input type="text" t-att-value="state.vehicleSearchText" t-on-input="onVehicleSearchInput" placeholder="name, make, model or lic" autofocus="autofocus"/>
                    <label class="sf-dd-search-label">name, make, model or lic</label>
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

        <div class="sf-mob-svc-card sf-mob-svc-card-first sf-mob-only">
            <div class="sf-mob-section-title">Expense Details</div>
            <div class="sf-form-field">
                <label class="sf-form-label">Date</label>
                <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onToggleExpenseDateCalendar">
                    <span t-att-class="dateValue ? '' : 'sf-cal-placeholder'"><t t-esc="expenseDateCalendarDisplay || 'Date'"/></span>
                    <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                </button>
                <t t-if="state.showExpenseDateCalendar">
                    <div class="sf-cal-panel" t-on-click.stop="() => {}">
                        <div class="sf-cal-header">
                            <span class="sf-cal-title"><t t-esc="expenseDateCalendarLabel"/></span>
                            <button type="button" class="sf-cal-nav" t-on-click="onExpenseDateCalendarNextMonth">&#8250;</button>
                        </div>
                        <div class="sf-cal-dropdown-row">
                            <select class="sf-cal-select" t-on-change="onExpenseDateCalendarMonthSelect">
                                <t t-foreach="expenseDateCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                    <option t-att-value="mo.value" t-att-selected="mo.value === state.expenseDateCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                </t>
                            </select>
                            <select class="sf-cal-select" t-on-change="onExpenseDateCalendarYearSelect">
                                <t t-foreach="expenseDateCalendarYearOptions" t-as="yr" t-key="yr">
                                    <option t-att-value="yr" t-att-selected="yr === state.expenseDateCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                </t>
                            </select>
                        </div>
                        <div class="sf-cal-weekdays">
                            <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                        </div>
                        <div class="sf-cal-grid">
                            <t t-foreach="expenseDateCalendarDays" t-as="c" t-key="c_index">
                                <button type="button"
                                        t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === dateValue ? ' sf-cal-day-selected' : '')"
                                        t-att-disabled="c.muted"
                                        t-on-click="() => this.onSelectExpenseDate(c.iso)">
                                    <t t-esc="c.day"/>
                                </button>
                            </t>
                        </div>
                    </div>
                </t>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Time</label>
                <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onOpenTimeClock">
                    <span><t t-esc="expenseTimeDisplay"/></span>
                    <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                </button>
            </div>

            <div class="sf-form-field">
                <label class="sf-form-label">Odo Required</label>
                <button type="button" t-att-class="'sf-form-select sf-mob-txn-toggle' + (state.showOdoRequiredDropdown ? ' sf-mob-dd-open' : '')" t-on-click.stop="onToggleOdoRequiredDropdown">
                    <t t-esc="state.form.no_mileage ? 'Not Required' : 'Required'"/>
                </button>
                <t t-if="state.showOdoRequiredDropdown">
                    <div class="sf-mob-inline-panel" t-on-click.stop="() => {}">
                        <div class="sf-mob-inline-panel-item" t-att-class="!state.form.no_mileage ? 'sf-mob-inline-panel-item-active' : ''" t-on-click="() => this.onSelectOdoRequired(false)">Required</div>
                        <div class="sf-mob-inline-panel-item" t-att-class="state.form.no_mileage ? 'sf-mob-inline-panel-item-active' : ''" t-on-click="() => this.onSelectOdoRequired(true)">Not Required</div>
                    </div>
                </t>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Odometer</label>
                <div class="sf-input-suffix-wrap">
                    <input class="sf-form-input" t-att-class="(odometerConflictMessage or showHighOdometerWarning) ? 'sf-input-invalid' : ''" type="number" placeholder="Odometer" t-att-disabled="state.form.no_mileage" t-att-value="state.form.odometer" t-on-input="(ev) => this.onField('odometer', ev.target.value)"/>
                    <span class="sf-input-suffix sf-mob-odo-suffix">km</span>
                </div>
            </div>
            <t t-if="!state.form.no_mileage">
                <div class="sf-form-field sf-mob-field-span2" style="border:none;padding:0;margin-top:-4px;">
                    <div class="sf-task-recurring-hint" style="margin-left:0;">
                        <t t-if="state.form.previous_odometer">
                            Last Odo: <t t-esc="state.form.previous_odometer"/> km on <t t-esc="state.form.previous_odometer_date"/>
                        </t>
                        <t t-else="">No previous reading recorded for this vehicle.</t>
                    </div>
                    <t t-if="showHighOdometerWarning">
                        <div class="sf-required-msg">Unusually high odometer reading detected. Kindly validate for accuracy.</div>
                    </t>
                </div>
            </t>
        </div>

        <div class="sf-mob-svc-card sf-mob-only">
            <div class="sf-mob-section-title sf-mob-section-title-highlight">Expense Tasks (<t t-esc="state.form.lines.length"/>)</div>
            <div class="sf-form-field sf-mob-field-span2" style="border:none;padding:0;margin-top:0;">
                <t t-if="state.form.lines.length === 0">
                    <div class="sf-tpl-lib-empty">No expense tasks added yet.</div>
                </t>
                <t t-else="">
                    <div class="sf-mob-exp-summary-list">
                        <t t-foreach="state.form.lines" t-as="line" t-key="line.key">
                            <div class="sf-mob-exp-summary-row sf-mob-exp-summary-row-task">
                                <span><t t-esc="line.task_name"/></span>
                                <span><t t-esc="this.formatLineTotal(line.total)"/> INR</span>
                            </div>
                        </t>
                        <div class="sf-mob-exp-summary-row">
                            <span>Discount</span>
                            <span><t t-esc="this.formatLineTotal(state.form.discount)"/> INR</span>
                        </div>
                        <div class="sf-mob-exp-summary-row">
                            <span>Tax</span>
                            <span><t t-esc="this.formatLineTotal(state.form.tax)"/> INR</span>
                        </div>
                        <div class="sf-mob-exp-summary-row sf-mob-exp-summary-total">
                            <span>Total</span>
                            <span><t t-esc="grandTotal.toFixed(2)"/> INR</span>
                        </div>
                    </div>
                </t>
                <button type="button" class="sf-mob-svc-tasks-btn" t-on-click="onOpenExpenseTasksPage">+ Add/Modify Expense Tasks</button>
            </div>
        </div>

        <div class="sf-mob-svc-card sf-mob-only">
            <div class="sf-mob-section-title">Expense Information</div>
            <div class="sf-form-field sf-mob-field-span2">
                <label class="sf-form-label">Vendor</label>
                <input class="sf-form-input" type="text" placeholder="Vendor" t-att-value="state.form.vendor" t-on-input="(ev) => this.onField('vendor', ev.target.value)"/>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Transaction Type</label>
                <button type="button" t-att-class="'sf-form-select sf-mob-txn-toggle' + (state.showMobTxnTypeDropdown ? ' sf-mob-dd-open' : '')" t-on-click.stop="onToggleMobTxnTypeDropdown">
                    <t t-esc="selectedTxnTypeName"/>
                </button>
                <t t-if="state.showMobTxnTypeDropdown">
                    <div class="sf-mob-inline-panel" t-on-click.stop="() => {}">
                        <t t-foreach="state.transactionTypes" t-as="tt" t-key="tt.id">
                            <div class="sf-mob-inline-panel-item" t-att-class="this.isSel(tt.id, state.form.transaction_type_id) ? 'sf-mob-inline-panel-item-active' : ''" t-on-click="() => this.onSelectMobTxnType(tt.id)"><t t-esc="tt.name"/></div>
                        </t>
                    </div>
                </t>
            </div>
            <t t-if="!cardNumberMeta.hidden">
                <div class="sf-form-field">
                    <label class="sf-form-label"><t t-esc="cardNumberMeta.label"/></label>
                    <input class="sf-form-input" type="text" t-att-placeholder="cardNumberMeta.placeholder" t-att-value="state.form.card_number" t-att-disabled="cardNumberMeta.disabled" t-on-input="onCardNumberInput"/>
                </div>
            </t>
            <div class="sf-form-field sf-mob-field-span2">
                <label class="sf-form-label">Expense By</label>
                <div class="sf-mob-filled-by-row" t-on-click="onToggleExpenseByDropdown">
                    <span class="sf-mob-filled-by-name"><t t-esc="selectedDriverName || 'Unassigned'"/></span>
                    <a class="sf-mob-filled-by-change">Change</a>
                </div>
                <t t-if="state.showExpenseByDropdown">
                    <div class="sf-dd-backdrop sf-mob-only" t-att-class="state.closingExpenseBy ? 'sf-dd-closing' : ''" t-on-click="closeExpenseByDropdown"/>
                    <div class="sf-dd-panel" t-att-class="state.closingExpenseBy ? 'sf-dd-closing' : ''" t-on-click.stop="() => {}">
                        <div class="sf-dd-handle-wrap"><div class="sf-dd-handle"/></div>
                        <div class="sf-dd-title">Select user</div>
                        <div class="sf-dd-search">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                            <input type="text" t-att-value="state.expenseBySearchText" t-on-input="onExpenseBySearchInput" placeholder="Search" autofocus="autofocus"/>
                            <label class="sf-dd-search-label">Search</label>
                            <t t-if="state.expenseBySearchText">
                                <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearExpenseBySearch" aria-label="Clear search">&#10005;</button>
                            </t>
                        </div>
                        <div class="sf-dd-list">
                            <div class="sf-dd-item sf-mob-driver-item" t-att-class="!state.form.driver_id ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectExpenseBy('')">
                                <span class="sf-mob-driver-avatar">
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                                </span>
                                <span class="sf-mob-driver-info">
                                    <span class="sf-mob-driver-name">Unassigned</span>
                                </span>
                            </div>
                            <t t-foreach="filteredEmployees" t-as="e" t-key="e.id">
                                <div class="sf-dd-item sf-mob-driver-item" t-att-class="this.isSel(e.id, state.form.driver_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectExpenseBy(e.id)">
                                    <span class="sf-mob-driver-avatar">
                                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                                    </span>
                                    <span class="sf-mob-driver-info">
                                        <span class="sf-mob-driver-name"><t t-esc="e.name"/></span>
                                        <t t-if="e.work_email">
                                            <span class="sf-mob-driver-email"><t t-esc="e.work_email"/></span>
                                        </t>
                                    </span>
                                </div>
                            </t>
                            <t t-if="filteredEmployees.length === 0">
                                <div class="sf-dd-empty">No matches</div>
                            </t>
                        </div>
                    </div>
                </t>
            </div>
        </div>

        <div class="sf-mob-svc-card sf-mob-only">
            <div class="sf-mob-section-title">Comments &amp; Attachments</div>
            <div class="sf-form-field sf-mob-field-span2">
                <label class="sf-form-label">Comments</label>
                <textarea class="sf-form-textarea" rows="1" t-ref="commentsTextareaMobile" placeholder="Comments" t-on-input="(ev) => this.onField('notes', ev.target.value)"><t t-esc="state.form.notes"/></textarea>
            </div>
            <div class="sf-form-field sf-mob-field-span2" style="border:none;padding:0;margin-top:-4px;">
                <div class="sf-mob-attach-row">
                    <t t-foreach="state.form.attachments" t-as="att" t-key="att.key">
                        <img class="sf-mob-attach-thumb" t-att-src="this.attachmentSrc(att)" t-att-alt="att.name" t-on-click="() => this.onViewAttachment(att)"/>
                    </t>
                    <input type="file" multiple="multiple" class="sf-attach-file-input" t-ref="attachmentInputMobile" t-on-change="onAttachmentFileChange" style="display:none;"/>
                    <button type="button" class="sf-mob-attach-btn" t-on-click="onClickAttachmentZoneMobile">
                        <svg width="40" height="40" viewBox="0 0 48 48" fill="none">
                            <rect x="4" y="14" width="24" height="24" rx="2" fill="#000000"/>
                            <path d="M9 32l5.5-7 3.5 4 4.5-6 6.5 9H9z" fill="#ffffff"/>
                            <circle cx="34" cy="12" r="9" fill="#ffffff"/>
                            <line x1="34" y1="7" x2="34" y2="17" stroke="#000000" stroke-width="3" stroke-linecap="round"/>
                            <line x1="29" y1="12" x2="39" y2="12" stroke="#000000" stroke-width="3" stroke-linecap="round"/>
                        </svg>
                    </button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ TASK PICKER MODAL ═══════════════ -->
    <t t-if="state.showTaskPicker">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseTaskPicker">
            <div class="sf-task-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span></span>
                    <button class="sf-mf-close" t-on-click="onCloseTaskPicker">&#10005;</button>
                </div>
                <div class="sf-task-picker-body">
                    <input class="sf-form-input" placeholder="Select or Create an Expense Task"
                           t-att-value="state.taskPickerSearch" t-on-input="(ev) => state.taskPickerSearch = ev.target.value"/>
                    <a class="sf-task-picker-create-row" t-on-click="onCreateNewTask">Create a new Expense Task</a>
                    <div class="sf-tpl-lib-list sf-task-picker-list">
                        <t t-if="filteredTasks.length === 0">
                            <div class="sf-tpl-lib-empty">No tasks found.</div>
                        </t>
                        <t t-foreach="filteredTasks" t-as="tk" t-key="tk.id">
                            <label class="sf-tpl-lib-item">
                                <input type="checkbox" t-att-checked="state.taskPickerSelected.includes(tk.id)" t-on-change="() => this.onToggleTaskPickerSelect(tk.id)"/>
                                <span><t t-esc="tk.name"/></span>
                            </label>
                        </t>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onConfirmTaskPicker">Ok</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ MOBILE — Expense Tasks full-screen page ═══════════════ -->
    <t t-if="state.showExpenseTasksPage">
        <div class="sf-mob-tasks-page sf-mob-only">
            <div class="sf-hdr">
                <button class="sf-mob-back-btn" t-on-click="onCloseExpenseTasksPage" aria-label="Back">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
                </button>
                <div class="sf-title-wrap">
                    <span class="sf-title">Expense Tasks</span>
                </div>
                <div class="sf-hdr-right">
                    <button class="sf-save-btn" t-on-click="onCloseExpenseTasksPage">Save</button>
                </div>
            </div>
            <div class="sf-mob-tasks-page-body">
                <t t-if="state.form.lines.length === 0">
                    <div class="sf-mob-tasks-page-empty">
                        <div class="sf-mob-tasks-page-empty-text">You can add an expense task by clicking the button below</div>
                    </div>
                </t>
                <t t-else="">
                    <t t-foreach="state.form.lines" t-as="line" t-key="line.key">
                        <div class="sf-mob-exp-task-card">
                            <div class="sf-mob-exp-task-card-hdr">
                                <span class="sf-mob-exp-task-card-name"><t t-esc="line.task_name"/></span>
                                <span class="sf-mob-exp-task-card-del" t-on-click="() => this.onRemoveLine(line.key)">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                                </span>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Total cost</label>
                                <div class="sf-input-suffix-wrap">
                                    <input class="sf-form-input" type="number" placeholder="" t-att-value="line.total" t-on-input="(ev) => this.onLineField(line.key, 'total', ev.target.value)"/>
                                    <span class="sf-input-suffix">INR</span>
                                </div>
                            </div>
                        </div>
                    </t>
                    <div class="sf-mob-exp-task-totals">
                        <div class="sf-form-field sf-mob-exp-task-half-field">
                            <label class="sf-form-label">Discount</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" type="number" placeholder="" t-att-value="state.form.discount" t-on-input="(ev) => this.onField('discount', ev.target.value)"/>
                                <span class="sf-input-suffix">INR</span>
                            </div>
                        </div>
                        <div class="sf-form-field sf-mob-exp-task-half-field">
                            <label class="sf-form-label">Tax</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" type="number" placeholder="" t-att-value="state.form.tax" t-on-input="(ev) => this.onField('tax', ev.target.value)"/>
                                <span class="sf-input-suffix">INR</span>
                            </div>
                        </div>
                        <div class="sf-mob-exp-task-grand-total">
                            <span>Grand Total</span>
                            <span><t t-esc="grandTotal.toFixed(2)"/> INR</span>
                        </div>
                    </div>
                </t>
            </div>
            <button type="button" class="sf-mob-tasks-page-add-btn" t-on-click="onOpenMobTaskPicker">Add Expense Task</button>
        </div>
    </t>

    <!-- ═══════════════ MOBILE — Expense Tasks picker bottom sheet ═══════════════ -->
    <t t-if="state.showMobTaskPicker">
        <div class="sf-dd-backdrop sf-mob-only" t-on-click="onCloseMobTaskPicker"/>
        <div class="sf-dd-panel sf-mob-only sf-mob-tp-sheet" t-att-class="state.taskPickerExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
            <div class="sf-dd-handle-wrap" t-on-pointerdown="onTaskPickerHandlePointerDown"><div class="sf-dd-handle"/></div>
            <div class="sf-mob-tp-hdr">
                <span class="sf-mob-tp-title">Expense Tasks</span>
                <a class="sf-mob-tp-new-task" t-on-click="onCreateNewTask">+ New Task</a>
            </div>
            <div class="sf-mob-tp-search-wrap">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#9f9fa4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                <input class="sf-mob-tp-search" placeholder="Search" t-att-value="state.taskPickerSearch" t-on-input="(ev) => state.taskPickerSearch = ev.target.value"/>
                <span class="sf-mob-tp-search-label">Search</span>
            </div>
            <div class="sf-mob-tp-list">
                <t t-if="filteredTasks.length === 0">
                    <div class="sf-tpl-lib-empty">No tasks found.</div>
                </t>
                <t t-foreach="filteredTasks" t-as="tk" t-key="tk.id">
                    <div class="sf-mob-tp-row" t-on-click="() => this.onAddTaskPickerMobile(tk.id)">
                        <button type="button" class="sf-mob-tp-add-btn" t-on-click.stop="() => this.onAddTaskPickerMobile(tk.id)">+</button>
                        <div class="sf-mob-tp-row-text">
                            <div class="sf-mob-tp-row-name"><t t-esc="tk.name"/></div>
                            <div class="sf-mob-tp-row-sub">Last expense: -</div>
                        </div>
                    </div>
                </t>
            </div>
        </div>
    </t>

    <!-- ═══════════════ CREATE NEW EXPENSE TASK MODAL ═══════════════ -->
    <t t-if="state.showAddTaskModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseAddTaskModal">
            <div class="sf-task-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Expense Task</span>
                    <button class="sf-mf-close" t-on-click="onCloseAddTaskModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Expense task name</label>
                        <input class="sf-form-input" t-att-class="state.taskAttemptedSave and !state.newTask.name ? 'sf-input-invalid' : ''" type="text" placeholder="Expense task name" t-att-value="state.newTask.name" t-on-input="(ev) => this.onNewTaskField('name', ev.target.value)"/>
                        <t t-if="state.taskAttemptedSave and !state.newTask.name">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>

                    <label class="sf-mf-checkbox-row2">
                        <input type="checkbox" t-att-checked="state.newTask.is_recurring" t-on-change="(ev) => this.onNewTaskField('is_recurring', ev.target.checked)"/>
                        Recurring task
                    </label>

                    <label class="sf-mf-checkbox-row2">
                        <input type="checkbox" t-att-checked="state.newTask.apply_to_all" t-on-change="(ev) => this.onNewTaskField('apply_to_all', ev.target.checked)"/>
                        Apply to all vehicles
                    </label>

                    <div class="sf-form-field">
                        <label class="sf-form-label">Comments</label>
                        <textarea class="sf-form-textarea" rows="2" placeholder="Comments" t-on-input="(ev) => this.onNewTaskField('comments', ev.target.value)"><t t-esc="state.newTask.comments"/></textarea>
                    </div>

                    <div class="sf-task-recurring-hint">* You can set reminders for recurring tasks only</div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-cancel-btn" t-on-click="onCloseAddTaskModal">Cancel</button>
                    <button class="sf-save-btn" t-on-click="onSaveNewTask">Save</button>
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
                <button type="button" class="sf-mob-attach-viewer-btn" aria-label="Delete" t-on-click="onDeleteViewingAttachment">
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

    <t t-if="state.saving">
        <div class="sf-saving-overlay sf-mob-only">
            <div class="sf-saving-bar"/>
        </div>
    </t>
    <t t-if="state.showTimeClock">
        <div class="sf-time-clock-overlay sf-mob-only" t-on-click="onCloseTimeClock">
            <div class="sf-time-clock-dialog" t-on-click.stop="() => {}">
                <div class="sf-time-clock-header">
                    <span t-attf-class="sf-time-clock-digit {{state.clockMode === 'hour' ? 'sf-time-clock-digit-active' : ''}}" t-on-click="() => this.onClockSwitchMode('hour')"><t t-esc="this.pad2(state.clockHour12)"/></span>
                    <span class="sf-time-clock-colon">:</span>
                    <span t-attf-class="sf-time-clock-digit {{state.clockMode === 'minute' ? 'sf-time-clock-digit-active' : ''}}" t-on-click="() => this.onClockSwitchMode('minute')"><t t-esc="this.pad2(state.clockMinute)"/></span>
                    <div class="sf-time-clock-ampm">
                        <button type="button" t-attf-class="sf-time-clock-ampm-btn {{state.clockAmPm === 'AM' ? 'sf-time-clock-ampm-active' : ''}}" t-on-click="() => this.onClockSetAmPm('AM')">AM</button>
                        <button type="button" t-attf-class="sf-time-clock-ampm-btn {{state.clockAmPm === 'PM' ? 'sf-time-clock-ampm-active' : ''}}" t-on-click="() => this.onClockSetAmPm('PM')">PM</button>
                    </div>
                </div>
                <div class="sf-time-clock-face">
                    <div class="sf-time-clock-hand" t-attf-style="transform: rotate({{clockHandAngle}}deg);"><div class="sf-time-clock-hand-dot"/></div>
                    <div class="sf-time-clock-center"/>
                    <t t-if="state.clockMode === 'hour'">
                        <t t-foreach="clockHourPositions" t-as="p" t-key="p.value">
                            <div t-attf-class="sf-time-clock-num {{p.value === state.clockHour12 ? 'sf-time-clock-num-active' : ''}}" t-attf-style="left:{{p.x}}px; top:{{p.y}}px;" t-on-click="() => this.onClockSelectHour(p.value)"><t t-esc="p.value"/></div>
                        </t>
                    </t>
                    <t t-else="">
                        <t t-foreach="clockMinutePositions" t-as="p" t-key="p.value">
                            <div t-attf-class="sf-time-clock-num {{p.value === state.clockMinute ? 'sf-time-clock-num-active' : ''}}" t-attf-style="left:{{p.x}}px; top:{{p.y}}px;" t-on-click="() => this.onClockSelectMinute(p.value)"><t t-esc="this.pad2(p.value)"/></div>
                        </t>
                    </t>
                </div>
                <div class="sf-time-clock-footer">
                    <a class="sf-time-clock-link" t-on-click="onCloseTimeClock">Cancel</a>
                    <a class="sf-time-clock-link sf-time-clock-link-ok" t-on-click="onClockOk">OK</a>
                </div>
            </div>
        </div>
    </t>
    <t t-if="state.showDeleteConfirm">
        <div class="sf-mob-delete-overlay" t-on-click="onCloseDeleteConfirm">
            <div class="sf-mob-delete-dialog" t-on-click.stop="() => {}">
                <div class="sf-mob-delete-icon">
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#f5a623" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-mob-delete-title">Are you sure?</div>
                <div class="sf-mob-delete-text">This action cannot be undone. All values and associated fields will be lost and the Reminders associated with this expense will not be affected.</div>
                <div class="sf-mob-delete-actions">
                    <button class="sf-mob-delete-btn-no" t-on-click="onCloseDeleteConfirm">No</button>
                    <button class="sf-mob-delete-btn-yes" t-on-click="onConfirmDeleteExpense">Yes, delete it</button>
                </div>
            </div>
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        this.attachmentInputRef = useRef("attachmentInput");
        this.attachmentInputMobileRef = useRef("attachmentInputMobile");
        this.commentsTextareaMobileRef = useRef("commentsTextareaMobile");
        /* Comments grows with its content instead of sitting at a tall
           fixed height — capped at 2 lines, same recipe as the Service
           form's Comments box. */
        useEffect(
            () => {
                const el = this.commentsTextareaMobileRef.el;
                if (!el) return;
                const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 18;
                const maxHeight = Math.round(lineHeight * 2) + 4;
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
        /* Mobile Expense Tasks picker sheet — drag handle, imperative
           (not state-driven) so dragging stays smooth. Mirrors the same
           pattern in sf_fillup_form.js. */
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
                this.state.showMobTaskPicker = false;
                this.state.taskPickerExpanded = false;
            } else {
                this.state.taskPickerExpanded = h > vh * 0.72;
            }
        };

        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap") && !ev.target.closest(".sf-mob-veh-bar")) {
                this.closeVehicleDropdown();
            }
            if (!ev.target.closest(".sf-cal-wrap")) this.state.showExpenseDateCalendar = false;
            if (!ev.target.closest(".sf-mob-filled-by-row") && !ev.target.closest(".sf-dd-panel")) {
                this.closeExpenseByDropdown();
            }
            if (!ev.target.closest(".sf-mob-txn-toggle") && !ev.target.closest(".sf-mob-inline-panel")) {
                this.state.showOdoRequiredDropdown = false;
                this.state.showMobTxnTypeDropdown = false;
            }
        });

        const params = this.props.action && this.props.action.params || {};
        this.state = useState({
            loading: true,
            saving: false,
            showDeleteConfirm: false,
            showTimeClock: false,
            clockMode: "hour",
            clockHour12: 12,
            clockMinute: 0,
            clockAmPm: "AM",
            resId: params.resId || false,
            vehicles: [],
            employees: [],
            transactionTypes: [],
            expenseTasks: [],
            showVehicleDropdown: false,
            closingVehicleDropdown: false,
            vehicleSearchText: "",
            showExpenseByDropdown: false,
            closingExpenseBy: false,
            expenseBySearchText: "",
            showOdoRequiredDropdown: false,
            showMobTxnTypeDropdown: false,
            attemptedSave: false,
            showExpenseDateCalendar: false,
            expenseDateCalendarMonth: new Date(),
            viewingAttachment: null,
            form: this._blankForm(params.vehicleId),

            showTaskPicker: false,
            showExpenseTasksPage: false,
            showMobTaskPicker: false,
            taskPickerExpanded: false,
            taskPickerSearch: "",
            taskPickerSelected: [],
            showAddTaskModal: false,
            taskAttemptedSave: false,
            newTask: { name: "", comments: "", is_recurring: false, apply_to_all: true },
        });

        onWillStart(async () => { await this._load(); });
    }

    _blankForm(vehicleId) {
        return {
            vehicle_id: vehicleId || "",
            datetime: this._nowLocal(),
            odometer: "",
            no_mileage: false,
            previous_odometer: 0,
            previous_odometer_date: "",
            previous_odometer_datetime: "",
            driver_id: "",
            vendor: "",
            lines: [],
            tax: "",
            discount: "",
            transaction_type_id: "",
            card_number: "",
            notes: "",
            attachments: [],
        };
    }

    _nowLocal() {
        const d = new Date();
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        return d.toISOString().slice(0, 16);
    }
    _toLocalInput(serverDatetime) {
        const d = new Date(serverDatetime.replace(" ", "T") + "Z");
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        return d.toISOString().slice(0, 16);
    }
    _formatDate(dateStr) {
        if (!dateStr) return "";
        const d = new Date(dateStr.replace(" ", "T") + "Z");
        if (isNaN(d)) return "";
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }
    _formatDateTime(dtStr) {
        if (!dtStr) return "";
        const d = new Date(dtStr.replace(" ", "T") + "Z");
        if (isNaN(d)) return "";
        const datePart = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
        const timePart = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
        return datePart + ", " + timePart;
    }

    async _load() {
        const [vehicles, employees, transactionTypes] = await Promise.all([
            this.orm.searchRead(
                "simply.fleet.vehicle",
                [],
                ["id", "name", "vehicle_type_id", "state"],
                { limit: 0, context: { active_test: false } }
            ),
            this.orm.searchRead("hr.employee", [], ["id", "name", "work_email"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.transaction.type", [], ["id", "name"], { limit: 0 }),
        ]);
        this.state.vehicles = vehicles.map(v => ({
            ...v,
            type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
        }));
        this.state.employees = employees;
        this.state.transactionTypes = transactionTypes;

        if (this.state.resId) {
            const [rec] = await this.orm.read("simply.fleet.expense.log", [this.state.resId], [
                "vehicle_id", "datetime", "odometer", "no_mileage", "driver_id", "vendor",
                "tax", "discount", "transaction_type_id", "card_number", "notes", "attachment_ids", "line_ids",
            ]);
            Object.assign(this.state.form, {
                vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : "",
                datetime: rec.datetime ? this._toLocalInput(rec.datetime) : this.state.form.datetime,
                odometer: rec.odometer || "",
                no_mileage: rec.no_mileage || false,
                driver_id: Array.isArray(rec.driver_id) ? rec.driver_id[0] : "",
                vendor: rec.vendor || "",
                tax: rec.tax || "",
                discount: rec.discount || "",
                transaction_type_id: Array.isArray(rec.transaction_type_id) ? rec.transaction_type_id[0] : "",
                card_number: rec.card_number || "",
                notes: rec.notes || "",
            });
            if (rec.line_ids && rec.line_ids.length) {
                const lines = await this.orm.read("simply.fleet.expense.log.line", rec.line_ids, ["task_name", "total"]);
                this.state.form.lines = lines.map(l => ({
                    key: "l" + (_lineSeq++),
                    id: l.id,
                    task_name: l.task_name || "",
                    total: l.total || "",
                }));
            }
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
            const creditCard = transactionTypes.find(tt => (tt.name || "").toLowerCase() === "credit card");
            if (creditCard) this.state.form.transaction_type_id = creditCard.id;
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

    /* Bottom sheets slide up on open (CSS animation, fires automatically
       on mount) and slide down on close — closing adds .sf-dd-closing for
       the reverse animation, then waits for it to finish before actually
       unmounting the sheet (t-if), instead of yanking it off-screen. */
    closeVehicleDropdown() {
        if (!this.state.showVehicleDropdown || this.state.closingVehicleDropdown) return;
        this.state.closingVehicleDropdown = true;
        setTimeout(() => {
            this.state.showVehicleDropdown = false;
            this.state.closingVehicleDropdown = false;
        }, 200);
    }
    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showVehicleDropdown) { this.closeVehicleDropdown(); return; }
        this.state.showVehicleDropdown = true;
        this.state.vehicleSearchText = "";
    }
    onVehicleSearchInput(ev) { this.state.vehicleSearchText = ev.target.value; }
    onClearVehicleSearch() { this.state.vehicleSearchText = ""; }
    async onSelectVehicleFromDropdown(id) {
        this.state.form.vehicle_id = id;
        this.closeVehicleDropdown();
        await this._recomputePreviousOdometer();
    }

    /* ── Mobile: "Expense By" change-row + bottom sheet (same recipe as
       the Fill-up form's "Filled By" picker). ────────────────────── */
    get selectedDriverName() {
        const e = this.state.employees.find(e => this.isSel(e.id, this.state.form.driver_id));
        return e ? e.name : "";
    }
    get filteredEmployees() {
        const kw = (this.state.expenseBySearchText || "").toLowerCase().trim();
        if (!kw) return this.state.employees;
        return this.state.employees.filter(e => (e.name || "").toLowerCase().includes(kw));
    }
    closeExpenseByDropdown() {
        if (!this.state.showExpenseByDropdown || this.state.closingExpenseBy) return;
        this.state.closingExpenseBy = true;
        setTimeout(() => {
            this.state.showExpenseByDropdown = false;
            this.state.closingExpenseBy = false;
        }, 200);
    }
    onToggleExpenseByDropdown(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showExpenseByDropdown) { this.closeExpenseByDropdown(); return; }
        this.state.showExpenseByDropdown = true;
        this.state.expenseBySearchText = "";
    }
    onExpenseBySearchInput(ev) { this.state.expenseBySearchText = ev.target.value; }
    onClearExpenseBySearch() { this.state.expenseBySearchText = ""; }
    onSelectExpenseBy(id) {
        this.state.form.driver_id = id;
        this.closeExpenseByDropdown();
    }

    /* ── Mobile: "Odo Required" inline dropdown — styled stand-in for
       the desktop "I don't want to enter the mileage" checkbox, same
       compact-inline-panel recipe as "Transaction Type" below. ───────── */
    onToggleOdoRequiredDropdown() {
        this.state.showMobTxnTypeDropdown = false;
        this.state.showOdoRequiredDropdown = !this.state.showOdoRequiredDropdown;
    }
    onSelectOdoRequired(notRequired) {
        this.state.form.no_mileage = notRequired;
        this.state.showOdoRequiredDropdown = false;
    }

    /* ── Mobile: "Transaction Type" compact inline dropdown (same recipe
       as the Add Fill-up form), instead of a native <select>. ───────── */
    get selectedTxnTypeName() {
        const tt = this.state.transactionTypes.find(t => this.isSel(t.id, this.state.form.transaction_type_id));
        return tt ? tt.name : "Select...";
    }
    onToggleMobTxnTypeDropdown() {
        this.state.showOdoRequiredDropdown = false;
        this.state.showMobTxnTypeDropdown = !this.state.showMobTxnTypeDropdown;
    }
    onSelectMobTxnType(id) {
        this.onTransactionTypeChange({ target: { value: id } });
        this.state.showMobTxnTypeDropdown = false;
    }
    onClickAttachmentZoneMobile() {
        if (this.attachmentInputMobileRef.el) this.attachmentInputMobileRef.el.click();
    }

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

    pad2(n) { return String(n).padStart(2, "0"); }

    /* Custom analog clock time picker (mobile only) — replaces the native
       <input type="time"> so every device shows the same look, matching
       the reference app's dial instead of whatever the OS happens to
       render. Values snap to 5-minute marks on the dial, same recipe as
       the Service form's clock picker. */
    get expenseTimeDisplay() {
        const [hh, mm] = (this.timeValue || "00:00").split(":").map(Number);
        const ap = hh >= 12 ? "PM" : "AM";
        const h12 = hh % 12 === 0 ? 12 : hh % 12;
        return `${String(h12).padStart(2, "0")}:${String(mm).padStart(2, "0")} ${ap}`;
    }
    _clockPositions(values) {
        const cx = 110, cy = 110, r = 88;
        return values.map((v, i) => {
            const angle = (i * 30) * Math.PI / 180;
            return {
                value: v,
                x: Math.round(cx + r * Math.sin(angle)) - 18,
                y: Math.round(cy - r * Math.cos(angle)) - 18,
            };
        });
    }
    get clockHourPositions() {
        return this._clockPositions([12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    }
    get clockMinutePositions() {
        return this._clockPositions([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
    }
    get clockHandAngle() {
        if (this.state.clockMode === "hour") {
            return (this.state.clockHour12 % 12) * 30;
        }
        return (this.state.clockMinute / 5) * 30;
    }
    onOpenTimeClock() {
        const [hh, mm] = (this.timeValue || "00:00").split(":").map(Number);
        this.state.clockAmPm = hh >= 12 ? "PM" : "AM";
        this.state.clockHour12 = hh % 12 === 0 ? 12 : hh % 12;
        this.state.clockMinute = Math.round((mm || 0) / 5) * 5 % 60;
        this.state.clockMode = "hour";
        this.state.showTimeClock = true;
    }
    onCloseTimeClock() {
        this.state.showTimeClock = false;
    }
    onClockSwitchMode(mode) {
        this.state.clockMode = mode;
    }
    onClockSelectHour(h) {
        this.state.clockHour12 = h;
        this.state.clockMode = "minute";
    }
    onClockSelectMinute(m) {
        this.state.clockMinute = m;
    }
    onClockSetAmPm(ap) {
        this.state.clockAmPm = ap;
    }
    async onClockOk() {
        let h = this.state.clockHour12 % 12;
        if (this.state.clockAmPm === "PM") h += 12;
        const newTime = `${String(h).padStart(2, "0")}:${String(this.state.clockMinute).padStart(2, "0")}`;
        this.state.form.datetime = (this.dateValue || this._nowLocal().slice(0, 10)) + "T" + newTime;
        this.state.showTimeClock = false;
        await this._recomputePreviousOdometer();
    }

    /* Custom calendar dropdown for Date (native <input type="date"> replaced
       with the reference dropdown pattern used across the module). */
    get expenseDateCalendarDisplay() {
        if (!this.dateValue) return "";
        const d = new Date(this.dateValue + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${dd}-${mm}-${d.getFullYear()}`;
    }
    get expenseDateCalendarLabel() {
        return this.state.expenseDateCalendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    get expenseDateCalendarMonthOptions() {
        return SF_CAL_MONTH_NAMES.map((name, i) => ({ value: i, label: name }));
    }
    get expenseDateCalendarYearOptions() {
        return sfCalYearOptions(this.state.expenseDateCalendarMonth.getFullYear());
    }
    onExpenseDateCalendarMonthSelect(ev) {
        const m = this.state.expenseDateCalendarMonth;
        this.state.expenseDateCalendarMonth = new Date(m.getFullYear(), parseInt(ev.target.value), 1);
    }
    onExpenseDateCalendarYearSelect(ev) {
        const m = this.state.expenseDateCalendarMonth;
        this.state.expenseDateCalendarMonth = new Date(parseInt(ev.target.value), m.getMonth(), 1);
    }
    get expenseDateCalendarDays() {
        const view = this.state.expenseDateCalendarMonth;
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
    onToggleExpenseDateCalendar(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showExpenseDateCalendar) { this.state.showExpenseDateCalendar = false; return; }
        const base = this.dateValue ? new Date(this.dateValue + "T00:00:00") : new Date();
        this.state.expenseDateCalendarMonth = new Date(base.getFullYear(), base.getMonth(), 1);
        this.state.showExpenseDateCalendar = true;
    }
    onExpenseDateCalendarNextMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.expenseDateCalendarMonth;
        this.state.expenseDateCalendarMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    async onSelectExpenseDate(iso) {
        if (!iso) return;
        this.state.form.datetime = iso + "T" + (this.timeValue || "00:00");
        await this._recomputePreviousOdometer();
        this.state.showExpenseDateCalendar = false;
    }

    /* Mirrors the fill-up form's "Last Odo" hint — most recent fuel log
       reading for this vehicle, as a reference point for the expense's
       own odometer entry. */
    async _recomputePreviousOdometer() {
        const f = this.state.form;
        if (!f.vehicle_id || !f.datetime) {
            f.previous_odometer = 0;
            f.previous_odometer_date = "";
            f.previous_odometer_datetime = "";
            return;
        }
        const serverDatetime = f.datetime.replace("T", " ") + ":00";
        const prevLogs = await this.orm.searchRead(
            "simply.fleet.fuel.log",
            [["vehicle_id", "=", parseInt(f.vehicle_id)], ["datetime", "<", serverDatetime], ["odometer", ">", 0]],
            ["odometer", "datetime"],
            { order: "datetime desc, id desc", limit: 1 }
        );
        f.previous_odometer = prevLogs.length ? prevLogs[0].odometer : 0;
        f.previous_odometer_date = prevLogs.length ? this._formatDate(prevLogs[0].datetime) : "";
        f.previous_odometer_datetime = prevLogs.length ? this._formatDateTime(prevLogs[0].datetime) : "";
    }

    /* Non-blocking heads-up when Odometer is entered above the last known
       reading at all — asks the user to double-check before saving. */
    get showHighOdometerWarning() {
        if (!this.state.form.previous_odometer) return false;
        if (this.state.form.odometer === "") return false;
        const odo = parseFloat(this.state.form.odometer) || 0;
        return odo > this.state.form.previous_odometer;
    }
    /* Odometer must not go behind the vehicle's last known reading —
       mirrors the same "can't enter a lower value" check on the Daily
       Mileage / Fill-up forms. Blocks Save. */
    get odometerConflictMessage() {
        if (!this.state.form.previous_odometer) return "";
        if (this.state.form.odometer === "") return "";
        const odo = parseFloat(this.state.form.odometer) || 0;
        if (odo >= this.state.form.previous_odometer) return "";
        const val = this.state.form.previous_odometer.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return "You cannot enter " + Math.round(odo) + ". A record with " +
            val + " exists on " + this.state.form.previous_odometer_datetime + " in Expense Log.";
    }

    onTransactionTypeChange(ev) {
        this.state.form.transaction_type_id = ev.target.value;
        const tt = this.state.transactionTypes.find(t => this.isSel(t.id, ev.target.value));
        const name = (tt && tt.name || "").trim().toLowerCase();
        if (name === "cash") this.state.form.card_number = "";
    }
    onCardNumberInput(ev) {
        let value = ev.target.value;
        if (this.cardNumberMeta.placeholder === "Last 4 digits") {
            value = value.replace(/\D/g, "").slice(0, 4);
            ev.target.value = value;
        }
        this.state.form.card_number = value;
    }
    get cardNumberMeta() {
        const tt = this.state.transactionTypes.find(t => this.isSel(t.id, this.state.form.transaction_type_id));
        const name = (tt && tt.name || "").trim().toLowerCase();
        if (name === "cash") return { label: "Card Number", placeholder: "Last 4 digits", disabled: true, hidden: true };
        if (name === "check") return { label: "Check Number", placeholder: "Check Number", disabled: false };
        if (name === "fuel card") return { label: "Card Number", placeholder: "Fuel card number", disabled: false };
        if (name === "debit card") return { label: "Card Number", placeholder: "Last 4 digits", disabled: false };
        if (name === "credit card") return { label: "Card Number", placeholder: "Last 4 digits", disabled: false };
        return { label: "Card Number", placeholder: "Card Number", disabled: false };
    }

    /* ── Expense line items / task picker ────────────────────────── */
    async _ensureExpenseTasksLoaded() {
        if (!this.state.expenseTasks.length) {
            this.state.expenseTasks = await this.orm.searchRead(
                "simply.fleet.service.task", [], ["id", "name"], { limit: 0 }
            );
        }
    }
    async onOpenTaskPicker() {
        await this._ensureExpenseTasksLoaded();
        this.state.taskPickerSearch = "";
        this.state.taskPickerSelected = [];
        this.state.showTaskPicker = true;
    }
    onCloseTaskPicker() { this.state.showTaskPicker = false; }
    onToggleTaskPickerSelect(taskId) {
        const ids = this.state.taskPickerSelected;
        const idx = ids.indexOf(taskId);
        if (idx === -1) ids.push(taskId); else ids.splice(idx, 1);
    }
    onCreateNewTask() {
        this.state.taskAttemptedSave = false;
        this.state.newTask = {
            name: this.state.taskPickerSearch || "",
            comments: "",
            is_recurring: true,
            apply_to_all: true,
        };
        this.state.showAddTaskModal = true;
    }
    onCloseAddTaskModal() { this.state.showAddTaskModal = false; }
    onNewTaskField(key, value) { this.state.newTask[key] = value; }
    async onSaveNewTask() {
        this.state.taskAttemptedSave = true;
        const name = (this.state.newTask.name || "").trim();
        if (!name) return;
        const vals = {
            name,
            comments: this.state.newTask.comments || false,
            is_recurring: this.state.newTask.is_recurring,
            apply_to_all: this.state.newTask.apply_to_all,
        };
        const created = await this.orm.create("simply.fleet.service.task", [vals]);
        this.state.expenseTasks.push({ id: created[0], name });
        this.state.taskPickerSelected.push(created[0]);
        const existingNames = this.state.form.lines.map(l => l.task_name);
        if (!existingNames.includes(name)) {
            this.state.form.lines.push({ key: "l" + (_lineSeq++), id: false, task_name: name, total: "" });
        }
        this.state.taskPickerSearch = "";
        this.state.showAddTaskModal = false;
        this.state.showMobTaskPicker = false;
        this.state.taskPickerExpanded = false;
    }
    onConfirmTaskPicker() {
        const existingNames = this.state.form.lines.map(l => l.task_name);
        this.state.taskPickerSelected.forEach(taskId => {
            const task = this.state.expenseTasks.find(t => t.id === taskId);
            if (task && !existingNames.includes(task.name)) {
                this.state.form.lines.push({ key: "l" + (_lineSeq++), id: false, task_name: task.name, total: "" });
            }
        });
        this.state.showTaskPicker = false;
    }

    /* ── Mobile: "Expense Tasks" full-screen page + its picker bottom
       sheet (same recipe as the Service form's mobile Task Picker),
       opened together so the sheet is already up when the page appears. */
    async onOpenExpenseTasksPage() {
        await this._ensureExpenseTasksLoaded();
        this.state.taskPickerSearch = "";
        this.state.showExpenseTasksPage = true;
        this.state.showMobTaskPicker = true;
    }
    onCloseExpenseTasksPage() {
        this.state.showExpenseTasksPage = false;
        this.state.showMobTaskPicker = false;
    }
    onOpenMobTaskPicker() {
        this.state.taskPickerSearch = "";
        this.state.showMobTaskPicker = true;
    }
    onCloseMobTaskPicker() {
        this.state.showMobTaskPicker = false;
        this.state.taskPickerExpanded = false;
    }
    onTaskPickerHandlePointerDown(ev) {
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
    onAddTaskPickerMobile(taskId) {
        const task = this.state.expenseTasks.find(t => t.id === taskId);
        if (!task) return;
        const existingNames = this.state.form.lines.map(l => l.task_name);
        if (existingNames.includes(task.name)) return;
        this.state.form.lines.push({ key: "l" + (_lineSeq++), id: false, task_name: task.name, total: "" });
    }
    get filteredTasks() {
        const existingNames = this.state.form.lines.map(l => l.task_name);
        const available = this.state.expenseTasks.filter(t => !existingNames.includes(t.name));
        const kw = (this.state.taskPickerSearch || "").toLowerCase().trim();
        if (!kw) return available;
        return available.filter(t => (t.name || "").toLowerCase().includes(kw));
    }
    onLineField(key, field, value) {
        const line = this.state.form.lines.find(l => l.key === key);
        if (line) line[field] = value;
    }
    formatLineTotal(total) {
        return (parseFloat(total) || 0).toFixed(2);
    }
    onRemoveLine(key) {
        const idx = this.state.form.lines.findIndex(l => l.key === key);
        if (idx !== -1) this.state.form.lines.splice(idx, 1);
    }
    get linesTotal() {
        return this.state.form.lines.reduce((sum, l) => sum + (parseFloat(l.total) || 0), 0);
    }
    get grandTotal() {
        const tax = parseFloat(this.state.form.tax) || 0;
        const discount = parseFloat(this.state.form.discount) || 0;
        return this.linesTotal + tax - discount;
    }

    /* ── Attachments ──────────────────────────────────────────── */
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
    attachmentSrc(att) {
        return att.isNew ? att.data : `/web/image/${att.id}`;
    }
    onViewAttachment(att) {
        this.state.viewingAttachment = att;
    }
    onCloseAttachmentViewer() {
        this.state.viewingAttachment = null;
    }
    onDeleteViewingAttachment() {
        if (!this.state.viewingAttachment) return;
        this.onRemoveAttachment(this.state.viewingAttachment.key);
        this.state.viewingAttachment = null;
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
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_expense_shell" });
    }

    onOpenDeleteConfirm() {
        this.state.showDeleteConfirm = true;
    }
    onCloseDeleteConfirm() {
        this.state.showDeleteConfirm = false;
    }
    async onConfirmDeleteExpense() {
        this.state.showDeleteConfirm = false;
        await this.orm.unlink("simply.fleet.expense.log", [this.state.resId]);
        const closeNotif = this.notification.add("Expense Deleted", { type: "success" });
        setTimeout(closeNotif, 3000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_expense_shell" });
    }

    async onSave() {
        if (this.state.saving) return;
        this.state.attemptedSave = true;
        const f = this.state.form;
        /* Same recipe as the Mileage/Fill-up forms' onSave: a dark bottom
           banner (danger toast) per missing/invalid field, replacing the
           previous one so repeated Save clicks don't stack them up. */
        if (this._closeValidationNotif) { this._closeValidationNotif(); this._closeValidationNotif = null; }
        if (!f.vehicle_id) {
            this._closeValidationNotif = this.notification.add("Please select a vehicle", { type: "danger" });
            return;
        }
        if (!f.no_mileage && !f.odometer) {
            this._closeValidationNotif = this.notification.add("Odometer cannot be empty", { type: "danger" });
            return;
        }
        if (this.odometerConflictMessage) {
            this._closeValidationNotif = this.notification.add(this.odometerConflictMessage, { type: "danger" });
            return;
        }
        if (f.lines.length === 0) {
            this._closeValidationNotif = this.notification.add("At least one expense task needs to be selected", { type: "danger" });
            return;
        }

        this.state.saving = true;
        /* Local saves usually resolve almost instantly, which meant the
           overlay set/unset within the same paint frame and never actually
           became visible — give the browser one tick to render it before
           firing the real save request (same trick Mileage/Fill-up's
           onSave uses). */
        await new Promise(resolve => setTimeout(resolve, 400));
        try {
            const vals = {
                vehicle_id: parseInt(f.vehicle_id),
                datetime: f.datetime ? f.datetime.replace("T", " ") + ":00" : false,
                odometer: parseFloat(f.odometer) || 0,
                no_mileage: f.no_mileage,
                driver_id: f.driver_id ? parseInt(f.driver_id) : false,
                vendor: f.vendor || false,
                tax: parseFloat(f.tax) || 0,
                discount: parseFloat(f.discount) || 0,
                transaction_type_id: f.transaction_type_id ? parseInt(f.transaction_type_id) : false,
                card_number: f.card_number || false,
                notes: f.notes || false,
            };

            let resId = this.state.resId;
            const isNew = !resId;
            if (resId) {
                await this.orm.write("simply.fleet.expense.log", [resId], vals);
                const existingLineIds = f.lines.filter(l => l.id).map(l => l.id);
                const currentLines = await this.orm.searchRead(
                    "simply.fleet.expense.log.line", [["expense_id", "=", resId]], ["id"], { limit: 0 }
                );
                const toRemove = currentLines.map(l => l.id).filter(id => !existingLineIds.includes(id));
                if (toRemove.length) await this.orm.unlink("simply.fleet.expense.log.line", toRemove);
            } else {
                const created = await this.orm.create("simply.fleet.expense.log", [vals]);
                resId = created[0];
            }

            for (const line of f.lines) {
                if (!line.task_name && !line.total) continue;
                const lineVals = { expense_id: resId, task_name: line.task_name || "", total: parseFloat(line.total) || 0 };
                if (line.id) {
                    await this.orm.write("simply.fleet.expense.log.line", [line.id], lineVals);
                } else {
                    await this.orm.create("simply.fleet.expense.log.line", [lineVals]);
                }
            }

            const newFiles = f.attachments.filter(a => a.isNew);
            const existingIds = f.attachments.filter(a => !a.isNew).map(a => a.id);
            if (newFiles.length || this.state.resId) {
                const newIds = [];
                for (const att of newFiles) {
                    const createdAtt = await this.orm.create("ir.attachment", [{
                        name: att.name,
                        datas: att.data.split(",")[1],
                        res_model: "simply.fleet.expense.log",
                        res_id: resId,
                    }]);
                    newIds.push(createdAtt[0]);
                }
                await this.orm.write("simply.fleet.expense.log", [resId], {
                    attachment_ids: [[6, 0, existingIds.concat(newIds)]],
                });
            }

            const closeNotif = this.notification.add(
                isNew ? "Expense added successfully" : "Expense updated successfully",
                { type: "success", sticky: false }
            );
            setTimeout(() => {
                try {
                    if (typeof closeNotif === "function") closeNotif();
                    else if (closeNotif && typeof closeNotif.close === "function") closeNotif.close();
                } catch (e) { /* no-op */ }
            }, 2000);
            await this.action.doAction({ type: "ir.actions.client", tag: "sf_expense_shell" });
        } finally {
            this.state.saving = false;
        }
    }
}

registry.category("actions").add("sf_expense_form", SfExpenseFormView);
