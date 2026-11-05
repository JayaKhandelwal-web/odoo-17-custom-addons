/** @odoo-module **/

import { Component, useState, useRef, onWillStart, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};

let _lineSeq = 1;
let _batchLocSeq = 1;
let _batchCustomFieldSeq = 1;

const SF_CAL_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function sfCalYearOptions(centerYear) {
    const years = [];
    for (let y = centerYear - 5; y <= centerYear + 10; y++) years.push(y);
    return years;
}

/* Standalone Add/Edit Maintenance Reminder page (Simply Fleet reference
   look) — reached from the Maintenance Reminders list's "Add Reminder"
   button / row kebab "Edit". Replaces the old inline modal. */
class SfMaintenanceReminderFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_maintenance_reminder_form_root">
    <div class="sf-hdr">
        <button class="sf-mob-back-btn sf-mob-only" t-on-click="onCancel" aria-label="Back">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Reminder' : 'Add Reminder'"/></span>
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
            <span class="sf-mob-veh-name"><t t-esc="selectedVehicle ? selectedVehicle.name : 'Select asset'"/></span>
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

            <!-- Mobile-only "Add Service Task" bar — triggers the same
                 task dropdown/create-task flow as the desktop button
                 below (see .sf-tpl-select-wrap), just styled as a full
                 width call-to-action instead of a plain select field. -->
            <t t-if="!selectedTask">
                <div class="sf-mr-mob-add-task-btn sf-mob-only" t-att-class="!state.form.vehicle_id ? 'sf-mr-mob-add-task-btn-disabled' : ''" t-on-click="onToggleTaskDropdown">
                    <span>Add Service Task</span>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                </div>
            </t>
            <t t-else="">
                <div class="sf-mr-mob-task-display sf-mob-only">
                    <div class="sf-mr-mob-task-name-row">
                        <span class="sf-mr-mob-task-name"><t t-esc="selectedTask ? selectedTask.name : ''"/></span>
                        <button type="button" class="sf-mr-mob-change-task-btn" t-on-click="onToggleTaskDropdown">Change</button>
                    </div>
                    <span class="sf-mr-mob-last-service-label">Last service: <t t-esc="state.lastServiceFound and state.form.last_serviced_date ? state.form.last_serviced_date : '-'"/></span>
                </div>
            </t>

            <!-- Mobile-only Service Tasks bottom sheet — separate element
                 (not nested in .sf-tpl-select-wrap) so it isn't affected
                 by that wrap's desktop-only hiding; reuses the same
                 showTaskDropdown state and drag-to-expand handle as the
                 vehicle picker. -->
            <t t-if="state.showTaskDropdown">
                <div class="sf-dd-backdrop sf-mob-only" t-on-click="onToggleTaskDropdown"/>
                <div class="sf-dd-panel sf-mr-mob-task-sheet sf-mob-only" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                    <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                    <div class="sf-mr-mob-task-sheet-hdr">
                        <span class="sf-mr-mob-task-sheet-title">Service Tasks</span>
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
                                <div class="sf-mr-mob-task-item-sub">Last service: -</div>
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
                                <span><t t-esc="selectedVehicle ? selectedVehicle.name : 'Search assets'"/></span>
                            </button>
                            <t t-if="state.showVehicleDropdown">
                                <div class="sf-dd-panel" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                                    <div class="sf-dd-handle-wrap sf-mob-only" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                                    <div class="sf-dd-title sf-mob-only">All assets</div>
                                    <div class="sf-dd-search">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                        <input type="text" t-att-value="state.vehicleSearchText" t-on-input="onVehicleSearchInput" placeholder="name, make, model or lic" autofocus="autofocus"/>
                                        <label class="sf-dd-search-label sf-mob-only">name, make, model or lic</label>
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
                        <label class="sf-form-label">Service Task</label>
                        <div class="sf-tpl-select-wrap">
                            <button type="button" class="sf-form-select sf-tpl-select-btn" t-att-disabled="!state.form.vehicle_id" t-on-click="onToggleTaskDropdown">
                                <span><t t-esc="selectedTask ? selectedTask.name : 'Select or Create a Service Task'"/></span>
                            </button>
                            <t t-if="state.showTaskDropdown">
                                <div class="sf-tpl-dropdown sf-desktop-only">
                                    <div class="sf-tpl-dropdown-item sf-tpl-create-item" t-on-click="onOpenCreateTask">Create a new Service Task</div>
                                    <t t-if="state.tasks.length === 0">
                                        <div class="sf-tpl-dropdown-empty">No options</div>
                                    </t>
                                    <t t-foreach="state.tasks" t-as="tk" t-key="tk.id">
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
                <div class="sf-required-msg">Asset and Service Task are required</div>
            </t>

            <t t-if="state.form.vehicle_id and state.form.task_id">
                <t t-if="state.form.is_recurring">
                    <div class="sf-mr-current-odo sf-desktop-only">
                        <div class="sf-form-label">Current Odometer Reading</div>
                        <div class="sf-mr-current-odo-value"><t t-esc="Math.round(state.currentOdometer)"/> Km</div>
                    </div>

                    <div class="sf-mr-schedule-hint sf-desktop-only">
                        <t t-if="state.lastServiceFound">
                            Last service found on <t t-esc="state.form.last_serviced_date"/> at <t t-esc="Math.round(state.form.last_serviced_odometer)"/> Km. The service schedule below will be generated from that record.
                        </t>
                        <t t-else="">
                            We found no service record for this service task. As a result, the service schedule will be generated assuming that no previous service has been performed for this task. If you would like to adjust the mileage or date in the schedule, you can do so in the Schedule Preview.
                        </t>
                    </div>

                    <div class="sf-mr-section-title sf-desktop-only">Service Interval</div>
                    <div class="sf-form-label sf-desktop-only">Service every</div>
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

                    <label class="sf-mf-checkbox-row2 sf-mr-checkbox-row sf-desktop-only">
                        <input type="checkbox" t-att-checked="state.form.auto_create_work_order" t-on-change="(ev) => state.form.auto_create_work_order = ev.target.checked"/>
                        Automatically create work order(s) when service is due
                    </label>

                    <t t-if="state.form.auto_create_work_order">
                        <div class="sf-form-field sf-mr-wo-field sf-desktop-only">
                            <button type="button" class="sf-mr-technician-btn" t-on-click="onOpenTechnicianModal">
                                <span><t t-esc="selectedTechnician ? selectedTechnician.name : 'Select Technician'"/></span>
                            </button>
                        </div>

                        <div class="sf-form-field sf-mr-wo-field sf-desktop-only">
                            <label class="sf-form-label">Priority</label>
                            <select class="sf-form-select sf-mr-priority-select" t-on-change="(ev) => state.form.work_order_priority = ev.target.value">
                                <option value="" t-att-selected="!state.form.work_order_priority">Select Priority</option>
                                <option value="low" t-att-selected="state.form.work_order_priority === 'low'">Low</option>
                                <option value="medium" t-att-selected="state.form.work_order_priority === 'medium'">Medium</option>
                                <option value="high" t-att-selected="state.form.work_order_priority === 'high'">High</option>
                            </select>
                        </div>

                        <div class="sf-form-field sf-desktop-only">
                            <label class="sf-form-label">Instructions for the Work Order</label>
                            <textarea class="sf-form-textarea" placeholder="Instructions for the Work Order" t-on-input="(ev) => state.form.work_order_instructions = ev.target.value"><t t-esc="state.form.work_order_instructions"/></textarea>
                        </div>
                    </t>

                    <div class="sf-mr-section-title sf-mr-section-title-with-badge sf-desktop-only">
                        Notification Settings
                        <span class="sf-mr-info-badge">i</span>
                    </div>
                    <div class="sf-mr-schedule-hint sf-desktop-only">Notifications will be sent on the mobile app and via email (this is a paid feature)</div>

                    <div class="sf-form-label sf-desktop-only">Notify me</div>
                    <div class="sf-mr-interval-row sf-desktop-only">
                        <div class="sf-mr-interval-field">
                            <input class="sf-form-input" type="number" placeholder="Odometer" t-att-value="state.form.notify_before_odometer" t-on-input="(ev) => state.form.notify_before_odometer = ev.target.value"/>
                            <span class="sf-mr-interval-suffix">Km</span>
                        </div>
                        <span class="sf-mr-interval-or">or</span>
                        <div class="sf-input-suffix-wrap sf-input-suffix-wrap-select sf-mr-duration-field">
                            <input class="sf-form-input" type="number" placeholder="Duration" t-att-value="state.form.notify_before_days" t-on-input="(ev) => state.form.notify_before_days = ev.target.value"/>
                            <select class="sf-qty-unit-select sf-mr-duration-select" t-on-change="(ev) => state.form.notify_before_unit = ev.target.value">
                                <option value="days" t-att-selected="state.form.notify_before_unit === 'days'">Days</option>
                                <option value="weeks" t-att-selected="state.form.notify_before_unit === 'weeks'">Weeks</option>
                                <option value="months" t-att-selected="state.form.notify_before_unit === 'months'">Months</option>
                                <option value="years" t-att-selected="state.form.notify_before_unit === 'years'">Years</option>
                            </select>
                        </div>
                        <span class="sf-mr-interval-whichever">before service schedule</span>
                    </div>

                    <div class="sf-form-field sf-desktop-only">
                        <label class="sf-form-label">Send notification to</label>
                        <button type="button" class="sf-form-select sf-tpl-select-btn" disabled="disabled">
                            <span>Notification Recipients</span>
                        </button>
                    </div>

                    <div class="sf-form-field sf-desktop-only">
                        <label class="sf-form-label">Notification Email Preview</label>
                        <textarea class="sf-form-input sf-mr-email-preview" placeholder="Any instructions to be added in the notification email (optional)"></textarea>
                    </div>

                    <!-- Mobile-only — a condensed single-column version:
                         "Duration" method dropdowns replace desktop's dual
                         Odometer/Duration "whichever comes first" fields,
                         and the work-order section is dropped entirely. -->
                    <div class="sf-mr-section-title sf-mob-only">Service Interval</div>
                    <div class="sf-form-label sf-mob-only">Service Every</div>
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
                                        <div class="sf-mr-dd-item" t-on-click="() => this.onSelectDurationUnit('days')">Days</div>
                                        <div class="sf-mr-dd-item" t-on-click="() => this.onSelectDurationUnit('weeks')">Weeks</div>
                                        <div class="sf-mr-dd-item" t-on-click="() => this.onSelectDurationUnit('months')">Months</div>
                                        <div class="sf-mr-dd-item" t-on-click="() => this.onSelectDurationUnit('years')">Years</div>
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
                                        <div class="sf-mr-dd-item" t-on-click="() => this.onSelectNotifyDurationUnit('days')">Days</div>
                                        <div class="sf-mr-dd-item" t-on-click="() => this.onSelectNotifyDurationUnit('weeks')">Weeks</div>
                                        <div class="sf-mr-dd-item" t-on-click="() => this.onSelectNotifyDurationUnit('months')">Months</div>
                                        <div class="sf-mr-dd-item" t-on-click="() => this.onSelectNotifyDurationUnit('years')">Years</div>
                                    </div>
                                </t>
                            </div>
                        </div>
                    </div>
                    <div class="sf-mr-mob-before-note sf-mob-only">before service schedule</div>

                    <div class="sf-form-label sf-mob-only">Send notification to</div>
                    <div class="sf-form-field sf-mr-mob-email-row sf-mob-only">
                        <input class="sf-form-input" type="text" placeholder="Email Recipients" disabled="disabled"/>
                        <a class="sf-mr-mob-email-add">Add</a>
                    </div>

                    <div class="sf-form-label sf-mob-only">Instructions for notification email</div>
                    <div class="sf-form-field sf-mob-only">
                        <textarea class="sf-form-textarea" rows="2" placeholder="Email Instructions" disabled="disabled"></textarea>
                    </div>
                </t>
                <t t-else="">
                    <div class="sf-mr-section-title">Service On</div>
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

                    <label class="sf-mf-checkbox-row2 sf-mr-checkbox-row">
                        <input type="checkbox" t-att-checked="state.form.auto_create_work_order" t-on-change="(ev) => state.form.auto_create_work_order = ev.target.checked"/>
                        Automatically create work order(s) when service is due
                    </label>

                    <t t-if="state.form.auto_create_work_order">
                        <div class="sf-form-field sf-mr-wo-field">
                            <button type="button" class="sf-mr-technician-btn" t-on-click="onOpenTechnicianModal">
                                <span><t t-esc="selectedTechnician ? selectedTechnician.name : 'Select Technician'"/></span>
                            </button>
                        </div>

                        <div class="sf-form-field sf-mr-wo-field">
                            <label class="sf-form-label">Priority</label>
                            <select class="sf-form-select sf-mr-priority-select" t-on-change="(ev) => state.form.work_order_priority = ev.target.value">
                                <option value="" t-att-selected="!state.form.work_order_priority">Select Priority</option>
                                <option value="low" t-att-selected="state.form.work_order_priority === 'low'">Low</option>
                                <option value="medium" t-att-selected="state.form.work_order_priority === 'medium'">Medium</option>
                                <option value="high" t-att-selected="state.form.work_order_priority === 'high'">High</option>
                            </select>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Instructions for the Work Order</label>
                            <textarea class="sf-form-textarea" placeholder="Instructions for the Work Order" t-on-input="(ev) => state.form.work_order_instructions = ev.target.value"><t t-esc="state.form.work_order_instructions"/></textarea>
                        </div>
                    </t>

                    <div class="sf-mr-section-title sf-mr-section-title-with-badge">
                        Notification Settings
                        <span class="sf-mr-info-badge">i</span>
                    </div>
                    <div class="sf-mr-schedule-hint">Notifications will be sent on the mobile app and via email (this is a paid feature)</div>

                    <div class="sf-form-label">Notify me</div>
                    <div class="sf-mr-interval-row">
                        <div class="sf-mr-interval-field">
                            <input class="sf-form-input" type="number" placeholder="Odometer" t-att-value="state.form.notify_before_odometer" t-on-input="(ev) => state.form.notify_before_odometer = ev.target.value"/>
                            <span class="sf-mr-interval-suffix">Km</span>
                        </div>
                        <span class="sf-mr-interval-or">or</span>
                        <div class="sf-input-suffix-wrap sf-input-suffix-wrap-select sf-mr-duration-field">
                            <input class="sf-form-input" type="number" placeholder="Duration" t-att-value="state.form.notify_before_days" t-on-input="(ev) => state.form.notify_before_days = ev.target.value"/>
                            <select class="sf-qty-unit-select sf-mr-duration-select" t-on-change="(ev) => state.form.notify_before_unit = ev.target.value">
                                <option value="days" t-att-selected="state.form.notify_before_unit === 'days'">Days</option>
                                <option value="weeks" t-att-selected="state.form.notify_before_unit === 'weeks'">Weeks</option>
                                <option value="months" t-att-selected="state.form.notify_before_unit === 'months'">Months</option>
                                <option value="years" t-att-selected="state.form.notify_before_unit === 'years'">Years</option>
                            </select>
                        </div>
                        <span class="sf-mr-interval-whichever">before service schedule</span>
                    </div>

                    <div class="sf-form-field">
                        <label class="sf-form-label">Send notification to</label>
                        <button type="button" class="sf-form-select sf-tpl-select-btn" disabled="disabled">
                            <span>Notification Recipients</span>
                        </button>
                    </div>

                    <div class="sf-form-field">
                        <label class="sf-form-label">Notification Email Preview</label>
                        <textarea class="sf-form-input sf-mr-email-preview" placeholder="Any instructions to be added in the notification email (optional)"></textarea>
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
                    <div class="sf-mr-schedule-preview-subtitle sf-mob-only">Next 5 services due on</div>
                    <div class="sf-mr-schedule-list sf-mob-only">
                        <t t-foreach="scheduleItems" t-as="item" t-key="item.n">
                            <div class="sf-mr-schedule-item">
                                <span><t t-esc="scheduleItemText(item)"/></span>
                            </div>
                        </t>
                    </div>
                </t>
                <t t-elif="!state.form.is_recurring and oneTimeScheduleText">
                    <div class="sf-mr-schedule-preview-subtitle sf-mob-only">Next service due on</div>
                    <div class="sf-mr-schedule-list sf-mob-only">
                        <div class="sf-mr-schedule-item">
                            <span><t t-esc="oneTimeScheduleText"/></span>
                        </div>
                    </div>
                </t>
                <t t-else="">
                    <div class="sf-mr-schedule-preview-hint sf-mob-only">
                        <t t-if="state.form.is_recurring">Schedule Preview will be available once Schedule Interval is defined.</t>
                        <t t-else="">Schedule Preview will be available once Service On is defined.</t>
                    </div>
                </t>
            </t>
        </div>

        <t t-if="state.form.vehicle_id and state.form.task_id">
            <div class="sf-mr-schedule-preview">
                <div class="sf-mr-schedule-preview-title">Schedule Preview</div>
                <t t-if="state.form.is_recurring and scheduleItems.length">
                    <div class="sf-mr-schedule-preview-hint">Schedule is calculated based on current odometer reading and the service interval. If you would like to adjust the mileage or date in the schedule, you can do so by editing the record below. The following intervals will be automatically updated.</div>
                    <div class="sf-mr-schedule-preview-subtitle">Next 5 services due on</div>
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
                    <div class="sf-mr-schedule-preview-footnote">Reminders will continue automatically beyond this, based on the set interval.</div>
                </t>
                <t t-elif="!state.form.is_recurring and oneTimeScheduleText">
                    <div class="sf-mr-schedule-preview-subtitle">Next service due on</div>
                    <div class="sf-mr-schedule-list">
                        <div class="sf-mr-schedule-item">
                            <span><t t-esc="oneTimeScheduleText"/></span>
                        </div>
                    </div>
                </t>
                <t t-else="">
                    <div class="sf-mr-schedule-preview-hint">
                        <t t-if="state.form.is_recurring">Schedule Preview will be available once Schedule Interval is defined.</t>
                        <t t-else="">Schedule Preview will be available once Service On is defined.</t>
                    </div>
                </t>
            </div>
        </t>
        </div>
    </t>

    <!-- ═══════════════ EDIT NEXT SERVICE DUE MODAL ═══════════════ -->
    <t t-if="state.showScheduleEditModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseScheduleEdit">
            <div class="sf-add-category-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Next service due on</span>
                    <button class="sf-mf-close" t-on-click="onCloseScheduleEdit">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-schedule-edit-row">
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" type="number" t-att-value="state.scheduleOverride.odometer" t-on-input="(ev) => state.scheduleOverride.odometer = ev.target.value"/>
                            <span class="sf-input-suffix">Km</span>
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

    <!-- ═══════════════ SELECT TECHNICIAN MODAL ═══════════════ -->
    <t t-if="state.showTechnicianModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseTechnicianModal">
            <div class="sf-line-parts-modal sf-technician-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Select Technician</span>
                    <button class="sf-mf-close" t-on-click="onCloseTechnicianModal">&#10005;</button>
                </div>
                <div class="sf-task-picker-body">
                    <table class="sf-line-parts-tbl">
                        <thead>
                            <tr>
                                <th>Name</th>
                                <th>Rate/Hour</th>
                                <th>Working Days</th>
                                <th>Working Hours</th>
                            </tr>
                        </thead>
                        <tbody>
                            <t t-if="state.technicians.length === 0">
                                <tr><td colspan="4" class="sf-line-parts-empty">No Records</td></tr>
                            </t>
                            <t t-foreach="state.technicians" t-as="u" t-key="u.id">
                                <tr t-att-class="isSel(u.id, state.technicianModalSelectedId) ? 'sf-tech-row-selected' : ''" t-on-click="() => this.onSelectTechnicianRow(u.id)">
                                    <td><t t-esc="u.name"/></td>
                                    <td>&#8212;</td>
                                    <td>&#8212;</td>
                                    <td>&#8212;</td>
                                </tr>
                            </t>
                        </tbody>
                    </table>
                </div>
                <div class="sf-technician-modal-footer">
                    <button class="sf-save-btn" t-on-click="onConfirmTechnician">Select</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ CREATE SERVICE TASK MODAL ═══════════════ -->
    <t t-if="state.showAddTaskModal">
        <div class="sf-tpl-modal-overlay sf-desktop-only" t-on-click="onCloseCreateTask">
            <div class="sf-task-modal" t-on-click.stop="onTaskModalClick">
                <div class="sf-task-modal-hdr">
                    <span>Add Service Task</span>
                    <button class="sf-mf-close" t-on-click="onCloseCreateTask">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-grid">
                        <div class="sf-form-col">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Service task name</label>
                                <input t-attf-class="sf-form-input{{ state.attemptedSaveTask and !state.newTask.name ? ' sf-input-invalid' : '' }}" type="text" placeholder="Service task name" t-att-value="state.newTask.name" t-on-input="(ev) => state.newTask.name = ev.target.value"/>
                                <t t-if="state.attemptedSaveTask and !state.newTask.name">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>
                        </div>
                        <div class="sf-form-col">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Service Task Category <span class="sf-standalone-new-badge">NEW</span></label>
                                <div class="sf-tpl-select-wrap sf-part-category-wrap">
                                    <div class="sf-cat-search-wrap">
                                        <input type="text" class="sf-form-input sf-cat-search-input"
                                               placeholder="Select or Create a Category"
                                               t-att-value="state.categorySearchText"
                                               t-on-focus="onFocusCategorySearch"
                                               t-on-input="onCategorySearchInput"/>
                                        <t t-if="state.newTask.categoryId">
                                            <span class="sf-cat-clear-btn" t-on-click.stop="onClearTaskCategory">&#10005;</span>
                                        </t>
                                        <svg class="sf-cat-chevron" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                                    </div>
                                    <t t-if="state.showTaskCategoryDropdown">
                                        <div class="sf-tpl-dropdown">
                                            <div class="sf-tpl-dropdown-item sf-tpl-create-item" t-on-click="onOpenAddTaskCategoryModal">Create a new Service Task Category</div>
                                            <t t-if="filteredTaskCategories.length === 0">
                                                <div class="sf-tpl-dropdown-empty">No options</div>
                                            </t>
                                            <t t-foreach="filteredTaskCategories" t-as="c" t-key="c.id">
                                                <div class="sf-tpl-dropdown-item" t-att-class="isSel(c.id, state.newTask.categoryId) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectTaskCategory(c)">
                                                    <span><t t-esc="c.name"/></span>
                                                    <svg class="sf-dd-item-edit-icon" t-on-click.stop="() => this.onOpenEditCategory(c)" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                                                </div>
                                            </t>
                                        </div>
                                    </t>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="sf-form-field">
                        <label class="sf-form-label">Comments</label>
                        <input class="sf-form-input" type="text" placeholder="Comments" t-att-value="state.newTask.comments" t-on-input="(ev) => state.newTask.comments = ev.target.value"/>
                    </div>

                    <div class="sf-task-parts-box">
                        <div class="sf-task-parts-hint">These will be suggested as defaults when this task is used in a work order.</div>
                        <div class="sf-form-label">Suggested Parts</div>
                        <t t-if="state.newTask.parts.length === 0">
                            <div class="sf-tpl-lib-empty">No parts added yet.</div>
                        </t>
                        <t t-else="">
                            <table class="sf-task-parts-table">
                                <thead>
                                    <tr>
                                        <th>PART NAME</th>
                                        <th>PART #</th>
                                        <th></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <t t-foreach="state.newTask.parts" t-as="part" t-key="part.key">
                                        <tr>
                                            <td><t t-esc="this.productNameById(part.product_id)"/></td>
                                            <td class="sf-task-parts-table-code"><t t-esc="this.productCodeById(part.product_id) || '—'"/></td>
                                            <td class="sf-task-parts-table-remove">
                                                <button type="button" class="sf-task-remove-btn" t-on-click="() => this.onRemovePart(part)">&#10005;</button>
                                            </td>
                                        </tr>
                                    </t>
                                </tbody>
                            </table>
                        </t>
                        <a class="sf-tpl-new-task-link sf-task-select-part-link" t-on-click="onOpenTaskPartsModal">+ Add Suggested Parts</a>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Est. Labor Time</label>
                            <div class="sf-labor-time-row">
                                <select class="sf-form-select" t-on-change="(ev) => state.newTask.hours = ev.target.value">
                                    <t t-foreach="hourOptions" t-as="h" t-key="h">
                                        <option t-att-value="h" t-att-selected="h === state.newTask.hours"><t t-esc="h"/></option>
                                    </t>
                                </select>
                                <span>hrs</span>
                                <select class="sf-form-select" t-on-change="(ev) => state.newTask.minutes = ev.target.value">
                                    <t t-foreach="minuteOptions" t-as="m" t-key="m">
                                        <option t-att-value="m" t-att-selected="m === state.newTask.minutes"><t t-esc="m"/></option>
                                    </t>
                                </select>
                                <span>min</span>
                            </div>
                        </div>
                    </div>

                    <label class="sf-mf-checkbox-row2">
                        <input type="checkbox" t-att-checked="state.newTask.is_recurring" t-att-disabled="state.form.is_recurring" t-on-change="(ev) => state.newTask.is_recurring = ev.target.checked"/>
                        Recurring task
                    </label>
                    <div class="sf-task-recurring-hint">Recurring reminders can only be set for recurring service tasks</div>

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

        <!-- Mobile-only — a dedicated simple modal (same recipe as the
             Expense form's "Create New Expense Task" sheet) instead of
             reusing/hiding pieces of the desktop modal above, which was
             fragile and kept showing both versions stacked together. -->
        <div class="sf-tpl-modal-overlay sf-mob-only" t-on-click="onCloseCreateTask">
            <div class="sf-task-modal" t-on-click.stop="onTaskModalClick">
                <div class="sf-task-modal-hdr">
                    <span>Service Task</span>
                    <button class="sf-mf-close" t-on-click="onCloseCreateTask">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field sf-floating-field">
                        <input t-attf-class="sf-form-input{{ state.attemptedSaveTask and !state.newTask.name ? ' sf-input-invalid' : '' }}" type="text" placeholder="Service task name" t-att-value="state.newTask.name" t-on-input="(ev) => state.newTask.name = ev.target.value"/>
                        <t t-if="state.attemptedSaveTask and !state.newTask.name">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>

                    <label class="sf-mf-checkbox-row2">
                        <input type="checkbox" t-att-checked="state.newTask.is_recurring" t-att-disabled="state.form.is_recurring" t-on-change="(ev) => state.newTask.is_recurring = ev.target.checked"/>
                        Recurring task
                    </label>

                    <label class="sf-mf-checkbox-row2">
                        <input type="checkbox" t-att-checked="state.newTask.apply_to_all" t-on-change="(ev) => state.newTask.apply_to_all = ev.target.checked"/>
                        Apply to all assets
                    </label>

                    <div class="sf-form-field sf-floating-field">
                        <textarea class="sf-form-textarea" rows="3" placeholder="Comments" t-on-input="(ev) => state.newTask.comments = ev.target.value"><t t-esc="state.newTask.comments"/></textarea>
                    </div>

                    <div class="sf-task-recurring-hint">* You can set reminders for recurring tasks only</div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-cancel-btn" t-on-click="onCloseCreateTask">Cancel</button>
                    <button class="sf-save-btn" t-on-click="onSaveNewTask">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ SELECT SUGGESTED PARTS MODAL ═══════════════ -->
    <t t-if="state.showTaskPartsModal">
        <div class="sf-tpl-modal-overlay">
            <div class="sf-line-parts-modal">
                <div class="sf-task-modal-hdr">
                    <span>Select Suggested Parts from Inventory</span>
                    <div class="sf-hdr-right">
                        <button type="button" class="sf-save-btn" t-on-click="onOpenAddPartModal">Add Part</button>
                        <button class="sf-mf-close" t-on-click="onCloseTaskPartsModal">&#10005;</button>
                    </div>
                </div>
                <div class="sf-task-picker-body">
                    <input class="sf-form-input" placeholder="Search Parts"
                           t-att-value="state.taskPartsSearch" t-on-input="(ev) => state.taskPartsSearch = ev.target.value"/>
                    <table class="sf-line-parts-tbl">
                        <thead>
                            <tr>
                                <th style="width:32px"></th>
                                <th>Part Name</th>
                                <th>Part #</th>
                            </tr>
                        </thead>
                        <tbody>
                            <t t-if="filteredTaskParts.length === 0">
                                <tr><td colspan="3" class="sf-line-parts-empty">No Records</td></tr>
                            </t>
                            <t t-foreach="filteredTaskParts" t-as="p" t-key="p.id">
                                <tr>
                                    <td><input type="checkbox" t-att-checked="state.taskPartsSelected.includes(p.id)" t-on-change="() => this.onToggleTaskPartSelect(p.id)"/></td>
                                    <td><t t-esc="p.name"/></td>
                                    <td><t t-esc="p.default_code || '—'"/></td>
                                </tr>
                            </t>
                        </tbody>
                    </table>
                </div>
                <div class="sf-task-parts-select-footer">
                    <span>Select one or more parts to suggest for this task.</span>
                    <div class="sf-hdr-right">
                        <button class="sf-cancel-btn" t-on-click="onCloseTaskPartsModal">Cancel</button>
                        <button class="sf-save-btn" t-on-click="onConfirmTaskParts">Submit</button>
                    </div>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ ADD PART MODAL ═══════════════ -->
    <t t-if="state.showAddPartModal">
        <div class="sf-tpl-modal-overlay">
            <div class="sf-add-part-modal">
                <div class="sf-task-modal-hdr">
                    <span>Add Part</span>
                    <button class="sf-mf-close" t-on-click="onCloseAddPartModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-add-part-body">
                    <div class="sf-add-part-photo">
                        <div class="sf-add-part-photo-circle" t-on-click="onClickPartPhoto">
                            <t t-if="state.newPart.photo">
                                <img t-att-src="state.newPart.photo" class="sf-add-part-photo-img"/>
                            </t>
                            <t t-else="">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                <span>Upload Photo</span>
                            </t>
                        </div>
                        <input type="file" accept="image/*" class="sf-add-part-photo-input" t-ref="partPhotoInput" t-on-change="onPartPhotoChange"/>
                    </div>
                    <div class="sf-add-part-fields">
                        <div class="sf-form-field">
                            <label class="sf-form-label">Part Category</label>
                            <div class="sf-tpl-select-wrap sf-part-category-wrap">
                                <button type="button" class="sf-form-select sf-tpl-select-btn" t-on-click="onTogglePartCategoryDropdown">
                                    <span><t t-esc="state.newPart.category_name || 'Select or Create a Part Category'"/></span>
                                </button>
                                <t t-if="state.showPartCategoryDropdown">
                                    <div class="sf-tpl-dropdown">
                                        <div class="sf-tpl-dropdown-item sf-tpl-create-item" t-on-click="onOpenAddPartCategoryModal">Create a new Part Category</div>
                                        <t t-if="state.partCategories.length === 0">
                                            <div class="sf-tpl-dropdown-empty">No options</div>
                                        </t>
                                        <t t-foreach="state.partCategories" t-as="cat" t-key="cat.id">
                                            <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectPartCategory(cat)">
                                                <span><t t-esc="cat.name"/></span>
                                            </div>
                                        </t>
                                    </div>
                                </t>
                            </div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Part Name</label>
                            <input t-attf-class="sf-form-input{{ state.attemptedSavePart and !state.newPart.name ? ' sf-input-invalid' : '' }}" type="text" placeholder="Part Name" t-att-value="state.newPart.name" t-on-input="(ev) => state.newPart.name = ev.target.value"/>
                            <t t-if="state.attemptedSavePart and !state.newPart.name">
                                <div class="sf-required-msg">Part Name is required</div>
                            </t>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Part #</label>
                            <input class="sf-form-input" type="text" placeholder="Part #" t-att-value="state.newPart.default_code" t-on-input="(ev) => state.newPart.default_code = ev.target.value"/>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">UPC/Barcode</label>
                            <input class="sf-form-input" type="text" placeholder="UPC/Barcode"/>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Assigned Assets</label>
                            <div class="sf-tpl-select-wrap sf-part-category-wrap">
                                <button type="button" class="sf-form-select sf-tpl-select-btn" t-on-click="onToggleAssignedAssetsDropdown">
                                    <span><t t-esc="assignedAssetName"/></span>
                                </button>
                                <t t-if="state.showAssignedAssetsDropdown">
                                    <div class="sf-tpl-dropdown">
                                        <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectAssignedAsset(false)">
                                            <span>Assigned to all assets</span>
                                        </div>
                                        <t t-foreach="state.vehicles" t-as="v" t-key="v.id">
                                            <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectAssignedAsset(v.id)">
                                                <span><t t-esc="v.name"/></span>
                                            </div>
                                        </t>
                                    </div>
                                </t>
                            </div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Notes</label>
                            <input class="sf-form-input" type="text" placeholder="Notes"/>
                        </div>
                    </div>
                    </div>
                <div class="sf-add-part-batch-row">
                    <a class="sf-tpl-new-task-link sf-add-part-batch-link" t-on-click="onToggleAddPartBatch">
                        <svg t-att-class="state.showAddPartBatch ? 'sf-tpl-lib-group-arrow sf-tpl-lib-group-arrow-open' : 'sf-tpl-lib-group-arrow'" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>
                        <span class="sf-add-part-batch-title">Add Batch</span>
                        <span class="sf-add-part-batch-sub">(I have this part in stock)</span>
                    </a>
                </div>
                <t t-if="state.showAddPartBatch">
                    <div class="sf-add-part-batch-body">
                        <div class="sf-add-part-batch-hint">Add batch details if you already have this part in stock. This will create an inventory entry with the purchase and location information below.</div>

                        <div class="sf-batch-row">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Purchase Date</label>
                                <div class="sf-cal-wrap">
                                    <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onTogglePurchaseDateCalendar">
                                        <span t-att-class="state.newPart.batch.purchaseDate ? '' : 'sf-cal-placeholder'"><t t-esc="purchaseDateCalendarDisplay || 'Date'"/></span>
                                        <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                    </button>
                                    <t t-if="state.showPurchaseDateCalendar">
                                        <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                            <div class="sf-cal-header">
                                                <span class="sf-cal-title"><t t-esc="purchaseDateCalendarLabel"/></span>
                                                <button type="button" class="sf-cal-nav" t-on-click="onPurchaseDateCalendarNextMonth">&#8250;</button>
                                            </div>
                                            <div class="sf-cal-dropdown-row">
                                                <select class="sf-cal-select" t-on-change="onPurchaseDateCalendarMonthSelect">
                                                    <t t-foreach="purchaseDateCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                                        <option t-att-value="mo.value" t-att-selected="mo.value === state.purchaseDateCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                                    </t>
                                                </select>
                                                <select class="sf-cal-select" t-on-change="onPurchaseDateCalendarYearSelect">
                                                    <t t-foreach="purchaseDateCalendarYearOptions" t-as="yr" t-key="yr">
                                                        <option t-att-value="yr" t-att-selected="yr === state.purchaseDateCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                                    </t>
                                                </select>
                                            </div>
                                            <div class="sf-cal-weekdays">
                                                <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                            </div>
                                            <div class="sf-cal-grid">
                                                <t t-foreach="purchaseDateCalendarDays" t-as="c" t-key="c_index">
                                                    <button type="button"
                                                            t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.newPart.batch.purchaseDate ? ' sf-cal-day-selected' : '')"
                                                            t-att-disabled="c.muted"
                                                            t-on-click="() => this.onSelectPurchaseDate(c.iso)">
                                                        <t t-esc="c.day"/>
                                                    </button>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Vendor</label>
                                <input class="sf-form-input" type="text" placeholder="Vendor" t-att-value="state.newPart.batch.vendor" t-on-input="(ev) => state.newPart.batch.vendor = ev.target.value"/>
                            </div>
                        </div>

                        <div class="sf-batch-row">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Warehouse Location</label>
                                <div class="sf-tpl-select-wrap sf-part-category-wrap">
                                    <button type="button" class="sf-form-select sf-tpl-select-btn" t-on-click="onToggleBatchLocationDropdown">
                                        <span><t t-esc="state.newPart.batch.locationName || 'Select or Create a Location'"/></span>
                                    </button>
                                    <t t-if="state.showBatchLocationDropdown">
                                        <div class="sf-tpl-dropdown">
                                            <div class="sf-tpl-dropdown-item sf-tpl-create-item" t-on-click="onOpenAddBatchLocationModal">Create a new Location</div>
                                            <t t-if="state.batchLocations.length === 0">
                                                <div class="sf-tpl-dropdown-empty">No options</div>
                                            </t>
                                            <t t-foreach="state.batchLocations" t-as="loc" t-key="loc.id">
                                                <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectBatchLocation(loc)">
                                                    <span><t t-esc="loc.name"/></span>
                                                </div>
                                            </t>
                                        </div>
                                    </t>
                                </div>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Store Room</label>
                                <input class="sf-form-input" type="text" placeholder="Store Room" t-att-value="state.newPart.batch.storeRoom" t-on-input="(ev) => state.newPart.batch.storeRoom = ev.target.value"/>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Rack #</label>
                                <input class="sf-form-input" type="text" placeholder="Rack #" t-att-value="state.newPart.batch.rackNo" t-on-input="(ev) => state.newPart.batch.rackNo = ev.target.value"/>
                            </div>
                        </div>

                        <t t-if="state.newPart.batch.customFields.length">
                            <div class="sf-form-label">Custom Fields</div>
                            <t t-foreach="state.newPart.batch.customFields" t-as="cf" t-key="cf.key">
                                <div class="sf-custom-field-row">
                                    <div class="sf-form-field">
                                        <label class="sf-form-label">Detail Title</label>
                                        <input class="sf-form-input" type="text" t-att-value="cf.title" t-on-input="(ev) => cf.title = ev.target.value"/>
                                    </div>
                                    <div class="sf-form-field">
                                        <label class="sf-form-label">Detail</label>
                                        <input class="sf-form-input" type="text" t-att-value="cf.detail" t-on-input="(ev) => cf.detail = ev.target.value"/>
                                    </div>
                                    <span class="sf-custom-field-remove" t-on-click="() => this.onRemoveCustomField(cf.key)">&#10005;</span>
                                </div>
                            </t>
                        </t>
                        <button type="button" class="sf-cancel-btn sf-add-fields-btn" t-on-click="onAddCustomField">+ Add Fields</button>

                        <div class="sf-batch-row">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Purchase Quantity</label>
                                <input class="sf-form-input" type="number" placeholder="Purchase Quantity" t-att-value="state.newPart.batch.quantity" t-on-input="(ev) => state.newPart.batch.quantity = ev.target.value"/>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Cost/unit</label>
                                <input class="sf-form-input" type="number" placeholder="Cost/unit" t-att-value="state.newPart.batch.costPerUnit" t-on-input="(ev) => state.newPart.batch.costPerUnit = ev.target.value"/>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Purchase Cost</label>
                                <input class="sf-form-input" type="number" placeholder="Purchase Cost" t-att-value="state.newPart.batch.purchaseCost" t-on-input="(ev) => state.newPart.batch.purchaseCost = ev.target.value"/>
                            </div>
                        </div>

                        <div class="sf-batch-row sf-batch-row-stacked">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Discount</label>
                                <input class="sf-form-input" type="number" placeholder="Discount" t-att-value="state.newPart.batch.discount" t-on-input="(ev) => state.newPart.batch.discount = ev.target.value"/>
                            </div>
                        </div>
                        <div class="sf-batch-row sf-batch-row-stacked">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Tax</label>
                                <input class="sf-form-input" type="number" placeholder="Tax" t-att-value="state.newPart.batch.tax" t-on-input="(ev) => state.newPart.batch.tax = ev.target.value"/>
                            </div>
                        </div>

                        <div class="sf-batch-grand-total">
                            <span>Grand Total</span>
                            <span><t t-esc="batchGrandTotalDisplay"/></span>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Comments</label>
                            <input class="sf-form-input" type="text" placeholder="Comments" t-att-value="state.newPart.batch.comments" t-on-input="(ev) => state.newPart.batch.comments = ev.target.value"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Attachments</label>
                            <div class="sf-attach-dropzone"
                                 t-on-dragover.prevent="() => {}"
                                 t-on-drop.prevent="onBatchAttachmentDrop"
                                 t-on-click="onClickBatchAttachmentZone">
                                <span>Drag &amp; drop your files here <a class="sf-attach-browse-link" t-on-click.stop="onClickBatchAttachmentZone">or click to select file</a></span>
                            </div>
                            <input type="file" multiple="multiple" class="sf-attach-file-input" t-ref="batchAttachmentInput" t-on-change="onBatchAttachmentFileChange" style="display:none;"/>
                            <t t-if="state.newPart.batch.attachments.length">
                                <div class="sf-attach-list">
                                    <t t-foreach="state.newPart.batch.attachments" t-as="att" t-key="att.key">
                                        <div class="sf-attach-item">
                                            <span class="sf-attach-item-name"><t t-esc="att.name"/></span>
                                            <span class="sf-attach-item-remove" t-on-click="() => this.onRemoveBatchAttachment(att.key)">&#10005;</span>
                                        </div>
                                    </t>
                                </div>
                            </t>
                        </div>
                    </div>
                </t>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveNewPart">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ ADD PART CATEGORY MODAL ═══════════════ -->
    <t t-if="state.showAddPartCategoryModal">
        <div class="sf-tpl-modal-overlay">
            <div class="sf-add-category-modal">
                <div class="sf-task-modal-hdr">
                    <span>Add Part Category</span>
                    <button class="sf-mf-close" t-on-click="onCloseAddPartCategoryModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Part Category</label>
                        <input class="sf-form-input" type="text" placeholder="Part Category" t-att-value="state.newPartCategoryName" t-on-input="(ev) => state.newPartCategoryName = ev.target.value"/>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveNewPartCategory">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ ADD WAREHOUSE LOCATION MODAL ═══════════════ -->
    <t t-if="state.showAddBatchLocationModal">
        <div class="sf-tpl-modal-overlay">
            <div class="sf-add-category-modal">
                <div class="sf-task-modal-hdr">
                    <span>Add Location</span>
                    <button class="sf-mf-close" t-on-click="onCloseAddBatchLocationModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Warehouse Location</label>
                        <input class="sf-form-input" type="text" placeholder="Warehouse Location" t-att-value="state.newBatchLocationName" t-on-input="(ev) => state.newBatchLocationName = ev.target.value"/>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveNewBatchLocation">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ CREATE SERVICE TASK CATEGORY MODAL ═══════════════ -->
    <t t-if="state.showAddTaskCategoryModal">
        <div class="sf-tpl-modal-overlay">
            <div class="sf-add-category-modal">
                <div class="sf-task-modal-hdr">
                    <span>Add Service Task Category</span>
                    <button class="sf-mf-close" t-on-click="onCloseAddTaskCategoryModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Service Task Category</label>
                        <input class="sf-form-input" type="text" placeholder="Service Task Category" t-att-value="state.newTaskCategoryName" t-on-input="(ev) => state.newTaskCategoryName = ev.target.value"/>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveNewTaskCategory">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ EDIT SERVICE TASK CATEGORY MODAL ═══════════════ -->
    <t t-if="state.showEditCategoryModal">
        <div class="sf-tpl-modal-overlay">
            <div class="sf-add-category-modal">
                <div class="sf-task-modal-hdr">
                    <span>Edit Service Task Category</span>
                    <button class="sf-mf-close" t-on-click="onCloseEditCategory">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Service Task Category</label>
                        <input class="sf-form-input" type="text" placeholder="Service Task Category" t-att-value="state.editCategoryName" t-on-input="(ev) => state.editCategoryName = ev.target.value"/>
                    </div>
                    <t t-if="state.showDeleteCategoryConfirm">
                        <div class="sf-inline-delete-confirm">
                            <div class="sf-inline-delete-confirm-text">Are you sure you want to delete this service task category?</div>
                            <div class="sf-inline-delete-confirm-actions">
                                <button class="sf-delete-btn" t-on-click="onDeleteEditCategory">Delete</button>
                                <button class="sf-cancel-btn" t-on-click="onCloseDeleteCategoryConfirm">Cancel</button>
                            </div>
                        </div>
                    </t>
                </div>
                <div class="sf-task-modal-footer sf-edit-category-footer">
                    <t t-if="!state.showDeleteCategoryConfirm">
                        <button class="sf-delete-btn" t-on-click="onOpenDeleteCategoryConfirm">Delete</button>
                    </t>
                    <t t-else="">
                        <span></span>
                    </t>
                    <button class="sf-save-btn" t-on-click="onSaveEditCategory">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ TOAST NOTIFICATION ═══════════════ -->
    <t t-if="state.showTaskAddedToast">
        <div class="sf-task-added-toast">
            <span class="sf-toast-text">Service Task Added</span>
            <button class="sf-toast-dismiss" t-on-click="onDismissToast">Dismiss</button>
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        this.partPhotoInputRef = useRef("partPhotoInput");
        this.batchAttachmentInputRef = useRef("batchAttachmentInput");
        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap")) this.state.showVehicleDropdown = false;
            if (!ev.target.closest(".sf-tpl-select-wrap") && !ev.target.closest(".sf-mr-mob-task-sheet")) {
                this.state.showTaskDropdown = false;
                this.state.showPartCategoryDropdown = false;
                this.state.showAssignedAssetsDropdown = false;
                this.state.showBatchLocationDropdown = false;
                if (this.state.showTaskCategoryDropdown) {
                    this.state.showTaskCategoryDropdown = false;
                    this.state.categorySearchText = this.taskCategoryName;
                }
            }
            if (!ev.target.closest(".sf-cal-wrap")) {
                this.state.showDueDateCalendar = false;
                this.state.showScheduleOverrideCalendar = false;
                this.state.showPurchaseDateCalendar = false;
            }
            if (!ev.target.closest(".sf-mr-custom-dropdown-wrap")) {
                this.state.showDurationDropdown = false;
                this.state.showNotifyDurationDropdown = false;
            }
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
            taskCategories: [],
            products: [],
            technicians: [],
            showTechnicianModal: false,
            technicianModalSelectedId: "",
            showVehicleDropdown: false,
            vehicleSearchText: "",
            showDueDateCalendar: false,
            dueDateCalendarMonth: new Date(),
            showScheduleOverrideCalendar: false,
            scheduleOverrideCalendarMonth: new Date(),
            showPurchaseDateCalendar: false,
            purchaseDateCalendarMonth: new Date(),
            showTaskDropdown: false,
            taskPickerSearchText: "",
            showDurationDropdown: false,
            showNotifyDurationDropdown: false,
            durationUnitChosen: false,
            notifyDurationUnitChosen: false,
            showAddTaskModal: false,
            showTaskCategoryDropdown: false,
            categorySearchText: "",
            showAddTaskCategoryModal: false,
            newTaskCategoryName: "",
            showEditCategoryModal: false,
            editCategoryId: false,
            editCategoryName: "",
            showDeleteCategoryConfirm: false,
            showTaskAddedToast: false,
            newTask: { name: "", categoryId: "", comments: "", hours: 0, minutes: 0, is_recurring: true, apply_to_all: true, parts: [] },
            showTaskPartsModal: false,
            taskPartsSearch: "",
            taskPartsSelected: [],
            showAddPartModal: false,
            newPart: this._blankPart(),
            partCategories: [],
            batchLocations: [],
            showBatchLocationDropdown: false,
            showAddBatchLocationModal: false,
            newBatchLocationName: "",
            showPartCategoryDropdown: false,
            showAssignedAssetsDropdown: false,
            showAddPartBatch: false,
            showAddPartCategoryModal: false,
            newPartCategoryName: "",
            attemptedSave: false,
            attemptedSavePart: false,
            attemptedSaveTask: false,
            currentOdometer: 0,
            lastServiceFound: false,
            scheduleContextLoading: false,
            showScheduleEditModal: false,
            scheduleOverride: { odometer: "", date: "" },
            form: {
                vehicle_id: "", task_id: "",
                is_recurring: true,
                recurring_interval_days: "", recurring_interval_odometer: "", recurring_interval_unit: "days",
                due_date: "", due_odometer: "",
                last_serviced_date: "", last_serviced_odometer: "",
                auto_create_work_order: false,
                work_order_technician_id: "", work_order_priority: "", work_order_instructions: "",
                notify_before_days: "", notify_before_odometer: "", notify_before_unit: "days",
            },
        });

        onWillStart(async () => { await this._load(); });
    }

    async _load() {
        const [vehicles, tasks, categories, technicians] = await Promise.all([
            this.orm.searchRead(
                "simply.fleet.vehicle", [], ["id", "name", "vehicle_type_id", "state"],
                { order: "name", limit: 0, context: { active_test: false } }
            ),
            this.orm.searchRead("simply.fleet.service.task", [], ["id", "name"], { order: "name", limit: 0 }),
            this.orm.searchRead("simply.fleet.service.task.category", [], ["id", "name"], { order: "name", limit: 0 }),
            this.orm.searchRead("res.users", [], ["id", "name"], { order: "name", limit: 0 }),
        ]);
        this.state.vehicles = vehicles.map(v => ({
            ...v,
            type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
        }));
        this.state.tasks = tasks;
        this.state.taskCategories = categories;
        this.state.technicians = technicians;

        if (this.state.resId) {
            const [rec] = await this.orm.read("simply.fleet.maintenance.reminder", [this.state.resId], [
                "vehicle_id", "task_id", "is_recurring", "recurring_interval_days", "recurring_interval_odometer",
                "due_date", "due_odometer", "last_serviced_date", "last_serviced_odometer",
                "auto_create_work_order", "work_order_technician_id", "work_order_priority", "work_order_instructions",
                "notify_before_days", "notify_before_odometer",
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
                last_serviced_date: rec.last_serviced_date || "",
                last_serviced_odometer: rec.last_serviced_odometer || "",
                auto_create_work_order: rec.auto_create_work_order || false,
                work_order_technician_id: Array.isArray(rec.work_order_technician_id) ? rec.work_order_technician_id[0] : "",
                work_order_priority: rec.work_order_priority || "",
                work_order_instructions: rec.work_order_instructions || "",
                notify_before_days: rec.notify_before_days || "",
                notify_before_odometer: rec.notify_before_odometer || "",
                notify_before_unit: "days",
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
        const services = await this.orm.searchRead(
            "simply.fleet.vehicle.service", [["vehicle_id", "=", parseInt(vehicleId)], ["odometer_at_service", ">", 0]],
            ["odometer_at_service"], { order: "service_date desc", limit: 1 }
        );
        if (services.length) return services[0].odometer_at_service;
        const [veh] = await this.orm.read("simply.fleet.vehicle", [parseInt(vehicleId)], ["initial_odometer"]);
        return veh ? veh.initial_odometer : 0;
    }

    async _lookupLastService(vehicleId, taskId) {
        if (!vehicleId || !taskId) return null;
        const lines = await this.orm.searchRead(
            "simply.fleet.vehicle.service.line",
            [["task_id", "=", parseInt(taskId)], ["service_id.vehicle_id", "=", parseInt(vehicleId)]],
            ["service_id"], { limit: 0 }
        );
        if (!lines.length) return null;
        const serviceIds = lines.map(l => Array.isArray(l.service_id) ? l.service_id[0] : l.service_id);
        const services = await this.orm.searchRead(
            "simply.fleet.vehicle.service", [["id", "in", serviceIds]],
            ["odometer_at_service", "service_date"], { order: "service_date desc", limit: 1 }
        );
        return services.length ? services[0] : null;
    }

    async _refreshScheduleContext() {
        const f = this.state.form;
        this.state.scheduleOverride = { odometer: "", date: "" };
        if (!f.vehicle_id || !f.task_id) {
            this.state.currentOdometer = 0;
            this.state.lastServiceFound = false;
            return;
        }
        this.state.scheduleContextLoading = true;
        const [odo, lastService] = await Promise.all([
            this._lookupCurrentOdometer(f.vehicle_id),
            this._lookupLastService(f.vehicle_id, f.task_id),
        ]);
        this.state.currentOdometer = odo;
        if (lastService) {
            this.state.lastServiceFound = true;
            this.state.form.last_serviced_date = lastService.service_date || "";
            this.state.form.last_serviced_odometer = lastService.odometer_at_service || 0;
        } else {
            this.state.lastServiceFound = false;
            this.state.form.last_serviced_date = "";
            this.state.form.last_serviced_odometer = 0;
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
    }
    onSelectTask(tk) {
        this.state.form.task_id = tk.id;
        this.state.showTaskDropdown = false;
        this._refreshScheduleContext();
    }

    /* Custom calendar dropdown for "Service On" (native <input type="date">
       replaced with the same reference dropdown pattern already built for
       the sibling Vehicle Renewals form's due_date field). */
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

    get selectedTechnician() {
        return this.state.technicians.find(u => this.isSel(u.id, this.state.form.work_order_technician_id));
    }
    onOpenTechnicianModal() {
        this.state.technicianModalSelectedId = this.state.form.work_order_technician_id || "";
        this.state.showTechnicianModal = true;
    }
    onCloseTechnicianModal() { this.state.showTechnicianModal = false; }
    onSelectTechnicianRow(id) { this.state.technicianModalSelectedId = id; }
    onConfirmTechnician() {
        this.state.form.work_order_technician_id = this.state.technicianModalSelectedId;
        this.state.showTechnicianModal = false;
    }
    get hourOptions() { return Array.from({ length: 13 }, (_, i) => i); }
    get minuteOptions() { return [0, 15, 30, 45]; }
    get taskCategoryName() {
        const cat = this.state.taskCategories.find(c => this.isSel(c.id, this.state.newTask.categoryId));
        return cat ? cat.name : "";
    }
    get filteredTaskCategories() {
        const kw = (this.state.categorySearchText || "").toLowerCase().trim();
        if (!kw) return this.state.taskCategories;
        return this.state.taskCategories.filter(c => (c.name || "").toLowerCase().includes(kw));
    }
    onToggleTaskCategoryDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showTaskCategoryDropdown = !this.state.showTaskCategoryDropdown;
    }
    /* The Add Service Task modal stops click propagation to window (so
       clicking inside it doesn't close the whole modal) — that also means
       the window-level dropdown-closer below never fires for clicks made
       inside the modal. Re-run the same close-on-outside-click logic here,
       scoped to the modal itself. */
    onTaskModalClick(ev) {
        if (!ev.target.closest(".sf-tpl-select-wrap") && this.state.showTaskCategoryDropdown) {
            this.state.showTaskCategoryDropdown = false;
            this.state.categorySearchText = this.taskCategoryName;
        }
    }
    onFocusCategorySearch() {
        this.state.showTaskCategoryDropdown = true;
        this.state.categorySearchText = "";
    }
    onCategorySearchInput(ev) {
        this.state.categorySearchText = ev.target.value;
        this.state.showTaskCategoryDropdown = true;
    }
    onClearTaskCategory() {
        this.state.newTask.categoryId = "";
        this.state.categorySearchText = "";
    }
    onSelectTaskCategory(cat) {
        this.state.newTask.categoryId = cat.id;
        this.state.categorySearchText = cat.name;
        this.state.showTaskCategoryDropdown = false;
    }
    onOpenAddTaskCategoryModal() {
        this.state.showTaskCategoryDropdown = false;
        this.state.newTaskCategoryName = "";
        this.state.showAddTaskCategoryModal = true;
    }
    onCloseAddTaskCategoryModal() { this.state.showAddTaskCategoryModal = false; }
    async onSaveNewTaskCategory() {
        if (!this.state.newTaskCategoryName) return;
        const created = await this.orm.create("simply.fleet.service.task.category", [{ name: this.state.newTaskCategoryName }]);
        this.state.taskCategories = await this.orm.searchRead("simply.fleet.service.task.category", [], ["id", "name"], { order: "name", limit: 0 });
        const cat = this.state.taskCategories.find(c => c.id === created[0]);
        if (cat) this.onSelectTaskCategory(cat);
        this.state.showAddTaskCategoryModal = false;
    }

    onOpenEditCategory(cat) {
        this.state.showTaskCategoryDropdown = false;
        this.state.editCategoryId = cat.id;
        this.state.editCategoryName = cat.name;
        this.state.showDeleteCategoryConfirm = false;
        this.state.showEditCategoryModal = true;
    }
    onCloseEditCategory() { this.state.showEditCategoryModal = false; }
    async onSaveEditCategory() {
        if (!this.state.editCategoryName) return;
        await this.orm.write("simply.fleet.service.task.category", [this.state.editCategoryId], { name: this.state.editCategoryName });
        this.state.taskCategories = await this.orm.searchRead("simply.fleet.service.task.category", [], ["id", "name"], { order: "name", limit: 0 });
        if (this.isSel(this.state.newTask.categoryId, this.state.editCategoryId)) {
            this.state.categorySearchText = this.state.editCategoryName;
        }
        this.state.showEditCategoryModal = false;
    }
    onOpenDeleteCategoryConfirm() { this.state.showDeleteCategoryConfirm = true; }
    onCloseDeleteCategoryConfirm() { this.state.showDeleteCategoryConfirm = false; }
    async onDeleteEditCategory() {
        await this.orm.unlink("simply.fleet.service.task.category", [this.state.editCategoryId]);
        this.state.taskCategories = await this.orm.searchRead("simply.fleet.service.task.category", [], ["id", "name"], { order: "name", limit: 0 });
        if (this.isSel(this.state.newTask.categoryId, this.state.editCategoryId)) {
            this.state.newTask.categoryId = "";
            this.state.categorySearchText = "";
        }
        this.state.showDeleteCategoryConfirm = false;
        this.state.showEditCategoryModal = false;
    }

    onOpenCreateTask() {
        this.state.showTaskDropdown = false;
        this.state.newTask = {
            name: "", categoryId: "", comments: "", hours: 0, minutes: 0,
            is_recurring: true, apply_to_all: true, parts: [],
        };
        this.state.categorySearchText = "";
        this.state.attemptedSaveTask = false;
        this.state.showAddTaskModal = true;
    }
    onCloseCreateTask() { this.state.showAddTaskModal = false; }

    productNameById(id) {
        const p = this.state.products.find(p => p.id === parseInt(id));
        return p ? p.name : "";
    }
    productCodeById(id) {
        const p = this.state.products.find(p => p.id === parseInt(id));
        return p && p.default_code ? p.default_code : "";
    }
    async _ensureProducts() {
        if (!this.state.products.length) {
            this.state.products = await this.orm.searchRead("product.product", [], ["id", "name", "default_code"], { limit: 200 });
        }
    }
    async onOpenTaskPartsModal() {
        this.state.taskPartsSearch = "";
        this.state.taskPartsSelected = this.state.newTask.parts.map(p => parseInt(p.product_id)).filter(Boolean);
        await this._ensureProducts();
        this.state.showTaskPartsModal = true;
    }
    onCloseTaskPartsModal() { this.state.showTaskPartsModal = false; }
    get filteredTaskParts() {
        const kw = (this.state.taskPartsSearch || "").toLowerCase().trim();
        if (!kw) return this.state.products;
        return this.state.products.filter(p => (p.name || "").toLowerCase().includes(kw));
    }
    onToggleTaskPartSelect(productId) {
        const ids = this.state.taskPartsSelected;
        const idx = ids.indexOf(productId);
        if (idx === -1) ids.push(productId); else ids.splice(idx, 1);
    }
    onConfirmTaskParts() {
        this.state.newTask.parts = this.state.taskPartsSelected.map(pid => {
            const existing = this.state.newTask.parts.find(p => parseInt(p.product_id) === pid);
            return existing || { key: "p" + (_lineSeq++), product_id: pid, quantity: 1 };
        });
        this.state.showTaskPartsModal = false;
    }
    onRemovePart(part) {
        this.state.newTask.parts = this.state.newTask.parts.filter(p => p.key !== part.key);
    }

    async _ensurePartCategories() {
        if (!this.state.partCategories.length) {
            this.state.partCategories = await this.orm.searchRead(
                "product.category", [["name", "not in", ["All", "Expenses", "Saleable"]]], ["id", "name"], { limit: 200 }
            );
        }
    }
    _blankPart() {
        return {
            name: "", default_code: "", category_id: false, category_name: "", photo: "", assigned_vehicle_id: false,
            batch: this._blankBatch(),
        };
    }
    _blankBatch() {
        const today = new Date();
        return {
            purchaseDate: today.toISOString().slice(0, 10),
            vendor: "",
            locationId: "", locationName: "",
            storeRoom: "", rackNo: "",
            quantity: "", costPerUnit: "", purchaseCost: "",
            discount: "", tax: "",
            comments: "",
            attachments: [],
            customFields: [],
        };
    }
    async onOpenAddPartModal() {
        this.state.newPart = this._blankPart();
        this.state.attemptedSavePart = false;
        this.state.showPartCategoryDropdown = false;
        this.state.showAssignedAssetsDropdown = false;
        this.state.showAddPartBatch = false;
        this.state.showBatchLocationDropdown = false;
        await this._ensurePartCategories();
        this.state.showAddPartModal = true;
    }
    onCloseAddPartModal() { this.state.showAddPartModal = false; }
    onTogglePartCategoryDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showPartCategoryDropdown = !this.state.showPartCategoryDropdown;
    }
    onClickPartPhoto() {
        if (this.partPhotoInputRef.el) this.partPhotoInputRef.el.click();
    }
    onPartPhotoChange(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => { this.state.newPart.photo = reader.result; };
        reader.readAsDataURL(file);
    }
    get assignedAssetName() {
        const vid = this.state.newPart.assigned_vehicle_id;
        if (!vid) return "Assigned to all assets";
        const v = this.state.vehicles.find(v => v.id === vid);
        return v ? v.name : "Assigned to all assets";
    }
    onToggleAssignedAssetsDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showAssignedAssetsDropdown = !this.state.showAssignedAssetsDropdown;
    }
    onSelectAssignedAsset(vehicleId) {
        this.state.newPart.assigned_vehicle_id = vehicleId;
        this.state.showAssignedAssetsDropdown = false;
    }
    onToggleAddPartBatch() { this.state.showAddPartBatch = !this.state.showAddPartBatch; }

    onToggleBatchLocationDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showBatchLocationDropdown = !this.state.showBatchLocationDropdown;
    }
    onSelectBatchLocation(loc) {
        this.state.newPart.batch.locationId = loc.id;
        this.state.newPart.batch.locationName = loc.name;
        this.state.showBatchLocationDropdown = false;
    }
    onOpenAddBatchLocationModal() {
        this.state.showBatchLocationDropdown = false;
        this.state.newBatchLocationName = "";
        this.state.showAddBatchLocationModal = true;
    }
    onCloseAddBatchLocationModal() { this.state.showAddBatchLocationModal = false; }
    onAddCustomField() {
        this.state.newPart.batch.customFields.push({ key: _batchCustomFieldSeq++, title: "", detail: "" });
    }
    onRemoveCustomField(key) {
        this.state.newPart.batch.customFields = this.state.newPart.batch.customFields.filter(cf => cf.key !== key);
    }
    onSaveNewBatchLocation() {
        if (!this.state.newBatchLocationName) return;
        const loc = { id: _batchLocSeq++, name: this.state.newBatchLocationName };
        this.state.batchLocations.push(loc);
        this.onSelectBatchLocation(loc);
        this.state.showAddBatchLocationModal = false;
    }

    /* Custom calendar dropdown for the "Add Batch" Purchase Date — its own
       independent calendar instance, distinct state/getter/method names
       from the other two in this file. */
    get purchaseDateCalendarDisplay() {
        if (!this.state.newPart.batch.purchaseDate) return "";
        const d = new Date(this.state.newPart.batch.purchaseDate + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${dd}-${mm}-${d.getFullYear()}`;
    }
    get purchaseDateCalendarLabel() {
        return this.state.purchaseDateCalendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    get purchaseDateCalendarMonthOptions() {
        return SF_CAL_MONTH_NAMES.map((name, i) => ({ value: i, label: name }));
    }
    get purchaseDateCalendarYearOptions() {
        return sfCalYearOptions(this.state.purchaseDateCalendarMonth.getFullYear());
    }
    onPurchaseDateCalendarMonthSelect(ev) {
        const m = this.state.purchaseDateCalendarMonth;
        this.state.purchaseDateCalendarMonth = new Date(m.getFullYear(), parseInt(ev.target.value), 1);
    }
    onPurchaseDateCalendarYearSelect(ev) {
        const m = this.state.purchaseDateCalendarMonth;
        this.state.purchaseDateCalendarMonth = new Date(parseInt(ev.target.value), m.getMonth(), 1);
    }
    get purchaseDateCalendarDays() {
        const view = this.state.purchaseDateCalendarMonth;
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
    onTogglePurchaseDateCalendar(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showPurchaseDateCalendar) { this.state.showPurchaseDateCalendar = false; return; }
        const base = this.state.newPart.batch.purchaseDate ? new Date(this.state.newPart.batch.purchaseDate + "T00:00:00") : new Date();
        this.state.purchaseDateCalendarMonth = new Date(base.getFullYear(), base.getMonth(), 1);
        this.state.showPurchaseDateCalendar = true;
    }
    onPurchaseDateCalendarNextMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.purchaseDateCalendarMonth;
        this.state.purchaseDateCalendarMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    onSelectPurchaseDate(iso) {
        if (!iso) return;
        this.state.newPart.batch.purchaseDate = iso;
        this.state.showPurchaseDateCalendar = false;
    }

    get batchGrandTotalDisplay() {
        const b = this.state.newPart.batch;
        const cost = parseFloat(b.purchaseCost) || 0;
        const discount = parseFloat(b.discount) || 0;
        const tax = parseFloat(b.tax) || 0;
        if (!cost && !discount && !tax) return "-";
        const total = cost - discount + tax;
        return total.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    onClickBatchAttachmentZone() {
        if (this.batchAttachmentInputRef.el) this.batchAttachmentInputRef.el.click();
    }
    onBatchAttachmentDrop(ev) {
        const files = ev.dataTransfer && ev.dataTransfer.files;
        if (files && files.length) this._addBatchAttachmentFiles(files);
    }
    onBatchAttachmentFileChange(ev) {
        const files = ev.target.files;
        if (files && files.length) this._addBatchAttachmentFiles(files);
    }
    _addBatchAttachmentFiles(fileList) {
        Array.from(fileList).forEach(file => {
            this.state.newPart.batch.attachments.push({ key: "a" + (_lineSeq++), name: file.name, file });
        });
    }
    onRemoveBatchAttachment(key) {
        this.state.newPart.batch.attachments = this.state.newPart.batch.attachments.filter(a => a.key !== key);
    }
    onSelectPartCategory(cat) {
        this.state.newPart.category_id = cat.id;
        this.state.newPart.category_name = cat.name;
        this.state.showPartCategoryDropdown = false;
    }
    onOpenAddPartCategoryModal() {
        this.state.showPartCategoryDropdown = false;
        this.state.newPartCategoryName = "";
        this.state.showAddPartCategoryModal = true;
    }
    onCloseAddPartCategoryModal() { this.state.showAddPartCategoryModal = false; }
    async onSaveNewPartCategory() {
        if (!this.state.newPartCategoryName) return;
        const created = await this.orm.create("product.category", [{ name: this.state.newPartCategoryName }]);
        this.state.partCategories = await this.orm.searchRead(
            "product.category", [["name", "not in", ["All", "Expenses", "Saleable"]]], ["id", "name"], { limit: 200 }
        );
        const cat = this.state.partCategories.find(c => c.id === created[0]);
        if (cat) this.onSelectPartCategory(cat);
        this.state.showAddPartCategoryModal = false;
    }
    async onSaveNewPart() {
        const np = this.state.newPart;
        if (!np.name) {
            this.state.attemptedSavePart = true;
            return;
        }
        const created = await this.orm.create("product.product", [{
            name: np.name,
            default_code: np.default_code || false,
            image_1920: np.photo ? np.photo.split(",")[1] : false,
            categ_id: np.category_id || undefined,
        }]);
        this.state.products = await this.orm.searchRead("product.product", [], ["id", "name", "default_code"], { limit: 200 });
        if (!this.state.taskPartsSelected.includes(created[0])) this.state.taskPartsSelected.push(created[0]);
        this.state.showAddPartModal = false;
        this.state.newPart = this._blankPart();
    }

    async onSaveNewTask() {
        if (!this.state.newTask.name) {
            this.state.attemptedSaveTask = true;
            return;
        }
        const vals = {
            name: this.state.newTask.name,
            category_id: this.state.newTask.categoryId ? parseInt(this.state.newTask.categoryId) : false,
            comments: this.state.newTask.comments || false,
            estimated_labor_hours: parseInt(this.state.newTask.hours) || 0,
            estimated_labor_minutes: parseInt(this.state.newTask.minutes) || 0,
            is_recurring: this.state.newTask.is_recurring,
            apply_to_all: this.state.newTask.apply_to_all,
            suggested_part_ids: this.state.newTask.parts
                .filter(p => p.product_id)
                .map(p => [0, 0, { product_id: parseInt(p.product_id), quantity: parseFloat(p.quantity) || 1 }]),
        };
        const created = await this.orm.create("simply.fleet.service.task", [vals]);
        this.state.tasks = await this.orm.searchRead("simply.fleet.service.task", [], ["id", "name"], { order: "name", limit: 0 });
        const tk = this.state.tasks.find(t => t.id === created[0]);
        if (tk) this.onSelectTask(tk);
        this.state.showAddTaskModal = false;
        this.state.showTaskAddedToast = true;
        setTimeout(() => { this.state.showTaskAddedToast = false; }, 4000);
    }
    onDismissToast() {
        this.state.showTaskAddedToast = false;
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

    /* Switching Recurring/One Time changes which fields are even relevant
       (interval vs due date, different notification/work-order config), so
       collapse back to just Asset + Service Task rather than carrying over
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
        this.state.form.auto_create_work_order = false;
        this.state.form.work_order_technician_id = "";
        this.state.form.work_order_priority = "";
        this.state.form.work_order_instructions = "";
        this.state.currentOdometer = 0;
        this.state.lastServiceFound = false;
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
        const baseOdo = parseFloat(f.last_serviced_odometer) || this.state.currentOdometer || 0;
        const baseDateStr = f.last_serviced_date || new Date().toISOString().slice(0, 10);
        const override = this.state.scheduleOverride;

        // The first entry can be overridden via the pencil-edit modal — once
        // it is, every later entry re-bases off that overridden value instead
        // of the original last-serviced/current odometer, so the whole list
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
    onSaveScheduleEdit() { this.state.showScheduleEditModal = false; }

    /* Custom calendar dropdown for the "Next service due on" pencil-edit
       override — its own independent calendar instance, distinct
       state/getter/method names from the main "Service On" one above. */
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
            const baseDate = f.last_serviced_date || new Date().toISOString().slice(0, 10);
            if (recurringDays) {
                const d = new Date(baseDate + "T00:00:00");
                d.setDate(d.getDate() + recurringDays);
                dueDate = d.toISOString().slice(0, 10);
            }
            const interval = parseFloat(f.recurring_interval_odometer) || 0;
            const baseOdo = parseFloat(f.last_serviced_odometer) || this.state.currentOdometer || 0;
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
            last_serviced_date: f.last_serviced_date || false,
            last_serviced_odometer: parseFloat(f.last_serviced_odometer) || 0,
            auto_create_work_order: f.auto_create_work_order,
            work_order_technician_id: f.auto_create_work_order && f.work_order_technician_id ? parseInt(f.work_order_technician_id) : false,
            work_order_priority: f.auto_create_work_order ? (f.work_order_priority || false) : false,
            work_order_instructions: f.auto_create_work_order ? (f.work_order_instructions || false) : false,
            notify_before_days: notifyDays,
            notify_before_odometer: parseFloat(f.notify_before_odometer) || 0,
        };
        const isNew = !this.state.resId;
        if (this.state.resId) {
            await this.orm.write("simply.fleet.maintenance.reminder", [this.state.resId], vals);
        } else {
            await this.orm.create("simply.fleet.maintenance.reminder", [vals]);
        }
        const closeNotif = this.notification.add(
            isNew ? "Reminder added successfully" : "Reminder updated successfully",
            { type: "success" }
        );
        setTimeout(closeNotif, 3000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_maintenance_reminders_shell" });
    }

    async onCancel() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_maintenance_reminders_shell" });
    }
}

registry.category("actions").add("sf_maintenance_reminder_form", SfMaintenanceReminderFormView);
