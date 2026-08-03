/** @odoo-module **/

import { Component, useState, useRef, onMounted, onPatched, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Content-only page for Trips.
   The persistent sidebar + top bar are injected once, globally, by
   inspection_ui.js (buildSFSidebar/ensureSFSidebar) — this component must
   NOT render its own copy or the two collide. Only the box below the
   Odoo navbar changes when navigating here. Structurally mirrors
   sf_fillup_shell.js. */

const STATUS_META = {
    draft:       { label: "Scheduled", cls: "sf-dd-status-inactive" },
    in_progress: { label: "Ongoing",   cls: "sf-dd-status-maintenance" },
    completed:   { label: "Completed", cls: "sf-dd-status-active" },
    cancelled:   { label: "Cancelled", cls: "sf-dd-status-inactive" },
};

/* Vehicle status badge shown in the vehicle dropdown — driven by
   simply.fleet.vehicle.state, not the archive (active) flag. */
const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};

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
            <input class="sf-finput" type="text"
                   placeholder="Filter By Keyword"
                   t-att-value="state.keyword"
                   t-on-input="onFilter"/>
            <div class="sf-dd-wrap">
                <button type="button" class="sf-fselect sf-dd-toggle" t-on-click="onToggleGroupDropdown">
                    <span><t t-esc="selectedGroupLabel"/></span>
                </button>
                <t t-if="state.showGroupDropdown">
                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                        <div class="sf-dd-search">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                            <input type="text" t-att-value="state.groupSearchText" t-on-input="onGroupSearchInput" placeholder="Search" autofocus="autofocus"/>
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
                <button type="button" class="sf-fselect sf-dd-toggle" t-on-click="onToggleVehicleDropdown">
                    <span><t t-esc="selectedVehicleLabel"/></span>
                </button>
                <t t-if="state.showVehicleDropdown">
                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                        <div class="sf-dd-list">
                            <div class="sf-dd-item" t-att-class="!state.filterVehicle ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicle('')">Search vehicles</div>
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
                        <div class="sf-dd-list">
                            <div class="sf-dd-item" t-att-class="!state.filterStatus ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectStatus('')">All Status</div>
                            <t t-foreach="statusOptions" t-as="s" t-key="s.value">
                                <div class="sf-dd-item" t-att-class="state.filterStatus === s.value ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectStatus(s.value)"><t t-esc="s.label"/></div>
                            </t>
                        </div>
                    </div>
                </t>
            </div>
            <button class="sf-morefilter-btn" t-on-click="onOpenMoreFilters">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line></svg>
                More Filters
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
                <div class="sf-stat-value">-</div>
            </div>
            <div class="sf-stat-card">
                <div class="sf-stat-label">Expense Cost</div>
                <div class="sf-stat-value">-</div>
            </div>
            <div class="sf-stat-card">
                <div class="sf-stat-label">Trip Income</div>
                <div class="sf-stat-value">-</div>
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
                        <col style="width:110px"/>
                        <col style="width:170px"/>
                        <col style="width:150px"/>
                        <col style="width:170px"/>
                        <col style="width:150px"/>
                        <col style="width:110px"/>
                        <col style="width:110px"/>
                        <col style="width:150px"/>
                    </colgroup>
                    <thead>
                        <tr class="sf-col-row">
                            <th class="sf-th-chk"><input type="checkbox" t-ref="selectAllChk" t-att-checked="isAllPagedSelected" t-on-change="onToggleSelectAll"/></th>
                            <th class="sf-th-veh">Vehicle</th>
                            <th class="sf-th-station">Status</th>
                            <th class="sf-th-date" style="cursor:pointer;" t-on-click="onSort">
                                Departure Date and Time
                                <t t-if="state.sortAsc"> &#8743;</t>
                                <t t-if="!state.sortAsc"> &#8744;</t>
                            </th>
                            <th class="sf-th-station">Departure Location</th>
                            <th class="sf-th-date">Arrival Date and Time</th>
                            <th class="sf-th-station">Arrival Location</th>
                            <th class="sf-th-odo">Trip Distance</th>
                            <th class="sf-th-odo">Trip Duration</th>
                            <th class="sf-th-station">Trip By</th>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="paged.length === 0">
                            <tr>
                                <td colspan="10">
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
                                <td class="sf-td-station">
                                    <span t-att-class="'sf-dd-status ' + this.statusMeta(r.status).cls"><t t-esc="this.statusMeta(r.status).label"/></span>
                                </td>
                                <td class="sf-td-date"><t t-esc="r.departure_display"/></td>
                                <td class="sf-td-station"><t t-esc="r.departure_location || '-'"/></td>
                                <td class="sf-td-date"><t t-esc="r.arrival_display"/></td>
                                <td class="sf-td-station"><t t-esc="r.arrival_location || '-'"/></td>
                                <td class="sf-td-odo"><t t-esc="r.distance_display"/></td>
                                <td class="sf-td-odo"><t t-esc="r.duration_display"/></td>
                                <td class="sf-td-station"><t t-esc="r.driver_name"/></td>
                            </tr>
                        </t>
                    </tbody>
                </table>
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
                <div class="sf-log-detail-veh">
                    <span class="sf-asset-avatar sf-log-detail-avatar">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                    </span>
                    <a class="sf-log-detail-veh-link" t-on-click="() => this.onEditTrip(state.detail.id)"><t t-esc="state.detail.vehicle_name"/></a>
                </div>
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
            <div class="sf-log-detail-body">
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Status</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.status_label"/></div>
                    </div>
                </div>
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Departure</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.departure_display"/></div>
                    </div>
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Departure Location</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.departure_location || '-'"/></div>
                    </div>
                </div>
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Arrival</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.arrival_display"/></div>
                    </div>
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Arrival Location</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.arrival_location || '-'"/></div>
                    </div>
                </div>
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Trip Distance</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.distance_display"/></div>
                    </div>
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Trip Duration</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.duration_display"/></div>
                    </div>
                </div>
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Trip By</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.driver_name"/></div>
                    </div>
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
                    <div class="sf-mf-panel" style="width:100%;">
                        <div class="sf-mf-panel-hdr">
                            <span class="sf-mf-panel-title">Departure Date</span>
                            <button class="sf-mf-clear-link" t-on-click="onClearMoreFilters">Clear</button>
                        </div>
                        <input class="sf-mf-input" type="date" t-att-value="state.mf.dateFrom" t-on-change="onMfDateFrom"/>
                        <input class="sf-mf-input" type="date" t-att-value="state.mf.dateTo" t-on-change="onMfDateTo"/>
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

</div>`;

    setup() {
        this.orm    = useService("orm");
        this.action = useService("action");
        this.selectAllRef = useRef("selectAllChk");
        useExternalListener(window, "click", (ev) => this.onGlobalDropdownClick(ev));

        this.state = useState({
            loading: true,
            trips: [],
            groups: [],
            vehicles: [],
            keyword: "",
            filterGroup: "",
            filterVehicle: "",
            filterStatus: "",
            page: 1,
            pageSize: 10,
            sortAsc: false,
            selectedIds: [],
            showDeleteSelectedConfirm: false,
            detailSelectedId: false,
            detail: null,
            showDeleteConfirm: false,

            showGroupDropdown: false,
            showVehicleDropdown: false,
            showStatusDropdown: false,
            groupSearchText: "",

            showMoreFilters: false,
            mf: { dateFrom: "", dateTo: "" },
        });

        onMounted(async () => {
            this._syncSelectAllIndeterminate();
            await this._load();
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
                     "driver_id", "notes"],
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
                distance_display: r.trip_distance ? (r.trip_distance.toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " Km") : "-",
                duration_display: r.trip_duration ? (r.trip_duration.toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " hrs") : "-",
            }));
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
        if (this.state.filterStatus) list = list.filter(r => r.status === this.state.filterStatus);
        if (kw) list = list.filter(r => (r.vehicle_name || "").toLowerCase().includes(kw));
        if (this.state.mf.dateFrom) list = list.filter(r => r.date_iso && r.date_iso >= this.state.mf.dateFrom);
        if (this.state.mf.dateTo) list = list.filter(r => r.date_iso && r.date_iso <= this.state.mf.dateTo);
        return this.state.sortAsc ? list.slice().reverse() : list;
    }

    get stats() {
        const list = this.filtered;
        const distance = list.reduce((s, r) => s + (r.trip_distance || 0), 0);
        const duration = list.reduce((s, r) => s + (r.trip_duration || 0), 0);
        return {
            distance: distance ? (distance.toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " Km") : "-",
            duration: duration ? (duration.toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " hrs") : "-",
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
        if (!this.state.filterVehicle) return "Search vehicles";
        const v = this.state.vehicles.find(v => String(v.id) === String(this.state.filterVehicle));
        return v ? v.name : "Search vehicles";
    }
    get selectedStatusLabel() {
        if (!this.state.filterStatus) return "Status";
        return this.statusMeta(this.state.filterStatus).label;
    }
    get filteredGroupOptions() {
        const kw = (this.state.groupSearchText || "").toLowerCase().trim();
        let list = this.state.groups;
        if (kw) list = list.filter(g => (g.name || "").toLowerCase().includes(kw));
        return list;
    }
    onToggleGroupDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleDropdown = false;
        this.state.showStatusDropdown = false;
        this.state.showGroupDropdown = !this.state.showGroupDropdown;
        this.state.groupSearchText = "";
    }
    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showGroupDropdown = false;
        this.state.showStatusDropdown = false;
        this.state.showVehicleDropdown = !this.state.showVehicleDropdown;
    }
    onToggleStatusDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showGroupDropdown = false;
        this.state.showVehicleDropdown = false;
        this.state.showStatusDropdown = !this.state.showStatusDropdown;
    }
    onGroupSearchInput(ev)   { this.state.groupSearchText = ev.target.value; }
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
    onSelectStatus(value) {
        this.state.filterStatus = value;
        this.state.page = 1;
        this.state.showStatusDropdown = false;
    }
    onGlobalDropdownClick(ev) {
        if (!ev.target.closest(".sf-dd-wrap")) {
            this.state.showGroupDropdown = false;
            this.state.showVehicleDropdown = false;
            this.state.showStatusDropdown = false;
        }
    }

    /* ── More Filters ─────────────────────────────────────────── */
    onOpenMoreFilters()  { this.state.showMoreFilters = true; }
    onCloseMoreFilters() { this.state.showMoreFilters = false; }
    onMfDateFrom(ev) { this.state.mf.dateFrom = ev.target.value; this.state.page = 1; }
    onMfDateTo(ev)   { this.state.mf.dateTo = ev.target.value; this.state.page = 1; }
    onClearMoreFilters() { this.state.mf.dateFrom = ""; this.state.mf.dateTo = ""; this.state.page = 1; }

    /* ── CRUD ─────────────────────────────────────────────────── */
    async onAddTrip() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_trip_form", params: {} });
    }
    async onEditTrip(id, ev) {
        if (ev) ev.stopPropagation();
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_trip_form", params: { resId: id } });
    }

    async onSelectRow(id) {
        this.state.detailSelectedId = id;
        const [rec] = await this.orm.read("simply.fleet.trip", [id], [
            "vehicle_id", "status", "departure_datetime", "departure_location",
            "arrival_datetime", "arrival_location", "trip_distance", "trip_duration",
            "driver_id", "notes",
        ]);

        this.state.detail = {
            id,
            vehicle_name: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[1] : "-",
            status_label: this.statusMeta(rec.status).label,
            departure_display: this._formatDateTime(rec.departure_datetime),
            departure_location: rec.departure_location,
            arrival_display: this._formatDateTime(rec.arrival_datetime),
            arrival_location: rec.arrival_location,
            distance_display: rec.trip_distance ? (rec.trip_distance.toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " Km") : "-",
            duration_display: rec.trip_duration ? (rec.trip_duration.toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " hrs") : "-",
            driver_name: Array.isArray(rec.driver_id) ? rec.driver_id[1] : "-",
            notes: rec.notes || "",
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
        await this.orm.unlink("simply.fleet.trip", [this.state.detail.id]);
        this.state.showDeleteConfirm = false;
        this.state.detail = null;
        this.state.detailSelectedId = false;
        await this._load();
    }
}

registry.category("actions").add("sf_trip_shell", SfTripShellView);
