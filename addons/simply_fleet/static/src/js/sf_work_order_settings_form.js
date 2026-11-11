/** @odoo-module **/

import { Component, useState, onWillStart, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

class SfWorkOrderSettingsFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_work_order_settings_form_root">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Work Order Settings</span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-save-btn" t-on-click="onSave">Save</button>
        </div>
    </div>

    <t t-if="state.loading">
        <div class="sf-card sf-form-card">
            <div class="sf-loading">Loading&#8230;</div>
        </div>
    </t>
    <t t-else="">
        <div class="sf-card sf-form-card" style="padding:24px;">
            <div class="sf-form-section-title" style="margin:0 0 4px 0;padding-top:0;border-top:none;">Time Tracking</div>
            <div class="sf-wo-settings-desc">Choose how technicians track time on tasks. This applies to all work orders across your organization.</div>

            <div class="sf-wo-settings-grid">
                <div t-attf-class="sf-wo-option-card {{ state.mode === 'timer' ? 'sf-wo-option-card-active' : '' }}" t-on-click="() => this.onSelectMode('timer')">
                    <div class="sf-wo-option-radio"><t t-if="state.mode === 'timer'"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></t></div>
                    <div class="sf-wo-preview">
                        <div class="sf-wo-preview-row">
                            <span class="sf-wo-preview-task">Oil Change</span>
                            <span class="sf-wo-preview-timer">&#9679; 42m</span>
                        </div>
                        <div class="sf-wo-preview-btns">
                            <button type="button" class="sf-wo-preview-btn-pause" disabled="disabled">&#9632; Pause</button>
                            <button type="button" class="sf-wo-preview-btn-complete" disabled="disabled">&#10003; Complete</button>
                        </div>
                    </div>
                    <div class="sf-wo-option-title">Timer Mode</div>
                    <div class="sf-wo-option-desc">Technicians use Start, Pause, and Complete buttons to track task time automatically.</div>
                    <ul class="sf-wo-option-list">
                        <li>Accurate, auto-tracked time</li>
                        <li>Activity log per task</li>
                        <li>Recommended for shop floors</li>
                    </ul>
                </div>

                <div t-attf-class="sf-wo-option-card {{ state.mode === 'manual' ? 'sf-wo-option-card-active' : '' }}" t-on-click="() => this.onSelectMode('manual')">
                    <div class="sf-wo-option-radio"><t t-if="state.mode === 'manual'"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></t></div>
                    <div class="sf-wo-preview">
                        <div class="sf-wo-preview-row">
                            <span class="sf-wo-preview-task">Oil Change</span>
                            <span class="sf-wo-preview-est">Est. 1h</span>
                        </div>
                        <div class="sf-wo-preview-manual-row">
                            <span class="sf-wo-preview-manual-label">Time Spent:</span>
                            <span class="sf-wo-preview-manual-sel">2h</span>
                            <span class="sf-wo-preview-manual-sel">30m</span>
                        </div>
                    </div>
                    <div class="sf-wo-option-title">Manual Entry</div>
                    <div class="sf-wo-option-desc">Technicians enter their labor time manually after completing each task.</div>
                    <ul class="sf-wo-option-list">
                        <li>Less interaction during work</li>
                        <li>Faster for short tasks</li>
                        <li>Good for trusted teams</li>
                    </ul>
                </div>
            </div>
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.notification = useService("notification");
        this.state = useState({
            loading: true,
            settingsId: null,
            mode: "timer",
        });
        onWillStart(async () => { await this._load(); });
    }

    async _load() {
        this.state.loading = true;
        const settingsId = await this.orm.call("simply.fleet.work.order.settings", "get_settings_id", []);
        const [rec] = await this.orm.read("simply.fleet.work.order.settings", [settingsId], ["time_tracking_mode"]);
        this.state.settingsId = settingsId;
        this.state.mode = rec.time_tracking_mode || "timer";
        this.state.loading = false;
    }

    onSelectMode(mode) {
        this.state.mode = mode;
    }

    async onSave() {
        await this.orm.write("simply.fleet.work.order.settings", [this.state.settingsId], {
            time_tracking_mode: this.state.mode,
        });
        this.notification.add("Work Order Settings saved", { type: "success", sticky: false });
    }
}

registry.category("actions").add("sf_work_order_settings_form", SfWorkOrderSettingsFormView);
