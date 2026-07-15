/** @odoo-module **/

import { Component, useState, useRef, onWillStart, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const TRANSACTION_TYPES = [
    { value: "cash", label: "Cash" },
    { value: "debit_card", label: "Debit Card" },
    { value: "credit_card", label: "Credit Card" },
    { value: "check", label: "Check" },
];

let _lineSeq = 1;

/* Custom-styled Add/Edit Service page (Simply Fleet reference look).
   Replaces the native ir.actions.act_window form for
   simply.fleet.vehicle.service create/edit. */
class SfServiceFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_service_form_root">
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
                    <div class="sf-form-field">
                        <label class="sf-form-label">Asset</label>
                        <select class="sf-form-select" t-on-change="onVehicleChange">
                            <option value="">Search assets</option>
                            <t t-foreach="state.vehicles" t-as="v" t-key="v.id">
                                <option t-att-value="v.id" t-att-selected="this.isSel(v.id, state.form.vehicle_id)"><t t-esc="v.name"/></option>
                            </t>
                        </select>
                    </div>
                    <t t-if="state.form.vehicle_id">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Service Date</label>
                        <input class="sf-form-input" type="date" t-att-value="state.form.service_date" t-on-change="(ev) => this.onField('service_date', ev.target.value)"/>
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
                        <select class="sf-form-select" t-on-change="(ev) => this.onField('service_station', ev.target.value)">
                            <option value="">Select station</option>
                            <t t-foreach="state.stations" t-as="s" t-key="s.id">
                                <option t-att-value="s.id" t-att-selected="this.isSel(s.id, state.form.service_station)"><t t-esc="s.name"/></option>
                            </t>
                        </select>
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
                                <td>
                                    <select class="sf-form-select" t-on-change="(ev) => this.onLineTask(line, ev.target.value)">
                                        <option value="">Select task</option>
                                        <t t-foreach="state.tasks" t-as="tk" t-key="tk.id">
                                            <option t-att-value="tk.id" t-att-selected="this.isSel(tk.id, line.task_id)"><t t-esc="tk.name"/></option>
                                        </t>
                                    </select>
                                </td>
                                <td><input class="sf-form-input" type="number" t-att-value="line.parts_cost" t-on-input="(ev) => this.onLineField(line, 'parts_cost', ev.target.value)"/></td>
                                <td><input class="sf-form-input" type="number" t-att-value="line.labor_cost" t-on-input="(ev) => this.onLineField(line, 'labor_cost', ev.target.value)"/></td>
                                <td class="sf-task-total"><t t-esc="this.lineTotal(line)"/></td>
                                <td class="sf-task-remove"><button class="sf-task-remove-btn" t-on-click="() => this.onRemoveLine(line)">&#10005;</button></td>
                            </tr>
                        </t>
                    </tbody>
                </table>

                <div class="sf-task-add-row">
                    <button class="sf-add-task-btn" t-on-click="onOpenTaskPicker">+ Add Task</button>
                </div>

                <div class="sf-tasks-total-row">
                    <span>Total</span>
                    <strong><t t-esc="totals.subtotal"/></strong>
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
            </t>
        </div>

        <div class="sf-card sf-form-card sf-form-panel"></div>
        </div>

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
                                    <input class="sf-form-input" type="text" t-att-value="state.newTask.name" t-on-input="(ev) => state.newTask.name = ev.target.value"/>
                                </div>
                            </div>
                            <div class="sf-form-col">
                                <div class="sf-form-field">
                                    <label class="sf-form-label">Service Task Category</label>
                                    <select class="sf-form-select" t-on-change="(ev) => state.newTask.category_id = ev.target.value">
                                        <option value="">Select or Create a Category</option>
                                        <t t-foreach="state.taskCategories" t-as="c" t-key="c.id">
                                            <option t-att-value="c.id" t-att-selected="this.isSel(c.id, state.newTask.category_id)"><t t-esc="c.name"/></option>
                                        </t>
                                    </select>
                                </div>
                            </div>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Comments</label>
                            <input class="sf-form-input" type="text" t-att-value="state.newTask.comments" t-on-input="(ev) => state.newTask.comments = ev.target.value"/>
                        </div>

                        <div class="sf-task-parts-box">
                            <div class="sf-form-label">Suggested Parts</div>
                            <t t-if="state.newTask.parts.length === 0">
                                <div class="sf-tpl-lib-empty">No parts added yet.</div>
                            </t>
                            <t t-foreach="state.newTask.parts" t-as="part" t-key="part.key">
                                <div class="sf-task-part-row">
                                    <select class="sf-form-select" t-on-change="(ev) => this.onPartField(part, 'product_id', ev.target.value)">
                                        <option value="">Select product</option>
                                        <t t-foreach="state.products" t-as="p" t-key="p.id">
                                            <option t-att-value="p.id" t-att-selected="this.isSel(p.id, part.product_id)"><t t-esc="p.name"/></option>
                                        </t>
                                    </select>
                                    <input class="sf-form-input" type="number" placeholder="Qty" t-att-value="part.quantity" t-on-input="(ev) => this.onPartField(part, 'quantity', ev.target.value)"/>
                                    <button class="sf-task-remove-btn" t-on-click="() => this.onRemovePart(part)">&#10005;</button>
                                </div>
                            </t>
                            <a class="sf-tpl-new-task-link" t-on-click="onAddTaskPart">+ Add Suggested Parts</a>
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
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.user = useService("user");
        this.tplTitleInputRef = useRef("tplTitleInput");

        const params = this.props.action && this.props.action.params || {};
        this.state = useState({
            loading: true,
            resId: params.resId || false,
            vehicles: [],
            stations: [],
            tasks: [],
            users: [],
            form: {
                vehicle_id: "",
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

        onWillStart(async () => this._load());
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
        const [vehicles, stations, tasks, users, templates, categories] = await Promise.all([
            this.orm.searchRead("simply.fleet.vehicle", [["active", "=", true]], ["id", "name"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.service.station", [], ["id", "name"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.service.task", [], ["id", "name", "category_id"], { limit: 0 }),
            this.orm.searchRead("res.users", [], ["id", "name"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.service.template", [], ["id", "name"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.service.task.category", [], ["id", "name"], { limit: 0 }),
        ]);
        this.state.vehicles = vehicles;
        this.state.stations = stations;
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
                "discount", "tax_amount", "notes", "service_line_ids",
            ]);
            Object.assign(this.state.form, {
                vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : "",
                service_date: rec.service_date || this.state.form.service_date,
                service_time: this._to24h(rec.service_time) || this.state.form.service_time,
                serviced_by_id: Array.isArray(rec.serviced_by_id) ? rec.serviced_by_id[0] : "",
                odometer_at_service: rec.odometer_at_service || "",
                service_station: Array.isArray(rec.service_station) ? rec.service_station[0] : "",
                total_duration: rec.total_duration || "",
                transaction_type: rec.transaction_type || "",
                card_number: rec.card_number || "",
                discount: rec.discount || "",
                tax_amount: rec.tax_amount || "",
                notes: rec.notes || "",
            });
            if (rec.service_line_ids && rec.service_line_ids.length) {
                const lineRecs = await this.orm.read("simply.fleet.vehicle.service.line", rec.service_line_ids, ["task_id", "parts_cost", "labor_cost"]);
                this.state.lines = lineRecs.map(l => ({
                    key: "l" + (_lineSeq++),
                    id: l.id,
                    task_id: Array.isArray(l.task_id) ? l.task_id[0] : "",
                    parts_cost: l.parts_cost || "",
                    labor_cost: l.labor_cost || "",
                }));
            }
        } else if (this.state.users.length) {
            const current = this.state.users.find(u => u.id === this.user.userId) || this.state.users[0];
            this.state.form.serviced_by_id = current ? current.id : "";
        }

        this.state.loading = false;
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
    onVehicleChange(ev) { this.state.form.vehicle_id = ev.target.value; }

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

    onAddLine() {
        this.state.lines.push({ key: "l" + (_lineSeq++), id: false, task_id: "", parts_cost: "", labor_cost: "" });
    }
    onRemoveLine(line) {
        this.state.lines = this.state.lines.filter(l => l.key !== line.key);
    }
    onLineTask(line, value) { line.task_id = value; }
    onLineField(line, key, value) { line[key] = value; }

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
            this.state.lines.push({ key: "l" + (_lineSeq++), id: false, task_id: taskId, parts_cost: "", labor_cost: "" });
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
                .map(l => ({ key: "l" + (_lineSeq++), id: false, task_id: l.task_id[0], parts_cost: "", labor_cost: "" }));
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
        if (returnToPicker) this.state.showTaskPickerModal = false;
        this.state.newTask = {
            id: false, name: "", category_id: "", comments: "",
            hours: 0, minutes: 0, is_recurring: false, apply_to_all: true,
            parts: [],
        };
        if (!this.state.products.length) {
            this.state.products = await this.orm.searchRead("product.product", [], ["id", "name"], { limit: 200 });
        }
        this.state.showAddTaskModal = true;
    }
    onCloseAddTask() { this.state.showAddTaskModal = false; }

    async onEditTaskParts(taskId) {
        this.state.addTaskReturnToTemplate = true;
        if (!this.state.products.length) {
            this.state.products = await this.orm.searchRead("product.product", [], ["id", "name"], { limit: 200 });
        }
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

    onAddTaskPart() {
        this.state.newTask.parts.push({ key: "p" + (_lineSeq++), product_id: "", quantity: 1 });
    }
    onPartField(part, key, value) { part[key] = value; }
    onRemovePart(part) {
        this.state.newTask.parts = this.state.newTask.parts.filter(p => p.key !== part.key);
    }

    async onSaveNewTask() {
        const t = this.state.newTask;
        if (!t.name) return;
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
        if (this.state.addTaskReturnToTemplate) {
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
            service_station: f.service_station ? parseInt(f.service_station) : false,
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
                    };
                    return l.id ? [1, l.id, lineVals] : [0, 0, lineVals];
                }),
        };

        if (this.state.resId) {
            await this.orm.write("simply.fleet.vehicle.service", [this.state.resId], vals);
        } else {
            await this.orm.create("simply.fleet.vehicle.service", [vals]);
        }
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_service_shell", params: { page: "log" } });
    }
}

registry.category("actions").add("sf_service_form", SfServiceFormView);
