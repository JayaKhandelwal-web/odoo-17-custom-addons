/** @odoo-module **/

import { Component, useState, onWillStart, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Setup > Notification Settings — a single global settings record
   (simply.fleet.notification.settings), fetched/created via
   get_settings_id() so there's always exactly one row (same singleton
   pattern as sf_operator_settings_form.js). Each section below is a
   many2many "Send notifications to" recipient picker rendered with the
   shared checkbox-dropdown pattern already used elsewhere (e.g.
   sf_maintenance_reminders_shell.js status filter). */

class SfNotificationSettingsFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_notification_settings_form_root">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Notification Settings</span>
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
        <div class="sf-settings-scroll">
        <!-- Reminder Notifications -->
        <div class="sf-card" style="padding:20px;margin-bottom:16px;">
            <div style="display:flex;gap:14px;">
                <div style="width:36px;height:36px;border-radius:8px;background:#EAF2FF;color:#0d6efd;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
                </div>
                <div style="flex:1;min-width:0;">
                    <div style="font-size:15px;font-weight:600;color:#112b3c;">Reminder Notifications</div>
                    <div style="font-size:13px;color:#6b7280;margin-top:4px;line-height:1.5;">Recipients who will be notified for all Maintenance Reminders, Vehicle Renewals and User Renewals. Additional recipients can be added to individual reminders.</div>

                    <div style="margin-top:14px;">
                        <label class="sf-form-label">Send notifications to</label>
                        <div class="sf-dd-wrap">
                            <button type="button" class="sf-form-select sf-dd-toggle sf-notif-recipient-toggle" style="width:100%;" t-on-click="(ev) => this.onToggleDd(ev, 'reminder_user_ids')">
                                <span t-att-style="this.state.form.reminder_user_ids.length ? '' : 'color:#9ca3af;'"><t t-esc="this.labelFor('reminder_user_ids')"/></span>
                            </button>
                            <t t-if="state.openDd === 'reminder_user_ids'">
                                <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                    <div class="sf-dd-search">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                        <input type="text" t-att-value="state.searchText" t-on-input="onSearchInput" placeholder="Search" autofocus="autofocus"/>
                                    </div>
                                    <div class="sf-dd-list">
                                        <t t-if="filteredUsers.length === 0">
                                            <div class="sf-dd-empty">No users found</div>
                                        </t>
                                        <t t-foreach="filteredUsers" t-as="u" t-key="u.id">
                                            <label class="sf-dd-item sf-dd-check-item">
                                                <input type="checkbox" t-att-checked="state.form.reminder_user_ids.includes(u.id)" t-on-change="() => this.onToggleUser('reminder_user_ids', u.id)"/>
                                                <span><t t-esc="u.name"/></span>
                                            </label>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- Inspection Schedule Notifications -->
        <div class="sf-card" style="padding:20px;margin-bottom:16px;">
            <div style="display:flex;gap:14px;">
                <div style="width:36px;height:36px;border-radius:8px;background:#EAF2FF;color:#0d6efd;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="13" y2="16"/></svg>
                </div>
                <div style="flex:1;min-width:0;">
                    <div style="font-size:15px;font-weight:600;color:#112b3c;">Inspection Schedule Notifications</div>
                    <div style="font-size:13px;color:#6b7280;margin-top:4px;line-height:1.5;">Recipients who will be notified for all Inspection Schedules. Additional recipients can be added to individual inspection schedules.</div>

                    <div style="margin-top:14px;">
                        <label class="sf-form-label">Send notifications to</label>
                        <div class="sf-dd-wrap">
                            <button type="button" class="sf-form-select sf-dd-toggle sf-notif-recipient-toggle" style="width:100%;" t-on-click="(ev) => this.onToggleDd(ev, 'inspection_schedule_user_ids')">
                                <span t-att-style="this.state.form.inspection_schedule_user_ids.length ? '' : 'color:#9ca3af;'"><t t-esc="this.labelFor('inspection_schedule_user_ids')"/></span>
                            </button>
                            <t t-if="state.openDd === 'inspection_schedule_user_ids'">
                                <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                    <div class="sf-dd-search">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                        <input type="text" t-att-value="state.searchText" t-on-input="onSearchInput" placeholder="Search" autofocus="autofocus"/>
                                    </div>
                                    <div class="sf-dd-list">
                                        <t t-if="filteredUsers.length === 0">
                                            <div class="sf-dd-empty">No users found</div>
                                        </t>
                                        <t t-foreach="filteredUsers" t-as="u" t-key="u.id">
                                            <label class="sf-dd-item sf-dd-check-item">
                                                <input type="checkbox" t-att-checked="state.form.inspection_schedule_user_ids.includes(u.id)" t-on-change="() => this.onToggleUser('inspection_schedule_user_ids', u.id)"/>
                                                <span><t t-esc="u.name"/></span>
                                            </label>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- Issue Notifications -->
        <div class="sf-card" style="padding:20px;margin-bottom:16px;">
            <div style="display:flex;gap:14px;">
                <div style="width:36px;height:36px;border-radius:8px;background:#EAF2FF;color:#0d6efd;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="13"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                </div>
                <div style="flex:1;min-width:0;">
                    <div style="font-size:15px;font-weight:600;color:#112b3c;">Issue Notifications</div>
                    <div style="font-size:13px;color:#6b7280;margin-top:4px;line-height:1.5;">Recipients who will be notified for all Issues created from inspections or reported manually. The reporter's manager is always notified automatically.</div>

                    <div style="margin-top:14px;">
                        <label class="sf-form-label">Send notifications to</label>
                        <div class="sf-dd-wrap">
                            <button type="button" class="sf-form-select sf-dd-toggle sf-notif-recipient-toggle" style="width:100%;" t-on-click="(ev) => this.onToggleDd(ev, 'issue_user_ids')">
                                <span t-att-style="this.state.form.issue_user_ids.length ? '' : 'color:#9ca3af;'"><t t-esc="this.labelFor('issue_user_ids')"/></span>
                            </button>
                            <t t-if="state.openDd === 'issue_user_ids'">
                                <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                    <div class="sf-dd-search">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                        <input type="text" t-att-value="state.searchText" t-on-input="onSearchInput" placeholder="Search" autofocus="autofocus"/>
                                    </div>
                                    <div class="sf-dd-list">
                                        <t t-if="filteredUsers.length === 0">
                                            <div class="sf-dd-empty">No users found</div>
                                        </t>
                                        <t t-foreach="filteredUsers" t-as="u" t-key="u.id">
                                            <label class="sf-dd-item sf-dd-check-item">
                                                <input type="checkbox" t-att-checked="state.form.issue_user_ids.includes(u.id)" t-on-change="() => this.onToggleUser('issue_user_ids', u.id)"/>
                                                <span><t t-esc="u.name"/></span>
                                            </label>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- Work Order Notifications: two recipient pickers under one card -->
        <div class="sf-card" style="padding:20px;margin-bottom:16px;">
            <div style="display:flex;gap:14px;">
                <div style="width:36px;height:36px;border-radius:8px;background:#EAF2FF;color:#0d6efd;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6v4H9z"/><path d="M9 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3"/><line x1="9" y1="12" x2="15" y2="12"/><line x1="9" y1="16" x2="13" y2="16"/></svg>
                </div>
                <div style="flex:1;min-width:0;">
                    <div style="font-size:15px;font-weight:600;color:#112b3c;">Work Order Notifications</div>
                    <div style="font-size:13px;color:#6b7280;margin-top:4px;">Recipients who will be notified for Work Order events.</div>

                    <div style="margin-top:18px;">
                        <div style="font-size:13px;font-weight:600;color:#112b3c;">When a Work Order is created</div>
                        <div style="font-size:13px;color:#6b7280;margin-top:2px;">Recipients who will be notified when a Work Order is created. The assigned technician is always notified automatically.</div>
                        <div style="margin-top:10px;">
                            <label class="sf-form-label">Send notifications to</label>
                            <div class="sf-dd-wrap">
                                <button type="button" class="sf-form-select sf-dd-toggle sf-notif-recipient-toggle" style="width:100%;" t-on-click="(ev) => this.onToggleDd(ev, 'work_order_created_user_ids')">
                                    <span t-att-style="this.state.form.work_order_created_user_ids.length ? '' : 'color:#9ca3af;'"><t t-esc="this.labelFor('work_order_created_user_ids')"/></span>
                                </button>
                                <t t-if="state.openDd === 'work_order_created_user_ids'">
                                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                        <div class="sf-dd-search">
                                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                            <input type="text" t-att-value="state.searchText" t-on-input="onSearchInput" placeholder="Search" autofocus="autofocus"/>
                                        </div>
                                        <div class="sf-dd-list">
                                            <t t-if="filteredUsers.length === 0">
                                                <div class="sf-dd-empty">No users found</div>
                                            </t>
                                            <t t-foreach="filteredUsers" t-as="u" t-key="u.id">
                                                <label class="sf-dd-item sf-dd-check-item">
                                                    <input type="checkbox" t-att-checked="state.form.work_order_created_user_ids.includes(u.id)" t-on-change="() => this.onToggleUser('work_order_created_user_ids', u.id)"/>
                                                    <span><t t-esc="u.name"/></span>
                                                </label>
                                            </t>
                                        </div>
                                    </div>
                                </t>
                            </div>
                        </div>
                    </div>

                    <hr style="border:none;border-top:1px solid #eef1f5;margin:18px 0;"/>

                    <div>
                        <div style="font-size:13px;font-weight:600;color:#112b3c;">When a Work Order is closed</div>
                        <div style="font-size:13px;color:#6b7280;margin-top:2px;">Recipients who will be notified when a Work Order is closed.</div>
                        <div style="margin-top:10px;">
                            <label class="sf-form-label">Send notifications to</label>
                            <div class="sf-dd-wrap">
                                <button type="button" class="sf-form-select sf-dd-toggle sf-notif-recipient-toggle" style="width:100%;" t-on-click="(ev) => this.onToggleDd(ev, 'work_order_closed_user_ids')">
                                    <span t-att-style="this.state.form.work_order_closed_user_ids.length ? '' : 'color:#9ca3af;'"><t t-esc="this.labelFor('work_order_closed_user_ids')"/></span>
                                </button>
                                <t t-if="state.openDd === 'work_order_closed_user_ids'">
                                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                        <div class="sf-dd-search">
                                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                            <input type="text" t-att-value="state.searchText" t-on-input="onSearchInput" placeholder="Search" autofocus="autofocus"/>
                                        </div>
                                        <div class="sf-dd-list">
                                            <t t-if="filteredUsers.length === 0">
                                                <div class="sf-dd-empty">No users found</div>
                                            </t>
                                            <t t-foreach="filteredUsers" t-as="u" t-key="u.id">
                                                <label class="sf-dd-item sf-dd-check-item">
                                                    <input type="checkbox" t-att-checked="state.form.work_order_closed_user_ids.includes(u.id)" t-on-change="() => this.onToggleUser('work_order_closed_user_ids', u.id)"/>
                                                    <span><t t-esc="u.name"/></span>
                                                </label>
                                            </t>
                                        </div>
                                    </div>
                                </t>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- Trip Schedule Notifications -->
        <div class="sf-card" style="padding:20px;margin-bottom:16px;">
            <div style="display:flex;gap:14px;">
                <div style="width:36px;height:36px;border-radius:8px;background:#EAF2FF;color:#0d6efd;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                </div>
                <div style="flex:1;min-width:0;">
                    <div style="font-size:15px;font-weight:600;color:#112b3c;">Trip Schedule Notifications</div>
                    <div style="font-size:13px;color:#6b7280;margin-top:4px;">Recipients who will be notified for all scheduled trips. The assigned driver is always notified automatically.</div>

                    <div style="margin-top:14px;">
                        <label class="sf-form-label">Send notifications to</label>
                        <div class="sf-dd-wrap">
                            <button type="button" class="sf-form-select sf-dd-toggle sf-notif-recipient-toggle" style="width:100%;" t-on-click="(ev) => this.onToggleDd(ev, 'trip_schedule_user_ids')">
                                <span t-att-style="this.state.form.trip_schedule_user_ids.length ? '' : 'color:#9ca3af;'"><t t-esc="this.labelFor('trip_schedule_user_ids')"/></span>
                            </button>
                            <t t-if="state.openDd === 'trip_schedule_user_ids'">
                                <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                    <div class="sf-dd-search">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                        <input type="text" t-att-value="state.searchText" t-on-input="onSearchInput" placeholder="Search" autofocus="autofocus"/>
                                    </div>
                                    <div class="sf-dd-list">
                                        <t t-if="filteredUsers.length === 0">
                                            <div class="sf-dd-empty">No users found</div>
                                        </t>
                                        <t t-foreach="filteredUsers" t-as="u" t-key="u.id">
                                            <label class="sf-dd-item sf-dd-check-item">
                                                <input type="checkbox" t-att-checked="state.form.trip_schedule_user_ids.includes(u.id)" t-on-change="() => this.onToggleUser('trip_schedule_user_ids', u.id)"/>
                                                <span><t t-esc="u.name"/></span>
                                            </label>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <div class="sf-card" style="padding:14px 20px;display:flex;align-items:center;gap:10px;color:#6b7280;font-size:12.5px;">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
            <span>Email notifications support up to 50 recipients per send. Push notifications have no limit.</span>
        </div>
        </div>
    </t>

    <!-- ═══════════════ SAVED CONFIRMATION MODAL ═══════════════ -->
    <t t-if="state.showSavedModal">
        <div class="sf-confirm-overlay" t-on-click="onCloseSavedModal">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseSavedModal">&#10005;</span>
                <div style="display:flex;align-items:center;gap:14px;">
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><circle cx="12" cy="12" r="10"/><polyline points="8 12 11 15 16 9"/></svg>
                    <span style="font-size:14px;color:#112b3c;font-weight:500;">Notification settings saved successfully</span>
                </div>
            </div>
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        useExternalListener(window, "click", () => { this.state.openDd = null; });

        this.state = useState({
            loading: true,
            settingsId: null,
            openDd: null,
            searchText: "",
            showSavedModal: false,
            users: [],
            form: {
                reminder_user_ids: [],
                inspection_schedule_user_ids: [],
                issue_user_ids: [],
                work_order_created_user_ids: [],
                work_order_closed_user_ids: [],
                trip_schedule_user_ids: [],
            },
        });

        onWillStart(async () => { await this._load(); });
    }

    async _load() {
        this.state.loading = true;
        try {
            const fields = Object.keys(this.state.form);
            const [id, users] = await Promise.all([
                this.orm.call("simply.fleet.notification.settings", "get_settings_id", []),
                this.orm.searchRead("res.users", [["share", "=", false]], ["id", "name"], { limit: 0 }),
            ]);
            const [rec] = await this.orm.read("simply.fleet.notification.settings", [id], fields);
            this.state.settingsId = id;
            this.state.users = users;
            fields.forEach(f => { this.state.form[f] = rec[f] || []; });
        } catch (e) { console.error("[SF Notification Settings]", e); }
        this.state.loading = false;
    }

    get filteredUsers() {
        const kw = (this.state.searchText || "").toLowerCase().trim();
        let list = this.state.users;
        if (kw) list = list.filter(u => (u.name || "").toLowerCase().includes(kw));
        return list;
    }

    labelFor(key) {
        const ids = this.state.form[key];
        if (!ids.length) return "Select users to notify...";
        const names = ids.map(id => {
            const u = this.state.users.find(x => x.id === id);
            return u ? u.name : "";
        }).filter(Boolean);
        if (names.length > 3) return `${names.slice(0, 3).join(", ")} +${names.length - 3} more`;
        return names.join(", ");
    }

    onToggleDd(ev, key) {
        if (ev) ev.stopPropagation();
        this.state.searchText = "";
        this.state.openDd = this.state.openDd === key ? null : key;
    }
    onSearchInput(ev) { this.state.searchText = ev.target.value; }
    onToggleUser(key, userId) {
        const ids = this.state.form[key];
        const idx = ids.indexOf(userId);
        if (idx === -1) ids.push(userId);
        else ids.splice(idx, 1);
    }

    async onSave() {
        const vals = {};
        Object.keys(this.state.form).forEach(f => {
            vals[f] = [[6, 0, this.state.form[f]]];
        });
        await this.orm.write("simply.fleet.notification.settings", [this.state.settingsId], vals);
        this.state.showSavedModal = true;
        setTimeout(() => { this.state.showSavedModal = false; }, 2500);
    }
    onCloseSavedModal() { this.state.showSavedModal = false; }
}

registry.category("actions").add("sf_notification_settings_form", SfNotificationSettingsFormView);
