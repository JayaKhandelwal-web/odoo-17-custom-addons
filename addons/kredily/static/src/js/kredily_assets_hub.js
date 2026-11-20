/** @odoo-module **/
import { Component, useState, onWillStart } from "@odoo/owl";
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
        this.rpc = useService("rpc");
        this.notification = useService("notification");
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
            reqRows: [], reqState: "pending",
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

    get railItems() {
        // Same 25 sections as the hosted Kredily sidebar, in the same order.
        // Only Assets is live here; the others are shown for layout parity.
        const items = [
            ["Dashboard", "🏠"], ["Onboarding", "✅"], ["People · Directory", "👥"],
            ["Company Profile", "🏢"], ["My Profile", "👤"], ["Letters", "✉️"],
            ["Insurance", "🛡️"], ["Attendance", "🕒"], ["Leave", "🌴"],
            ["Holiday Calendar", "📅"], ["Timesheet", "⏱️"], ["Payroll", "💰"],
            ["Expense", "🧾"], ["Loans & Advances", "🏦"], ["Assets", "📦"],
            ["PeopleXP", "✨"], ["Performance", "🎯"], ["Learn", "🎓"],
            ["Hiring OS", "🧑‍💼"], ["Reports", "📊"], ["Compliance", "⚖️"],
            ["Referrals", "🎁"], ["Subscription", "💳"], ["Settings", "⚙️"],
            ["ID Studio", "🪪"],
        ];
        return items.map(([label, icon]) => ({ label, icon, active: label === "Assets" }));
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
