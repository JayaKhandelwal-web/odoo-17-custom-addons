/** @odoo-module **/

import { Component, useState, useRef, onMounted, onPatched, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { SfImportWizard } from "./sf_import_wizard";

/* Content-only page for Service Log / Service Tasks.
   The persistent sidebar + top bar are injected once, globally, by
   inspection_ui.js (buildSFSidebar/ensureSFSidebar) — this component must
   NOT render its own copy or the two collide. Only the box below the
   Odoo navbar changes when switching between these two pages. */
const SF_CAL_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function sfCalYearOptions(centerYear) {
    const years = [];
    for (let y = centerYear - 5; y <= centerYear + 10; y++) years.push(y);
    return years;
}

const MOBILE_PAGE_CHUNK = 20;

const MORE_FILTER_CATEGORIES = [
    "Date", "Odo", "Service Station", "Service Task", "Parts Consumed",
    "Total Cost", "Labor Cost", "Parts Cost", "Transaction Type",
    "Card Number", "Serviced By", "Comments",
];

const TRANSACTION_TYPES = [
    { value: "cash", label: "Cash" },
    { value: "debit_card", label: "Debit Card" },
    { value: "credit_card", label: "Credit Card" },
    { value: "check", label: "Check" },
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

const TEXT_OPS_IS_ONLY = [
    { value: "is", label: "Is" },
    { value: "isnot", label: "Is Not" },
];

const NUMERIC_OPS = [
    { value: "gt", label: "Greater Than" },
    { value: "lt", label: "Less Than" },
    { value: "eq", label: "Equal To" },
    { value: "between", label: "Between" },
];

const LOG_COLUMN_DEFS = [
    { key: "date", label: "Date" },
    { key: "odo", label: "Odo" },
    { key: "station", label: "Service Station" },
    { key: "task", label: "Service Task" },
    { key: "cost", label: "Total Cost" },
    { key: "labor", label: "Labor Cost" },
    { key: "partsCost", label: "Parts Cost" },
    { key: "transactionType", label: "Transaction Type" },
    { key: "cardNumber", label: "Card Number" },
    { key: "servicedBy", label: "Serviced By" },
    { key: "comments", label: "Comments" },
    { key: "duration", label: "Total Duration" },
    { key: "partsConsumed", label: "Parts Consumed" },
];

class SfServiceShellView extends Component {
    static components = { SfImportWizard };

    static template = xml`
<div class="sf-inspection-page" id="sf_service_shell_root">

    <!-- ═══════════════════ SERVICE LOG ═══════════════════ -->
    <t t-if="state.page === 'log'">
        <div class="sf-hdr">
            <div class="sf-title-wrap">
                <span class="sf-title">Services</span>
                <a class="sf-explore-link">Explore</a>
            </div>
            <div class="sf-hdr-right">
                <button class="sf-add-btn" t-on-click="onAddService">Add Service</button>
            </div>
        </div>

        <div class="sf-card sf-log-list-panel">
            <div class="sf-fbar">
                <t t-if="hasLogSelection">
                    <button class="sf-morefilter-btn" t-on-click="onOpenDeleteSelectedLogConfirm">Delete Selected</button>
                </t>
                <t t-else="">
                <span class="sf-fbar-mobile-icon sf-mob-only">
                    <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:22px;height:22px;"/>
                </span>
                <input class="sf-finput" type="text"
                       placeholder="Filter By Keyword"
                       t-att-value="state.logKeyword"
                       t-on-input="onLogFilter"/>
                <div class="sf-dd-wrap">
                    <button type="button" class="sf-fselect sf-dd-toggle" t-att-class="state.logFilterGroup ? 'sf-dd-toggle-filled' : ''" t-on-click="onToggleLogGroupDropdown">
                        <span><t t-esc="selectedLogGroupLabel"/></span>
                    </button>
                    <t t-if="state.logFilterGroup">
                        <button type="button" class="sf-dd-toggle-clear" t-on-click.stop="() => this.onSelectLogGroup('')" aria-label="Clear group filter">&#10005;</button>
                    </t>
                    <t t-if="state.showLogGroupDropdown">
                        <div class="sf-dd-panel" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                            <div class="sf-dd-handle-wrap sf-mob-only" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                            <div class="sf-dd-title sf-mob-only">All groups</div>
                            <div class="sf-dd-search">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                <input type="text" t-att-value="state.logGroupSearchText" t-on-input="onLogGroupSearchInput" placeholder="Search group" autofocus="autofocus"/>
                                <label class="sf-dd-search-label sf-mob-only">Search group</label>
                                <t t-if="state.logGroupSearchText">
                                    <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearLogGroupSearch" aria-label="Clear search">&#10005;</button>
                                </t>
                            </div>
                            <div class="sf-dd-list">
                                <div class="sf-dd-item" t-att-class="!state.logFilterGroup ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectLogGroup('')">All Groups</div>
                                <t t-foreach="filteredLogGroupOptions" t-as="g" t-key="g.id">
                                    <div class="sf-dd-item" t-att-class="this.isLogGroupSelected(g.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectLogGroup(g.id)"><t t-esc="g.name"/></div>
                                </t>
                                <t t-if="filteredLogGroupOptions.length === 0">
                                    <div class="sf-dd-empty">No matches</div>
                                </t>
                            </div>
                        </div>
                    </t>
                </div>
                <div class="sf-dd-wrap">
                    <button type="button" class="sf-fselect sf-dd-toggle" t-att-class="state.logFilterVehicle ? 'sf-dd-toggle-filled' : ''" t-on-click="onToggleLogVehicleDropdown">
                        <span><t t-esc="selectedLogVehicleLabel"/></span>
                    </button>
                    <t t-if="state.logFilterVehicle">
                        <button type="button" class="sf-dd-toggle-clear" t-on-click.stop="() => this.onSelectLogVehicle('')" aria-label="Clear vehicle filter">&#10005;</button>
                    </t>
                    <t t-if="state.showLogVehicleDropdown">
                        <div class="sf-dd-panel" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                            <div class="sf-dd-handle-wrap sf-mob-only" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                            <div class="sf-dd-title sf-mob-only">All assets</div>
                            <div class="sf-dd-search sf-mob-only">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                <input type="text" t-att-value="state.logVehicleSearchText" t-on-input="onLogVehicleSearchInput" placeholder="name, make, model or lic" autofocus="autofocus"/>
                                <label class="sf-dd-search-label">name, make, model or lic</label>
                                <t t-if="state.logVehicleSearchText">
                                    <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearLogVehicleSearch" aria-label="Clear search">&#10005;</button>
                                </t>
                            </div>
                            <div class="sf-dd-list">
                                <div class="sf-dd-item" t-att-class="!state.logFilterVehicle ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectLogVehicle('')">All assets</div>
                                <t t-foreach="filteredLogVehicles" t-as="v" t-key="v.id">
                                    <div class="sf-dd-item sf-dd-veh-item" t-att-class="this.isLogVehicleSelected(v.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectLogVehicle(v.id)">
                                        <span class="sf-dd-veh-icon sf-mob-only"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:20px;height:20px;"/></span>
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
                <t t-if="state.showLogGroupDropdown or state.showLogVehicleDropdown">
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
                            <t t-foreach="logColumnDefs" t-as="col" t-key="col.key">
                                <label class="sf-col-menu-item">
                                    <input type="checkbox" t-att-checked="state.logColumns[col.key]" t-on-change="() => this.onToggleColumn(col.key)"/>
                                    <span><t t-esc="col.label"/></span>
                                    <svg class="sf-col-drag-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="8" x2="21" y2="8"></line><line x1="3" y1="16" x2="21" y2="16"></line></svg>
                                </label>
                            </t>
                            <button class="sf-col-menu-apply" t-on-click="onToggleColumnsMenu">Apply</button>
                        </div>
                    </t>
                </div>
                <div class="sf-more-menu-wrap">
                    <button class="sf-morebtn" t-on-click.stop="onToggleLogMenu">&#8942;</button>
                    <t t-if="state.showLogMenu">
                        <div class="sf-more-menu" t-on-click.stop="() => {}">
                            <button class="sf-more-menu-item" t-on-click="onExportLogPdf">Export PDF</button>
                            <button class="sf-more-menu-item" t-on-click="onExportLogCsv">Export CSV</button>
                            <button class="sf-more-menu-item" t-on-click="() => this.onOpenImport('log')">Import</button>
                        </div>
                    </t>
                </div>
                </t>
            </div>

            <div class="sf-mob-only sf-mvc-searchbar">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                <input type="text" placeholder="Search By Service Name" t-att-value="state.logKeyword" t-on-input="onLogFilter"/>
                <label class="sf-mvc-search-label">Search By Service Name</label>
            </div>

            <div class="sf-stat-row">
                <div class="sf-stat-card">
                    <div class="sf-stat-label">Cost</div>
                    <div class="sf-stat-value"><t t-esc="logStats.cost"/></div>
                </div>
                <div class="sf-stat-card">
                    <div class="sf-stat-label">Labor Cost</div>
                    <div class="sf-stat-value"><t t-esc="logStats.labor"/></div>
                </div>
                <div class="sf-stat-card">
                    <div class="sf-stat-label">Parts Cost</div>
                    <div class="sf-stat-value"><t t-esc="logStats.parts"/></div>
                </div>
                <div class="sf-stat-card">
                    <div class="sf-stat-label">Total Duration</div>
                    <div class="sf-stat-value"><t t-esc="logStats.duration"/></div>
                </div>
            </div>

            <div class="sf-log-panels-row">
            <div class="sf-log-table-col" t-ref="logTableCol">
            <t t-if="state.logLoading">
                <div class="sf-loading">Loading&#8230;</div>
            </t>
            <t t-else="">
                <div class="sf-table-wrapper">
                    <table class="sf-tbl">
                        <colgroup>
                            <col style="width:44px"/>
                            <col style="width:150px"/>
                            <t t-if="state.logColumns.date"><col style="width:120px"/></t>
                            <t t-if="state.logColumns.odo"><col style="width:110px"/></t>
                            <t t-if="state.logColumns.station"><col style="width:170px"/></t>
                            <t t-if="state.logColumns.task"><col style="width:220px"/></t>
                            <t t-if="state.logColumns.cost"><col style="width:110px"/></t>
                            <t t-if="state.logColumns.labor"><col style="width:110px"/></t>
                            <t t-if="state.logColumns.partsCost"><col style="width:110px"/></t>
                            <t t-if="state.logColumns.transactionType"><col style="width:140px"/></t>
                            <t t-if="state.logColumns.cardNumber"><col style="width:120px"/></t>
                            <t t-if="state.logColumns.servicedBy"><col style="width:150px"/></t>
                            <t t-if="state.logColumns.comments"><col style="width:200px"/></t>
                            <t t-if="state.logColumns.duration"><col style="width:130px"/></t>
                            <t t-if="state.logColumns.partsConsumed"><col style="width:160px"/></t>
                        </colgroup>
                        <thead>
                            <tr class="sf-col-row">
                                <th class="sf-th-chk"><input type="checkbox" t-ref="logSelectAllChk" t-att-checked="isAllLogPagedSelected" t-on-change="onToggleLogSelectAll"/></th>
                                <th class="sf-th-veh">Asset</th>
                                <t t-if="state.logColumns.date">
                                    <th class="sf-th-name sf-th-date" style="cursor:pointer;" t-on-click="onLogSort">
                                        Date
                                        <t t-if="state.logSortAsc"> &#8743;</t>
                                        <t t-else=""> &#8744;</t>
                                    </th>
                                </t>
                                <t t-if="state.logColumns.odo"><th class="sf-th-odo">Odo</th></t>
                                <t t-if="state.logColumns.station"><th class="sf-th-station">Service Station</th></t>
                                <t t-if="state.logColumns.task"><th class="sf-th-task">Service Task</th></t>
                                <t t-if="state.logColumns.cost"><th class="sf-th-cost">Total Cost</th></t>
                                <t t-if="state.logColumns.labor"><th class="sf-th-labor">Labor Cost</th></t>
                                <t t-if="state.logColumns.partsCost"><th class="sf-th-cost">Parts Cost</th></t>
                                <t t-if="state.logColumns.transactionType"><th class="sf-th-station">Transaction Type</th></t>
                                <t t-if="state.logColumns.cardNumber"><th class="sf-th-odo">Card Number</th></t>
                                <t t-if="state.logColumns.servicedBy"><th class="sf-th-station">Serviced By</th></t>
                                <t t-if="state.logColumns.comments"><th class="sf-th-station">Comments</th></t>
                                <t t-if="state.logColumns.duration"><th class="sf-th-cost">Total Duration</th></t>
                                <t t-if="state.logColumns.partsConsumed"><th class="sf-th-station">Parts Consumed</th></t>
                            </tr>
                        </thead>
                        <tbody>
                            <t t-if="logPaged.length === 0">
                                <tr>
                                    <td t-att-colspan="logVisibleColumnCount">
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
                                            <div class="sf-empty-title">No Services Yet</div>
                                            <div class="sf-empty-desc">Vehicle service records will appear here once logged.</div>
                                            <button class="sf-add-btn" t-on-click="onAddService">Add Service</button>
                                        </div>
                                    </td>
                                </tr>
                            </t>
                            <t t-foreach="logPaged" t-as="s" t-key="s.id">
                                <tr class="sf-row" t-att-class="s.id === state.logSelectedId ? 'sf-row-selected' : ''" t-on-click="() => this.onSelectLogRow(s.id)">
                                    <td class="sf-td-chk">
                                        <input type="checkbox" t-att-checked="isLogRowSelected(s.id)" t-on-click.stop="() => {}" t-on-change="(ev) => this.onToggleLogRowSelect(s.id, ev)"/>
                                    </td>
                                    <td class="sf-td-veh">
                                        <div class="sf-asset-cell">
                                            <span class="sf-asset-avatar">
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                                            </span>
                                            <t t-esc="s.vehicle_name || '-'"/>
                                        </div>
                                    </td>
                                    <t t-if="state.logColumns.date"><td class="sf-td-date"><t t-esc="s.date_display"/></td></t>
                                    <t t-if="state.logColumns.odo"><td class="sf-td-odo"><t t-esc="s.odo_display"/></td></t>
                                    <t t-if="state.logColumns.station"><td class="sf-td-station"><t t-esc="s.station_name || '-'"/></td></t>
                                    <t t-if="state.logColumns.task"><td class="sf-td-task"><t t-esc="s.service_task_display || '-'"/></td></t>
                                    <t t-if="state.logColumns.cost"><td class="sf-td-cost"><t t-esc="s.total_display"/></td></t>
                                    <t t-if="state.logColumns.labor"><td class="sf-td-labor"><t t-esc="s.labor_display"/></td></t>
                                    <t t-if="state.logColumns.partsCost"><td class="sf-td-cost"><t t-esc="s.parts_display"/></td></t>
                                    <t t-if="state.logColumns.transactionType"><td class="sf-td-station"><t t-esc="s.transaction_type_display"/></td></t>
                                    <t t-if="state.logColumns.cardNumber"><td class="sf-td-odo"><t t-esc="s.card_number || '-'"/></td></t>
                                    <t t-if="state.logColumns.servicedBy"><td class="sf-td-station"><t t-esc="s.serviced_by_name"/></td></t>
                                    <t t-if="state.logColumns.comments"><td class="sf-td-station"><t t-esc="s.notes || '-'"/></td></t>
                                    <t t-if="state.logColumns.duration"><td class="sf-td-cost"><t t-esc="s.duration_display"/></td></t>
                                    <t t-if="state.logColumns.partsConsumed"><td class="sf-td-station"><t t-esc="s.service_task_display || '-'"/></td></t>
                                </tr>
                            </t>
                        </tbody>
                    </table>
                </div>

                <div class="sf-mob-only sf-mobile-service-list">
                    <t t-if="logMobilePaged.length === 0">
                        <div class="sf-mmc-empty">
                            <div class="sf-mmc-empty-title">No Services Yet</div>
                            <div class="sf-mmc-empty-desc">Vehicle service records will appear here once logged.</div>
                        </div>
                    </t>
                    <t t-foreach="logMobilePaged" t-as="s" t-key="s.id">
                        <div class="sf-mmc-row" t-on-click="() => this.onEditService(s.id)">
                            <span class="sf-mmc-avatar">
                                <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:26px;height:26px;"/>
                            </span>
                            <div class="sf-mmc-main">
                                <div class="sf-mmc-vehicle"><t t-esc="s.vehicle_name"/></div>
                                <div class="sf-mmc-line">
                                    <span class="sf-mmc-date"><t t-esc="s.date_display"/></span>
                                    <span class="sf-mmc-odo">Odo: <t t-esc="s.odo_display"/></span>
                                </div>
                                <div class="sf-mmc-cost"><t t-esc="s.total_display"/></div>
                                <div class="sf-mmc-tasks"><t t-esc="s.service_task_display || '-'"/></div>
                            </div>
                        </div>
                    </t>
                </div>

                <t t-if="logTotal > 0">
                    <div class="sf-pgbar">
                        <ul class="pagination sf-pagination">
                            <li class="page-item" t-att-class="logIsFirstPage ? 'disabled' : ''">
                                <a class="page-link" t-on-click="() => this.gotoLogPage(1)"><i class="fa fa-angle-double-left"></i></a>
                            </li>
                            <li class="page-item" t-att-class="logIsFirstPage ? 'disabled' : ''">
                                <a class="page-link" t-on-click="() => this.gotoLogPage(state.logPage - 1)"><i class="fa fa-angle-left"></i></a>
                            </li>
                            <t t-foreach="logPageNums" t-as="n" t-key="n">
                                <li class="page-item" t-att-class="n === state.logPage ? 'active' : ''">
                                    <a class="page-link" t-on-click="() => this.gotoLogPage(n)"><t t-esc="n"/></a>
                                </li>
                            </t>
                            <li class="page-item" t-att-class="logIsLastPage ? 'disabled' : ''">
                                <a class="page-link" t-on-click="() => this.gotoLogPage(state.logPage + 1)"><i class="fa fa-angle-right"></i></a>
                            </li>
                            <li class="page-item" t-att-class="logIsLastPage ? 'disabled' : ''">
                                <a class="page-link" t-on-click="() => this.gotoLogPage(logTotalPages)"><i class="fa fa-angle-double-right"></i></a>
                            </li>
                        </ul>
                        <div class="sf-pg-info">
                            Showing <t t-esc="logFromRecord"/> to <t t-esc="logToRecord"/> of <t t-esc="logTotal"/>
                        </div>
                        <div class="sf-pg-sel-wrap">
                            <select class="sf-pg-sel" t-on-change="onLogPageSize">
                                <t t-foreach="[10,25,50,100]" t-as="n" t-key="n">
                                    <option t-att-value="n" t-att-selected="n === state.logPageSize">Show <t t-esc="n"/></option>
                                </t>
                            </select>
                        </div>
                    </div>
                </t>
            </t>
            </div>

            <t t-if="state.logDetail">
            <div class="sf-log-detail-panel">
                <div class="sf-log-detail-hdr">
                    <span class="sf-log-detail-title">Service Details</span>
                    <div class="sf-log-detail-actions">
                        <span class="sf-log-detail-icon-btn" title="Delete" t-on-click="onOpenDeleteConfirm">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                        </span>
                        <span class="sf-log-detail-icon-btn" title="Close" t-on-click="onCloseLogDetail">&#10005;</span>
                    </div>
                </div>
                <div class="sf-log-detail-veh">
                    <span class="sf-asset-avatar sf-log-detail-avatar">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                    </span>
                    <a class="sf-log-detail-veh-link" t-on-click="() => this.onEditService(state.logDetail.id)"><t t-esc="state.logDetail.vehicle_name"/></a>
                </div>
                <div class="sf-log-detail-body">
                    <div class="sf-log-detail-row">
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Date</div>
                            <div class="sf-log-detail-value"><t t-esc="state.logDetail.date_display"/></div>
                        </div>
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Time</div>
                            <div class="sf-log-detail-value"><t t-esc="state.logDetail.time_display"/></div>
                        </div>
                    </div>
                    <div class="sf-log-detail-row">
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Odometer</div>
                            <div class="sf-log-detail-value"><t t-esc="state.logDetail.odo_display"/></div>
                        </div>
                    </div>

                    <div class="sf-log-detail-section-title">Service Tasks</div>
                    <t t-if="state.logDetail.lines.length === 0">
                        <div class="sf-log-detail-value">-</div>
                    </t>
                    <t t-foreach="state.logDetail.lines" t-as="ln" t-key="ln.id">
                        <div class="sf-log-detail-task-card">
                            <div class="sf-log-detail-task-name"><t t-esc="ln.name"/></div>
                            <div class="sf-log-detail-task-costs">
                                <div><span>Parts (INR)</span><span><t t-esc="ln.parts_display"/></span></div>
                                <div><span>Labor (INR)</span><span><t t-esc="ln.labor_display"/></span></div>
                                <div><span>Total Cost (INR)</span><span><t t-esc="ln.total_display"/></span></div>
                            </div>
                        </div>
                    </t>

                    <div class="sf-log-detail-totals">
                        <div class="sf-log-detail-row">
                            <div class="sf-log-detail-cell">
                                <div class="sf-log-detail-label">Parts Total</div>
                                <div class="sf-log-detail-value"><t t-esc="state.logDetail.parts_total_display"/></div>
                            </div>
                            <div class="sf-log-detail-cell">
                                <div class="sf-log-detail-label">Labor Total</div>
                                <div class="sf-log-detail-value"><t t-esc="state.logDetail.labor_total_display"/></div>
                            </div>
                            <div class="sf-log-detail-cell">
                                <div class="sf-log-detail-label">Total</div>
                                <div class="sf-log-detail-value"><t t-esc="state.logDetail.total_display"/></div>
                            </div>
                        </div>
                        <div class="sf-log-detail-kv"><span>Discount:</span><span><t t-esc="state.logDetail.discount_display"/></span></div>
                        <div class="sf-log-detail-kv"><span>Tax:</span><span><t t-esc="state.logDetail.tax_display"/></span></div>
                        <div class="sf-log-detail-kv sf-log-detail-grand"><span>Grand Total:</span><span><t t-esc="state.logDetail.grand_total_display"/></span></div>
                    </div>

                    <div class="sf-log-detail-row">
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Transaction Type</div>
                            <div class="sf-log-detail-value"><t t-esc="state.logDetail.transaction_type_label"/></div>
                        </div>
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Serviced By</div>
                            <div class="sf-log-detail-value"><t t-esc="state.logDetail.serviced_by_name"/></div>
                        </div>
                    </div>

                    <t t-if="state.logDetail.notes">
                        <div class="sf-log-detail-field">
                            <div class="sf-log-detail-label">Comments</div>
                            <div class="sf-log-detail-value"><t t-esc="state.logDetail.notes"/></div>
                        </div>
                    </t>

                    <t t-if="state.logDetail.attachments.length">
                        <div class="sf-log-detail-field">
                            <div class="sf-log-detail-label">Attachments</div>
                            <div class="sf-log-detail-thumb-grid">
                                <t t-foreach="state.logDetail.attachments" t-as="att" t-key="att.id">
                                    <img class="sf-log-detail-thumb" t-att-src="att.thumbUrl" t-att-alt="att.name" t-on-click="() => this.onOpenAttachment(att)"/>
                                </t>
                            </div>
                        </div>
                    </t>
                </div>
            </div>
            </t>
            </div>
        </div>

        <button type="button" class="sf-mobile-fab sf-mob-only" t-on-click="onAddService" aria-label="Add Service">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            <span>Add</span>
        </button>

        <!-- ═══════════════ DELETE CONFIRM MODAL ═══════════════ -->
        <t t-if="state.showDeleteConfirm">
            <div class="sf-confirm-overlay" t-on-click="onCloseDeleteConfirm">
                <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                    <span class="sf-confirm-close" t-on-click="onCloseDeleteConfirm">&#10005;</span>
                    <div class="sf-confirm-icon">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div class="sf-confirm-text">
                        Are you sure you want to delete this service record? Deleting it will not impact any reminders linked to associated service tasks
                    </div>
                    <div class="sf-confirm-actions">
                        <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteConfirm">No</button>
                        <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteLogDetail">Yes</button>
                    </div>
                </div>
            </div>
        </t>

        <t t-if="state.showDeleteSelectedLogConfirm">
            <div class="sf-confirm-overlay" t-on-click="onCloseDeleteSelectedLogConfirm">
                <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                    <span class="sf-confirm-close" t-on-click="onCloseDeleteSelectedLogConfirm">&#10005;</span>
                    <div class="sf-confirm-icon">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div class="sf-confirm-text">
                        Are you sure you want to delete these service records? Deleting these records will not impact any reminders linked to associated service tasks
                    </div>
                    <div class="sf-confirm-actions">
                        <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteSelectedLogConfirm">No</button>
                        <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteSelectedLog">Yes</button>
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

                            <t t-if="state.moreFilterCategory === 'Service Station'">
                                <div class="sf-mf-radio-group">
                                    <t t-foreach="textOps" t-as="op" t-key="op.value">
                                        <label class="sf-mf-radio-row">
                                            <input type="radio" name="mf-op-station" t-att-checked="state.mf.stationOp === op.value" t-on-change="() => this.onMfField('stationOp', op.value)"/>
                                            <t t-esc="op.label"/>
                                        </label>
                                    </t>
                                </div>
                                <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.stationOp)" t-att-value="state.mf.stationValue" t-on-input="(ev) => this.onMfField('stationValue', ev.target.value)"/>
                            </t>

                            <t t-if="state.moreFilterCategory === 'Service Task'">
                                <div class="sf-mf-radio-group">
                                    <t t-foreach="textOps" t-as="op" t-key="op.value">
                                        <label class="sf-mf-radio-row">
                                            <input type="radio" name="mf-op-service-task" t-att-checked="state.mf.serviceTaskOp === op.value" t-on-change="() => this.onMfField('serviceTaskOp', op.value)"/>
                                            <t t-esc="op.label"/>
                                        </label>
                                    </t>
                                </div>
                                <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.serviceTaskOp)" t-att-value="state.mf.serviceTaskValue" t-on-input="(ev) => this.onMfField('serviceTaskValue', ev.target.value)"/>
                            </t>

                            <t t-if="state.moreFilterCategory === 'Parts Consumed'">
                                <div class="sf-mf-radio-group">
                                    <t t-foreach="textOps" t-as="op" t-key="op.value">
                                        <label class="sf-mf-radio-row">
                                            <input type="radio" name="mf-op-parts-consumed" t-att-checked="state.mf.partsConsumedOp === op.value" t-on-change="() => this.onMfField('partsConsumedOp', op.value)"/>
                                            <t t-esc="op.label"/>
                                        </label>
                                    </t>
                                </div>
                                <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.partsConsumedOp)" t-att-value="state.mf.partsConsumedValue" t-on-input="(ev) => this.onMfField('partsConsumedValue', ev.target.value)"/>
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

                            <t t-if="state.moreFilterCategory === 'Labor Cost'">
                                <div class="sf-mf-radio-group">
                                    <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                        <label class="sf-mf-radio-row">
                                            <input type="radio" name="mf-op-labor" t-att-checked="state.mf.laborOp === op.value" t-on-change="() => this.onMfField('laborOp', op.value)"/>
                                            <t t-esc="op.label"/>
                                        </label>
                                    </t>
                                </div>
                                <t t-if="state.mf.laborOp === 'between'">
                                    <div class="sf-mf-range-row">
                                        <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mf.laborValue" t-on-input="(ev) => this.onMfField('laborValue', ev.target.value)"/>
                                        <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mf.laborValue2" t-on-input="(ev) => this.onMfField('laborValue2', ev.target.value)"/>
                                    </div>
                                </t>
                                <t t-else="">
                                    <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(numericOps, state.mf.laborOp)" t-att-value="state.mf.laborValue" t-on-input="(ev) => this.onMfField('laborValue', ev.target.value)"/>
                                </t>
                            </t>

                            <t t-if="state.moreFilterCategory === 'Parts Cost'">
                                <div class="sf-mf-radio-group">
                                    <t t-foreach="numericOps" t-as="op" t-key="op.value">
                                        <label class="sf-mf-radio-row">
                                            <input type="radio" name="mf-op-parts-cost" t-att-checked="state.mf.partsCostOp === op.value" t-on-change="() => this.onMfField('partsCostOp', op.value)"/>
                                            <t t-esc="op.label"/>
                                        </label>
                                    </t>
                                </div>
                                <t t-if="state.mf.partsCostOp === 'between'">
                                    <div class="sf-mf-range-row">
                                        <input class="sf-mf-input" type="number" placeholder="from" t-att-value="state.mf.partsCostValue" t-on-input="(ev) => this.onMfField('partsCostValue', ev.target.value)"/>
                                        <input class="sf-mf-input" type="number" placeholder="to" t-att-value="state.mf.partsCostValue2" t-on-input="(ev) => this.onMfField('partsCostValue2', ev.target.value)"/>
                                    </div>
                                </t>
                                <t t-else="">
                                    <input class="sf-mf-input" type="number" t-att-placeholder="this.mfOpLabel(numericOps, state.mf.partsCostOp)" t-att-value="state.mf.partsCostValue" t-on-input="(ev) => this.onMfField('partsCostValue', ev.target.value)"/>
                                </t>
                            </t>

                            <t t-if="state.moreFilterCategory === 'Transaction Type'">
                                <div class="sf-mf-checkbox-group">
                                    <t t-foreach="transactionTypes" t-as="tt" t-key="tt.value">
                                        <label class="sf-mf-checkbox-row2">
                                            <input type="checkbox" t-att-checked="state.mf.transactionTypeValues.includes(tt.value)" t-on-change="() => this.onMfToggleTransactionType(tt.value)"/>
                                            <t t-esc="tt.label"/>
                                        </label>
                                    </t>
                                </div>
                            </t>

                            <t t-if="state.moreFilterCategory === 'Card Number'">
                                <div class="sf-mf-radio-group">
                                    <t t-foreach="textOpsIsOnly" t-as="op" t-key="op.value">
                                        <label class="sf-mf-radio-row">
                                            <input type="radio" name="mf-op-card-number" t-att-checked="state.mf.cardNumberOp === op.value" t-on-change="() => this.onMfField('cardNumberOp', op.value)"/>
                                            <t t-esc="op.label"/>
                                        </label>
                                    </t>
                                </div>
                                <input class="sf-mf-input" type="text" placeholder="Last 4 digits" t-att-value="state.mf.cardNumberValue" t-on-input="(ev) => this.onMfField('cardNumberValue', ev.target.value)"/>
                            </t>

                            <t t-if="state.moreFilterCategory === 'Serviced By'">
                                <div class="sf-mf-radio-group">
                                    <t t-foreach="textOps" t-as="op" t-key="op.value">
                                        <label class="sf-mf-radio-row">
                                            <input type="radio" name="mf-op-serviced-by" t-att-checked="state.mf.servicedByOp === op.value" t-on-change="() => this.onMfField('servicedByOp', op.value)"/>
                                            <t t-esc="op.label"/>
                                        </label>
                                    </t>
                                </div>
                                <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.servicedByOp)" t-att-value="state.mf.servicedByValue" t-on-input="(ev) => this.onMfField('servicedByValue', ev.target.value)"/>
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
    </t>

    <!-- ═══════════════════ SERVICE TASKS ═══════════════════ -->
    <t t-if="state.page === 'tasks'">
        <div class="sf-hdr">
            <div class="sf-title-wrap">
                <span class="sf-title">Service Tasks</span>
            </div>
            <div class="sf-hdr-right">
                <button class="sf-add-btn sf-desktop-only" t-on-click="onAddTask">Add Service Task</button>
            </div>
        </div>

        <div class="sf-dd-wrap sf-mob-tasks-veh-bar sf-mob-only" t-on-click="onToggleTasksVehicleDropdown">
            <span class="sf-mob-tasks-veh-icon"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:20px;height:20px;"/></span>
            <span class="sf-mob-tasks-veh-name"><t t-esc="selectedTasksVehicleLabel"/></span>
            <t t-if="state.tasksVehicleFilter">
                <button type="button" class="sf-mob-tasks-veh-clear" t-on-click.stop="() => this.onSelectTasksVehicle('')" aria-label="Clear asset filter">&#10005;</button>
            </t>
            <t t-else="">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            </t>
            <t t-if="state.showTasksVehicleDropdown">
                <div class="sf-dd-panel" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                    <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                    <div class="sf-dd-title">All assets</div>
                    <div class="sf-dd-search">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                        <input type="text" t-att-value="state.tasksVehicleSearchText" t-on-input="onTasksVehicleSearchInput" placeholder="name, make, model or lic" autofocus="autofocus"/>
                        <label class="sf-dd-search-label">name, make, model or lic</label>
                        <t t-if="state.tasksVehicleSearchText">
                            <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearTasksVehicleSearch" aria-label="Clear search">&#10005;</button>
                        </t>
                    </div>
                    <div class="sf-dd-list">
                        <div class="sf-dd-item" t-att-class="!state.tasksVehicleFilter ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectTasksVehicle('')">All assets</div>
                        <t t-foreach="filteredTasksVehicles" t-as="v" t-key="v.id">
                            <div class="sf-dd-item sf-dd-veh-item" t-att-class="this.isTasksVehicleSelected(v.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectTasksVehicle(v.id)">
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
        <t t-if="state.showTasksVehicleDropdown">
            <div class="sf-dd-backdrop sf-mob-only" t-on-click="onToggleTasksVehicleDropdown"/>
        </t>
        <div class="sf-mob-only sf-mvc-searchbar">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
            <input type="text" placeholder="Task name and category" t-att-value="state.tasksKeyword" t-on-input="onTasksFilter"/>
            <label class="sf-mvc-search-label">Task name and category</label>
        </div>

        <div class="sf-card sf-mob-tasks-card">
            <div class="sf-fbar sf-desktop-only">
                <t t-if="hasTasksSelection">
                    <button class="sf-morefilter-btn" t-on-click="onOpenDeleteSelectedTasksConfirm">Delete Selected</button>
                </t>
                <t t-else="">
                <input class="sf-finput" type="text"
                       placeholder="Service task name"
                       t-att-value="state.tasksKeyword"
                       t-on-input="onTasksFilter"/>
                <select class="sf-fselect" t-on-change="onTasksFilterCategory">
                    <option value="">Search categories</option>
                    <option value="__none__">Uncategorized</option>
                    <t t-foreach="state.tasksCategories" t-as="c" t-key="c.id">
                        <option t-att-value="c.id"><t t-esc="c.name"/></option>
                    </t>
                </select>
                <div class="sf-more-menu-wrap">
                    <button class="sf-morebtn" t-on-click.stop="onToggleTasksMenu">&#8942;</button>
                    <t t-if="state.showTasksMenu">
                        <div class="sf-more-menu" t-on-click.stop="() => {}">
                            <button class="sf-more-menu-item" t-on-click="() => this.onOpenImport('tasks')">Import</button>
                        </div>
                    </t>
                </div>
                </t>
            </div>

            <t t-if="state.tasksLoading">
                <div class="sf-loading">Loading&#8230;</div>
            </t>
            <t t-else="">
                <div class="sf-mob-only sf-mob-tasks-list">
                    <t t-if="tasksFiltered.length === 0">
                        <div class="sf-tpl-lib-empty">No Service Tasks Yet</div>
                    </t>
                    <t t-foreach="tasksFiltered" t-as="tk" t-key="tk.id">
                        <div class="sf-mob-tp-row" t-on-click="(ev) => this.onEditTask(tk.id, ev)">
                            <div class="sf-mob-tp-row-text">
                                <div class="sf-mob-tp-row-name"><t t-esc="tk.name"/></div>
                                <div class="sf-mob-tp-row-sub">
                                    Last service: <t t-esc="this.taskLastServiceDisplay(tk.id)"/>
                                    <t t-if="tk.is_recurring"> &#8226; <span class="sf-mob-tasks-recurring">Recurring</span></t>
                                </div>
                            </div>
                            <button type="button" class="sf-mob-tasks-kebab-btn" t-on-click.stop="() => {}">&#8942;</button>
                        </div>
                    </t>
                </div>
                <div class="sf-table-wrapper sf-desktop-only">
                    <table class="sf-tbl">
                        <colgroup>
                            <col style="width:44px"/>
                            <col style="width:150px"/>
                            <col/>
                            <col style="width:220px"/>
                            <col style="width:110px"/>
                            <col style="width:50px"/>
                        </colgroup>
                        <thead>
                            <tr class="sf-col-row">
                                <th class="sf-th-chk"><input type="checkbox" t-ref="tasksSelectAllChk" t-att-checked="isAllTasksPagedSelected" t-on-change="onToggleTasksSelectAll"/></th>
                                <th class="sf-th-veh sf-th-date">Asset</th>
                                <th class="sf-th-task" style="cursor:pointer;" t-on-click="onTasksSort">
                                    Service Task Name
                                    <t t-if="state.tasksSortAsc"> &#8743;</t>
                                    <t t-else=""> &#8744;</t>
                                </th>
                                <th class="sf-th-station">Category</th>
                                <th class="sf-th-cost">Recurring</th>
                                <th class="sf-th-chk"></th>
                            </tr>
                        </thead>
                        <tbody>
                            <t t-if="tasksPaged.length === 0">
                                <tr>
                                    <td colspan="6">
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
                                            <div class="sf-empty-title">No Service Tasks Yet</div>
                                            <div class="sf-empty-desc">Define service tasks (Oil Change, Brake Service, etc.) to use in service logs.</div>
                                            <button class="sf-add-btn" t-on-click="onAddTask">Add Service Task</button>
                                        </div>
                                    </td>
                                </tr>
                            </t>
                            <t t-foreach="tasksPaged" t-as="tk" t-key="tk.id">
                                <tr class="sf-row" t-on-click="(ev) => this.onEditTask(tk.id, ev)">
                                    <td class="sf-td-chk">
                                        <input type="checkbox" t-att-checked="isTasksRowSelected(tk.id)" t-on-click.stop="() => {}" t-on-change="(ev) => this.onToggleTasksRowSelect(tk.id, ev)"/>
                                    </td>
                                    <td class="sf-td-veh">
                                        <div class="sf-asset-cell">
                                            <span class="sf-asset-avatar">
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                                            </span>
                                            <t t-esc="tk.vehicle_display || 'All'"/>
                                        </div>
                                    </td>
                                    <td class="sf-td-task"><t t-esc="tk.name"/></td>
                                    <td class="sf-td-station"><span class="sf-tk-cat"><t t-esc="tk.category_name || 'Uncategorized'"/></span></td>
                                    <td class="sf-td-cost">
                                        <t t-if="tk.is_recurring">
                                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#28a745" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
                                        </t>
                                        <t t-else="">-</t>
                                    </td>
                                    <td class="sf-td-chk">
                                        <button class="sf-morebtn" t-on-click.stop="(ev) => this.onToggleTaskKebab(tk.id, ev)">&#8942;</button>
                                    </td>
                                </tr>
                            </t>
                        </tbody>
                    </table>
                </div>

                <t t-if="state.tasksKebabOpenId">
                    <div class="sf-task-kebab-menu" t-att-style="'top:' + state.tasksKebabPos.top + 'px; left:' + state.tasksKebabPos.left + 'px;'" t-on-click.stop="() => {}">
                        <div class="sf-task-kebab-item" t-on-click="(ev) => this.onEditTask(state.tasksKebabOpenId, ev)">Edit</div>
                        <div class="sf-task-kebab-item" t-on-click="() => this.onOpenTaskDeleteConfirm(state.tasksKebabOpenId)">Delete</div>
                    </div>
                </t>

                <t t-if="tasksTotal > 0">
                    <div class="sf-pgbar sf-desktop-only">
                        <ul class="pagination sf-pagination">
                            <li class="page-item" t-att-class="tasksIsFirstPage ? 'disabled' : ''">
                                <a class="page-link" t-on-click="() => this.gotoTasksPage(1)"><i class="fa fa-angle-double-left"></i></a>
                            </li>
                            <li class="page-item" t-att-class="tasksIsFirstPage ? 'disabled' : ''">
                                <a class="page-link" t-on-click="() => this.gotoTasksPage(state.tasksPage - 1)"><i class="fa fa-angle-left"></i></a>
                            </li>
                            <t t-foreach="tasksPageNums" t-as="n" t-key="n">
                                <li class="page-item" t-att-class="n === state.tasksPage ? 'active' : ''">
                                    <a class="page-link" t-on-click="() => this.gotoTasksPage(n)"><t t-esc="n"/></a>
                                </li>
                            </t>
                            <li class="page-item" t-att-class="tasksIsLastPage ? 'disabled' : ''">
                                <a class="page-link" t-on-click="() => this.gotoTasksPage(state.tasksPage + 1)"><i class="fa fa-angle-right"></i></a>
                            </li>
                            <li class="page-item" t-att-class="tasksIsLastPage ? 'disabled' : ''">
                                <a class="page-link" t-on-click="() => this.gotoTasksPage(tasksTotalPages)"><i class="fa fa-angle-double-right"></i></a>
                            </li>
                        </ul>
                        <div class="sf-pg-info">
                            Showing <t t-esc="tasksFromRecord"/> to <t t-esc="tasksToRecord"/> of <t t-esc="tasksTotal"/>
                        </div>
                        <div class="sf-pg-sel-wrap">
                            <select class="sf-pg-sel" t-on-change="onTasksPageSize">
                                <t t-foreach="[10,25,50,100]" t-as="n" t-key="n">
                                    <option t-att-value="n" t-att-selected="n === state.tasksPageSize">Show <t t-esc="n"/></option>
                                </t>
                            </select>
                        </div>
                    </div>
                </t>
            </t>
        </div>

        <button type="button" class="sf-mobile-fab sf-mob-tasks-fab sf-mob-only" t-on-click="onAddTask" aria-label="Add Service Task">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Add
        </button>

        <!-- ═══════════════ TASK DELETE CONFIRM MODAL ═══════════════ -->
        <t t-if="state.showTaskDeleteConfirm">
            <div class="sf-confirm-overlay" t-on-click="onCloseTaskDeleteConfirm">
                <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                    <span class="sf-confirm-close" t-on-click="onCloseTaskDeleteConfirm">&#10005;</span>
                    <div class="sf-confirm-icon">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div class="sf-confirm-text">
                        Deleting this task will delete all associated reminders for this task. Are you sure you want to delete this task?
                    </div>
                    <div class="sf-confirm-actions">
                        <button class="sf-confirm-btn-no" t-on-click="onCloseTaskDeleteConfirm">No</button>
                        <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteTask">Yes</button>
                    </div>
                </div>
            </div>
        </t>

        <t t-if="state.showDeleteSelectedTasksConfirm">
            <div class="sf-confirm-overlay" t-on-click="onCloseDeleteSelectedTasksConfirm">
                <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                    <span class="sf-confirm-close" t-on-click="onCloseDeleteSelectedTasksConfirm">&#10005;</span>
                    <div class="sf-confirm-icon">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div class="sf-confirm-text">
                        Deleting these tasks will delete all associated reminders for these tasks. Are you sure you want to delete these tasks?
                    </div>
                    <div class="sf-confirm-actions">
                        <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteSelectedTasksConfirm">No</button>
                        <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteSelectedTasks">Yes</button>
                    </div>
                </div>
            </div>
        </t>
    </t>

    <t t-if="state.importFor === 'log'">
        <SfImportWizard title="'Import Services into Simply Fleet'" noun="'services'" model="'simply.fleet.vehicle.service'"
            previewMethod="'sf_service_import_preview'" importMethod="'sf_service_import'"
            sampleName="'service_sample.csv'" sampleCsv="logSampleCsv" dateFields="['date']" onClose="(done) => this.onCloseImport(done)"/>
    </t>
    <t t-if="state.importFor === 'tasks'">
        <SfImportWizard title="'Import Service Tasks into Simply Fleet'" noun="'service tasks'" model="'simply.fleet.service.task'"
            previewMethod="'sf_task_import_preview'" importMethod="'sf_task_import'"
            sampleName="'service_task_sample.csv'" sampleCsv="tasksSampleCsv" dateFields="[]" onClose="(done) => this.onCloseImport(done)"/>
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
        this.logSelectAllRef = useRef("logSelectAllChk");
        this.tasksSelectAllRef = useRef("tasksSelectAllChk");
        this.logTableColRef = useRef("logTableCol");
        useExternalListener(window, "click", (ev) => {
            this.state.tasksKebabOpenId = false;
            this.state.showLogMenu = false;
            this.state.showTasksMenu = false;
            if (!ev.target.closest(".sf-dd-wrap")) {
                this.state.showLogGroupDropdown = false;
                this.state.showLogVehicleDropdown = false;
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
                this.state.showLogGroupDropdown = false;
                this.state.showLogVehicleDropdown = false;
                this.state.showTasksVehicleDropdown = false;
                this.state.dropdownExpanded = false;
            } else {
                this.state.dropdownExpanded = h > vh * 0.72;
            }
        };

        const initialPage = (this.props.action && this.props.action.params && this.props.action.params.page) || 'log';

        this.state  = useState({
            page: initialPage,
            dropdownExpanded: false,
            openCalendarField: null,
            filterCalendarMonth: new Date(),

            // Service Log
            logLoading: true,
            logServices: [],
            logGroups: [],
            logVehicles: [],
            logKeyword: "",
            logFilterGroup: "",
            logFilterVehicle: "",
            logPage: 1,
            logPageSize: 10,
            logMobileVisibleCount: MOBILE_PAGE_CHUNK,
            logSortAsc: false,
            logSelectedId: false,
            logDetail: null,
            showDeleteConfirm: false,
            logSelectedIds: [],
            showLogMenu: false,
            showTasksMenu: false,
            importFor: null,
            showDeleteSelectedLogConfirm: false,
            imageViewer: null,

            showLogGroupDropdown: false,
            showLogVehicleDropdown: false,
            logGroupSearchText: "",
            logVehicleSearchText: "",

            // Column visibility
            showColumnsMenu: false,
            logColumns: {
                date: true, odo: true, station: true, task: true, cost: true, labor: true,
                partsCost: false, transactionType: false, cardNumber: false,
                servicedBy: false, comments: false, duration: false, partsConsumed: false,
            },

            // More Filters modal
            showMoreFilters: false,
            moreFilterCategory: "Date",
            mf: {
                dateAllTime: "",
                dateFrom: "",
                dateTo: "",

                odoOp: "gt", odoValue: "", odoValue2: "",
                stationOp: "is", stationValue: "",
                serviceTaskOp: "is", serviceTaskValue: "",
                partsConsumedOp: "is", partsConsumedValue: "",
                costOp: "gt", costValue: "", costValue2: "",
                laborOp: "gt", laborValue: "", laborValue2: "",
                partsCostOp: "gt", partsCostValue: "", partsCostValue2: "",
                transactionTypeValues: [],
                cardNumberOp: "is", cardNumberValue: "",
                servicedByOp: "is", servicedByValue: "",
                commentsOp: "is", commentsValue: "",
            },

            // Service Tasks
            tasksLoading: true,
            tasksList: [],
            tasksCategories: [],
            tasksKeyword: "",
            tasksFilterCategory: "",
            tasksPage: 1,
            tasksPageSize: 10,
            tasksSortAsc: false,
            tasksKebabOpenId: false,
            tasksKebabPos: { top: 0, left: 0 },
            showTaskDeleteConfirm: false,
            taskToDeleteId: false,
            tasksSelectedIds: [],
            tasksLastServiceMap: {},
            tasksVehicleFilter: "",
            showTasksVehicleDropdown: false,
            tasksVehicleSearchText: "",
            showDeleteSelectedTasksConfirm: false,
        });

        onPatched(() => {
            this._syncSelectAllIndeterminate(this.logSelectAllRef, this.logPaged, this.state.logSelectedIds);
            this._syncSelectAllIndeterminate(this.tasksSelectAllRef, this.tasksPaged, this.state.tasksSelectedIds);
        });

        onMounted(async () => {
            if (this.state.page === 'tasks') {
                await this._loadTasks();
            } else {
                await this._loadLog();
            }
            const scrollEl = this.logTableColRef.el;
            if (scrollEl) scrollEl.addEventListener("scroll", () => this._onLogMobileListScroll(scrollEl));
        });
    }

    /* ── Service Log data ─────────────────────────────────────── */
    /* ── ⋮ menu: export / import ─────────────────────────────── */
    onToggleLogMenu() { this.state.showLogMenu = !this.state.showLogMenu; }
    onToggleTasksMenu() { this.state.showTasksMenu = !this.state.showTasksMenu; }
    _download(blob, name) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    _todayStamp() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }
    async onExportLogCsv() {
        this.state.showLogMenu = false;
        const text = await this.orm.call("simply.fleet.vehicle.service", "sf_service_export_csv",
            [this.logFiltered.map(r => r.id)]);
        this._download(new Blob([text], { type: "text/csv;charset=utf-8" }), `sf_services_${this._todayStamp()}.csv`);
    }
    async onExportLogPdf() {
        this.state.showLogMenu = false;
        const b64 = await this.orm.call("simply.fleet.vehicle.service", "sf_service_export_pdf",
            [this.logFiltered.map(r => r.id), new Date().toString()]);
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        this._download(new Blob([bytes], { type: "application/pdf" }), `sf_services_${this._todayStamp()}.pdf`);
    }
    get logSampleCsv() {
        return "Asset,Service Date,Odometer,Service Station,Service Tasks,Parts Cost,Labor Cost,Discount,Tax,Transaction Type,Comments\n"
            + "MP04XX1234,12/27/2026,45500,City Garage,\"Oil Change, AC Service\",500,1200,0,0,Cash,Regular service\n";
    }
    get tasksSampleCsv() {
        return "Service Task Name,Service Task Category,Comments,Recurring Task\n"
            + "Oil Change,Engine,Change engine oil,Yes\n"
            + "Wheel Alignment,Tyres,,No\n";
    }
    onOpenImport(which) {
        this.state.showLogMenu = false;
        this.state.showTasksMenu = false;
        this.state.importFor = which;
    }
    onCloseImport(done) {
        const which = this.state.importFor;
        this.state.importFor = null;
        if (done) { if (which === "log") this._loadLog(); else this._loadTasks(); }
    }

    async _loadLog() {
        this.state.logLoading = true;
        try {
            const [records, groups, vehicles] = await Promise.all([
                this.orm.searchRead(
                    "simply.fleet.vehicle.service",
                    [],
                    ["id", "name", "vehicle_id", "service_date", "odometer_at_service",
                     "service_station", "service_task_display", "grand_total",
                     "labor_total", "parts_total", "total_duration", "currency_id", "state",
                     "serviced_by_id", "transaction_type", "card_number", "notes"],
                    { order: "service_date desc, id desc", limit: 0 }
                ),
                this.orm.searchRead("simply.fleet.vehicle.group", [], ["id", "name"], { limit: 0 }),
                this.orm.searchRead(
                    "simply.fleet.vehicle",
                    [],
                    ["id", "name", "group_id", "vehicle_type_id", "state"],
                    { limit: 0, context: { active_test: false } }
                ),
            ]);

            this.state.logGroups = groups;
            this.state.logVehicles = vehicles.map(v => ({
                ...v,
                type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
            }));

            this.state.logServices = records.map(r => {
                const currencyName = Array.isArray(r.currency_id) ? r.currency_id[1] : "INR";
                return {
                    ...r,
                    vehicle_name:  Array.isArray(r.vehicle_id) ? r.vehicle_id[1] : (r.vehicle_id || "-"),
                    vehicle_id_val: Array.isArray(r.vehicle_id) ? r.vehicle_id[0] : r.vehicle_id,
                    station_name:  Array.isArray(r.service_station) ? r.service_station[1] : (r.service_station || "-"),
                    date_display:  this._formatDate(r.service_date),
                    odo_display:   r.odometer_at_service ? (r.odometer_at_service.toLocaleString("en-IN") + " Km") : "-",
                    total_display: r.grand_total ? this._formatMoney(r.grand_total, currencyName) : "-",
                    labor_display: r.labor_total ? this._formatMoney(r.labor_total, currencyName) : "-",
                    parts_display: r.parts_total ? this._formatMoney(r.parts_total, currencyName) : "-",
                    duration_display: r.total_duration ? (r.total_duration.toLocaleString("en-IN") + " hrs") : "-",
                    transaction_type_display: (TRANSACTION_TYPES.find(t => t.value === r.transaction_type) || {}).label || "-",
                    serviced_by_name: Array.isArray(r.serviced_by_id) ? r.serviced_by_id[1] : "-",
                };
            });
        } catch (e) { console.error("[SF Service Log]", e); }
        this.state.logLoading = false;
    }

    /* ── Service Tasks data ───────────────────────────────────── */
    async _loadTasks() {
        this.state.tasksLoading = true;
        try {
            const [records, categories, vehicles, lines, services] = await Promise.all([
                this.orm.searchRead(
                    "simply.fleet.service.task",
                    [],
                    ["id", "name", "category_id", "vehicle_display", "is_recurring", "active"],
                    { order: "name", limit: 0 }
                ),
                this.orm.searchRead("simply.fleet.service.task.category", [], ["id", "name"], { limit: 0 }),
                this.orm.searchRead(
                    "simply.fleet.vehicle",
                    [],
                    ["id", "name", "group_id", "vehicle_type_id", "state"],
                    { limit: 0, context: { active_test: false } }
                ),
                this.orm.searchRead("simply.fleet.vehicle.service.line", [], ["task_id", "service_id"], { limit: 0 }),
                this.orm.searchRead("simply.fleet.vehicle.service", [], ["vehicle_id", "service_date"], { limit: 0 }),
            ]);
            this.state.tasksCategories = categories;
            this.state.tasksList = records.map(r => ({
                ...r,
                category_name: Array.isArray(r.category_id) ? r.category_id[1] : "",
                category_id_val: Array.isArray(r.category_id) ? r.category_id[0] : r.category_id,
            }));
            if (!this.state.logVehicles.length) {
                this.state.logVehicles = vehicles.map(v => ({
                    ...v,
                    type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
                }));
            }

            /* Build task_id -> [{date, vehicleId}] (most recent first), so
               the mobile card list can show "Last service" scoped to
               whichever vehicle is picked in the header filter. */
            const serviceById = {};
            services.forEach(s => { serviceById[s.id] = s; });
            const map = {};
            lines.forEach(l => {
                const svc = serviceById[l.service_id[0]];
                if (!svc || !svc.service_date) return;
                const tid = l.task_id[0];
                if (!map[tid]) map[tid] = [];
                map[tid].push({ date: svc.service_date, vehicleId: Array.isArray(svc.vehicle_id) ? svc.vehicle_id[0] : svc.vehicle_id });
            });
            Object.keys(map).forEach(tid => map[tid].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)));
            this.state.tasksLastServiceMap = map;
        } catch (e) { console.error("[SF Service Tasks]", e); }
        this.state.tasksLoading = false;
    }
    taskLastServiceDisplay(taskId) {
        const entries = this.state.tasksLastServiceMap[taskId];
        if (!entries || !entries.length) return "-";
        const vehId = this.state.tasksVehicleFilter ? parseInt(this.state.tasksVehicleFilter) : null;
        const match = vehId ? entries.find(e => e.vehicleId === vehId) : entries[0];
        return match ? this._formatDate(match.date) : "-";
    }

    _formatDate(dateStr) {
        if (!dateStr) return "-";
        const d = new Date(dateStr);
        if (isNaN(d)) return dateStr;
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }

    /* Plain 2-decimal number (the original shows the currency only on the Grand Total). */
    _formatNum(val) {
        return (val || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    /* "06:44 PM" -> "06:44:00 PM": the original always shows seconds. */
    _timeWithSeconds(t) {
        if (!t) return "-";
        return /^\d{1,2}:\d{2}\s*[AP]M$/i.test(t.trim()) ? t.trim().replace(/^(\d{1,2}:\d{2})\s*/, "$1:00 ") : t;
    }
    _formatMoney(val, currency) {
        return val.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " " + (currency || "INR");
    }

    _syncSelectAllIndeterminate(ref, paged, selectedIds) {
        const el = ref.el;
        if (!el) return;
        const total = paged.length;
        const selectedCount = paged.filter(r => selectedIds.includes(r.id)).length;
        el.indeterminate = selectedCount > 0 && selectedCount < total;
    }

    /* ── Service Log getters ──────────────────────────────────── */
    get logFiltered() {
        const kw = (this.state.logKeyword || "").toLowerCase().trim();
        let list = this.state.logServices;
        if (this.state.logFilterVehicle) {
            list = list.filter(r => String(r.vehicle_id_val) === String(this.state.logFilterVehicle));
        } else if (this.state.logFilterGroup) {
            const vehIdsInGroup = new Set(
                this.state.logVehicles
                    .filter(v => Array.isArray(v.group_id) && String(v.group_id[0]) === String(this.state.logFilterGroup))
                    .map(v => v.id)
            );
            list = list.filter(r => vehIdsInGroup.has(r.vehicle_id_val));
        }
        if (kw) list = list.filter(r =>
            (r.vehicle_name || "").toLowerCase().includes(kw) ||
            (r.station_name || "").toLowerCase().includes(kw) ||
            (r.service_task_display || "").toLowerCase().includes(kw)
        );
        list = this._applyMoreFilters(list);
        return this.state.logSortAsc ? list.slice().reverse() : list;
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
        if (mf.dateFrom) list = list.filter(r => r.service_date && r.service_date >= mf.dateFrom);
        if (mf.dateTo) list = list.filter(r => r.service_date && r.service_date <= mf.dateTo);

        list = list.filter(r => this._matchNumeric(r.odometer_at_service, mf.odoOp, mf.odoValue, mf.odoValue2));
        list = list.filter(r => this._matchText(r.station_name, mf.stationOp, mf.stationValue));
        list = list.filter(r => this._matchText(r.service_task_display, mf.serviceTaskOp, mf.serviceTaskValue));
        list = list.filter(r => this._matchText(r.service_task_display, mf.partsConsumedOp, mf.partsConsumedValue));
        list = list.filter(r => this._matchNumeric(r.grand_total, mf.costOp, mf.costValue, mf.costValue2));
        list = list.filter(r => this._matchNumeric(r.labor_total, mf.laborOp, mf.laborValue, mf.laborValue2));
        list = list.filter(r => this._matchNumeric(r.parts_total, mf.partsCostOp, mf.partsCostValue, mf.partsCostValue2));

        if (mf.transactionTypeValues.length) {
            list = list.filter(r => mf.transactionTypeValues.includes(r.transaction_type));
        }
        list = list.filter(r => this._matchText(r.card_number, mf.cardNumberOp, mf.cardNumberValue));
        list = list.filter(r => this._matchText(Array.isArray(r.serviced_by_id) ? r.serviced_by_id[1] : "", mf.servicedByOp, mf.servicedByValue));
        list = list.filter(r => this._matchText(r.notes, mf.commentsOp, mf.commentsValue));
        return list;
    }

    get moreFilterCategories() { return MORE_FILTER_CATEGORIES; }
    get dateBucketPresets()    { return DATE_PRESETS; }
    get textOps()              { return TEXT_OPS; }
    get textOpsIsOnly()        { return TEXT_OPS_IS_ONLY; }
    get numericOps()           { return NUMERIC_OPS; }
    get transactionTypes()     { return TRANSACTION_TYPES; }

    onMfToggleTransactionType(value) {
        const values = this.state.mf.transactionTypeValues;
        const idx = values.indexOf(value);
        if (idx === -1) values.push(value);
        else values.splice(idx, 1);
        this.state.logPage = 1;
    }

    mfOpLabel(ops, value) {
        const found = ops.find(o => o.value === value);
        return found ? found.label : "";
    }

    onOpenMoreFilters()  { this.state.showMoreFilters = true; }
    onCloseMoreFilters() { this.state.showMoreFilters = false; }
    onSelectMoreFilterCategory(cat) { this.state.moreFilterCategory = cat; }
    onMfField(key, value) { this.state.mf[key] = value; this.state.logPage = 1; }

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
        this.state.logPage = 1;
    }
    onMfDateFrom(ev) { this.state.mf.dateFrom = ev.target.value; this.state.mf.dateAllTime = ""; this.state.logPage = 1; }
    onMfDateTo(ev)   { this.state.mf.dateTo = ev.target.value; this.state.mf.dateAllTime = ""; this.state.logPage = 1; }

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
        this.state.logPage = 1;
        this.state.openCalendarField = null;
    }

    onClearMoreFilterCategory() {
        const mf = this.state.mf;
        const cat = this.state.moreFilterCategory;
        if (cat === "Date") { mf.dateAllTime = ""; mf.dateFrom = ""; mf.dateTo = ""; }
        else if (cat === "Odo") { mf.odoOp = "gt"; mf.odoValue = ""; mf.odoValue2 = ""; }
        else if (cat === "Service Station") { mf.stationOp = "is"; mf.stationValue = ""; }
        else if (cat === "Service Task") { mf.serviceTaskOp = "is"; mf.serviceTaskValue = ""; }
        else if (cat === "Parts Consumed") { mf.partsConsumedOp = "is"; mf.partsConsumedValue = ""; }
        else if (cat === "Total Cost") { mf.costOp = "gt"; mf.costValue = ""; mf.costValue2 = ""; }
        else if (cat === "Labor Cost") { mf.laborOp = "gt"; mf.laborValue = ""; mf.laborValue2 = ""; }
        else if (cat === "Parts Cost") { mf.partsCostOp = "gt"; mf.partsCostValue = ""; mf.partsCostValue2 = ""; }
        else if (cat === "Transaction Type") { mf.transactionTypeValues = []; }
        else if (cat === "Card Number") { mf.cardNumberOp = "is"; mf.cardNumberValue = ""; }
        else if (cat === "Serviced By") { mf.servicedByOp = "is"; mf.servicedByValue = ""; }
        else if (cat === "Comments") { mf.commentsOp = "is"; mf.commentsValue = ""; }
        this.state.logPage = 1;
    }

    isMfCategoryActive(cat) {
        const mf = this.state.mf;
        if (cat === "Date") return !!(mf.dateFrom || mf.dateTo);
        if (cat === "Odo") return mf.odoValue !== "" || mf.odoValue2 !== "";
        if (cat === "Service Station") return mf.stationValue !== "";
        if (cat === "Service Task") return mf.serviceTaskValue !== "";
        if (cat === "Parts Consumed") return mf.partsConsumedValue !== "";
        if (cat === "Total Cost") return mf.costValue !== "" || mf.costValue2 !== "";
        if (cat === "Labor Cost") return mf.laborValue !== "" || mf.laborValue2 !== "";
        if (cat === "Parts Cost") return mf.partsCostValue !== "" || mf.partsCostValue2 !== "";
        if (cat === "Transaction Type") return mf.transactionTypeValues.length > 0;
        if (cat === "Card Number") return mf.cardNumberValue !== "";
        if (cat === "Serviced By") return mf.servicedByValue !== "";
        if (cat === "Comments") return mf.commentsValue !== "";
        return false;
    }

    get logStats() {
        const list = this.logFiltered;
        const cost = list.reduce((s, r) => s + (r.grand_total || 0), 0);
        const labor = list.reduce((s, r) => s + (r.labor_total || 0), 0);
        const parts = list.reduce((s, r) => s + (r.parts_total || 0), 0);
        const duration = list.reduce((s, r) => s + (r.total_duration || 0), 0);
        const currency = list.length && Array.isArray(list[0].currency_id) ? list[0].currency_id[1] : "INR";
        return {
            cost: cost ? this._formatMoney(cost, currency) : "-",
            labor: labor ? this._formatMoney(labor, currency) : "-",
            parts: parts ? this._formatMoney(parts, currency) : "-",
            duration: duration ? (duration.toLocaleString("en-IN") + " hrs") : "-",
        };
    }
    get logTotal()      { return this.logFiltered.length; }
    get logTotalPages() { return Math.max(1, Math.ceil(this.logTotal / this.state.logPageSize)); }
    get logIsFirstPage(){ return this.state.logPage <= 1; }
    get logIsLastPage() { return this.state.logPage >= this.logTotalPages; }
    get logFromRecord() { return this.logTotal ? (this.state.logPage - 1) * this.state.logPageSize + 1 : 0; }
    get logToRecord()   { return Math.min(this.state.logPage * this.state.logPageSize, this.logTotal); }
    get logPaged() {
        const s = (this.state.logPage - 1) * this.state.logPageSize;
        return this.logFiltered.slice(s, s + this.state.logPageSize);
    }
    /* Mobile card list — infinite scroll instead of numbered pages. */
    get logMobilePaged() {
        return this.logFiltered.slice(0, this.state.logMobileVisibleCount);
    }
    _onLogMobileListScroll(el) {
        if (this.state.logMobileVisibleCount >= this.logFiltered.length) return;
        const nearBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 150;
        if (nearBottom) {
            this.state.logMobileVisibleCount = Math.min(
                this.state.logMobileVisibleCount + MOBILE_PAGE_CHUNK,
                this.logFiltered.length
            );
        }
    }
    get logPageNums() {
        const t = this.logTotalPages, p = this.state.logPage;
        const s = Math.max(1, Math.min(p - 2, t - 4));
        const e = Math.min(t, s + 4);
        const a = [];
        for (let i = s; i <= e; i++) a.push(i);
        return a;
    }

    onLogFilter(ev)       { this.state.logKeyword = ev.target.value; this.state.logPage = 1; }
    onLogSort()           { this.state.logSortAsc = !this.state.logSortAsc; }

    /* ── Group / vehicle searchable dropdowns ─────────────────── */
    get selectedLogGroupLabel() {
        if (!this.state.logFilterGroup) return "All Groups";
        const g = this.state.logGroups.find(g => String(g.id) === String(this.state.logFilterGroup));
        return g ? g.name : "All Groups";
    }
    get selectedLogVehicleLabel() {
        if (!this.state.logFilterVehicle) return "All assets";
        const v = this.state.logVehicles.find(v => String(v.id) === String(this.state.logFilterVehicle));
        return v ? v.name : "All assets";
    }
    get filteredLogGroupOptions() {
        const kw = (this.state.logGroupSearchText || "").toLowerCase().trim();
        let list = this.state.logGroups;
        if (kw) list = list.filter(g => (g.name || "").toLowerCase().includes(kw));
        return list;
    }
    onToggleLogGroupDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showLogVehicleDropdown = false;
        this.state.showLogGroupDropdown = !this.state.showLogGroupDropdown;
        this.state.logGroupSearchText = "";
    }
    onToggleLogVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showLogGroupDropdown = false;
        this.state.showLogVehicleDropdown = !this.state.showLogVehicleDropdown;
        this.state.logVehicleSearchText = "";
    }
    onLogGroupSearchInput(ev) { this.state.logGroupSearchText = ev.target.value; }
    onLogVehicleSearchInput(ev) { this.state.logVehicleSearchText = ev.target.value; }
    onClearLogGroupSearch() { this.state.logGroupSearchText = ""; }
    onClearLogVehicleSearch() { this.state.logVehicleSearchText = ""; }
    get filteredLogVehicles() {
        const kw = (this.state.logVehicleSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.logVehicles;
        return this.state.logVehicles.filter(v => (v.name || "").toLowerCase().includes(kw));
    }
    isLogGroupSelected(id)   { return String(this.state.logFilterGroup) === String(id); }
    isLogVehicleSelected(id) { return String(this.state.logFilterVehicle) === String(id); }
    vehicleStatusMeta(v) { return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active; }
    onSelectLogGroup(id) {
        this.state.logFilterGroup = id;
        this.state.logFilterVehicle = "";
        this.state.logPage = 1;
        this.state.showLogGroupDropdown = false;
    }
    onSelectLogVehicle(id) {
        this.state.logFilterVehicle = id;
        this.state.logPage = 1;
        this.state.showLogVehicleDropdown = false;
    }
    gotoLogPage(p)        { this.state.logPage = Math.max(1, Math.min(p, this.logTotalPages)); }
    onLogPageSize(ev)     { this.state.logPageSize = parseInt(ev.target.value) || 10; this.state.logPage = 1; }

    /* ── Service Tasks — mobile vehicle filter bar ────────────── */
    onToggleTasksVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showTasksVehicleDropdown = !this.state.showTasksVehicleDropdown;
        this.state.tasksVehicleSearchText = "";
    }
    onTasksVehicleSearchInput(ev) { this.state.tasksVehicleSearchText = ev.target.value; }
    onClearTasksVehicleSearch() { this.state.tasksVehicleSearchText = ""; }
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
    get filteredTasksVehicles() {
        const kw = (this.state.tasksVehicleSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.logVehicles;
        return this.state.logVehicles.filter(v => (v.name || "").toLowerCase().includes(kw));
    }
    get selectedTasksVehicleLabel() {
        if (!this.state.tasksVehicleFilter) return "All assets";
        const v = this.state.logVehicles.find(v => String(v.id) === String(this.state.tasksVehicleFilter));
        return v ? v.name : "All assets";
    }
    onSelectTasksVehicle(id) {
        this.state.tasksVehicleFilter = id;
        this.state.showTasksVehicleDropdown = false;
    }
    isTasksVehicleSelected(id) { return String(this.state.tasksVehicleFilter) === String(id); }

    /* ── Service Log row selection ────────────────────────────── */
    get hasLogSelection() { return this.state.logSelectedIds.length > 0; }
    get isAllLogPagedSelected() {
        return this.logPaged.length > 0 && this.logPaged.every(s => this.state.logSelectedIds.includes(s.id));
    }
    isLogRowSelected(id) { return this.state.logSelectedIds.includes(id); }
    onToggleLogSelectAll(ev) {
        const checked = ev.target.checked;
        const pagedIds = this.logPaged.map(s => s.id);
        if (checked) {
            const ids = new Set(this.state.logSelectedIds);
            pagedIds.forEach(id => ids.add(id));
            this.state.logSelectedIds = Array.from(ids);
        } else {
            const pagedSet = new Set(pagedIds);
            this.state.logSelectedIds = this.state.logSelectedIds.filter(id => !pagedSet.has(id));
        }
    }
    onToggleLogRowSelect(id, ev) {
        const checked = ev.target.checked;
        if (checked) {
            if (!this.state.logSelectedIds.includes(id)) this.state.logSelectedIds.push(id);
        } else {
            this.state.logSelectedIds = this.state.logSelectedIds.filter(x => x !== id);
        }
    }
    onOpenDeleteSelectedLogConfirm()  { this.state.showDeleteSelectedLogConfirm = true; }
    onCloseDeleteSelectedLogConfirm() { this.state.showDeleteSelectedLogConfirm = false; }
    async onConfirmDeleteSelectedLog() {
        if (!this.state.logSelectedIds.length) { this.state.showDeleteSelectedLogConfirm = false; return; }
        await this.orm.unlink("simply.fleet.vehicle.service", this.state.logSelectedIds);
        this.state.logSelectedIds = [];
        this.state.showDeleteSelectedLogConfirm = false;
        await this._loadLog();
    }

    get logColumnDefs() { return LOG_COLUMN_DEFS; }
    get logVisibleColumnCount() {
        return 2 + LOG_COLUMN_DEFS.filter(c => this.state.logColumns[c.key]).length;
    }
    onToggleColumnsMenu() { this.state.showColumnsMenu = !this.state.showColumnsMenu; }
    onToggleColumn(key)   { this.state.logColumns[key] = !this.state.logColumns[key]; }

    /* ── Service Tasks getters ────────────────────────────────── */
    get tasksFiltered() {
        const kw = (this.state.tasksKeyword || "").toLowerCase().trim();
        let list = this.state.tasksList;
        if (this.state.tasksFilterCategory === "__none__") {
            list = list.filter(r => !r.category_id_val);
        } else if (this.state.tasksFilterCategory) {
            list = list.filter(r => String(r.category_id_val) === String(this.state.tasksFilterCategory));
        }
        if (kw) list = list.filter(r =>
            (r.name || "").toLowerCase().includes(kw) ||
            (r.category_name || "").toLowerCase().includes(kw) ||
            (r.vehicle_display || "").toLowerCase().includes(kw)
        );
        return this.state.tasksSortAsc ? list.slice().reverse() : list;
    }
    get tasksTotal()      { return this.tasksFiltered.length; }
    get tasksTotalPages() { return Math.max(1, Math.ceil(this.tasksTotal / this.state.tasksPageSize)); }
    get tasksIsFirstPage(){ return this.state.tasksPage <= 1; }
    get tasksIsLastPage() { return this.state.tasksPage >= this.tasksTotalPages; }
    get tasksFromRecord() { return this.tasksTotal ? (this.state.tasksPage - 1) * this.state.tasksPageSize + 1 : 0; }
    get tasksToRecord()   { return Math.min(this.state.tasksPage * this.state.tasksPageSize, this.tasksTotal); }
    get tasksPaged() {
        const s = (this.state.tasksPage - 1) * this.state.tasksPageSize;
        return this.tasksFiltered.slice(s, s + this.state.tasksPageSize);
    }
    get tasksPageNums() {
        const t = this.tasksTotalPages, p = this.state.tasksPage;
        const s = Math.max(1, Math.min(p - 2, t - 4));
        const e = Math.min(t, s + 4);
        const a = [];
        for (let i = s; i <= e; i++) a.push(i);
        return a;
    }

    onTasksFilter(ev)          { this.state.tasksKeyword = ev.target.value; this.state.tasksPage = 1; }
    onTasksFilterCategory(ev)  { this.state.tasksFilterCategory = ev.target.value; this.state.tasksPage = 1; }
    onTasksSort()              { this.state.tasksSortAsc = !this.state.tasksSortAsc; }
    gotoTasksPage(p)           { this.state.tasksPage = Math.max(1, Math.min(p, this.tasksTotalPages)); }
    onTasksPageSize(ev)        { this.state.tasksPageSize = parseInt(ev.target.value) || 10; this.state.tasksPage = 1; }

    /* ── Service Tasks row selection ──────────────────────────── */
    get hasTasksSelection() { return this.state.tasksSelectedIds.length > 0; }
    get isAllTasksPagedSelected() {
        return this.tasksPaged.length > 0 && this.tasksPaged.every(tk => this.state.tasksSelectedIds.includes(tk.id));
    }
    isTasksRowSelected(id) { return this.state.tasksSelectedIds.includes(id); }
    onToggleTasksSelectAll(ev) {
        const checked = ev.target.checked;
        const pagedIds = this.tasksPaged.map(tk => tk.id);
        if (checked) {
            const ids = new Set(this.state.tasksSelectedIds);
            pagedIds.forEach(id => ids.add(id));
            this.state.tasksSelectedIds = Array.from(ids);
        } else {
            const pagedSet = new Set(pagedIds);
            this.state.tasksSelectedIds = this.state.tasksSelectedIds.filter(id => !pagedSet.has(id));
        }
    }
    onToggleTasksRowSelect(id, ev) {
        const checked = ev.target.checked;
        if (checked) {
            if (!this.state.tasksSelectedIds.includes(id)) this.state.tasksSelectedIds.push(id);
        } else {
            this.state.tasksSelectedIds = this.state.tasksSelectedIds.filter(x => x !== id);
        }
    }
    onOpenDeleteSelectedTasksConfirm()  { this.state.showDeleteSelectedTasksConfirm = true; }
    onCloseDeleteSelectedTasksConfirm() { this.state.showDeleteSelectedTasksConfirm = false; }
    async onConfirmDeleteSelectedTasks() {
        if (!this.state.tasksSelectedIds.length) { this.state.showDeleteSelectedTasksConfirm = false; return; }
        await this.orm.unlink("simply.fleet.service.task", this.state.tasksSelectedIds);
        this.state.tasksSelectedIds = [];
        this.state.showDeleteSelectedTasksConfirm = false;
        await this._loadTasks();
    }

    /* ── CRUD ──────────────────────────────────────────────────── */
    async onAddService() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_service_form", params: {} });
    }
    async onEditService(id, ev) {
        if (ev) ev.stopPropagation();
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_service_form", params: { resId: id } });
    }
    async onSelectLogRow(id) {
        if (this.state.logSelectedId === id) {
            this.onCloseLogDetail();
            return;
        }
        this.state.logSelectedId = id;
        const [rec] = await this.orm.read("simply.fleet.vehicle.service", [id], [
            "vehicle_id", "service_date", "service_time", "odometer_at_service",
            "service_line_ids", "discount", "tax_amount", "grand_total",
            "parts_total", "labor_total", "currency_id",
            "transaction_type", "serviced_by_id", "notes", "attachment_ids",
        ]);
        const currencyName = Array.isArray(rec.currency_id) ? rec.currency_id[1] : "INR";

        let lines = [];
        if (rec.service_line_ids && rec.service_line_ids.length) {
            const lineRecs = await this.orm.read("simply.fleet.vehicle.service.line", rec.service_line_ids, ["task_id", "parts_cost", "labor_cost", "total_cost"]);
            lines = lineRecs.map(l => ({
                id: l.id,
                name: Array.isArray(l.task_id) ? l.task_id[1] : "-",
                parts_display: this._formatNum(l.parts_cost),
                labor_display: this._formatNum(l.labor_cost),
                total_display: this._formatNum(l.total_cost),
            }));
        }

        let attachments = [];
        if (rec.attachment_ids && rec.attachment_ids.length) {
            const attRecs = await this.orm.read("ir.attachment", rec.attachment_ids, ["name"]);
            attachments = attRecs.map(a => ({
                id: a.id,
                name: a.name,
                url: `/web/content/${a.id}?download=true`,
                thumbUrl: `/web/image/${a.id}`,
            }));
        }

        const txType = TRANSACTION_TYPES.find(t => t.value === rec.transaction_type);
        this.state.logDetail = {
            id,
            vehicle_name: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[1] : "-",
            date_display: this._formatDate(rec.service_date),
            time_display: this._timeWithSeconds(rec.service_time),
            odo_display: rec.odometer_at_service ? (rec.odometer_at_service.toLocaleString("en-IN") + " Km") : "-",
            lines,
            parts_total_display: this._formatNum(rec.parts_total),
            labor_total_display: this._formatNum(rec.labor_total),
            total_display: this._formatNum((rec.parts_total || 0) + (rec.labor_total || 0)),
            discount_display: rec.discount ? this._formatNum(rec.discount) : "-",
            tax_display: rec.tax_amount ? this._formatNum(rec.tax_amount) : "-",
            grand_total_display: this._formatMoney(rec.grand_total || 0, currencyName),
            transaction_type_label: txType ? txType.label : "-",
            serviced_by_name: Array.isArray(rec.serviced_by_id) ? rec.serviced_by_id[1] : "-",
            notes: rec.notes || "",
            attachments,
        };
    }
    onOpenAttachment(att) {
        this.state.imageViewer = { name: att.name, src: att.thumbUrl, downloadUrl: att.url, zoom: 1, rotate: 0 };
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
    onCloseLogDetail() {
        this.state.logDetail = null;
        this.state.logSelectedId = false;
    }
    onOpenDeleteConfirm() {
        if (!this.state.logDetail) return;
        this.state.showDeleteConfirm = true;
    }
    onCloseDeleteConfirm() {
        this.state.showDeleteConfirm = false;
    }
    async onConfirmDeleteLogDetail() {
        if (!this.state.logDetail) return;
        await this.orm.unlink("simply.fleet.vehicle.service", [this.state.logDetail.id]);
        this.state.showDeleteConfirm = false;
        this.state.logDetail = null;
        this.state.logSelectedId = false;
        await this._loadLog();
    }
    async onAddTask() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_service_form", params: { standaloneTask: true } });
    }
    async onEditTask(id, ev) {
        if (ev) ev.stopPropagation();
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_service_form", params: { standaloneTask: true, taskId: id } });
    }
    onToggleTaskKebab(id, ev) {
        if (this.state.tasksKebabOpenId === id) {
            this.state.tasksKebabOpenId = false;
            return;
        }
        const rect = ev.currentTarget.getBoundingClientRect();
        const menuWidth = 130;
        this.state.tasksKebabPos = {
            top: rect.bottom + 4,
            left: Math.max(4, rect.right - menuWidth),
        };
        this.state.tasksKebabOpenId = id;
    }
    onOpenTaskDeleteConfirm(id) {
        this.state.taskToDeleteId = id;
        this.state.showTaskDeleteConfirm = true;
    }
    onCloseTaskDeleteConfirm() {
        this.state.showTaskDeleteConfirm = false;
        this.state.taskToDeleteId = false;
    }
    async onConfirmDeleteTask() {
        if (!this.state.taskToDeleteId) return;
        await this.orm.unlink("simply.fleet.service.task", [this.state.taskToDeleteId]);
        this.state.showTaskDeleteConfirm = false;
        this.state.taskToDeleteId = false;
        await this._loadTasks();
    }
}

registry.category("actions").add("sf_service_shell", SfServiceShellView);
