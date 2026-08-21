/** @odoo-module **/

import { Component, useState, useRef, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Setup > Import — "Import Data into Simply Fleet" modal (UI shell only
   for now). Selecting a module reveals a file dropzone; actual CSV
   parsing/row-creation per module is a separate follow-up — this lays out
   the modal and module list matching the reference exactly first. */

const IMPORT_MODULES = [
    "Fill-ups", "Daily Mileage", "Trips", "Services", "Other Expenses",
    "Service Tasks", "Expense Tasks", "Inspection Tasks", "Maintenance Reminders",
    "Vehicle Renewals", "Inspection Forms", "Vehicles", "Users", "Groups",
    "Asset Assignment", "Parts", "Small Equipment",
];

class SfImportFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_import_form_root">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Import</span>
        </div>
    </div>

    <div class="sf-mf-overlay" t-on-click="onClose">
        <div class="sf-task-modal" style="width:640px;" t-on-click.stop="() => {}">
            <div class="sf-task-modal-hdr">
                <span>Import Data into Simply Fleet</span>
                <button class="sf-mf-close" t-on-click="onClose">&#10005;</button>
            </div>
            <div class="sf-task-modal-body" style="min-height:280px;">
                <div class="sf-form-field" style="flex-direction:row;align-items:center;gap:12px;max-width:400px;">
                    <label class="sf-form-label" style="white-space:nowrap;margin:0;">Import data for :</label>
                    <div class="sf-dd-wrap" style="width:100%;">
                        <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-on-click="onToggleModuleDd">
                            <span><t t-esc="state.selectedModule || 'Select module'"/></span>
                        </button>
                        <t t-if="state.showModuleDd">
                            <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                <div class="sf-dd-list">
                                    <t t-foreach="importModules" t-as="m" t-key="m">
                                        <div class="sf-dd-item" t-att-class="state.selectedModule === m ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectModule(m)"><t t-esc="m"/></div>
                                    </t>
                                </div>
                            </div>
                        </t>
                    </div>
                </div>

                <input type="file" accept=".csv,.xlsx,.xls" class="sf-attach-file-input" t-ref="fileInput" t-on-change="onFileChange" style="display:none;"/>
                <t t-if="state.fileName">
                    <div class="sf-log-detail-field" style="margin-top:12px;">
                        <div class="sf-log-detail-label">Selected File</div>
                        <div class="sf-log-detail-value"><t t-esc="state.fileName"/></div>
                    </div>
                </t>
            </div>
            <div class="sf-task-modal-footer">
                <button class="sf-save-btn" t-att-disabled="!state.selectedModule" t-on-click="onImport">Import</button>
            </div>
        </div>
    </div>
</div>`;

    setup() {
        this.action = useService("action");
        this.notification = useService("notification");
        this.fileInputRef = useRef("fileInput");

        this.state = useState({
            showModuleDd: false,
            selectedModule: "",
            fileName: "",
        });
    }

    get importModules() { return IMPORT_MODULES; }

    onToggleModuleDd() { this.state.showModuleDd = !this.state.showModuleDd; }
    onSelectModule(m) {
        this.state.selectedModule = m;
        this.state.showModuleDd = false;
        this.state.fileName = "";
    }

    onFileChange(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (file) this.state.fileName = file.name;
        ev.target.value = "";
    }

    async onImport() {
        if (!this.state.fileName) {
            if (this.fileInputRef.el) this.fileInputRef.el.click();
            return;
        }
        this.notification.add(
            "Importing " + this.state.selectedModule + " isn't wired up to actually create records yet — this is the import UI only for now.",
            { type: "warning", sticky: false }
        );
    }

    async onClose() {
        await this.action.doAction("simply_fleet_dashboard.action_simply_fleet_dashboard");
    }
}

registry.category("actions").add("sf_import_form", SfImportFormView);
