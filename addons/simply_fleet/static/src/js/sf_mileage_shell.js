/** @odoo-module **/

import { Component, useState, useRef, onMounted, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Content-only page for Daily Mileage.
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

const MORE_FILTER_CATEGORIES = ["Entered By", "Date", "Starting Odo", "Ending Odo", "Distance", "Comments"];
const MOBILE_PAGE_CHUNK = 20;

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

/* Vehicle status badge shown in the vehicle dropdown — driven by
   simply.fleet.vehicle.state, not the archive (active) flag. */
const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};

class SfMileageShellView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_mileage_shell_root">

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Daily Mileage</span>
            <a class="sf-explore-link">Explore</a>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-add-btn" t-on-click="onAddMileage">Add Mileage</button>
        </div>
    </div>

    <div class="sf-card sf-log-list-panel">
        <div class="sf-fbar">
            <t t-if="state.selectedIds.length">
                <button class="sf-morefilter-btn" t-on-click="onOpenDeleteSelectedConfirm">Delete Selected</button>
            </t>
            <t t-else="">
            <span class="sf-fbar-mobile-icon">
                <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:22px;height:22px;"/>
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
                        <div class="sf-dd-title">All groups</div>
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
                        <div class="sf-dd-title">All vehicles</div>
                        <div class="sf-dd-search">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                            <input type="text" t-att-value="state.vehicleSearchText" t-on-input="onVehicleSearchInput" placeholder="name, make, model or lic" autofocus="autofocus"/>
                            <label class="sf-dd-search-label">name, make, model or lic</label>
                            <t t-if="state.vehicleSearchText">
                                <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearVehicleSearch" aria-label="Clear search">&#10005;</button>
                            </t>
                        </div>
                        <div class="sf-dd-list">
                            <div class="sf-dd-item" t-att-class="!state.filterVehicle ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicle('')">All Vehicles</div>
                            <t t-foreach="filteredVehicleOptions" t-as="v" t-key="v.id">
                                <div class="sf-dd-item sf-dd-veh-item" t-att-class="this.isVehicleSelected(v.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicle(v.id)">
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
            <div class="sf-more-menu-wrap">
                <button class="sf-morebtn" t-on-click.stop="onToggleMoreMenu" aria-label="More options">&#8942;</button>
                <t t-if="state.showMoreMenu">
                    <div class="sf-more-menu" t-on-click.stop="() => {}">
                        <button class="sf-more-menu-item" t-on-click="onExportPdf">Export PDF</button>
                        <button class="sf-more-menu-item" t-on-click="onExportCsv">Export CSV</button>
                        <button class="sf-more-menu-item" t-on-click="onOpenImport">Import</button>
                    </div>
                </t>
            </div>
            </t>
        </div>

        <div class="sf-mileage-stat-row">
            <div class="sf-mileage-stat-label">Distance</div>
            <div class="sf-mileage-stat-value"><t t-esc="totalDistanceDisplay"/></div>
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
                        <col style="width:150px"/>
                        <col style="width:120px"/>
                        <col style="width:128px"/>
                        <col style="width:128px"/>
                        <col style="width:128px"/>
                        <col/>
                    </colgroup>
                    <thead>
                        <tr class="sf-col-row">
                            <th class="sf-th-chk"><input type="checkbox" t-ref="selectAllChk" t-att-checked="isAllPagedSelected" t-on-change="onToggleSelectAll"/></th>
                            <th class="sf-th-veh">Vehicle</th>
                            <th class="sf-th-station">Entered By</th>
                            <th class="sf-th-date" style="cursor:pointer;" t-on-click="onSort">
                                Date
                                <t t-if="state.sortAsc"> &#8743;</t>
                                <t t-else=""> &#8744;</t>
                            </th>
                            <th class="sf-th-odo">Starting Odo</th>
                            <th class="sf-th-odo">Ending Odo</th>
                            <th class="sf-th-odo">Distance</th>
                            <th class="sf-th-station">Comments</th>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="paged.length === 0">
                            <tr>
                                <td colspan="8">
                                    <div class="sf-empty-state">
                                        <svg class="sf-empty-svg" viewBox="0 0 64 64" fill="none">
                                            <rect x="8" y="6" width="48" height="56" rx="4" stroke="#dee2e6" stroke-width="2"/>
                                            <line x1="18" y1="22" x2="46" y2="22" stroke="#dee2e6" stroke-width="2" stroke-linecap="round"/>
                                            <line x1="18" y1="31" x2="46" y2="31" stroke="#dee2e6" stroke-width="2" stroke-linecap="round"/>
                                            <line x1="18" y1="40" x2="36" y2="40" stroke="#dee2e6" stroke-width="2" stroke-linecap="round"/>
                                            <circle cx="48" cy="50" r="10" fill="#1a3a6c"/>
                                            <line x1="44" y1="50" x2="52" y2="50" stroke="white" stroke-width="2" stroke-linecap="round"/>
                                            <line x1="48" y1="46" x2="48" y2="54" stroke="white" stroke-width="2" stroke-linecap="round"/>
                                        </svg>
                                        <div class="sf-empty-title">No Mileage Entries Yet</div>
                                        <div class="sf-empty-desc">Log a vehicle's starting and ending odometer for the day.</div>
                                        <button class="sf-add-btn" t-on-click="onAddMileage">Add Mileage</button>
                                    </div>
                                </td>
                            </tr>
                        </t>
                        <t t-foreach="paged" t-as="m" t-key="m.id">
                            <tr class="sf-row" t-att-class="m.id === state.detailSelectedId ? 'sf-row-selected' : ''" t-on-click="() => this.onSelectRow(m.id)">
                                <td class="sf-td-chk">
                                    <input type="checkbox" t-att-checked="isRowSelected(m.id)" t-on-click.stop="() => {}" t-on-change="(ev) => this.onToggleRowSelect(m.id, ev)"/>
                                </td>
                                <td class="sf-td-veh">
                                    <div class="sf-asset-cell">
                                        <span class="sf-asset-avatar">
                                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                                        </span>
                                        <t t-esc="m.vehicle_name || '-'"/>
                                    </div>
                                </td>
                                <td class="sf-td-station"><t t-esc="m.driver_name"/></td>
                                <td class="sf-td-date"><t t-esc="m.date_display"/></td>
                                <td class="sf-td-odo"><t t-esc="m.start_km_display"/></td>
                                <td class="sf-td-odo"><t t-esc="m.end_km_display"/></td>
                                <td class="sf-td-odo"><t t-esc="m.distance_display"/></td>
                                <td class="sf-td-station"><t t-esc="m.comments || '-'"/></td>
                            </tr>
                        </t>
                    </tbody>
                </table>
            </div>

            <div class="sf-mobile-mileage-list">
                <t t-if="mobilePaged.length === 0">
                    <div class="sf-mmc-empty">
                        <div class="sf-mmc-empty-title">No Mileage Entries Yet</div>
                        <div class="sf-mmc-empty-desc">Log a vehicle's starting and ending odometer for the day.</div>
                    </div>
                </t>
                <t t-foreach="mobilePaged" t-as="m" t-key="m.id">
                    <div class="sf-mmc-row" t-on-click="() => this.onEditMileage(m.id)">
                        <span class="sf-mmc-avatar">
                            <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:26px;height:26px;"/>
                        </span>
                        <div class="sf-mmc-main">
                            <div class="sf-mmc-vehicle"><t t-esc="m.vehicle_name"/></div>
                            <div class="sf-mmc-line">
                                <span class="sf-mmc-date"><t t-esc="m.date_display"/></span>
                                <span class="sf-mmc-distance">Distance: <t t-esc="m.distance_display"/></span>
                            </div>
                            <div class="sf-mmc-line">
                                <span class="sf-mmc-odo">Odo: <t t-esc="m.is_distance_entry ? '-' : (m.end_km_display !== '-' ? m.end_km_display : m.start_km_display)"/></span>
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
                <span class="sf-log-detail-title">Mileage Details</span>
                <div class="sf-log-detail-actions">
                    <span class="sf-log-detail-icon-btn" title="Edit" t-on-click="() => this.onEditMileage(state.detail.id)">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                    </span>
                    <span class="sf-log-detail-icon-btn" title="Delete" t-on-click="onOpenDeleteConfirm">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                    </span>
                    <span class="sf-log-detail-icon-btn" title="Close" t-on-click="onCloseDetail">&#10005;</span>
                </div>
            </div>
            <div class="sf-log-detail-veh">
                <span class="sf-asset-avatar sf-log-detail-avatar">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                </span>
                <a class="sf-log-detail-veh-link" t-on-click="() => this.onEditMileage(state.detail.id)"><t t-esc="state.detail.vehicle_name"/></a>
            </div>
            <div class="sf-log-detail-body">
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Entered By</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.driver_name"/></div>
                    </div>
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Date</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.date_display"/></div>
                    </div>
                </div>
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Starting Odo</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.start_km_display"/></div>
                    </div>
                    <t t-if="state.detail.end_km_display !== '-'">
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Ending Odo</div>
                            <div class="sf-log-detail-value"><t t-esc="state.detail.end_km_display"/></div>
                        </div>
                    </t>
                </div>
                <t t-if="state.detail.distance_display !== '-'">
                    <div class="sf-log-detail-field">
                        <div class="sf-log-detail-label">Distance</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.distance_display"/></div>
                    </div>
                </t>
                <div class="sf-log-detail-field">
                    <div class="sf-log-detail-label">Comments</div>
                    <div class="sf-log-detail-value"><t t-esc="state.detail.comments || '-'"/></div>
                </div>
            </div>
        </div>
        </t>
        </div>
    </div>

    <button type="button" class="sf-mobile-fab" t-on-click="onAddMileage" aria-label="Add Mileage">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        <span>Add</span>
    </button>

    <!-- ═══════════════ IMPORT MODAL ═══════════════ -->
    <t t-if="state.showImport">
        <div class="sf-confirm-overlay" t-on-click="onCloseImport">
            <div class="sf-confirm-dialog sf-import-box" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseImport">&#10005;</span>
                <div class="sf-import-title">Import Daily Mileage</div>
                <div class="sf-import-help">
                    Upload a CSV file with the columns <b>Vehicle, Entered By, Date, Starting Odo, Ending Odo, Comments</b>
                    (or <b>Distance</b> instead of the two odometer columns). Dates look like 2026-12-31 or 31-12-2026.
                    Nothing is saved unless every row is valid.
                </div>
                <div class="sf-import-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onDownloadSample">Download sample</button>
                    <label class="sf-confirm-btn-no sf-import-file-btn">
                        Choose file
                        <input type="file" accept=".csv" style="display:none" t-on-change="onImportFile"/>
                    </label>
                    <span class="sf-import-filename"><t t-esc="state.importFileName or 'No file chosen'"/></span>
                </div>
                <t t-if="state.importBusy"><div class="sf-import-msg">Checking&#8230;</div></t>
                <t t-if="state.importError"><div class="sf-import-msg sf-import-err"><t t-esc="state.importError"/></div></t>
                <t t-if="state.importResult">
                    <t t-if="state.importResult.error_count">
                        <div class="sf-import-msg sf-import-err">
                            <t t-esc="state.importResult.error_count"/> of <t t-esc="state.importResult.total"/> rows have a problem — nothing was imported:
                            <ul>
                                <t t-foreach="state.importResult.errors" t-as="er" t-key="er.line">
                                    <li>Line <t t-esc="er.line"/>: <t t-esc="er.message"/></li>
                                </t>
                            </ul>
                        </div>
                    </t>
                    <t t-else="">
                        <div class="sf-import-msg sf-import-ok"><t t-esc="state.importResult.total"/> <t t-esc="state.importResult.total === 1 ? 'row is' : 'rows are'"/> valid and ready to import.</div>
                    </t>
                </t>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseImport">Cancel</button>
                    <button class="sf-confirm-btn-yes" t-att-disabled="!state.importResult or state.importResult.error_count or state.importBusy" t-on-click="onConfirmImport">Import</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ DELETE CONFIRM MODAL (single record) ═══════════════ -->
    <t t-if="state.showDeleteConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseDeleteConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Are you sure you want to delete this mileage record?
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteDetail">Yes</button>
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
                    Are you sure you want to delete the selected mileage entries?
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteSelectedConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteSelected">Yes</button>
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

                        <t t-if="state.moreFilterCategory === 'Entered By'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-entered-by" t-att-checked="state.mfDraft.enteredByOp === op.value" t-on-change="() => this.onMfField('enteredByOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mfDraft.enteredByOp)" t-att-value="state.mfDraft.enteredByValue" t-on-input="(ev) => this.onMfField('enteredByValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Date'">
                            <select class="sf-mf-select" t-on-change="onMfDatePreset">
                                <t t-foreach="dateBucketPresets" t-as="p" t-key="p">
                                    <option t-att-value="p" t-att-selected="p === state.mfDraft.dateAllTime"><t t-esc="p"/></option>
                                </t>
                            </select>
                            <div class="sf-mf-cal-row">
                                <div class="sf-cal-wrap">
                                    <button type="button" class="sf-mf-input sf-cal-toggle" t-on-click="(ev) => this.onToggleFilterCalendar('dateFrom', ev)">
                                        <span t-att-class="state.mfDraft.dateFrom ? '' : 'sf-cal-placeholder'"><t t-esc="filterDateDisplay('dateFrom') || 'dd-mm-yyyy'"/></span>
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
                                                            t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.mfDraft.dateFrom ? ' sf-cal-day-selected' : '')"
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
                                        <span t-att-class="state.mfDraft.dateTo ? '' : 'sf-cal-placeholder'"><t t-esc="filterDateDisplay('dateTo') || 'dd-mm-yyyy'"/></span>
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
                                                            t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.mfDraft.dateTo ? ' sf-cal-day-selected' : '')"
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

                        <t t-if="state.moreFilterCategory === 'Starting Odo'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-start-odo" t-att-checked="state.mfDraft.startOdoOp === op.value" t-on-change="() => this.onMfField('startOdoOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mfDraft.startOdoOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mfDraft.startOdoValue" t-on-input="(ev) => this.onMfField('startOdoValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mfDraft.startOdoValue2" t-on-input="(ev) => this.onMfField('startOdoValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-value="state.mfDraft.startOdoValue" t-on-input="(ev) => this.onMfField('startOdoValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Ending Odo'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-end-odo" t-att-checked="state.mfDraft.endOdoOp === op.value" t-on-change="() => this.onMfField('endOdoOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mfDraft.endOdoOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mfDraft.endOdoValue" t-on-input="(ev) => this.onMfField('endOdoValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mfDraft.endOdoValue2" t-on-input="(ev) => this.onMfField('endOdoValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-value="state.mfDraft.endOdoValue" t-on-input="(ev) => this.onMfField('endOdoValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Distance'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-distance" t-att-checked="state.mfDraft.distanceOp === op.value" t-on-change="() => this.onMfField('distanceOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mfDraft.distanceOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mfDraft.distanceValue" t-on-input="(ev) => this.onMfField('distanceValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mfDraft.distanceValue2" t-on-input="(ev) => this.onMfField('distanceValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-value="state.mfDraft.distanceValue" t-on-input="(ev) => this.onMfField('distanceValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Comments'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-comments" t-att-checked="state.mfDraft.commentsOp === op.value" t-on-change="() => this.onMfField('commentsOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mfDraft.commentsOp)" t-att-value="state.mfDraft.commentsValue" t-on-input="(ev) => this.onMfField('commentsValue', ev.target.value)"/>
                        </t>
                    </div>
                </div>
                <div class="sf-mf-footer">
                    <button class="sf-mf-apply-btn" t-on-click="onApplyMoreFilters">Apply</button>
                </div>
            </div>
        </div>
    </t>

</div>`;

    setup() {
        this.orm    = useService("orm");
        this.action = useService("action");
        this.selectAllRef = useRef("selectAllChk");
        this.logTableColRef = useRef("logTableCol");
        useExternalListener(window, "click", (ev) => this.onGlobalDropdownClick(ev));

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
            openCalendarField: null,
            filterCalendarMonth: new Date(),
            entries: [],
            groups: [],
            vehicles: [],
            keyword: "",
            filterGroup: "",
            filterVehicle: "",
            page: 1,
            pageSize: 10,
            mobileVisibleCount: MOBILE_PAGE_CHUNK,
            sortAsc: false,
            selectedIds: [],
            showDeleteSelectedConfirm: false,
            showMoreMenu: false,
            showImport: false,
            importFileName: "",
            importFileB64: "",
            importBusy: false,
            importError: "",
            importResult: null,

            detail: null,
            detailSelectedId: false,
            showDeleteConfirm: false,

            showGroupDropdown: false,
            showVehicleDropdown: false,
            groupSearchText: "",
            vehicleSearchText: "",
            dropdownExpanded: false,

            showMoreFilters: false,
            moreFilterCategory: "Entered By",
            /* `mf` holds the committed (applied) filter criteria used by
               _applyMoreFilters(); `mfDraft` is a working copy the modal
               edits. Draft is only copied into `mf` on Apply — closing via
               the X discards it so uncommitted edits never take effect. */
            mf: this._emptyMfState(),
            mfDraft: this._emptyMfState(),
        });

        onMounted(async () => {
            await this._load();
            const scrollEl = this.logTableColRef.el;
            if (scrollEl) scrollEl.addEventListener("scroll", () => this._onMobileListScroll(scrollEl));
        });
    }

    /* ── Data loading ─────────────────────────────────────────── */
    async _load() {
        this.state.loading = true;
        try {
            const [records, groups, vehicles] = await Promise.all([
                this.orm.searchRead(
                    "simply.fleet.mileage",
                    [],
                    ["id", "vehicle_id", "driver_id", "date", "start_km", "end_km", "distance", "comments", "is_distance_entry"],
                    { order: "date desc, id desc", limit: 0 }
                ),
                this.orm.searchRead("simply.fleet.vehicle.group", [], ["id", "name"], { limit: 0 }),
                this.orm.searchRead(
                    "simply.fleet.vehicle",
                    [],
                    ["id", "name", "group_id", "vehicle_type_id", "state"],
                    { limit: 0, context: { active_test: false } }
                ),
            ]);

            this.state.groups = groups;
            this.state.vehicles = vehicles.map(v => ({
                ...v,
                type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
            }));

            this.state.entries = records.map(r => ({
                ...r,
                vehicle_name: Array.isArray(r.vehicle_id) ? r.vehicle_id[1] : "-",
                vehicle_id_val: Array.isArray(r.vehicle_id) ? r.vehicle_id[0] : r.vehicle_id,
                driver_name: Array.isArray(r.driver_id) ? r.driver_id[1] : "-",
                date_display: this._formatDate(r.date),
                start_km_display: r.start_km ? (Math.round(r.start_km).toLocaleString("en-IN") + " Km") : "-",
                end_km_display: r.end_km ? (Math.round(r.end_km).toLocaleString("en-IN") + " Km") : "-",
                distance_display: r.distance ? (Math.round(r.distance).toLocaleString("en-IN") + " Km") : "-",
            }));
        } catch (e) { console.error("[SF Mileage]", e); }
        this.state.loading = false;
    }

    _formatDate(dateStr) {
        if (!dateStr) return "-";
        const d = new Date(dateStr + "T00:00:00");
        if (isNaN(d)) return dateStr;
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }

    /* ── Filtering ────────────────────────────────────────────── */
    get filtered() {
        const kw = (this.state.keyword || "").toLowerCase().trim();
        let list = this.state.entries;
        if (this.state.filterVehicle) {
            list = list.filter(r => String(r.vehicle_id_val) === String(this.state.filterVehicle));
        } else if (this.state.filterGroup) {
            const vehIdsInGroup = new Set(
                this.state.vehicles
                    .filter(v => Array.isArray(v.group_id) && String(v.group_id[0]) === String(this.state.filterGroup))
                    .map(v => v.id)
            );
            list = list.filter(r => vehIdsInGroup.has(r.vehicle_id_val));
        }
        if (kw) {
            list = list.filter(r =>
                (r.vehicle_name || "").toLowerCase().includes(kw) ||
                (r.driver_name || "").toLowerCase().includes(kw) ||
                (r.comments || "").toLowerCase().includes(kw)
            );
        }
        list = this._applyMoreFilters(list);
        return this.state.sortAsc ? list.slice().reverse() : list;
    }

    _matchNumeric(fieldVal, op, val1, val2) {
        if (op === "between") {
            if (val1 === "" && val2 === "") return true;
            const v = fieldVal || 0;
            const lo = val1 !== "" ? parseFloat(val1) : -Infinity;
            const hi = val2 !== "" ? parseFloat(val2) : Infinity;
            return v >= lo && v <= hi;
        }
        if (val1 === "") return true;
        const v = fieldVal || 0;
        const n = parseFloat(val1);
        if (op === "gt") return v > n;
        if (op === "lt") return v < n;
        if (op === "eq") return v === n;
        return true;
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

    _applyMoreFilters(list) {
        const mf = this.state.mf;
        list = list.filter(r => this._matchText(r.driver_name, mf.enteredByOp, mf.enteredByValue));
        if (mf.dateFrom) list = list.filter(r => r.date && r.date >= mf.dateFrom);
        if (mf.dateTo) list = list.filter(r => r.date && r.date <= mf.dateTo);
        list = list.filter(r => this._matchNumeric(r.start_km, mf.startOdoOp, mf.startOdoValue, mf.startOdoValue2));
        list = list.filter(r => this._matchNumeric(r.end_km, mf.endOdoOp, mf.endOdoValue, mf.endOdoValue2));
        list = list.filter(r => this._matchNumeric(r.distance, mf.distanceOp, mf.distanceValue, mf.distanceValue2));
        list = list.filter(r => this._matchText(r.comments, mf.commentsOp, mf.commentsValue));
        return list;
    }

    get totalDistanceDisplay() {
        const total = this.filtered.reduce((sum, r) => sum + (r.distance || 0), 0);
        if (!total) return "-";
        return Math.round(total).toLocaleString("en-IN") + " Km";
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
    /* Mobile card list — infinite scroll instead of numbered pages. */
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
    get pageNums() {
        const t = this.totalPages, p = this.state.page;
        const s = Math.max(1, Math.min(p - 2, t - 4));
        const e = Math.min(t, s + 4);
        const a = [];
        for (let i = s; i <= e; i++) a.push(i);
        return a;
    }

    onFilter(ev)   { this.state.keyword = ev.target.value; this.state.page = 1; }
    onSort()       { this.state.sortAsc = !this.state.sortAsc; }
    gotoPage(p)    { this.state.page = Math.max(1, Math.min(p, this.totalPages)); }
    onPageSize(ev) { this.state.pageSize = parseInt(ev.target.value) || 10; this.state.page = 1; }

    /* ── Row selection / bulk delete ─────────────────────────────── */
    get isAllPagedSelected() {
        return this.paged.length > 0 && this.paged.every(m => this.state.selectedIds.includes(m.id));
    }
    isRowSelected(id) { return this.state.selectedIds.includes(id); }
    onToggleSelectAll(ev) {
        if (ev.target.checked) {
            const ids = new Set(this.state.selectedIds);
            this.paged.forEach(m => ids.add(m.id));
            this.state.selectedIds = Array.from(ids);
        } else {
            const pagedIds = new Set(this.paged.map(m => m.id));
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
    onOpenDeleteSelectedConfirm()  { this.state.showDeleteSelectedConfirm = true; }
    onCloseDeleteSelectedConfirm() { this.state.showDeleteSelectedConfirm = false; }
    async onConfirmDeleteSelected() {
        if (!this.state.selectedIds.length) { this.state.showDeleteSelectedConfirm = false; return; }
        await this.orm.unlink("simply.fleet.mileage", this.state.selectedIds);
        this.state.selectedIds = [];
        this.state.showDeleteSelectedConfirm = false;
        await this._load();
    }

    /* ── Group / vehicle searchable dropdowns ────────────────────── */
    get selectedGroupLabel() {
        if (!this.state.filterGroup) return "All Groups";
        const g = this.state.groups.find(g => String(g.id) === String(this.state.filterGroup));
        return g ? g.name : "All Groups";
    }
    get selectedVehicleLabel() {
        if (!this.state.filterVehicle) return "All vehicles";
        const v = this.state.vehicles.find(v => String(v.id) === String(this.state.filterVehicle));
        return v ? v.name : "All vehicles";
    }
    get filteredGroupOptions() {
        const kw = (this.state.groupSearchText || "").toLowerCase().trim();
        let list = this.state.groups;
        if (kw) list = list.filter(g => (g.name || "").toLowerCase().includes(kw));
        return list;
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
    vehicleStatusMeta(v) { return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active; }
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
        this.state.showMoreMenu = false;
        if (!ev.target.closest(".sf-dd-wrap")) {
            this.state.showGroupDropdown = false;
            this.state.showVehicleDropdown = false;
        }
        if (!ev.target.closest(".sf-cal-wrap")) {
            this.state.openCalendarField = null;
        }
    }


    /* ── ⋮ menu: Export PDF / Export CSV / Import ─────────────────── */
    onToggleMoreMenu() { this.state.showMoreMenu = !this.state.showMoreMenu; }

    _exportRows() {
        return this.filtered.map(r => [
            r.vehicle_name === "-" ? "" : r.vehicle_name,
            r.driver_name === "-" ? "" : r.driver_name,
            r.date || "",
            r.is_distance_entry ? "" : (r.start_km || ""),
            r.is_distance_entry ? "" : (r.end_km || ""),
            r.distance || 0,
            r.comments || "",
        ]);
    }
    onExportCsv() {
        this.state.showMoreMenu = false;
        const head = ["Vehicle", "Entered By", "Date", "Starting Odo", "Ending Odo", "Distance", "Comments"];
        const esc = (v) => {
            const t = String(v ?? "");
            return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
        };
        const csv = [head, ...this._exportRows()].map(r => r.map(esc).join(",")).join("\r\n");
        const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
        this._download(blob, "daily_mileage.csv");
    }
    onDownloadSample() {
        const csv = "Vehicle,Entered By,Date,Starting Odo,Ending Odo,Distance,Comments\r\n"
            + "MP04XX1234,,2026-12-01,10000,10120,,Sample row with odometer readings\r\n"
            + "MP04XX1234,,2026-12-02,,,85,Sample row with distance only\r\n";
        this._download(new Blob([csv], { type: "text/csv;charset=utf-8" }), "daily_mileage_sample.csv");
    }
    _download(blob, name) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    onExportPdf() {
        this.state.showMoreMenu = false;
        const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        const rows = this.filtered.map(r => `<tr><td>${esc(r.vehicle_name)}</td><td>${esc(r.driver_name)}</td><td>${esc(r.date_display)}</td><td>${esc(r.start_km_display)}</td><td>${esc(r.end_km_display)}</td><td>${esc(r.distance_display)}</td><td>${esc(r.comments || "-")}</td></tr>`).join("");
        const html = `<!doctype html><html><head><meta charset="utf-8"><title>Daily Mileage</title>
            <style>body{font-family:Arial,sans-serif;font-size:12px;color:#000;margin:20px}
            h2{margin:0 0 4px}p{margin:0 0 12px;color:#555}
            table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:5px 8px;text-align:left}
            th{background:#f2f4f7}</style></head><body>
            <h2>Daily Mileage</h2><p>Total distance: ${esc(this.totalDistanceDisplay)} &middot; ${this.filtered.length} entries</p>
            <table><thead><tr><th>Vehicle</th><th>Entered By</th><th>Date</th><th>Starting Odo</th><th>Ending Odo</th><th>Distance</th><th>Comments</th></tr></thead>
            <tbody>${rows}</tbody></table></body></html>`;
        const frame = document.createElement("iframe");
        frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
        document.body.appendChild(frame);
        frame.contentDocument.open(); frame.contentDocument.write(html); frame.contentDocument.close();
        setTimeout(() => {
            frame.contentWindow.focus(); frame.contentWindow.print();
            setTimeout(() => frame.remove(), 3000);
        }, 300);
    }

    onOpenImport() {
        this.state.showMoreMenu = false;
        this.state.showImport = true;
        this.state.importFileName = ""; this.state.importFileB64 = "";
        this.state.importError = ""; this.state.importResult = null; this.state.importBusy = false;
    }
    onCloseImport() { this.state.showImport = false; }
    async onImportFile(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        this.state.importFileName = file.name;
        this.state.importError = ""; this.state.importResult = null;
        const b64 = await new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result).split(",")[1] || "");
            fr.onerror = reject;
            fr.readAsDataURL(file);
        });
        this.state.importFileB64 = b64;
        await this._runImport(true);
    }
    async _runImport(dryRun) {
        this.state.importBusy = true;
        try {
            this.state.importResult = await this.orm.call(
                "simply.fleet.mileage", "sf_mileage_import",
                [this.state.importFileB64, this.state.importFileName, dryRun]
            );
        } catch (e) {
            this.state.importError = (e && e.data && e.data.message) || "The file could not be checked.";
        }
        this.state.importBusy = false;
    }
    async onConfirmImport() {
        if (!this.state.importResult || this.state.importResult.error_count) return;
        await this._runImport(false);
        if (this.state.importResult && !this.state.importResult.error_count && this.state.importResult.created) {
            this.state.showImport = false;
            await this._load();
        }
    }

    /* ── More filters modal ──────────────────────────────────────── */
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
            enteredByOp: "is", enteredByValue: "",
            dateAllTime: "", dateFrom: "", dateTo: "",
            startOdoOp: "gt", startOdoValue: "", startOdoValue2: "",
            endOdoOp: "gt", endOdoValue: "", endOdoValue2: "",
            distanceOp: "gt", distanceValue: "", distanceValue2: "",
            commentsOp: "is", commentsValue: "",
        };
    }
    onOpenMoreFilters()  {
        this.state.mfDraft = { ...this.state.mf };
        this.state.showMoreFilters = true;
    }
    onCloseMoreFilters() {
        /* Discard the draft — any edits made without clicking Apply are lost. */
        this.state.showMoreFilters = false;
    }
    onApplyMoreFilters() {
        this.state.mf = { ...this.state.mfDraft };
        this.state.page = 1;
        this.state.showMoreFilters = false;
    }
    onSelectMoreFilterCategory(cat) { this.state.moreFilterCategory = cat; }
    onClearMoreFilterCategory() {
        const mf = this.state.mfDraft;
        const cat = this.state.moreFilterCategory;
        if (cat === "Entered By") { mf.enteredByOp = "is"; mf.enteredByValue = ""; }
        else if (cat === "Date") { mf.dateAllTime = ""; mf.dateFrom = ""; mf.dateTo = ""; }
        else if (cat === "Starting Odo") { mf.startOdoOp = "gt"; mf.startOdoValue = ""; mf.startOdoValue2 = ""; }
        else if (cat === "Ending Odo") { mf.endOdoOp = "gt"; mf.endOdoValue = ""; mf.endOdoValue2 = ""; }
        else if (cat === "Distance") { mf.distanceOp = "gt"; mf.distanceValue = ""; mf.distanceValue2 = ""; }
        else if (cat === "Comments") { mf.commentsOp = "is"; mf.commentsValue = ""; }
    }
    isMfCategoryActive(cat) {
        const mf = this.state.mfDraft;
        if (cat === "Entered By") return mf.enteredByValue !== "";
        if (cat === "Date") return !!(mf.dateFrom || mf.dateTo);
        if (cat === "Starting Odo") return mf.startOdoValue !== "" || mf.startOdoValue2 !== "";
        if (cat === "Ending Odo") return mf.endOdoValue !== "" || mf.endOdoValue2 !== "";
        if (cat === "Distance") return mf.distanceValue !== "" || mf.distanceValue2 !== "";
        if (cat === "Comments") return mf.commentsValue !== "";
        return false;
    }
    onMfDatePreset(ev) {
        const preset = ev.target.value;
        this.state.mfDraft.dateAllTime = preset;
        const today = new Date();
        const toIso = (d) => d.toISOString().slice(0, 10);
        if (preset === "All Time") {
            this.state.mfDraft.dateFrom = "";
            this.state.mfDraft.dateTo = "";
        } else if (preset === "This Month") {
            const start = new Date(today.getFullYear(), today.getMonth(), 1);
            this.state.mfDraft.dateFrom = toIso(start);
            this.state.mfDraft.dateTo = toIso(today);
        } else if (preset === "Last Week") {
            const start = new Date(today);
            start.setDate(today.getDate() - 7);
            this.state.mfDraft.dateFrom = toIso(start);
            this.state.mfDraft.dateTo = toIso(today);
        } else if (preset === "Last Month") {
            const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
            const end = new Date(today.getFullYear(), today.getMonth(), 0);
            this.state.mfDraft.dateFrom = toIso(start);
            this.state.mfDraft.dateTo = toIso(end);
        } else if (preset === "Last 30 Days") {
            const start = new Date(today);
            start.setDate(today.getDate() - 30);
            this.state.mfDraft.dateFrom = toIso(start);
            this.state.mfDraft.dateTo = toIso(today);
        } else if (preset === "Last 90 Days") {
            const start = new Date(today);
            start.setDate(today.getDate() - 90);
            this.state.mfDraft.dateFrom = toIso(start);
            this.state.mfDraft.dateTo = toIso(today);
        } else if (preset === "This Year") {
            const start = new Date(today.getFullYear(), 0, 1);
            this.state.mfDraft.dateFrom = toIso(start);
            this.state.mfDraft.dateTo = toIso(today);
        }
        // "Custom" leaves dateFrom/dateTo untouched for manual entry
    }
    onMfDateFrom(ev) { this.state.mfDraft.dateFrom = ev.target.value; this.state.mfDraft.dateAllTime = ""; }
    onMfDateTo(ev)   { this.state.mfDraft.dateTo = ev.target.value; this.state.mfDraft.dateAllTime = ""; }
    onMfField(key, val) { this.state.mfDraft[key] = val; }

    /* Custom calendar dropdown reused for every "More Filters" date field —
       native <input type="date"> had a click-to-select reliability issue.
       fieldKey is the mfDraft property being edited (e.g. "dateFrom"). */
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
        this.state.mfDraft.dateAllTime = "";
        this.state.openCalendarField = null;
    }

    /* ── Row detail panel ────────────────────────────────────────── */
    async onSelectRow(id) {
        if (this.state.detailSelectedId === id) {
            this.onCloseDetail();
            return;
        }
        this.state.detailSelectedId = id;
        const [rec] = await this.orm.read("simply.fleet.mileage", [id], [
            "vehicle_id", "driver_id", "date", "start_km", "end_km", "distance", "comments",
        ]);
        this.state.detail = {
            id,
            vehicle_name: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[1] : "-",
            driver_name: Array.isArray(rec.driver_id) ? rec.driver_id[1] : "-",
            date_display: this._formatDate(rec.date),
            start_km_display: rec.start_km ? (Math.round(rec.start_km).toLocaleString("en-IN") + " Km") : "-",
            end_km_display: rec.end_km ? (Math.round(rec.end_km).toLocaleString("en-IN") + " Km") : "-",
            distance_display: rec.distance ? (Math.round(rec.distance).toLocaleString("en-IN") + " Km") : "-",
            comments: rec.comments || "",
        };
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
        await this.orm.unlink("simply.fleet.mileage", [this.state.detail.id]);
        this.state.showDeleteConfirm = false;
        this.state.detail = null;
        this.state.detailSelectedId = false;
        await this._load();
    }

    /* ── CRUD ─────────────────────────────────────────────────── */
    async onAddMileage() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_mileage_form", params: {} });
    }
    async onEditMileage(id) {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_mileage_form", params: { resId: id } });
    }
}

registry.category("actions").add("sf_mileage_shell", SfMileageShellView);
