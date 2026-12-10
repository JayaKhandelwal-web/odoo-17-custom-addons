/** @odoo-module **/

import { Component, useState, useRef, useEffect, onWillStart, onWillUnmount, useExternalListener, xml } from "@odoo/owl";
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
        <div class="sf-hdr sf-desktop-only">
            <div class="sf-title-wrap">
                <span class="sf-title"><t t-esc="state.newTask.id ? 'Edit Service Task' : 'Add Service Task'"/></span>
            </div>
            <div class="sf-hdr-right">
                <button class="sf-save-btn" t-on-click="onSaveNewTask">Save</button>
                <button class="sf-cancel-btn" t-on-click="onCloseAddTask">Cancel</button>
            </div>
        </div>
        <div class="sf-card sf-form-card sf-desktop-only">
            <div class="sf-form-grid">
                <div class="sf-form-col">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Service task name</label>
                        <input t-attf-class="sf-form-input{{ state.attemptedSaveTask and !state.newTask.name ? ' sf-input-invalid' : '' }}" type="text" placeholder="Service task name" t-att-value="state.newTask.name" t-on-input="(ev) => state.newTask.name = ev.target.value"/>
                        <t t-if="state.attemptedSaveTask and !state.newTask.name">
                            <div class="sf-required-msg">Service task name is required</div>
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
                <textarea class="sf-form-input sf-tk-comments" rows="2" placeholder="Comments" t-att-value="state.newTask.comments" t-on-input="(ev) => state.newTask.comments = ev.target.value"/>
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
                    <div class="sf-tk-divider"/>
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
        </div>

        <!-- Mobile — reuses the exact "Add/Edit Service Task" full-screen
             sheet already built for the Service Log's "+ Add Task" flow
             (see .sf-task-modal below), instead of the plain desktop
             form above, so the standalone Service Tasks catalog page
             matches it. -->
        <div class="sf-tpl-modal-overlay sf-mob-only">
            <div class="sf-task-modal">
                <div class="sf-task-modal-hdr">
                    <button type="button" class="sf-mob-tm-back sf-mob-only" t-on-click="onCloseAddTask" aria-label="Back">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
                    </button>
                    <span class="sf-mob-tm-title sf-mob-only">Service Task</span>
                    <button type="button" class="sf-mob-tm-save sf-mob-only" t-on-click="onSaveNewTask" aria-label="Save"></button>
                    <t t-if="state.newTask.id">
                        <button type="button" class="sf-mob-delete-btn sf-mob-tm-delete sf-mob-only" t-on-click="onOpenStandaloneTaskDeleteConfirm" aria-label="Delete">
                            <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" clip-rule="evenodd" d="M8.75 1A2.75 2.75 0 006 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 10.23 1.482l.149-.022.841 10.518A2.75 2.75 0 007.596 19h4.807a2.75 2.75 0 002.742-2.53l.841-10.52.149.023a.75.75 0 00.23-1.482A41.03 41.03 0 0014 4.193V3.75A2.75 2.75 0 0011.25 1h-2.5zM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4zM8.58 7.72a.75.75 0 00-1.5.06l.3 7.5a.75.75 0 101.5-.06l-.3-7.5zm4.34.06a.75.75 0 10-1.5-.06l-.3 7.5a.75.75 0 101.5.06l.3-7.5z"/></svg>
                        </button>
                    </t>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-grid">
                        <div class="sf-form-col">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Service task name</label>
                                <input t-attf-class="sf-form-input{{ state.attemptedSaveTask and !state.newTask.name ? ' sf-input-invalid' : '' }}" type="text" placeholder="Service task name" t-att-value="state.newTask.name" t-on-input="(ev) => state.newTask.name = ev.target.value"/>
                                <t t-if="state.attemptedSaveTask and !state.newTask.name">
                                    <div class="sf-required-msg">Service task name is required</div>
                                </t>
                            </div>
                        </div>
                        <div class="sf-form-col">
                            <div class="sf-form-field sf-mob-tm-cat-field">
                                <t t-if="state.newTask.category_id">
                                    <label class="sf-form-label sf-mob-tm-cat-float-label">Service Task Category</label>
                                </t>
                                <div class="sf-tpl-select-wrap sf-part-category-wrap">
                                    <t t-if="!state.newTask.category_id">
                                        <button type="button" class="sf-mob-tm-cat-btn" t-on-click="onToggleTaskCategoryDropdown">
                                            <span class="sf-mob-tm-cat-label">Service Task Category</span>
                                            <span class="sf-mob-tm-cat-value">Select</span>
                                        </button>
                                    </t>
                                    <t t-else="">
                                        <div class="sf-mob-tm-cat-filled-row">
                                            <span class="sf-mob-tm-cat-filled-value"><t t-esc="taskCategoryMobileValue"/></span>
                                            <span class="sf-mob-tm-cat-clear" t-on-click="onClearTaskCategoryMobile">&#10005;</span>
                                            <span class="sf-mob-tm-cat-modify" t-on-click="onToggleTaskCategoryDropdown">Modify</span>
                                        </div>
                                    </t>
                                    <t t-if="state.showTaskCategoryDropdown">
                                        <div class="sf-dd-backdrop" t-on-click="onToggleTaskCategoryDropdown"/>
                                        <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                            <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                                            <div class="sf-mob-tm-cat-sheet-hdr">
                                                <div class="sf-dd-title sf-mob-tm-cat-sheet-title">Service Task Category</div>
                                                <a class="sf-mob-tm-cat-new" t-on-click="onOpenAddTaskCategoryModal">+ New Category</a>
                                            </div>
                                            <div class="sf-dd-search">
                                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                                <input type="text" t-att-value="state.taskCategorySearch" t-on-input="(ev) => state.taskCategorySearch = ev.target.value" placeholder="Search" autofocus="autofocus"/>
                                                <label class="sf-dd-search-label">Search</label>
                                                <t t-if="state.taskCategorySearch">
                                                    <button type="button" class="sf-dd-search-clear" t-on-click.stop="() => state.taskCategorySearch = ''" aria-label="Clear search">&#10005;</button>
                                                </t>
                                            </div>
                                            <div class="sf-dd-list">
                                                <t t-foreach="filteredTaskCategoriesMobile" t-as="c" t-key="c.id">
                                                    <div class="sf-dd-item" t-on-click="() => this.onSelectTaskCategory(c)">
                                                        <span><t t-esc="c.name"/></span>
                                                    </div>
                                                </t>
                                                <t t-if="filteredTaskCategoriesMobile.length === 0">
                                                    <div class="sf-dd-empty">No matches</div>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="sf-form-field sf-mob-tm-comments-field">
                        <label class="sf-form-label">Comments</label>
                        <input class="sf-form-input" type="text" placeholder="Comments" t-att-value="state.newTask.comments" t-on-input="(ev) => state.newTask.comments = ev.target.value"/>
                    </div>

                    <div class="sf-task-parts-box">
                        <div class="sf-form-label">Suggested Parts</div>
                        <t t-if="state.newTask.parts.length === 0">
                            <div class="sf-tpl-lib-empty">No parts added yet.</div>
                        </t>
                        <t t-else="">
                            <div class="sf-mob-tm-parts-list">
                                <t t-foreach="state.newTask.parts" t-as="part" t-key="part.key">
                                    <div class="sf-mob-tm-parts-list-row">
                                        <span class="sf-mob-tm-parts-list-name"><t t-esc="this.productNameById(part.product_id)"/></span>
                                        <button type="button" class="sf-mob-tm-parts-list-remove" t-on-click="() => this.onRemovePart(part)">&#10005;</button>
                                    </div>
                                </t>
                            </div>
                        </t>
                        <a class="sf-tpl-new-task-link sf-task-select-part-link" t-on-click="onOpenTaskPartsModal">+ Add Suggested Parts</a>
                    </div>

                    <div class="sf-form-field sf-mob-tm-labor-field">
                        <label class="sf-form-label">Est. Labor Time</label>
                        <div class="sf-mob-tm-labor-row">
                            <div class="sf-mob-tm-labor-col">
                                <span class="sf-mob-tm-labor-caption">Hours</span>
                                <button type="button" class="sf-mob-tm-labor-select sf-mob-tm-labor-toggle" t-on-click.stop="() => this.onToggleLaborDropdown('hours')"><t t-esc="state.newTask.hours + 'h'"/></button>
                                <t t-if="state.laborTimeDropdown === 'hours'">
                                    <div class="sf-mob-inline-panel sf-mob-tm-labor-panel" t-on-click.stop="() => {}">
                                        <t t-foreach="hourOptions" t-as="h" t-key="h">
                                            <div class="sf-mob-inline-panel-item" t-att-class="h === state.newTask.hours ? 'sf-mob-inline-panel-item-active' : ''" t-on-click="() => this.onSelectLaborHours(h)"><t t-esc="h + 'h'"/></div>
                                        </t>
                                    </div>
                                </t>
                            </div>
                            <div class="sf-mob-tm-labor-col">
                                <span class="sf-mob-tm-labor-caption">Minutes</span>
                                <button type="button" class="sf-mob-tm-labor-select sf-mob-tm-labor-toggle" t-on-click.stop="() => this.onToggleLaborDropdown('minutes')"><t t-esc="(state.newTask.minutes &lt; 10 ? '0' + state.newTask.minutes : state.newTask.minutes) + 'm'"/></button>
                                <t t-if="state.laborTimeDropdown === 'minutes'">
                                    <div class="sf-mob-inline-panel sf-mob-tm-labor-panel" t-on-click.stop="() => {}">
                                        <t t-foreach="minuteOptions" t-as="m" t-key="m">
                                            <div class="sf-mob-inline-panel-item" t-att-class="m === state.newTask.minutes ? 'sf-mob-inline-panel-item-active' : ''" t-on-click="() => this.onSelectLaborMinutes(m)"><t t-esc="(m &lt; 10 ? '0' + m : m) + 'm'"/></div>
                                        </t>
                                    </div>
                                </t>
                            </div>
                        </div>
                    </div>

                    <div class="sf-mob-section-card sf-mob-tm-checks-box">
                        <label class="sf-mf-checkbox-row2 sf-mob-tm-check-recurring">
                            <input type="checkbox" t-att-checked="state.newTask.is_recurring" t-on-change="(ev) => state.newTask.is_recurring = ev.target.checked"/>
                            Recurring task
                        </label>
                        <label class="sf-mf-checkbox-row2 sf-mob-tm-check-applyall">
                            <input type="checkbox" t-att-checked="state.newTask.apply_to_all" t-on-change="(ev) => state.newTask.apply_to_all = ev.target.checked"/>
                            Apply to all assets
                        </label>
                    </div>

                    <div class="sf-mob-tm-footnote">* You can set reminders for recurring tasks only</div>
                </div>
            </div>
        </div>

        <t t-if="state.showMobConfirmDialog">
            <div class="sf-mob-rp-overlay sf-mob-only" t-on-click="onCloseMobConfirmDialog">
                <div class="sf-mob-rp-dialog" t-on-click.stop="() => {}">
                    <div class="sf-mob-rp-icon">
                        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#f5a623" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div class="sf-mob-rp-title"><t t-esc="mobConfirmDialogConfig.title"/></div>
                    <div class="sf-mob-rp-text"><t t-esc="mobConfirmDialogConfig.text"/></div>
                    <div class="sf-mob-rp-actions">
                        <button class="sf-mob-rp-btn-cancel" t-on-click="onCloseMobConfirmDialog"><t t-esc="mobConfirmDialogConfig.cancelLabel"/></button>
                        <button class="sf-mob-rp-btn-confirm" t-on-click="onConfirmMobDialog"><t t-esc="mobConfirmDialogConfig.confirmLabel"/></button>
                    </div>
                </div>
            </div>
        </t>
    </t>
    <t t-else="">
    <div class="sf-hdr">
        <button class="sf-mob-back-btn sf-mob-only" t-on-click="onCancel" aria-label="Back">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Service' : 'Add Service'"/></span>
        </div>
        <div class="sf-hdr-right">
            <t t-if="state.resId">
                <button type="button" class="sf-mob-delete-btn sf-mob-only" t-on-click="onOpenDeleteConfirm" aria-label="Delete">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>
            </t>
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
        <div class="sf-mob-veh-bar sf-mob-only" t-on-click="onToggleVehicleDropdown">
            <span class="sf-mob-veh-icon"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:22px;height:22px;"/></span>
            <span class="sf-mob-veh-name"><t t-esc="selectedVehicle ? selectedVehicle.name : 'Select asset'"/></span>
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

        <t t-if="state.showVehicleDropdown or state.showServicedByDropdown">
            <div class="sf-dd-backdrop sf-mob-only"/>
        </t>

        <div class="sf-form-panels-row">
        <div class="sf-card sf-form-card sf-form-panel">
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
            </div>

            <t t-if="state.form.vehicle_id or isMobileView">
            <div class="sf-mob-svc-card sf-mob-only">
                <div class="sf-mob-section-title sf-mob-section-title-first">Service Details</div>
                <div class="sf-form-field">
                    <label class="sf-form-label">Date</label>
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
                    <label class="sf-form-label">Time</label>
                    <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onOpenTimeClock">
                        <span><t t-esc="serviceTimeDisplay"/></span>
                        <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                    </button>
                </div>
                <div class="sf-form-field sf-mob-field-span2" t-att-class="(state.form.last_service_odo or showHighOdometerWarning) ? 'sf-mob-odo-has-hint' : ''">
                    <label class="sf-form-label">Odometer</label>
                    <div class="sf-input-suffix-wrap">
                        <input class="sf-form-input" t-att-class="showHighOdometerWarning ? 'sf-input-invalid' : ''" type="number" placeholder="Odometer" t-att-value="state.form.odometer_at_service" t-on-input="(ev) => this.onField('odometer_at_service', ev.target.value)"/>
                        <span class="sf-input-suffix sf-mob-odo-suffix">Km</span>
                    </div>
                    <t t-if="state.form.last_service_odo or showHighOdometerWarning">
                        <div class="sf-odo-hint-below">
                            <t t-if="state.form.last_service_odo">
                                <div class="sf-task-recurring-hint" t-att-class="showHighOdometerWarning ? 'sf-hint-danger' : ''" style="margin-left:0;">
                                    Last Odo: <t t-esc="state.form.last_service_odo"/> Km
                                    <t t-if="state.form.last_service_odo_date"> on <t t-esc="state.form.last_service_odo_date"/></t>
                                </div>
                            </t>
                            <t t-if="showHighOdometerWarning">
                                <div class="sf-required-msg">Unusually high odometer reading detected.<br/>Kindly validate for accuracy.</div>
                            </t>
                        </div>
                    </t>
                </div>
            </div>
            </t>

            <div class="sf-form-grid">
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
                    <div class="sf-form-field sf-desktop-only" style="visibility:hidden;pointer-events:none;height:59px" aria-hidden="true"><label class="sf-form-label">&#160;</label><div class="sf-form-input">&#160;</div></div>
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

            <t t-if="state.form.vehicle_id or isMobileView">
            <div class="sf-tasks-box">
                <div class="sf-form-section-title sf-desktop-only">Service Tasks <span class="sf-task-count-badge" t-if="state.lines.length"><t t-esc="state.lines.length"/></span></div>

                <div class="sf-mob-svc-tasks-row sf-mob-only">
                    <span class="sf-mob-svc-tasks-label">Service Tasks (<t t-esc="state.lines.length"/>)</span>
                </div>

                <div class="sf-tpl-select-wrap sf-desktop-only">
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

                <t t-if="state.lines.length or !isMobileView">
                <div class="sf-mob-tasks-list sf-mob-only">
                    <t t-foreach="state.lines" t-as="line" t-key="line.key">
                        <div class="sf-mob-tasks-list-row" t-on-click="() => this.onOpenMobLineDetail(line)">
                            <span class="sf-mob-tasks-list-name"><t t-esc="this.taskNameById(line.task_id)"/></span>
                            <span class="sf-mob-tasks-list-amount"><t t-esc="this.lineTotal(line)"/> INR</span>
                            <svg class="sf-tpl-lib-group-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg>
                        </div>
                    </t>
                </div>
                <table class="sf-task-tbl sf-desktop-only">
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
                                    <t t-if="line.task_id"><div class="sf-task-plain-name"><t t-esc="this.taskNameById(line.task_id)"/></div></t>
                                    <t t-else="">
                                    <select class="sf-form-select" t-on-change="(ev) => this.onLineTask(line, ev.target.value)">
                                        <option value="">Select task</option>
                                        <t t-foreach="state.tasks" t-as="tk" t-key="tk.id">
                                            <option t-att-value="tk.id" t-att-selected="this.isSel(tk.id, line.task_id)"><t t-esc="tk.name"/></option>
                                        </t>
                                    </select>
                                    </t>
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

                <div class="sf-task-add-row sf-desktop-only">
                    <button class="sf-add-task-btn" t-on-click="onOpenTaskPicker">+ Add Task</button>
                </div>

                <div class="sf-tasks-summary">
                    <div class="sf-form-field sf-inline-form-field sf-desktop-only">
                        <label class="sf-form-label">Discount</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" type="number" t-att-value="state.form.discount" t-on-input="(ev) => this.onField('discount', ev.target.value)"/>
                            <span class="sf-input-suffix">INR</span>
                        </div>
                    </div>
                    <div class="sf-form-field sf-inline-form-field sf-desktop-only">
                        <label class="sf-form-label">Tax</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" type="number" t-att-value="state.form.tax_amount" t-on-input="(ev) => this.onField('tax_amount', ev.target.value)"/>
                            <span class="sf-input-suffix">INR</span>
                        </div>
                    </div>
                    <div class="sf-mob-tasks-summary-row sf-mob-only">
                        <div class="sf-mob-tasks-summary-box">
                            <input class="sf-mob-tasks-summary-input" type="number" placeholder="Discount" t-att-value="state.form.discount" t-on-input="(ev) => this.onField('discount', ev.target.value)"/>
                            <span class="sf-mob-tasks-summary-label">Discount</span>
                            <span class="sf-mob-tasks-summary-suffix">INR</span>
                        </div>
                        <div class="sf-mob-tasks-summary-box">
                            <input class="sf-mob-tasks-summary-input" type="number" placeholder="Tax" t-att-value="state.form.tax_amount" t-on-input="(ev) => this.onField('tax_amount', ev.target.value)"/>
                            <span class="sf-mob-tasks-summary-label">Tax</span>
                            <span class="sf-mob-tasks-summary-suffix">INR</span>
                        </div>
                    </div>
                    <div class="sf-tasks-total-row sf-tasks-grand-total">
                        <span>Grand Total</span>
                        <strong><t t-esc="totals.grand"/></strong>
                    </div>
                </div>
                </t>
                <button type="button" class="sf-mob-svc-tasks-btn sf-mob-only" t-on-click="onOpenTaskPicker">+ Add/Modify Service Tasks</button>
            </div>

            <t t-if="state.lines.length or !isMobileView">
            <div class="sf-duration-row sf-desktop-only">
                <span class="sf-form-label">Total Duration</span>
                <span class="sf-duration-value"><t t-esc="durationDisplay"/></span>
                <button type="button" class="sf-duration-edit-btn" t-on-click="onOpenDurationModal">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                </button>
            </div>
            </t>

            <div class="sf-mob-svc-card sf-mob-only">
                <div class="sf-mob-section-title">Service Information</div>
                <div class="sf-form-field sf-mob-field-span2">
                    <label class="sf-form-label">Service Center</label>
                    <input class="sf-form-input" type="text" placeholder="Service Center" t-att-value="state.form.service_station" t-on-input="(ev) => this.onField('service_station', ev.target.value)"/>
                </div>
                <div class="sf-form-field sf-mob-field-span2">
                    <label class="sf-form-label">Transaction Type</label>
                    <button type="button" class="sf-form-select sf-mob-txn-toggle" t-on-click.stop="onToggleTxnTypeDropdown">
                        <t t-esc="selectedTxnTypeName"/>
                    </button>
                    <t t-if="state.showTxnTypeDropdown">
                        <div class="sf-mob-inline-panel" t-on-click.stop="() => {}">
                            <t t-foreach="transactionTypes" t-as="tt" t-key="tt.value">
                                <div class="sf-mob-inline-panel-item" t-att-class="tt.value === state.form.transaction_type ? 'sf-mob-inline-panel-item-active' : ''" t-on-click="() => this.onSelectTxnType(tt.value)"><t t-esc="tt.label"/></div>
                            </t>
                        </div>
                    </t>
                </div>
                <t t-if="showMobCardNumberField">
                    <div class="sf-form-field sf-mob-field-span2">
                        <label class="sf-form-label"><t t-esc="mobCardNumberLabel"/></label>
                        <input class="sf-form-input" type="tel" inputmode="numeric" t-att-placeholder="mobCardNumberLabel" t-att-maxlength="state.form.transaction_type === 'credit_card' or state.form.transaction_type === 'debit_card' ? 4 : null" t-att-value="state.form.card_number" t-on-input="onCardNumberInput"/>
                    </div>
                </t>
                <div class="sf-form-field sf-mob-field-span2">
                    <label class="sf-form-label">Serviced By</label>
                    <div class="sf-mob-filled-by-row">
                        <span class="sf-mob-filled-by-name"><t t-esc="selectedServicedByName"/></span>
                        <a class="sf-mob-filled-by-change" t-on-click="onToggleServicedByDropdown">Change</a>
                    </div>
                    <t t-if="state.showServicedByDropdown">
                        <div class="sf-dd-panel sf-mob-only" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                            <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                            <div class="sf-dd-title">Select user</div>
                            <div class="sf-dd-search">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                <input type="text" t-att-value="state.servicedBySearchText" t-on-input="onServicedBySearchInput" placeholder="Search" autofocus="autofocus"/>
                                <label class="sf-dd-search-label">Search</label>
                                <t t-if="state.servicedBySearchText">
                                    <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearServicedBySearch" aria-label="Clear search">&#10005;</button>
                                </t>
                            </div>
                            <div class="sf-dd-list">
                                <t t-foreach="filteredUsers" t-as="u" t-key="u.id">
                                    <div class="sf-dd-item sf-mob-driver-item" t-att-class="this.isSel(u.id, state.form.serviced_by_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectServicedBy(u.id)">
                                        <span class="sf-mob-driver-avatar">
                                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                                        </span>
                                        <span class="sf-mob-driver-info">
                                            <span class="sf-mob-driver-name"><t t-esc="u.name"/></span>
                                            <t t-if="u.email or u.login">
                                                <span class="sf-mob-driver-email"><t t-esc="u.email or u.login"/></span>
                                            </t>
                                        </span>
                                    </div>
                                </t>
                                <t t-if="filteredUsers.length === 0">
                                    <div class="sf-dd-empty">No matches</div>
                                </t>
                            </div>
                        </div>
                    </t>
                </div>
            </div>

            <div class="sf-form-grid">
                <div class="sf-form-col">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Transaction Type</label>
                        <select class="sf-form-select" t-on-change="(ev) => this.onSelectTxnType(ev.target.value)">
                            <option value="">Select type</option>
                            <t t-foreach="transactionTypes" t-as="tt" t-key="tt.value">
                                <option t-att-value="tt.value" t-att-selected="tt.value === state.form.transaction_type"><t t-esc="tt.label"/></option>
                            </t>
                        </select>
                    </div>
                </div>
                <div class="sf-form-col">
                    <div class="sf-form-field">
                        <label class="sf-form-label"><t t-esc="state.form.transaction_type === 'credit_card' or state.form.transaction_type === 'debit_card' ? 'Card Number' : 'Check Number'"/></label>
                        <input class="sf-form-input" type="tel" inputmode="numeric" t-att-placeholder="state.form.transaction_type === 'credit_card' or state.form.transaction_type === 'debit_card' ? 'Last 4 digits' : 'Check Number'" t-att-maxlength="state.form.transaction_type === 'credit_card' or state.form.transaction_type === 'debit_card' ? 4 : null" t-att-value="state.form.card_number" t-on-input="onCardNumberInput"/>
                    </div>
                </div>
            </div>

            <div class="sf-mob-svc-card sf-mob-only">
                <div class="sf-mob-section-title">Comments &amp; Attachments</div>
                <div class="sf-form-field sf-mob-field-span2">
                    <label class="sf-form-label">Comments</label>
                    <textarea class="sf-form-textarea" rows="1" t-ref="commentsTextarea" t-att-placeholder="isMobileView ? 'Add comments...' : 'Comments'" t-on-input="(ev) => this.onField('notes', ev.target.value)"><t t-esc="state.form.notes"/></textarea>
                </div>
                <div class="sf-form-field sf-mob-field-span2">
                    <div class="sf-mob-attach-row">
                        <t t-foreach="state.form.attachments" t-as="att" t-key="att.key">
                            <img class="sf-mob-attach-thumb" t-att-src="this.attachmentSrc(att)" t-att-alt="att.name" t-on-click="() => this.onViewAttachment(att)"/>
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
                </div>
            </div>

            <div class="sf-form-field sf-desktop-only">
                <label class="sf-form-label">Comments</label>
                <textarea class="sf-form-textarea" t-on-input="(ev) => this.onField('notes', ev.target.value)"><t t-esc="state.form.notes"/></textarea>
            </div>

            <div class="sf-form-field sf-desktop-only">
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
            <input type="file" multiple="multiple" class="sf-attach-file-input" t-ref="attachmentInput" t-on-change="onAttachmentFileChange" style="display:none;"/>
            <input type="file" accept="image/*" capture="environment" class="sf-attach-file-input" t-ref="attachmentInputCamera" t-on-change="onAttachmentFileChange" style="display:none;"/>
            <input type="file" accept="image/*" multiple="multiple" class="sf-attach-file-input" t-ref="attachmentInputGallery" t-on-change="onAttachmentFileChange" style="display:none;"/>
            </t>
        </div>

        <div class="sf-card sf-form-card sf-form-panel"></div>
        </div>

        <t t-if="state.showAddReceiptSheet">
            <div class="sf-dd-backdrop sf-mob-only" t-on-click="onCloseAddReceiptSheet"/>
            <div class="sf-mob-settings-sheet sf-mob-receipt-sheet sf-mob-only">
                <div class="sf-dd-handle-wrap" t-on-click="onCloseAddReceiptSheet"><div class="sf-dd-handle"/></div>
                <div class="sf-mob-settings-title">Add Attachment</div>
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
                        <button type="button" class="sf-mob-tm-back sf-mob-only" t-on-click="onCloseAddTask" aria-label="Back">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
                        </button>
                        <span class="sf-desktop-only"><t t-esc="state.newTask.id ? 'Edit Service Task' : 'Add Service Task'"/></span>
                        <span class="sf-mob-tm-title sf-mob-only">Service Task</span>
                        <button class="sf-mf-close sf-desktop-only" t-on-click="onCloseAddTask">&#10005;</button>
                        <button type="button" class="sf-mob-tm-save sf-mob-only" t-on-click="onSaveNewTask" aria-label="Save"></button>
                    </div>
                    <div class="sf-task-modal-body">
                        <div class="sf-form-grid">
                            <div class="sf-form-col">
                                <div class="sf-form-field">
                                    <label class="sf-form-label">Service task name</label>
                                    <input t-attf-class="sf-form-input{{ state.attemptedSaveTask and !state.newTask.name ? ' sf-input-invalid' : '' }}" type="text" placeholder="Service task name" t-att-value="state.newTask.name" t-on-input="(ev) => state.newTask.name = ev.target.value"/>
                                    <t t-if="state.attemptedSaveTask and !state.newTask.name">
                                        <div class="sf-required-msg">Service task name is required</div>
                                    </t>
                                </div>
                            </div>
                            <div class="sf-form-col">
                                <div class="sf-form-field sf-mob-tm-cat-field">
                                    <label class="sf-form-label sf-desktop-only">Service Task Category</label>
                                    <t t-if="state.newTask.category_id">
                                        <label class="sf-form-label sf-mob-only sf-mob-tm-cat-float-label">Service Task Category</label>
                                    </t>
                                    <div class="sf-tpl-select-wrap sf-part-category-wrap">
                                        <button type="button" class="sf-form-select sf-tpl-select-btn sf-desktop-only" t-on-click="onToggleTaskCategoryDropdown">
                                            <span><t t-esc="taskCategoryName"/></span>
                                        </button>
                                        <t t-if="!state.newTask.category_id">
                                            <button type="button" class="sf-mob-tm-cat-btn sf-mob-only" t-on-click="onToggleTaskCategoryDropdown">
                                                <span class="sf-mob-tm-cat-label">Service Task Category</span>
                                                <span class="sf-mob-tm-cat-value">Select</span>
                                            </button>
                                        </t>
                                        <t t-else="">
                                            <div class="sf-mob-tm-cat-filled-row sf-mob-only">
                                                <span class="sf-mob-tm-cat-filled-value"><t t-esc="taskCategoryMobileValue"/></span>
                                                <span class="sf-mob-tm-cat-clear" t-on-click="onClearTaskCategoryMobile">&#10005;</span>
                                                <span class="sf-mob-tm-cat-modify" t-on-click="onToggleTaskCategoryDropdown">Modify</span>
                                            </div>
                                        </t>
                                        <t t-if="state.showTaskCategoryDropdown">
                                            <div class="sf-tpl-dropdown sf-desktop-only">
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
                                            <div class="sf-dd-backdrop sf-mob-only"/>
                                            <div class="sf-dd-panel sf-mob-only" t-on-click.stop="() => {}">
                                                <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                                                <div class="sf-mob-tm-cat-sheet-hdr">
                                                    <div class="sf-dd-title sf-mob-tm-cat-sheet-title">Service Task Category</div>
                                                    <a class="sf-mob-tm-cat-new" t-on-click="onOpenAddTaskCategoryModal">+ New Category</a>
                                                </div>
                                                <div class="sf-dd-search">
                                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                                    <input type="text" t-att-value="state.taskCategorySearch" t-on-input="(ev) => state.taskCategorySearch = ev.target.value" placeholder="Search" autofocus="autofocus"/>
                                                    <label class="sf-dd-search-label">Search</label>
                                                    <t t-if="state.taskCategorySearch">
                                                        <button type="button" class="sf-dd-search-clear" t-on-click.stop="() => state.taskCategorySearch = ''" aria-label="Clear search">&#10005;</button>
                                                    </t>
                                                </div>
                                                <div class="sf-dd-list">
                                                    <t t-foreach="filteredTaskCategoriesMobile" t-as="c" t-key="c.id">
                                                        <div class="sf-dd-item" t-on-click="() => this.onSelectTaskCategory(c)">
                                                            <span><t t-esc="c.name"/></span>
                                                        </div>
                                                    </t>
                                                    <t t-if="filteredTaskCategoriesMobile.length === 0">
                                                        <div class="sf-dd-empty">No matches</div>
                                                    </t>
                                                </div>
                                            </div>
                                        </t>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="sf-form-field sf-mob-tm-comments-field">
                            <label class="sf-form-label">Comments</label>
                            <input class="sf-form-input" type="text" placeholder="Comments" t-att-value="state.newTask.comments" t-on-input="(ev) => state.newTask.comments = ev.target.value"/>
                        </div>

                        <div class="sf-task-parts-box">
                            <div class="sf-task-parts-hint sf-desktop-only">These will be suggested as defaults when this task is used in a work order.</div>
                            <div class="sf-form-label">Suggested Parts</div>
                            <t t-if="state.newTask.parts.length === 0">
                                <div class="sf-tpl-lib-empty">No parts added yet.</div>
                            </t>
                            <t t-else="">
                                <table class="sf-task-parts-table sf-desktop-only">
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
                                <div class="sf-mob-tm-parts-list sf-mob-only">
                                    <t t-foreach="state.newTask.parts" t-as="part" t-key="part.key">
                                        <div class="sf-mob-tm-parts-list-row">
                                            <span class="sf-mob-tm-parts-list-name"><t t-esc="this.productNameById(part.product_id)"/></span>
                                            <button type="button" class="sf-mob-tm-parts-list-remove" t-on-click="() => this.onRemovePart(part)">&#10005;</button>
                                        </div>
                                    </t>
                                </div>
                            </t>
                            <a class="sf-tpl-new-task-link sf-task-select-part-link" t-on-click="onOpenTaskPartsModal">+ Add Suggested Parts</a>
                        </div>

                        <div class="sf-form-field sf-mob-tm-labor-field">
                            <label class="sf-form-label">Est. Labor Time</label>
                            <div class="sf-labor-time-row sf-desktop-only">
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
                            <div class="sf-mob-tm-labor-row sf-mob-only">
                                <div class="sf-mob-tm-labor-col">
                                    <span class="sf-mob-tm-labor-caption">Hours</span>
                                    <button type="button" class="sf-mob-tm-labor-select sf-mob-tm-labor-toggle" t-on-click.stop="() => this.onToggleLaborDropdown('hours')"><t t-esc="state.newTask.hours + 'h'"/></button>
                                    <t t-if="state.laborTimeDropdown === 'hours'">
                                        <div class="sf-mob-inline-panel sf-mob-tm-labor-panel" t-on-click.stop="() => {}">
                                            <t t-foreach="hourOptions" t-as="h" t-key="h">
                                                <div class="sf-mob-inline-panel-item" t-att-class="h === state.newTask.hours ? 'sf-mob-inline-panel-item-active' : ''" t-on-click="() => this.onSelectLaborHours(h)"><t t-esc="h + 'h'"/></div>
                                            </t>
                                        </div>
                                    </t>
                                </div>
                                <div class="sf-mob-tm-labor-col">
                                    <span class="sf-mob-tm-labor-caption">Minutes</span>
                                    <button type="button" class="sf-mob-tm-labor-select sf-mob-tm-labor-toggle" t-on-click.stop="() => this.onToggleLaborDropdown('minutes')"><t t-esc="(state.newTask.minutes &lt; 10 ? '0' + state.newTask.minutes : state.newTask.minutes) + 'm'"/></button>
                                    <t t-if="state.laborTimeDropdown === 'minutes'">
                                        <div class="sf-mob-inline-panel sf-mob-tm-labor-panel" t-on-click.stop="() => {}">
                                            <t t-foreach="minuteOptions" t-as="m" t-key="m">
                                                <div class="sf-mob-inline-panel-item" t-att-class="m === state.newTask.minutes ? 'sf-mob-inline-panel-item-active' : ''" t-on-click="() => this.onSelectLaborMinutes(m)"><t t-esc="(m &lt; 10 ? '0' + m : m) + 'm'"/></div>
                                            </t>
                                        </div>
                                    </t>
                                </div>
                            </div>
                        </div>

                        <div class="sf-mob-section-card sf-mob-tm-checks-box">
                            <label class="sf-mf-checkbox-row2 sf-mob-tm-check-recurring">
                                <input type="checkbox" t-att-checked="state.newTask.is_recurring" t-on-change="(ev) => state.newTask.is_recurring = ev.target.checked"/>
                                Recurring task
                            </label>
                            <div class="sf-task-recurring-hint sf-desktop-only">Recurring reminders can only be set for recurring service tasks</div>
                            <label class="sf-mf-checkbox-row2 sf-mob-tm-check-applyall">
                                <input type="checkbox" t-att-checked="state.newTask.apply_to_all" t-on-change="(ev) => state.newTask.apply_to_all = ev.target.checked"/>
                                Apply to all assets
                            </label>
                        </div>

                        <div class="sf-mob-tm-footnote sf-mob-only">* You can set reminders for recurring tasks only</div>
                    </div>
                    <div class="sf-task-modal-footer sf-desktop-only">
                        <button class="sf-save-btn" t-on-click="onSaveNewTask">Save</button>
                    </div>
                </div>
            </div>
        </t>

        <t t-if="state.showMobLineDetail and mobActiveLine">
            <div class="sf-mob-ld-screen sf-mob-only">
                <div class="sf-task-modal-hdr sf-mob-ld-hdr">
                    <button type="button" class="sf-mob-tm-back" t-on-click="onCloseMobLineDetail" aria-label="Back">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
                    </button>
                    <span class="sf-mob-tm-title sf-mob-ld-title"><t t-esc="this.taskNameById(mobActiveLine.task_id).toUpperCase()"/></span>
                    <button type="button" class="sf-mob-ld-delete" t-on-click="onOpenRemoveTaskConfirm" aria-label="Delete task">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                    </button>
                    <button type="button" class="sf-mob-tm-save" t-on-click="onCloseMobLineDetail" aria-label="Save"></button>
                </div>
                <div class="sf-mob-ld-body">
                    <div class="sf-mob-ld-card">
                        <div class="sf-mob-ld-card-hdr">PARTS CONSUMED</div>
                        <t t-if="mobActiveLine.parts.length === 0">
                            <div class="sf-mob-ld-hint">You can add a part by clicking the button below</div>
                        </t>
                        <t t-else="">
                            <t t-foreach="mobActiveLine.parts" t-as="part" t-key="part.key">
                                <div class="sf-mob-ld-part-card">
                                    <div class="sf-mob-ld-part-card-hdr">
                                        <span class="sf-mob-ld-part-name"><t t-esc="this.productNameById(part.product_id)"/></span>
                                        <button type="button" class="sf-mob-ld-part-remove" t-on-click="() => this.onOpenRemovePartConfirm(part)" aria-label="Remove part">
                                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                                        </button>
                                    </div>
                                    <div class="sf-mob-ld-part-card-body">
                                        <div class="sf-mob-ld-part-qty-box">
                                            <input type="number" min="0" placeholder="Consumed" t-att-value="part.quantity" t-on-input="(ev) => this.onLinePartField(part, 'quantity', ev.target.value)"/>
                                            <span class="sf-mob-ld-part-qty-label">Consumed</span>
                                        </div>
                                        <div class="sf-mob-ld-part-cost">
                                            <span class="sf-mob-ld-part-cost-label">Cost/unit</span>
                                            <span class="sf-mob-ld-part-cost-value"><t t-esc="this.productCostById(part.product_id).toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})"/> INR</span>
                                        </div>
                                    </div>
                                    <div class="sf-mob-ld-part-avail">Avail. Qty. <t t-esc="this.productQtyById(part.product_id).toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})"/></div>
                                </div>
                            </t>
                        </t>
                        <div class="sf-mob-ld-select-parts-row">
                            <button type="button" class="sf-mob-ld-select-parts-btn" t-on-click="() => this.onOpenLinePartsModal(mobActiveLine)">+ Select Parts</button>
                            <button type="button" class="sf-mob-ld-barcode-btn" t-on-click="onClickBarcodeScan" aria-label="Scan barcode">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#12203a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><line x1="7" y1="8" x2="7" y2="16"/><line x1="10" y1="8" x2="10" y2="16"/><line x1="13" y1="8" x2="13" y2="16"/><line x1="16" y1="8" x2="16" y2="16"/></svg>
                            </button>
                        </div>
                    </div>

                    <div class="sf-mob-ld-costs-box">
                        <div class="sf-mob-ld-cost-field">
                            <span class="sf-mob-ld-cost-caption">Parts</span>
                            <div class="sf-mob-ld-cost-row">
                                <input type="number" t-att-value="mobActiveLine.parts_cost" t-on-input="(ev) => this.onLineField(mobActiveLine, 'parts_cost', ev.target.value)"/>
                                <span class="sf-mob-ld-cost-suffix">INR</span>
                            </div>
                        </div>
                        <div class="sf-mob-ld-cost-field">
                            <span class="sf-mob-ld-cost-caption">Labor</span>
                            <div class="sf-mob-ld-cost-row">
                                <input type="number" t-att-value="mobActiveLine.labor_cost" t-on-input="(ev) => this.onLineField(mobActiveLine, 'labor_cost', ev.target.value)"/>
                                <span class="sf-mob-ld-cost-suffix">INR</span>
                            </div>
                        </div>
                        <div class="sf-mob-ld-total-row">
                            <span>Total</span>
                            <strong><t t-esc="this.lineTotal(mobActiveLine)"/> INR</strong>
                        </div>
                    </div>

                    <div class="sf-mob-ld-card">
                        <div class="sf-mob-ld-card-hdr">NOTES</div>
                        <textarea class="sf-mob-ld-notes" placeholder="Add a note for this task..." t-on-input="(ev) => this.onLineField(mobActiveLine, 'note', ev.target.value)"><t t-esc="mobActiveLine.note"/></textarea>
                    </div>
                </div>
            </div>
        </t>

        <t t-if="state.showMobConfirmDialog">
            <div class="sf-mob-rp-overlay sf-mob-only" t-on-click="onCloseMobConfirmDialog">
                <div class="sf-mob-rp-dialog" t-on-click.stop="() => {}">
                    <div class="sf-mob-rp-icon">
                        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#f5a623" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div class="sf-mob-rp-title"><t t-esc="mobConfirmDialogConfig.title"/></div>
                    <div class="sf-mob-rp-text"><t t-esc="mobConfirmDialogConfig.text"/></div>
                    <div class="sf-mob-rp-actions">
                        <button class="sf-mob-rp-btn-cancel" t-on-click="onCloseMobConfirmDialog"><t t-esc="mobConfirmDialogConfig.cancelLabel"/></button>
                        <button class="sf-mob-rp-btn-confirm" t-on-click="onConfirmMobDialog"><t t-esc="mobConfirmDialogConfig.confirmLabel"/></button>
                    </div>
                </div>
            </div>
        </t>

        <t t-if="state.showBarcodeScanner">
            <div class="sf-mob-bc-screen sf-mob-only">
                <div class="sf-mob-bc-hdr">
                    <button type="button" class="sf-mob-bc-back" t-on-click="onCloseBarcodeScan" aria-label="Back">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#12203a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
                    </button>
                    <span class="sf-mob-bc-title">Scan Barcode</span>
                </div>
                <div class="sf-mob-bc-video-wrap">
                    <video t-ref="barcodeVideo" class="sf-mob-bc-video" autoplay="autoplay" playsinline="playsinline" muted="muted"></video>
                </div>
                <div class="sf-mob-bc-footer">
                    <button type="button" t-attf-class="sf-mob-bc-torch{{ state.barcodeTorchOn ? ' sf-mob-bc-torch-on' : '' }}" t-on-click="onToggleBarcodeTorch" aria-label="Toggle flash">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M13 2 3 14h7v8l10-12h-7z"/></svg>
                    </button>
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

        <t t-if="state.showMobTaskPicker">
            <div class="sf-mob-tp-screen">
                <div class="sf-mob-tp-hdr">
                    <div class="sf-mob-tp-hdr-left" t-on-click="onConfirmTaskPicker">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#12203a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
                        <span class="sf-mob-tp-title">Service Tasks</span>
                    </div>
                    <t t-if="state.mobTaskPickerTab === 'add'">
                        <a class="sf-mob-tp-new-task" t-on-click="() => this.onOpenAddTask(false, true)">+ New Task</a>
                    </t>
                </div>

                <div class="sf-mob-tp-tabs">
                    <div t-attf-class="sf-mob-tp-tab-slider{{ state.mobTaskPickerTab === 'templates' ? ' sf-mob-tp-tab-slider-right' : '' }}"></div>
                    <button type="button" t-att-class="'sf-mob-tp-tab' + (state.mobTaskPickerTab === 'add' ? ' sf-mob-tp-tab-active' : '')" t-on-click="() => this.onMobTaskPickerTab('add')">ADD TASKS</button>
                    <button type="button" t-att-class="'sf-mob-tp-tab' + (state.mobTaskPickerTab === 'templates' ? ' sf-mob-tp-tab-active' : '')" t-on-click="() => this.onMobTaskPickerTab('templates')">TEMPLATES</button>
                </div>

                <t t-if="state.mobTaskPickerTab === 'add'">
                    <div class="sf-mob-tp-search-wrap">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#9f9fa4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                        <input class="sf-mob-tp-search" placeholder="Search"
                               t-att-value="state.taskPickerSearch" t-on-input="(ev) => state.taskPickerSearch = ev.target.value"/>
                        <span class="sf-mob-tp-search-label">Search</span>
                    </div>
                    <div class="sf-mob-tp-list">
                        <t t-if="pickerGroupsMobile.length === 0">
                            <div class="sf-tpl-lib-empty">No tasks found.</div>
                        </t>
                        <t t-foreach="pickerGroupsMobile" t-as="grp" t-key="grp.name">
                            <div class="sf-mob-tp-group-hdr"><t t-esc="grp.name"/></div>
                            <t t-foreach="grp.tasks" t-as="tk" t-key="tk.id">
                                <div class="sf-mob-tp-row">
                                    <button type="button" class="sf-mob-tp-add-btn" t-on-click="() => this.onAddTaskPickerMobile(tk.id)">+</button>
                                    <div class="sf-mob-tp-row-text">
                                        <div class="sf-mob-tp-row-name"><t t-esc="tk.name"/></div>
                                        <div class="sf-mob-tp-row-sub">Last service: -</div>
                                    </div>
                                </div>
                            </t>
                        </t>
                    </div>
                </t>
                <t t-else="">
                    <div class="sf-mob-tp-tpl-hint">Select a template to quickly add multiple service tasks</div>
                    <div class="sf-mob-tp-search-wrap">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#9f9fa4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                        <input class="sf-mob-tp-search" placeholder="Search"
                               t-att-value="state.templateSearch" t-on-input="(ev) => state.templateSearch = ev.target.value"/>
                        <span class="sf-mob-tp-search-label">Search</span>
                    </div>
                    <div class="sf-mob-tp-list">
                        <t t-if="filteredMobTemplates.length === 0">
                            <div class="sf-tpl-lib-empty">No templates found.</div>
                        </t>
                        <t t-foreach="filteredMobTemplates" t-as="tpl" t-key="tpl.id">
                            <div class="sf-mob-tp-tpl-row" t-on-click="() => this.onMobApplyTemplate(tpl.id)">
                                <div class="sf-mob-tp-row-text">
                                    <div class="sf-mob-tp-row-name"><t t-esc="tpl.name"/></div>
                                    <div class="sf-mob-tp-row-sub"><t t-esc="tpl.task_count"/> <t t-esc="tpl.task_count === 1 ? 'task' : 'tasks'"/> included</div>
                                </div>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                            </div>
                        </t>
                    </div>
                </t>
            </div>
        </t>

        <t t-if="state.showLinePartsModal">
            <div class="sf-tpl-modal-overlay sf-desktop-only">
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
            <div class="sf-dd-backdrop sf-mob-only" t-on-click="onCloseLinePartsModal"/>
            <div class="sf-dd-panel sf-mob-tm-parts-sheet sf-mob-only" t-on-click.stop="() => {}">
                <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                <div class="sf-mob-tm-cat-sheet-hdr">
                    <div class="sf-dd-title sf-mob-tm-cat-sheet-title">Parts</div>
                    <button type="button" class="sf-mob-ld-barcode-btn sf-mob-ld-sheet-barcode-btn" t-on-click="onClickBarcodeScan" aria-label="Scan barcode">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#12203a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><line x1="7" y1="8" x2="7" y2="16"/><line x1="10" y1="8" x2="10" y2="16"/><line x1="13" y1="8" x2="13" y2="16"/><line x1="16" y1="8" x2="16" y2="16"/></svg>
                    </button>
                </div>
                <div class="sf-dd-search">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                    <input type="text" t-att-value="state.linePartsSearch" t-on-input="(ev) => state.linePartsSearch = ev.target.value" placeholder="Part name, number or..." autofocus="autofocus"/>
                    <label class="sf-dd-search-label">Part name, number or...</label>
                    <t t-if="state.linePartsSearch">
                        <button type="button" class="sf-dd-search-clear" t-on-click.stop="() => state.linePartsSearch = ''" aria-label="Clear search">&#10005;</button>
                    </t>
                </div>
                <div class="sf-dd-list">
                    <t t-foreach="filteredLinePartsMobile" t-as="p" t-key="p.id">
                        <div class="sf-mob-tp-row" t-on-click="() => this.onAddLinePartMobile(p.id)">
                            <button type="button" class="sf-mob-tp-add-btn">+</button>
                            <div class="sf-mob-tp-row-text">
                                <div class="sf-mob-tp-row-name-row">
                                    <span class="sf-mob-tp-row-name"><t t-esc="p.name"/></span>
                                    <span class="sf-mob-ld-avail-inline">Avail. Qty. <t t-esc="(p.qty_available || 0).toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})"/></span>
                                </div>
                                <div class="sf-mob-tp-row-sub">Cost/Unit: <t t-esc="(p.standard_price || 0).toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})"/></div>
                            </div>
                        </div>
                    </t>
                    <t t-if="filteredLinePartsMobile.length === 0">
                        <div class="sf-tpl-lib-empty">No parts found.</div>
                    </t>
                </div>
            </div>
        </t>

        <t t-if="state.showTaskPartsModal">
            <div class="sf-tpl-modal-overlay sf-desktop-only">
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
            <div class="sf-dd-backdrop sf-mob-only" t-on-click="onCloseTaskPartsModal"/>
            <div class="sf-dd-panel sf-mob-tm-parts-sheet sf-mob-only" t-on-click.stop="() => {}">
                <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                <div class="sf-mob-tm-cat-sheet-hdr">
                    <div class="sf-dd-title sf-mob-tm-cat-sheet-title">Parts</div>
                </div>
                <div class="sf-dd-search">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                    <input type="text" t-att-value="state.taskPartsSearch" t-on-input="(ev) => state.taskPartsSearch = ev.target.value" placeholder="Part name, number or..." autofocus="autofocus"/>
                    <label class="sf-dd-search-label">Part name, number or...</label>
                    <t t-if="state.taskPartsSearch">
                        <button type="button" class="sf-dd-search-clear" t-on-click.stop="() => state.taskPartsSearch = ''" aria-label="Clear search">&#10005;</button>
                    </t>
                </div>
                <div class="sf-dd-list">
                    <t t-foreach="filteredTaskPartsMobile" t-as="p" t-key="p.id">
                        <div class="sf-mob-tp-row">
                            <button type="button" class="sf-mob-tp-add-btn" t-on-click="() => this.onToggleTaskPartMobile(p.id)">+</button>
                            <div class="sf-mob-tp-row-text">
                                <div class="sf-mob-tp-row-name"><t t-esc="p.name"/></div>
                            </div>
                        </div>
                    </t>
                    <t t-if="filteredTaskPartsMobile.length === 0">
                        <div class="sf-tpl-lib-empty">No parts found.</div>
                    </t>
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
                <div class="sf-add-category-modal sf-mob-tm-newcat-modal">
                    <div class="sf-task-modal-hdr sf-desktop-only">
                        <span>Add Service Task Category</span>
                        <button class="sf-mf-close" t-on-click="onCloseAddTaskCategoryModal">&#10005;</button>
                    </div>
                    <div class="sf-task-modal-body sf-desktop-only">
                        <div class="sf-form-field">
                            <label class="sf-form-label">Service Task Category</label>
                            <input class="sf-form-input" type="text" placeholder="Service Task Category" t-att-value="state.newTaskCategoryName" t-on-input="(ev) => state.newTaskCategoryName = ev.target.value"/>
                        </div>
                    </div>
                    <div class="sf-task-modal-footer sf-desktop-only">
                        <button class="sf-save-btn" t-on-click="onSaveNewTaskCategory">Save</button>
                    </div>

                    <div class="sf-mob-tm-newcat-hdr sf-mob-only">
                        <span class="sf-mob-tm-newcat-title">New Category</span>
                    </div>
                    <div class="sf-mob-tm-newcat-body sf-mob-only">
                        <div class="sf-mob-tm-newcat-input-wrap">
                            <input class="sf-mob-tm-newcat-input" type="text" placeholder="Category Name" t-att-value="state.newTaskCategoryName" t-on-input="(ev) => state.newTaskCategoryName = ev.target.value"/>
                            <span class="sf-mob-tm-newcat-input-label">Category Name</span>
                        </div>
                        <div class="sf-mob-tm-newcat-hint">e.g. Electrical, Exhaust, Suspension</div>
                    </div>
                    <div class="sf-mob-tm-newcat-footer sf-mob-only">
                        <button type="button" class="sf-mob-tm-newcat-cancel" t-on-click="onCloseAddTaskCategoryModal">Cancel</button>
                        <button type="button" t-attf-class="sf-mob-tm-newcat-create{{ !state.newTaskCategoryName ? ' sf-mob-tm-newcat-create-disabled' : '' }}" t-att-disabled="!state.newTaskCategoryName" t-on-click="onSaveNewTaskCategory">Create</button>
                    </div>
                </div>
            </div>
        </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.user = useService("user");
        this.notification = useService("notification");
        this.tplTitleInputRef = useRef("tplTitleInput");
        this.partPhotoInputRef = useRef("partPhotoInput");
        this.attachmentInputRef = useRef("attachmentInput");
        this.attachmentInputCameraRef = useRef("attachmentInputCamera");
        this.attachmentInputGalleryRef = useRef("attachmentInputGallery");
        this.batchAttachmentInputRef = useRef("batchAttachmentInput");
        this.commentsTextareaRef = useRef("commentsTextarea");
        this.barcodeVideoRef = useRef("barcodeVideo");
        /* Comments grows with its content instead of clipping/hiding text
           past a fixed height (the CSS box has overflow:hidden so JS has
           to drive the actual pixel height) — re-measured whenever notes
           changes. Caps at 2 lines; past that it stops growing and scrolls
           internally instead (the caret naturally stays in view as you
           keep typing, scrolling earlier lines up and out of sight). */
        useEffect(
            () => {
                const el = this.commentsTextareaRef.el;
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
        useExternalListener(window, "click", (ev) => this.onGlobalDropdownClick(ev));
        onWillUnmount(() => this._stopBarcodeStream());

        /* Mobile bottom-sheet drag (vehicle/serviced-by picker) — imperative,
           not state-driven, so dragging stays smooth. Same recipe as
           sf_mileage_shell.js. */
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
                this.state.showServicedByDropdown = false;
                this.state.dropdownExpanded = false;
            } else {
                this.state.dropdownExpanded = h > vh * 0.72;
            }
        };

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
            dropdownExpanded: false,
            showServiceDateCalendar: false,
            serviceDateCalendarMonth: new Date(),
            showTimeClock: false,
            clockMode: "hour",
            clockHour12: 1,
            clockMinute: 0,
            clockAmPm: "AM",
            showPurchaseDateCalendar: false,
            purchaseDateCalendarMonth: new Date(),
            showTxnTypeDropdown: false,
            showServicedByDropdown: false,
            servicedBySearchText: "",
            showAddReceiptSheet: false,
            viewingAttachment: null,
            form: {
                vehicle_id: params.vehicleId || "",
                service_date: new Date().toISOString().slice(0, 10),
                service_time: new Date().toTimeString().slice(0, 5),
                serviced_by_id: "",
                odometer_at_service: "",
                service_station: "",
                total_duration: "",
                transaction_type: "credit_card",
                card_number: "",
                discount: "",
                tax_amount: "",
                notes: "",
                attachments: [],
                last_service_odo: "",
                last_service_odo_date: "",
                last_service_odo_raw: 0,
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

            // Mobile full-screen "Service Tasks" picker (Simply Fleet reference look)
            showMobTaskPicker: false,
            mobTaskPickerTab: "add",
            templateSearch: "",
            showMobLineDetail: false,
            mobActiveLineKey: null,
            showBarcodeScanner: false,
            barcodeTorchOn: false,
            showMobConfirmDialog: false,
            mobConfirmAction: null,
            removePartKey: null,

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
            laborTimeDropdown: null,
            taskCategorySearch: "",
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
                "simply.fleet.vehicle", [], ["id", "name", "vehicle_type_id", "state", "initial_odometer"],
                { limit: 0, context: { active_test: false } }
            ),
            this.orm.searchRead("simply.fleet.service.task", [], ["id", "name", "category_id"], { limit: 0 }),
            this.orm.searchRead("res.users", [], ["id", "name", "login", "email"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.service.template", [], ["id", "name", "task_count"], { limit: 0 }),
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

        await this._recomputeLastOdo();
        this.state.loading = false;
    }

    /* Last known odometer for the hint below the field — checked across
       every source that records one (prior Service, Fill-up, Mileage),
       not just prior Service records, so vehicles with no service
       history yet still show something; falls back to the vehicle's
       own initial_odometer if it has no logged readings at all
       (mirrors sf_fillup_form.js's _recomputePreviousOdometer). */
    async _recomputeLastOdo() {
        this.state.form.last_service_odo = "";
        this.state.form.last_service_odo_date = "";
        this.state.form.last_service_odo_raw = 0;
        this.state.form.odometer_conflict_value = 0;
        this.state.form.odometer_conflict_display = "";
        this.state.form.odometer_conflict_source = "";
        if (!this.state.form.vehicle_id) return;
        const vehId = parseInt(this.state.form.vehicle_id);
        const serviceDomain = [["vehicle_id", "=", vehId]];
        if (this.state.resId) serviceDomain.push(["id", "!=", this.state.resId]);

        const [services, fuelLogs, mileages] = await Promise.all([
            this.orm.searchRead(
                "simply.fleet.vehicle.service", serviceDomain,
                ["odometer_at_service", "service_date", "service_time"],
                { order: "service_date desc, id desc", limit: 1 }
            ),
            this.orm.searchRead(
                "simply.fleet.fuel.log", [["vehicle_id", "=", vehId], ["odometer", ">", 0]],
                ["odometer", "datetime"],
                { order: "datetime desc, id desc", limit: 1 }
            ),
            this.orm.searchRead(
                "simply.fleet.mileage", [["vehicle_id", "=", vehId]],
                ["end_km", "start_km", "date"],
                { order: "date desc, id desc", limit: 1 }
            ),
        ]);

        const candidates = [];
        if (services.length && services[0].odometer_at_service) {
            candidates.push({
                odo: services[0].odometer_at_service, date: services[0].service_date,
                source: "Service", display: this._formatConflictDate(services[0].service_date, services[0].service_time),
            });
        }
        if (fuelLogs.length && fuelLogs[0].odometer) {
            const d = (fuelLogs[0].datetime || "").slice(0, 10);
            candidates.push({
                odo: fuelLogs[0].odometer, date: d,
                source: "Fill-ups", display: this._formatDateTime(fuelLogs[0].datetime),
            });
        }
        if (mileages.length) {
            const km = mileages[0].end_km || mileages[0].start_km;
            if (km) {
                candidates.push({
                    odo: km, date: mileages[0].date,
                    source: "daily mileage", display: this._formatConflictDate(mileages[0].date),
                });
            }
        }

        const byDate = [...candidates].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
        if (byDate.length) {
            this.state.form.last_service_odo = byDate[0].odo.toLocaleString("en-IN");
            this.state.form.last_service_odo_date = this._formatShortDate(byDate[0].date);
            this.state.form.last_service_odo_raw = byDate[0].odo;
        } else {
            const vehicle = this.state.vehicles.find(v => v.id === vehId);
            if (vehicle && vehicle.initial_odometer) {
                this.state.form.last_service_odo = vehicle.initial_odometer.toLocaleString("en-IN");
                this.state.form.last_service_odo_raw = vehicle.initial_odometer;
            }
        }

        const byMax = [...candidates].sort((a, b) => b.odo - a.odo);
        if (byMax.length) {
            this.state.form.odometer_conflict_value = byMax[0].odo;
            this.state.form.odometer_conflict_display = byMax[0].display;
            this.state.form.odometer_conflict_source = byMax[0].source;
        }
    }
    get showHighOdometerWarning() {
        const odo = parseFloat(this.state.form.odometer_at_service) || 0;
        const prev = parseFloat(this.state.form.last_service_odo_raw) || 0;
        if (!odo || !prev) return false;
        return (odo - prev) > 2000;
    }
    /* Blocks entering an odometer lower than the highest already-recorded
       reading across Service/Fill-ups/Mileage — mirrors sf_fillup_form.js's
       odometerConflictMessage, naming whichever source actually holds the
       conflicting record. */
    get odometerConflictMessage() {
        const odo = parseFloat(this.state.form.odometer_at_service) || 0;
        const conflict = parseFloat(this.state.form.odometer_conflict_value) || 0;
        if (!odo || !conflict || odo >= conflict) return "";
        return "You cannot enter " + odo.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
            " km. A record with " + conflict.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
            " km exists on " + this.state.form.odometer_conflict_display + " in " + this.state.form.odometer_conflict_source + ".";
    }
    _formatConflictDate(dateStr, timeStr) {
        if (!dateStr) return "";
        const d = new Date(dateStr + "T00:00:00");
        if (isNaN(d)) return "";
        let display = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
        if (timeStr) display += ", " + this._to12h(timeStr);
        return display;
    }
    _formatDateTime(serverDatetime) {
        if (!serverDatetime) return "";
        const d = new Date(serverDatetime.replace(" ", "T") + "Z");
        if (isNaN(d)) return "";
        const datePart = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
        const timePart = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
        return datePart + ", " + timePart;
    }
    _to12h(timeStr) {
        const parts = String(timeStr).split(":");
        let h = parseInt(parts[0]) || 0;
        const m = parts[1] || "00";
        const ampm = h >= 12 ? "PM" : "AM";
        h = h % 12; if (h === 0) h = 12;
        return h + ":" + m + " " + ampm;
    }

    _formatShortDate(dateStr) {
        if (!dateStr) return "";
        const d = new Date(dateStr + "T00:00:00");
        if (isNaN(d)) return "";
        const dd = String(d.getDate()).padStart(2, "0");
        const mon = SF_CAL_MONTH_NAMES[d.getMonth()].slice(0, 3);
        return `${dd}/${mon}/${d.getFullYear()}`;
    }

    onGlobalDropdownClick(ev) {
        if (!ev.target.closest(".sf-tpl-select-wrap")) {
            this.state.showTemplateDropdown = false;
            this.state.showPartCategoryDropdown = false;
            this.state.showAssignedAssetsDropdown = false;
            this.state.showTaskCategoryDropdown = false;
            this.state.showBatchLocationDropdown = false;
        }
        if (!ev.target.closest(".sf-dd-wrap") && !ev.target.closest(".sf-mob-veh-bar")) {
            this.state.showVehicleDropdown = false;
        }
        if (!ev.target.closest(".sf-cal-wrap")) {
            this.state.showServiceDateCalendar = false;
            this.state.showPurchaseDateCalendar = false;
        }
        if (!ev.target.closest(".sf-mob-txn-toggle") && !ev.target.closest(".sf-mob-inline-panel")) {
            this.state.showTxnTypeDropdown = false;
        }
        if (!ev.target.closest(".sf-mob-tm-labor-col")) {
            this.state.laborTimeDropdown = null;
        }
        if (!ev.target.closest(".sf-mob-filled-by-row") && !ev.target.closest(".sf-dd-panel")) {
            this.state.showServicedByDropdown = false;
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
        const f2 = (v) => (this.state.lines.length ? fmt(v) : "-");
        return { parts: f2(parts), labor: f2(labor), subtotal: f2(subtotal), grand: f2(grand) };
    }

    onField(key, value) { this.state.form[key] = value; }

    onCardNumberInput(ev) {
        const value = ev.target.value.replace(/\D/g, "");
        ev.target.value = value;
        this.state.form.card_number = value;
    }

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
    onClearVehicleSearch() { this.state.vehicleSearchText = ""; }
    onSelectVehicleFromDropdown(id) {
        this.state.form.vehicle_id = id;
        this.state.showVehicleDropdown = false;
        this._recomputeLastOdo();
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
    get isMobileView() { return window.innerWidth <= 767; }
    /* QWeb template expressions resolve bare identifiers against the
       component instance, not globals — String()/padStart() there throws
       "ctx.String is not a function". Use this instead of String(n) in
       any t-esc/t-att-*. */
    pad2(n) { return String(n).padStart(2, "0"); }

    /* Custom analog clock time picker (mobile only) — replaces the native
       <input type="time"> so every device shows the same look, matching
       the reference app's dial instead of whatever the OS happens to
       render. Values snap to 5-minute marks on the dial, same as a
       native Android time picker's outer ring. */
    get serviceTimeDisplay() {
        const [hh, mm] = (this.state.form.service_time || "00:00").split(":").map(Number);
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
        const [hh, mm] = (this.state.form.service_time || "00:00").split(":").map(Number);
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
    onClockOk() {
        let h = this.state.clockHour12 % 12;
        if (this.state.clockAmPm === "PM") h += 12;
        this.state.form.service_time = `${String(h).padStart(2, "0")}:${String(this.state.clockMinute).padStart(2, "0")}`;
        this.state.showTimeClock = false;
    }
    onClickAiScan() {
        this.notification.add("Coming soon", { type: "info" });
    }
    get selectedTxnTypeName() {
        const tt = TRANSACTION_TYPES.find(t => t.value === this.state.form.transaction_type);
        return tt ? tt.label : "Cash";
    }
    onToggleTxnTypeDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showTxnTypeDropdown = !this.state.showTxnTypeDropdown;
    }
    onSelectTxnType(value) {
        this.state.form.transaction_type = value;
        this.state.form.card_number = "";
        this.state.showTxnTypeDropdown = false;
    }
    get showMobCardNumberField() {
        return this.state.form.transaction_type === "credit_card" || this.state.form.transaction_type === "debit_card" || this.state.form.transaction_type === "check";
    }
    get mobCardNumberLabel() {
        return (this.state.form.transaction_type === "credit_card" || this.state.form.transaction_type === "debit_card") ? "Card Number" : "Check Number";
    }
    get selectedServicedByName() {
        const u = this.state.users.find(u => this.isSel(u.id, this.state.form.serviced_by_id));
        return u ? u.name : "Unassigned";
    }
    get filteredUsers() {
        const kw = (this.state.servicedBySearchText || "").toLowerCase().trim();
        if (!kw) return this.state.users;
        return this.state.users.filter(u => (u.name || "").toLowerCase().includes(kw));
    }
    onToggleServicedByDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showServicedByDropdown = !this.state.showServicedByDropdown;
        this.state.servicedBySearchText = "";
    }
    onServicedBySearchInput(ev) { this.state.servicedBySearchText = ev.target.value; }
    onClearServicedBySearch() { this.state.servicedBySearchText = ""; }
    onSelectServicedBy(id) {
        this.state.form.serviced_by_id = id;
        this.state.showServicedByDropdown = false;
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
    /* Mobile "+" button opens the Add Attachment sheet (Take Photo / Choose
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

    get mobActiveLine() {
        return this.state.lines.find(l => l.key === this.state.mobActiveLineKey);
    }
    onOpenMobLineDetail(line) {
        this.state.mobActiveLineKey = line.key;
        this.state.showMobLineDetail = true;
    }
    onCloseMobLineDetail() {
        this.state.showMobLineDetail = false;
        this.state.mobActiveLineKey = null;
    }
    onOpenRemoveTaskConfirm() {
        this.state.mobConfirmAction = "removeTask";
        this.state.showMobConfirmDialog = true;
    }
    async onClickBarcodeScan() {
        this.state.showBarcodeScanner = true;
        this.state.barcodeTorchOn = false;
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            this.notification.add("Camera isn't available on this device", { type: "danger" });
            this.state.showBarcodeScanner = false;
            return;
        }
        try {
            this._barcodeStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: "environment" },
                audio: false,
            });
        } catch (e) {
            this.notification.add("Camera access was denied", { type: "danger" });
            this.state.showBarcodeScanner = false;
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
        const videoEl = this.barcodeVideoRef.el;
        if (!videoEl) {
            this._stopBarcodeStream();
            this.state.showBarcodeScanner = false;
            return;
        }
        videoEl.srcObject = this._barcodeStream;
        try { await videoEl.play(); } catch (e) { /* autoplay races on some browsers, harmless */ }

        if (!("BarcodeDetector" in window)) {
            this.notification.add("Barcode scanning isn't supported on this device — please search for the part instead", { type: "warning" });
            return;
        }
        this._barcodeDetector = new window.BarcodeDetector({
            formats: ["code_128", "code_39", "ean_13", "ean_8", "upc_a", "upc_e", "qr_code"],
        });
        this._barcodeScanLoop(videoEl);
    }
    async _barcodeScanLoop(videoEl) {
        if (!this.state.showBarcodeScanner) return;
        try {
            const codes = await this._barcodeDetector.detect(videoEl);
            if (codes && codes.length) {
                this._onBarcodeDetected(codes[0].rawValue);
                return;
            }
        } catch (e) { /* per-frame decode errors are expected, keep scanning */ }
        this._barcodeScanRaf = requestAnimationFrame(() => this._barcodeScanLoop(videoEl));
    }
    _onBarcodeDetected(code) {
        const product = this.state.products.find(p => (p.barcode && p.barcode === code) || p.default_code === code);
        this.onCloseBarcodeScan();
        if (!product) {
            this.notification.add("No part found for barcode: " + code, { type: "danger" });
            return;
        }
        const line = this.mobActiveLine;
        if (!line) return;
        if (!line.parts.some(p => parseInt(p.product_id) === product.id)) {
            line.parts.push({ key: "p" + (_lineSeq++), product_id: product.id, quantity: 1 });
        }
        this.notification.add(product.name + " added", { type: "success" });
    }
    async onToggleBarcodeTorch() {
        if (!this._barcodeStream) return;
        const track = this._barcodeStream.getVideoTracks()[0];
        if (!track || !track.getCapabilities || !track.getCapabilities().torch) {
            this.notification.add("Flash isn't supported on this device", { type: "info" });
            return;
        }
        this.state.barcodeTorchOn = !this.state.barcodeTorchOn;
        try {
            await track.applyConstraints({ advanced: [{ torch: this.state.barcodeTorchOn }] });
        } catch (e) {
            this.state.barcodeTorchOn = !this.state.barcodeTorchOn;
        }
    }
    onCloseBarcodeScan() {
        this.state.showBarcodeScanner = false;
        if (this._barcodeScanRaf) { cancelAnimationFrame(this._barcodeScanRaf); this._barcodeScanRaf = null; }
        this._stopBarcodeStream();
    }
    _stopBarcodeStream() {
        if (this._barcodeStream) {
            this._barcodeStream.getTracks().forEach(t => t.stop());
            this._barcodeStream = null;
        }
    }

    productNameById(id) {
        const p = this.state.products.find(p => p.id === parseInt(id));
        return p ? p.name : "";
    }
    productCodeById(id) {
        const p = this.state.products.find(p => p.id === parseInt(id));
        return p && p.default_code ? p.default_code : "";
    }
    productCostById(id) {
        const p = this.state.products.find(p => p.id === parseInt(id));
        return p ? (p.standard_price || 0) : 0;
    }
    productQtyById(id) {
        const p = this.state.products.find(p => p.id === parseInt(id));
        return p ? (p.qty_available || 0) : 0;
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
            this.state.products = await this.orm.searchRead("product.product", [], ["id", "name", "default_code", "standard_price", "qty_available", "barcode"], { limit: 200 });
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
    get filteredLinePartsMobile() {
        const line = this.state.lines.find(l => l.key === this.state.linePartsLineKey);
        const addedIds = line ? line.parts.map(p => parseInt(p.product_id)) : [];
        return this.filteredLineParts.filter(p => !addedIds.includes(p.id));
    }
    onAddLinePartMobile(productId) {
        const line = this.state.lines.find(l => l.key === this.state.linePartsLineKey);
        if (!line) return;
        line.parts.push({ key: "p" + (_lineSeq++), product_id: productId, quantity: 1 });
    }
    onLinePartField(part, key, value) { part[key] = value; }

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
    onOpenRemovePartConfirm(part) {
        this.state.removePartKey = part.key;
        this.state.mobConfirmAction = "removePart";
        this.state.showMobConfirmDialog = true;
    }
    get mobConfirmDialogConfig() {
        if (this.state.mobConfirmAction === "removeTask") {
            return { title: "Remove Task", text: "Remove this task from the work order?", cancelLabel: "No", confirmLabel: "Yes, delete it" };
        }
        if (this.state.mobConfirmAction === "deleteService") {
            return {
                title: "Are you sure?",
                text: "This action cannot be undone. All values and associated fields will be lost and the Reminders associated with this service will not be affected.",
                cancelLabel: "No", confirmLabel: "Yes, delete it",
            };
        }
        if (this.state.mobConfirmAction === "deleteTask") {
            return {
                title: "Are you sure?",
                text: "This action cannot be undone. All values and associated fields will be lost and the Reminders associated with this service task will also be deleted.",
                cancelLabel: "No", confirmLabel: "Yes, delete it",
            };
        }
        return { title: "Remove part?", text: "Are you sure you want to remove this part?", cancelLabel: "Cancel", confirmLabel: "Remove part" };
    }
    onOpenDeleteConfirm() {
        this.state.mobConfirmAction = "deleteService";
        this.state.showMobConfirmDialog = true;
    }
    async onDeleteService() {
        if (!this.state.resId) return;
        await this.orm.unlink("simply.fleet.vehicle.service", [this.state.resId]);
        const closeNotif = this.notification.add("Service Deleted", { type: "success" });
        setTimeout(closeNotif, 3000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_service_shell", params: { page: "log" } });
    }
    onOpenStandaloneTaskDeleteConfirm() {
        this.state.mobConfirmAction = "deleteTask";
        this.state.showMobConfirmDialog = true;
    }
    async onDeleteStandaloneTask() {
        if (!this.state.newTask.id) return;
        await this.orm.unlink("simply.fleet.service.task", [this.state.newTask.id]);
        const closeNotif = this.notification.add("Service Task Deleted", { type: "success" });
        setTimeout(closeNotif, 3000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_service_shell", params: { page: "tasks" } });
    }
    onCloseMobConfirmDialog() {
        this.state.showMobConfirmDialog = false;
        this.state.mobConfirmAction = null;
        this.state.removePartKey = null;
    }
    async onConfirmMobDialog() {
        if (this.state.mobConfirmAction === "removeTask") {
            const line = this.mobActiveLine;
            if (line) this.onRemoveLine(line);
            this.onCloseMobLineDetail();
        } else if (this.state.mobConfirmAction === "removePart") {
            const line = this.mobActiveLine;
            if (line) {
                line.parts = line.parts.filter(p => p.key !== this.state.removePartKey);
            }
        } else if (this.state.mobConfirmAction === "deleteService") {
            this.onCloseMobConfirmDialog();
            await this.onDeleteService();
            return;
        } else if (this.state.mobConfirmAction === "deleteTask") {
            this.onCloseMobConfirmDialog();
            await this.onDeleteStandaloneTask();
            return;
        }
        this.onCloseMobConfirmDialog();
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
    get filteredTaskPartsMobile() {
        const addedIds = this.state.newTask.parts.map(p => parseInt(p.product_id));
        return this.filteredTaskParts.filter(p => !addedIds.includes(p.id));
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
    onToggleTaskPartMobile(productId) {
        this.onToggleTaskPartSelect(productId);
        this.state.newTask.parts = this.state.taskPartsSelected.map(pid => {
            const existing = this.state.newTask.parts.find(p => parseInt(p.product_id) === pid);
            return existing || { key: "p" + (_lineSeq++), product_id: pid, quantity: 1 };
        });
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
    get taskCategoryMobileValue() {
        const cat = this.state.taskCategories.find(c => this.isSel(c.id, this.state.newTask.category_id));
        return cat ? cat.name : "Select";
    }
    get filteredTaskCategoriesMobile() {
        const kw = (this.state.taskCategorySearch || "").toLowerCase().trim();
        if (!kw) return this.state.taskCategories;
        return this.state.taskCategories.filter(c => (c.name || "").toLowerCase().includes(kw));
    }
    onToggleTaskCategoryDropdown() {
        this.state.showTaskCategoryDropdown = !this.state.showTaskCategoryDropdown;
        this.state.taskCategorySearch = "";
    }
    onSelectTaskCategory(cat) {
        this.state.newTask.category_id = cat.id;
        this.state.showTaskCategoryDropdown = false;
    }
    onClearTaskCategoryMobile(ev) {
        ev.stopPropagation();
        this.state.newTask.category_id = "";
    }
    onToggleLaborDropdown(which) {
        this.state.laborTimeDropdown = this.state.laborTimeDropdown === which ? null : which;
    }
    onSelectLaborHours(h) {
        this.state.newTask.hours = h;
        this.state.laborTimeDropdown = null;
    }
    onSelectLaborMinutes(m) {
        this.state.newTask.minutes = m;
        this.state.laborTimeDropdown = null;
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
        if (this.isMobileView) {
            this.state.mobTaskPickerTab = "add";
            this.state.showMobTaskPicker = true;
        } else {
            this.state.showTaskPickerModal = true;
        }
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
        this.state.showMobTaskPicker = false;
    }
    onAddTaskPickerMobile(taskId) {
        this.state.lines.push(this._newLine(taskId));
    }

    onMobTaskPickerTab(tab) { this.state.mobTaskPickerTab = tab; }
    async onMobApplyTemplate(templateId) {
        await this.onSelectTemplate(templateId);
        this.state.showMobTaskPicker = false;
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
    get pickerGroupsMobile() {
        const addedTaskIds = this.state.lines.map(l => parseInt(l.task_id)).filter(Boolean);
        const groups = new Map();
        this.filteredPickerTasks.filter(t => !addedTaskIds.includes(t.id)).forEach(t => {
            const key = t.category_name || "UNCATEGORIZED";
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(t);
        });
        return [...groups.entries()]
            .map(([name, tasks]) => ({ name, tasks }))
            .sort((a, b) => a.name === "UNCATEGORIZED" ? -1 : b.name === "UNCATEGORIZED" ? 1 : a.name.localeCompare(b.name));
    }
    get hourOptions() { return Array.from({ length: 51 }, (_, i) => i); }
    get minuteOptions() { return [0, 15, 30, 45]; }
    get filteredMobTemplates() {
        const kw = (this.state.templateSearch || "").toLowerCase().trim();
        if (!kw) return this.state.templates;
        return this.state.templates.filter(t => (t.name || "").toLowerCase().includes(kw));
    }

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
        this.state.templates = await this.orm.searchRead("simply.fleet.service.template", [], ["id", "name", "task_count"], { limit: 0 });
        this.state.showCreateTemplateModal = false;
        await this.onSelectTemplate(templateId[0]);
    }

    async onOpenAddTask(returnToTemplate, returnToPicker) {
        this.state.addTaskReturnToTemplate = !!returnToTemplate;
        this.state.addTaskReturnToPicker = !!returnToPicker;
        this.state.showTaskCategoryDropdown = false;
        this.state.attemptedSaveTask = false;
        if (returnToPicker) { this.state.showTaskPickerModal = false; this.state.showMobTaskPicker = false; }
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
            const closeNotif = this.notification.add(t.id ? "Service Task Updated" : "Service Task Added", { type: "success" });
            setTimeout(closeNotif, 3000);
            await this.action.doAction({ type: "ir.actions.client", tag: "sf_service_shell", params: { page: "tasks" } });
        } else if (this.state.addTaskReturnToTemplate) {
            this.state.showCreateTemplateModal = true;
            if (!t.id && !this.state.newTemplate.taskIds.includes(newTaskId)) {
                this.state.newTemplate.taskIds.push(newTaskId);
            }
        } else if (this.state.addTaskReturnToPicker) {
            if (!this.state.taskPickerSelected.includes(newTaskId)) {
                this.state.taskPickerSelected.push(newTaskId);
            }
            if (this.isMobileView) {
                this.onConfirmTaskPicker();
            } else {
                this.state.showTaskPickerModal = true;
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
        if (this._closeValidationNotif) { this._closeValidationNotif(); this._closeValidationNotif = null; }
        if (!f.vehicle_id) {
            this._closeValidationNotif = this.notification.add("Please select a vehicle", { type: "danger" });
            return;
        }
        if (!parseFloat(f.odometer_at_service)) {
            this._closeValidationNotif = this.notification.add("Odometer cannot be empty", { type: "danger" });
            return;
        }
        if (this.odometerConflictMessage) {
            this._closeValidationNotif = this.notification.add(this.odometerConflictMessage, { type: "danger" });
            return;
        }
        if (!this.state.lines.some(l => l.task_id)) {
            this._closeValidationNotif = this.notification.add("At least one service task needs to be selected", { type: "danger" });
            return;
        }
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
        const isNew = !resId;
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

        const closeNotif = this.notification.add(
            isNew ? "Service Added" : "Service Updated",
            { type: "success" }
        );
        setTimeout(closeNotif, 3000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_service_shell", params: { page: "log" } });
    }
}

registry.category("actions").add("sf_service_form", SfServiceFormView);
