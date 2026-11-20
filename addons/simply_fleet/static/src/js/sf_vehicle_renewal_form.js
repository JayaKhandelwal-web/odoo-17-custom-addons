/** @odoo-module **/

import { Component, useState, onWillStart, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const SF_CAL_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function sfCalYearOptions(centerYear) {
    const years = [];
    for (let y = centerYear - 5; y <= centerYear + 10; y++) years.push(y);
    return years;
}

const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};

/* Standalone Add/Edit Vehicle Renewal page — same reference look as
   sf_maintenance_reminder_form.js, but backed by simply.fleet.vehicle.renewal
   and linked to an Expense Task (simply.fleet.expense.task) instead of a
   Service Task. Renewals have no work-order concept, so the "Automatically
   create work order(s)" block and its Technician/Priority/Instructions
   fields, and the parts/labor machinery of the Service Task creation modal,
   are dropped — the "Create a new Expense Task" modal is just name/comments. */
class SfVehicleRenewalFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_vehicle_renewal_form_root">
    <div class="sf-hdr">
        <button class="sf-mob-back-btn sf-mob-only" t-on-click="onCancel" aria-label="Back">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Vehicle Renewal' : 'Add Vehicle Renewal'"/></span>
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
        <!-- Mobile-only vehicle bar — reuses the same dropdown state/panel
             as the desktop field below (see .sf-dd-wrap there); it's a
             sibling trigger, not a duplicate panel. -->
        <div class="sf-mob-veh-bar sf-mob-only" t-on-click="onToggleVehicleDropdown">
            <span class="sf-mob-veh-icon"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:22px;height:22px;"/></span>
            <span class="sf-mob-veh-name"><t t-esc="selectedVehicle ? selectedVehicle.name : 'Select vehicle'"/></span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
        </div>

        <div class="sf-mr-form-layout">
        <div class="sf-card sf-form-card sf-mr-form-main">
            <div class="sf-mr-type-toggle-row">
                <div class="sf-mr-type-toggle">
                    <div class="sf-mr-type-slider sf-mob-only" t-att-class="!state.form.is_recurring ? 'sf-mr-type-slider-right' : ''"></div>
                    <button type="button" t-att-class="'sf-mr-type-btn' + (state.form.is_recurring ? ' sf-mr-type-btn-active' : '')" t-on-click="() => this.setType(true)">Recurring</button>
                    <button type="button" t-att-class="'sf-mr-type-btn' + (!state.form.is_recurring ? ' sf-mr-type-btn-active' : '')" t-on-click="() => this.setType(false)">One Time</button>
                </div>
            </div>

            <!-- Mobile-only "Add Expense Task" bar — triggers the same
                 task dropdown/create-task flow as the desktop button
                 below (see .sf-tpl-select-wrap), just styled as a full
                 width call-to-action instead of a plain select field. -->
            <t t-if="!selectedTask">
                <div class="sf-mr-mob-add-task-btn sf-mob-only" t-att-class="!state.form.vehicle_id ? 'sf-mr-mob-add-task-btn-disabled' : ''" t-on-click="onToggleTaskDropdown">
                    <span>Add Expense Task</span>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                </div>
            </t>
            <t t-else="">
                <div class="sf-mr-mob-task-display sf-mob-only">
                    <div class="sf-mr-mob-task-name-row">
                        <span class="sf-mr-mob-task-name"><t t-esc="selectedTask ? selectedTask.name : ''"/></span>
                        <button type="button" class="sf-mr-mob-change-task-btn" t-on-click="onToggleTaskDropdown">Change</button>
                    </div>
                    <span class="sf-mr-mob-last-service-label">Last Renewal: <t t-esc="state.lastExpenseFound and state.form.last_expense_date ? state.form.last_expense_date : '-'"/></span>
                </div>
            </t>

            <!-- Mobile-only Expense Tasks bottom sheet — separate element
                 (not nested in .sf-tpl-select-wrap) so it isn't affected
                 by that wrap's desktop-only hiding; reuses the same
                 showTaskDropdown state and drag-to-expand handle as the
                 vehicle picker. -->
            <t t-if="state.showTaskDropdown">
                <div class="sf-dd-backdrop sf-mob-only" t-on-click="onToggleTaskDropdown"/>
                <div class="sf-dd-panel sf-mr-mob-task-sheet sf-mob-only" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                    <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                    <div class="sf-mr-mob-task-sheet-hdr">
                        <span class="sf-mr-mob-task-sheet-title">Expense Tasks</span>
                        <a class="sf-mr-mob-task-sheet-new" t-on-click="onOpenCreateTask">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                            New Task
                        </a>
                    </div>
                    <div class="sf-dd-search">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                        <input type="text" t-att-value="state.taskPickerSearchText" t-on-input="onTaskPickerSearchInput" placeholder="Search"/>
                        <t t-if="state.taskPickerSearchText">
                            <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearTaskPickerSearch" aria-label="Clear search">&#10005;</button>
                        </t>
                    </div>
                    <div class="sf-dd-list">
                        <t t-if="filteredTaskPickerTasks.length === 0">
                            <div class="sf-tpl-dropdown-empty">No options</div>
                        </t>
                        <t t-foreach="filteredTaskPickerTasks" t-as="tk" t-key="tk.id">
                            <div class="sf-dd-item sf-mr-mob-task-item" t-on-click="() => this.onSelectTask(tk)">
                                <div class="sf-mr-mob-task-item-name"><t t-esc="tk.name"/></div>
                                <div class="sf-mr-mob-task-item-sub">Last Renewal: -</div>
                            </div>
                        </t>
                    </div>
                </div>
            </t>

            <div class="sf-form-grid">
                <div class="sf-form-col">
                    <div class="sf-form-field sf-form-field-vehicle">
                        <label class="sf-form-label">Asset</label>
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
                                        <label class="sf-dd-search-label sf-mob-only">Search</label>
                                        <t t-if="state.vehicleSearchText">
                                            <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearVehicleSearch" aria-label="Clear search">&#10005;</button>
                                        </t>
                                    </div>
                                    <div class="sf-dd-list">
                                        <t t-foreach="filteredVehicles" t-as="v" t-key="v.id">
                                            <div class="sf-dd-item sf-dd-veh-item" t-att-class="isSel(v.id, state.form.vehicle_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicle(v.id)">
                                                <span class="sf-dd-veh-icon sf-mob-only"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:20px;height:20px;"/></span>
                                                <div class="sf-dd-veh-info">
                                                    <div class="sf-dd-veh-name"><t t-esc="v.name"/></div>
                                                    <div class="sf-dd-veh-type"><t t-esc="v.type_name"/></div>
                                                </div>
                                                <span t-att-class="'sf-dd-status ' + this.vehicleStatusMeta(v).cls"><t t-esc="this.vehicleStatusMeta(v).label"/></span>
                                            </div>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>
                </div>
                <div class="sf-form-col">
                    <div class="sf-form-field sf-mr-mob-task-field">
                        <label class="sf-form-label">Expense Task</label>
                        <div class="sf-tpl-select-wrap">
                            <t t-if="state.showTaskDropdown">
                                <input type="text" class="sf-form-select sf-tpl-select-btn sf-tpl-search-input" placeholder="Select or Create an Expense Task" autofocus="autofocus" t-att-value="state.taskPickerSearchText" t-on-input="onTaskPickerSearchInput" t-on-click.stop="() => {}"/>
                            </t>
                            <t t-else="">
                                <button type="button" class="sf-form-select sf-tpl-select-btn" t-att-disabled="!state.form.vehicle_id" t-on-click="onToggleTaskDropdown">
                                    <span><t t-esc="selectedTask ? selectedTask.name : 'Select or Create an Expense Task'"/></span>
                                </button>
                            </t>
                            <t t-if="state.showTaskDropdown">
                                <div class="sf-tpl-dropdown sf-desktop-only">
                                    <div class="sf-tpl-dropdown-item sf-tpl-create-item" t-on-click="onOpenCreateTask">Create a new Expense Task</div>
                                    <t t-if="filteredTaskPickerTasks.length === 0">
                                        <div class="sf-tpl-dropdown-empty">No options</div>
                                    </t>
                                    <t t-foreach="filteredTaskPickerTasks" t-as="tk" t-key="tk.id">
                                        <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectTask(tk)">
                                            <span><t t-esc="tk.name"/></span>
                                        </div>
                                    </t>
                                </div>
                            </t>
                        </div>
                    </div>
                </div>
            </div>

            <t t-if="state.attemptedSave and (!state.form.vehicle_id or !state.form.task_id)">
                <div class="sf-required-msg">Asset and Expense Task are required</div>
            </t>

            <t t-if="state.form.vehicle_id and state.form.task_id">
                <t t-if="state.form.is_recurring">
                    <div class="sf-mr-current-odo sf-desktop-only">
                        <div class="sf-form-label">Current Odometer Reading</div>
                        <div class="sf-mr-current-odo-value"><t t-esc="Math.round(state.currentOdometer)"/> Km</div>
                    </div>

                    <div class="sf-mr-schedule-hint sf-desktop-only">
                        <t t-if="state.lastExpenseFound">
                            Last expense found on <t t-esc="state.form.last_expense_date"/> at <t t-esc="Math.round(state.form.last_expense_odometer)"/> Km. The renewal schedule below will be generated from that record.
                        </t>
                        <t t-else="">
                            We found no renewal record for this expense task. As a result, the renewal schedule has been generated assuming that no previous renewal has been performed for this task. If you would like to adjust the mileage or date in the schedule, you can do so in the Schedule Preview.
                        </t>
                    </div>

                    <div class="sf-mr-section-title sf-desktop-only">Renewal Interval</div>
                    <div class="sf-form-label sf-desktop-only">Renew every</div>
                    <div class="sf-mr-interval-row sf-mr-interval-row-onetime sf-desktop-only">
                        <div class="sf-mr-field-col">
                            <div class="sf-mr-interval-field">
                                <input class="sf-form-input" type="number" placeholder="Odometer" t-att-value="state.form.recurring_interval_odometer" t-on-input="(ev) => state.form.recurring_interval_odometer = ev.target.value"/>
                                <span class="sf-mr-interval-suffix">Km</span>
                            </div>
                            <t t-if="recurringIntervalRequiredMissing">
                                <div class="sf-required-msg">Either Odometer or Duration is required</div>
                            </t>
                        </div>
                        <span class="sf-mr-interval-or">or</span>
                        <div class="sf-mr-field-col">
                            <div class="sf-input-suffix-wrap sf-input-suffix-wrap-select sf-mr-duration-field">
                                <input class="sf-form-input" type="number" placeholder="Duration" t-att-value="state.form.recurring_interval_days" t-on-input="(ev) => state.form.recurring_interval_days = ev.target.value"/>
                                <select class="sf-qty-unit-select sf-mr-duration-select" t-on-change="(ev) => state.form.recurring_interval_unit = ev.target.value">
                                    <option value="days" t-att-selected="state.form.recurring_interval_unit === 'days'">Days</option>
                                    <option value="weeks" t-att-selected="state.form.recurring_interval_unit === 'weeks'">Weeks</option>
                                    <option value="months" t-att-selected="state.form.recurring_interval_unit === 'months'">Months</option>
                                    <option value="years" t-att-selected="state.form.recurring_interval_unit === 'years'">Years</option>
                                </select>
                            </div>
                            <t t-if="recurringIntervalRequiredMissing">
                                <div class="sf-required-msg">Either Odometer or Duration is required</div>
                            </t>
                        </div>
                        <span class="sf-mr-interval-whichever">whichever comes first</span>
                    </div>

                    <div class="sf-mr-section-title sf-mr-section-title-with-badge sf-desktop-only">
                        Notification Settings
                    </div>
                    <div class="sf-mr-schedule-hint sf-desktop-only">Notifications will be sent on the mobile app and via email</div>

                    <div class="sf-form-label sf-desktop-only">Notify me</div>
                    <div class="sf-mr-interval-row sf-desktop-only">
                        <div class="sf-mr-interval-field">
                            <input class="sf-form-input" type="number" placeholder="Odometer" t-att-disabled="!notifyEnabled" t-att-value="state.form.notify_before_odometer" t-on-input="(ev) => state.form.notify_before_odometer = ev.target.value"/>
                            <span class="sf-mr-interval-suffix">Km</span>
                        </div>
                        <span class="sf-mr-interval-or">or</span>
                        <div class="sf-input-suffix-wrap sf-input-suffix-wrap-select sf-mr-duration-field">
                            <input class="sf-form-input" type="number" placeholder="Duration" t-att-disabled="!notifyEnabled" t-att-value="state.form.notify_before_days" t-on-input="(ev) => state.form.notify_before_days = ev.target.value"/>
                            <select class="sf-qty-unit-select sf-mr-duration-select" t-att-disabled="!notifyEnabled" t-on-change="(ev) => state.form.notify_before_unit = ev.target.value">
                                <option value="days" t-att-selected="state.form.notify_before_unit === 'days'">Days</option>
                                <option value="weeks" t-att-selected="state.form.notify_before_unit === 'weeks'">Weeks</option>
                                <option value="months" t-att-selected="state.form.notify_before_unit === 'months'">Months</option>
                                <option value="years" t-att-selected="state.form.notify_before_unit === 'years'">Years</option>
                            </select>
                        </div>
                        <span class="sf-mr-interval-whichever">before renewal schedule</span>
                    </div>

                    <div class="sf-form-field sf-desktop-only">
                        <label class="sf-form-label">Send notification to</label>
                        <div class="sf-dd-wrap sf-mr-recip-wrap">
                            <div class="sf-mr-recip-box" t-on-click="onOpenRecipients">
                                <t t-foreach="selectedRecipients" t-as="ru" t-key="ru.id">
                                    <span class="sf-mr-recip-chip"><t t-esc="ru.name"/><b t-on-click.stop="() => this.onRemoveRecipient(ru.id)">&#10005;</b></span>
                                </t>
                                <input type="text" class="sf-mr-recip-input" placeholder="Notification Recipients" t-att-value="state.recipientSearch" t-on-input="onRecipientSearchInput" t-on-focus="onOpenRecipients"/>
                                <span class="sf-mr-recip-chevron">&#8964;</span>
                            </div>
                            <t t-if="state.showRecipientDropdown">
                                <div class="sf-mr-recip-panel">
                                    <t t-if="filteredRecipients.length === 0">
                                        <div class="sf-tpl-dropdown-empty">No options</div>
                                    </t>
                                    <t t-foreach="filteredRecipients" t-as="ru" t-key="ru.id">
                                        <div class="sf-mr-recip-item" t-on-click="() => this.onAddRecipient(ru.id)"><t t-esc="ru.name"/></div>
                                    </t>
                                </div>
                            </t>
                        </div>
                    </div>

                    <div class="sf-form-field sf-desktop-only">
                        <label class="sf-form-label">Notification Email Preview</label>
                        <textarea class="sf-form-input sf-mr-email-preview" placeholder="Any instructions to be added in the notification email (optional)" t-att-value="state.form.notify_email_note" t-on-input="(ev) => state.form.notify_email_note = ev.target.value"></textarea>
                    </div>

                    <!-- Mobile-only — a condensed single-column version:
                         a "Duration" method dropdown replaces desktop's
                         dual Odometer/Duration "whichever comes first"
                         fields. Renewals have no work-order concept, so
                         unlike the Maintenance Reminder form's mobile
                         Service Interval section, there is nothing else
                         to drop here. -->
                    <div class="sf-mr-section-title sf-mob-only">Renewal Interval</div>
                    <div class="sf-form-label sf-mob-only">Renew Every</div>
                    <div class="sf-form-field sf-mob-only">
                        <div class="sf-input-suffix-wrap sf-input-suffix-wrap-select sf-mr-duration-field">
                            <label class="sf-mr-duration-floating-label">Duration</label>
                            <input class="sf-form-input" type="number" placeholder="Duration" t-att-value="state.form.recurring_interval_days" t-on-input="(ev) => state.form.recurring_interval_days = ev.target.value"/>
                            <div class="sf-mr-custom-dropdown-wrap">
                                <button class="sf-form-select sf-mr-duration-select-btn" t-on-click="onToggleDurationDropdown" t-att-aria-label="'Unit: ' + durationUnitLabel">
                                    <t t-if="state.durationUnitChosen"><span t-esc="durationUnitLabel"/></t>
                                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4.5 6 9.5 11 4.5"/></svg>
                                </button>
                                <t t-if="state.showDurationDropdown">
                                    <div class="sf-mr-duration-dropdown-panel">
                                        <div class="sf-mr-dd-item" t-on-click="() => onSelectDurationUnit('days')">Days</div>
                                        <div class="sf-mr-dd-item" t-on-click="() => onSelectDurationUnit('weeks')">Weeks</div>
                                        <div class="sf-mr-dd-item" t-on-click="() => onSelectDurationUnit('months')">Months</div>
                                        <div class="sf-mr-dd-item" t-on-click="() => onSelectDurationUnit('years')">Years</div>
                                    </div>
                                </t>
                            </div>
                        </div>
                    </div>
                    <t t-if="recurringIntervalRequiredMissing">
                        <div class="sf-required-msg sf-mob-only">Duration is required</div>
                    </t>

                    <div class="sf-mr-section-title sf-mr-section-title-with-badge sf-mob-only">
                        Reminder Settings
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                    </div>
                    <div class="sf-form-label sf-mob-only">Notify me</div>
                    <div class="sf-form-field sf-mob-only">
                        <div class="sf-input-suffix-wrap sf-input-suffix-wrap-select sf-mr-duration-field">
                            <label class="sf-mr-duration-floating-label">Duration</label>
                            <input class="sf-form-input" type="number" placeholder="Duration" t-att-value="state.form.notify_before_days" t-on-input="(ev) => state.form.notify_before_days = ev.target.value"/>
                            <div class="sf-mr-custom-dropdown-wrap">
                                <button class="sf-form-select sf-mr-duration-select-btn" t-on-click="onToggleNotifyDurationDropdown" t-att-aria-label="'Unit: ' + notifyDurationUnitLabel">
                                    <t t-if="state.notifyDurationUnitChosen"><span t-esc="notifyDurationUnitLabel"/></t>
                                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4.5 6 9.5 11 4.5"/></svg>
                                </button>
                                <t t-if="state.showNotifyDurationDropdown">
                                    <div class="sf-mr-duration-dropdown-panel">
                                        <div class="sf-mr-dd-item" t-on-click="() => onSelectNotifyDurationUnit('days')">Days</div>
                                        <div class="sf-mr-dd-item" t-on-click="() => onSelectNotifyDurationUnit('weeks')">Weeks</div>
                                        <div class="sf-mr-dd-item" t-on-click="() => onSelectNotifyDurationUnit('months')">Months</div>
                                        <div class="sf-mr-dd-item" t-on-click="() => onSelectNotifyDurationUnit('years')">Years</div>
                                    </div>
                                </t>
                            </div>
                        </div>
                    </div>
                    <div class="sf-mr-mob-before-note sf-mob-only">before renewal schedule</div>

                    <div class="sf-form-label sf-mob-only">Send notification to</div>
                    <div class="sf-form-field sf-mr-mob-email-row sf-mob-only">
                        <input class="sf-form-input" type="text" placeholder="Email Recipients" disabled="disabled"/>
                        <a class="sf-mr-mob-email-add">Add</a>
                    </div>

                    <div class="sf-form-label sf-mob-only">Instructions for notification email</div>
                    <div class="sf-form-field sf-mob-only">
                        <textarea class="sf-form-textarea" rows="2" placeholder="Email Instructions" disabled="disabled"></textarea>
                    </div>

                    <div class="sf-mr-auto-expense-row">
                        <label class="sf-mf-checkbox-row2">
                            <input type="checkbox" t-att-checked="state.form.auto_create_expense" t-on-change="(ev) => state.form.auto_create_expense = ev.target.checked"/>
                            Automatically create expense on renewal date
                        </label>
                        <div class="sf-mr-schedule-hint">Expenses can be viewed in Other Expenses &gt; Expense Log. This renewal reminder will reset once the expense is added to your records.</div>
                    </div>
                    <t t-if="state.form.auto_create_expense">
                        <div class="sf-mr-expense-config-hint">Configure the expense details that will be automatically created when this renewal is due.</div>
                        <div class="sf-form-grid">
                            <div class="sf-form-col">
                                <div class="sf-form-field">
                                    <label class="sf-form-label">Vendor</label>
                                    <input class="sf-form-input" type="text" placeholder="Vendor" t-att-value="state.form.expense_vendor" t-on-input="(ev) => state.form.expense_vendor = ev.target.value"/>
                                </div>
                            </div>
                            <div class="sf-form-col">
                                <div class="sf-form-field">
                                    <label class="sf-form-label">Cost (INR)</label>
                                    <input class="sf-form-input" type="number" placeholder="Cost" t-att-value="state.form.expense_cost" t-on-input="(ev) => state.form.expense_cost = ev.target.value"/>
                                </div>
                            </div>
                        </div>
                        <div class="sf-form-grid">
                            <div class="sf-form-col">
                                <div class="sf-form-field">
                                    <label class="sf-form-label">Transaction Type</label>
                                    <select class="sf-form-select" t-on-change="(ev) => state.form.expense_transaction_type_id = ev.target.value">
                                        <option value="">Select transaction type</option>
                                        <t t-foreach="state.transactionTypes" t-as="tt" t-key="tt.id">
                                            <option t-att-value="tt.id" t-att-selected="isSel(tt.id, state.form.expense_transaction_type_id)"><t t-esc="tt.name"/></option>
                                        </t>
                                    </select>
                                </div>
                            </div>
                            <div class="sf-form-col">
                                <div class="sf-form-field">
                                    <label class="sf-form-label"><t t-esc="cardNumberMeta.label"/></label>
                                    <input class="sf-form-input" type="text" t-att-placeholder="cardNumberMeta.placeholder" t-att-disabled="cardNumberMeta.disabled" t-att-value="state.form.expense_card_number" t-on-input="(ev) => state.form.expense_card_number = ev.target.value"/>
                                </div>
                            </div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Comments</label>
                            <textarea class="sf-form-textarea" placeholder="Additional comments for the automatic expense" t-on-input="(ev) => state.form.expense_comments = ev.target.value"><t t-esc="state.form.expense_comments"/></textarea>
                        </div>
                    </t>
                </t>
                <t t-else="">
                    <div class="sf-mr-section-title">Renewal On</div>
                    <div class="sf-mr-interval-row sf-mr-interval-row-onetime">
                        <div class="sf-mr-field-col">
                            <div class="sf-mr-interval-field">
                                <input class="sf-form-input" type="number" placeholder="Odometer" t-att-value="state.form.due_odometer" t-on-input="(ev) => state.form.due_odometer = ev.target.value"/>
                                <span class="sf-mr-interval-suffix">Km</span>
                            </div>
                            <t t-if="oneTimeIntervalRequiredMissing">
                                <div class="sf-required-msg">Either Odometer or Duration is required</div>
                            </t>
                        </div>
                        <span class="sf-mr-interval-or">or</span>
                        <div class="sf-mr-field-col">
                            <div class="sf-mr-onetime-date-field sf-cal-wrap">
                                <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onToggleDueDateCalendar">
                                    <span t-att-class="state.form.due_date ? '' : 'sf-cal-placeholder'"><t t-esc="dueDateDisplay || 'dd-mm-yyyy'"/></span>
                                    <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                </button>
                                <t t-if="state.showDueDateCalendar">
                                    <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                        <div class="sf-cal-header">
                                            <span class="sf-cal-title"><t t-esc="dueDateCalendarLabel"/></span>
                                            <button type="button" class="sf-cal-nav" t-on-click="onDueDateCalendarNextMonth">&#8250;</button>
                                        </div>
                                        <div class="sf-cal-dropdown-row">
                                            <select class="sf-cal-select" t-on-change="onDueDateCalendarMonthSelect">
                                                <t t-foreach="dueDateCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                                    <option t-att-value="mo.value" t-att-selected="mo.value === state.dueDateCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                                </t>
                                            </select>
                                            <select class="sf-cal-select" t-on-change="onDueDateCalendarYearSelect">
                                                <t t-foreach="dueDateCalendarYearOptions" t-as="yr" t-key="yr">
                                                    <option t-att-value="yr" t-att-selected="yr === state.dueDateCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                                </t>
                                            </select>
                                        </div>
                                        <div class="sf-cal-weekdays">
                                            <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                        </div>
                                        <div class="sf-cal-grid">
                                            <t t-foreach="dueDateCalendarDays" t-as="c" t-key="c_index">
                                                <button type="button"
                                                        t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.form.due_date ? ' sf-cal-day-selected' : '')"
                                                        t-att-disabled="c.muted"
                                                        t-on-click="() => this.onSelectDueDate(c.iso)">
                                                    <t t-esc="c.day"/>
                                                </button>
                                            </t>
                                        </div>
                                    </div>
                                </t>
                            </div>
                            <t t-if="oneTimeIntervalRequiredMissing">
                                <div class="sf-required-msg">Either Odometer or Duration is required</div>
                            </t>
                        </div>
                        <span class="sf-mr-interval-whichever">whichever comes first</span>
                    </div>
                    <t t-if="dueOdometerConflictMessage">
                        <div class="sf-required-msg"><t t-esc="dueOdometerConflictMessage"/></div>
                    </t>

                    <div class="sf-mr-section-title sf-mr-section-title-with-badge">
                        Notification Settings
                    </div>
                    <div class="sf-mr-schedule-hint">Notifications will be sent on the mobile app and via email</div>

                    <div class="sf-form-label">Notify me</div>
                    <div class="sf-mr-interval-row">
                        <div class="sf-mr-interval-field">
                            <input class="sf-form-input" type="number" placeholder="Odometer" t-att-disabled="!notifyEnabled" t-att-value="state.form.notify_before_odometer" t-on-input="(ev) => state.form.notify_before_odometer = ev.target.value"/>
                            <span class="sf-mr-interval-suffix">Km</span>
                        </div>
                        <span class="sf-mr-interval-or">or</span>
                        <div class="sf-input-suffix-wrap sf-input-suffix-wrap-select sf-mr-duration-field">
                            <input class="sf-form-input" type="number" placeholder="Duration" t-att-disabled="!notifyEnabled" t-att-value="state.form.notify_before_days" t-on-input="(ev) => state.form.notify_before_days = ev.target.value"/>
                            <select class="sf-qty-unit-select sf-mr-duration-select" t-att-disabled="!notifyEnabled" t-on-change="(ev) => state.form.notify_before_unit = ev.target.value">
                                <option value="days" t-att-selected="state.form.notify_before_unit === 'days'">Days</option>
                                <option value="weeks" t-att-selected="state.form.notify_before_unit === 'weeks'">Weeks</option>
                                <option value="months" t-att-selected="state.form.notify_before_unit === 'months'">Months</option>
                                <option value="years" t-att-selected="state.form.notify_before_unit === 'years'">Years</option>
                            </select>
                        </div>
                        <span class="sf-mr-interval-whichever">before renewal schedule</span>
                    </div>

                    <div class="sf-form-field">
                        <label class="sf-form-label">Send notification to</label>
                        <div class="sf-dd-wrap sf-mr-recip-wrap">
                            <div class="sf-mr-recip-box" t-on-click="onOpenRecipients">
                                <t t-foreach="selectedRecipients" t-as="ru" t-key="ru.id">
                                    <span class="sf-mr-recip-chip"><t t-esc="ru.name"/><b t-on-click.stop="() => this.onRemoveRecipient(ru.id)">&#10005;</b></span>
                                </t>
                                <input type="text" class="sf-mr-recip-input" placeholder="Notification Recipients" t-att-value="state.recipientSearch" t-on-input="onRecipientSearchInput" t-on-focus="onOpenRecipients"/>
                                <span class="sf-mr-recip-chevron">&#8964;</span>
                            </div>
                            <t t-if="state.showRecipientDropdown">
                                <div class="sf-mr-recip-panel">
                                    <t t-if="filteredRecipients.length === 0">
                                        <div class="sf-tpl-dropdown-empty">No options</div>
                                    </t>
                                    <t t-foreach="filteredRecipients" t-as="ru" t-key="ru.id">
                                        <div class="sf-mr-recip-item" t-on-click="() => this.onAddRecipient(ru.id)"><t t-esc="ru.name"/></div>
                                    </t>
                                </div>
                            </t>
                        </div>
                    </div>

                    <div class="sf-form-field">
                        <label class="sf-form-label">Notification Email Preview</label>
                        <textarea class="sf-form-input sf-mr-email-preview" placeholder="Any instructions to be added in the notification email (optional)" t-att-value="state.form.notify_email_note" t-on-input="(ev) => state.form.notify_email_note = ev.target.value"></textarea>
                    </div>
                </t>

                <!-- Mobile-only Schedule Preview — the desktop side panel
                     below is hidden on mobile, so this is an inline copy
                     of the same title/hint reusing the same computed
                     scheduleItems/oneTimeScheduleText. -->
                <div class="sf-mr-section-title sf-mr-section-title-with-badge sf-mob-only">
                    Schedule Preview
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                </div>
                <t t-if="state.form.is_recurring and scheduleItems.length">
                    <div class="sf-mr-schedule-preview-subtitle sf-mob-only">Next 5 renewals due on</div>
                    <div class="sf-mr-schedule-list sf-mob-only">
                        <t t-foreach="scheduleItems" t-as="item" t-key="item.n">
                            <div class="sf-mr-schedule-item">
                                <span><t t-esc="scheduleItemText(item)"/></span>
                            </div>
                        </t>
                    </div>
                </t>
                <t t-elif="!state.form.is_recurring and oneTimeScheduleText">
                    <div class="sf-mr-schedule-preview-subtitle sf-mob-only">Next renewal due on</div>
                    <div class="sf-mr-schedule-list sf-mob-only">
                        <div class="sf-mr-schedule-item">
                            <span><t t-esc="oneTimeScheduleText"/></span>
                        </div>
                    </div>
                </t>
                <t t-else="">
                    <div class="sf-mr-schedule-preview-hint sf-mob-only">
                        <t t-if="state.form.is_recurring">Schedule Preview will be available once Schedule Interval is defined.</t>
                        <t t-else="">Schedule Preview will be available once Renewal On is defined.</t>
                    </div>
                </t>
            </t>
        </div>

        <t t-if="state.form.vehicle_id and state.form.task_id">
            <div class="sf-mr-schedule-preview">
                <div class="sf-mr-schedule-preview-title">Schedule Preview</div>
                <t t-if="state.form.is_recurring and scheduleItems.length">
                    <div class="sf-mr-schedule-preview-hint">Schedule is calculated based on current odometer reading and the renewal interval. If you would like to adjust the mileage or date in the schedule, you can do so by editing the record below. The following intervals will be automatically updated.</div>
                    <div class="sf-mr-schedule-preview-subtitle">Next 5 renewals due on</div>
                    <div class="sf-mr-schedule-list">
                        <t t-foreach="scheduleItems" t-as="item" t-key="item.n">
                            <div class="sf-mr-schedule-item">
                                <span><t t-esc="scheduleItemText(item)"/></span>
                                <t t-if="item.n === 1">
                                    <svg class="sf-mr-schedule-edit-icon" t-on-click="onOpenScheduleEdit" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                                </t>
                            </div>
                        </t>
                    </div>
                    <div class="sf-mr-schedule-preview-footnote">Renewals will continue automatically beyond this, based on the set interval.</div>
                </t>
                <t t-elif="!state.form.is_recurring and oneTimeScheduleText">
                    <div class="sf-mr-schedule-preview-subtitle">Next renewal due on</div>
                    <div class="sf-mr-schedule-list">
                        <div class="sf-mr-schedule-item">
                            <span><t t-esc="oneTimeScheduleText"/></span>
                        </div>
                    </div>
                </t>
                <t t-else="">
                    <div class="sf-mr-schedule-preview-hint">
                        <t t-if="state.form.is_recurring">Schedule Preview will be available once Schedule Interval is defined.</t>
                        <t t-else="">Schedule Preview will be available once Renewal On is defined.</t>
                    </div>
                </t>
            </div>
        </t>
        </div>
    </t>

    <!-- ═══════════════ EDIT NEXT RENEWAL DUE MODAL ═══════════════ -->
    <t t-if="state.showScheduleEditModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseScheduleEdit">
            <div class="sf-add-category-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Next renewal due on</span>
                    <button class="sf-mf-close" t-on-click="onCloseScheduleEdit">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-schedule-edit-row">
                        <div class="sf-mr-field-col">
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" type="number" t-att-value="state.scheduleOverride.odometer" t-on-input="(ev) => state.scheduleOverride.odometer = ev.target.value"/>
                                <span class="sf-input-suffix">Km</span>
                            </div>
                            <t t-if="scheduleOverrideOdometerError">
                                <div class="sf-required-msg"><t t-esc="scheduleOverrideOdometerError"/></div>
                            </t>
                        </div>
                        <span class="sf-mr-interval-or">or</span>
                        <div class="sf-cal-wrap">
                            <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onToggleScheduleOverrideCalendar">
                                <span t-att-class="state.scheduleOverride.date ? '' : 'sf-cal-placeholder'"><t t-esc="scheduleOverrideCalendarDisplay || 'Date'"/></span>
                                <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                            </button>
                            <t t-if="state.showScheduleOverrideCalendar">
                                <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                    <div class="sf-cal-header">
                                        <span class="sf-cal-title"><t t-esc="scheduleOverrideCalendarLabel"/></span>
                                        <button type="button" class="sf-cal-nav" t-on-click="onScheduleOverrideCalendarNextMonth">&#8250;</button>
                                    </div>
                                    <div class="sf-cal-dropdown-row">
                                        <select class="sf-cal-select" t-on-change="onScheduleOverrideCalendarMonthSelect">
                                            <t t-foreach="scheduleOverrideCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                                <option t-att-value="mo.value" t-att-selected="mo.value === state.scheduleOverrideCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                            </t>
                                        </select>
                                        <select class="sf-cal-select" t-on-change="onScheduleOverrideCalendarYearSelect">
                                            <t t-foreach="scheduleOverrideCalendarYearOptions" t-as="yr" t-key="yr">
                                                <option t-att-value="yr" t-att-selected="yr === state.scheduleOverrideCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                            </t>
                                        </select>
                                    </div>
                                    <div class="sf-cal-weekdays">
                                        <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                    </div>
                                    <div class="sf-cal-grid">
                                        <t t-foreach="scheduleOverrideCalendarDays" t-as="c" t-key="c_index">
                                            <button type="button"
                                                    t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.scheduleOverride.date ? ' sf-cal-day-selected' : '')"
                                                    t-att-disabled="c.muted"
                                                    t-on-click="() => this.onSelectScheduleOverrideDate(c.iso)">
                                                <t t-esc="c.day"/>
                                            </button>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveScheduleEdit">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ CREATE EXPENSE TASK MODAL ═══════════════ -->
    <t t-if="state.showAddTaskModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseCreateTask">
            <div class="sf-add-category-modal sf-add-expense-task-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Add Expense Task</span>
                    <button class="sf-mf-close" t-on-click="onCloseCreateTask">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Expense task name</label>
                        <input t-attf-class="sf-form-input{{ state.attemptedSaveTask and !state.newTask.name ? ' sf-input-invalid' : '' }}" type="text" placeholder="Expense task name" t-att-value="state.newTask.name" t-on-input="(ev) => state.newTask.name = ev.target.value"/>
                        <t t-if="state.attemptedSaveTask and !state.newTask.name">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>

                    <div class="sf-form-field">
                        <label class="sf-form-label">Comments</label>
                        <input class="sf-form-input" type="text" placeholder="Comments" t-att-value="state.newTask.comments" t-on-input="(ev) => state.newTask.comments = ev.target.value"/>
                    </div>

                    <label class="sf-mf-checkbox-row2">
                        <input type="checkbox" t-att-checked="state.newTask.is_recurring" t-att-disabled="state.form.is_recurring" t-on-change="(ev) => state.newTask.is_recurring = ev.target.checked"/>
                        Recurring task
                    </label>
                    <div class="sf-task-recurring-hint">Recurring reminders can only be set for recurring expense tasks</div>

                    <label class="sf-mf-checkbox-row2">
                        <input type="checkbox" t-att-checked="state.newTask.apply_to_all" t-on-change="(ev) => state.newTask.apply_to_all = ev.target.checked"/>
                        Apply to all assets
                    </label>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveNewTask">Save</button>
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
            if (!ev.target.closest(".sf-dd-wrap")) this.state.showVehicleDropdown = false;
            if (!ev.target.closest(".sf-mr-recip-wrap")) this.state.showRecipientDropdown = false;
            if (!ev.target.closest(".sf-tpl-select-wrap") && !ev.target.closest(".sf-mr-mob-task-sheet")) {
                this.state.showTaskDropdown = false;
            }
            if (!ev.target.closest(".sf-cal-wrap")) {
                this.state.showDueDateCalendar = false;
                this.state.showScheduleOverrideCalendar = false;
            }
            if (!ev.target.closest(".sf-mr-custom-dropdown-wrap")) {
                this.state.showDurationDropdown = false;
                this.state.showNotifyDurationDropdown = false;
            }
        });

        /* Mobile bottom-sheet drag (vehicle picker / task picker) —
           imperative, not state-driven, so dragging stays smooth (no
           re-render per pointermove). Bound once here so add/remove
           EventListener see the same function reference. Copied verbatim
           from sf_maintenance_reminder_form.js — generic, not reminder-
           specific. */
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
                this.state.showTaskDropdown = false;
                this.state.dropdownExpanded = false;
            } else {
                this.state.dropdownExpanded = h > vh * 0.72;
            }
        };

        const params = (this.props.action && this.props.action.params) || {};
        this.state = useState({
            loading: true,
            dropdownExpanded: false,
            resId: params.resId || false,
            vehicles: [],
            tasks: [],
            transactionTypes: [],
            showVehicleDropdown: false,
            vehicleSearchText: "",
            showTaskDropdown: false,
            taskPickerSearchText: "",
            users: [],
            recipientSearch: "",
            showRecipientDropdown: false,
            showDurationDropdown: false,
            showNotifyDurationDropdown: false,
            durationUnitChosen: false,
            notifyDurationUnitChosen: false,
            showDueDateCalendar: false,
            dueDateCalendarMonth: new Date(),
            showScheduleOverrideCalendar: false,
            scheduleOverrideCalendarMonth: new Date(),
            showAddTaskModal: false,
            newTask: { name: "", comments: "", is_recurring: true, apply_to_all: true },
            attemptedSave: false,
            attemptedSaveTask: false,
            currentOdometer: 0,
            lastExpenseFound: false,
            scheduleContextLoading: false,
            showScheduleEditModal: false,
            scheduleOverride: { odometer: "", date: "" },
            form: {
                vehicle_id: "", task_id: "",
                is_recurring: true,
                recurring_interval_days: "", recurring_interval_odometer: "", recurring_interval_unit: "days",
                due_date: "", due_odometer: "",
                last_expense_date: "", last_expense_odometer: "",
                notify_before_days: "", notify_before_odometer: "", notify_before_unit: "days",
                notify_user_ids: [], notify_email_note: "",
                auto_create_expense: false,
                expense_vendor: "", expense_cost: "", expense_transaction_type_id: "",
                expense_card_number: "", expense_comments: "",
            },
        });

        onWillStart(async () => { await this._load(); });
    }

    async _load() {
        const [vehicles, tasks, transactionTypes] = await Promise.all([
            this.orm.searchRead(
                "simply.fleet.vehicle", [], ["id", "name", "vehicle_type_id", "state"],
                { order: "name", limit: 0, context: { active_test: false } }
            ),
            this.orm.searchRead("simply.fleet.expense.task", [], ["id", "name"], { order: "name", limit: 0 }),
            this.orm.searchRead("simply.fleet.transaction.type", [["name", "in", ["Cash", "Check", "Credit card"]]], ["id", "name"], { limit: 0 }),
        ]);
        try {
            this.state.users = await this.orm.searchRead("res.users", [["share", "=", false]], ["id", "name"], { order: "name", limit: 0 });
        } catch (e) { this.state.users = []; }
        this.state.vehicles = vehicles.map(v => ({
            ...v,
            type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
        }));
        this.state.tasks = tasks;
        this.state.transactionTypes = transactionTypes;

        if (this.state.resId) {
            const [rec] = await this.orm.read("simply.fleet.vehicle.renewal", [this.state.resId], [
                "vehicle_id", "task_id", "is_recurring", "recurring_interval_days", "recurring_interval_odometer",
                "due_date", "due_odometer", "last_expense_date", "last_expense_odometer",
                "notify_before_days", "notify_before_odometer", "notify_user_ids", "notify_email_note",
                "auto_create_expense", "expense_vendor", "expense_cost", "expense_transaction_type_id",
                "expense_card_number", "expense_comments",
            ]);
            this.state.form = {
                vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : "",
                task_id: Array.isArray(rec.task_id) ? rec.task_id[0] : "",
                is_recurring: rec.is_recurring,
                recurring_interval_days: rec.recurring_interval_days || "",
                recurring_interval_odometer: rec.recurring_interval_odometer || "",
                recurring_interval_unit: "days",
                due_date: rec.due_date || "",
                due_odometer: rec.due_odometer || "",
                last_expense_date: rec.last_expense_date || "",
                last_expense_odometer: rec.last_expense_odometer || "",
                notify_before_days: rec.notify_before_days || "",
                notify_before_odometer: rec.notify_before_odometer || "",
                notify_user_ids: rec.notify_user_ids || [],
                notify_email_note: rec.notify_email_note || "",
                notify_before_unit: "days",
                auto_create_expense: rec.auto_create_expense || false,
                expense_vendor: rec.expense_vendor || "",
                expense_cost: rec.expense_cost || "",
                expense_transaction_type_id: Array.isArray(rec.expense_transaction_type_id) ? rec.expense_transaction_type_id[0] : "",
                expense_card_number: rec.expense_card_number || "",
                expense_comments: rec.expense_comments || "",
            };
            this.state.durationUnitChosen = !!rec.recurring_interval_days;
            this.state.notifyDurationUnitChosen = !!rec.notify_before_days;
            await this._refreshScheduleContext();
        }
        this.state.loading = false;
    }

    async _lookupCurrentOdometer(vehicleId) {
        if (!vehicleId) return 0;
        const logs = await this.orm.searchRead(
            "simply.fleet.fuel.log", [["vehicle_id", "=", parseInt(vehicleId)], ["odometer", ">", 0]],
            ["odometer"], { order: "datetime desc, id desc", limit: 1 }
        );
        if (logs.length) return logs[0].odometer;
        const [veh] = await this.orm.read("simply.fleet.vehicle", [parseInt(vehicleId)], ["initial_odometer"]);
        return veh ? veh.initial_odometer : 0;
    }

    async _lookupLastExpense(vehicleId, taskName) {
        if (!vehicleId || !taskName) return null;
        const lines = await this.orm.searchRead(
            "simply.fleet.expense.log.line",
            [["task_name", "=", taskName], ["expense_id.vehicle_id", "=", parseInt(vehicleId)]],
            ["expense_id"], { limit: 0 }
        );
        if (!lines.length) return null;
        const expenseIds = lines.map(l => Array.isArray(l.expense_id) ? l.expense_id[0] : l.expense_id);
        const expenses = await this.orm.searchRead(
            "simply.fleet.expense.log", [["id", "in", expenseIds]],
            ["odometer", "datetime"], { order: "datetime desc", limit: 1 }
        );
        return expenses.length ? expenses[0] : null;
    }

    async _refreshScheduleContext() {
        const f = this.state.form;
        this.state.scheduleOverride = { odometer: "", date: "" };
        if (!f.vehicle_id || !f.task_id) {
            this.state.currentOdometer = 0;
            this.state.lastExpenseFound = false;
            return;
        }
        this.state.scheduleContextLoading = true;
        const task = this.state.tasks.find(t => this.isSel(t.id, f.task_id));
        const [odo, lastExpense] = await Promise.all([
            this._lookupCurrentOdometer(f.vehicle_id),
            task ? this._lookupLastExpense(f.vehicle_id, task.name) : null,
        ]);
        this.state.currentOdometer = odo;
        if (lastExpense) {
            this.state.lastExpenseFound = true;
            this.state.form.last_expense_date = lastExpense.datetime ? lastExpense.datetime.slice(0, 10) : "";
            this.state.form.last_expense_odometer = lastExpense.odometer || 0;
        } else {
            this.state.lastExpenseFound = false;
            this.state.form.last_expense_date = "";
            this.state.form.last_expense_odometer = 0;
        }
        this.state.scheduleContextLoading = false;
    }

    isSel(a, b) { return String(a) === String(b); }
    vehicleStatusMeta(v) { return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active; }

    get selectedVehicle() {
        return this.state.vehicles.find(v => this.isSel(v.id, this.state.form.vehicle_id));
    }
    get filteredVehicles() {
        const kw = (this.state.vehicleSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.vehicles;
        return this.state.vehicles.filter(v => (v.name || "").toLowerCase().includes(kw));
    }
    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showTaskDropdown = false;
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
    onClearVehicleSearch(ev) {
        if (ev) ev.stopPropagation();
        this.state.vehicleSearchText = "";
        this.state.showVehicleDropdown = true;
    }
    onSelectVehicle(id) {
        this.state.form.vehicle_id = id;
        this.state.showVehicleDropdown = false;
        this._refreshScheduleContext();
    }

    /* Notify me stays disabled until the renewal interval / date is defined. */
    get notifyEnabled() {
        const f = this.state.form;
        if (f.is_recurring) return !!(String(f.recurring_interval_odometer || "").trim() || String(f.recurring_interval_days || "").trim());
        return !!(String(f.due_odometer || "").trim() || f.due_date);
    }
    get selectedRecipients() {
        const ids = this.state.form.notify_user_ids || [];
        return this.state.users.filter(u => ids.includes(u.id));
    }
    get filteredRecipients() {
        const ids = this.state.form.notify_user_ids || [];
        const kw = (this.state.recipientSearch || "").toLowerCase().trim();
        return this.state.users.filter(u => !ids.includes(u.id) && (!kw || (u.name || "").toLowerCase().includes(kw)));
    }
    onOpenRecipients() { this.state.showRecipientDropdown = true; }
    onRecipientSearchInput(ev) {
        this.state.recipientSearch = ev.target.value;
        this.state.showRecipientDropdown = true;
    }
    onAddRecipient(id) {
        if (!this.state.form.notify_user_ids.includes(id)) this.state.form.notify_user_ids.push(id);
        this.state.recipientSearch = "";
    }
    onRemoveRecipient(id) {
        this.state.form.notify_user_ids = this.state.form.notify_user_ids.filter(x => x !== id);
    }
    get selectedTask() {
        return this.state.tasks.find(t => this.isSel(t.id, this.state.form.task_id));
    }
    get filteredTaskPickerTasks() {
        const kw = (this.state.taskPickerSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.tasks;
        return this.state.tasks.filter(t => (t.name || "").toLowerCase().includes(kw));
    }
    onTaskPickerSearchInput(ev) { this.state.taskPickerSearchText = ev.target.value; }
    onClearTaskPickerSearch(ev) {
        if (ev) ev.stopPropagation();
        this.state.taskPickerSearchText = "";
        this.state.showTaskDropdown = true;
    }
    onToggleTaskDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleDropdown = false;
        this.state.showTaskDropdown = !this.state.showTaskDropdown;
        this.state.taskPickerSearchText = "";
        this.state.dropdownExpanded = false;
        if (this.state.showTaskDropdown) {
            // The desktop field turns into a search box; focus it once rendered.
            setTimeout(() => {
                const el = document.querySelector("#sf_vehicle_renewal_form_root .sf-tpl-search-input");
                if (el) el.focus();
            }, 0);
        }
    }
    onSelectTask(tk) {
        this.state.form.task_id = tk.id;
        this.state.showTaskDropdown = false;
        this._refreshScheduleContext();
    }

    get durationUnitLabel() {
        const unit = this.state.form.recurring_interval_unit || "days";
        return unit.charAt(0).toUpperCase() + unit.slice(1);
    }
    onToggleDurationDropdown() {
        this.state.showDurationDropdown = !this.state.showDurationDropdown;
    }
    onSelectDurationUnit(unit) {
        this.state.form.recurring_interval_unit = unit;
        this.state.durationUnitChosen = true;
        this.state.showDurationDropdown = false;
    }

    get notifyDurationUnitLabel() {
        const unit = this.state.form.notify_before_unit || "days";
        return unit.charAt(0).toUpperCase() + unit.slice(1);
    }
    onToggleNotifyDurationDropdown() {
        this.state.showNotifyDurationDropdown = !this.state.showNotifyDurationDropdown;
    }
    onSelectNotifyDurationUnit(unit) {
        this.state.form.notify_before_unit = unit;
        this.state.notifyDurationUnitChosen = true;
        this.state.showNotifyDurationDropdown = false;
    }

    /* Custom calendar dropdown for "Renewal On" — native <input type="date">
       clicks inside the browser's own popup weren't reliably committing back
       into reactive state (a native-widget/re-render race), so this is fully
       self-controlled instead of relying on the native picker. */
    get dueDateDisplay() {
        if (!this.state.form.due_date) return "";
        const d = new Date(this.state.form.due_date + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${dd}-${mm}-${d.getFullYear()}`;
    }
    get dueDateCalendarLabel() {
        return this.state.dueDateCalendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    get dueDateCalendarMonthOptions() {
        return SF_CAL_MONTH_NAMES.map((name, i) => ({ value: i, label: name }));
    }
    get dueDateCalendarYearOptions() {
        return sfCalYearOptions(this.state.dueDateCalendarMonth.getFullYear());
    }
    onDueDateCalendarMonthSelect(ev) {
        const m = this.state.dueDateCalendarMonth;
        this.state.dueDateCalendarMonth = new Date(m.getFullYear(), parseInt(ev.target.value), 1);
    }
    onDueDateCalendarYearSelect(ev) {
        const m = this.state.dueDateCalendarMonth;
        this.state.dueDateCalendarMonth = new Date(parseInt(ev.target.value), m.getMonth(), 1);
    }
    get dueDateCalendarDays() {
        const view = this.state.dueDateCalendarMonth;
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
    onToggleDueDateCalendar(ev) {
        if (ev) ev.stopPropagation();
        if (!this.state.showDueDateCalendar) {
            const base = this.state.form.due_date ? new Date(this.state.form.due_date + "T00:00:00") : new Date();
            this.state.dueDateCalendarMonth = new Date(base.getFullYear(), base.getMonth(), 1);
        }
        this.state.showDueDateCalendar = !this.state.showDueDateCalendar;
    }
    onDueDateCalendarPrevMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.dueDateCalendarMonth;
        this.state.dueDateCalendarMonth = new Date(m.getFullYear(), m.getMonth() - 1, 1);
    }
    onDueDateCalendarNextMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.dueDateCalendarMonth;
        this.state.dueDateCalendarMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    onSelectDueDate(iso) {
        if (!iso) return;
        this.state.form.due_date = iso;
        this.state.showDueDateCalendar = false;
    }

    /* Label/placeholder/disabled state for the field next to Transaction Type
       change to match what's actually being recorded — a check has a check
       number, and cash has no card number at all. */
    get cardNumberMeta() {
        const tt = this.state.transactionTypes.find(t => this.isSel(t.id, this.state.form.expense_transaction_type_id));
        const name = (tt && tt.name || "").trim().toLowerCase();
        if (name === "check") return { label: "Check Number", placeholder: "Check Number", disabled: false };
        if (name === "cash") return { label: "Card Number", placeholder: "Last 4 digits", disabled: true };
        return { label: "Card Number", placeholder: "Last 4 digits", disabled: false };
    }

    onOpenCreateTask() {
        this.state.showTaskDropdown = false;
        this.state.newTask = {
            name: "", comments: "", is_recurring: this.state.form.is_recurring, apply_to_all: true,
        };
        this.state.attemptedSaveTask = false;
        this.state.showAddTaskModal = true;
    }
    onCloseCreateTask() { this.state.showAddTaskModal = false; }
    async onSaveNewTask() {
        if (!this.state.newTask.name) {
            this.state.attemptedSaveTask = true;
            return;
        }
        const vals = {
            name: this.state.newTask.name,
            comments: this.state.newTask.comments || false,
            is_recurring: this.state.newTask.is_recurring,
            apply_to_all: this.state.newTask.apply_to_all,
        };
        const created = await this.orm.create("simply.fleet.expense.task", [vals]);
        this.state.tasks = await this.orm.searchRead("simply.fleet.expense.task", [], ["id", "name"], { order: "name", limit: 0 });
        const tk = this.state.tasks.find(t => t.id === created[0]);
        if (tk) this.onSelectTask(tk);
        this.state.showAddTaskModal = false;
    }

    /* Switching Recurring/One Time changes which fields are even relevant
       (interval vs due date, different notification/expense config), so
       collapse back to just Asset + Expense Task rather than carrying over
       half-filled data from the other mode. */
    setType(isRecurring) {
        if (isRecurring === this.state.form.is_recurring) return;
        this.state.form.is_recurring = isRecurring;
        this.state.form.task_id = "";
        this.state.form.recurring_interval_days = "";
        this.state.form.recurring_interval_odometer = "";
        this.state.form.recurring_interval_unit = "days";
        this.state.form.due_date = "";
        this.state.form.due_odometer = "";
        this.state.form.notify_before_days = "";
        this.state.form.notify_before_odometer = "";
        this.state.form.notify_before_unit = "days";
        this.state.form.auto_create_expense = false;
        this.state.form.expense_vendor = "";
        this.state.form.expense_cost = "";
        this.state.form.expense_transaction_type_id = "";
        this.state.form.expense_card_number = "";
        this.state.form.expense_comments = "";
        this.state.currentOdometer = 0;
        this.state.lastExpenseFound = false;
        this.state.scheduleOverride = { odometer: "", date: "" };
    }

    _toDays(value, unit) {
        const n = parseInt(value) || 0;
        const multiplier = { days: 1, weeks: 7, months: 30, years: 365 }[unit] || 1;
        return n * multiplier;
    }

    get scheduleIntervalOdo() {
        return parseFloat(this.state.form.recurring_interval_odometer) || 0;
    }
    get scheduleIntervalDays() {
        return this._toDays(this.state.form.recurring_interval_days, this.state.form.recurring_interval_unit);
    }
    get scheduleItems() {
        const hasOdo = this.scheduleIntervalOdo > 0;
        const hasDays = this.scheduleIntervalDays > 0;
        if (!hasOdo && !hasDays) return [];
        const f = this.state.form;
        const baseOdo = parseFloat(f.last_expense_odometer) || this.state.currentOdometer || 0;
        const baseDateStr = f.last_expense_date || new Date().toISOString().slice(0, 10);
        const override = this.state.scheduleOverride;

        // The first entry can be overridden via the pencil-edit modal — once
        // it is, every later entry re-bases off that overridden value instead
        // of the original last-expense/current odometer, so the whole list
        // stays consistent with the manual correction.
        let firstOdo = hasOdo ? baseOdo + this.scheduleIntervalOdo : null;
        let firstDate = null;
        if (hasDays) {
            firstDate = new Date(baseDateStr + "T00:00:00");
            firstDate.setDate(firstDate.getDate() + this.scheduleIntervalDays);
        }
        if (override.odometer !== "" && override.odometer !== null && override.odometer !== undefined) {
            firstOdo = parseFloat(override.odometer) || 0;
        }
        if (override.date) {
            firstDate = new Date(override.date + "T00:00:00");
        }

        const items = [];
        for (let n = 1; n <= 5; n++) {
            const odometer = hasOdo ? firstOdo + (n - 1) * this.scheduleIntervalOdo : null;
            let date = null;
            if (hasDays && firstDate) {
                date = new Date(firstDate.getTime());
                date.setDate(date.getDate() + (n - 1) * this.scheduleIntervalDays);
            }
            items.push({ n, odometer, date });
        }
        return items;
    }
    scheduleItemText(item) {
        const parts = [];
        if (item.odometer !== null) parts.push(`${Number(item.odometer).toFixed(2)} Km`);
        if (item.date) parts.push(item.date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }));
        return parts.join(" or ");
    }
    get oneTimeScheduleText() {
        const f = this.state.form;
        const parts = [];
        const odo = parseFloat(f.due_odometer) || 0;
        if (odo) parts.push(`${odo} Km`);
        if (f.due_date) {
            const d = new Date(f.due_date + "T00:00:00");
            parts.push(d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }));
        }
        return parts.join(" or ");
    }
    get oneTimeIntervalRequiredMissing() {
        return this.state.attemptedSave && !this.state.form.is_recurring
            && !this.state.form.due_odometer && !this.state.form.due_date;
    }
    get recurringIntervalRequiredMissing() {
        return this.state.attemptedSave && this.state.form.is_recurring
            && !this.state.form.recurring_interval_odometer && !this.state.form.recurring_interval_days;
    }
    get dueOdometerConflictMessage() {
        const odo = parseFloat(this.state.form.due_odometer) || 0;
        if (!odo) return "";
        const current = this.state.currentOdometer || 0;
        if (!current || odo > current) return "";
        const vehName = this.selectedVehicle ? this.selectedVehicle.name : "this vehicle";
        return `The odometer value for ${vehName} needs to be higher than ${Math.round(current)}`;
    }
    /* The first "Next renewal due on" entry can be pulled later, but never
       earlier than one renewal interval past the last expense/current
       odometer — otherwise the schedule would contradict the interval
       the user just configured. */
    get scheduleOverrideOdometerError() {
        const odo = this.state.scheduleOverride.odometer;
        if (odo === "" || odo === null || odo === undefined) return "";
        if (!(this.scheduleIntervalOdo > 0)) return "";
        const f = this.state.form;
        const baseOdo = parseFloat(f.last_expense_odometer) || this.state.currentOdometer || 0;
        const minAllowed = baseOdo + this.scheduleIntervalOdo;
        if (parseFloat(odo) < minAllowed) return "Value cannot be lower than renewal interval";
        return "";
    }
    onOpenScheduleEdit() {
        const first = this.scheduleItems[0];
        if (!first) return;
        this.state.scheduleOverride = {
            odometer: first.odometer !== null ? Number(first.odometer).toFixed(2) : "",
            date: first.date ? first.date.toISOString().slice(0, 10) : "",
        };
        this.state.showScheduleEditModal = true;
    }
    onCloseScheduleEdit() { this.state.showScheduleEditModal = false; }
    onSaveScheduleEdit() {
        if (this.scheduleOverrideOdometerError) return;
        this.state.showScheduleEditModal = false;
    }

    /* Custom calendar dropdown for the "Next renewal due on" pencil-edit
       override — a second, independent calendar instance in this file,
       distinct state/getter/method names from the "Renewal On" one above. */
    get scheduleOverrideCalendarDisplay() {
        if (!this.state.scheduleOverride.date) return "";
        const d = new Date(this.state.scheduleOverride.date + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${dd}-${mm}-${d.getFullYear()}`;
    }
    get scheduleOverrideCalendarLabel() {
        return this.state.scheduleOverrideCalendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    get scheduleOverrideCalendarMonthOptions() {
        return SF_CAL_MONTH_NAMES.map((name, i) => ({ value: i, label: name }));
    }
    get scheduleOverrideCalendarYearOptions() {
        return sfCalYearOptions(this.state.scheduleOverrideCalendarMonth.getFullYear());
    }
    onScheduleOverrideCalendarMonthSelect(ev) {
        const m = this.state.scheduleOverrideCalendarMonth;
        this.state.scheduleOverrideCalendarMonth = new Date(m.getFullYear(), parseInt(ev.target.value), 1);
    }
    onScheduleOverrideCalendarYearSelect(ev) {
        const m = this.state.scheduleOverrideCalendarMonth;
        this.state.scheduleOverrideCalendarMonth = new Date(parseInt(ev.target.value), m.getMonth(), 1);
    }
    get scheduleOverrideCalendarDays() {
        const view = this.state.scheduleOverrideCalendarMonth;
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
    onToggleScheduleOverrideCalendar(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showScheduleOverrideCalendar) { this.state.showScheduleOverrideCalendar = false; return; }
        const base = this.state.scheduleOverride.date ? new Date(this.state.scheduleOverride.date + "T00:00:00") : new Date();
        this.state.scheduleOverrideCalendarMonth = new Date(base.getFullYear(), base.getMonth(), 1);
        this.state.showScheduleOverrideCalendar = true;
    }
    onScheduleOverrideCalendarNextMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.scheduleOverrideCalendarMonth;
        this.state.scheduleOverrideCalendarMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    onSelectScheduleOverrideDate(iso) {
        if (!iso) return;
        this.state.scheduleOverride.date = iso;
        this.state.showScheduleOverrideCalendar = false;
    }

    async onSave() {
        this.state.attemptedSave = true;
        if (!this.state.form.vehicle_id || !this.state.form.task_id) return;
        if (this.oneTimeIntervalRequiredMissing) return;
        if (this.recurringIntervalRequiredMissing) return;
        if (!this.state.form.is_recurring && this.dueOdometerConflictMessage) return;

        const f = this.state.form;
        const recurringDays = this._toDays(f.recurring_interval_days, f.recurring_interval_unit);
        const notifyDays = this._toDays(f.notify_before_days, f.notify_before_unit);
        let dueDate = f.due_date || false;
        let dueOdometer = parseFloat(f.due_odometer) || 0;
        if (f.is_recurring) {
            const baseDate = f.last_expense_date || new Date().toISOString().slice(0, 10);
            if (recurringDays) {
                const d = new Date(baseDate + "T00:00:00");
                d.setDate(d.getDate() + recurringDays);
                dueDate = d.toISOString().slice(0, 10);
            }
            const interval = parseFloat(f.recurring_interval_odometer) || 0;
            const baseOdo = parseFloat(f.last_expense_odometer) || this.state.currentOdometer || 0;
            if (interval) dueOdometer = baseOdo + interval;
        }

        const vals = {
            vehicle_id: parseInt(f.vehicle_id),
            task_id: parseInt(f.task_id),
            is_recurring: f.is_recurring,
            recurring_interval_days: recurringDays,
            recurring_interval_odometer: parseFloat(f.recurring_interval_odometer) || 0,
            due_date: dueDate,
            due_odometer: dueOdometer,
            last_expense_date: f.last_expense_date || false,
            last_expense_odometer: parseFloat(f.last_expense_odometer) || 0,
            notify_before_days: notifyDays,
            notify_before_odometer: parseFloat(f.notify_before_odometer) || 0,
            notify_user_ids: [[6, 0, f.notify_user_ids || []]],
            notify_email_note: f.notify_email_note || false,
            auto_create_expense: f.is_recurring && f.auto_create_expense,
            expense_vendor: f.is_recurring && f.auto_create_expense ? (f.expense_vendor || false) : false,
            expense_cost: f.is_recurring && f.auto_create_expense ? (parseFloat(f.expense_cost) || 0) : 0,
            expense_transaction_type_id: f.is_recurring && f.auto_create_expense && f.expense_transaction_type_id ? parseInt(f.expense_transaction_type_id) : false,
            expense_card_number: f.is_recurring && f.auto_create_expense ? (f.expense_card_number || false) : false,
            expense_comments: f.is_recurring && f.auto_create_expense ? (f.expense_comments || false) : false,
        };
        const isNew = !this.state.resId;
        if (this.state.resId) {
            await this.orm.write("simply.fleet.vehicle.renewal", [this.state.resId], vals);
        } else {
            await this.orm.create("simply.fleet.vehicle.renewal", [vals]);
        }
        const closeNotif = this.notification.add(
            isNew ? "Vehicle Renewal added successfully" : "Vehicle Renewal updated successfully",
            { type: "success" }
        );
        setTimeout(closeNotif, 3000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_vehicle_renewals_shell" });
    }

    async onCancel() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_vehicle_renewals_shell" });
    }
}

registry.category("actions").add("sf_vehicle_renewal_form", SfVehicleRenewalFormView);
