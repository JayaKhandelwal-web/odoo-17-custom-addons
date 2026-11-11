/** @odoo-module **/

import { Component, useState, useRef, onMounted, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Content-only page for Issues.
   The persistent sidebar + top bar are injected once, globally, by
   inspection_ui.js (buildSFSidebar/ensureSFSidebar) — this component must
   NOT render its own copy or the two collide. Only the box below the
   Odoo navbar changes when navigating here. Mirrors sf_timesheet_shell.js's
   structure. */

const STATUS_META = {
    open: { label: "Open", cls: "sf-badge-info" },
    in_progress: { label: "In Progress", cls: "sf-badge-warning" },
    closed: { label: "Closed", cls: "sf-badge-success" },
};
const PRIORITY_LABELS = {
    not_set: "Not Set",
    low: "Low",
    medium: "Medium",
    high: "High",
};
const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};
const STATUS_FILTER_OPTIONS = [
    { value: "open", label: "Open" },
    { value: "in_progress", label: "In Progress" },
    { value: "closed", label: "Closed" },
];
const PRIORITY_FILTER_OPTIONS = [
    { value: "not_set", label: "Not Set" },
    { value: "low", label: "Low" },
    { value: "medium", label: "Medium" },
    { value: "high", label: "High" },
];
const SF_CAL_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function sfCalYearOptions(centerYear) {
    const years = [];
    for (let y = centerYear - 5; y <= centerYear + 10; y++) years.push(y);
    return years;
}
const MORE_FILTER_CATEGORIES = [
    "Odometer", "Issue", "Issue Description", "Reported By", "Reported Date", "Close Date", "Time to close",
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
const COLUMN_DEFS = [
    { key: "asset", label: "Asset" },
    { key: "issue", label: "Issue", locked: true },
    { key: "description", label: "Description" },
    { key: "status", label: "Status" },
    { key: "priority", label: "Priority" },
    { key: "reported_date", label: "Reported Date" },
    { key: "reported_by", label: "Reported By" },
];
const MOBILE_PAGE_CHUNK = 20;

class SfIssueShellView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_issue_shell_root">

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Issues</span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-add-btn sf-desktop-only" t-on-click="onAddIssue">Add Issue</button>
        </div>
    </div>

    <!-- ═══════════════ MOBILE FILTER BAR (All assets / All groups) ═══════════════ -->
    <div class="sf-mob-only sf-mr-mob-filterbar">
        <div class="sf-mr-mob-filterbar-icon">
            <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:20px;height:20px;"/>
        </div>
        <div class="sf-dd-wrap sf-mr-mob-filter-seg" t-on-click="onToggleVehicleDropdown">
            <span><t t-esc="selectedVehicleLabelMobile"/></span>
            <t t-if="state.filterVehicle">
                <button type="button" class="sf-mr-mob-filter-clear" t-on-click.stop="() => this.onSelectVehicle('')" aria-label="Clear asset filter">&#10005;</button>
            </t>
            <t t-else="">
                <svg t-att-class="state.showVehicleDropdown ? 'sf-mr-chevron-open' : ''" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            </t>
            <t t-if="state.showVehicleDropdown">
                <div class="sf-dd-panel" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                    <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                    <div class="sf-dd-title">All assets</div>
                    <div class="sf-dd-list">
                        <div class="sf-dd-item" t-att-class="!state.filterVehicle ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicle('')">All Assets</div>
                        <t t-foreach="state.vehicles" t-as="v" t-key="v.id">
                            <div class="sf-dd-item sf-dd-veh-item" t-att-class="isVehicleSelected(v.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicle(v.id)">
                                <span class="sf-dd-veh-icon"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:20px;height:20px;"/></span>
                                <div class="sf-dd-veh-info">
                                    <div class="sf-dd-veh-name"><t t-esc="v.name"/></div>
                                    <div class="sf-dd-veh-type"><t t-esc="v.type_name"/></div>
                                </div>
                            </div>
                        </t>
                    </div>
                </div>
            </t>
        </div>
        <div class="sf-mr-mob-filterbar-divider"></div>
        <div class="sf-dd-wrap sf-mr-mob-filter-seg" t-on-click="onToggleGroupDropdown">
            <span><t t-esc="selectedGroupLabel"/></span>
            <t t-if="state.filterGroup">
                <button type="button" class="sf-mr-mob-filter-clear" t-on-click.stop="() => this.onSelectGroup('')" aria-label="Clear group filter">&#10005;</button>
            </t>
            <t t-else="">
                <svg t-att-class="state.showGroupDropdown ? 'sf-mr-chevron-open' : ''" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            </t>
            <t t-if="state.showGroupDropdown">
                <div class="sf-dd-panel" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                    <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                    <div class="sf-dd-title">All groups</div>
                    <div class="sf-dd-search">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                        <input type="text" t-att-value="state.groupSearchText" t-on-input="onGroupSearchInput" placeholder="Search group" autofocus="autofocus"/>
                        <label class="sf-dd-search-label">Search group</label>
                        <t t-if="state.groupSearchText">
                            <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearGroupSearch" aria-label="Clear search">&#10005;</button>
                        </t>
                    </div>
                    <div class="sf-dd-list">
                        <div class="sf-dd-item" t-att-class="!state.filterGroup ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectGroup('')">All Groups</div>
                        <t t-foreach="filteredGroupOptions" t-as="g" t-key="g.id">
                            <div class="sf-dd-item" t-att-class="isGroupSelected(g.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectGroup(g.id)"><t t-esc="g.name"/></div>
                        </t>
                    </div>
                </div>
            </t>
        </div>
    </div>
    <t t-if="state.showVehicleDropdown or state.showGroupDropdown">
        <div class="sf-dd-backdrop sf-mob-only" t-on-click="onCloseAllMobileDropdowns"/>
    </t>

    <!-- ═══════════════ MOBILE SEARCH BAR ═══════════════ -->
    <div class="sf-mob-only sf-mvc-searchbar sf-mr-mob-searchbar">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
        <input type="text" placeholder="Search issues" t-att-value="state.keyword" t-on-input="onFilter"/>
        <label class="sf-mvc-search-label">Search issues</label>
        <t t-if="state.keyword">
            <button type="button" class="sf-mr-mob-icon-btn" t-on-click="onClearKeyword" aria-label="Clear search">&#10005;</button>
        </t>
    </div>

    <!-- ═══════════════ MOBILE STATUS CHIP ROW ═══════════════ -->
    <div class="sf-mob-only sf-trip-chip-row">
        <t t-foreach="statusFilterOptions" t-as="s" t-key="s.value">
            <button type="button" t-attf-class="sf-mvc-chip {{state.mobileStatusFilters.includes(s.value) ? 'sf-mvc-chip-active' : ''}}" t-on-click="() => this.onToggleMobileStatusFilter(s.value)">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                <t t-esc="s.label"/>
            </button>
        </t>
    </div>

    <!-- ═══════════════ MOBILE ISSUE CARD LIST ═══════════════ -->
    <div class="sf-mob-only sf-is-mob-list" t-ref="mobileIssueList">
        <t t-if="!state.loading and mobilePaged.length === 0">
            <div class="sf-mmc-empty">
                <div class="sf-mmc-empty-title">No Issues</div>
            </div>
        </t>
        <t t-foreach="mobilePaged" t-as="r" t-key="r.id">
            <div class="sf-is-mob-row" t-on-click="() => this.onEditIssue(r.id)">
                <span class="sf-is-mob-avatar">
                    <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:26px;height:26px;"/>
                </span>
                <div class="sf-is-mob-main">
                    <div class="sf-is-mob-top">
                        <span class="sf-is-mob-vehicle"><t t-esc="r.vehicle_name"/></span>
                        <span t-attf-class="sf-badge {{statusMeta(r.status).cls}}"><t t-esc="statusMeta(r.status).label"/></span>
                    </div>
                    <div class="sf-is-mob-title"><t t-esc="r.name"/></div>
                    <div class="sf-is-mob-line"><t t-esc="r.reported_by_name"/></div>
                    <div class="sf-is-mob-line"><t t-esc="r.reported_date_display"/></div>
                    <div class="sf-is-mob-priority">Priority: <t t-esc="priorityLabel(r.priority)"/></div>
                </div>
            </div>
        </t>
    </div>

    <button type="button" class="sf-mobile-fab sf-mob-only" t-on-click="onAddIssue" aria-label="Add Issue">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        Add
    </button>

    <div class="sf-card sf-log-list-panel sf-desktop-only">
        <div class="sf-fbar">
            <t t-if="state.selectedIds.length">
                <button class="sf-add-outline-btn" t-on-click="onCreateWorkOrder">Create Work Order</button>
                <button class="sf-morefilter-btn" t-on-click="onOpenDeleteSelectedConfirm">Delete Selected</button>
            </t>
            <t t-else="">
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
                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                        <div class="sf-dd-search">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                            <input type="text" t-att-value="state.groupSearchText" t-on-input="onGroupSearchInput" placeholder="Search" autofocus="autofocus"/>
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
                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                        <div class="sf-dd-list">
                            <div class="sf-dd-item" t-att-class="!state.filterVehicle ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicle('')">Search assets</div>
                            <t t-foreach="state.vehicles" t-as="v" t-key="v.id">
                                <div class="sf-dd-item sf-dd-veh-item" t-att-class="this.isVehicleSelected(v.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicle(v.id)">
                                    <div class="sf-dd-veh-info">
                                        <div class="sf-dd-veh-name"><t t-esc="v.name"/></div>
                                        <div class="sf-dd-veh-type"><t t-esc="v.type_name"/></div>
                                    </div>
                                    <span t-att-class="'sf-dd-status ' + this.vehicleStatusMeta(v).cls"><t t-esc="this.vehicleStatusMeta(v).label"/></span>
                                </div>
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
            <div class="sf-dd-wrap">
                <button type="button" class="sf-fselect sf-dd-toggle" t-on-click="onTogglePriorityDropdown">
                    <span><t t-esc="selectedPriorityLabel"/></span>
                </button>
                <t t-if="state.showPriorityDropdown">
                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                        <div class="sf-mf-checkbox-group" style="padding:6px 4px;">
                            <t t-foreach="priorityFilterOptions" t-as="p" t-key="p.value">
                                <label class="sf-mf-checkbox-row2">
                                    <input type="checkbox" t-att-checked="state.filterPriorities.includes(p.value)" t-on-change="() => this.onTogglePriorityFilter(p.value)"/>
                                    <t t-esc="p.label"/>
                                </label>
                            </t>
                        </div>
                    </div>
                </t>
            </div>
            <button class="sf-morefilter-btn" type="button" t-on-click="onOpenMoreFilters">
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

        <t t-if="!state.loading">
            <div class="sf-mileage-stat-row" style="display:flex;gap:40px;">
                <div>
                    <div class="sf-mileage-stat-label">Open High Priority Issues</div>
                    <div class="sf-mileage-stat-value"><t t-esc="openHighPriorityCount"/></div>
                </div>
                <div>
                    <div class="sf-mileage-stat-label">New Issues</div>
                    <div class="sf-mileage-stat-value"><t t-esc="newIssuesCount"/></div>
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
                            <th class="sf-th-chk"><input type="checkbox" t-ref="selectAllChk" t-att-checked="isAllPagedSelected" t-on-change="onToggleSelectAll"/></th>
                            <t t-foreach="visibleOrderedColumns" t-as="col" t-key="col.key">
                                <th t-att-class="col.key === 'asset' ? 'sf-th-veh' : (col.key === 'reported_date' ? 'sf-th-date' : '')"
                                    t-att-style="col.key === 'reported_date' ? 'cursor:pointer;' : ''"
                                    t-on-click="() => this.onHeaderClick(col.key)">
                                    <t t-esc="col.label"/>
                                    <t t-if="col.key === 'reported_date' and state.sortAsc"> &#8743;</t>
                                    <t t-if="col.key === 'reported_date' and !state.sortAsc"> &#8744;</t>
                                </th>
                            </t>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="paged.length === 0">
                            <tr>
                                <td t-att-colspan="visibleColumnCount">
                                    <div style="text-align:center;padding:48px 0;font-weight:600;color:#333;">No Issues</div>
                                </td>
                            </tr>
                        </t>
                        <t t-foreach="paged" t-as="r" t-key="r.id">
                            <tr class="sf-row" t-att-class="r.id === state.detailSelectedId ? 'sf-row-selected' : ''" t-on-click="() => this.onSelectRow(r.id)">
                                <td class="sf-td-chk">
                                    <input type="checkbox" t-att-checked="isRowSelected(r.id)" t-on-click.stop="() => {}" t-on-change="(ev) => this.onToggleRowSelect(r.id, ev)"/>
                                </td>
                                <t t-foreach="visibleOrderedColumns" t-as="col" t-key="col.key">
                                    <t t-if="col.key === 'asset'">
                                        <td class="sf-td-veh">
                                            <div class="sf-asset-cell">
                                                <span class="sf-asset-avatar">
                                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                                                </span>
                                                <t t-esc="r.vehicle_name || '-'"/>
                                            </div>
                                        </td>
                                    </t>
                                    <t t-elif="col.key === 'description'">
                                        <td class="sf-td-description"><t t-esc="r.description || '-'"/></td>
                                    </t>
                                    <t t-elif="col.key === 'status'">
                                        <td><span t-attf-class="sf-badge {{statusMeta(r.status).cls}}"><t t-esc="statusMeta(r.status).label"/></span></td>
                                    </t>
                                    <t t-elif="col.key === 'reported_date'">
                                        <td class="sf-td-date"><t t-esc="r.reported_date_display"/></td>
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
                <span class="sf-log-detail-title">Issue Details</span>
                <div class="sf-log-detail-actions">
                    <span class="sf-log-detail-icon-btn" title="Edit" t-on-click="() => this.onEditIssue(state.detail.id)">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                    </span>
                    <span class="sf-log-detail-icon-btn" title="Delete" t-on-click="onOpenDeleteConfirm">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                    </span>
                    <div class="sf-log-detail-more-wrap">
                        <span class="sf-log-detail-icon-btn" title="More" t-on-click.stop="onToggleDetailMoreMenu">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>
                        </span>
                        <t t-if="state.showDetailMoreMenu">
                            <div class="sf-log-detail-more-menu" t-on-click.stop="() => {}">
                                <div class="sf-log-detail-more-item" t-on-click="onDetailCreateWorkOrder">Create Work Order Entry</div>
                                <div class="sf-log-detail-more-item" t-on-click="onDetailCloseWithService">Close with Service Entry</div>
                                <div class="sf-log-detail-more-item" t-on-click="onDetailCloseIssue">Close Issue</div>
                            </div>
                        </t>
                    </div>
                    <span class="sf-log-detail-icon-btn" title="Close" t-on-click="onCloseDetail">&#10005;</span>
                </div>
            </div>
            <div class="sf-log-detail-veh">
                <span class="sf-asset-avatar sf-log-detail-avatar">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                </span>
                <div>
                    <a class="sf-log-detail-veh-link" t-on-click="() => this.onEditIssue(state.detail.id)"><t t-esc="state.detail.vehicle_name"/></a>
                    <t t-if="state.detail.out_of_service">
                        <div class="sf-log-detail-oos">Out of Service</div>
                    </t>
                </div>
            </div>
            <div class="sf-log-detail-body">
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Status</div>
                        <div class="sf-log-detail-value"><span t-attf-class="sf-badge {{statusMeta(state.detail.status).cls}}"><t t-esc="statusMeta(state.detail.status).label"/></span></div>
                    </div>
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Priority</div>
                        <div class="sf-log-detail-value"><t t-esc="priorityLabel(state.detail.priority)"/></div>
                    </div>
                </div>
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Issue</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.name"/></div>
                    </div>
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Odometer</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.odometer"/> Km</div>
                    </div>
                </div>
                <div class="sf-log-detail-field">
                    <div class="sf-log-detail-label">Issue Description</div>
                    <div class="sf-log-detail-value"><t t-esc="state.detail.description || '-'"/></div>
                </div>
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Reported At</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.reported_at_display"/></div>
                    </div>
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Reported By</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.reported_by_name"/></div>
                    </div>
                </div>
                <div class="sf-log-detail-field">
                    <div class="sf-log-detail-label">Source</div>
                    <div class="sf-log-detail-value"><t t-esc="state.detail.source_label"/></div>
                </div>
            </div>
        </div>
        </t>
        </div>
    </div>

    <!-- ═══════════════ DELETE CONFIRM MODAL (single record) ═══════════════ -->
    <t t-if="state.showDeleteConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseDeleteConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Are you sure you want to delete this issue?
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
                    Are you sure you want to delete the selected issues?
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteSelectedConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteSelected">Yes</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ CREATE WORK ORDER CONFIRM MODAL ═══════════════ -->
    <t t-if="state.showCreateWorkOrderConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseCreateWorkOrderConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseCreateWorkOrderConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Are you sure you want to create a work order for <t t-esc="state.selectedIds.length > 1 ? 'these issues' : 'this issue'"/>?
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseCreateWorkOrderConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmCreateWorkOrder">Yes</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ MULTI-VEHICLE WARNING MODAL ═══════════════ -->
    <t t-if="state.showMultiVehicleWarning">
        <div class="sf-confirm-overlay" t-on-click="onCloseMultiVehicleWarning">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseMultiVehicleWarning">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#dc3545" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    A Work Order cannot be created for multiple vehicles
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

                        <t t-if="state.moreFilterCategory === 'Odometer'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-odo" t-att-checked="state.mf.odometerOp === op.value" t-on-change="() => this.onMfField('odometerOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mf.odometerOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mf.odometerValue" t-on-input="(ev) => this.onMfField('odometerValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mf.odometerValue2" t-on-input="(ev) => this.onMfField('odometerValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(numericOps, state.mf.odometerOp)" t-att-value="state.mf.odometerValue" t-on-input="(ev) => this.onMfField('odometerValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Issue'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-issue" t-att-checked="state.mf.issueOp === op.value" t-on-change="() => this.onMfField('issueOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.issueOp)" t-att-value="state.mf.issueValue" t-on-input="(ev) => this.onMfField('issueValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Issue Description'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-desc" t-att-checked="state.mf.descOp === op.value" t-on-change="() => this.onMfField('descOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.descOp)" t-att-value="state.mf.descValue" t-on-input="(ev) => this.onMfField('descValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Reported By'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-reportedby" t-att-checked="state.mf.reportedByOp === op.value" t-on-change="() => this.onMfField('reportedByOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.reportedByOp)" t-att-value="state.mf.reportedByValue" t-on-input="(ev) => this.onMfField('reportedByValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Reported Date'">
                            <select class="sf-mf-select" t-on-change="(ev) => this.onMfDatePreset('reportedDate', ev)">
                                <t t-foreach="dateBucketPresets" t-as="p" t-key="p">
                                    <option t-att-value="p" t-att-selected="p === state.mf.reportedDatePreset"><t t-esc="p"/></option>
                                </t>
                            </select>
                            <div class="sf-mf-cal-row">
                                <div class="sf-cal-wrap">
                                    <button type="button" class="sf-mf-input sf-cal-toggle" t-on-click="(ev) => this.onToggleFilterCalendar('reportedDateFrom', ev)">
                                        <span t-att-class="state.mf.reportedDateFrom ? '' : 'sf-cal-placeholder'"><t t-esc="filterDateDisplay('reportedDateFrom') || 'dd-mm-yyyy'"/></span>
                                        <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                    </button>
                                    <t t-if="state.openCalendarField === 'reportedDateFrom'">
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
                                                            t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.mf.reportedDateFrom ? ' sf-cal-day-selected' : '')"
                                                            t-att-disabled="c.muted"
                                                            t-on-click="() => this.onSelectFilterDate('reportedDateFrom', c.iso, 'reportedDatePreset')">
                                                        <t t-esc="c.day"/>
                                                    </button>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                                <div class="sf-cal-wrap">
                                    <button type="button" class="sf-mf-input sf-cal-toggle" t-on-click="(ev) => this.onToggleFilterCalendar('reportedDateTo', ev)">
                                        <span t-att-class="state.mf.reportedDateTo ? '' : 'sf-cal-placeholder'"><t t-esc="filterDateDisplay('reportedDateTo') || 'dd-mm-yyyy'"/></span>
                                        <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                    </button>
                                    <t t-if="state.openCalendarField === 'reportedDateTo'">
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
                                                            t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.mf.reportedDateTo ? ' sf-cal-day-selected' : '')"
                                                            t-att-disabled="c.muted"
                                                            t-on-click="() => this.onSelectFilterDate('reportedDateTo', c.iso, 'reportedDatePreset')">
                                                        <t t-esc="c.day"/>
                                                    </button>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                            </div>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Close Date'">
                            <select class="sf-mf-select" t-on-change="(ev) => this.onMfDatePreset('closeDate', ev)">
                                <t t-foreach="dateBucketPresets" t-as="p" t-key="p">
                                    <option t-att-value="p" t-att-selected="p === state.mf.closeDatePreset"><t t-esc="p"/></option>
                                </t>
                            </select>
                            <div class="sf-mf-cal-row">
                                <div class="sf-cal-wrap">
                                    <button type="button" class="sf-mf-input sf-cal-toggle" t-on-click="(ev) => this.onToggleFilterCalendar('closeDateFrom', ev)">
                                        <span t-att-class="state.mf.closeDateFrom ? '' : 'sf-cal-placeholder'"><t t-esc="filterDateDisplay('closeDateFrom') || 'dd-mm-yyyy'"/></span>
                                        <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                    </button>
                                    <t t-if="state.openCalendarField === 'closeDateFrom'">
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
                                                            t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.mf.closeDateFrom ? ' sf-cal-day-selected' : '')"
                                                            t-att-disabled="c.muted"
                                                            t-on-click="() => this.onSelectFilterDate('closeDateFrom', c.iso, 'closeDatePreset')">
                                                        <t t-esc="c.day"/>
                                                    </button>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                                <div class="sf-cal-wrap">
                                    <button type="button" class="sf-mf-input sf-cal-toggle" t-on-click="(ev) => this.onToggleFilterCalendar('closeDateTo', ev)">
                                        <span t-att-class="state.mf.closeDateTo ? '' : 'sf-cal-placeholder'"><t t-esc="filterDateDisplay('closeDateTo') || 'dd-mm-yyyy'"/></span>
                                        <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                    </button>
                                    <t t-if="state.openCalendarField === 'closeDateTo'">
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
                                                            t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.mf.closeDateTo ? ' sf-cal-day-selected' : '')"
                                                            t-att-disabled="c.muted"
                                                            t-on-click="() => this.onSelectFilterDate('closeDateTo', c.iso, 'closeDatePreset')">
                                                        <t t-esc="c.day"/>
                                                    </button>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                            </div>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Time to close'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-ttc" t-att-checked="state.mf.timeToCloseOp === op.value" t-on-change="() => this.onMfField('timeToCloseOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mf.timeToCloseOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from (in hours)" t-att-value="state.mf.timeToCloseValue" t-on-input="(ev) => this.onMfField('timeToCloseValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to (in hours)" t-att-value="state.mf.timeToCloseValue2" t-on-input="(ev) => this.onMfField('timeToCloseValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(numericOps, state.mf.timeToCloseOp) + ' (in hours)'" t-att-value="state.mf.timeToCloseValue" t-on-input="(ev) => this.onMfField('timeToCloseValue', ev.target.value)"/>
                            </t>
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
        this.orm    = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        this.selectAllRef = useRef("selectAllChk");
        this.colMenuListRef = useRef("colMenuList");
        this.mobileListRef = useRef("mobileIssueList");
        useExternalListener(window, "click", (ev) => this.onGlobalDropdownClick(ev));

        /* Mobile bottom-sheet drag (asset/group picker) — imperative,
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
            entries: [],
            groups: [],
            vehicles: [],
            keyword: "",
            filterGroup: "",
            filterVehicle: "",
            filterStatuses: [],
            filterPriorities: [],
            page: 1,
            pageSize: 10,
            sortAsc: false,
            selectedIds: [],
            showDeleteSelectedConfirm: false,
            showMultiVehicleWarning: false,
            showCreateWorkOrderConfirm: false,
            createWorkOrderFromDetail: false,

            dropdownExpanded: false,
            mobileStatusFilters: ["open", "in_progress", "closed"],
            mobileVisibleCount: MOBILE_PAGE_CHUNK,

            showGroupDropdown: false,
            showVehicleDropdown: false,
            showStatusDropdown: false,
            showPriorityDropdown: false,
            groupSearchText: "",

            showColumnsMenu: false,
            columns: Object.fromEntries(COLUMN_DEFS.map(c => [c.key, true])),
            draftColumns: Object.fromEntries(COLUMN_DEFS.map(c => [c.key, true])),
            columnOrder: COLUMN_DEFS.map(c => c.key),
            draftColumnOrder: COLUMN_DEFS.map(c => c.key),
            dragOverKey: null,
            draggingKey: null,

            showMoreFilters: false,
            moreFilterCategory: "Odometer",
            openCalendarField: null,
            filterCalendarMonth: new Date(),
            mf: {
                odometerOp: "gt", odometerValue: "", odometerValue2: "",
                issueOp: "is", issueValue: "",
                descOp: "is", descValue: "",
                reportedByOp: "is", reportedByValue: "",
                reportedDatePreset: "All Time", reportedDateFrom: "", reportedDateTo: "",
                closeDatePreset: "All Time", closeDateFrom: "", closeDateTo: "",
                timeToCloseOp: "gt", timeToCloseValue: "", timeToCloseValue2: "",
            },

            detail: null,
            detailSelectedId: false,
            showDeleteConfirm: false,
            showDetailMoreMenu: false,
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
            const [records, groups, vehicles] = await Promise.all([
                this.orm.searchRead(
                    "simply.fleet.issue",
                    [],
                    ["id", "vehicle_id", "name", "description", "status", "priority", "reported_date", "reported_by_id", "odometer", "close_date"],
                    { order: "reported_date desc, id desc", limit: 0 }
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
                vehicle_id_val: Array.isArray(r.vehicle_id) ? r.vehicle_id[0] : r.vehicle_id,
                vehicle_name: Array.isArray(r.vehicle_id) ? r.vehicle_id[1] : "-",
                reported_by_name: Array.isArray(r.reported_by_id) ? r.reported_by_id[1] : "-",
                reported_date_display: this._formatDate(r.reported_date),
                time_to_close_hours: (r.close_date && r.reported_date)
                    ? (new Date(r.close_date + "T00:00:00") - new Date(r.reported_date + "T00:00:00")) / 3600000
                    : null,
            }));
        } catch (e) { console.error("[SF Issues]", e); }
        this.state.loading = false;
    }

    _formatDate(dateStr) {
        if (!dateStr) return "-";
        const d = new Date(dateStr + "T00:00:00");
        if (isNaN(d)) return dateStr;
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }

    statusMeta(status) { return STATUS_META[status] || STATUS_META.open; }
    priorityLabel(priority) { return PRIORITY_LABELS[priority] || PRIORITY_LABELS.not_set; }

    get openHighPriorityCount() { return this.state.entries.filter(r => r.status === "open" && r.priority === "high").length; }
    get newIssuesCount() { return this.state.entries.length; }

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
        if (this.state.filterStatuses.length) list = list.filter(r => this.state.filterStatuses.includes(r.status));
        if (this.state.filterPriorities.length) list = list.filter(r => this.state.filterPriorities.includes(r.priority));
        if (kw) {
            list = list.filter(r =>
                (r.vehicle_name || "").toLowerCase().includes(kw) ||
                (r.name || "").toLowerCase().includes(kw) ||
                (r.description || "").toLowerCase().includes(kw)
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
        list = list.filter(r => this._matchNumeric(r.odometer, mf.odometerOp, mf.odometerValue, mf.odometerValue2));
        list = list.filter(r => this._matchText(r.name, mf.issueOp, mf.issueValue));
        list = list.filter(r => this._matchText(r.description, mf.descOp, mf.descValue));
        list = list.filter(r => this._matchText(r.reported_by_name, mf.reportedByOp, mf.reportedByValue));
        if (mf.reportedDateFrom) list = list.filter(r => r.reported_date && r.reported_date >= mf.reportedDateFrom);
        if (mf.reportedDateTo) list = list.filter(r => r.reported_date && r.reported_date <= mf.reportedDateTo);
        if (mf.closeDateFrom) list = list.filter(r => r.close_date && r.close_date >= mf.closeDateFrom);
        if (mf.closeDateTo) list = list.filter(r => r.close_date && r.close_date <= mf.closeDateTo);
        list = list.filter(r => this._matchNumeric(r.time_to_close_hours, mf.timeToCloseOp, mf.timeToCloseValue, mf.timeToCloseValue2));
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

    onFilter(ev)   { this.state.keyword = ev.target.value; this.state.page = 1; this.state.mobileVisibleCount = MOBILE_PAGE_CHUNK; }
    onClearKeyword() { this.state.keyword = ""; this.state.page = 1; this.state.mobileVisibleCount = MOBILE_PAGE_CHUNK; }
    onSort()       { this.state.sortAsc = !this.state.sortAsc; }
    gotoPage(p)    { this.state.page = Math.max(1, Math.min(p, this.totalPages)); }
    onPageSize(ev) { this.state.pageSize = parseInt(ev.target.value) || 10; this.state.page = 1; }

    /* ── Mobile card list — separate status chip row (mobileStatusFilters)
       layered on top of the shared asset/group/keyword filters above, plus
       its own infinite-scroll chunk instead of the desktop's numbered pages. */
    get mobileFiltered() {
        return this.filtered.filter(r => this.state.mobileStatusFilters.includes(r.status));
    }
    get mobilePaged() {
        return this.mobileFiltered.slice(0, this.state.mobileVisibleCount);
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
    onCloseAllMobileDropdowns() {
        this.state.showVehicleDropdown = false;
        this.state.showGroupDropdown = false;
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

    /* ── Group / Asset / Status / Priority dropdown filters ──────── */
    get selectedGroupLabel() {
        if (!this.state.filterGroup) return "All Groups";
        const g = this.state.groups.find(g => String(g.id) === String(this.state.filterGroup));
        return g ? g.name : "All Groups";
    }
    get selectedVehicleLabel() {
        if (!this.state.filterVehicle) return "Search assets";
        const v = this.state.vehicles.find(v => String(v.id) === String(this.state.filterVehicle));
        return v ? v.name : "Search assets";
    }
    get selectedVehicleLabelMobile() {
        if (!this.state.filterVehicle) return "All assets";
        const v = this.state.vehicles.find(v => String(v.id) === String(this.state.filterVehicle));
        return v ? v.name : "All assets";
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
    get priorityFilterOptions() { return PRIORITY_FILTER_OPTIONS; }
    get selectedPriorityLabel() {
        const n = this.state.filterPriorities.length;
        if (!n) return "Priority";
        if (n === 1) {
            const opt = PRIORITY_FILTER_OPTIONS.find(o => o.value === this.state.filterPriorities[0]);
            return opt ? opt.label : "Priority";
        }
        return n + " Selected";
    }
    get filteredGroupOptions() {
        const kw = (this.state.groupSearchText || "").toLowerCase().trim();
        let list = this.state.groups;
        if (kw) list = list.filter(g => (g.name || "").toLowerCase().includes(kw));
        return list;
    }
    vehicleStatusMeta(v) { return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active; }
    onToggleGroupDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleDropdown = false;
        this.state.showStatusDropdown = false;
        this.state.showPriorityDropdown = false;
        this.state.showGroupDropdown = !this.state.showGroupDropdown;
        this.state.groupSearchText = "";
    }
    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showGroupDropdown = false;
        this.state.showStatusDropdown = false;
        this.state.showPriorityDropdown = false;
        this.state.showVehicleDropdown = !this.state.showVehicleDropdown;
    }
    onToggleStatusDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showGroupDropdown = false;
        this.state.showVehicleDropdown = false;
        this.state.showPriorityDropdown = false;
        this.state.showStatusDropdown = !this.state.showStatusDropdown;
    }
    onTogglePriorityDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showGroupDropdown = false;
        this.state.showVehicleDropdown = false;
        this.state.showStatusDropdown = false;
        this.state.showPriorityDropdown = !this.state.showPriorityDropdown;
    }
    onGroupSearchInput(ev) { this.state.groupSearchText = ev.target.value; }
    onClearGroupSearch() { this.state.groupSearchText = ""; }
    isGroupSelected(id)    { return String(this.state.filterGroup) === String(id); }
    isVehicleSelected(id)  { return String(this.state.filterVehicle) === String(id); }
    onSelectGroup(id) {
        this.state.filterGroup = id;
        this.state.filterVehicle = "";
        this.state.page = 1;
        this.state.mobileVisibleCount = MOBILE_PAGE_CHUNK;
        this.state.showGroupDropdown = false;
    }
    onSelectVehicle(id) {
        this.state.filterVehicle = id;
        this.state.page = 1;
        this.state.mobileVisibleCount = MOBILE_PAGE_CHUNK;
        this.state.showVehicleDropdown = false;
    }
    onToggleStatusFilter(value) {
        const ids = this.state.filterStatuses;
        const idx = ids.indexOf(value);
        if (idx === -1) ids.push(value);
        else ids.splice(idx, 1);
        this.state.page = 1;
    }
    onTogglePriorityFilter(value) {
        const ids = this.state.filterPriorities;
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
            this.state.showPriorityDropdown = false;
        }
        if (!ev.target.closest(".sf-col-menu-wrap")) {
            this.state.showColumnsMenu = false;
        }
        if (!ev.target.closest(".sf-cal-wrap")) {
            this.state.openCalendarField = null;
        }
        if (!ev.target.closest(".sf-log-detail-more-wrap")) {
            this.state.showDetailMoreMenu = false;
        }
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

    /* prefix is "reportedDate" or "closeDate" — sets mf[prefix+"Preset"/"From"/"To"] */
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
            const start = new Date(today.getFullYear(), today.getMonth(), 1);
            mf[prefix + "From"] = toIso(start);
            mf[prefix + "To"] = toIso(today);
        } else if (preset === "Last Week") {
            const start = new Date(today);
            start.setDate(today.getDate() - 7);
            mf[prefix + "From"] = toIso(start);
            mf[prefix + "To"] = toIso(today);
        } else if (preset === "Last Month") {
            const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
            const end = new Date(today.getFullYear(), today.getMonth(), 0);
            mf[prefix + "From"] = toIso(start);
            mf[prefix + "To"] = toIso(end);
        } else if (preset === "Last 30 Days") {
            const start = new Date(today);
            start.setDate(today.getDate() - 30);
            mf[prefix + "From"] = toIso(start);
            mf[prefix + "To"] = toIso(today);
        } else if (preset === "Last 90 Days") {
            const start = new Date(today);
            start.setDate(today.getDate() - 90);
            mf[prefix + "From"] = toIso(start);
            mf[prefix + "To"] = toIso(today);
        } else if (preset === "This Year") {
            const start = new Date(today.getFullYear(), 0, 1);
            mf[prefix + "From"] = toIso(start);
            mf[prefix + "To"] = toIso(today);
        }
        this.state.page = 1;
    }

    /* Custom calendar dropdown reused for every "More Filters" date field —
       native <input type="date"> had a click-to-select reliability issue.
       fieldKey is the mf property being edited (e.g. "reportedDateFrom"). */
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
    onFilterCalendarNextMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.filterCalendarMonth;
        this.state.filterCalendarMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    onSelectFilterDate(fieldKey, iso, presetKey) {
        if (!iso) return;
        this.state.mf[fieldKey] = iso;
        if (presetKey) this.state.mf[presetKey] = "Custom";
        this.state.page = 1;
        this.state.openCalendarField = null;
    }

    onClearMoreFilterCategory() {
        const mf = this.state.mf;
        const cat = this.state.moreFilterCategory;
        if (cat === "Odometer") { mf.odometerOp = "gt"; mf.odometerValue = ""; mf.odometerValue2 = ""; }
        else if (cat === "Issue") { mf.issueOp = "is"; mf.issueValue = ""; }
        else if (cat === "Issue Description") { mf.descOp = "is"; mf.descValue = ""; }
        else if (cat === "Reported By") { mf.reportedByOp = "is"; mf.reportedByValue = ""; }
        else if (cat === "Reported Date") { mf.reportedDatePreset = "All Time"; mf.reportedDateFrom = ""; mf.reportedDateTo = ""; }
        else if (cat === "Close Date") { mf.closeDatePreset = "All Time"; mf.closeDateFrom = ""; mf.closeDateTo = ""; }
        else if (cat === "Time to close") { mf.timeToCloseOp = "gt"; mf.timeToCloseValue = ""; mf.timeToCloseValue2 = ""; }
        this.state.page = 1;
    }

    isMfCategoryActive(cat) {
        const mf = this.state.mf;
        if (cat === "Odometer") return mf.odometerValue !== "" || mf.odometerValue2 !== "";
        if (cat === "Issue") return mf.issueValue !== "";
        if (cat === "Issue Description") return mf.descValue !== "";
        if (cat === "Reported By") return mf.reportedByValue !== "";
        if (cat === "Reported Date") return !!(mf.reportedDateFrom || mf.reportedDateTo);
        if (cat === "Close Date") return !!(mf.closeDateFrom || mf.closeDateTo);
        if (cat === "Time to close") return mf.timeToCloseValue !== "" || mf.timeToCloseValue2 !== "";
        return false;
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
    get visibleColumnCount() { return 1 + this.visibleOrderedColumns.length; }

    rowCellValue(row, key) {
        switch (key) {
            case "issue": return row.name;
            case "priority": return this.priorityLabel(row.priority);
            case "reported_by": return row.reported_by_name;
            default: return "-";
        }
    }
    onHeaderClick(key) {
        if (key === "reported_date") this.onSort();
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

    /* FLIP animation: capture each row's position right before the reorder,
       then on the next frame invert to the old position and transition back
       to 0 so the other rows visibly slide into place instead of jumping. */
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

    /* ── Row selection / bulk delete ─────────────────────────────── */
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
    onOpenDeleteSelectedConfirm()  { this.state.showDeleteSelectedConfirm = true; }
    onCloseDeleteSelectedConfirm() { this.state.showDeleteSelectedConfirm = false; }
    async onConfirmDeleteSelected() {
        if (!this.state.selectedIds.length) { this.state.showDeleteSelectedConfirm = false; return; }
        await this.orm.unlink("simply.fleet.issue", this.state.selectedIds);
        this.state.selectedIds = [];
        this.state.showDeleteSelectedConfirm = false;
        await this._load();
    }

    /* A work order is per-vehicle — selected issues must all share one
       asset (enforced above); creation itself happens on the custom
       "Add Work Order" page (sf_work_order_form), pre-filled with the
       vehicle and linked issues. */
    onCloseMultiVehicleWarning() { this.state.showMultiVehicleWarning = false; }

    onCreateWorkOrder() {
        if (!this.state.selectedIds.length) return;
        const selected = this.state.entries.filter(r => this.state.selectedIds.includes(r.id));
        const vehicleIds = new Set(selected.map(r => r.vehicle_id_val));
        if (vehicleIds.size > 1) {
            this.state.showMultiVehicleWarning = true;
            return;
        }
        this.state.showCreateWorkOrderConfirm = true;
    }
    onCloseCreateWorkOrderConfirm() {
        this.state.showCreateWorkOrderConfirm = false;
        if (this.state.createWorkOrderFromDetail) {
            this.state.createWorkOrderFromDetail = false;
            this.state.selectedIds = [];
        }
    }

    async onConfirmCreateWorkOrder() {
        this.state.showCreateWorkOrderConfirm = false;
        this.state.createWorkOrderFromDetail = false;
        const selected = this.state.entries.filter(r => this.state.selectedIds.includes(r.id));
        if (!selected.length) return;

        const notes = selected.length === 1
            ? "Created for Issue " + selected[0].name
            : "Created for Issues " + selected.map(i => i.name).join(", ");

        this.state.selectedIds = [];
        await this.action.doAction({
            type: "ir.actions.client",
            tag: "sf_work_order_form",
            params: {
                vehicleId: selected[0].vehicle_id_val,
                issueIds: selected.map(i => i.id),
                notes,
            },
        });
    }

    /* ── Row detail panel ────────────────────────────────────────── */
    async onSelectRow(id) {
        if (this.state.detailSelectedId === id) {
            this.onCloseDetail();
            return;
        }
        this.state.detailSelectedId = id;
        const [rec] = await this.orm.read("simply.fleet.issue", [id], [
            "vehicle_id", "name", "description", "status", "priority", "reported_date", "reported_time",
            "reported_by_id", "odometer", "out_of_service",
        ]);
        const reportedByName = Array.isArray(rec.reported_by_id) ? rec.reported_by_id[1] : "-";
        this.state.detail = {
            id,
            vehicle_name: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[1] : "-",
            name: rec.name,
            description: rec.description,
            status: rec.status,
            priority: rec.priority,
            odometer: rec.odometer,
            out_of_service: rec.out_of_service,
            reported_at_display: this._formatDate(rec.reported_date) + (rec.reported_time ? ", " + this._formatTimeDisplay(rec.reported_time) : ""),
            reported_by_name: reportedByName,
            source_label: "Added via website by " + reportedByName,
        };
    }
    _formatTimeDisplay(t) {
        if (!t) return "";
        const [h, m] = t.split(":").map(x => parseInt(x));
        if (isNaN(h)) return t;
        const ampm = h >= 12 ? "PM" : "AM";
        const h12 = h % 12 === 0 ? 12 : h % 12;
        return `${h12}:${String(m || 0).padStart(2, "0")} ${ampm}`;
    }
    onCloseDetail() {
        this.state.detail = null;
        this.state.detailSelectedId = false;
    }
    onOpenDeleteConfirm() {
        if (!this.state.detail) return;
        this.state.showDeleteConfirm = true;
    }
    onToggleDetailMoreMenu() { this.state.showDetailMoreMenu = !this.state.showDetailMoreMenu; }
    onDetailCreateWorkOrder() {
        this.state.showDetailMoreMenu = false;
        const iss = this.state.detail;
        if (!iss) return;
        this.state.createWorkOrderFromDetail = true;
        this.state.selectedIds = [iss.id];
        this.state.showCreateWorkOrderConfirm = true;
    }
    async onDetailCloseWithService() {
        this.state.showDetailMoreMenu = false;
        const iss = this.state.detail;
        if (!iss) return;
        await this.onEditIssue(iss.id);
    }
    async onDetailCloseIssue() {
        this.state.showDetailMoreMenu = false;
        const iss = this.state.detail;
        if (!iss) return;
        await this.onEditIssue(iss.id);
    }
    onCloseDeleteConfirm() {
        this.state.showDeleteConfirm = false;
    }
    async onConfirmDeleteDetail() {
        if (!this.state.detail) return;
        await this.orm.unlink("simply.fleet.issue", [this.state.detail.id]);
        this.state.showDeleteConfirm = false;
        this.state.detail = null;
        this.state.detailSelectedId = false;
        await this._load();
    }

    /* ── CRUD ─────────────────────────────────────────────────── */
    async onAddIssue() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_issue_form", params: {} });
    }
    async onEditIssue(id) {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_issue_form", params: { resId: id } });
    }
}

registry.category("actions").add("sf_issue_shell", SfIssueShellView);
