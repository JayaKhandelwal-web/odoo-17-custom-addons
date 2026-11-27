/** @odoo-module */

import { Component, onWillStart, onMounted, onPatched, onWillUnmount, useState, useRef, useExternalListener } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { loadJS } from "@web/core/assets";
import { NonInspectedDialog } from "./non_inspected_dialog";
import { AiInsightsPanel } from "./ai_insights_panel";
import { AiIntroModal } from "./ai_insights_intro";

const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf_dd_status_active" },
    maintenance: { label: "Out of Service", cls: "sf_dd_status_maintenance" },
    inactive: { label: "Inactive", cls: "sf_dd_status_inactive" },
};

const DATE_FILTER_OPTIONS = [
    { key: 'all_time', label: 'All Time' },
    { key: 'today', label: 'Today' },
    { key: 'yesterday', label: 'Yesterday' },
    { key: 'last_7_days', label: 'Last 7 Days' },
    { key: 'last_30_days', label: 'Last 30 Days' },
    { key: 'last_90_days', label: 'Last 90 Days' },
    { key: 'this_month', label: 'This Month' },
    { key: 'this_year', label: 'This Year' },
    { key: 'custom', label: 'Custom' },
];

const MOBILE_WIDGET_DEFS = [
    { key: 'tco', label: 'Total Cost of Ownership' },
    { key: 'expenses', label: 'Total Expenses' },
    { key: 'efficiency', label: 'Average Efficiency' },
    { key: 'missed_inspection', label: 'Missed Inspection Today' },
    { key: 'overdue_maintenance', label: 'Overdue Maintenance' },
    { key: 'overdue_renewals', label: 'Overdue Renewals' },
    { key: 'asset_out_of_service', label: 'Asset Out of Service' },
    { key: 'open_work_orders', label: 'Open Work Orders' },
    { key: 'vehicle_downtime', label: 'Vehicle Downtime' },
];
const RANGE_BUTTONS = [
    { key: 'last_7_days', label: 'Last 7D' },
    { key: 'last_30_days', label: 'Last 30D' },
    { key: 'last_90_days', label: 'Last 90D' },
    { key: 'this_year', label: 'YTD' },
    { key: 'custom', label: 'Custom' },
];

const CATEGORY_COLORS = {
    'Fuel & Consumption': '#0b66c3',
    'Vehicle Utilization': '#12a58a',
    'Total Cost of Ownership': '#6a4fc4',
    'Operating Costs': '#2aa1d6',
    'Inspections & Downtime': '#f08a5d',
    'Work Orders': '#d64545',
};

const MOBILE_WIDGET_STORAGE_KEY = 'sf_dashboard_mobile_widget_visibility';

export class FleetDashboard extends Component {
    setup() {
        this.orm = useService("orm");
        this.actionService = useService("action");
        this.dialog = useService("dialog");
        this.notification = useService("notification");

        this.state = useState({
            kpis: {},
            filters: { groups: [], vehicles: [], equipment: [] },
            assetTab: 'all',
            assetSearchText: '',
            statsTabs: {},
            activeTab: 'total',
            activeStatRow: 'cost',
            maintenanceReminders: { overdue: [], due_soon: [] },
            maintenanceTab: 'overdue',
            vehicleRenewals: { overdue: [], due_soon: [] },
            renewalsTab: 'overdue',
            missedInspections: { total_active: 0, missed_count: 0, rows: [] },
            dateFilter: 'last_90_days',
            groupFilter: 0,
            vehicleFilter: 0,
            showGroupDropdown: false,
            showVehicleDropdown: false,
            showDateDropdown: false,
            showConfigureWidgets: false,
            showQuickActions: false,
            widgetVisible: this._loadWidgetVisibility(),
            widgetOrder: this._loadWidgetOrder(),
            groupSearchText: '',
            pendingDateFilter: 'last_90_days',
            rangeFrom: '',
            rangeTo: '',
            isLoading: true,
            v2: {
                kpi: [], grid: [], kpiData: [], gridData: [], catalog: { kpi: [], grid: [] },
                showCustomize: false, draft: { kpi: [], grid: [] },
                search: '', kpiSearch: '', showKpiPicker: false, openCats: {},
            },
        });

        /* AI Insights: the store is loaded once and owned here (the 20 s poll
           never touches it); `ai` holds the open/intro UI flags. */
        this.aiStore = useState({ loaded: false, loading: false, error: false, data: null });
        this.ai = useState({ open: false, openSettings: false, intro: null });

        this.chartRef = useRef("statsChart");
        this.chartInstance = null;

        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf_v2_kpi_picker_wrap")) {
                this.state.v2.showKpiPicker = false;
            }
            if (!ev.target.closest(".sf_dd_wrap")) {
                this.state.showGroupDropdown = false;
                this.state.showVehicleDropdown = false;
                this.state.showDateDropdown = false;
            }
        });

        /* Mobile bottom-sheet drag handle — same drag-to-resize/dismiss
           behavior as .sf-dd-panel elsewhere (see sf_fillup_form.js). */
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
                this.state.showVehicleDropdown = false;
            }
        };

        /* Configure Widgets drag handle — the dragged row follows the pointer
           directly via a CSS transform (smooth, no re-render mid-drag), while
           the target drop slot is tracked separately using the *other* rows'
           positions. The actual state.widgetOrder reorder — which triggers a
           re-render and would otherwise make the row "jump" mid-drag — is
           only committed once, on pointerup. */
        this._cwDragMove = (ev) => {
            if (!this._cwDragKey || !this._cwDragRow) return;
            const dy = ev.clientY - this._cwDragStartY;
            this._cwDragRow.style.transform = `translateY(${dy}px)`;

            const rows = Array.from(this._cwDragListEl.querySelectorAll(".sf_mob_cw_row"));
            const otherRows = rows.filter((r) => r !== this._cwDragRow);
            let targetIndex = otherRows.length;
            for (let i = 0; i < otherRows.length; i++) {
                const rect = otherRows[i].getBoundingClientRect();
                if (ev.clientY < rect.top + rect.height / 2) {
                    targetIndex = i;
                    break;
                }
            }
            this._cwDragTargetIndex = targetIndex;
        };
        this._cwDragUp = () => {
            window.removeEventListener("pointermove", this._cwDragMove);
            window.removeEventListener("pointerup", this._cwDragUp);
            if (this._cwDragRow) {
                this._cwDragRow.classList.remove("sf_mob_cw_row_dragging");
                this._cwDragRow.style.transform = "";
            }
            if (this._cwDragKey && this._cwDragTargetIndex !== undefined) {
                const order = this.state.widgetOrder;
                const currentIndex = order.indexOf(this._cwDragKey);
                if (currentIndex !== -1) {
                    order.splice(currentIndex, 1);
                    order.splice(this._cwDragTargetIndex, 0, this._cwDragKey);
                }
            }
            this._cwDragKey = null;
            this._cwDragRow = null;
            this._cwDragListEl = null;
            this._cwDragTargetIndex = undefined;
        };

        onWillStart(async () => {
            /* the chart library and the data are independent - fetch them together */
            await Promise.all([loadJS("/web/static/lib/Chart/Chart.js"), this.fetchData()]);
            this.state.isLoading = false;
        });

        onPatched(() => this._renderV2Charts());

        onMounted(() => {
            this.renderChart();
            this._renderV2Charts();
            /* Auto-refresh so edits made in other modules (fuel logs, trips,
               services, expenses, etc.) show up here without a manual page
               reload. Also refetch immediately whenever the user comes back
               to this tab, since that's the moment it's most likely stale. */
            this._pollTimer = setInterval(() => this._refreshDashboard(), 20000);
            this._onWindowFocus = () => this._refreshDashboard();
            window.addEventListener("focus", this._onWindowFocus);
            /* Our mobile header duplicates Odoo's native top navbar (which
               already renders its own menu-toggle icon) — hide the native
               navbar only while this action is mounted. There's no menu
               access from this header at all (by design); the burger
               drawer isn't part of this mobile experience. */
            document.body.classList.add("sf_dashboard_mobile_active");
            this._loadAiIntro();
        });

        onWillUnmount(() => {
            this._aiUnmounted = true;
            this._destroyV2Charts();
            if (this.chartInstance) {
                this.chartInstance.destroy();
                this.chartInstance = null;
            }
            if (this._pollTimer) clearInterval(this._pollTimer);
            if (this._onWindowFocus) window.removeEventListener("focus", this._onWindowFocus);
            document.body.classList.remove("sf_dashboard_mobile_active");
        });
    }

    async _refreshDashboard() {
        if (this.state.isLoading) return;
        /* A tab nobody is looking at does not need refreshing (it refreshes the
           moment it regains focus) - polling hidden tabs only loads the server. */
        if (document.hidden) return;
        await this.fetchData();
        this.renderChart();
    }

    async fetchData() {
        /* One request returns the dashboard data, the KPI/grid metrics and (first
           load only) the saved layout + catalog, instead of three requests one
           after another. */
        const v2 = this.state.v2;
        const firstLoad = !v2.catalog.kpi.length;
        const custom = this.state.dateFilter === 'custom';
        const res = await this.orm.call(
            "simply.fleet.dashboard",
            "get_dashboard_bundle",
            [
                this.state.dateFilter,
                parseInt(this.state.groupFilter) || 0,
                parseInt(this.state.vehicleFilter) || 0,
                custom ? this.state.rangeFrom : false,
                custom ? this.state.rangeTo : false,
                firstLoad ? null : v2.kpi,
                firstLoad ? null : v2.grid,
            ]
        );
        const result = res.dashboard;
        this.state.kpis = result.kpis;
        this.state.filters = result.filters;
        this.state.statsTabs = result.stats_tabs;
        this.state.maintenanceReminders = result.maintenance_reminders;
        this.state.vehicleRenewals = result.vehicle_renewals;
        this.state.missedInspections = result.missed_inspections;
        if (res.layout) {
            v2.kpi = res.layout.kpi;
            v2.grid = res.layout.grid;
            v2.catalog = res.catalog;
        }
        v2.kpiData = res.metrics.kpi;
        v2.gridData = res.metrics.grid;
    }

    /* ── Desktop dashboard: KPI bar + metrics grid ───────────────────
       Mirrors web.simplyfleet.app: separate KPI / grid catalogs, ranked
       bars (top 5), time-series line charts, a pie for repair reasons.
       The server returns raw numbers; formatting happens here so it
       matches the reference app's Intl (en-IN) output exactly. */

    async loadV2() {
        const v2 = this.state.v2;
        if (!v2.catalog.kpi.length) {
            const [layout, catalog] = await Promise.all([
                this.orm.call("simply.fleet.dashboard", "get_layout", []),
                this.orm.call("simply.fleet.dashboard", "get_catalog", []),
            ]);
            v2.kpi = layout.kpi;
            v2.grid = layout.grid;
            v2.catalog = catalog;
        }
        const custom = this.state.dateFilter === 'custom';
        const data = await this.orm.call("simply.fleet.dashboard", "get_metrics", [
            v2.kpi,
            v2.grid,
            this.state.dateFilter,
            parseInt(this.state.groupFilter) || 0,
            parseInt(this.state.vehicleFilter) || 0,
            custom ? this.state.rangeFrom : false,
            custom ? this.state.rangeTo : false,
        ]);
        v2.kpiData = data.kpi;
        v2.gridData = data.grid;
    }

    get rangeButtons() {
        return RANGE_BUTTONS;
    }

    async setRange(key) {
        if (key === 'custom') {
            this.state.showGroupDropdown = false;
            this.state.showVehicleDropdown = false;
            const range = this._computeRange(this.state.dateFilter === 'custom' ? 'custom' : this.state.dateFilter);
            this.state.rangeFrom = range.from;
            this.state.rangeTo = range.to;
            this.state.showDateDropdown = !this.state.showDateDropdown;
            return;
        }
        this.state.showDateDropdown = false;
        this.state.dateFilter = key;
        await this.fetchData();
    }

    async applyCustomRange() {
        if (!this.state.rangeFrom || !this.state.rangeTo) return;
        this.state.dateFilter = 'custom';
        this.state.showDateDropdown = false;
        await this.fetchData();
    }

    /* ── Value formatting (en-IN, same rules as the reference app) ── */

    _num(v, min, max) {
        return new Intl.NumberFormat('en-IN', { minimumFractionDigits: min, maximumFractionDigits: max }).format(v);
    }

    fmt(value, format, where = 'kpi') {
        if (value === null || value === undefined || (typeof value === 'number' && isNaN(value))) return '—';
        const f = format || {};
        const dec = f.decimals === undefined ? 2 : f.decimals;
        switch (f.type) {
            case 'currency': {
                if (where === 'kpi' && f.compact && Math.abs(value) >= 100000) {
                    return '₹' + new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 2 }).format(value);
                }
                if (where === 'axis') {
                    return new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
                }
                return '₹' + this._num(value, dec, dec);
            }
            case 'currency_per_distance':
                return '₹' + this._num(value, dec, dec) + '/km';
            case 'efficiency':
                return this._num(value, dec, dec) + ' km/L';
            case 'volume':
                return this._num(value, 0, dec) + ' L';
            case 'percent':
                return this._num(value, dec, dec) + '%';
            case 'count':
                return this._num(Math.round(value), 0, 0);
            case 'odometer':
                return this._num(value, 0, dec) + ' km';
            case 'number':
                return this._num(value, dec, dec) + (f.unit ? ' ' + f.unit : '');
            default:
                return this._num(value, 0, dec);
        }
    }

    axisUnit(format) {
        switch ((format || {}).type) {
            case 'currency': return 'INR';
            case 'volume': return 'L';
            case 'percent': return '%';
            default: return '';
        }
    }

    _shortDate(iso) {
        const d = new Date(iso + 'T00:00:00');
        const m = d.toLocaleDateString('en-IN', { month: 'short' });
        return `${d.getDate()} ${m}`;
    }

    hasSeriesData(m) {
        return !!(m.values && m.values.some((v) => v));
    }

    hasPieData(m) {
        return !!(m.slices && m.slices.length);
    }

    /* Chart.js line / pie charts for the grid. Charts are rebuilt only
       when their data changes, so opening a dropdown doesn't redraw. */
    _renderV2Charts() {
        if (!window.Chart) return;
        this._v2Charts = this._v2Charts || {};
        const seen = new Set();
        for (const m of this.state.v2.gridData) {
            if (m.chart !== 'timeSeries' && m.chart !== 'pie') continue;
            const canvas = document.querySelector(`canvas[data-sf-chart="${m.id}"]`);
            if (!canvas) continue;
            seen.add(m.id);
            const sig = JSON.stringify([m.labels, m.values, m.slices]);
            const prev = this._v2Charts[m.id];
            if (prev && prev.sig === sig && prev.canvas === canvas) continue;
            if (prev) prev.chart.destroy();
            const chart = m.chart === 'pie' ? this._pieChart(canvas, m) : this._lineChart(canvas, m);
            this._v2Charts[m.id] = { chart, sig, canvas };
        }
        for (const id of Object.keys(this._v2Charts)) {
            if (!seen.has(id)) {
                this._v2Charts[id].chart.destroy();
                delete this._v2Charts[id];
            }
        }
    }

    _destroyV2Charts() {
        for (const c of Object.values(this._v2Charts || {})) c.chart.destroy();
        this._v2Charts = {};
    }

    _lineChart(canvas, m) {
        const self = this;
        const crosshair = {
            id: 'sfCrosshair',
            afterDatasetsDraw(chart) {
                const a = chart.tooltip && chart.tooltip.getActiveElements();
                if (!a || !a.length) return;
                const x = a[0].element.x;
                const { top, bottom } = chart.chartArea;
                const ctx = chart.ctx;
                ctx.save();
                ctx.beginPath();
                ctx.moveTo(x, top);
                ctx.lineTo(x, bottom);
                ctx.lineWidth = 1;
                ctx.strokeStyle = '#cccccc';
                ctx.stroke();
                ctx.restore();
            },
        };
        return new window.Chart(canvas, {
            type: 'line',
            data: {
                labels: m.labels.map((l) => this._shortDate(l)),
                datasets: [{
                    data: m.values,
                    borderColor: m.color,
                    backgroundColor: m.color,
                    borderWidth: 2,
                    pointRadius: 0,
                    pointHoverRadius: 3,
                    tension: 0.3,
                    fill: false,
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                interaction: { mode: 'index', intersect: false },
                layout: { padding: { right: 6 } },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: '#f1f3f6',
                        titleColor: '#000000',
                        titleFont: { size: 12, weight: '500', family: 'Inter, sans-serif' },
                        bodyColor: m.color,
                        bodyFont: { size: 12, family: 'Inter, sans-serif' },
                        padding: 10,
                        displayColors: false,
                        cornerRadius: 6,
                        callbacks: {
                            title: (items) => items[0] ? items[0].label : '',
                            label: (item) => ': ' + self.fmt(item.raw, m.format, 'tooltip'),
                        },
                    },
                },
                scales: {
                    x: {
                        grid: { display: false },
                        border: { color: m.color, width: 0 },
                        ticks: { color: '#333333', font: { size: 10, family: 'Inter, sans-serif' }, maxRotation: 0, autoSkip: true, autoSkipPadding: 14 },
                    },
                    y: {
                        beginAtZero: true,
                        grid: { display: false },
                        border: { display: false },
                        ticks: {
                            color: '#333333',
                            font: { size: 10, family: 'Inter, sans-serif' },
                            maxTicksLimit: 5,
                            precision: 0,
                            callback: (v) => new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(v),
                        },
                    },
                },
            },
            plugins: [crosshair],
        });
    }

    _pieChart(canvas, m) {
        const palette = ['#FFC872', '#F2A07B', '#6254C7', '#30A0E0', '#6FC3B2', '#006BBB', '#9aa0a6'];
        return new window.Chart(canvas, {
            type: 'pie',
            data: {
                labels: m.slices.map((s) => s.label),
                datasets: [{
                    data: m.slices.map((s) => s.value),
                    backgroundColor: m.slices.map((_, i) => palette[i % palette.length]),
                    borderColor: '#ffffff',
                    borderWidth: 2,
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                plugins: {
                    legend: {
                        position: 'right',
                        labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, pointStyle: 'circle', color: '#333333', font: { size: 11, family: 'Inter, sans-serif' } },
                    },
                    tooltip: {
                        backgroundColor: '#f1f3f6', titleColor: '#000000', bodyColor: '#333333', displayColors: true, padding: 10,
                        callbacks: { label: (item) => ` ${item.label}: ${item.raw}` },
                    },
                },
            },
        });
    }

    /* ── Customize drawer ───────────────────────────────────────── */

    _catalogFind(list, id) {
        for (const cat of this.state.v2.catalog[list] || []) {
            const m = cat.metrics.find((x) => x.id === id);
            if (m) return { ...m, category: cat.name, color: cat.color };
        }
        return { id, label: id, category: '', color: '#888888' };
    }

    kpiItem(id) { return this._catalogFind('kpi', id); }
    gridItem(id) { return this._catalogFind('grid', id); }

    openCustomize() {
        const v2 = this.state.v2;
        v2.draft = { kpi: [...v2.kpi], grid: [...v2.grid] };
        v2.search = '';
        v2.kpiSearch = '';
        v2.showKpiPicker = false;
        v2.openCats = Object.fromEntries((v2.catalog.grid || []).map((c) => [c.id, true]));
        v2.showCustomize = true;
    }

    closeCustomize() {
        this.state.v2.showCustomize = false;
        this.state.v2.showKpiPicker = false;
    }

    async saveCustomize() {
        const v2 = this.state.v2;
        const saved = await this.orm.call("simply.fleet.dashboard", "save_layout", [v2.draft.kpi, v2.draft.grid]);
        v2.kpi = saved.kpi;
        v2.grid = saved.grid;
        v2.showCustomize = false;
        v2.showKpiPicker = false;
        await this.loadV2();
    }

    onMetricSearch(ev) {
        this.state.v2.search = ev.target.value;
    }

    onKpiSearch(ev) {
        this.state.v2.kpiSearch = ev.target.value;
    }

    toggleKpiPicker() {
        const v2 = this.state.v2;
        if (!v2.showKpiPicker && v2.draft.kpi.length >= 5) return;
        v2.kpiSearch = '';
        v2.showKpiPicker = !v2.showKpiPicker;
    }

    get kpiPickerGroups() {
        const v2 = this.state.v2;
        const kw = (v2.kpiSearch || '').toLowerCase().trim();
        return (v2.catalog.kpi || [])
            .map((c) => ({
                ...c,
                metrics: c.metrics.filter((m) => !v2.draft.kpi.includes(m.id) && (!kw || m.label.toLowerCase().includes(kw))),
            }))
            .filter((c) => c.metrics.length);
    }

    addKpi(id) {
        const d = this.state.v2.draft;
        if (d.kpi.includes(id)) return;
        if (d.kpi.length >= 5) return;
        d.kpi.push(id);
        this.state.v2.showKpiPicker = false;
    }

    get filteredGridCatalog() {
        const kw = (this.state.v2.search || '').toLowerCase().trim();
        return (this.state.v2.catalog.grid || [])
            .map((c) => ({ ...c, metrics: kw ? c.metrics.filter((m) => m.label.toLowerCase().includes(kw)) : c.metrics }))
            .filter((c) => c.metrics.length);
    }

    isCatOpen(id) {
        return !!this.state.v2.search || !!this.state.v2.openCats[id];
    }

    toggleCat(id) {
        this.state.v2.openCats[id] = !this.state.v2.openCats[id];
    }

    catSelectedCount(cat) {
        const d = this.state.v2.draft;
        return cat.metrics.filter((m) => d.grid.includes(m.id)).length;
    }

    get gridFull() { return this.state.v2.draft.grid.length >= 12; }
    get kpiFull() { return this.state.v2.draft.kpi.length >= 5; }

    get flatGridMetrics() {
        return this.filteredGridCatalog.flatMap((c) => c.metrics);
    }

    toggleGridMetric(id, ev) {
        const d = this.state.v2.draft;
        if (d.grid.includes(id)) return this.removeByKey('grid', id);
        if (d.grid.length >= 12) {
            // At the limit: silently ignore (dimmed rows), keep the box unchecked.
            if (ev && ev.target) ev.target.checked = false;
            return;
        }
        d.grid.push(id);
    }

    removeSelected(list, index) {
        this.state.v2.draft[list].splice(index, 1);
    }

    removeByKey(list, key) {
        const arr = this.state.v2.draft[list];
        const i = arr.indexOf(key);
        if (i !== -1) arr.splice(i, 1);
    }

    /* Pointer-based sortable: the grabbed row follows the cursor while the
       others slide aside; the reorder is committed once, on release. */
    onGripDown(ev, list, index) {
        if (ev.button !== undefined && ev.button !== 0) return;
        ev.preventDefault();
        const row = ev.currentTarget.closest(".sf_v2_sel_item");
        const rows = Array.from(row.parentElement.querySelectorAll(`.sf_v2_sel_item[data-list="${list}"]`));
        if (rows.length < 2) return;
        const rects = rows.map((r) => r.getBoundingClientRect());
        const step = rects[1].top - rects[0].top;
        const drag = { list, index, target: index, rows, rects, step, startY: ev.clientY, row };
        this._v2Drag = drag;
        rows.forEach((r) => r.classList.add("sf_v2_shift"));
        row.classList.remove("sf_v2_shift");
        row.classList.add("sf_v2_dragging");

        const move = (e) => {
            const min = rects[0].top - rects[index].top;
            const max = rects[rects.length - 1].top - rects[index].top;
            const dy = Math.max(min, Math.min(max, e.clientY - drag.startY));
            row.style.transform = `translateY(${dy}px)`;
            const target = Math.max(0, Math.min(rows.length - 1, Math.round((rects[index].top + dy - rects[0].top) / step)));
            drag.target = target;
            rows.forEach((r, i) => {
                if (i === index) return;
                let shift = 0;
                if (i > index && i <= target) shift = -step;
                else if (i < index && i >= target) shift = step;
                r.style.transform = shift ? `translateY(${shift}px)` : "";
            });
        };
        const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", up);
            row.classList.remove("sf_v2_dragging");
            row.classList.add("sf_v2_shift");
            row.style.transform = `translateY(${(drag.target - index) * step}px)`;
            setTimeout(() => {
                rows.forEach((r) => {
                    r.classList.remove("sf_v2_shift");
                    r.style.transform = "";
                });
                if (drag.target !== index) {
                    const arr = this.state.v2.draft[list];
                    const [item] = arr.splice(index, 1);
                    arr.splice(drag.target, 0, item);
                }
                this._v2Drag = null;
            }, 160);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
    }

    /* ── AI Insights (panel / intro wiring; UI lives in ai_insights_*.js) ── */

    toggleInsights() {
        if (this.ai.open) {
            return this.closeInsights();
        }
        this.ai.open = true;
        return this.loadInsights();
    }

    closeInsights() {
        this.ai.open = false;
    }

    /* Loads once per page load; `force` is used after a settings save that
       leaves insights active. Reopening the panel never refetches. */
    async loadInsights(force = false) {
        const store = this.aiStore;
        if (store.loading || (store.loaded && !force)) {
            return;
        }
        store.loading = true;
        store.error = false;
        try {
            store.data = await this.orm.call("simply.fleet.dashboard", "get_insights_panel", []);
            store.loaded = true;
        } catch {
            store.error = true;
        } finally {
            store.loading = false;
        }
    }

    async _loadAiIntro() {
        /* One-time intro: desktop layout only, once per user (server-side flag). */
        if (window.matchMedia("(max-width: 767px)").matches) {
            return;
        }
        try {
            const st = await this.orm.call("simply.fleet.dashboard", "get_insights_intro_state", []);
            if (st && st.show && !this._aiUnmounted) {
                this.ai.intro = { frequency: st.frequency, canManage: !!st.can_manage };
            }
        } catch {
            /* the intro is optional; never block the dashboard */
        }
    }

    async _markAiIntroSeen() {
        this.ai.intro = null;
        try {
            await this.orm.call("simply.fleet.dashboard", "mark_insights_intro_seen", []);
        } catch {
            /* ignore: it will simply be offered again next time */
        }
    }

    onAiIntroGotIt() {
        return this._markAiIntroSeen();
    }

    onAiIntroAdjust() {
        this.ai.openSettings = true;
        this.ai.open = true;
        this.loadInsights();
        return this._markAiIntroSeen();
    }

    get dateFilterOptions() {
        return DATE_FILTER_OPTIONS;
    }

    get selectedDateLabel() {
        const opt = DATE_FILTER_OPTIONS.find(o => o.key === this.state.dateFilter);
        return opt ? opt.label : 'Last 90 Days';
    }

    _computeRange(key) {
        const fmt = (d) => {
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${y}-${m}-${day}`;
        };
        const today = new Date();
        let from = new Date(today);
        let to = new Date(today);
        switch (key) {
            case 'today':
                break;
            case 'yesterday':
                from.setDate(from.getDate() - 1);
                to = new Date(from);
                break;
            case 'last_7_days':
                from.setDate(from.getDate() - 7);
                break;
            case 'last_30_days':
                from.setDate(from.getDate() - 30);
                break;
            case 'last_90_days':
                from.setDate(from.getDate() - 90);
                break;
            case 'this_month':
                from = new Date(today.getFullYear(), today.getMonth(), 1);
                break;
            case 'this_year':
                from = new Date(today.getFullYear(), 0, 1);
                break;
            case 'all_time':
                return { from: '', to: '' };
            case 'custom':
                return { from: this.state.rangeFrom, to: this.state.rangeTo };
            default:
                from.setDate(from.getDate() - 90);
        }
        return { from: fmt(from), to: fmt(to) };
    }

    onToggleDateDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showGroupDropdown = false;
        this.state.showVehicleDropdown = false;
        this.state.showDateDropdown = !this.state.showDateDropdown;
        if (this.state.showDateDropdown) {
            this.state.pendingDateFilter = this.state.dateFilter;
            const range = this._computeRange(this.state.dateFilter);
            this.state.rangeFrom = range.from;
            this.state.rangeTo = range.to;
        }
    }

    onPickDateFilter(key) {
        this.state.pendingDateFilter = key;
        if (key !== 'custom') {
            const range = this._computeRange(key);
            this.state.rangeFrom = range.from;
            this.state.rangeTo = range.to;
        }
    }

    onCustomFromChange(ev) {
        this.state.rangeFrom = ev.target.value;
        this.state.pendingDateFilter = 'custom';
    }

    onCustomToChange(ev) {
        this.state.rangeTo = ev.target.value;
        this.state.pendingDateFilter = 'custom';
    }

    async onApplyDateFilter() {
        this.state.dateFilter = this.state.pendingDateFilter;
        this.state.showDateDropdown = false;
        await this.fetchData();
        this.renderChart();
    }

    get selectedGroupLabel() {
        if (!this.state.groupFilter) return "All Groups";
        const g = this.state.filters.groups.find(g => String(g.id) === String(this.state.groupFilter));
        return g ? g.name : "All Groups";
    }

    get selectedVehicleLabel() {
        if (!this.state.vehicleFilter) return "Search assets";
        const v = this.state.filters.vehicles.find(v => String(v.id) === String(this.state.vehicleFilter));
        return v ? v.name : "Search assets";
    }

    get filteredGroupOptions() {
        const kw = (this.state.groupSearchText || "").toLowerCase().trim();
        let list = this.state.filters.groups;
        if (kw) list = list.filter(g => (g.name || "").toLowerCase().includes(kw));
        return list;
    }

    isGroupSelected(id) {
        return String(this.state.groupFilter) === String(id);
    }

    isVehicleSelected(id) {
        return String(this.state.vehicleFilter) === String(id);
    }

    vehicleStatusMeta(v) {
        return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active;
    }

    get mobileAssetLabel() {
        if (!this.state.vehicleFilter) return "All assets";
        const v = this.state.filters.vehicles.find(v => String(v.id) === String(this.state.vehicleFilter));
        return v ? v.name : "All assets";
    }

    get filteredAssets() {
        const kw = (this.state.assetSearchText || "").toLowerCase().trim();
        const vehicles = this.state.filters.vehicles.map(v => ({ ...v, kind: 'vehicle' }));
        const equipment = (this.state.filters.equipment || []).map(e => ({ ...e, kind: 'equipment' }));
        let list = this.state.assetTab === 'vehicles' ? vehicles
            : this.state.assetTab === 'equipment' ? equipment
            : vehicles.concat(equipment);
        if (kw) list = list.filter(a => (a.name || "").toLowerCase().includes(kw));
        return list;
    }

    setAssetTab(tabKey) {
        this.state.assetTab = tabKey;
    }

    onAssetSearchInput(ev) {
        this.state.assetSearchText = ev.target.value;
    }

    onToggleGroupDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleDropdown = false;
        this.state.showDateDropdown = false;
        this.state.showGroupDropdown = !this.state.showGroupDropdown;
        this.state.groupSearchText = '';
    }

    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showGroupDropdown = false;
        this.state.showDateDropdown = false;
        this.state.showVehicleDropdown = !this.state.showVehicleDropdown;
        this.state.assetTab = 'all';
        this.state.assetSearchText = '';
    }

    onGroupSearchInput(ev) {
        this.state.groupSearchText = ev.target.value;
    }

    async onSelectGroup(id) {
        this.state.groupFilter = id;
        this.state.vehicleFilter = 0;
        this.state.showGroupDropdown = false;
        await this.fetchData();
        this.renderChart();
    }

    async onSelectVehicle(id) {
        this.state.vehicleFilter = id;
        this.state.showVehicleDropdown = false;
        await this.fetchData();
        this.renderChart();
    }

    async onClearVehicleFilter(ev) {
        ev.stopPropagation();
        this.state.vehicleFilter = 0;
        this.state.showVehicleDropdown = false;
        await this.fetchData();
        this.renderChart();
    }

    setActiveTab(tabKey) {
        this.state.activeTab = tabKey;
        const defaults = { fuel: 'fuel_efficiency', trip: 'total_trips' };
        this.state.activeStatRow = defaults[tabKey] || 'cost';
        this.renderChart();
    }

    setActiveStatRow(rowKey) {
        this.state.activeStatRow = rowKey;
        this.renderChart();
    }

    setMaintenanceTab(tabKey) {
        this.state.maintenanceTab = tabKey;
    }

    setRenewalsTab(tabKey) {
        this.state.renewalsTab = tabKey;
    }

    get currentTabData() {
        return this.state.statsTabs[this.state.activeTab] || { total_cost: 0, cost_per_km: 0, cost_per_day: 0, series: { labels: [], data: [] }, vehicle_breakdown: [] };
    }

    get currentTabRows() {
        const data = this.currentTabData;
        const sym = this.state.kpis.currency_symbol || '';
        if (this.state.activeTab === 'trip') {
            return [
                { key: 'total_trips', label: 'Total Trips', value: `${data.total_trips || 0}` },
                { key: 'total_distance', label: 'Total Trip Distance', value: `${data.total_distance || 0} km` },
                { key: 'avg_fuel_cost_per_trip', label: 'Avg Fuel Cost/Trip', value: `${this.formatCurrency(data.avg_fuel_cost_per_trip)} ${sym}` },
                { key: 'avg_expense_per_trip', label: 'Avg Expense/Trip', value: `${this.formatCurrency(data.avg_expense_per_trip)} ${sym}` },
                { key: 'avg_income_per_trip', label: 'Avg Income/Trip', value: `${this.formatCurrency(data.avg_income_per_trip)} ${sym}` },
                { key: 'avg_speed_per_trip', label: 'Avg Speed/Trip', value: `${data.avg_speed_per_trip || 0} km/h` },
            ];
        }
        if (this.state.activeTab === 'fuel') {
            return [
                { key: 'fuel_efficiency', label: 'Fuel Efficiency', value: `${data.fuel_efficiency || 0} km/L` },
                { key: 'cost_per_km', label: 'Fuel Cost/Km', value: `${this.formatCurrency(data.cost_per_km)} ${sym}` },
                { key: 'cost_per_day', label: 'Fuel Cost/Day', value: `${this.formatCurrency(data.cost_per_day)} ${sym}` },
                { key: 'fuel_cost', label: 'Total Fuel Cost', value: `${this.formatCurrency(data.total_cost)} ${sym}` },
                { key: 'cost_per_fillup', label: 'Cost/Fill-up', value: `${this.formatCurrency(data.cost_per_fillup)} ${sym}` },
                { key: 'avg_price', label: 'Avg Price/Liters', value: `${this.formatCurrency(data.avg_price)} ${sym}` },
                { key: 'total_fillups', label: 'Total Fillups', value: `${data.total_fillups || 0}` },
                { key: 'qty_per_fillup', label: 'Qty/Fillup', value: `${data.qty_per_fillup || 0} L` },
                { key: 'dist_between_fillups', label: 'Dist b/w Fill-ups', value: `${data.dist_between_fillups || 0} km` },
            ];
        }
        if (this.state.activeTab === 'service') {
            return [
                { key: 'cost', label: 'Total Service Cost', value: `${this.formatCurrency(data.total_cost)} ${sym}` },
                { key: 'cost_per_km', label: 'Service Cost/Km', value: `${this.formatCurrency(data.cost_per_km)} ${sym}` },
                { key: 'cost_per_day', label: 'Service Cost/Day', value: `${this.formatCurrency(data.cost_per_day)} ${sym}` },
                { key: 'count', label: 'Total Service', value: `${data.service_count || 0}` },
            ];
        }
        if (this.state.activeTab === 'other_expense') {
            return [
                { key: 'cost', label: 'Total Other Expenses Cost', value: `${this.formatCurrency(data.total_cost)} ${sym}` },
                { key: 'cost_per_km', label: 'Other Expense Cost/Km', value: `${this.formatCurrency(data.cost_per_km)} ${sym}` },
                { key: 'cost_per_day', label: 'Other Expense Cost/Day', value: `${this.formatCurrency(data.cost_per_day)} ${sym}` },
                { key: 'count', label: 'Total Other Expenses', value: `${data.other_expense_count || 0}` },
            ];
        }
        return [
            { key: 'cost', label: 'Total Cost', value: `${this.formatCurrency(data.total_cost)} ${sym}` },
            { key: 'cost_per_km', label: 'Total Cost/Km', value: `${this.formatCurrency(data.cost_per_km)} ${sym}` },
            { key: 'cost_per_day', label: 'Total Cost/Day', value: `${this.formatCurrency(data.cost_per_day)} ${sym}` },
        ];
    }

    formatCurrency(value) {
        const num = Number(value) || 0;
        return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    get trendRowKey() {
        const defaults = { fuel: 'fuel_cost', trip: 'total_trips' };
        return defaults[this.state.activeTab] || 'cost';
    }

    get hasChartData() {
        if (this.state.activeStatRow === this.trendRowKey) {
            const series = this.currentTabData.series || { labels: [] };
            return (series.labels || []).length > 0;
        }
        return (this.currentTabData.vehicle_breakdown || []).length > 0;
    }

    renderChart() {
        if (this.state.isLoading || !this.chartRef.el) return;
        if (this.chartInstance) {
            this.chartInstance.destroy();
        }
        if (!this.hasChartData) {
            return;
        }
        if (this.state.activeStatRow !== this.trendRowKey) {
            this.renderVehicleBreakdownChart();
            return;
        }
        const series = this.currentTabData.series || { labels: [], data: [] };
        this.chartInstance = new Chart(this.chartRef.el, {
            type: 'line',
            data: {
                labels: series.labels,
                datasets: [{
                    label: this.tabLabel(this.state.activeTab),
                    data: series.data,
                    borderColor: '#008FFB',
                    backgroundColor: 'rgba(0, 143, 251, 0.15)',
                    tension: 0.3,
                    fill: true,
                    pointRadius: 2,
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                resizeDelay: 200,
                layout: { padding: { right: 20 } },
                plugins: { legend: { display: false } },
                scales: {
                    x: { grid: { color: '#dcdee0' }, ticks: { color: '#6b7280' } },
                    y: { beginAtZero: true, grid: { color: '#dcdee0' }, ticks: { color: '#6b7280' } },
                },
            },
        });
    }

    renderVehicleBreakdownChart() {
        const palette = ['#008FFB', '#00E396', '#FEB019', '#FF4560', '#775DD0', '#546E7A', '#26a69a', '#D10CE8', '#3F51B5', '#8BC34A'];
        const rows = this.currentTabData.vehicle_breakdown || [];
        const valueKey = this.state.activeStatRow;
        this.chartInstance = new Chart(this.chartRef.el, {
            type: 'line',
            data: {
                labels: ['Overview'],
                datasets: rows.map((r, i) => ({
                    label: r.name,
                    data: [r[valueKey]],
                    showLine: false,
                    pointStyle: 'rect',
                    pointRadius: 5,
                    pointHoverRadius: 6,
                    backgroundColor: palette[i % palette.length],
                    pointBackgroundColor: palette[i % palette.length],
                    borderColor: palette[i % palette.length],
                })),
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                resizeDelay: 200,
                plugins: {
                    legend: {
                        display: true,
                        position: 'top',
                        labels: { usePointStyle: true, pointStyle: 'rect', boxWidth: 8, boxHeight: 8, font: { size: 11 } },
                    },
                },
                scales: {
                    x: { grid: { color: '#dcdee0' }, ticks: { color: '#6b7280' } },
                    y: { beginAtZero: true, grid: { color: '#dcdee0' }, ticks: { color: '#6b7280' } },
                },
            },
        });
    }

    tabLabel(key) {
        return {
            total: 'Total Cost',
            fuel: 'Fuel Cost',
            service: 'Service Cost',
            other_expense: 'Other Expense',
            trip: 'KM Driven',
        }[key] || '';
    }

    openVehicles(domain) {
        this.actionService.doAction({
            type: "ir.actions.act_window",
            name: "Vehicles",
            res_model: "simply.fleet.vehicle",
            views: [[false, "list"], [false, "form"]],
            domain: domain || [],
        });
    }

    openWorkOrders() {
        this.actionService.doAction({
            type: "ir.actions.act_window",
            name: "Work Orders",
            res_model: "simply.vehicle.work.order",
            views: [[false, "list"], [false, "form"]],
            domain: [['state', 'in', ['draft', 'confirmed', 'in_progress']]],
        });
    }

    viewMaintenanceReminders() {
        this.actionService.doAction("simply_fleet.action_sf_maintenance_reminders_client");
    }

    viewVehicleRenewals() {
        this.actionService.doAction("simply_fleet.action_sf_vehicle_renewals_client");
    }

    viewMissedInspections() {
        this.dialog.add(NonInspectedDialog, {
            rows: this.state.missedInspections.rows,
        });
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

    /**
     * Go straight to Odoo's full-screen apps page (the same one the desktop
     * apps button opens). The native navbar is hidden on Simply Fleet screens,
     * so it is shown (zero-size) just while that page is open.
     */
    onOpenOdooApps(ev) {
        if (ev) ev.stopPropagation();
        const toggle = document.querySelector(".o_main_navbar .o_navbar_apps_menu button");
        if (!toggle) {
            this.notification.add("The apps menu is not available.", { type: "warning" });
            return;
        }
        document.body.classList.add("sf-apps-home-open");
        toggle.click();
        const watcher = setInterval(() => {
            const open = document.querySelector(".o_main_navbar .o_navbar_apps_menu .o-dropdown--menu, .o_navbar_apps_menu .dropdown-menu.show");
            if (!open) {
                clearInterval(watcher);
                document.body.classList.remove("sf-apps-home-open");
            }
        }, 300);
    }

    toggleQuickActions() {
        this.state.showQuickActions = !this.state.showQuickActions;
    }

    _openQuickForm(tag) {
        this.state.showQuickActions = false;
        this.actionService.doAction({ type: "ir.actions.client", tag, params: {} });
    }

    quickAddMileage() {
        this._openQuickForm("sf_mileage_form");
    }

    quickAddFillup() {
        this._openQuickForm("sf_fillup_form");
    }

    quickAddService() {
        this._openQuickForm("sf_service_form");
    }

    quickAddExpense() {
        this._openQuickForm("sf_expense_form");
    }

    quickStartTrip() {
        this._openQuickForm("sf_trip_form");
    }

    quickAddInspection() {
        this.state.showQuickActions = false;
        this.actionService.doAction({
            type: "ir.actions.act_window",
            name: "New Inspection",
            res_model: "simply.fleet.vehicle.inspection",
            views: [[false, "form"]],
            target: "current",
        });
    }

    quickAddIssue() {
        this._openQuickForm("sf_issue_form");
    }

    quickVoiceLog() {
        this.state.showQuickActions = false;
        this.notification.add("Voice log is coming soon.", { type: "info" });
    }

    _loadWidgetVisibility() {
        const visible = {};
        let stored = {};
        try {
            stored = JSON.parse(localStorage.getItem(MOBILE_WIDGET_STORAGE_KEY) || "{}");
        } catch {
            stored = {};
        }
        for (const w of MOBILE_WIDGET_DEFS) {
            visible[w.key] = stored[w.key] !== false;
        }
        return visible;
    }

    _loadWidgetOrder() {
        /* Always start from the default order on reload — dragging still
           reorders state.widgetOrder live for the current session, it just
           doesn't carry over to the next page load. */
        return MOBILE_WIDGET_DEFS.map((w) => w.key);
    }

    get configureWidgetsList() {
        return this.state.widgetOrder.map((key) => MOBILE_WIDGET_DEFS.find((w) => w.key === key));
    }

    orderOf(key) {
        return this.state.widgetOrder.indexOf(key);
    }

    configureWidgets() {
        this.state.showConfigureWidgets = true;
    }

    closeConfigureWidgets() {
        localStorage.setItem(MOBILE_WIDGET_STORAGE_KEY, JSON.stringify(this.state.widgetVisible));
        this.state.showConfigureWidgets = false;
    }

    toggleWidgetVisible(key) {
        this.state.widgetVisible[key] = !this.state.widgetVisible[key];
    }

    onCwHandlePointerDown(ev, key) {
        ev.preventDefault();
        this._cwDragKey = key;
        this._cwDragRow = ev.currentTarget.closest(".sf_mob_cw_row");
        this._cwDragListEl = this._cwDragRow ? this._cwDragRow.closest(".sf_mob_cw_list") : null;
        this._cwDragStartY = ev.clientY;
        this._cwDragTargetIndex = this.state.widgetOrder.indexOf(key);
        if (this._cwDragRow) this._cwDragRow.classList.add("sf_mob_cw_row_dragging");
        window.addEventListener("pointermove", this._cwDragMove);
        window.addEventListener("pointerup", this._cwDragUp);
    }
}

FleetDashboard.components = { AiInsightsPanel, AiIntroModal };
FleetDashboard.template = "simply_fleet_dashboard.DashboardTemplate";
registry.category("actions").add("simply_fleet_dashboard_action", FleetDashboard);
