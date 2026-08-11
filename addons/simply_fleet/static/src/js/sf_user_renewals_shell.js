/** @odoo-module **/

import { Component, useState, useRef, onMounted, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { SfUserRenewalFormView } from "@simply_fleet/js/sf_user_renewal_form";

const SF_CAL_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function sfCalYearOptions(centerYear) {
    const years = [];
    for (let y = centerYear - 5; y <= centerYear + 10; y++) years.push(y);
    return years;
}

const MORE_FILTER_CATEGORIES = ["Document Name", "Days Remaining", "Due Date"];
const DATE_PRESETS = [
    "All Time", "This Month", "Last Week", "Last Month",
    "Last 30 Days", "Last 90 Days", "This Year", "Custom",
];
const NUMERIC_OPS = [
    { value: "gt", label: "Greater Than" },
    { value: "lt", label: "Less Than" },
    { value: "eq", label: "Equal To" },
    { value: "between", label: "Between" },
];
const TEXT_OPS = [
    { value: "is", label: "Is" },
    { value: "isnot", label: "Is Not" },
    { value: "contains", label: "Contains" },
];

/* Content-only page for Reminders > User Renewals. Mirrors the Vehicle
   Renewals / Maintenance Reminders list structure (search, kebab menu,
   pagination, due/overdue status bar), but backed by
   simply.fleet.user.renewal — tracks a document expiry against an employee
   (hr.employee) instead of a vehicle, so there's no odometer axis at all,
   just Expiry / Last Renewed dates. */
class SfUserRenewalsShellView extends Component {
    static components = { SfUserRenewalFormView };

    static template = xml`
<div class="sf-inspection-page" id="sf_user_renewals_shell_root">

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">User Renewals</span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-add-btn" t-on-click="onOpenAdd">Add User Renewal</button>
        </div>
    </div>

    <div class="sf-card sf-log-list-panel">
        <div class="sf-fbar">
            <t t-if="state.selectedIds.length">
                <button class="sf-morefilter-btn" t-on-click="onOpenDeleteSelectedConfirm">Delete Selected</button>
            </t>
            <t t-else="">
            <input class="sf-finput" type="text"
                   placeholder="Filter By Keyword"
                   t-att-value="state.keyword"
                   t-on-input="onFilter"/>
            <div class="sf-dd-wrap">
                <button type="button" class="sf-fselect sf-dd-toggle" t-on-click="onToggleStatusDropdown">
                    <span><t t-esc="selectedStatusLabel"/></span>
                </button>
                <t t-if="state.showStatusDropdown">
                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                        <div class="sf-dd-list">
                            <t t-foreach="statusOptions" t-as="opt" t-key="opt.value">
                                <label class="sf-dd-item sf-dd-check-item">
                                    <input type="checkbox" t-att-checked="state.filterStatuses.includes(opt.value)" t-on-change="() => this.onToggleStatusOption(opt.value)"/>
                                    <span><t t-esc="opt.label"/></span>
                                </label>
                            </t>
                        </div>
                    </div>
                </t>
            </div>
            <button class="sf-morefilter-btn" t-on-click="onOpenMoreFilters">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line></svg>
                More Filters
            </button>
            <button class="sf-morebtn">&#8942;</button>
            </t>
        </div>

        <div class="sf-log-panels-row">
        <div class="sf-log-table-col">
        <t t-if="state.loading">
            <div class="sf-loading">Loading&#8230;</div>
        </t>
        <t t-else="">
            <div class="sf-table-wrapper">
                <table class="sf-tbl">
                    <colgroup>
                        <col style="width:44px"/>
                        <col style="width:180px"/>
                        <col style="width:180px"/>
                        <col style="width:170px"/>
                        <col style="width:130px"/>
                        <col/>
                        <col style="width:50px"/>
                    </colgroup>
                    <thead>
                        <tr class="sf-col-row">
                            <th class="sf-th-chk"><input type="checkbox" t-ref="selectAllChk" t-att-checked="isAllPagedSelected" t-on-change="onToggleSelectAll"/></th>
                            <th class="sf-th-veh">Name</th>
                            <th class="sf-th-task">Document Name</th>
                            <th class="sf-th-station">Status</th>
                            <th class="sf-th-cost">Expiry</th>
                            <th class="sf-th-station sf-th-lastserv">Last Renewed</th>
                            <th class="sf-th-chk"></th>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="paged.length === 0">
                            <tr>
                                <td colspan="7">
                                    <div style="text-align:center;padding:48px 0;font-weight:600;color:#333;">No Records</div>
                                </td>
                            </tr>
                        </t>
                        <t t-foreach="paged" t-as="r" t-key="r.id">
                            <tr class="sf-row">
                                <td class="sf-td-chk">
                                    <input type="checkbox" t-att-checked="isRowSelected(r.id)" t-on-change="(ev) => this.onToggleRowSelect(r.id, ev)"/>
                                </td>
                                <td class="sf-td-veh">
                                    <div class="sf-asset-cell">
                                        <span class="sf-asset-avatar">
                                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                                        </span>
                                        <t t-esc="r.employee_name"/>
                                    </div>
                                </td>
                                <td class="sf-td-task"><t t-esc="r.document_name"/></td>
                                <td class="sf-td-station">
                                    <div class="sf-mr-status">
                                        <div class="sf-mr-bar-track">
                                            <div t-att-class="'sf-mr-bar-fill ' + (r.is_overdue ? 'sf-mr-bar-overdue' : 'sf-mr-bar-ok')" t-attf-style="width: {{r.progress_percent}}%"></div>
                                        </div>
                                        <span t-att-class="r.is_overdue ? 'sf-mr-overdue-text' : 'sf-mr-ok-text'"><t t-esc="r.status_label"/></span>
                                    </div>
                                </td>
                                <td class="sf-td-cost"><t t-esc="r.due_date_display"/></td>
                                <td class="sf-td-station sf-td-lastserv"><t t-esc="r.last_renewed_display"/></td>
                                <td class="sf-td-chk">
                                    <button class="sf-morebtn" t-on-click.stop="(ev) => this.onToggleKebab(r.id, ev)">&#8942;</button>
                                </td>
                            </tr>
                        </t>
                    </tbody>
                </table>
            </div>

            <t t-if="state.kebabOpenId">
                <div class="sf-task-kebab-menu" t-att-style="'top:' + state.kebabPos.top + 'px; left:' + state.kebabPos.left + 'px;'" t-on-click.stop="() => {}">
                    <div class="sf-task-kebab-item" t-on-click="() => this.onOpenMarkRenewed(state.kebabOpenId)">Mark as Renewed</div>
                    <div class="sf-task-kebab-item" t-on-click="(ev) => this.onEditFromKebab(state.kebabOpenId, ev)">Edit</div>
                    <div class="sf-task-kebab-item sf-task-kebab-item-danger" t-on-click="() => this.onOpenDeleteConfirm(state.kebabOpenId)">Delete</div>
                </div>
            </t>

            <t t-if="total > 0">
                <div class="sf-pgbar">
                    <ul class="pagination sf-pagination">
                        <li class="page-item" t-att-class="isFirstPage ? 'disabled' : ''">
                            <a class="page-link" t-on-click="() => this.gotoPage(1)"><i class="fa fa-angle-double-left"></i></a>
                        </li>
                        <li class="page-item" t-att-class="isFirstPage ? 'disabled' : ''">
                            <a class="page-link" t-on-click="() => this.gotoPage(state.page - 1)"><i class="fa fa-angle-left"></i></a>
                        </li>
                        <t t-foreach="pageNums" t-as="n" t-key="n">
                            <li class="page-item" t-att-class="n === state.page ? 'active' : ''">
                                <a class="page-link" t-on-click="() => this.gotoPage(n)"><t t-esc="n"/></a>
                            </li>
                        </t>
                        <li class="page-item" t-att-class="isLastPage ? 'disabled' : ''">
                            <a class="page-link" t-on-click="() => this.gotoPage(state.page + 1)"><i class="fa fa-angle-right"></i></a>
                        </li>
                        <li class="page-item" t-att-class="isLastPage ? 'disabled' : ''">
                            <a class="page-link" t-on-click="() => this.gotoPage(totalPages)"><i class="fa fa-angle-double-right"></i></a>
                        </li>
                    </ul>
                    <div class="sf-pg-info">
                        Showing <t t-esc="fromRecord"/> to <t t-esc="toRecord"/> of <t t-esc="total"/>
                    </div>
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
        </div>
    </div>

    <!-- ═══════════════ DELETE CONFIRM MODAL (single) ═══════════════ -->
    <t t-if="state.showDeleteConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseDeleteConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Are you sure you want to delete this user renewal?
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDelete">Yes</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ DELETE CONFIRM MODAL (bulk) ═══════════════ -->
    <t t-if="state.showDeleteSelectedConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteSelectedConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseDeleteSelectedConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Are you sure you want to delete the selected user renewals?
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteSelectedConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteSelected">Yes</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ MARK AS RENEWED MODAL ═══════════════ -->
    <t t-if="state.showMarkRenewedModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseMarkRenewed">
            <div class="sf-mark-renewed-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Mark Document as Renewed</span>
                    <button class="sf-mf-close" t-on-click="onCloseMarkRenewed">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-mark-renewed-subtitle">Update the document status to indicate it has been renewed.</div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">New Expiry Date</label>
                        <div class="sf-cal-wrap">
                            <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onToggleMarkRenewedCalendar">
                                <span t-att-class="state.markRenewedDate ? '' : 'sf-cal-placeholder'"><t t-esc="markRenewedDateDisplay || 'Date'"/></span>
                                <span class="sf-cal-icon-group">
                                    <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                    <t t-if="state.markRenewedDate">
                                        <svg class="sf-cal-check-icon" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="10" fill="#0d6efd"/><path d="M8 12.5l2.5 2.5L16 9.5" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>
                                    </t>
                                </span>
                            </button>
                            <t t-if="state.showMarkRenewedCalendar">
                                <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                    <div class="sf-cal-header">
                                        <span class="sf-cal-title"><t t-esc="filterCalendarLabel"/></span>
                                        <button type="button" class="sf-cal-nav" t-on-click="onFilterCalendarNextMonth">&#8250;</button>
                                    </div>
                                    <div class="sf-cal-dropdown-row">
                                        <select class="sf-cal-select" t-on-change="onFilterCalendarMonthSelect">
                                            <t t-foreach="filterCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                                <option t-att-value="mo.value" t-att-selected="mo.value === state.filterCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                            </t>
                                        </select>
                                        <select class="sf-cal-select" t-on-change="onFilterCalendarYearSelect">
                                            <t t-foreach="filterCalendarYearOptions" t-as="yr" t-key="yr">
                                                <option t-att-value="yr" t-att-selected="yr === state.filterCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                            </t>
                                        </select>
                                    </div>
                                    <div class="sf-cal-weekdays">
                                        <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                    </div>
                                    <div class="sf-cal-grid">
                                        <t t-foreach="filterCalendarDays" t-as="c" t-key="c_index">
                                            <button type="button"
                                                    t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.markRenewedDate ? ' sf-cal-day-selected' : '')"
                                                    t-att-disabled="c.muted"
                                                    t-on-click="() => this.onSelectMarkRenewedDate(c.iso)">
                                                <t t-esc="c.day"/>
                                            </button>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                        <t t-if="state.attemptedMarkRenewed and !state.markRenewedDate">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Upload New Document</label>
                        <div class="sf-mark-renewed-file-row">
                            <button type="button" class="sf-choose-file-btn" t-on-click="onClickMarkRenewedFile">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#374151" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                <span>Choose File</span>
                            </button>
                            <t t-if="state.markRenewedFile">
                                <span class="sf-choose-file-name">
                                    <t t-esc="state.markRenewedFile.name"/>
                                    <button type="button" class="sf-choose-file-remove" t-on-click="onRemoveMarkRenewedFile">&#10005;</button>
                                </span>
                            </t>
                        </div>
                        <input type="file" class="sf-choose-file-input" t-ref="markRenewedFileInput" t-on-change="onMarkRenewedFileChange" style="display:none;"/>
                    </div>
                    <t t-if="state.markRenewedFile and state.markRenewedFile.isImage">
                        <div class="sf-mark-renewed-preview">
                            <div class="sf-mark-renewed-preview-title">Preview</div>
                            <img class="sf-mark-renewed-preview-img" t-att-src="state.markRenewedFile.data"/>
                        </div>
                    </t>
                </div>
                <div class="sf-task-modal-footer sf-mark-renewed-footer">
                    <button class="sf-cancel-btn" t-on-click="onCloseMarkRenewed">Cancel</button>
                    <button class="sf-save-btn" t-on-click="onConfirmMarkRenewed">Confirm Renewal</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ MORE FILTERS MODAL ═══════════════ -->
    <t t-if="state.showMoreFilters">
        <div class="sf-mf-overlay" t-on-click="onCloseMoreFilters">
            <div class="sf-mf-dialog" t-on-click.stop="() => {}">
                <div class="sf-mf-header">
                    <span>More Filters</span>
                    <button class="sf-mf-close" t-on-click="onCloseMoreFilters">&#10005;</button>
                </div>
                <div class="sf-mf-body">
                    <div class="sf-mf-nav">
                        <t t-foreach="moreFilterCategories" t-as="cat" t-key="cat">
                            <div class="sf-mf-nav-item"
                                 t-att-class="cat === state.moreFilterCategory ? 'sf-mf-nav-item-active' : ''"
                                 t-on-click="() => this.onSelectMoreFilterCategory(cat)">
                                <span><t t-esc="cat"/></span>
                                <t t-if="this.isMfCategoryActive(cat)">
                                    <svg class="sf-mf-active-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon></svg>
                                </t>
                            </div>
                        </t>
                    </div>
                    <div class="sf-mf-panel">
                        <div class="sf-mf-panel-hdr">
                            <span class="sf-mf-panel-title"><t t-esc="state.moreFilterCategory"/></span>
                            <button class="sf-mf-clear-link" t-on-click="onClearMoreFilterCategory">Clear</button>
                        </div>

                        <t t-if="state.moreFilterCategory === 'Document Name'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-doc" t-att-checked="state.mfDraft.docOp === op.value" t-on-change="() => this.onMfField('docOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mfDraft.docOp)" t-att-value="state.mfDraft.docValue" t-on-input="(ev) => this.onMfField('docValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Days Remaining'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-days" t-att-checked="state.mfDraft.daysOp === op.value" t-on-change="() => this.onMfField('daysOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mfDraft.daysOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mfDraft.daysValue" t-on-input="(ev) => this.onMfField('daysValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mfDraft.daysValue2" t-on-input="(ev) => this.onMfField('daysValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(numericOps, state.mfDraft.daysOp)" t-att-value="state.mfDraft.daysValue" t-on-input="(ev) => this.onMfField('daysValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Due Date'">
                            <select class="sf-mf-select" t-on-change="(ev) => this.onMfDatePreset(ev, 'due')">
                                <t t-foreach="dateBucketPresets" t-as="p" t-key="p">
                                    <option t-att-value="p" t-att-selected="p === state.mfDraft.dueAllTime"><t t-esc="p"/></option>
                                </t>
                            </select>
                            <div class="sf-mf-cal-row">
                                <div class="sf-cal-wrap">
                                    <button type="button" class="sf-mf-input sf-cal-toggle" t-on-click="(ev) => this.onToggleFilterCalendar('dueFrom', ev)">
                                        <span t-att-class="state.mfDraft.dueFrom ? '' : 'sf-cal-placeholder'"><t t-esc="filterDateDisplay('dueFrom') || 'dd-mm-yyyy'"/></span>
                                        <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                    </button>
                                    <t t-if="state.openCalendarField === 'dueFrom'">
                                        <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                            <div class="sf-cal-header">
                                                <span class="sf-cal-title"><t t-esc="filterCalendarLabel"/></span>
                                                <button type="button" class="sf-cal-nav" t-on-click="onFilterCalendarNextMonth">&#8250;</button>
                                            </div>
                                            <div class="sf-cal-dropdown-row">
                                                <select class="sf-cal-select" t-on-change="onFilterCalendarMonthSelect">
                                                    <t t-foreach="filterCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                                        <option t-att-value="mo.value" t-att-selected="mo.value === state.filterCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                                    </t>
                                                </select>
                                                <select class="sf-cal-select" t-on-change="onFilterCalendarYearSelect">
                                                    <t t-foreach="filterCalendarYearOptions" t-as="yr" t-key="yr">
                                                        <option t-att-value="yr" t-att-selected="yr === state.filterCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                                    </t>
                                                </select>
                                            </div>
                                            <div class="sf-cal-weekdays">
                                                <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                            </div>
                                            <div class="sf-cal-grid">
                                                <t t-foreach="filterCalendarDays" t-as="c" t-key="c_index">
                                                    <button type="button"
                                                            t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.mfDraft.dueFrom ? ' sf-cal-day-selected' : '')"
                                                            t-att-disabled="c.muted"
                                                            t-on-click="() => this.onSelectFilterDate('dueFrom', c.iso)">
                                                        <t t-esc="c.day"/>
                                                    </button>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                                <div class="sf-cal-wrap">
                                    <button type="button" class="sf-mf-input sf-cal-toggle" t-on-click="(ev) => this.onToggleFilterCalendar('dueTo', ev)">
                                        <span t-att-class="state.mfDraft.dueTo ? '' : 'sf-cal-placeholder'"><t t-esc="filterDateDisplay('dueTo') || 'dd-mm-yyyy'"/></span>
                                        <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                    </button>
                                    <t t-if="state.openCalendarField === 'dueTo'">
                                        <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                            <div class="sf-cal-header">
                                                <span class="sf-cal-title"><t t-esc="filterCalendarLabel"/></span>
                                                <button type="button" class="sf-cal-nav" t-on-click="onFilterCalendarNextMonth">&#8250;</button>
                                            </div>
                                            <div class="sf-cal-dropdown-row">
                                                <select class="sf-cal-select" t-on-change="onFilterCalendarMonthSelect">
                                                    <t t-foreach="filterCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                                        <option t-att-value="mo.value" t-att-selected="mo.value === state.filterCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                                    </t>
                                                </select>
                                                <select class="sf-cal-select" t-on-change="onFilterCalendarYearSelect">
                                                    <t t-foreach="filterCalendarYearOptions" t-as="yr" t-key="yr">
                                                        <option t-att-value="yr" t-att-selected="yr === state.filterCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                                    </t>
                                                </select>
                                            </div>
                                            <div class="sf-cal-weekdays">
                                                <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                            </div>
                                            <div class="sf-cal-grid">
                                                <t t-foreach="filterCalendarDays" t-as="c" t-key="c_index">
                                                    <button type="button"
                                                            t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.mfDraft.dueTo ? ' sf-cal-day-selected' : '')"
                                                            t-att-disabled="c.muted"
                                                            t-on-click="() => this.onSelectFilterDate('dueTo', c.iso)">
                                                        <t t-esc="c.day"/>
                                                    </button>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                            </div>
                        </t>
                    </div>
                </div>
                <div class="sf-mf-footer">
                    <button class="sf-mf-apply-btn" t-on-click="onApplyMoreFilters">Apply</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ ADD/EDIT USER RENEWAL MODAL ═══════════════ -->
    <t t-if="state.showFormModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseFormModal">
            <SfUserRenewalFormView resId="state.formResId" onClose="(refresh) => this.onCloseFormModal(refresh)" onMarkRenewed="(id) => this.onFormRequestMarkRenewed(id)"/>
        </div>
    </t>

</div>`;

    setup() {
        this.orm = useService("orm");
        this.notification = useService("notification");
        this.selectAllRef = useRef("selectAllChk");
        this.markRenewedFileInputRef = useRef("markRenewedFileInput");
        useExternalListener(window, "click", (ev) => {
            this.state.kebabOpenId = false;
            if (!ev.target.closest(".sf-dd-wrap")) {
                this.state.showStatusDropdown = false;
            }
            if (!ev.target.closest(".sf-cal-wrap")) {
                this.state.openCalendarField = null;
                this.state.showMarkRenewedCalendar = false;
            }
        });

        this.state = useState({
            loading: true,
            renewals: [],
            keyword: "",
            filterStatuses: [],
            showStatusDropdown: false,
            showMoreFilters: false,
            moreFilterCategory: "Document Name",
            openCalendarField: null,
            filterCalendarMonth: new Date(),
            mf: this._emptyMfState(),
            mfDraft: this._emptyMfState(),
            page: 1,
            pageSize: 10,
            selectedIds: [],
            showDeleteSelectedConfirm: false,

            kebabOpenId: false,
            kebabPos: { top: 0, left: 0 },

            showDeleteConfirm: false,
            deleteId: false,

            showFormModal: false,
            formResId: false,

            showMarkRenewedModal: false,
            markRenewedId: false,
            markRenewedDate: "",
            showMarkRenewedCalendar: false,
            attemptedMarkRenewed: false,
            markRenewedFile: null,
        });

        onMounted(async () => { await this._load(); });
    }

    async _load() {
        this.state.loading = true;
        try {
            const renewals = await this.orm.searchRead(
                "simply.fleet.user.renewal", [],
                ["id", "employee_id", "document_name_id", "due_date", "last_renewed_date",
                 "recurring_interval_days", "is_overdue", "status_days"],
                { order: "due_date", limit: 0 }
            );

            const todayMs = new Date().setHours(0, 0, 0, 0);
            this.state.renewals = renewals.map(r => {
                const isOverdue = r.is_overdue;
                let statusLabel = "-";
                if (isOverdue) {
                    statusLabel = "Overdue by " + r.status_days + " days";
                } else if (r.due_date) {
                    statusLabel = "Due in " + r.status_days + " days";
                }

                // Progress bar reflects proximity to the due date within a fixed
                // 30-day urgency window (documents don't carry a real "last renewed
                // -> due" interval once the recurring-interval toggle was removed,
                // so elapsed-time-since-renewal isn't a meaningful denominator here).
                let progressPercent = 5;
                if (r.due_date) {
                    const windowDays = 30;
                    progressPercent = ((windowDays - r.status_days) / windowDays) * 100;
                    progressPercent = Math.min(100, Math.max(5, progressPercent));
                    if (isOverdue) progressPercent = 100;
                }

                return {
                    id: r.id,
                    employee_id_val: Array.isArray(r.employee_id) ? r.employee_id[0] : r.employee_id,
                    employee_name: Array.isArray(r.employee_id) ? r.employee_id[1] : "-",
                    document_name: Array.isArray(r.document_name_id) ? r.document_name_id[1] : "-",
                    due_date: r.due_date || "",
                    due_date_display: r.due_date ? this._formatDate(r.due_date) : "-",
                    last_renewed_date: r.last_renewed_date || "",
                    last_renewed_display: r.last_renewed_date ? this._formatDate(r.last_renewed_date) : "-",
                    is_overdue: isOverdue,
                    status_days: r.status_days,
                    status_label: statusLabel,
                    status_bucket: !r.due_date ? "scheduled" : (isOverdue ? "overdue" : (r.status_days <= 30 ? "due_soon" : "scheduled")),
                    days_remaining: r.due_date ? (isOverdue ? -r.status_days : r.status_days) : 0,
                    progress_percent: progressPercent,
                };
            });
        } catch (e) { console.error("[SF User Renewals]", e); }
        this.state.loading = false;
    }

    _formatDate(dateStr) {
        const d = new Date(dateStr + "T00:00:00");
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }

    isSel(a, b) { return String(a) === String(b); }

    get statusOptions() {
        return [
            { value: "scheduled", label: "Scheduled" },
            { value: "due_soon", label: "Due Soon" },
            { value: "overdue", label: "Overdue" },
        ];
    }
    get selectedStatusLabel() {
        if (!this.state.filterStatuses.length) return "Status";
        return this.statusOptions
            .filter(o => this.state.filterStatuses.includes(o.value))
            .map(o => o.label)
            .join(", ");
    }
    onToggleStatusDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showStatusDropdown = !this.state.showStatusDropdown;
    }
    onToggleStatusOption(value) {
        const idx = this.state.filterStatuses.indexOf(value);
        if (idx === -1) this.state.filterStatuses.push(value);
        else this.state.filterStatuses.splice(idx, 1);
        this.state.page = 1;
    }

    get moreFilterCategories() { return MORE_FILTER_CATEGORIES; }
    get dateBucketPresets()    { return DATE_PRESETS; }
    get numericOps() { return NUMERIC_OPS; }
    get textOps()    { return TEXT_OPS; }
    mfOpLabel(ops, value) {
        const found = ops.find(o => o.value === value);
        return found ? found.label : "";
    }
    _emptyMfState() {
        return {
            docOp: "is", docValue: "",
            daysOp: "gt", daysValue: "", daysValue2: "",
            dueAllTime: "", dueFrom: "", dueTo: "",
        };
    }
    onOpenMoreFilters() {
        this.state.mfDraft = { ...this.state.mf };
        this.state.showMoreFilters = true;
    }
    onCloseMoreFilters() { this.state.showMoreFilters = false; }
    onApplyMoreFilters() {
        this.state.mf = { ...this.state.mfDraft };
        this.state.page = 1;
        this.state.showMoreFilters = false;
    }
    onSelectMoreFilterCategory(cat) { this.state.moreFilterCategory = cat; }
    onClearMoreFilterCategory() {
        const mf = this.state.mfDraft;
        const cat = this.state.moreFilterCategory;
        if (cat === "Document Name") { mf.docOp = "is"; mf.docValue = ""; }
        else if (cat === "Days Remaining") { mf.daysOp = "gt"; mf.daysValue = ""; mf.daysValue2 = ""; }
        else if (cat === "Due Date") { mf.dueAllTime = ""; mf.dueFrom = ""; mf.dueTo = ""; }
    }
    isMfCategoryActive(cat) {
        const mf = this.state.mfDraft;
        if (cat === "Document Name") return mf.docValue !== "";
        if (cat === "Days Remaining") return mf.daysValue !== "" || mf.daysValue2 !== "";
        if (cat === "Due Date") return !!(mf.dueFrom || mf.dueTo);
        return false;
    }
    onMfDatePreset(ev, prefix) {
        const preset = ev.target.value;
        this.state.mfDraft[prefix + "AllTime"] = preset;
        const today = new Date();
        const toIso = (d) => d.toISOString().slice(0, 10);
        let from = "", to = "";
        if (preset === "This Month") {
            from = toIso(new Date(today.getFullYear(), today.getMonth(), 1));
            to = toIso(today);
        } else if (preset === "Last Week") {
            const s = new Date(today); s.setDate(today.getDate() - 7);
            from = toIso(s); to = toIso(today);
        } else if (preset === "Last Month") {
            from = toIso(new Date(today.getFullYear(), today.getMonth() - 1, 1));
            to = toIso(new Date(today.getFullYear(), today.getMonth(), 0));
        } else if (preset === "Last 30 Days") {
            const s = new Date(today); s.setDate(today.getDate() - 30);
            from = toIso(s); to = toIso(today);
        } else if (preset === "Last 90 Days") {
            const s = new Date(today); s.setDate(today.getDate() - 90);
            from = toIso(s); to = toIso(today);
        } else if (preset === "This Year") {
            from = toIso(new Date(today.getFullYear(), 0, 1));
            to = toIso(today);
        }
        if (preset !== "Custom") {
            this.state.mfDraft[prefix + "From"] = from;
            this.state.mfDraft[prefix + "To"] = to;
        }
    }
    onMfDateFrom(ev, prefix) { this.state.mfDraft[prefix + "From"] = ev.target.value; this.state.mfDraft[prefix + "AllTime"] = ""; }
    onMfDateTo(ev, prefix)   { this.state.mfDraft[prefix + "To"] = ev.target.value; this.state.mfDraft[prefix + "AllTime"] = ""; }
    onMfField(key, val) { this.state.mfDraft[key] = val; }

    /* Custom calendar dropdown reused for every "More Filters" date field —
       native <input type="date"> had a click-to-select reliability issue
       (see Vehicle Renewals). fieldKey is the mfDraft property being edited
       (e.g. "dueFrom", "dueTo"). */
    filterDateDisplay(fieldKey) {
        const v = this.state.mfDraft[fieldKey];
        if (!v) return "";
        const d = new Date(v + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${dd}-${mm}-${d.getFullYear()}`;
    }
    get filterCalendarLabel() {
        return this.state.filterCalendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    get filterCalendarMonthOptions() {
        return SF_CAL_MONTH_NAMES.map((name, i) => ({ value: i, label: name }));
    }
    get filterCalendarYearOptions() {
        return sfCalYearOptions(this.state.filterCalendarMonth.getFullYear());
    }
    onFilterCalendarMonthSelect(ev) {
        const m = this.state.filterCalendarMonth;
        this.state.filterCalendarMonth = new Date(m.getFullYear(), parseInt(ev.target.value), 1);
    }
    onFilterCalendarYearSelect(ev) {
        const m = this.state.filterCalendarMonth;
        this.state.filterCalendarMonth = new Date(parseInt(ev.target.value), m.getMonth(), 1);
    }
    get filterCalendarDays() {
        const view = this.state.filterCalendarMonth;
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
    onToggleFilterCalendar(fieldKey, ev) {
        if (ev) ev.stopPropagation();
        if (this.state.openCalendarField === fieldKey) {
            this.state.openCalendarField = null;
            return;
        }
        const current = this.state.mfDraft[fieldKey];
        const base = current ? new Date(current + "T00:00:00") : new Date();
        this.state.filterCalendarMonth = new Date(base.getFullYear(), base.getMonth(), 1);
        this.state.openCalendarField = fieldKey;
    }
    onFilterCalendarPrevMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.filterCalendarMonth;
        this.state.filterCalendarMonth = new Date(m.getFullYear(), m.getMonth() - 1, 1);
    }
    onFilterCalendarNextMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.filterCalendarMonth;
        this.state.filterCalendarMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    onSelectFilterDate(fieldKey, iso) {
        if (!iso) return;
        this.state.mfDraft[fieldKey] = iso;
        const prefix = fieldKey.replace(/From$|To$/, "");
        this.state.mfDraft[prefix + "AllTime"] = "";
        this.state.openCalendarField = null;
    }

    _matchNumeric(val, op, v1, v2) {
        const a = parseFloat(v1), b = parseFloat(v2);
        if (op === "gt") return !isNaN(a) ? val > a : true;
        if (op === "lt") return !isNaN(a) ? val < a : true;
        if (op === "eq") return !isNaN(a) ? val === a : true;
        if (op === "between") return (!isNaN(a) ? val >= a : true) && (!isNaN(b) ? val <= b : true);
        return true;
    }
    _matchText(val, op, needle) {
        if (!needle) return true;
        val = (val || "").toLowerCase();
        needle = needle.toLowerCase();
        if (op === "is") return val === needle;
        if (op === "isnot") return val !== needle;
        return val.includes(needle);
    }

    get filtered() {
        const kw = (this.state.keyword || "").toLowerCase().trim();
        const mf = this.state.mf;
        let list = this.state.renewals;
        if (this.state.filterStatuses.length) list = list.filter(r => this.state.filterStatuses.includes(r.status_bucket));
        if (mf.docValue) list = list.filter(r => this._matchText(r.document_name, mf.docOp, mf.docValue));
        if (mf.daysValue !== "" || mf.daysValue2 !== "") list = list.filter(r => this._matchNumeric(r.days_remaining, mf.daysOp, mf.daysValue, mf.daysValue2));
        if (mf.dueFrom) list = list.filter(r => r.due_date && r.due_date >= mf.dueFrom);
        if (mf.dueTo) list = list.filter(r => r.due_date && r.due_date <= mf.dueTo);
        if (kw) list = list.filter(r =>
            (r.employee_name || "").toLowerCase().includes(kw) ||
            (r.document_name || "").toLowerCase().includes(kw)
        );
        return list;
    }
    get total()      { return this.filtered.length; }
    get totalPages() { return Math.max(1, Math.ceil(this.total / this.state.pageSize)); }
    get isFirstPage(){ return this.state.page <= 1; }
    get isLastPage() { return this.state.page >= this.totalPages; }
    get fromRecord() { return this.total ? (this.state.page - 1) * this.state.pageSize + 1 : 0; }
    get toRecord()   { return Math.min(this.state.page * this.state.pageSize, this.total); }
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

    onFilter(ev)   { this.state.keyword = ev.target.value; this.state.page = 1; }
    gotoPage(p)    { this.state.page = Math.max(1, Math.min(p, this.totalPages)); }
    onPageSize(ev) { this.state.pageSize = parseInt(ev.target.value) || 10; this.state.page = 1; }

    get isAllPagedSelected() {
        return this.paged.length > 0 && this.paged.every(r => this.state.selectedIds.includes(r.id));
    }
    isRowSelected(id) { return this.state.selectedIds.includes(id); }
    onToggleSelectAll(ev) {
        const checked = ev.target.checked;
        const pagedIds = this.paged.map(r => r.id);
        if (checked) {
            const ids = new Set(this.state.selectedIds);
            pagedIds.forEach(id => ids.add(id));
            this.state.selectedIds = Array.from(ids);
        } else {
            const pagedSet = new Set(pagedIds);
            this.state.selectedIds = this.state.selectedIds.filter(id => !pagedSet.has(id));
        }
    }
    onToggleRowSelect(id, ev) {
        if (ev.target.checked) {
            this.state.selectedIds = [...this.state.selectedIds, id];
        } else {
            this.state.selectedIds = this.state.selectedIds.filter(x => x !== id);
        }
    }
    onOpenDeleteSelectedConfirm()  { this.state.showDeleteSelectedConfirm = true; }
    onCloseDeleteSelectedConfirm() { this.state.showDeleteSelectedConfirm = false; }
    async onConfirmDeleteSelected() {
        if (!this.state.selectedIds.length) { this.state.showDeleteSelectedConfirm = false; return; }
        await this.orm.unlink("simply.fleet.user.renewal", this.state.selectedIds);
        this.state.selectedIds = [];
        this.state.showDeleteSelectedConfirm = false;
        await this._load();
    }

    onToggleKebab(id, ev) {
        if (this.state.kebabOpenId === id) {
            this.state.kebabOpenId = false;
            return;
        }
        const rect = ev.currentTarget.getBoundingClientRect();
        const menuWidth = 130;
        this.state.kebabPos = {
            top: rect.bottom + 4,
            left: Math.max(4, rect.right - menuWidth),
        };
        this.state.kebabOpenId = id;
    }
    onEditFromKebab(id, ev) {
        if (ev) ev.stopPropagation();
        this.state.kebabOpenId = false;
        this.state.formResId = id;
        this.state.showFormModal = true;
    }

    onOpenAdd() {
        this.state.formResId = false;
        this.state.showFormModal = true;
    }
    async onCloseFormModal(refresh) {
        this.state.showFormModal = false;
        if (refresh) await this._load();
    }
    onFormRequestMarkRenewed(id) {
        this.state.showFormModal = false;
        this.onOpenMarkRenewed(id);
    }

    onOpenMarkRenewed(id) {
        this.state.kebabOpenId = false;
        this.state.markRenewedId = id;
        this.state.markRenewedDate = "";
        this.state.showMarkRenewedCalendar = false;
        this.state.attemptedMarkRenewed = false;
        this.state.markRenewedFile = null;
        this.state.filterCalendarMonth = new Date();
        this.state.showMarkRenewedModal = true;
    }
    onCloseMarkRenewed() {
        this.state.showMarkRenewedModal = false;
        this.state.showMarkRenewedCalendar = false;
    }
    onClickMarkRenewedFile() {
        if (this.markRenewedFileInputRef.el) this.markRenewedFileInputRef.el.click();
    }
    onMarkRenewedFileChange(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            this.state.markRenewedFile = { name: file.name, data: reader.result, isImage: file.type.startsWith("image/") };
        };
        reader.readAsDataURL(file);
        ev.target.value = "";
    }
    onRemoveMarkRenewedFile() {
        this.state.markRenewedFile = null;
    }
    get markRenewedDateDisplay() {
        const v = this.state.markRenewedDate;
        if (!v) return "";
        const d = new Date(v + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${mm}/${dd}/${d.getFullYear()}`;
    }
    onToggleMarkRenewedCalendar(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showMarkRenewedCalendar) {
            this.state.showMarkRenewedCalendar = false;
            return;
        }
        const current = this.state.markRenewedDate;
        const base = current ? new Date(current + "T00:00:00") : new Date();
        this.state.filterCalendarMonth = new Date(base.getFullYear(), base.getMonth(), 1);
        this.state.showMarkRenewedCalendar = true;
    }
    onSelectMarkRenewedDate(iso) {
        if (!iso) return;
        this.state.markRenewedDate = iso;
        this.state.showMarkRenewedCalendar = false;
    }
    async onConfirmMarkRenewed() {
        this.state.attemptedMarkRenewed = true;
        if (!this.state.markRenewedDate) return;
        const today = new Date();
        const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
        await this.orm.write("simply.fleet.user.renewal", [this.state.markRenewedId], {
            due_date: this.state.markRenewedDate,
            last_renewed_date: todayIso,
        });
        if (this.state.markRenewedFile) {
            await this.orm.create("ir.attachment", [{
                name: this.state.markRenewedFile.name,
                datas: this.state.markRenewedFile.data.split(",")[1],
                res_model: "simply.fleet.user.renewal",
                res_id: this.state.markRenewedId,
            }]);
        }
        this.state.showMarkRenewedModal = false;
        const closeNotif = this.notification.add("User Renewal marked as renewed", { type: "success" });
        setTimeout(closeNotif, 3000);
        await this._load();
    }

    onOpenDeleteConfirm(id) {
        this.state.kebabOpenId = false;
        this.state.deleteId = id;
        this.state.showDeleteConfirm = true;
    }
    onCloseDeleteConfirm() { this.state.showDeleteConfirm = false; }
    async onConfirmDelete() {
        if (!this.state.deleteId) return;
        await this.orm.unlink("simply.fleet.user.renewal", [this.state.deleteId]);
        this.state.showDeleteConfirm = false;
        this.state.deleteId = false;
        await this._load();
    }
}

registry.category("actions").add("sf_user_renewals_shell", SfUserRenewalsShellView);
