/** @odoo-module **/
import { Component, useState, onWillStart, onWillUpdateProps } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";

// Timesheet MVP, shown inside the Kredily dashboard shell.
// Employee: Time Tracker + Approvals. Manager: Dashboard + Time Tracker + Team Approvals.

function isoDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

function addDays(iso, n) {
    const d = new Date(iso + "T00:00:00");
    d.setDate(d.getDate() + n);
    return isoDate(d);
}

function fmtHM(hours) {
    const total = Math.round((hours || 0) * 60);
    return `${Math.floor(total / 60)}h ${total % 60}m`;
}

function timeToHours(hm) {
    const [h, m] = (hm || "").split(":").map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h + m / 60;
}

export class KredilyTimesheet extends Component {
    static template = "kredily.Timesheet";
    static props = { "*": true };

    setup() {
        this.rpc = useService("rpc");
        this.notification = useService("notification");
        onWillUpdateProps((next) => {
            const r = next.role === "manager" ? "manager" : "employee";
            if (r !== this.state.role) this.setRole(r);
        });
        // Role follows the header Manager/Employee switch passed in by the dashboard shell.
        const startRole = this.props.role === "manager" ? "manager" : "employee";
        this.state = useState({
            role: startRole,           // 'employee' | 'manager'
            logSort: { key: "", dir: 1 },
            weekSort: { key: "", dir: 1 },
            tab: startRole === "manager" ? "hub" : "tracker",  // 'hub' | 'tracker' | 'approvals'
            anchor: isoDate(new Date()),
            loading: true,
            me: { name: "", is_member: true },
            dayEntries: [],
            weekEntries: [],
            weekDays: [],
            weekTotal: 0,
            weekStatus: "draft",
            manager: null,
            form: { description: "", project: "", task: "", tags: "", start: (() => { const n = new Date(); return `${String(n.getHours()).padStart(2, "0")}:${String(n.getMinutes()).padStart(2, "0")}`; })(), end: "" },
            selected: {},
            teamSelected: {},
            teamSearch: "",
            timerStart: null,          // hours (float) when the ▶ timer started
            directory: [],
            dirTerm: "",
            showDirectory: false,
            search: "",
            wsTab: "members",          // Workspace sub-tab: 'members' | 'clients' | 'projects' | 'tasks'
            wsSearch: "",
        });
        onWillStart(async () => {
            await this.loadData();
            await this.loadManager();
        });
    }

    get isManager() {
        return this.state.role === "manager";
    }

    get weekLabel() {
        const d0 = this.state.weekDays[0];
        const d6 = this.state.weekDays[6];
        if (!d0 || !d6) return "";
        const parts = (iso) => {
            const d = new Date(`${iso}T00:00:00`);
            return { day: d.getDate(), mon: d.toLocaleString("en-GB", { month: "short" }), year: d.getFullYear() };
        };
        const a = parts(d0.date);
        const b = parts(d6.date);
        // Matches Kredily: "23–29 Nov 2026" (same month) or "28 Nov – 4 Dec 2026".
        if (a.mon === b.mon) return `${a.day}–${b.day} ${b.mon} ${b.year}`;
        return `${a.day} ${a.mon} – ${b.day} ${b.mon} ${b.year}`;
    }

    get dayTitle() {
        const d = new Date(this.state.anchor + "T00:00:00");
        return d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
    }

    get filteredWeekEntries() {
        const q = (this.state.search || "").toLowerCase();
        if (!q) return this.state.weekEntries;
        return this.state.weekEntries.filter((r) =>
            `${r.project} ${r.task} ${r.description}`.toLowerCase().includes(q));
    }

    // Column sorting for the employee Approvals "My logs" table.
    sortWeek(key) {
        const s = this.state.weekSort;
        if (s.key === key) s.dir = -s.dir;
        else { s.key = key; s.dir = 1; }
    }

    get sortedWeekEntries() {
        const { key, dir } = this.state.weekSort;
        const rows = [...this.filteredWeekEntries];
        if (!key) return rows;
        const val = (r) => {
            if (key === "project") return `${r.project || ""} ${r.task || ""}`.toLowerCase();
            if (key === "description") return (r.description || "").toLowerCase();
            if (key === "date") return r.date || "";
            if (key === "time") {
                const m = /(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(r.time || "");
                if (!m) return 0;
                let h = Number(m[1]) % 12;
                if (m[3].toUpperCase() === "PM") h += 12;
                return h * 60 + Number(m[2]);
            }
            if (key === "total") return Number(r.hours) || 0;
            if (key === "status") return (r.status_label || "").toLowerCase();
            return "";
        };
        return rows.sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * dir);
    }

    get selectedIds() {
        return Object.keys(this.state.selected).filter((k) => this.state.selected[k]).map(Number);
    }

    fmtHM(h) {
        return fmtHM(h);
    }

    // Total of the selected day, shown in the red pill next to the entry fields.
    get dayTotal() {
        return (this.state.dayEntries || []).reduce((s, r) => s + (Number(r.hours) || 0), 0);
    }

    async loadData() {
        this.state.loading = true;
        try {
            const res = await this.rpc("/kredily/timesheet/data", { anchor: this.state.anchor });
            this.state.me = res.me;
            this.state.dayEntries = res.day_entries;
            this.state.weekEntries = res.week_entries;
            this.state.weekDays = res.week_days;
            this.state.weekTotal = res.week_total;
            this.state.weekStatus = res.week_status;
        } finally {
            this.state.loading = false;
        }
    }

    async loadManager() {
        this.state.manager = await this.rpc("/kredily/timesheet/manager", { anchor: this.state.anchor });
    }

    async refresh() {
        await this.loadData();
        await this.loadManager();
    }

    setRole(role) {
        this.state.role = role;
        this.state.tab = role === "manager" ? "hub" : "tracker";
    }

    setTab(tab) {
        this.state.tab = tab;
    }

    // Column sorting for "Today's logs" (click a header to sort, click again to reverse).
    sortLogs(key) {
        const s = this.state.logSort;
        if (s.key === key) s.dir = -s.dir;
        else { s.key = key; s.dir = 1; }
    }

    get sortedDayEntries() {
        const { key, dir } = this.state.logSort;
        const rows = [...this.state.dayEntries];
        if (!key) return rows;
        const val = (r) => {
            if (key === "project") return `${r.project || ""} ${r.task || ""}`.toLowerCase();
            if (key === "description") return (r.description || "").toLowerCase();
            if (key === "time") {
                // Sort by start clock time in minutes, not by the text (so 9:00 AM comes before 11:00 AM).
                const m = /(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(r.time || "");
                if (!m) return 0;
                let h = Number(m[1]) % 12;
                if (m[3].toUpperCase() === "PM") h += 12;
                return h * 60 + Number(m[2]);
            }
            if (key === "hours") return Number(r.hours) || 0;
            if (key === "billable") return r.billable ? 1 : 0;
            if (key === "status") return (r.status_label || "").toLowerCase();
            return "";
        };
        return rows.sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * dir);
    }

    async shiftDay(n) {
        this.state.anchor = addDays(this.state.anchor, n);
        await this.loadData();
    }

    async pickDay(iso) {
        this.state.anchor = iso;
        await this.loadData();
    }

    onFormInput(field, ev) {
        this.state.form[field] = ev.target.value;
    }

    async addEntry() {
        const f = this.state.form;
        const start = timeToHours(f.start);
        const end = timeToHours(f.end);
        if (start === null || end === null) {
            this.notification.add("Enter start and end time (HH:MM).", { type: "warning" });
            return;
        }
        const res = await this.rpc("/kredily/timesheet/add", {
            vals: { work_date: this.state.anchor, project: f.project || "Acme", task: f.task || "Development",
                    description: f.description, tags: f.tags, billable: f.billable !== false,
                    start_time: start, end_time: end },
        });
        if (res.error) {
            this.notification.add(res.error, { type: "danger" });
            return;
        }
        this.state.form = { ...this.state.form, description: "", tags: "", start: "", end: "" };
        if (res.warning) {
            this.notification.add(res.warning, { type: "warning" });
        }
        this.notification.add("Entry added.", { type: "success" });
        await this.refresh();
    }

    async deleteEntry(row) {
        const res = await this.rpc("/kredily/timesheet/delete", { entry_id: row.id });
        if (res.error) {
            this.notification.add(res.error, { type: "danger" });
            return;
        }
        await this.refresh();
    }

    toggleSelect(row, ev) {
        this.state.selected = { ...this.state.selected, [row.id]: ev.target.checked };
    }

    async submitWeek() {
        const res = await this.rpc("/kredily/timesheet/submit", { anchor: this.state.anchor });
        this.notification.add(res.error || `Submitted ${res.count} entr${res.count === 1 ? "y" : "ies"}.`,
            { type: res.error ? "danger" : "success" });
        await this.refresh();
    }

    async submitSelected() {
        const ids = this.selectedIds;
        if (!ids.length) {
            this.notification.add("Select at least one log.", { type: "warning" });
            return;
        }
        const res = await this.rpc("/kredily/timesheet/submit", { ids });
        this.state.selected = {};
        this.notification.add(res.error || `Submitted ${res.count} log(s).`,
            { type: res.error ? "danger" : "success" });
        await this.refresh();
    }

    async decide(row, decision) {
        await this.rpc("/kredily/timesheet/approve", { ids: [row.id], decision });
        this.notification.add(decision === "approve" ? "Approved." : "Rejected.", { type: "success" });
        await this.refresh();
    }

    async decideAll(decision) {
        const ids = (this.state.manager && this.state.manager.pending || []).map((r) => r.id);
        if (!ids.length) return;
        await this.rpc("/kredily/timesheet/approve", { ids, decision });
        this.state.teamSelected = {};
        await this.refresh();
    }

    get teamSelectedIds() {
        return Object.keys(this.state.teamSelected).filter((k) => this.state.teamSelected[k]).map(Number);
    }

    toggleTeamSelect(row, ev) {
        this.state.teamSelected = { ...this.state.teamSelected, [row.id]: ev.target.checked };
    }

    toggleSelectAll(ev) {
        const sel = {};
        for (const r of (this.state.manager ? this.state.manager.pending : [])) sel[r.id] = ev.target.checked;
        this.state.teamSelected = sel;
    }

    async bulkDecide(decision) {
        const ids = this.teamSelectedIds;
        if (!ids.length) {
            this.notification.add("Select at least one log.", { type: "warning" });
            return;
        }
        await this.rpc("/kredily/timesheet/approve", { ids, decision });
        this.state.teamSelected = {};
        this.notification.add(decision === "approve" ? "Approved." : "Rejected.", { type: "success" });
        await this.refresh();
    }

    async copyLastWeek() {
        const res = await this.rpc("/kredily/timesheet/copy_last_week", { anchor: this.state.anchor });
        if (res.error) {
            this.notification.add(res.error, { type: "danger" });
            return;
        }
        this.notification.add(res.count ? `Copied ${res.count} entr${res.count === 1 ? "y" : "ies"} from last week.`
            : "Nothing to copy from last week.", { type: "success" });
        await this.refresh();
    }

    onTeamSearch(ev) {
        this.state.teamSearch = ev.target.value;
    }

    onDirTerm(ev) {
        this.state.dirTerm = ev.target.value;
        this.loadDirectory();
    }

    get teamVisible() {
        const q = (this.state.teamSearch || "").toLowerCase();
        const rows = this.state.manager ? this.state.manager.pending : [];
        if (!q) return rows;
        return rows.filter((r) => `${r.employee} ${r.project} ${r.task}`.toLowerCase().includes(q));
    }

    togglePlay() {
        const now = new Date();
        if (this.state.timerStart === null) {
            this.state.timerStart = now.getHours() + now.getMinutes() / 60;
            this.state.form = { ...this.state.form, start: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}` };
            return;
        }
        const endStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
        this.state.form = { ...this.state.form, end: endStr };
        this.state.timerStart = null;
        this.addEntry();
    }

    get timerLabel() {
        if (this.state.timerStart === null) return "";
        const h = Math.floor(this.state.timerStart);
        const m = Math.round((this.state.timerStart - h) * 60);
        return `Running since ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    }

    toggleBillable(ev) {
        this.state.form = { ...this.state.form, billable: ev.target.checked };
    }

    async openDirectory() {
        this.state.showDirectory = true;
        await this.loadDirectory();
    }

    async loadDirectory() {
        const res = await this.rpc("/kredily/timesheet/directory", { term: this.state.dirTerm || false });
        this.state.directory = res.rows;
    }

    async addMember(emp) {
        const res = await this.rpc("/kredily/timesheet/member/add", { employee_id: emp.id });
        if (res.error) {
            this.notification.add(res.error, { type: "danger" });
            return;
        }
        this.notification.add(`${emp.name} added to the workspace.`, { type: "success" });
        await this.loadDirectory();
        await this.refresh();
    }

    applyFavourite() {
        this.state.form = { ...this.state.form, project: "Acme", task: "Development" };
    }

    setWsTab(tab) {
        this.state.wsTab = tab;
        this.state.wsSearch = "";
    }

    onWsSearch(ev) {
        this.state.wsSearch = ev.target.value;
    }

    get memberCount() {
        return this.state.manager ? this.state.manager.members.length : 0;
    }

    get memberRows() {
        const members = this.state.manager ? this.state.manager.members : [];
        const q = (this.state.wsSearch || "").toLowerCase();
        if (!q) return members;
        return members.filter((m) =>
            `${m.name} ${m.email} ${m.department} ${m.role}`.toLowerCase().includes(q));
    }

    notYet(label) {
        this.notification.add(`${label} can't be added in this workspace yet.`, { type: "info" });
    }
}
