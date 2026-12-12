/** @odoo-module **/

import { Component, useState, useRef, useEffect, onMounted, onPatched, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { session } from "@web/session";

/* For now nobody may delete fill-ups or their files, Administrators included (the server enforces it too).
   Set to true, together with ALLOW_ADMIN_FUEL_LOG_DELETE in models/fuel_log_audit.py, to let Administrators delete again. */
const FUEL_LOG_DELETE_ENABLED = false;

/* Fill-up times are shown in Indian Standard Time (UTC+5:30) whatever the
   device timezone is; the server stores UTC. */
const IST_OFFSET_MIN = 330;
function serverToIstDate(s) {
    const t = Date.parse(String(s).replace(" ", "T") + "Z");
    return isNaN(t) ? null : new Date(t + IST_OFFSET_MIN * 60000);
}
/* IST calendar day boundary ("YYYY-MM-DD" + "HH:MM:SS") -> UTC string for a server domain */
function istDayToServer(day, time) {
    const t = Date.parse(day + "T" + time + "Z");
    return isNaN(t) ? day + " " + time : new Date(t - IST_OFFSET_MIN * 60000).toISOString().slice(0, 19).replace("T", " ");
}

/* Content-only page for Fill-ups (Fuel Logs).
   The persistent sidebar + top bar are injected once, globally, by
   inspection_ui.js (buildSFSidebar/ensureSFSidebar) — this component must
   NOT render its own copy or the two collide. Only the box below the
   Odoo navbar changes when navigating here. */
const SF_CAL_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function sfCalYearOptions(centerYear) {
    const years = [];
    for (let y = centerYear - 5; y <= centerYear + 10; y++) years.push(y);
    return years;
}

/* Mobile card list has no page-number bar — it grows by this many records
   at a time as the user scrolls near the bottom (infinite scroll). */
const MOBILE_PAGE_CHUNK = 20;

const MORE_FILTER_CATEGORIES = [
    "Date", "Odo", "Distance", "Quantity", "Total Cost", "Efficiency",
    "Filling Station", "Transaction Type", "Card Number", "Fuel Brand",
    "Fuel Type", "Comments",
];

const FUEL_TYPES = [
    { value: "petrol", label: "Petrol" },
    { value: "diesel", label: "Diesel" },
    { value: "cng", label: "CNG" },
    { value: "electric", label: "Electric" },
    { value: "hybrid", label: "Hybrid" },
    { value: "lpg", label: "LPG" },
    { value: "other", label: "Other" },
];

/* More Filters fuel types: Diesel, Petrol, CNG */
const FUEL_TYPE_FILTER_OPTIONS = [
    { value: "diesel", label: "Diesel" },
    { value: "petrol", label: "Petrol" },
    { value: "cng", label: "CNG" },
];

const DATE_PRESETS = [
    "All Time", "This Month", "Last Week", "Last Month",
    "Last 30 Days", "Last 90 Days", "This Year", "Custom",
];

/* Vehicle status badge shown in the vehicle dropdown — driven by
   simply.fleet.vehicle.state, not the archive (active) flag. */
const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};

const TEXT_OPS = [
    { value: "is", label: "Is" },
    { value: "isnot", label: "Is Not" },
    { value: "contains", label: "Contains" },
];

const NUMERIC_OPS = [
    { value: "gt", label: "Greater Than" },
    { value: "lt", label: "Less Than" },
    { value: "eq", label: "Equal To" },
    { value: "between", label: "Between" },
];

const COLUMN_DEFS = [
    { key: "date", label: "Date", width: 120, thClass: "sf-th-name sf-th-date", tdClass: "sf-td-date", sortable: true, locked: true },
    { key: "odo", label: "Odo", width: 110, thClass: "sf-th-odo", tdClass: "sf-td-odo" },
    { key: "distance", label: "Distance", width: 110, thClass: "sf-th-odo", tdClass: "sf-td-odo" },
    { key: "quantity", label: "Quantity", width: 110, thClass: "sf-th-cost", tdClass: "sf-td-cost" },
    { key: "cost", label: "Total Cost", width: 120, thClass: "sf-th-cost", tdClass: "sf-td-cost" },
    { key: "efficiency", label: "Efficiency", width: 110, thClass: "sf-th-cost", tdClass: "sf-td-cost sf-td-eff" },
    { key: "vehicleDriver", label: "Driver", width: 150, thClass: "sf-th-station", tdClass: "sf-td-station" },
    { key: "driver", label: "Filled By", width: 150, thClass: "sf-th-station", tdClass: "sf-td-station" },
    { key: "fillingStation", label: "Filling Station", width: 150, thClass: "sf-th-station", tdClass: "sf-td-station" },
    { key: "transactionType", label: "Transaction Type", width: 150, thClass: "sf-th-station", tdClass: "sf-td-station" },
    { key: "cardNumber", label: "Card Number", width: 120, thClass: "sf-th-odo", tdClass: "sf-td-odo" },
    { key: "fuelBrand", label: "Fuel Brand", width: 130, thClass: "sf-th-station", tdClass: "sf-td-station" },
    { key: "fuelType", label: "Fuel Type", width: 110, thClass: "sf-th-station", tdClass: "sf-td-station" },
    { key: "comments", label: "Comments", width: 200, thClass: "sf-th-station", tdClass: "sf-td-station" },
];

const DEFAULT_COLUMN_ORDER = COLUMN_DEFS.map(c => c.key);

class SfFillupShellView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_fillup_shell_root">

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Fill-ups</span>
            <a class="sf-explore-link">Explore</a>
        </div>
        <t t-if="state.tanker">
            <div class="sf-tk-widget" t-on-click="onOpenTanker" role="button" aria-label="Diesel Tanker">
                <svg class="sf-tk-widget-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#e53935" d="M6 3h8a1 1 0 0 1 1 1v7h1.5a2 2 0 0 1 2 2v4a1 1 0 0 0 2 0V9l-2-2 1-1 3 3v9a3 3 0 0 1-6 0v-4h-1.5V20H5V4a1 1 0 0 1 1-1zm1 2v5h6V5H7z"/>
                </svg>
                <div class="sf-tk-widget-body">
                    <div class="sf-tk-widget-bar">
                        <div class="sf-tk-widget-fill" t-att-class="'sf-tk-widget-' + tankerLevelClass" t-att-style="'width:' + tankerPercent + '%'"/>
                        <span class="sf-tk-widget-pct"><t t-esc="tankerPercent"/>%</span>
                    </div>
                    <div class="sf-tk-widget-avl">AVL.Fuel: <t t-esc="tankerLitres"/> L</div>
                </div>
            </div>
        </t>
        <div class="sf-hdr-right">
            <button class="sf-add-btn" t-on-click="onAddFillup">Add Fill-up</button>
        </div>
    </div>

    <div class="sf-card sf-log-list-panel">
        <div class="sf-fbar">
            <t t-if="hasSelection and isAdminUser">
                <button class="sf-morefilter-btn" t-on-click="onOpenDeleteSelectedConfirm">Delete Selected</button>
            </t>
            <t t-else="">
            <span class="sf-fbar-mobile-icon">
                <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:28px;height:28px;"/>
            </span>
            <input class="sf-finput" type="text"
                   placeholder="Filter By Keyword"
                   t-att-value="state.keyword"
                   t-on-input="onFilter"/>
            <div class="sf-dd-wrap">
                <button type="button" class="sf-fselect sf-dd-toggle" t-att-class="state.filterGroup ? 'sf-dd-toggle-filled' : ''" t-on-click="onToggleGroupDropdown">
                    <span><t t-esc="selectedGroupLabel"/></span>
                </button>
                <t t-if="state.filterGroup">
                    <button type="button" class="sf-dd-toggle-clear" t-on-click.stop="() => this.onSelectGroup('')" aria-label="Clear group filter">&#10005;</button>
                </t>
                <t t-if="state.showGroupDropdown">
                    <div class="sf-dd-panel" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                        <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                        <div class="sf-dd-title">All Groups</div>
                        <div class="sf-dd-search">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                            <input type="text" t-att-value="state.groupSearchText" t-on-input="onGroupSearchInput" placeholder="Search" autofocus="autofocus"/>
                            <label class="sf-dd-search-label">Search</label>
                            <t t-if="state.groupSearchText">
                                <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearGroupSearch" aria-label="Clear search">&#10005;</button>
                            </t>
                        </div>
                        <div class="sf-dd-list">
                            <div class="sf-dd-item" t-att-class="!state.filterGroup ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectGroup('')">All Groups</div>
                            <t t-foreach="filteredGroupOptions" t-as="g" t-key="g.id">
                                <div class="sf-dd-item" t-att-class="this.isGroupSelected(g.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectGroup(g.id)"><t t-esc="g.name"/></div>
                            </t>
                            <t t-if="filteredGroupOptions.length === 0">
                                <div class="sf-dd-empty">No matches</div>
                            </t>
                        </div>
                    </div>
                </t>
            </div>
            <div class="sf-dd-wrap">
                <button type="button" class="sf-fselect sf-dd-toggle" t-att-class="state.filterVehicle ? 'sf-dd-toggle-filled' : ''" t-on-click="onToggleVehicleDropdown">
                    <span><t t-esc="selectedVehicleLabel"/></span>
                </button>
                <t t-if="state.filterVehicle">
                    <button type="button" class="sf-dd-toggle-clear" t-on-click.stop="() => this.onSelectVehicle('')" aria-label="Clear vehicle filter">&#10005;</button>
                </t>
                <t t-if="state.showVehicleDropdown">
                    <div class="sf-dd-panel" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                        <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                        <div class="sf-dd-title"><span class="sf-fu-chip">Vehicles</span></div>
                        <div class="sf-dd-search">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                            <input type="text" t-att-value="state.vehicleSearchText" t-on-input="onVehicleSearchInput" placeholder="Search vehicles" autofocus="autofocus"/>
                            <label class="sf-dd-search-label">Search vehicles</label>
                            <t t-if="state.vehicleSearchText">
                                <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearVehicleSearch" aria-label="Clear search">&#10005;</button>
                            </t>
                        </div>
                        <div class="sf-dd-list">
                            <div class="sf-dd-item" t-att-class="!state.filterVehicle ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicle('')">All Vehicles</div>
                            <t t-foreach="filteredVehicleOptions" t-as="v" t-key="v.id">
                                <div class="sf-dd-item sf-dd-veh-item" t-att-class="(this.isVehicleSelected(v.id) ? 'sf-dd-item-active ' : '') + (this.isVehicleInactive(v) ? 'sf-fu-veh-inactive' : '')" t-on-click="() => this.onSelectVehicle(v.id)">
                                    <span class="sf-dd-veh-icon"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:20px;height:20px;"/></span>
                                    <div class="sf-dd-veh-info">
                                        <div class="sf-dd-veh-name"><t t-esc="v.name"/></div>
                                        <div class="sf-dd-veh-type"><t t-esc="v.type_name"/></div>
                                    </div>
                                    <span t-att-class="'sf-dd-status ' + this.vehicleStatusMeta(v).cls"><t t-esc="this.vehicleStatusMeta(v).label"/></span>
                                </div>
                            </t>
                            <t t-if="filteredVehicleOptions.length === 0">
                                <div class="sf-dd-empty">No matches</div>
                            </t>
                        </div>
                        <div class="sf-fu-veh-note">Small Equipment isn't supported on this screen</div>
                    </div>
                </t>
            </div>
            <t t-if="state.showGroupDropdown or state.showVehicleDropdown">
                <div class="sf-dd-backdrop"/>
            </t>
            <button class="sf-morefilter-btn" t-on-click="onOpenMoreFilters">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line></svg>
                More Filters
            </button>
            <div class="sf-col-menu-wrap">
                <button class="sf-fbar-icon-btn" title="Columns" t-on-click="onToggleColumnsMenu">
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
            </t>
        </div>

        <div class="sf-stat-row">
            <div class="sf-stat-card">
                <div class="sf-stat-label">Cost</div>
                <div class="sf-stat-value"><t t-esc="stats.cost"/></div>
            </div>
            <div class="sf-stat-card">
                <div class="sf-stat-label">Quantity</div>
                <div class="sf-stat-value"><t t-esc="stats.quantity"/></div>
            </div>
            <div class="sf-stat-card">
                <div class="sf-stat-label">Avg Efficiency</div>
                <div class="sf-stat-value"><t t-esc="stats.efficiency"/></div>
            </div>
        </div>

        <div class="sf-log-panels-row">
        <div class="sf-log-table-col" t-ref="logTableCol">
        <t t-if="state.loading">
            <div class="sf-loading">Loading&#8230;</div>
        </t>
        <t t-else="">
            <div class="sf-table-wrapper">
                <table class="sf-tbl">
                    <colgroup>
                        <col style="width:44px"/>
                        <col style="width:150px"/>
                        <t t-foreach="visibleOrderedColumns" t-as="col" t-key="col.key">
                            <col t-att-style="'width:' + col.width + 'px'"/>
                        </t>
                    </colgroup>
                    <thead>
                        <tr class="sf-col-row">
                            <th class="sf-th-chk"><input t-if="isAdminUser" type="checkbox" t-ref="selectAllChk" t-att-checked="isAllPagedSelected" t-on-change="onToggleSelectAll"/></th>
                            <th class="sf-th-veh">Vehicle</th>
                            <t t-foreach="visibleOrderedColumns" t-as="col" t-key="col.key">
                                <th t-att-class="col.thClass" t-att-style="col.sortable ? 'cursor:pointer;' : ''" t-on-click="() => this.onHeaderClick(col.key)">
                                    <t t-esc="col.label"/>
                                    <t t-if="col.key === 'date' &amp;&amp; state.sortAsc"><svg class="sf-sort-chev" viewBox="0 0 24 24" width="18" height="20" fill="currentColor"><path d="M18,15.5a1,1,0,0,1-.71-.29l-4.58-4.59a1,1,0,0,0-1.42,0L6.71,15.21a1,1,0,0,1-1.42-1.42L9.88,9.21a3.06,3.06,0,0,1,4.24,0l4.59,4.58a1,1,0,0,1,0,1.42A1,1,0,0,1,18,15.5Z"/></svg></t>
                                    <t t-if="col.key === 'date' &amp;&amp; !state.sortAsc"><svg class="sf-sort-chev" viewBox="0 0 24 24" width="18" height="20" fill="currentColor"><path d="M18.71,8.21a1,1,0,0,0-1.42,0l-4.58,4.58a1,1,0,0,1-1.42,0L6.71,8.21a1,1,0,0,0-1.42,0,1,1,0,0,0,0,1.41l4.59,4.59a3,3,0,0,0,4.24,0l4.59-4.59A1,1,0,0,0,18.71,8.21Z"/></svg></t>
                                </th>
                            </t>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="paged.length === 0">
                            <tr>
                                <td t-att-colspan="visibleColumnCount">
                                    <div class="sf-fu-no-records">No Records</div>
                                </td>
                            </tr>
                        </t>
                        <t t-foreach="paged" t-as="f" t-key="f.id">
                            <tr class="sf-row" t-att-class="f.id === state.detailSelectedId ? 'sf-row-selected' : ''" t-on-click="() => this.onSelectRow(f.id)">
                                <td class="sf-td-chk">
                                    <input t-if="isAdminUser" type="checkbox" t-att-checked="isRowSelected(f.id)" t-on-click.stop="() => {}" t-on-change="(ev) => this.onToggleRowSelect(f.id, ev)"/>
                                </td>
                                <td class="sf-td-veh">
                                    <div class="sf-asset-cell" t-att-class="isVehicleIdInactive(f.vehicle_id_val) ? 'sf-fu-veh-inactive' : ''">
                                        <span class="sf-asset-avatar">
                                            <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:26px;height:26px;object-fit:contain;"/>
                                        </span>
                                        <t t-esc="f.vehicle_name || '-'"/>
                                    </div>
                                </td>
                                <t t-foreach="visibleOrderedColumns" t-as="col" t-key="col.key">
                                    <td t-att-class="col.tdClass"><t t-esc="this.rowCellValue(f, col.key)"/></td>
                                </t>
                            </tr>
                        </t>
                    </tbody>
                </table>
            </div>

            <div class="sf-mobile-fillup-list">
                <t t-if="paged.length === 0">
                    <div class="sf-mfc-empty">
                        <div class="sf-mfc-empty-title">No Fill-ups Yet</div>
                        <div class="sf-mfc-empty-desc">Vehicle fuel fill-up records will appear here once logged.</div>
                    </div>
                </t>
                <t t-foreach="mobilePaged" t-as="f" t-key="f.id">
                    <div class="sf-mfc-row" t-on-click="() => this.onEditFillup(f.id)">
                        <span class="sf-mfc-avatar" t-att-class="!f.distance_travelled ? 'sf-mfc-avatar-warn' : ''">
                            <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:30px;height:30px;"/>
                        </span>
                        <div class="sf-mfc-main">
                            <div class="sf-mfc-line sf-mfc-vline">
                                <span class="sf-mfc-vehicle"><t t-esc="f.vehicle_name"/></span>
                                <t t-if="f.efficiency_display !== '-'">
                                    <span class="sf-mfc-eff"><t t-esc="f.efficiency_display"/></span>
                                </t>
                            </div>
                            <div class="sf-mfc-line">
                                <span class="sf-mfc-date"><t t-esc="f.date_display"/></span>
                                <span class="sf-mfc-dist"><t t-esc="f.distance_display"/></span>
                            </div>
                            <div class="sf-mfc-line">
                                <span class="sf-mfc-qty"><t t-esc="f.quantity_display_mobile"/></span>
                                <span class="sf-mfc-cost"><t t-esc="f.cost_display"/></span>
                            </div>
                        </div>
                    </div>
                </t>
            </div>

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

        <t t-if="state.detail">
        <div class="sf-log-detail-panel">
            <div class="sf-log-detail-hdr">
                <span class="sf-log-detail-title">Fill-up Details</span>
                <div class="sf-log-detail-actions">
                    <t t-if="canEditDetail">
                        <span class="sf-log-detail-icon-btn" title="Edit" t-on-click="() => this.onEditFillup(state.detail.id)">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                        </span>
                    </t>
                    <span t-if="isAdminUser" class="sf-log-detail-icon-btn" title="Delete" t-on-click="onOpenDeleteConfirm">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                    </span>
                    <span class="sf-log-detail-icon-btn" title="Close" t-on-click="onCloseDetail">&#10005;</span>
                </div>
            </div>
            <div class="sf-log-detail-veh">
                <span class="sf-asset-avatar sf-log-detail-avatar">
                    <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:16px;height:16px;"/>
                </span>
                <div class="sf-log-detail-veh-text">
                    <a class="sf-log-detail-veh-link" t-on-click="onOpenVehicleModal"><t t-esc="state.detail.vehicle_name"/></a>
                    <t t-if="state.detail.vehicle_type_name">
                        <div class="sf-log-detail-veh-sub"><t t-esc="state.detail.vehicle_type_name"/></div>
                    </t>
                </div>
            </div>
            <div class="sf-log-detail-body">
                <div class="sf-log-detail-grid">
                    <t t-foreach="detailCells" t-as="c" t-key="c.label">
                        <div class="sf-log-detail-cell" t-att-style="c.full ? 'grid-column: 1 / -1;' : ''">
                            <div class="sf-log-detail-label"><t t-esc="c.label"/></div>
                            <div class="sf-log-detail-value"><t t-esc="c.value"/></div>
                        </div>
                    </t>
                </div>
                <t t-if="state.detail.attachments.length">
                    <div class="sf-log-detail-field">
                        <div class="sf-log-detail-label">Attachments</div>
                        <div class="sf-log-detail-thumb-grid">
                            <t t-foreach="state.detail.attachments" t-as="att" t-key="att.id">
                                <span class="sf-att-detail-wrap" t-att-class="att.pending ? 'sf-att-pending' : ''">
                                    <img class="sf-log-detail-thumb" t-att-src="att.thumbUrl" t-att-alt="att.name" t-on-click="() => this.onOpenAttachment(att)"/>
                                    <span class="sf-att-pending-tag" t-if="att.pending">Uploading&#8230;</span>
                                </span>
                            </t>
                        </div>
                    </div>
                </t>
                <div class="sf-log-detail-field sf-fu-history">
                    <div class="sf-log-detail-label">Change history (<t t-esc="state.detail.history.count"/> change<t t-if="state.detail.history.count !== 1">s</t> made so far)</div>
                    <t t-if="!state.detail.history.count"><div class="sf-fu-history-line">No changes since this entry was created.</div></t>
                    <t t-foreach="state.detail.history.entries" t-as="h" t-key="h_index">
                        <div class="sf-fu-history-item">
                            <div class="sf-fu-history-head"><b><t t-esc="h.who"/></b> &#183; <t t-esc="h.when"/></div>
                            <t t-foreach="h.changes" t-as="c" t-key="c_index">
                                <div class="sf-fu-history-line"><t t-esc="c.label"/>: <span class="sf-fu-history-old"><t t-esc="c.old"/></span> &#8594; <b><t t-esc="c.new"/></b></div>
                            </t>
                        </div>
                    </t>
                </div>
            </div>
        </div>
        </t>
        </div>
    </div>

    <t t-if="state.vehicleModal">
        <div class="sf-confirm-overlay sf-fu-vmodal-overlay" t-on-click="onCloseVehicleModal">
            <div class="sf-fu-vmodal" t-on-click.stop="() => {}">
                <div class="sf-fu-vmodal-hdr">
                    <span class="sf-fu-vmodal-title">Vehicle Details</span>
                    <span class="sf-fu-vmodal-x" t-on-click="onCloseVehicleModal">&#10005;</span>
                </div>
                <div class="sf-fu-vmodal-veh">
                    <span class="sf-asset-avatar sf-log-detail-avatar">
                        <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:16px;height:16px;"/>
                    </span>
                    <span class="sf-fu-vmodal-name"><t t-esc="state.vehicleModal.name"/></span>
                    <span t-att-class="'sf-dd-status ' + state.vehicleModal.status.cls"><t t-esc="state.vehicleModal.status.label"/></span>
                </div>
                <div class="sf-log-detail-grid">
                    <t t-foreach="state.vehicleModal.cells" t-as="c" t-key="c.label">
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label"><t t-esc="c.label"/></div>
                            <div class="sf-log-detail-value"><t t-esc="c.value || '-'"/></div>
                        </div>
                    </t>
                </div>
            </div>
        </div>
    </t>

    <button type="button" class="sf-mobile-fab" t-on-click="onAddFillup" aria-label="Add Fill-up">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        <span>Add</span>
    </button>

    <!-- ═══════════════ DELETE CONFIRM MODAL (single record) ═══════════════ -->
    <t t-if="state.showDeleteConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseDeleteConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Are you sure you want to delete this fill-up record?
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteDetail">Yes</button>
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

                        <t t-if="state.moreFilterCategory === 'Date'">
                            <select class="sf-mf-select" t-on-change="onMfDatePreset">
                                <t t-foreach="dateBucketPresets" t-as="p" t-key="p">
                                    <option t-att-value="p" t-att-selected="p === state.mf.dateAllTime"><t t-esc="p"/></option>
                                </t>
                            </select>
                            <div class="sf-mf-cal-row">
                                <div class="sf-cal-wrap">
                                    <button type="button" class="sf-mf-input sf-cal-toggle" t-on-click="(ev) => this.onToggleFilterCalendar('dateFrom', ev)">
                                        <span t-att-class="state.mf.dateFrom ? '' : 'sf-cal-placeholder'"><t t-esc="filterDateDisplay('dateFrom') || 'dd-mm-yyyy'"/></span>
                                        <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                    </button>
                                    <t t-if="state.openCalendarField === 'dateFrom'">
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
                                                            t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.mf.dateFrom ? ' sf-cal-day-selected' : '')"
                                                            t-att-disabled="c.muted"
                                                            t-on-click="() => this.onSelectFilterDate('dateFrom', c.iso)">
                                                        <t t-esc="c.day"/>
                                                    </button>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                                <div class="sf-cal-wrap">
                                    <button type="button" class="sf-mf-input sf-cal-toggle" t-on-click="(ev) => this.onToggleFilterCalendar('dateTo', ev)">
                                        <span t-att-class="state.mf.dateTo ? '' : 'sf-cal-placeholder'"><t t-esc="filterDateDisplay('dateTo') || 'dd-mm-yyyy'"/></span>
                                        <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                    </button>
                                    <t t-if="state.openCalendarField === 'dateTo'">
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
                                                            t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.mf.dateTo ? ' sf-cal-day-selected' : '')"
                                                            t-att-disabled="c.muted"
                                                            t-on-click="() => this.onSelectFilterDate('dateTo', c.iso)">
                                                        <t t-esc="c.day"/>
                                                    </button>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                            </div>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Odo'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-odo" t-att-checked="state.mf.odoOp === op.value" t-on-change="() => this.onMfField('odoOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mf.odoOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mf.odoValue" t-on-input="(ev) => this.onMfField('odoValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mf.odoValue2" t-on-input="(ev) => this.onMfField('odoValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(numericOps, state.mf.odoOp)" t-att-value="state.mf.odoValue" t-on-input="(ev) => this.onMfField('odoValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Distance'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-distance" t-att-checked="state.mf.distanceOp === op.value" t-on-change="() => this.onMfField('distanceOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mf.distanceOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mf.distanceValue" t-on-input="(ev) => this.onMfField('distanceValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mf.distanceValue2" t-on-input="(ev) => this.onMfField('distanceValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(numericOps, state.mf.distanceOp)" t-att-value="state.mf.distanceValue" t-on-input="(ev) => this.onMfField('distanceValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Quantity'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-quantity" t-att-checked="state.mf.quantityOp === op.value" t-on-change="() => this.onMfField('quantityOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mf.quantityOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mf.quantityValue" t-on-input="(ev) => this.onMfField('quantityValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mf.quantityValue2" t-on-input="(ev) => this.onMfField('quantityValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(numericOps, state.mf.quantityOp)" t-att-value="state.mf.quantityValue" t-on-input="(ev) => this.onMfField('quantityValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Total Cost'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-cost" t-att-checked="state.mf.costOp === op.value" t-on-change="() => this.onMfField('costOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mf.costOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mf.costValue" t-on-input="(ev) => this.onMfField('costValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mf.costValue2" t-on-input="(ev) => this.onMfField('costValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(numericOps, state.mf.costOp)" t-att-value="state.mf.costValue" t-on-input="(ev) => this.onMfField('costValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Efficiency'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-efficiency" t-att-checked="state.mf.efficiencyOp === op.value" t-on-change="() => this.onMfField('efficiencyOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mf.efficiencyOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mf.efficiencyValue" t-on-input="(ev) => this.onMfField('efficiencyValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mf.efficiencyValue2" t-on-input="(ev) => this.onMfField('efficiencyValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(numericOps, state.mf.efficiencyOp)" t-att-value="state.mf.efficiencyValue" t-on-input="(ev) => this.onMfField('efficiencyValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Filling Station'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-filling-station" t-att-checked="state.mf.fillingStationOp === op.value" t-on-change="() => this.onMfField('fillingStationOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.fillingStationOp)" t-att-value="state.mf.fillingStationValue" t-on-input="(ev) => this.onMfField('fillingStationValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Transaction Type'">
                            <div class="sf-mf-checkbox-group">
                                <t t-foreach="transactionTypeOptions" t-as="tt" t-key="tt.id">
                                    <label class="sf-mf-checkbox-row2">
                                        <input type="checkbox" t-att-checked="state.mf.transactionTypeValues.includes(tt.id)" t-on-change="() => this.onMfToggleTransactionType(tt.id)"/>
                                        <t t-esc="tt.name"/>
                                    </label>
                                </t>
                            </div>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Card Number'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-card-number" t-att-checked="state.mf.cardNumberOp === op.value" t-on-change="() => this.onMfField('cardNumberOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" placeholder="Last 4 digits" t-att-value="state.mf.cardNumberValue" t-on-input="(ev) => this.onMfField('cardNumberValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Fuel Brand'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-fuel-brand" t-att-checked="state.mf.fuelBrandOp === op.value" t-on-change="() => this.onMfField('fuelBrandOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.fuelBrandOp)" t-att-value="state.mf.fuelBrandValue" t-on-input="(ev) => this.onMfField('fuelBrandValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Fuel Type'">
                            <div class="sf-mf-checkbox-group">
                                <t t-foreach="fuelTypes" t-as="ft" t-key="ft.value">
                                    <label class="sf-mf-checkbox-row2">
                                        <input type="checkbox" t-att-checked="state.mf.fuelTypeValues.includes(ft.value)" t-on-change="() => this.onMfToggleFuelType(ft.value)"/>
                                        <t t-esc="ft.label"/>
                                    </label>
                                </t>
                            </div>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Comments'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-comments" t-att-checked="state.mf.commentsOp === op.value" t-on-change="() => this.onMfField('commentsOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.commentsOp)" t-att-value="state.mf.commentsValue" t-on-input="(ev) => this.onMfField('commentsValue', ev.target.value)"/>
                        </t>
                    </div>
                </div>
                <div class="sf-mf-footer">
                    <button class="sf-mf-apply-btn" t-on-click="onCloseMoreFilters">Apply</button>
                </div>
            </div>
        </div>
    </t>

    <t t-if="state.showDeleteSelectedConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteSelectedConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseDeleteSelectedConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Are you sure you want to delete these records?
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteSelectedConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteSelected">Yes</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ IMAGE VIEWER (attachment preview) ═══════════════ -->
    <t t-if="state.imageViewer">
        <div class="sf-imgv-overlay" t-on-click="onCloseImageViewer">
            <div class="sf-imgv-box" t-on-click.stop="() => {}">
                <span class="sf-imgv-close" t-on-click="onCloseImageViewer">&#10005;</span>
                <div class="sf-imgv-toolbar">
                    <button class="sf-imgv-btn" title="Zoom In" t-on-click="onImageZoomIn">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>
                    </button>
                    <button class="sf-imgv-btn" title="Zoom Out" t-on-click="onImageZoomOut">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/></svg>
                    </button>
                    <button class="sf-imgv-btn" title="Reset" t-on-click="onImageReset">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
                    </button>
                    <button class="sf-imgv-btn" title="Rotate" t-on-click="onImageRotate">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
                    </button>
                    <button class="sf-imgv-btn" title="Download" t-on-click="onImageDownload">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                    </button>
                </div>
                <div class="sf-imgv-frame">
                    <img class="sf-imgv-img" t-att-src="state.imageViewer.src" t-att-alt="state.imageViewer.name"
                         t-attf-style="transform: scale({{state.imageViewer.zoom}}) rotate({{state.imageViewer.rotate}}deg);"/>
                </div>
            </div>
        </div>
    </t>

</div>`;

    setup() {
        this.orm    = useService("orm");
        this.action = useService("action");
        this.uploadQueue = useService("sf_upload_queue");
        /* When a background upload finishes, refresh the open detail panel so
           the "uploading" file turns into the saved attachment. */
        this.upState = useState(this.uploadQueue.state);
        useEffect(
            (tick) => {
                if (this._lastUploadTick !== undefined && tick !== this._lastUploadTick && this.state && this.state.detailSelectedId) {
                    const id = this.state.detailSelectedId;
                    this.state.detailSelectedId = null;
                    this.onSelectRow(id);
                }
                this._lastUploadTick = tick;
            },
            () => [this.upState.doneTick]
        );
        this.colMenuListRef = useRef("colMenuList");
        this.selectAllRef = useRef("selectAllChk");
        this.logTableColRef = useRef("logTableCol");
        useExternalListener(window, "keydown", (ev) => { if (ev.key === "Escape" && this.state.vehicleModal) this.onCloseVehicleModal(); });
        useExternalListener(window, "click", (ev) => this.onGlobalDropdownClick(ev));
        /* Scroll events do not bubble, so a listener on one element misses the scroll of another.
           A capture-phase listener on window sees the scroll of whichever element actually scrolls
           on this device (on phones that is .sf-log-panels-row, not .sf-log-table-col), which is
           what loads the next cards of the mobile list. */
        useExternalListener(window, "scroll", (ev) => this._onAnyScroll(ev), { capture: true });

        /* Mobile bottom-sheet drag (vehicle/group picker) — imperative,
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
                this.state.showGroupDropdown = false;
                this.state.showVehicleDropdown = false;
                this.state.dropdownExpanded = false;
            } else {
                this.state.dropdownExpanded = h > vh * 0.72;
            }
        };

        this.state = useState({
            loading: true,
            tanker: null,
            openCalendarField: null,
            filterCalendarMonth: new Date(),
            fillups: [],
            total: 0,
            statsRaw: null,
            groups: [],
            vehicles: [],
            transactionTypes: [],
            keyword: "",
            filterGroup: "",
            filterVehicle: "",
            page: 1,
            pageSize: 10,
            mobileVisibleCount: MOBILE_PAGE_CHUNK,
            sortAsc: false,
            selectedIds: [],
            showDeleteSelectedConfirm: false,
            detailSelectedId: false,
            detail: null,
            showDeleteConfirm: false,
            imageViewer: null,
            vehicleModal: null,

            showGroupDropdown: false,
            showVehicleDropdown: false,
            groupSearchText: "",
            vehicleSearchText: "",
            /* Mobile only — the vehicle/group picker opens as a draggable
               bottom sheet; this tracks whether it's been dragged/tapped
               open to its expanded (near full-screen) height. */
            dropdownExpanded: false,

            showColumnsMenu: false,
            columns: {
                date: true, odo: true, distance: true, quantity: true, cost: true, efficiency: true,
                driver: false, vehicleDriver: true, fillingStation: false, transactionType: false, cardNumber: false,
                fuelBrand: false, fuelType: false, comments: false,
            },
            columnOrder: DEFAULT_COLUMN_ORDER.slice(),
            /* Draft copies edited while the columns menu is open; only
               committed to `columns`/`columnOrder` (which drive the table)
               when Apply is clicked. */
            draftColumns: null,
            draftColumnOrder: null,
            dragOverKey: null,
            draggingKey: null,

            showMoreFilters: false,
            moreFilterCategory: "Date",
            mf: {
                dateAllTime: "", dateFrom: "", dateTo: "",
                odoOp: "gt", odoValue: "", odoValue2: "",
                distanceOp: "gt", distanceValue: "", distanceValue2: "",
                quantityOp: "gt", quantityValue: "", quantityValue2: "",
                costOp: "gt", costValue: "", costValue2: "",
                efficiencyOp: "gt", efficiencyValue: "", efficiencyValue2: "",
                fillingStationOp: "is", fillingStationValue: "",
                transactionTypeValues: [],
                cardNumberOp: "is", cardNumberValue: "",
                fuelBrandOp: "is", fuelBrandValue: "",
                fuelTypeValues: [],
                commentsOp: "is", commentsValue: "",
            },
        });

        onMounted(async () => {
            this._syncSelectAllIndeterminate();
            this._loadTanker();
            await this._load();
        });
        onPatched(() => this._syncSelectAllIndeterminate());
        /* Any change to a filter, the sort, the page or the page size is a new server
           request. Typing in the keyword box waits a moment so each keystroke is not a request. */
        useEffect(
            () => {
                if (this._lastSig === undefined) return;     // first load is started by onMounted
                const kw = this.state.keyword;
                const delay = kw !== this._lastKw ? 300 : 0;
                this._lastKw = kw;
                clearTimeout(this._refreshTimer);
                this._refreshTimer = setTimeout(() => this._refresh(), delay);
            },
            () => [this._querySig()]
        );
    }

    _syncSelectAllIndeterminate() {
        const el = this.selectAllRef.el;
        if (!el) return;
        const total = this.paged.length;
        const selectedCount = this.paged.filter(f => this.state.selectedIds.includes(f.id)).length;
        el.indeterminate = selectedCount > 0 && selectedCount < total;
    }

    /* ── Diesel tanker widget (next to the title) ─────────────── */
    /** Same rule as the old fuel-log screen: the active tanker with the most
     *  fuel. Silently absent when the Diesel Tanker module isn't installed. */
    async _loadTanker() {
        try {
            const rows = await this.orm.searchRead(
                "simply.fleet.diesel.tanker",
                [["active", "=", true]],
                ["name", "current_fuel_level", "capacity", "fuel_percentage", "state"],
                { limit: 1, order: "current_fuel_level DESC" }
            );
            this.state.tanker = rows && rows.length ? rows[0] : null;
        } catch (e) {
            this.state.tanker = null;
        }
    }

    get tankerPercent() {
        const t = this.state.tanker;
        return t ? Math.max(0, Math.min(100, Math.round(t.fuel_percentage || 0))) : 0;
    }

    get tankerLitres() {
        const t = this.state.tanker;
        return (t ? t.current_fuel_level || 0 : 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    get tankerLevelClass() {
        const st = this.state.tanker && this.state.tanker.state;
        return st === "full" ? "ok" : st === "medium" ? "mid" : "low";
    }

    async onOpenTanker() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_tanker_shell_client", name: "Diesel Tankers", target: "main" });
    }

    /* ── Data loading ─────────────────────────────────────────── */
    /* The list is no longer downloaded in full (that was 4+ MB on production).
       The server returns ONE page of fill-ups, the matching record count and
       the summary totals for the current filters in a single call
       (simply.fleet.fuel.log.sf_fillup_page). Filtering, sorting and paging are
       therefore just a new request - see _querySig() / _refresh(). */
    async _load() {
        this.state.loading = true;
        try {
            const [groups, vehicles, transactionTypes] = await Promise.all([
                this.orm.searchRead("simply.fleet.vehicle.group", [], ["id", "name"], { limit: 0 }),
                this.orm.searchRead(
                    "simply.fleet.vehicle",
                    [],
                    ["id", "name", "group_id", "vehicle_type_id", "state", "active", "license_number", "brand", "model", "year", "chassis_number"],
                    { limit: 0, context: { active_test: false } }
                ),
                this.orm.searchRead("simply.fleet.transaction.type", [], ["id", "name"], { limit: 0 }),
                this._refresh(true),
            ]);
            this.state.groups = groups;
            this.state.transactionTypes = transactionTypes;
            this.state.vehicles = vehicles.map(v => ({
                ...v,
                type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
            }));
        } catch (e) { console.error("[SF Fill-ups]", e); }
        this.state.loading = false;
    }

    /** Everything that decides which rows the server must return. */
    _querySig() {
        const s = this.state;
        return JSON.stringify([s.keyword, s.filterGroup, s.filterVehicle, s.page, s.pageSize, s.sortAsc, s.mobileVisibleCount, s.mf]);
    }

    /** Fetch the current page. Skips when nothing changed unless `force`. */
    async _refresh(force = false) {
        const sig = this._querySig();
        if (!force && sig === this._lastSig) return;
        this._lastSig = sig;
        const seq = (this._reqSeq = (this._reqSeq || 0) + 1);
        const s = this.state;
        try {
            const res = await this.orm.call("simply.fleet.fuel.log", "sf_fillup_page", [this._buildDomain()], {
                /* the desktop table shows pageSize rows; the mobile list shows the first
                   mobileVisibleCount rows (infinite scroll) - one request serves both. */
                limit: Math.max(s.pageSize, s.mobileVisibleCount),
                offset: (s.page - 1) * s.pageSize,
                order: s.sortAsc ? "datetime asc, id asc" : "datetime desc, id desc",
            });
            if (seq !== this._reqSeq) return;          // a newer request is already on its way
            this.state.fillups = res.records.map(r => this._decorate(r));
            this.state.total = res.total;
            this.state.statsRaw = res.stats;
            /* e.g. the last row of the last page was just deleted */
            const lastPage = Math.max(1, Math.ceil(res.total / s.pageSize));
            if (s.page > lastPage) s.page = lastPage;
        } catch (e) { console.error("[SF Fill-ups]", e); }
        if (seq === this._reqSeq) this.state.loading = false;
    }

    /** Turn the screen's filters into an Odoo domain (same rules the old in-browser filters used). */
    _buildDomain() {
        const s = this.state;
        const mf = s.mf;
        const d = [];
        if (s.filterVehicle) {
            d.push(["vehicle_id", "=", Number(s.filterVehicle)]);
        } else if (s.filterGroup) {
            const ids = s.vehicles
                .filter(v => Array.isArray(v.group_id) && String(v.group_id[0]) === String(s.filterGroup))
                .map(v => v.id);
            d.push(["vehicle_id", "in", ids]);
        }
        const kw = (s.keyword || "").toLowerCase().trim();
        if (kw) {
            d.push(["vehicle_id", "in", s.vehicles.filter(v => (v.name || "").toLowerCase().includes(kw)).map(v => v.id)]);
        }
        /* the chosen days are Indian Standard Time days; the stored datetime is UTC */
        if (mf.dateFrom) d.push(["datetime", ">=", istDayToServer(mf.dateFrom, "00:00:00")]);
        if (mf.dateTo) d.push(["datetime", "<=", istDayToServer(mf.dateTo, "23:59:59")]);
        d.push(...this._numDomain("odometer", mf.odoOp, mf.odoValue, mf.odoValue2));
        d.push(...this._numDomain("fuel_distance_travelled", mf.distanceOp, mf.distanceValue, mf.distanceValue2));
        d.push(...this._numDomain("liters", mf.quantityOp, mf.quantityValue, mf.quantityValue2));
        d.push(...this._numDomain("total_amount", mf.costOp, mf.costValue, mf.costValue2));
        d.push(...this._numDomain("mileage", mf.efficiencyOp, mf.efficiencyValue, mf.efficiencyValue2));
        d.push(...this._textDomain("filling_station", mf.fillingStationOp, mf.fillingStationValue));
        if (mf.transactionTypeValues.length) d.push(["transaction_type_id", "in", mf.transactionTypeValues.slice()]);
        if (mf.fuelTypeValues.length) d.push(["fuel_type", "in", mf.fuelTypeValues.slice()]);
        d.push(...this._textDomain("card_number", mf.cardNumberOp, mf.cardNumberValue));
        d.push(...this._textDomain("fuel_brand", mf.fuelBrandOp, mf.fuelBrandValue));
        d.push(...this._textDomain("notes", mf.commentsOp, mf.commentsValue));
        return d;
    }

    /** Numeric filter. An empty value counts as 0, as it did in the browser. */
    _numDomain(field, op, v1, v2) {
        const has = (x) => x !== "" && x !== null && x !== undefined;
        const conds = [];
        let zeroMatches;
        if (op === "between") {
            if (!has(v1) && !has(v2)) return [];
            const lo = has(v1) ? parseFloat(v1) : null;
            const hi = has(v2) ? parseFloat(v2) : null;
            if (lo !== null) conds.push([field, ">=", lo]);
            if (hi !== null) conds.push([field, "<=", hi]);
            zeroMatches = (lo === null || 0 >= lo) && (hi === null || 0 <= hi);
        } else {
            if (!has(v1)) return [];
            const n = parseFloat(v1);
            const sym = { gt: ">", lt: "<", eq: "=" }[op];
            if (!sym) return [];
            conds.push([field, sym, n]);
            zeroMatches = op === "gt" ? 0 > n : op === "lt" ? 0 < n : n === 0;
        }
        const anded = conds.length === 2 ? ["&", conds[0], conds[1]] : conds;
        return zeroMatches ? ["|", [field, "=", false], ...anded] : conds;
    }

    /** Text filter (case-insensitive, exact / not exact / contains). */
    _textDomain(field, op, val) {
        if (!val) return [];
        const esc = val.replace(/[\\%_]/g, (c) => "\\" + c);
        if (op === "is") return [[field, "=ilike", esc]];
        if (op === "isnot") return ["|", [field, "=", false], "!", [field, "=ilike", esc]];
        if (op === "contains") return [[field, "ilike", val]];
        return [];
    }

    /** One server row -> the row shape the screen renders. */
    _decorate(r) {
        const currencyName = Array.isArray(r.currency_id) ? r.currency_id[1] : "INR";
        return {
            ...r,
            vehicle_name: Array.isArray(r.vehicle_id) ? r.vehicle_id[1] : (r.vehicle_id || "-"),
            vehicle_id_val: Array.isArray(r.vehicle_id) ? r.vehicle_id[0] : r.vehicle_id,
            driver_name: Array.isArray(r.driver_id) ? r.driver_id[1] : "-",
            vehicle_driver_name: Array.isArray(r.vehicle_driver_id) ? r.vehicle_driver_id[1] : "-",
            transaction_type_val: Array.isArray(r.transaction_type_id) ? r.transaction_type_id[0] : r.transaction_type_id,
            transaction_type_name: Array.isArray(r.transaction_type_id) ? r.transaction_type_id[1] : "-",
            date_iso: r.datetime ? ((serverToIstDate(r.datetime) || new Date(0)).toISOString().slice(0, 10)) : "",
            date_display: this._formatDate(r.datetime),
            odo_display: r.odometer ? (this._fmtNum(r.odometer) + " Km") : "-",
            distance_display: r.missed_previous_fillup ? "Missed fill-up" : (r.fuel_distance_travelled ? (this._fmtNum(r.fuel_distance_travelled) + " Km") : "-"),
            quantity_display: r.liters ? (this._fmtNum(r.liters) + " " + this._qtyUnit(r.fuel_type) + (r.fill_type === "partial" ? " (P)" : "")) : "-",
            quantity_display_mobile: r.liters ? (this._fmtNum(r.liters) + " " + this._qtyUnit(r.fuel_type) + (r.fill_type === "partial" ? "(P)" : "")) : "-",
            cost_display: r.total_amount ? this._formatMoney(r.total_amount, currencyName) : "-",
            efficiency_display: ((r.fill_type === "full" || r.fuel_type === "petrol") && r.mileage) ? (this._fmtEff(r.mileage) + " " + this._effUnit(r.fuel_type)) : "-",
            fuel_type_label: (FUEL_TYPES.find(t => t.value === r.fuel_type) || {}).label || "-",
        };
    }

    _formatDate(dtStr) {
        if (!dtStr) return "-";
        const d = serverToIstDate(dtStr);  // server datetimes are UTC
        if (!d) return dtStr;
        return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
    }

    _formatMoney(val, currency) {
        return val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 3 }) + " " + (currency || "INR");
    }

    /* Plain numbers match the reference: standard digit grouping, up to
       3 decimals, no trailing zeros ("5 Ltr", "45,454,554 Km"). */
    _fmtNum(val) {
        return Number(val).toLocaleString("en-US", { maximumFractionDigits: 3 });
    }

    /* Efficiency has no digit grouping in the reference ("2000000 km/L"). */
    _fmtEff(val) {
        return String(Number(Number(val).toFixed(3)));
    }

    /* ── Stats (the filtering itself now happens on the server) ──────── */
    /* CNG is measured in Kg, every other fuel in Ltr. */
    _qtyUnit(fuelType) { return fuelType === "cng" ? "Kg" : "Ltr"; }
    _effUnit(fuelType) { return fuelType === "cng" ? "km/kg" : "km/L"; }

    get stats() {
        const raw = this.state.statsRaw;
        if (!raw) return { cost: "-", quantity: "-", efficiency: "-" };
        const fmt = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        /* Avg Efficiency = total distance / total quantity over only the
           rows that show an efficiency (verified against the reference).
           Litres and kilograms are never added together: each unit gets its own total. */
        const quantityParts = [];
        const efficiencyParts = [];
        for (const isCng of [false, true]) {
            const u = (raw.units || []).find(x => !!x.cng === isCng);
            if (!u) continue;
            if (u.qty) quantityParts.push(fmt(u.qty) + " " + this._qtyUnit(isCng ? "cng" : ""));
            if (u.eff_qty) efficiencyParts.push(fmt(u.dist / u.eff_qty) + " " + this._effUnit(isCng ? "cng" : ""));
        }
        return {
            cost: raw.cost ? this._formatMoney(raw.cost, raw.currency || "INR") : "-",
            quantity: quantityParts.length ? quantityParts.join(" + ") : "-",
            efficiency: efficiencyParts.length ? efficiencyParts.join(" | ") : "-",
        };
    }

    /* ── Pagination ───────────────────────────────────────────── */
    get total()      { return this.state.total; }
    get totalPages() { return Math.max(1, Math.ceil(this.total / this.state.pageSize)); }
    get isFirstPage(){ return this.state.page <= 1; }
    get isLastPage() { return this.state.page >= this.totalPages; }
    get fromRecord() { return this.total ? (this.state.page - 1) * this.state.pageSize + 1 : 0; }
    get toRecord()   { return Math.min(this.state.page * this.state.pageSize, this.total); }
    get paged() {
        /* Reading every filter here makes this component re-render (and so re-run the
           refresh effect) whenever ANY of them changes - including ones the template
           does not otherwise display, such as the sort order. */
        this._querySig();
        /* the server already returned the right page (see _refresh) */
        return this.state.fillups.slice(0, this.state.pageSize);
    }
    /* Mobile card list — infinite scroll instead of numbered pages. */
    get mobilePaged() {
        return this.state.fillups.slice(0, this.state.mobileVisibleCount);
    }
    /** Any scroll on the page: react only to the scroller that holds the mobile card list. */
    _onAnyScroll(ev) {
        const list = document.querySelector("#sf_fillup_shell_root .sf-mobile-fillup-list");
        if (!list || list.offsetParent === null) return;      // desktop layout: the card list is hidden
        let scroller = ev.target;
        if (scroller === document || scroller === document.documentElement || scroller === document.body) {
            scroller = document.scrollingElement;
        }
        if (!scroller || !scroller.contains || !scroller.contains(list)) return;   // some other scroll area
        this._onMobileListScroll(scroller);
    }
    _onMobileListScroll(el) {
        if (this.state.mobileVisibleCount >= this.state.total) return;
        /* wait for the cards already asked for to arrive, so a quick flick cannot request many pages at once */
        if (this.state.fillups.length < this.state.mobileVisibleCount) return;
        const nearBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 150;
        if (nearBottom) {
            this.state.mobileVisibleCount = Math.min(
                this.state.mobileVisibleCount + MOBILE_PAGE_CHUNK,
                this.state.total
            );
        }
    }
    get pageNums() {
        const t = this.totalPages, p = this.state.page;
        const s = Math.max(1, Math.min(p - 2, t - 4));
        const e = Math.min(t, s + 4);
        const a = [];
        for (let i = s; i <= e; i++) a.push(i);
        return a;
    }

    onFilter(ev)        { this.state.keyword = ev.target.value; this.state.page = 1; }
    onSort()             { this.state.sortAsc = !this.state.sortAsc; }
    gotoPage(p)          { this.state.page = Math.max(1, Math.min(p, this.totalPages)); }
    onPageSize(ev)       { this.state.pageSize = parseInt(ev.target.value) || 10; this.state.page = 1; }

    /* ── Row selection ────────────────────────────────────────── */
    /* Only an Administrator may delete fill-ups (the server enforces it; this hides the buttons). */
    get isAdminUser() { return FUEL_LOG_DELETE_ENABLED && !!session.is_admin; }
    get hasSelection() { return this.state.selectedIds.length > 0; }
    get isAllPagedSelected() {
        return this.paged.length > 0 && this.paged.every(f => this.state.selectedIds.includes(f.id));
    }
    isRowSelected(id) { return this.state.selectedIds.includes(id); }
    onToggleSelectAll(ev) {
        const checked = ev.target.checked;
        const pagedIds = this.paged.map(f => f.id);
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
        const checked = ev.target.checked;
        if (checked) {
            if (!this.state.selectedIds.includes(id)) this.state.selectedIds.push(id);
        } else {
            this.state.selectedIds = this.state.selectedIds.filter(x => x !== id);
        }
    }
    onOpenDeleteSelectedConfirm()  { this.state.showDeleteSelectedConfirm = true; }
    onCloseDeleteSelectedConfirm() { this.state.showDeleteSelectedConfirm = false; }
    async onConfirmDeleteSelected() {
        if (!this.state.selectedIds.length) { this.state.showDeleteSelectedConfirm = false; return; }
        await this.orm.unlink("simply.fleet.fuel.log", this.state.selectedIds);
        this.state.selectedIds = [];
        this.state.showDeleteSelectedConfirm = false;
        await this._refresh(true);
    }

    /* ── Group / vehicle searchable dropdowns ────────────────────── */
    get selectedGroupLabel() {
        if (!this.state.filterGroup) return "All Groups";
        const g = this.state.groups.find(g => String(g.id) === String(this.state.filterGroup));
        return g ? g.name : "All Groups";
    }
    get selectedVehicleLabel() {
        if (!this.state.filterVehicle) return "Search vehicles";
        const v = this.state.vehicles.find(v => String(v.id) === String(this.state.filterVehicle));
        return v ? v.name : "All Vehicles";
    }
    get filteredGroupOptions() {
        const kw = (this.state.groupSearchText || "").toLowerCase().trim();
        let list = this.state.groups;
        if (kw) list = list.filter(g => (g.name || "").toLowerCase().includes(kw));
        return list;
    }
    /* Details panel: original shows only non-empty fields (date, time,
       odometer, quantity, cost/unit, total, fuel type, transaction type). */
    get detailCells() {
        const d = this.state.detail;
        if (!d) return [];
        const cells = [
            ["Date", d.date_display],
            ["Time", d.time_display],
            ["Odometer", d.odo_display],
            ["Quantity", d.quantity_display],
            ["Cost/unit", d.price_display],
            ["Total Cost", d.total_display],
            ["Fuel Type", d.fuel_type_label],
            ["Octane", d.octane],
            ["Fuel Brand", d.fuel_brand],
            ["Filling Station", d.filling_station],
            ["Transaction Type", d.transaction_type_label],
            ["Card Number", d.card_number],
            ["Driver", d.vehicle_driver_name],
            ["Filled By", d.driver_name, true],
        ];
        return cells
            .filter(([, v]) => v !== undefined && v !== null && v !== false && String(v).trim() !== "" && v !== "-")
            .map(([label, value, full]) => ({ label, value, full: !!full }));
    }
    get filteredVehicleOptions() {
        const kw = (this.state.vehicleSearchText || "").toLowerCase().trim();
        let list = this.state.vehicles;
        if (kw) list = list.filter(v => (v.name || "").toLowerCase().includes(kw));
        return list;
    }
    onToggleGroupDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleDropdown = false;
        this.state.showGroupDropdown = !this.state.showGroupDropdown;
        this.state.groupSearchText = "";
        this.state.dropdownExpanded = false;
    }
    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showGroupDropdown = false;
        this.state.showVehicleDropdown = !this.state.showVehicleDropdown;
        this.state.vehicleSearchText = "";
        this.state.dropdownExpanded = false;
    }
    onGroupSearchInput(ev)   { this.state.groupSearchText = ev.target.value; }
    onVehicleSearchInput(ev) { this.state.vehicleSearchText = ev.target.value; }
    onClearGroupSearch()   { this.state.groupSearchText = ""; }
    onClearVehicleSearch() { this.state.vehicleSearchText = ""; }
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
    isGroupSelected(id)   { return String(this.state.filterGroup) === String(id); }
    isVehicleSelected(id) { return String(this.state.filterVehicle) === String(id); }
    onOpenVehicleModal() {
        const d = this.state.detail;
        if (!d) return;
        const v = this.state.vehicles.find(x => x.id === d.vehicle_id_val);
        if (!v) return;
        const mm = [v.brand, v.model].filter(Boolean).join(" ");
        this.state.vehicleModal = {
            name: v.name,
            status: this.vehicleStatusMeta(v),
            cells: [
                { label: "Type", value: v.type_name !== "-" ? v.type_name : "" },
                { label: "License", value: v.license_number },
                { label: "Make & Model", value: mm },
                { label: "Year", value: v.year ? String(v.year) : "" },
                { label: "VIN", value: v.chassis_number },
                { label: "Serial #", value: "" },
            ],
        };
    }
    onCloseVehicleModal() { this.state.vehicleModal = null; }
    isVehicleInactive(v) { return !!v && (v.active === false || v.state === "inactive"); }
    isVehicleIdInactive(id) {
        const v = this.state.vehicles.find(x => x.id === id);
        return this.isVehicleInactive(v);
    }
    vehicleStatusMeta(v) {
        if (this.isVehicleInactive(v)) return VEHICLE_STATUS_META.inactive;
        return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active;
    }
    onSelectGroup(id) {
        this.state.filterGroup = id;
        this.state.filterVehicle = "";
        this.state.page = 1;
        this.state.showGroupDropdown = false;
    }
    onSelectVehicle(id) {
        this.state.filterVehicle = id;
        this.state.page = 1;
        this.state.showVehicleDropdown = false;
    }
    onGlobalDropdownClick(ev) {
        if (!ev.target.closest(".sf-dd-wrap")) {
            this.state.showGroupDropdown = false;
            this.state.showVehicleDropdown = false;
        }
        if (!ev.target.closest(".sf-col-menu-wrap")) {
            this.state.showColumnsMenu = false;
        }
        if (!ev.target.closest(".sf-cal-wrap")) {
            this.state.openCalendarField = null;
        }
    }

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
    get visibleColumnCount() {
        return 2 + this.visibleOrderedColumns.length;
    }
    rowCellValue(row, key) {
        switch (key) {
            case "date": return row.date_display;
            case "odo": return row.odo_display;
            case "distance": return row.distance_display;
            case "quantity": return row.quantity_display;
            case "cost": return row.cost_display;
            case "efficiency": return row.efficiency_display;
            case "driver": return row.driver_name;
            case "vehicleDriver": return row.vehicle_driver_name;
            case "fillingStation": return row.filling_station || "-";
            case "transactionType": return row.transaction_type_name;
            case "cardNumber": return row.card_number || "-";
            case "fuelBrand": return row.fuel_brand || "-";
            case "fuelType": return row.fuel_type_label;
            case "comments": return row.notes || "-";
            default: return "-";
        }
    }
    onToggleColumnsMenu() {
        if (!this.state.showColumnsMenu) {
            /* opening — snapshot the applied state into the draft that the
               menu edits; nothing touches the real table until Apply */
            this.state.draftColumns = { ...this.state.columns };
            this.state.draftColumnOrder = this.state.columnOrder.slice();
        }
        this.state.showColumnsMenu = !this.state.showColumnsMenu;
    }
    onApplyColumns() {
        this.state.columns = this.state.draftColumns;
        this.state.columnOrder = this.state.draftColumnOrder;
        this.state.showColumnsMenu = false;
    }
    onToggleColumn(key) {
        const col = COLUMN_DEFS.find(c => c.key === key);
        if (col && col.locked) return;
        this.state.draftColumns[key] = !this.state.draftColumns[key];
    }
    onHeaderClick(key) {
        if (key === "date") this.onSort();
    }
    /* FLIP animation: capture each row's position right before the reorder,
       then on the next frame invert to the old position and transition back
       to 0 so the other rows visibly slide into place instead of jumping.
       Only run once, on drop — doing this on every dragover (while the
       pointer merely passes over other rows) re-triggers overlapping
       transitions and looks like blurry flicker instead of one clean move. */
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

    /* ── More Filters ─────────────────────────────────────────── */
    get moreFilterCategories() { return MORE_FILTER_CATEGORIES; }
    get dateBucketPresets()    { return DATE_PRESETS; }
    get textOps()              { return TEXT_OPS; }
    get numericOps()           { return NUMERIC_OPS; }
    get fuelTypes()            { return FUEL_TYPE_FILTER_OPTIONS; }
    get transactionTypeOptions() { return this.state.transactionTypes; }

    onMfToggleFuelType(value)        { this._toggleMfArray("fuelTypeValues", value); }
    onMfToggleTransactionType(value) { this._toggleMfArray("transactionTypeValues", value); }
    _toggleMfArray(key, value) {
        const values = this.state.mf[key];
        const idx = values.indexOf(value);
        if (idx === -1) values.push(value);
        else values.splice(idx, 1);
        this.state.page = 1;
    }

    mfOpLabel(ops, value) {
        const found = ops.find(o => o.value === value);
        return found ? found.label : "";
    }

    onOpenMoreFilters()  { this.state.showMoreFilters = true; }
    onCloseMoreFilters() { this.state.showMoreFilters = false; }
    onSelectMoreFilterCategory(cat) { this.state.moreFilterCategory = cat; }
    onMfField(key, value) { this.state.mf[key] = value; this.state.page = 1; }

    onMfDatePreset(ev) {
        const preset = ev.target.value;
        this.state.mf.dateAllTime = preset;
        const today = new Date();
        const toIso = (d) => d.toISOString().slice(0, 10);
        if (preset === "All Time") {
            this.state.mf.dateFrom = "";
            this.state.mf.dateTo = "";
        } else if (preset === "This Month") {
            const start = new Date(today.getFullYear(), today.getMonth(), 1);
            this.state.mf.dateFrom = toIso(start);
            this.state.mf.dateTo = toIso(today);
        } else if (preset === "Last Week") {
            const start = new Date(today);
            start.setDate(today.getDate() - 7);
            this.state.mf.dateFrom = toIso(start);
            this.state.mf.dateTo = toIso(today);
        } else if (preset === "Last Month") {
            const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
            const end = new Date(today.getFullYear(), today.getMonth(), 0);
            this.state.mf.dateFrom = toIso(start);
            this.state.mf.dateTo = toIso(end);
        } else if (preset === "Last 30 Days") {
            const start = new Date(today);
            start.setDate(today.getDate() - 30);
            this.state.mf.dateFrom = toIso(start);
            this.state.mf.dateTo = toIso(today);
        } else if (preset === "Last 90 Days") {
            const start = new Date(today);
            start.setDate(today.getDate() - 90);
            this.state.mf.dateFrom = toIso(start);
            this.state.mf.dateTo = toIso(today);
        } else if (preset === "This Year") {
            const start = new Date(today.getFullYear(), 0, 1);
            this.state.mf.dateFrom = toIso(start);
            this.state.mf.dateTo = toIso(today);
        }
        // "Custom" leaves dateFrom/dateTo untouched for manual entry
        this.state.page = 1;
    }
    onMfDateFrom(ev) { this.state.mf.dateFrom = ev.target.value; this.state.mf.dateAllTime = ""; this.state.page = 1; }
    onMfDateTo(ev)   { this.state.mf.dateTo = ev.target.value; this.state.mf.dateAllTime = ""; this.state.page = 1; }

    /* Custom calendar dropdown reused for every "More Filters" date field —
       native <input type="date"> had a click-to-select reliability issue.
       fieldKey is the mf property being edited (e.g. "dateFrom"). */
    filterDateDisplay(fieldKey) {
        const v = this.state.mf[fieldKey];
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
        const current = this.state.mf[fieldKey];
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
        this.state.mf[fieldKey] = iso;
        this.state.mf.dateAllTime = "";
        this.state.page = 1;
        this.state.openCalendarField = null;
    }

    onClearMoreFilterCategory() {
        const mf = this.state.mf;
        const cat = this.state.moreFilterCategory;
        if (cat === "Date") { mf.dateAllTime = ""; mf.dateFrom = ""; mf.dateTo = ""; }
        else if (cat === "Odo") { mf.odoOp = "gt"; mf.odoValue = ""; mf.odoValue2 = ""; }
        else if (cat === "Distance") { mf.distanceOp = "gt"; mf.distanceValue = ""; mf.distanceValue2 = ""; }
        else if (cat === "Quantity") { mf.quantityOp = "gt"; mf.quantityValue = ""; mf.quantityValue2 = ""; }
        else if (cat === "Total Cost") { mf.costOp = "gt"; mf.costValue = ""; mf.costValue2 = ""; }
        else if (cat === "Efficiency") { mf.efficiencyOp = "gt"; mf.efficiencyValue = ""; mf.efficiencyValue2 = ""; }
        else if (cat === "Filling Station") { mf.fillingStationOp = "is"; mf.fillingStationValue = ""; }
        else if (cat === "Transaction Type") { mf.transactionTypeValues = []; }
        else if (cat === "Card Number") { mf.cardNumberOp = "is"; mf.cardNumberValue = ""; }
        else if (cat === "Fuel Brand") { mf.fuelBrandOp = "is"; mf.fuelBrandValue = ""; }
        else if (cat === "Fuel Type") { mf.fuelTypeValues = []; }
        else if (cat === "Comments") { mf.commentsOp = "is"; mf.commentsValue = ""; }
        this.state.page = 1;
    }

    isMfCategoryActive(cat) {
        const mf = this.state.mf;
        if (cat === "Date") return !!(mf.dateFrom || mf.dateTo);
        if (cat === "Odo") return mf.odoValue !== "" || mf.odoValue2 !== "";
        if (cat === "Distance") return mf.distanceValue !== "" || mf.distanceValue2 !== "";
        if (cat === "Quantity") return mf.quantityValue !== "" || mf.quantityValue2 !== "";
        if (cat === "Total Cost") return mf.costValue !== "" || mf.costValue2 !== "";
        if (cat === "Efficiency") return mf.efficiencyValue !== "" || mf.efficiencyValue2 !== "";
        if (cat === "Filling Station") return mf.fillingStationValue !== "";
        if (cat === "Transaction Type") return mf.transactionTypeValues.length > 0;
        if (cat === "Card Number") return mf.cardNumberValue !== "";
        if (cat === "Fuel Brand") return mf.fuelBrandValue !== "";
        if (cat === "Fuel Type") return mf.fuelTypeValues.length > 0;
        if (cat === "Comments") return mf.commentsValue !== "";
        return false;
    }

    /* ── CRUD ─────────────────────────────────────────────────── */
    async onAddFillup() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_fillup_form", params: {} });
    }
    get canEditDetail() {
        const d = this.state.detail;
        return !!d && !this.isVehicleIdInactive(d.vehicle_id_val);
    }
    async onEditFillup(id, ev) {
        if (ev) ev.stopPropagation();
        /* Inactive vehicle: editing is not allowed, ignore silently. */
        const f = this.state.fillups.find(x => x.id === id);
        if (f && this.isVehicleIdInactive(f.vehicle_id_val)) return;
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_fillup_form", params: { resId: id } });
    }

    async onSelectRow(id) {
        if (this.state.detailSelectedId === id) {
            this.onCloseDetail();
            return;
        }
        this.state.detailSelectedId = id;
        const bundle = await this.orm.call("simply.fleet.fuel.log", "sf_entry_bundle", [id, [
            "vehicle_id", "datetime", "odometer", "liters", "price_per_liter", "total_amount",
            "fuel_type", "fill_type", "octane", "fuel_brand", "filling_station",
            "transaction_type_id", "card_number", "driver_id", "vehicle_driver_id", "notes", "attachment_ids", "currency_id",
        ]]);
        const rec = bundle.rec;
        if (!rec) {
            this.state.detailSelectedId = null;
            return;
        }
        const currencyName = Array.isArray(rec.currency_id) ? rec.currency_id[1] : "INR";

        let attachments = bundle.attachments.map(a => ({
            id: a.id,
            name: a.name,
            url: `/web/content/${a.id}?download=true`,
            thumbUrl: `/web/image/${a.id}/256x256`,
            fullUrl: `/web/image/${a.id}`,
        }));
        try {
            const pend = await this.uploadQueue.getPending("simply.fleet.fuel.log", id);
            pend.forEach((pf, i) => attachments.push({
                id: "pending-" + i, name: pf.name, url: pf.data, thumbUrl: pf.data, pending: true,
            }));
        } catch (e) { /* queue unavailable */ }

        const history = bundle.history || { count: 0, entries: [] };

        this.state.detail = {
            id,
            history,
            vehicle_id_val: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : rec.vehicle_id,
            vehicle_name: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[1] : "-",
            vehicle_type_name: (() => {
                const vid = Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : rec.vehicle_id;
                const v = this.state.vehicles.find(x => x.id === vid);
                return v && v.type_name && v.type_name !== "-" ? v.type_name : "";
            })(),
            date_display: this._formatDate(rec.datetime),
            time_display: this._formatTime(rec.datetime),
            odo_display: rec.odometer ? (this._fmtNum(rec.odometer) + " Km") : "-",
            quantity_display: rec.liters ? (this._fmtNum(rec.liters) + " " + this._qtyUnit(rec.fuel_type) + (rec.fill_type === "partial" ? " (P)" : "")) : "-",
            price_display: rec.price_per_liter ? this._formatMoney(rec.price_per_liter, currencyName) : "-",
            total_display: rec.total_amount ? this._formatMoney(rec.total_amount, currencyName) : "-",
            fuel_type_label: (FUEL_TYPES.find(t => t.value === rec.fuel_type) || {}).label || "-",
            octane: rec.octane,
            fuel_brand: rec.fuel_brand,
            filling_station: rec.filling_station,
            transaction_type_label: Array.isArray(rec.transaction_type_id) ? rec.transaction_type_id[1] : "-",
            card_number: rec.card_number,
            driver_name: Array.isArray(rec.driver_id) ? rec.driver_id[1] : "-",
            vehicle_driver_name: Array.isArray(rec.vehicle_driver_id) ? rec.vehicle_driver_id[1] : "-",
            notes: rec.notes || "",
            attachments,
        };
    }
    onOpenAttachment(att) {
        this.state.imageViewer = { name: att.name, src: att.fullUrl || att.thumbUrl, downloadUrl: att.url, zoom: 1, rotate: 0 };
    }
    onCloseImageViewer() {
        this.state.imageViewer = null;
    }
    onImageZoomIn() {
        const v = this.state.imageViewer;
        if (v) v.zoom = Math.min(v.zoom + 0.25, 3);
    }
    onImageZoomOut() {
        const v = this.state.imageViewer;
        if (v) v.zoom = Math.max(v.zoom - 0.25, 0.5);
    }
    onImageReset() {
        const v = this.state.imageViewer;
        if (v) { v.zoom = 1; v.rotate = 0; }
    }
    onImageRotate() {
        const v = this.state.imageViewer;
        if (v) v.rotate = (v.rotate + 90) % 360;
    }
    onImageDownload() {
        const v = this.state.imageViewer;
        if (v) window.open(v.downloadUrl, "_blank");
    }
    onCloseDetail() {
        this.state.detail = null;
        this.state.detailSelectedId = false;
    }
    onOpenDeleteConfirm() {
        if (!this.state.detail) return;
        this.state.showDeleteConfirm = true;
    }
    onCloseDeleteConfirm() {
        this.state.showDeleteConfirm = false;
    }
    async onConfirmDeleteDetail() {
        if (!this.state.detail) return;
        await this.orm.unlink("simply.fleet.fuel.log", [this.state.detail.id]);
        this.state.showDeleteConfirm = false;
        this.state.detail = null;
        this.state.detailSelectedId = false;
        await this._refresh(true);
    }

    _formatTime(dtStr) {
        if (!dtStr) return "-";
        const d = serverToIstDate(dtStr);  // server datetimes are UTC
        if (!d) return "-";
        return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC" });
    }
}

registry.category("actions").add("sf_fillup_shell", SfFillupShellView);
