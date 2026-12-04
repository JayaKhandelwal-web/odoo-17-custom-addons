/** @odoo-module **/

import { Component, useState, useRef, useExternalListener, onWillStart, onMounted, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

let _attachSeq = 1;

/* Setup > Vehicle Inspections > Inspection Submissions. Previously a
   standalone legacy "sf-inspection-container" page whose Add/Edit fell
   through to a bare native Odoo form on simply.fleet.vehicle.inspection.
   Rebuilt onto the shared .sf-inspection-page convention with a real
   mobile list (vehicle/group filter bar + search, matching Work Order's)
   and a full-page Edit view matching the reference app: Date/Inspector/
   Comments fields, Form name + Started/Ended At display, an Odometer
   mileage card, a per-task card for each inspection line (Pass/Fail,
   Info value, or Photo depending on what the task allows — "No info
   added" when empty, matching the reference), and a signature pad
   (canvas) when the Inspection Form requires one. The `signature` field
   on simply.fleet.vehicle.inspection is new — there was no persisted
   field backing the reference app's Signature pad before this. */
class SfInspectionSubmissionsView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_insp_submissions_root">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Inspection Submissions</span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-add-btn sf-desktop-only" t-on-click="onOpenAddPicker">Add Inspection</button>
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
                <div class="sf-mmc-empty-title">No Submissions Yet</div>
            </div>
        </t>
        <t t-foreach="filtered" t-as="s" t-key="s.id">
            <div class="sf-is-mob-row" t-on-click="() => this.onEdit(s.id)">
                <span class="sf-is-mob-avatar">
                    <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:26px;height:26px;"/>
                </span>
                <div class="sf-is-mob-main">
                    <div class="sf-is-mob-top">
                        <span class="sf-is-mob-vehicle"><t t-esc="s.vehicle_name"/></span>
                        <span class="sf-morebtn" t-on-click.stop="(ev) => this.onToggleRowMenu(s.id, ev)">&#8942;</span>
                    </div>
                    <div class="sf-is-mob-line"><t t-esc="s.inspection_date_display"/></div>
                    <div class="sf-is-mob-line">Form: <t t-esc="s.form_name"/></div>
                    <div class="sf-is-mob-line">Inspected By: <t t-esc="s.inspector_name"/></div>
                    <t t-if="s.issue_names.length">
                        <div class="sf-is-mob-line">Issues: <t t-esc="s.issue_names.join(', ')"/></div>
                    </t>
                </div>
            </div>
        </t>
    </div>

    <button type="button" class="sf-mobile-fab sf-mob-only" t-on-click="onOpenAddPicker" aria-label="Add Inspection">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        Add
    </button>

    <t t-if="state.openId">
        <div class="sf-dd-backdrop sf-mob-only" t-on-click="() => this.state.openId = null"/>
        <div class="sf-log-detail-more-menu sf-mob-only" t-att-style="'position:fixed;width:120px;top:' + state.rowMenuPos.top + 'px;left:' + state.rowMenuPos.left + 'px;'" t-on-click.stop="() => {}">
            <div class="sf-log-detail-more-item" t-on-click="() => this.onEdit(state.openId)">View/Edit</div>
            <div class="sf-log-detail-more-item" t-on-click="() => this.onDelete(state.openId)">Delete</div>
        </div>
    </t>

    <!-- ═══════════════ DESKTOP: filter bar + table ═══════════════ -->
    <div class="sf-card sf-log-list-panel sf-desktop-only">
        <div class="sf-fbar">
            <input class="sf-finput" type="text" placeholder="Filter By Keyword" t-att-value="state.keyword" t-on-input="onFilter"/>
            <select class="sf-fselect" t-on-change="onFilterStatus">
                <option value="">All Submissions</option>
                <option value="draft">Draft</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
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
                            <th>Vehicle</th>
                            <th>Form Name</th>
                            <th style="cursor:pointer;" t-on-click="onSort">
                                Date
                                <t t-if="state.sortAsc"> &#8743;</t>
                                <t t-else=""> &#8744;</t>
                            </th>
                            <th>Inspection By</th>
                            <th>Status</th>
                            <th>Issues</th>
                            <th class="sf-th-act"></th>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="paged.length === 0">
                            <tr>
                                <td colspan="8">
                                    <div class="sf-empty-state">
                                        <div class="sf-empty-title">No Submissions Yet</div>
                                        <div class="sf-empty-desc">Completed inspections submitted by drivers or inspectors will appear here.</div>
                                        <button class="sf-add-btn" t-on-click="onOpenAddPicker">Add Inspection</button>
                                    </div>
                                </td>
                            </tr>
                        </t>
                        <t t-foreach="paged" t-as="sub" t-key="sub.id">
                            <tr class="sf-row" t-on-click="(ev) => this.onEdit(sub.id, ev)">
                                <td class="sf-td-chk"><input type="checkbox" t-on-click.stop="() => {}"/></td>
                                <td><t t-esc="sub.vehicle_name"/></td>
                                <td><t t-esc="sub.form_name"/></td>
                                <td><t t-esc="sub.inspection_date_display"/></td>
                                <td><t t-esc="sub.inspector_name"/></td>
                                <td><span class="sf-badge" t-att-class="sub.status_badge_class"><t t-esc="sub.status_display"/></span></td>
                                <td>
                                    <t t-if="sub.total_issues > 0">
                                        <span class="sf-badge sf-badge-danger"><t t-esc="sub.total_issues"/> issues</span>
                                    </t>
                                    <t t-else="">0</t>
                                </td>
                                <td class="sf-td-act">
                                    <div class="sf-km-wrap">
                                        <button class="sf-km-btn" t-on-click.stop="(ev) => this.onKebab(sub.id, ev)">&#8942;</button>
                                        <div t-att-class="state.openDesktopId === sub.id ? 'sf-km-drop sf-km-open' : 'sf-km-drop'">
                                            <button t-on-click.stop="(ev) => this.onEdit(sub.id, ev)">View/Edit</button>
                                            <button class="sf-del-item" t-on-click.stop="(ev) => this.onDelete(sub.id, ev)">Delete</button>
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

    <!-- ═══════════════ ADD: Vehicle + Form picker ═══════════════ -->
    <t t-if="state.showAddPicker">
        <div class="sf-dd-backdrop" t-on-click="onCloseAddPicker"/>
        <div class="sf-dd-panel sf-insub-picker-sheet" t-on-click.stop="() => {}">
            <div class="sf-dd-handle-wrap"><div class="sf-dd-handle"/></div>
            <div class="sf-dd-title">Add Inspection</div>
            <div style="padding:0 16px 16px;">
                <div class="sf-form-field" style="margin-bottom:12px;">
                    <label class="sf-form-label">Vehicle</label>
                    <select class="sf-form-select" t-on-change="(ev) => state.addPickerVehicleId = parseInt(ev.target.value) || ''">
                        <option value="">Select Vehicle</option>
                        <t t-foreach="state.allVehicles" t-as="v" t-key="v.id">
                            <option t-att-value="v.id"><t t-esc="v.name"/></option>
                        </t>
                    </select>
                </div>
                <div class="sf-form-field" style="margin-bottom:16px;">
                    <label class="sf-form-label">Inspection Form</label>
                    <select class="sf-form-select" t-on-change="(ev) => state.addPickerTemplateId = parseInt(ev.target.value) || ''">
                        <option value="">Select Form</option>
                        <t t-foreach="state.allTemplates" t-as="tpl" t-key="tpl.id">
                            <option t-att-value="tpl.id"><t t-esc="tpl.name"/></option>
                        </t>
                    </select>
                </div>
                <button type="button" class="sf-save-btn" style="width:100%;" t-on-click="onCreateFromPicker">Start Inspection</button>
            </div>
        </div>
    </t>

    <!-- ═══════════════ FULL-PAGE EDIT INSPECTION ═══════════════ -->
    <t t-if="state.showFormPage">
        <div class="sf-insub-form-page">
            <div class="sf-hdr">
                <button type="button" class="sf-mob-back-btn" t-on-click="onCloseForm" aria-label="Back">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
                </button>
                <div class="sf-title-wrap">
                    <span class="sf-title">Edit Inspection</span>
                </div>
                <div class="sf-hdr-right">
                    <button type="button" class="sf-if-hdr-icon-btn" t-on-click="onOpenDeleteConfirm" aria-label="Delete">
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                    </button>
                    <button class="sf-save-btn" t-on-click="onSaveForm">Save</button>
                </div>
            </div>

            <div class="sf-insched-vehbar" t-on-click="onOpenVehiclePicker">
                <span class="sf-mob-veh-icon"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:22px;height:22px;"/></span>
                <span class="sf-mob-veh-name"><t t-esc="state.form.vehicle_name || 'Select Vehicle'"/></span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            </div>

            <div class="sf-insub-form-scroll">
                <div class="sf-form-field">
                    <label class="sf-form-label">Date</label>
                    <div class="sf-input-suffix-wrap">
                        <input class="sf-form-input" type="date" t-att-value="state.form.inspection_date" t-on-input="(ev) => state.form.inspection_date = ev.target.value"/>
                        <svg class="sf-input-suffix" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#495057" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none;"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                    </div>
                </div>
                <div class="sf-form-field" t-on-click="onOpenInspectorPicker">
                    <label class="sf-form-label">Inspection By</label>
                    <div class="sf-form-select" style="cursor:pointer;"><t t-esc="state.form.inspector_name || 'Select'"/></div>
                </div>
                <div class="sf-form-field">
                    <textarea class="sf-form-textarea" rows="2" placeholder="Comments" t-att-value="state.form.notes" t-on-input="(ev) => state.form.notes = ev.target.value"></textarea>
                </div>

                <div class="sf-insub-plain-line">Form: <t t-esc="state.form.template_name"/></div>
                <t t-if="state.form.id">
                    <div class="sf-insub-plain-line">Started At: <t t-esc="state.form.start_time || '-'"/></div>
                    <div class="sf-insub-plain-line">Ended At: <t t-esc="state.form.end_time || '-'"/></div>
                </t>

                <div class="sf-insub-info-card">
                    <div class="sf-insub-info-card-title">Odometer mileage</div>
                    <div class="sf-insub-odo-row">
                        <input class="sf-insub-odo-input" type="number" placeholder="0" t-att-value="state.form.odometer" t-on-input="(ev) => state.form.odometer = ev.target.value"/>
                        <select class="sf-insub-odo-unit" t-att-value="state.form.odometer_unit" t-on-change="(ev) => state.form.odometer_unit = ev.target.value">
                            <option value="km" t-att-selected="state.form.odometer_unit === 'km'">km</option>
                            <option value="miles" t-att-selected="state.form.odometer_unit === 'miles'">miles</option>
                        </select>
                    </div>
                </div>

                <t t-foreach="state.form.lines" t-as="line" t-key="line.key">
                    <div class="sf-insub-info-card">
                        <div class="sf-insub-info-card-title"><t t-esc="line.task_name"/></div>
                        <t t-if="!line.task_has_pass_fail and !line.task_has_info and !line.task_has_photo">
                            <div class="sf-insub-no-info">No info added</div>
                        </t>
                        <t t-if="line.task_has_pass_fail">
                            <div class="sf-insub-passfail-row">
                                <button type="button" t-attf-class="sf-insub-pf-btn sf-insub-pf-pass{{line.pass_fail_result === 'pass' ? ' sf-insub-pf-btn-active' : ''}}" t-on-click="() => this.onSetPassFail(line, 'pass')">Pass</button>
                                <button type="button" t-attf-class="sf-insub-pf-btn sf-insub-pf-fail{{line.pass_fail_result === 'fail' ? ' sf-insub-pf-btn-active' : ''}}" t-on-click="() => this.onSetPassFail(line, 'fail')">Fail</button>
                            </div>
                            <t t-if="line.pass_fail_result === 'fail'">
                                <input class="sf-form-input" type="text" placeholder="Reason for failure" t-att-value="line.fail_reason" t-on-input="(ev) => line.fail_reason = ev.target.value" style="margin-top:10px;"/>
                            </t>
                        </t>
                        <t t-if="line.task_has_info">
                            <input class="sf-form-input" type="text" placeholder="Value" t-att-value="line.info_value" t-on-input="(ev) => line.info_value = ev.target.value" style="margin-top:8px;"/>
                        </t>
                        <t t-if="line.task_has_photo">
                            <div class="sf-insub-photo-row">
                                <t t-if="line.photoPreview">
                                    <img t-att-src="line.photoPreview" class="sf-insub-photo-thumb"/>
                                </t>
                                <button type="button" class="sf-insub-photo-btn" t-on-click="() => this.onClickLinePhoto(line)">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
                                    Add Photo
                                </button>
                            </div>
                        </t>
                        <input type="file" accept="image/*" t-attf-class="sf-insub-photo-input-{{line.key}}" style="display:none;" t-on-change="(ev) => this.onLinePhotoChange(line, ev)"/>
                    </div>
                </t>

                <t t-if="state.form.signature_mandatory">
                    <div class="sf-eq-mob-card-title">Signature</div>
                    <div class="sf-insub-sign-wrap">
                        <canvas t-ref="signatureCanvas" class="sf-insub-sign-canvas"
                                t-on-pointerdown="onSignPointerDown"
                                t-on-pointermove="onSignPointerMove"
                                t-on-pointerup="onSignPointerUp"
                                t-on-pointerleave="onSignPointerUp"></canvas>
                    </div>
                    <a class="sf-explore-link" t-on-click="onClearSignature">Clear Signature</a>
                </t>
            </div>
        </div>
    </t>

    <!-- ═══════════════ VEHICLE PICKER (single-select) ═══════════════ -->
    <t t-if="state.showVehiclePicker">
        <div class="sf-dd-backdrop" t-on-click="onCloseVehiclePicker"/>
        <div class="sf-dd-panel sf-insub-picker-sheet" t-on-click.stop="() => {}">
            <div class="sf-dd-handle-wrap"><div class="sf-dd-handle"/></div>
            <div class="sf-dd-title">Select Vehicle</div>
            <div class="sf-dd-search">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                <input type="text" t-att-value="state.vehiclePickerSearch" t-on-input="(ev) => state.vehiclePickerSearch = ev.target.value" placeholder="Search" autofocus="autofocus"/>
            </div>
            <div class="sf-dd-list">
                <t t-foreach="filteredVehiclePickerOptions" t-as="v" t-key="v.id">
                    <div class="sf-dd-item" t-on-click="() => this.onSelectVehicleForForm(v)"><t t-esc="v.name"/></div>
                </t>
            </div>
        </div>
    </t>

    <!-- ═══════════════ INSPECTOR PICKER (single-select) ═══════════════ -->
    <t t-if="state.showInspectorPicker">
        <div class="sf-dd-backdrop" t-on-click="onCloseInspectorPicker"/>
        <div class="sf-dd-panel sf-insub-picker-sheet" t-on-click.stop="() => {}">
            <div class="sf-dd-handle-wrap"><div class="sf-dd-handle"/></div>
            <div class="sf-dd-title">Inspection By</div>
            <div class="sf-dd-search">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                <input type="text" t-att-value="state.inspectorPickerSearch" t-on-input="(ev) => state.inspectorPickerSearch = ev.target.value" placeholder="Search" autofocus="autofocus"/>
            </div>
            <div class="sf-dd-list">
                <t t-foreach="filteredInspectorPickerOptions" t-as="u" t-key="u.id">
                    <div class="sf-dd-item" t-on-click="() => this.onSelectInspector(u)"><t t-esc="u.name"/></div>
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
                <div class="sf-confirm-text">Are you sure you want to delete this inspection submission?</div>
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
        this.signatureCanvasRef = useRef("signatureCanvas");
        this._signing = false;
        this._lastPoint = null;

        useExternalListener(window, "click", () => {
            this.state.openId = null;
            this.state.openDesktopId = null;
        });

        this.state = useState({
            submissions: [],
            loading: true,
            keyword: "",
            filterStatus: "",
            filterVehicleId: "",
            page: 1,
            pageSize: 10,
            sortAsc: false,
            openId: null,
            openDesktopId: null,
            rowMenuPos: { top: 0, left: 0 },

            showVehicleFilterDropdown: false,
            showGroupFilterDropdown: false,
            allVehicles: [],
            allTemplates: [],
            allUsers: [],

            showAddPicker: false,
            addPickerVehicleId: "",
            addPickerTemplateId: "",

            showFormPage: false,
            form: this._emptyForm(),

            showVehiclePicker: false,
            vehiclePickerSearch: "",
            showInspectorPicker: false,
            inspectorPickerSearch: "",

            showDeleteConfirm: false,
            deleteId: null,
        });

        onWillStart(async () => { await this._load(); });

        onMounted(() => {
            // Re-size the signature canvas to its CSS box whenever the
            // form page (re)opens — a <canvas> element's drawing surface
            // doesn't auto-follow its CSS size, so this has to be done
            // imperatively once the element exists in the DOM.
            this._resizeSignatureCanvas();
        });
    }

    _emptyForm() {
        return {
            id: false,
            vehicle_id: false,
            vehicle_name: "",
            template_id: false,
            template_name: "",
            signature_mandatory: false,
            inspection_date: "",
            inspector_id: false,
            inspector_name: "",
            notes: "",
            start_time: "",
            end_time: "",
            odometer: "",
            odometer_unit: "km",
            signature: "",
            lines: [],
        };
    }

    async _load() {
        try {
            const [records, vehicles, templates] = await Promise.all([
                this.orm.searchRead(
                    "simply.fleet.vehicle.inspection", [],
                    ["id", "vehicle_id", "inspection_template_id", "inspection_date", "inspector_id", "total_issues", "state"],
                    { order: "inspection_date desc, id desc", limit: 0 }
                ),
                this.orm.searchRead("simply.fleet.vehicle", [], ["id", "name"], { order: "name asc", limit: 0 }),
                this.orm.searchRead("simply.fleet.inspection.template", [], ["id", "name"], { order: "name asc", limit: 0 }),
            ]);
            this.state.allVehicles = vehicles;
            this.state.allTemplates = templates;

            // Issue chips per row — only fetched for rows that actually
            // have failures, same "don't over-fetch" approach as the Work
            // Order shell's issue_chips.
            const failedIds = records.filter(r => r.total_issues > 0).map(r => r.id);
            let issuesByInspection = {};
            if (failedIds.length) {
                const lines = await this.orm.searchRead(
                    "simply.fleet.vehicle.inspection.line",
                    [["inspection_id", "in", failedIds], ["pass_fail_result", "=", "fail"]],
                    ["inspection_id", "task_id"], { limit: 0 }
                );
                for (const l of lines) {
                    const iid = Array.isArray(l.inspection_id) ? l.inspection_id[0] : l.inspection_id;
                    const tname = Array.isArray(l.task_id) ? l.task_id[1] : "";
                    if (!issuesByInspection[iid]) issuesByInspection[iid] = [];
                    if (tname) issuesByInspection[iid].push(tname);
                }
            }

            this.state.submissions = records.map(r => {
                let statusDisplay = "Draft", badgeClass = "sf-badge-secondary";
                if (r.state === "in_progress") { statusDisplay = "In Progress"; badgeClass = "sf-badge-info"; }
                else if (r.state === "completed") { statusDisplay = "Completed"; badgeClass = "sf-badge-success"; }
                return {
                    ...r,
                    vehicle_name: Array.isArray(r.vehicle_id) ? r.vehicle_id[1] : "-",
                    form_name: Array.isArray(r.inspection_template_id) ? r.inspection_template_id[1] : "-",
                    inspector_name: Array.isArray(r.inspector_id) ? r.inspector_id[1] : "-",
                    inspection_date_display: this._formatDateDisplay(r.inspection_date),
                    status_display: statusDisplay,
                    status_badge_class: badgeClass,
                    issue_names: issuesByInspection[r.id] || [],
                };
            });
        } catch (e) { console.error("[SF Inspection Submissions]", e); }
        this.state.loading = false;
    }

    _formatDateDisplay(iso) {
        if (!iso) return "-";
        const d = new Date(iso + "T00:00:00");
        return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    }

    get filtered() {
        let list = this.state.submissions;
        if (this.state.filterStatus) list = list.filter(r => r.state === this.state.filterStatus);
        if (this.state.filterVehicleId) {
            list = list.filter(r => (Array.isArray(r.vehicle_id) ? r.vehicle_id[0] : r.vehicle_id) === this.state.filterVehicleId);
        }
        const kw = (this.state.keyword || "").toLowerCase().trim();
        if (kw) {
            list = list.filter(r =>
                (r.vehicle_name || "").toLowerCase().includes(kw) ||
                (r.form_name || "").toLowerCase().includes(kw) ||
                (r.inspector_name || "").toLowerCase().includes(kw)
            );
        }
        return this.state.sortAsc ? list.slice().reverse() : list;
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
    onFilterStatus(ev) { this.state.filterStatus = ev.target.value; this.state.page = 1; }
    onSort() { this.state.sortAsc = !this.state.sortAsc; }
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

    /* ── Add: pick vehicle + form, then create (backend auto-populates
       lines from the template, same as load_template_items()). ─────── */
    onOpenAddPicker() {
        this.state.openId = null;
        this.state.addPickerVehicleId = "";
        this.state.addPickerTemplateId = "";
        this.state.showAddPicker = true;
    }
    onCloseAddPicker() { this.state.showAddPicker = false; }
    async onCreateFromPicker() {
        if (!this.state.addPickerVehicleId || !this.state.addPickerTemplateId) {
            this.notification.add("Please select a vehicle and an inspection form", { type: "warning" });
            return;
        }
        try {
            const id = await this.orm.create("simply.fleet.vehicle.inspection", [{
                vehicle_id: this.state.addPickerVehicleId,
                inspection_template_id: this.state.addPickerTemplateId,
            }]);
            this.state.showAddPicker = false;
            await this.onEdit(id);
        } catch (e) {
            this.notification.add(e.data?.message || e.message || "Could not start inspection", { type: "danger" });
        }
    }

    async onEdit(id, ev) {
        if (ev) ev.stopPropagation();
        this.state.openId = null;
        this.state.openDesktopId = null;
        try {
            const [rec] = await this.orm.read("simply.fleet.vehicle.inspection", [id], [
                "id", "vehicle_id", "inspection_template_id", "inspection_date", "inspector_id",
                "notes", "start_time", "end_time", "odometer", "odometer_unit", "signature", "inspection_line_ids",
            ]);
            const [tpl] = rec.inspection_template_id
                ? await this.orm.read("simply.fleet.inspection.template", [rec.inspection_template_id[0]], ["signature_mandatory"])
                : [{ signature_mandatory: false }];
            const lineRecs = rec.inspection_line_ids.length
                ? await this.orm.read("simply.fleet.vehicle.inspection.line", rec.inspection_line_ids, [
                    "id", "task_id", "pass_fail_result", "fail_reason", "info_value", "notes",
                    "task_has_pass_fail", "task_has_info", "task_has_photo", "inspection_image_ids",
                  ])
                : [];

            this.state.form = {
                id: rec.id,
                vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : false,
                vehicle_name: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[1] : "",
                template_id: Array.isArray(rec.inspection_template_id) ? rec.inspection_template_id[0] : false,
                template_name: Array.isArray(rec.inspection_template_id) ? rec.inspection_template_id[1] : "",
                signature_mandatory: tpl.signature_mandatory,
                inspection_date: rec.inspection_date || "",
                inspector_id: Array.isArray(rec.inspector_id) ? rec.inspector_id[0] : false,
                inspector_name: Array.isArray(rec.inspector_id) ? rec.inspector_id[1] : "",
                notes: rec.notes || "",
                start_time: rec.start_time || "",
                end_time: rec.end_time || "",
                odometer: rec.odometer || "",
                odometer_unit: rec.odometer_unit || "km",
                signature: rec.signature ? ("data:image/png;base64," + rec.signature) : "",
                lines: lineRecs.map(l => ({
                    key: "l" + (_attachSeq++),
                    lineId: l.id,
                    task_id: Array.isArray(l.task_id) ? l.task_id[0] : l.task_id,
                    task_name: Array.isArray(l.task_id) ? l.task_id[1] : "",
                    task_has_pass_fail: l.task_has_pass_fail,
                    task_has_info: l.task_has_info,
                    task_has_photo: l.task_has_photo,
                    pass_fail_result: l.pass_fail_result || "",
                    fail_reason: l.fail_reason || "",
                    info_value: l.info_value || "",
                    notes: l.notes || "",
                    photoChanged: false,
                    photoPreview: "",
                })),
            };
            this.state.showFormPage = true;
            setTimeout(() => this._resizeSignatureCanvas(true), 0);
        } catch (e) { console.error("[SF Inspection Submissions] edit", e); }
    }
    onCloseForm() { this.state.showFormPage = false; }

    async onSaveForm() {
        const f = this.state.form;
        if (!f.id) return;
        try {
            const vals = {
                inspection_date: f.inspection_date || false,
                inspector_id: f.inspector_id || false,
                notes: f.notes || false,
                odometer: f.odometer || 0,
                odometer_unit: f.odometer_unit,
            };
            if (f.signature && f.signature.startsWith("data:")) {
                vals.signature = f.signature.split(",")[1];
            }
            await this.orm.write("simply.fleet.vehicle.inspection", [f.id], vals);

            for (const line of f.lines) {
                const lineVals = {
                    pass_fail_result: line.pass_fail_result || false,
                    fail_reason: line.pass_fail_result === "fail" ? (line.fail_reason || false) : false,
                    info_value: line.info_value || false,
                    notes: line.notes || false,
                };
                await this.orm.write("simply.fleet.vehicle.inspection.line", [line.lineId], lineVals);
                if (line.photoChanged && line.photoPreview) {
                    const attachmentId = await this.orm.create("ir.attachment", [{
                        name: `${line.task_name}.jpg`,
                        datas: line.photoPreview.split(",")[1],
                        res_model: "simply.fleet.vehicle.inspection.line",
                        res_id: line.lineId,
                    }]);
                    await this.orm.write("simply.fleet.vehicle.inspection.line", [line.lineId], {
                        inspection_image_ids: [[4, attachmentId]],
                    });
                }
            }

            this.notification.add("Inspection saved successfully", { type: "success" });
            this.state.showFormPage = false;
            await this._load();
        } catch (e) {
            this.notification.add(e.data?.message || e.message || "Save failed", { type: "danger" });
        }
    }

    onSetPassFail(line, value) {
        line.pass_fail_result = line.pass_fail_result === value ? "" : value;
        if (line.pass_fail_result !== "fail") line.fail_reason = "";
    }
    onClickLinePhoto(line) {
        const input = document.querySelector(`.sf-insub-photo-input-${line.key}`);
        if (input) input.click();
    }
    onLinePhotoChange(line, ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            line.photoPreview = reader.result;
            line.photoChanged = true;
        };
        reader.readAsDataURL(file);
        ev.target.value = "";
    }

    /* ── Vehicle picker ────────────────────────────────────────── */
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
    onSelectVehicleForForm(v) {
        this.state.form.vehicle_id = v.id;
        this.state.form.vehicle_name = v.name;
        this.state.showVehiclePicker = false;
    }

    /* ── Inspector picker ─────────────────────────────────────────── */
    get filteredInspectorPickerOptions() {
        const kw = (this.state.inspectorPickerSearch || "").toLowerCase().trim();
        if (!kw) return this.state.allUsers;
        return this.state.allUsers.filter(u => (u.name || "").toLowerCase().includes(kw));
    }
    async onOpenInspectorPicker(ev) {
        if (ev) ev.stopPropagation();
        this.state.inspectorPickerSearch = "";
        if (!this.state.allUsers.length) {
            this.state.allUsers = await this.orm.searchRead("res.users", [], ["id", "name"], { order: "name asc", limit: 200 });
        }
        this.state.showInspectorPicker = true;
    }
    onCloseInspectorPicker() { this.state.showInspectorPicker = false; }
    onSelectInspector(u) {
        this.state.form.inspector_id = u.id;
        this.state.form.inspector_name = u.name;
        this.state.showInspectorPicker = false;
    }

    /* ── Signature pad — plain canvas pointer-drawing, no library. ─── */
    _resizeSignatureCanvas(redrawExisting) {
        const canvas = this.signatureCanvasRef.el;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        canvas.width = rect.width;
        canvas.height = rect.height;
        const ctx = canvas.getContext("2d");
        ctx.strokeStyle = "#112b3c";
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        if (redrawExisting && this.state.form.signature) {
            const img = new Image();
            img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            img.src = this.state.form.signature;
        }
    }
    _canvasPoint(ev) {
        const canvas = this.signatureCanvasRef.el;
        const rect = canvas.getBoundingClientRect();
        return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
    }
    onSignPointerDown(ev) {
        ev.preventDefault();
        if (!this.signatureCanvasRef.el) return;
        if (this.signatureCanvasRef.el.width === 0) this._resizeSignatureCanvas();
        this._signing = true;
        this._lastPoint = this._canvasPoint(ev);
    }
    onSignPointerMove(ev) {
        if (!this._signing) return;
        ev.preventDefault();
        const canvas = this.signatureCanvasRef.el;
        const ctx = canvas.getContext("2d");
        const point = this._canvasPoint(ev);
        ctx.beginPath();
        ctx.moveTo(this._lastPoint.x, this._lastPoint.y);
        ctx.lineTo(point.x, point.y);
        ctx.stroke();
        this._lastPoint = point;
    }
    onSignPointerUp() {
        if (!this._signing) return;
        this._signing = false;
        const canvas = this.signatureCanvasRef.el;
        if (canvas) this.state.form.signature = canvas.toDataURL("image/png");
    }
    onClearSignature() {
        const canvas = this.signatureCanvasRef.el;
        if (canvas) {
            const ctx = canvas.getContext("2d");
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
        this.state.form.signature = "";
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
            await this.orm.unlink("simply.fleet.vehicle.inspection", [id]);
            this.state.submissions = this.state.submissions.filter(s => s.id !== id);
            this.state.showDeleteConfirm = false;
            this.state.showFormPage = false;
            this.state.deleteId = null;
        } catch (e) {
            this.notification.add(e.data?.message || e.message || "Delete failed", { type: "danger" });
        }
    }
}

registry.category("actions").add("sf_inspection_submissions", SfInspectionSubmissionsView);
