/** @odoo-module **/
import { Component, useState, onWillStart, onWillUnmount, markup } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

// Kredily-style Asset Management screen (Asset 2.0): header actions, four tabs
// (Hub, Asset Register, Requests, Categories), KPI cards, quick actions, KAI line,
// fleet by category, recent activity, Add Asset / Assign / Import / Export.
// All business rules live in the kredily.asset model; this file only drives the UI.
const EMPTY_FORM = { name: "", category_id: "", serial_number: "", purchase_cost: "",
    purchase_date: "", warranty_until: "", condition: "good", location: "" };

export class KredilyAssetsHub extends Component {
    static template = "kredily.AssetsHub";
    static props = { "*": true };

    setup() {
        // Hide the Odoo navbar/app sidebar from the very first render, so the Assets
        // screen never flashes Odoo chrome while data loads.
        // Standalone only: when embedded in the Kredily dashboard, the dashboard shell stays as it is.
        if (!this.props.embedded) {
            document.body.classList.add("kda-assets-active");
            onWillUnmount(() => document.body.classList.remove("kda-assets-active"));
        }
        this.rpc = useService("rpc");
        this.notification = useService("notification");
        this.menu = useService("menu");
        this.state = useState({
            tab: "hub",
            loading: true,
            error: "",
            data: null,
            // team assets (currently assigned, used by Hub)
            teamRows: [],
            // register (Team Assets tab)
            regRows: [], regTotal: 0, regStatus: "all", regSearch: "", regCategory: "",
            // requests
            reqRows: [], reqState: "all",
            statusOpen: false, statusChecked: {},
            // categories
            catRows: [], newCategory: "",
            // categories available for dropdowns
            categoryOptions: [],
            // modals
            modal: null,               // 'add' | 'assign' | 'import'
            form: { ...EMPTY_FORM },
            formError: "",
            assignAsset: null,
            assignTerm: "", assignEmployees: [], assignEmployeeId: "",
            importRows: [], importMsg: "",
        });
        onWillStart(async () => {
            await Promise.all([this.loadSummary(), this.loadCategoryOptions(), this.loadTeam()]);
        });
    }

    get statusOptions() {
        // Distinct statuses present in the loaded requests (like the live column filter).
        const seen = new Map();
        for (const r of this.state.reqRows) {
            if (!seen.has(r.state)) seen.set(r.state, { value: r.state, label: r.state_label });
        }
        return [...seen.values()];
    }

    get visibleRequests() {
        const picked = Object.keys(this.state.statusChecked).filter((k) => this.state.statusChecked[k]);
        if (!picked.length) return this.state.reqRows;
        return this.state.reqRows.filter((r) => picked.includes(r.state));
    }

    toggleStatusFilter() {
        this.state.statusOpen = !this.state.statusOpen;
    }

    toggleStatusValue(value, ev) {
        this.state.statusChecked = { ...this.state.statusChecked, [value]: ev.target.checked };
    }

    clearStatusFilter() {
        this.state.statusChecked = {};
        this.state.statusOpen = false;
    }

    applyStatusFilter() {
        this.state.statusOpen = false;
    }

    get me() {
        return (this.state.data && this.state.data.me) || { name: "", role: "" };
    }

    get initials() {
        const parts = this.me.name.trim().split(/\s+/).filter(Boolean);
        if (!parts.length) return "";
        return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
    }

    get teamMembers() {
        return new Set(this.state.teamRows.map((r) => r.employee).filter(Boolean)).size;
    }

    // ---------- loading ----------
    async loadSummary() {
        this.state.loading = true;
        try {
            this.state.data = await this.rpc("/kredily/assets/summary", {});
            this.state.error = "";
        } catch (e) {
            console.error("Assets summary error", e);
            this.state.error = "Could not load assets.";
        } finally {
            this.state.loading = false;
        }
    }

    async loadCategoryOptions() {
        const res = await this.rpc("/kredily/assets/categories", {});
        this.state.categoryOptions = res.rows;
    }

    async loadTeam() {
        const res = await this.rpc("/kredily/assets/list", { status: "assigned", limit: 200 });
        this.state.teamRows = res.rows;
    }

    async loadRegister() {
        const res = await this.rpc("/kredily/assets/list", {
            status: this.state.regStatus,
            search: this.state.regSearch || false,
            category_id: this.state.regCategory || false,
            limit: 200,
        });
        this.state.regRows = res.rows;
        this.state.regTotal = res.total;
    }

    async loadRequests() {
        const res = await this.rpc("/kredily/assets/requests", { state: this.state.reqState });
        this.state.reqRows = res.rows;
    }

    async loadCategories() {
        const res = await this.rpc("/kredily/assets/categories", {});
        this.state.catRows = res.rows;
        this.state.categoryOptions = res.rows;
    }

    async refreshAll() {
        await Promise.all([this.loadSummary(), this.loadCategoryOptions(), this.loadTeam()]);
        if (this.state.tab === "register") await this.loadRegister();
        if (this.state.tab === "requests") await this.loadRequests();
        if (this.state.tab === "categories") await this.loadCategories();
    }

    // ---------- tabs ----------
    async setTab(tab) {
        this.state.tab = tab;
        if (tab === "register") await this.loadRegister();
        if (tab === "requests") await this.loadRequests();
        if (tab === "categories") await this.loadCategories();
    }

    async onRegisterFilter() {
        await this.loadRegister();
    }

    async setRegStatus(status) {
        this.state.regStatus = status;
        await this.loadRegister();
    }

    async setReqState(s) {
        this.state.reqState = s;
        await this.loadRequests();
    }

    // ---------- sidebar navigation ----------
    openSidebarItem(item) {
        if (item.active) return;
        // Match the sidebar label to an existing Kredily menu ("Assets 2.0" -> "Assets", etc.).
        // The other Kredily modules live inside the Kredily dashboard (menu 585, action 825),
        // so route there through Odoo's own router.
        window.location.hash = "#menu_id=585&action=825";
    }

    // ---------- helpers ----------
    money(v) {
        return "₹" + Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });
    }

    notify(message, type = "success") {
        this.notification.add(message, { type });
    }

    // ---------- Add Asset ----------
    openAdd() {
        this.state.form = { ...EMPTY_FORM };
        this.state.formError = "";
        this.state.modal = "add";
    }

    async saveAsset() {
        this.state.formError = "";
        const f = this.state.form;
        const res = await this.rpc("/kredily/assets/create", { vals: { ...f } });
        if (res.error) {
            this.state.formError = res.error;
            return;
        }
        this.state.modal = null;
        this.notify("Asset registered.");
        await this.refreshAll();
    }

    // ---------- Assign ----------
    openAssign(row) {
        this.state.assignAsset = row;
        this.state.assignTerm = "";
        this.state.assignEmployeeId = "";
        this.state.formError = "";
        this.state.modal = "assign";
        this.searchEmployees();
    }

    async searchEmployees() {
        const res = await this.rpc("/kredily/assets/employees", { term: this.state.assignTerm || false });
        this.state.assignEmployees = res.rows;
    }

    async confirmAssign() {
        if (!this.state.assignEmployeeId) {
            this.state.formError = "Choose an employee.";
            return;
        }
        const res = await this.rpc("/kredily/assets/action", {
            asset_id: this.state.assignAsset.id, op: "assign",
            employee_id: this.state.assignEmployeeId,
        });
        if (res.error) {
            this.state.formError = res.error;
            return;
        }
        this.state.modal = null;
        this.notify("Asset assigned.");
        await this.refreshAll();
    }

    // ---------- row actions ----------
    async rowAction(row, op) {
        if (op === "assign") {
            this.openAssign(row);
            return;
        }
        const res = await this.rpc("/kredily/assets/action", { asset_id: row.id, op });
        if (res.error) {
            this.notify(res.error, "danger");
            return;
        }
        this.notify("Done.");
        await this.refreshAll();
    }

    // ---------- Categories ----------
    async addCategory() {
        const name = (this.state.newCategory || "").trim();
        if (!name) return;
        const res = await this.rpc("/kredily/assets/category/create", { name });
        if (res.error) {
            this.notify(res.error, "danger");
            return;
        }
        this.state.newCategory = "";
        this.notify("Category added.");
        await this.loadCategories();
        await this.loadCategoryOptions();
    }

    // ---------- Requests ----------
    async requestAction(row, op) {
        const res = await this.rpc("/kredily/assets/request/action", { request_id: row.id, op });
        if (res.error) {
            this.notify(res.error, "danger");
            return;
        }
        this.notify(op === "approve" ? "Request approved." : "Request rejected.");
        await this.refreshAll();
        await this.loadRequests();
    }

    // ---------- Export ----------
    async exportCsv() {
        const res = await this.rpc("/kredily/assets/list", { status: "all", limit: 100000 });
        const header = ["Name", "Category", "Serial Number", "Status", "Condition", "Location",
            "Purchase Cost", "Purchase Date", "Warranty Until", "Assigned To", "Assigned On"];
        const lines = [header.join(",")];
        for (const r of res.rows) {
            const cells = [r.name, r.category, r.serial_number, r.status_label, r.condition_label,
                r.location, r.purchase_cost, r.purchase_date, r.warranty_until, r.employee, r.assigned_date];
            lines.push(cells.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","));
        }
        const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "kredily_assets.csv";
        a.click();
        URL.revokeObjectURL(url);
    }

    // ---------- Import ----------
    openImport() {
        this.state.importRows = [];
        this.state.importMsg = "";
        this.state.formError = "";
        this.state.modal = "import";
    }

    async onImportFile(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const text = await file.text();
        const rows = parseCsv(text);
        if (rows.length < 2) {
            this.state.formError = "The file needs a header row and at least one asset row.";
            return;
        }
        const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
        this.state.importRows = rows.slice(1).filter((r) => r.some((c) => c.trim())).map((r) => {
            const obj = {};
            headers.forEach((h, i) => { obj[h] = (r[i] || "").trim(); });
            return obj;
        });
        this.state.formError = "";
        this.state.importMsg = `${this.state.importRows.length} row(s) ready to import.`;
    }

    async confirmImport() {
        if (!this.state.importRows.length) return;
        const res = await this.rpc("/kredily/assets/import", { rows: this.state.importRows });
        const errs = res.errors.length ? ` ${res.errors.length} row(s) failed: ` +
            res.errors.slice(0, 3).map((e) => `row ${e.row} (${e.error})`).join("; ") : "";
        this.state.modal = null;
        this.notify(`Imported ${res.created} asset(s).${errs}`, res.errors.length ? "warning" : "success");
        await this.refreshAll();
    }

    closeModal() {
        this.state.modal = null;
    }

    noop() {}

    get railSections() {
        // Same sections and order as the live Kredily sidebar; Assets is the active item.
        // Icons are simple line icons (stroke, currentColor) to match the live sidebar style.
        const svg = (inner) => markup(`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`);
        const I = {
            home: svg('<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'),
            users: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20c0-2.6-1.6-4.8-4-5.6"/>'),
            building: svg('<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/>'),
            user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/>'),
            mail: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>'),
            shield: svg('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>'),
            clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
            sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
            calendar: svg('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>'),
            timer: svg('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>'),
            wallet: svg('<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/>'),
            receipt: svg('<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6"/>'),
            bank: svg('<path d="M3 10l9-6 9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18"/>'),
            monitor: svg('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
            sparkles: svg('<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>'),
            target: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'),
            learn: svg('<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/>'),
            briefcase: svg('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2"/>'),
            gift: svg('<rect x="3" y="8" width="18" height="4"/><rect x="5" y="12" width="14" height="9"/><path d="M12 8v13"/>'),
            idcard: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M15 10h3M15 14h3"/>'),
        };
        const sections = [
            ["OVERVIEW", [["Dashboard", I.home]]],
            ["CORE HR", [["People", I.users], ["Company Profile", I.building], ["My Profile", I.user],
                         ["Letters", I.mail], ["Insurance", I.shield]]],
            ["TIME & ATTENDANCE", [["Attendance", I.clock], ["Leave", I.sun],
                                   ["Holiday Calendar", I.calendar], ["Timesheet", I.timer]]],
            ["PAYROLL & EXPENSES", [["Payroll", I.wallet], ["Expense", I.receipt], ["Loans", I.bank],
                                    ["Assets", I.monitor]]],
            ["TALENT", [["PeopleXP", I.sparkles], ["Performance", I.target],
                        ["Learn", I.learn, "New"], ["Hiring OS", I.briefcase]]],
            ["ADMINISTRATION", [["Referrals", I.gift]]],
            ["MORE", [["ID Studio", I.idcard]]],
        ];
        return sections.map(([title, items]) => ({
            title,
            items: items.map(([label, icon, badge]) => ({
                label, icon, badge: badge || "", active: label === "Assets",
            })),
        }));
    }
}

// Minimal CSV parser: handles quoted fields, escaped quotes and CRLF.
function parseCsv(text) {
    const rows = [];
    let row = [], field = "", inQuotes = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (inQuotes) {
            if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
            else if (c === '"') inQuotes = false;
            else field += c;
        } else if (c === '"') inQuotes = true;
        else if (c === ",") { row.push(field); field = ""; }
        else if (c === "\n" || c === "\r") {
            if (c === "\r" && text[i + 1] === "\n") i++;
            row.push(field); rows.push(row); row = []; field = "";
        } else field += c;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    return rows;
}

registry.category("actions").add("kredily_assets_hub", KredilyAssetsHub);
