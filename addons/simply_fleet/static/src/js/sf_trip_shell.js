/** @odoo-module **/

import { Component, useState, useRef, onMounted, onPatched, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Number / duration formats copied from the original Simply Fleet. */
function sfFmtKm(v, decimals) {
    if (!v) return "-";
    const opts = decimals === 2 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 3 };
    return v.toLocaleString("en-US", opts) + " Km";
}
function sfFmtDuration(hours) {
    const total = Math.round((hours || 0) * 60);
    if (!total) return "-";
    const h = Math.floor(total / 60), m = total % 60;
    return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}
function sfFmtMoney(v, currency) {
    return v ? (v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " " + currency) : "-";
}

/* Content-only page for Trips.
   The persistent sidebar + top bar are injected once, globally, by
   inspection_ui.js (buildSFSidebar/ensureSFSidebar) — this component must
   NOT render its own copy or the two collide. Only the box below the
   Odoo navbar changes when navigating here. Structurally mirrors
   sf_fillup_shell.js. */

const STATUS_META = {
    draft:       { label: "Scheduled",   cls: "sf-trip-status-scheduled" },
    in_progress: { label: "In Progress", cls: "sf-trip-status-progress" },
    completed:   { label: "Completed",   cls: "sf-trip-status-completed" },
    cancelled:   { label: "Cancelled",   cls: "sf-dd-status-inactive" },
};

const MOBILE_PAGE_CHUNK = 20;

/* Vehicle status badge shown in the vehicle dropdown — driven by
   simply.fleet.vehicle.state, not the archive (active) flag. */
const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};

/* Checkbox filter list on the Status quick-filter — only these three,
   matching the reference app (Cancelled isn't offered there). */
const STATUS_FILTER_OPTIONS = [
    { value: "draft", label: "Scheduled" },
    { value: "in_progress", label: "In Progress" },
    { value: "completed", label: "Completed" },
];

const SF_CAL_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function sfCalYearOptions(centerYear) {
    const years = [];
    for (let y = centerYear - 5; y <= centerYear + 10; y++) years.push(y);
    return years;
}

const MORE_FILTER_CATEGORIES = [
    "Date", "Departure Odometer", "Departure", "Arrival Odometer", "Arrival",
    "Distance", "Trip Duration", "Trip By", "Comments",
];

const COLUMN_DEFS = [
    { key: "status", label: "Status", locked: true },
    { key: "departure_date", label: "Departure Date and Time", locked: true },
    { key: "departure_location", label: "Departure Location" },
    { key: "arrival_date", label: "Arrival Date and Time" },
    { key: "arrival_location", label: "Arrival Location" },
    { key: "distance", label: "Trip Distance" },
    { key: "duration", label: "Trip Duration" },
    { key: "trip_by", label: "Trip By" },
    { key: "departure_odo", label: "Departure Odometer" },
    { key: "arrival_odo", label: "Arrival Odometer" },
    { key: "fillup_cost", label: "Fill-up Cost" },
    { key: "expense_cost", label: "Expense Cost" },
    { key: "income", label: "Income" },
    { key: "comments", label: "Comments" },
];
const DEFAULT_VISIBLE_COLUMNS = [
    "status", "departure_date", "departure_location", "arrival_date",
    "arrival_location", "distance", "duration", "trip_by",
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

const NUMERIC_OPS = [
    { value: "gt", label: "Greater Than" },
    { value: "lt", label: "Less Than" },
    { value: "eq", label: "Equal To" },
    { value: "between", label: "Between" },
];

class SfTripShellView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_trip_shell_root">

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Trips</span>
            <a class="sf-explore-link">Explore</a>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-add-btn" t-on-click="onAddTrip">Add Trip</button>
        </div>
    </div>

    <div class="sf-card sf-log-list-panel">
        <div class="sf-fbar">
            <t t-if="hasSelection">
                <button class="sf-morefilter-btn" t-on-click="onOpenDeleteSelectedConfirm">Delete Selected</button>
            </t>
            <t t-else="">
            <span class="sf-fbar-mobile-icon sf-mob-only">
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
                        <div class="sf-dd-handle-wrap sf-mob-only" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                        <div class="sf-dd-title sf-mob-only">All groups</div>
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
                        <div class="sf-dd-handle-wrap sf-mob-only" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                        <div class="sf-dd-title sf-mob-only">All vehicles</div>
                        <div class="sf-dd-search">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                            <input type="text" t-att-value="state.vehicleSearchText" t-on-input="onVehicleSearchInput" placeholder="name, make, model or lic" autofocus="autofocus"/>
                            <label class="sf-dd-search-label">name, make, model or lic</label>
                            <t t-if="state.vehicleSearchText">
                                <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearVehicleSearch" aria-label="Clear search">&#10005;</button>
                            </t>
                        </div>
                        <div class="sf-dd-list">
                            <t t-foreach="filteredVehicleOptions" t-as="v" t-key="v.id">
                                <div class="sf-dd-item sf-dd-veh-item" t-att-class="this.isVehicleSelected(v.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicle(v.id)">
                                    <span class="sf-dd-veh-icon sf-mob-only"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:20px;height:20px;"/></span>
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
            <div class="sf-dd-wrap">
                <button type="button" class="sf-fselect sf-dd-toggle" t-on-click="onToggleStatusDropdown">
                    <span><t t-esc="selectedStatusLabel"/></span>
                </button>
                <t t-if="state.showStatusDropdown">
                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                        <div class="sf-mf-checkbox-group" style="padding:6px 4px;">
                            <t t-foreach="statusFilterOptions" t-as="s" t-key="s.value">
                                <label class="sf-mf-checkbox-row2">
                                    <input type="checkbox" t-att-checked="state.filterStatuses.includes(s.value)" t-on-change="() => this.onToggleStatusFilter(s.value)"/>
                                    <t t-esc="s.label"/>
                                </label>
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
            <div class="sf-more-menu-wrap">
                <button class="sf-morebtn" t-on-click.stop="onToggleMoreMenu">&#8942;</button>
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

        <div class="sf-mob-only sf-trip-chip-row">
            <t t-foreach="statusFilterOptions" t-as="s" t-key="s.value">
                <button type="button" t-attf-class="sf-mvc-chip {{state.mobileStatusFilters.includes(s.value) ? 'sf-mvc-chip-active' : ''}}" t-on-click="() => this.onToggleMobileStatusFilter(s.value)">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                    <t t-esc="s.label"/>
                </button>
            </t>
        </div>

        <div class="sf-stat-row">
            <div class="sf-stat-card">
                <div class="sf-stat-label">Trip Distance</div>
                <div class="sf-stat-value"><t t-esc="stats.distance"/></div>
            </div>
            <div class="sf-stat-card">
                <div class="sf-stat-label">Trip Duration</div>
                <div class="sf-stat-value"><t t-esc="stats.duration"/></div>
            </div>
            <div class="sf-stat-card">
                <div class="sf-stat-label">Fill-up Cost</div>
                <div class="sf-stat-value"><t t-esc="stats.fillup"/></div>
            </div>
            <div class="sf-stat-card">
                <div class="sf-stat-label">Expense Cost</div>
                <div class="sf-stat-value"><t t-esc="stats.expense"/></div>
            </div>
            <div class="sf-stat-card">
                <div class="sf-stat-label">Trip Income</div>
                <div class="sf-stat-value"><t t-esc="stats.income"/></div>
            </div>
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
                        <col style="width:150px"/>
                        <t t-foreach="visibleOrderedColumns" t-as="col" t-key="col.key">
                            <col style="width:150px"/>
                        </t>
                    </colgroup>
                    <thead>
                        <tr class="sf-col-row">
                            <th class="sf-th-chk"><input type="checkbox" t-ref="selectAllChk" t-att-checked="isAllPagedSelected" t-on-change="onToggleSelectAll"/></th>
                            <th class="sf-th-veh">Vehicle</th>
                            <t t-foreach="visibleOrderedColumns" t-as="col" t-key="col.key">
                                <t t-if="col.key === 'departure_date'">
                                    <th class="sf-th-date" style="cursor:pointer;" t-on-click="onSort">
                                        <t t-esc="col.label"/>
                                        <t t-if="state.sortAsc"> &#8743;</t>
                                        <t t-if="!state.sortAsc"> &#8744;</t>
                                    </th>
                                </t>
                                <t t-else="">
                                    <th class="sf-th-station"><t t-esc="col.label"/></th>
                                </t>
                            </t>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="paged.length === 0">
                            <tr>
                                <td t-att-colspan="visibleColumnCount">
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
                                        <div class="sf-empty-title">No Trips Yet</div>
                                        <div class="sf-empty-desc">Vehicle trip records will appear here once logged.</div>
                                        <button class="sf-add-btn" t-on-click="onAddTrip">Add Trip</button>
                                    </div>
                                </td>
                            </tr>
                        </t>
                        <t t-foreach="paged" t-as="r" t-key="r.id">
                            <tr class="sf-row" t-att-class="r.id === state.detailSelectedId ? 'sf-row-selected' : ''" t-on-click="() => this.onSelectRow(r.id)">
                                <td class="sf-td-chk">
                                    <input type="checkbox" t-att-checked="isRowSelected(r.id)" t-on-click.stop="() => {}" t-on-change="(ev) => this.onToggleRowSelect(r.id, ev)"/>
                                </td>
                                <td class="sf-td-veh">
                                    <div class="sf-asset-cell">
                                        <span class="sf-asset-avatar">
                                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                                        </span>
                                        <t t-esc="r.vehicle_name || '-'"/>
                                    </div>
                                </td>
                                <t t-foreach="visibleOrderedColumns" t-as="col" t-key="col.key">
                                    <t t-if="col.key === 'status'">
                                        <td class="sf-td-station">
                                            <span t-att-class="'sf-dd-status ' + this.statusMeta(r.status).cls"><t t-esc="this.statusMeta(r.status).label"/></span>
                                        </td>
                                    </t>
                                    <t t-else="">
                                        <td t-att-class="col.key === 'departure_date' || col.key === 'arrival_date' ? 'sf-td-date' : (col.key === 'distance' || col.key === 'duration' ? 'sf-td-odo' : 'sf-td-station')">
                                            <t t-esc="this.rowCellValue(r, col.key)"/>
                                        </td>
                                    </t>
                                </t>
                            </tr>
                        </t>
                    </tbody>
                </table>
            </div>

            <div class="sf-mob-only sf-trip-ongoing-section">
                <div class="sf-trip-ongoing-title">Ongoing Trip</div>
                <div class="sf-trip-add-link-row">
                    <a class="sf-trip-add-link" t-on-click="onAddTrip">+ Add New Trip</a>
                </div>
                <t t-foreach="ongoingTrips" t-as="t" t-key="t.id">
                    <div class="sf-trip-mmc-row" t-on-click="() => this.onEditTrip(t.id)">
                        <span class="sf-trip-mmc-avatar">
                            <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:26px;height:26px;"/>
                        </span>
                        <div class="sf-trip-mmc-main">
                            <div class="sf-trip-mmc-top">
                                <span class="sf-trip-mmc-vehicle"><t t-esc="t.vehicle_name"/></span>
                                <span t-att-class="'sf-dd-status ' + this.statusMeta(t.status).cls"><t t-esc="this.statusMeta(t.status).label"/></span>
                            </div>
                            <div class="sf-trip-mmc-date"><t t-esc="t.departure_display"/></div>
                            <div class="sf-trip-mmc-line">
                                <span>Distance : <t t-esc="t.distance_display"/></span>
                                <span>Duration : <t t-esc="t.duration_display"/></span>
                            </div>
                            <div class="sf-trip-mmc-line"><span>Trip By : <t t-esc="t.driver_name"/></span></div>
                            <div class="sf-trip-mmc-route"><t t-esc="(t.departure_location || '-') + ' - ' + (t.arrival_location || '-')"/></div>
                        </div>
                    </div>
                </t>
            </div>

            <div class="sf-mob-only sf-trip-alltrips-title">All Trips</div>

            <div class="sf-mob-only sf-mobile-trip-list" t-ref="mobileTripList">
                <t t-if="mobilePaged.length === 0">
                    <div class="sf-mmc-empty">
                        <div class="sf-mmc-empty-title">No Trips Yet</div>
                        <div class="sf-mmc-empty-desc">Vehicle trip records will appear here once logged.</div>
                    </div>
                </t>
                <t t-foreach="mobilePaged" t-as="t" t-key="t.id">
                    <div class="sf-trip-mmc-row" t-on-click="() => this.onEditTrip(t.id)">
                        <span class="sf-trip-mmc-avatar">
                            <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:26px;height:26px;"/>
                        </span>
                        <div class="sf-trip-mmc-main">
                            <div class="sf-trip-mmc-top">
                                <span class="sf-trip-mmc-vehicle"><t t-esc="t.vehicle_name"/></span>
                                <span t-att-class="'sf-dd-status ' + this.statusMeta(t.status).cls"><t t-esc="this.statusMeta(t.status).label"/></span>
                            </div>
                            <div class="sf-trip-mmc-date"><t t-esc="t.departure_display"/></div>
                            <div class="sf-trip-mmc-line">
                                <span>Distance : <t t-esc="t.distance_display"/></span>
                                <span>Duration : <t t-esc="t.duration_display"/></span>
                            </div>
                            <div class="sf-trip-mmc-line"><span>Trip By : <t t-esc="t.driver_name"/></span></div>
                            <div class="sf-trip-mmc-route"><t t-esc="(t.departure_location || '-') + ' - ' + (t.arrival_location || '-')"/></div>
                        </div>
                    </div>
                </t>
            </div>

            <t t-if="total > 0">
                <div class="sf-pgbar sf-desktop-only">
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
                <span class="sf-log-detail-title">Trip Details</span>
                <div class="sf-log-detail-actions">
                    <span class="sf-log-detail-icon-btn" title="Edit" t-on-click="() => this.onEditTrip(state.detail.id)">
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
                <a class="sf-log-detail-veh-link" t-on-click="() => this.onEditTrip(state.detail.id)"><t t-esc="state.detail.vehicle_name"/></a>
                <span t-att-class="'sf-dd-status sf-log-detail-badge ' + this.statusMeta(state.detail.status).cls"><t t-esc="state.detail.status_label"/></span>
            </div>
            <div class="sf-log-detail-body">
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Departure Date and Time</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.departure_display"/></div>
                    </div>
                    <t t-if="state.detail.status === 'draft'">
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Depature Location</div>
                            <div class="sf-log-detail-value"><t t-esc="state.detail.departure_location || '-'"/></div>
                        </div>
                    </t>
                    <t t-else="">
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Depature Odometer</div>
                            <div class="sf-log-detail-value"><t t-esc="state.detail.start_odo_display"/></div>
                        </div>
                    </t>
                </div>
                <t t-if="state.detail.status === 'completed'">
                    <div class="sf-log-detail-row">
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Arrival Date and Time</div>
                            <div class="sf-log-detail-value"><t t-esc="state.detail.arrival_display"/></div>
                        </div>
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Arrival Odometer</div>
                            <div class="sf-log-detail-value"><t t-esc="state.detail.end_odo_display"/></div>
                        </div>
                    </div>
                    <div class="sf-log-detail-row">
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Distance Travelled</div>
                            <div class="sf-log-detail-value"><t t-esc="state.detail.distance_display"/></div>
                        </div>
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Trip Duration</div>
                            <div class="sf-log-detail-value"><t t-esc="state.detail.duration_display"/></div>
                        </div>
                    </div>
                </t>
                <t t-if="state.detail.status !== 'draft'">
                    <t t-if="state.detail.departure_location or state.detail.arrival_location">
                        <div class="sf-log-detail-row">
                            <div class="sf-log-detail-cell">
                                <div class="sf-log-detail-label">Depature Location</div>
                                <div class="sf-log-detail-value"><t t-esc="state.detail.departure_location || '-'"/></div>
                            </div>
                            <div class="sf-log-detail-cell">
                                <div class="sf-log-detail-label">Arrival Location</div>
                                <div class="sf-log-detail-value"><t t-esc="state.detail.arrival_location || '-'"/></div>
                            </div>
                        </div>
                    </t>
                </t>
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label"><t t-esc="state.detail.status === 'draft' ? 'Assigned Driver' : 'Trip By'"/></div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.driver_name"/></div>
                    </div>
                </div>

                <t t-if="state.detail.notes">
                    <div class="sf-log-detail-field">
                        <div class="sf-log-detail-label">Comments</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.notes"/></div>
                    </div>
                </t>

                <div class="sf-log-detail-links">
                    <t t-if="state.detail.fillup_count">
                        <a class="sf-log-detail-related-link" t-on-click="() => this.onOpenTripFillups(state.detail)"><t t-esc="state.detail.fillup_count"/> Trip Fill-up<t t-if="state.detail.fillup_count !== 1">s</t></a>
                    </t>
                    <t t-if="state.detail.expense_count">
                        <a class="sf-log-detail-related-link" t-on-click="() => this.onOpenTripExpenses(state.detail)"><t t-esc="state.detail.expense_count"/> Trip Expense<t t-if="state.detail.expense_count !== 1">s</t></a>
                    </t>
                    <t t-if="state.detail.income_count">
                        <a class="sf-log-detail-related-link" t-on-click="() => this.onOpenTripIncome(state.detail)"><t t-esc="state.detail.income_count"/> Trip Income</a>
                    </t>
                </div>
            </div>
        </div>
        </t>
        </div>
    </div>

    <button type="button" class="sf-mobile-fab sf-mob-only" t-on-click="onAddTrip" aria-label="Add Trip">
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
                    Are you sure you want to delete this trip record?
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

                        <t t-if="state.moreFilterCategory === 'Departure Odometer'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-dep-odo" t-att-checked="state.mf.departureOdoOp === op.value" t-on-change="() => this.onMfField('departureOdoOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mf.departureOdoOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mf.departureOdoValue" t-on-input="(ev) => this.onMfField('departureOdoValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mf.departureOdoValue2" t-on-input="(ev) => this.onMfField('departureOdoValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(numericOps, state.mf.departureOdoOp)" t-att-value="state.mf.departureOdoValue" t-on-input="(ev) => this.onMfField('departureOdoValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Departure'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-departure" t-att-checked="state.mf.departureOp === op.value" t-on-change="() => this.onMfField('departureOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.departureOp)" t-att-value="state.mf.departureValue" t-on-input="(ev) => this.onMfField('departureValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Arrival Odometer'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-arr-odo" t-att-checked="state.mf.arrivalOdoOp === op.value" t-on-change="() => this.onMfField('arrivalOdoOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mf.arrivalOdoOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mf.arrivalOdoValue" t-on-input="(ev) => this.onMfField('arrivalOdoValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mf.arrivalOdoValue2" t-on-input="(ev) => this.onMfField('arrivalOdoValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(numericOps, state.mf.arrivalOdoOp)" t-att-value="state.mf.arrivalOdoValue" t-on-input="(ev) => this.onMfField('arrivalOdoValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Arrival'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-arrival" t-att-checked="state.mf.arrivalOp === op.value" t-on-change="() => this.onMfField('arrivalOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.arrivalOp)" t-att-value="state.mf.arrivalValue" t-on-input="(ev) => this.onMfField('arrivalValue', ev.target.value)"/>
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

                        <t t-if="state.moreFilterCategory === 'Trip Duration'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-duration" t-att-checked="state.mf.durationOp === op.value" t-on-change="() => this.onMfField('durationOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mf.durationOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from (in hours)" t-att-value="state.mf.durationValue" t-on-input="(ev) => this.onMfField('durationValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to (in hours)" t-att-value="state.mf.durationValue2" t-on-input="(ev) => this.onMfField('durationValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(numericOps, state.mf.durationOp) + ' (in hours)'" t-att-value="state.mf.durationValue" t-on-input="(ev) => this.onMfField('durationValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Trip By'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-tripby" t-att-checked="state.mf.tripByOp === op.value" t-on-change="() => this.onMfField('tripByOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.tripByOp)" t-att-value="state.mf.tripByValue" t-on-input="(ev) => this.onMfField('tripByValue', ev.target.value)"/>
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

    <t t-if="state.showTripFillupsModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseTripFillups">
            <div class="sf-task-modal sf-fillup-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Trip Fill-ups</span>
                    <button class="sf-mf-close" t-on-click="onCloseTripFillups">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <t t-if="state.tripFillups.length === 0">
                        <div class="sf-empty-desc" style="padding:20px 0;">No fill-ups recorded during this trip's time window.</div>
                    </t>
                    <t t-else="">
                        <div class="sf-table-wrapper">
                            <table class="sf-tbl">
                                <thead>
                                    <tr class="sf-col-row">
                                        <th class="sf-th-date">Odo</th>
                                        <th class="sf-th-cost">Qty</th>
                                        <th class="sf-th-cost">Distance</th>
                                        <th class="sf-th-cost">Total Cost</th>
                                        <th class="sf-th-cost">Efficiency</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <t t-foreach="state.tripFillups" t-as="f" t-key="f.id">
                                        <tr class="sf-row">
                                            <td class="sf-td-date"><t t-esc="f.odo_display"/></td>
                                            <td class="sf-td-cost"><t t-esc="f.quantity_display"/></td>
                                            <td class="sf-td-cost"><t t-esc="f.distance_display"/></td>
                                            <td class="sf-td-cost"><t t-esc="f.cost_display"/></td>
                                            <td class="sf-td-cost"><t t-esc="f.efficiency_display"/></td>
                                        </tr>
                                    </t>
                                </tbody>
                            </table>
                        </div>
                    </t>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onCloseTripFillups">Ok</button>
                </div>
            </div>
        </div>
    </t>

    <t t-if="state.showTripExpensesModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseTripExpenses">
            <div class="sf-task-modal sf-fillup-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Trip Expenses</span>
                    <button class="sf-mf-close" t-on-click="onCloseTripExpenses">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <t t-if="state.tripExpenses.length === 0">
                        <div class="sf-empty-desc" style="padding:20px 0;">No expenses recorded during this trip.</div>
                    </t>
                    <t t-else="">
                        <div class="sf-table-wrapper">
                            <table class="sf-tbl">
                                <thead>
                                    <tr class="sf-col-row">
                                        <th class="sf-th-date">Date</th>
                                        <th class="sf-th-cost">Vendor</th>
                                        <th class="sf-th-cost">Odometer</th>
                                        <th class="sf-th-cost">Total</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <t t-foreach="state.tripExpenses" t-as="e" t-key="e.id">
                                        <tr class="sf-row">
                                            <td class="sf-td-date"><t t-esc="e.date_display"/></td>
                                            <td class="sf-td-cost"><t t-esc="e.vendor || '-'"/></td>
                                            <td class="sf-td-cost"><t t-esc="e.odo_display"/></td>
                                            <td class="sf-td-cost"><t t-esc="e.total_display"/></td>
                                        </tr>
                                    </t>
                                </tbody>
                            </table>
                        </div>
                    </t>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onCloseTripExpenses">Ok</button>
                </div>
            </div>
        </div>
    </t>

    <t t-if="state.showTripIncomeModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseTripIncome">
            <div class="sf-task-modal sf-fillup-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Trip Income</span>
                    <button class="sf-mf-close" t-on-click="onCloseTripIncome">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <t t-if="state.tripIncomes.length === 0">
                        <div class="sf-empty-desc" style="padding:20px 0;">No income recorded during this trip.</div>
                    </t>
                    <t t-else="">
                        <div class="sf-table-wrapper">
                            <table class="sf-tbl">
                                <thead>
                                    <tr class="sf-col-row">
                                        <th class="sf-th-date">Description</th>
                                        <th class="sf-th-cost">Billed To</th>
                                        <th class="sf-th-cost">Amount</th>
                                        <th class="sf-th-cost">Paid/Unpaid</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <t t-foreach="state.tripIncomes" t-as="inc" t-key="inc.id">
                                        <tr class="sf-row">
                                            <td class="sf-td-date"><t t-esc="inc.description || '-'"/></td>
                                            <td class="sf-td-cost"><t t-esc="inc.billed_to || '-'"/></td>
                                            <td class="sf-td-cost"><t t-esc="inc.amount_display"/></td>
                                            <td class="sf-td-cost"><t t-esc="inc.is_paid ? 'Paid' : 'Unpaid'"/></td>
                                        </tr>
                                    </t>
                                </tbody>
                            </table>
                        </div>
                    </t>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onCloseTripIncome">Ok</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ IMPORT WIZARD ═══════════════ -->
    <t t-if="state.showImport">
        <div class="sf-confirm-overlay" t-on-click="onCloseImport">
            <div class="sf-import-wizard" t-on-click.stop="() => {}">
                <div class="sf-iw-head">
                    <span class="sf-iw-title">Import Trips into Simply Fleet</span>
                    <button class="sf-iw-close" t-on-click="onCloseImport">&#215;</button>
                </div>
                <div class="sf-iw-steps">
                    <div t-attf-class="sf-iw-step {{state.importStep >= 1 ? 'sf-iw-step-on' : ''}}"><span class="sf-iw-dot"/><span class="sf-iw-steplabel">Upload File</span></div>
                    <div t-attf-class="sf-iw-step {{state.importStep >= 2 ? 'sf-iw-step-on' : ''}}"><span class="sf-iw-dot"/><span class="sf-iw-steplabel">Map Columns</span></div>
                    <div t-attf-class="sf-iw-step {{state.importStep >= 3 ? 'sf-iw-step-on' : ''}}"><span class="sf-iw-dot"/><span class="sf-iw-steplabel">Import File</span></div>
                </div>

                <t t-if="state.importStep === 1">
                    <div class="sf-iw-help">If you dont have a CSV file, you can download a sample file <a href="#" t-on-click.prevent="onDownloadSample">here</a>.</div>
                    <label class="sf-iw-drop" t-on-dragover.prevent="() => {}" t-on-drop.prevent="onImportDrop">
                        <input type="file" accept=".csv,text/csv" style="display:none" t-on-change="onImportFile"/>
                        <svg width="30" height="36" viewBox="0 0 30 36" fill="none"><path d="M3 1h17l7 7v27H3z" stroke="#555" stroke-width="2" fill="#fff"/><text x="15" y="25" font-size="9" font-weight="700" text-anchor="middle" fill="#333">CSV</text></svg>
                        <div class="sf-iw-drop-text">Drag &amp; drop CSV file here</div>
                        <div class="sf-iw-drop-link">or click to select file</div>
                    </label>
                    <t t-if="state.importBusy"><div class="sf-iw-msg">Reading file&#8230;</div></t>
                    <t t-if="state.importError"><div class="sf-iw-msg sf-iw-err"><t t-esc="state.importError"/></div></t>
                </t>

                <t t-if="state.importStep === 2">
                    <div class="sf-iw-table-wrap">
                        <table class="sf-iw-table">
                            <thead><tr><th>CSV Column</th><th style="text-align:center">Include Column</th><th>Simply Fleet Field</th></tr></thead>
                            <tbody>
                                <t t-foreach="state.importColumns" t-as="c" t-key="c.index">
                                    <tr>
                                        <td><div class="sf-iw-colname"><t t-esc="c.header"/></div><div class="sf-iw-colsample"><t t-esc="c.sample"/></div></td>
                                        <td style="text-align:center"><input type="checkbox" t-att-checked="c.include" t-on-change="(ev) => this.onImportInclude(c, ev)"/></td>
                                        <td>
                                            <div class="sf-iw-fieldcell">
                                                <select class="sf-iw-select" t-att-disabled="!c.include" t-on-change="(ev) => this.onImportField(c, ev)">
                                                    <option value="" t-att-selected="!c.field">Not Mapped</option>
                                                    <t t-foreach="state.importFields" t-as="fld" t-key="fld.key">
                                                        <option t-att-value="fld.key" t-att-selected="c.field === fld.key"><t t-esc="fld.label"/></option>
                                                    </t>
                                                </select>
                                                <t t-if="c.include and (c.field === 'departure' or c.field === 'arrival')">
                                                    <select class="sf-iw-select" t-on-change="(ev) => this.onImportFormat(c, ev)">
                                                        <option value="" t-att-selected="!c.format">Select date format</option>
                                                        <t t-foreach="state.importDateFormats" t-as="df" t-key="df">
                                                            <option t-att-value="df" t-att-selected="c.format === df"><t t-esc="df"/></option>
                                                        </t>
                                                    </select>
                                                </t>
                                            </div>
                                        </td>
                                    </tr>
                                </t>
                            </tbody>
                        </table>
                    </div>
                    <t t-if="state.importError"><div class="sf-iw-msg sf-iw-err"><t t-esc="state.importError"/></div></t>
                    <div class="sf-iw-foot">
                        <button class="sf-iw-btn-back" t-on-click="onImportBack">Back</button>
                        <button class="sf-iw-btn-go" t-att-disabled="state.importBusy" t-on-click="onConfirmImport"><t t-esc="state.importBusy ? 'Importing…' : 'Import'"/></button>
                    </div>
                </t>

                <t t-if="state.importStep === 3">
                    <t t-if="state.importResult and state.importResult.created">
                        <div class="sf-iw-result sf-iw-ok">
                            <div class="sf-iw-result-big"><t t-esc="state.importResult.created"/> <t t-esc="state.importResult.created === 1 ? 'trip was' : 'trips were'"/> imported.</div>
                        </div>
                        <div class="sf-iw-foot"><span/><button class="sf-iw-btn-go" t-on-click="onCloseImport">Done</button></div>
                    </t>
                    <t t-else="">
                        <div class="sf-iw-result sf-iw-err">
                            <div class="sf-iw-result-big">Nothing was imported.</div>
                            <div>Fix these <t t-esc="state.importResult ? state.importResult.error_count : 0"/> problem(s) in your file and try again:</div>
                            <ul>
                                <t t-foreach="(state.importResult and state.importResult.errors) or []" t-as="e" t-key="e.line">
                                    <li>Line <t t-esc="e.line"/>: <t t-esc="e.message"/></li>
                                </t>
                            </ul>
                        </div>
                        <div class="sf-iw-foot"><button class="sf-iw-btn-back" t-on-click="onImportBack">Back</button><button class="sf-iw-btn-go" t-on-click="onCloseImport">Close</button></div>
                    </t>
                </t>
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

</div>`;

    setup() {
        this.orm    = useService("orm");
        this.action = useService("action");
        this.selectAllRef = useRef("selectAllChk");
        this.colMenuListRef = useRef("colMenuList");
        this.mobileListRef = useRef("mobileTripList");
        useExternalListener(window, "click", (ev) => this.onGlobalDropdownClick(ev));

        /* Mobile bottom-sheet drag (vehicle/group picker) — imperative,
           not state-driven, so dragging stays smooth (no re-render per
           pointermove). Bound once here so add/removeEventListener see
           the same function reference. Same recipe as sf_mileage_shell. */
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
            trips: [],
            groups: [],
            vehicles: [],
            keyword: "",
            filterGroup: "",

            showColumnsMenu: false,
            columns: Object.fromEntries(COLUMN_DEFS.map(c => [c.key, DEFAULT_VISIBLE_COLUMNS.includes(c.key)])),
            draftColumns: Object.fromEntries(COLUMN_DEFS.map(c => [c.key, DEFAULT_VISIBLE_COLUMNS.includes(c.key)])),
            columnOrder: COLUMN_DEFS.map(c => c.key),
            draftColumnOrder: COLUMN_DEFS.map(c => c.key),
            dragOverKey: null,
            draggingKey: null,
            filterVehicle: "",
            filterStatuses: [],
            /* Mobile-only status filter (independent of the desktop dropdown's
               filterStatuses) — plain checkable chips, all selected by
               default, same pattern as sf_vehicles_shell's mobileStatusFilters. */
            mobileStatusFilters: ["draft", "in_progress", "completed", "cancelled"],
            mobileVisibleCount: MOBILE_PAGE_CHUNK,
            page: 1,
            pageSize: 10,
            sortAsc: false,
            selectedIds: [],
            showDeleteSelectedConfirm: false,
            detailSelectedId: false,
            detail: null,
            showTripFillupsModal: false,
            tripFillups: [],
            showTripExpensesModal: false,
            tripExpenses: [],
            showTripIncomeModal: false,
            tripIncomes: [],
            showDeleteConfirm: false,

            costs: { currency: "INR", costs: {} },
            showMoreMenu: false,
            showImport: false,
            importStep: 1,
            importBusy: false,
            importError: "",
            importFileName: "",
            importFileB64: "",
            importColumns: [],
            importFields: [],
            importDateFormats: [],
            importResult: null,

            showGroupDropdown: false,
            showVehicleDropdown: false,
            showStatusDropdown: false,
            groupSearchText: "",
            vehicleSearchText: "",
            dropdownExpanded: false,

            showMoreFilters: false,
            moreFilterCategory: "Date",
            mf: {
                dateAllTime: "", dateFrom: "", dateTo: "",
                departureOdoOp: "gt", departureOdoValue: "", departureOdoValue2: "",
                departureOp: "is", departureValue: "",
                arrivalOdoOp: "gt", arrivalOdoValue: "", arrivalOdoValue2: "",
                arrivalOp: "is", arrivalValue: "",
                distanceOp: "gt", distanceValue: "", distanceValue2: "",
                durationOp: "gt", durationValue: "", durationValue2: "",
                tripByOp: "is", tripByValue: "",
                commentsOp: "is", commentsValue: "",
            },
        });

        onMounted(async () => {
            this._syncSelectAllIndeterminate();
            await this._load();
            const scrollEl = this.mobileListRef.el;
            if (scrollEl) scrollEl.addEventListener("scroll", () => this._onMobileListScroll(scrollEl));
        });
        onPatched(() => this._syncSelectAllIndeterminate());
    }

    _syncSelectAllIndeterminate() {
        const el = this.selectAllRef.el;
        if (!el) return;
        const total = this.paged.length;
        const selectedCount = this.paged.filter(r => this.state.selectedIds.includes(r.id)).length;
        el.indeterminate = selectedCount > 0 && selectedCount < total;
    }

    /* ── Data loading ─────────────────────────────────────────── */
    async _load() {
        this.state.loading = true;
        try {
            const [records, groups, vehicles] = await Promise.all([
                this.orm.searchRead(
                    "simply.fleet.trip",
                    [],
                    ["id", "vehicle_id", "status", "departure_datetime", "departure_location",
                     "arrival_datetime", "arrival_location", "trip_distance", "trip_duration",
                     "driver_id", "notes", "start_odo", "end_odo"],
                    { order: "departure_datetime desc", limit: 0 }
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

            this.state.trips = records.map(r => ({
                ...r,
                vehicle_name: Array.isArray(r.vehicle_id) ? r.vehicle_id[1] : (r.vehicle_id || "-"),
                vehicle_id_val: Array.isArray(r.vehicle_id) ? r.vehicle_id[0] : r.vehicle_id,
                driver_name: Array.isArray(r.driver_id) ? r.driver_id[1] : "-",
                date_iso: r.departure_datetime ? r.departure_datetime.slice(0, 10) : "",
                departure_display: this._formatDateTime(r.departure_datetime),
                arrival_display: this._formatDateTime(r.arrival_datetime),
                distance_display: sfFmtKm(r.trip_distance),
                duration_display: sfFmtDuration(r.trip_duration),
            }));
            try {
                this.state.costs = await this.orm.call("simply.fleet.trip", "sf_trip_costs", [records.map(r => r.id)]);
            } catch (e) { console.error("[SF Trips costs]", e); }
        } catch (e) { console.error("[SF Trips]", e); }
        this.state.loading = false;
    }

    _formatDateTime(dtStr) {
        if (!dtStr) return "-";
        const d = new Date(dtStr.replace(" ", "T") + "Z");
        if (isNaN(d)) return "-";
        const datePart = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
        const timePart = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
        return datePart + ", " + timePart;
    }

    statusMeta(status) { return STATUS_META[status] || STATUS_META.draft; }
    get statusOptions() {
        return Object.keys(STATUS_META).map(value => ({ value, label: STATUS_META[value].label }));
    }

    /* ── Filtering / stats ────────────────────────────────────── */
    get filtered() {
        const kw = (this.state.keyword || "").toLowerCase().trim();
        let list = this.state.trips;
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
        if (this.state.filterStatuses.length) list = list.filter(r => this.state.filterStatuses.includes(r.status));
        if (kw) list = list.filter(r => (r.vehicle_name || "").toLowerCase().includes(kw));
        list = this._applyMoreFilters(list);
        return this.state.sortAsc ? list.slice().reverse() : list;
    }

    /* ── Mobile card list — separate status chip row (mobileStatusFilters)
       layered on top of the shared vehicle/group filters above, plus its
       own infinite-scroll chunk instead of the desktop's numbered pages. */
    get mobileFiltered() {
        return this.filtered.filter(r => this.state.mobileStatusFilters.includes(r.status));
    }
    get mobilePaged() {
        return this.mobileFiltered.slice(0, this.state.mobileVisibleCount);
    }
    get ongoingTrips() {
        return this.mobileFiltered.filter(r => r.status === "in_progress").slice(0, 3);
    }
    onToggleMobileStatusFilter(value) {
        const ids = this.state.mobileStatusFilters;
        const i = ids.indexOf(value);
        if (i === -1) ids.push(value); else ids.splice(i, 1);
    }
    _onMobileListScroll(el) {
        if (this.state.mobileVisibleCount >= this.mobileFiltered.length) return;
        const nearBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 150;
        if (nearBottom) {
            this.state.mobileVisibleCount = Math.min(
                this.state.mobileVisibleCount + MOBILE_PAGE_CHUNK,
                this.mobileFiltered.length
            );
        }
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
        if (mf.dateFrom) list = list.filter(r => r.date_iso && r.date_iso >= mf.dateFrom);
        if (mf.dateTo) list = list.filter(r => r.date_iso && r.date_iso <= mf.dateTo);

        list = list.filter(r => this._matchNumeric(r.start_odo, mf.departureOdoOp, mf.departureOdoValue, mf.departureOdoValue2));
        list = list.filter(r => this._matchText(r.departure_location, mf.departureOp, mf.departureValue));
        list = list.filter(r => this._matchNumeric(r.end_odo, mf.arrivalOdoOp, mf.arrivalOdoValue, mf.arrivalOdoValue2));
        list = list.filter(r => this._matchText(r.arrival_location, mf.arrivalOp, mf.arrivalValue));
        list = list.filter(r => this._matchNumeric(r.trip_distance, mf.distanceOp, mf.distanceValue, mf.distanceValue2));
        list = list.filter(r => this._matchNumeric(r.trip_duration, mf.durationOp, mf.durationValue, mf.durationValue2));
        list = list.filter(r => this._matchText(r.driver_name, mf.tripByOp, mf.tripByValue));
        list = list.filter(r => this._matchText(r.notes, mf.commentsOp, mf.commentsValue));
        return list;
    }

    get stats() {
        const list = this.filtered;
        const distance = list.reduce((s, r) => s + (r.trip_distance || 0), 0);
        const duration = list.reduce((s, r) => s + (r.trip_duration || 0), 0);
        const c = this.state.costs || { currency: "INR", costs: {} };
        const sum = (key) => list.reduce((s, r) => s + ((c.costs[r.id] || {})[key] || 0), 0);
        return {
            distance: sfFmtKm(distance, 2),
            duration: sfFmtDuration(duration),
            fillup: sfFmtMoney(sum("fillup"), c.currency),
            expense: sfFmtMoney(sum("expense"), c.currency),
            income: sfFmtMoney(sum("income"), c.currency),
        };
    }

    /* ── Pagination ───────────────────────────────────────────── */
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
    onSort()       { this.state.sortAsc = !this.state.sortAsc; }
    gotoPage(p)    { this.state.page = Math.max(1, Math.min(p, this.totalPages)); }
    onPageSize(ev) { this.state.pageSize = parseInt(ev.target.value) || 10; this.state.page = 1; }

    /* ── Row selection ────────────────────────────────────────── */
    get hasSelection() { return this.state.selectedIds.length > 0; }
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
        await this.orm.unlink("simply.fleet.trip", this.state.selectedIds);
        this.state.selectedIds = [];
        this.state.showDeleteSelectedConfirm = false;
        await this._load();
    }

    /* ── Group / vehicle / status dropdowns ──────────────────────── */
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
    get statusFilterOptions() { return STATUS_FILTER_OPTIONS; }
    get selectedStatusLabel() {
        const n = this.state.filterStatuses.length;
        if (!n) return "Status";
        if (n === 1) {
            const opt = STATUS_FILTER_OPTIONS.find(o => o.value === this.state.filterStatuses[0]);
            return opt ? opt.label : "Status";
        }
        return n + " Selected";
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
        this.state.showStatusDropdown = false;
        this.state.showGroupDropdown = !this.state.showGroupDropdown;
        this.state.groupSearchText = "";
        this.state.dropdownExpanded = false;
    }
    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showGroupDropdown = false;
        this.state.showStatusDropdown = false;
        this.state.showVehicleDropdown = !this.state.showVehicleDropdown;
        this.state.vehicleSearchText = "";
        this.state.dropdownExpanded = false;
    }
    onVehicleSearchInput(ev) { this.state.vehicleSearchText = ev.target.value; }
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
    onToggleStatusDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showGroupDropdown = false;
        this.state.showVehicleDropdown = false;
        this.state.showStatusDropdown = !this.state.showStatusDropdown;
    }
    onGroupSearchInput(ev)   { this.state.groupSearchText = ev.target.value; }
    onClearGroupSearch()   { this.state.groupSearchText = ""; }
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
    onToggleStatusFilter(value) {
        const ids = this.state.filterStatuses;
        const idx = ids.indexOf(value);
        if (idx === -1) ids.push(value);
        else ids.splice(idx, 1);
        this.state.page = 1;
    }
    onGlobalDropdownClick(ev) {
        if (!ev.target.closest(".sf-dd-wrap")) {
            this.state.showGroupDropdown = false;
            this.state.showVehicleDropdown = false;
            this.state.showStatusDropdown = false;
        }
        if (!ev.target.closest(".sf-cal-wrap")) {
            this.state.openCalendarField = null;
        }
        if (!ev.target.closest(".sf-col-menu-wrap")) {
            this.state.showColumnsMenu = false;
        }
        if (!ev.target.closest(".sf-more-menu-wrap")) {
            this.state.showMoreMenu = false;
        }
    }

    /* ── ⋮ menu: Export PDF / Export CSV / Import ─────────────────── */
    onToggleMoreMenu() { this.state.showMoreMenu = !this.state.showMoreMenu; }

    _download(blob, name) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    async onExportCsv() {
        this.state.showMoreMenu = false;
        const text = await this.orm.call("simply.fleet.trip", "sf_trip_export_csv", [this.filtered.map(r => r.id)]);
        const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, "_");
        this._download(new Blob([text], { type: "text/csv;charset=utf-8" }), `sf_trips_${stamp}.csv`);
    }
    async onExportPdf() {
        this.state.showMoreMenu = false;
        const b64 = await this.orm.call("simply.fleet.trip", "sf_trip_export_pdf",
            [this.filtered.map(r => r.id), new Date().toString()]);
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const d = new Date();
        const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        this._download(new Blob([bytes], { type: "application/pdf" }), `sf_trips_${stamp}.pdf`);
    }
    onDownloadSample() {
        const csv = "Vehicle Name/License/VIN,Trip By,Departure,Departure Location,Departure Odometer,Arrival,Arrival Location,Arrival Odometer,Comments\n"
            + "MP04XX1234,,12/27/2026 6:51,Home,45455,12/27/2026 8:34,Office,45475,First trip of the day\n"
            + "MP04XX1234,,12/27/2026 18:51,Office,45475,12/27/2026 21:34,Warehouse,45520,Second trip\n";
        this._download(new Blob([csv], { type: "text/csv;charset=utf-8" }), "trip_sample.csv");
    }
    onOpenImport() {
        this.state.showMoreMenu = false;
        Object.assign(this.state, {
            showImport: true, importStep: 1, importBusy: false, importError: "",
            importFileName: "", importFileB64: "", importColumns: [], importResult: null,
        });
    }
    onCloseImport() {
        const imported = this.state.importResult && this.state.importResult.created;
        this.state.showImport = false;
        if (imported) this._load();
    }
    onImportBack() {
        this.state.importError = "";
        this.state.importStep = this.state.importStep === 3 ? 2 : 1;
    }
    onImportDrop(ev) {
        const file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
        if (file) this._readImportFile(file);
    }
    onImportFile(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (file) this._readImportFile(file);
    }
    async _readImportFile(file) {
        this.state.importError = "";
        this.state.importBusy = true;
        try {
            const b64 = await new Promise((resolve, reject) => {
                const fr = new FileReader();
                fr.onload = () => resolve(String(fr.result).split(",")[1] || "");
                fr.onerror = reject;
                fr.readAsDataURL(file);
            });
            const prev = await this.orm.call("simply.fleet.trip", "sf_trip_import_preview", [b64, file.name]);
            this.state.importFileName = file.name;
            this.state.importFileB64 = b64;
            this.state.importFields = prev.fields;
            this.state.importDateFormats = prev.date_formats;
            this.state.importColumns = prev.columns.map(c => ({
                ...c,
                format: (c.field === "departure" || c.field === "arrival") && /^\d{4}-\d{2}-\d{2}/.test(c.sample) ? "YYYY-MM-DD" : "",
            }));
            this.state.importStep = 2;
        } catch (e) {
            this.state.importError = (e && e.data && e.data.message) || "The file could not be read.";
        }
        this.state.importBusy = false;
    }
    onImportInclude(col, ev) {
        col.include = ev.target.checked;
        if (!col.include) col.field = "";
    }
    onImportField(col, ev) {
        col.field = ev.target.value;
        col.include = !!col.field || col.include;
    }
    onImportFormat(col, ev) { col.format = ev.target.value; }
    async onConfirmImport() {
        const mapping = {}, formats = {};
        for (const c of this.state.importColumns) {
            if (c.include && c.field) {
                mapping[c.index] = c.field;
                if (c.format) formats[c.field] = c.format;
            }
        }
        for (const need of [["vehicle", "Vehicle"], ["departure", "Departure Date and Time"]]) {
            if (!Object.values(mapping).includes(need[0])) {
                this.state.importError = `Map a column to ${need[1]}.`;
                return;
            }
        }
        for (const key of ["departure", "arrival"]) {
            if (Object.values(mapping).includes(key) && !formats[key]) {
                this.state.importError = "Select a date format for " + (key === "departure" ? "Departure" : "Arrival") + ".";
                return;
            }
        }
        this.state.importError = "";
        this.state.importBusy = true;
        try {
            this.state.importResult = await this.orm.call("simply.fleet.trip", "sf_trip_import",
                [this.state.importFileB64, this.state.importFileName, mapping, formats, false]);
            this.state.importStep = 3;
        } catch (e) {
            this.state.importError = (e && e.data && e.data.message) || "Import failed.";
        }
        this.state.importBusy = false;
    }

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
    get visibleColumnCount() { return 2 + this.visibleOrderedColumns.length; }

    rowCellValue(row, key) {
        switch (key) {
            case "departure_date": return row.departure_display;
            case "departure_location": return row.departure_location || "-";
            case "arrival_date": return row.arrival_display;
            case "arrival_location": return row.arrival_location || "-";
            case "distance": return row.distance_display;
            case "duration": return row.duration_display;
            case "trip_by": return row.driver_name;
            case "departure_odo": return row.start_odo_display;
            case "arrival_odo": return row.end_odo_display;
            case "comments": return row.notes || "-";
            case "fillup_cost": case "expense_cost": case "income": return "-";
            default: return "-";
        }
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

    /* ── More Filters ─────────────────────────────────────────── */
    get moreFilterCategories() { return MORE_FILTER_CATEGORIES; }
    get dateBucketPresets()    { return DATE_PRESETS; }
    get textOps()              { return TEXT_OPS; }
    get numericOps()           { return NUMERIC_OPS; }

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
        else if (cat === "Departure Odometer") { mf.departureOdoOp = "gt"; mf.departureOdoValue = ""; mf.departureOdoValue2 = ""; }
        else if (cat === "Departure") { mf.departureOp = "is"; mf.departureValue = ""; }
        else if (cat === "Arrival Odometer") { mf.arrivalOdoOp = "gt"; mf.arrivalOdoValue = ""; mf.arrivalOdoValue2 = ""; }
        else if (cat === "Arrival") { mf.arrivalOp = "is"; mf.arrivalValue = ""; }
        else if (cat === "Distance") { mf.distanceOp = "gt"; mf.distanceValue = ""; mf.distanceValue2 = ""; }
        else if (cat === "Trip Duration") { mf.durationOp = "gt"; mf.durationValue = ""; mf.durationValue2 = ""; }
        else if (cat === "Trip By") { mf.tripByOp = "is"; mf.tripByValue = ""; }
        else if (cat === "Comments") { mf.commentsOp = "is"; mf.commentsValue = ""; }
        this.state.page = 1;
    }

    isMfCategoryActive(cat) {
        const mf = this.state.mf;
        if (cat === "Date") return !!(mf.dateFrom || mf.dateTo);
        if (cat === "Departure Odometer") return mf.departureOdoValue !== "" || mf.departureOdoValue2 !== "";
        if (cat === "Departure") return mf.departureValue !== "";
        if (cat === "Arrival Odometer") return mf.arrivalOdoValue !== "" || mf.arrivalOdoValue2 !== "";
        if (cat === "Arrival") return mf.arrivalValue !== "";
        if (cat === "Distance") return mf.distanceValue !== "" || mf.distanceValue2 !== "";
        if (cat === "Trip Duration") return mf.durationValue !== "" || mf.durationValue2 !== "";
        if (cat === "Trip By") return mf.tripByValue !== "";
        if (cat === "Comments") return mf.commentsValue !== "";
        return false;
    }

    /* ── CRUD ─────────────────────────────────────────────────── */
    async onAddTrip() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_trip_form", params: {} });
    }
    async onEditTrip(id, ev) {
        if (ev) ev.stopPropagation();
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_trip_form", params: { resId: id } });
    }

    async onSelectRow(id) {
        if (this.state.detailSelectedId === id) {
            this.onCloseDetail();
            return;
        }
        this.state.detailSelectedId = id;
        const [rec] = await this.orm.read("simply.fleet.trip", [id], [
            "vehicle_id", "status", "departure_datetime", "departure_location",
            "arrival_datetime", "arrival_location", "start_odo", "end_odo",
            "trip_distance", "trip_duration", "driver_id", "notes",
        ]);

        const [fillupCount, expenseCount, incomeCount] = await Promise.all([
            this._countTripFillups(rec.vehicle_id, rec.departure_datetime, rec.arrival_datetime),
            this.orm.searchCount("simply.fleet.trip.expense", [["trip_id", "=", id]]),
            this.orm.searchCount("simply.fleet.trip.income", [["trip_id", "=", id]]),
        ]);

        this.state.detail = {
            id,
            vehicle_id_val: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : rec.vehicle_id,
            vehicle_name: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[1] : "-",
            status: rec.status,
            status_label: this.statusMeta(rec.status).label,
            departure_datetime: rec.departure_datetime,
            arrival_datetime: rec.arrival_datetime,
            departure_display: this._formatDateTime(rec.departure_datetime),
            departure_location: rec.departure_location,
            arrival_display: this._formatDateTime(rec.arrival_datetime),
            arrival_location: rec.arrival_location,
            start_odo_display: rec.start_odo ? (Math.round(rec.start_odo).toLocaleString("en-IN") + " Km") : "-",
            end_odo_display: rec.end_odo ? (Math.round(rec.end_odo).toLocaleString("en-IN") + " Km") : "-",
            distance_display: sfFmtKm(rec.trip_distance),
            duration_display: sfFmtDuration(rec.trip_duration),
            driver_name: Array.isArray(rec.driver_id) ? rec.driver_id[1] : "-",
            notes: rec.notes || "",
            fillup_count: fillupCount,
            expense_count: expenseCount,
            income_count: incomeCount,
        };
    }

    /* Fill-ups aren't linked to trips via a real FK — matches sf_trip_form.js's
       own logic: any fuel log for this vehicle within the trip's departure/
       arrival window. */
    async _countTripFillups(vehicleId, departureDatetime, arrivalDatetime) {
        const vehId = Array.isArray(vehicleId) ? vehicleId[0] : vehicleId;
        if (!vehId || !departureDatetime) return 0;
        const domain = [["vehicle_id", "=", vehId], ["datetime", ">=", departureDatetime]];
        if (arrivalDatetime) domain.push(["datetime", "<=", arrivalDatetime]);
        return this.orm.searchCount("simply.fleet.fuel.log", domain);
    }
    onCloseDetail() {
        this.state.detail = null;
        this.state.detailSelectedId = false;
    }

    async onOpenTripFillups(detail) {
        const domain = [["vehicle_id", "=", detail.vehicle_id_val], ["datetime", ">=", detail.departure_datetime]];
        if (detail.arrival_datetime) domain.push(["datetime", "<=", detail.arrival_datetime]);
        const records = await this.orm.searchRead(
            "simply.fleet.fuel.log", domain,
            ["odometer", "liters", "total_amount", "currency_id", "distance_travelled", "mileage"],
            { order: "datetime asc", limit: 0 }
        );
        this.state.tripFillups = records.map(r => {
            const currencyName = Array.isArray(r.currency_id) ? r.currency_id[1] : "INR";
            return {
                ...r,
                odo_display: r.odometer ? (Math.round(r.odometer).toLocaleString("en-IN") + " Km") : "-",
                quantity_display: r.liters ? (r.liters.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " Liters") : "-",
                distance_display: r.distance_travelled ? (r.distance_travelled.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " Km") : "-",
                cost_display: r.total_amount ? (r.total_amount.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " " + currencyName) : "-",
                efficiency_display: r.mileage ? (r.mileage.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " Km/l") : "-",
            };
        });
        this.state.showTripFillupsModal = true;
    }
    onCloseTripFillups() { this.state.showTripFillupsModal = false; }

    async onOpenTripExpenses(detail) {
        const records = await this.orm.searchRead(
            "simply.fleet.trip.expense", [["trip_id", "=", detail.id]],
            ["datetime", "vendor", "odometer", "grand_total"],
            { order: "datetime desc", limit: 0 }
        );
        this.state.tripExpenses = records.map(r => ({
            ...r,
            date_display: this._formatDateTime(r.datetime),
            odo_display: r.odometer ? (Math.round(r.odometer).toLocaleString("en-IN") + " Km") : "-",
            total_display: r.grand_total ? (r.grand_total.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " INR") : "-",
        }));
        this.state.showTripExpensesModal = true;
    }
    onCloseTripExpenses() { this.state.showTripExpensesModal = false; }

    async onOpenTripIncome(detail) {
        const records = await this.orm.searchRead(
            "simply.fleet.trip.income", [["trip_id", "=", detail.id]],
            ["description", "billed_to", "amount", "is_paid"],
            { order: "date desc", limit: 0 }
        );
        this.state.tripIncomes = records.map(r => ({
            ...r,
            amount_display: r.amount ? (r.amount.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " INR") : "-",
        }));
        this.state.showTripIncomeModal = true;
    }
    onCloseTripIncome() { this.state.showTripIncomeModal = false; }
    onOpenDeleteConfirm() {
        if (!this.state.detail) return;
        this.state.showDeleteConfirm = true;
    }
    onCloseDeleteConfirm() {
        this.state.showDeleteConfirm = false;
    }
    async onConfirmDeleteDetail() {
        if (!this.state.detail) return;
        await this.orm.unlink("simply.fleet.trip", [this.state.detail.id]);
        this.state.showDeleteConfirm = false;
        this.state.detail = null;
        this.state.detailSelectedId = false;
        await this._load();
    }
}

registry.category("actions").add("sf_trip_shell", SfTripShellView);
