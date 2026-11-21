/** @odoo-module */

/* Persistent custom app shell for Transporters — sidebar + topbar replace
   Odoo's native navbar entirely (hidden via body class, see
   transporters_shell.css) and every page (Dashboard/Orders/Customers/
   Drivers/Finance/Transport/Reports/Settings) renders inside this one
   component as internal state, SPA-style, matching the reference
   transporters.io app shell. Create/Edit still reuse Odoo's native form
   views, opened as dialogs on top of the shell, to avoid rebuilding full
   CRUD forms for every model. */

import { Component, onWillStart, onMounted, onWillUnmount, useState, useExternalListener } from "@odoo/owl";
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
            { label: 'Followups' },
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
            { label: 'Daily Job Sheet' },
            { label: 'Vehicle Check Forms' },
        ],
    },
    {
        key: 'finance', label: 'Finance', icon: 'doc', children: [
            { label: 'Aged Debtors' },
            { label: 'Outstanding Payments', target: 'finance' },
            { label: 'Non-Invoiced' },
            { label: 'Invoices' },
            { label: 'Payments' },
            { label: 'Drivers Invoices' },
            { label: 'Affiliate Referrals' },
            { label: 'Accounting Exports' },
        ],
    },
    {
        key: 'transport', label: 'Transport', icon: 'truck', children: [
            { label: 'View On Map' },
            { label: 'View List', target: 'transport' },
            { label: 'Job Calendar View' },
            { label: 'Scheduler' },
            { label: 'Ops Dashboard' },
        ],
    },
    {
        key: 'reports', label: 'Reports', icon: 'chart', children: [
            { heading: 'Performance & Sales' },
            { label: 'Summary' }, { label: 'Margin & Profitability' }, { label: 'Customer Performance' },
            { label: 'Conversion Rates' }, { label: 'Volume & Passengers' }, { label: 'Sales Pipeline' },
            { label: 'Order Graphs' }, { label: 'Regional' }, { label: 'Traffic Source' },
            { heading: 'Operations' },
            { label: 'Driver Scorecard' }, { label: 'Driver Coverage' }, { label: 'Driver Allocation' },
            { label: 'Change Requests' }, { label: 'Audit Log' }, { label: 'Feedback' }, { label: 'Emails' },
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
            orderNewLineFormOpen: false,
            orderNewLineDraft: { name: '', quantity: 1, price_unit: 0 },
            orderNewSaving: false,

            // customers
            customersRows: [],
            customersSearch: '',
            customersPage: 1,
            customersPageSize: 10,
            customersSortField: 'id',
            customersSortDir: 'desc',
            customersAdvancedSearchOpen: false,
            customersCategoryFilter: [],
            customersStaffFilter: [],
            customersOrdersBound: 'min',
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
            vehiclesSearch: '',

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
        const labels = {
            dashboard: 'Dashboard', orders: 'Orders', order_new: 'New Order', repeats: 'Repeats',
            customers: 'Customers', drivers: 'Drivers', transport: 'Transport', finance: 'Finance',
            settings: 'Settings',
        };
        return labels[this.state.activePage] || 'Dashboard';
    }

    get pageParentLabel() {
        const parents = { repeats: 'Orders' };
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
            this.openRecordDialog('res.partner', false);
        } else if (leaf.action === 'new_driver') {
            this.openRecordDialog('transporters.driver', false);
        } else {
            this.state.placeholderLabel = leaf.label;
            this.state.activePage = 'placeholder';
        }
    }

    async loadPage(key) {
        if (key === 'orders') return this.fetchOrders();
        if (key === 'repeats') return;
        if (key === 'order_new') {
            if (!this.state.vehiclesRows.length) await this.fetchVehicles();
            if (!this.state.driversRows.length) await this.fetchDrivers();
            return;
        }
        if (key === 'customers') return this.fetchCustomers();
        if (key === 'drivers') return this.fetchDrivers();
        if (key === 'transport') return this.fetchVehicles();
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
        if (this.state.ordersBulkAction === 'delete') {
            if (!window.confirm(`Delete ${ids.length} selected order(s)?`)) return;
            await this.orm.unlink('transporters.order', ids);
            this.state.ordersSelected = {};
            await this.fetchOrders();
        }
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
        let rows = this.state.ordersRows;
        if (kw) {
            rows = rows.filter((r) =>
                (r.name || '').toLowerCase().includes(kw) ||
                (this.m2oName(r.customer_id) || '').toLowerCase().includes(kw) ||
                (this.m2oName(r.vehicle_id) || '').toLowerCase().includes(kw) ||
                (this.m2oName(r.driver_id) || '').toLowerCase().includes(kw)
            );
        }
        return rows;
    }

    // ── New order (full-page create flow) ─────────────────────────
    async goToNewOrder() {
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
        this.state.orderNewLegDraft = { pickup_location: '', drop_location: '', travel_date: '', travel_time: '', vehicle_id: '', driver_id: '' };
        this.state.orderNewLegFormOpen = true;
    }

    cancelLegForm() { this.state.orderNewLegFormOpen = false; }

    onLegDraftFieldInput(field, ev) {
        this.state.orderNewLegDraft[field] = ev.target.value;
    }

    saveLegForm() {
        const draft = this.state.orderNewLegDraft;
        if (!draft.pickup_location && !draft.drop_location) return;
        this.state.orderNewDraft.legs = [...this.state.orderNewDraft.legs, { ...draft }];
        this.state.orderNewLegFormOpen = false;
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
        this.state.orderNewLineDraft = { name: '', quantity: 1, price_unit: 0 };
        this.state.orderNewLineFormOpen = true;
    }

    cancelLineForm() { this.state.orderNewLineFormOpen = false; }

    onLineDraftFieldInput(field, ev) {
        this.state.orderNewLineDraft[field] = ev.target.value;
    }

    saveLineForm() {
        const draft = this.state.orderNewLineDraft;
        if (!draft.name) return;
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

    async onCreateOrder() {
        const draft = this.state.orderNewDraft;
        if (!draft.customer_name && !draft.customer_email) {
            window.alert('Please enter a customer name or email.');
            return;
        }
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
                    travel_date: leg.travel_date || false,
                    travel_time: leg.travel_time || '',
                    vehicle_id: leg.vehicle_id ? parseInt(leg.vehicle_id, 10) : false,
                    driver_id: leg.driver_id ? parseInt(leg.driver_id, 10) : false,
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
                    'transporters_orders_count', 'transporters_confirmed_orders_count'],
                { order: 'id desc', limit: 200 }
            ),
            this.orm.searchRead('res.partner.category', [], ['name']),
            this.orm.searchRead('res.users', [], ['name']),
        ]);
        this.state.customersRows = rows;
        this.state.categoryMap = Object.fromEntries(categories.map((c) => [c.id, c.name]));
        this.state.staffOptionsRows = staff;
    }

    onCustomersSearchInput(ev) { this.state.customersSearch = ev.target.value; this.state.customersPage = 1; }
    toggleCustomersAdvancedSearch() { this.state.customersAdvancedSearchOpen = !this.state.customersAdvancedSearchOpen; }
    onCustomersCategoryFilter(ev) { this.state.customersCategoryFilter = [...ev.target.selectedOptions].map((o) => o.value).filter(Boolean); this.state.customersPage = 1; }
    onCustomersStaffFilter(ev) { this.state.customersStaffFilter = [...ev.target.selectedOptions].map((o) => o.value).filter(Boolean); this.state.customersPage = 1; }
    onCustomersOrdersBound(ev) { this.state.customersOrdersBound = ev.target.value; this.state.customersPage = 1; }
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
            this.state.customersDateStart = fmt(range[0]);
            this.state.customersDateEnd = fmt(range[1]);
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
            customersCategoryFilter: [], customersStaffFilter: [], customersOrdersBound: 'min', customersPage: 1,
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
        const nameEmail = (s.customersNameEmail || '').toLowerCase().trim();
        if (nameEmail) {
            rows = rows.filter((r) => (r.name || '').toLowerCase().includes(nameEmail) || (r.email || '').toLowerCase().includes(nameEmail));
        }
        if (s.customersDateStart || s.customersDateEnd) {
            const field = s.customersDateType === 'last_order' ? 'transporters_last_order_date' : 'create_date';
            rows = rows.filter((r) => {
                const day = (r[field] || '').split(' ')[0];
                if (!day) return false;
                if (s.customersDateStart && day < s.customersDateStart) return false;
                if (s.customersDateEnd && day > s.customersDateEnd) return false;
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
        this.openRecordDialog('res.partner', id);
    }

    async onDeleteCustomerRow(id, ev) {
        ev.stopPropagation();
        if (!window.confirm('Delete this customer?')) return;
        await this.orm.unlink('res.partner', [id]);
        await this.fetchCustomers();
    }

    // ── Drivers page ─────────────────────────────────────────────
    async fetchDrivers() {
        this.state.driversRows = await this.orm.searchRead(
            'transporters.driver', [], ['name', 'phone', 'license_number'],
            { order: 'id desc', limit: 200 }
        );
    }

    onDriversSearchInput(ev) { this.state.driversSearch = ev.target.value; }

    get filteredDriversRows() {
        const kw = (this.state.driversSearch || '').toLowerCase().trim();
        let rows = this.state.driversRows;
        if (kw) rows = rows.filter((r) => (r.name || '').toLowerCase().includes(kw));
        return rows;
    }

    // ── Transport (vehicles) page ────────────────────────────────
    async fetchVehicles() {
        this.state.vehiclesRows = await this.orm.searchRead(
            'transporters.vehicle', [], ['name', 'vehicle_type', 'capacity'],
            { order: 'id desc', limit: 200 }
        );
    }

    onVehiclesSearchInput(ev) { this.state.vehiclesSearch = ev.target.value; }

    get filteredVehiclesRows() {
        const kw = (this.state.vehiclesSearch || '').toLowerCase().trim();
        let rows = this.state.vehiclesRows;
        if (kw) rows = rows.filter((r) => (r.name || '').toLowerCase().includes(kw));
        return rows;
    }

    // ── Finance page ─────────────────────────────────────────────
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
