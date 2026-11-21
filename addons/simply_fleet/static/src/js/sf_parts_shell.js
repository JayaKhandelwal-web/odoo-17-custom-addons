/** @odoo-module **/

import { Component, useState, useRef, onMounted, onWillUnmount, useEffect, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Content-only page for Inventory > Parts (list). Mirrors sf_work_order_shell.js's
   structure/conventions. The persistent sidebar + top bar are injected globally
   by inspection_ui.js — this component only renders the box below the Odoo navbar.
   Backed by product.product + the sf_* fields added in models/part.py. */

const EXCLUDED_CATEG_NAMES = new Set(["All", "Expenses", "Saleable"]);
let _attachSeq = 1;
let _batchLocSeq = 1;
let _batchCustomFieldSeq = 1;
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
const MORE_FILTER_CATEGORIES = [
    "Part Name", "Part #", "UPC/Barcode", "Warehouse Location", "Purchase Date",
    "Available Quantity", "Vendor", "Batch ID", "Store Room", "Custom Fields",
];
const DATE_PRESETS = [
    "All Time", "This Month", "Last Week", "Last Month",
    "Last 30 Days", "Last 90 Days", "This Year", "Custom",
];
const TEXT_OPS = [
    { value: "is", label: "Is" },
    { value: "isnot", label: "Is Not" },
    { value: "contains", label: "Contains" },
];
const QUANTITY_OPS = [
    { value: "gt", label: "Greater Than" },
    { value: "lt", label: "Less Than" },
    { value: "eq", label: "Equal To" },
    { value: "between", label: "Between" },
];
const MOBILE_PAGE_CHUNK = 20;

class SfPartsShellView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_parts_shell_root">

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Parts</span>
            <a class="sf-explore-link">Explore</a>
        </div>
        <div class="sf-hdr-right">
            <button type="button" class="sf-hdr-scan-btn sf-mob-only" aria-label="Scan Barcode" t-on-click="onClickScanBarcode">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M3 7V4a1 1 0 0 1 1-1h3"/>
                    <path d="M17 3h3a1 1 0 0 1 1 1v3"/>
                    <path d="M21 17v3a1 1 0 0 1-1 1h-3"/>
                    <path d="M7 21H4a1 1 0 0 1-1-1v-3"/>
                    <line x1="8" y1="8" x2="8" y2="16"/>
                    <line x1="11" y1="8" x2="11" y2="16"/>
                    <line x1="14" y1="8" x2="14" y2="16"/>
                    <line x1="17" y1="8" x2="17" y2="16"/>
                </svg>
            </button>
            <button class="sf-add-btn sf-desktop-only" t-on-click="onOpenAddPartModal">Add Part</button>
        </div>
    </div>

    <!-- ═══════════════ MOBILE FILTER BAR (vehicle / category) ═══════════════ -->
    <div class="sf-mob-only sf-mr-mob-filterbar">
        <div class="sf-mr-mob-filterbar-icon">
            <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:20px;height:20px;"/>
        </div>
        <div class="sf-dd-wrap sf-mr-mob-filter-seg" t-on-click="onToggleVehicleFilterDropdown">
            <span><t t-esc="selectedVehicleFilterLabelMobile"/></span>
            <t t-if="state.filterVehicle">
                <button type="button" class="sf-mr-mob-filter-clear" t-on-click.stop="() => this.onSelectVehicleFilter('')" aria-label="Clear vehicle filter">&#10005;</button>
            </t>
            <t t-else="">
                <svg t-att-class="state.showVehicleFilterDropdown ? 'sf-mr-chevron-open' : ''" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            </t>
            <t t-if="state.showVehicleFilterDropdown">
                <div class="sf-dd-panel" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                    <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                    <div class="sf-dd-title">All vehicles</div>
                    <div class="sf-dd-search">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                        <input type="text" t-att-value="state.vehicleFilterSearchText" t-on-input="onVehicleFilterSearchInput" placeholder="name, make, model or lic" autofocus="autofocus"/>
                        <t t-if="state.vehicleFilterSearchText">
                            <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearVehicleFilterSearch" aria-label="Clear search">&#10005;</button>
                        </t>
                    </div>
                    <div class="sf-dd-list">
                        <div class="sf-dd-item" t-att-class="!state.filterVehicle ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleFilter('')">All Vehicles</div>
                        <t t-foreach="filteredVehicleFilterOptions" t-as="v" t-key="v.id">
                            <div class="sf-dd-item sf-dd-veh-item" t-att-class="this.isVehicleFilterSelected(v.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleFilter(v.id)">
                                <span class="sf-dd-veh-icon"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:20px;height:20px;"/></span>
                                <div class="sf-dd-veh-info">
                                    <div class="sf-dd-veh-name"><t t-esc="v.name"/></div>
                                </div>
                            </div>
                        </t>
                        <t t-if="filteredVehicleFilterOptions.length === 0">
                            <div class="sf-dd-empty">No matches</div>
                        </t>
                    </div>
                </div>
            </t>
        </div>
        <div class="sf-mr-mob-filterbar-divider"></div>
        <div class="sf-dd-wrap sf-mr-mob-filter-seg" t-on-click="onToggleCategoryFilterDropdown">
            <span><t t-esc="selectedCategoryFilterLabel"/></span>
            <t t-if="state.filterCategory">
                <button type="button" class="sf-mr-mob-filter-clear" t-on-click.stop="() => this.onSelectCategoryFilter('')" aria-label="Clear category filter">&#10005;</button>
            </t>
            <t t-else="">
                <svg t-att-class="state.showCategoryFilterDropdown ? 'sf-mr-chevron-open' : ''" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            </t>
            <t t-if="state.showCategoryFilterDropdown">
                <div class="sf-dd-panel" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                    <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                    <div class="sf-dd-title">All Categories</div>
                    <div class="sf-dd-search">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                        <input type="text" t-att-value="state.categoryFilterSearchText" t-on-input="onCategoryFilterSearchInput" placeholder="Search Category" autofocus="autofocus"/>
                        <t t-if="state.categoryFilterSearchText">
                            <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearCategoryFilterSearch" aria-label="Clear search">&#10005;</button>
                        </t>
                    </div>
                    <div class="sf-dd-list">
                        <div class="sf-dd-item" t-att-class="!state.filterCategory ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectCategoryFilter('')">All Categories</div>
                        <t t-foreach="filteredCategoryFilterOptions" t-as="c" t-key="c.id">
                            <div class="sf-dd-item" t-att-class="this.isCategoryFilterSelected(c.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectCategoryFilter(c.id)"><t t-esc="c.name"/></div>
                        </t>
                        <t t-if="filteredCategoryFilterOptions.length === 0">
                            <div class="sf-dd-empty">No matches</div>
                        </t>
                    </div>
                </div>
            </t>
        </div>
    </div>
    <t t-if="state.showVehicleFilterDropdown or state.showCategoryFilterDropdown">
        <div class="sf-dd-backdrop sf-mob-only" t-on-click="onCloseAllMobileFilterDropdowns"/>
    </t>

    <!-- ═══════════════ MOBILE SEARCH BAR ═══════════════ -->
    <div class="sf-mob-only sf-mvc-searchbar sf-mr-mob-searchbar">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
        <input type="text" placeholder="Part name, number or WH" t-att-value="state.keyword" t-on-input="onFilter"/>
        <label class="sf-mvc-search-label">Part name, number or WH</label>
        <t t-if="state.keyword">
            <button type="button" class="sf-mr-mob-icon-btn" t-on-click="onClearKeyword" aria-label="Clear search">&#10005;</button>
        </t>
    </div>

    <!-- ═══════════════ MOBILE PART CARD LIST ═══════════════ -->
    <div class="sf-mob-only sf-is-mob-list" t-ref="mobilePartList">
        <t t-if="!state.loading and mobilePaged.length === 0">
            <div class="sf-mmc-empty">
                <div class="sf-mmc-empty-title">No Parts</div>
            </div>
        </t>
        <t t-foreach="mobilePaged" t-as="r" t-key="r.id">
            <div class="sf-is-mob-row" t-on-click="() => this.onSelectRow(r.id)">
                <span class="sf-is-mob-avatar">
                    <img src="/simply_fleet/static/src/img/part_placeholder.jpg" alt="part" style="width:28px;height:28px;object-fit:contain;"/>
                </span>
                <div class="sf-is-mob-main">
                    <div class="sf-is-mob-top">
                        <span class="sf-is-mob-vehicle"><t t-esc="r.name"/></span>
                        <span class="sf-morebtn" t-on-click.stop="(ev) => this.onToggleRowMenu(r.id, ev)">&#8942;</span>
                    </div>
                    <div class="sf-is-mob-part-divider"></div>
                    <div class="sf-is-mob-part-stats">
                        <div class="sf-is-mob-part-stat">
                            <span class="sf-is-mob-part-stat-label">Available Quantity</span>
                            <span class="sf-is-mob-part-stat-value"><t t-esc="r.sf_quantity || 0"/></span>
                        </div>
                        <div class="sf-is-mob-part-stat">
                            <span class="sf-is-mob-part-stat-label">Avg Cost/Unit</span>
                            <span class="sf-is-mob-part-stat-value"><t t-esc="r.avg_cost_display"/></span>
                        </div>
                    </div>
                    <div class="sf-is-mob-part-divider"></div>
                    <div class="sf-is-mob-line sf-is-mob-part-assigned">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41 11 3.83A2 2 0 0 0 9.59 3.17L4 3a1 1 0 0 0-1 1l.17 5.59a2 2 0 0 0 .66 1.41l9.59 9.59a2 2 0 0 0 2.83 0l4.34-4.34a2 2 0 0 0 0-2.83Z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg>
                        <t t-if="r.assigned_vehicle_name"><t t-esc="r.assigned_vehicle_name"/></t>
                        <t t-else="">Assigned to no specific vehicle</t>
                    </div>
                </div>
            </div>
        </t>
    </div>

    <button type="button" class="sf-mobile-fab sf-mob-only" t-on-click="onOpenAddPartModal" aria-label="Add Part">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        Add
    </button>

    <div class="sf-card sf-log-list-panel sf-desktop-only">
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
                <button type="button" class="sf-fselect sf-dd-toggle" t-on-click="onToggleCategoryFilterDropdown">
                    <span><t t-esc="selectedCategoryFilterLabel"/></span>
                </button>
                <t t-if="state.showCategoryFilterDropdown">
                    <div class="sf-dd-panel sf-dd-panel-narrow" t-on-click.stop="() => {}">
                        <div class="sf-dd-list">
                            <div class="sf-dd-item" t-att-class="!state.filterCategory ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectCategoryFilter('')">All Categories</div>
                            <t t-foreach="state.categories" t-as="c" t-key="c.id">
                                <div class="sf-dd-item" t-att-class="this.isCategoryFilterSelected(c.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectCategoryFilter(c.id)"><t t-esc="c.name"/></div>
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
            <button class="sf-morefilter-btn" type="button" t-on-click="onOpenMoreFilters">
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
                    <thead>
                        <tr class="sf-col-row">
                            <th class="sf-th-chk"><input type="checkbox" t-ref="selectAllChk" t-att-checked="isAllPagedSelected" t-on-change="onToggleSelectAll"/></th>
                            <th style="cursor:pointer;" t-on-click="onSort">Part Name<t t-if="state.sortAsc"> &#8743;</t><t t-if="!state.sortAsc"> &#8744;</t></th>
                            <th>Part Category</th>
                            <th>Part #</th>
                            <th>Assigned Assets</th>
                            <th>Warehouse Location</th>
                            <th>Quantity</th>
                            <th>Vendor</th>
                            <th>Avg. Cost/unit</th>
                            <th style="width:56px;padding-right:14px;"></th>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="paged.length === 0">
                            <tr>
                                <td colspan="10">
                                    <div style="text-align:center;padding:48px 0;font-weight:600;color:#333;">No Parts</div>
                                </td>
                            </tr>
                        </t>
                        <t t-foreach="paged" t-as="r" t-key="r.id">
                            <tr class="sf-row" t-att-class="r.id === state.detailSelectedId ? 'sf-row-selected' : ''" t-on-click="() => this.onSelectRow(r.id)">
                                <td class="sf-td-chk">
                                    <input type="checkbox" t-att-checked="isRowSelected(r.id)" t-on-click.stop="() => {}" t-on-change="(ev) => this.onToggleRowSelect(r.id, ev)"/>
                                </td>
                                <td style="font-weight:500;"><t t-esc="r.name"/></td>
                                <td>
                                    <t t-if="r.category_name">
                                        <span class="sf-badge sf-badge-info"><t t-esc="r.category_name"/></span>
                                    </t>
                                    <t t-else="">-</t>
                                </td>
                                <td><t t-esc="r.default_code || '-'"/></td>
                                <td><t t-esc="r.assigned_vehicle_name || '-'"/></td>
                                <td><t t-esc="r.warehouse_location_display"/></td>
                                <td><t t-esc="r.sf_quantity || '-'"/></td>
                                <td><t t-esc="r.sf_vendor || '-'"/></td>
                                <td><t t-esc="r.avg_cost_display"/></td>
                                <td style="text-align:right;padding-right:14px;" t-on-click.stop="() => {}">
                                    <span class="sf-morebtn" t-on-click="(ev) => this.onToggleRowMenu(r.id, ev)">&#8942;</span>
                                </td>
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
                <span class="sf-log-detail-title">Part Details</span>
                <div class="sf-log-detail-actions">
                    <span class="sf-log-detail-icon-btn sf-icon-btn-boxed" title="Add Batch" t-on-click="() => this.onOpenAddBatchModal(state.detail.id)">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="M3.27 6.96 12 12.01l8.73-5.05"/><path d="M12 22.08V12"/></svg>
                    </span>
                    <span class="sf-log-detail-icon-btn" title="Edit" t-on-click="() => this.onOpenEditPartModal(state.detail.id)">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                    </span>
                    <span class="sf-log-detail-icon-btn" title="Delete" t-on-click="() => this.onOpenSingleDeleteConfirm(state.detail.id)">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                    </span>
                    <span class="sf-log-detail-icon-btn" title="Close" t-on-click="onCloseDetail">&#10005;</span>
                </div>
            </div>
            <div class="sf-log-detail-veh">
                <span class="sf-asset-avatar sf-log-detail-avatar">
                    <img src="/simply_fleet/static/src/img/part_placeholder.jpg" style="width:100%;height:100%;object-fit:cover;border-radius:50%;"/>
                </span>
                <div>
                    <a class="sf-log-detail-veh-link" t-on-click="() => this.onOpenEditPartModal(state.detail.id)"><t t-esc="state.detail.name"/></a>
                    <div class="sf-log-detail-oos" style="color:#6c757d;">Available Quantity: <t t-esc="state.detail.totalQuantity"/></div>
                </div>
            </div>
            <div class="sf-log-detail-body">
                <div class="sf-log-detail-section-title">Batches</div>
                <t t-if="state.detail.batches.length === 0">
                    <div class="sf-notes-empty">No Batches</div>
                </t>
                <t t-foreach="state.detail.batches" t-as="b" t-key="b.id">
                    <div class="sf-log-detail-task-card">
                        <div style="display:flex;align-items:flex-start;justify-content:space-between;">
                            <div class="sf-log-detail-row" style="flex:1 1 auto;">
                                <div class="sf-log-detail-cell">
                                    <div class="sf-log-detail-label">Batch ID</div>
                                    <div class="sf-log-detail-value"><t t-esc="b.name"/></div>
                                </div>
                                <div class="sf-log-detail-cell">
                                    <div class="sf-log-detail-label">Location</div>
                                    <div class="sf-log-detail-value"><t t-esc="b.location || '-'"/></div>
                                </div>
                            </div>
                            <div class="sf-log-detail-actions" style="gap:10px;">
                                <span class="sf-log-detail-icon-btn" title="Edit Batch" t-on-click="() => this.onOpenEditBatchModal(b.id)">
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                                </span>
                                <span class="sf-log-detail-icon-btn" title="Delete Batch" t-on-click="() => this.onOpenDeleteBatchConfirm(b.id)">
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                                </span>
                            </div>
                        </div>
                        <div class="sf-log-detail-row" style="margin-top:8px;">
                            <div class="sf-log-detail-cell">
                                <div class="sf-log-detail-label">Available Quantity</div>
                                <div class="sf-log-detail-value">
                                    <a class="sf-explore-link" t-on-click="() => this.onOpenUpdateQuantityModal(b.id)"><t t-esc="b.quantity"/></a>
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="cursor:pointer;vertical-align:-1px;" t-on-click="() => this.onOpenUpdateQuantityModal(b.id)"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                                </div>
                            </div>
                            <div class="sf-log-detail-cell">
                                <div class="sf-log-detail-label">Cost/unit</div>
                                <div class="sf-log-detail-value"><t t-esc="b.costDisplay"/></div>
                            </div>
                        </div>
                        <t t-if="b.showDetails">
                            <div class="sf-log-detail-row" style="margin-top:8px;">
                                <div class="sf-log-detail-cell">
                                    <div class="sf-log-detail-label">Purchase Quantity</div>
                                    <div class="sf-log-detail-value"><t t-esc="b.purchase_quantity || '-'"/></div>
                                </div>
                                <div class="sf-log-detail-cell">
                                    <div class="sf-log-detail-label">Purchase Cost</div>
                                    <div class="sf-log-detail-value"><t t-esc="b.purchaseCostDisplay"/></div>
                                </div>
                            </div>
                            <div class="sf-log-detail-row" style="margin-top:8px;">
                                <div class="sf-log-detail-cell">
                                    <div class="sf-log-detail-label">Rack #</div>
                                    <div class="sf-log-detail-value"><t t-esc="b.rack_no || '-'"/></div>
                                </div>
                                <div class="sf-log-detail-cell">
                                    <div class="sf-log-detail-label">Purchase Date</div>
                                    <div class="sf-log-detail-value"><t t-esc="b.purchaseDateDisplay"/></div>
                                </div>
                            </div>
                            <t t-if="b.custom_field_ids.length">
                                <div class="sf-log-detail-field" style="margin-top:8px;">
                                    <div class="sf-log-detail-label">Custom Fields</div>
                                    <div class="sf-log-detail-value"><t t-esc="b.custom_field_ids.length"/> field<t t-if="b.custom_field_ids.length !== 1">s</t> added</div>
                                </div>
                            </t>
                        </t>
                        <a class="sf-explore-link" style="display:inline-block;margin-top:8px;" t-on-click="() => this.onToggleBatchDetails(b.id)"><t t-esc="b.showDetails ? 'Hide Details' : 'Show Details'"/></a>
                    </div>
                </t>
            </div>
        </div>
        </t>
        </div>
    </div>

    <!-- Row action menu — rendered fixed-position at the page root so it
         escapes the table's overflow:auto clipping instead of being cut off. -->
    <t t-if="state.openRowMenuId">
        <div class="sf-log-detail-more-menu" t-att-style="'position:fixed;right:auto;width:110px;top:' + state.rowMenuPos.top + 'px;left:' + state.rowMenuPos.left + 'px;'" t-on-click.stop="() => {}">
            <div class="sf-log-detail-more-item" t-on-click="() => this.onOpenAddBatchModal(state.openRowMenuId)">Add Batch</div>
            <div class="sf-log-detail-more-item" t-on-click="() => this.onOpenEditPartModal(state.openRowMenuId)">Edit Part</div>
            <div class="sf-log-detail-more-item" t-on-click="() => this.onOpenSingleDeleteConfirm(state.openRowMenuId)">Delete Part</div>
        </div>
    </t>

    <!-- ═══════════════ ADD / EDIT PART MODAL ═══════════════ -->
    <t t-if="state.showPartModal">
        <!-- MOBILE: full-screen native-style Add/Edit Part page, matching
             the reference app exactly (big Add Image box, "Select"/"Assign"
             link rows instead of chevron dropdowns, sticky Cancel/Save
             footer). Shares all state/handlers with the desktop modal
             below — only the top identity section (photo through Assigned
             Assets) is re-laid-out; the Add Batch toggle + batch body
             underneath reuse the desktop fields as-is since they already
             stack fine full-width and weren't part of the captured
             reference screen. -->
        <div class="sf-mob-only sf-add-part-mob-page">
            <div class="sf-hdr">
                <button type="button" class="sf-mob-back-btn" t-on-click="onClosePartModal" aria-label="Back">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
                </button>
                <div class="sf-title-wrap">
                    <span class="sf-title"><t t-esc="state.partModalBatchOnly ? (state.batchEditId ? 'Edit Batch' : 'Add Batch') : (state.newPart.id ? 'Edit Part' : 'Add Part')"/></span>
                </div>
            </div>
            <div class="sf-add-part-mob-scroll">
                <t t-if="!state.partModalBatchOnly">
                <div class="sf-add-part-mob-image-box" t-on-click="onClickPartPhoto">
                    <t t-if="state.newPart.photo">
                        <img t-att-src="state.newPart.photo" class="sf-add-part-mob-image-preview"/>
                    </t>
                    <t t-else="">
                        <span class="sf-add-part-mob-image-plus">+</span><span>Add Image</span>
                    </t>
                </div>

                <div class="sf-tpl-select-wrap sf-part-category-wrap">
                    <button type="button" class="sf-add-part-mob-link-row" t-on-click="onTogglePartCategoryDropdown">
                        <span><t t-esc="state.newPart.category_name || 'Part Category'"/></span>
                        <span class="sf-explore-link">Select</span>
                    </button>
                    <t t-if="state.showPartCategoryDropdown">
                        <div class="sf-tpl-dropdown">
                            <div class="sf-tpl-dropdown-item sf-tpl-create-item" t-on-click="onOpenAddCategoryModal">Create a new Part Category</div>
                            <t t-if="state.categories.length === 0">
                                <div class="sf-tpl-dropdown-empty">No options</div>
                            </t>
                            <t t-foreach="state.categories" t-as="cat" t-key="cat.id">
                                <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectPartCategory(cat)">
                                    <span><t t-esc="cat.name"/></span>
                                    <svg class="sf-dd-item-edit-icon" t-on-click.stop="() => this.onOpenEditCategory(cat)" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                                </div>
                            </t>
                        </div>
                    </t>
                </div>

                <div t-attf-class="sf-form-field{{ state.attemptedSavePart and !state.newPart.name ? ' sf-input-invalid' : '' }}">
                    <label class="sf-form-label">Part Name</label>
                    <input class="sf-form-input" type="text" placeholder="Part Name" t-att-value="state.newPart.name" t-on-input="(ev) => state.newPart.name = ev.target.value"/>
                    <t t-if="state.attemptedSavePart and !state.newPart.name">
                        <div class="sf-required-msg">This is required</div>
                    </t>
                </div>

                <div class="sf-form-field">
                    <label class="sf-form-label">Part Number</label>
                    <input class="sf-form-input" type="text" placeholder="Part Number" t-att-value="state.newPart.default_code" t-on-input="(ev) => state.newPart.default_code = ev.target.value"/>
                </div>

                <div class="sf-form-field">
                    <label class="sf-form-label">UPC/Barcode</label>
                    <div class="sf-input-suffix-wrap">
                        <input class="sf-form-input" type="text" placeholder="UPC/Barcode" t-att-value="state.newPart.barcode" t-on-input="(ev) => state.newPart.barcode = ev.target.value"/>
                        <button type="button" class="sf-input-suffix sf-add-part-mob-barcode-btn" t-on-click.stop="onClickScanBarcode" aria-label="Scan Barcode">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M3 7V4a1 1 0 0 1 1-1h3"/>
                                <path d="M17 3h3a1 1 0 0 1 1 1v3"/>
                                <path d="M21 17v3a1 1 0 0 1-1 1h-3"/>
                                <path d="M7 21H4a1 1 0 0 1-1-1v-3"/>
                                <line x1="8" y1="8" x2="8" y2="16"/>
                                <line x1="11" y1="8" x2="11" y2="16"/>
                                <line x1="14" y1="8" x2="14" y2="16"/>
                                <line x1="17" y1="8" x2="17" y2="16"/>
                            </svg>
                        </button>
                    </div>
                </div>

                <div class="sf-form-field">
                    <label class="sf-form-label">Notes</label>
                    <input class="sf-form-input" type="text" placeholder="Notes" t-att-value="state.newPart.notes" t-on-input="(ev) => state.newPart.notes = ev.target.value"/>
                </div>

                <div class="sf-add-part-mob-assign-card">
                    <span class="sf-add-part-mob-assign-icon">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                    </span>
                    <div class="sf-add-part-mob-assign-text">
                        <div><t t-esc="assignedAssetName === 'Assigned to all assets' ? 'Assigned to no specific vehicle' : assignedAssetName"/></div>
                        <div class="sf-add-part-mob-assign-sub">(Will be available for all vehicles)</div>
                    </div>
                    <span class="sf-explore-link" t-on-click="onToggleAssignedAssetsDropdown">Assign</span>
                    <t t-if="state.showAssignedAssetsDropdown">
                        <div class="sf-tpl-dropdown" style="position:absolute;top:100%;left:0;width:100%;z-index:1031;">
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

                <div class="sf-add-part-batch-row">
                    <a class="sf-tpl-new-task-link sf-add-part-batch-link" t-on-click="onToggleAddPartBatch">
                        <svg t-att-class="state.showAddPartBatch ? 'sf-tpl-lib-group-arrow sf-tpl-lib-group-arrow-open' : 'sf-tpl-lib-group-arrow'" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg>
                        <span class="sf-add-part-batch-title">Add Batch</span>
                        <span class="sf-add-part-batch-sub">(I have this part in stock)</span>
                    </a>
                </div>
                </t>
                <t t-else="">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Part Name</label>
                        <div class="sf-log-detail-value"><t t-esc="state.newPart.name"/></div>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Part #</label>
                        <div class="sf-log-detail-value"><t t-esc="state.newPart.default_code || '-'"/></div>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">UPC/Barcode</label>
                        <div class="sf-log-detail-value"><t t-esc="state.newPart.barcode || '-'"/></div>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Notes</label>
                        <div class="sf-log-detail-value"><t t-esc="state.newPart.notes || '-'"/></div>
                    </div>
                </t>

                <t t-if="state.partModalBatchOnly or state.showAddPartBatch">
                    <div class="sf-add-part-batch-body">
                        <t t-if="!state.partModalBatchOnly">
                        <div class="sf-add-part-batch-hint">Add batch details if you already have this part in stock. This will create an inventory entry with the purchase and location information below.</div>
                        </t>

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
                                    <button type="button" t-attf-class="sf-form-select sf-tpl-select-btn{{ state.attemptedSaveBatch and !state.newPart.batch.locationName ? ' sf-input-invalid' : '' }}" t-on-click="onToggleBatchLocationDropdown">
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
                                <t t-if="state.attemptedSaveBatch and !state.newPart.batch.locationName">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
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
                                <input t-attf-class="sf-form-input{{ state.attemptedSaveBatch and !state.newPart.batch.quantity ? ' sf-input-invalid' : '' }}" type="number" placeholder="Purchase Quantity" t-att-value="state.newPart.batch.quantity" t-on-input="onBatchQuantityInput"/>
                                <t t-if="state.attemptedSaveBatch and !state.newPart.batch.quantity">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Cost/unit</label>
                                <input class="sf-form-input" type="number" placeholder="Cost/unit" t-att-value="state.newPart.batch.costPerUnit" t-on-input="onBatchCostPerUnitInput"/>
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
            <div class="sf-add-part-mob-footer">
                <button type="button" class="sf-cancel-btn" style="flex:1;" t-on-click="onClosePartModal">Cancel</button>
                <button type="button" class="sf-save-btn" style="flex:1;" t-att-disabled="!state.partModalBatchOnly and !state.newPart.name" t-on-click="onSavePart">Save</button>
            </div>
        </div>

        <div class="sf-desktop-only sf-tpl-modal-overlay">
            <div class="sf-add-part-modal">
                <div class="sf-task-modal-hdr">
                    <span><t t-esc="state.partModalBatchOnly ? (state.batchEditId ? 'Edit Batch' : 'Add Batch') : (state.newPart.id ? 'Edit Part' : 'Add Part')"/></span>
                    <button class="sf-mf-close" t-on-click="onClosePartModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <t t-if="state.partModalBatchOnly">
                    <div class="sf-add-part-body">
                    <div class="sf-add-part-photo">
                        <div class="sf-add-part-photo-circle">
                            <t t-if="state.newPart.photo">
                                <img t-att-src="state.newPart.photo" class="sf-add-part-photo-img"/>
                            </t>
                            <t t-else="">
                                <img src="/simply_fleet/static/src/img/part_placeholder.jpg" class="sf-add-part-photo-img"/>
                            </t>
                        </div>
                    </div>
                    <div class="sf-add-part-fields">
                        <div class="sf-form-field">
                            <label class="sf-form-label">Part Name</label>
                            <div class="sf-log-detail-value"><t t-esc="state.newPart.name"/></div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Part #</label>
                            <div class="sf-log-detail-value"><t t-esc="state.newPart.default_code || '-'"/></div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">UPC/Barcode</label>
                            <div class="sf-log-detail-value"><t t-esc="state.newPart.barcode || '-'"/></div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Notes</label>
                            <div class="sf-log-detail-value"><t t-esc="state.newPart.notes || '-'"/></div>
                        </div>
                    </div>
                    </div>
                    </t>
                    <t t-else="">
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
                                        <t t-if="state.categories.length === 0">
                                            <div class="sf-tpl-dropdown-empty">No options</div>
                                        </t>
                                        <t t-foreach="state.categories" t-as="cat" t-key="cat.id">
                                            <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectPartCategory(cat)">
                                                <span><t t-esc="cat.name"/></span>
                                                <svg class="sf-dd-item-edit-icon" t-on-click.stop="() => this.onOpenEditCategory(cat)" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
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
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Part #</label>
                            <input class="sf-form-input" type="text" placeholder="Part #" t-att-value="state.newPart.default_code" t-on-input="(ev) => state.newPart.default_code = ev.target.value"/>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">UPC/Barcode</label>
                            <input class="sf-form-input" type="text" placeholder="UPC/Barcode" t-att-value="state.newPart.barcode" t-on-input="(ev) => state.newPart.barcode = ev.target.value"/>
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
                            <input class="sf-form-input" type="text" placeholder="Notes" t-att-value="state.newPart.notes" t-on-input="(ev) => state.newPart.notes = ev.target.value"/>
                        </div>
                    </div>
                    </div>
                    </t>
                    <t t-if="state.partModalBatchOnly or !state.newPart.id">
                    <t t-if="!state.partModalBatchOnly">
                    <div class="sf-add-part-batch-row">
                        <a class="sf-tpl-new-task-link sf-add-part-batch-link" t-on-click="onToggleAddPartBatch">
                            <svg t-att-class="state.showAddPartBatch ? 'sf-tpl-lib-group-arrow sf-tpl-lib-group-arrow-open' : 'sf-tpl-lib-group-arrow'" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg>
                            <span class="sf-add-part-batch-title">Add Batch</span>
                            <span class="sf-add-part-batch-sub">(I have this part in stock)</span>
                        </a>
                    </div>
                    </t>
                    <t t-if="state.partModalBatchOnly or state.showAddPartBatch">
                        <div class="sf-add-part-batch-body">
                            <t t-if="!state.partModalBatchOnly">
                            <div class="sf-add-part-batch-hint">Add batch details if you already have this part in stock. This will create an inventory entry with the purchase and location information below.</div>
                            </t>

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
                                        <button type="button" t-attf-class="sf-form-select sf-tpl-select-btn{{ state.attemptedSaveBatch and !state.newPart.batch.locationName ? ' sf-input-invalid' : '' }}" t-on-click="onToggleBatchLocationDropdown">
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
                                    <t t-if="state.attemptedSaveBatch and !state.newPart.batch.locationName">
                                        <div class="sf-required-msg">This is required</div>
                                    </t>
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
                                    <input t-attf-class="sf-form-input{{ state.attemptedSaveBatch and !state.newPart.batch.quantity ? ' sf-input-invalid' : '' }}" type="number" placeholder="Purchase Quantity" t-att-value="state.newPart.batch.quantity" t-on-input="onBatchQuantityInput"/>
                                    <t t-if="state.attemptedSaveBatch and !state.newPart.batch.quantity">
                                        <div class="sf-required-msg">This is required</div>
                                    </t>
                                </div>
                                <div class="sf-form-field">
                                    <label class="sf-form-label">Cost/unit</label>
                                    <input class="sf-form-input" type="number" placeholder="Cost/unit" t-att-value="state.newPart.batch.costPerUnit" t-on-input="onBatchCostPerUnitInput"/>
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
                    </t>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSavePart">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ UPDATE QUANTITY MODAL ═══════════════ -->
    <t t-if="state.showUpdateQtyModal">
        <div class="sf-tpl-modal-overlay">
            <div class="sf-add-part-modal">
                <div class="sf-task-modal-hdr">
                    <span>Update Quantity</span>
                    <button class="sf-mf-close" t-on-click="onCloseUpdateQuantityModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-add-part-body">
                    <div class="sf-add-part-photo">
                        <div class="sf-add-part-photo-circle">
                            <img src="/simply_fleet/static/src/img/part_placeholder.jpg" class="sf-add-part-photo-img"/>
                        </div>
                    </div>
                    <div class="sf-add-part-fields">
                        <div class="sf-form-field">
                            <label class="sf-form-label">Part Name</label>
                            <div class="sf-log-detail-value"><t t-esc="state.qtyUpdate.partName"/></div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">UPC/Barcode</label>
                            <div class="sf-log-detail-value"><t t-esc="state.qtyUpdate.partBarcode || '-'"/></div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Notes</label>
                            <div class="sf-log-detail-value"><t t-esc="state.qtyUpdate.partNotes || '-'"/></div>
                        </div>
                    </div>
                    </div>
                    <div class="sf-batch-row">
                        <div class="sf-form-field">
                            <label class="sf-form-label">Available Quantity</label>
                            <div class="sf-log-detail-value"><t t-esc="state.qtyUpdate.available"/></div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Quantity Change</label>
                            <input t-attf-class="sf-form-input{{ state.attemptedSaveQtyUpdate and !state.qtyUpdate.change ? ' sf-input-invalid' : '' }}" type="number" placeholder="Quantity Change" t-att-value="state.qtyUpdate.change" t-on-input="(ev) => state.qtyUpdate.change = ev.target.value"/>
                            <t t-if="state.attemptedSaveQtyUpdate and !state.qtyUpdate.change">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">New Quantity</label>
                            <div class="sf-log-detail-value"><t t-esc="newQuantityDisplay"/></div>
                        </div>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Reason for Quantity Change</label>
                        <select t-attf-class="sf-form-select{{ state.attemptedSaveQtyUpdate and !state.qtyUpdate.reason ? ' sf-input-invalid' : '' }}" t-on-change="(ev) => state.qtyUpdate.reason = ev.target.value">
                            <option value="" t-att-selected="state.qtyUpdate.reason === ''">Reason for Quantity Change</option>
                            <option value="consumed" t-att-selected="state.qtyUpdate.reason === 'consumed'">Consumed</option>
                            <option value="damaged" t-att-selected="state.qtyUpdate.reason === 'damaged'">Damaged</option>
                            <option value="stolen" t-att-selected="state.qtyUpdate.reason === 'stolen'">Stolen</option>
                            <option value="returned" t-att-selected="state.qtyUpdate.reason === 'returned'">Returned</option>
                            <option value="sold" t-att-selected="state.qtyUpdate.reason === 'sold'">Sold</option>
                            <option value="correction" t-att-selected="state.qtyUpdate.reason === 'correction'">Stock Reconciliation</option>
                        </select>
                        <t t-if="state.attemptedSaveQtyUpdate and !state.qtyUpdate.reason">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Notes</label>
                        <input class="sf-form-input" type="text" placeholder="Notes" t-att-value="state.qtyUpdate.notes" t-on-input="(ev) => state.qtyUpdate.notes = ev.target.value"/>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveUpdateQuantity">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ ADD PART CATEGORY MODAL (nested) ═══════════════ -->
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

    <!-- ═══════════════ EDIT PART CATEGORY MODAL (nested) ═══════════════ -->
    <t t-if="state.showEditCategoryModal">
        <div class="sf-tpl-modal-overlay">
            <div class="sf-add-category-modal">
                <div class="sf-task-modal-hdr">
                    <span>Edit Part Category</span>
                    <button class="sf-mf-close" t-on-click="onCloseEditCategory">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Part Category</label>
                        <input class="sf-form-input" type="text" placeholder="Part Category" t-att-value="state.editCategoryName" t-on-input="(ev) => state.editCategoryName = ev.target.value"/>
                    </div>
                    <t t-if="state.showDeleteCategoryConfirm">
                        <div class="sf-inline-delete-confirm">
                            <div class="sf-inline-delete-confirm-text">Are you sure you want to delete this part category?</div>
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

    <!-- ═══════════════ ADD BATCH LOCATION MODAL (nested) ═══════════════ -->
    <t t-if="state.showAddBatchLocationModal">
        <div class="sf-tpl-modal-overlay">
            <div class="sf-add-category-modal">
                <div class="sf-task-modal-hdr">
                    <span>Add Warehouse Location</span>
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

    <!-- ═══════════════ DELETE CONFIRM MODAL (single record) ═══════════════ -->
    <t t-if="state.showDeleteConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseSingleDeleteConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseSingleDeleteConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Are you sure you want to delete this part? All the corresponding batches and transactions for this part will also be deleted.
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseSingleDeleteConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmSingleDelete">Yes</button>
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
                    Are you sure you want to delete the selected parts? All the corresponding batches and transactions for these parts will also be deleted.
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteSelectedConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteSelected">Yes</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ DELETE CONFIRM MODAL (batch) ═══════════════ -->
    <t t-if="state.showDeleteBatchConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteBatchConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseDeleteBatchConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Are you sure you want to delete this batch? All the corresponding transactions will also be deleted.
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteBatchConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteBatch">Yes</button>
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

                        <t t-if="state.moreFilterCategory === 'UPC/Barcode'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-barcode" t-att-checked="state.mf.barcodeOp === op.value" t-on-change="() => this.onMfField('barcodeOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.barcodeOp)" t-att-value="state.mf.barcodeValue" t-on-input="(ev) => this.onMfField('barcodeValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Warehouse Location'">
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

                        <t t-if="state.moreFilterCategory === 'Purchase Date'">
                            <select class="sf-mf-select" t-on-change="(ev) => this.onMfDatePreset('purchase', ev)">
                                <t t-foreach="dateBucketPresets" t-as="p" t-key="p">
                                    <option t-att-value="p" t-att-selected="p === state.mf.purchasePreset"><t t-esc="p"/></option>
                                </t>
                            </select>
                            <div class="sf-mf-cal-row">
                                <input class="sf-mf-input" type="date" t-att-value="state.mf.purchaseFrom" t-on-change="(ev) => this.onMfDateInput('purchase', 'purchaseFrom', ev.target.value)"/>
                                <input class="sf-mf-input" type="date" t-att-value="state.mf.purchaseTo" t-on-change="(ev) => this.onMfDateInput('purchase', 'purchaseTo', ev.target.value)"/>
                            </div>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Available Quantity'">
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

                        <t t-if="state.moreFilterCategory === 'Store Room'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-store" t-att-checked="state.mf.storeOp === op.value" t-on-change="() => this.onMfField('storeOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.storeOp)" t-att-value="state.mf.storeValue" t-on-input="(ev) => this.onMfField('storeValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Custom Fields'">
                            <div class="sf-mf-radio-group">
                                <label class="sf-mf-radio-row">
                                    <input type="radio" checked="checked" disabled="disabled"/>
                                    Contains
                                </label>
                            </div>
                            <input class="sf-mf-input" type="text" placeholder="Contains" t-att-value="state.mf.customValue" t-on-input="(ev) => this.onMfField('customValue', ev.target.value)"/>
                        </t>
                    </div>
                </div>
                <div class="sf-mf-footer">
                    <button class="sf-mf-apply-btn" t-on-click="onCloseMoreFilters">Apply</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ SCAN BARCODE (full-screen camera view, reuses the
         same architecture as the Vehicle form's Scan VIN overlay — real
         camera feed + flashlight toggle, no decoding library wired up) ═══ -->
    <t t-if="state.showBarcodeScanner">
        <div class="sf-vin-scan-overlay">
            <div class="sf-vin-scan-header">
                <button type="button" class="sf-vin-scan-back" t-on-click="onCloseBarcodeScanner" aria-label="Back">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
                </button>
                <span class="sf-vin-scan-title">Scan Barcode</span>
            </div>
            <div class="sf-vin-scan-video-wrap">
                <video t-ref="barcodeVideoEl" class="sf-vin-scan-video" autoplay="autoplay" playsinline="playsinline" muted="muted"></video>
                <div class="sf-vin-scan-frame">
                    <span class="sf-vin-scan-line"></span>
                </div>
            </div>
            <div class="sf-vin-scan-footer">
                <button type="button" class="sf-vin-scan-torch" t-att-class="state.barcodeTorchOn ? 'sf-vin-scan-torch-on' : ''" t-on-click="onToggleBarcodeTorch" aria-label="Toggle flashlight">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 3 14h7l-1 8 10-12h-7l1-8z"/></svg>
                </button>
            </div>
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.selectAllRef = useRef("selectAllChk");
        this.partPhotoInputRef = useRef("partPhotoInput");
        this.batchAttachmentInputRef = useRef("batchAttachmentInput");
        this.mobileListRef = useRef("mobilePartList");
        this.barcodeVideoRef = useRef("barcodeVideoEl");
        this._barcodeStream = null;
        useEffect(
            () => {
                if (this.barcodeVideoRef.el && this._barcodeStream) {
                    this.barcodeVideoRef.el.srcObject = this._barcodeStream;
                }
            },
            () => [this.state.showBarcodeScanner, this.barcodeVideoRef.el]
        );
        onWillUnmount(() => {
            if (this._barcodeStream) {
                this._barcodeStream.getTracks().forEach((t) => t.stop());
                this._barcodeStream = null;
            }
        });
        useExternalListener(window, "click", (ev) => this.onGlobalDropdownClick(ev));

        /* Mobile bottom-sheet drag (vehicle/category picker) — imperative,
           not state-driven, so dragging stays smooth (no re-render per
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
                this.state.showVehicleFilterDropdown = false;
                this.state.showCategoryFilterDropdown = false;
                this.state.dropdownExpanded = false;
            } else {
                this.state.dropdownExpanded = h > vh * 0.72;
            }
        };

        this.state = useState({
            loading: true,
            entries: [],
            categories: [],
            vehicles: [],
            keyword: "",
            filterCategory: "",
            filterVehicle: "",
            vehicleFilterSearchText: "",
            categoryFilterSearchText: "",
            showBarcodeScanner: false,
            barcodeTorchOn: false,
            dropdownExpanded: false,
            mobileVisibleCount: MOBILE_PAGE_CHUNK,
            page: 1,
            pageSize: 10,
            sortAsc: true,
            selectedIds: [],
            showDeleteSelectedConfirm: false,
            showDeleteConfirm: false,
            deleteTargetId: false,
            openRowMenuId: false,
            rowMenuPos: { top: 0, left: 0 },

            detail: null,
            detailSelectedId: false,

            showCategoryFilterDropdown: false,
            showVehicleFilterDropdown: false,

            showPartModal: false,
            partModalBatchOnly: false,
            batchEditId: false,
            attemptedSavePart: false,
            attemptedSaveBatch: false,
            newPart: this._blankPart(),
            showPartCategoryDropdown: false,
            showAssignedAssetsDropdown: false,
            showAddPartBatch: false,
            batchLocations: [],
            showBatchLocationDropdown: false,
            showAddBatchLocationModal: false,
            newBatchLocationName: "",
            purchaseDateCalendarMonth: new Date(),
            showPurchaseDateCalendar: false,

            showUpdateQtyModal: false,
            attemptedSaveQtyUpdate: false,
            qtyUpdate: { batchId: false, partName: "", partBarcode: "", partNotes: "", available: 0, change: "", reason: "", notes: "" },

            showDeleteBatchConfirm: false,
            deleteBatchTargetId: false,

            showAddCategoryModal: false,
            newCategoryName: "",
            showEditCategoryModal: false,
            editCategoryId: false,
            editCategoryName: "",
            showDeleteCategoryConfirm: false,

            showMoreFilters: false,
            moreFilterCategory: "Part Name",
            mf: {
                nameOp: "is", nameValue: "",
                codeOp: "is", codeValue: "",
                barcodeOp: "is", barcodeValue: "",
                locOp: "is", locValue: "",
                purchasePreset: "All Time", purchaseFrom: "", purchaseTo: "",
                qtyOp: "gt", qtyValue: "", qtyFrom: "", qtyTo: "",
                vendorOp: "is", vendorValue: "",
                batchOp: "is", batchValue: "",
                storeOp: "is", storeValue: "",
                customValue: "",
            },
        });

        onMounted(async () => {
            await this._load();
            const scrollEl = this.mobileListRef.el;
            if (scrollEl) scrollEl.addEventListener("scroll", () => this._onMobileListScroll(scrollEl));
        });
    }

    /* ── Data loading ─────────────────────────────────────────── */
    async _load() {
        this.state.loading = true;
        try {
            const [records, categories, vehicles] = await Promise.all([
                this.orm.searchRead(
                    "product.product",
                    [],
                    ["id", "name", "categ_id", "default_code", "barcode", "sf_warehouse_location", "sf_location_count", "sf_vendor", "sf_quantity", "sf_avg_cost_per_unit", "sf_assigned_vehicle_id", "sf_last_purchase_date"],
                    { limit: 0 }
                ),
                this.orm.searchRead("product.category", [["name", "not in", ["All", "Expenses", "Saleable"]]], ["id", "name"], { limit: 200 }),
                this.orm.searchRead("simply.fleet.vehicle", [], ["id", "name", "state"], { limit: 0, context: { active_test: false } }),
            ]);

            this.state.categories = categories;
            this.state.vehicles = vehicles;

            const locRecs = await this.orm.searchRead("simply.fleet.part.batch", [["location", "!=", false]], ["location"], { limit: 0 });
            const distinctLocs = [...new Set(locRecs.map(l => l.location).filter(Boolean))].sort();
            this.state.batchLocations = distinctLocs.map(name => ({ id: name, name }));

            this.state.entries = records.map(r => {
                const categName = Array.isArray(r.categ_id) ? r.categ_id[1] : "";
                return {
                    ...r,
                    category_id_val: Array.isArray(r.categ_id) ? r.categ_id[0] : false,
                    category_name: EXCLUDED_CATEG_NAMES.has(categName) ? "" : categName,
                    assigned_vehicle_id_val: Array.isArray(r.sf_assigned_vehicle_id) ? r.sf_assigned_vehicle_id[0] : false,
                    assigned_vehicle_name: Array.isArray(r.sf_assigned_vehicle_id) ? r.sf_assigned_vehicle_id[1] : "",
                    avg_cost_display: r.sf_avg_cost_per_unit ? r.sf_avg_cost_per_unit.toFixed(2) + " INR" : "-",
                    warehouse_location_display: r.sf_location_count > 1 ? (r.sf_location_count + " locations") : (r.sf_warehouse_location || "-"),
                };
            });
        } catch (e) { console.error("[SF Parts]", e); }
        this.state.loading = false;
    }

    /* ── Filtering / sorting / pagination ────────────────────────── */
    get filtered() {
        const kw = (this.state.keyword || "").toLowerCase().trim();
        let list = this.state.entries;
        if (this.state.filterCategory) list = list.filter(r => String(r.category_id_val) === String(this.state.filterCategory));
        if (this.state.filterVehicle) list = list.filter(r => String(r.assigned_vehicle_id_val) === String(this.state.filterVehicle));
        if (kw) {
            list = list.filter(r =>
                (r.name || "").toLowerCase().includes(kw) ||
                (r.default_code || "").toLowerCase().includes(kw) ||
                (r.sf_vendor || "").toLowerCase().includes(kw) ||
                (r.category_name || "").toLowerCase().includes(kw)
            );
        }
        list = this._applyMoreFilters(list);
        list = list.slice().sort((a, b) => (a.name || "").localeCompare(b.name || ""));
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

    onFilter(ev)   { this.state.keyword = ev.target.value; this.state.page = 1; this.state.mobileVisibleCount = MOBILE_PAGE_CHUNK; }
    onClearKeyword() { this.state.keyword = ""; this.state.page = 1; this.state.mobileVisibleCount = MOBILE_PAGE_CHUNK; }
    onSort()       { this.state.sortAsc = !this.state.sortAsc; }
    gotoPage(p)    { this.state.page = Math.max(1, Math.min(p, this.totalPages)); }
    onPageSize(ev) { this.state.pageSize = parseInt(ev.target.value) || 10; this.state.page = 1; }

    /* ── Mobile card list — infinite-scroll chunk over the same
       filtered/sorted list the desktop table paginates numerically. */
    get mobilePaged() {
        return this.filtered.slice(0, this.state.mobileVisibleCount);
    }
    _onMobileListScroll(el) {
        if (this.state.mobileVisibleCount >= this.filtered.length) return;
        const nearBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 150;
        if (nearBottom) {
            this.state.mobileVisibleCount = Math.min(
                this.state.mobileVisibleCount + MOBILE_PAGE_CHUNK,
                this.filtered.length
            );
        }
    }
    onCloseAllMobileFilterDropdowns() {
        this.state.showVehicleFilterDropdown = false;
        this.state.showCategoryFilterDropdown = false;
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
    get selectedVehicleFilterLabelMobile() {
        if (!this.state.filterVehicle) return "All vehicles";
        const v = this.state.vehicles.find(v => String(v.id) === String(this.state.filterVehicle));
        return v ? v.name : "All vehicles";
    }
    async onToggleCategoryFilterDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleFilterDropdown = false;
        this.state.showCategoryFilterDropdown = !this.state.showCategoryFilterDropdown;
        this.state.categoryFilterSearchText = "";
        if (this.state.showCategoryFilterDropdown) {
            this.state.categories = await this.orm.searchRead("product.category", [["name", "not in", ["All", "Expenses", "Saleable"]]], ["id", "name"], { limit: 200 });
        }
    }
    onToggleVehicleFilterDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showCategoryFilterDropdown = false;
        this.state.showVehicleFilterDropdown = !this.state.showVehicleFilterDropdown;
        this.state.vehicleFilterSearchText = "";
    }
    onVehicleFilterSearchInput(ev) { this.state.vehicleFilterSearchText = ev.target.value; }
    onClearVehicleFilterSearch() { this.state.vehicleFilterSearchText = ""; }
    onCategoryFilterSearchInput(ev) { this.state.categoryFilterSearchText = ev.target.value; }
    onClearCategoryFilterSearch() { this.state.categoryFilterSearchText = ""; }
    get filteredVehicleFilterOptions() {
        const kw = this.state.vehicleFilterSearchText.trim().toLowerCase();
        if (!kw) return this.state.vehicles;
        return this.state.vehicles.filter(v => (v.name || "").toLowerCase().includes(kw));
    }
    get filteredCategoryFilterOptions() {
        const kw = this.state.categoryFilterSearchText.trim().toLowerCase();
        if (!kw) return this.state.categories;
        return this.state.categories.filter(c => (c.name || "").toLowerCase().includes(kw));
    }
    vehicleStatusMeta(v) { return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active; }
    /* Scan Barcode — real camera feed + flashlight toggle, same
       architecture as the Vehicle form's Scan VIN overlay. No
       decoding library wired up yet, so this doesn't auto-fill a field. */
    async onClickScanBarcode() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            this.notification.add("Camera not available on this device", { type: "danger" });
            return;
        }
        try {
            this._barcodeStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: "environment" } },
                audio: false,
            });
        } catch (e) {
            this.notification.add("Camera access denied or unavailable", { type: "danger" });
            return;
        }
        this.state.barcodeTorchOn = false;
        this.state.showBarcodeScanner = true;
    }
    onCloseBarcodeScanner() {
        this.state.showBarcodeScanner = false;
        if (this._barcodeStream) {
            this._barcodeStream.getTracks().forEach((t) => t.stop());
            this._barcodeStream = null;
        }
    }
    async onToggleBarcodeTorch() {
        if (!this._barcodeStream) return;
        const track = this._barcodeStream.getVideoTracks()[0];
        const caps = track && track.getCapabilities ? track.getCapabilities() : {};
        if (!caps.torch) {
            this.notification.add("Flashlight not supported on this device", { type: "info" });
            return;
        }
        this.state.barcodeTorchOn = !this.state.barcodeTorchOn;
        try {
            await track.applyConstraints({ advanced: [{ torch: this.state.barcodeTorchOn }] });
        } catch (e) {
            this.state.barcodeTorchOn = !this.state.barcodeTorchOn;
        }
    }
    isCategoryFilterSelected(id) { return String(this.state.filterCategory) === String(id); }
    isVehicleFilterSelected(id)  { return String(this.state.filterVehicle) === String(id); }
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

    /* ── More Filters modal ───────────────────────────────────── */
    get moreFilterCategories() { return MORE_FILTER_CATEGORIES; }
    get dateBucketPresets()    { return DATE_PRESETS; }
    get textOps()              { return TEXT_OPS; }
    get quantityOps()          { return QUANTITY_OPS; }
    mfOpLabel(ops, value) {
        const found = ops.find(o => o.value === value);
        return found ? found.label : "";
    }
    onOpenMoreFilters()  { this.state.showMoreFilters = true; }
    onCloseMoreFilters() { this.state.showMoreFilters = false; }
    onSelectMoreFilterCategory(cat) { this.state.moreFilterCategory = cat; }
    onMfField(key, value) { this.state.mf[key] = value; this.state.page = 1; }
    /* prefix is "purchase" — sets mf[prefix+"Preset"/"From"/"To"] */
    onMfDatePreset(prefix, ev) {
        const preset = ev.target.value;
        const mf = this.state.mf;
        mf[prefix + "Preset"] = preset;
        const today = new Date();
        const toIso = (d) => d.toISOString().slice(0, 10);
        if (preset === "All Time") {
            mf[prefix + "From"] = "";
            mf[prefix + "To"] = "";
        } else if (preset === "This Month") {
            mf[prefix + "From"] = toIso(new Date(today.getFullYear(), today.getMonth(), 1));
            mf[prefix + "To"] = toIso(today);
        } else if (preset === "Last Week") {
            const start = new Date(today); start.setDate(today.getDate() - 7);
            mf[prefix + "From"] = toIso(start);
            mf[prefix + "To"] = toIso(today);
        } else if (preset === "Last Month") {
            mf[prefix + "From"] = toIso(new Date(today.getFullYear(), today.getMonth() - 1, 1));
            mf[prefix + "To"] = toIso(new Date(today.getFullYear(), today.getMonth(), 0));
        } else if (preset === "Last 30 Days") {
            const start = new Date(today); start.setDate(today.getDate() - 30);
            mf[prefix + "From"] = toIso(start);
            mf[prefix + "To"] = toIso(today);
        } else if (preset === "Last 90 Days") {
            const start = new Date(today); start.setDate(today.getDate() - 90);
            mf[prefix + "From"] = toIso(start);
            mf[prefix + "To"] = toIso(today);
        } else if (preset === "This Year") {
            mf[prefix + "From"] = toIso(new Date(today.getFullYear(), 0, 1));
            mf[prefix + "To"] = toIso(today);
        }
        this.state.page = 1;
    }
    onMfDateInput(prefix, key, value) {
        this.state.mf[key] = value;
        this.state.mf[prefix + "Preset"] = "Custom";
        this.state.page = 1;
    }
    onClearMoreFilterCategory() {
        const mf = this.state.mf;
        const cat = this.state.moreFilterCategory;
        if (cat === "Part Name") { mf.nameOp = "is"; mf.nameValue = ""; }
        else if (cat === "Part #") { mf.codeOp = "is"; mf.codeValue = ""; }
        else if (cat === "UPC/Barcode") { mf.barcodeOp = "is"; mf.barcodeValue = ""; }
        else if (cat === "Warehouse Location") { mf.locOp = "is"; mf.locValue = ""; }
        else if (cat === "Purchase Date") { mf.purchasePreset = "All Time"; mf.purchaseFrom = ""; mf.purchaseTo = ""; }
        else if (cat === "Available Quantity") { mf.qtyOp = "gt"; mf.qtyValue = ""; mf.qtyFrom = ""; mf.qtyTo = ""; }
        else if (cat === "Vendor") { mf.vendorOp = "is"; mf.vendorValue = ""; }
        else if (cat === "Batch ID") { mf.batchOp = "is"; mf.batchValue = ""; }
        else if (cat === "Store Room") { mf.storeOp = "is"; mf.storeValue = ""; }
        else if (cat === "Custom Fields") { mf.customValue = ""; }
        this.state.page = 1;
    }
    isMfCategoryActive(cat) {
        const mf = this.state.mf;
        if (cat === "Part Name") return mf.nameValue !== "";
        if (cat === "Part #") return mf.codeValue !== "";
        if (cat === "UPC/Barcode") return mf.barcodeValue !== "";
        if (cat === "Warehouse Location") return mf.locValue !== "";
        if (cat === "Purchase Date") return !!(mf.purchaseFrom || mf.purchaseTo);
        if (cat === "Available Quantity") return mf.qtyOp === "between" ? !!(mf.qtyFrom || mf.qtyTo) : mf.qtyValue !== "";
        if (cat === "Vendor") return mf.vendorValue !== "";
        if (cat === "Batch ID") return mf.batchValue !== "";
        if (cat === "Store Room") return mf.storeValue !== "";
        if (cat === "Custom Fields") return mf.customValue !== "";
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
    _matchQuantity(qty) {
        const mf = this.state.mf;
        if (mf.qtyOp === "between") {
            if (mf.qtyFrom !== "" && qty < parseFloat(mf.qtyFrom)) return false;
            if (mf.qtyTo !== "" && qty > parseFloat(mf.qtyTo)) return false;
            return true;
        }
        if (mf.qtyValue === "") return true;
        const v = parseFloat(mf.qtyValue);
        if (mf.qtyOp === "gt") return qty > v;
        if (mf.qtyOp === "lt") return qty < v;
        if (mf.qtyOp === "eq") return qty === v;
        return true;
    }
    _applyMoreFilters(list) {
        const mf = this.state.mf;
        list = list.filter(r => this._matchText(r.name, mf.nameOp, mf.nameValue));
        list = list.filter(r => this._matchText(r.default_code, mf.codeOp, mf.codeValue));
        list = list.filter(r => this._matchText(r.barcode, mf.barcodeOp, mf.barcodeValue));
        list = list.filter(r => this._matchText(r.sf_warehouse_location, mf.locOp, mf.locValue));
        list = list.filter(r => this._matchText(r.sf_vendor, mf.vendorOp, mf.vendorValue));
        list = list.filter(r => this._matchText(r.sf_warehouse_location, mf.storeOp, mf.storeValue));
        list = list.filter(r => this._matchQuantity(r.sf_quantity || 0));
        if (mf.purchaseFrom) list = list.filter(r => r.sf_last_purchase_date && r.sf_last_purchase_date >= mf.purchaseFrom);
        if (mf.purchaseTo) list = list.filter(r => r.sf_last_purchase_date && r.sf_last_purchase_date <= mf.purchaseTo);
        return list;
    }

    onGlobalDropdownClick(ev) {
        if (!ev.target.closest(".sf-dd-wrap")) {
            this.state.showCategoryFilterDropdown = false;
            this.state.showVehicleFilterDropdown = false;
        }
        if (!ev.target.closest(".sf-part-category-wrap")) {
            this.state.showPartCategoryDropdown = false;
            this.state.showAssignedAssetsDropdown = false;
            this.state.showBatchLocationDropdown = false;
        }
        if (!ev.target.closest(".sf-cal-wrap")) {
            this.state.showPurchaseDateCalendar = false;
        }
        if (this.state.openRowMenuId !== false && !ev.target.closest(".sf-morebtn") && !ev.target.closest(".sf-log-detail-more-menu")) {
            this.state.openRowMenuId = false;
        }
    }

    /* ── Row selection ────────────────────────────────────────── */
    get isAllPagedSelected() {
        return this.paged.length > 0 && this.paged.every(r => this.state.selectedIds.includes(r.id));
    }
    isRowSelected(id) { return this.state.selectedIds.includes(id); }
    onToggleSelectAll(ev) {
        if (ev.target.checked) {
            const ids = new Set(this.state.selectedIds);
            this.paged.forEach(r => ids.add(r.id));
            this.state.selectedIds = Array.from(ids);
        } else {
            const pagedIds = new Set(this.paged.map(r => r.id));
            this.state.selectedIds = this.state.selectedIds.filter(id => !pagedIds.has(id));
        }
    }
    onToggleRowSelect(id, ev) {
        if (ev.target.checked) {
            this.state.selectedIds = [...this.state.selectedIds, id];
        } else {
            this.state.selectedIds = this.state.selectedIds.filter(x => x !== id);
        }
    }
    onToggleRowMenu(id, ev) {
        if (this.state.openRowMenuId === id) {
            this.state.openRowMenuId = false;
            return;
        }
        const rect = ev.currentTarget.getBoundingClientRect();
        const menuWidth = 110;
        this.state.rowMenuPos = {
            top: rect.bottom + 4,
            left: Math.max(8, rect.right - menuWidth),
        };
        this.state.openRowMenuId = id;
    }

    /* ── Delete (single + bulk) ───────────────────────────────── */
    onOpenSingleDeleteConfirm(id) {
        this.state.openRowMenuId = false;
        this.state.deleteTargetId = id;
        this.state.showDeleteConfirm = true;
    }
    onCloseSingleDeleteConfirm() { this.state.showDeleteConfirm = false; }
    async onConfirmSingleDelete() {
        if (!this.state.deleteTargetId) { this.state.showDeleteConfirm = false; return; }
        if (this.state.detail && this.state.detail.id === this.state.deleteTargetId) this.onCloseDetail();
        await this.orm.unlink("product.product", [this.state.deleteTargetId]);
        this.state.deleteTargetId = false;
        this.state.showDeleteConfirm = false;
        await this._load();
    }
    onOpenDeleteSelectedConfirm()  { this.state.showDeleteSelectedConfirm = true; }
    onCloseDeleteSelectedConfirm() { this.state.showDeleteSelectedConfirm = false; }
    async onConfirmDeleteSelected() {
        if (!this.state.selectedIds.length) { this.state.showDeleteSelectedConfirm = false; return; }
        if (this.state.detail && this.state.selectedIds.includes(this.state.detail.id)) this.onCloseDetail();
        await this.orm.unlink("product.product", this.state.selectedIds);
        this.state.selectedIds = [];
        this.state.showDeleteSelectedConfirm = false;
        await this._load();
    }

    /* ── Add / Edit Part modal ────────────────────────────────── */
    _blankBatch() {
        return {
            purchaseDate: new Date().toISOString().slice(0, 10),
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
    _blankPart() {
        return {
            id: false, name: "", default_code: "", barcode: "", notes: "", photo: "", category_id: false, category_name: "",
            assigned_vehicle_id: false, batch: this._blankBatch(),
        };
    }
    onOpenAddPartModal() {
        this.state.newPart = this._blankPart();
        this.state.partModalBatchOnly = false;
        this.state.batchEditId = false;
        this.state.attemptedSavePart = false;
        this.state.attemptedSaveBatch = false;
        this.state.showPartCategoryDropdown = false;
        this.state.showAssignedAssetsDropdown = false;
        this.state.showAddPartBatch = false;
        this.state.showPartModal = true;
    }
    async onOpenEditPartModal(id) {
        this.state.openRowMenuId = false;
        const r = this.state.entries.find(e => e.id === id);
        if (!r) return;
        const [extra] = await this.orm.read("product.product", [id], ["description", "image_1920"]);
        this.state.newPart = {
            id: r.id,
            name: r.name || "",
            default_code: r.default_code || "",
            barcode: r.barcode || "",
            notes: (extra && extra.description) || "",
            photo: (extra && extra.image_1920) ? "data:image/png;base64," + extra.image_1920 : "",
            category_id: r.category_id_val || false,
            category_name: r.category_name || "",
            assigned_vehicle_id: r.assigned_vehicle_id_val || false,
            batch: this._blankBatch(),
        };
        this.state.partModalBatchOnly = false;
        this.state.batchEditId = false;
        this.state.attemptedSavePart = false;
        this.state.attemptedSaveBatch = false;
        this.state.showPartCategoryDropdown = false;
        this.state.showAssignedAssetsDropdown = false;
        this.state.showAddPartBatch = false;
        this.state.showPartModal = true;
    }
    onClosePartModal() { this.state.showPartModal = false; }
    onToggleAddPartBatch() { this.state.showAddPartBatch = !this.state.showAddPartBatch; }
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
    onBatchQuantityInput(ev) {
        this.state.newPart.batch.quantity = ev.target.value;
        this._recalcBatchPurchaseCost();
    }
    onBatchCostPerUnitInput(ev) {
        this.state.newPart.batch.costPerUnit = ev.target.value;
        this._recalcBatchPurchaseCost();
    }
    _recalcBatchPurchaseCost() {
        const b = this.state.newPart.batch;
        const qty = parseFloat(b.quantity) || 0;
        const cost = parseFloat(b.costPerUnit) || 0;
        b.purchaseCost = (qty && cost) ? (qty * cost).toFixed(2) : "";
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
    get purchaseDateCalendarMonthOptions() { return SF_CAL_MONTH_NAMES.map((name, i) => ({ value: i, label: name })); }
    get purchaseDateCalendarYearOptions() { return sfCalYearOptions(this.state.purchaseDateCalendarMonth.getFullYear()); }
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
    onPurchaseDateCalendarMonthSelect(ev) {
        const m = this.state.purchaseDateCalendarMonth;
        this.state.purchaseDateCalendarMonth = new Date(m.getFullYear(), parseInt(ev.target.value), 1);
    }
    onPurchaseDateCalendarYearSelect(ev) {
        const m = this.state.purchaseDateCalendarMonth;
        this.state.purchaseDateCalendarMonth = new Date(parseInt(ev.target.value), m.getMonth(), 1);
    }
    onSelectPurchaseDate(iso) {
        if (!iso) return;
        this.state.newPart.batch.purchaseDate = iso;
        this.state.showPurchaseDateCalendar = false;
    }
    _batchCreateVals(np, b, qty) {
        const costPerUnit = parseFloat(b.costPerUnit) || 0;
        return {
            location: b.locationName,
            store_room: b.storeRoom || false,
            rack_no: b.rackNo || false,
            vendor: b.vendor || false,
            quantity: qty,
            purchase_quantity: qty,
            cost_per_unit: costPerUnit,
            purchase_cost: parseFloat(b.purchaseCost) || (qty * costPerUnit),
            discount: parseFloat(b.discount) || 0,
            tax: parseFloat(b.tax) || 0,
            purchase_date: b.purchaseDate || new Date().toISOString().slice(0, 10),
            comments: b.comments || false,
        };
    }
    async _syncBatchCustomFields(batchId, customFields) {
        const existingIds = await this.orm.search("simply.fleet.part.batch.field", [["batch_id", "=", batchId]]);
        if (existingIds.length) await this.orm.unlink("simply.fleet.part.batch.field", existingIds);
        const newFields = customFields.filter(cf => cf.title).map(cf => ({ batch_id: batchId, title: cf.title, detail: cf.detail || "" }));
        if (newFields.length) await this.orm.create("simply.fleet.part.batch.field", newFields);
    }
    async onSavePart() {
        const np = this.state.newPart;
        if (this.state.partModalBatchOnly) {
            const b = np.batch;
            const qty = parseFloat(b.quantity) || 0;
            if (!qty || !b.locationName) {
                this.state.attemptedSaveBatch = true;
                return;
            }
            if (this.state.batchEditId) {
                await this.orm.write("simply.fleet.part.batch", [this.state.batchEditId], this._batchCreateVals(np, b, qty));
                await this._syncBatchCustomFields(this.state.batchEditId, b.customFields);
            } else {
                const existingBatchCount = await this.orm.searchCount("simply.fleet.part.batch", [["product_id", "=", np.id]]);
                const batchName = `${np.default_code || np.name}_${existingBatchCount + 1}`;
                const created = await this.orm.create("simply.fleet.part.batch", [{
                    product_id: np.id,
                    name: batchName,
                    ...this._batchCreateVals(np, b, qty),
                }]);
                await this._syncBatchCustomFields(created[0], b.customFields);
            }
            this.state.showPartModal = false;
            await this._load();
            if (this.state.detail && this.state.detail.id === np.id) await this.onSelectRow(np.id, true);
            return;
        }
        if (!np.name) {
            this.state.attemptedSavePart = true;
            return;
        }
        const b = np.batch;
        if (!np.id && this.state.showAddPartBatch) {
            if (!b.quantity || !b.locationName) {
                this.state.attemptedSaveBatch = true;
                return;
            }
        }
        const isNew = !np.id;
        const vals = {
            name: np.name,
            default_code: np.default_code || false,
            barcode: np.barcode || false,
            description: np.notes || false,
            image_1920: np.photo ? np.photo.split(",")[1] : false,
            categ_id: np.category_id || undefined,
            sf_assigned_vehicle_id: np.assigned_vehicle_id || false,
        };
        let resId = np.id;
        if (resId) {
            await this.orm.write("product.product", [resId], vals);
        } else {
            const created = await this.orm.create("product.product", [vals]);
            resId = created[0];
        }
        if (isNew && this.state.showAddPartBatch) {
            const qty = parseFloat(b.quantity) || 0;
            const batchName = `${np.default_code || np.name}_1`;
            const createdBatch = await this.orm.create("simply.fleet.part.batch", [{
                product_id: resId,
                name: batchName,
                ...this._batchCreateVals(np, b, qty),
            }]);
            await this._syncBatchCustomFields(createdBatch[0], b.customFields);
        }
        this.state.showPartModal = false;
        await this._load();
        if (this.state.detail && this.state.detail.id === resId) await this.onSelectRow(resId, true);
    }

    /* ── Add / Edit Batch (standalone, on an existing part) ────────── */
    async onOpenAddBatchModal(id) {
        this.state.openRowMenuId = false;
        const r = this.state.entries.find(e => e.id === id);
        if (!r) return;
        const [extra] = await this.orm.read("product.product", [id], ["description", "image_1920"]);
        this.state.newPart = {
            id: r.id,
            name: r.name || "",
            default_code: r.default_code || "",
            barcode: r.barcode || "",
            notes: (extra && extra.description) || "",
            photo: (extra && extra.image_1920) ? "data:image/png;base64," + extra.image_1920 : "",
            category_id: r.category_id_val || false,
            category_name: r.category_name || "",
            assigned_vehicle_id: r.assigned_vehicle_id_val || false,
            batch: this._blankBatch(),
        };
        this.state.partModalBatchOnly = true;
        this.state.batchEditId = false;
        this.state.attemptedSaveBatch = false;
        this.state.showPartCategoryDropdown = false;
        this.state.showAssignedAssetsDropdown = false;
        this.state.showAddPartBatch = true;
        this.state.showPartModal = true;
    }
    async onOpenEditBatchModal(batchId) {
        const [b0] = await this.orm.read("simply.fleet.part.batch", [batchId], [
            "product_id", "location", "store_room", "rack_no", "vendor",
            "purchase_quantity", "cost_per_unit", "purchase_cost", "discount", "tax", "purchase_date", "comments",
        ]);
        if (!b0) return;
        const productId = Array.isArray(b0.product_id) ? b0.product_id[0] : b0.product_id;
        const r = this.state.entries.find(e => e.id === productId);
        const customFields = await this.orm.searchRead("simply.fleet.part.batch.field", [["batch_id", "=", batchId]], ["id", "title", "detail"]);
        this.state.newPart = {
            id: productId,
            name: r ? r.name : "",
            default_code: r ? r.default_code : "",
            barcode: r ? r.barcode : "",
            notes: "",
            photo: "",
            category_id: false,
            category_name: "",
            assigned_vehicle_id: false,
            batch: {
                purchaseDate: b0.purchase_date || "",
                vendor: b0.vendor || "",
                locationId: "", locationName: b0.location || "",
                storeRoom: b0.store_room || "",
                rackNo: b0.rack_no || "",
                quantity: b0.purchase_quantity || "",
                costPerUnit: b0.cost_per_unit || "",
                purchaseCost: b0.purchase_cost || "",
                discount: b0.discount || "",
                tax: b0.tax || "",
                comments: b0.comments || "",
                attachments: [],
                customFields: customFields.map(cf => ({ key: _batchCustomFieldSeq++, title: cf.title, detail: cf.detail })),
            },
        };
        this.state.partModalBatchOnly = true;
        this.state.batchEditId = batchId;
        this.state.attemptedSaveBatch = false;
        this.state.showPartCategoryDropdown = false;
        this.state.showAssignedAssetsDropdown = false;
        this.state.showAddPartBatch = true;
        this.state.showPartModal = true;
    }
    onOpenDeleteBatchConfirm(batchId) {
        this.state.deleteBatchTargetId = batchId;
        this.state.showDeleteBatchConfirm = true;
    }
    onCloseDeleteBatchConfirm() { this.state.showDeleteBatchConfirm = false; }
    async onConfirmDeleteBatch() {
        const batchId = this.state.deleteBatchTargetId;
        if (!batchId) { this.state.showDeleteBatchConfirm = false; return; }
        const [b0] = await this.orm.read("simply.fleet.part.batch", [batchId], ["product_id"]);
        const productId = b0 ? (Array.isArray(b0.product_id) ? b0.product_id[0] : b0.product_id) : false;
        await this.orm.unlink("simply.fleet.part.batch", [batchId]);
        this.state.showDeleteBatchConfirm = false;
        this.state.deleteBatchTargetId = false;
        await this._load();
        if (productId && this.state.detail && this.state.detail.id === productId) await this.onSelectRow(productId, true);
    }

    /* ── Row detail panel ─────────────────────────────────────── */
    async onSelectRow(id, forceReload) {
        if (!forceReload && this.state.detailSelectedId === id) {
            this.onCloseDetail();
            return;
        }
        this.state.detailSelectedId = id;
        const r = this.state.entries.find(e => e.id === id);
        if (!r) return;
        const batchRecs = await this.orm.searchRead(
            "simply.fleet.part.batch",
            [["product_id", "=", id]],
            ["id", "name", "location", "quantity", "cost_per_unit", "purchase_quantity", "purchase_cost", "rack_no", "purchase_date", "custom_field_ids"],
            { order: "id", limit: 0 }
        );
        const prevShowDetails = {};
        if (this.state.detail && this.state.detail.id === id) {
            this.state.detail.batches.forEach(b => { prevShowDetails[b.id] = b.showDetails; });
        }
        this.state.detail = {
            id,
            name: r.name,
            totalQuantity: r.sf_quantity || 0,
            batches: batchRecs.map(b => ({
                ...b,
                costDisplay: (b.cost_per_unit || 0).toFixed(3) + " INR",
                purchaseCostDisplay: b.purchase_cost ? b.purchase_cost.toFixed(2) + " INR" : "-",
                purchaseDateDisplay: this._formatDate(b.purchase_date),
                showDetails: !!prevShowDetails[b.id],
            })),
        };
    }
    onCloseDetail() {
        this.state.detail = null;
        this.state.detailSelectedId = false;
    }
    _formatDate(dateStr) {
        if (!dateStr) return "-";
        const d = new Date(dateStr + "T00:00:00");
        if (isNaN(d)) return dateStr;
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }
    onToggleBatchDetails(batchId) {
        const b = this.state.detail.batches.find(x => x.id === batchId);
        if (b) b.showDetails = !b.showDetails;
    }

    /* ── Update Quantity (with reason/notes, logged as a transaction) ── */
    async onOpenUpdateQuantityModal(batchId) {
        this.state.openRowMenuId = false;
        const [b0] = await this.orm.read("simply.fleet.part.batch", [batchId], ["product_id", "quantity"]);
        if (!b0) return;
        const productId = Array.isArray(b0.product_id) ? b0.product_id[0] : b0.product_id;
        const [extra] = await this.orm.read("product.product", [productId], ["name", "barcode", "description"]);
        this.state.qtyUpdate = {
            batchId,
            partName: extra ? extra.name : "",
            partBarcode: extra ? extra.barcode : "",
            partNotes: extra ? extra.description : "",
            available: b0.quantity || 0,
            change: "",
            reason: "",
            notes: "",
        };
        this.state.attemptedSaveQtyUpdate = false;
        this.state.showUpdateQtyModal = true;
    }
    onCloseUpdateQuantityModal() { this.state.showUpdateQtyModal = false; }
    get newQuantityDisplay() {
        const q = this.state.qtyUpdate;
        const change = parseFloat(q.change) || 0;
        return (q.available + change).toString();
    }
    async onSaveUpdateQuantity() {
        const q = this.state.qtyUpdate;
        const change = parseFloat(q.change) || 0;
        if (!change || !q.reason) {
            this.state.attemptedSaveQtyUpdate = true;
            return;
        }
        const newQty = Math.max(0, q.available + change);
        await this.orm.write("simply.fleet.part.batch", [q.batchId], { quantity: newQty });
        await this.orm.create("simply.fleet.part.qty.txn", [{
            batch_id: q.batchId,
            change_qty: change,
            reason: q.reason || false,
            notes: q.notes || false,
        }]);
        this.state.showUpdateQtyModal = false;
        await this._load();
        const productRow = this.state.entries.find(e =>
            e.id === (this.state.detail ? this.state.detail.id : null)
        );
        if (productRow) await this.onSelectRow(productRow.id, true);
    }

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
        this.state.categories = await this.orm.searchRead("product.category", [["name", "not in", ["All", "Expenses", "Saleable"]]], ["id", "name"], { limit: 200 });
        const cat = this.state.categories.find(c => c.id === created[0]);
        if (cat) this.onSelectPartCategory(cat);
        this.state.showAddCategoryModal = false;
    }
    onOpenEditCategory(cat) {
        this.state.showPartCategoryDropdown = false;
        this.state.editCategoryId = cat.id;
        this.state.editCategoryName = cat.name;
        this.state.showDeleteCategoryConfirm = false;
        this.state.showEditCategoryModal = true;
    }
    onCloseEditCategory() { this.state.showEditCategoryModal = false; }
    async onSaveEditCategory() {
        if (!this.state.editCategoryName) return;
        await this.orm.write("product.category", [this.state.editCategoryId], { name: this.state.editCategoryName });
        this.state.categories = await this.orm.searchRead("product.category", [["name", "not in", ["All", "Expenses", "Saleable"]]], ["id", "name"], { limit: 200 });
        if (this.state.newPart.category_id === this.state.editCategoryId) {
            this.state.newPart.category_name = this.state.editCategoryName;
        }
        this.state.showEditCategoryModal = false;
        await this._load();
    }
    onOpenDeleteCategoryConfirm() { this.state.showDeleteCategoryConfirm = true; }
    onCloseDeleteCategoryConfirm() { this.state.showDeleteCategoryConfirm = false; }
    async onDeleteEditCategory() {
        await this.orm.unlink("product.category", [this.state.editCategoryId]);
        this.state.categories = await this.orm.searchRead("product.category", [["name", "not in", ["All", "Expenses", "Saleable"]]], ["id", "name"], { limit: 200 });
        if (this.state.newPart.category_id === this.state.editCategoryId) {
            this.state.newPart.category_id = false;
            this.state.newPart.category_name = "";
        }
        this.state.showDeleteCategoryConfirm = false;
        this.state.showEditCategoryModal = false;
        await this._load();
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
}

registry.category("actions").add("sf_parts_shell", SfPartsShellView);
