/** @odoo-module **/
// "Import Vehicles into Simply Fleet" wizard: Upload File -> Map Columns -> Import File.
// Nothing is written until the explicit Import button on step 3 (dry run runs first).
// Styles (.sf-vimp-*) live in sf_vehicles_list_original.css (outside the media query).
import { Component, useState, useRef, useExternalListener, xml } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";

const MODEL = "simply.fleet.vehicle";
const SAMPLE_URL = "/simply_fleet/static/src/data/sf_vehicle_import_sample.csv";
const MAX_BYTES = 2 * 1024 * 1024;
const STEPS = ["Upload File", "Map Columns", "Import File"];

function errorMessage(e) {
    return (
        (e && e.data && e.data.message) ||
        (e && e.message && typeof e.message === "string" && e.message) ||
        "Something went wrong. Please try again."
    );
}

export class SfVehicleImportDialog extends Component {
    static props = {
        onClose: { type: Function },
        onImported: { type: Function, optional: true },
    };
    static template = xml`
<div class="sf-confirm-overlay sf-vimp-overlay" t-on-click="onBackdrop">
  <div class="sf-vimp-dialog" t-on-click.stop="() => {}">
    <div class="sf-vimp-hdr">
        <span class="sf-vimp-title">Import Vehicles into Simply Fleet</span>
        <span class="sf-vimp-x" t-on-click="onCancel">&#10005;</span>
    </div>

    <div class="sf-vimp-stepper">
        <t t-foreach="steps" t-as="s" t-key="s_index">
            <div t-att-class="'sf-vimp-step' + (state.step === s_index + 1 ? ' sf-vimp-step-active' : '') + (state.step > s_index + 1 ? ' sf-vimp-step-done' : '')">
                <span class="sf-vimp-step-num"><t t-esc="s_index + 1"/></span>
                <span class="sf-vimp-step-label"><t t-esc="s"/></span>
            </div>
            <div t-if="s_index &lt; steps.length - 1" class="sf-vimp-step-line"/>
        </t>
    </div>

    <div class="sf-vimp-error" t-if="state.error"><t t-esc="state.error"/></div>

    <div class="sf-vimp-body">
        <!-- STEP 1 -->
        <t t-if="state.step === 1">
            <div t-att-class="'sf-vimp-drop' + (state.dragOver ? ' sf-vimp-drop-over' : '')"
                 t-on-click="onPickFile"
                 t-on-dragover.prevent="() => { this.state.dragOver = true; }"
                 t-on-dragleave="() => { this.state.dragOver = false; }"
                 t-on-drop.prevent="onDrop">
                <div class="sf-vimp-drop-icon"><i class="fa fa-cloud-upload"/></div>
                <div class="sf-vimp-drop-text" t-if="!state.filename">Drag and drop a CSV file here, or click to browse</div>
                <div class="sf-vimp-drop-text" t-else=""><b><t t-esc="state.filename"/></b></div>
                <div class="sf-vimp-drop-hint">CSV only, up to 2 MB</div>
                <div class="sf-vimp-drop-hint" t-if="state.loading">Reading file...</div>
            </div>
            <input type="file" accept=".csv,text/csv" t-ref="fileInput" style="display:none" t-on-change="onFileChange"/>
            <div class="sf-vimp-sample">
                Need a template? <a t-att-href="sampleUrl" download="sf_vehicle_import_sample.csv">download sample file here</a>
            </div>
        </t>

        <!-- STEP 2 -->
        <t t-if="state.step === 2 and state.preview">
            <div class="sf-vimp-hint"><t t-esc="state.preview.row_count"/> row(s) found. Match each Simply Fleet field to a column in your file.</div>
            <div class="sf-vimp-map">
                <t t-foreach="state.preview.targets" t-as="t" t-key="t.key">
                    <div class="sf-vimp-map-row">
                        <label class="sf-vimp-map-label">
                            <t t-esc="t.label"/><span t-if="t.required" class="sf-vimp-req"> *</span>
                        </label>
                        <select class="sf-vimp-select" t-on-change="(ev) => this.onMap(t.key, ev)">
                            <option value="" t-att-selected="state.mapping[t.key] === null">Do not import</option>
                            <t t-foreach="state.preview.headers" t-as="h" t-key="h_index">
                                <option t-att-value="h_index" t-att-selected="state.mapping[t.key] === h_index"><t t-esc="h || ('(column ' + (h_index + 1) + ')')"/></option>
                            </t>
                        </select>
                    </div>
                </t>
            </div>
            <div class="sf-vimp-error sf-vimp-inline" t-if="missingRequired.length">
                Map the required field(s): <t t-esc="missingRequired.join(', ')"/>
            </div>
        </t>

        <!-- STEP 3 -->
        <t t-if="state.step === 3">
            <div class="sf-vimp-hint" t-if="state.loading">Checking file...</div>
            <t t-if="state.result">
                <div t-att-class="'sf-vimp-summary ' + (state.result.ok ? 'sf-vimp-summary-ok' : 'sf-vimp-summary-bad')">
                    <t t-if="state.result.ok">
                        <b><t t-esc="okRows"/></b> vehicle(s) are ready to import. Nothing has been saved yet.
                    </t>
                    <t t-else="">
                        <b><t t-esc="state.result.rows.length"/></b> row(s) have errors. Fix the file and upload it again; nothing will be imported until all rows are valid.
                    </t>
                </div>
                <div class="sf-vimp-will" t-if="willCreateTypes.length">
                    Vehicle types that will be created: <b><t t-esc="willCreateTypes.join(', ')"/></b>
                </div>
                <div class="sf-vimp-will" t-if="willCreateGroups.length">
                    Groups that will be created: <b><t t-esc="willCreateGroups.join(', ')"/></b>
                </div>
                <div class="sf-vimp-errors" t-if="state.result.rows.length">
                    <t t-foreach="state.result.rows" t-as="r" t-key="r_index">
                        <div class="sf-vimp-err-row">
                            <span class="sf-vimp-err-line">Line <t t-esc="r.line"/>:</span>
                            <span><t t-esc="(r.errors || []).join('; ')"/></span>
                        </div>
                    </t>
                </div>
            </t>
        </t>
    </div>

    <div class="sf-vimp-footer">
        <button type="button" class="sf-vimp-btn sf-vimp-btn-cancel" t-on-click="onCancel" t-att-disabled="state.loading">Cancel</button>
        <span style="flex:1"/>
        <button type="button" class="sf-vimp-btn sf-vimp-btn-back" t-if="state.step &gt; 1" t-on-click="onBack" t-att-disabled="state.loading">Back</button>
        <button type="button" class="sf-vimp-btn sf-vimp-btn-primary" t-if="state.step === 1"
                t-on-click="onNextFromUpload" t-att-disabled="!state.fileB64 || state.loading">Next</button>
        <button type="button" class="sf-vimp-btn sf-vimp-btn-primary" t-if="state.step === 2"
                t-on-click="onNextFromMap" t-att-disabled="missingRequired.length or state.loading">Next</button>
        <button type="button" class="sf-vimp-btn sf-vimp-btn-primary" t-if="state.step === 3"
                t-on-click="onImport" t-att-disabled="!(state.result and state.result.ok) or state.loading">Import</button>
    </div>
  </div>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.notification = useService("notification");
        this.fileInput = useRef("fileInput");
        this.steps = STEPS;
        this.sampleUrl = SAMPLE_URL;
        this.state = useState({
            step: 1,
            filename: "",
            fileB64: "",
            preview: null,
            mapping: {},
            result: null,
            loading: false,
            dragOver: false,
            error: "",
        });
        useExternalListener(window, "keydown", (ev) => {
            if (ev.key === "Escape" && !this.state.loading) {
                this.props.onClose();
            }
        });
    }

    // ---- derived -------------------------------------------------
    get missingRequired() {
        const p = this.state.preview;
        if (!p) return [];
        return p.targets.filter((t) => t.required && this.state.mapping[t.key] === null).map((t) => t.label);
    }
    get okRows() {
        const r = this.state.result;
        if (!r) return 0;
        const total = (this.state.preview && this.state.preview.row_count) || 0;
        return Math.max(0, total - (r.rows ? r.rows.length : 0));
    }
    get willCreateTypes() {
        const w = this.state.result && this.state.result.will_create;
        return (w && w.vehicle_types) || [];
    }
    get willCreateGroups() {
        const w = this.state.result && this.state.result.will_create;
        return (w && w.groups) || [];
    }

    // ---- step 1 --------------------------------------------------
    onPickFile() {
        if (this.fileInput.el) this.fileInput.el.click();
    }
    onFileChange(ev) {
        const f = ev.target.files && ev.target.files[0];
        if (f) this.readFile(f);
        ev.target.value = "";
    }
    onDrop(ev) {
        this.state.dragOver = false;
        const f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
        if (f) this.readFile(f);
    }
    readFile(file) {
        this.state.error = "";
        if (!/\.csv$/i.test(file.name)) {
            this.state.error = "Only CSV files (.csv) can be imported.";
            return;
        }
        if (file.size > MAX_BYTES) {
            this.state.error = "The file is larger than 2 MB. Please split it and try again.";
            return;
        }
        this.state.loading = true;
        const reader = new FileReader();
        reader.onload = () => {
            const res = String(reader.result || "");
            this.state.fileB64 = res.includes(",") ? res.split(",")[1] : res;
            this.state.filename = file.name;
            this.state.loading = false;
        };
        reader.onerror = () => {
            this.state.loading = false;
            this.state.error = "The file could not be read.";
        };
        reader.readAsDataURL(file);
    }
    async onNextFromUpload() {
        if (!this.state.fileB64) return;
        this.state.error = "";
        this.state.loading = true;
        try {
            const preview = await this.orm.call(MODEL, "sf_vehicle_import_preview", [
                this.state.fileB64,
                this.state.filename,
            ]);
            this.state.preview = preview;
            const mapping = {};
            const suggested = preview.suggested_mapping || {};
            for (const t of preview.targets || []) {
                const idx = suggested[t.key];
                mapping[t.key] =
                    Number.isInteger(idx) && idx >= 0 && idx < (preview.headers || []).length ? idx : null;
            }
            this.state.mapping = mapping;
            this.state.step = 2;
        } catch (e) {
            this.state.error = errorMessage(e);
        } finally {
            this.state.loading = false;
        }
    }

    // ---- step 2 --------------------------------------------------
    onMap(key, ev) {
        const v = ev.target.value;
        this.state.mapping[key] = v === "" ? null : parseInt(v, 10);
    }
    cleanMapping() {
        const out = {};
        for (const [k, v] of Object.entries(this.state.mapping)) {
            if (Number.isInteger(v)) out[k] = v;
        }
        return out;
    }
    async onNextFromMap() {
        if (this.missingRequired.length) return;
        this.state.error = "";
        this.state.result = null;
        this.state.step = 3;
        this.state.loading = true;
        try {
            this.state.result = await this.orm.call(MODEL, "sf_vehicle_import_run", [
                this.state.fileB64,
                this.state.filename,
                this.cleanMapping(),
                true,
            ]);
        } catch (e) {
            this.state.error = errorMessage(e);
        } finally {
            this.state.loading = false;
        }
    }

    // ---- step 3 --------------------------------------------------
    async onImport() {
        if (!(this.state.result && this.state.result.ok) || this.state.loading) return;
        this.state.error = "";
        this.state.loading = true;
        try {
            const result = await this.orm.call(MODEL, "sf_vehicle_import_run", [
                this.state.fileB64,
                this.state.filename,
                this.cleanMapping(),
                false,
            ]);
            if (result && result.ok) {
                this.notification.add(`${result.created_count} vehicle(s) imported.`, { type: "success" });
                if (this.props.onImported) this.props.onImported(result);
                this.props.onClose();
            } else {
                // Server found problems on the real run: show them, nothing was written.
                this.state.result = result;
            }
        } catch (e) {
            this.state.error = errorMessage(e);
        } finally {
            this.state.loading = false;
        }
    }

    // ---- navigation ----------------------------------------------
    onBack() {
        if (this.state.loading) return;
        this.state.error = "";
        if (this.state.step === 3) this.state.result = null;
        this.state.step = Math.max(1, this.state.step - 1);
    }
    onCancel() {
        if (this.state.loading) return;
        this.props.onClose();
    }
    onBackdrop() {
        this.onCancel();
    }
}
