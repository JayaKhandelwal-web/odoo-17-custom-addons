/** @odoo-module **/

import { Component, useState, xml } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";

/* Reusable 3-step CSV import wizard (Upload File -> Map Columns -> Import File),
   the same dialog the original Simply Fleet shows for Trips, Service Log and
   Service Tasks. The server does the parsing:
     previewMethod(file_b64, filename) -> {columns, fields, date_formats}
     importMethod(file_b64, filename, mapping, formats, dry_run) -> {created, errors, error_count} */
export class SfImportWizard extends Component {
    static props = {
        title: String,
        noun: String,            // plural, e.g. "service tasks"
        model: String,
        previewMethod: String,
        importMethod: String,
        sampleName: String,
        sampleCsv: String,
        dateFields: { type: Array, optional: true },
        onClose: Function,       // called with true when something was imported
    };
    static template = xml`
    <div class="sf-iw-overlay" t-on-click="close">
        <div class="sf-import-wizard" t-on-click.stop="() => {}">
            <div class="sf-iw-head">
                <span class="sf-iw-title"><t t-esc="props.title"/></span>
                <button class="sf-iw-close" t-on-click="close">&#215;</button>
            </div>
            <div class="sf-iw-steps">
                <div t-attf-class="sf-iw-step {{state.step >= 1 ? 'sf-iw-step-on' : ''}}"><span class="sf-iw-dot"/><span class="sf-iw-steplabel">Upload File</span></div>
                <div t-attf-class="sf-iw-step {{state.step >= 2 ? 'sf-iw-step-on' : ''}}"><span class="sf-iw-dot"/><span class="sf-iw-steplabel">Map Columns</span></div>
                <div t-attf-class="sf-iw-step {{state.step >= 3 ? 'sf-iw-step-on' : ''}}"><span class="sf-iw-dot"/><span class="sf-iw-steplabel">Import File</span></div>
            </div>

            <t t-if="state.step === 1">
                <div class="sf-iw-help">If you dont have a CSV file, you can download a sample file <a href="#" t-on-click.prevent="downloadSample">here</a>.</div>
                <label class="sf-iw-drop" t-on-dragover.prevent="() => {}" t-on-drop.prevent="onDrop">
                    <input type="file" accept=".csv,text/csv" style="display:none" t-on-change="onFile"/>
                    <svg width="30" height="36" viewBox="0 0 30 36" fill="none"><path d="M3 1h17l7 7v27H3z" stroke="#555" stroke-width="2" fill="#fff"/><text x="15" y="25" font-size="9" font-weight="700" text-anchor="middle" fill="#333">CSV</text></svg>
                    <div class="sf-iw-drop-text">Drag &amp; drop CSV file here</div>
                    <div class="sf-iw-drop-link">or click to select file</div>
                </label>
                <t t-if="state.busy"><div class="sf-iw-msg">Reading file&#8230;</div></t>
                <t t-if="state.error"><div class="sf-iw-msg sf-iw-err"><t t-esc="state.error"/></div></t>
            </t>

            <t t-if="state.step === 2">
                <div class="sf-iw-table-wrap">
                    <table class="sf-iw-table">
                        <thead><tr><th>CSV Column</th><th style="text-align:center">Include Column</th><th>Simply Fleet Field</th></tr></thead>
                        <tbody>
                            <t t-foreach="state.columns" t-as="c" t-key="c.index">
                                <tr>
                                    <td><div class="sf-iw-colname"><t t-esc="c.header"/></div><div class="sf-iw-colsample"><t t-esc="c.sample"/></div></td>
                                    <td style="text-align:center"><input type="checkbox" t-att-checked="c.include" t-on-change="(ev) => this.onInclude(c, ev)"/></td>
                                    <td>
                                        <div class="sf-iw-fieldcell">
                                            <select class="sf-iw-select" t-att-disabled="!c.include" t-on-change="(ev) => this.onField(c, ev)">
                                                <option value="" t-att-selected="!c.field">Not Mapped</option>
                                                <t t-foreach="state.fields" t-as="fld" t-key="fld.key">
                                                    <option t-att-value="fld.key" t-att-selected="c.field === fld.key"><t t-esc="fld.label"/></option>
                                                </t>
                                            </select>
                                            <t t-if="c.include and isDateField(c.field)">
                                                <select class="sf-iw-select" t-on-change="(ev) => this.onFormat(c, ev)">
                                                    <option value="" t-att-selected="!c.format">Select date format</option>
                                                    <t t-foreach="state.dateFormats" t-as="df" t-key="df">
                                                        <option t-att-value="df" t-att-selected="c.format === df"><t t-esc="df"/></option>
                                                    </t>
                                                </select>
                                            </t>
                                        </div>
                                    </td>
                                </tr>
                            </t>
                        </tbody>
                    </table>
                </div>
                <t t-if="state.error"><div class="sf-iw-msg sf-iw-err"><t t-esc="state.error"/></div></t>
                <div class="sf-iw-foot">
                    <button class="sf-iw-btn-back" t-on-click="back">Back</button>
                    <button class="sf-iw-btn-go" t-att-disabled="state.busy" t-on-click="confirm"><t t-esc="state.busy ? 'Importing…' : 'Import'"/></button>
                </div>
            </t>

            <t t-if="state.step === 3">
                <t t-if="state.result and state.result.created">
                    <div class="sf-iw-result sf-iw-ok">
                        <div class="sf-iw-result-big"><t t-esc="state.result.created"/> <t t-esc="props.noun"/> imported.</div>
                    </div>
                    <div class="sf-iw-foot"><span/><button class="sf-iw-btn-go" t-on-click="close">Done</button></div>
                </t>
                <t t-else="">
                    <div class="sf-iw-result sf-iw-err">
                        <div class="sf-iw-result-big">Nothing was imported.</div>
                        <div>Fix these <t t-esc="state.result ? state.result.error_count : 0"/> problem(s) in your file and try again:</div>
                        <ul>
                            <t t-foreach="(state.result and state.result.errors) or []" t-as="e" t-key="e.line">
                                <li>Line <t t-esc="e.line"/>: <t t-esc="e.message"/></li>
                            </t>
                        </ul>
                    </div>
                    <div class="sf-iw-foot"><button class="sf-iw-btn-back" t-on-click="back">Back</button><button class="sf-iw-btn-go" t-on-click="close">Close</button></div>
                </t>
            </t>
        </div>
    </div>`;

    setup() {
        this.orm = useService("orm");
        this.state = useState({
            step: 1, busy: false, error: "", fileName: "", fileB64: "",
            columns: [], fields: [], dateFormats: [], result: null,
        });
    }
    isDateField(key) { return (this.props.dateFields || []).includes(key); }
    close() { this.props.onClose(!!(this.state.result && this.state.result.created)); }
    back() { this.state.error = ""; this.state.step = this.state.step === 3 ? 2 : 1; }
    downloadSample() {
        const blob = new Blob([this.props.sampleCsv], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = this.props.sampleName;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    onDrop(ev) {
        const file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
        if (file) this._read(file);
    }
    onFile(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (file) this._read(file);
    }
    async _read(file) {
        this.state.error = "";
        this.state.busy = true;
        try {
            const b64 = await new Promise((resolve, reject) => {
                const fr = new FileReader();
                fr.onload = () => resolve(String(fr.result).split(",")[1] || "");
                fr.onerror = reject;
                fr.readAsDataURL(file);
            });
            const prev = await this.orm.call(this.props.model, this.props.previewMethod, [b64, file.name]);
            this.state.fileName = file.name;
            this.state.fileB64 = b64;
            this.state.fields = prev.fields;
            this.state.dateFormats = prev.date_formats || [];
            this.state.columns = prev.columns.map(c => ({
                ...c,
                format: this.isDateField(c.field) && /^\d{4}-\d{2}-\d{2}/.test(c.sample) ? "YYYY-MM-DD" : "",
            }));
            this.state.step = 2;
        } catch (e) {
            this.state.error = (e && e.data && e.data.message) || "The file could not be read.";
        }
        this.state.busy = false;
    }
    onInclude(col, ev) {
        col.include = ev.target.checked;
        if (!col.include) col.field = "";
    }
    onField(col, ev) {
        col.field = ev.target.value;
        col.include = !!col.field || col.include;
    }
    onFormat(col, ev) { col.format = ev.target.value; }
    async confirm() {
        const mapping = {}, formats = {};
        for (const c of this.state.columns) {
            if (c.include && c.field) {
                mapping[c.index] = c.field;
                if (c.format) formats[c.field] = c.format;
            }
        }
        for (const key of Object.values(mapping)) {
            if (this.isDateField(key) && !formats[key]) {
                const f = this.state.fields.find(x => x.key === key);
                this.state.error = "Select a date format for " + (f ? f.label : key) + ".";
                return;
            }
        }
        this.state.error = "";
        this.state.busy = true;
        try {
            this.state.result = await this.orm.call(this.props.model, this.props.importMethod,
                [this.state.fileB64, this.state.fileName, mapping, formats, false]);
            this.state.step = 3;
        } catch (e) {
            this.state.error = (e && e.data && e.data.message) || "Import failed.";
        }
        this.state.busy = false;
    }
}
