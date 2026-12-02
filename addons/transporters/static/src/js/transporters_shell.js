/** @odoo-module */

/* Persistent custom app shell for Transporters — sidebar + topbar replace
   Odoo's native navbar entirely (hidden via body class, see
   transporters_shell.css) and every page (Dashboard/Orders/Customers/
   Drivers/Finance/Transport/Reports/Settings) renders inside this one
   component as internal state, SPA-style, matching the reference
   transporters.io app shell. Create/Edit still reuse Odoo's native form
   views, opened as dialogs on top of the shell, to avoid rebuilding full
   CRUD forms for every model. */

import { Component, onWillStart, onMounted, onWillUnmount, useState, useExternalListener, markup } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const TILE_ORDER = [
    'quotes', 'day_sales', 'weekly_sales', 'month_sales', 'unallocated',
    'unconfirmed', 'jobs_today', 'jobs_tomorrow', 'unpaid', 'part_paid',
];

const TILE_ICONS = {
    quotes: 'cart', day_sales: 'trend', weekly_sales: 'trend', month_sales: 'trend',
    unallocated: 'people', unconfirmed: 'people', jobs_today: 'truck', jobs_tomorrow: 'truck',
    unpaid: 'eye', part_paid: 'eye',
};

/* Sub-items marked `target` navigate to an already-built page (reusing the
   existing orders/customers/drivers/transport/finance page bodies);
   `action` triggers a quick-add dialog; anything else renders a generic
   "coming soon" placeholder — matching every section the reference app
   exposes in its own expanded sidebar, even where we don't have the
   underlying model/business-logic built out yet. */
const SIDEBAR_ITEMS = [
    { key: 'dashboard', label: 'Dashboard', icon: 'grid' },
    {
        key: 'orders', label: 'Orders', icon: 'cart', children: [
            { label: 'View Orders', target: 'orders' },
            { label: 'Add Order', action: 'new_order' },
            { label: 'Repeats', target: 'repeats' },
            { label: 'Followups', target: 'followups' },
        ],
    },
    {
        key: 'customers', label: 'Customers', icon: 'people', children: [
            { label: 'View Customers', target: 'customers' },
            { label: 'Add Customer', action: 'new_customer' },
        ],
    },
    {
        key: 'drivers', label: 'Drivers', icon: 'badge', children: [
            { label: 'View Drivers', target: 'drivers' },
            { label: 'Add Driver', action: 'new_driver' },
            { label: 'Vehicles', target: 'transport' },
            { label: 'Daily Job Sheet', target: 'daily_jobsheet' },
            { label: 'Vehicle Check Forms', target: 'vehicle_checks' },
        ],
    },
    {
        key: 'finance', label: 'Finance', icon: 'doc', children: [
            { label: 'Aged Debtors', target: 'aged_debtors' },
            { label: 'Outstanding Payments', target: 'outstanding_payments' },
            { label: 'Non-Invoiced', target: 'non_invoiced' },
            { label: 'Invoices', target: 'invoices' },
            { label: 'Payments', target: 'payments' },
            { label: 'Drivers Invoices', target: 'driver_invoices' },
            { label: 'Affiliate Referrals', target: 'affiliates' },
            { label: 'Accounting Exports', target: 'accounting_exports' },
        ],
    },
    {
        key: 'transport', label: 'Transport', icon: 'truck', children: [
            { label: 'View On Map', target: 'view_on_map' },
            { label: 'View List', target: 'transport_list' },
            { label: 'Job Calendar View', target: 'job_calendar' },
            { label: 'Scheduler', target: 'scheduler' },
            { label: 'Ops Dashboard', target: 'ops_dashboard' },
        ],
    },
    {
        key: 'reports', label: 'Reports', icon: 'chart', children: [
            { heading: 'Performance & Sales' },
            { label: 'Summary', target: 'report_summary' }, { label: 'Margin & Profitability' }, { label: 'Customer Performance' },
            { label: 'Conversion Rates' }, { label: 'Volume & Passengers' }, { label: 'Sales Pipeline' },
            { label: 'Order Graphs' }, { label: 'Regional' }, { label: 'Traffic Source' },
            { heading: 'Operations' },
            { label: 'Driver Scorecard' }, { label: 'Driver Coverage' }, { label: 'Driver Allocation' },
            { label: 'Change Requests' }, { label: 'Audit Log' }, { label: 'Feedback' }, { label: 'Emails' },
            { label: 'Email Delivery' },
            { heading: 'Finance' },
            { label: 'AR Aging' }, { label: 'Driver Invoices Not Received' }, { label: 'Invoice Exports' },
            { heading: 'Exports' },
            { label: 'Order Exports' },
            { heading: 'Intelligence' },
            { label: 'Regional Insights' }, { label: 'Lead Source & Website' },
        ],
    },
    { key: 'settings', label: 'Settings', icon: 'gear' },
];

const STAGE_DEFS = [
    { key: 'enquiry', label: 'Enquiry', probability: 10 },
    { key: 'quoted', label: 'Quoted', probability: 30 },
    { key: 'negotiating', label: 'Negotiating', probability: 60 },
    { key: 'won', label: 'Won', probability: 100 },
    { key: 'lost', label: 'Lost', probability: 0 },
];

const ORDER_STATUS_TABS = [
    { key: 'all', label: 'All' },
    { key: 'quote', label: 'Quotes' },
    { key: 'unconfirmed', label: 'Unconfirmed' },
    { key: 'confirmed', label: 'Confirmed' },
    { key: 'completed', label: 'Completed' },
    { key: 'cancelled', label: 'Cancelled' },
];

export class TransportersShell extends Component {
    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.user = useService("user");

        this.state = useState({
            activePage: 'dashboard',
            isLoading: true,
            expandedGroups: {},
            placeholderLabel: '',
            showUserMenu: false,
            theme: 'light',
            notificationsOn: (typeof Notification !== 'undefined' && Notification.permission === 'granted'),

            // dashboard
            tiles: {},
            currencySymbol: '',
            activeTile: 'quotes',
            activeScope: 'all',
            tableTitle: 'All Quotes',
            tableRows: [],
            dashSearch: '',
            dashPageSize: 10,
            dashPage: 1,

            // orders
            ordersRows: [],
            ordersSearch: '',
            ordersStatus: 'all',
            ordersViewMode: 'list',
            ordersAdvancedSearchOpen: false,
            ordersFavs: [],
            pipeModalOpen: false,
            ordersAdv: {
                quickDate: '', startDate: '', endDate: '', dateType: 'travel_date',
                orderStatus: [], salesStatus: [], paymentStatus: [], driverAssigned: [],
                salesperson: [], tagsMode: 'any', tags: '', customer: '', instantPriced: '',
            },
            ordersPage: 1,
            ordersPageSize: 10,
            ordersSortField: 'id',
            ordersSortDir: 'desc',
            ordersSelected: {},
            ordersBulkAction: '',

            // new order (full-page create flow)
            orderNewDraft: {
                company_name: '', customer_name: '', customer_email: '', customer_phone: '',
                enquiry_source: '', passenger_name: '', passenger_position: '',
                passenger_email: '', passenger_phone: '',
                legs: [], lines: [],
            },
            orderNewLegFormOpen: false,
            orderNewLegDraft: { pickup_location: '', drop_location: '', travel_date: '', travel_time: '', vehicle_id: '', driver_id: '' },
            legTimeField: null,
            orderNewLineFormOpen: false,
            orderNewLineDraft: { name: '', quantity: 1, price_unit: 0 },
            orderNewSaving: false,
            orderNewTried: false,
            legSuggest: { start: [], end: [], via: [] },
            legCoords: { start: null, end: null, via: null },
            legEdit: { start: false, end: false, via: false },
            legMaxed: false,
            legMap: {
                start: 'https://www.openstreetmap.org/export/embed.html?bbox=-0.2%2C51.42%2C0.05%2C51.60&layer=mapnik',
                end: 'https://www.openstreetmap.org/export/embed.html?bbox=-0.2%2C51.42%2C0.05%2C51.60&layer=mapnik',
            },

            // customers
            customersRows: [],
            customersSearch: '',
            customersPage: 1,
            customersPageSize: 10,
            customersSortField: 'id',
            customersSortDir: 'asc',
            customersAdvancedSearchOpen: false,
            customersCategoryFilter: [],
            customersStaffFilter: [],
            customersOrdersBound: 'min',
            customersContact: '',
            customersTagText: '',
            customersTagMode: 'any',
            childNamesMap: {},
            customerDraft: {},
            customerEditId: null,
            customersExportOpen: false,
            customersColsOpen: false,
            customersSaveFav: false,
            customersExportCols: { cust_id: true, company_name: true, customer_name: true, registered_name: true, tax_number: false, category: true, staff_assigned: true, customer_email: true, customer_phone: true, customer_website: false, customer_facebook: false, customer_skype: false, credit_limit: true },
            customerViewId: null,
            customerViewMenu: '',
            customerView: null,
            customersFlash: '',
            customersQuickDate: '',
            customersDateType: 'created',
            customersDateStart: '',
            customersDateEnd: '',
            customersNameEmail: '',
            customersOrdersMin: '',
            customersOrdersMax: '',
            customersOrdersMode: 'all',
            categoryMap: {},
            staffOptionsRows: [],

            // drivers
            driversRows: [],
            driversSearch: '',

            // transport (vehicles)
            vehiclesRows: [],
            vehicleTypeRows: [],
            vehiclesSearch: '',
            vehiclesStatus: 'all',
            vehicleDraft: null,
            vehicleEditId: null,
            vehicleErrors: {},

            // daily job sheet (drivers)
            jobSheetRows: [],
            jobSheetFrom: '',
            jobSheetTo: '',
            jobSheetShow: '10',
            jobSheetSearch: '',
            jobSheetSchedule: false,
            jobSheetSelected: [],
            jobSheetSubject: '',
            jobSheetMessage: '',

            // vehicle check forms (drivers settings)
            vehicleChecksRows: [],
            vehicleCheckDraft: null,
            vehicleCheckEditId: null,

            // finance
            financeTab: 'unpaid',
            financeRows: [],
        });

        onWillStart(async () => {
            await this.fetchDashboard();
            await this.fetchDashboardTable();
            this.state.isLoading = false;
        });

        onMounted(() => {
            document.body.classList.add('tp_shell_active');
        });
        onWillUnmount(() => {
            document.body.classList.remove('tp_shell_active');
        });

        useExternalListener(window, "click", (ev) => {
            if (this.state.showUserMenu && !ev.target.closest('.tp_user_chip') && !ev.target.closest('.tp_user_menu')) {
                this.state.showUserMenu = false;
            }
        });
    }

    // ── User menu ────────────────────────────────────────────────
    toggleUserMenu(ev) {
        ev.stopPropagation();
        this.state.showUserMenu = !this.state.showUserMenu;
    }

    onProfile() {
        this.state.showUserMenu = false;
        this.action.doAction("base.action_res_users_my");
    }

    onAccount() {
        this.state.showUserMenu = false;
        this.action.doAction("base.action_res_users_my");
    }

    onToggleNotifications() {
        if (typeof Notification === 'undefined') return;
        if (Notification.permission === 'granted') {
            this.state.notificationsOn = true;
            return;
        }
        Notification.requestPermission().then((perm) => {
            this.state.notificationsOn = perm === 'granted';
        });
    }

    setTheme(theme) {
        this.state.theme = theme;
    }

    get appClass() {
        return this.state.theme === 'dark' ? 'tp_app tp_theme_dark' : 'tp_app';
    }

    onLogout() {
        window.location.href = "/web/session/logout";
    }

    // ── Navigation ────────────────────────────────────────────────
    get sidebarItems() { return SIDEBAR_ITEMS; }

    get pageLabel() {
        if (this.state.activePage === 'placeholder') return this.state.placeholderLabel;
        if (this.state.activePage === 'vehicle_new' && this.state.vehicleEditId) return 'Edit Vehicle';
        const labels = {
            dashboard: 'Dashboard', orders: 'Orders', order_new: 'New Order', repeats: 'Repeats', vehicle_new: 'Add Vehicle', aged_debtors: 'Aged Debtors', outstanding_payments: 'Outstanding Payments', non_invoiced: 'Non-Invoiced', invoices: 'Invoices', payments: 'Payments', driver_invoices: 'Drivers Invoices', affiliates: 'Affiliate Referrals', accounting_exports: 'Accounting Exports', view_on_map: 'View on map', transport_list: 'View List', job_calendar: 'Job Calendar View', scheduler: 'Scheduler', ops_dashboard: 'Ops Dashboard',
            customers: 'Customers', drivers: 'Drivers', transport: 'Vehicles', finance: 'Finance',
            settings: 'Settings',
        };
        return labels[this.state.activePage] || 'Dashboard';
    }

    get pageParentLabel() {
        const parents = { repeats: 'Orders', vehicle_new: 'Vehicles', view_on_map: 'Transport' };
        return parents[this.state.activePage] || null;
    }

    async setPage(key) {
        if (this.state.activePage === key) return;
        this.state.activePage = key;
        await this.loadPage(key);
    }

    onSidebarTopClick(item) {
        if (item.children) {
            // Accordion: only one group open at a time, matching the
            // reference app — opening a new one closes whichever was open.
            const wasOpen = this.isGroupExpanded(item.key);
            this.state.expandedGroups = {};
            if (!wasOpen) this.state.expandedGroups[item.key] = true;
            return;
        }
        this.state.expandedGroups = {};
        this.setPage(item.key);
    }

    isGroupExpanded(key) { return !!this.state.expandedGroups[key]; }
    get anyGroupExpanded() { return Object.values(this.state.expandedGroups).some(Boolean); }

    isTopActive(item) {
        if (item.children) return this.isGroupExpanded(item.key);
        return this.state.activePage === item.key && !this.anyGroupExpanded;
    }

    async onSidebarLeafClick(leaf) {
        if (leaf.target) {
            await this.setPage(leaf.target);
        } else if (leaf.action === 'new_order') {
            await this.goToNewOrder();
        } else if (leaf.action === 'new_customer') {
            this.openNewCustomerPage();
        } else if (leaf.action === 'new_driver') {
            this.openAddDriver();
        } else {
            this.state.placeholderLabel = leaf.label;
            this.state.activePage = 'placeholder';
        }
    }

    async loadPage(key) {
        if (key === 'customer_new') {
            if (!this.state.staffOptionsRows || !this.state.staffOptionsRows.length) await this.fetchCustomers();
            return;
        }
        if (key === 'orders') return this.fetchOrders();
        if (key === 'repeats') return;
        if (key === 'followups') return this.fetchFollowups();
        if (key === 'report_summary') return this.fetchReportSummary();
        if (key === 'order_new') {
            if (!this.state.vehiclesRows.length) await this.fetchVehicles();
            if (!this.state.driversRows.length) await this.fetchDrivers();
            return;
        }
        if (key === 'customers') return this.fetchCustomers();
        if (key === 'drivers') return this.fetchDrivers();
        if (key === 'transport') {
            await this.fetchVehicleTypes();
            return this.fetchVehicles();
        }
        if (key === 'daily_jobsheet') return this.fetchJobSheetDrivers();
        if (key === 'vehicle_checks') return this.fetchVehicleChecks();
        if (key === 'vehicle_checks_review') return;
        if (key === 'aged_debtors') return this.fetchAgedDebtors();
        if (key === 'outstanding_payments') return this.fetchOutstandingPayments();
        if (key === 'non_invoiced') return this.fetchNonInvoiced();
        if (key === 'invoices') return this.fetchInvoices();
        if (key === 'payments') return this.fetchPayments();
        if (key === 'driver_invoices') return this.fetchDriverInvoices();
        if (key === 'accounting_exports') return this.fetchAccountingExports();
        if (key === 'view_on_map') return this.fetchViewOnMap();
        if (key === 'transport_list') return this.fetchViewList();
        if (key === 'job_calendar') return this.fetchJobCalendar();
        if (key === 'scheduler') return this.fetchScheduler();
        if (key === 'ops_dashboard') return this.fetchOpsDashboard();
        if (key === 'finance') return this.fetchFinance();
        if (key === 'dashboard') {
            await this.fetchDashboard();
            return this.fetchDashboardTable();
        }
    }

    async reloadCurrentPage() {
        await this.loadPage(this.state.activePage);
    }

    get userName() { return this.user.name || ''; }
    get userInitial() { return (this.user.name || '?').charAt(0).toUpperCase(); }
    get currencySymbolDisplay() { return this.state.currencySymbol || '₹'; }

    goToAppsHome() {
        this.action.doAction("menu");
    }

    // ── Record dialogs (reuse native Odoo forms) ────────────────────
    async openRecordDialog(resModel, resId) {
        if (resModel === 'transporters.order' && resId) {
            const row = this.state.ordersRows.find((r) => r.id === resId);
            if (row && !row.is_opened) {
                row.is_opened = true;
                this.orm.write('transporters.order', [resId], { is_opened: true });
            }
        }
        await this.action.doAction(
            {
                type: "ir.actions.act_window",
                res_model: resModel,
                views: [[false, "form"]],
                target: "new",
                res_id: resId || false,
            },
            { onClose: () => this.reloadCurrentPage() }
        );
    }

    onQuickAdd() {
        if (this.state.activePage === 'transport') {
            this.openAddVehicle();
            return;
        }
        const map = {
            orders: 'transporters.order',
            order_new: 'transporters.order',
            customers: 'res.partner',
            drivers: 'transporters.driver',
            transport: 'transporters.vehicle',
        };
        const model = map[this.state.activePage] || 'transporters.order';
        if (model === 'transporters.order') {
            this.goToNewOrder();
            return;
        }
        if (model === 'res.partner') {
            this.openNewCustomerPage();
            return;
        }
        this.openRecordDialog(model, false);
    }

    // ── Dashboard ────────────────────────────────────────────────
    get tileOrder() { return TILE_ORDER; }
    tileIcon(key) { return TILE_ICONS[key] || 'cart'; }

    async fetchDashboard() {
        const result = await this.orm.call("transporters.dashboard", "get_dashboard_data", []);
        this.state.tiles = result.tiles;
        this.state.currencySymbol = result.currency_symbol;
    }

    async fetchDashboardTable() {
        const result = await this.orm.call("transporters.dashboard", "get_tile_orders", [this.state.activeTile, this.state.activeScope]);
        this.state.tableTitle = result.title;
        this.state.tableRows = result.rows;
    }

    async onTileClick(key) {
        if (this.state.activeTile === key) {
            this.state.activeScope = this.state.activeScope === 'all' ? 'me' : 'all';
        } else {
            this.state.activeTile = key;
            this.state.activeScope = 'all';
        }
        this.state.dashPage = 1;
        await this.fetchDashboardTable();
    }

    onDashSearchInput(ev) { this.state.dashSearch = ev.target.value; this.state.dashPage = 1; }
    onDashPageSize(ev) { this.state.dashPageSize = parseInt(ev.target.value, 10) || 10; this.state.dashPage = 1; }
    onDashPrevPage() { this.state.dashPage = Math.max(1, this.state.dashPage - 1); }
    onDashNextPage() { this.state.dashPage = Math.min(this.dashTotalPages, this.state.dashPage + 1); }

    get filteredDashRowsAll() {
        const kw = (this.state.dashSearch || '').toLowerCase().trim();
        let rows = this.state.tableRows;
        if (kw) {
            rows = rows.filter((r) =>
                (r.order || '').toLowerCase().includes(kw) ||
                (r.customer || '').toLowerCase().includes(kw) ||
                (r.vehicle || '').toLowerCase().includes(kw) ||
                (r.driver || '').toLowerCase().includes(kw)
            );
        }
        return rows;
    }

    get dashTotal() { return this.filteredDashRowsAll.length; }
    get dashTotalPages() { return Math.max(1, Math.ceil(this.dashTotal / this.state.dashPageSize)); }
    get dashFromRecord() { return this.dashTotal ? (this.state.dashPage - 1) * this.state.dashPageSize + 1 : 0; }
    get dashToRecord() { return Math.min(this.state.dashPage * this.state.dashPageSize, this.dashTotal); }

    get filteredDashRows() {
        const start = (this.state.dashPage - 1) * this.state.dashPageSize;
        return this.filteredDashRowsAll.slice(start, start + this.state.dashPageSize);
    }

    openOrderFromDash(id) { this.openRecordDialog('transporters.order', id); }

    // ── Orders page ──────────────────────────────────────────────
    get orderStatusTabs() { return ORDER_STATUS_TABS; }
    get stageDefs() { return STAGE_DEFS; }

    async fetchOrders() {
        const domain = this.state.ordersStatus === 'all' ? [] : [['state', '=', this.state.ordersStatus]];
        const rows = await this.orm.searchRead(
            'transporters.order', domain,
            ['name', 'customer_id', 'travel_date', 'travel_time', 'pickup_location', 'drop_location', 'cargo',
             'vehicle_id', 'driver_id', 'user_id', 'amount_total', 'state', 'payment_state', 'stage',
             'is_opened', 'write_date'],
            { order: 'id desc', limit: 200 }
        );
        this.state.ordersRows = rows;
        this.state.ordersSelected = {};
    }

    async setOrdersStatus(key) {
        this.state.ordersStatus = key;
        this.state.ordersPage = 1;
        await this.fetchOrders();
    }

    setOrdersViewMode(mode) { this.state.ordersViewMode = mode; }
    toggleOrdersAdvancedSearch() { this.state.ordersAdvancedSearchOpen = !this.state.ordersAdvancedSearchOpen; }

    onOrdersSearchInput(ev) {
        this.state.ordersSearch = ev.target.value;
        this.state.ordersPage = 1;
    }

    // ── Orders list: sorting ─────────────────────────────────────
    onOrdersSortClick(field) {
        if (this.state.ordersSortField === field) {
            this.state.ordersSortDir = this.state.ordersSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            this.state.ordersSortField = field;
            this.state.ordersSortDir = 'asc';
        }
    }

    sortIconClass(field) {
        return this.state.ordersSortField === field ? 'tp_sort_icon tp_sort_icon_active' : 'tp_sort_icon';
    }

    get sortedOrdersRows() {
        const field = this.state.ordersSortField;
        const dir = this.state.ordersSortDir === 'asc' ? 1 : -1;
        const rows = [...this.filteredOrdersRows];
        rows.sort((a, b) => {
            let va, vb;
            if (field === 'customer') {
                va = this.m2oName(a.customer_id); vb = this.m2oName(b.customer_id);
            } else if (field === 'travel_date') {
                va = a.travel_date || ''; vb = b.travel_date || '';
            } else if (field === 'amount_total') {
                va = a.amount_total || 0; vb = b.amount_total || 0;
            } else {
                va = a.id; vb = b.id;
            }
            if (va < vb) return -1 * dir;
            if (va > vb) return 1 * dir;
            return 0;
        });
        return rows;
    }

    // ── Orders list: pagination ─────────────────────────────────
    onOrdersPageSize(ev) { this.state.ordersPageSize = parseInt(ev.target.value, 10) || 10; this.state.ordersPage = 1; }
    onOrdersPrevPage() { this.state.ordersPage = Math.max(1, this.state.ordersPage - 1); }
    onOrdersNextPage() { this.state.ordersPage = Math.min(this.ordersTotalPages, this.state.ordersPage + 1); }
    goToOrdersPage(page) { this.state.ordersPage = page; }

    get ordersTotal() { return this.sortedOrdersRows.length; }
    get ordersAllTotal() { return this.state.ordersRows.length; }
    get ordersTotalPages() { return Math.max(1, Math.ceil(this.ordersTotal / this.state.ordersPageSize)); }
    get ordersFromRecord() { return this.ordersTotal ? (this.state.ordersPage - 1) * this.state.ordersPageSize + 1 : 0; }
    get ordersToRecord() { return Math.min(this.state.ordersPage * this.state.ordersPageSize, this.ordersTotal); }

    get ordersPageNumbers() {
        const total = this.ordersTotalPages;
        const nums = [];
        for (let i = 1; i <= total; i++) nums.push(i);
        return nums;
    }

    get pagedOrdersRows() {
        const start = (this.state.ordersPage - 1) * this.state.ordersPageSize;
        return this.sortedOrdersRows.slice(start, start + this.state.ordersPageSize);
    }

    // ── Orders list: row selection + bulk actions ────────────────
    isOrderSelected(id) { return !!this.state.ordersSelected[id]; }

    toggleOrderSelected(id, ev) {
        ev.stopPropagation();
        const sel = { ...this.state.ordersSelected };
        if (sel[id]) delete sel[id]; else sel[id] = true;
        this.state.ordersSelected = sel;
    }

    selectAllOrdersOnPage() {
        const sel = { ...this.state.ordersSelected };
        this.pagedOrdersRows.forEach((r) => { sel[r.id] = true; });
        this.state.ordersSelected = sel;
    }

    selectNoneOrders() { this.state.ordersSelected = {}; }

    get selectedOrderIds() { return Object.keys(this.state.ordersSelected).filter((k) => this.state.ordersSelected[k]).map((k) => parseInt(k, 10)); }

    onOrdersBulkActionChange(ev) { this.state.ordersBulkAction = ev.target.value; }

    async onOrdersBulkGo() {
        const ids = this.selectedOrderIds;
        if (!ids.length || !this.state.ordersBulkAction) return;
        const target = this.state.ordersBulkAction;
        const LABELS = { cancelled: 'Cancel', unconfirmed: 'Reserved', confirmed: 'Confirmed', completed: 'Completed' };
        if (!LABELS[target]) return;
        if (!window.confirm(`Set ${ids.length} selected order(s) to ${LABELS[target]}?`)) return;
        await this.orm.write('transporters.order', ids, { state: target });
        this.state.ordersSelected = {};
        this.state.ordersBulkAction = '';
        await this.fetchOrders();
    }

    // ── Orders list: row actions ──────────────────────────────────
    onEditOrderRow(id, ev) {
        ev.stopPropagation();
        this.openRecordDialog('transporters.order', id);
    }

    async onDeleteOrderRow(id, ev) {
        ev.stopPropagation();
        if (!window.confirm('Delete this order?')) return;
        await this.orm.unlink('transporters.order', [id]);
        await this.fetchOrders();
    }

    // ── Orders list: cell composition ─────────────────────────────
    cargoLabel(row) { return row.cargo || 'N/A'; }

    staffLabel(row) { return this.m2oName(row.driver_id) || 'Unassigned'; }

    valueLabel(row) {
        return row.amount_total > 0
            ? `${this.currencySymbolDisplay}${this.formatAmount(row.amount_total)}`
            : 'Pending';
    }

    openedLabel(row) { return row.is_opened ? 'Opened' : 'Unopened'; }

    get kanbanColumns() {
        const kw = (this.state.ordersSearch || '').toLowerCase().trim();
        let rows = this.state.ordersRows;
        if (kw) {
            rows = rows.filter((r) =>
                (r.name || '').toLowerCase().includes(kw) ||
                (this.m2oName(r.customer_id) || '').toLowerCase().includes(kw) ||
                (r.pickup_location || '').toLowerCase().includes(kw)
            );
        }
        return STAGE_DEFS.map((def) => {
            const orders = rows.filter((r) => (r.stage || 'enquiry') === def.key);
            const total = orders.reduce((sum, r) => sum + (r.amount_total || 0), 0);
            const weighted = total * (def.probability / 100);
            return { ...def, orders, count: orders.length, total, weighted };
        });
    }

    // Pipeline popup (Orders > Pipeline): live values per stage, configured probabilities, and totals.
    get pipelineSummary() {
        const cols = this.kanbanColumns;
        const byKey = (k) => cols.find((c) => c.key === k) || { count: 0, total: 0 };
        const open = cols.filter((c) => c.key !== 'won' && c.key !== 'lost');
        const openTotal = open.reduce((s, c) => s + c.total, 0);
        const expectedWon = open.reduce((s, c) => s + c.weighted, 0);
        const won = byKey('won').count;
        const lost = byKey('lost').count;
        const winRate = won + lost ? (won / (won + lost)) * 100 : 0;
        let cumTotal = 0;
        let cumWeighted = 0;
        const rows = cols.map((c) => {
            cumTotal += c.total;
            cumWeighted += c.weighted;
            return { key: c.key, label: c.label, count: c.count, total: c.total, cumTotal, prob: c.probability, cumWeighted };
        });
        const totalCount = cols.reduce((s, c) => s + c.count, 0);
        return { rows, openTotal, expectedWon, won, lost, totalCount, winRate: winRate.toFixed(1) };
    }

    openPipelineModal() { this.state.pipeModalOpen = true; }
    closePipelineModal() { this.state.pipeModalOpen = false; }

    // The popup's "Full pipeline report" link opens the stage board (Kanban view).
    pipelineFullReport() {
        this.state.pipeModalOpen = false;
        this.setOrdersViewMode('kanban');
    }

    vehicleLabel(row) {
        return this.m2oName(row.vehicle_id);
    }

    daysInStage(row) {
        if (!row.write_date) return '';
        const updated = new Date(row.write_date.replace(' ', 'T') + 'Z');
        const diffMs = Date.now() - updated.getTime();
        const days = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
        return days + 'd in stage';
    }

    formatTravelDate(row) {
        if (!row.travel_date) return '';
        const d = new Date(row.travel_date + 'T00:00:00');
        const label = d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' });
        return row.travel_time ? `${label}, ${row.travel_time}` : label;
    }

    get filteredOrdersRows() {
        const kw = (this.state.ordersSearch || '').toLowerCase().trim();
        const a = this.state.ordersAdv;
        let rows = this.state.ordersRows;
        if (kw) {
            rows = rows.filter((r) =>
                (r.name || '').toLowerCase().includes(kw) ||
                (this.m2oName(r.customer_id) || '').toLowerCase().includes(kw) ||
                (this.m2oName(r.vehicle_id) || '').toLowerCase().includes(kw) ||
                (this.m2oName(r.driver_id) || '').toLowerCase().includes(kw)
            );
        }
        // Only options that have matching data in this module filter the list; the rest are shown but ignored.
        const stateOpts = a.orderStatus.filter((v) => ['quote', 'unconfirmed', 'confirmed', 'completed', 'cancelled'].includes(v));
        if (stateOpts.length) rows = rows.filter((r) => stateOpts.includes(r.state));
        if (a.salesStatus.length) rows = rows.filter((r) => a.salesStatus.includes(r.stage));
        const payOpts = a.paymentStatus.filter((v) => ['not_paid', 'partial', 'paid'].includes(v));
        if (payOpts.length) rows = rows.filter((r) => payOpts.includes(r.payment_state));
        const startIso = this.dmyToIso(a.startDate);
        const endIso = this.dmyToIso(a.endDate);
        if (startIso) rows = rows.filter((r) => (r.travel_date || '') >= startIso);
        if (endIso) rows = rows.filter((r) => (r.travel_date || '') <= endIso);
        if (a.salesperson.length) rows = rows.filter((r) => a.salesperson.includes(this.m2oName(r.user_id) || 'Unassigned'));
        const driverOpts = a.driverAssigned.filter((v) => ['not_assigned', 'assigned'].includes(v));
        if (driverOpts.length === 1) {
            rows = driverOpts[0] === 'assigned' ? rows.filter((r) => !!r.driver_id) : rows.filter((r) => !r.driver_id);
        }
        if (a.customer) {
            const c = a.customer.toLowerCase().trim();
            rows = rows.filter((r) => (this.m2oName(r.customer_id) || '').toLowerCase().includes(c));
        }
        return rows;
    }

    get quickDateOptions() {
        return ['Today', 'Yesterday', 'Tomorrow', 'Past 7 Days', 'Past 14 Days', 'Past 30 Days',
            'Next 7 days', 'Next 3 days', 'Next 14 days', 'Next 30 Days', 'Last Month (Nov)',
            'This Month (Dec)', 'Next Month (Jan)', 'This Year (2026)', 'Past 3 Months', 'Past 6 Months',
            'Past 1 Year', 'Next 3 Months', 'Next 6 Months', 'Next 1 Year', 'Custom range'];
    }

    get ordersSalespeople() {
        const names = new Set();
        (this.state.ordersRows || []).forEach((r) => { const n = this.m2oName(r.user_id); if (n) names.add(n); });
        return [...names].sort();
    }

    // Favourite searches (Orders): the star asks for a name and keeps it as a chip, as on View List.
    addOrdersFav() {
        const name = window.prompt('Pease enter name of favourite searches');
        if (!name || !name.trim()) return;
        this.state.ordersFavs = [...this.state.ordersFavs, name.trim()];
        window.alert('Saved');
    }

    removeOrdersFav(i) {
        this.state.ordersFavs = this.state.ordersFavs.filter((_, j) => j !== i);
    }

    setOrdersAdv(key, value) {
        this.state.ordersAdv[key] = value;
        this.state.ordersPage = 1;
    }

    onOrdersAdvValue(key, ev) { this.setOrdersAdv(key, ev.target.value); }

    openOrdersAdvDate(ev) {
        // Open the browser's calendar as soon as the date field is clicked
        try { if (ev.target.showPicker) ev.target.showPicker(); } catch (e) { /* not allowed in this browser state */ }
    }

    onOrdersAdvMulti(key, ev) {
        this.setOrdersAdv(key, [...ev.target.selectedOptions].map((o) => o.value).filter(Boolean));
    }

    clearOrdersAdv() {
        this.state.ordersAdv = {
            quickDate: '', startDate: '', endDate: '', dateType: 'travel_date',
            orderStatus: [], salesStatus: [], paymentStatus: [], driverAssigned: [],
            salesperson: [], tagsMode: 'any', tags: '', customer: '', instantPriced: '',
        };
        this.state.ordersPage = 1;
    }

    // ── Reports > Summary: headline KPIs vs the previous period, period graph, period stats,
    //    sales staff performance and top vehicle / journey types, as on the reference. ──
    async fetchReportSummary() {
        const orders = await this.orm.searchRead('transporters.order', [],
            ['name', 'customer_id', 'state', 'stage', 'create_date', 'amount_total', 'amount_paid', 'user_id', 'leg_ids'], { limit: 5000 });
        const ids = orders.reduce((acc, o) => acc.concat(o.leg_ids || []), []);
        const legs = ids.length ? await this.orm.searchRead('transporters.order.leg', [['id', 'in', ids]], ['order_id', 'vehicle_type'], { limit: 10000 }) : [];
        this.state.sumOrders = orders.map((o) => ({ ...o, created: o.create_date ? new Date(o.create_date.replace(' ', 'T') + 'Z') : null }));
        const vt = {};
        legs.forEach((l) => { if (l.order_id && l.vehicle_type) vt[l.order_id[0]] = l.vehicle_type; });
        this.state.sumVehicle = vt;
    }

    get sumPeriod() { return this.state.sumPeriodKey || 'monthly'; }

    setSumPeriod(key) { this.state.sumPeriodKey = key; }

    get sumPeriodLabel() {
        return { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', fixed: 'Fixed', rolling: 'Rolling' }[this.sumPeriod] || 'Monthly';
    }

    // Current and previous ranges for the chosen period (local time).
    get sumRanges() {
        const now = new Date();
        const day = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
        const today = day(now, 0);
        const weekday = (today.getDay() + 6) % 7;
        const monday = day(today, -weekday);
        const month = new Date(now.getFullYear(), now.getMonth(), 1);
        let cur, prev;
        switch (this.sumPeriod) {
            case 'daily': cur = [today, day(today, 1)]; prev = [day(today, -1), today]; break;
            case 'weekly': cur = [monday, day(monday, 7)]; prev = [day(monday, -7), monday]; break;
            case 'rolling': cur = [day(today, -29), day(today, 1)]; prev = [day(today, -59), day(today, -29)]; break;
            default: cur = [month, new Date(now.getFullYear(), now.getMonth() + 1, 1)];
                prev = [new Date(now.getFullYear(), now.getMonth() - 1, 1), month];
        }
        return { cur, prev };
    }

    sumIn(range, o) { return !!o.created && o.created >= range[0] && o.created < range[1]; }

    get sumKpis() {
        const { cur, prev } = this.sumRanges;
        const rows = this.state.sumOrders || [];
        const metric = (fn) => {
            const c = rows.filter((o) => this.sumIn(cur, o) && fn(o));
            const p = rows.filter((o) => this.sumIn(prev, o) && fn(o));
            const amount = c.reduce((s, o) => s + (o.amount_total || 0), 0);
            const change = p.length ? Math.round(((c.length - p.length) / p.length) * 100) : null;
            return { n: c.length, amount, prev: p.length, change };
        };
        return [
            { label: 'New enquiries', icon: 'question', ...metric(() => true), sub: true },
            { label: 'Reservations', icon: 'bookmark', ...metric((o) => o.state === 'unconfirmed') },
            { label: 'Confirmed', icon: 'check', ...metric((o) => o.state === 'confirmed') },
            { label: 'Jobs done', icon: 'flag', ...metric((o) => o.state === 'completed') },
            { label: 'Invoices', icon: 'doc', ...metric((o) => (o.amount_total || 0) > 0) },
            { label: 'Cancelled', icon: 'cancel', ...metric((o) => o.state === 'cancelled') },
        ];
    }

    get sumRangeLabels() {
        // Reference format: "Tue 1st Dec 2026 → Thu 31st Dec 2026".
        const ord = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
        const f = (d) => `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${ord(d.getDate())} ${d.toLocaleDateString('en-GB', { month: 'short' })} ${d.getFullYear()}`;
        const { cur, prev } = this.sumRanges;
        const end = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
        return { cur: `${f(cur[0])} → ${f(end(cur[1]))}`, prev: `${f(prev[0])} → ${f(end(prev[1]))}` };
    }

    // Monthly buckets for the period graph (last three months).
    get sumGraph() {
        const rows = this.state.sumOrders || [];
        const now = new Date();
        const months = [2, 1, 0].map((k) => new Date(now.getFullYear(), now.getMonth() - k, 1));
        const series = [
            { key: 'quote', label: 'Quotes', color: '#f0962d', fn: (o) => o.state === 'quote' },
            { key: 'confirmed', label: 'Confirmed', color: '#22c55e', fn: (o) => o.state === 'confirmed' },
            { key: 'reserved', label: 'Reserved', color: '#6366f1', fn: (o) => o.state === 'unconfirmed' },
            { key: 'done', label: 'Jobs Done', color: '#0ea5e9', fn: (o) => o.state === 'completed' },
        ];
        const cells = months.map((m) => {
            const next = new Date(m.getFullYear(), m.getMonth() + 1, 1);
            const inMonth = rows.filter((o) => this.sumIn([m, next], o));
            return { label: m.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), vals: series.map((s) => inMonth.filter(s.fn).length) };
        });
        const max = Math.max(1, ...cells.flatMap((c) => c.vals));
        return { series, cells, max };
    }

    // Period graph: a line chart over the last six months, one line per stage, as on the reference.
    get sumLine() {
        const rows = this.state.sumOrders || [];
        const now = new Date();
        const months = [5, 4, 3, 2, 1, 0].map((k) => new Date(now.getFullYear(), now.getMonth() - k, 1));
        const series = [
            { key: 'quote', label: 'Quotes', color: '#5d9cec', fn: (o) => o.state === 'quote' },
            { key: 'confirmed', label: 'Confirmed', color: '#5cb85c', fn: (o) => o.state === 'confirmed' },
            { key: 'reserved', label: 'Reserved', color: '#f0ad4e', fn: (o) => o.state === 'unconfirmed' },
            { key: 'done', label: 'Jobs Done', color: '#3aa05c', fn: (o) => o.state === 'completed' },
        ];
        const counts = series.map((s) => months.map((m) => {
            const next = new Date(m.getFullYear(), m.getMonth() + 1, 1);
            return rows.filter((o) => this.sumIn([m, next], o) && s.fn(o)).length;
        }));
        // Grouped bars: one group per month, one bar per stage, as on the reference chart.
        const top = Math.max(3, ...counts.flat());
        const yMax = Math.ceil(top);
        const x0 = 36, x1 = 513, y0 = 40, y1 = 300;
        const group = (x1 - x0) / months.length;
        const barW = (group * 0.7) / series.length;
        const Y = (v) => y1 - (v / yMax) * (y1 - y0);
        const ticks = Array.from({ length: yMax + 1 }, (_, i) => ({ label: String(i), y: Y(i) }));
        // Month name and year on two lines, so the six labels never run into each other.
        const xs = months.map((m, i) => ({
            key: m.getFullYear() + '-' + m.getMonth(),
            month: m.toLocaleDateString('en-GB', { month: 'long' }),
            year: String(m.getFullYear()),
            x: x0 + i * group + group / 2,
        }));
        // Stacked columns: one column per month, split by stage, as on the reference chart.
        const colW = group * 0.55;
        const bars = [];
        months.forEach((m, mi) => {
            let base = 0;
            series.forEach((s, si) => {
                const v = counts[si][mi];
                if (!v) return;
                bars.push({
                    x: x0 + mi * group + (group - colW) / 2,
                    y: Y(base + v),
                    w: colW,
                    h: Y(base) - Y(base + v),
                    color: s.color,
                });
                base += v;
            });
        });
        return { series, ticks, xs, bars };
    }

    // Cancelled Reasons rows: cancelled orders in the current period, split into enquiries and confirmed ones.
    get sumCancelledRows() {
        const { cur } = this.sumRanges;
        const rows = (this.state.sumOrders || []).filter((o) => o.state === "cancelled" && this.sumIn(cur, o));
        const label = (o) => "#" + o.name + " · " + this.m2oName(o.customer_id);
        const enq = rows.filter((o) => o.stage !== "won").map(label);
        const conf = rows.filter((o) => o.stage === "won").map(label);
        const n = Math.max(enq.length, conf.length);
        return Array.from({ length: n }, (_, i) => ({ enq: enq[i] || "", conf: conf[i] || "" }));
    }

    get sumPeriodStats() {
        const rows = this.state.sumOrders || [];
        const now = new Date();
        const windows = [['24 Hours', 1], ['7 Days', 7], ['30 Days', 30], ['90 Days', 90]];
        return windows.map(([label, days]) => {
            const from = new Date(now.getTime() - days * 86400000);
            const w = rows.filter((o) => o.created && o.created >= from && o.created <= now);
            const amt = (list) => list.reduce((s, o) => s + (o.amount_total || 0), 0);
            const cnt = (fn) => w.filter(fn);
            const enq = cnt(() => true);
            return {
                label, enquiry: enq.length, enquiryAmt: amt(enq),
                reservations: cnt((o) => o.state === 'unconfirmed').length,
                confirmed: cnt((o) => o.state === 'confirmed').length,
                cancelled: cnt((o) => o.state === 'cancelled').length,
                openQuotes: cnt((o) => o.state === 'quote').length,
                activeJobs: cnt((o) => o.state === 'confirmed').length,
                payments: w.reduce((s, o) => s + (o.amount_paid || 0), 0),
            };
        });
    }

    get sumStaff() {
        const { cur } = this.sumRanges;
        const rows = (this.state.sumOrders || []).filter((o) => this.sumIn(cur, o));
        const by = {};
        rows.forEach((o) => {
            const name = o.user_id ? o.user_id[1] : 'Unassigned';
            by[name] = by[name] || { name, enquiry: 0, reservations: 0, confirmed: 0, cancelled: 0, openQuotes: 0, activeJobs: 0 };
            const r = by[name];
            r.enquiry += 1;
            if (o.state === 'unconfirmed') r.reservations += 1;
            if (o.state === 'confirmed') r.confirmed += 1;
            if (o.state === 'cancelled') r.cancelled += 1;
            if (o.state === 'quote') r.openQuotes += 1;
            if (o.state === 'confirmed') r.activeJobs += 1;
        });
        const q = (this.state.sumStaffSearch || '').toLowerCase().trim();
        return Object.values(by)
            .filter((r) => !q || r.name.toLowerCase().includes(q))
            .map((r) => ({ ...r, conversion: r.enquiry ? Math.round((r.confirmed / r.enquiry) * 100) : 0 }));
    }

    get sumVehicles() {
        const { cur } = this.sumRanges;
        const rows = (this.state.sumOrders || []).filter((o) => this.sumIn(cur, o));
        const vt = this.state.sumVehicle || {};
        const by = {};
        rows.forEach((o) => {
            const v = vt[o.id];
            if (!v) return;
            by[v] = by[v] || { name: v, enquiry: 0, confirmed: 0 };
            if (o.state === 'confirmed' || o.state === 'completed') by[v].confirmed += 1; else by[v].enquiry += 1;
        });
        return Object.values(by).sort((a, b) => (b.enquiry + b.confirmed) - (a.enquiry + a.confirmed));
    }

    get sumJourneyNotSet() {
        const { cur } = this.sumRanges;
        const rows = (this.state.sumOrders || []).filter((o) => this.sumIn(cur, o));
        return { enquiry: rows.filter((o) => o.state !== 'confirmed' && o.state !== 'completed').length, confirmed: rows.filter((o) => o.state === 'confirmed' || o.state === 'completed').length };
    }

    // ── Followups: orders grouped by the follow-up stage they need, as on the reference ──
    async fetchFollowups() {
        const rows = await this.orm.searchRead('transporters.order', [],
            ['name', 'customer_id', 'state', 'amount_total', 'amount_paid', 'amount_due', 'leg_ids', 'user_id', 'create_date', 'passenger_phone', 'passenger_email'], { limit: 500 });
        const ids = rows.reduce((acc, r) => acc.concat(r.leg_ids || []), []);
        const legs = ids.length ? await this.orm.searchRead('transporters.order.leg', [['id', 'in', ids]], ['order_id', 'driver_id'], { limit: 2000 }) : [];
        const driverByOrder = {};
        legs.forEach((l) => {
            if (l.driver_id && l.order_id && !driverByOrder[l.order_id[0]]) driverByOrder[l.order_id[0]] = l.driver_id[1];
        });
        this.state.followupsRows = rows.map((r) => ({
            ...r, driver: driverByOrder[r.id] || '', staff: r.user_id ? r.user_id[1] : '',
        }));
    }

    // Staff names from the orders, for the second dropdown (after "My orders" and "All staff").
    get followupsStaffOptions() {
        const names = [...new Set((this.state.followupsRows || []).map((r) => r.staff).filter(Boolean))];
        return names.sort();
    }

    setFollowupsStaff(ev) { this.state.followupsStaff = ev.target.value; this.state.followupsPage = 1; }

    // Row icons, as on the reference: + expands the order's details, phone opens "Log a call".
    toggleFuExpand(id) {
        this.state.fuExpanded = this.state.fuExpanded === id ? null : id;
        this.state.fuCall = null;
    }

    toggleFuCall(id) {
        this.state.fuCall = this.state.fuCall === id ? null : id;
        this.state.fuExpanded = null;
        this.state.fuCallText = '';
    }

    setFuCallText(ev) { this.state.fuCallText = ev.target.value; }

    // The Call dialog shows the order picked by the phone button.
    get fuCallRow() {
        return (this.state.followupsRows || []).find((r) => r.id === this.state.fuCall) || null;
    }

    closeFuCall() { this.state.fuCall = null; this.state.fuCallText = ''; }

    // Send Email dialog, opened by the envelope button. Sending needs a mail service this app doesn't have
    // yet, so Send keeps the email in the order's Recent Emails and marks it as not sent.
    get fuEmailRow() {
        return (this.state.followupsRows || []).find((r) => r.id === this.state.fuEmail) || null;
    }

    fuEmailsFor(id) { return (this.state.fuEmailLog || {})[id] || []; }

    openFuEmail(row) {
        const d = this.state.fuEmailDraft || {};
        this.state.fuEmailDraft = {
            to: row.passenger_email || '',
            cc: false,
            subject: `Thank you for your enquiry #${row.name}`,
            body: `Dear ${this.m2oName(row.customer_id) || 'customer'},\n\nThank you for your enquiry which has been received.\n\nOur staff are working on your quote which will be sent to you soon.\n\nYou can view the details of your trip on the link below.\n\n[ORDER_LINK]`,
            tag: '',
            orderLink: d.orderLink !== false,
            attach: d.attach !== false,
        };
        this.state.fuEmail = row.id;
    }

    closeFuEmail() { this.state.fuEmail = null; }

    setFuEmailField(field, ev) {
        const v = ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value;
        this.state.fuEmailDraft = { ...(this.state.fuEmailDraft || {}), [field]: v };
    }

    get fuEmailWordCount() {
        const t = ((this.state.fuEmailDraft || {}).body || '').trim();
        return t ? t.split(/\s+/).length : 0;
    }

    saveFuEmail(id) {
        const d = this.state.fuEmailDraft || {};
        if (!d.to) return;
        const entry = {
            when: new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }),
            to: d.to, subject: d.subject || '', sent: false,
        };
        this.state.fuEmailLog = { ...(this.state.fuEmailLog || {}), [id]: [entry, ...this.fuEmailsFor(id)] };
        this.state.fuEmail = null;
    }

    // Expanded order panel: tags, notes and the created date.
    fuTagsFor(id) { return (this.state.fuTagsMap || {})[id] || []; }

    fuNotesFor(id) { return (this.state.fuNotesMap || {})[id] || []; }

    fuCreatedLabel(row) {
        if (!row.create_date) return '';
        const d = new Date(row.create_date.replace(' ', 'T') + 'Z');
        return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '');
    }

    setFuTagText(ev) { this.state.fuTagText = ev.target.value; }

    saveFuTags(id) {
        const text = (this.state.fuTagText || '').trim();
        if (!text) return;
        this.state.fuTagsMap = { ...(this.state.fuTagsMap || {}), [id]: [...this.fuTagsFor(id), text] };
        this.state.fuTagText = '';
    }

    setFuNoteText(ev) { this.state.fuNoteText = ev.target.value; }

    saveFuNote(id) {
        const text = (this.state.fuNoteText || '').trim();
        if (!text) return;
        this.state.fuNotesMap = { ...(this.state.fuNotesMap || {}), [id]: [...this.fuNotesFor(id), text] };
        this.state.fuNoteText = '';
    }

    saveFuCall(id) {
        const text = (this.state.fuCallText || '').trim();
        if (!text) return;
        this.state.fuCallLogs = { ...(this.state.fuCallLogs || {}), [id]: text };
        this.state.fuCallText = '';
        this.state.fuCall = null;
    }

    // Stage counts. Set Price = not priced yet; Balance Payment Due = priced with money still owed.
    // The other stages (sent price, 3/7 day follow-ups, driver details sent) need activity tracking,
    // which this app doesn't record yet, so they stay at 0.
    get followupsStages() {
        const rows = this.state.followupsRows || [];
        const count = (fn) => rows.filter(fn).length;
        return [
            { key: 'all', label: '— All orders (no stage filter) —', fn: () => true },
            { key: 'set_price', label: 'Set Price', fn: (r) => !(r.amount_total > 0) },
            { key: 'sent_price', label: 'Sent Price', fn: () => false },
            { key: 'three_day', label: '3 Days Follow-up', fn: () => false },
            { key: 'seven_day', label: '7 Days Follow-up', fn: () => false },
            { key: 'balance_due', label: 'Balance Payment Due', fn: (r) => r.amount_total > 0 && r.amount_due > 0 },
            { key: 'driver_details', label: 'Driver Details Sent', fn: () => false },
        ].map((s) => ({ ...s, count: s.key === 'all' ? rows.length : count(s.fn) }));
    }

    get followupsSelectedStage() {
        return this.followupsStages.find((s) => s.key === (this.state.followupsStage || 'all')) || this.followupsStages[0];
    }

    get followupsFiltered() {
        const q = (this.state.followupsSearch || '').toLowerCase().trim();
        const fn = this.followupsSelectedStage.fn;
        const staff = this.state.followupsStaff || 'mine';
        const byStaff = (r) => (staff === 'mine' || staff === 'all' ? true : r.staff === staff);
        return (this.state.followupsRows || []).filter((r) => fn(r) && byStaff(r) && (!q
            || (r.name || '').toLowerCase().includes(q)
            || this.m2oName(r.customer_id).toLowerCase().includes(q)));
    }

    get followupsTotalPages() { return Math.max(1, Math.ceil(this.followupsFiltered.length / (this.state.followupsPageSize || 25))); }

    get followupsCurrentPage() { return Math.min(this.state.followupsPage || 1, this.followupsTotalPages); }

    get followupsPaged() {
        const size = this.state.followupsPageSize || 25;
        const page = Math.min(this.state.followupsPage || 1, this.followupsTotalPages);
        return this.followupsFiltered.slice((page - 1) * size, page * size);
    }

    get followupsFrom() {
        return this.followupsFiltered.length ? (Math.min(this.state.followupsPage || 1, this.followupsTotalPages) - 1) * (this.state.followupsPageSize || 25) + 1 : 0;
    }

    get followupsTo() {
        return Math.min(this.followupsFiltered.length, (Math.min(this.state.followupsPage || 1, this.followupsTotalPages)) * (this.state.followupsPageSize || 25));
    }

    get followupsSelectedCount() { return (this.state.followupsSelected || []).length; }

    setFollowupsStage(ev) { this.state.followupsStage = ev.target.value; this.state.followupsPage = 1; }

    setFollowupsSize(ev) { this.state.followupsPageSize = parseInt(ev.target.value, 10) || 25; this.state.followupsPage = 1; }

    setFollowupsSearch(ev) { this.state.followupsSearch = ev.target.value; this.state.followupsPage = 1; }

    toggleFollowup(id, ev) {
        const cur = this.state.followupsSelected || [];
        this.state.followupsSelected = ev.target.checked ? [...cur, id] : cur.filter((x) => x !== id);
    }

    toggleFollowupAll(ev) {
        this.state.followupsSelected = ev.target.checked ? this.followupsPaged.map((r) => r.id) : [];
    }

    isFollowupSelected(id) { return (this.state.followupsSelected || []).includes(id); }

    // Bulk Send dialog: the ticked orders grouped by their chosen channel, one message to write per channel.
    openFuBulk() {
        if (!this.followupsSelectedCount) return;
        this.state.fuBulkOpen = true;
        this.state.fuBulkNotice = '';
        this.state.fuBulkText = '';
    }

    closeFuBulk() { this.state.fuBulkOpen = false; }

    get fuBulkGroups() {
        const map = this.state.fuChannelMap || {};
        const ids = this.state.followupsSelected || [];
        const count = (ch) => ids.filter((id) => (map[id] || 'none') === ch).length;
        return [
            { key: 'email', label: 'Email', n: count('email') },
            { key: 'sms', label: 'SMS', n: count('sms') },
            { key: 'none', label: 'None', n: count('none') },
        ].filter((g) => g.n > 0);
    }

    setFuBulkText(ev) { this.state.fuBulkText = ev.target.value; this.state.fuBulkNotice = ''; }

    confirmFuBulk() {
        // Sending needs an SMS / email service this app doesn't have yet, so nothing is sent.
        this.state.fuBulkNotice = 'Not sent: message sending is not connected in this app yet.';
    }

    // "N selected — set to: Email / SMS / None" sets the follow-up channel of each ticked order.
    setFuBulkChannel(channel) {
        const map = { ...(this.state.fuChannelMap || {}) };
        (this.state.followupsSelected || []).forEach((id) => { map[id] = channel; });
        this.state.fuChannelMap = map;
    }

    prevFollowupsPage() { this.state.followupsPage = Math.max(1, (this.state.followupsPage || 1) - 1); }

    nextFollowupsPage() { this.state.followupsPage = Math.min(this.followupsTotalPages, (this.state.followupsPage || 1) + 1); }

    // ── Repeats: Add repeat needs a template order, as on the reference ──
    async openRepeatCreate() {
        // Load the templates first, then open the view, so the template never renders as undefined.
        const templates = await this.orm.searchRead(
            'transporters.order', [['state', '=', 'template']], ['name', 'customer_id'], { limit: 50 });
        this.state.repeatsTemplates = templates || [];
        this.state.repeatsCreateOpen = true;
    }

    closeRepeatCreate() { this.state.repeatsCreateOpen = false; }

    // ── New order (full-page create flow) ─────────────────────────
    async goToNewOrder() {
        this.state.repeatsCreateOpen = false;
        this.resetOrderNewDraft();
        this.state.activePage = 'order_new';
        await this.loadPage('order_new');
    }

    resetOrderNewDraft() {
        this.state.orderNewDraft = {
            company_name: '', customer_name: '', customer_email: '', customer_phone: '',
            enquiry_source: '', passenger_name: '', passenger_position: '',
            passenger_email: '', passenger_phone: '',
            legs: [], lines: [],
        };
        this.state.orderNewLegFormOpen = false;
        this.state.orderNewLegDraft = { pickup_location: '', drop_location: '', travel_date: '', travel_time: '', vehicle_id: '', driver_id: '' };
        this.state.orderNewLineFormOpen = false;
        this.state.orderNewLineDraft = { name: '', quantity: 1, price_unit: 0 };
        this.state.orderNewSaving = false;
        this.state.orderNewTried = false;
    }

    onCancelNewOrder() {
        this.resetOrderNewDraft();
        this.state.activePage = 'orders';
        this.fetchOrders();
    }

    onOrderNewFieldInput(field, ev) {
        this.state.orderNewDraft[field] = ev.target.value;
    }

    get vehicleOptions() { return this.state.vehiclesRows; }
    get driverOptions() { return this.state.driversRows; }

    // -- Transport leg mini-form --
    openLegForm() {
        this.state.orderNewLegDraft = {
            pickup_location: '', drop_location: '', travel_date: '', travel_time: '00:00', vehicle_id: '', driver_id: '',
            vehicle_type: '', end_time: '00:00', return_date: '', return_time: '0:00',
            journey_price: '', notes: '', cargo: '', manifest: 'default', fixed_end: false, return_journey: false,
            distance_km: '0.00', duration_min: 0, via_stop: '', via_stops: [],
        };
        this.state.legCoords = { start: null, end: null, via: null };
        this.state.legSuggest = { start: [], end: [], via: [] };
        this.state.legTried = false;
        this.state.legErrHidden = {};
        this.state.legEditIndex = null;
        this.state.orderNewLegFormOpen = true;
    }

    cancelLegForm() { this.state.orderNewLegFormOpen = false; }

    toggleLegVia() {
        this.state.orderNewLegDraft.via_open = !this.state.orderNewLegDraft.via_open;
    }

    // Expand / minimise the TRANSPORT NOTES box to fill the popup.
    openLegNotesFull() { this.state.legNotesFull = true; }

    closeLegNotesFull() { this.state.legNotesFull = false; }

    // The SEARCH RESULT panel shows the results of whichever location search is active.
    get legSearchResults() {
        const fields = { start: 'pickup_location', end: 'drop_location', via: 'via_stop' };
        const labels = { start: 'START', end: 'END', via: 'VIA' };
        for (const key of ['start', 'end', 'via']) {
            const items = this.state.legSuggest[key];
            if (items && items.length) return { key, field: fields[key], label: labels[key], items };
        }
        return null;
    }

    // The small pin beside START / END LOCATION opens an edit bar with Confirm and Cancel under the map.
    toggleLegEdit(key) { this.state.legEdit[key] = !this.state.legEdit[key]; }

    cancelLegEdit(key) { this.state.legEdit[key] = false; }

    // The × on a via stop chip removes it and recalculates the route without it.
    removeLegVia(index) {
        this.state.orderNewLegDraft.via_stops = this.state.orderNewLegDraft.via_stops.filter((_, i) => i !== index);
        this.updateLegRoute();
    }

    // The pencil on a via stop chip moves its name back into the search box so it can be re-picked.
    editLegVia(index) {
        const stop = this.state.orderNewLegDraft.via_stops[index];
        if (!stop) return;
        this.removeLegVia(index);
        this.state.orderNewLegDraft.via_stop = stop.name;
        this.onLegLocInput('via_stop', 'via', { target: { value: stop.name } });
        setTimeout(() => {
            const el = document.querySelector('.tp_at_modal [data-leg-input="via"]');
            if (el) el.focus();
        }, 0);
    }

    onLegDraftCheck(field, ev) {
        this.state.orderNewLegDraft[field] = ev.target.checked;
    }

    // Live map and location search for the Add Transport popup (OpenStreetMap, as on the Ops Dashboard).
    mapSrcFor(lat, lon) {
        const d = 0.08;
        return `https://www.openstreetmap.org/export/embed.html?bbox=${lon - d}%2C${lat - d}%2C${lon + d}%2C${lat + d}&layer=mapnik&marker=${lat}%2C${lon}`;
    }

    onLegLocInput(field, key, ev) {
        const q = ev.target.value;
        this.state.orderNewLegDraft[field] = q;
        this._legTimers = this._legTimers || {};
        clearTimeout(this._legTimers[key]);
        if (!q || q.trim().length < 2) {
            this.state.legSuggest[key] = [];
            return;
        }
        this._legTimers[key] = setTimeout(() => this.searchLegLoc(q, key), 150);
    }

    async searchLegLoc(q, key) {
        try {
            const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`);
            const rows = await res.json();
            this.state.legSuggest[key] = rows.map((r) => ({ key: r.place_id, name: r.display_name, lat: r.lat, lon: r.lon }));
        } catch (e) {
            this.state.legSuggest[key] = [];
        }
    }

    // Driving distance and time between the chosen points (OSRM road routing).
    async updateLegRoute() {
        const c = this.state.legCoords;
        if (!c.start || !c.end) return;
        const pts = [c.start, ...(this.state.orderNewLegDraft.via_stops || []), c.end].filter(Boolean);
        const coords = pts.map((p) => `${p.lon},${p.lat}`).join(';');
        try {
            const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=false`);
            const data = await res.json();
            const route = data.routes && data.routes[0];
            if (!route) return;
            this.state.orderNewLegDraft.distance_km = (route.distance / 1000).toFixed(2);
            this.state.orderNewLegDraft.duration_min = Math.round(route.duration / 60);
        } catch (e) {
            // Keep the current values if routing is unavailable.
        }
    }

    get legDurationLabel() {
        const m = this.state.orderNewLegDraft.duration_min || 0;
        const h = Math.floor(m / 60);
        const rest = m % 60;
        return h ? `${h} hours ${rest} minutes` : `${rest} minutes`;
    }

    // DISTANCE is typed in kilometres.
    onLegDistanceInput(ev) {
        this.state.orderNewLegDraft.distance_km = ev.target.value;
    }

    // DURATION accepts "45", "45 minutes" or "3 hours 37 minutes"; it is applied when the box loses focus.
    onLegDurationChange(ev) {
        const t = (ev.target.value || '').toLowerCase();
        const h = /(\d+)\s*h/.exec(t);
        const m = /(\d+)\s*m/.exec(t);
        let mins;
        if (h || m) {
            mins = (h ? parseInt(h[1], 10) * 60 : 0) + (m ? parseInt(m[1], 10) : 0);
        } else {
            mins = parseInt(t, 10) || 0;
        }
        this.state.orderNewLegDraft.duration_min = mins;
    }

    // Fixed vehicle types from the reference Add Transport popup.
    get vehicleTypeChoices() {
        return ['Saloon car', 'Executive car', 'MPV / People carrier', 'Minibus', 'Coach'];
    }

    // Refresh on JOURNEY PRICE: reads the typed amount (commas allowed) and shows it as 8,544.00.
    formatLegJourneyPrice() {
        const raw = String(this.state.orderNewLegDraft.journey_price || '').replace(/,/g, '').trim();
        const n = parseFloat(raw);
        if (raw === '' || isNaN(n)) return;
        this.state.orderNewLegDraft.journey_price = n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    // View Route opens the first leg's route in OpenStreetMap directions (a new tab).
    viewRoute() {
        const leg = this.state.orderNewDraft.legs[0];
        if (!leg || !leg.pickup_location || !leg.drop_location) return;
        const url = `https://www.openstreetmap.org/directions?from=${encodeURIComponent(leg.pickup_location)}&to=${encodeURIComponent(leg.drop_location)}`;
        window.open(url, '_blank', 'noopener');
    }

    pickLegLoc(field, key, p) {
        if (key === 'via') {
            // Each picked via stop is appended to the list; the search box clears for the next one.
            const stop = { name: p.name, lat: parseFloat(p.lat), lon: parseFloat(p.lon) };
            this.state.orderNewLegDraft.via_stops = [...(this.state.orderNewLegDraft.via_stops || []), stop];
            this.state.orderNewLegDraft.via_stop = '';
            this.state.legSuggest.via = [];
            this.updateLegRoute();
            setTimeout(() => {
                const el = document.querySelector('.tp_at_modal [data-leg-input="end"]');
                if (el) el.focus();
            }, 0);
            return;
        }
        this.state.orderNewLegDraft[field] = p.name;
        this.state.legCoords[key] = { lat: parseFloat(p.lat), lon: parseFloat(p.lon) };
        // Keep the map coordinates on the draft so Edit can redraw the map for a saved leg.
        if (key === 'start' || key === 'end') {
            this.state.orderNewLegDraft[`${key}_lat`] = parseFloat(p.lat);
            this.state.orderNewLegDraft[`${key}_lon`] = parseFloat(p.lon);
        }
        this.updateLegRoute();
        this.state.legSuggest[key] = [];
        this.state.legMap[key] = this.mapSrcFor(p.lat, p.lon);
        // Picking a start location opens the end location's edit bar (Confirm / Cancel) and dims the other columns.
        if (key === 'start') {
            this.state.legEdit.start = false;
            this.state.legEdit.end = true;
        } else {
            this.state.legEdit.end = false;
        }
        // Move the cursor to the next blank field: start -> end, end -> start date.
        const next = key === 'start' ? 'end' : 'date';
        setTimeout(() => {
            const el = document.querySelector(`.tp_at_modal [data-leg-input="${next}"]`);
            if (el) el.focus();
        }, 0);
    }

    onLegDraftFieldInput(field, ev) {
        this.state.orderNewLegDraft[field] = ev.target.value;
    }

    // Leg-form time picker: stores "H:MM" in orderNewLegDraft[field] (travel_time or end_time).
    legTimeNums(field) {
        const m = /^\s*(\d{1,2})(?::(\d{1,2}))?\s*$/.exec(this.state.orderNewLegDraft[field] || '');
        let h = m ? parseInt(m[1], 10) : 0;
        let mi = m && m[2] !== undefined ? parseInt(m[2], 10) : 0;
        if (isNaN(h) || h > 23) h = 0;
        if (isNaN(mi) || mi > 59) mi = 0;
        return [h, mi];
    }

    legTimeParts(field) {
        const [h, mi] = this.legTimeNums(field);
        return { h: String(h), m: String(mi).padStart(2, '0') };
    }

    openLegTime(field) { this.state.legTimeField = field; }

    closeLegTime() { this.state.legTimeField = null; }

    stepLegTime(field, part, delta) {
        const [h, mi] = this.legTimeNums(field);
        const nh = part === 'h' ? (h + delta + 24) % 24 : h;
        const nm = part === 'm' ? (mi + delta + 60) % 60 : mi;
        this.state.orderNewLegDraft[field] = `${nh}:${String(nm).padStart(2, '0')}`;
    }

    setLegTimePart(field, part, ev) {
        const [h, mi] = this.legTimeNums(field);
        let v = parseInt(ev.target.value, 10);
        if (isNaN(v)) v = 0;
        const nh = part === 'h' ? Math.min(23, Math.max(0, v)) : h;
        const nm = part === 'm' ? Math.min(59, Math.max(0, v)) : mi;
        this.state.orderNewLegDraft[field] = `${nh}:${String(nm).padStart(2, '0')}`;
    }

    async saveLegForm() {
        this.state.legTried = true;
        const v = this.state.orderNewLegDraft;
        if (!v.pickup_location || !v.travel_date || !v.drop_location) return;
        if (this.state.legSaving) return;
        // Confirm shows "Loading..." briefly, then the leg is saved.
        this.state.legSaving = true;
        await new Promise((r) => setTimeout(r, 900));
        const draft = { ...this.state.orderNewLegDraft };
        const idx = this.state.legEditIndex;
        if (idx === null || idx === undefined) {
            this.state.orderNewDraft.legs = [...this.state.orderNewDraft.legs, { ...draft }];
        } else {
            this.state.orderNewDraft.legs = this.state.orderNewDraft.legs.map((l, i) => (i === idx ? { ...draft } : l));
        }
        this.state.orderNewLegFormOpen = false;
        this.state.legTried = false;
        this.state.legErrHidden = {};
        this.state.legEditIndex = null;
        this.state.legSaving = false;
    }

    // The orange pencil reopens a saved leg in the Add Transport popup; Confirm then replaces it.
    editLeg(index) {
        const leg = this.state.orderNewDraft.legs[index];
        if (!leg) return;
        this.openLegForm();
        this.state.orderNewLegDraft = { ...leg, via_open: (leg.via_stops || []).length > 0 };
        this.state.legEditIndex = index;
        this.state.legSuggest = { start: [], end: [], via: [] };
        const hasPt = (la, lo) => la !== undefined && la !== null && lo !== undefined && lo !== null;
        const s = hasPt(leg.start_lat, leg.start_lon) ? { lat: leg.start_lat, lon: leg.start_lon } : null;
        const e = hasPt(leg.end_lat, leg.end_lon) ? { lat: leg.end_lat, lon: leg.end_lon } : null;
        this.state.legCoords = { start: s, end: e, via: null };
        this.state.legMap = {
            start: s ? this.mapSrcFor(s.lat, s.lon) : '',
            end: e ? this.mapSrcFor(e.lat, e.lon) : '',
        };
        this.updateLegRoute();
    }

    // Itinerary date label, e.g. "Thu, 10 Dec 2026 00:00".
    legDateLabel(leg) {
        const d = this.parseJobSheetDate(leg.travel_date);
        const day = d ? d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '';
        const time = leg.travel_time || '';
        return [day, time].filter(Boolean).join(' ');
    }

    // Leg TOTAL column: the journey price when one is entered, otherwise N/A.
    legTotalLabel(leg) {
        const n = parseFloat(String(leg.journey_price || '').replace(/,/g, ''));
        return isNaN(n) || !leg.journey_price ? 'N/A' : this.formatAmount(n);
    }

    // Itinerary footer total: product amounts plus any leg journey prices.
    get itinTotal() {
        const lines = (this.state.orderNewDraft.lines || []).reduce((s, l) => s + this.lineAmount(l), 0);
        const legs = (this.state.orderNewDraft.legs || []).reduce((s, l) => {
            const n = parseFloat(String(l.journey_price || '').replace(/,/g, ''));
            return s + (isNaN(n) ? 0 : n);
        }, 0);
        return this.formatAmount(lines + legs);
    }

    // Required-field messages shown after Confirm, as on the reference (start, start date, end).
    get legErrors() {
        if (!this.state.legTried) return [];
        const d = this.state.orderNewLegDraft;
        const hidden = this.state.legErrHidden || {};
        const all = [];
        if (!d.pickup_location) all.push({ key: 'start', msg: 'The transport leg start field is required.' });
        if (!d.travel_date) all.push({ key: 'date', msg: 'The transport leg start date field is required.' });
        if (!d.drop_location) all.push({ key: 'end', msg: 'The transport leg end field is required.' });
        return all.filter((e) => !hidden[e.key]);
    }

    dismissLegError(key) {
        this.state.legErrHidden = { ...(this.state.legErrHidden || {}), [key]: true };
    }

    removeLeg(index) {
        const legs = [...this.state.orderNewDraft.legs];
        legs.splice(index, 1);
        this.state.orderNewDraft.legs = legs;
    }

    legVehicleLabel(leg) {
        const v = this.state.vehiclesRows.find((r) => r.id === parseInt(leg.vehicle_id, 10));
        return v ? v.name : '';
    }

    legDriverLabel(leg) {
        const d = this.state.driversRows.find((r) => r.id === parseInt(leg.driver_id, 10));
        return d ? d.name : '';
    }

    // -- Product mini-form --
    openLineForm() {
        this.state.orderNewLineDraft = { name: '', category: '', quantity: 1, price_unit: 1, notes: '' };
        this.state.orderNewLineFormOpen = true;
    }

    // Price shown in the Add Product popup: quantity x unit price.
    get lineDraftAmount() {
        const d = this.state.orderNewLineDraft;
        return ((parseFloat(d.quantity) || 0) * (parseFloat(d.price_unit) || 0)).toFixed(2);
    }

    cancelLineForm() { this.state.orderNewLineFormOpen = false; }

    onLineDraftFieldInput(field, ev) {
        this.state.orderNewLineDraft[field] = ev.target.value;
    }

    saveLineForm() {
        const draft = this.state.orderNewLineDraft;
        if (!draft.name || !draft.name.trim()) return;
        this.state.orderNewDraft.lines = [...this.state.orderNewDraft.lines, { ...draft }];
        this.state.orderNewLineFormOpen = false;
    }

    removeLine(index) {
        const lines = [...this.state.orderNewDraft.lines];
        lines.splice(index, 1);
        this.state.orderNewDraft.lines = lines;
    }

    lineAmount(line) {
        return (parseFloat(line.quantity) || 0) * (parseFloat(line.price_unit) || 0);
    }

    get orderNewHasItinerary() {
        return this.state.orderNewDraft.legs.length > 0 || this.state.orderNewDraft.lines.length > 0;
    }

    // Required-field messages for the New order form; shown after Create order is clicked.
    get orderNewErrors() {
        const d = this.state.orderNewDraft;
        return {
            name: d.company_name || d.customer_name ? '' : 'Enter a company or customer name.',
            email: d.customer_email ? '' : 'The email address field is required.',
        };
    }

    async onCreateOrder() {
        const draft = this.state.orderNewDraft;
        this.state.orderNewTried = true;
        const errs = this.orderNewErrors;
        if (errs.name || errs.email) return;
        this.state.orderNewSaving = true;
        try {
            let customerId;
            if (draft.customer_email) {
                const label = draft.customer_name ? `${draft.customer_name} <${draft.customer_email}>` : draft.customer_email;
                customerId = await this.orm.call('res.partner', 'find_or_create', [label]);
            } else {
                const ids = await this.orm.create('res.partner', [{ name: draft.customer_name }]);
                customerId = Array.isArray(ids) ? ids[0] : ids;
            }
            if (draft.customer_phone) {
                await this.orm.write('res.partner', [customerId], { phone: draft.customer_phone });
            }

            const vals = {
                customer_id: customerId,
                company_name: draft.company_name || '',
                enquiry_source: draft.enquiry_source || false,
                passenger_name: draft.passenger_name || '',
                passenger_position: draft.passenger_position || '',
                passenger_email: draft.passenger_email || '',
                passenger_phone: draft.passenger_phone || '',
                leg_ids: draft.legs.map((leg) => [0, 0, {
                    pickup_location: leg.pickup_location || '',
                    drop_location: leg.drop_location || '',
                    travel_date: this.dmyToIso(leg.travel_date) || false,
                    travel_time: leg.travel_time || '',
                    vehicle_id: leg.vehicle_id ? parseInt(leg.vehicle_id, 10) : false,
                    driver_id: leg.driver_id ? parseInt(leg.driver_id, 10) : false,
                    vehicle_type: leg.vehicle_type || '',
                    return_journey: !!leg.return_journey,
                    return_date: leg.return_journey ? (this.dmyToIso(leg.return_date) || false) : false,
                    return_time: leg.return_journey ? (leg.return_time || '') : '',
                    fixed_end: !!leg.fixed_end,
                    end_date: leg.fixed_end ? (this.dmyToIso(leg.end_date) || false) : false,
                    end_time: leg.fixed_end ? (leg.end_time || '') : '',
                    via_stops: (leg.via_stops || []).map((v) => v.name).join('\n'),
                    distance_km: parseFloat(leg.distance_km) || 0,
                    duration_min: parseInt(leg.duration_min, 10) || 0,
                }]),
                line_ids: draft.lines.map((line) => [0, 0, {
                    name: line.name,
                    quantity: parseFloat(line.quantity) || 1,
                    price_unit: parseFloat(line.price_unit) || 0,
                }]),
            };
            await this.orm.create('transporters.order', [vals]);
            this.resetOrderNewDraft();
            this.state.activePage = 'orders';
            await this.fetchOrders();
        } finally {
            this.state.orderNewSaving = false;
        }
    }

    // ── Customers page ───────────────────────────────────────────
    async fetchCustomers() {
        const [rows, categories, staff] = await Promise.all([
            this.orm.searchRead(
                'res.partner', [['customer_rank', '>', 0]],
                ['name', 'email', 'phone', 'category_id', 'transporters_staff_id',
                    'transporters_credit_limit', 'create_date', 'transporters_last_order_date',
                    'transporters_orders_count', 'transporters_confirmed_orders_count', 'child_ids',
                    'transporters_contact_name', 'website', 'vat', 'transporters_facebook', 'transporters_skype'],
                { order: 'id desc', limit: 200 }
            ),
            this.orm.searchRead('res.partner.category', [], ['name']),
            this.orm.searchRead('res.users', [], ['name']),
        ]);
        const childIds = [...new Set(rows.flatMap((r) => r.child_ids || []))];
        const children = childIds.length
            ? await this.orm.searchRead('res.partner', [['id', 'in', childIds]], ['name'])
            : [];
        this.state.childNamesMap = Object.fromEntries(children.map((c) => [c.id, (c.name || '').toLowerCase()]));
        this.state.customersRows = rows;
        this.state.categoryMap = Object.fromEntries(categories.map((c) => [c.id, c.name]));
        this.state.staffOptionsRows = staff;
    }

    onCustomersSearchInput(ev) { this.state.customersSearch = ev.target.value; this.state.customersPage = 1; }
    toggleCustomersAdvancedSearch() { this.state.customersAdvancedSearchOpen = !this.state.customersAdvancedSearchOpen; }
    onCustomersCategoryFilter(ev) { this.state.customersCategoryFilter = [...ev.target.selectedOptions].map((o) => o.value).filter(Boolean); this.state.customersPage = 1; }
    onCustomersStaffFilter(ev) { this.state.customersStaffFilter = [...ev.target.selectedOptions].map((o) => o.value).filter(Boolean); this.state.customersPage = 1; }
    onCustomersOrdersBound(ev) { this.state.customersOrdersBound = ev.target.value; this.state.customersPage = 1; }
    onCustomersContactInput(ev) { this.state.customersContact = ev.target.value; this.state.customersPage = 1; }
    onCustomersTagInput(ev) { this.state.customersTagText = ev.target.value; this.state.customersPage = 1; }
    onCustomersTagMode(ev) { this.state.customersTagMode = ev.target.value; this.state.customersPage = 1; }

    // ── Customers Actions panel (Export) ──────────────────────────
    get exportColumns() {
        return [
            { key: 'cust_id', label: 'Customer ID' }, { key: 'company_name', label: 'Company Name' },
            { key: 'customer_name', label: 'Name' }, { key: 'registered_name', label: 'Registered Company Name' },
            { key: 'tax_number', label: 'Tax Number' }, { key: 'category', label: 'Category' },
            { key: 'staff_assigned', label: 'Assigned Staff' }, { key: 'customer_email', label: 'E-Mail' },
            { key: 'customer_phone', label: 'Phone' }, { key: 'customer_website', label: 'Website' },
            { key: 'customer_facebook', label: 'Facebook' }, { key: 'customer_skype', label: 'Skype' },
            { key: 'credit_limit', label: 'Credit limit' },
        ];
    }
    toggleExportPanel() { this.state.customersExportOpen = !this.state.customersExportOpen; }
    toggleExportCols() { this.state.customersColsOpen = !this.state.customersColsOpen; }
    setAllExportCols(v) {
        const m = {};
        this.exportColumns.forEach((c) => { m[c.key] = v; });
        this.state.customersExportCols = m;
    }
    toggleExportCol(key, ev) {
        this.state.customersExportCols = { ...this.state.customersExportCols, [key]: ev.target.checked };
    }
    exportCell(r, key) {
        switch (key) {
            case 'cust_id': return r.id;
            case 'company_name': return r.name || '';
            case 'customer_name': return r.transporters_contact_name || '';
            case 'registered_name': return r.transporters_registered_name || '';
            case 'tax_number': return r.vat || '';
            case 'category': return this.categoryLabel(r) || '';
            case 'staff_assigned': return this.m2oName(r.transporters_staff_id) || '';
            case 'customer_email': return r.email || '';
            case 'customer_phone': return r.phone || '';
            case 'customer_website': return r.website || '';
            case 'customer_facebook': return r.transporters_facebook || '';
            case 'customer_skype': return r.transporters_skype || '';
            case 'credit_limit': return r.transporters_credit_limit || 0;
            default: return '';
        }
    }
    downloadCustomersCsv() {
        const cols = this.exportColumns.filter((c) => this.state.customersExportCols[c.key]);
        if (!cols.length) { window.alert('Select at least one output column.'); return; }
        const esc = (v) => '"' + String(v).replace(/"/g, '""') + '"';
        const lines = [cols.map((c) => esc(c.label)).join(',')];
        this.sortedCustomersRows.forEach((r) => lines.push(cols.map((c) => esc(this.exportCell(r, c.key))).join(',')));
        const blob = new Blob([lines.join(String.fromCharCode(10))], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'customers.csv';
        a.click();
        URL.revokeObjectURL(url);
    }

    // ── Add customer page (matches reference /customer/create) ───
    openNewCustomerPage() {
        this.state.customerEditId = null;
        this.state.customerDraft = {
            company_name: '', customer_name: '', registered_name: '', customer_email: '',
            customer_phone: '', customer_website: '', customer_facebook: '', customer_skype: '',
            cat_id: '', staff_assigned: '', credit_limit: '0.00',
        };
        this.setPage('customer_new');
    }
    onCustomerDraftInput(field, ev) {
        this.state.customerDraft[field] = ev.target.value;
        this.state.customerErrors = { company: '', customer: '' };
    }
    cancelNewCustomer() { this.state.customerEditId = null; this.setPage('customers'); }
    async submitNewCustomer(ev) {
        ev.preventDefault();
        const d = this.state.customerDraft;
        const bothEmpty = !(d.company_name || '').trim() && !(d.customer_name || '').trim();
        this.state.customerErrors = bothEmpty ? {
            company: 'The company name field is required when customer name is .',
            customer: 'The customer name field is required when company name is .',
        } : { company: '', customer: '' };
        if (bothEmpty) return;
        const name = (d.company_name || '').trim() || (d.customer_name || '').trim() || (d.customer_email || '').trim();
        const vals = {
            name,
            email: d.customer_email || false,
            phone: d.customer_phone || false,
            website: d.customer_website || false,
            customer_rank: 1,
            transporters_contact_name: d.customer_name || false,
            transporters_registered_name: d.registered_name || false,
            transporters_facebook: d.customer_facebook || false,
            transporters_skype: d.customer_skype || false,
            category_id: d.cat_id ? [[6, 0, [parseInt(d.cat_id, 10)]]] : [[6, 0, []]],
            transporters_staff_id: d.staff_assigned ? parseInt(d.staff_assigned, 10) : false,
            transporters_credit_limit: parseFloat(d.credit_limit) || 0,
        };
        const editId = this.state.customerEditId;
        try {
            if (editId) {
                await this.orm.write('res.partner', [editId], vals);
            } else {
                await this.orm.create('res.partner', [vals]);
            }
        } catch (err) {
            window.alert('Could not save the customer. Please check the details and try again.');
            return;
        }
        this.state.customerEditId = null;
        await this.fetchCustomers();
        this.state.customersPage = 1;
        if (editId) {
            this.state.customersFlash = `${name} - Customer Updated!`;
            await this.openCustomerView(editId);
            return;
        }
        this.state.customersFlash = `${name} - Customer Created!`;
        this.setPage('customers');
    }
    formatDayLabel(dt) {
        if (!dt) return '';
        const d = new Date(String(dt).replace(' ', 'T') + (String(dt).length <= 10 ? 'T00:00:00' : 'Z'));
        if (isNaN(d.getTime())) return String(dt).split(' ')[0];
        const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
        const mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
        return `${wd}, ${String(d.getDate()).padStart(2, '0')} ${mo} ${d.getFullYear()}`;
    }
    onCustomersNameEmailInput(ev) { this.state.customersNameEmail = ev.target.value; this.state.customersPage = 1; }
    onCustomersQuickDate(ev) {
        const v = ev.target.value;
        this.state.customersQuickDate = v;
        const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const now = new Date();
        const daysAgo = (n) => { const d = new Date(now); d.setDate(d.getDate() - n); return d; };
        const range = {
            today: [now, now],
            yesterday: [daysAgo(1), daysAgo(1)],
            past7: [daysAgo(7), now],
            past14: [daysAgo(14), now],
            past30: [daysAgo(30), now],
            last_month: [new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 0)],
            this_month: [new Date(now.getFullYear(), now.getMonth(), 1), now],
            this_year: [new Date(now.getFullYear(), 0, 1), now],
            past3m: [daysAgo(91), now],
            past6m: [daysAgo(182), now],
            past1y: [daysAgo(365), now],
        }[v];
        if (range) {
            this.state.customersDateStart = this.fmtJobSheetDate(range[0]);
            this.state.customersDateEnd = this.fmtJobSheetDate(range[1]);
        }
        this.state.customersPage = 1;
    }
    onCustomersDateType(ev) { this.state.customersDateType = ev.target.value; this.state.customersPage = 1; }
    onCustomersDateStart(ev) { this.state.customersDateStart = ev.target.value; this.state.customersQuickDate = 'custom'; this.state.customersPage = 1; }
    onCustomersDateEnd(ev) { this.state.customersDateEnd = ev.target.value; this.state.customersQuickDate = 'custom'; this.state.customersPage = 1; }
    onCustomersOrdersValue(ev) { this.state.customersOrdersMin = ev.target.value; this.state.customersPage = 1; }
    onCustomersOrdersMode(ev) { this.state.customersOrdersMode = ev.target.value; this.state.customersPage = 1; }
    onCustomersClearAdvanced() {
        Object.assign(this.state, {
            customersQuickDate: '', customersDateType: 'created', customersDateStart: '', customersDateEnd: '',
            customersNameEmail: '', customersOrdersMin: '', customersOrdersMax: '', customersOrdersMode: 'all',
            customersCategoryFilter: [], customersStaffFilter: [], customersOrdersBound: 'min',
            customersContact: '', customersTagText: '', customersTagMode: 'any', customersPage: 1,
        });
    }

    get categoryOptions() { return Object.entries(this.state.categoryMap); }

    categoryLabel(row) {
        const names = (row.category_id || []).map((id) => this.state.categoryMap[id]).filter(Boolean);
        return names.length ? names.join(', ') : null;
    }

    get filteredCustomersRows() {
        const kw = (this.state.customersSearch || '').toLowerCase().trim();
        const categoryFilter = this.state.customersCategoryFilter;
        const staffFilter = this.state.customersStaffFilter;
        let rows = this.state.customersRows;
        if (kw) {
            rows = rows.filter((r) =>
                (r.name || '').toLowerCase().includes(kw) ||
                (r.email || '').toLowerCase().includes(kw) ||
                (r.phone || '').toLowerCase().includes(kw)
            );
        }
        if (categoryFilter.length) {
            rows = rows.filter((r) => {
                const ids = (r.category_id || []).map(String);
                return categoryFilter.some((v) => (v === '__none' ? !ids.length : ids.includes(v)));
            });
        }
        if (staffFilter.length) {
            rows = rows.filter((r) => {
                const id = this.m2oId(r.transporters_staff_id);
                return staffFilter.some((v) => (v === '__none' ? !id : String(id) === v));
            });
        }

        const s = this.state;
        const contactKw = (s.customersContact || '').toLowerCase().trim();
        if (contactKw) {
            rows = rows.filter((r) => (r.child_ids || []).some((cid) => (s.childNamesMap[cid] || '').includes(contactKw)));
        }
        const tags = (s.customersTagText || '').toLowerCase().split(',').map((t) => t.trim()).filter(Boolean);
        if (tags.length) {
            rows = rows.filter((r) => {
                const names = (r.category_id || []).map((id) => (s.categoryMap[id] || '').toLowerCase());
                return s.customersTagMode === 'all'
                    ? tags.every((t) => names.some((n) => n.includes(t)))
                    : tags.some((t) => names.some((n) => n.includes(t)));
            });
        }
        const nameEmail = (s.customersNameEmail || '').toLowerCase().trim();
        if (nameEmail) {
            rows = rows.filter((r) => (r.name || '').toLowerCase().includes(nameEmail) || (r.email || '').toLowerCase().includes(nameEmail));
        }
        const custStartIso = this.dmyToIso(s.customersDateStart);
        const custEndIso = this.dmyToIso(s.customersDateEnd);
        if (custStartIso || custEndIso) {
            const field = s.customersDateType === 'last_order' ? 'transporters_last_order_date' : 'create_date';
            rows = rows.filter((r) => {
                const day = (r[field] || '').split(' ')[0];
                if (!day) return false;
                if (custStartIso && day < custStartIso) return false;
                if (custEndIso && day > custEndIso) return false;
                return true;
            });
        }
        const orderVal = parseInt(s.customersOrdersMin, 10);
        const countOf = (r) => (s.customersOrdersMode === 'confirmed' ? r.transporters_confirmed_orders_count : r.transporters_orders_count) || 0;
        if (!isNaN(orderVal)) rows = rows.filter((r) => (s.customersOrdersBound === 'max' ? countOf(r) <= orderVal : countOf(r) >= orderVal));
        return rows;
    }

    // ── Customers list: sorting ──────────────────────────────────
    onCustomersSortClick(field) {
        if (this.state.customersSortField === field) {
            this.state.customersSortDir = this.state.customersSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            this.state.customersSortField = field;
            this.state.customersSortDir = 'asc';
        }
    }

    sortIconClassCustomers(field) {
        return this.state.customersSortField === field ? 'tp_sort_icon tp_sort_icon_active' : 'tp_sort_icon';
    }

    get sortedCustomersRows() {
        const field = this.state.customersSortField;
        const dir = this.state.customersSortDir === 'asc' ? 1 : -1;
        const rows = [...this.filteredCustomersRows];
        rows.sort((a, b) => {
            let va, vb;
            if (field === 'name') { va = a.name || ''; vb = b.name || ''; }
            else if (field === 'created') { va = a.create_date || ''; vb = b.create_date || ''; }
            else if (field === 'last_order') { va = a.transporters_last_order_date || ''; vb = b.transporters_last_order_date || ''; }
            else { va = a.id; vb = b.id; }
            if (va < vb) return -1 * dir;
            if (va > vb) return 1 * dir;
            return 0;
        });
        return rows;
    }

    // ── Customers list: pagination ───────────────────────────────
    onCustomersPageSize(ev) { this.state.customersPageSize = parseInt(ev.target.value, 10) || 10; this.state.customersPage = 1; }
    onCustomersPrevPage() { this.state.customersPage = Math.max(1, this.state.customersPage - 1); }
    onCustomersNextPage() { this.state.customersPage = Math.min(this.customersTotalPages, this.state.customersPage + 1); }
    goToCustomersPage(page) { this.state.customersPage = page; }

    get customersTotal() { return this.sortedCustomersRows.length; }
    get customersTotalPages() { return Math.max(1, Math.ceil(this.customersTotal / this.state.customersPageSize)); }

    get customersPageNumbers() {
        const nums = [];
        for (let i = 1; i <= this.customersTotalPages; i++) nums.push(i);
        return nums;
    }

    get pagedCustomersRows() {
        const start = (this.state.customersPage - 1) * this.state.customersPageSize;
        return this.sortedCustomersRows.slice(start, start + this.state.customersPageSize);
    }

    // ── Customers list: row actions ──────────────────────────────
    onEditCustomerRow(id, ev) {
        ev.stopPropagation();
        this.openEditCustomerPage(id);
    }

    // Sequential customer numbers (1, 2, 3 ...) in creation order, like the reference site
    customerSeq(id) {
        const sorted = [...this.state.customersRows].sort((a, b) => a.id - b.id);
        const idx = sorted.findIndex((r) => r.id === id);
        return idx >= 0 ? idx + 1 : '';
    }

    get customerInitials() {
        const d = this.state.customerDraft || {};
        const src = (d.company_name || d.customer_name || d.customer_email || '').trim();
        return src ? src.slice(0, 2).toUpperCase() : 'NA';
    }

    async openEditCustomerPage(id) {
        const [rec] = await this.orm.searchRead(
            'res.partner', [['id', '=', id]],
            ['name', 'email', 'phone', 'website', 'transporters_contact_name', 'transporters_registered_name',
                'transporters_facebook', 'transporters_skype', 'category_id', 'transporters_staff_id',
                'transporters_credit_limit']
        );
        if (!rec) return;
        const cat = (rec.category_id || [])[0];
        const staff = this.m2oId(rec.transporters_staff_id);
        this.state.customerDraft = {
            company_name: rec.name || '',
            customer_name: rec.transporters_contact_name || '',
            registered_name: rec.transporters_registered_name || '',
            customer_email: rec.email || '',
            customer_phone: rec.phone || '',
            customer_website: rec.website || '',
            customer_facebook: rec.transporters_facebook || '',
            customer_skype: rec.transporters_skype || '',
            cat_id: cat ? String(cat) : '',
            staff_assigned: staff ? String(staff) : '',
            credit_limit: (rec.transporters_credit_limit || 0).toFixed(2),
        };
        this.state.customerEditId = id;
        this.state.activePage = 'customer_new';
        await this.loadPage('customer_new');
    }

    // ── Customer detail page (matches reference /customer/<id>) ──
    async openCustomerView(id) {
        const [partner] = await this.orm.searchRead(
            'res.partner', [['id', '=', id]],
            ['name', 'email', 'phone', 'transporters_registered_name', 'transporters_contact_name', 'transporters_credit_limit', 'create_date']
        );
        if (!partner) return;
        const orders = await this.orm.searchRead(
            'transporters.order', [['customer_id', '=', id]],
            ['name', 'state', 'pickup_location', 'drop_location', 'vehicle_id', 'amount_total', 'order_date',
                'travel_date', 'create_date'],
            { order: 'create_date desc' }
        );
        this.state.customerViewId = id;
        this.state.customerView = { partner, orders };
        this.state.customerContacts = await this.orm.searchRead(
            'res.partner', [['parent_id', '=', id], ['type', '=', 'contact']],
            ['name', 'email', 'phone', 'mobile', 'function']
        );
        this.state.customerAddresses = await this.orm.searchRead(
            'res.partner', [['parent_id', '=', id], ['type', '!=', 'contact']],
            ['street', 'street2', 'city', 'zip', 'country_id']
        );
        this.state.customerAudit = await this.orm.searchRead(
            'mail.message', [['model', '=', 'res.partner'], ['res_id', '=', id]],
            ['subject', 'body', 'date', 'author_id', 'message_type'],
            { order: 'date desc', limit: 50 }
        );
        this.state.customerNotes = await this.fetchNotes(id);
        this.state.customerViewTab = 'overview';
        this.state.creditDraft = null;
        this.state.activePage = 'customer_view';
    }

    get customerViewStats() {
        const v = this.state.customerView;
        if (!v) return { lifetime: 0, open: 0, won: 0, last: '', count: 0, confirmed: 0 };
        const sum = (list) => list.reduce((s, o) => s + (o.amount_total || 0), 0);
        const won = v.orders.filter((o) => ['confirmed', 'completed'].includes(o.state));
        const open = v.orders.filter((o) => ['quote', 'unconfirmed'].includes(o.state));
        const last = v.orders.length ? v.orders[0].create_date : null;
        return {
            lifetime: sum(won),
            open: sum(open),
            won: won.length,
            confirmed: won.length,
            count: v.orders.length,
            last: last ? this.relativeAgo(last) : 'Never',
        };
    }

    relativeAgo(dt) {
        const then = new Date(String(dt).replace(' ', 'T') + 'Z');
        const hours = Math.round((Date.now() - then.getTime()) / 3600000);
        if (hours < 1) return 'just now';
        if (hours < 24) return `${hours} hours ago`;
        const days = Math.round(hours / 24);
        return `${days} day${days === 1 ? '' : 's'} ago`;
    }

    get customerViewMonths() {
        const v = this.state.customerView;
        const now = new Date();
        const months = [];
        for (let i = 11; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            months.push({ key: `${d.getFullYear()}-${d.getMonth()}`, label: d.toLocaleString('en-US', { month: 'short' }), count: 0 });
        }
        (v ? v.orders : []).forEach((o) => {
            const d = new Date(String(o.order_date || o.create_date).replace(' ', 'T') + (String(o.order_date || '').length > 10 ? 'Z' : ''));
            const m = months.find((x) => x.key === `${d.getFullYear()}-${d.getMonth()}`);
            if (m) m.count += 1;
        });
        const max = Math.max(1, ...months.map((m) => m.count));
        return months.map((m) => ({ ...m, pct: Math.round((m.count / max) * 100) }));
    }

    toggleViewMenu(name) { this.state.customerViewMenu = this.state.customerViewMenu === name ? '' : name; }
    goNewOrderFromView() { this.state.customerViewMenu = ''; this.goToNewOrder(); }
    openAddNote() {
        this.state.customerViewMenu = '';
        const d = new Date();
        const p = (n) => String(n).padStart(2, '0');
        this.state.noteDraft = {
            subject: '',
            message: '',
            date: `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`,
            starred: false,
            public: false,
        };
        this.state.noteModal = true;
    }
    closeAddNote() { this.state.noteModal = false; }
    async submitAddNote() {
        const draft = this.state.noteDraft;
        const subject = (draft.subject || '').trim();
        const body = (draft.message || '').trim();
        if (!subject && !body) return;
        await this.orm.call('res.partner', 'message_post', [this.state.customerViewId], {
            body: body,
            subject: subject,
            message_type: 'comment',
            subtype_xmlid: 'mail.mt_note',
        });
        this.state.noteModal = false;
        this.state.customerNotes = await this.fetchNotes(this.state.customerViewId);
        this.state.customersFlash = 'Note added';
    }
    async refreshCustomerView() {
        const id = this.state.customerViewId;
        const tab = this.state.customerViewTab;
        this.state.tabLoading = true;
        try {
            await this.openCustomerView(id);
            this.state.customerViewTab = tab;
        } finally {
            this.state.tabLoading = false;
        }
    }
    openSendEmail() {
        this.state.emailWords = 0;
        this.state.emailModal = true;
    }
    closeSendEmail() { this.state.emailModal = false; }
    countEmailWords(ev) {
        const t = (ev.target.innerText || '').trim();
        this.state.emailWords = t ? t.split(/\s+/).length : 0;
    }
    sendEmailUnavailable() {
        this.state.emailModal = false;
        this.state.customersFlash = 'Email sending is not set up yet';
    }
    openDriverSendEmail() {
        const v = this.state.driverView;
        this.state.customerViewMenu = '';
        this.state.driverMail = { to: v.email && v.email !== '—' ? v.email : '', subject: '', words: 0, template: false };
        this.state.driverMailOpen = true;
    }
    closeDriverMail() { this.state.driverMailOpen = false; }
    openListSendEmail() {
        this.state.listMail = { subject: '', words: 0, template: false };
        this.state.listMailOpen = true;
    }
    closeListMail() { this.state.listMailOpen = false; }
    countListMailWords(ev) {
        const t = (ev.target.innerText || '').trim();
        this.state.listMail.words = t ? t.split(/\s+/).length : 0;
    }
    sendListMail() {
        this.state.listMailOpen = false;
        this.state.customersFlash = 'Email sending is not set up yet';
    }
    async openDriverAddress() {
        this.state.customerViewMenu = '';
        const countries = await this.orm.searchRead('res.country', [], ['id', 'name'], { order: 'name asc' });
        this.state.countryOptions = countries;
        const india = countries.find((c) => c.name === 'India');
        this.state.driverAddressDraft = { street: '', street2: '', street3: '', city: '', state_name: '', zip: '', country_id: india ? String(india.id) : '' };
        this.state.activePage = 'driver_address';
    }
    closeDriverAddress() { this.state.activePage = 'driver_view'; }
    async submitDriverAddress(ev) {
        ev.preventDefault();
        const d = this.state.driverAddressDraft;
        const driverId = this.state.driverView.id;
        await this.orm.create('transporters.driver.address', [{
            driver_id: driverId,
            street: d.street || false,
            street2: d.street2 || false,
            street3: d.street3 || false,
            city: d.city || false,
            state_name: d.state_name || false,
            zip: d.zip || false,
            country_id: d.country_id ? Number(d.country_id) : false,
        }]);
        await this.openDriverView(driverId);
        this.state.driverTab = 'addresses';
        this.state.customersFlash = 'Address Created!';
    }
    async saveDriverEmailPrefs() {
        await this.orm.write('transporters.driver', [this.state.driverView.id], { disable_triggered_emails: !!this.state.driverDisableEmails });
        this.state.customersFlash = 'Email preferences saved';
    }
    async openDriverLegacy() {
        const v = this.state.driverView;
        this.state.customerViewMenu = '';
        await this.fetchVehicleTypes();
        const [rec] = await this.orm.read('transporters.driver', [v.id], ['name', 'email', 'phone', 'vehicle_ids', 'disable_triggered_emails']);
        this.state.driverLegacy = {
            id: v.id, name: rec.name, email: rec.email || '', phone: rec.phone || '',
            days: v.days, vehicleIds: rec.vehicle_ids || [], disableEmails: !!rec.disable_triggered_emails,
            contacts: this.state.driverContacts || [],
        };
        this.state.activePage = 'driver_legacy';
    }
    openDriverSettingsPage() {
        const v = this.state.driverView;
        this.state.customerViewMenu = '';
        this.state.driverSettings = { id: v.id, name: v.name, email: v.email, phone: v.phone, days: v.days, jobsTab: 'upcoming' };
        this.state.activePage = 'driver_settings';
    }
    countDriverMailWords(ev) {
        const t = (ev.target.innerText || '').trim();
        this.state.driverMail.words = t ? t.split(/\s+/).length : 0;
    }
    sendDriverMail() {
        this.state.driverMailOpen = false;
        this.state.customersFlash = 'Email sending is not set up yet';
    }
    get dayOptions() {
        return [
            { key: 'mon', label: 'Mon' }, { key: 'tue', label: 'Tue' }, { key: 'wed', label: 'Wed' },
            { key: 'thu', label: 'Thu' }, { key: 'fri', label: 'Fri' }, { key: 'sat', label: 'Sat' }, { key: 'sun', label: 'Sun' },
        ];
    }
    toggleDriverDay(key) {
        const days = new Set(this.state.driverDraft.working_days);
        if (days.has(key)) days.delete(key); else days.add(key);
        this.state.driverDraft.working_days = [...days];
    }
    toggleMapFullscreen(ev) {
        const wrap = ev.target.closest('.tp_dn_map_wrap');
        if (document.fullscreenElement) {
            document.exitFullscreen();
        } else if (wrap && wrap.requestFullscreen) {
            wrap.requestFullscreen();
        }
    }
    changeDriverPassword() {
        this.state.showDriverPassword = true;
        this.state.driverDraft.pw1 = '';
        this.state.driverDraft.pw2 = '';
        setTimeout(() => {
            const box = document.querySelector('.tp_dn_pw');
            let el = box ? box.parentElement : null;
            while (el && el !== document.body) {
                const s = getComputedStyle(el);
                if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight) break;
                el = el.parentElement;
            }
            const scroller = (el && el !== document.body) ? el : document.scrollingElement;
            scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
        }, 80);
    }
    closeDriverPassword() {
        this.state.showDriverPassword = false;
        this.state.driverDraft.pw1 = '';
        this.state.driverDraft.pw2 = '';
    }
    driverMenuItems(name) {
        const svg = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
        const icons = {
            'Send email': svg('<path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/>'),
            'Email': svg('<rect x="2" y="4" width="20" height="16" rx="2"/><polyline points="22 6 12 13 2 6"/>'),
            'Call': svg('<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.8 12.8 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.8 12.8 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>'),
            'Open driver settings page': svg('<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>'),
            'Copy driver link': svg('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'),
            'Edit details': svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
            'Manage contacts': svg('<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'),
            'Manage addresses': svg('<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>'),
            'Daily job sheet': svg('<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>'),
            'View audit log': svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/><polyline points="12 7 12 12 15 14"/>'),
            'Use legacy view': svg('<polyline points="15 18 9 12 15 6"/>'),
            'Delete supplier': svg('<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>'),
        };
        return this.driverMenuItemsRaw(name).map((it) => {
            let key = it.label;
            if (key.startsWith('Email ')) key = 'Email';
            if (key.startsWith('Call ')) key = 'Call';
            return Object.assign({}, it, { icon: markup(icons[key] || ''), danger: key === 'Delete supplier' });
        });
    }
    driverMenuItemsRaw(name) {
        const v = this.state.driverView;
        const notSet = (label) => ({ label: label, run: () => { this.state.customersFlash = `${label} is not set up yet`; } });
        const tab = (t) => () => { this.state.driverTab = t; };
        if (name === 'communicate') return [
            { label: 'Send email', run: () => this.openDriverSendEmail() },
            { label: `Email ${v.email}`, run: () => { window.location.href = `mailto:${v.email}`; } },
            { label: `Call ${v.phone}`, run: () => { window.location.href = `tel:${v.phone}`; } },
            { label: 'Open driver settings page', run: () => this.openDriverSettingsPage() },
            { label: 'Copy driver link', run: () => {
                if (navigator.clipboard) navigator.clipboard.writeText(window.location.href);
                this.state.customersFlash = 'Driver link copied';
            } },
        ];
        if (name === 'create') return [notSet('Add note'), { label: 'Add contact', run: () => this.openDriverContact() }, { label: 'Add address', run: () => this.openDriverAddress() }];
        if (name === 'manage') return [
            { label: 'Edit details', run: () => this.openEditDriver(v.id) },
            { label: 'Manage contacts', run: tab('contacts') },
            { label: 'Manage addresses', run: tab('addresses') },
            { label: 'Daily job sheet', run: tab('daily') },
        ];
        if (name === 'more') return [
            { label: 'View audit log', run: tab('audit') },
            { label: 'Use legacy view', run: () => this.openDriverLegacy() },
            { label: 'Delete supplier', run: () => this.deleteDriverRow(v.id, 'Delete this supplier permanently?').then(() => { this.state.activePage = 'drivers'; }) },
        ];
        return [];
    }
    runDriverMenuItem(item) {
        this.state.customerViewMenu = '';
        item.run();
    }
    openDriverContact() {
        this.state.driverContactDraft = { first: '', surname: '', email: '', phone: '', mobile: '', position: '' };
        this.state.activePage = 'driver_contact';
    }
    closeDriverContact() {
        this.state.activePage = 'driver_view';
    }
    async submitDriverContact(ev) {
        ev.preventDefault();
        const d = this.state.driverContactDraft;
        const name = (d.first || '').trim();
        if (!name) return;
        const driverId = this.state.driverView.id;
        await this.orm.create('transporters.driver.contact', [{
            driver_id: driverId,
            name: name,
            surname: d.surname || false,
            email: d.email || false,
            phone: d.phone || false,
            mobile: d.mobile || false,
            position: d.position || false,
        }]);
        await this.openDriverView(driverId);
        this.state.driverTab = 'contacts';
        this.state.customersFlash = `${name} - Contact Created!`;
    }
    backToDrivers() {
        this.state.activePage = 'drivers';
        this.fetchDrivers();
    }
    async openDriverView(id) {
        const [r] = await this.orm.searchRead('transporters.driver', [['id', '=', id]],
            ['name', 'email', 'phone', 'working_days', 'vehicle_ids', 'active', 'disable_triggered_emails']);
        if (!r) return;
        if (!this.state.vehicleTypeRows.length) await this.fetchVehicleTypes();
        const vehicles = this.state.vehicleTypeRows
            .filter((v) => (r.vehicle_ids || []).includes(v.id))
            .map((v) => `1× ${v.name}`).join(' · ');
        const days = (r.working_days || '').split(',').filter(Boolean)
            .map((d) => d.charAt(0).toUpperCase() + d.slice(1)).join(', ');
        const initials = (r.name || '').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
        this.state.driverView = {
            id: id, name: r.name, initials: initials || '?', email: r.email || '—', phone: r.phone || '—',
            active: !!r.active, vehicles: vehicles || '—', days: days || '—',
        };
        this.state.driverContacts = await this.orm.searchRead('transporters.driver.contact', [['driver_id', '=', id]],
            ['name', 'surname', 'email', 'phone', 'mobile', 'position'], { order: 'id desc' });
        this.state.driverEditId = null;
        this.state.driverDisableEmails = !!r.disable_triggered_emails;
        this.state.driverAudit = await this.orm.searchRead('mail.message', [['model', '=', 'transporters.driver'], ['res_id', '=', id]],
            ['subject', 'body', 'date', 'author_id'], { order: 'date desc', limit: 50 });
        this.state.driverAddresses = await this.orm.searchRead('transporters.driver.address', [['driver_id', '=', id]],
            ['street', 'street2', 'street3', 'city', 'state_name', 'zip', 'country_id'], { order: 'id desc' });
        this.state.driverTab = 'overview';
        this.state.activePage = 'driver_view';
    }
    photoDataUrl(b64) {
        // Guess the image type from the base64 header so the preview renders for JPEG/PNG/GIF/WEBP.
        const mime = b64.startsWith('/9j/') ? 'image/jpeg'
            : b64.startsWith('R0lGOD') ? 'image/gif'
            : b64.startsWith('UklGR') ? 'image/webp'
            : 'image/png';
        return `data:${mime};base64,${b64}`;
    }
    async openEditDriver(id) {
        const [r] = await this.orm.searchRead('transporters.driver', [['id', '=', id]],
            ['name', 'email', 'phone', 'website', 'facebook', 'skype', 'category', 'staff_id', 'vehicle_ids', 'base_location',
                'internal_note', 'bank_details', 'working_days', 'can_bid', 'gps_tracking', 'disable_triggered_emails', 'photo']);
        if (!r) return;
        await this.openAddDriver();
        this.state.driverEditId = id;
        const savedPhoto = r.photo ? this.photoDataUrl(r.photo) : null;
        this.state.driverDraft = {
            name: r.name || '', registered: '', email: r.email || '', phone: r.phone || '', website: r.website || '',
            facebook: r.facebook || '', skype: r.skype || '', category: r.category || '',
            staff_id: r.staff_id ? String(r.staff_id[0]) : '', vehicle_ids: r.vehicle_ids || [],
            base_location: r.base_location || '', internal_note: r.internal_note || '', bank_details: r.bank_details || '',
            working_days: r.working_days ? r.working_days.split(',') : ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], can_bid: !!r.can_bid,
            gps_tracking: r.gps_tracking || 'default', disable_triggered_emails: !!r.disable_triggered_emails,
            photo: null, photoPreview: savedPhoto, pw1: '', pw2: '',
        };
        this.state.showDriverPassword = false;
        this.state.mapQuery = r.base_location || '';
    }
    async deleteDriverFromEdit() {
        const id = this.state.driverEditId;
        if (!id) return;
        if (!window.confirm('Delete this supplier permanently? This cannot be undone.')) return;
        await this.orm.unlink('transporters.driver', [id]);
        this.state.driverEditId = null;
        this.state.activePage = 'drivers';
        await this.fetchDrivers();
        this.state.customersFlash = 'Driver Deleted!';
    }
    async openAddDriver() {
        this.state.driverEditId = null;
        this.state.driverDraft = {
            name: '', registered: '', email: '', phone: '', website: '', facebook: '', skype: '',
            category: '', staff_id: '', vehicle_ids: [], base_location: '', internal_note: '', bank_details: '', photo: null,
            working_days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], can_bid: false, gps_tracking: 'default', disable_triggered_emails: false,
        };
        if (!this.state.staffOptionsRows.length) {
            this.state.staffOptionsRows = await this.orm.searchRead('res.users', [], ['id', 'name'], { limit: 200, order: 'name asc' });
        }
        if (!this.state.vehicleTypeRows.length) {
            await this.fetchVehicleTypes();
        }
        this.state.driverDraft.vehicle_ids = this.state.vehicleTypeRows.map((v) => v.id);
        this.state.mapQuery = '';
        this.state.mapSuggestions = [];
        this.state.mapSrc = 'https://www.openstreetmap.org/export/embed.html?bbox=-0.2%2C51.42%2C0.05%2C51.60&layer=mapnik';
        this.state.activePage = 'driver_new';
    }
    closeAddDriver() { this.state.activePage = 'drivers'; }
    onDriverDraftInput(field, ev) { this.state.driverDraft[field] = ev.target.value; }
    toggleDriverVehicle(id, ev) {
        const set = new Set(this.state.driverDraft.vehicle_ids);
        if (ev.target.checked) set.add(id); else set.delete(id);
        this.state.driverDraft.vehicle_ids = [...set];
    }
    onMapSearchInput(ev) {
        const q = ev.target.value;
        this.state.mapQuery = q;
        this.state.driverDraft.base_location = q;
        clearTimeout(this._mapTimer);
        if (q.trim().length < 3) {
            this.state.mapSuggestions = [];
            return;
        }
        this._mapTimer = setTimeout(() => this.searchMapPlaces(q), 300);
    }
    async deleteDriverRow(id, message = 'Are you sure?') {
        if (!window.confirm(message)) return;
        await this.orm.unlink('transporters.driver', [id]);
        await this.fetchDrivers();
        this.state.customersFlash = 'Driver Deleted!';
    }
    onMapKeydown(ev) {
        if (ev.key === 'Enter' && this.state.mapSuggestions.length) {
            ev.preventDefault();
            this.pickMapPlace(this.state.mapSuggestions[0]);
        }
    }
    searchMapPlaces(q) {
        const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`;
        fetch(url).then((r) => r.json()).then((rows) => {
            this.state.mapSuggestions = rows.map((r) => ({ name: r.display_name, lat: r.lat, lon: r.lon, bb: r.boundingbox }));
        }).catch(() => {
            this.state.mapSuggestions = [];
        });
    }
    pickMapPlace(p) {
        this.state.mapSuggestions = [];
        this.state.mapQuery = p.name;
        this.state.driverDraft.base_location = p.name;
        const [s, n, w, e] = p.bb;
        this.state.mapSrc = `https://www.openstreetmap.org/export/embed.html?bbox=${w},${s},${e},${n}&layer=mapnik&marker=${p.lat},${p.lon}`;
    }
    setDriverVehicleQty(id, ev) {
        const qty = Number(ev.target.value) || 0;
        const set = new Set(this.state.driverDraft.vehicle_ids);
        if (qty > 0) set.add(id); else set.delete(id);
        this.state.driverDraft.vehicle_ids = [...set];
    }
    onDriverPhoto(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            const dataUrl = String(reader.result);
            this.state.driverDraft.photoPreview = dataUrl;
            this.state.driverDraft.photo = dataUrl.split(',')[1];
        };
        reader.readAsDataURL(file);
    }
    async submitAddDriver(ev) {
        ev.preventDefault();
        const d = this.state.driverDraft;
        const name = (d.name || '').trim();
        if (!name) return;
        const vals = {
            name: name,
            email: d.email || false,
            phone: d.phone || false,
            website: d.website || false,
            facebook: d.facebook || false,
            skype: d.skype || false,
            category: d.category || false,
            staff_id: d.staff_id ? Number(d.staff_id) : false,
            vehicle_ids: [[6, 0, d.vehicle_ids]],
            base_location: d.base_location || false,
            internal_note: d.internal_note || false,
            bank_details: d.bank_details || false,
            photo: d.photo || false,
            working_days: (d.working_days || []).join(',') || false,
            can_bid: !!d.can_bid,
            gps_tracking: d.gps_tracking || 'default',
            disable_triggered_emails: !!d.disable_triggered_emails,
        };
        const editId = this.state.driverEditId;
        this.state.driverPwError = '';
        if (editId && this.state.showDriverPassword && d.pw1 !== d.pw2) {
            this.state.driverPwError = 'The new password confirmation does not match.';
            return;
        }
        if (editId) {
            vals.vehicle_ids = [[6, 0, d.vehicle_ids]];
            if (!d.photo) delete vals.photo;
            await this.orm.write('transporters.driver', [editId], vals);
            if (this.state.showDriverPassword && d.pw1) {
                await this.orm.call('transporters.driver', 'set_portal_password', [[editId], d.pw1]);
            }
            await this.orm.call('transporters.driver', 'message_post', [[editId]], { body: 'Supplier updated', message_type: 'comment', subtype_xmlid: 'mail.mt_note' });
            await this.orm.call('transporters.driver', 'message_post', [[editId]], { body: 'Supplier Save', message_type: 'comment', subtype_xmlid: 'mail.mt_note' });
        } else {
            const newId = await this.orm.create('transporters.driver', [vals]);
            await this.orm.call('transporters.driver', 'message_post', [[newId[0] || newId]], { body: 'Supplier created', message_type: 'comment', subtype_xmlid: 'mail.mt_note' });
        }
        this.state.driverEditId = null;
        if (editId) {
            await this.openDriverView(editId);
            this.state.customersFlash = `${name} - Driver Updated!`;
            return;
        }
        this.state.activePage = 'drivers';
        await this.fetchDrivers();
        this.state.customersFlash = `${name} - Driver Created!`;
    }
    driverExportColumns() {
        return [
            { key: 'id', label: 'Supplier ID', get: (r) => r.id },
            { key: 'company', label: 'Company Name', get: (r) => r.name },
            { key: 'registered', label: 'Registered Company Name', get: () => '' },
            { key: 'email', label: 'E-Mail', get: (r) => r.email },
            { key: 'phone', label: 'Phone', get: (r) => r.phone },
            { key: 'website', label: 'Website', get: (r) => r.website },
        ];
    }
    toggleDriverExport() {
        if (!this.state.driverExport) {
            const cols = {};
            this.driverExportColumns().forEach((c) => { cols[c.key] = true; });
            this.state.driverExport = { open: false, showCols: true, cols: cols };
        }
        this.state.driverExport.open = !this.state.driverExport.open;
    }
    setAllDriverExportCols(on) {
        Object.keys(this.state.driverExport.cols).forEach((k) => { this.state.driverExport.cols[k] = on; });
    }
    downloadDriversCsv() {
        const rows = this.state.driversRows || [];
        const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
        const cols = this.driverExportColumns().filter((c) => !this.state.driverExport || this.state.driverExport.cols[c.key]);
        const lines = [cols.map((c) => esc(c.label)).join(',')].concat(rows.map((r) => cols.map((c) => esc(c.get(r))).join(',')));
        const url = URL.createObjectURL(new Blob([lines.join(String.fromCharCode(10))], { type: 'text/csv' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = 'drivers.csv';
        a.click();
        URL.revokeObjectURL(url);
    }
    fetchNotes(id) {
        return this.orm.searchRead(
            'mail.message', [['model', '=', 'res.partner'], ['res_id', '=', id], ['message_type', '=', 'comment']],
            ['subject', 'body', 'date', 'author_id'],
            { order: 'date desc' }
        );
    }
    orderStateLabel(s) {
        const map = { quote: 'Quote', unconfirmed: 'Unconfirmed', confirmed: 'Confirmed', completed: 'Completed', cancelled: 'Cancelled' };
        return map[s] || (s || '');
    }
    customerOrdersValue() {
        const rows = (this.state.customerView && this.state.customerView.orders) || [];
        return rows.reduce((sum, o) => sum + (o.amount_total || 0), 0);
    }
    formatAuditDate(s) {
        if (!s) return '';
        const d = new Date(String(s).replace(' ', 'T') + 'Z');
        if (isNaN(d)) return s;
        const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const p = (n) => String(n).padStart(2, '0');
        return `${days[d.getDay()]} ${p(d.getDate())} ${months[d.getMonth()]} ${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }
    openInvoiceModal() {
        this.state.customerViewMenu = '';
        this.state.invoiceSearch = '';
        this.state.invoiceModal = true;
    }
    closeInvoiceModal() { this.state.invoiceModal = false; }
    async saveCreditLimit() {
        const partner = this.state.customerView.partner;
        const raw = this.state.creditDraft;
        const value = (raw === null || raw === undefined) ? (partner.transporters_credit_limit || 0)
            : (Number(String(raw).replace(/,/g, '')) || 0);
        await this.orm.write('res.partner', [this.state.customerViewId], { transporters_credit_limit: value });
        partner.transporters_credit_limit = value;
        this.state.creditDraft = null;
        this.state.customersFlash = 'Credit limit saved';
    }
    downloadPassSample() {
        const csv = ['barcode,name,seat', 'QR-AAA-111,Alice Smith,12A', 'QR-AAA-112,Bob Jones,3C'].join(String.fromCharCode(10));
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = 'passes_sample.csv';
        a.click();
        URL.revokeObjectURL(url);
    }
    openAddContact() {
        this.state.customerViewMenu = '';
        this.state.contactDraft = { first: '', surname: '', email: '', phone: '', mobile: '', position: '', jobSheet: false, billing: false };
        this.state.activePage = 'customer_contact';
    }
    closeAddContact() { this.state.activePage = 'customer_view'; }
    async openAddAddress() {
        this.state.customerViewMenu = '';
        const countries = await this.orm.searchRead('res.country', [], ['id', 'name'], { order: 'name asc' });
        this.state.countryOptions = countries;
        const india = countries.find((c) => c.name === 'India');
        this.state.addressDraft = { street: '', street2: '', city: '', zip: '', country_id: india ? String(india.id) : '' };
        this.state.activePage = 'customer_address';
    }
    closeAddAddress() { this.state.activePage = 'customer_view'; }
    async submitAddAddress(ev) {
        ev.preventDefault();
        const d = this.state.addressDraft;
        const name = this.state.customerView.partner.name;
        await this.orm.create('res.partner', [{
            parent_id: this.state.customerViewId,
            type: 'other',
            name: name,
            street: d.street || false,
            street2: d.street2 || false,
            city: d.city || false,
            zip: d.zip || false,
            country_id: d.country_id ? Number(d.country_id) : false,
        }]);
        await this.openCustomerView(this.state.customerViewId);
        this.state.customersFlash = `${name} - Address Created!`;
        this.state.customerViewTab = 'addresses';
    }
    async submitAddContact(ev) {
        ev.preventDefault();
        const d = this.state.contactDraft;
        const name = `${d.first} ${d.surname}`.trim();
        if (!name) return;
        await this.orm.create('res.partner', [{
            parent_id: this.state.customerViewId,
            type: 'contact',
            name: name,
            email: d.email || false,
            phone: d.phone || false,
            mobile: d.mobile || false,
            function: d.position || false,
        }]);
        await this.openCustomerView(this.state.customerViewId);
        this.state.customersFlash = `${name} - Contact Created!`;
        this.state.customerViewTab = 'contacts';
    }
    get invoiceRows() {
        const q = (this.state.invoiceSearch || '').toLowerCase();
        const rows = (this.state.customerView && this.state.customerView.orders) || [];
        return rows.filter((o) => !q
            || String(o.name || '').toLowerCase().includes(q)
            || String(o.state || '').toLowerCase().includes(q));
    }
    closeViewMenuOutside(ev) {
        const open = ['communicate', 'create', 'manage', 'more'].includes(this.state.customerViewMenu);
        const inside = ev.target && ev.target.closest && ev.target.closest('.tp_cv_dd');
        if (open && !inside) { this.state.customerViewMenu = ''; }
    }

    get customerViewInitials() {
        const v = this.state.customerView;
        const src = ((v && v.partner.transporters_registered_name) || (v && v.partner.name) || '').trim();
        return src ? src.slice(0, 2).toUpperCase() : 'NA';
    }

    async deleteCustomerFromEdit() {
        const id = this.state.customerEditId;
        if (!id) return;
        if (!window.confirm('Delete this customer?')) return;
        await this.orm.unlink('res.partner', [id]);
        this.state.customerEditId = null;
        await this.fetchCustomers();
        this.setPage('customers');
        this.state.customersFlash = 'Customer Deleted!';
    }

    async deleteCustomerFromView() {
        const id = this.state.customerViewId;
        if (!id) return;
        if (!window.confirm('Delete this customer permanently?')) return;
        await this.orm.unlink('res.partner', [id]);
        this.state.customerViewId = null;
        this.state.customerView = null;
        await this.fetchCustomers();
        this.setPage('customers');
        this.state.customersFlash = 'Customer Deleted!';
    }

    async gdprDeleteCustomer() {
        const id = this.state.customerViewId;
        if (!id) return;
        if (!window.confirm('Are you sure? This is permanent!')) return;
        await this.orm.unlink('res.partner', [id]);
        this.state.customerViewId = null;
        this.state.customerView = null;
        await this.fetchCustomers();
        this.setPage('customers');
        this.state.customersFlash = 'Customer Deleted!';
    }

    async onDeleteCustomerRow(id, ev) {
        ev.stopPropagation();
        if (!window.confirm('Are you sure?')) return;
        await this.orm.unlink('res.partner', [id]);
        await this.fetchCustomers();
        this.state.customersFlash = 'Customer Deleted!';
    }

    // ── Drivers page ─────────────────────────────────────────────
    fetchVehicleTypes() {
        return this.orm.searchRead('transporters.vehicle.type', [], ['name', 'sequence']).then((rows) => {
            this.state.vehicleTypeRows = rows;
        });
    }
    async fetchDrivers() {
        this.fetchVehicleTypes();
        this.state.driversRows = await this.orm.searchRead(
            'transporters.driver', [], ['name', 'phone', 'license_number', 'email', 'website', 'category', 'staff_id'],
            { order: 'id desc', limit: 200 }
        );
    }

    onDriversSearchInput(ev) { this.state.driversSearch = ev.target.value; }

    get filteredDriversRows() {
        const kw = (this.state.driversSearch || '').toLowerCase().trim();
        const f = this.state.driverColFilter || {};
        let rows = this.state.driversRows;
        if (kw) rows = rows.filter((r) => (r.name || '').toLowerCase().includes(kw));
        const nameKw = (f.name || '').toLowerCase().trim();
        if (nameKw) rows = rows.filter((r) => [r.name, r.email, r.phone].some((v) => String(v || '').toLowerCase().includes(nameKw)));
        if (f.category) rows = rows.filter((r) => (r.category || '') === f.category);
        if (f.staff === 'unassigned') rows = rows.filter((r) => !r.staff_id);
        return rows;
    }
    get driverCategoryOptions() {
        return [...new Set((this.state.driversRows || []).map((r) => r.category).filter(Boolean))];
    }
    onDriverFilterChange(key, value) {
        this.state.driverColFilter = Object.assign({ name: '', category: '', staff: '' }, this.state.driverColFilter, { [key]: value });
        this.state.driversBusy = true;
        clearTimeout(this._driversBusyTimer);
        this._driversBusyTimer = setTimeout(() => { this.state.driversBusy = false; }, 500);
    }

    // ── Transport (vehicles) page ────────────────────────────────
    async fetchVehicles() {
        // Include archived (inactive) vehicles so the Inactive tab can list them.
        this.state.vehiclesRows = await this.orm.searchRead(
            'transporters.vehicle', [['active', 'in', [true, false]]],
            ['reference', 'name', 'make', 'model_name', 'colour', 'vehicle_type_ids', 'base_location', 'active'],
            { order: 'id desc', limit: 200 }
        );
        if (!this.state.vehicleTypeRows.length) await this.fetchVehicleTypes();
    }

    onVehiclesSearchInput(ev) { this.state.vehiclesSearch = ev.target.value; }

    setVehiclesStatus(key) { this.state.vehiclesStatus = key; }

    vehicleStatusCount(key) {
        const rows = this.state.vehiclesRows;
        if (key === 'active') return rows.filter((r) => r.active).length;
        if (key === 'inactive') return rows.filter((r) => !r.active).length;
        return rows.length;
    }

    // No allocation model exists yet, so the fleet has no allocations.
    get vehicleAllocationTotal() { return 0; }

    async onDeleteVehicle(id) {
        if (!window.confirm('Delete this vehicle?')) return;
        await this.orm.unlink('transporters.vehicle', [id]);
        await this.fetchVehicles();
    }

    get filteredVehiclesRows() {
        const kw = (this.state.vehiclesSearch || '').toLowerCase().trim();
        const status = this.state.vehiclesStatus;
        let rows = this.state.vehiclesRows;
        if (status === 'active') rows = rows.filter((r) => r.active);
        if (status === 'inactive') rows = rows.filter((r) => !r.active);
        if (kw) {
            rows = rows.filter((r) => [r.reference, r.name, r.make, r.model_name]
                .some((f) => (f || '').toLowerCase().includes(kw)));
        }
        return rows;
    }

    vehicleMakeModel(row) {
        return [row.make, row.model_name].filter(Boolean).join(' ');
    }

    vehicleTypeNames(row) {
        return (row.vehicle_type_ids || [])
            .map((id) => (this.state.vehicleTypeRows.find((v) => v.id === id) || {}).name)
            .filter(Boolean)
            .join(', ');
    }

    async openAddVehicle() {
        this.state.vehicleEditId = null;
        this.state.vehicleErrors = {};
        this.state.vehicleDraft = {
            reference: '', name: '', make: '', model_name: '', colour: '', chassis_number: '',
            photo: null, photoPreview: null, vehicle_type_ids: [], base_location: '',
        };
        if (!this.state.vehicleTypeRows.length) await this.fetchVehicleTypes();
        this.state.activePage = 'vehicle_new';
    }

    async openEditVehicle(id, tab = 'overview') {
        const [r] = await this.orm.read('transporters.vehicle', [id],
            ['reference', 'name', 'make', 'model_name', 'colour', 'chassis_number', 'photo', 'vehicle_type_ids', 'base_location', 'active']);
        if (!this.state.vehicleTypeRows.length) await this.fetchVehicleTypes();
        this.state.vehicleEditId = id;
        this.state.vehicleErrors = {};
        this.state.vehicleDraft = {
            reference: r.reference || '', name: r.name || '', make: r.make || '', model_name: r.model_name || '',
            colour: r.colour || '', chassis_number: r.chassis_number || '',
            photo: null, photoPreview: r.photo ? this.photoDataUrl(r.photo) : null,
            vehicle_type_ids: r.vehicle_type_ids || [], base_location: r.base_location || '',
            active: !!r.active,
        };
        this.state.vehicleDetailTab = tab;
        this.state.activePage = 'vehicle_new';
    }

    setVehicleDetailTab(key) {
        this.state.vehicleDetailTab = key;
    }

    focusVehicleReference() {
        this.state.vehicleDetailTab = 'edit';
        setTimeout(() => {
            const el = document.querySelector('#tp_vn_form input');
            if (el) el.focus();
        }, 0);
    }

    get vehicleMakeModel() {
        const d = this.state.vehicleDraft || {};
        return [d.make, d.model_name].filter(Boolean).join(' ') || '—';
    }

    async onDeleteVehicleFromEdit() {
        const id = this.state.vehicleEditId;
        if (!id || !window.confirm('Delete this vehicle?')) return;
        await this.orm.unlink('transporters.vehicle', [id]);
        this.state.vehicleEditId = null;
        this.state.activePage = 'transport';
        await this.fetchVehicles();
    }

    closeAddVehicle() {
        this.state.vehicleEditId = null;
        this.state.activePage = 'transport';
    }

    onVehicleDraftInput(field, ev) {
        this.state.vehicleDraft[field] = ev.target.value;
        if (field === 'reference') this.state.vehicleErrors = {};
    }

    onVehicleTypesChange(ev) {
        this.state.vehicleDraft.vehicle_type_ids = [...ev.target.selectedOptions].map((o) => parseInt(o.value, 10));
    }

    onVehiclePhoto(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            const dataUrl = String(reader.result);
            this.state.vehicleDraft.photoPreview = dataUrl;
            this.state.vehicleDraft.photo = dataUrl.split(',')[1];
        };
        reader.readAsDataURL(file);
    }

    async submitAddVehicle(ev) {
        ev.preventDefault();
        const d = this.state.vehicleDraft;
        const registration = (d.name || '').trim();
        const reference = (d.reference || '').trim();
        this.state.vehicleErrors = reference ? {} : { reference: 'The vehicle ref field is required.' };
        if (!reference) return;
        if (!registration) return;
        const vals = {
            reference: d.reference || false,
            name: registration,
            make: d.make || false,
            model_name: d.model_name || false,
            colour: d.colour || false,
            chassis_number: d.chassis_number || false,
            vehicle_type_ids: [[6, 0, d.vehicle_type_ids]],
            base_location: d.base_location || false,
        };
        const editId = this.state.vehicleEditId;
        if (d.photo) vals.photo = d.photo;
        if (editId) {
            await this.orm.write('transporters.vehicle', [editId], vals);
        } else {
            await this.orm.create('transporters.vehicle', [vals]);
        }
        this.state.vehicleEditId = null;
        this.state.activePage = 'transport';
        await this.fetchVehicles();
    }

    // ── Daily Job Sheet page (Drivers > Daily Job Sheet) ─────────
    todayDisplay() {
        const d = new Date();
        const p = (n) => String(n).padStart(2, '0');
        return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
    }

    async fetchJobSheetDrivers() {
        if (!this.state.jobSheetFrom) this.state.jobSheetFrom = this.todayDisplay();
        this.state.jobSheetRows = await this.orm.searchRead(
            'transporters.driver', [], ['name', 'email', 'phone'],
            { order: 'name asc', limit: 500 }
        );
    }

    get filteredJobSheetRows() {
        const kw = (this.state.jobSheetSearch || '').toLowerCase().trim();
        let rows = this.state.jobSheetRows;
        if (kw) rows = rows.filter((r) => (r.name || '').toLowerCase().includes(kw));
        return rows.slice(0, Number(this.state.jobSheetShow) || 10);
    }

    get jobSheetFooter() {
        const total = this.filteredJobSheetRows.length;
        return total ? `SHOWING 1 TO ${total} OF ${this.state.jobSheetRows.length} ENTRIES` : 'SHOWING 0 TO 0 OF 0 ENTRIES';
    }

    get jobSheetWordCount() {
        const div = document.createElement('div');
        div.innerHTML = this.state.jobSheetMessage || '';
        const text = (div.textContent || '').trim();
        return text ? text.split(/\s+/).length : 0;
    }

    setRichEditor(ev) { this.richEl = ev.currentTarget; }

    jsEditor() {
        if (this.richEl && this.richEl.isConnected) return this.richEl;
        return document.querySelector('.tp_jsx_richarea');
    }

    jsExec(cmd, arg) {
        const el = this.jsEditor();
        if (!el) return;
        el.focus();
        document.execCommand(cmd, false, arg === undefined ? null : arg);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        this.updateJobSheetFmt();
    }

    toggleRichVars() { this.state.richVarsOpen = !this.state.richVarsOpen; }

    insertRichVar(key) { this.jsExec('insertText', `{{${key}}}`); }

    jsBlock(tag) { this.jsExec('formatBlock', tag); }

    jsLink() {
        const url = window.prompt('Link URL (e.g. https://example.com)');
        if (url) this.jsExec('createLink', url);
    }

    jsImage() {
        const url = window.prompt('Image URL');
        if (url) this.jsExec('insertImage', url);
    }

    setJobSheetColor(ev) { this.state.jobSheetColor = ev.target.value; }

    toggleJobSheetVars() { this.state.jobSheetVarsOpen = !this.state.jobSheetVarsOpen; }

    insertJobSheetVar(key) { this.jsExec('insertText', `{{${key}}}`); }

    syncJobSheetMessage(ev) { this.state.jobSheetMessage = ev.target.innerHTML; }

    updateJobSheetFmt() {
        const q = (c) => { try { return document.queryCommandState(c); } catch (e) { return false; } };
        let block = '';
        try { block = String(document.queryCommandValue('formatBlock') || '').toLowerCase(); } catch (e) { block = ''; }
        this.state.jobSheetFmt = {
            bold: q('bold'), italic: q('italic'), underline: q('underline'), strikeThrough: q('strikeThrough'),
            insertUnorderedList: q('insertUnorderedList'), insertOrderedList: q('insertOrderedList'),
            justifyLeft: q('justifyLeft'), justifyCenter: q('justifyCenter'),
            justifyRight: q('justifyRight'), justifyFull: q('justifyFull'),
            h1: block === 'h1', h2: block === 'h2', h3: block === 'h3',
            p: block === 'p' || block === 'div',
        };
    }

    fmtOn(key) { return (this.state.jobSheetFmt || {})[key] ? 'tp_jsx_on' : ''; }

    openJobSheetSchedule() {
        this.state.jobSheetScheduleDraft = { enabled: !!this.state.jobSheetSchedule, time: this.state.jobSheetTime || '' };
        this.state.jobSheetScheduleOpen = true;
    }

    closeJobSheetSchedule() { this.state.jobSheetScheduleOpen = false; }

    setJobSheetScheduleDraft(field, ev) {
        this.state.jobSheetScheduleDraft[field] = field === 'enabled' ? ev.target.checked : ev.target.value;
    }

    saveJobSheetSchedule() {
        this.state.jobSheetSchedule = this.state.jobSheetScheduleDraft.enabled;
        this.state.jobSheetTime = this.state.jobSheetScheduleDraft.time;
        this.state.jobSheetScheduleOpen = false;
    }

    parseJobSheetDate(s) {
        const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((s || '').trim());
        return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : null;
    }

    fmtJobSheetDate(d) {
        const p = (n) => String(n).padStart(2, '0');
        return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
    }

    // Calendar fields may be nested, e.g. 'ordersAdv.startDate'.
    calGet(path) { return path.split('.').reduce((o, k) => (o ? o[k] : undefined), this.state); }

    calSet(path, value) {
        const parts = path.split('.');
        const last = parts.pop();
        const obj = parts.reduce((o, k) => o[k], this.state);
        obj[last] = value;
    }

    // Calendar text (dd/mm/yyyy) to ISO (yyyy-mm-dd) for filters and saving; '' when empty or invalid.
    dmyToIso(s) {
        const d = this.parseJobSheetDate(s);
        return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
    }

    openJobSheetCal(field) {
        const d = this.parseJobSheetDate(this.calGet(field)) || new Date();
        this.state.jobSheetCalField = field;
        this.state.jobSheetCalYear = d.getFullYear();
        this.state.jobSheetCalMonth = d.getMonth();
        this.state.jobSheetCalView = 'day';
    }

    closeJobSheetCal() { this.state.jobSheetCalField = null; }

    // The calendar backdrop covers the page, so forward wheel scrolling to the page's scroll container.
    onJobSheetCalWheel(ev) {
        const cal = document.querySelector('.tp_jsx_cal');
        let el = cal ? cal.parentElement : null;
        while (el && el !== document.body) {
            const oy = getComputedStyle(el).overflowY;
            if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) break;
            el = el.parentElement;
        }
        const target = el && el !== document.body ? el : document.scrollingElement;
        target.scrollBy(0, ev.deltaY);
        ev.preventDefault();
    }

    shiftJobSheetCal(delta) {
        // The « » arrows move one unit of the current view: month, year, decade or century.
        const view = this.state.jobSheetCalView || 'day';
        if (view === 'day') {
            const d = new Date(this.state.jobSheetCalYear, this.state.jobSheetCalMonth + delta, 1);
            this.state.jobSheetCalYear = d.getFullYear();
            this.state.jobSheetCalMonth = d.getMonth();
        } else if (view === 'month') {
            this.state.jobSheetCalYear += delta;
        } else if (view === 'year') {
            this.state.jobSheetCalYear += delta * 10;
        } else {
            this.state.jobSheetCalYear += delta * 100;
        }
    }

    setJobSheetCalView(view) { this.state.jobSheetCalView = view; }

    pickJobSheetMonth(m) {
        this.state.jobSheetCalMonth = m;
        this.state.jobSheetCalView = 'day';
    }

    pickJobSheetYear(y) {
        this.state.jobSheetCalYear = y;
        this.state.jobSheetCalView = 'month';
    }

    pickJobSheetDecade(start) {
        this.state.jobSheetCalYear = start;
        this.state.jobSheetCalView = 'year';
    }

    get jobSheetCalMonthName() {
        return new Date(this.state.jobSheetCalYear, this.state.jobSheetCalMonth, 1)
            .toLocaleString('en-US', { month: 'long' }).toUpperCase();
    }

    get jobSheetCalYearRange() {
        const start = Math.floor(this.state.jobSheetCalYear / 10) * 10;
        return { start, label: `${start}-${start + 9}` };
    }

    get jobSheetCalDecadeRange() {
        const start = Math.floor(this.state.jobSheetCalYear / 100) * 100;
        return { start, label: `${start}-${start + 90}` };
    }

    get jobSheetCalMonths() {
        const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        return names.map((label, i) => ({ key: i, label, selected: i === this.state.jobSheetCalMonth }));
    }

    get jobSheetCalYears() {
        const { start } = this.jobSheetCalYearRange;
        const now = new Date().getFullYear();
        return Array.from({ length: 10 }, (_, i) => ({ key: start + i, label: String(start + i), selected: start + i === this.state.jobSheetCalYear, current: start + i === now }));
    }

    get jobSheetCalDecades() {
        const { start } = this.jobSheetCalDecadeRange;
        return Array.from({ length: 12 }, (_, i) => ({ key: start - 10 + i * 10, label: String(start - 10 + i * 10) }));
    }

    pickJobSheetDate(iso) {
        this.calSet(this.state.jobSheetCalField, iso);
        this.state.jobSheetCalField = null;
    }

    get jobSheetCalTitle() {
        return new Date(this.state.jobSheetCalYear, this.state.jobSheetCalMonth, 1)
            .toLocaleString('en-US', { month: 'long', year: 'numeric' }).toUpperCase();
    }

    get jobSheetCalWeeks() {
        const y = this.state.jobSheetCalYear;
        const m = this.state.jobSheetCalMonth;
        const sel = this.state.jobSheetCalField ? this.calGet(this.state.jobSheetCalField) : '';
        const todayIso = this.fmtJobSheetDate(new Date());
        let cur = new Date(y, m, 1 - new Date(y, m, 1).getDay());
        const weeks = [];
        for (let w = 0; w < 6; w++) {
            const cells = [];
            for (let i = 0; i < 7; i++) {
                const iso = this.fmtJobSheetDate(cur);
                cells.push({
                    key: `${w}-${i}`, day: cur.getDate(), iso,
                    other: cur.getMonth() !== m, selected: iso === sel, today: iso === todayIso,
                });
                cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 1);
            }
            weeks.push({ key: `w${w}`, cells });
        }
        return weeks;
    }

    get scheduleLabel() {
        if (!this.state.jobSheetSchedule) return 'Schedule Disabled';
        return this.state.jobSheetTime ? `Send on Schedule at ${this.state.jobSheetTime}` : 'Send on Schedule';
    }

    get appTimezone() {
        try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; }
    }

    onJobSheetInput(field, ev) { this.state[field] = ev.target.value; }

    isJobSheetSelected(id) { return this.state.jobSheetSelected.includes(id); }

    toggleJobSheetDriver(id, ev) {
        const set = new Set(this.state.jobSheetSelected);
        if (ev.target.checked) set.add(id); else set.delete(id);
        this.state.jobSheetSelected = [...set];
    }

    toggleJobSheetAll(ev) {
        this.state.jobSheetSelected = ev.target.checked ? this.filteredJobSheetRows.map((r) => r.id) : [];
    }

    sendJobSheetEmail(ev) {
        ev.preventDefault();
        this.state.customersFlash = 'Sending job sheet emails is not set up yet';
    }

    // ── Vehicle Check Forms page (Drivers > Vehicle Check Forms) ──
    async fetchVehicleChecks() {
        this.state.vehicleChecksRows = await this.orm.searchRead(
            'transporters.vehicle.check.form', [['active', 'in', [true, false]]],
            ['name', 'audience', 'categories', 'active', 'question_ids'],
            { order: 'id desc', limit: 200 }
        );
    }

    vehicleCheckAudience(row) {
        return row.audience === 'categories' ? `Drivers in: ${row.categories || '—'}` : 'All drivers';
    }

    get driverCategoryOptions() {
        const set = new Set();
        this.state.driversRows.forEach((r) => {
            (r.category || '').split(',').map((c) => c.trim()).filter(Boolean).forEach((c) => set.add(c));
        });
        return [...set].sort();
    }

    async openNewVehicleCheck() {
        this.state.vehicleCheckErrors = { name: '', questions: {} };
        this.state.vehicleCheckEditId = null;
        this.state.vehicleCheckDraft = {
            name: '', audience: 'all', categories: [], active: true, intro: '', closing: '', questions: [],
        };
        if (!this.state.driversRows.length) await this.fetchDrivers();
        this.state.activePage = 'vehicle_check_new';
    }

    async openEditVehicleCheck(id) {
        this.state.vehicleCheckErrors = { name: '', questions: {} };
        const [r] = await this.orm.read('transporters.vehicle.check.form', [id],
            ['name', 'audience', 'categories', 'active', 'intro', 'closing', 'question_ids']);
        const questions = r.question_ids && r.question_ids.length
            ? await this.orm.read('transporters.vehicle.check.question', r.question_ids, ['text', 'critical', 'sequence', 'mode', 'critical_when', 'under', 'over'])
            : [];
        if (!this.state.driversRows.length) await this.fetchDrivers();
        this.state.vehicleCheckEditId = id;
        this.state.vehicleCheckDraft = {
            name: r.name || '', audience: r.audience || 'all',
            categories: (r.categories || '').split(',').map((c) => c.trim()).filter(Boolean),
            active: !!r.active, intro: r.intro || '', closing: r.closing || '',
            questions: questions.sort((a, b) => a.sequence - b.sequence).map((q) => ({
                text: q.text || '', mode: q.mode || 'boolean', critical_when: q.critical_when || 'never',
                under: q.under || '', over: q.over || '',
            })),
        };
        this.state.activePage = 'vehicle_check_new';
    }

    closeVehicleCheck() {
        this.state.vehicleCheckEditId = null;
        this.state.activePage = 'vehicle_checks';
    }

    setVehicleCheckDraft(field, ev) {
        this.state.vehicleCheckDraft[field] = ev.target.value;
        if (field === 'name') this.state.vehicleCheckErrors = { ...this.state.vehicleCheckErrors, name: '' };
    }

    setVehicleCheckAudience(value) { this.state.vehicleCheckDraft.audience = value; }

    toggleVehicleCheckActive(ev) { this.state.vehicleCheckDraft.active = ev.target.checked; }

    toggleVehicleCheckCategory(name, ev) {
        const set = new Set(this.state.vehicleCheckDraft.categories);
        if (ev.target.checked) set.add(name); else set.delete(name);
        this.state.vehicleCheckDraft.categories = [...set];
    }

    addVehicleCheckQuestion() {
        this.state.vehicleCheckDraft.questions.push({ text: '', mode: 'boolean', critical_when: 'never', under: '', over: '' });
    }

    setVehicleCheckQuestionMode(i, ev) {
        const q = this.state.vehicleCheckDraft.questions[i];
        q.mode = ev.target.value;
        q.critical_when = 'never';
    }

    openVehiclePreview() { this.state.vcPreviewOpen = true; }

    closeVehiclePreview() { this.state.vcPreviewOpen = false; }

    get vehiclePreviewQuestions() {
        return (this.state.vehicleCheckDraft ? this.state.vehicleCheckDraft.questions : [])
            .filter((q) => (q.text || '').trim());
    }

    removeVehicleCheckQuestion(i) {
        this.state.vehicleCheckDraft.questions.splice(i, 1);
    }

    setVehicleCheckQuestion(i, field, ev) {
        const q = this.state.vehicleCheckDraft.questions[i];
        q[field] = field === 'critical' ? ev.target.checked : ev.target.value;
        if (field === 'text' && this.state.vehicleCheckErrors.questions) {
            const next = { ...this.state.vehicleCheckErrors.questions };
            delete next[i];
            this.state.vehicleCheckErrors = { ...this.state.vehicleCheckErrors, questions: next };
        }
    }

    async submitVehicleCheck(ev) {
        ev.preventDefault();
        const d = this.state.vehicleCheckDraft;
        const errors = { name: '', questions: {} };
        if (!(d.name || '').trim()) errors.name = 'Give the form a name.';
        d.questions.forEach((q, i) => {
            if (!(q.text || '').trim()) errors.questions[i] = `Question ${i + 1} needs some text.`;
        });
        this.state.vehicleCheckErrors = errors;
        if (errors.name || Object.keys(errors.questions).length) return;
        const name = (d.name || '').trim();
        const questions = d.questions
            .filter((q) => (q.text || '').trim())
            .map((q, i) => {
                const rule = q.mode === 'number' ? 'range' : (q.critical_when || 'never');
                return [0, 0, {
                    sequence: (i + 1) * 10, text: q.text.trim(), mode: q.mode || 'boolean',
                    critical_when: rule, critical: rule !== 'never',
                    under: parseFloat(q.under) || 0, over: parseFloat(q.over) || 0,
                }];
            });
        const vals = {
            name: name,
            audience: d.audience,
            categories: d.audience === 'categories' ? d.categories.join(', ') : false,
            active: !!d.active,
            intro: d.intro || false,
            closing: d.closing || false,
            question_ids: this.state.vehicleCheckEditId ? [[5, 0, 0], ...questions] : questions,
        };
        if (this.state.vehicleCheckEditId) {
            await this.orm.write('transporters.vehicle.check.form', [this.state.vehicleCheckEditId], vals);
        } else {
            await this.orm.create('transporters.vehicle.check.form', [vals]);
        }
        const wasEdit = !!this.state.vehicleCheckEditId;
        this.state.vehicleCheckEditId = null;
        this.state.activePage = 'vehicle_checks';
        await this.fetchVehicleChecks();
        this.state.vehicleCheckFlash = wasEdit ? `${name} was updated.` : `${name} was created.`;
    }

    closeVehicleCheckFlash() { this.state.vehicleCheckFlash = ''; }

    openReviewChecks() {
        this.state.reviewMode = 'all';
        this.state.reviewStart = '';
        this.state.reviewEnd = '';
        this.state.reviewShow = '10';
        this.state.reviewSearch = '';
        this.state.activePage = 'vehicle_checks_review';
    }

    setReviewField(field, ev) { this.state[field] = ev.target.value; }

    // Submitted checks are not recorded yet, so the review table has no rows.
    get reviewRows() { return []; }

    async onDeleteVehicleCheck(row) {
        if (!window.confirm(`Delete "${row.name}"? Checks already submitted stay in the review.`)) return;
        await this.orm.unlink('transporters.vehicle.check.form', [row.id]);
        await this.fetchVehicleChecks();
        this.state.vehicleCheckFlash = `${row.name} was deleted. Checks already submitted stay in the review.`;
    }

    async toggleVehicleCheckPause(row) {
        await this.orm.write('transporters.vehicle.check.form', [row.id], { active: !row.active });
        await this.fetchVehicleChecks();
        this.state.vehicleCheckFlash = row.active
            ? `${row.name} is paused: drivers will not be asked to complete it.`
            : `${row.name} is active: drivers will be asked to complete it.`;
    }

    // ── Finance page ─────────────────────────────────────────────
    // ── Aged Debtors (Finance > Aged Debtors) ───────────────────
    // Balances come from transporters.order.amount_due, aged from the travel date
    // (falling back to the order date). There are no invoices or credit limits yet.
    async fetchAgedDebtors() {
        const orders = await this.orm.searchRead('transporters.order', [['amount_due', '>', 0]],
            ['customer_id', 'amount_due', 'travel_date', 'order_date', 'name'], { order: 'id desc', limit: 2000 });
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const byCust = {};
        for (const o of orders) {
            if (!o.customer_id) continue;
            const cid = o.customer_id[0];
            const due = o.travel_date || o.order_date;
            const dueDate = due ? new Date(`${due}T00:00:00`) : today;
            const days = Math.floor((today - dueDate) / 86400000);
            const bucket = days < 0 ? 'notYetDue' : days <= 30 ? 'b0_30' : days <= 60 ? 'b31_60'
                : days <= 90 ? 'b61_90' : days <= 120 ? 'b91_120' : 'b120';
            const c = byCust[cid] || (byCust[cid] = {
                id: cid, name: o.customer_id[1], items: 0, oldest: 0, credit: 0, uninvoiced: 0, total: 0,
                notYetDue: 0, b0_30: 0, b31_60: 0, b61_90: 0, b91_120: 0, b120: 0, lines: [],
            });
            const amt = o.amount_due || 0;
            c[bucket] += amt;
            c.total += amt;
            c.items += 1;
            c.oldest = Math.max(c.oldest, Math.max(days, 0));
            c.lines.push({ id: o.id, name: o.name, due: due || '', days: Math.max(days, 0), amount: amt, bucket });
        }
        this.state.agedRows = Object.values(byCust).sort((a, b) => b.total - a.total);
        this.state.agedLoaded = true;
    }

    get agedFiltered() {
        const kw = (this.state.agedCustomer || '').toLowerCase().trim();
        const min = parseFloat(this.state.agedMin);
        const max = parseFloat(this.state.agedMax);
        return (this.state.agedRows || []).filter((r) => {
            if (kw && !r.name.toLowerCase().includes(kw)) return false;
            if (!isNaN(min) && r.total < min) return false;
            if (!isNaN(max) && r.total > max) return false;
            return true;
        });
    }

    get agedTotals() {
        const t = { total: 0, notYetDue: 0, b0_30: 0, b31_60: 0, b61_90: 0, b91_120: 0, b120: 0, items: 0, oldest: 0, overdueCustomers: 0 };
        for (const r of this.agedFiltered) {
            ['total', 'notYetDue', 'b0_30', 'b31_60', 'b61_90', 'b91_120', 'b120', 'items'].forEach((k) => { t[k] += r[k]; });
            t.oldest = Math.max(t.oldest, r.oldest);
            if (r.total - r.notYetDue > 0) t.overdueCustomers += 1;
        }
        t.overdue91 = t.b91_120 + t.b120;
        return t;
    }

    get agedTopRows() { return this.agedFiltered.slice(0, 8); }

    get agedPageSize() { return Number(this.state.agedShow) || 10; }

    get agedShownRows() {
        const start = (this.state.agedPage || 0) * this.agedPageSize;
        return this.agedFiltered.slice(start, start + this.agedPageSize);
    }

    fix2(value) { return Number(value || 0).toFixed(2); }

    // ── Outstanding Payments (Finance > Outstanding Payments) ──
    // Unpaid orders from transporters.order.amount_due. There are no invoices yet.
    async fetchOutstandingPayments() {
        const orders = await this.orm.searchRead('transporters.order', [['amount_due', '>', 0]],
            ['name', 'customer_id', 'amount_due', 'travel_date', 'order_date'], { order: 'id desc', limit: 500 });
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        this.state.opOrders = orders.map((o) => {
            const due = o.travel_date || o.order_date;
            const dueDate = due ? new Date(`${due}T00:00:00`) : today;
            const days = Math.max(0, Math.floor((today - dueDate) / 86400000));
            return { id: o.id, name: o.name, customer: o.customer_id ? o.customer_id[1] : '', due: due || '', days, amount: o.amount_due || 0 };
        }).sort((a, b) => b.days - a.days);
        this.state.opLoaded = true;
    }

    get opTotal() { return (this.state.opOrders || []).reduce((s, o) => s + o.amount, 0); }

    get opOverdueCount() { return (this.state.opOrders || []).filter((o) => o.days > 0).length; }

    get opOldestDays() { return (this.state.opOrders || []).reduce((m, o) => Math.max(m, o.days), 0); }

    // ── Non-Invoiced Jobs (Finance > Non-Invoiced) ──
    // There are no invoices yet, so every confirmed or completed order is treated as non-invoiced.
    async fetchNonInvoiced() {
        if (this.state.nvReserved === undefined) {
            this.state.nvReserved = false;
            this.state.nvConfirmed = true;
            this.state.nvCompleted = true;
            this.state.nvShow = '10';
            this.state.nvSearch = '';
            this.state.nvSelected = [];
        }
        this.state.nvRows = await this.orm.searchRead('transporters.order',
            [['state', 'in', ['unconfirmed', 'confirmed', 'completed']]],
            ['name', 'state', 'customer_id', 'order_date', 'travel_date', 'amount_total'],
            { order: 'id desc', limit: 500 });
    }

    // ── Invoices (Finance > Invoices) ──
    // There is no invoice model in this module yet, so the list is always empty.
    async fetchInvoices() {
        if (this.state.invAdvOpen === undefined) {
            this.state.invAdvOpen = false;
            this.state.invQuick = 'all';
            this.state.invStart = '';
            this.state.invEnd = '';
            this.state.invStatus = [];
            this.state.invDrafts = false;
            this.state.invTagMode = 'any';
            this.state.invTags = '';
            this.state.invShow = '10';
            this.state.invSearch = '';
        }
    }

    // Quick Dates options, labelled from the current date like the reference.
    get invQuickOptions() {
        const now = new Date();
        const mon = (offset) => new Date(now.getFullYear(), now.getMonth() + offset, 1).toLocaleString('en-US', { month: 'short' });
        return [
            { value: 'all', label: 'All' },
            { value: 'today', label: 'Today' },
            { value: 'yesterday', label: 'Yesterday' },
            { value: 'tomorrow', label: 'Tomorrow' },
            { value: 'past7', label: 'Past 7 Days' },
            { value: 'past14', label: 'Past 14 Days' },
            { value: 'past30', label: 'Past 30 Days' },
            { value: 'next7', label: 'Next 7 days' },
            { value: 'next3', label: 'Next 3 days' },
            { value: 'next14', label: 'Next 14 days' },
            { value: 'next30', label: 'Next 30 Days' },
            { value: 'last_month', label: `Last Month (${mon(-1)})` },
            { value: 'this_month', label: `This Month (${mon(0)})` },
            { value: 'next_month', label: `Next Month (${mon(1)})` },
            { value: 'this_year', label: `This Year (${now.getFullYear()})` },
            { value: 'past3m', label: 'Past 3 Months' },
            { value: 'past6m', label: 'Past 6 Months' },
            { value: 'past1y', label: 'Past 1 Year' },
            { value: 'next3m', label: 'Next 3 Months' },
            { value: 'next6m', label: 'Next 6 Months' },
            { value: 'next1y', label: 'Next 1 Year' },
            { value: 'custom', label: 'Custom range' },
        ];
    }

    toggleInvAdv() {
        this.state.invAdvOpen = !this.state.invAdvOpen;
    }

    // ── Payments (Finance > Payments) ──
    // No payment records exist in this module yet, so the list is always empty.
    async fetchPayments() {
        if (this.state.payAdvOpen === undefined) {
            this.state.payAdvOpen = false;
            this.state.payQuick = 'all';
            this.state.payStart = '';
            this.state.payEnd = '';
            this.state.payMin = '';
            this.state.payMax = '';
            this.state.payOrderId = '';
            this.state.payInvoiceId = '';
            this.state.payCustomer = '';
            this.state.payShow = '10';
        }
    }

    togglePayAdv() {
        this.state.payAdvOpen = !this.state.payAdvOpen;
    }

    // ── Accounting Exports (Finance > Accounting Exports) ──
    // Xero is not connected and no export files exist yet, so Authorize, Save and Download only set local state.
    async fetchAccountingExports() {
        if (!this.state.vehicleTypeRows.length) await this.fetchVehicleTypes();
        if (this.state.accTab === undefined) {
            this.state.accTab = 'xero_sync';
            this.state.accEnabled = false;
            this.state.accStatuses = { unpaid: true, part_paid: true, paid: true };
            this.state.accStart = '';
            this.state.accEnd = '';
            this.state.accQbStart = '';
            this.state.accQbEnd = '';
        }
    }

    get accTabs() {
        return [
            { key: 'xero_sync', label: 'Xero Sync' },
            { key: 'xero_export', label: 'Xero Export' },
            { key: 'quickbooks_export', label: 'Quickbooks Export' },
            { key: 'freshbooks_sync', label: 'Freshbooks Sync' },
            { key: 'freeagent_sync', label: 'Freeagent Sync' },
            { key: 'sage_export', label: 'Sage Export' },
            { key: 'myob_export', label: 'Myob Export' },
        ];
    }

    get accExport() {
        if (this.state.accTab === 'quickbooks_export') return { title: 'Quickbooks Export', start: 'accQbStart', end: 'accQbEnd' };
        return { title: 'Xero Export', start: 'accStart', end: 'accEnd' };
    }

    get accSorry() {
        const map = {
            freshbooks_sync: ['Freshbooks Sync', 'Freshbooks'],
            freeagent_sync: ['Freeagent Sync', 'Freeagent'],
            sage_export: ['Sage Export', 'Sage'],
            myob_export: ['MYOB Export', 'MYOB'],
        };
        const [title, name] = map[this.state.accTab] || ['', ''];
        return { title, name };
    }

    setAccTab(key) {
        this.state.accTab = key;
        this.state.jobSheetCalField = null;
    }

    toggleAccEnabled(ev) { this.state.accEnabled = ev.target.checked; }

    toggleAccStatus(key, ev) {
        this.state.accStatuses = { ...this.state.accStatuses, [key]: ev.target.checked };
    }

    // ── View List (Transport > View List) ──
    // Lists transport jobs. No job rows are plotted yet, so the filters store their values and the table stays empty.
    async fetchViewList() {
        if (!this.state.vehicleTypeRows.length) await this.fetchVehicleTypes();
        if (!this.state.driversRows.length) await this.fetchDrivers();
        if (this.state.vlShow === undefined) {
            Object.assign(this.state, {
                vlShow: '10', vlFavs: [], vlSearch: '', vlOrder: '', vlDate: '', vlDateMode: 'exact',
                vlCustomer: '', vlFrom: 'all', vlTo: 'all', vlVehicle: 'all', vlAssigned: 'all', vlDriverStatus: 'all', vlSalesDriver: 'all',
            });
        }
    }

    clearVlFilters() {
        Object.assign(this.state, {
            vlSearch: '', vlOrder: '', vlDate: '', vlDateMode: 'exact', vlCustomer: '',
            vlFrom: 'all', vlTo: 'all', vlVehicle: 'all', vlAssigned: 'all', vlDriverStatus: 'all', vlSalesDriver: 'all',
        });
    }

    // View List filter dropdowns: Vehicle Type and Supplier Assigned open a search box over a list (as in the reference).
    toggleVlDd(key) {
        this.state.vlDd = this.state.vlDd === key ? null : key;
        this.state.vlDdSearch = '';
    }

    closeVlDd() { this.state.vlDd = null; }

    // Favourite searches: the star asks for a name (as the reference does) and keeps it as a chip.
    addVlFav() {
        const name = window.prompt('Pease enter name of favourite searches');
        if (!name || !name.trim()) return;
        this.state.vlFavs = [...this.state.vlFavs, name.trim()];
        window.alert('Saved');
    }

    removeVlFav(i) {
        this.state.vlFavs = this.state.vlFavs.filter((_, j) => j !== i);
    }

    setVlDdSearch(ev) { this.state.vlDdSearch = ev.target.value; }

    pickVlVehicle(id) {
        this.state.vlVehicle = id;
        this.state.vlDd = null;
    }

    pickVlSupplier(id) {
        this.state.vlAssigned = id;
        this.state.vlDd = null;
    }

    get vlVehicleLabel() {
        const v = this.state.vehicleTypeRows.find((x) => String(x.id) === this.state.vlVehicle);
        return v ? v.name : 'Vehicle Type...';
    }

    get vlVehicleOptions() {
        const q = (this.state.vlDdSearch || '').toLowerCase();
        return [{ id: 'all', name: 'No default' }, ...this.state.vehicleTypeRows.map((v) => ({ id: String(v.id), name: v.name }))]
            .filter((o) => o.name.toLowerCase().includes(q));
    }

    get vlSupplierLabel() {
        return this.state.vlAssigned === 'none' ? 'No default' : 'Supplier Assigned...';
    }

    // No supplier records exist yet, so a search can only match "No default".
    get vlSupplierOptions() {
        const q = (this.state.vlDdSearch || '').toLowerCase();
        if (!q) return [];
        return ['No default'].filter((n) => n.toLowerCase().includes(q)).map((n) => ({ id: 'none', name: n }));
    }

    setVlField(field, ev) { this.state[field] = ev.target.value; }

    // Travel date: picked from the shared calendar (stored as yyyy-mm-dd, shown as dd/mm/yyyy).
    get vlDateDisplay() {
        return this.state.vlDate || '';
    }

    // ── Job Calendar View (Transport > Job Calendar View) ──
    // Month, week and day grids. Jobs are not plotted yet, so the grids are empty; the filters store their values.
    async fetchJobCalendar() {
        if (!this.state.vehiclesRows.length) await this.fetchVehicles();
        if (!this.state.driversRows.length) await this.fetchDrivers();
        if (this.state.jcView === undefined) {
            const t = this.vomIso(new Date());
            Object.assign(this.state, { jcView: 'month', jcAnchor: t, jcDateText: this.vomFmtUS(t).replace(/(\d+)\/(\d+)\/(\d+)/, '$2/$1/$3'), jcDriver: 'all', jcVehicle: 'all' });
        }
    }

    // The date box (dd/mm/yyyy, set by the calendar or by typing) is the source of the shown month.
    get jcAnchorDate() { return this.parseJobSheetDate(this.state.jcDateText) || this.vomParse(this.state.jcAnchor); }

    jcWeekStart() {
        const d = this.jcAnchorDate;
        return new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay());
    }

    get jcTitle() {
        const d = this.jcAnchorDate;
        const v = this.state.jcView;
        if (v === 'month') return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
        if (v === 'day') return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
        const s = this.jcWeekStart();
        const e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6);
        return `${s.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} — ${e.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
    }

    get jcHeaders() {
        const v = this.state.jcView;
        const d = this.jcAnchorDate;
        if (v === 'day') return [{ key: 'day', label: d.toLocaleDateString('en-US', { weekday: 'short' }) }];
        const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        if (v === 'month') return names.map((n) => ({ key: n, label: n }));
        const s = this.jcWeekStart();
        return names.map((n, i) => ({ key: n, label: `${n} ${new Date(s.getFullYear(), s.getMonth(), s.getDate() + i).getDate()}` }));
    }

    get jcRows() {
        const v = this.state.jcView;
        const anchor = this.jcAnchorDate;
        const today = this.vomIso(new Date());
        const cell = (d, out) => ({
            iso: this.vomIso(d),
            day: d.getDate(),
            cls: (out ? ' tp_jc_out' : '') + (this.vomIso(d) === today ? ' tp_jc_today' : ''),
        });
        if (v === 'day') return [[cell(anchor, false)]];
        const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
        const start = v === 'week' ? this.jcWeekStart() : new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay());
        const rows = [];
        const count = v === 'week' ? 1 : 6;
        for (let r = 0; r < count; r++) {
            const row = [];
            for (let c = 0; c < 7; c++) {
                const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + r * 7 + c);
                row.push(cell(d, v === 'month' && d.getMonth() !== anchor.getMonth()));
            }
            rows.push(row);
        }
        return rows;
    }

    // Week and day views use a time grid: one row per hour, one column per day (as in the reference).
    get jcDayCols() {
        const v = this.state.jcView;
        if (v === 'day') {
            const d = this.jcAnchorDate;
            return [{ key: this.vomIso(d), label: d.toLocaleDateString('en-US', { weekday: 'long' }) }];
        }
        const s = this.jcWeekStart();
        return Array.from({ length: 7 }, (_, i) => {
            const d = new Date(s.getFullYear(), s.getMonth(), s.getDate() + i);
            return { key: this.vomIso(d), label: d.toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + (d.getMonth() + 1) + '/' + d.getDate() };
        });
    }

    get jcHours() {
        return Array.from({ length: 24 }, (_, i) => ({ key: 'h' + i, label: (i % 12 === 0 ? 12 : i % 12) + (i < 12 ? 'am' : 'pm') }));
    }

    setJcView(v) { this.state.jcView = v; }

    jcShift(delta) {
        const s = this.state;
        const d = this.jcAnchorDate;
        let n;
        if (s.jcView === 'month') n = new Date(d.getFullYear(), d.getMonth() + delta, 1);
        else if (s.jcView === 'week') n = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7 * delta);
        else n = new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta);
        s.jcAnchor = this.vomIso(n);
        s.jcDateText = `${String(n.getDate()).padStart(2, '0')}/${String(n.getMonth() + 1).padStart(2, '0')}/${n.getFullYear()}`;
    }

    jcToday() {
        const now = new Date();
        this.state.jcAnchor = this.vomIso(now);
        this.state.jcDateText = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
    }

    // The date box takes dd/mm/yyyy; a valid value moves the calendar to that date.
    setJcDate(ev) {
        const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(ev.target.value.trim());
        this.state.jcDateText = ev.target.value;
        if (!m) return;
        const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
        if (isNaN(d.getTime())) return;
        this.state.jcAnchor = this.vomIso(d);
    }

    setJcField(field, ev) { this.state[field] = ev.target.value; }

    // ── Scheduler (Transport > Scheduler) ──
    // Hour-by-hour timeline per driver or vehicle. No jobs are scheduled yet, so the rows are empty.
    async fetchScheduler() {
        if (!this.state.vehiclesRows.length) await this.fetchVehicles();
        if (!this.state.driversRows.length) await this.fetchDrivers();
        if (this.state.schedDays === undefined) {
            Object.assign(this.state, { schedDays: 1, schedDate: this.fmtJobSheetDate(new Date()), schedMode: 'drivers', schedFilterOpen: false, schedFilter: '', schedTypes: [] });
        }
    }

    get schedViews() {
        return [{ n: 1, label: '1 day' }, { n: 2, label: '2 days' }, { n: 3, label: '3 days' }, { n: 7, label: 'week' }];
    }

    get schedAnchorDate() {
        return this.parseJobSheetDate(this.state.schedDate) || new Date();
    }

    // Shown in the date box as in the reference, e.g. "Mon, 30 Nov 2026".
    get schedDateLabel() {
        const d = this.schedAnchorDate;
        const wd = d.toLocaleDateString('en-US', { weekday: 'short' });
        const mon = d.toLocaleDateString('en-US', { month: 'short' });
        return `${wd}, ${String(d.getDate()).padStart(2, '0')} ${mon} ${d.getFullYear()}`;
    }

    get schedDates() {
        const anchor = this.schedAnchorDate;
        const n = this.state.schedDays;
        const start = n === 7 ? new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - anchor.getDay()) : anchor;
        return Array.from({ length: n }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
    }

    get schedDayHeads() {
        return this.schedDates.map((d) => ({ key: this.vomIso(d), label: `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${d.getMonth() + 1}/${d.getDate()}` }));
    }

    get schedHourCols() {
        const hours = Array.from({ length: 24 }, (_, i) => `${i % 12 === 0 ? 12 : i % 12}${i < 12 ? 'am' : 'pm'}`);
        return this.schedDates.flatMap((d) => hours.map((h, i) => ({ key: `${this.vomIso(d)}-${i}`, label: h })));
    }

    get schedHeaderLabel() { return this.state.schedMode === 'drivers' ? 'Driver' : 'Vehicle'; }

    get schedRows() {
        const f = (this.state.schedFilter || '').toLowerCase();
        const base = this.state.schedMode === 'drivers' ? this.state.driversRows : this.state.vehiclesRows;
        const rows = base.filter((r) => (r.name || '').toLowerCase().includes(f)).map((r) => ({ id: `r${r.id}`, name: r.name }));
        return [{ id: 'unassigned', name: 'Unassigned' }, { id: 'events', name: 'Calendar Events' }, ...rows];
    }

    setSchedDays(n) { this.state.schedDays = n; }

    setSchedMode(mode) { this.state.schedMode = mode; }

    toggleSchedFilter() { this.state.schedFilterOpen = !this.state.schedFilterOpen; }

    setSchedFilter(ev) { this.state.schedFilter = ev.target.value; }

    setSchedSend(open) { this.state.schedSendOpen = open; }

    // Filter list: click a vehicle type to select it (highlighted in blue, as in the reference).
    toggleSchedType(id) {
        const cur = this.state.schedTypes || [];
        this.state.schedTypes = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    }

    schedShift(delta) {
        const s = this.state;
        const d = this.schedAnchorDate;
        const step = s.schedDays === 7 ? 7 : s.schedDays;
        s.schedDate = this.fmtJobSheetDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta * step));
    }

    schedToday() { this.state.schedDate = this.fmtJobSheetDate(new Date()); }

    // ── Ops Dashboard (Transport > Ops Dashboard) ──
    // Live day board. No jobs exist yet, so the counts are zero; the date box and TV mode work.
    fetchOpsDashboard() {
        if (this.state.opsDateText === undefined) {
            const now = new Date();
            this.state.opsDateText = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
            this.state.opsTv = false;
        }
    }

    get opsClock() {
        const now = new Date();
        return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    }

    setOpsDate(ev) {
        this.state.opsDateText = ev.target.value;
    }

    // TV mode switches this page to a full-screen board in place (no browser full-screen).
    toggleOpsTv() {
        this.state.opsTv = !this.state.opsTv;
    }

    get opsDateLong() {
        const d = this.parseJobSheetDate(this.state.opsDateText) || new Date();
        return `${d.toLocaleDateString('en-US', { weekday: 'short' })}, ${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'short' })}`;
    }

    // ── View on map (Transport > View on map) ──
    // The map shows the default area; jobs are not plotted yet, so the date range only changes the label.
    fetchViewOnMap() {
        if (this.state.vomPreset === undefined) {
            const now = new Date();
            const t = this.vomIso(now);
            Object.assign(this.state, {
                vomPreset: 'today', vomPending: 'today', vomOpen: false,
                vomStart: t, vomEnd: t, vomPStart: t, vomPEnd: t,
                vomAwaitEnd: false, vomViewYear: now.getFullYear(), vomViewMonth: now.getMonth(),
            });
        }
    }

    vomIso(d) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    vomParse(iso) {
        if (!iso) return new Date();
        const [y, m, d] = iso.split('-').map(Number);
        return new Date(y, m - 1, d);
    }

    vomFmtLong(iso) {
        return this.vomParse(iso).toLocaleDateString('en-US', { month: 'long', day: '2-digit', year: 'numeric' });
    }

    vomFmtUS(iso) {
        const [y, m, d] = iso.split('-');
        return `${m}/${d}/${y}`;
    }

    get vomPresets() {
        return [
            { key: 'today', label: 'Today' },
            { key: 'yesterday', label: 'Yesterday' },
            { key: 'last7', label: 'Last 7 Days' },
            { key: 'last30', label: 'Last 30 Days' },
            { key: 'this_month', label: 'This Month' },
            { key: 'last_month', label: 'Last Month' },
            { key: 'custom', label: 'Custom Range' },
        ];
    }

    vomPresetRange(key) {
        const now = new Date();
        const t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const ago = (n) => new Date(t.getFullYear(), t.getMonth(), t.getDate() - n);
        switch (key) {
            case 'yesterday': return [ago(1), ago(1)];
            case 'last7': return [ago(6), t];
            case 'last30': return [ago(29), t];
            case 'this_month': return [new Date(t.getFullYear(), t.getMonth(), 1), t];
            case 'last_month': return [new Date(t.getFullYear(), t.getMonth() - 1, 1), new Date(t.getFullYear(), t.getMonth(), 0)];
            default: return [t, t];
        }
    }

    get vomLabel() {
        return `${this.vomFmtLong(this.state.vomStart)} - ${this.vomFmtLong(this.state.vomEnd)}`;
    }

    get vomPStartUS() { return this.vomFmtUS(this.state.vomPStart); }
    get vomPEndUS() { return this.vomFmtUS(this.state.vomPEnd); }

    // Two month grids (6 rows each) for the Custom Range calendar.
    get vomMonths() {
        const s = this.state;
        return [0, 1].map((k) => {
            const first = new Date(s.vomViewYear, s.vomViewMonth + k, 1);
            const start = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay());
            const days = [];
            for (let i = 0; i < 42; i++) {
                const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
                const iso = this.vomIso(d);
                let cls = d.getMonth() !== first.getMonth() ? ' tp_vom_out' : '';
                if (iso === s.vomPStart || iso === s.vomPEnd) cls += ' tp_vom_sel';
                else if (iso > s.vomPStart && iso < s.vomPEnd) cls += ' tp_vom_mid';
                days.push({ iso, day: d.getDate(), cls });
            }
            return {
                key: `m${k}`,
                title: first.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
                days, first: k === 0, last: k === 1,
            };
        });
    }

    toggleVomRange() {
        const s = this.state;
        s.vomOpen = !s.vomOpen;
        s.vomPending = s.vomPreset;
        s.vomPStart = s.vomStart;
        s.vomPEnd = s.vomEnd;
        s.vomAwaitEnd = false;
        const d = this.vomParse(s.vomStart);
        s.vomViewYear = d.getFullYear();
        s.vomViewMonth = d.getMonth();
    }

    setVomPending(key) {
        const s = this.state;
        s.vomPending = key;
        s.vomAwaitEnd = false;
        if (key !== 'custom') {
            const [a, b] = this.vomPresetRange(key);
            s.vomPStart = this.vomIso(a);
            s.vomPEnd = this.vomIso(b);
            s.vomViewYear = a.getFullYear();
            s.vomViewMonth = a.getMonth();
        }
    }

    // First click picks the start day, second click the end day (swapped if earlier).
    pickVomDay(iso) {
        const s = this.state;
        s.vomPending = 'custom';
        if (!s.vomAwaitEnd) {
            s.vomPStart = iso;
            s.vomPEnd = iso;
            s.vomAwaitEnd = true;
        } else {
            if (iso < s.vomPStart) {
                s.vomPEnd = s.vomPStart;
                s.vomPStart = iso;
            } else {
                s.vomPEnd = iso;
            }
            s.vomAwaitEnd = false;
        }
    }

    shiftVomMonth(delta) {
        const s = this.state;
        const d = new Date(s.vomViewYear, s.vomViewMonth + delta, 1);
        s.vomViewYear = d.getFullYear();
        s.vomViewMonth = d.getMonth();
    }

    applyVomRange() {
        const s = this.state;
        s.vomStart = s.vomPStart;
        s.vomEnd = s.vomPEnd;
        s.vomPreset = s.vomPending;
        s.vomOpen = false;
        s.vomAwaitEnd = false;
    }

    cancelVomRange() {
        this.state.vomOpen = false;
        this.state.vomAwaitEnd = false;
    }

    // ── Drivers Invoices (Finance > Drivers Invoices) ──
    // No supplier/driver invoice records exist in this module yet, so the list is always empty.
    async fetchDriverInvoices() {
        if (this.state.dviAdvOpen === undefined) {
            this.state.dviAdvOpen = false;
            this.state.dviQuick = 'all';
            this.state.dviStart = '';
            this.state.dviEnd = '';
            this.state.dviStatus = [];
            this.state.dviSalesperson = [];
            this.state.dviShow = '10';
            this.state.dviSearch = '';
        }
    }

    toggleDviAdv() {
        this.state.dviAdvOpen = !this.state.dviAdvOpen;
    }

    setDviMulti(key, ev) {
        this.state[key] = [...ev.target.selectedOptions].map((o) => o.value);
    }

    // Downloads the supplier invoice list as CSV, named like the reference (export-supplier-invoices-28-Nov-2026.csv).
    exportDriverInvoices() {
        const cols = ['ID', 'SUPPLIERS', 'REFERENCE', 'STATUS', 'DATE', 'DUE DATE', 'AMOUNT', 'VAT', 'BALANCE', 'STAFF'];
        const rows = []; // no supplier invoice records exist yet
        const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const csv = [cols, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
        const d = new Date();
        const dd = String(d.getDate()).padStart(2, '0');
        const mon = d.toLocaleString('en-US', { month: 'short' });
        const name = `export-supplier-invoices-${dd}-${mon}-${d.getFullYear()}.csv`;
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    setInvStatus(ev) {
        this.state.invStatus = [...ev.target.selectedOptions].map((o) => o.value);
    }

    setInvTagMode(mode) {
        this.state.invTagMode = mode;
    }

    get nvStatusFilter() {
        const s = this.state;
        const keep = [];
        if (s.nvReserved) keep.push('unconfirmed');
        if (s.nvConfirmed) keep.push('confirmed');
        if (s.nvCompleted) keep.push('completed');
        return keep;
    }

    get nvFiltered() {
        const kw = (this.state.nvSearch || '').toLowerCase().trim();
        const keep = this.nvStatusFilter;
        return (this.state.nvRows || []).filter((r) => {
            if (!keep.includes(r.state)) return false;
            if (kw && !`${r.name} ${r.customer_id ? r.customer_id[1] : ''}`.toLowerCase().includes(kw)) return false;
            return true;
        });
    }

    get nvShown() {
        return this.nvFiltered.slice(0, Number(this.state.nvShow) || 10);
    }

    nvStatusLabel(state) {
        return { unconfirmed: 'Reserved', confirmed: 'Confirmed', completed: 'Completed' }[state] || state;
    }

    setNvField(field, ev) {
        this.state[field] = ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value;
    }

    toggleNvRow(id, ev) {
        const set = new Set(this.state.nvSelected || []);
        if (ev.target.checked) set.add(id); else set.delete(id);
        this.state.nvSelected = [...set];
    }

    toggleNvAll() {
        const all = this.nvShown.map((r) => r.id);
        const sel = this.state.nvSelected || [];
        this.state.nvSelected = all.length && sel.length === all.length ? [] : all;
    }

    sendNvSelected() {
        this.state.customersFlash = 'Sending selected jobs is not set up yet';
    }

    openAgedFromPayments() { this.state.activePage = 'aged_debtors'; this.loadPage('aged_debtors'); }

    agedPageMove(delta) {
        const pages = Math.max(1, Math.ceil(this.agedFiltered.length / this.agedPageSize));
        const next = (this.state.agedPage || 0) + delta;
        this.state.agedPage = Math.min(Math.max(next, 0), pages - 1);
    }

    toggleAgedRow(id) { this.state.agedOpen = this.state.agedOpen === id ? null : id; }

    setAgedField(field, ev) {
        this.state[field] = ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value;
    }

    agedBarWidth(r, key) {
        const max = Math.max(1, ...this.agedTopRows.map((x) => x.total));
        return Math.round((r[key] / max) * 100);
    }

    agedShare(key) {
        const t = this.agedTotals.total || 0;
        return t ? Math.round((this.agedTotals[key] / t) * 100) : 0;
    }

    exportAgedCsv() {
        const head = ['Customer', 'Items', 'Oldest (days)', 'Not yet due', '0-30', '31-60', '61-90', '91-120', '120+', 'Total'];
        const rows = this.agedFiltered.map((r) => [r.name, r.items, r.oldest, r.notYetDue, r.b0_30, r.b31_60, r.b61_90, r.b91_120, r.b120, r.total]);
        const csv = [head, ...rows].map((line) => line.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = 'ar-aging.csv';
        a.click();
        URL.revokeObjectURL(url);
    }

    notAgedYet(what) { this.state.customersFlash = `${what} is not set up yet`; }

    async fetchFinance() {
        const domain = [['payment_state', '=', this.state.financeTab], ['state', 'in', ['confirmed', 'unconfirmed', 'completed']]];
        this.state.financeRows = await this.orm.searchRead(
            'transporters.order', domain,
            ['name', 'customer_id', 'amount_total', 'amount_paid', 'amount_due', 'payment_state'],
            { order: 'id desc', limit: 200 }
        );
    }

    async setFinanceTab(key) {
        this.state.financeTab = key;
        await this.fetchFinance();
    }

    // ── Shared helpers ───────────────────────────────────────────
    m2oName(value) { return Array.isArray(value) ? value[1] : ''; }
    m2oId(value) { return Array.isArray(value) ? value[0] : false; }

    formatAmount(value) {
        const num = Number(value) || 0;
        return num.toLocaleString('en-IN', { maximumFractionDigits: 0 });
    }

    paymentLabel(state) {
        return { not_paid: 'Unpaid', partial: 'Part Paid', paid: 'Paid' }[state] || '';
    }

    stateLabel(state) {
        return { quote: 'Quote', unconfirmed: 'Unconfirmed', confirmed: 'Confirmed', completed: 'Completed', cancelled: 'Cancelled' }[state] || state;
    }

    openSettings() {
        this.action.doAction("base_setup.action_general_configuration");
    }
}

TransportersShell.template = "transporters.ShellTemplate";
registry.category("actions").add("transporters_shell", TransportersShell);
