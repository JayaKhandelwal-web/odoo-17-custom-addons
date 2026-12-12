/** @odoo-module **/

import { Component, useState, useRef, onMounted, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Content-only page for Daily Timesheet.
   The persistent sidebar + top bar are injected once, globally, by
   inspection_ui.js (buildSFSidebar/ensureSFSidebar) — this component must
   NOT render its own copy or the two collide. Only the box below the
   Odoo navbar changes when navigating here. Kept deliberately simple
   (keyword filter + date-range dropdown only) to match the reference
   app's Daily Timesheet list, which has no group/vehicle/status filters. */

const SF_CAL_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function sfCalYearOptions(centerYear) {
    const years = [];
    for (let y = centerYear - 5; y <= centerYear + 10; y++) years.push(y);
    return years;
}

const DATE_PRESETS = [
    { value: "all", label: "All Time" },
    { value: "today", label: "Today" },
    { value: "yesterday", label: "Yesterday" },
    { value: "last7", label: "Last 7 Days" },
    { value: "last30", label: "Last 30 Days" },
    { value: "last90", label: "Last 90 Days" },
    { value: "thisMonth", label: "This Month" },
    { value: "thisYear", label: "This Year" },
    { value: "custom", label: "Custom" },
];

class SfTimesheetShellView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_timesheet_shell_root">

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Daily Timesheet</span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-add-btn" t-on-click="onAddTimesheet">Add Timesheet</button>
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
                <button type="button" class="sf-fselect sf-dd-toggle" t-on-click="onToggleDateDropdown">
                    <span><t t-esc="selectedDateRangeLabel"/></span>
                </button>
                <t t-if="state.showDateDropdown">
                    <div class="sf-dd-panel sf-daterange-panel" t-on-click.stop="() => {}">
                        <div class="sf-daterange-body">
                            <div class="sf-daterange-nav">
                                <t t-foreach="datePresets" t-as="d" t-key="d.value">
                                    <div class="sf-daterange-nav-item" t-att-class="d.value === state.drPreset ? 'sf-daterange-nav-item-active' : ''" t-on-click="() => this.onSelectDatePreset(d.value)"><t t-esc="d.label"/></div>
                                </t>
                            </div>
                            <div class="sf-daterange-fields">
                                <div class="sf-daterange-field">
                                    <div class="sf-daterange-field-label">from</div>
                                    <div class="sf-cal-wrap">
                                        <button type="button" class="sf-mf-input sf-cal-toggle" t-on-click="(ev) => this.onToggleFilterCalendar('drFrom', ev)">
                                            <span t-att-class="state.drFrom ? '' : 'sf-cal-placeholder'"><t t-esc="filterDateDisplay('drFrom') || 'dd-mm-yyyy'"/></span>
                                            <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                        </button>
                                        <t t-if="state.openCalendarField === 'drFrom'">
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
                                                                t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.drFrom ? ' sf-cal-day-selected' : '')"
                                                                t-att-disabled="c.muted"
                                                                t-on-click="() => this.onSelectFilterDate('drFrom', c.iso)">
                                                            <t t-esc="c.day"/>
                                                        </button>
                                                    </t>
                                                </div>
                                            </div>
                                        </t>
                                    </div>
                                </div>
                                <div class="sf-daterange-field">
                                    <div class="sf-daterange-field-label">to</div>
                                    <div class="sf-cal-wrap">
                                        <button type="button" class="sf-mf-input sf-cal-toggle" t-on-click="(ev) => this.onToggleFilterCalendar('drTo', ev)">
                                            <span t-att-class="state.drTo ? '' : 'sf-cal-placeholder'"><t t-esc="filterDateDisplay('drTo') || 'dd-mm-yyyy'"/></span>
                                            <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                        </button>
                                        <t t-if="state.openCalendarField === 'drTo'">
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
                                                                t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.drTo ? ' sf-cal-day-selected' : '')"
                                                                t-att-disabled="c.muted"
                                                                t-on-click="() => this.onSelectFilterDate('drTo', c.iso)">
                                                            <t t-esc="c.day"/>
                                                        </button>
                                                    </t>
                                                </div>
                                            </div>
                                        </t>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div class="sf-daterange-footer">
                            <button class="sf-daterange-apply-btn" t-on-click="onApplyDateRange">Apply</button>
                        </div>
                    </div>
                </t>
            </div>
            <div class="sf-more-menu-wrap">
                <button class="sf-morebtn" t-on-click.stop="onToggleMoreMenu">&#8942;</button>
                <t t-if="state.showMoreMenu">
                    <div class="sf-more-menu" t-on-click.stop="() => {}">
                        <button class="sf-more-menu-item" t-on-click="onExportPdf">Export PDF</button>
                        <button class="sf-more-menu-item" t-on-click="onExportCsv">Export CSV</button>
                    </div>
                </t>
            </div>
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
                        <col style="width:200px"/>
                        <col style="width:200px"/>
                        <col/>
                        <col style="width:60px"/>
                    </colgroup>
                    <thead>
                        <tr class="sf-col-row">
                            <th class="sf-th-chk"><input type="checkbox" t-ref="selectAllChk" t-att-checked="isAllPagedSelected" t-on-change="onToggleSelectAll"/></th>
                            <th class="sf-th-station" style="cursor:pointer;" t-on-click="() => this.onSort('name')">
                                Name
                                <t t-if="state.sortKey === 'name'"><t t-if="state.sortAsc"> &#8743;</t><t t-else=""> &#8744;</t></t>
                            </th>
                            <th class="sf-th-veh" style="cursor:pointer;" t-on-click="() => this.onSort('vehicle')">
                                Vehicle
                                <t t-if="state.sortKey === 'vehicle'"><t t-if="state.sortAsc"> &#8743;</t><t t-else=""> &#8744;</t></t>
                            </th>
                            <th class="sf-th-date" style="cursor:pointer;" t-on-click="() => this.onSort('date')">
                                Date
                                <t t-if="state.sortKey === 'date'"><t t-if="state.sortAsc"> &#8743;</t><t t-else=""> &#8744;</t></t>
                            </th>
                            <th class="sf-th-actions"></th>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="paged.length === 0">
                            <tr>
                                <td colspan="5">
                                    <div style="text-align:center;padding:48px 0;font-weight:600;color:#333;">No Records</div>
                                </td>
                            </tr>
                        </t>
                        <t t-foreach="paged" t-as="r" t-key="r.id">
                            <tr class="sf-row">
                                <td class="sf-td-chk">
                                    <input type="checkbox" t-att-checked="isRowSelected(r.id)" t-on-click.stop="() => {}" t-on-change="(ev) => this.onToggleRowSelect(r.id, ev)"/>
                                </td>
                                <td class="sf-td-station">
                                    <div class="sf-asset-cell">
                                        <span class="sf-ts-initial"><t t-esc="(r.employee_name || '-').charAt(0).toUpperCase()"/></span>
                                        <t t-esc="r.employee_name"/>
                                    </div>
                                </td>
                                <td class="sf-td-veh">
                                    <div class="sf-asset-cell">
                                        <span class="sf-asset-avatar">
                                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                                        </span>
                                        <t t-esc="r.vehicle_name || '-'"/>
                                    </div>
                                </td>
                                <td class="sf-td-date"><t t-esc="r.date_display"/></td>
                                <td class="sf-td-actions">
                                    <div class="sf-row-menu-wrap">
                                        <button type="button" class="sf-row-menu-btn" t-on-click.stop="() => this.onToggleRowMenu(r.id)">&#8942;</button>
                                        <t t-if="state.rowMenuId === r.id">
                                            <div class="sf-more-menu sf-row-menu" t-on-click.stop="() => {}">
                                                <button class="sf-more-menu-item" t-on-click="() => this.onViewDocument(r)">View Document</button>
                                                <button class="sf-more-menu-item" t-on-click="() => this.onRowDelete(r.id)">Delete</button>
                                            </div>
                                        </t>
                                    </div>
                                </td>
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
                    Are you sure you want to delete this record?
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
                    Are you sure you want to delete this record?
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
        this.notification = useService("notification");
        this.selectAllRef = useRef("selectAllChk");
        useExternalListener(window, "click", (ev) => this.onGlobalDropdownClick(ev));

        this.state = useState({
            loading: true,
            openCalendarField: null,
            filterCalendarMonth: new Date(),
            entries: [],
            keyword: "",
            showDateDropdown: false,
            /* Committed (applied) date filter */
            datePreset: "last7",
            dateFrom: "",
            dateTo: "",
            /* Draft copy the dropdown edits; only copied into the committed
               fields above when Apply is clicked. */
            drPreset: "last7",
            drFrom: "",
            drTo: "",
            page: 1,
            pageSize: 10,
            sortKey: 'date',
            sortAsc: false,
            selectedIds: [],
            showDeleteSelectedConfirm: false,

            showMoreMenu: false,
            rowMenuId: false,
            deleteTargetId: false,
            showDeleteConfirm: false,
            imageViewer: null,
        });

        const initRange = this._presetRange("last7");
        this.state.dateFrom = this.state.drFrom = initRange.from;
        this.state.dateTo = this.state.drTo = initRange.to;

        onMounted(async () => { await this._load(); });
    }

    /* ── Data loading ─────────────────────────────────────────── */
    async _load() {
        this.state.loading = true;
        try {
            const records = await this.orm.searchRead(
                "simply.fleet.daily.timesheet",
                [],
                ["id", "employee_id", "vehicle_id", "date", "time", "attachment_ids"],
                { order: "date desc, id desc", limit: 0 }
            );
            this.state.entries = records.map(r => ({
                ...r,
                employee_name: Array.isArray(r.employee_id) ? r.employee_id[1] : "-",
                vehicle_name: Array.isArray(r.vehicle_id) ? r.vehicle_id[1] : "-",
                date_display: this._formatDate(r.date),
            }));
        } catch (e) { console.error("[SF Daily Timesheet]", e); }
        this.state.loading = false;
    }

    _formatTime(timeStr) {
        if (!timeStr) return "-";
        const [h, m] = timeStr.split(":").map(Number);
        if (isNaN(h) || isNaN(m)) return "-";
        const d = new Date(); d.setHours(h, m, 0, 0);
        return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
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
        if (kw) {
            list = list.filter(r =>
                (r.employee_name || "").toLowerCase().includes(kw) ||
                (r.vehicle_name || "").toLowerCase().includes(kw)
            );
        }
        list = this._applyDateRange(list);
        const key = this.state.sortKey;
        if (key === 'name' || key === 'vehicle') {
            const field = key === 'name' ? 'employee_name' : 'vehicle_name';
            const dir = this.state.sortAsc ? 1 : -1;
            return list.slice().sort((a, b) => dir * (a[field] || "").localeCompare(b[field] || "", undefined, { sensitivity: "base", numeric: true }));
        }
        return this.state.sortAsc ? list.slice().reverse() : list;
    }

    _applyDateRange(list) {
        const { dateFrom, dateTo } = this.state;
        if (dateFrom) list = list.filter(r => r.date && r.date >= dateFrom);
        if (dateTo) list = list.filter(r => r.date && r.date <= dateTo);
        return list;
    }

    /* Inclusive day-count windows (e.g. "Last 7 Days" = today and the 6
       days before it), matching the reference app's own date math. */
    _presetRange(preset) {
        const today = new Date();
        const toIso = (d) => d.toISOString().slice(0, 10);
        const daysAgo = (n) => { const d = new Date(today); d.setDate(today.getDate() - n); return d; };
        if (preset === "today") return { from: toIso(today), to: toIso(today) };
        if (preset === "yesterday") { const y = daysAgo(1); return { from: toIso(y), to: toIso(y) }; }
        if (preset === "last7") return { from: toIso(daysAgo(6)), to: toIso(today) };
        if (preset === "last30") return { from: toIso(daysAgo(29)), to: toIso(today) };
        if (preset === "last90") return { from: toIso(daysAgo(89)), to: toIso(today) };
        if (preset === "thisMonth") return { from: toIso(new Date(today.getFullYear(), today.getMonth(), 1)), to: toIso(today) };
        if (preset === "thisYear") return { from: toIso(new Date(today.getFullYear(), 0, 1)), to: toIso(today) };
        if (preset === "all") return { from: "", to: "" };
        return null; // "custom" — leave from/to as the user typed them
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
    onSort(key) {
        if (this.state.sortKey === key) {
            this.state.sortAsc = !this.state.sortAsc;
        } else {
            this.state.sortKey = key;
            this.state.sortAsc = true;
        }
    }
    gotoPage(p)    { this.state.page = Math.max(1, Math.min(p, this.totalPages)); }
    onPageSize(ev) { this.state.pageSize = parseInt(ev.target.value) || 10; this.state.page = 1; }

    /* ── Date range dropdown ─────────────────────────────────────── */
    get datePresets() { return DATE_PRESETS; }
    get selectedDateRangeLabel() {
        const found = DATE_PRESETS.find(d => d.value === this.state.datePreset);
        return found ? found.label : "Last 7 Days";
    }
    onToggleDateDropdown(ev) {
        if (ev) ev.stopPropagation();
        if (!this.state.showDateDropdown) {
            /* Seed the draft from the last committed filter each time it opens. */
            this.state.drPreset = this.state.datePreset;
            this.state.drFrom = this.state.dateFrom;
            this.state.drTo = this.state.dateTo;
        }
        this.state.showDateDropdown = !this.state.showDateDropdown;
    }
    onSelectDatePreset(value) {
        this.state.drPreset = value;
        const range = this._presetRange(value);
        if (range) {
            this.state.drFrom = range.from;
            this.state.drTo = range.to;
        }
    }
    onApplyDateRange() {
        this.state.datePreset = this.state.drPreset;
        this.state.dateFrom = this.state.drFrom;
        this.state.dateTo = this.state.drTo;
        this.state.page = 1;
        this.state.showDateDropdown = false;
    }
    onGlobalDropdownClick(ev) {
        /* Closing without Apply discards the draft — reopening re-seeds it
           from the committed filter, so uncommitted edits never take effect. */
        if (!ev.target.closest(".sf-dd-wrap")) {
            this.state.showDateDropdown = false;
        }
        this.state.showMoreMenu = false;
        this.state.rowMenuId = false;
        if (!ev.target.closest(".sf-cal-wrap")) {
            this.state.openCalendarField = null;
        }
    }

    /* Custom calendar dropdown reused for the date-range picker's From/To
       fields — native <input type="date"> had a click-to-select reliability
       issue. fieldKey is the state property being edited ("drFrom"/"drTo"). */
    filterDateDisplay(fieldKey) {
        const v = this.state[fieldKey];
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
        const current = this.state[fieldKey];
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
        this.state[fieldKey] = iso;
        this.state.drPreset = "custom";
        this.state.openCalendarField = null;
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
        await this.orm.unlink("simply.fleet.daily.timesheet", this.state.selectedIds);
        this.state.selectedIds = [];
        this.state.showDeleteSelectedConfirm = false;
        await this._load();
    }

    /* ── Row menu (View Document / Delete) ────────────────────── */
    onToggleRowMenu(id) {
        this.state.showMoreMenu = false;
        this.state.rowMenuId = this.state.rowMenuId === id ? false : id;
    }
    async onViewDocument(row) {
        this.state.rowMenuId = false;
        const ids = row.attachment_ids || [];
        if (!ids.length) {
            this.notification.add("No document attached.", { type: "warning" });
            return;
        }
        const [att] = await this.orm.read("ir.attachment", [ids[0]], ["name", "mimetype"]);
        const url = `/web/content/${att.id}?download=true`;
        if ((att.mimetype || "").startsWith("image/")) {
            this.onOpenAttachment({ id: att.id, name: att.name, url, thumbUrl: `/web/image/${att.id}` });
        } else {
            window.open(`/web/content/${att.id}`, "_blank");
        }
    }
    onRowDelete(id) {
        this.state.rowMenuId = false;
        this.state.deleteTargetId = id;
        this.state.showDeleteConfirm = true;
    }

    /* ── Export ────────────────────────────────────────────────── */
    onToggleMoreMenu() {
        this.state.rowMenuId = false;
        this.state.showMoreMenu = !this.state.showMoreMenu;
    }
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
    async onExportCsv() {
        this.state.showMoreMenu = false;
        const text = await this.orm.call("simply.fleet.daily.timesheet", "sf_timesheet_export_csv",
            [this.filtered.map(r => r.id)]);
        this._download(new Blob([text], { type: "text/csv;charset=utf-8" }),
            `sf_daily_time_sheet_${this._todayStamp()}.csv`);
    }
    async onExportPdf() {
        this.state.showMoreMenu = false;
        const b64 = await this.orm.call("simply.fleet.daily.timesheet", "sf_timesheet_export_pdf",
            [this.filtered.map(r => r.id), new Date().toString()]);
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        this._download(new Blob([bytes], { type: "application/pdf" }),
            `sf_daily_time_sheet_${this._todayStamp()}.pdf`);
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
    onCloseDeleteConfirm() {
        this.state.showDeleteConfirm = false;
        this.state.deleteTargetId = false;
    }
    async onConfirmDeleteDetail() {
        const id = this.state.deleteTargetId;
        this.state.showDeleteConfirm = false;
        this.state.deleteTargetId = false;
        if (!id) return;
        await this.orm.unlink("simply.fleet.daily.timesheet", [id]);
        await this._load();
    }

    /* ── CRUD ─────────────────────────────────────────────────── */
    async onAddTimesheet() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_timesheet_form", params: {} });
    }
    async onEditTimesheet(id) {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_timesheet_form", params: { resId: id } });
    }
}

registry.category("actions").add("sf_timesheet_shell", SfTimesheetShellView);
