/** @odoo-module **/
import { Component, useState, onWillStart, useRef } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";

// Kredily Group Health Insurance: policy details (3 steps), insurance management
// (endorsement, reconcile with insurer, all members) and a read-only employee view.
// All rules live in the kredily.insurance.policy / kredily.insurance.member models.
const MODEL = "kredily.insurance.policy";
const MEMBER_PAGE = 50;

function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(",")[1] || "");
        r.onerror = reject;
        r.readAsDataURL(file);
    });
}

export class KredilyInsurance extends Component {
    static template = "kredily.Insurance";
    static props = { "*": true };

    setup() {
        this.orm = useService("orm");
        this.notification = useService("notification");
        this.fileDoc = useRef("fileDoc");
        this.fileClaim = useRef("fileClaim");
        this.fileStatement = useRef("fileStatement");
        this.fileMembers = useRef("fileMembers");
        this.state = useState({
            loading: true, error: "", isManager: false, options: null,
            tab: "details", step: 1, preview: false, saving: false, dirty: false, busy: "",
            form: {}, show: {}, saved: null, savedShow: null, lastSynced: "",
            mgmt: null, sub: "endorsement", endo: null, addSel: {}, delSel: {},
            members: { rows: [], total: 0, covered: 0, types: [] },
            mSearch: "", mCoverage: "all", mType: "all", mGender: "all", mPage: 0,
            editMember: null, depForm: null, reconcile: {},
        });
        onWillStart(() => this.load());
    }

    async load() {
        try {
            const res = await this.orm.call(MODEL, "get_policy", []);
            this.state.isManager = res.is_manager;
            this.state.options = res.options;
            this.state.form = { ...res.policy };
            this.state.show = { ...res.show };
            this.state.saved = JSON.stringify(res.policy);
            this.state.savedShow = JSON.stringify(res.show);
            this.state.lastSynced = res.last_synced;
        } catch (e) {
            this.state.error = this._msg(e);
        }
        this.state.loading = false;
    }

    _msg(e) {
        return (e && e.data && e.data.message) || (e && e.message) || "Something went wrong.";
    }
    _toast(msg, type = "success") { this.notification.add(msg, { type }); }

    // ── Details ────────────────────────────────────────────
    get steps() {
        return [
            { n: 1, title: "Policy Details", sub: "Insurer, number, validity" },
            { n: 2, title: "Key Benefits", sub: "Cover, sum insured, room rent" },
            { n: 3, title: "Additional Benefits", sub: "Waivers, wellness, claim" },
        ];
    }
    setStep(n) { this.state.step = n; }
    setTab(t) {
        this.state.tab = t;
        if (t === "management" && !this.state.mgmt) this.loadManagement();
    }
    onField(name, ev) {
        const t = ev.target;
        this.state.form[name] = t.type === "number" ? t.value : t.value;
        this.state.dirty = true;
    }
    onSelectInt(name, ev) {
        this.state.form[name] = parseInt(ev.target.value || "0", 10) || 0;
        this.state.dirty = true;
    }
    onBool(name, ev) { this.state.form[name] = ev.target.checked; this.state.dirty = true; }
    onShow(name, ev) { this.state.show[name] = ev.target.checked; this.state.dirty = true; }
    onPreview(ev) { this.state.preview = ev.target.checked; }
    showField(name) {
        // In employee-preview mode only fields flagged "Show to Employee" appear.
        return !this.state.preview || !!this.state.show[name];
    }
    fmtMoney(n) { return "₹" + Number(n || 0).toLocaleString("en-IN"); }

    cancel() {
        this.state.form = JSON.parse(this.state.saved);
        this.state.show = JSON.parse(this.state.savedShow);
        this.state.dirty = false;
    }

    async save() {
        if (this.state.saving) return;
        const f = this.state.form;
        if (f.start_date && f.end_date && f.end_date < f.start_date) {
            this._toast("Policy end date cannot be before the start date.", "danger");
            return;
        }
        this.state.saving = true;
        try {
            const res = await this.orm.call(MODEL, "save_policy", [f, this.state.show]);
            this.state.form = { ...res.policy };
            this.state.show = { ...res.show };
            this.state.saved = JSON.stringify(res.policy);
            this.state.savedShow = JSON.stringify(res.show);
            this.state.dirty = false;
            this._toast("Insurance policy saved.");
        } catch (e) {
            this._toast(this._msg(e), "danger");
        }
        this.state.saving = false;
    }

    pickDoc() { this.fileDoc.el && this.fileDoc.el.click(); }
    async onDoc(ev) {
        const file = ev.target.files && ev.target.files[0];
        ev.target.value = "";
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) { this._toast("File is larger than 5 MB.", "danger"); return; }
        this.state.busy = "doc";
        try {
            const data = await fileToBase64(file);
            const found = await this.orm.call(MODEL, "import_from_document", [file.name, data]);
            const f = this.state.form;
            for (const [k, v] of Object.entries(found)) {
                if (k in f) f[k] = v;
            }
            this.state.dirty = true;
            this._toast("Details filled in from the document. Review them, then press Save policy.");
        } catch (e) {
            this._toast(this._msg(e), "danger");
        }
        this.state.busy = "";
    }

    pickClaim() { this.fileClaim.el && this.fileClaim.el.click(); }
    async onClaim(ev) {
        const file = ev.target.files && ev.target.files[0];
        ev.target.value = "";
        if (!file) return;
        try {
            const data = await fileToBase64(file);
            const res = await this.orm.call(MODEL, "upload_claim_guide", [file.name, data]);
            this.state.form.has_claim_file = true;
            this.state.form.claim_process_filename = res.filename;
            this._toast("Claim process guide uploaded.");
        } catch (e) {
            this._toast(this._msg(e), "danger");
        }
    }

    // ── Management ─────────────────────────────────────────
    async loadManagement() {
        try {
            this.state.mgmt = await this.orm.call(MODEL, "get_management", []);
            await this.loadEndorsement();
        } catch (e) {
            this._toast(this._msg(e), "danger");
        }
    }
    async setSub(s) {
        this.state.sub = s;
        if (s === "endorsement") await this.loadEndorsement();
        if (s === "members") await this.loadMembers();
        if (s === "reconcile") this.state.reconcile = await this.orm.call(MODEL, "get_reconcile", []);
    }
    manageMembers() { this.setTab("management"); this.setSub("members"); }

    async loadEndorsement() {
        const e = await this.orm.call(MODEL, "get_endorsement", []);
        this.state.endo = e;
        this.state.addSel = Object.fromEntries(e.additions.map((r) => [r.key, true]));
        this.state.delSel = Object.fromEntries(e.deletions.map((r) => [r.key, true]));
    }
    get addSelected() { return this.state.endo ? this.state.endo.additions.filter((r) => this.state.addSel[r.key]).length : 0; }
    get delSelected() { return this.state.endo ? this.state.endo.deletions.filter((r) => this.state.delSel[r.key]).length : 0; }
    toggleAdd(key) { this.state.addSel[key] = !this.state.addSel[key]; }
    toggleDel(key) { this.state.delSel[key] = !this.state.delSel[key]; }
    get allAddChecked() { return !!this.state.endo && this.state.endo.additions.length > 0 && this.addSelected === this.state.endo.additions.length; }
    toggleAllAdd() {
        const on = !this.allAddChecked;
        for (const r of this.state.endo.additions) this.state.addSel[r.key] = on;
    }
    selectAll() {
        for (const r of this.state.endo.additions) this.state.addSel[r.key] = true;
        for (const r of this.state.endo.deletions) this.state.delSel[r.key] = true;
    }
    clearSel() { this.state.addSel = {}; this.state.delSel = {}; }
    get selIds() {
        return [
            Object.keys(this.state.addSel).filter((k) => this.state.addSel[k]),
            Object.keys(this.state.delSel).filter((k) => this.state.delSel[k]),
        ];
    }
    onInsurerFormat(ev) { this.state.mgmt.insurer = ev.target.value; }

    _download(filename, content) {
        const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = filename;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    async exportEndorsement() {
        const [a, d] = this.selIds;
        if (!a.length && !d.length) { this._toast("Select at least one member.", "warning"); return; }
        try {
            const r = await this.orm.call(MODEL, "export_endorsement", [a, d]);
            this._download(r.filename, r.content);
        } catch (e) { this._toast(this._msg(e), "danger"); }
    }
    async lockSync() {
        const [a, d] = this.selIds;
        if (!a.length && !d.length) { this._toast("Select at least one member.", "warning"); return; }
        if (!window.confirm(`Lock this endorsement and mark ${a.length + d.length} change(s) as synced to the insurer?`)) return;
        try {
            this.state.mgmt = await this.orm.call(MODEL, "lock_and_sync", [a, d]);
            await this.loadEndorsement();
            this._toast("Endorsement locked and marked as synced.");
        } catch (e) { this._toast(this._msg(e), "danger"); }
    }

    // reconcile
    pickStatement() { this.fileStatement.el && this.fileStatement.el.click(); }
    async onStatement(ev) {
        const file = ev.target.files && ev.target.files[0];
        ev.target.value = "";
        if (!file) return;
        try {
            const data = await fileToBase64(file);
            this.state.reconcile = await this.orm.call(MODEL, "reconcile_statement", [file.name, data]);
            this._toast("Statement compared with your employees.");
        } catch (e) { this._toast(this._msg(e), "danger"); }
    }
    async buildFromGaps() {
        try {
            const r = await this.orm.call(MODEL, "build_endorsement_from_gaps", []);
            this._toast(`${r.moved} member(s) moved to the endorsement.`);
            this.state.mgmt = await this.orm.call(MODEL, "get_management", []);
            this.state.sub = "endorsement";
            await this.loadEndorsement();
        } catch (e) { this._toast(this._msg(e), "danger"); }
    }

    // members
    async loadMembers() {
        const s = this.state;
        try {
            s.members = await this.orm.call(MODEL, "get_members", [s.mSearch, s.mCoverage, s.mType, s.mGender]);
            s.mPage = 0;
        } catch (e) { this._toast(this._msg(e), "danger"); }
    }
    onMemberFilter(name, ev) { this.state[name] = ev.target.value; this.loadMembers(); }
    get memberPage() {
        const p = this.state.mPage;
        return this.state.members.rows.slice(p * MEMBER_PAGE, (p + 1) * MEMBER_PAGE);
    }
    get memberPages() { return Math.max(1, Math.ceil(this.state.members.rows.length / MEMBER_PAGE)); }
    prevPage() { if (this.state.mPage > 0) this.state.mPage--; }
    nextPage() { if (this.state.mPage < this.memberPages - 1) this.state.mPage++; }
    openMember(r) {
        this.state.editMember = { ...r, dependents: [...(r.dependents || [])] };
        this.state.depForm = null;
    }
    closeMember() { this.state.editMember = null; }
    async saveMember() {
        const m = this.state.editMember;
        try {
            await this.orm.call(MODEL, "update_member", [m.id, {
                covered: !!m.covered, sum_insured: m.sum_insured, policy_no: m.policy_no,
            }]);
            this.state.editMember = null;
            await this.loadMembers();
            this._toast("Member updated.");
        } catch (e) { this._toast(this._msg(e), "danger"); }
    }
    // dependents: family members are their own records, never employees
    newDependent() { this.state.depForm = { id: null, name: "", relationship: "spouse", dob: "", gender: "" }; }
    editDependent(d) { this.state.depForm = { id: d.id, name: d.name, relationship: d.rel_key, dob: d.dob, gender: (d.gender || "").toLowerCase() }; }
    cancelDependent() { this.state.depForm = null; }
    onDep(name, ev) { this.state.depForm[name] = ev.target.value; }
    async saveDependent() {
        const f = this.state.depForm;
        try {
            const row = await this.orm.call(MODEL, "save_dependent", [this.state.editMember.id, {
                name: f.name, relationship: f.relationship, dob: f.dob, gender: f.gender,
            }, f.id]);
            this.state.editMember.dependents = row.dependents;
            this.state.depForm = null;
            await this.refreshMembers();
        } catch (e) { this._toast(this._msg(e), "danger"); }
    }
    async removeDependent(d) {
        if (!window.confirm(`Remove ${d.name} from this employee's cover?`)) return;
        try {
            const row = await this.orm.call(MODEL, "remove_dependent", [d.id]);
            this.state.editMember.dependents = row.dependents;
            await this.refreshMembers();
        } catch (e) { this._toast(this._msg(e), "danger"); }
    }
    async refreshMembers() {
        const s = this.state;
        s.members = await this.orm.call(MODEL, "get_members", [s.mSearch, s.mCoverage, s.mType, s.mGender]);
        if (s.mgmt) s.mgmt = await this.orm.call(MODEL, "get_management", []);
    }

    async exportMembers() {
        try {
            const r = await this.orm.call(MODEL, "export_members", []);
            this._download(r.filename, r.content);
        } catch (e) { this._toast(this._msg(e), "danger"); }
    }
    pickMembers() { this.fileMembers.el && this.fileMembers.el.click(); }
    async onMembersFile(ev) {
        const file = ev.target.files && ev.target.files[0];
        ev.target.value = "";
        if (!file) return;
        try {
            const data = await fileToBase64(file);
            const r = await this.orm.call(MODEL, "import_members", [file.name, data, true]);
            let msg = `${r.updated} member(s) updated.`;
            if (r.skipped_count) msg += ` ${r.skipped_count} row(s) skipped (not matched): ${r.skipped.slice(0, 5).join(", ")}.`;
            this._toast(msg, r.skipped_count ? "warning" : "success");
            await this.loadMembers();
        } catch (e) { this._toast(this._msg(e), "danger"); }
    }
}
