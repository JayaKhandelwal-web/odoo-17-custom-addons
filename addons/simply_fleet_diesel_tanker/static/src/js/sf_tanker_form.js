/** @odoo-module **/
import { Component, useState, onWillStart, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const STATE_META = {
    full:   { label: "Full",      cls: "sf-tk-badge-full"   },
    medium: { label: "Medium",    cls: "sf-tk-badge-medium" },
    low:    { label: "Low Fuel",  cls: "sf-tk-badge-low"    },
    empty:  { label: "Empty",     cls: "sf-tk-badge-empty"  },
};

function fmtL(n) { return (n || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 1 }) + " L"; }
function fmtDate(dt) {
    if (!dt) return "—";
    const d = new Date(dt);
    return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}
function computeState(pct) {
    if (pct <= 0)  return "empty";
    if (pct < 25)  return "low";
    if (pct < 75)  return "medium";
    return "full";
}

class SfTankerView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page sf-tk-root" id="sf_tanker_root">

    <!-- ═══════════════════════════════════════════════════════ LIST VIEW -->
    <t t-if="state.view === 'list'">
        <div class="sf-hdr">
            <div class="sf-title-wrap">
                <span class="sf-title">Diesel Tankers</span>
            </div>
            <div class="sf-hdr-right">
                <button class="sf-save-btn" t-on-click="onNewTanker">+ New Tanker</button>
            </div>
        </div>

        <t t-if="state.loading">
            <div class="sf-card sf-form-card"><div class="sf-loading">Loading&#8230;</div></div>
        </t>
        <t t-elif="state.tankers.length === 0">
            <div class="sf-tk-empty-state">
                <div class="sf-tk-empty-icon">
                    <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" width="72" height="72">
                        <rect x="8" y="20" width="40" height="28" rx="6" fill="currentColor" opacity="0.15"/>
                        <rect x="8" y="20" width="40" height="28" rx="6" stroke="currentColor" stroke-width="2.5"/>
                        <rect x="48" y="28" width="8" height="12" rx="3" stroke="currentColor" stroke-width="2.5"/>
                        <line x1="16" y1="30" x2="16" y2="38" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                        <line x1="24" y1="28" x2="24" y2="40" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                        <line x1="32" y1="30" x2="32" y2="38" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                    </svg>
                </div>
                <div class="sf-tk-empty-title">No Tankers Yet</div>
                <div class="sf-tk-empty-sub">Add your first diesel tanker to start tracking fuel levels and dispensing logs.</div>
                <button class="sf-save-btn sf-tk-empty-btn" t-on-click="onNewTanker">+ Add Tanker</button>
            </div>
        </t>
        <t t-else="">
            <div class="sf-tk-grid">
                <t t-foreach="state.tankers" t-as="tk" t-key="tk.id">
                    <div class="sf-tk-card" t-on-click="() => this.onEditTanker(tk)">
                        <!-- header row -->
                        <div class="sf-tk-card-hdr">
                            <div class="sf-tk-card-name"><t t-esc="tk.name"/></div>
                            <span t-att-class="'sf-tk-badge ' + this.stateMeta(tk.state).cls">
                                <t t-esc="this.stateMeta(tk.state).label"/>
                            </span>
                        </div>

                        <!-- fuel gauge -->
                        <div class="sf-tk-gauge-wrap">
                            <div class="sf-tk-gauge-track">
                                <div class="sf-tk-gauge-fill" t-att-class="'sf-tk-fill-' + tk.state"
                                     t-att-style="'width:' + Math.min(100, Math.max(0, tk.fuel_percentage || 0)) + '%'"/>
                            </div>
                            <span class="sf-tk-gauge-pct"><t t-esc="Math.round(tk.fuel_percentage || 0)"/>%</span>
                        </div>

                        <!-- level numbers -->
                        <div class="sf-tk-level-row">
                            <span class="sf-tk-level-cur"><t t-esc="this.fmtL(tk.current_fuel_level)"/></span>
                            <span class="sf-tk-level-sep">/</span>
                            <span class="sf-tk-level-cap"><t t-esc="this.fmtL(tk.capacity)"/></span>
                        </div>

                        <!-- stats row -->
                        <div class="sf-tk-stats-row">
                            <div class="sf-tk-stat">
                                <span class="sf-tk-stat-lbl">Last Refill</span>
                                <span class="sf-tk-stat-val"><t t-esc="this.fmtDate(tk.last_refill_date)"/></span>
                            </div>
                            <div class="sf-tk-stat">
                                <span class="sf-tk-stat-lbl">Dispensed</span>
                                <span class="sf-tk-stat-val"><t t-esc="this.fmtL(tk.total_fuel_dispensed)"/></span>
                            </div>
                            <div class="sf-tk-stat">
                                <span class="sf-tk-stat-lbl">Total Refilled</span>
                                <span class="sf-tk-stat-val"><t t-esc="this.fmtL(tk.total_refills)"/></span>
                            </div>
                        </div>

                        <div class="sf-tk-card-edit-hint">Tap to edit</div>
                    </div>
                </t>
            </div>
        </t>
    </t>

    <!-- ═══════════════════════════════════════════════════════ FORM VIEW -->
    <t t-elif="state.view === 'form'">
        <div class="sf-hdr">
            <button class="sf-mob-back-btn" t-on-click="onBack" aria-label="Back">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
            </button>
            <div class="sf-title-wrap">
                <span class="sf-title"><t t-esc="state.resId ? 'Edit Tanker' : 'Add Tanker'"/></span>
                <t t-if="state.resId">
                    <span class="sf-tk-form-id"><t t-esc="state.editName"/></span>
                </t>
            </div>
            <div class="sf-hdr-right">
                <button class="sf-save-btn" t-att-disabled="state.saving" t-on-click="onSave">Save</button>
                <button class="sf-cancel-btn" t-on-click="onBack">Cancel</button>
            </div>
        </div>

        <div class="sf-card sf-form-card">

            <!-- Live fuel gauge preview -->
            <div class="sf-tk-preview-gauge">
                <div class="sf-tk-preview-gauge-label">
                    <span class="sf-tk-preview-state-badge" t-att-class="'sf-tk-badge sf-tk-badge-lg ' + this.stateMeta(this.previewState).cls">
                        <t t-esc="this.stateMeta(this.previewState).label"/>
                    </span>
                    <span class="sf-tk-preview-pct"><t t-esc="this.previewPct"/>%</span>
                </div>
                <div class="sf-tk-gauge-track sf-tk-gauge-track-lg">
                    <div class="sf-tk-gauge-fill" t-att-class="'sf-tk-fill-' + this.previewState"
                         t-att-style="'width:' + this.previewPct + '%; transition: width .3s'"/>
                </div>
                <div class="sf-tk-preview-levels">
                    <span><t t-esc="this.fmtL(state.form.current_fuel_level)"/> current</span>
                    <span><t t-esc="this.fmtL(state.form.capacity)"/> capacity</span>
                </div>
            </div>

            <div class="sf-form-section-divider"/>

            <!-- Capacity -->
            <div class="sf-form-field">
                <label class="sf-form-label">Total Capacity <span class="sf-form-unit">(Liters)</span></label>
                <input type="number" class="sf-form-input" min="0" step="0.01"
                       t-att-value="state.form.capacity"
                       t-on-input="onCapacityInput"/>
            </div>

            <!-- Current Fuel Level -->
            <div class="sf-form-field">
                <label class="sf-form-label">Current Fuel Level <span class="sf-form-unit">(Liters)</span></label>
                <input type="number" class="sf-form-input" min="0" step="0.01"
                       t-att-value="state.form.current_fuel_level"
                       t-on-input="onFuelLevelInput"/>
                <t t-if="state.form.capacity > 0 and state.form.current_fuel_level > state.form.capacity">
                    <span class="sf-tk-field-warn">Cannot exceed total capacity</span>
                </t>
            </div>

        </div>
    </t>

</div>`;

    setup() {
        this.orm         = useService("orm");
        this.notification = useService("notification");

        this.state = useState({
            view: "list",
            resId: null,
            editName: "",
            loading: true,
            saving: false,
            tankers: [],
            form: { capacity: 0, current_fuel_level: 0 },
        });

        onWillStart(() => this._loadTankers());
    }

    /* ── helpers ── */
    stateMeta(s)  { return STATE_META[s] || STATE_META.empty; }
    fmtL(n)       { return fmtL(n); }
    fmtDate(dt)   { return fmtDate(dt); }

    get previewPct() {
        const { capacity, current_fuel_level } = this.state.form;
        if (!capacity || capacity <= 0) return 0;
        return Math.round(Math.min(100, Math.max(0, (current_fuel_level / capacity) * 100)));
    }
    get previewState() { return computeState(this.previewPct); }

    /* ── data ── */
    async _loadTankers() {
        this.state.loading = true;
        this.state.tankers = await this.orm.searchRead(
            "simply.fleet.diesel.tanker",
            [["active", "=", true]],
            ["id", "name", "capacity", "current_fuel_level", "fuel_percentage",
             "state", "last_refill_date", "total_fuel_dispensed", "total_refills"],
            { order: "name" }
        );
        this.state.loading = false;
    }

    /* ── navigation ── */
    onNewTanker() {
        this.state.form    = { capacity: 0, current_fuel_level: 0 };
        this.state.resId   = null;
        this.state.editName = "";
        this.state.view    = "form";
    }

    onEditTanker(tk) {
        this.state.form    = { capacity: tk.capacity, current_fuel_level: tk.current_fuel_level };
        this.state.resId   = tk.id;
        this.state.editName = tk.name;
        this.state.view    = "form";
    }

    onBack() {
        this.state.view = "list";
        this._loadTankers();
    }

    /* ── input handlers ── */
    onCapacityInput(e)   { this.state.form.capacity = parseFloat(e.target.value) || 0; }
    onFuelLevelInput(e)  { this.state.form.current_fuel_level = parseFloat(e.target.value) || 0; }

    /* ── save ── */
    async onSave() {
        const f = this.state.form;

        if (!f.capacity || f.capacity <= 0) {
            this.notification.add("Please enter a valid total capacity.", { type: "warning" });
            return;
        }
        if (f.current_fuel_level < 0) {
            this.notification.add("Current fuel level cannot be negative.", { type: "warning" });
            return;
        }
        if (f.current_fuel_level > f.capacity) {
            this.notification.add("Current fuel level cannot exceed total capacity.", { type: "warning" });
            return;
        }

        this.state.saving = true;
        try {
            const payload = { capacity: f.capacity, current_fuel_level: f.current_fuel_level };
            if (this.state.resId) {
                await this.orm.write("simply.fleet.diesel.tanker", [this.state.resId], payload);
                this.notification.add("Tanker updated.", { type: "success" });
            } else {
                await this.orm.create("simply.fleet.diesel.tanker", [payload]);
                this.notification.add("Tanker created.", { type: "success" });
            }
            this.state.view = "list";
            await this._loadTankers();
        } catch (err) {
            this.notification.add("Error: " + (err.message || err), { type: "danger" });
        } finally {
            this.state.saving = false;
        }
    }
}

registry.category("actions").add("sf_tanker_shell_client", SfTankerView);
