/** @odoo-module **/
import { Component, useState, useRef, useEffect, onWillStart, xml } from "@odoo/owl";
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

let _attSeq = 1;

/* ═════════════════════════════════════════════════════════════ REFILL LOG */
/** The one tanker everything defaults to: the active tanker with the most fuel
 *  (same rule the server uses when a fill-up names no tanker). */
function pickDefaultTanker(tankers) {
    let best = null;
    for (const t of tankers || []) {
        if (!best || (t.current_fuel_level || 0) > (best.current_fuel_level || 0)) best = t;
    }
    return best;
}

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
            <div class="sf-tk-panel">
            <div class="sf-log-grid sf-tk-cards">
                <t t-foreach="state.records" t-as="r" t-key="r.id">
                    <div class="sf-log-card" t-on-click="() => this.onEdit(r)">
                        <div class="sf-log-card-hdr">
                            <span class="sf-log-ref"><t t-esc="r.name"/></span>
                            <span class="sf-log-date"><t t-esc="this.fmtDate(r.date)"/></span>
                        </div>
                        <t t-set="pendN" t-value="this.pendingCount(r.id)"/>
                        <t t-set="savedN" t-value="r.attachment_ids ? r.attachment_ids.length : 0"/>
                        <t t-if="savedN + pendN > 0">
                            <div class="sf-tk-att-count" aria-label="Attachments">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
                                <span><t t-esc="savedN + pendN"/> attachment<t t-if="savedN + pendN > 1">s</t></span>
                                <span class="sf-tk-att-uploading" t-if="pendN">&#183; <t t-esc="pendN"/> uploading&#8230;</span>
                            </div>
                        </t>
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
                        <t t-if="r.gap_quantity > 0">
                            <div class="sf-tk-gap-chip sf-tk-gap-chip-card">Gap noted: <strong><t t-esc="this.fmtL(r.gap_quantity)"/></strong></div>
                        </t>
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
            <div class="sf-tk-tablewrap">
                <table class="sf-tk-table">
                    <thead>
                        <tr>
                            <th>Ref</th><th>Date</th><th>Tanker</th>
                            <th class="sf-tk-num">Before</th><th class="sf-tk-num">Refilled</th><th class="sf-tk-num">Gap</th><th class="sf-tk-num">After</th>
                            <th>Vendor</th><th class="sf-tk-num">Cost</th><th>Files</th><th class="sf-tk-num">Tanker Accuracy</th>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-foreach="state.records" t-as="r" t-key="r.id">
                            <tr t-on-click="() => this.onEdit(r)">
                                <td class="sf-tk-ref"><t t-esc="r.name"/></td>
                                <td><t t-esc="this.fmtDate(r.date)"/></td>
                                <td><t t-esc="r.tanker_id ? r.tanker_id[1] : '—'"/></td>
                                <td class="sf-tk-num"><t t-esc="this.fmtL(r.quantity_before_refill)"/></td>
                                <td class="sf-tk-num sf-tk-plus">+<t t-esc="this.fmtL(r.quantity)"/></td>
                                <td class="sf-tk-num"><t t-if="r.gap_quantity > 0"><span class="sf-tk-gap-val"><t t-esc="this.fmtL(r.gap_quantity)"/></span></t><t t-else=""><span class="sf-tk-muted">—</span></t></td>
                                <td class="sf-tk-num"><strong><t t-esc="this.fmtL(r.quantity_after_refill)"/></strong></td>
                                <td><t t-esc="r.vendor || '—'"/></td>
                                <td class="sf-tk-num"><t t-esc="r.cost ? this.fmtCost(r.cost) : '—'"/></td>
                                <td>
                                    <t t-set="pendT" t-value="this.pendingCount(r.id)"/>
                                    <t t-set="savedT" t-value="r.attachment_ids ? r.attachment_ids.length : 0"/>
                                    <t t-if="savedT + pendT > 0">
                                        <span class="sf-tk-files"><t t-esc="savedT + pendT"/> file<t t-if="savedT + pendT > 1">s</t></span>
                                        <span class="sf-tk-att-uploading" t-if="pendT"> · uploading…</span>
                                    </t>
                                    <t t-else=""><span class="sf-tk-muted">—</span></t>
                                </td>
                                <td class="sf-tk-num">
                                    <t t-set="acc" t-value="this.tankerAccuracy(r)"/>
                                    <t t-if="acc !== null"><strong class="sf-tk-acc"><t t-esc="acc"/></strong></t>
                                    <t t-else=""><span class="sf-tk-muted">—</span></t>
                                </td>
                            </tr>
                        </t>
                    </tbody>
                </table>
            </div>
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
                <t t-if="this.previewGap > 0">
                    <div class="sf-tk-gap-chip">Gap noted: <strong><t t-esc="this.fmtL(this.previewGap)"/></strong> (balance <t t-esc="this.fmtL(state.form.balance_quantity)"/> &#8722; refilled <t t-esc="this.fmtL(state.form.quantity)"/>)</div>
                </t>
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
                <input type="number" class="sf-form-input sf-tk-readonly" readonly="readonly" t-att-value="state.form.quantity_before_refill"/>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Balance to Fill <span class="sf-form-unit">(Liters, capacity &#8722; level)</span></label>
                <input type="number" class="sf-form-input sf-tk-readonly" readonly="readonly" t-att-value="state.form.balance_quantity"/>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Refill Quantity <span class="sf-form-unit">(Liters)</span></label>
                <input type="number" class="sf-form-input" min="0.01" step="0.01" t-att-value="state.form.quantity" t-on-input="onQtyInput"/>
                <t t-if="this.overBalance"><span class="sf-tk-field-warn">Cannot be more than the balance (<t t-esc="this.fmtL(state.form.balance_quantity)"/>)</span></t>
            </div>
            <div class="sf-form-field sf-tk-full-field">
                <label class="sf-tk-full-check">
                    <input type="checkbox" t-att-checked="state.form.is_full_refill" t-on-change="onFullToggle"/>
                    <span>Tank filled to full</span>
                </label>
                <span class="sf-tk-full-hint">Tick this when the tanker was filled right up. It will show as full, and any shortfall against the balance is noted as the gap.</span>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Vendor <span class="sf-tk-required">*</span></label>
                <input type="text" class="sf-form-input" t-att-value="state.form.vendor" t-on-input="onVendorInput"/>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Cost <span class="sf-form-unit">(₹)</span> <span class="sf-tk-required">*</span></label>
                <input type="number" class="sf-form-input" min="0" step="0.01" t-att-value="state.form.cost" t-on-input="onCostInput"/>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Notes <span class="sf-form-unit">(optional)</span></label>
                <textarea class="sf-form-input sf-form-textarea" t-on-input="onNotesInput"><t t-esc="state.form.notes"/></textarea>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Attachments <span class="sf-form-unit" t-if="state.resId">(optional)</span><span class="sf-tk-required" t-else="">*</span></label>
                <div class="sf-tk-att-row">
                    <t t-foreach="state.form.attachments" t-as="att" t-key="att.key">
                        <t t-if="this.isImage(att)">
                            <div class="sf-tk-att-thumb" t-att-class="att.pending ? 'sf-tk-att-pending' : ''" t-on-click="() => this.onViewAttachment(att)">
                                <img t-att-src="this.attachmentSrc(att)" t-att-alt="att.name"/>
                                <span class="sf-tk-att-tag" t-if="att.pending">Uploading&#8230;</span>
                            </div>
                        </t>
                        <t t-else="">
                            <div class="sf-tk-att-file" t-att-class="att.pending ? 'sf-tk-att-pending' : ''" t-on-click="() => this.onViewAttachment(att)">
                                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                                <span t-esc="att.name"/>
                                <span class="sf-tk-att-tag-inline" t-if="att.pending">Uploading&#8230;</span>
                            </div>
                        </t>
                    </t>
                    <button type="button" class="sf-tk-att-add" t-on-click="onClickAddAttachment" aria-label="Add attachment">
                        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    </button>
                </div>
                <input type="file" multiple="multiple" accept="image/*,.doc,.docx,.pdf" style="display:none;" t-ref="attFile" t-on-change="onAttachmentFileChange"/>
                <input type="file" accept="image/*" capture="environment" style="display:none;" t-ref="attCamera" t-on-change="onAttachmentFileChange"/>
                <input type="file" accept="image/*" multiple="multiple" style="display:none;" t-ref="attGallery" t-on-change="onAttachmentFileChange"/>
            </div>
        </div>

        <t t-if="state.showAttachSheet">
            <div class="sf-tk-sheet-backdrop" t-on-click="onCloseAttachSheet">
                <div class="sf-tk-sheet" t-on-click.stop="() => {}">
                    <div class="sf-tk-sheet-title">Add attachment</div>
                    <button type="button" class="sf-tk-sheet-item" t-on-click="onTakePhoto">Take photo</button>
                    <button type="button" class="sf-tk-sheet-item" t-on-click="onChooseGallery">Choose from gallery</button>
                    <button type="button" class="sf-tk-sheet-item" t-on-click="onUploadFile">Upload file (PDF / Word / image)</button>
                    <button type="button" class="sf-tk-sheet-cancel" t-on-click="onCloseAttachSheet">Cancel</button>
                </div>
            </div>
        </t>

        <t t-if="state.viewingAttachment">
            <div class="sf-tk-viewer" t-on-click="onCloseAttachmentViewer">
                <div class="sf-tk-viewer-bar" t-on-click.stop="() => {}">
                    <span class="sf-tk-viewer-name" t-esc="state.viewingAttachment.name"/>
                    <button type="button" class="sf-tk-viewer-btn" t-on-click="onRemoveViewingAttachment">Remove</button>
                    <button type="button" class="sf-tk-viewer-btn" t-on-click="onCloseAttachmentViewer">Close</button>
                </div>
                <div class="sf-tk-viewer-body" t-on-click.stop="() => {}">
                    <t t-if="this.isImage(state.viewingAttachment)">
                        <img t-att-src="this.attachmentSrc(state.viewingAttachment)" t-att-alt="state.viewingAttachment.name"/>
                    </t>
                    <t t-else="">
                        <div class="sf-tk-viewer-nofile">
                            <span t-esc="state.viewingAttachment.name"/>
                            <t t-if="!state.viewingAttachment.isNew">
                                <a class="sf-tk-viewer-open" t-att-href="'/web/content/' + state.viewingAttachment.id + '?download=true'" target="_blank">Open / download</a>
                            </t>
                            <t t-else=""><span class="sf-tk-viewer-hint"><t t-if="state.viewingAttachment.pending">Still uploading. It will be attached automatically.</t><t t-else="">Preview is available after saving.</t></span></t>
                        </div>
                    </t>
                </div>
            </div>
        </t>
    </t>

</div>`;

    setup() {
        this.orm = useService("orm");
        this.notification = useService("notification");
        this.uploadQueue = useService("sf_upload_queue");
        /* Reload the list when a background upload finishes, so the new
           attachment (paperclip, thumbnails) shows without a manual refresh. */
        this.upState = useState(this.uploadQueue.state);
        useEffect(
            (tick) => {
                if (this._lastUploadTick !== undefined && tick !== this._lastUploadTick && this.state.view === "list") {
                    this._loadRecords();
                }
                this._lastUploadTick = tick;
            },
            () => [this.upState.doneTick]
        );
        this.state = useState({
            view: "list",
            resId: null,
            editRef: "",
            loading: true,
            saving: false,
            records: [],
            tankers: [],
            form: this._emptyForm(),
            showAttachSheet: false,
            viewingAttachment: null,
        });
        this.attFileRef = useRef("attFile");
        this.attCameraRef = useRef("attCamera");
        this.attGalleryRef = useRef("attGallery");
        onWillStart(async () => {
            await Promise.all([this._loadRecords(), this._loadTankers()]);
        });
    }

    _emptyForm() {
        return { tanker_id: null, date_local: toDatetimeLocal(null), quantity_before_refill: 0, quantity: 0, vendor: "", cost: 0, notes: "", attachments: [], is_full_refill: true, balance_quantity: 0 };
    }

    fmtL(n)    { return fmtL(n); }
    fmtCost(n) { return fmtCost(n); }
    fmtDate(dt){ return fmtDate(dt); }

    /** Tanker accuracy of a full-tank refill = quantity delivered / balance space it had to fill.
        Same as delivered / (delivered + gap). Only full-tank refills with a recorded balance can be
        judged; the rest show a dash. A refill that is short by any gap never reads 100 %. */
    tankerAccuracy(r) {
        if (!r.is_full_refill || !(r.balance_quantity > 0)) return null;
        const pct = Math.max(0, Math.min(100, (r.quantity / r.balance_quantity) * 100));
        const shown = (r.gap_quantity > 0 && Math.round(pct) >= 100) ? 99 : Math.round(pct);
        return shown + " %";
    }

    get previewGap() {
        const f = this.state.form;
        return f.is_full_refill ? Math.max((f.balance_quantity || 0) - (f.quantity || 0), 0) : 0;
    }
    get previewAfter() {
        const f = this.state.form;
        if (f.is_full_refill) return (f.quantity_before_refill || 0) + (f.balance_quantity || 0);
        return (f.quantity_before_refill || 0) + (f.quantity || 0);
    }
    get overBalance() {
        const f = this.state.form;
        return (f.balance_quantity || 0) > 0 && (f.quantity || 0) > (f.balance_quantity || 0) + 1e-6;
    }
    onFullToggle(e) { this.state.form.is_full_refill = e.target.checked; }

    async _loadRecords() {
        this.state.loading = true;
        this.state.records = await this.orm.searchRead(
            "simply.fleet.tanker.refill", [],
            ["id","name","tanker_id","date","quantity_before_refill","quantity","quantity_after_refill","vendor","cost","notes","attachment_ids","is_full_refill","balance_quantity","gap_quantity"],
            { order: "date desc", limit: 100 }
        );
        this.state.loading = false;
    }

    async _loadTankers() {
        this.state.tankers = await this.orm.searchRead(
            "simply.fleet.diesel.tanker", [["active","=",true]],
            ["id","name","current_fuel_level","capacity"], {}
        );
    }

    onNew() {
        this.state.form = this._emptyForm();
        const tk = pickDefaultTanker(this.state.tankers);
        if (tk) {
            this.state.form.tanker_id = tk.id;
            this.state.form.quantity_before_refill = tk.current_fuel_level;
            this.state.form.balance_quantity = Math.max((tk.capacity || 0) - (tk.current_fuel_level || 0), 0);
        }
        this.state.resId = null;
        this.state.editRef = "";
        this.state.view = "form";
    }

    async onEdit(r) {
        let attachments = [];
        if (r.attachment_ids && r.attachment_ids.length) {
            const recs = await this.orm.read("ir.attachment", r.attachment_ids, ["name", "mimetype"]);
            attachments = recs.map(a => ({ key: "a" + (_attSeq++), id: a.id, name: a.name, mimetype: a.mimetype || "", isNew: false }));
        }
        this._origAttIds = attachments.map(x => x.id);
        /* Files saved in this browser but still uploading show right away. */
        try {
            const pend = await this.uploadQueue.getPending("simply.fleet.tanker.refill", r.id);
            for (const pf of pend) {
                attachments.push({ key: "a" + (_attSeq++), id: false, name: pf.name, data: pf.data, mimetype: pf.mimetype, isNew: false, pending: true });
            }
        } catch (e) { /* queue unavailable */ }
        this.state.form = {
            tanker_id: r.tanker_id ? r.tanker_id[0] : null,
            date_local: toDatetimeLocal(r.date),
            quantity_before_refill: r.quantity_before_refill,
            quantity: r.quantity,
            vendor: r.vendor || "",
            cost: r.cost || 0,
            notes: r.notes || "",
            attachments,
            is_full_refill: !!r.is_full_refill,
            balance_quantity: r.balance_quantity || 0,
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
            if (tk) {
                this.state.form.quantity_before_refill = tk.current_fuel_level;
                this.state.form.balance_quantity = Math.max((tk.capacity || 0) - (tk.current_fuel_level || 0), 0);
            }
        }
    }
    onDateChange(e)   { this.state.form.date_local = e.target.value; }
    onBeforeInput(e)  { this.state.form.quantity_before_refill = parseFloat(e.target.value) || 0; }
    onQtyInput(e)     { this.state.form.quantity = parseFloat(e.target.value) || 0; }
    onVendorInput(e)  { this.state.form.vendor = e.target.value; }
    onCostInput(e)    { this.state.form.cost = parseFloat(e.target.value) || 0; }
    onNotesInput(e)   { this.state.form.notes = e.target.value; }

    pendingCount(id) { return (this.upState.pending || {})["simply.fleet.tanker.refill:" + id] || 0; }

    /* ── attachments (photo / gallery / file) ── */
    isImage(att)        { return (att.mimetype || "").startsWith("image/"); }
    attachmentSrc(att)  { return (att.isNew || att.pending) ? att.data : `/web/image/${att.id}`; }
    onClickAddAttachment()  { this.state.showAttachSheet = true; }
    onCloseAttachSheet()    { this.state.showAttachSheet = false; }
    onTakePhoto()      { this.state.showAttachSheet = false; if (this.attCameraRef.el) this.attCameraRef.el.click(); }
    onChooseGallery()  { this.state.showAttachSheet = false; if (this.attGalleryRef.el) this.attGalleryRef.el.click(); }
    onUploadFile()     { this.state.showAttachSheet = false; if (this.attFileRef.el) this.attFileRef.el.click(); }
    onAttachmentFileChange(ev) {
        const files = ev.target.files;
        if (files && files.length) {
            Array.from(files).forEach(file => {
                const reader = new FileReader();
                reader.onload = () => {
                    this.state.form.attachments.push({
                        key: "a" + (_attSeq++), id: false, name: file.name,
                        mimetype: file.type || "", data: reader.result, isNew: true,
                    });
                };
                reader.readAsDataURL(file);
            });
        }
        ev.target.value = "";
    }
    onViewAttachment(att)        { this.state.viewingAttachment = att; }
    onCloseAttachmentViewer()    { this.state.viewingAttachment = null; }
    onRemoveViewingAttachment() {
        const att = this.state.viewingAttachment;
        if (att) {
            const i = this.state.form.attachments.findIndex(a => a.key === att.key);
            if (i !== -1) {
                if (att.pending && this.state.resId) {
                    this.uploadQueue.removePending("simply.fleet.tanker.refill", this.state.resId, att.name);
                }
                this.state.form.attachments.splice(i, 1);
            }
        }
        this.state.viewingAttachment = null;
    }

    async onSave() {
        const f = this.state.form;
        if (!f.tanker_id)          { this.notification.add("Please select a tanker.", { type: "warning" }); return; }
        if (!f.quantity || f.quantity <= 0) { this.notification.add("Please enter a valid refill quantity.", { type: "warning" }); return; }
        if (!(f.vendor || "").trim()) { this.notification.add("Please enter the vendor.", { type: "warning" }); return; }
        if (!(parseFloat(f.cost) > 0)) { this.notification.add("Please enter the cost (amount paid).", { type: "warning" }); return; }
        if (this.overBalance) { this.notification.add("The refill quantity cannot be more than the balance left to fill (" + this.fmtL(f.balance_quantity) + ").", { type: "warning" }); return; }
        if (!this.state.resId && !(f.attachments && f.attachments.length)) {
            this.notification.add("Please add at least one attachment (bill / receipt) for the refill.", { type: "warning" });
            return;
        }

        this.state.saving = true;
        try {
            const payload = {
                tanker_id: f.tanker_id,
                date: fromDatetimeLocal(f.date_local),
                quantity_before_refill: f.quantity_before_refill,
                quantity: f.quantity,
                is_full_refill: !!f.is_full_refill,
                vendor: f.vendor || false,
                cost: f.cost || 0,
                notes: f.notes || false,
            };
            let resId = this.state.resId;
            const isNew = !resId;
            if (resId) {
                await this.orm.write("simply.fleet.tanker.refill", [resId], payload);
            } else {
                const created = await this.orm.create("simply.fleet.tanker.refill", [payload]);
                resId = created[0];
            }
            const atts = f.attachments || [];
            const newFiles = atts.filter(x => x.isNew);
            const keptIds = atts.filter(x => !x.isNew && !x.pending).map(x => x.id);
            /* Attachments removed while editing: unlink them now (quick). */
            const removedIds = (this._origAttIds || []).filter(id => !keptIds.includes(id));
            if (removedIds.length && !isNew) {
                await this.orm.write("simply.fleet.tanker.refill", [resId], {
                    attachment_ids: removedIds.map(id => [3, id]),
                });
            }
            /* New files are kept safely in the browser and uploaded in the
               background, so the refill is saved now and a refresh or a slow
               network can no longer lose the attachment. */
            if (newFiles.length) {
                await this.uploadQueue.enqueue({
                    model: "simply.fleet.tanker.refill",
                    resId,
                    files: newFiles,
                    label: "refill #" + resId,
                });
            }
            this.notification.add((isNew ? "Refill log created." : "Refill log updated.") + (newFiles.length ? " Attachments are uploading in the background." : ""), { type: "success" });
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
            <div class="sf-tk-panel">
            <div class="sf-log-grid sf-tk-cards">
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
            <div class="sf-tk-tablewrap">
                <table class="sf-tk-table">
                    <thead>
                        <tr>
                            <th>Ref</th><th>Date</th><th>Vehicle</th><th>Tanker</th>
                            <th class="sf-tk-num">Dispensed</th><th class="sf-tk-num">Odometer</th>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-foreach="state.records" t-as="r" t-key="r.id">
                            <tr t-on-click="() => this.onEdit(r)">
                                <td class="sf-tk-ref"><t t-esc="r.name"/></td>
                                <td><t t-esc="this.fmtDate(r.date)"/></td>
                                <td><strong><t t-esc="r.vehicle_id ? r.vehicle_id[1] : '—'"/></strong></td>
                                <td><t t-esc="r.tanker_id ? r.tanker_id[1] : '—'"/></td>
                                <td class="sf-tk-num sf-tk-minus"><t t-esc="this.fmtL(r.quantity)"/></td>
                                <td class="sf-tk-num"><t t-esc="this.fmtKm(r.odometer)"/></td>
                            </tr>
                        </t>
                    </tbody>
                </table>
            </div>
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
        const tk = pickDefaultTanker(this.state.tankers);
        if (tk) this.state.form.tanker_id = tk.id;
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
