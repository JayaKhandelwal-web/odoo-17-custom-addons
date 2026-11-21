/** @odoo-module **/

import { Component, useState, onWillStart, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Setup > Driver/Operator Settings — a single global settings record
   (simply.fleet.operator.settings), fetched/created via get_settings_id()
   so there's always exactly one row, matching a typical Odoo singleton
   settings pattern without needing a full res.config.settings wizard. */

class SfOperatorSettingsFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_operator_settings_form_root">
    <div class="sf-hdr">
        <button type="button" class="sf-mob-back-btn sf-mob-only" t-on-click="onBack" aria-label="Back">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <div class="sf-title-wrap">
            <span class="sf-title">Driver/Operator Settings</span>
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
        <!-- ═══════════════ MOBILE: matches the reference app's Operator
             Settings screen exactly (toggle switch instead of a checkbox,
             floating-label time fields with a clock icon). ═══════════════ -->
        <div class="sf-mob-only sf-opset-mob-scroll">
            <div class="sf-eq-mob-card-title">Daily Mileage Settings</div>
            <div class="sf-opset-mob-toggle-row">
                <span>Make it mandatory for operators to enter their daily mileage everyday?</span>
                <label class="sf-toggle-switch">
                    <input type="checkbox" t-att-checked="state.form.mileage_required" t-on-change="(ev) => this.onField('mileage_required', ev.target.checked)"/>
                    <span class="sf-toggle-slider"></span>
                </label>
            </div>
            <t t-if="state.form.mileage_required">
                <div class="sf-form-field">
                    <label class="sf-form-label">Reminder time for Starting Mileage</label>
                    <input class="sf-form-input" type="time" t-att-value="state.form.start_reminder_time" t-on-change="(ev) => this.onField('start_reminder_time', ev.target.value)"/>
                    <svg class="sf-opset-mob-clock-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                </div>
                <div class="sf-form-field">
                    <label class="sf-form-label">Reminder time for Ending Mileage</label>
                    <input class="sf-form-input" type="time" t-att-value="state.form.end_reminder_time" t-on-change="(ev) => this.onField('end_reminder_time', ev.target.value)"/>
                    <svg class="sf-opset-mob-clock-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                </div>
            </t>
        </div>

        <div class="sf-card sf-form-card sf-desktop-only" style="padding:20px;">
            <div style="font-size:15px;font-weight:600;color:#112b3c;margin-bottom:16px;">Daily Mileage Settings</div>

            <label t-attf-style="display:flex;align-items:center;gap:8px;cursor:pointer;width:fit-content;color:{{ state.form.mileage_required ? '#0d6efd' : '#112b3c' }};">
                <input type="checkbox" t-att-checked="state.form.mileage_required" t-on-change="(ev) => this.onField('mileage_required', ev.target.checked)"/>
                <span>Drivers/Operators must fill in the vehicle's mileage daily</span>
            </label>

            <t t-if="state.form.mileage_required">
                <div style="margin-top:20px;display:flex;flex-direction:column;gap:16px;">
                    <div style="display:flex;align-items:center;gap:10px;">
                        <label class="sf-form-label" style="display:flex;align-items:center;gap:5px;margin:0;">
                            Remind driver/operator for starting mileage at
                            <span title="The time of day drivers/operators will be reminded to log the vehicle's starting mileage." style="display:inline-flex;color:#9ca3af;cursor:help;">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                            </span>
                        </label>
                        <input class="sf-form-input" style="width:140px;" type="time" t-att-value="state.form.start_reminder_time" t-on-change="(ev) => this.onField('start_reminder_time', ev.target.value)"/>
                    </div>
                    <div style="display:flex;align-items:center;gap:10px;">
                        <label class="sf-form-label" style="display:flex;align-items:center;gap:5px;margin:0;">
                            Remind driver/operator for ending mileage at
                            <span title="The time of day drivers/operators will be reminded to log the vehicle's ending mileage." style="display:inline-flex;color:#9ca3af;cursor:help;">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                            </span>
                        </label>
                        <input class="sf-form-input" style="width:140px;" type="time" t-att-value="state.form.end_reminder_time" t-on-change="(ev) => this.onField('end_reminder_time', ev.target.value)"/>
                    </div>
                </div>
            </t>
        </div>
    </t>

    <!-- ═══════════════ SAVED CONFIRMATION MODAL ═══════════════ -->
    <t t-if="state.showSavedModal">
        <div class="sf-confirm-overlay" t-on-click="onCloseSavedModal">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseSavedModal">&#10005;</span>
                <div style="display:flex;align-items:center;gap:14px;">
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><circle cx="12" cy="12" r="10"/><polyline points="8 12 11 15 16 9"/></svg>
                    <span style="font-size:14px;color:#112b3c;font-weight:500;">Driver/Operator settings saved successfully</span>
                </div>
            </div>
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");

        this.state = useState({
            loading: true,
            settingsId: null,
            showSavedModal: false,
            form: {
                mileage_required: false,
                start_reminder_time: "00:00",
                end_reminder_time: "00:00",
            },
        });

        onWillStart(async () => { await this._load(); });
    }

    async _load() {
        this.state.loading = true;
        try {
            const id = await this.orm.call("simply.fleet.operator.settings", "get_settings_id", []);
            const [rec] = await this.orm.read(
                "simply.fleet.operator.settings",
                [id],
                ["mileage_required", "start_reminder_time", "end_reminder_time"]
            );
            this.state.settingsId = id;
            this.state.form.mileage_required = rec.mileage_required;
            this.state.form.start_reminder_time = rec.start_reminder_time || "00:00";
            this.state.form.end_reminder_time = rec.end_reminder_time || "00:00";
        } catch (e) { console.error("[SF Operator Settings]", e); }
        this.state.loading = false;
    }

    onField(key, value) { this.state.form[key] = value; }

    async onSave() {
        const f = this.state.form;
        await this.orm.write("simply.fleet.operator.settings", [this.state.settingsId], {
            mileage_required: f.mileage_required,
            start_reminder_time: f.start_reminder_time || "00:00",
            end_reminder_time: f.end_reminder_time || "00:00",
        });
        this.state.showSavedModal = true;
        setTimeout(() => { this.state.showSavedModal = false; }, 2500);
    }
    onCloseSavedModal() { this.state.showSavedModal = false; }
    onBack() { window.history.back(); }
}

registry.category("actions").add("sf_operator_settings_form", SfOperatorSettingsFormView);
