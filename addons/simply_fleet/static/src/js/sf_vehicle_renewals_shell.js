/** @odoo-module **/

import { Component, useState, useRef, onMounted, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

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
    "Task", "Days Remaining", "Odo Remaining", "Last Expense Odo", "Last Expense Date", "Due Odo", "Due Date",
];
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

/* Content-only page for Reminders > Vehicle Renewals. Mirrors
   sf_maintenance_reminders_shell.js's list structure and status-bar logic
   exactly, but backed by simply.fleet.vehicle.renewal (task_id points to
   simply.fleet.expense.task instead of a service task) and labeled
   "Last Expense" instead of "Last Serviced". */
class SfVehicleRenewalsShellView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_vehicle_renewals_shell_root">

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Vehicle Renewals</span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-add-btn sf-desktop-only" t-on-click="onOpenAdd">Add Vehicle Renewal</button>
        </div>
    </div>

    <!-- ═══════════════ MOBILE FILTER BAR (All vehicles / All groups) ═══════════════ -->
    <div class="sf-mob-only sf-mr-mob-filterbar">
        <div class="sf-mr-mob-filterbar-icon">
            <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:20px;height:20px;"/>
        </div>
        <div class="sf-dd-wrap sf-mr-mob-filter-seg" t-on-click="onToggleVehicleDropdown">
            <span><t t-esc="selectedVehicleLabelMobile"/></span>
            <t t-if="state.filterVehicleId">
                <button type="button" class="sf-mr-mob-filter-clear" t-on-click.stop="() => this.onSelectVehicleFilter('')" aria-label="Clear vehicle filter">&#10005;</button>
            </t>
            <t t-else="">
                <svg t-att-class="state.showVehicleDropdown ? 'sf-mr-chevron-open' : ''" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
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
                        <div class="sf-dd-item" t-att-class="!state.filterVehicleId ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleFilter('')">All Vehicles</div>
                        <t t-foreach="filteredVehicles" t-as="v" t-key="v.id">
                            <div class="sf-dd-item sf-dd-veh-item" t-att-class="isSel(v.id, state.filterVehicleId) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleFilter(v.id)">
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
            <t t-if="state.filterGroupId">
                <button type="button" class="sf-mr-mob-filter-clear" t-on-click.stop="() => this.onSelectGroupFilter('')" aria-label="Clear group filter">&#10005;</button>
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
                        <div class="sf-dd-item" t-att-class="!state.filterGroupId ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectGroupFilter('')">All Groups</div>
                        <t t-foreach="filteredGroupOptions" t-as="g" t-key="g.id">
                            <div class="sf-dd-item" t-att-class="isSel(g.id, state.filterGroupId) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectGroupFilter(g.id)"><t t-esc="g.name"/></div>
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
        <input type="text" placeholder="Renewal name" t-att-value="state.keyword" t-on-input="onFilter"/>
        <label class="sf-mvc-search-label">Renewal name</label>
        <t t-if="state.keyword">
            <button type="button" class="sf-mr-mob-icon-btn" t-on-click="onClearKeyword" aria-label="Clear search">&#10005;</button>
        </t>
        <button type="button" t-att-class="state.sortDescending ? 'sf-mr-mob-icon-btn sf-mr-sort-desc' : 'sf-mr-mob-icon-btn'" t-on-click="onToggleSortOrder" aria-label="Sort">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="21" y1="6" x2="3" y2="6"></line><line x1="21" y1="10" x2="7" y2="10"></line><line x1="21" y1="14" x2="11" y2="14"></line></svg>
        </button>
        <div class="sf-dd-wrap sf-mr-mob-sortmenu-wrap">
            <button type="button" class="sf-mr-mob-icon-btn" t-on-click="onToggleSortMenu" aria-label="Sort options">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h18l-7 9v5l-4 2v-7z"/></svg>
            </button>
            <t t-if="state.showSortMenu">
                <div class="sf-mr-mob-sortmenu" t-on-click.stop="() => {}">
                    <div class="sf-mr-mob-sortmenu-item" t-att-class="state.sortField === 'name' ? 'sf-mr-mob-sortmenu-item-active' : ''" t-on-click="() => this.onSelectSortField('name')">Sort by Name</div>
                    <div class="sf-mr-mob-sortmenu-item" t-att-class="state.sortField === 'due' ? 'sf-mr-mob-sortmenu-item-active' : ''" t-on-click="() => this.onSelectSortField('due')">Sort by Due</div>
                </div>
            </t>
        </div>
    </div>

    <!-- ═══════════════ MOBILE RENEWAL CARD LIST ═══════════════ -->
    <div class="sf-mob-only sf-mr-mob-list">
        <t t-if="!state.loading and filtered.length === 0">
            <div class="sf-tpl-lib-empty">No Renewals Yet</div>
        </t>
        <t t-foreach="filtered" t-as="r" t-key="r.id">
            <div class="sf-mr-mob-row" t-att-class="r.is_overdue ? 'sf-mr-mob-row-overdue' : ''">
                <div class="sf-mr-mob-row-avatar">
                    <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:30px;height:30px;"/>
                </div>
                <div class="sf-mr-mob-row-main" t-on-click="(ev) => this.onEditFromKebab(r.id, ev)">
                    <div class="sf-mr-mob-plate"><t t-esc="r.vehicle_name"/></div>
                    <div class="sf-mr-mob-task"><t t-esc="r.task_name"/></div>
                    <div class="sf-mr-mob-line"><t t-esc="this.mobileLastRenewalLine(r)"/></div>
                    <div class="sf-mr-mob-due-line"><t t-esc="this.mobileDueLine(r)"/></div>
                    <div class="sf-mr-mob-row-underline"></div>
                </div>
                <button type="button" class="sf-mr-mob-kebab-btn" t-on-click.stop="(ev) => this.onToggleKebab(r.id, ev)">&#8942;</button>
            </div>
        </t>
    </div>

    <button type="button" class="sf-mobile-fab sf-mob-only" t-on-click="onOpenAdd" aria-label="Add Vehicle Renewal">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        Add
    </button>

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
                <button type="button" class="sf-fselect sf-dd-toggle" t-att-class="state.filterGroupId ? 'sf-dd-toggle-filled' : ''" t-on-click="onToggleGroupDropdown">
                    <span><t t-esc="selectedGroupLabel"/></span>
                </button>
                <t t-if="state.filterGroupId">
                    <button type="button" class="sf-dd-toggle-clear" t-on-click.stop="() => this.onSelectGroupFilter('')" aria-label="Clear group filter">&#10005;</button>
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
                            <div class="sf-dd-item" t-att-class="!state.filterGroupId ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectGroupFilter('')">All Groups</div>
                            <t t-foreach="filteredGroupOptions" t-as="g" t-key="g.id">
                                <div class="sf-dd-item" t-att-class="isSel(g.id, state.filterGroupId) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectGroupFilter(g.id)"><t t-esc="g.name"/></div>
                            </t>
                            <t t-if="filteredGroupOptions.length === 0">
                                <div class="sf-dd-empty">No matches</div>
                            </t>
                        </div>
                    </div>
                </t>
            </div>
            <div class="sf-dd-wrap">
                <button type="button" class="sf-fselect sf-dd-toggle" t-att-class="state.filterVehicleId ? 'sf-dd-toggle-filled' : ''" t-on-click="onToggleVehicleDropdown">
                    <span><t t-esc="selectedVehicleLabel"/></span>
                </button>
                <t t-if="state.filterVehicleId">
                    <button type="button" class="sf-dd-toggle-clear" t-on-click.stop="() => this.onSelectVehicleFilter('')" aria-label="Clear vehicle filter">&#10005;</button>
                </t>
                <t t-if="state.showVehicleDropdown">
                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                        <div class="sf-dd-search">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                            <input type="text" t-att-value="state.vehicleSearchText" t-on-input="onVehicleSearchInput" placeholder="Search" autofocus="autofocus"/>
                            <t t-if="state.vehicleSearchText">
                                <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearVehicleSearch" aria-label="Clear search">&#10005;</button>
                            </t>
                        </div>
                        <div class="sf-dd-list">
                            <div class="sf-dd-item" t-att-class="!state.filterVehicleId ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleFilter('')">All Assets</div>
                            <t t-foreach="filteredVehicles" t-as="v" t-key="v.id">
                                <div class="sf-dd-item sf-dd-veh-item" t-att-class="isSel(v.id, state.filterVehicleId) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleFilter(v.id)">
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
                        <col style="width:150px"/>
                        <col style="width:150px"/>
                        <col style="width:170px"/>
                        <col style="width:100px"/>
                        <col style="width:110px"/>
                        <col/>
                        <col style="width:50px"/>
                    </colgroup>
                    <thead>
                        <tr class="sf-col-row">
                            <th class="sf-th-chk"><input type="checkbox" t-ref="selectAllChk" t-att-checked="isAllPagedSelected" t-on-change="onToggleSelectAll"/></th>
                            <th class="sf-th-veh">Vehicle</th>
                            <th class="sf-th-task">Task</th>
                            <th class="sf-th-station">Status</th>
                            <th class="sf-th-cost">Due On Odo</th>
                            <th class="sf-th-date">Due On Date</th>
                            <th class="sf-th-station sf-th-lastserv">Last Expense</th>
                            <th class="sf-th-chk"></th>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="paged.length === 0">
                            <tr>
                                <td colspan="8">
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
                                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                                        </span>
                                        <t t-esc="r.vehicle_name"/>
                                    </div>
                                </td>
                                <td class="sf-td-task"><t t-esc="r.task_name"/></td>
                                <td class="sf-td-station">
                                    <div class="sf-mr-status">
                                        <div class="sf-mr-bar-track">
                                            <div t-att-class="'sf-mr-bar-fill ' + (r.is_overdue ? 'sf-mr-bar-overdue' : 'sf-mr-bar-ok')" t-attf-style="width: {{r.progress_percent}}%"></div>
                                        </div>
                                        <span t-att-class="r.is_overdue ? 'sf-mr-overdue-text' : 'sf-mr-ok-text'"><t t-esc="r.status_label"/></span>
                                    </div>
                                </td>
                                <td class="sf-td-cost"><t t-esc="r.due_odometer_display"/></td>
                                <td class="sf-td-date"><t t-esc="r.due_date_display"/></td>
                                <td class="sf-td-station sf-td-lastserv">
                                    <div class="sf-mr-lastserv-odo"><t t-esc="r.last_expense_odo_display"/></div>
                                    <t t-if="r.last_expense_date_display">
                                        <div class="sf-mr-lastserv-date"><t t-esc="r.last_expense_date_display"/></div>
                                    </t>
                                </td>
                                <td class="sf-td-chk">
                                    <button class="sf-morebtn" t-on-click.stop="(ev) => this.onToggleKebab(r.id, ev)">&#8942;</button>
                                </td>
                            </tr>
                        </t>
                    </tbody>
                </table>
            </div>

            <t t-if="state.kebabOpenId">
                <div class="sf-task-kebab-menu sf-desktop-only" t-att-style="'top:' + state.kebabPos.top + 'px; left:' + state.kebabPos.left + 'px;'" t-on-click.stop="() => {}">
                    <div class="sf-task-kebab-item" t-on-click="() => this.onCreateExpenseFromKebab(state.kebabOpenId)">Create Expense</div>
                    <div class="sf-task-kebab-item" t-on-click="(ev) => this.onEditFromKebab(state.kebabOpenId, ev)">Edit</div>
                    <div class="sf-task-kebab-item sf-task-kebab-item-danger" t-on-click="() => this.onOpenDeleteConfirm(state.kebabOpenId)">Delete</div>
                </div>
                <div class="sf-task-kebab-menu sf-mob-only" t-att-style="'top:' + state.kebabPos.top + 'px; left:' + state.kebabPos.left + 'px;'" t-on-click.stop="() => {}">
                    <div class="sf-task-kebab-item" t-on-click="() => this.onCreateExpenseFromKebab(state.kebabOpenId)">Create Expense</div>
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
                    Are you sure you want to delete this vehicle renewal?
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
                    Are you sure you want to delete the selected vehicle renewals?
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

                        <t t-if="state.moreFilterCategory === 'Task'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-task" t-att-checked="state.mfDraft.taskOp === op.value" t-on-change="() => this.onMfField('taskOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mfDraft.taskOp)" t-att-value="state.mfDraft.taskValue" t-on-input="(ev) => this.onMfField('taskValue', ev.target.value)"/>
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

                        <t t-if="state.moreFilterCategory === 'Odo Remaining'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-odorem" t-att-checked="state.mfDraft.odoRemainingOp === op.value" t-on-change="() => this.onMfField('odoRemainingOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mfDraft.odoRemainingOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mfDraft.odoRemainingValue" t-on-input="(ev) => this.onMfField('odoRemainingValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mfDraft.odoRemainingValue2" t-on-input="(ev) => this.onMfField('odoRemainingValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(numericOps, state.mfDraft.odoRemainingOp)" t-att-value="state.mfDraft.odoRemainingValue" t-on-input="(ev) => this.onMfField('odoRemainingValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Last Expense Odo'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-lastodo" t-att-checked="state.mfDraft.lastOdoOp === op.value" t-on-change="() => this.onMfField('lastOdoOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mfDraft.lastOdoOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mfDraft.lastOdoValue" t-on-input="(ev) => this.onMfField('lastOdoValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mfDraft.lastOdoValue2" t-on-input="(ev) => this.onMfField('lastOdoValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(numericOps, state.mfDraft.lastOdoOp)" t-att-value="state.mfDraft.lastOdoValue" t-on-input="(ev) => this.onMfField('lastOdoValue', ev.target.value)"/>
                            </t>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Last Expense Date'">
                            <select class="sf-mf-select" t-on-change="(ev) => this.onMfDatePreset(ev, 'lastExpense')">
                                <t t-foreach="dateBucketPresets" t-as="p" t-key="p">
                                    <option t-att-value="p" t-att-selected="p === state.mfDraft.lastExpenseAllTime"><t t-esc="p"/></option>
                                </t>
                            </select>
                            <div class="sf-mf-cal-row">
                                <div class="sf-cal-wrap">
                                    <button type="button" class="sf-mf-input sf-cal-toggle" t-on-click="(ev) => this.onToggleFilterCalendar('lastExpenseFrom', ev)">
                                        <span t-att-class="state.mfDraft.lastExpenseFrom ? '' : 'sf-cal-placeholder'"><t t-esc="filterDateDisplay('lastExpenseFrom') || 'dd-mm-yyyy'"/></span>
                                        <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                    </button>
                                    <t t-if="state.openCalendarField === 'lastExpenseFrom'">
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
                                                            t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.mfDraft.lastExpenseFrom ? ' sf-cal-day-selected' : '')"
                                                            t-att-disabled="c.muted"
                                                            t-on-click="() => this.onSelectFilterDate('lastExpenseFrom', c.iso)">
                                                        <t t-esc="c.day"/>
                                                    </button>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                                <div class="sf-cal-wrap">
                                    <button type="button" class="sf-mf-input sf-cal-toggle" t-on-click="(ev) => this.onToggleFilterCalendar('lastExpenseTo', ev)">
                                        <span t-att-class="state.mfDraft.lastExpenseTo ? '' : 'sf-cal-placeholder'"><t t-esc="filterDateDisplay('lastExpenseTo') || 'dd-mm-yyyy'"/></span>
                                        <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                    </button>
                                    <t t-if="state.openCalendarField === 'lastExpenseTo'">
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
                                                            t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.mfDraft.lastExpenseTo ? ' sf-cal-day-selected' : '')"
                                                            t-att-disabled="c.muted"
                                                            t-on-click="() => this.onSelectFilterDate('lastExpenseTo', c.iso)">
                                                        <t t-esc="c.day"/>
                                                    </button>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                            </div>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Due Odo'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-dueodo" t-att-checked="state.mfDraft.dueOdoOp === op.value" t-on-change="() => this.onMfField('dueOdoOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <t t-if="state.mfDraft.dueOdoOp === 'between'">
                                <div class="sf-mf-range-row">
                                    <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mfDraft.dueOdoValue" t-on-input="(ev) => this.onMfField('dueOdoValue', ev.target.value)"/>
                                    <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mfDraft.dueOdoValue2" t-on-input="(ev) => this.onMfField('dueOdoValue2', ev.target.value)"/>
                                </div>
                            </t>
                            <t t-else="">
                                <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(numericOps, state.mfDraft.dueOdoOp)" t-att-value="state.mfDraft.dueOdoValue" t-on-input="(ev) => this.onMfField('dueOdoValue', ev.target.value)"/>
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

</div>`;

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.selectAllRef = useRef("selectAllChk");
        useExternalListener(window, "click", (ev) => {
            this.state.kebabOpenId = false;
            if (!ev.target.closest(".sf-dd-wrap")) {
                this.state.showVehicleDropdown = false;
                this.state.showGroupDropdown = false;
                this.state.showStatusDropdown = false;
                this.state.showSortMenu = false;
            }
            if (!ev.target.closest(".sf-cal-wrap")) {
                this.state.openCalendarField = null;
            }
        });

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
            dropdownExpanded: false,
            openCalendarField: null,
            filterCalendarMonth: new Date(),
            renewals: [],
            vehicles: [],
            groups: [],
            keyword: "",
            sortDescending: false,
            sortField: "due",
            showSortMenu: false,
            filterVehicleId: "",
            filterGroupId: "",
            filterStatuses: [],
            showVehicleDropdown: false,
            vehicleSearchText: "",
            showGroupDropdown: false,
            groupSearchText: "",
            showStatusDropdown: false,
            showMoreFilters: false,
            moreFilterCategory: "Task",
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
        });

        onMounted(async () => { await this._load(); });
    }

    async _load() {
        this.state.loading = true;
        try {
            const [renewals, vehicles, groups] = await Promise.all([
                /* Reminders of inactive vehicles are not shown. */
                this.orm.searchRead(
                    "simply.fleet.vehicle.renewal", [["vehicle_id.active", "=", true]],
                    ["id", "vehicle_id", "task_id", "due_date", "due_odometer", "last_expense_date", "last_expense_odometer",
                     "recurring_interval_days", "recurring_interval_odometer", "is_overdue", "status_days"],
                    { order: "due_date", limit: 0 }
                ),
                this.orm.searchRead(
                    "simply.fleet.vehicle", [], ["id", "name", "vehicle_type_id", "state", "group_id", "initial_odometer"],
                    { order: "name", limit: 0 }
                ),
                this.orm.searchRead("simply.fleet.vehicle.group", [], ["id", "name"], { limit: 0 }),
            ]);
            this.state.vehicles = vehicles.map(v => ({
                ...v,
                type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
                group_id_val: Array.isArray(v.group_id) ? v.group_id[0] : v.group_id,
            }));
            this.state.groups = groups;
            const vehicleById = {};
            this.state.vehicles.forEach(v => { vehicleById[v.id] = v; });

            const vehicleIds = this.state.vehicles.map(v => v.id);
            const currentOdoByVehicle = {};
            if (vehicleIds.length) {
                const fuelLogs = await this.orm.searchRead(
                    "simply.fleet.fuel.log", [["vehicle_id", "in", vehicleIds], ["odometer", ">", 0]],
                    ["vehicle_id", "odometer"], { order: "datetime desc, id desc", limit: 0 }
                );
                for (const log of fuelLogs) {
                    const vid = Array.isArray(log.vehicle_id) ? log.vehicle_id[0] : log.vehicle_id;
                    if (!(vid in currentOdoByVehicle)) currentOdoByVehicle[vid] = log.odometer;
                }
            }
            const currentOdoFor = (vehicleId) => {
                if (vehicleId in currentOdoByVehicle) return currentOdoByVehicle[vehicleId];
                const v = vehicleById[vehicleId];
                return v ? (v.initial_odometer || 0) : 0;
            };

            // "Last Expense" on a renewal only gets written to the record when
            // its Add/Edit form is opened and saved — it's stale otherwise. Look
            // it up live here instead, matching by vehicle + the expense log
            // line's free-text task_name against this renewal's Expense Task
            // name (there's no real FK between them yet).
            const lastExpenseByKey = {};
            if (vehicleIds.length) {
                const logLines = await this.orm.searchRead(
                    "simply.fleet.expense.log.line", [],
                    ["task_name", "expense_id"], { limit: 0 }
                );
                const expenseIds = [...new Set(logLines.map(l => Array.isArray(l.expense_id) ? l.expense_id[0] : l.expense_id))];
                const expenseById = {};
                if (expenseIds.length) {
                    const expenses = await this.orm.searchRead(
                        "simply.fleet.expense.log", [["id", "in", expenseIds]],
                        ["vehicle_id", "odometer", "datetime"], { order: "datetime desc, id desc", limit: 0 }
                    );
                    expenses.forEach(e => { expenseById[e.id] = e; });
                }
                for (const line of logLines) {
                    const expenseId = Array.isArray(line.expense_id) ? line.expense_id[0] : line.expense_id;
                    const expense = expenseById[expenseId];
                    if (!expense || !expense.vehicle_id || !line.task_name) continue;
                    const vid = Array.isArray(expense.vehicle_id) ? expense.vehicle_id[0] : expense.vehicle_id;
                    const key = vid + "|" + line.task_name.trim().toLowerCase();
                    if (!(key in lastExpenseByKey)) {
                        lastExpenseByKey[key] = { odometer: expense.odometer, date: expense.datetime ? expense.datetime.slice(0, 10) : "" };
                    }
                }
            }

            const todayMs = new Date().setHours(0, 0, 0, 0);
            this.state.renewals = renewals.map(r => {
                const vehicleId = Array.isArray(r.vehicle_id) ? r.vehicle_id[0] : r.vehicle_id;
                const currentOdo = currentOdoFor(vehicleId);
                const taskName = Array.isArray(r.task_id) ? (r.task_id[1] || "") : "";
                const liveLastExpense = lastExpenseByKey[vehicleId + "|" + taskName.trim().toLowerCase()];
                const lastExpenseOdometer = liveLastExpense ? liveLastExpense.odometer : (r.last_expense_odometer || 0);
                const lastExpenseDate = liveLastExpense ? liveLastExpense.date : (r.last_expense_date || "");

                const odoOverdueAmount = (r.due_odometer && currentOdo > r.due_odometer) ? (currentOdo - r.due_odometer) : 0;
                const isOverdue = r.is_overdue || odoOverdueAmount > 0;
                const odoRemaining = (r.due_odometer && currentOdo < r.due_odometer) ? (r.due_odometer - currentOdo) : 0;

                let statusLabel = "-";
                if (isOverdue) {
                    const parts = [];
                    if (odoOverdueAmount > 0) parts.push(odoOverdueAmount.toFixed(2) + " Km");
                    if (r.is_overdue) parts.push(r.status_days + " days");
                    if (parts.length) statusLabel = "Overdue by " + parts.join(" or ");
                } else {
                    const parts = [];
                    if (odoRemaining > 0) parts.push(odoRemaining.toFixed(2) + " Km");
                    if (r.due_date) parts.push(r.status_days + " days");
                    if (parts.length) statusLabel = "Due in " + parts.join(" or ");
                }

                let odoPercent = null;
                if (r.due_odometer) {
                    const odoTotal = lastExpenseOdometer
                        ? (r.due_odometer - lastExpenseOdometer)
                        : (r.recurring_interval_odometer || 0);
                    if (odoTotal > 0) {
                        const odoStart = r.due_odometer - odoTotal;
                        odoPercent = ((currentOdo - odoStart) / odoTotal) * 100;
                    }
                }
                let datePercent = null;
                if (r.due_date) {
                    const dueMs = new Date(r.due_date + "T00:00:00").getTime();
                    const dateTotalMs = lastExpenseDate
                        ? (dueMs - new Date(lastExpenseDate + "T00:00:00").getTime())
                        : (r.recurring_interval_days || 0) * 86400000;
                    if (dateTotalMs > 0) {
                        const startMs = dueMs - dateTotalMs;
                        datePercent = ((todayMs - startMs) / dateTotalMs) * 100;
                    }
                }
                let progressPercent = 5;
                const candidates = [odoPercent, datePercent].filter(p => p !== null);
                if (candidates.length) progressPercent = Math.max(...candidates);
                progressPercent = Math.min(100, Math.max(0, progressPercent));
                if (isOverdue) progressPercent = 100;

                return {
                    id: r.id,
                    vehicle_id_val: vehicleId,
                    vehicle_name: Array.isArray(r.vehicle_id) ? r.vehicle_id[1] : "-",
                    group_id_val: vehicleById[vehicleId] ? vehicleById[vehicleId].group_id_val : false,
                    task_name: Array.isArray(r.task_id) ? r.task_id[1] : "-",
                    due_date: r.due_date || "",
                    due_odometer: r.due_odometer || "",
                    due_odometer_display: r.due_odometer ? Math.round(r.due_odometer).toLocaleString("en-IN") + " Km" : "-",
                    due_date_display: r.due_date ? this._formatDate(r.due_date) : "-",
                    last_expense_odometer: lastExpenseOdometer,
                    last_expense_date: lastExpenseDate,
                    last_expense_odo_display: lastExpenseOdometer ? Math.round(lastExpenseOdometer).toLocaleString("en-IN") + " Km" : "-",
                    last_expense_date_display: lastExpenseDate ? this._formatDate(lastExpenseDate) : "",
                    is_overdue: isOverdue,
                    status_days: r.status_days,
                    status_label: statusLabel,
                    status_bucket: !r.due_date ? "scheduled" : (isOverdue ? "overdue" : (r.status_days <= 30 ? "due_soon" : "scheduled")),
                    days_remaining: r.due_date ? (r.is_overdue ? -r.status_days : r.status_days) : 0,
                    odo_remaining: odoRemaining,
                    progress_percent: progressPercent,
                };
            });
        } catch (e) { console.error("[SF Vehicle Renewals]", e); }
        this.state.loading = false;
    }

    _formatDate(dateStr) {
        const d = new Date(dateStr + "T00:00:00");
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }
    _formatDateMobile(dateStr) {
        const d = new Date(dateStr + "T00:00:00");
        const day = d.getDate();
        const month = SF_CAL_MONTH_NAMES[d.getMonth()].slice(0, 3);
        return `${day} ${month} ${d.getFullYear()}`;
    }

    mobileLastRenewalLine(r) {
        if (!r.last_expense_date && !r.last_expense_odometer) return "Last Renewal: -";
        const parts = [];
        if (r.last_expense_date) parts.push(this._formatDateMobile(r.last_expense_date));
        parts.push("(" + Number(r.last_expense_odometer || 0).toFixed(2) + " km)");
        return "Last Renewal: " + parts.join(" ");
    }
    mobileDueLine(r) {
        if (!r.due_date && !r.due_odometer) return "Due: -";
        const parts = [];
        if (r.due_odometer) parts.push(Number(r.due_odometer).toFixed(2) + " km");
        if (r.due_date) parts.push(this._formatDateMobile(r.due_date));
        return "Due: " + parts.join("/");
    }
    onCloseAllMobileDropdowns() {
        this.state.showVehicleDropdown = false;
        this.state.showGroupDropdown = false;
        this.state.showStatusDropdown = false;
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

    isSel(a, b) { return String(a) === String(b); }
    vehicleStatusMeta(v) { return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active; }

    get filteredVehicles() {
        const kw = (this.state.vehicleSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.vehicles;
        return this.state.vehicles.filter(v => (v.name || "").toLowerCase().includes(kw));
    }
    get selectedVehicleLabel() {
        if (!this.state.filterVehicleId) return "Search vehicles";
        const v = this.state.vehicles.find(v => this.isSel(v.id, this.state.filterVehicleId));
        return v ? v.name : "Search vehicles";
    }
    get selectedVehicleLabelMobile() {
        if (!this.state.filterVehicleId) return "All vehicles";
        const v = this.state.vehicles.find(v => this.isSel(v.id, this.state.filterVehicleId));
        return v ? v.name : "All vehicles";
    }
    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showGroupDropdown = false;
        this.state.showStatusDropdown = false;
        this.state.showVehicleDropdown = !this.state.showVehicleDropdown;
        this.state.vehicleSearchText = "";
    }
    onVehicleSearchInput(ev) { this.state.vehicleSearchText = ev.target.value; }
    onClearVehicleSearch() { this.state.vehicleSearchText = ""; }
    onSelectVehicleFilter(id) {
        this.state.filterVehicleId = id;
        this.state.page = 1;
        this.state.showVehicleDropdown = false;
    }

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
        this.state.showGroupDropdown = false;
        this.state.showVehicleDropdown = false;
        this.state.showStatusDropdown = !this.state.showStatusDropdown;
    }
    onToggleStatusOption(value) {
        const idx = this.state.filterStatuses.indexOf(value);
        if (idx === -1) this.state.filterStatuses.push(value);
        else this.state.filterStatuses.splice(idx, 1);
        this.state.page = 1;
    }

    get filteredGroupOptions() {
        const kw = (this.state.groupSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.groups;
        return this.state.groups.filter(g => (g.name || "").toLowerCase().includes(kw));
    }
    get selectedGroupLabel() {
        if (!this.state.filterGroupId) return "All Groups";
        const g = this.state.groups.find(g => this.isSel(g.id, this.state.filterGroupId));
        return g ? g.name : "All Groups";
    }
    onToggleGroupDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleDropdown = false;
        this.state.showStatusDropdown = false;
        this.state.showGroupDropdown = !this.state.showGroupDropdown;
        this.state.groupSearchText = "";
    }
    onGroupSearchInput(ev) { this.state.groupSearchText = ev.target.value; }
    onClearGroupSearch() { this.state.groupSearchText = ""; }
    onSelectGroupFilter(id) {
        this.state.filterGroupId = id;
        this.state.page = 1;
        this.state.showGroupDropdown = false;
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
            taskOp: "is", taskValue: "",
            daysOp: "gt", daysValue: "", daysValue2: "",
            odoRemainingOp: "gt", odoRemainingValue: "", odoRemainingValue2: "",
            lastOdoOp: "gt", lastOdoValue: "", lastOdoValue2: "",
            lastExpenseAllTime: "", lastExpenseFrom: "", lastExpenseTo: "",
            dueOdoOp: "gt", dueOdoValue: "", dueOdoValue2: "",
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
        if (cat === "Task") { mf.taskOp = "is"; mf.taskValue = ""; }
        else if (cat === "Days Remaining") { mf.daysOp = "gt"; mf.daysValue = ""; mf.daysValue2 = ""; }
        else if (cat === "Odo Remaining") { mf.odoRemainingOp = "gt"; mf.odoRemainingValue = ""; mf.odoRemainingValue2 = ""; }
        else if (cat === "Last Expense Odo") { mf.lastOdoOp = "gt"; mf.lastOdoValue = ""; mf.lastOdoValue2 = ""; }
        else if (cat === "Last Expense Date") { mf.lastExpenseAllTime = ""; mf.lastExpenseFrom = ""; mf.lastExpenseTo = ""; }
        else if (cat === "Due Odo") { mf.dueOdoOp = "gt"; mf.dueOdoValue = ""; mf.dueOdoValue2 = ""; }
        else if (cat === "Due Date") { mf.dueAllTime = ""; mf.dueFrom = ""; mf.dueTo = ""; }
    }
    isMfCategoryActive(cat) {
        const mf = this.state.mfDraft;
        if (cat === "Task") return mf.taskValue !== "";
        if (cat === "Days Remaining") return mf.daysValue !== "" || mf.daysValue2 !== "";
        if (cat === "Odo Remaining") return mf.odoRemainingValue !== "" || mf.odoRemainingValue2 !== "";
        if (cat === "Last Expense Odo") return mf.lastOdoValue !== "" || mf.lastOdoValue2 !== "";
        if (cat === "Last Expense Date") return !!(mf.lastExpenseFrom || mf.lastExpenseTo);
        if (cat === "Due Odo") return mf.dueOdoValue !== "" || mf.dueOdoValue2 !== "";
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
       native <input type="date"> had a click-to-select reliability issue.
       fieldKey is the mfDraft property being edited (e.g. "dueFrom"). */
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
        if (this.state.filterVehicleId) list = list.filter(r => this.isSel(r.vehicle_id_val, this.state.filterVehicleId));
        if (this.state.filterGroupId) list = list.filter(r => this.isSel(r.group_id_val, this.state.filterGroupId));
        if (this.state.filterStatuses.length) list = list.filter(r => this.state.filterStatuses.includes(r.status_bucket));
        if (mf.taskValue) list = list.filter(r => this._matchText(r.task_name, mf.taskOp, mf.taskValue));
        if (mf.daysValue !== "" || mf.daysValue2 !== "") list = list.filter(r => this._matchNumeric(r.days_remaining, mf.daysOp, mf.daysValue, mf.daysValue2));
        if (mf.odoRemainingValue !== "" || mf.odoRemainingValue2 !== "") list = list.filter(r => this._matchNumeric(r.odo_remaining, mf.odoRemainingOp, mf.odoRemainingValue, mf.odoRemainingValue2));
        if (mf.lastOdoValue !== "" || mf.lastOdoValue2 !== "") list = list.filter(r => this._matchNumeric(r.last_expense_odometer, mf.lastOdoOp, mf.lastOdoValue, mf.lastOdoValue2));
        if (mf.lastExpenseFrom) list = list.filter(r => r.last_expense_date && r.last_expense_date >= mf.lastExpenseFrom);
        if (mf.lastExpenseTo) list = list.filter(r => r.last_expense_date && r.last_expense_date <= mf.lastExpenseTo);
        if (mf.dueOdoValue !== "" || mf.dueOdoValue2 !== "") list = list.filter(r => this._matchNumeric(r.due_odometer, mf.dueOdoOp, mf.dueOdoValue, mf.dueOdoValue2));
        if (mf.dueFrom) list = list.filter(r => r.due_date && r.due_date >= mf.dueFrom);
        if (mf.dueTo) list = list.filter(r => r.due_date && r.due_date <= mf.dueTo);
        if (kw) list = list.filter(r =>
            (r.vehicle_name || "").toLowerCase().includes(kw) ||
            (r.task_name || "").toLowerCase().includes(kw)
        );
        const dir = this.state.sortDescending ? -1 : 1;
        if (this.state.sortField === "name") {
            list = [...list].sort((a, b) => dir * (a.vehicle_name || "").localeCompare(b.vehicle_name || ""));
        } else {
            // Sentinel treats "no due date" as the latest possible date, so it
            // naturally sorts last ascending and first once dir flips it.
            list = [...list].sort((a, b) => {
                const ak = a.due_date || "9999-12-31";
                const bk = b.due_date || "9999-12-31";
                return dir * ak.localeCompare(bk);
            });
        }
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
    onClearKeyword() { this.state.keyword = ""; this.state.page = 1; }
    onToggleSortOrder() { this.state.sortDescending = !this.state.sortDescending; this.state.page = 1; }
    onToggleSortMenu(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleDropdown = false;
        this.state.showGroupDropdown = false;
        this.state.showSortMenu = !this.state.showSortMenu;
    }
    onSelectSortField(field) {
        this.state.sortField = field;
        this.state.showSortMenu = false;
        this.state.page = 1;
    }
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
        await this.orm.unlink("simply.fleet.vehicle.renewal", this.state.selectedIds);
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
    async onEditFromKebab(id, ev) {
        if (ev) ev.stopPropagation();
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_vehicle_renewal_form", params: { resId: id } });
    }
    async onCreateExpenseFromKebab(id) {
        this.state.kebabOpenId = false;
        const r = this.state.renewals.find(x => x.id === id);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_expense_form", params: { vehicleId: r ? r.vehicle_id_val : false } });
    }

    async onOpenAdd() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_vehicle_renewal_form" });
    }

    onOpenDeleteConfirm(id) {
        this.state.deleteId = id;
        this.state.showDeleteConfirm = true;
    }
    onCloseDeleteConfirm() { this.state.showDeleteConfirm = false; }
    async onConfirmDelete() {
        if (!this.state.deleteId) return;
        await this.orm.unlink("simply.fleet.vehicle.renewal", [this.state.deleteId]);
        this.state.showDeleteConfirm = false;
        this.state.deleteId = false;
        await this._load();
    }
}

registry.category("actions").add("sf_vehicle_renewals_shell", SfVehicleRenewalsShellView);
