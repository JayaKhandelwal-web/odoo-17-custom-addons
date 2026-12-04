/** @odoo-module **/

import { Component, useState, useExternalListener, onWillStart, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const DURATION_UNITS = [
    { value: "days", label: "Days" },
    { value: "weeks", label: "Weeks" },
    { value: "months", label: "Months" },
    { value: "years", label: "Years" },
];

/* Setup > Vehicle Inspections > Inspection Schedule. Previously a
   standalone legacy "sf-inspection-container" page (its own duplicated
   top bar + sidebar) whose Add/Edit fell through to a bare native Odoo
   form on simply.fleet.inspection.schedule. Rebuilt onto the shared
   .sf-inspection-page convention with a real mobile list (vehicle/group
   filter bar matching Work Order's, search, and rows rendering the
   model's own pre-computed status_display/due_on_display/
   last_inspected_display HTML so the overdue/on-track progress bar
   colors stay in sync with the server logic) and a full-page Add/Edit
   form matching the reference app: vehicle picker, Form picker with a
   "Change" button, Recurring/One Time toggle, Inspection Interval
   (Odometer or Duration), Reminder Settings (Notify me + email
   recipients/instructions), and a Schedule Preview (shown once saved,
   since it depends on the vehicle's live odometer — same reason Add
   Part's batch section only appears once there's something to show). */
class SfInspectionSchedulesView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_insp_schedules_root">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Inspection Schedule</span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-add-btn sf-desktop-only" t-on-click="onAdd">Add Inspection Schedule</button>
        </div>
    </div>

    <!-- ═══════════════ MOBILE FILTER BAR (vehicle / group) ═══════════════ -->
    <div class="sf-mob-only sf-mr-mob-filterbar">
        <div class="sf-mr-mob-filterbar-icon">
            <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:20px;height:20px;"/>
        </div>
        <div class="sf-dd-wrap sf-mr-mob-filter-seg" t-on-click="onToggleVehicleFilterDropdown">
            <span><t t-esc="selectedVehicleFilterLabel"/></span>
            <t t-if="state.filterVehicleId">
                <button type="button" class="sf-mr-mob-filter-clear" t-on-click.stop="() => this.onSelectVehicleFilter('')" aria-label="Clear vehicle filter">&#10005;</button>
            </t>
            <t t-else="">
                <svg t-att-class="state.showVehicleFilterDropdown ? 'sf-mr-chevron-open' : ''" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            </t>
            <t t-if="state.showVehicleFilterDropdown">
                <div class="sf-dd-panel" t-on-click.stop="() => {}">
                    <div class="sf-dd-list">
                        <div class="sf-dd-item" t-att-class="!state.filterVehicleId ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleFilter('')">All vehicles</div>
                        <t t-foreach="state.allVehicles" t-as="v" t-key="v.id">
                            <div class="sf-dd-item" t-att-class="state.filterVehicleId === v.id ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleFilter(v.id)"><t t-esc="v.name"/></div>
                        </t>
                    </div>
                </div>
            </t>
        </div>
        <div class="sf-mr-mob-filterbar-divider"></div>
        <div class="sf-dd-wrap sf-mr-mob-filter-seg" t-on-click="onToggleGroupFilterDropdown">
            <span>All groups</span>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
        </div>
    </div>

    <!-- ═══════════════ MOBILE SEARCH BAR ═══════════════ -->
    <div class="sf-mob-only sf-mvc-searchbar">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
        <input type="text" placeholder="Search" t-att-value="state.keyword" t-on-input="onFilter"/>
        <label class="sf-mvc-search-label">Search</label>
        <t t-if="state.keyword">
            <button type="button" class="sf-mr-mob-icon-btn" t-on-click="onClearKeyword" aria-label="Clear search">&#10005;</button>
        </t>
    </div>

    <!-- ═══════════════ MOBILE CARD LIST ═══════════════ -->
    <div class="sf-mob-only sf-is-mob-list">
        <t t-if="!state.loading and filtered.length === 0">
            <div class="sf-mmc-empty">
                <div class="sf-mmc-empty-title">No Inspection Schedules Yet</div>
            </div>
        </t>
        <t t-foreach="filtered" t-as="s" t-key="s.id">
            <div class="sf-is-mob-row" t-on-click="() => this.onEdit(s.id)">
                <span class="sf-is-mob-avatar">
                    <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:26px;height:26px;"/>
                </span>
                <div class="sf-is-mob-main">
                    <div class="sf-is-mob-top">
                        <span class="sf-is-mob-vehicle"><t t-esc="s.vehicle_names || '-'"/></span>
                        <span class="sf-morebtn" t-on-click.stop="(ev) => this.onToggleRowMenu(s.id, ev)">&#8942;</span>
                    </div>
                    <div class="sf-is-mob-line"><t t-esc="s.template_name"/></div>
                    <div class="sf-is-mob-line">Last Inspection: <t t-esc="s.last_inspected_text"/></div>
                    <div class="sf-is-mob-line">Due: <t t-esc="s.due_on_text"/></div>
                    <t t-if="s.status_pct">
                        <div class="sf-insched-mob-bar-track">
                            <div class="sf-insched-mob-bar-fill" t-attf-style="width:{{s.status_pct}}%;background:{{s.status_color}};"></div>
                        </div>
                    </t>
                </div>
            </div>
        </t>
    </div>

    <button type="button" class="sf-mobile-fab sf-mob-only" t-on-click="onAdd" aria-label="Add Inspection Schedule">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        Add
    </button>

    <!-- Row action menu (mobile 3-dot) -->
    <t t-if="state.openId">
        <div class="sf-dd-backdrop sf-mob-only" t-on-click="() => this.state.openId = null"/>
        <div class="sf-log-detail-more-menu sf-mob-only" t-att-style="'position:fixed;width:120px;top:' + state.rowMenuPos.top + 'px;left:' + state.rowMenuPos.left + 'px;'" t-on-click.stop="() => {}">
            <div class="sf-log-detail-more-item" t-on-click="() => this.onEdit(state.openId)">Edit</div>
            <div class="sf-log-detail-more-item" t-on-click="() => this.onDelete(state.openId)">Delete</div>
        </div>
    </t>

    <!-- ═══════════════ DESKTOP: Active/Archived tabs + table ═══════════════ -->
    <div class="sf-sub-tabs sf-desktop-only">
        <button class="sf-sub-tab" t-att-class="state.activeTab === 'active' ? 'sf-sub-tab-active' : ''" t-on-click="() => this.setActiveTab('active')">Active</button>
        <button class="sf-sub-tab" t-att-class="state.activeTab === 'archived' ? 'sf-sub-tab-active' : ''" t-on-click="() => this.setActiveTab('archived')">Archived</button>
    </div>
    <div class="sf-card sf-log-list-panel sf-desktop-only">
        <div class="sf-fbar">
            <input class="sf-finput" type="text" placeholder="Filter By Keyword" t-att-value="state.keyword" t-on-input="onFilter"/>
            <select class="sf-fselect" t-on-change="onFilterType">
                <option value="">All Schedules</option>
                <option value="recurring">Recurring</option>
                <option value="one_time">One Time</option>
            </select>
        </div>
        <t t-if="state.loading">
            <div class="sf-loading">Loading&#8230;</div>
        </t>
        <t t-else="">
            <div class="sf-table-wrapper">
                <table class="sf-tbl">
                    <thead>
                        <tr class="sf-col-row">
                            <th class="sf-th-chk"><input type="checkbox"/></th>
                            <th class="sf-th-name" t-on-click="onSort">
                                Vehicle
                                <t t-if="state.sortAsc"> &#8743;</t>
                                <t t-else=""> &#8744;</t>
                            </th>
                            <th>Form</th>
                            <th>Type</th>
                            <th>Due On</th>
                            <th>Last Inspected</th>
                            <th class="sf-th-act"></th>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="paged.length === 0">
                            <tr>
                                <td colspan="7">
                                    <div class="sf-empty-state">
                                        <div class="sf-empty-title">No Inspection Schedules Yet</div>
                                        <div class="sf-empty-desc">Create recurring schedules to automatically trigger inspections for your assets.</div>
                                        <button class="sf-add-btn" t-on-click="onAdd">Add Inspection Schedule</button>
                                    </div>
                                </td>
                            </tr>
                        </t>
                        <t t-foreach="paged" t-as="sched" t-key="sched.id">
                            <tr class="sf-row" t-on-click="(ev) => this.onEdit(sched.id, ev)">
                                <td class="sf-td-chk"><input type="checkbox" t-on-click.stop="() => {}"/></td>
                                <td><t t-esc="sched.vehicle_names || '-'"/></td>
                                <td><t t-esc="sched.template_name || '-'"/></td>
                                <td><span class="sf-badge" t-att-class="sched.schedule_type_badge"><t t-esc="sched.schedule_type_display"/></span></td>
                                <td><t t-esc="sched.due_on_text"/></td>
                                <td><t t-esc="sched.last_inspected_text"/></td>
                                <td class="sf-td-act">
                                    <div class="sf-km-wrap">
                                        <button class="sf-km-btn" t-on-click.stop="(ev) => this.onKebab(sched.id, ev)">&#8942;</button>
                                        <div t-att-class="state.openDesktopId === sched.id ? 'sf-km-drop sf-km-open' : 'sf-km-drop'">
                                            <button t-on-click.stop="(ev) => this.onEdit(sched.id, ev)">Edit</button>
                                            <button class="sf-del-item" t-on-click.stop="(ev) => this.onDelete(sched.id, ev)">Delete</button>
                                        </div>
                                    </div>
                                </td>
                            </tr>
                        </t>
                    </tbody>
                </table>
            </div>
            <t t-if="total > 0">
                <div class="sf-pgbar">
                    <ul class="pagination sf-pagination">
                        <li class="page-item" t-att-class="isFirstPage ? 'disabled' : ''"><a class="page-link" t-on-click="() => this.gotoPage(1)"><i class="fa fa-angle-double-left"></i></a></li>
                        <li class="page-item" t-att-class="isFirstPage ? 'disabled' : ''"><a class="page-link" t-on-click="() => this.gotoPage(state.page - 1)"><i class="fa fa-angle-left"></i></a></li>
                        <t t-foreach="pageNums" t-as="n" t-key="n">
                            <li class="page-item" t-att-class="n === state.page ? 'active' : ''"><a class="page-link" t-on-click="() => this.gotoPage(n)"><t t-esc="n"/></a></li>
                        </t>
                        <li class="page-item" t-att-class="isLastPage ? 'disabled' : ''"><a class="page-link" t-on-click="() => this.gotoPage(state.page + 1)"><i class="fa fa-angle-right"></i></a></li>
                        <li class="page-item" t-att-class="isLastPage ? 'disabled' : ''"><a class="page-link" t-on-click="() => this.gotoPage(totalPages)"><i class="fa fa-angle-double-right"></i></a></li>
                    </ul>
                    <div class="sf-pg-info">Showing <t t-esc="fromRecord"/> to <t t-esc="toRecord"/> of <t t-esc="total"/></div>
                    <div class="sf-pg-sel-wrap">
                        <select class="sf-pg-sel" t-on-change="onPageSize">
                            <t t-foreach="[10,25,50,100]" t-as="n" t-key="n">
                                <option t-att-value="n" t-att-selected="n === state.pageSize">Show <t t-esc="n"/></option>
                            </t>
                        </select>
                    </div>
                </div>
            </t>
        </t>
    </div>

    <!-- ═══════════════ FULL-PAGE ADD/EDIT INSPECTION SCHEDULE ═══════════════ -->
    <t t-if="state.showFormPage">
        <div class="sf-insched-form-page">
            <div class="sf-hdr">
                <button type="button" class="sf-mob-back-btn" t-on-click="onCloseForm" aria-label="Back">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
                </button>
                <div class="sf-title-wrap">
                    <span class="sf-title"><t t-esc="state.form.id ? 'Edit Inspection Schedule' : 'Add Inspection Schedule'"/></span>
                </div>
                <div class="sf-hdr-right">
                    <t t-if="state.form.id">
                        <button type="button" class="sf-if-hdr-icon-btn" t-on-click="onOpenDeleteConfirm" aria-label="Delete">
                            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                        </button>
                    </t>
                    <button class="sf-save-btn" t-on-click="onSaveForm">Save</button>
                </div>
            </div>

            <div class="sf-insched-vehbar" t-on-click="onOpenVehiclePicker">
                <span class="sf-mob-veh-icon"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:22px;height:22px;"/></span>
                <span class="sf-mob-veh-name"><t t-esc="selectedVehiclesLabel"/></span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            </div>

            <div class="sf-insched-form-scroll">
                <div class="sf-insched-form-row">
                    <div class="sf-insched-form-title"><t t-esc="state.form.template_name || 'No form selected'"/></div>
                    <button type="button" class="sf-insched-change-btn" t-on-click="onOpenTemplatePicker">Change</button>
                </div>
                <t t-if="state.attemptedSave and !state.form.template_id">
                    <div class="sf-required-msg">Please select an Inspection Form</div>
                </t>

                <div class="sf-eq-mob-card-title">Schedule Type</div>
                <div class="sf-insched-type-toggle">
                    <button type="button" t-attf-class="sf-insched-type-btn{{state.form.schedule_type === 'recurring' ? ' sf-insched-type-btn-active' : ''}}" t-on-click="() => this.onSelectScheduleType('recurring')">RECURRING</button>
                    <button type="button" t-attf-class="sf-insched-type-btn{{state.form.schedule_type === 'one_time' ? ' sf-insched-type-btn-active' : ''}}" t-on-click="() => this.onSelectScheduleType('one_time')">ONE TIME</button>
                </div>

                <t t-if="state.form.schedule_type === 'recurring'">
                    <div class="sf-eq-mob-card-title">Inspection Interval</div>
                    <div class="sf-form-label">Inspection Every</div>
                    <div class="sf-insched-or-row">
                        <div class="sf-form-field" style="margin:0;flex:1;">
                            <label class="sf-form-label">Odometer</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" type="number" t-att-value="state.form.interval_odometer" t-on-input="(ev) => state.form.interval_odometer = ev.target.value"/>
                                <span class="sf-input-suffix sf-insched-unit-suffix">km</span>
                            </div>
                        </div>
                        <span class="sf-insched-or-text">or</span>
                        <div class="sf-form-field" style="margin:0;flex:1;">
                            <select class="sf-form-select" t-att-value="state.form.interval_duration_unit" t-on-change="(ev) => state.form.interval_duration_unit = ev.target.value">
                                <t t-foreach="durationUnits" t-as="u" t-key="u.value">
                                    <option t-att-value="u.value" t-att-selected="state.form.interval_duration_unit === u.value"><t t-esc="u.label"/></option>
                                </t>
                            </select>
                        </div>
                    </div>
                    <div class="sf-form-field">
                        <input class="sf-form-input" type="number" placeholder="Duration" t-att-value="state.form.interval_duration_number" t-on-input="(ev) => state.form.interval_duration_number = ev.target.value"/>
                    </div>
                </t>
                <t t-else="">
                    <div class="sf-eq-mob-card-title">Scheduled Date</div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Scheduled Date</label>
                        <input class="sf-form-input" type="date" t-att-value="state.form.scheduled_date" t-on-input="(ev) => state.form.scheduled_date = ev.target.value"/>
                    </div>
                </t>

                <div class="sf-eq-mob-card-title">
                    Reminder Settings
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-left:4px;"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                </div>
                <div class="sf-form-label">Notify me</div>
                <div class="sf-insched-or-row">
                    <div class="sf-form-field" style="margin:0;flex:1;">
                        <input class="sf-form-input" type="number" placeholder="Odometer" t-att-value="state.form.notify_odometer" t-on-input="(ev) => state.form.notify_odometer = ev.target.value"/>
                    </div>
                    <span class="sf-insched-or-text">or</span>
                    <div class="sf-form-field" style="margin:0;flex:1;">
                        <select class="sf-form-select" t-att-value="state.form.notify_duration_unit" t-on-change="(ev) => state.form.notify_duration_unit = ev.target.value">
                            <t t-foreach="durationUnits" t-as="u" t-key="u.value">
                                <option t-att-value="u.value" t-att-selected="state.form.notify_duration_unit === u.value"><t t-esc="u.label"/></option>
                            </t>
                        </select>
                    </div>
                </div>
                <div class="sf-form-field">
                    <input class="sf-form-input" type="number" placeholder="Duration" t-att-value="state.form.notify_duration_number" t-on-input="(ev) => state.form.notify_duration_number = ev.target.value"/>
                </div>
                <div class="sf-insched-before-hint">before inspection schedule</div>

                <div class="sf-form-label">Send notification email to</div>
                <div class="sf-insched-email-row" t-on-click="onOpenPartnerPicker">
                    <span class="sf-insched-email-value"><t t-esc="selectedPartnersLabel"/></span>
                    <span class="sf-explore-link">Add</span>
                </div>

                <div class="sf-form-label">Instructions for notification email</div>
                <div class="sf-form-field">
                    <textarea class="sf-form-textarea" rows="2" placeholder="Email Instructions" t-att-value="state.form.notify_email_instructions" t-on-input="(ev) => state.form.notify_email_instructions = ev.target.value"></textarea>
                </div>

                <t t-if="state.form.id and state.schedulePreview.length">
                    <div class="sf-eq-mob-card-title">
                        Schedule Preview
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-left:4px;"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                    </div>
                    <div class="sf-form-label">Next <t t-esc="state.schedulePreview.length"/> inspections due on</div>
                    <t t-foreach="state.schedulePreview" t-as="row" t-key="row_index">
                        <div class="sf-insched-preview-row"><t t-esc="row"/></div>
                    </t>
                </t>
            </div>
        </div>
    </t>

    <!-- ═══════════════ VEHICLE PICKER BOTTOM SHEET (multi-select) ═══════════════ -->
    <t t-if="state.showVehiclePicker">
        <div class="sf-dd-backdrop" t-on-click="onCloseVehiclePicker"/>
        <div class="sf-dd-panel sf-insched-picker-sheet" t-on-click.stop="() => {}">
            <div class="sf-dd-handle-wrap"><div class="sf-dd-handle"/></div>
            <div class="sf-dd-title">Select Vehicles</div>
            <div class="sf-dd-search">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                <input type="text" t-att-value="state.vehiclePickerSearch" t-on-input="(ev) => state.vehiclePickerSearch = ev.target.value" placeholder="Search" autofocus="autofocus"/>
            </div>
            <div class="sf-dd-list">
                <t t-foreach="filteredVehiclePickerOptions" t-as="v" t-key="v.id">
                    <label class="sf-if-picker-row">
                        <span><t t-esc="v.name"/></span>
                        <input type="checkbox" t-att-checked="state.form.vehicle_ids.includes(v.id)" t-on-change="() => this.onToggleVehiclePick(v.id)"/>
                    </label>
                </t>
            </div>
        </div>
    </t>

    <!-- ═══════════════ TEMPLATE PICKER BOTTOM SHEET (single-select) ═══════════════ -->
    <t t-if="state.showTemplatePicker">
        <div class="sf-dd-backdrop" t-on-click="onCloseTemplatePicker"/>
        <div class="sf-dd-panel sf-insched-picker-sheet" t-on-click.stop="() => {}">
            <div class="sf-dd-handle-wrap"><div class="sf-dd-handle"/></div>
            <div class="sf-dd-title">Inspection Forms</div>
            <div class="sf-dd-search">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                <input type="text" t-att-value="state.templatePickerSearch" t-on-input="(ev) => state.templatePickerSearch = ev.target.value" placeholder="Search" autofocus="autofocus"/>
            </div>
            <div class="sf-dd-list">
                <t t-foreach="filteredTemplatePickerOptions" t-as="tpl" t-key="tpl.id">
                    <div class="sf-dd-item" t-on-click="() => this.onSelectTemplate(tpl)"><t t-esc="tpl.name"/></div>
                </t>
            </div>
        </div>
    </t>

    <!-- ═══════════════ NOTIFY RECIPIENTS PICKER BOTTOM SHEET (multi-select) ═══════════════ -->
    <t t-if="state.showPartnerPicker">
        <div class="sf-dd-backdrop" t-on-click="onClosePartnerPicker"/>
        <div class="sf-dd-panel sf-insched-picker-sheet" t-on-click.stop="() => {}">
            <div class="sf-dd-handle-wrap"><div class="sf-dd-handle"/></div>
            <div class="sf-dd-title">Notification Recipients</div>
            <div class="sf-dd-search">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                <input type="text" t-att-value="state.partnerPickerSearch" t-on-input="(ev) => state.partnerPickerSearch = ev.target.value" placeholder="Search" autofocus="autofocus"/>
            </div>
            <div class="sf-dd-list">
                <t t-foreach="filteredPartnerPickerOptions" t-as="p" t-key="p.id">
                    <label class="sf-if-picker-row">
                        <span><t t-esc="p.name"/></span>
                        <input type="checkbox" t-att-checked="state.form.notify_partner_ids.includes(p.id)" t-on-change="() => this.onTogglePartnerPick(p.id)"/>
                    </label>
                </t>
            </div>
        </div>
    </t>

    <!-- ═══════════════ DELETE CONFIRM MODAL ═══════════════ -->
    <t t-if="state.showDeleteConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseDeleteConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">Are you sure you want to delete this inspection schedule?</div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDelete">Yes</button>
                </div>
            </div>
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.notification = useService("notification");
        useExternalListener(window, "click", () => {
            this.state.openId = null;
            this.state.openDesktopId = null;
        });

        this.state = useState({
            schedules: [],
            loading: true,
            keyword: "",
            filterType: "",
            filterVehicleId: "",
            page: 1,
            pageSize: 10,
            sortAsc: true,
            openId: null,
            openDesktopId: null,
            rowMenuPos: { top: 0, left: 0 },
            activeTab: "active",

            showVehicleFilterDropdown: false,
            showGroupFilterDropdown: false,
            allVehicles: [],
            allTemplates: [],
            allPartners: [],

            showFormPage: false,
            attemptedSave: false,
            form: this._emptyForm(),
            schedulePreview: [],

            showVehiclePicker: false,
            vehiclePickerSearch: "",
            showTemplatePicker: false,
            templatePickerSearch: "",
            showPartnerPicker: false,
            partnerPickerSearch: "",

            showDeleteConfirm: false,
            deleteId: null,
        });

        onWillStart(async () => { await this._load(); });
    }

    get durationUnits() { return DURATION_UNITS; }

    _emptyForm() {
        return {
            id: false,
            template_id: false,
            template_name: "",
            vehicle_ids: [],
            schedule_type: "recurring",
            interval_odometer: "",
            interval_duration_number: "",
            interval_duration_unit: "days",
            scheduled_date: "",
            notify_odometer: "",
            notify_duration_number: "",
            notify_duration_unit: "days",
            notify_partner_ids: [],
            notify_email_instructions: "",
        };
    }

    async _load() {
        try {
            const [schedules, vehicles, templates] = await Promise.all([
                this.orm.searchRead(
                    "simply.fleet.inspection.schedule", [],
                    ["id", "vehicle_ids", "template_id", "schedule_type", "active",
                     "status_display", "due_on_display", "last_inspected_display", "overdue_days"],
                    { order: "id desc", limit: 0, context: { active_test: false } }
                ),
                this.orm.searchRead("simply.fleet.vehicle", [], ["id", "name"], { order: "name asc", limit: 0 }),
                this.orm.searchRead("simply.fleet.inspection.template", [["active", "=", true]], ["id", "name"], { order: "name asc", limit: 0 }),
            ]);
            this.state.allVehicles = vehicles;
            this.state.allTemplates = templates;
            const vMap = Object.fromEntries(vehicles.map(v => [v.id, v.name]));

            this.state.schedules = schedules.map(r => {
                const { pct, color } = this._statusBarFromHtml(r.status_display);
                return {
                    ...r,
                    template_name: Array.isArray(r.template_id) ? r.template_id[1] : "-",
                    vehicle_names: (r.vehicle_ids || []).map(vid => vMap[vid] || "").filter(Boolean).join(", "),
                    due_on_text: this._stripHtmlTwoLine(r.due_on_display),
                    last_inspected_text: this._stripHtmlTwoLine(r.last_inspected_display),
                    schedule_type_display: r.schedule_type === "recurring" ? "Recurring" : "One Time",
                    schedule_type_badge: r.schedule_type === "recurring" ? "sf-badge-info" : "sf-badge-secondary",
                    status_pct: pct,
                    status_color: color,
                };
            });
        } catch (e) { console.error("[SF Inspection Schedules]", e); }
        this.state.loading = false;
    }

    /* The model's due_on_display/last_inspected_display are small HTML
       snippets (two divs: km line + date line) — flatten to "km (date)"
       plain text for the mobile card, which has no room for a nested
       two-line layout per field. */
    _stripHtmlTwoLine(html) {
        if (!html) return "-";
        const matches = [...html.matchAll(/>([^<]*)<\/div>/g)].map(m => m[1]);
        const [km, date] = matches;
        if (km && km !== "-" && date && date !== "-") return `${date} (${km})`;
        if (km && km !== "-") return km;
        if (date && date !== "-") return date;
        return "-";
    }
    _statusBarFromHtml(html) {
        if (!html) return { pct: 0, color: "" };
        const widthMatch = html.match(/width:(\d+)%/);
        const colorMatch = html.match(/background:(#[0-9a-fA-F]+)/);
        return {
            pct: widthMatch ? parseInt(widthMatch[1]) : 0,
            color: colorMatch ? colorMatch[1] : "",
        };
    }

    get filtered() {
        const showActive = this.state.activeTab === "active";
        let list = this.state.schedules.filter(r => r.active === showActive);
        if (this.state.filterType) list = list.filter(r => r.schedule_type === this.state.filterType);
        if (this.state.filterVehicleId) list = list.filter(r => (r.vehicle_ids || []).includes(this.state.filterVehicleId));
        const kw = (this.state.keyword || "").toLowerCase().trim();
        if (kw) {
            list = list.filter(r =>
                (r.vehicle_names || "").toLowerCase().includes(kw) ||
                (r.template_name || "").toLowerCase().includes(kw)
            );
        }
        return this.state.sortAsc ? list : list.slice().reverse();
    }
    get total() { return this.filtered.length; }
    get totalPages() { return Math.max(1, Math.ceil(this.total / this.state.pageSize)); }
    get isFirstPage() { return this.state.page <= 1; }
    get isLastPage() { return this.state.page >= this.totalPages; }
    get fromRecord() { return this.total ? (this.state.page - 1) * this.state.pageSize + 1 : 0; }
    get toRecord() { return Math.min(this.state.page * this.state.pageSize, this.total); }
    get paged() {
        const s = (this.state.page - 1) * this.state.pageSize;
        return this.filtered.slice(s, s + this.state.pageSize);
    }
    get pageNums() {
        const t = this.totalPages, p = this.state.page;
        const s = Math.max(1, Math.min(p - 2, t - 4));
        const e = Math.min(t, s + 4);
        const a = [];
        for (let i = s; i <= e; i++) a.push(i);
        return a;
    }

    get selectedVehicleFilterLabel() {
        if (!this.state.filterVehicleId) return "All vehicles";
        const v = this.state.allVehicles.find(x => x.id === this.state.filterVehicleId);
        return v ? v.name : "All vehicles";
    }
    onToggleVehicleFilterDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showGroupFilterDropdown = false;
        this.state.showVehicleFilterDropdown = !this.state.showVehicleFilterDropdown;
    }
    onToggleGroupFilterDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleFilterDropdown = false;
        this.state.showGroupFilterDropdown = !this.state.showGroupFilterDropdown;
    }
    onSelectVehicleFilter(id) {
        this.state.filterVehicleId = id;
        this.state.showVehicleFilterDropdown = false;
        this.state.page = 1;
    }

    onFilter(ev) { this.state.keyword = ev.target.value; this.state.page = 1; }
    onClearKeyword() { this.state.keyword = ""; this.state.page = 1; }
    onFilterType(ev) { this.state.filterType = ev.target.value; this.state.page = 1; }
    onSort() { this.state.sortAsc = !this.state.sortAsc; }
    setActiveTab(tab) { this.state.activeTab = tab; this.state.page = 1; }
    gotoPage(p) { this.state.page = Math.max(1, Math.min(p, this.totalPages)); }
    onPageSize(ev) { this.state.pageSize = parseInt(ev.target.value) || 10; this.state.page = 1; }

    onToggleRowMenu(id, ev) {
        if (this.state.openId === id) { this.state.openId = null; return; }
        const rect = ev.currentTarget.getBoundingClientRect();
        this.state.rowMenuPos = { top: rect.bottom + 4, left: Math.max(8, rect.right - 120) };
        this.state.openId = id;
    }
    onKebab(id, ev) {
        ev.stopPropagation();
        this.state.openDesktopId = this.state.openDesktopId === id ? null : id;
    }

    /* ── Add/Edit full-page form ──────────────────────────────── */
    onAdd() {
        this.state.openId = null;
        this.state.form = this._emptyForm();
        this.state.attemptedSave = false;
        this.state.schedulePreview = [];
        this.state.showFormPage = true;
    }
    async onEdit(id, ev) {
        if (ev) ev.stopPropagation();
        this.state.openId = null;
        this.state.openDesktopId = null;
        try {
            const [rec] = await this.orm.read("simply.fleet.inspection.schedule", [id], [
                "id", "template_id", "vehicle_ids", "schedule_type",
                "interval_odometer", "interval_duration_number", "interval_duration_unit",
                "scheduled_date", "notify_odometer", "notify_duration_number", "notify_duration_unit",
                "notify_partner_ids", "notify_email_instructions",
            ]);
            this.state.form = {
                id: rec.id,
                template_id: Array.isArray(rec.template_id) ? rec.template_id[0] : false,
                template_name: Array.isArray(rec.template_id) ? rec.template_id[1] : "",
                vehicle_ids: rec.vehicle_ids || [],
                schedule_type: rec.schedule_type || "recurring",
                interval_odometer: rec.interval_odometer || "",
                interval_duration_number: rec.interval_duration_number || "",
                interval_duration_unit: rec.interval_duration_unit || "days",
                scheduled_date: rec.scheduled_date || "",
                notify_odometer: rec.notify_odometer || "",
                notify_duration_number: rec.notify_duration_number || "",
                notify_duration_unit: rec.notify_duration_unit || "days",
                notify_partner_ids: rec.notify_partner_ids || [],
                notify_email_instructions: rec.notify_email_instructions || "",
            };
            this.state.attemptedSave = false;
            this.state.showFormPage = true;
            await this._loadPreview(id);
        } catch (e) { console.error("[SF Inspection Schedules] edit", e); }
    }
    onCloseForm() { this.state.showFormPage = false; }

    async _loadPreview(id) {
        this.state.schedulePreview = [];
        try {
            const [rec] = await this.orm.read("simply.fleet.inspection.schedule", [id], ["schedule_preview_html"]);
            const html = rec.schedule_preview_html;
            if (html) {
                this.state.schedulePreview = [...html.matchAll(/<div class="o_sf_sched_preview_row">([^<]*)<\/div>/g)].map(m => m[1]);
            }
        } catch (e) { console.error("[SF Inspection Schedules] preview", e); }
    }

    async onSaveForm() {
        this.state.attemptedSave = true;
        const f = this.state.form;
        if (!f.template_id || f.vehicle_ids.length === 0) return;

        const vals = {
            template_id: f.template_id,
            vehicle_ids: [[6, 0, f.vehicle_ids]],
            schedule_type: f.schedule_type,
            interval_odometer: f.interval_odometer || 0,
            interval_duration_number: f.interval_duration_number || 0,
            interval_duration_unit: f.interval_duration_unit,
            scheduled_date: f.scheduled_date || false,
            notify_odometer: f.notify_odometer || 0,
            notify_duration_number: f.notify_duration_number || 0,
            notify_duration_unit: f.notify_duration_unit,
            notify_partner_ids: [[6, 0, f.notify_partner_ids]],
            notify_email_instructions: f.notify_email_instructions || false,
        };
        try {
            let id = f.id;
            if (id) {
                await this.orm.write("simply.fleet.inspection.schedule", [id], vals);
            } else {
                id = await this.orm.create("simply.fleet.inspection.schedule", [vals]);
            }
            this.notification.add(
                f.id ? "Inspection Schedule updated successfully" : "Inspection Schedule added successfully",
                { type: "success" }
            );
            this.state.showFormPage = false;
            await this._load();
        } catch (e) {
            this.notification.add(e.data?.message || e.message || "Save failed", { type: "danger" });
        }
    }

    onSelectScheduleType(type) { this.state.form.schedule_type = type; }

    /* ── Vehicle picker ────────────────────────────────────────── */
    get selectedVehiclesLabel() {
        const ids = this.state.form.vehicle_ids;
        if (!ids.length) return "Select Vehicle";
        const names = ids.map(id => (this.state.allVehicles.find(v => v.id === id) || {}).name).filter(Boolean);
        if (names.length <= 1) return names[0] || "Select Vehicle";
        return `${names[0]} +${names.length - 1} more`;
    }
    get filteredVehiclePickerOptions() {
        const kw = (this.state.vehiclePickerSearch || "").toLowerCase().trim();
        if (!kw) return this.state.allVehicles;
        return this.state.allVehicles.filter(v => (v.name || "").toLowerCase().includes(kw));
    }
    onOpenVehiclePicker() {
        this.state.vehiclePickerSearch = "";
        this.state.showVehiclePicker = true;
    }
    onCloseVehiclePicker() { this.state.showVehiclePicker = false; }
    onToggleVehiclePick(id) {
        const ids = this.state.form.vehicle_ids;
        const idx = ids.indexOf(id);
        if (idx === -1) ids.push(id); else ids.splice(idx, 1);
    }

    /* ── Template (Inspection Form) picker ────────────────────────── */
    get filteredTemplatePickerOptions() {
        const kw = (this.state.templatePickerSearch || "").toLowerCase().trim();
        if (!kw) return this.state.allTemplates;
        return this.state.allTemplates.filter(t => (t.name || "").toLowerCase().includes(kw));
    }
    onOpenTemplatePicker() {
        this.state.templatePickerSearch = "";
        this.state.showTemplatePicker = true;
    }
    onCloseTemplatePicker() { this.state.showTemplatePicker = false; }
    onSelectTemplate(tpl) {
        this.state.form.template_id = tpl.id;
        this.state.form.template_name = tpl.name;
        this.state.showTemplatePicker = false;
    }

    /* ── Notify recipients picker ─────────────────────────────────── */
    get selectedPartnersLabel() {
        const ids = this.state.form.notify_partner_ids;
        if (!ids.length) return "Email Recipients";
        const names = ids.map(id => (this.state.allPartners.find(p => p.id === id) || {}).name).filter(Boolean);
        return names.join(", ") || "Email Recipients";
    }
    get filteredPartnerPickerOptions() {
        const kw = (this.state.partnerPickerSearch || "").toLowerCase().trim();
        if (!kw) return this.state.allPartners;
        return this.state.allPartners.filter(p => (p.name || "").toLowerCase().includes(kw));
    }
    async onOpenPartnerPicker() {
        this.state.partnerPickerSearch = "";
        if (!this.state.allPartners.length) {
            this.state.allPartners = await this.orm.searchRead("res.partner", [["email", "!=", false]], ["id", "name"], { order: "name asc", limit: 200 });
        }
        this.state.showPartnerPicker = true;
    }
    onClosePartnerPicker() { this.state.showPartnerPicker = false; }
    onTogglePartnerPick(id) {
        const ids = this.state.form.notify_partner_ids;
        const idx = ids.indexOf(id);
        if (idx === -1) ids.push(id); else ids.splice(idx, 1);
    }

    onOpenDeleteConfirm() { this.state.showDeleteConfirm = true; }
    onCloseDeleteConfirm() { this.state.showDeleteConfirm = false; }
    onDelete(id, ev) {
        if (ev) ev.stopPropagation();
        this.state.openId = null;
        this.state.openDesktopId = null;
        this.state.deleteId = id;
        this.state.showDeleteConfirm = true;
    }
    async onConfirmDelete() {
        const id = this.state.deleteId || this.state.form.id;
        if (!id) return;
        try {
            await this.orm.unlink("simply.fleet.inspection.schedule", [id]);
            this.state.schedules = this.state.schedules.filter(s => s.id !== id);
            this.state.showDeleteConfirm = false;
            this.state.showFormPage = false;
            this.state.deleteId = null;
        } catch (e) {
            this.notification.add(e.data?.message || e.message || "Delete failed", { type: "danger" });
        }
    }
}

registry.category("actions").add("sf_inspection_schedules", SfInspectionSchedulesView);
