/** @odoo-module **/
import { Component, useState, onWillStart, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* ── helpers ── */
function fmtL(n) { return (n||0).toLocaleString("en-IN",{minimumFractionDigits:0,maximumFractionDigits:1})+" L"; }
function fmtKm(n) { return (n||0).toLocaleString("en-IN",{minimumFractionDigits:0,maximumFractionDigits:1})+" km"; }
function fmtCost(n) { return "₹ "+(n||0).toLocaleString("en-IN",{minimumFractionDigits:0,maximumFractionDigits:0}); }
function fmtDate(dt) {
    if (!dt) return "—";
    const d = new Date(dt);
    return d.toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"numeric"})
         + ", " + d.toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit"});
}
function toDatetimeLocal(dt) {
    const d = dt ? new Date(dt) : new Date();
    const off = d.getTimezoneOffset() * 60000;
    return new Date(d - off).toISOString().slice(0, 16);
}
function fromDatetimeLocal(s) {
    if (!s) return false;
    return s.replace("T", " ") + ":00";
}

/* ═════════════════════════════════════════════════════════════ REFILL LOG */
class SfRefillLogView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page sf-tk-root" id="sf_refill_root">

    <!-- ═══════ LIST VIEW ═══════ -->
    <t t-if="state.view === 'list'">
        <div class="sf-hdr">
            <div class="sf-title-wrap"><span class="sf-title">Refill Logs</span></div>
            <div class="sf-hdr-right">
                <button class="sf-save-btn" t-on-click="onNew">+ New Refill</button>
            </div>
        </div>

        <t t-if="state.loading">
            <div class="sf-card sf-form-card"><div class="sf-loading">Loading&#8230;</div></div>
        </t>
        <t t-elif="state.records.length === 0">
            <div class="sf-tk-empty-state">
                <div class="sf-tk-empty-icon">
                    <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" width="72" height="72">
                        <rect x="6" y="18" width="36" height="28" rx="5" fill="currentColor" opacity="0.12"/>
                        <rect x="6" y="18" width="36" height="28" rx="5" stroke="currentColor" stroke-width="2.5"/>
                        <path d="M42 30 L58 30" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
                        <path d="M52 24 L58 30 L52 36" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
                        <line x1="14" y1="28" x2="30" y2="28" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                        <line x1="14" y1="34" x2="24" y2="34" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                    </svg>
                </div>
                <div class="sf-tk-empty-title">No Refill Logs Yet</div>
                <div class="sf-tk-empty-sub">Record tanker refills to track fuel replenishment history.</div>
                <button class="sf-save-btn sf-tk-empty-btn" t-on-click="onNew">+ Add Refill Log</button>
            </div>
        </t>
        <t t-else="">
            <div class="sf-log-grid">
                <t t-foreach="state.records" t-as="r" t-key="r.id">
                    <div class="sf-log-card" t-on-click="() => this.onEdit(r)">
                        <div class="sf-log-card-hdr">
                            <span class="sf-log-ref"><t t-esc="r.name"/></span>
                            <span class="sf-log-date"><t t-esc="this.fmtDate(r.date)"/></span>
                        </div>
                        <div class="sf-log-tanker-lbl">
                            <svg width="13" height="13" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="8" y="20" width="40" height="28" rx="6" stroke="currentColor" stroke-width="2.5"/><rect x="48" y="28" width="8" height="12" rx="3" stroke="currentColor" stroke-width="2.5"/></svg>
                            <span><t t-esc="r.tanker_id ? r.tanker_id[1] : '—'"/></span>
                        </div>
                        <div class="sf-log-flow">
                            <div class="sf-log-flow-box">
                                <span class="sf-log-flow-val"><t t-esc="this.fmtL(r.quantity_before_refill)"/></span>
                                <span class="sf-log-flow-lbl">Before</span>
                            </div>
                            <div class="sf-log-flow-arrow">
                                <span class="sf-log-flow-plus">+<t t-esc="this.fmtL(r.quantity)"/></span>
                                <svg width="44" height="10" viewBox="0 0 44 10" fill="none"><path d="M0 5 H36 L31 1 M36 5 L31 9" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
                            </div>
                            <div class="sf-log-flow-box sf-log-flow-after">
                                <span class="sf-log-flow-val"><t t-esc="this.fmtL(r.quantity_after_refill)"/></span>
                                <span class="sf-log-flow-lbl">After</span>
                            </div>
                        </div>
                        <div class="sf-log-meta-row">
                            <div class="sf-log-meta-item">
                                <span class="sf-log-meta-lbl">Vendor</span>
                                <span class="sf-log-meta-val"><t t-esc="r.vendor || '—'"/></span>
                            </div>
                            <div class="sf-log-meta-item">
                                <span class="sf-log-meta-lbl">Cost</span>
                                <span class="sf-log-meta-val"><t t-esc="r.cost ? this.fmtCost(r.cost) : '—'"/></span>
                            </div>
                        </div>
                        <div class="sf-tk-card-edit-hint">Tap to edit</div>
                    </div>
                </t>
            </div>
        </t>
    </t>

    <!-- ═══════ FORM VIEW ═══════ -->
    <t t-elif="state.view === 'form'">
        <div class="sf-hdr">
            <button class="sf-mob-back-btn" t-on-click="onBack" aria-label="Back">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
            </button>
            <div class="sf-title-wrap">
                <span class="sf-title"><t t-esc="state.resId ? 'Edit Refill' : 'New Refill Log'"/></span>
                <t t-if="state.resId"><span class="sf-tk-form-id"><t t-esc="state.editRef"/></span></t>
            </div>
            <div class="sf-hdr-right">
                <button class="sf-save-btn" t-att-disabled="state.saving" t-on-click="onSave">Save</button>
                <button class="sf-cancel-btn" t-on-click="onBack">Cancel</button>
            </div>
        </div>

        <div class="sf-card sf-form-card">
            <!-- Live preview: Before → +Qty → After -->
            <div class="sf-log-form-preview">
                <div class="sf-log-flow sf-log-flow-lg">
                    <div class="sf-log-flow-box">
                        <span class="sf-log-flow-val"><t t-esc="this.fmtL(state.form.quantity_before_refill)"/></span>
                        <span class="sf-log-flow-lbl">Before</span>
                    </div>
                    <div class="sf-log-flow-arrow">
                        <span class="sf-log-flow-plus">+<t t-esc="this.fmtL(state.form.quantity)"/></span>
                        <svg width="50" height="10" viewBox="0 0 50 10" fill="none"><path d="M0 5 H42 L37 1 M42 5 L37 9" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
                    </div>
                    <div class="sf-log-flow-box sf-log-flow-after">
                        <span class="sf-log-flow-val"><t t-esc="this.fmtL(this.previewAfter)"/></span>
                        <span class="sf-log-flow-lbl">After</span>
                    </div>
                </div>
            </div>
            <div class="sf-form-section-divider"/>

            <div class="sf-form-field">
                <label class="sf-form-label">Tanker</label>
                <select class="sf-form-input sf-form-select" t-on-change="onTankerChange">
                    <option value="">— Select Tanker —</option>
                    <t t-foreach="state.tankers" t-as="tk" t-key="tk.id">
                        <option t-att-value="tk.id" t-att-selected="state.form.tanker_id === tk.id"><t t-esc="tk.name"/></option>
                    </t>
                </select>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Refill Date</label>
                <input type="datetime-local" class="sf-form-input" t-att-value="state.form.date_local" t-on-change="onDateChange"/>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Quantity Before <span class="sf-form-unit">(Liters)</span></label>
                <input type="number" class="sf-form-input" min="0" step="0.01" t-att-value="state.form.quantity_before_refill" t-on-input="onBeforeInput"/>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Refill Quantity <span class="sf-form-unit">(Liters)</span></label>
                <input type="number" class="sf-form-input" min="0.01" step="0.01" t-att-value="state.form.quantity" t-on-input="onQtyInput"/>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Vendor <span class="sf-form-unit">(optional)</span></label>
                <input type="text" class="sf-form-input" t-att-value="state.form.vendor" t-on-input="onVendorInput"/>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Cost <span class="sf-form-unit">(₹, optional)</span></label>
                <input type="number" class="sf-form-input" min="0" step="0.01" t-att-value="state.form.cost" t-on-input="onCostInput"/>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Notes <span class="sf-form-unit">(optional)</span></label>
                <textarea class="sf-form-input sf-form-textarea" t-on-input="onNotesInput"><t t-esc="state.form.notes"/></textarea>
            </div>
        </div>
    </t>

</div>`;

    setup() {
        this.orm = useService("orm");
        this.notification = useService("notification");
        this.state = useState({
            view: "list",
            resId: null,
            editRef: "",
            loading: true,
            saving: false,
            records: [],
            tankers: [],
            form: this._emptyForm(),
        });
        onWillStart(async () => {
            await Promise.all([this._loadRecords(), this._loadTankers()]);
        });
    }

    _emptyForm() {
        return { tanker_id: null, date_local: toDatetimeLocal(null), quantity_before_refill: 0, quantity: 0, vendor: "", cost: 0, notes: "" };
    }

    fmtL(n)    { return fmtL(n); }
    fmtCost(n) { return fmtCost(n); }
    fmtDate(dt){ return fmtDate(dt); }

    get previewAfter() {
        return (this.state.form.quantity_before_refill || 0) + (this.state.form.quantity || 0);
    }

    async _loadRecords() {
        this.state.loading = true;
        this.state.records = await this.orm.searchRead(
            "simply.fleet.tanker.refill", [],
            ["id","name","tanker_id","date","quantity_before_refill","quantity","quantity_after_refill","vendor","cost"],
            { order: "date desc", limit: 100 }
        );
        this.state.loading = false;
    }

    async _loadTankers() {
        this.state.tankers = await this.orm.searchRead(
            "simply.fleet.diesel.tanker", [["active","=",true]],
            ["id","name","current_fuel_level"], {}
        );
    }

    onNew() {
        this.state.form = this._emptyForm();
        this.state.resId = null;
        this.state.editRef = "";
        this.state.view = "form";
    }

    onEdit(r) {
        this.state.form = {
            tanker_id: r.tanker_id ? r.tanker_id[0] : null,
            date_local: toDatetimeLocal(r.date),
            quantity_before_refill: r.quantity_before_refill,
            quantity: r.quantity,
            vendor: r.vendor || "",
            cost: r.cost || 0,
            notes: r.notes || "",
        };
        this.state.resId = r.id;
        this.state.editRef = r.name;
        this.state.view = "form";
    }

    onBack() { this.state.view = "list"; this._loadRecords(); }

    onTankerChange(e) {
        const id = parseInt(e.target.value) || null;
        this.state.form.tanker_id = id;
        if (id && !this.state.resId) {
            const tk = this.state.tankers.find(t => t.id === id);
            if (tk) this.state.form.quantity_before_refill = tk.current_fuel_level;
        }
    }
    onDateChange(e)   { this.state.form.date_local = e.target.value; }
    onBeforeInput(e)  { this.state.form.quantity_before_refill = parseFloat(e.target.value) || 0; }
    onQtyInput(e)     { this.state.form.quantity = parseFloat(e.target.value) || 0; }
    onVendorInput(e)  { this.state.form.vendor = e.target.value; }
    onCostInput(e)    { this.state.form.cost = parseFloat(e.target.value) || 0; }
    onNotesInput(e)   { this.state.form.notes = e.target.value; }

    async onSave() {
        const f = this.state.form;
        if (!f.tanker_id)          { this.notification.add("Please select a tanker.", { type: "warning" }); return; }
        if (!f.quantity || f.quantity <= 0) { this.notification.add("Please enter a valid refill quantity.", { type: "warning" }); return; }

        this.state.saving = true;
        try {
            const payload = {
                tanker_id: f.tanker_id,
                date: fromDatetimeLocal(f.date_local),
                quantity_before_refill: f.quantity_before_refill,
                quantity: f.quantity,
                vendor: f.vendor || false,
                cost: f.cost || 0,
                notes: f.notes || false,
            };
            if (this.state.resId) {
                await this.orm.write("simply.fleet.tanker.refill", [this.state.resId], payload);
                this.notification.add("Refill log updated.", { type: "success" });
            } else {
                await this.orm.create("simply.fleet.tanker.refill", [payload]);
                this.notification.add("Refill log created.", { type: "success" });
            }
            this.state.view = "list";
            await this._loadRecords();
        } catch(err) {
            this.notification.add("Error: " + (err.message || err), { type: "danger" });
        } finally {
            this.state.saving = false;
        }
    }
}

/* ═══════════════════════════════════════════════════════ DISPENSING LOG */
class SfDispensingLogView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page sf-tk-root" id="sf_dispensing_root">

    <!-- ═══════ LIST VIEW ═══════ -->
    <t t-if="state.view === 'list'">
        <div class="sf-hdr">
            <div class="sf-title-wrap"><span class="sf-title">Dispensing Logs</span></div>
            <div class="sf-hdr-right">
                <button class="sf-save-btn" t-on-click="onNew">+ New Dispensing</button>
            </div>
        </div>

        <t t-if="state.loading">
            <div class="sf-card sf-form-card"><div class="sf-loading">Loading&#8230;</div></div>
        </t>
        <t t-elif="state.records.length === 0">
            <div class="sf-tk-empty-state">
                <div class="sf-tk-empty-icon">
                    <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" width="72" height="72">
                        <rect x="4" y="28" width="44" height="20" rx="5" fill="currentColor" opacity="0.12"/>
                        <rect x="4" y="28" width="44" height="20" rx="5" stroke="currentColor" stroke-width="2.5"/>
                        <circle cx="14" cy="52" r="5" stroke="currentColor" stroke-width="2.5"/>
                        <circle cx="38" cy="52" r="5" stroke="currentColor" stroke-width="2.5"/>
                        <path d="M30 28 L30 18 Q30 12 36 12 L44 12" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
                        <path d="M40 8 L44 12 L40 16" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                </div>
                <div class="sf-tk-empty-title">No Dispensing Logs Yet</div>
                <div class="sf-tk-empty-sub">Record fuel dispensed from the tanker to vehicles here.</div>
                <button class="sf-save-btn sf-tk-empty-btn" t-on-click="onNew">+ Add Dispensing Log</button>
            </div>
        </t>
        <t t-else="">
            <div class="sf-log-grid">
                <t t-foreach="state.records" t-as="r" t-key="r.id">
                    <div class="sf-log-card" t-on-click="() => this.onEdit(r)">
                        <div class="sf-log-card-hdr">
                            <span class="sf-log-ref"><t t-esc="r.name"/></span>
                            <span class="sf-log-date"><t t-esc="this.fmtDate(r.date)"/></span>
                        </div>
                        <div class="sf-log-disp-vehicle">
                            <svg width="16" height="16" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="4" y="28" width="44" height="20" rx="5" stroke="currentColor" stroke-width="2.5"/><circle cx="14" cy="52" r="5" stroke="currentColor" stroke-width="2.5"/><circle cx="38" cy="52" r="5" stroke="currentColor" stroke-width="2.5"/></svg>
                            <span class="sf-log-disp-vehicle-name"><t t-esc="r.vehicle_id ? r.vehicle_id[1] : '—'"/></span>
                        </div>
                        <div class="sf-log-tanker-lbl">
                            <svg width="13" height="13" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="8" y="20" width="40" height="28" rx="6" stroke="currentColor" stroke-width="2.5"/><rect x="48" y="28" width="8" height="12" rx="3" stroke="currentColor" stroke-width="2.5"/></svg>
                            <span>From: <t t-esc="r.tanker_id ? r.tanker_id[1] : '—'"/></span>
                        </div>
                        <div class="sf-log-disp-stats">
                            <div class="sf-log-disp-qty">
                                <span class="sf-log-disp-qty-num"><t t-esc="this.fmtL(r.quantity)"/></span>
                                <span class="sf-log-disp-qty-lbl">Dispensed</span>
                            </div>
                            <div class="sf-log-disp-odo">
                                <span class="sf-log-disp-odo-num"><t t-esc="this.fmtKm(r.odometer)"/></span>
                                <span class="sf-log-disp-odo-lbl">Odometer</span>
                            </div>
                        </div>
                        <div class="sf-tk-card-edit-hint">Tap to edit</div>
                    </div>
                </t>
            </div>
        </t>
    </t>

    <!-- ═══════ FORM VIEW ═══════ -->
    <t t-elif="state.view === 'form'">
        <div class="sf-hdr">
            <button class="sf-mob-back-btn" t-on-click="onBack" aria-label="Back">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
            </button>
            <div class="sf-title-wrap">
                <span class="sf-title"><t t-esc="state.resId ? 'Edit Dispensing' : 'New Dispensing Log'"/></span>
                <t t-if="state.resId"><span class="sf-tk-form-id"><t t-esc="state.editRef"/></span></t>
            </div>
            <div class="sf-hdr-right">
                <button class="sf-save-btn" t-att-disabled="state.saving" t-on-click="onSave">Save</button>
                <button class="sf-cancel-btn" t-on-click="onBack">Cancel</button>
            </div>
        </div>

        <div class="sf-card sf-form-card">
            <div class="sf-form-field">
                <label class="sf-form-label">Tanker</label>
                <select class="sf-form-input sf-form-select" t-on-change="onTankerChange">
                    <option value="">— Select Tanker —</option>
                    <t t-foreach="state.tankers" t-as="tk" t-key="tk.id">
                        <option t-att-value="tk.id" t-att-selected="state.form.tanker_id === tk.id">
                            <t t-esc="tk.name + ' (' + this.fmtL(tk.current_fuel_level) + ' available)'"/>
                        </option>
                    </t>
                </select>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Vehicle</label>
                <select class="sf-form-input sf-form-select" t-on-change="onVehicleChange">
                    <option value="">— Select Vehicle —</option>
                    <t t-foreach="state.vehicles" t-as="v" t-key="v.id">
                        <option t-att-value="v.id" t-att-selected="state.form.vehicle_id === v.id">
                            <t t-esc="v.name + (v.license_number ? ' · ' + v.license_number : '')"/>
                        </option>
                    </t>
                </select>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Dispensing Date</label>
                <input type="datetime-local" class="sf-form-input" t-att-value="state.form.date_local" t-on-change="onDateChange"/>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Quantity <span class="sf-form-unit">(Liters)</span></label>
                <input type="number" class="sf-form-input" min="0.01" step="0.01" t-att-value="state.form.quantity" t-on-input="onQtyInput"/>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Vehicle Odometer <span class="sf-form-unit">(km)</span></label>
                <input type="number" class="sf-form-input" min="0" step="1" t-att-value="state.form.odometer" t-on-input="onOdoInput"/>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Notes <span class="sf-form-unit">(optional)</span></label>
                <textarea class="sf-form-input sf-form-textarea" t-on-input="onNotesInput"><t t-esc="state.form.notes"/></textarea>
            </div>
        </div>
    </t>

</div>`;

    setup() {
        this.orm = useService("orm");
        this.notification = useService("notification");
        this.state = useState({
            view: "list",
            resId: null,
            editRef: "",
            loading: true,
            saving: false,
            records: [],
            tankers: [],
            vehicles: [],
            form: this._emptyForm(),
        });
        onWillStart(async () => {
            await Promise.all([this._loadRecords(), this._loadTankers(), this._loadVehicles()]);
        });
    }

    _emptyForm() {
        return { tanker_id: null, vehicle_id: null, date_local: toDatetimeLocal(null), quantity: 0, odometer: 0, notes: "" };
    }

    fmtL(n)    { return fmtL(n); }
    fmtKm(n)   { return fmtKm(n); }
    fmtDate(dt){ return fmtDate(dt); }

    async _loadRecords() {
        this.state.loading = true;
        this.state.records = await this.orm.searchRead(
            "simply.fleet.tanker.dispensing", [],
            ["id","name","tanker_id","vehicle_id","date","quantity","odometer"],
            { order: "date desc", limit: 100 }
        );
        this.state.loading = false;
    }

    async _loadTankers() {
        this.state.tankers = await this.orm.searchRead(
            "simply.fleet.diesel.tanker", [["active","=",true]],
            ["id","name","current_fuel_level"], {}
        );
    }

    async _loadVehicles() {
        this.state.vehicles = await this.orm.searchRead(
            "simply.fleet.vehicle", [["active","=",true]],
            ["id","name","license_number"], { order: "name" }
        );
    }

    onNew() {
        this.state.form = this._emptyForm();
        this.state.resId = null;
        this.state.editRef = "";
        this.state.view = "form";
    }

    onEdit(r) {
        this.state.form = {
            tanker_id:  r.tanker_id  ? r.tanker_id[0]  : null,
            vehicle_id: r.vehicle_id ? r.vehicle_id[0] : null,
            date_local: toDatetimeLocal(r.date),
            quantity:   r.quantity,
            odometer:   r.odometer,
            notes:      r.notes || "",
        };
        this.state.resId = r.id;
        this.state.editRef = r.name;
        this.state.view = "form";
    }

    onBack() { this.state.view = "list"; this._loadRecords(); }

    onTankerChange(e)  { this.state.form.tanker_id  = parseInt(e.target.value) || null; }
    onVehicleChange(e) { this.state.form.vehicle_id = parseInt(e.target.value) || null; }
    onDateChange(e)    { this.state.form.date_local  = e.target.value; }
    onQtyInput(e)      { this.state.form.quantity   = parseFloat(e.target.value) || 0; }
    onOdoInput(e)      { this.state.form.odometer   = parseFloat(e.target.value) || 0; }
    onNotesInput(e)    { this.state.form.notes       = e.target.value; }

    async onSave() {
        const f = this.state.form;
        if (!f.tanker_id)  { this.notification.add("Please select a tanker.", { type: "warning" }); return; }
        if (!f.vehicle_id) { this.notification.add("Please select a vehicle.", { type: "warning" }); return; }
        if (!f.quantity || f.quantity <= 0) { this.notification.add("Please enter a valid quantity.", { type: "warning" }); return; }
        if (!f.odometer || f.odometer <= 0) { this.notification.add("Please enter the vehicle odometer reading.", { type: "warning" }); return; }

        this.state.saving = true;
        try {
            const payload = {
                tanker_id:  f.tanker_id,
                vehicle_id: f.vehicle_id,
                date:       fromDatetimeLocal(f.date_local),
                quantity:   f.quantity,
                odometer:   f.odometer,
                notes:      f.notes || false,
            };
            if (this.state.resId) {
                await this.orm.write("simply.fleet.tanker.dispensing", [this.state.resId], payload);
                this.notification.add("Dispensing log updated.", { type: "success" });
            } else {
                await this.orm.create("simply.fleet.tanker.dispensing", [payload]);
                this.notification.add("Dispensing log created.", { type: "success" });
            }
            this.state.view = "list";
            await this._loadRecords();
        } catch(err) {
            this.notification.add("Error: " + (err.message || err), { type: "danger" });
        } finally {
            this.state.saving = false;
        }
    }
}

registry.category("actions").add("sf_refill_log_client",     SfRefillLogView);
registry.category("actions").add("sf_dispensing_log_client", SfDispensingLogView);
