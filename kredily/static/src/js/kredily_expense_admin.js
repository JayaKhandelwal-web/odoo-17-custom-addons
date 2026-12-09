/** @odoo-module **/

import { Component, useState, onWillStart } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const STATUS_LABEL = {
    pending: 'Submitted', on_hold: 'On hold', approved: 'Approved',
    rejected: 'Rejected', reimbursed: 'Reimbursed',
};
const MODE_LABEL = { payroll: 'With payroll', bank_transfer: 'Bank transfer', cash: 'Cash' };

function inr(n) {
    const v = Math.round(Number(n || 0));
    return '₹' + v.toLocaleString('en-IN');
}

function fmtDate(iso) {
    if (!iso) return '—';
    const [y, m, d] = iso.split('-');
    return `${d} ${MONTHS[Number(m) - 1]} ${y}`;
}

function downloadCsv(filename, rows) {
    const esc = (v) => {
        const s = String(v ?? '');
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const blob = new Blob([rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function parseCsv(text) {
    const rows = [];
    let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (q) {
            if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
            else if (ch === '"') q = false;
            else cur += ch;
        } else if (ch === '"') q = true;
        else if (ch === ',') { row.push(cur); cur = ''; }
        else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && text[i + 1] === '\n') i++;
            row.push(cur); cur = '';
            if (row.some((c) => c.trim() !== '')) rows.push(row);
            row = [];
        } else cur += ch;
    }
    row.push(cur);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
    return rows;
}

let _tessPromise = null;
function loadTesseract() {
    if (window.Tesseract) return Promise.resolve();
    if (!_tessPromise) {
        _tessPromise = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
            s.onload = resolve;
            s.onerror = () => { _tessPromise = null; reject(new Error('tesseract load failed')); };
            document.head.appendChild(s);
        });
    }
    return _tessPromise;
}

export function parseReceiptText(text) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const out = { amount: '', date: '', merchant: '' };
    const num = (t) => Number(t.replace(/,/g, ''));
    const amtRe = /(\d[\d,]*\.\d{2}|\d[\d,]{2,})/g;
    let best = 0;
    for (const l of lines) {
        const isTotal = /total|amount|net|pay|due/i.test(l);
        for (const m of l.matchAll(amtRe)) {
            const v = num(m[1]);
            if (isTotal && v > best) best = v;
        }
    }
    if (!best) for (const m of text.matchAll(/\d[\d,]*\.\d{2}/g)) best = Math.max(best, num(m[0]));
    if (best) out.amount = String(best);
    const d1 = text.match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
    const d2 = text.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (d2) out.date = d2[0];
    else if (d1) out.date = `${d1[3]}-${d1[2].padStart(2, '0')}-${d1[1].padStart(2, '0')}`;
    const name = lines.find((l) => /[A-Za-z]{3,}/.test(l) && !/receipt|invoice|bill|tax|gst/i.test(l));
    if (name) out.merchant = name.replace(/[^A-Za-z0-9 &'.-]/g, '').trim().slice(0, 40);
    return out;
}

export class KredilyExpenseAdmin extends Component {
    static template = "kredily.ExpenseAdmin";
    static props = {};

    setup() {
        this.rpc = useService("rpc");
        const now = new Date();
        this.state = useState({
            tab: 'hub',
            year: now.getFullYear(),
            month: now.getMonth() + 1,
            monthPickerOpen: false,
            error: '',
            toast: '',
            busy: false,
            hub: null,
            claims: { rows: [], total: 0, search: '', status: '', category_id: '', department_id: '', receipt: '', sortKey: 'expense_date', sortDir: -1, filterOpen: false, loaded: false, selected: [] },
            reimb: null,
            reimbCols: { mode: true, status: true },
            colsOpen: false,
            categories: [],
            analytics: null,
            settings: null,
            meta: { employees: [], departments: [] },
            expModal: { open: false, form: {}, ocrBusy: false, ocrNote: '' },
            catModal: { open: false, form: {}, subsText: '' },
            rejectModal: { open: false, ids: [], comment: '' },
            confirmDelete: null,
        });
        onWillStart(async () => {
            await Promise.all([this.loadMeta(), this.loadCategories(), this.loadHub(), this.loadSettings()]);
        });
    }

    // ── formatting helpers (used by the template) ──────────
    inr(n) { return inr(n); }
    fmtDate(d) { return fmtDate(d); }
    statusLabel(s) { return STATUS_LABEL[s] || s; }
    modeLabel(m) { return MODE_LABEL[m] || m; }
    get monthLabel() { return `${MONTHS[this.state.month - 1]} ${this.state.year}`; }
    get monthOptions() {
        const out = [];
        const now = new Date();
        for (let i = 3; i >= -48; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
            out.push({ year: d.getFullYear(), month: d.getMonth() + 1, label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}` });
        }
        return out;
    }
    get daysAwayLabel() {
        const r = this.state.reimb;
        if (!r) return '';
        const d = r.days_away;
        return d >= 0 ? `${d} days away` : `${-d} days ago`;
    }
    get payRunLabel() {
        const r = this.state.reimb;
        if (!r) return '—';
        const [, m, d] = r.next_pay_run.split('-');
        return `${Number(d)} ${MONTHS[Number(m) - 1]}`;
    }
    get avgApprovalLabel() {
        const d = this.state.hub && this.state.hub.avg_approval_days;
        if (d === null || d === undefined) return '—';
        return d < 1 ? '<1 day' : `${d.toFixed(1)} days`;
    }
    get sortedClaims() {
        const c = this.state.claims;
        const k = c.sortKey, dir = c.sortDir;
        return [...c.rows].sort((a, b) => {
            const x = a[k], y = b[k];
            if (typeof x === 'number' && typeof y === 'number') return (x - y) * dir;
            return String(x ?? '').localeCompare(String(y ?? '')) * dir;
        });
    }
    get categoryBars() {
        const cats = (this.state.analytics && this.state.analytics.categories) || [];
        const max = Math.max(1, ...cats.map((c) => c.value));
        return cats.map((c) => ({ ...c, h: Math.max(6, Math.round(130 * c.value / max)) }));
    }
    get deptBars() {
        const d = (this.state.analytics && this.state.analytics.departments) || [];
        const max = Math.max(1, ...d.map((x) => x.value));
        return d.map((x) => ({ ...x, w: Math.max(4, Math.round(100 * x.value / max)) }));
    }
    get monthBars() {
        const m = (this.state.analytics && this.state.analytics.months) || [];
        const max = Math.max(1, ...m.map((x) => x.value));
        return m.map((x) => ({ ...x, h: Math.max(x.value ? 6 : 2, Math.round(110 * x.value / max)) }));
    }
    get selectedSub() {
        const f = this.state.expModal.form;
        const cat = this.state.categories.find((c) => c.id === Number(f.category_id));
        return cat ? cat.subs : [];
    }
    pipelineBubbleClass(key) { return 'kex-bub kex-bub-' + key; }

    // ── generic rpc ────────────────────────────────────────
    async call(route, params = {}) {
        try {
            const res = await this.rpc(route, params);
            if (res && res.error) {
                this.state.error = res.error;
                return null;
            }
            this.state.error = '';
            return res;
        } catch (e) {
            console.error(route, e);
            this.state.error = 'Something went wrong. Please try again.';
            return null;
        }
    }

    notify(msg) {
        this.state.toast = msg;
        clearTimeout(this._toastT);
        this._toastT = setTimeout(() => { this.state.toast = ''; }, 3500);
    }

    // ── navigation ─────────────────────────────────────────
    async setTab(tab) {
        this.state.tab = tab;
        this.state.error = '';
        await this.reloadTab();
    }

    async reloadTab() {
        const t = this.state.tab;
        if (t === 'hub') await this.loadHub();
        else if (t === 'claims') await this.loadClaims();
        else if (t === 'reimbursement') await this.loadReimb();
        else if (t === 'categories') await this.loadCategories();
        else if (t === 'analytics') await this.loadAnalytics();
        else if (t === 'settings') await this.loadSettings();
    }

    async shiftMonth(delta) {
        let m = this.state.month + delta, y = this.state.year;
        if (m < 1) { m = 12; y--; }
        if (m > 12) { m = 1; y++; }
        this.state.month = m;
        this.state.year = y;
        await this.reloadTab();
        if (this.state.tab !== 'hub') this.loadHub();
    }

    toggleMonthPicker() { this.state.monthPickerOpen = !this.state.monthPickerOpen; }

    async pickMonth(opt) {
        this.state.year = opt.year;
        this.state.month = opt.month;
        this.state.monthPickerOpen = false;
        await this.reloadTab();
        if (this.state.tab !== 'hub') this.loadHub();
    }

    // ── loaders ────────────────────────────────────────────
    async loadMeta() {
        const r = await this.call('/kredily/expense/admin/employees');
        if (r) this.state.meta = r;
    }

    stale(name) {
        this._seq = this._seq || {};
        const n = (this._seq[name] = (this._seq[name] || 0) + 1);
        return () => n !== this._seq[name];
    }

    async loadHub() {
        const isStale = this.stale('hub');
        const r = await this.call('/kredily/expense/admin/hub', { year: this.state.year, month: this.state.month });
        if (r && !isStale()) this.state.hub = r;
    }

    async loadClaims() {
        const c = this.state.claims;
        const isStale = this.stale('claims');
        const r = await this.call('/kredily/expense/admin/claims', {
            search: c.search, status: c.status, category_id: c.category_id || null,
            department_id: c.department_id || null, receipt: c.receipt,
            year: this.state.year, month: this.state.month,
        });
        if (r && !isStale()) {
            c.rows = r.rows;
            c.total = r.total;
            c.loaded = true;
            c.selected = [];
        }
    }

    async loadReimb() {
        const isStale = this.stale('reimb');
        const r = await this.call('/kredily/expense/admin/reimbursement', { year: this.state.year, month: this.state.month });
        if (r && !isStale()) this.state.reimb = r;
    }

    async loadCategories() {
        const r = await this.call('/kredily/expense/admin/categories');
        if (r) this.state.categories = r.rows;
    }

    async loadAnalytics() {
        const r = await this.call('/kredily/expense/admin/analytics', { year: this.state.year, month: this.state.month });
        if (r) this.state.analytics = r;
    }

    async loadSettings() {
        const r = await this.call('/kredily/expense/admin/settings');
        if (r) this.state.settings = r;
    }

    // ── all claims ─────────────────────────────────────────
    onClaimsSearch(ev) {
        this.state.claims.search = ev.target.value;
        clearTimeout(this._searchT);
        this._searchT = setTimeout(() => this.loadClaims(), 250);
    }
    toggleFilter() { this.state.claims.filterOpen = !this.state.claims.filterOpen; }
    async applyFilter() { await this.loadClaims(); }
    async clearFilter() {
        Object.assign(this.state.claims, { status: '', category_id: '', department_id: '', receipt: '', search: '' });
        await this.loadClaims();
    }
    sortBy(key) {
        const c = this.state.claims;
        if (c.sortKey === key) c.sortDir = -c.sortDir;
        else { c.sortKey = key; c.sortDir = 1; }
    }
    toggleSelect(id) {
        const s = this.state.claims.selected;
        const i = s.indexOf(id);
        if (i >= 0) s.splice(i, 1); else s.push(id);
    }
    toggleSelectAll(ev) {
        const c = this.state.claims;
        c.selected = ev.target.checked ? c.rows.map((r) => r.id) : [];
    }
    exportClaims() {
        const head = ['Claim No', 'Employee ID', 'Name', 'Dept', 'Category', 'Sub-category', 'Merchant', 'Expense Date', 'Applied Date', 'Approved On', 'Amount', 'Receipt', 'Status', 'Notes'];
        const rows = this.sortedClaims.map((r) => [r.claim_number, r.emp_code, r.emp_name, r.dept, r.category, r.sub_category, r.merchant, r.expense_date, r.applied_date, r.approved_date, r.amount, r.has_receipt ? 'Yes' : 'No', STATUS_LABEL[r.status], r.notes]);
        downloadCsv('expense_claims.csv', [head, ...rows]);
    }
    async claimAction(ids, action, comment = '') {
        if (!ids.length) return;
        const r = await this.call('/kredily/expense/admin/claim/action', { ids, action, comment });
        if (r) {
            this.notify(`${r.count} claim(s) updated`);
            if (r.warning) this.state.error = r.warning;
            await Promise.all([this.loadClaims(), this.loadHub()]);
        }
    }
    approveClaims(ids) { return this.claimAction(ids, 'approve'); }
    holdClaims(ids) { return this.claimAction(ids, 'hold'); }
    reopenClaims(ids) { return this.claimAction(ids, 'reopen'); }
    openReject(ids) { Object.assign(this.state.rejectModal, { open: true, ids, comment: '' }); }
    closeReject() { this.state.rejectModal.open = false; }
    async confirmReject() {
        const m = this.state.rejectModal;
        await this.claimAction(m.ids, 'reject', m.comment);
        if (!this.state.error) m.open = false;
    }
    importClaims() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.csv';
        input.onchange = async () => {
            const file = input.files[0];
            if (!file) return;
            const rows = parseCsv(await file.text());
            if (rows.length < 2) { this.state.error = 'The file has no data rows.'; return; }
            const head = rows[0].map((h) => h.trim().toLowerCase());
            const col = (n) => head.indexOf(n);
            const data = rows.slice(1).map((r) => ({
                employee: r[col('employee')] ?? r[col('name')], category: r[col('category')],
                date: r[col('date')] ?? r[col('expense date')], amount: r[col('amount')],
                merchant: r[col('merchant')], notes: r[col('notes')],
            }));
            const res = await this.call('/kredily/expense/admin/claims/import', { rows: data });
            if (res) {
                this.notify(`${res.created} claim(s) imported` + (res.errors.length ? `, ${res.errors.length} skipped` : ''));
                if (res.errors.length) this.state.error = res.errors.join(' · ');
                await this.reloadTab();
            }
        };
        input.click();
    }
    downloadClaimTemplate() {
        downloadCsv('expense_claims_template.csv', [['Employee', 'Category', 'Date', 'Amount', 'Merchant', 'Notes'], ['Jane Doe', 'travel expenses', '2026-11-01', '1200', 'Taxi Co', 'Client visit']]);
    }

    // ── reimbursement ──────────────────────────────────────
    async runReimbursement() {
        if (this.state.tab !== 'reimbursement') await this.setTab('reimbursement');
        await this.pushToPayroll();
    }
    async pushToPayroll() {
        const r = this.state.reimb;
        if (!r || !r.ready_count) { this.state.error = 'No approved claims to reimburse.'; return; }
        if (!window.confirm(`Reimburse ${r.ready_count} approved claim(s) worth ${inr(r.ready_value)} with payroll?`)) return;
        const res = await this.call('/kredily/expense/admin/reimburse', { mode: 'payroll' });
        if (res) {
            this.notify(`${res.count} claim(s) reimbursed · ${inr(res.value)}`);
            await Promise.all([this.loadReimb(), this.loadHub()]);
        }
    }
    async markPaid(row) {
        const res = await this.call('/kredily/expense/admin/reimburse', { ids: [row.id], mode: row.payout_mode });
        if (res) {
            this.notify('Marked as paid');
            await Promise.all([this.loadReimb(), this.loadHub()]);
        }
    }
    async onPayoutMode(row, ev) {
        row.payout_mode = ev.target.value;
        await this.call('/kredily/expense/admin/payout_mode', { id: row.id, mode: row.payout_mode });
    }
    async downloadBankFile() {
        const r = await this.call('/kredily/expense/admin/bank_file');
        if (!r) return;
        if (!r.count) { this.state.error = 'No approved claims to include in a bank file.'; return; }
        downloadCsv('expense_bank_file.csv', r.rows);
    }
    exportPayouts() {
        const r = this.state.reimb;
        if (!r) return;
        downloadCsv('expense_payouts.csv', [['Employee', 'Category', 'Amount', 'Mode', 'Status'], ...r.rows.map((x) => [x.emp_name, x.category, x.amount, MODE_LABEL[x.payout_mode], STATUS_LABEL[x.status]])]);
    }
    toggleCols() { this.state.colsOpen = !this.state.colsOpen; }

    // ── add expense modal ──────────────────────────────────
    openAddExpense() {
        const today = new Date().toISOString().slice(0, 10);
        this.state.expModal.ocrNote = '';
        this.state.expModal.form = { receipt: '', receipt_filename: '', employee_id: '', category_id: '', sub_category: '', claim_date: today, amount: '', merchant: '', notes: '', payout_mode: 'payroll' };
        this.state.expModal.open = true;
        this.state.error = '';
    }
    onReceiptPicked(ev) {
        const file = ev.target.files && ev.target.files[0];
        const m = this.state.expModal;
        m.ocrNote = '';
        if (!file) { m.form.receipt = ''; m.form.receipt_filename = ''; return; }
        const reader = new FileReader();
        reader.onload = () => {
            m.form.receipt = String(reader.result).split(',')[1] || '';
            m.form.receipt_filename = file.name;
        };
        reader.readAsDataURL(file);
        if (this.state.settings && this.state.settings.ocr) this.runOcr(file);
    }
    async runOcr(file) {
        const m = this.state.expModal;
        if (!file.type.startsWith('image/')) { m.ocrNote = 'Auto-fill works on image receipts (JPG/PNG).'; return; }
        m.ocrBusy = true;
        m.ocrNote = 'Reading receipt…';
        try {
            await loadTesseract();
            const { data } = await window.Tesseract.recognize(file, 'eng');
            const found = parseReceiptText(data.text || '');
            const f = m.form;
            if (found.amount && !f.amount) f.amount = found.amount;
            if (found.date) f.claim_date = found.date;
            if (found.merchant && !f.merchant) f.merchant = found.merchant;
            m.ocrNote = found.amount || found.date || found.merchant
                ? 'Auto-filled from receipt — please verify.' : 'Could not read details from this receipt.';
        } catch (e) {
            console.error('OCR failed', e);
            m.ocrNote = 'Receipt reader unavailable (needs internet). Enter details manually.';
        } finally {
            m.ocrBusy = false;
        }
    }
    closeAddExpense() { this.state.expModal.open = false; }
    async saveExpense() {
        const f = this.state.expModal.form;
        if (!f.employee_id) { this.state.error = 'Please select an employee.'; return; }
        const res = await this.call('/kredily/expense/admin/claim/create', { vals: f });
        if (res) {
            this.state.expModal.open = false;
            this.notify('Expense added');
            await this.reloadTab();
            if (this.state.tab !== 'hub') this.loadHub();
        }
    }

    // ── categories ─────────────────────────────────────────
    openCategoryModal(cat) {
        this.state.catModal.form = cat ? { id: cat.id, name: cat.name, icon: cat.icon } : { id: null, name: '', icon: '\u{1F9FE}' };
        this.state.catModal.subsText = cat ? cat.subs.join(', ') : '';
        this.state.catModal.open = true;
        this.state.error = '';
    }
    closeCategoryModal() { this.state.catModal.open = false; }
    async saveCategory() {
        const m = this.state.catModal;
        const res = await this.call('/kredily/expense/admin/category/save', {
            id: m.form.id, name: m.form.name, icon: m.form.icon,
            subs: m.subsText.split(',').map((s) => s.trim()).filter(Boolean),
        });
        if (res) {
            m.open = false;
            this.notify('Category saved');
            await this.loadCategories();
        }
    }
    askDeleteCategory(cat) { this.state.confirmDelete = cat; }
    cancelDelete() { this.state.confirmDelete = null; }
    async deleteCategory() {
        const cat = this.state.confirmDelete;
        this.state.confirmDelete = null;
        const res = await this.call('/kredily/expense/admin/category/delete', { id: cat.id });
        if (res) {
            this.notify('Category deleted');
            await this.loadCategories();
        }
    }
    downloadCategoryTemplate() {
        downloadCsv('expense_categories_template.csv', [['Category', 'Icon', 'Sub-categories (separated by ;)'], ['Travel', '✈️', 'Flight;Train;Taxi']]);
    }
    importCategories() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.csv';
        input.onchange = async () => {
            const file = input.files[0];
            if (!file) return;
            const rows = parseCsv(await file.text()).slice(1);
            let ok = 0;
            for (const r of rows) {
                if (!(r[0] || '').trim()) continue;
                const res = await this.call('/kredily/expense/admin/category/save', {
                    name: r[0], icon: (r[1] || '').trim(), subs: (r[2] || '').split(';'),
                });
                if (res) ok++;
            }
            this.notify(`${ok} categor${ok === 1 ? 'y' : 'ies'} imported`);
            await this.loadCategories();
        };
        input.click();
    }

    // ── settings ───────────────────────────────────────────
    async setSetting(key, value) {
        const prev = this.state.settings[key];
        this.state.settings[key] = value;
        const res = await this.call('/kredily/expense/admin/settings/save', { values: { [key]: value } });
        if (res) this.state.settings = res.settings;
        else this.state.settings[key] = prev;
    }
    onToggle(key, ev) { return this.setSetting(key, ev.target.checked); }
    onSettingNumber(key, ev) { return this.setSetting(key, ev.target.value === '' ? null : Number(ev.target.value)); }
}
