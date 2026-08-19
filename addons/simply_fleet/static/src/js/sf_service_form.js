/** @odoo-module **/

import { Component, useState, useRef, onWillStart, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const TRANSACTION_TYPES = [
    { value: "cash", label: "Cash" },
    { value: "debit_card", label: "Debit Card" },
    { value: "credit_card", label: "Credit Card" },
    { value: "check", label: "Check" },
];

/* Vehicle status badge shown in the vehicle dropdown — driven by
   simply.fleet.vehicle.state, not the archive (active) flag. */
const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};

let _lineSeq = 1;
let _attachSeq = 1;
let _batchLocSeq = 1;
let _batchCustomFieldSeq = 1;

const SF_CAL_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function sfCalYearOptions(centerYear) {
    const years = [];
    for (let y = centerYear - 5; y <= centerYear + 10; y++) years.push(y);
    return years;
}

/* Custom-styled Add/Edit Service page (Simply Fleet reference look).
   Replaces the native ir.actions.act_window form for
   simply.fleet.vehicle.service create/edit. */
class SfServiceFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_service_form_root">
    <t t-if="state.standaloneTaskMode">
        <div class="sf-hdr">
            <div class="sf-title-wrap">
                <span class="sf-title"><t t-esc="state.newTask.id ? 'Edit Service Task' : 'Add Service Task'"/></span>
            </div>
            <div class="sf-hdr-right">
                <button class="sf-save-btn" t-on-click="onSaveNewTask">Save</button>
                <button class="sf-cancel-btn" t-on-click="onCloseAddTask">Cancel</button>
            </div>
        </div>
        <div class="sf-card sf-form-card">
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
                            <button type="button" class="sf-form-select sf-tpl-select-btn" t-on-click="onToggleTaskCategoryDropdown">
                                <span><t t-esc="taskCategoryName"/></span>
                            </button>
                            <t t-if="state.showTaskCategoryDropdown">
                                <div class="sf-tpl-dropdown">
                                    <div class="sf-tpl-dropdown-item sf-tpl-create-item" t-on-click="onOpenAddTaskCategoryModal">Create a new Service Task Category</div>
                                    <t t-if="state.taskCategories.length === 0">
                                        <div class="sf-tpl-dropdown-empty">No options</div>
                                    </t>
                                    <t t-foreach="state.taskCategories" t-as="c" t-key="c.id">
                                        <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectTaskCategory(c)">
                                            <span><t t-esc="c.name"/></span>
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

            <div class="sf-standalone-task-body">
                <label class="sf-mf-checkbox-row2">
                    <input type="checkbox" t-att-checked="state.newTask.is_recurring" t-on-change="(ev) => state.newTask.is_recurring = ev.target.checked"/>
                    Recurring task
                </label>
                <div class="sf-task-recurring-hint">Recurring reminders can only be set for recurring service tasks</div>
                <label class="sf-mf-checkbox-row2">
                    <input type="checkbox" t-att-checked="state.newTask.apply_to_all" t-on-change="(ev) => state.newTask.apply_to_all = ev.target.checked"/>
                    Apply to all assets
                </label>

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
                </div>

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
        </div>
    </t>
    <t t-else="">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Service' : 'Add Service'"/></span>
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
        <div class="sf-form-panels-row">
        <div class="sf-card sf-form-card sf-form-panel">
            <div class="sf-form-grid">
                <div class="sf-form-col">
                    <div class="sf-form-field sf-form-field-vehicle">
                        <label class="sf-form-label">Asset</label>
                        <div class="sf-dd-wrap">
                            <button type="button" class="sf-form-select sf-dd-toggle" t-on-click="onToggleVehicleDropdown">
                                <span><t t-esc="selectedVehicle ? selectedVehicle.name : 'Search assets'"/></span>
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
                    <t t-if="state.form.vehicle_id">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Service Date</label>
                        <div class="sf-cal-wrap">
                            <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onToggleServiceDateCalendar">
                                <span t-att-class="state.form.service_date ? '' : 'sf-cal-placeholder'"><t t-esc="serviceDateCalendarDisplay || 'Date'"/></span>
                                <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                            </button>
                            <t t-if="state.showServiceDateCalendar">
                                <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                    <div class="sf-cal-header">
                                        <span class="sf-cal-title"><t t-esc="serviceDateCalendarLabel"/></span>
                                        <button type="button" class="sf-cal-nav" t-on-click="onServiceDateCalendarNextMonth">&#8250;</button>
                                    </div>
                                    <div class="sf-cal-dropdown-row">
                                        <select class="sf-cal-select" t-on-change="onServiceDateCalendarMonthSelect">
                                            <t t-foreach="serviceDateCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                                <option t-att-value="mo.value" t-att-selected="mo.value === state.serviceDateCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                            </t>
                                        </select>
                                        <select class="sf-cal-select" t-on-change="onServiceDateCalendarYearSelect">
                                            <t t-foreach="serviceDateCalendarYearOptions" t-as="yr" t-key="yr">
                                                <option t-att-value="yr" t-att-selected="yr === state.serviceDateCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                            </t>
                                        </select>
                                    </div>
                                    <div class="sf-cal-weekdays">
                                        <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                    </div>
                                    <div class="sf-cal-grid">
                                        <t t-foreach="serviceDateCalendarDays" t-as="c" t-key="c_index">
                                            <button type="button"
                                                    t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.form.service_date ? ' sf-cal-day-selected' : '')"
                                                    t-att-disabled="c.muted"
                                                    t-on-click="() => this.onSelectServiceDate(c.iso)">
                                                <t t-esc="c.day"/>
                                            </button>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Serviced By</label>
                        <select class="sf-form-select" t-on-change="(ev) => this.onField('serviced_by_id', ev.target.value)">
                            <t t-foreach="state.users" t-as="u" t-key="u.id">
                                <option t-att-value="u.id" t-att-selected="this.isSel(u.id, state.form.serviced_by_id)"><t t-esc="u.name"/></option>
                            </t>
                        </select>
                    </div>
                    </t>
                </div>
                <div class="sf-form-col">
                    <t t-if="state.form.vehicle_id">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Odometer</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" type="number" placeholder="Odometer" t-att-value="state.form.odometer_at_service" t-on-input="(ev) => this.onField('odometer_at_service', ev.target.value)"/>
                            <span class="sf-input-suffix">Km</span>
                        </div>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Service Time</label>
                        <input class="sf-form-input" type="time" t-att-value="state.form.service_time" t-on-input="(ev) => this.onField('service_time', ev.target.value)"/>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Service Station</label>
                        <input class="sf-form-input" type="text" placeholder="Service Station" t-att-value="state.form.service_station" t-on-input="(ev) => this.onField('service_station', ev.target.value)"/>
                    </div>
                    </t>
                </div>
            </div>

            <t t-if="state.form.vehicle_id">
            <div class="sf-tasks-box">
                <div class="sf-form-section-title">Service Tasks</div>

                <div class="sf-tpl-select-wrap">
                    <button type="button" class="sf-form-select sf-tpl-select-btn" t-on-click="onToggleTemplateDropdown">
                        <span><t t-esc="state.selectedTemplateName || 'Apply or Create a Template'"/></span>
                    </button>
                    <t t-if="state.showTemplateDropdown">
                        <div class="sf-tpl-dropdown">
                            <div class="sf-tpl-dropdown-item sf-tpl-create-item" t-on-click="onOpenCreateTemplate">Create a New Template</div>
                            <t t-foreach="state.templates" t-as="tpl" t-key="tpl.id">
                                <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectTemplate(tpl.id)">
                                    <span><t t-esc="tpl.name"/></span>
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                                </div>
                            </t>
                        </div>
                    </t>
                </div>

                <table class="sf-task-tbl">
                    <thead>
                        <tr>
                            <th>Task Name</th>
                            <th style="width:130px">Parts (INR)</th>
                            <th style="width:130px">Labor (INR)</th>
                            <th style="width:130px">Total (INR)</th>
                            <th style="width:44px"></th>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-foreach="state.lines" t-as="line" t-key="line.key">
                            <tr>
                                <td class="sf-task-name-cell">
                                    <select class="sf-form-select" t-on-change="(ev) => this.onLineTask(line, ev.target.value)">
                                        <option value="">Select task</option>
                                        <t t-foreach="state.tasks" t-as="tk" t-key="tk.id">
                                            <option t-att-value="tk.id" t-att-selected="this.isSel(tk.id, line.task_id)"><t t-esc="tk.name"/></option>
                                        </t>
                                    </select>
                                    <div class="sf-task-details-toggle" t-on-click="() => this.onToggleLineDetails(line)">
                                        <svg t-att-class="line.showDetails ? 'sf-tpl-lib-group-arrow sf-tpl-lib-group-arrow-open' : 'sf-tpl-lib-group-arrow'" width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg>
                                        <span>Parts &amp; Notes</span>
                                    </div>
                                    <t t-if="line.showDetails">
                                        <div class="sf-task-details-body">
                                            <t t-if="line.parts.length">
                                                <t t-foreach="line.parts" t-as="part" t-key="part.key">
                                                    <div class="sf-task-line-part-chip">
                                                        <span><t t-esc="this.productNameById(part.product_id)"/></span>
                                                        <button type="button" class="sf-task-remove-btn" t-on-click="() => this.onRemoveLinePart(line, part)">&#10005;</button>
                                                    </div>
                                                </t>
                                            </t>
                                            <a class="sf-tpl-new-task-link sf-task-details-link sf-task-select-part-link" t-on-click="() => this.onOpenLinePartsModal(line)">+ Select Part</a>
                                            <t t-if="line.showNoteInput">
                                                <textarea class="sf-form-textarea sf-task-note-textarea" placeholder="Add note" t-on-input="(ev) => this.onLineField(line, 'note', ev.target.value)"><t t-esc="line.note"/></textarea>
                                            </t>
                                            <t t-else="">
                                                <a class="sf-tpl-new-task-link sf-task-details-link" t-on-click="() => this.onOpenLineNote(line)">+ Add note</a>
                                            </t>
                                        </div>
                                    </t>
                                </td>
                                <td><input class="sf-form-input" type="number" t-att-value="line.parts_cost" t-on-input="(ev) => this.onLineField(line, 'parts_cost', ev.target.value)"/></td>
                                <td><input class="sf-form-input" type="number" t-att-value="line.labor_cost" t-on-input="(ev) => this.onLineField(line, 'labor_cost', ev.target.value)"/></td>
                                <td class="sf-task-total"><t t-esc="this.lineTotal(line)"/></td>
                                <td class="sf-task-remove"><button class="sf-task-remove-btn" t-on-click="() => this.onRemoveLine(line)">&#10005;</button></td>
                            </tr>
                        </t>
                    </tbody>
                    <tfoot>
                        <tr class="sf-task-tbl-total-row">
                            <td>Total</td>
                            <td><t t-esc="totals.parts"/></td>
                            <td><t t-esc="totals.labor"/></td>
                            <td><t t-esc="totals.subtotal"/></td>
                            <td></td>
                        </tr>
                    </tfoot>
                </table>

                <div class="sf-task-add-row">
                    <button class="sf-add-task-btn" t-on-click="onOpenTaskPicker">+ Add Task</button>
                </div>

                <div class="sf-tasks-summary">
                    <div class="sf-form-field sf-inline-form-field">
                        <label class="sf-form-label">Discount</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" type="number" t-att-value="state.form.discount" t-on-input="(ev) => this.onField('discount', ev.target.value)"/>
                            <span class="sf-input-suffix">INR</span>
                        </div>
                    </div>
                    <div class="sf-form-field sf-inline-form-field">
                        <label class="sf-form-label">Tax</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" type="number" t-att-value="state.form.tax_amount" t-on-input="(ev) => this.onField('tax_amount', ev.target.value)"/>
                            <span class="sf-input-suffix">INR</span>
                        </div>
                    </div>
                    <div class="sf-tasks-total-row sf-tasks-grand-total">
                        <span>Grand Total</span>
                        <strong><t t-esc="totals.grand"/></strong>
                    </div>
                </div>
            </div>

            <div class="sf-duration-row">
                <span class="sf-form-label">Total Duration</span>
                <span class="sf-duration-value"><t t-esc="durationDisplay"/></span>
                <button type="button" class="sf-duration-edit-btn" t-on-click="onOpenDurationModal">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                </button>
            </div>

            <div class="sf-form-grid">
                <div class="sf-form-col">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Transaction Type</label>
                        <select class="sf-form-select" t-on-change="(ev) => this.onField('transaction_type', ev.target.value)">
                            <option value="">Select type</option>
                            <t t-foreach="transactionTypes" t-as="tt" t-key="tt.value">
                                <option t-att-value="tt.value" t-att-selected="tt.value === state.form.transaction_type"><t t-esc="tt.label"/></option>
                            </t>
                        </select>
                    </div>
                </div>
                <div class="sf-form-col">
                    <div class="sf-form-field">
                        <label class="sf-form-label"><t t-esc="state.form.transaction_type === 'credit_card' or state.form.transaction_type === 'debit_card' ? 'Card Number (Last 4 digits)' : 'Check Number'"/></label>
                        <input class="sf-form-input" type="text" t-att-placeholder="state.form.transaction_type === 'credit_card' or state.form.transaction_type === 'debit_card' ? 'Card Number' : 'Check Number'" t-att-maxlength="state.form.transaction_type === 'credit_card' or state.form.transaction_type === 'debit_card' ? 4 : null" t-att-value="state.form.card_number" t-on-input="(ev) => this.onField('card_number', ev.target.value)"/>
                    </div>
                </div>
            </div>

            <div class="sf-form-field">
                <label class="sf-form-label">Comments</label>
                <textarea class="sf-form-textarea" t-on-input="(ev) => this.onField('notes', ev.target.value)"><t t-esc="state.form.notes"/></textarea>
            </div>

            <div class="sf-form-field">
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

        <div class="sf-card sf-form-card sf-form-panel"></div>
        </div>

    </t>
    </t>
        <t t-if="state.showCreateTemplateModal">
            <div class="sf-tpl-modal-overlay">
                <div class="sf-tpl-modal">
                    <div class="sf-tpl-modal-hdr">
                        <div class="sf-tpl-modal-title-wrap">
                            <span class="sf-tpl-modal-label">MAINTENANCE TEMPLATE</span>
                            <div class="sf-tpl-modal-title-row">
                                <input class="sf-tpl-modal-title-input" placeholder="e.g. Alternator Replacement, Water Pump"
                                       t-ref="tplTitleInput"
                                       t-att-value="state.newTemplate.name" t-on-input="(ev) => state.newTemplate.name = ev.target.value"/>
                                <svg class="sf-tpl-modal-title-pencil" t-on-click="onFocusTplTitle" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                            </div>
                        </div>
                        <div class="sf-hdr-right">
                            <button class="sf-save-btn" t-on-click="onSaveTemplate">Save Template</button>
                            <button class="sf-cancel-btn" t-on-click="onCloseCreateTemplate">Cancel</button>
                        </div>
                    </div>
                    <div class="sf-tpl-modal-body">
                        <div class="sf-tpl-lib">
                            <div class="sf-tpl-col-hdr sf-tpl-col-hdr-sep">TASK LIBRARY</div>
                            <div class="sf-tpl-search-wrap sf-tpl-search-wrap-sep">
                                <svg class="sf-tpl-search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                <input class="sf-form-input" placeholder="Search tasks..."
                                       t-att-value="state.taskLibrarySearch" t-on-input="(ev) => state.taskLibrarySearch = ev.target.value"/>
                            </div>
                            <a class="sf-tpl-new-task-link sf-tpl-new-task-link-sep" t-on-click="() => this.onOpenAddTask(true)">+ Create a new Service Task</a>
                            <div class="sf-tpl-lib-list">
                                <t t-if="filteredLibraryTasks.length === 0">
                                    <div class="sf-tpl-lib-empty">No tasks found.</div>
                                </t>
                                <t t-foreach="libraryGroups" t-as="grp" t-key="grp.name">
                                    <div class="sf-tpl-lib-group-hdr" t-on-click="() => this.onToggleLibraryGroup(grp.name)">
                                        <input type="checkbox" t-on-click.stop="" t-att-checked="this.isGroupFullySelected(grp)" t-on-change="() => this.onToggleGroupSelectAll(grp)"/>
                                        <span class="sf-tpl-lib-group-name"><t t-esc="grp.name"/></span>
                                        <span class="sf-tpl-lib-group-count"><t t-esc="grp.tasks.length"/></span>
                                        <svg t-att-class="isGroupExpanded(grp.name) ? 'sf-tpl-lib-group-arrow sf-tpl-lib-group-arrow-open' : 'sf-tpl-lib-group-arrow'" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg>
                                    </div>
                                    <t t-if="isGroupExpanded(grp.name)">
                                        <t t-foreach="grp.tasks" t-as="tk" t-key="tk.id">
                                            <label class="sf-tpl-lib-item">
                                                <input type="checkbox" t-att-checked="state.newTemplate.taskIds.includes(tk.id)" t-on-change="() => this.onToggleTemplateTask(tk.id)"/>
                                                <span><t t-esc="tk.name"/></span>
                                            </label>
                                        </t>
                                    </t>
                                </t>
                            </div>
                        </div>
                        <div class="sf-tpl-seq">
                            <div class="sf-tpl-col-hdr sf-tpl-seq-col-hdr-sep sf-tpl-seq-hdr-row">
                                <span>TASK SEQUENCE</span>
                                <t t-if="state.newTemplate.taskIds.length">
                                    <span class="sf-tpl-seq-count-badge"><t t-esc="state.newTemplate.taskIds.length"/> tasks</span>
                                </t>
                            </div>
                            <table class="sf-tpl-seq-tbl">
                                <thead>
                                    <tr>
                                        <th style="width:44px">#</th>
                                        <th>SERVICE TASK NAME</th>
                                        <th>SUGGESTED PARTS</th>
                                        <th style="width:120px">EST. LABOR TIME</th>
                                        <th style="width:56px"></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <t t-if="state.newTemplate.taskIds.length === 0">
                                        <tr><td colspan="5" class="sf-tpl-seq-empty">Select tasks from the library to build your template.</td></tr>
                                    </t>
                                    <t t-foreach="state.newTemplate.taskIds" t-as="tid" t-key="tid">
                                        <tr class="sf-tpl-seq-row">
                                            <td class="sf-tpl-seq-num">
                                                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><circle cx="8" cy="6" r="1.6"/><circle cx="16" cy="6" r="1.6"/><circle cx="8" cy="12" r="1.6"/><circle cx="16" cy="12" r="1.6"/><circle cx="8" cy="18" r="1.6"/><circle cx="16" cy="18" r="1.6"/></svg>
                                                <t t-esc="tid_index + 1"/>
                                            </td>
                                            <td><t t-esc="this.taskNameById(tid)"/></td>
                                            <td>&#8212;</td>
                                            <td>&#8212;</td>
                                            <td class="sf-tpl-seq-actions">
                                                <button type="button" class="sf-tpl-seq-icon-btn" t-on-click="() => this.onToggleSeqRow(tid)">
                                                    <svg t-att-class="isSeqRowExpanded(tid) ? 'sf-tpl-lib-group-arrow sf-tpl-lib-group-arrow-open' : 'sf-tpl-lib-group-arrow'" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg>
                                                </button>
                                                <button type="button" class="sf-tpl-seq-icon-btn" t-on-click="() => this.onRemoveSeqTask(tid)">&#10005;</button>
                                            </td>
                                        </tr>
                                        <t t-if="isSeqRowExpanded(tid)">
                                            <tr class="sf-tpl-seq-expand-row">
                                                <td colspan="5">
                                                    <div class="sf-tpl-seq-expand-label">SUGGESTED PARTS</div>
                                                    <div class="sf-tpl-seq-expand-value">No parts added yet.</div>
                                                    <div class="sf-tpl-seq-expand-label">EST. LABOR TIME</div>
                                                    <div class="sf-tpl-seq-expand-value">Not Set</div>
                                                    <a class="sf-tpl-new-task-link" t-on-click="() => this.onEditTaskParts(tid)">&#9998; Edit Parts &amp; Labor Time</a>
                                                </td>
                                            </tr>
                                        </t>
                                    </t>
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        </t>

        <t t-if="state.showAddTaskModal">
            <div class="sf-tpl-modal-overlay">
                <div class="sf-task-modal">
                    <div class="sf-task-modal-hdr">
                        <span><t t-esc="state.newTask.id ? 'Edit Service Task' : 'Add Service Task'"/></span>
                        <button class="sf-mf-close" t-on-click="onCloseAddTask">&#10005;</button>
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
                                    <label class="sf-form-label">Service Task Category</label>
                                    <div class="sf-tpl-select-wrap sf-part-category-wrap">
                                        <button type="button" class="sf-form-select sf-tpl-select-btn" t-on-click="onToggleTaskCategoryDropdown">
                                            <span><t t-esc="taskCategoryName"/></span>
                                        </button>
                                        <t t-if="state.showTaskCategoryDropdown">
                                            <div class="sf-tpl-dropdown">
                                                <div class="sf-tpl-dropdown-item sf-tpl-create-item" t-on-click="onOpenAddTaskCategoryModal">Create a new Service Task Category</div>
                                                <t t-if="state.taskCategories.length === 0">
                                                    <div class="sf-tpl-dropdown-empty">No options</div>
                                                </t>
                                                <t t-foreach="state.taskCategories" t-as="c" t-key="c.id">
                                                    <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectTaskCategory(c)">
                                                        <span><t t-esc="c.name"/></span>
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
                        </div>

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

                        <label class="sf-mf-checkbox-row2">
                            <input type="checkbox" t-att-checked="state.newTask.is_recurring" t-on-change="(ev) => state.newTask.is_recurring = ev.target.checked"/>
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
        </t>

        <t t-if="state.showDurationModal">
            <div class="sf-tpl-modal-overlay">
                <div class="sf-duration-modal">
                    <div class="sf-task-modal-hdr">
                        <span>Time taken to complete</span>
                        <button class="sf-mf-close" t-on-click="onCloseDurationModal">&#10005;</button>
                    </div>
                    <div class="sf-task-modal-body">
                        <div class="sf-form-field">
                            <label class="sf-form-label">Days</label>
                            <input class="sf-form-input" type="number" min="0" t-att-value="state.durationForm.days" t-on-input="(ev) => state.durationForm.days = ev.target.value"/>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Hours</label>
                            <input class="sf-form-input" type="number" min="0" t-att-value="state.durationForm.hours" t-on-input="(ev) => state.durationForm.hours = ev.target.value"/>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Minutes</label>
                            <input class="sf-form-input" type="number" min="0" t-att-value="state.durationForm.minutes" t-on-input="(ev) => state.durationForm.minutes = ev.target.value"/>
                        </div>
                    </div>
                    <div class="sf-task-modal-footer">
                        <button class="sf-save-btn" t-on-click="onSaveDuration">Save</button>
                    </div>
                </div>
            </div>
        </t>

        <t t-if="state.showTaskPickerModal">
            <div class="sf-tpl-modal-overlay">
                <div class="sf-task-picker-modal">
                    <div class="sf-task-modal-hdr">
                        <span></span>
                        <button class="sf-mf-close" t-on-click="onCloseTaskPicker">&#10005;</button>
                    </div>
                    <div class="sf-task-picker-body">
                        <input class="sf-form-input" placeholder="Select or Create a Service Task"
                               t-att-value="state.taskPickerSearch" t-on-input="(ev) => state.taskPickerSearch = ev.target.value"/>
                        <a class="sf-task-picker-create-row" t-on-click="() => this.onOpenAddTask(false, true)">Create a new Service Task</a>
                        <div class="sf-tpl-lib-list sf-task-picker-list">
                            <t t-if="filteredPickerTasks.length === 0">
                                <div class="sf-tpl-lib-empty">No tasks found.</div>
                            </t>
                            <t t-foreach="pickerGroups" t-as="grp" t-key="grp.name">
                                <div class="sf-tpl-col-hdr sf-task-picker-group-name"><t t-esc="grp.name"/></div>
                                <t t-foreach="grp.tasks" t-as="tk" t-key="tk.id">
                                    <label class="sf-tpl-lib-item">
                                        <input type="checkbox" t-att-checked="state.taskPickerSelected.includes(tk.id)" t-on-change="() => this.onToggleTaskPickerSelect(tk.id)"/>
                                        <span><t t-esc="tk.name"/></span>
                                    </label>
                                </t>
                            </t>
                        </div>
                    </div>
                    <div class="sf-task-modal-footer">
                        <button class="sf-save-btn" t-on-click="onConfirmTaskPicker">Ok</button>
                    </div>
                </div>
            </div>
        </t>

        <t t-if="state.showLinePartsModal">
            <div class="sf-tpl-modal-overlay">
                <div class="sf-line-parts-modal">
                    <div class="sf-task-modal-hdr">
                        <span>Parts</span>
                        <div class="sf-hdr-right">
                            <button type="button" class="sf-save-btn" t-on-click="onOpenAddPartModal">Add Part</button>
                            <button class="sf-mf-close" t-on-click="onCloseLinePartsModal">&#10005;</button>
                        </div>
                    </div>
                    <div class="sf-task-picker-body">
                        <input class="sf-form-input" placeholder="Search Parts"
                               t-att-value="state.linePartsSearch" t-on-input="(ev) => state.linePartsSearch = ev.target.value"/>
                        <table class="sf-line-parts-tbl">
                            <thead>
                                <tr>
                                    <th style="width:32px"></th>
                                    <th>Part Name</th>
                                    <th>Part #</th>
                                    <th>Batch ID</th>
                                    <th>Warehouse</th>
                                    <th>Quantity</th>
                                    <th>Cost/unit</th>
                                </tr>
                            </thead>
                            <tbody>
                                <t t-if="filteredLineParts.length === 0">
                                    <tr><td colspan="7" class="sf-line-parts-empty">No Records</td></tr>
                                </t>
                                <t t-foreach="filteredLineParts" t-as="p" t-key="p.id">
                                    <tr>
                                        <td><input type="checkbox" t-att-checked="state.linePartsSelected.includes(p.id)" t-on-change="() => this.onToggleLinePartSelect(p.id)"/></td>
                                        <td><t t-esc="p.name"/></td>
                                        <td><t t-esc="p.default_code || '—'"/></td>
                                        <td>&#8212;</td>
                                        <td>&#8212;</td>
                                        <td>&#8212;</td>
                                        <td><t t-esc="p.standard_price ? p.standard_price.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2}) : '—'"/></td>
                                    </tr>
                                </t>
                            </tbody>
                        </table>
                    </div>
                    <div class="sf-task-modal-footer sf-line-parts-footer">
                        <ul class="sf-line-parts-pager">
                            <li class="disabled"><i class="fa fa-angle-double-left"/></li>
                            <li class="disabled"><i class="fa fa-angle-left"/></li>
                            <li class="disabled"><i class="fa fa-angle-right"/></li>
                            <li class="disabled"><i class="fa fa-angle-double-right"/></li>
                        </ul>
                        <span class="sf-line-parts-pagination">Showing <t t-esc="filteredLineParts.length ? 1 : 0"/> to <t t-esc="filteredLineParts.length"/> of <t t-esc="filteredLineParts.length"/></span>
                        <button class="sf-save-btn" t-on-click="onConfirmLineParts">Submit</button>
                    </div>
                </div>
            </div>
        </t>

        <t t-if="state.showTaskPartsModal">
            <div class="sf-tpl-modal-overlay">
                <div class="sf-line-parts-modal">
                    <div class="sf-task-modal-hdr">
                        <span>Select Suggested Parts from Inventory</span>
                        <div class="sf-hdr-right">
                            <button type="button" class="sf-save-btn" t-on-click="() => this.onOpenAddPartModal('task')">Add Part</button>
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
                    <div class="sf-task-modal-footer sf-line-parts-footer">
                        <ul class="sf-line-parts-pager">
                            <li class="disabled"><i class="fa fa-angle-double-left"/></li>
                            <li class="disabled"><i class="fa fa-angle-left"/></li>
                            <li class="disabled"><i class="fa fa-angle-right"/></li>
                            <li class="disabled"><i class="fa fa-angle-double-right"/></li>
                        </ul>
                        <span class="sf-line-parts-pagination">Showing <t t-esc="filteredTaskParts.length ? 1 : 0"/> to <t t-esc="filteredTaskParts.length"/> of <t t-esc="filteredTaskParts.length"/></span>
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
                                            <div class="sf-tpl-dropdown-item sf-tpl-create-item" t-on-click="onOpenAddCategoryModal">Create a new Part Category</div>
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

        <t t-if="state.showAddCategoryModal">
            <div class="sf-tpl-modal-overlay">
                <div class="sf-add-category-modal">
                    <div class="sf-task-modal-hdr">
                        <span>Add Part Category</span>
                        <button class="sf-mf-close" t-on-click="onCloseAddCategoryModal">&#10005;</button>
                    </div>
                    <div class="sf-task-modal-body">
                        <div class="sf-form-field">
                            <label class="sf-form-label">Part Category</label>
                            <input class="sf-form-input" type="text" placeholder="Part Category" t-att-value="state.newCategoryName" t-on-input="(ev) => state.newCategoryName = ev.target.value"/>
                        </div>
                    </div>
                    <div class="sf-task-modal-footer">
                        <button class="sf-save-btn" t-on-click="onSaveNewCategory">Save</button>
                    </div>
                </div>
            </div>
        </t>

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
</div>`;

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.user = useService("user");
        this.tplTitleInputRef = useRef("tplTitleInput");
        this.partPhotoInputRef = useRef("partPhotoInput");
        this.attachmentInputRef = useRef("attachmentInput");
        this.batchAttachmentInputRef = useRef("batchAttachmentInput");
        useExternalListener(window, "click", (ev) => this.onGlobalDropdownClick(ev));

        const params = this.props.action && this.props.action.params || {};
        this.state = useState({
            loading: true,
            resId: params.resId || false,
            standaloneTaskMode: !!params.standaloneTask,
            vehicles: [],
            tasks: [],
            users: [],
            showVehicleDropdown: false,
            vehicleSearchText: "",
            showServiceDateCalendar: false,
            serviceDateCalendarMonth: new Date(),
            showPurchaseDateCalendar: false,
            purchaseDateCalendarMonth: new Date(),
            form: {
                vehicle_id: params.vehicleId || "",
                service_date: new Date().toISOString().slice(0, 10),
                service_time: new Date().toTimeString().slice(0, 5),
                serviced_by_id: "",
                odometer_at_service: "",
                service_station: "",
                total_duration: "",
                transaction_type: "",
                card_number: "",
                discount: "",
                tax_amount: "",
                notes: "",
                attachments: [],
            },
            lines: [],

            // Template dropdown / creation
            showTemplateDropdown: false,
            selectedTemplateName: "",
            templates: [],
            showCreateTemplateModal: false,
            taskLibrarySearch: "",
            tplLibraryExpanded: {},
            newTemplate: { name: "", taskIds: [] },
            tplSeqExpanded: {},

            // Task picker modal (Service Tasks table "+ Add Task")
            showTaskPickerModal: false,
            taskPickerSearch: "",
            taskPickerSelected: [],

            // Per-line "Parts & Notes" picker modal
            showLinePartsModal: false,
            linePartsLineKey: null,
            linePartsSearch: "",
            linePartsSelected: [],
            showTaskPartsModal: false,
            taskPartsSearch: "",
            taskPartsSelected: [],
            addPartContext: "line",
            showAddPartModal: false,
            showAddPartBatch: false,
            showPartCategoryDropdown: false,
            showAssignedAssetsDropdown: false,
            partCategories: [],
            showAddCategoryModal: false,
            newCategoryName: "",
            showTaskCategoryDropdown: false,
            showAddTaskCategoryModal: false,
            newTaskCategoryName: "",
            newPart: this._blankPart(),
            attemptedSavePart: false,
            attemptedSaveTask: false,
            batchLocations: [],
            showBatchLocationDropdown: false,
            showAddBatchLocationModal: false,
            newBatchLocationName: "",

            // Add Service Task modal
            showAddTaskModal: false,
            addTaskReturnToTemplate: false,
            addTaskReturnToPicker: false,
            taskCategories: [],
            products: [],
            newTask: {
                id: false, name: "", category_id: "", comments: "",
                hours: 0, minutes: 0, is_recurring: false, apply_to_all: true,
                parts: [],
            },

            // Total Duration modal
            showDurationModal: false,
            durationForm: { days: 0, hours: 0, minutes: 0 },
        });

        onWillStart(async () => {
            await this._load();
            if (this.state.standaloneTaskMode) {
                const taskId = params.taskId || false;
                if (taskId) await this._loadStandaloneTask(taskId);
                else await this._ensureProducts();
            }
        });
    }

    _to24h(value) {
        if (!value) return "";
        const m24 = value.match(/^(\d{1,2}):(\d{2})$/);
        if (m24) return value;
        const m12 = value.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
        if (m12) {
            let h = parseInt(m12[1]);
            const min = m12[2];
            const ampm = m12[3].toUpperCase();
            if (ampm === "PM" && h !== 12) h += 12;
            if (ampm === "AM" && h === 12) h = 0;
            return String(h).padStart(2, "0") + ":" + min;
        }
        return "";
    }

    async _load() {
        const [vehicles, tasks, users, templates, categories] = await Promise.all([
            this.orm.searchRead(
                "simply.fleet.vehicle", [], ["id", "name", "vehicle_type_id", "state"],
                { limit: 0, context: { active_test: false } }
            ),
            this.orm.searchRead("simply.fleet.service.task", [], ["id", "name", "category_id"], { limit: 0 }),
            this.orm.searchRead("res.users", [], ["id", "name"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.service.template", [], ["id", "name"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.service.task.category", [], ["id", "name"], { limit: 0 }),
        ]);
        this.state.vehicles = vehicles.map(v => ({
            ...v,
            type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
        }));
        this.state.tasks = tasks.map(t => ({
            ...t,
            category_name: Array.isArray(t.category_id) ? t.category_id[1].toUpperCase() : "",
        }));
        this.state.users = users;
        this.state.templates = templates;
        this.state.taskCategories = categories;

        if (this.state.resId) {
            const [rec] = await this.orm.read("simply.fleet.vehicle.service", [this.state.resId], [
                "vehicle_id", "service_date", "service_time", "serviced_by_id", "odometer_at_service",
                "service_station", "total_duration", "transaction_type", "card_number",
                "discount", "tax_amount", "notes", "service_line_ids", "attachment_ids",
            ]);
            Object.assign(this.state.form, {
                vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : "",
                service_date: rec.service_date || this.state.form.service_date,
                service_time: this._to24h(rec.service_time) || this.state.form.service_time,
                serviced_by_id: Array.isArray(rec.serviced_by_id) ? rec.serviced_by_id[0] : "",
                odometer_at_service: rec.odometer_at_service || "",
                service_station: rec.service_station || "",
                total_duration: rec.total_duration || "",
                transaction_type: rec.transaction_type || "",
                card_number: rec.card_number || "",
                discount: rec.discount || "",
                tax_amount: rec.tax_amount || "",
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
            if (rec.service_line_ids && rec.service_line_ids.length) {
                const lineRecs = await this.orm.read("simply.fleet.vehicle.service.line", rec.service_line_ids, ["task_id", "parts_cost", "labor_cost", "note", "part_product_ids"]);
                this.state.lines = lineRecs.map(l => ({
                    key: "l" + (_lineSeq++),
                    id: l.id,
                    task_id: Array.isArray(l.task_id) ? l.task_id[0] : "",
                    parts_cost: l.parts_cost || "",
                    labor_cost: l.labor_cost || "",
                    showDetails: false,
                    showNoteInput: !!l.note,
                    note: l.note || "",
                    parts: (l.part_product_ids || []).map(pid => ({ key: "p" + (_lineSeq++), product_id: pid, quantity: 1 })),
                }));
            }
        } else if (this.state.users.length) {
            const current = this.state.users.find(u => u.id === this.user.userId) || this.state.users[0];
            this.state.form.serviced_by_id = current ? current.id : "";
        }

        this.state.loading = false;
    }

    onGlobalDropdownClick(ev) {
        if (!ev.target.closest(".sf-tpl-select-wrap")) {
            this.state.showTemplateDropdown = false;
            this.state.showPartCategoryDropdown = false;
            this.state.showAssignedAssetsDropdown = false;
            this.state.showTaskCategoryDropdown = false;
            this.state.showBatchLocationDropdown = false;
        }
        if (!ev.target.closest(".sf-dd-wrap")) {
            this.state.showVehicleDropdown = false;
        }
        if (!ev.target.closest(".sf-cal-wrap")) {
            this.state.showServiceDateCalendar = false;
            this.state.showPurchaseDateCalendar = false;
        }
    }

    get transactionTypes() { return TRANSACTION_TYPES; }

    isSel(a, b) { return String(a) === String(b); }

    lineTotal(line) {
        return ((parseFloat(line.parts_cost) || 0) + (parseFloat(line.labor_cost) || 0)).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    get totals() {
        const parts = this.state.lines.reduce((s, l) => s + (parseFloat(l.parts_cost) || 0), 0);
        const labor = this.state.lines.reduce((s, l) => s + (parseFloat(l.labor_cost) || 0), 0);
        const subtotal = parts + labor;
        const grand = subtotal - (parseFloat(this.state.form.discount) || 0) + (parseFloat(this.state.form.tax_amount) || 0);
        const fmt = (v) => v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return { parts: fmt(parts), labor: fmt(labor), subtotal: fmt(subtotal), grand: fmt(grand) };
    }

    onField(key, value) { this.state.form[key] = value; }

    /* Custom calendar dropdown for Service Date (native <input type="date">
       replaced with the reference dropdown pattern used across the module). */
    get serviceDateCalendarDisplay() {
        if (!this.state.form.service_date) return "";
        const d = new Date(this.state.form.service_date + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${dd}-${mm}-${d.getFullYear()}`;
    }
    get serviceDateCalendarLabel() {
        return this.state.serviceDateCalendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    get serviceDateCalendarMonthOptions() {
        return SF_CAL_MONTH_NAMES.map((name, i) => ({ value: i, label: name }));
    }
    get serviceDateCalendarYearOptions() {
        return sfCalYearOptions(this.state.serviceDateCalendarMonth.getFullYear());
    }
    onServiceDateCalendarMonthSelect(ev) {
        const m = this.state.serviceDateCalendarMonth;
        this.state.serviceDateCalendarMonth = new Date(m.getFullYear(), parseInt(ev.target.value), 1);
    }
    onServiceDateCalendarYearSelect(ev) {
        const m = this.state.serviceDateCalendarMonth;
        this.state.serviceDateCalendarMonth = new Date(parseInt(ev.target.value), m.getMonth(), 1);
    }
    get serviceDateCalendarDays() {
        const view = this.state.serviceDateCalendarMonth;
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
    onToggleServiceDateCalendar(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showServiceDateCalendar) { this.state.showServiceDateCalendar = false; return; }
        const base = this.state.form.service_date ? new Date(this.state.form.service_date + "T00:00:00") : new Date();
        this.state.serviceDateCalendarMonth = new Date(base.getFullYear(), base.getMonth(), 1);
        this.state.showServiceDateCalendar = true;
    }
    onServiceDateCalendarNextMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.serviceDateCalendarMonth;
        this.state.serviceDateCalendarMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    onSelectServiceDate(iso) {
        if (!iso) return;
        this.onField("service_date", iso);
        this.state.showServiceDateCalendar = false;
    }

    /* Custom calendar dropdown for the "Add Batch" Purchase Date — separate
       instance from Service Date, distinct state/getter/method names. */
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

    get selectedVehicle() {
        return this.state.vehicles.find(v => this.isSel(v.id, this.state.form.vehicle_id));
    }
    get filteredVehicles() {
        const kw = (this.state.vehicleSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.vehicles;
        return this.state.vehicles.filter(v => (v.name || "").toLowerCase().includes(kw));
    }
    vehicleStatusMeta(v) { return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active; }
    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleDropdown = !this.state.showVehicleDropdown;
        this.state.vehicleSearchText = "";
    }
    onVehicleSearchInput(ev) { this.state.vehicleSearchText = ev.target.value; }
    onSelectVehicleFromDropdown(id) {
        this.state.form.vehicle_id = id;
        this.state.showVehicleDropdown = false;
    }

    get durationDisplay() {
        const hrs = parseFloat(this.state.form.total_duration) || 0;
        if (!hrs) return "-";
        const days = Math.floor(hrs / 24);
        const remHrs = Math.floor(hrs % 24);
        const mins = Math.round((hrs - Math.floor(hrs)) * 60);
        const parts = [];
        if (days) parts.push(days + "d");
        if (remHrs) parts.push(remHrs + "h");
        if (mins) parts.push(mins + "m");
        return parts.length ? parts.join(" ") : "-";
    }

    onOpenDurationModal() {
        const hrs = parseFloat(this.state.form.total_duration) || 0;
        this.state.durationForm = {
            days: Math.floor(hrs / 24),
            hours: Math.floor(hrs % 24),
            minutes: Math.round((hrs - Math.floor(hrs)) * 60),
        };
        this.state.showDurationModal = true;
    }
    onCloseDurationModal() { this.state.showDurationModal = false; }
    onSaveDuration() {
        const d = this.state.durationForm;
        const totalHours = (parseFloat(d.days) || 0) * 24 + (parseFloat(d.hours) || 0) + (parseFloat(d.minutes) || 0) / 60;
        this.state.form.total_duration = totalHours;
        this.state.showDurationModal = false;
    }

    _newLine(task_id) {
        return {
            key: "l" + (_lineSeq++), id: false, task_id: task_id || "", parts_cost: "", labor_cost: "",
            showDetails: false, showNoteInput: false, note: "", parts: [],
        };
    }

    onAddLine() {
        this.state.lines.push(this._newLine());
    }
    onRemoveLine(line) {
        this.state.lines = this.state.lines.filter(l => l.key !== line.key);
    }
    onLineTask(line, value) { line.task_id = value; }
    onLineField(line, key, value) { line[key] = value; }

    onToggleLineDetails(line) { line.showDetails = !line.showDetails; }
    onOpenLineNote(line) { line.showNoteInput = true; }

    productNameById(id) {
        const p = this.state.products.find(p => p.id === parseInt(id));
        return p ? p.name : "";
    }
    productCodeById(id) {
        const p = this.state.products.find(p => p.id === parseInt(id));
        return p && p.default_code ? p.default_code : "";
    }
    _blankPart() {
        return {
            name: "", default_code: "", cost: "", photo: "", category_id: false, category_name: "", assigned_vehicle_id: false,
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

    async _ensureProducts(force) {
        if (force || !this.state.products.length) {
            this.state.products = await this.orm.searchRead("product.product", [], ["id", "name", "default_code", "standard_price"], { limit: 200 });
        }
    }

    async onOpenLinePartsModal(line) {
        this.state.linePartsLineKey = line.key;
        this.state.linePartsSearch = "";
        this.state.showAddPartModal = false;
        this.state.newPart = this._blankPart();
        this.state.linePartsSelected = line.parts.map(p => parseInt(p.product_id)).filter(Boolean);
        await this._ensureProducts();
        this.state.showLinePartsModal = true;
    }
    onCloseLinePartsModal() { this.state.showLinePartsModal = false; }

    get filteredLineParts() {
        const kw = (this.state.linePartsSearch || "").toLowerCase().trim();
        if (!kw) return this.state.products;
        return this.state.products.filter(p => (p.name || "").toLowerCase().includes(kw));
    }

    onToggleLinePartSelect(productId) {
        const ids = this.state.linePartsSelected;
        const idx = ids.indexOf(productId);
        if (idx === -1) ids.push(productId);
        else ids.splice(idx, 1);
    }

    onConfirmLineParts() {
        const line = this.state.lines.find(l => l.key === this.state.linePartsLineKey);
        if (line) {
            line.parts = this.state.linePartsSelected.map(pid => {
                const existing = line.parts.find(p => parseInt(p.product_id) === pid);
                return existing || { key: "p" + (_lineSeq++), product_id: pid, quantity: 1 };
            });
        }
        this.state.showLinePartsModal = false;
    }

    onRemoveLinePart(line, part) {
        line.parts = line.parts.filter(p => p.key !== part.key);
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
        if (idx === -1) ids.push(productId);
        else ids.splice(idx, 1);
    }

    onConfirmTaskParts() {
        this.state.newTask.parts = this.state.taskPartsSelected.map(pid => {
            const existing = this.state.newTask.parts.find(p => parseInt(p.product_id) === pid);
            return existing || { key: "p" + (_lineSeq++), product_id: pid, quantity: 1 };
        });
        this.state.showTaskPartsModal = false;
    }

    async onOpenAddPartModal(context) {
        this.state.addPartContext = context || "line";
        this.state.newPart = this._blankPart();
        this.state.attemptedSavePart = false;
        this.state.showAddPartBatch = false;
        this.state.showPartCategoryDropdown = false;
        this.state.showAssignedAssetsDropdown = false;
        this.state.showBatchLocationDropdown = false;
        if (!this.state.partCategories.length) {
            this.state.partCategories = await this.orm.searchRead("product.category", [["name", "not in", ["All", "Expenses", "Saleable"]]], ["id", "name"], { limit: 200 });
        }
        this.state.showAddPartModal = true;
    }
    onCloseAddPartModal() { this.state.showAddPartModal = false; }
    onToggleAddPartBatch() { this.state.showAddPartBatch = !this.state.showAddPartBatch; }

    onTogglePartCategoryDropdown() { this.state.showPartCategoryDropdown = !this.state.showPartCategoryDropdown; }
    onSelectPartCategory(cat) {
        this.state.newPart.category_id = cat.id;
        this.state.newPart.category_name = cat.name;
        this.state.showPartCategoryDropdown = false;
    }
    onOpenAddCategoryModal() {
        this.state.showPartCategoryDropdown = false;
        this.state.newCategoryName = "";
        this.state.showAddCategoryModal = true;
    }
    onCloseAddCategoryModal() { this.state.showAddCategoryModal = false; }
    async onSaveNewCategory() {
        if (!this.state.newCategoryName) return;
        const created = await this.orm.create("product.category", [{ name: this.state.newCategoryName }]);
        this.state.partCategories = await this.orm.searchRead("product.category", [["name", "not in", ["All", "Expenses", "Saleable"]]], ["id", "name"], { limit: 200 });
        const cat = this.state.partCategories.find(c => c.id === created[0]);
        if (cat) this.onSelectPartCategory(cat);
        this.state.showAddCategoryModal = false;
    }

    get taskCategoryName() {
        const cat = this.state.taskCategories.find(c => this.isSel(c.id, this.state.newTask.category_id));
        return cat ? cat.name : "Select or Create a Category";
    }
    onToggleTaskCategoryDropdown() { this.state.showTaskCategoryDropdown = !this.state.showTaskCategoryDropdown; }
    onSelectTaskCategory(cat) {
        this.state.newTask.category_id = cat.id;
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
        this.state.taskCategories = await this.orm.searchRead("simply.fleet.service.task.category", [], ["id", "name"], { limit: 200 });
        const cat = this.state.taskCategories.find(c => c.id === created[0]);
        if (cat) this.onSelectTaskCategory(cat);
        this.state.showAddTaskCategoryModal = false;
    }

    get assignedAssetName() {
        const vid = this.state.newPart.assigned_vehicle_id;
        if (!vid) return "Assigned to all assets";
        const v = this.state.vehicles.find(v => v.id === vid);
        return v ? v.name : "Assigned to all assets";
    }
    onToggleAssignedAssetsDropdown() { this.state.showAssignedAssetsDropdown = !this.state.showAssignedAssetsDropdown; }
    onSelectAssignedAsset(vehicleId) {
        this.state.newPart.assigned_vehicle_id = vehicleId;
        this.state.showAssignedAssetsDropdown = false;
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

    async onSaveNewPart() {
        const np = this.state.newPart;
        if (!np.name) {
            this.state.attemptedSavePart = true;
            return;
        }
        const created = await this.orm.create("product.product", [{
            name: np.name,
            default_code: np.default_code || false,
            standard_price: parseFloat(np.cost) || 0,
            image_1920: np.photo ? np.photo.split(",")[1] : false,
            categ_id: np.category_id || undefined,
        }]);
        await this._ensureProducts(true);
        if (this.state.addPartContext === "task") {
            this.state.taskPartsSelected.push(created[0]);
        } else {
            this.state.linePartsSelected.push(created[0]);
        }
        this.state.showAddPartModal = false;
        this.state.newPart = this._blankPart();
    }
    onAddCustomField() {
        this.state.newPart.batch.customFields.push({ key: _batchCustomFieldSeq++, title: "", detail: "" });
    }
    onRemoveCustomField(key) {
        this.state.newPart.batch.customFields = this.state.newPart.batch.customFields.filter(cf => cf.key !== key);
    }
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
    onSaveNewBatchLocation() {
        if (!this.state.newBatchLocationName) return;
        const loc = { id: _batchLocSeq++, name: this.state.newBatchLocationName };
        this.state.batchLocations.push(loc);
        this.onSelectBatchLocation(loc);
        this.state.showAddBatchLocationModal = false;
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
        ev.target.value = "";
    }
    _addBatchAttachmentFiles(fileList) {
        Array.from(fileList).forEach(file => {
            this.state.newPart.batch.attachments.push({ key: "ba" + (_attachSeq++), name: file.name });
        });
    }
    onRemoveBatchAttachment(key) {
        this.state.newPart.batch.attachments = this.state.newPart.batch.attachments.filter(a => a.key !== key);
    }

    onOpenTaskPicker() {
        this.state.taskPickerSearch = "";
        this.state.taskPickerSelected = [];
        this.state.showTaskPickerModal = true;
    }
    onCloseTaskPicker() { this.state.showTaskPickerModal = false; }
    onToggleTaskPickerSelect(taskId) {
        const ids = this.state.taskPickerSelected;
        const idx = ids.indexOf(taskId);
        if (idx === -1) ids.push(taskId);
        else ids.splice(idx, 1);
    }
    onConfirmTaskPicker() {
        this.state.taskPickerSelected.forEach(taskId => {
            this.state.lines.push(this._newLine(taskId));
        });
        this.state.showTaskPickerModal = false;
    }

    get filteredLibraryTasks() {
        const kw = (this.state.taskLibrarySearch || "").toLowerCase().trim();
        if (!kw) return this.state.tasks;
        return this.state.tasks.filter(t => (t.name || "").toLowerCase().includes(kw));
    }
    get libraryGroups() {
        const groups = new Map();
        this.filteredLibraryTasks.forEach(t => {
            const key = t.category_name || "UNCATEGORIZED";
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(t);
        });
        return [...groups.entries()]
            .map(([name, tasks]) => ({ name, tasks }))
            .sort((a, b) => a.name === "UNCATEGORIZED" ? -1 : b.name === "UNCATEGORIZED" ? 1 : a.name.localeCompare(b.name));
    }
    get filteredPickerTasks() {
        const kw = (this.state.taskPickerSearch || "").toLowerCase().trim();
        if (!kw) return this.state.tasks;
        return this.state.tasks.filter(t => (t.name || "").toLowerCase().includes(kw));
    }
    get pickerGroups() {
        const groups = new Map();
        this.filteredPickerTasks.forEach(t => {
            const key = t.category_name || "UNCATEGORIZED";
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(t);
        });
        return [...groups.entries()]
            .map(([name, tasks]) => ({ name, tasks }))
            .sort((a, b) => a.name === "UNCATEGORIZED" ? -1 : b.name === "UNCATEGORIZED" ? 1 : a.name.localeCompare(b.name));
    }
    get hourOptions() { return Array.from({ length: 13 }, (_, i) => i); }
    get minuteOptions() { return [0, 15, 30, 45]; }

    isGroupExpanded(name) { return this.state.tplLibraryExpanded[name] !== false; }
    onToggleLibraryGroup(name) {
        this.state.tplLibraryExpanded[name] = !this.isGroupExpanded(name);
    }
    isGroupFullySelected(grp) {
        return grp.tasks.length > 0 && grp.tasks.every(t => this.state.newTemplate.taskIds.includes(t.id));
    }
    onToggleGroupSelectAll(grp) {
        const ids = this.state.newTemplate.taskIds;
        const allSelected = this.isGroupFullySelected(grp);
        grp.tasks.forEach(t => {
            const idx = ids.indexOf(t.id);
            if (allSelected && idx !== -1) ids.splice(idx, 1);
            else if (!allSelected && idx === -1) ids.push(t.id);
        });
    }

    taskNameById(id) {
        const t = this.state.tasks.find(t => t.id === id);
        return t ? t.name : "";
    }

    onToggleTemplateDropdown() { this.state.showTemplateDropdown = !this.state.showTemplateDropdown; }
    onFocusTplTitle() { if (this.tplTitleInputRef.el) this.tplTitleInputRef.el.focus(); }

    async onSelectTemplate(templateId) {
        this.state.showTemplateDropdown = false;
        const [tpl] = await this.orm.read("simply.fleet.service.template", [templateId], ["name", "task_line_ids"]);
        this.state.selectedTemplateName = tpl.name;
        if (tpl.task_line_ids && tpl.task_line_ids.length) {
            const lineRecs = await this.orm.read("simply.fleet.service.template.line", tpl.task_line_ids, ["task_id"]);
            this.state.lines = lineRecs
                .filter(l => Array.isArray(l.task_id))
                .map(l => this._newLine(l.task_id[0]));
        }
    }

    onOpenCreateTemplate() {
        this.state.showTemplateDropdown = false;
        this.state.newTemplate = { name: "", taskIds: [] };
        this.state.taskLibrarySearch = "";
        this.state.showCreateTemplateModal = true;
    }
    onCloseCreateTemplate() { this.state.showCreateTemplateModal = false; }

    onToggleTemplateTask(taskId) {
        const ids = this.state.newTemplate.taskIds;
        const idx = ids.indexOf(taskId);
        if (idx === -1) ids.push(taskId);
        else ids.splice(idx, 1);
    }

    async onSaveTemplate() {
        if (!this.state.newTemplate.name || !this.state.newTemplate.taskIds.length) return;
        const taskLineVals = this.state.newTemplate.taskIds.map((tid, idx) => [0, 0, { task_id: tid, sequence: (idx + 1) * 10 }]);
        const templateId = await this.orm.create("simply.fleet.service.template", [{
            name: this.state.newTemplate.name,
            task_line_ids: taskLineVals,
        }]);
        this.state.templates = await this.orm.searchRead("simply.fleet.service.template", [], ["id", "name"], { limit: 0 });
        this.state.showCreateTemplateModal = false;
        await this.onSelectTemplate(templateId[0]);
    }

    async onOpenAddTask(returnToTemplate, returnToPicker) {
        this.state.addTaskReturnToTemplate = !!returnToTemplate;
        this.state.addTaskReturnToPicker = !!returnToPicker;
        this.state.showTaskCategoryDropdown = false;
        this.state.attemptedSaveTask = false;
        if (returnToPicker) this.state.showTaskPickerModal = false;
        this.state.newTask = {
            id: false, name: "", category_id: "", comments: "",
            hours: 0, minutes: 0, is_recurring: false, apply_to_all: true,
            parts: [],
        };
        await this._ensureProducts();
        this.state.showAddTaskModal = true;
    }
    async onCloseAddTask() {
        if (this.state.standaloneTaskMode) {
            await this.action.doAction({ type: "ir.actions.client", tag: "sf_service_shell", params: { page: "tasks" } });
            return;
        }
        this.state.showAddTaskModal = false;
    }

    async onEditTaskParts(taskId) {
        this.state.addTaskReturnToTemplate = true;
        await this._ensureProducts();
        const [rec] = await this.orm.read("simply.fleet.service.task", [taskId], [
            "name", "category_id", "comments", "estimated_labor_hours", "estimated_labor_minutes",
            "is_recurring", "apply_to_all", "suggested_part_ids",
        ]);
        let parts = [];
        if (rec.suggested_part_ids && rec.suggested_part_ids.length) {
            const partRecs = await this.orm.read("simply.fleet.service.task.part", rec.suggested_part_ids, ["product_id", "quantity"]);
            parts = partRecs.map(p => ({
                key: "p" + (_lineSeq++),
                product_id: Array.isArray(p.product_id) ? p.product_id[0] : "",
                quantity: p.quantity,
            }));
        }
        this.state.newTask = {
            id: taskId,
            name: rec.name || "",
            category_id: Array.isArray(rec.category_id) ? rec.category_id[0] : "",
            comments: rec.comments || "",
            hours: rec.estimated_labor_hours || 0,
            minutes: rec.estimated_labor_minutes || 0,
            is_recurring: rec.is_recurring,
            apply_to_all: rec.apply_to_all,
            parts,
        };
        this.state.showAddTaskModal = true;
    }

    async _loadStandaloneTask(taskId) {
        await this._ensureProducts();
        const [rec] = await this.orm.read("simply.fleet.service.task", [taskId], [
            "name", "category_id", "comments", "estimated_labor_hours", "estimated_labor_minutes",
            "is_recurring", "apply_to_all", "suggested_part_ids",
        ]);
        let parts = [];
        if (rec.suggested_part_ids && rec.suggested_part_ids.length) {
            const partRecs = await this.orm.read("simply.fleet.service.task.part", rec.suggested_part_ids, ["product_id", "quantity"]);
            parts = partRecs.map(p => ({
                key: "p" + (_lineSeq++),
                product_id: Array.isArray(p.product_id) ? p.product_id[0] : "",
                quantity: p.quantity,
            }));
        }
        this.state.newTask = {
            id: taskId,
            name: rec.name || "",
            category_id: Array.isArray(rec.category_id) ? rec.category_id[0] : "",
            comments: rec.comments || "",
            hours: rec.estimated_labor_hours || 0,
            minutes: rec.estimated_labor_minutes || 0,
            is_recurring: rec.is_recurring,
            apply_to_all: rec.apply_to_all,
            parts,
        };
    }

    onRemovePart(part) {
        this.state.newTask.parts = this.state.newTask.parts.filter(p => p.key !== part.key);
    }

    async onSaveNewTask() {
        const t = this.state.newTask;
        if (!t.name) {
            this.state.attemptedSaveTask = true;
            return;
        }
        const vals = {
            name: t.name,
            category_id: t.category_id ? parseInt(t.category_id) : false,
            comments: t.comments || false,
            estimated_labor_hours: parseInt(t.hours) || 0,
            estimated_labor_minutes: parseInt(t.minutes) || 0,
            is_recurring: t.is_recurring,
            apply_to_all: t.apply_to_all,
        };
        let newTaskId = t.id;
        if (t.id) {
            await this.orm.write("simply.fleet.service.task", [t.id], vals);
            const existingPartIds = (await this.orm.searchRead("simply.fleet.service.task.part", [["task_id", "=", t.id]], ["id"], { limit: 0 })).map(p => p.id);
            if (existingPartIds.length) await this.orm.unlink("simply.fleet.service.task.part", existingPartIds);
            for (const p of t.parts.filter(p => p.product_id)) {
                await this.orm.create("simply.fleet.service.task.part", [{
                    task_id: t.id, product_id: parseInt(p.product_id), quantity: parseFloat(p.quantity) || 1,
                }]);
            }
        } else {
            const created = await this.orm.create("simply.fleet.service.task", [{
                ...vals,
                suggested_part_ids: t.parts
                    .filter(p => p.product_id)
                    .map(p => [0, 0, { product_id: parseInt(p.product_id), quantity: parseFloat(p.quantity) || 1 }]),
            }]);
            newTaskId = created[0];
        }
        const freshTasks = await this.orm.searchRead("simply.fleet.service.task", [], ["id", "name", "category_id"], { limit: 0 });
        this.state.tasks = freshTasks.map(tk => ({
            ...tk,
            category_name: Array.isArray(tk.category_id) ? tk.category_id[1].toUpperCase() : "",
        }));
        this.state.showAddTaskModal = false;
        if (this.state.standaloneTaskMode) {
            await this.action.doAction({ type: "ir.actions.client", tag: "sf_service_shell", params: { page: "tasks" } });
        } else if (this.state.addTaskReturnToTemplate) {
            this.state.showCreateTemplateModal = true;
            if (!t.id && !this.state.newTemplate.taskIds.includes(newTaskId)) {
                this.state.newTemplate.taskIds.push(newTaskId);
            }
        } else if (this.state.addTaskReturnToPicker) {
            this.state.showTaskPickerModal = true;
            if (!this.state.taskPickerSelected.includes(newTaskId)) {
                this.state.taskPickerSelected.push(newTaskId);
            }
        }
    }

    isSeqRowExpanded(tid) { return !!this.state.tplSeqExpanded[tid]; }
    onToggleSeqRow(tid) {
        const wasExpanded = !!this.state.tplSeqExpanded[tid];
        this.state.tplSeqExpanded = wasExpanded ? {} : { [tid]: true };
    }
    onRemoveSeqTask(tid) {
        this.state.newTemplate.taskIds = this.state.newTemplate.taskIds.filter(id => id !== tid);
    }

    async onCancel() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_service_shell", params: { page: "log" } });
    }

    async onSave() {
        const f = this.state.form;
        const vals = {
            vehicle_id: f.vehicle_id ? parseInt(f.vehicle_id) : false,
            service_date: f.service_date,
            service_time: f.service_time,
            serviced_by_id: f.serviced_by_id ? parseInt(f.serviced_by_id) : false,
            odometer_at_service: parseFloat(f.odometer_at_service) || 0,
            service_station: f.service_station || false,
            total_duration: parseFloat(f.total_duration) || 0,
            transaction_type: f.transaction_type || false,
            card_number: f.card_number || false,
            discount: parseFloat(f.discount) || 0,
            tax_amount: parseFloat(f.tax_amount) || 0,
            notes: f.notes || false,
            service_line_ids: this.state.lines
                .filter(l => l.task_id)
                .map(l => {
                    const lineVals = {
                        task_id: parseInt(l.task_id),
                        parts_cost: parseFloat(l.parts_cost) || 0,
                        labor_cost: parseFloat(l.labor_cost) || 0,
                        note: l.note || false,
                        part_product_ids: [[6, 0, l.parts.map(p => parseInt(p.product_id)).filter(Boolean)]],
                    };
                    return l.id ? [1, l.id, lineVals] : [0, 0, lineVals];
                }),
        };

        let resId = this.state.resId;
        if (resId) {
            await this.orm.write("simply.fleet.vehicle.service", [resId], vals);
        } else {
            const created = await this.orm.create("simply.fleet.vehicle.service", [vals]);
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
                    res_model: "simply.fleet.vehicle.service",
                    res_id: resId,
                }]);
                newIds.push(created[0]);
            }
            await this.orm.write("simply.fleet.vehicle.service", [resId], {
                attachment_ids: [[6, 0, existingIds.concat(newIds)]],
            });
        }

        await this.action.doAction({ type: "ir.actions.client", tag: "sf_service_shell", params: { page: "log" } });
    }
}

registry.category("actions").add("sf_service_form", SfServiceFormView);
