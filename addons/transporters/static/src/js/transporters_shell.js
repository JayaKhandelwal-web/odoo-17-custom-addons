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
            { label: 'Repeats' },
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

            // customers
            customersRows: [],
            customersSearch: '',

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
            dashboard: 'Dashboard', orders: 'Orders', customers: 'Customers',
            drivers: 'Drivers', transport: 'Transport', finance: 'Finance', settings: 'Settings',
        };
        return labels[this.state.activePage] || 'Dashboard';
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
            this.openRecordDialog('transporters.order', false);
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
            customers: 'res.partner',
            drivers: 'transporters.driver',
            transport: 'transporters.vehicle',
        };
        const model = map[this.state.activePage] || 'transporters.order';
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

    async fetchOrders() {
        const domain = this.state.ordersStatus === 'all' ? [] : [['state', '=', this.state.ordersStatus]];
        const rows = await this.orm.searchRead(
            'transporters.order', domain,
            ['name', 'customer_id', 'travel_date', 'vehicle_id', 'driver_id', 'amount_total', 'state', 'payment_state'],
            { order: 'id desc', limit: 200 }
        );
        this.state.ordersRows = rows;
    }

    async setOrdersStatus(key) {
        this.state.ordersStatus = key;
        await this.fetchOrders();
    }

    onOrdersSearchInput(ev) { this.state.ordersSearch = ev.target.value; }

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

    // ── Customers page ───────────────────────────────────────────
    async fetchCustomers() {
        this.state.customersRows = await this.orm.searchRead(
            'res.partner', [['customer_rank', '>', 0]],
            ['name', 'email', 'phone', 'city'],
            { order: 'id desc', limit: 200 }
        );
    }

    onCustomersSearchInput(ev) { this.state.customersSearch = ev.target.value; }

    get filteredCustomersRows() {
        const kw = (this.state.customersSearch || '').toLowerCase().trim();
        let rows = this.state.customersRows;
        if (kw) rows = rows.filter((r) => (r.name || '').toLowerCase().includes(kw));
        return rows;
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
