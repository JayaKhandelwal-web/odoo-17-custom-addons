/** @odoo-module **/

import { Component, useState, useRef, onMounted, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Content-only page for Inventory > Usage (list). Read-only log of every
   simply.fleet.part.qty.txn record (both "Purchased" entries auto-created
   when a batch is added, and manual adjustments made via the Parts module's
   Update Quantity modal). Mirrors sf_parts_shell.js's conventions. */

const EXCLUDED_CATEG_NAMES = new Set(["All", "Expenses", "Saleable"]);
const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};
const REASON_LABELS = {
    purchased: "Purchased",
    consumed: "Consumed",
    damaged: "Damaged",
    stolen: "Stolen",
    returned: "Returned",
    sold: "Sold",
    correction: "Stock Reconciliation",
};
const REASON_OPTIONS = Object.entries(REASON_LABELS).map(([value, label]) => ({ value, label }));
const CONSUMPTION_REASONS = new Set(["consumed", "damaged", "stolen", "sold"]);
const DATE_PRESETS = [
    "All Time", "Today", "Yesterday", "Last 7 Days", "Last 30 Days",
    "Last 90 Days", "This Month", "This Year", "Custom",
];
const MORE_FILTER_CATEGORIES = ["Part Name", "Part #", "Batch ID", "Location", "Quantity Change", "Vendor", "Balance Quantity", "Reason"];
const QUANTITY_OPS = [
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
const COLUMN_DEFS = [
    { key: "part_code", label: "Part #" },
    { key: "date", label: "Date", locked: true },
    { key: "vehicle", label: "Vehicle" },
    { key: "location", label: "Location" },
    { key: "qty_change", label: "Quantity Change" },
    { key: "reason", label: "Reason" },
    { key: "cost_per_unit", label: "Cost/unit" },
    { key: "balance_qty", label: "Balance Quantity" },
    { key: "batch_id", label: "Batch ID" },
    { key: "vendor", label: "Vendor" },
    { key: "service_task", label: "Service Task" },
    { key: "part_category", label: "Part Category" },
];
const DEFAULT_VISIBLE_COLUMNS = ["part_code", "date", "vehicle", "location", "qty_change", "reason"];

class SfUsageShellView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_usage_shell_root">

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Usage</span>
        </div>
    </div>

    <div class="sf-card sf-log-list-panel">
        <div class="sf-fbar">
            <input class="sf-finput" type="text"
                   placeholder="Filter By Keyword"
                   t-att-value="state.keyword"
                   t-on-input="onFilter"/>
            <div class="sf-dd-wrap">
                <button type="button" class="sf-fselect sf-dd-toggle" t-on-click="onToggleCategoryFilterDropdown">
                    <span><t t-esc="selectedCategoryFilterLabel"/></span>
                </button>
                <t t-if="state.showCategoryFilterDropdown">
                    <div class="sf-dd-panel sf-dd-panel-narrow" t-on-click.stop="() => {}">
                        <div class="sf-dd-list">
                            <div class="sf-dd-item" t-att-class="!state.filterCategory ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectCategoryFilter('')">All Categories</div>
                            <t t-foreach="state.categories" t-as="cat" t-key="cat.id">
                                <div class="sf-dd-item" t-att-class="this.isCategoryFilterSelected(cat.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectCategoryFilter(cat.id)"><t t-esc="cat.name"/></div>
                            </t>
                        </div>
                    </div>
                </t>
            </div>
            <div class="sf-dd-wrap">
                <button type="button" class="sf-fselect sf-dd-toggle" t-on-click="onToggleVehicleFilterDropdown">
                    <span><t t-esc="selectedVehicleFilterLabel"/></span>
                </button>
                <t t-if="state.showVehicleFilterDropdown">
                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                        <div class="sf-dd-list">
                            <div class="sf-dd-item" t-att-class="!state.filterVehicle ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleFilter('')">Search vehicles</div>
                            <t t-foreach="state.vehicles" t-as="v" t-key="v.id">
                                <div class="sf-dd-item sf-dd-veh-item" t-att-class="this.isVehicleFilterSelected(v.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleFilter(v.id)">
                                    <div class="sf-dd-veh-info">
                                        <div class="sf-dd-veh-name"><t t-esc="v.name"/></div>
                                    </div>
                                    <span t-att-class="'sf-dd-status ' + this.vehicleStatusMeta(v).cls"><t t-esc="this.vehicleStatusMeta(v).label"/></span>
                                </div>
                            </t>
                        </div>
                    </div>
                </t>
            </div>
            <div class="sf-dd-wrap">
                <button type="button" class="sf-fselect sf-dd-toggle" t-on-click="onToggleDatePresetDropdown">
                    <span><t t-esc="state.datePreset"/></span>
                </button>
                <t t-if="state.showDatePresetDropdown">
                    <div class="sf-date-preset-panel" t-on-click.stop="() => {}">
                        <div class="sf-date-preset-body">
                            <div class="sf-date-preset-list">
                                <t t-foreach="dateBucketPresets" t-as="p" t-key="p">
                                    <div class="sf-dd-item" t-att-class="p === state.datePresetDraft ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectDatePresetDraft(p)"><t t-esc="p"/></div>
                                </t>
                            </div>
                            <div class="sf-date-preset-range">
                                <div class="sf-form-field">
                                    <label class="sf-form-label">from</label>
                                    <input class="sf-form-input" type="date" t-att-value="state.dateFromDraft" t-on-change="(ev) => this.onDateRangeDraftInput('dateFromDraft', ev.target.value)"/>
                                </div>
                                <div class="sf-form-field">
                                    <label class="sf-form-label">to</label>
                                    <input class="sf-form-input" type="date" t-att-value="state.dateToDraft" t-on-change="(ev) => this.onDateRangeDraftInput('dateToDraft', ev.target.value)"/>
                                </div>
                            </div>
                        </div>
                        <button class="sf-col-menu-apply" t-on-click="onApplyDatePreset">Apply</button>
                    </div>
                </t>
            </div>
            <button class="sf-morefilter-btn" type="button" t-on-click="onOpenMoreFilters">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line></svg>
                More Filters
            </button>
            <div class="sf-col-menu-wrap">
                <button class="sf-fbar-icon-btn" title="Manage Columns" t-on-click="onToggleColumnsMenu">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="9" y1="3" x2="9" y2="21"></line><line x1="15" y1="3" x2="15" y2="21"></line></svg>
                </button>
                <t t-if="state.showColumnsMenu">
                    <div class="sf-col-menu">
                        <div class="sf-col-menu-list" t-ref="colMenuList">
                            <t t-foreach="draftColumnDefs" t-as="col" t-key="col.key">
                                <label class="sf-col-menu-item"
                                       t-att-class="(state.dragOverKey === col.key ? 'sf-col-menu-item-dragover ' : '') + (state.draggingKey === col.key ? 'sf-col-menu-item-dragging' : '')"
                                       t-att-data-col-key="col.key"
                                       draggable="true"
                                       t-on-dragstart="(ev) => this.onColDragStart(ev, col.key)"
                                       t-on-dragover="(ev) => this.onColDragOver(ev, col.key)"
                                       t-on-drop="(ev) => this.onColDrop(ev, col.key)"
                                       t-on-dragend="onColDragEnd">
                                    <input type="checkbox" t-att-checked="state.draftColumns[col.key]" t-att-disabled="col.locked" t-on-change="() => this.onToggleColumn(col.key)"/>
                                    <span><t t-esc="col.label"/></span>
                                    <svg class="sf-col-drag-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
                                </label>
                            </t>
                        </div>
                        <button class="sf-col-menu-apply" t-on-click="onApplyColumns">Apply</button>
                    </div>
                </t>
            </div>
            <button class="sf-morebtn">&#8942;</button>
        </div>

        <t t-if="!state.loading">
            <div class="sf-mileage-stat-row" style="display:flex;gap:40px;">
                <div>
                    <div class="sf-mileage-stat-label">Total Purchase Cost</div>
                    <div class="sf-mileage-stat-value"><t t-esc="totalPurchaseCostDisplay"/></div>
                </div>
                <div>
                    <div class="sf-mileage-stat-label">Total Consumption Cost</div>
                    <div class="sf-mileage-stat-value"><t t-esc="totalConsumptionCostDisplay"/></div>
                </div>
            </div>
        </t>

        <div class="sf-log-panels-row">
        <div class="sf-log-table-col">
        <t t-if="state.loading">
            <div class="sf-loading">Loading&#8230;</div>
        </t>
        <t t-else="">
            <div class="sf-table-wrapper">
                <table class="sf-tbl">
                    <thead>
                        <tr class="sf-col-row">
                            <th>Part Name</th>
                            <t t-foreach="visibleOrderedColumns" t-as="col" t-key="col.key">
                                <th t-att-style="col.key === 'date' ? 'cursor:pointer;' : ''"
                                    t-on-click="() => this.onHeaderClick(col.key)">
                                    <t t-esc="col.label"/>
                                    <t t-if="col.key === 'date' and state.sortAsc"> &#8743;</t>
                                    <t t-if="col.key === 'date' and !state.sortAsc"> &#8744;</t>
                                </th>
                            </t>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="paged.length === 0">
                            <tr>
                                <td t-att-colspan="visibleColumnCount">
                                    <div style="text-align:center;padding:48px 0;font-weight:600;color:#333;">No Usage Records</div>
                                </td>
                            </tr>
                        </t>
                        <t t-foreach="paged" t-as="r" t-key="r.id">
                            <tr class="sf-row" t-att-class="r.id === state.detailSelectedId ? 'sf-row-selected' : ''" t-on-click="() => this.onSelectRow(r.id)">
                                <td style="font-weight:500;"><t t-esc="r.part_name"/></td>
                                <t t-foreach="visibleOrderedColumns" t-as="col" t-key="col.key">
                                    <t t-if="col.key === 'reason'">
                                        <td><t t-esc="r.reason_label"/></td>
                                    </t>
                                    <t t-elif="col.key === 'date'">
                                        <td><t t-esc="r.date_display"/></td>
                                    </t>
                                    <t t-elif="col.key === 'qty_change'">
                                        <td><t t-esc="r.qty_display"/></td>
                                    </t>
                                    <t t-else="">
                                        <td><t t-esc="this.rowCellValue(r, col.key)"/></td>
                                    </t>
                                </t>
                            </tr>
                        </t>
                    </tbody>
                </table>
            </div>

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
        </div>

        <t t-if="state.detail">
        <div class="sf-log-detail-panel">
            <div class="sf-log-detail-hdr">
                <span class="sf-log-detail-title">Transaction Details</span>
                <div class="sf-log-detail-actions">
                    <span class="sf-log-detail-icon-btn" title="Close" t-on-click="onCloseDetail">&#10005;</span>
                </div>
            </div>
            <div class="sf-log-detail-veh">
                <span class="sf-asset-avatar sf-log-detail-avatar">
                    <img src="/simply_fleet/static/src/img/part_placeholder.jpg" style="width:100%;height:100%;object-fit:cover;border-radius:50%;"/>
                </span>
                <div>
                    <a class="sf-log-detail-veh-link"><t t-esc="state.detail.part_name"/></a>
                    <t t-if="state.detail.location">
                        <div class="sf-log-detail-oos" style="color:#6c757d;"><t t-esc="state.detail.location"/></div>
                    </t>
                </div>
            </div>
            <div class="sf-log-detail-body">
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Date</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.date_display"/></div>
                    </div>
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Reason for Change</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.reason_label"/></div>
                    </div>
                </div>
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Quantity Change</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.qty_display"/></div>
                    </div>
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Batch ID</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.batch_name || '-'"/></div>
                    </div>
                </div>
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Balance Quantity</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.balance_quantity != null ? state.detail.balance_quantity : '-'"/></div>
                    </div>
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Cost/unit</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.cost_per_unit ? state.detail.cost_per_unit.toFixed(3) + ' INR' : '-'"/></div>
                    </div>
                </div>
                <div class="sf-log-detail-field">
                    <div class="sf-log-detail-label">Purchase Cost</div>
                    <div class="sf-log-detail-value"><t t-esc="state.detail.cost ? state.detail.cost.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' INR' : '-'"/></div>
                </div>
                <div class="sf-log-detail-field">
                    <div class="sf-log-detail-label">Notes</div>
                    <div class="sf-log-detail-value"><t t-esc="state.detail.notes || '-'"/></div>
                </div>
            </div>
        </div>
        </t>
        </div>
    </div>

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

                        <t t-if="state.moreFilterCategory === 'Part Name'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-name" t-att-checked="state.mf.nameOp === op.value" t-on-change="() => this.onMfField('nameOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.nameOp)" t-att-value="state.mf.nameValue" t-on-input="(ev) => this.onMfField('nameValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Part #'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-code" t-att-checked="state.mf.codeOp === op.value" t-on-change="() => this.onMfField('codeOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.codeOp)" t-att-value="state.mf.codeValue" t-on-input="(ev) => this.onMfField('codeValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Batch ID'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-batch" t-att-checked="state.mf.batchOp === op.value" t-on-change="() => this.onMfField('batchOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.batchOp)" t-att-value="state.mf.batchValue" t-on-input="(ev) => this.onMfField('batchValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Location'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-loc" t-att-checked="state.mf.locOp === op.value" t-on-change="() => this.onMfField('locOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.locOp)" t-att-value="state.mf.locValue" t-on-input="(ev) => this.onMfField('locValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Quantity Change'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="quantityOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-qty" t-att-checked="state.mf.qtyOp === op.value" t-on-change="() => this.onMfField('qtyOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mf.qtyOp === 'between'">
                                <div class="sf-mf-cal-row">
                                    <input class="sf-mf-input" type="number" placeholder="From" t-att-value="state.mf.qtyFrom" t-on-input="(ev) => this.onMfField('qtyFrom', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="To" t-att-value="state.mf.qtyTo" t-on-input="(ev) => this.onMfField('qtyTo', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(quantityOps, state.mf.qtyOp)" t-att-value="state.mf.qtyValue" t-on-input="(ev) => this.onMfField('qtyValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Vendor'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-vendor" t-att-checked="state.mf.vendorOp === op.value" t-on-change="() => this.onMfField('vendorOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.vendorOp)" t-att-value="state.mf.vendorValue" t-on-input="(ev) => this.onMfField('vendorValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Balance Quantity'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="quantityOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-bal" t-att-checked="state.mf.balOp === op.value" t-on-change="() => this.onMfField('balOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mf.balOp === 'between'">
                                <div class="sf-mf-cal-row">
                                    <input class="sf-mf-input" type="number" placeholder="From" t-att-value="state.mf.balFrom" t-on-input="(ev) => this.onMfField('balFrom', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="To" t-att-value="state.mf.balTo" t-on-input="(ev) => this.onMfField('balTo', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(quantityOps, state.mf.balOp)" t-att-value="state.mf.balValue" t-on-input="(ev) => this.onMfField('balValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Reason'">
                            <div class="sf-mf-checkbox-group">
                                <t t-foreach="reasonOptions" t-as="opt" t-key="opt.value">
                                    <label class="sf-mf-checkbox-row2">
                                        <input type="checkbox" t-att-checked="state.mf.reasons.includes(opt.value)" t-on-change="() => this.onToggleMfReason(opt.value)"/>
                                        <t t-esc="opt.label"/>
                                    </label>
                                </t>
                            </div>
                        </t>
                    </div>
                </div>
                <div class="sf-mf-footer">
                    <button class="sf-mf-apply-btn" t-on-click="onCloseMoreFilters">Apply</button>
                </div>
            </div>
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.colMenuListRef = useRef("colMenuList");
        useExternalListener(window, "click", (ev) => this.onGlobalDropdownClick(ev));

        this.state = useState({
            loading: true,
            entries: [],
            categories: [],
            vehicles: [],
            keyword: "",
            filterCategory: "",
            filterVehicle: "",
            datePreset: "Last 90 Days",
            dateFrom: "",
            dateTo: "",
            showDatePresetDropdown: false,
            datePresetDraft: "Last 90 Days",
            dateFromDraft: "",
            dateToDraft: "",
            page: 1,
            pageSize: 10,
            sortAsc: false,

            detail: null,
            detailSelectedId: false,

            showColumnsMenu: false,
            columns: Object.fromEntries(COLUMN_DEFS.map(c => [c.key, DEFAULT_VISIBLE_COLUMNS.includes(c.key)])),
            draftColumns: Object.fromEntries(COLUMN_DEFS.map(c => [c.key, DEFAULT_VISIBLE_COLUMNS.includes(c.key)])),
            columnOrder: COLUMN_DEFS.map(c => c.key),
            draftColumnOrder: COLUMN_DEFS.map(c => c.key),
            dragOverKey: null,
            draggingKey: null,

            showCategoryFilterDropdown: false,
            showVehicleFilterDropdown: false,

            showMoreFilters: false,
            moreFilterCategory: "Part Name",
            mf: {
                nameOp: "is", nameValue: "",
                codeOp: "is", codeValue: "",
                batchOp: "is", batchValue: "",
                locOp: "is", locValue: "",
                qtyOp: "gt", qtyValue: "", qtyFrom: "", qtyTo: "",
                vendorOp: "is", vendorValue: "",
                balOp: "gt", balValue: "", balFrom: "", balTo: "",
                reasons: [],
            },
        });

        onMounted(async () => {
            const range = this._computeDateRange("Last 90 Days");
            this.state.dateFrom = range.from;
            this.state.dateTo = range.to;
            await this._load();
        });
    }

    /* ── Data loading ─────────────────────────────────────────── */
    async _load() {
        this.state.loading = true;
        try {
            const [txns, categories, vehicles] = await Promise.all([
                this.orm.searchRead(
                    "simply.fleet.part.qty.txn",
                    [],
                    ["id", "product_id", "batch_name", "location", "vendor", "balance_quantity", "cost_per_unit", "change_qty", "reason", "date", "notes"],
                    { order: "date desc, id desc", limit: 0 }
                ),
                this.orm.searchRead("product.category", [["name", "not in", ["All", "Expenses", "Saleable"]]], ["id", "name"], { limit: 200 }),
                this.orm.searchRead("simply.fleet.vehicle", [], ["id", "name", "state"], { limit: 0, context: { active_test: false } }),
            ]);

            this.state.categories = categories;
            this.state.vehicles = vehicles;

            const productIds = [...new Set(txns.map(t => Array.isArray(t.product_id) ? t.product_id[0] : t.product_id).filter(Boolean))];
            const products = productIds.length
                ? await this.orm.read("product.product", productIds, ["id", "name", "default_code", "categ_id", "sf_assigned_vehicle_id"])
                : [];
            const productById = Object.fromEntries(products.map(p => [p.id, p]));

            this.state.entries = txns.map(t => {
                const pid = Array.isArray(t.product_id) ? t.product_id[0] : t.product_id;
                const p = productById[pid] || {};
                const categName = Array.isArray(p.categ_id) ? p.categ_id[1] : "";
                const cost = Math.abs(t.change_qty || 0) * (t.cost_per_unit || 0);
                return {
                    ...t,
                    part_name: p.name || "-",
                    part_code: p.default_code || "-",
                    category_id_val: Array.isArray(p.categ_id) ? p.categ_id[0] : false,
                    category_name: EXCLUDED_CATEG_NAMES.has(categName) ? "" : categName,
                    vehicle_id_val: Array.isArray(p.sf_assigned_vehicle_id) ? p.sf_assigned_vehicle_id[0] : false,
                    vehicle_name: Array.isArray(p.sf_assigned_vehicle_id) ? p.sf_assigned_vehicle_id[1] : "",
                    date_display: this._formatDate(t.date),
                    qty_display: (t.change_qty > 0 ? "+" : "") + (t.change_qty || 0).toLocaleString("en-IN"),
                    reason_label: REASON_LABELS[t.reason] || "-",
                    cost,
                };
            });
        } catch (e) { console.error("[SF Usage]", e); }
        this.state.loading = false;
    }
    _formatDate(dateStr) {
        if (!dateStr) return "-";
        const d = new Date(dateStr + "T00:00:00");
        if (isNaN(d)) return dateStr;
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }

    /* ── Stats ────────────────────────────────────────────────── */
    get totalPurchaseCostDisplay() {
        const total = this.filtered.filter(r => r.reason === "purchased").reduce((s, r) => s + r.cost, 0);
        return total ? total.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " INR" : "-";
    }
    get totalConsumptionCostDisplay() {
        const total = this.filtered.filter(r => CONSUMPTION_REASONS.has(r.reason)).reduce((s, r) => s + r.cost, 0);
        return total ? total.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " INR" : "-";
    }

    /* ── Filtering / sorting / pagination ────────────────────────── */
    get filtered() {
        const kw = (this.state.keyword || "").toLowerCase().trim();
        let list = this.state.entries;
        if (this.state.filterCategory) list = list.filter(r => String(r.category_id_val) === String(this.state.filterCategory));
        if (this.state.filterVehicle) list = list.filter(r => String(r.vehicle_id_val) === String(this.state.filterVehicle));
        if (this.state.dateFrom) list = list.filter(r => r.date && r.date >= this.state.dateFrom);
        if (this.state.dateTo) list = list.filter(r => r.date && r.date <= this.state.dateTo);
        if (kw) {
            list = list.filter(r =>
                (r.part_name || "").toLowerCase().includes(kw) ||
                (r.part_code || "").toLowerCase().includes(kw) ||
                (r.location || "").toLowerCase().includes(kw) ||
                (r.vehicle_name || "").toLowerCase().includes(kw)
            );
        }
        list = this._applyMoreFilters(list);
        list = list.slice().sort((a, b) => (a.date || "").localeCompare(b.date || ""));
        return this.state.sortAsc ? list : list.reverse();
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

    /* ── Row detail panel ─────────────────────────────────────── */
    onSelectRow(id) {
        if (this.state.detailSelectedId === id) {
            this.onCloseDetail();
            return;
        }
        this.state.detailSelectedId = id;
        this.state.detail = this.state.entries.find(e => e.id === id) || null;
    }
    onCloseDetail() {
        this.state.detail = null;
        this.state.detailSelectedId = false;
    }

    onFilter(ev)   { this.state.keyword = ev.target.value; this.state.page = 1; }
    onSort()       { this.state.sortAsc = !this.state.sortAsc; }
    gotoPage(p)    { this.state.page = Math.max(1, Math.min(p, this.totalPages)); }
    onPageSize(ev) { this.state.pageSize = parseInt(ev.target.value) || 10; this.state.page = 1; }

    /* ── Columns visibility + order menu ──────────────────────────── */
    get columnDefs() { return COLUMN_DEFS; }
    get orderedColumnDefs() {
        return this.state.columnOrder.map(key => COLUMN_DEFS.find(c => c.key === key)).filter(Boolean);
    }
    get draftColumnDefs() {
        const order = this.state.draftColumnOrder || this.state.columnOrder;
        return order.map(key => COLUMN_DEFS.find(c => c.key === key)).filter(Boolean);
    }
    get visibleOrderedColumns() {
        return this.orderedColumnDefs.filter(col => this.state.columns[col.key]);
    }
    get visibleColumnCount() { return 1 + this.visibleOrderedColumns.length; }

    rowCellValue(row, key) {
        switch (key) {
            case "vehicle": return row.vehicle_name || "-";
            case "location": return row.location || "-";
            case "cost_per_unit": return row.cost_per_unit ? row.cost_per_unit.toFixed(3) + " INR" : "-";
            case "balance_qty": return row.balance_quantity != null ? row.balance_quantity : "-";
            case "batch_id": return row.batch_name || "-";
            case "vendor": return row.vendor || "-";
            case "service_task": return "-";
            case "part_category": return row.category_name || "-";
            case "part_code": return row.part_code || "-";
            default: return "-";
        }
    }
    onHeaderClick(key) {
        if (key === "date") this.onSort();
    }

    onToggleColumnsMenu(ev) {
        if (ev) ev.stopPropagation();
        if (!this.state.showColumnsMenu) {
            this.state.draftColumns = { ...this.state.columns };
            this.state.draftColumnOrder = this.state.columnOrder.slice();
        }
        this.state.showColumnsMenu = !this.state.showColumnsMenu;
    }
    onToggleColumn(key) {
        const col = COLUMN_DEFS.find(c => c.key === key);
        if (col && col.locked) return;
        this.state.draftColumns[key] = !this.state.draftColumns[key];
    }
    onApplyColumns() {
        this.state.columns = { ...this.state.draftColumns };
        this.state.columnOrder = this.state.draftColumnOrder;
        this.state.showColumnsMenu = false;
    }

    _captureColRects() {
        const container = this.colMenuListRef.el;
        const rects = new Map();
        if (!container) return rects;
        container.querySelectorAll(".sf-col-menu-item").forEach(el => {
            rects.set(el.dataset.colKey, el.getBoundingClientRect());
        });
        return rects;
    }
    _playColFlip(firstRects) {
        const container = this.colMenuListRef.el;
        if (!container) return;
        container.querySelectorAll(".sf-col-menu-item").forEach(el => {
            const first = firstRects.get(el.dataset.colKey);
            if (!first) return;
            const last = el.getBoundingClientRect();
            const dy = first.top - last.top;
            if (!dy) return;
            el.style.transition = "none";
            el.style.transform = `translateY(${dy}px)`;
            requestAnimationFrame(() => {
                el.style.transition = "transform 0.18s ease";
                el.style.transform = "";
            });
        });
    }
    onColDragStart(ev, key) {
        this._dragColKey = key;
        this.state.draggingKey = key;
        if (ev.dataTransfer) {
            ev.dataTransfer.effectAllowed = "move";
            ev.dataTransfer.setData("text/plain", key);
        }
    }
    onColDragOver(ev, key) {
        ev.preventDefault();
        this.state.dragOverKey = key;
    }
    onColDrop(ev, key) {
        ev.preventDefault();
        this.state.dragOverKey = null;
        const order = this.state.draftColumnOrder;
        const from = order.indexOf(this._dragColKey);
        const to = order.indexOf(key);
        if (from === -1 || to === -1 || from === to) return;
        const firstRects = this._captureColRects();
        const next = order.slice();
        next.splice(from, 1);
        next.splice(to, 0, this._dragColKey);
        this.state.draftColumnOrder = next;
        requestAnimationFrame(() => this._playColFlip(firstRects));
    }
    onColDragEnd() {
        this.state.dragOverKey = null;
        this.state.draggingKey = null;
        this._dragColKey = null;
    }

    /* ── Date preset ──────────────────────────────────────────── */
    get dateBucketPresets() { return DATE_PRESETS; }
    _computeDateRange(preset, currentFrom, currentTo) {
        const today = new Date();
        const toIso = (d) => d.toISOString().slice(0, 10);
        if (preset === "All Time") return { from: "", to: "" };
        if (preset === "Today") return { from: toIso(today), to: toIso(today) };
        if (preset === "Yesterday") {
            const y = new Date(today); y.setDate(today.getDate() - 1);
            return { from: toIso(y), to: toIso(y) };
        }
        if (preset === "Last 7 Days") {
            const start = new Date(today); start.setDate(today.getDate() - 7);
            return { from: toIso(start), to: toIso(today) };
        }
        if (preset === "Last 30 Days") {
            const start = new Date(today); start.setDate(today.getDate() - 30);
            return { from: toIso(start), to: toIso(today) };
        }
        if (preset === "Last 90 Days") {
            const start = new Date(today); start.setDate(today.getDate() - 90);
            return { from: toIso(start), to: toIso(today) };
        }
        if (preset === "This Month") {
            return { from: toIso(new Date(today.getFullYear(), today.getMonth(), 1)), to: toIso(today) };
        }
        if (preset === "This Year") {
            return { from: toIso(new Date(today.getFullYear(), 0, 1)), to: toIso(today) };
        }
        // Custom — keep whatever is already set
        return { from: currentFrom || "", to: currentTo || "" };
    }
    onToggleDatePresetDropdown(ev) {
        if (ev) ev.stopPropagation();
        if (!this.state.showDatePresetDropdown) {
            this.state.datePresetDraft = this.state.datePreset;
            this.state.dateFromDraft = this.state.dateFrom;
            this.state.dateToDraft = this.state.dateTo;
        }
        this.state.showDatePresetDropdown = !this.state.showDatePresetDropdown;
    }
    onSelectDatePresetDraft(preset) {
        this.state.datePresetDraft = preset;
        const range = this._computeDateRange(preset, this.state.dateFromDraft, this.state.dateToDraft);
        this.state.dateFromDraft = range.from;
        this.state.dateToDraft = range.to;
    }
    onDateRangeDraftInput(key, value) {
        this.state[key] = value;
        this.state.datePresetDraft = "Custom";
    }
    onApplyDatePreset() {
        this.state.datePreset = this.state.datePresetDraft;
        this.state.dateFrom = this.state.dateFromDraft;
        this.state.dateTo = this.state.dateToDraft;
        this.state.page = 1;
        this.state.showDatePresetDropdown = false;
    }

    /* ── Category / Vehicle filter dropdowns ─────────────────────── */
    get selectedCategoryFilterLabel() {
        if (!this.state.filterCategory) return "All Categories";
        const c = this.state.categories.find(c => String(c.id) === String(this.state.filterCategory));
        return c ? c.name : "All Categories";
    }
    get selectedVehicleFilterLabel() {
        if (!this.state.filterVehicle) return "Search vehicles";
        const v = this.state.vehicles.find(v => String(v.id) === String(this.state.filterVehicle));
        return v ? v.name : "Search vehicles";
    }
    vehicleStatusMeta(v) { return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active; }
    isCategoryFilterSelected(id) { return String(this.state.filterCategory) === String(id); }
    isVehicleFilterSelected(id)  { return String(this.state.filterVehicle) === String(id); }
    onToggleCategoryFilterDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleFilterDropdown = false;
        this.state.showCategoryFilterDropdown = !this.state.showCategoryFilterDropdown;
    }
    onToggleVehicleFilterDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showCategoryFilterDropdown = false;
        this.state.showVehicleFilterDropdown = !this.state.showVehicleFilterDropdown;
    }
    onSelectCategoryFilter(id) {
        this.state.filterCategory = id;
        this.state.page = 1;
        this.state.showCategoryFilterDropdown = false;
    }
    onSelectVehicleFilter(id) {
        this.state.filterVehicle = id;
        this.state.page = 1;
        this.state.showVehicleFilterDropdown = false;
    }
    onGlobalDropdownClick(ev) {
        if (!ev.target.closest(".sf-dd-wrap")) {
            this.state.showCategoryFilterDropdown = false;
            this.state.showVehicleFilterDropdown = false;
            this.state.showDatePresetDropdown = false;
        }
        if (!ev.target.closest(".sf-col-menu-wrap")) {
            this.state.showColumnsMenu = false;
        }
    }

    /* ── More Filters modal ───────────────────────────────────── */
    get moreFilterCategories() { return MORE_FILTER_CATEGORIES; }
    get textOps() { return TEXT_OPS; }
    get quantityOps() { return QUANTITY_OPS; }
    get reasonOptions() { return REASON_OPTIONS; }
    mfOpLabel(ops, value) {
        const found = ops.find(o => o.value === value);
        return found ? found.label : "";
    }
    onOpenMoreFilters()  { this.state.showMoreFilters = true; }
    onCloseMoreFilters() { this.state.showMoreFilters = false; }
    onSelectMoreFilterCategory(cat) { this.state.moreFilterCategory = cat; }
    onMfField(key, value) { this.state.mf[key] = value; this.state.page = 1; }
    onToggleMfReason(value) {
        const ids = this.state.mf.reasons;
        const idx = ids.indexOf(value);
        if (idx === -1) ids.push(value);
        else ids.splice(idx, 1);
        this.state.page = 1;
    }
    onClearMoreFilterCategory() {
        const mf = this.state.mf;
        const cat = this.state.moreFilterCategory;
        if (cat === "Part Name") { mf.nameOp = "is"; mf.nameValue = ""; }
        else if (cat === "Part #") { mf.codeOp = "is"; mf.codeValue = ""; }
        else if (cat === "Batch ID") { mf.batchOp = "is"; mf.batchValue = ""; }
        else if (cat === "Location") { mf.locOp = "is"; mf.locValue = ""; }
        else if (cat === "Quantity Change") { mf.qtyOp = "gt"; mf.qtyValue = ""; mf.qtyFrom = ""; mf.qtyTo = ""; }
        else if (cat === "Vendor") { mf.vendorOp = "is"; mf.vendorValue = ""; }
        else if (cat === "Balance Quantity") { mf.balOp = "gt"; mf.balValue = ""; mf.balFrom = ""; mf.balTo = ""; }
        else if (cat === "Reason") { mf.reasons = []; }
        this.state.page = 1;
    }
    isMfCategoryActive(cat) {
        const mf = this.state.mf;
        if (cat === "Part Name") return mf.nameValue !== "";
        if (cat === "Part #") return mf.codeValue !== "";
        if (cat === "Batch ID") return mf.batchValue !== "";
        if (cat === "Location") return mf.locValue !== "";
        if (cat === "Quantity Change") return mf.qtyOp === "between" ? !!(mf.qtyFrom || mf.qtyTo) : mf.qtyValue !== "";
        if (cat === "Vendor") return mf.vendorValue !== "";
        if (cat === "Balance Quantity") return mf.balOp === "between" ? !!(mf.balFrom || mf.balTo) : mf.balValue !== "";
        if (cat === "Reason") return mf.reasons.length > 0;
        return false;
    }
    _matchText(fieldVal, op, val) {
        if (!val) return true;
        const f = (fieldVal || "").toLowerCase();
        const v = val.toLowerCase();
        if (op === "is") return f === v;
        if (op === "isnot") return f !== v;
        if (op === "contains") return f.includes(v);
        return true;
    }
    _matchNumber(val, op, value, from, to) {
        if (op === "between") {
            if (from !== "" && val < parseFloat(from)) return false;
            if (to !== "" && val > parseFloat(to)) return false;
            return true;
        }
        if (value === "") return true;
        const v = parseFloat(value);
        if (op === "gt") return val > v;
        if (op === "lt") return val < v;
        if (op === "eq") return val === v;
        return true;
    }
    _applyMoreFilters(list) {
        const mf = this.state.mf;
        list = list.filter(r => this._matchText(r.part_name, mf.nameOp, mf.nameValue));
        list = list.filter(r => this._matchText(r.part_code, mf.codeOp, mf.codeValue));
        list = list.filter(r => this._matchText(r.batch_name, mf.batchOp, mf.batchValue));
        list = list.filter(r => this._matchText(r.location, mf.locOp, mf.locValue));
        list = list.filter(r => this._matchText(r.vendor, mf.vendorOp, mf.vendorValue));
        list = list.filter(r => this._matchNumber(r.change_qty || 0, mf.qtyOp, mf.qtyValue, mf.qtyFrom, mf.qtyTo));
        list = list.filter(r => this._matchNumber(r.balance_quantity || 0, mf.balOp, mf.balValue, mf.balFrom, mf.balTo));
        if (mf.reasons.length) list = list.filter(r => mf.reasons.includes(r.reason));
        return list;
    }
}

registry.category("actions").add("sf_usage_shell", SfUsageShellView);
