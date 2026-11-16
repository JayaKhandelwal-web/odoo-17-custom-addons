/** @odoo-module **/

import { Component, useState, useRef, useExternalListener, onWillStart, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Custom-styled Add/Edit User page (Simply Fleet reference look). Creates/
   edits res.users directly. Role assigns this module's own security groups
   (group_simply_fleet_manager / group_simply_fleet_user) or base.group_system
   for Admin; Manager is stored via the linked hr.employee record's parent_id
   (res.users has no native "manager" field), creating that employee record
   on first save if one doesn't exist yet for this user. Editing your own
   account locks Role/Manager (standard guard against self privilege
   escalation / self-lockout). Documents use simply.fleet.user.document
   (fixed License #/Expiry/Address fields, not a free-form custom-details
   system like vehicle documents — matches what the reference shows).
   Asset Assignment toggles this user's membership in each vehicle's/
   equipment's existing assigned_user_ids field — no new relation needed. */

const ROLE_OPTIONS = [
    { value: "fleet_user", label: "Driver/Operator" },
    { value: "fleet_manager", label: "Manager" },
    { value: "admin", label: "Admin" },
];

let _docSeq = 1;

class SfUserFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_user_form_root">
    <div class="sf-hdr">
        <button class="sf-mob-back-btn sf-mob-only" t-on-click="onCancel" aria-label="Back">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit User' : 'Add User'"/></span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-save-btn" t-on-click="onSave">Save</button>
            <button class="sf-cancel-btn sf-desktop-only" t-on-click="onCancel">Cancel</button>
        </div>
    </div>

    <t t-if="state.loading">
        <div class="sf-card sf-form-card">
            <div class="sf-loading">Loading&#8230;</div>
        </div>
    </t>
    <t t-else="">
        <div class="sf-card sf-form-card" id="sf_user_form_card">
            <!-- Mobile-only sub-page back bar — shown only when a mobile
                 Associations link has drilled into Documents/Asset
                 Assignment, mirroring sf_equipment_form.js's pattern. -->
            <t t-if="state.activeTab !== 'details'">
                <div class="sf-mob-only sf-eq-mob-subpage-bar" t-on-click="() => this.onSelectTab('details')">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
                    <span><t t-esc="state.activeTab === 'documents' ? 'Documents' : 'Asset Assignment'"/></span>
                </div>
            </t>

            <div class="sf-vehicle-tabs sf-desktop-only">
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'details' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('details')">User Details</button>
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'documents' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('documents')">Documents</button>
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'assets' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('assets')">Asset Assignment</button>
            </div>

            <!-- ═══════════════ MOBILE: single continuous scroll —
                 same card-sectioned pattern already validated live for
                 Equipment/Work Order. No live reference screenshot for
                 this specific screen (Add User crashes in this test
                 environment due to the real app's 3-user paywall), so
                 this follows the established architecture rather than
                 a literal capture. ═══════════════ -->
            <t t-if="state.activeTab === 'details'">
            <div class="sf-mob-only sf-eq-mob-scroll">
                <div class="sf-eq-mob-photo-row">
                    <t t-if="state.form.photoPreview">
                        <div class="sf-eq-mob-photo-circle" t-on-click="onClickPhotoZone">
                            <img t-att-src="state.form.photoPreview"/>
                        </div>
                    </t>
                    <t t-else="">
                        <div class="sf-eq-mob-photo-circle sf-eq-mob-photo-empty" t-on-click="onClickPhotoZone">
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                        </div>
                    </t>
                    <span class="sf-eq-mob-photo-label">Add Photo</span>
                </div>

                <div class="sf-eq-mob-card">
                    <div class="sf-eq-mob-card-title">User Details</div>
                    <div class="sf-form-field">
                        <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.name ? 'sf-input-invalid' : ''" type="text" placeholder="Name" t-att-value="state.form.name" t-on-input="(ev) => this.onField('name', ev.target.value)"/>
                    </div>
                    <div class="sf-form-field">
                        <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.email ? 'sf-input-invalid' : ''" type="email" placeholder="Email" t-att-value="state.form.email" t-att-disabled="!!state.resId and !state.emailEditable" t-on-input="(ev) => this.onField('email', ev.target.value)"/>
                    </div>
                    <div class="sf-eq-mob-row2">
                        <input class="sf-form-input" type="text" placeholder="Phone" t-att-value="state.form.phone" t-on-input="(ev) => this.onField('phone', ev.target.value)"/>
                        <input class="sf-form-input" type="date" placeholder="Joining Date" t-att-value="state.form.joining_date" t-on-change="(ev) => this.onField('joining_date', ev.target.value)"/>
                    </div>
                </div>

                <div class="sf-eq-mob-card">
                    <div class="sf-eq-mob-card-title">Role &amp; Access</div>
                    <div class="sf-form-field">
                        <select class="sf-form-select" t-att-disabled="state.isSelf || !state.form.active" t-on-change="(ev) => this.onField('role', ev.target.value)">
                            <t t-foreach="roleOptions" t-as="ro" t-key="ro.value">
                                <option t-att-value="ro.value" t-att-selected="state.form.role === ro.value"><t t-esc="ro.label"/></option>
                            </t>
                        </select>
                    </div>
                    <div class="sf-form-field">
                        <div class="sf-dd-wrap" style="width:100%;">
                            <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-att-disabled="state.isSelf || !state.form.active" t-on-click="() => this.onToggleDd('manager')">
                                <span><t t-esc="selectedManagerLabel"/></span>
                            </button>
                            <t t-if="state.dd.open === 'manager'">
                                <div class="sf-dd-backdrop sf-mob-only" t-on-click.stop="() => this.onToggleDd('manager')"/>
                                <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                    <div class="sf-dd-handle-wrap sf-mob-only" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                                    <div class="sf-dd-search">
                                        <input type="text" t-att-value="state.dd.search" t-on-input="onDdSearchInput" placeholder="Search Employees" autofocus="autofocus"/>
                                    </div>
                                    <div class="sf-dd-list">
                                        <div class="sf-dd-item" t-att-class="!state.form.manager_id ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectManager('')">N/A</div>
                                        <t t-foreach="filteredManagerOptions" t-as="m" t-key="m.id">
                                            <div class="sf-dd-item" t-att-class="this.isSel(m.id, state.form.manager_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectManager(m.id)"><t t-esc="m.name"/></div>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>
                    <div class="sf-eq-mob-toggle-row">
                        <span>Status: <span class="sf-eq-mob-toggle-val"><t t-esc="state.form.active ? 'Active' : 'Inactive'"/></span></span>
                        <label class="sf-toggle-switch">
                            <input type="checkbox" t-att-checked="state.form.active" t-on-change="(ev) => this.onField('active', ev.target.checked)"/>
                            <span class="sf-toggle-slider"></span>
                        </label>
                    </div>
                </div>

                <div class="sf-eq-mob-card">
                    <div class="sf-eq-mob-card-title">Address &amp; Comments</div>
                    <div class="sf-form-field">
                        <input class="sf-form-input" type="text" placeholder="Address" t-att-value="state.form.address" t-att-disabled="!state.form.active" t-on-input="(ev) => this.onField('address', ev.target.value)"/>
                    </div>
                    <div class="sf-form-field">
                        <textarea class="sf-form-input" rows="3" placeholder="Comments" t-on-input="(ev) => this.onField('comments', ev.target.value)"><t t-esc="state.form.comments"/></textarea>
                    </div>
                </div>

                <div class="sf-eq-mob-card">
                    <div class="sf-eq-mob-card-title" t-on-click="onToggleLoginCredentials" style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;">
                        Login Credentials
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" t-att-style="state.showLoginCredentials ? '' : 'transform:rotate(-90deg);'"><polyline points="6 9 12 15 18 9"/></svg>
                    </div>
                    <t t-if="state.showLoginCredentials">
                        <t t-if="!state.emailEditable">
                            <div class="sf-eq-mob-assoc-row" style="cursor:default;">
                                <span class="sf-eq-mob-assoc-label"><t t-esc="state.form.email"/></span>
                                <button type="button" class="sf-add-outline-btn" t-on-click="onChangeEmail">Change Email</button>
                            </div>
                        </t>
                        <div class="sf-form-field">
                            <input class="sf-form-input" type="password" placeholder="New Password" autocomplete="new-password" t-att-value="state.newPassword" t-on-input="(ev) => this.state.newPassword = ev.target.value"/>
                        </div>
                        <div class="sf-form-field">
                            <input class="sf-form-input" type="password" placeholder="Confirm Password" autocomplete="new-password" t-att-value="state.confirmPassword" t-on-input="(ev) => this.state.confirmPassword = ev.target.value"/>
                        </div>
                    </t>
                </div>

                <div class="sf-eq-mob-card">
                    <div class="sf-eq-mob-card-title">Associations</div>
                    <div class="sf-eq-mob-assoc-row" t-on-click="() => this.onSelectTab('documents')">
                        <span class="sf-eq-mob-assoc-label">Documents</span>
                        <span class="sf-eq-mob-assoc-link"><t t-esc="state.documents.length"/> document<t t-if="state.documents.length !== 1">s</t></span>
                    </div>
                    <div class="sf-eq-mob-assoc-row" t-on-click="() => this.onSelectTab('assets')">
                        <span class="sf-eq-mob-assoc-label">Asset Assignment</span>
                        <span class="sf-eq-mob-assoc-link"><t t-esc="state.form.assignedVehicleIds.length + state.form.assignedEquipmentIds.length"/> assigned</span>
                    </div>
                </div>
            </div>
            </t>

            <div class="sf-vehicle-form-body">

            <!-- ═══════════════ USER DETAILS TAB (desktop only —
                 mobile's version is the sf-eq-mob-scroll block above) ═══ -->
            <t t-if="state.activeTab === 'details'">
                <div style="max-width:800px;" class="sf-desktop-only">
                <div class="sf-vehicle-details-row">
                    <div class="sf-vehicle-details-col sf-vehicle-details-col-primary">
                      <div class="sf-vehicle-photo-row">
                        <div class="sf-photo-block">
                            <t t-if="state.form.photoPreview">
                                <div class="sf-photo-upload-circle">
                                    <div class="sf-doc-preview-imgwrap" style="border-radius:50%;">
                                        <img t-att-src="state.form.photoPreview"/>
                                        <div class="sf-doc-preview-overlay">
                                            <button type="button" class="sf-doc-preview-overlay-btn" title="View" t-on-click.stop="onOpenPhotoViewer">
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>
                                            </button>
                                            <button type="button" class="sf-doc-preview-overlay-btn" title="Remove" t-on-click.stop="onClearPhoto">
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="9" y1="9" x2="15" y2="15"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                                <button type="button" class="sf-add-outline-btn" style="margin-top:8px;" t-on-click="onClickPhotoZone">Change</button>
                            </t>
                            <t t-else="">
                                <div class="sf-photo-upload-circle" t-on-click="onClickPhotoZone">
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                    <span class="sf-photo-upload-label">Upload Photo</span>
                                </div>
                            </t>
                            <input type="file" accept="image/*" class="sf-attach-file-input" t-ref="photoInput" t-on-change="onPhotoFileChange" style="display:none;"/>
                        </div>
                        <div class="sf-vehicle-fields-col">

                        <div class="sf-form-field">
                            <label class="sf-form-label">Name</label>
                            <input class="sf-form-input" name="sf-user-name" autocomplete="on" t-att-class="state.attemptedSave and !state.form.name ? 'sf-input-invalid' : ''" type="text" placeholder="Name" t-att-value="state.form.name" t-on-input="(ev) => this.onField('name', ev.target.value)"/>
                            <t t-if="state.attemptedSave and !state.form.name">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Email</label>
                            <input class="sf-form-input" name="sf-user-email" autocomplete="on" t-att-class="state.attemptedSave and !state.form.email ? 'sf-input-invalid' : ''" type="email" placeholder="Email" t-att-value="state.form.email" t-att-disabled="!!state.resId and !state.emailEditable" t-on-input="(ev) => this.onField('email', ev.target.value)"/>
                            <t t-if="state.attemptedSave and !state.form.email">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Phone</label>
                            <input class="sf-form-input" name="sf-user-phone" autocomplete="on" type="text" placeholder="Phone" t-att-value="state.form.phone" t-on-input="(ev) => this.onField('phone', ev.target.value)"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Joining Date</label>
                            <input class="sf-form-input" type="date" t-att-value="state.form.joining_date" t-on-change="(ev) => this.onField('joining_date', ev.target.value)"/>
                        </div>

                        </div>
                      </div>
                    </div>

                    <div class="sf-vehicle-details-col">
                        <div class="sf-form-field">
                            <label class="sf-form-label">Role</label>
                            <select class="sf-form-select" t-att-disabled="state.isSelf || !state.form.active" t-on-change="(ev) => this.onField('role', ev.target.value)">
                                <t t-foreach="roleOptions" t-as="ro" t-key="ro.value">
                                    <option t-att-value="ro.value" t-att-selected="state.form.role === ro.value"><t t-esc="ro.label"/></option>
                                </t>
                            </select>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Manager</label>
                            <div class="sf-dd-wrap" style="width:100%;">
                                <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-att-disabled="state.isSelf || !state.form.active" t-on-click="() => this.onToggleDd('manager')">
                                    <span><t t-esc="selectedManagerLabel"/></span>
                                </button>
                                <t t-if="state.dd.open === 'manager'">
                                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                        <div class="sf-dd-search">
                                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                            <input type="text" t-att-value="state.dd.search" t-on-input="onDdSearchInput" placeholder="Search Employees" autofocus="autofocus"/>
                                            <t t-if="state.dd.search">
                                                <button type="button" class="sf-dd-search-clear" t-on-click.stop="() => state.dd.search = ''" aria-label="Clear search">&#10005;</button>
                                            </t>
                                        </div>
                                        <div class="sf-dd-list">
                                            <div class="sf-dd-item" t-att-class="!state.form.manager_id ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectManager('')">N/A</div>
                                            <t t-foreach="filteredManagerOptions" t-as="m" t-key="m.id">
                                                <div class="sf-dd-item" t-att-class="this.isSel(m.id, state.form.manager_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectManager(m.id)"><t t-esc="m.name"/></div>
                                            </t>
                                            <t t-if="filteredManagerOptions.length === 0">
                                                <div class="sf-dd-empty">No matches</div>
                                            </t>
                                        </div>
                                    </div>
                                </t>
                            </div>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Status</label>
                            <div>
                                <label class="sf-toggle-switch">
                                    <input type="checkbox" t-att-checked="state.form.active" t-on-change="(ev) => this.onField('active', ev.target.checked)"/>
                                    <span class="sf-toggle-slider"></span>
                                </label>
                                <span class="sf-toggle-status-label"><t t-esc="state.form.active ? 'Active' : 'Inactive'"/></span>
                            </div>
                        </div>
                    </div>
                </div>

                <div style="margin-left:180px;">
                <div class="sf-form-field" style="padding-top:12px;">
                    <label class="sf-form-label">Address</label>
                    <input class="sf-form-input" name="sf-user-address" autocomplete="on" type="text" placeholder="Address" t-att-value="state.form.address" t-att-disabled="!state.form.active" t-on-input="(ev) => this.onField('address', ev.target.value)"/>
                </div>

                <div class="sf-form-field" style="margin-top:8px;">
                    <div class="sf-log-detail-field" style="border:1px solid #dee2e6;border-radius:6px;padding:10px 12px;cursor:pointer;" t-on-click="onToggleLoginCredentials">
                        <div style="display:flex;align-items:center;justify-content:space-between;">
                            <span style="display:flex;align-items:center;gap:8px;font-weight:400;">
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="5.5"/><path d="M21 2l-9.6 9.6"/><path d="M15.5 7.5l3 3L22 7l-3-3"/></svg>
                                Login Credentials
                            </span>
                            <span style="display:inline-flex;">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" t-att-style="state.showLoginCredentials ? '' : 'transform:rotate(-90deg);'"><polyline points="6 9 12 15 18 9"/></svg>
                            </span>
                        </div>
                        <t t-if="state.showLoginCredentials">
                            <div style="margin-top:10px;padding-top:10px;border-top:1px solid #eef0f2;" t-on-click.stop="() => {}">
                                <div style="color:#6c757d;font-size:12px;margin-bottom:12px;">You'll be logged out and need to sign in again with your new email/password.</div>
                                <t t-if="!state.emailEditable">
                                    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;">
                                        <span style="font-weight:500;color:#112b3c;"><t t-esc="state.form.email"/></span>
                                        <button type="button" class="sf-add-outline-btn" t-on-click.stop="onChangeEmail">Change Email</button>
                                    </div>
                                </t>
                                <t t-else="">
                                    <div class="sf-form-field" style="margin-bottom:10px;">
                                        <input class="sf-form-input" type="email" t-att-value="state.form.email" t-on-input="(ev) => this.onField('email', ev.target.value)"/>
                                    </div>
                                    <button type="button" class="sf-add-outline-btn" style="margin-bottom:10px;" t-on-click.stop="onCancelChangeEmail">Cancel</button>
                                    <div style="color:#6c757d;font-size:12px;margin-bottom:14px;">A confirmation email will be sent to the new address when you save this record.</div>
                                </t>
                                <div style="display:flex;gap:12px;">
                                    <div class="sf-form-field" style="flex:1;">
                                        <label class="sf-form-label">New Password</label>
                                        <div style="position:relative;">
                                            <input class="sf-form-input" style="padding-right:36px;" t-att-type="state.showNewPassword ? 'text' : 'password'" placeholder="Enter new password for user" autocomplete="new-password" t-att-value="state.newPassword" t-on-input="(ev) => this.state.newPassword = ev.target.value"/>
                                            <span style="position:absolute;right:10px;top:50%;transform:translateY(-50%);cursor:pointer;color:#6c757d;" t-on-click="() => this.state.showNewPassword = !this.state.showNewPassword">
                                                <t t-if="state.showNewPassword">
                                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                                </t>
                                                <t t-else="">
                                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                                                </t>
                                            </span>
                                        </div>
                                    </div>
                                    <div class="sf-form-field" style="flex:1;">
                                        <label class="sf-form-label">Confirm Password</label>
                                        <div style="position:relative;">
                                            <input class="sf-form-input" style="padding-right:36px;" t-att-type="state.showConfirmPassword ? 'text' : 'password'" placeholder="Confirm Password" autocomplete="new-password" t-att-value="state.confirmPassword" t-on-input="(ev) => this.state.confirmPassword = ev.target.value"/>
                                            <span style="position:absolute;right:10px;top:50%;transform:translateY(-50%);cursor:pointer;color:#6c757d;" t-on-click="() => this.state.showConfirmPassword = !this.state.showConfirmPassword">
                                                <t t-if="state.showConfirmPassword">
                                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                                </t>
                                                <t t-else="">
                                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                                                </t>
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                <div style="color:#6c757d;font-size:12px;margin-top:8px;">User will be notified of the password change via email.</div>
                            </div>
                        </t>
                    </div>
                </div>

                <div class="sf-form-field" style="margin-top:12px;">
                    <label class="sf-form-label">Comments</label>
                    <textarea class="sf-form-input" rows="3" placeholder="Comments" t-on-input="(ev) => this.onField('comments', ev.target.value)"><t t-esc="state.form.comments"/></textarea>
                </div>
                </div>
                </div>
            </t>

            <!-- ═══════════════ DOCUMENTS TAB ═══════════════ -->
            <t t-if="state.activeTab === 'documents'">
                <div class="sf-doc-master-detail">
                    <div class="sf-doc-list">
                        <t t-foreach="state.documents" t-as="doc" t-key="doc.key">
                            <div class="sf-doc-list-item" t-att-class="doc.key === state.selectedDocKey ? 'sf-doc-list-item-active' : ''" t-on-click="() => this.onSelectDocument(doc.key)">
                                <t t-esc="doc.document_name || 'Untitled Document'"/>
                            </div>
                        </t>
                        <div class="sf-doc-list-item sf-doc-list-add" t-on-click="onAddNewDocument">+ Add New Document</div>
                    </div>

                    <t t-if="selectedDocument">
                        <div class="sf-doc-detail">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Document Name</label>
                                <input class="sf-form-input" t-att-class="state.attemptedSave and !selectedDocument.document_name ? 'sf-input-invalid' : ''" type="text" placeholder="Document Name" t-att-value="selectedDocument.document_name" t-on-input="(ev) => this.onDocField(selectedDocument, 'document_name', ev.target.value)"/>
                                <t t-if="state.attemptedSave and !selectedDocument.document_name">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>

                            <t t-if="selectedDocument.file_name">
                                <div class="sf-doc-preview-row">
                                    <div class="sf-doc-preview-box">
                                        <t t-if="selectedDocument.file_data">
                                            <div class="sf-doc-preview-imgwrap">
                                                <img t-att-src="'data:image/*;base64,' + selectedDocument.file_data"/>
                                                <div class="sf-doc-preview-overlay">
                                                    <button type="button" class="sf-doc-preview-overlay-btn" title="View" t-on-click.stop="onOpenDocViewer">
                                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>
                                                    </button>
                                                    <button type="button" class="sf-doc-preview-overlay-btn" title="Remove" t-on-click.stop="() => this.onClearDocFile(selectedDocument)">
                                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="9" y1="9" x2="15" y2="15"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                                                    </button>
                                                </div>
                                            </div>
                                        </t>
                                        <t t-else="">
                                            <div class="sf-doc-preview-filename"><t t-esc="selectedDocument.file_name"/></div>
                                        </t>
                                    </div>
                                    <button type="button" class="sf-add-outline-btn" t-on-click="onClickDocChangeZone">Change</button>
                                </div>
                            </t>
                            <t t-else="">
                                <div class="sf-attach-dropzone" t-on-dragover.prevent="() => {}" t-on-drop.prevent="onDocFileDrop" t-on-click="onClickDocChangeZone">
                                    <span>Drag &amp; drop your file here <a class="sf-attach-browse-link" t-on-click.stop="onClickDocChangeZone">or click to select file</a></span>
                                </div>
                            </t>
                            <input type="file" class="sf-attach-file-input" t-ref="docFileInput" t-on-change="onDocFileChange" style="display:none;"/>

                            <div class="sf-form-field" style="flex-direction:row;align-items:center;gap:16px;margin-top:12px;">
                                <label class="sf-form-label" style="width:110px;flex-shrink:0;">License #</label>
                                <input class="sf-form-input" style="flex:1;" type="text" placeholder="License #" t-att-value="selectedDocument.license_number" t-on-input="(ev) => this.onDocField(selectedDocument, 'license_number', ev.target.value)"/>
                            </div>
                            <div class="sf-form-field" style="flex-direction:row;align-items:center;gap:16px;">
                                <label class="sf-form-label" style="width:110px;flex-shrink:0;">Expiry</label>
                                <input class="sf-form-input" style="flex:1;" type="date" t-att-value="selectedDocument.expiry" t-on-change="(ev) => this.onDocField(selectedDocument, 'expiry', ev.target.value)"/>
                            </div>
                            <div class="sf-form-field" style="flex-direction:row;align-items:center;gap:16px;">
                                <label class="sf-form-label" style="width:110px;flex-shrink:0;">Address</label>
                                <input class="sf-form-input" style="flex:1;" type="text" placeholder="Address" t-att-value="selectedDocument.address" t-on-input="(ev) => this.onDocField(selectedDocument, 'address', ev.target.value)"/>
                            </div>

                            <div class="sf-vehicle-divider-full sf-doc-details-hr"></div>
                            <button type="button" class="sf-add-outline-btn" t-on-click="() => this.onRemoveDocument(selectedDocument)">Remove Document</button>
                        </div>
                    </t>
                </div>
            </t>

            <!-- ═══════════════ ASSET ASSIGNMENT TAB ═══════════════ -->
            <t t-if="state.activeTab === 'assets'">
                <t t-if="state.form.role === 'admin'">
                    <div style="text-align:center;padding:60px 0;color:#6c757d;">Admins have access to all assets</div>
                </t>
                <t t-else="">
                    <div class="sf-userassign-row">
                        <div class="sf-userassign-col">
                            <div class="sf-form-label sf-userassign-heading">Vehicles</div>
                            <div class="sf-userassign-box sf-userassign-assigned-box">
                                <div class="sf-userassign-scroll">
                                    <t t-foreach="state.vehicles" t-as="v" t-key="v.id">
                                        <label class="sf-userassign-item">
                                            <input type="checkbox" t-att-checked="state.form.assignedVehicleIds.includes(v.id)" t-on-change="() => this.onToggleAssignedVehicle(v.id)"/>
                                            <t t-esc="v.name"/>
                                        </label>
                                    </t>
                                    <t t-if="state.vehicles.length === 0">
                                        <div class="sf-dd-empty">No vehicles found</div>
                                    </t>
                                </div>
                            </div>
                        </div>
                        <div class="sf-userassign-col">
                            <div class="sf-form-label sf-userassign-heading">Small Equipment</div>
                            <div class="sf-userassign-box sf-userassign-assigned-box">
                                <div class="sf-userassign-scroll">
                                    <t t-foreach="state.equipmentList" t-as="e" t-key="e.id">
                                        <label class="sf-userassign-item">
                                            <input type="checkbox" t-att-checked="state.form.assignedEquipmentIds.includes(e.id)" t-on-change="() => this.onToggleAssignedEquipment(e.id)"/>
                                            <t t-esc="e.name"/>
                                        </label>
                                    </t>
                                    <t t-if="state.equipmentList.length === 0">
                                        <div class="sf-dd-empty">No equipment found</div>
                                    </t>
                                </div>
                            </div>
                        </div>
                    </div>
                </t>
            </t>

            </div>
        </div>
    </t>

    <!-- ═══════════════ PHOTO VIEWER ═══════════════ -->
    <t t-if="state.showPhotoViewer">
        <div class="sf-imgviewer-overlay" t-on-click="onClosePhotoViewer">
            <div class="sf-imgviewer-dialog" t-on-click.stop="() => {}">
                <div class="sf-imgviewer-toolbar">
                    <span class="sf-imgviewer-page">User Photo</span>
                    <button type="button" class="sf-imgviewer-close" t-on-click="onClosePhotoViewer">&#10005;</button>
                </div>
                <div class="sf-imgviewer-body">
                    <img t-att-src="state.form.photoPreview"/>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ DOCUMENT IMAGE VIEWER ═══════════════ -->
    <t t-if="state.showDocViewer and selectedDocument">
        <div class="sf-imgviewer-overlay" t-on-click="onCloseDocViewer">
            <div class="sf-imgviewer-dialog" t-on-click.stop="() => {}">
                <div class="sf-imgviewer-toolbar">
                    <span class="sf-imgviewer-page"><t t-esc="selectedDocument.document_name || 'Document'"/></span>
                    <button type="button" class="sf-imgviewer-close" t-on-click="onCloseDocViewer">&#10005;</button>
                </div>
                <div class="sf-imgviewer-body">
                    <img t-att-src="'data:image/*;base64,' + selectedDocument.file_data"/>
                </div>
            </div>
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        this.userService = useService("user");
        this.photoInputRef = useRef("photoInput");
        this.docFileInputRef = useRef("docFileInput");
        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap")) {
                this.state.dd.open = null;
            }
        });

        /* Mobile bottom-sheet drag (Manager picker) — imperative, not
           state-driven, so dragging stays smooth. Copied from
           sf_equipment_form.js. */
        this._ddDragMove = (ev) => {
            if (!this._ddDragPanel) return;
            const dy = ev.clientY - this._ddDragStartY;
            const vh = window.innerHeight;
            const newHeight = Math.max(vh * 0.3, Math.min(vh * 0.94, this._ddDragStartHeight - dy));
            this._ddDragPanel.style.height = newHeight + "px";
        };
        this._ddDragUp = () => {
            window.removeEventListener("pointermove", this._ddDragMove);
            window.removeEventListener("pointerup", this._ddDragUp);
            const panel = this._ddDragPanel;
            this._ddDragPanel = null;
            if (!panel) return;
            panel.classList.remove("sf-dd-dragging");
            const vh = window.innerHeight;
            const h = panel.getBoundingClientRect().height;
            panel.style.height = "";
            if (h < vh * 0.32) this.state.dd.open = null;
        };

        const params = (this.props.action && this.props.action.params) || {};
        this.state = useState({
            loading: true,
            resId: params.resId || false,
            activeTab: "details",
            attemptedSave: false,
            isSelf: false,

            employees: [],
            vehicles: [],
            equipmentList: [],
            dd: { open: null, search: "" },

            documents: [],
            selectedDocKey: "",
            deletedDocumentIds: [],

            showLoginCredentials: false,
            emailEditable: false,
            originalEmail: "",
            newPassword: "",
            confirmPassword: "",
            showNewPassword: false,
            showConfirmPassword: false,
            showPhotoViewer: false,
            showDocViewer: false,

            form: {
                name: "",
                email: "",
                phone: "",
                joining_date: "",
                address: "",
                comments: "",
                role: "fleet_user",
                manager_id: "",
                active: true,
                image_1920: "",
                photoPreview: "",
                assignedVehicleIds: [],
                assignedEquipmentIds: [],
            },
        });

        onWillStart(async () => { await this._load(); });
    }

    async _load() {
        const [employees, vehicles, equipmentList] = await Promise.all([
            this.orm.searchRead("hr.employee", [], ["id", "name"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.vehicle", [], ["id", "name", "assigned_user_ids"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.equipment", [], ["id", "name", "assigned_user_ids"], { limit: 0 }),
        ]);
        this.state.employees = employees;
        this.state.vehicles = vehicles;
        this.state.equipmentList = equipmentList;

        if (this.state.resId) {
            this.state.isSelf = this.state.resId === this.userService.userId;

            const [rec] = await this.orm.read("res.users", [this.state.resId], [
                "name", "email", "login", "phone", "joining_date", "address", "comments",
                "active", "groups_id", "image_1920",
            ]);
            const groupData = await this.orm.searchRead(
                "ir.model.data",
                ["|", "|",
                    "&", ["module", "=", "base"], ["name", "=", "group_system"],
                    "&", ["module", "=", "simply_fleet"], ["name", "=", "group_simply_fleet_manager"],
                    "&", ["module", "=", "simply_fleet"], ["name", "=", "group_simply_fleet_user"],
                ],
                ["module", "name", "res_id"],
                { limit: 0 }
            );
            const gset = rec.groups_id || [];
            let role = "fleet_user";
            groupData.forEach(g => {
                if (!gset.includes(g.res_id)) return;
                if (g.module === "base" && g.name === "group_system") role = "admin";
                else if (role !== "admin" && g.module === "simply_fleet" && g.name === "group_simply_fleet_manager") role = "fleet_manager";
            });

            const [employee] = await this.orm.searchRead("hr.employee", [["user_id", "=", this.state.resId]], ["parent_id"], { limit: 1 });

            const docs = await this.orm.searchRead(
                "simply.fleet.user.document",
                [["user_id", "=", this.state.resId]],
                ["id", "document_name", "document_file", "file_name", "license_number", "expiry", "address"],
                { limit: 0 }
            );

            Object.assign(this.state.form, {
                name: rec.name || "",
                email: rec.email || rec.login || "",
                phone: rec.phone || "",
                joining_date: rec.joining_date || "",
                address: rec.address || "",
                comments: rec.comments || "",
                role,
                manager_id: employee && Array.isArray(employee.parent_id) ? employee.parent_id[0] : "",
                active: rec.active !== false,
                image_1920: rec.image_1920 || "",
                photoPreview: rec.image_1920 ? ("data:image/png;base64," + rec.image_1920) : "",
                assignedVehicleIds: vehicles.filter(v => (v.assigned_user_ids || []).includes(this.state.resId)).map(v => v.id),
                assignedEquipmentIds: equipmentList.filter(e => (e.assigned_user_ids || []).includes(this.state.resId)).map(e => e.id),
            });
            this.state.originalEmail = this.state.form.email;
            this.state.documents = docs.map(d => ({
                key: "d" + (_docSeq++),
                id: d.id,
                document_name: d.document_name || "",
                file_name: d.file_name || "",
                file_data: d.document_file || "",
                fileChanged: false,
                license_number: d.license_number || "",
                expiry: d.expiry || "",
                address: d.address || "",
            }));
            if (this.state.documents.length) this.state.selectedDocKey = this.state.documents[0].key;
        }

        this.state.loading = false;
    }

    isSel(id, formVal) { return String(id) === String(formVal); }
    onField(key, value) { this.state.form[key] = value; }
    onSelectTab(tab) { this.state.activeTab = tab; }
    get roleOptions() { return ROLE_OPTIONS; }

    /* ── Photo ─────────────────────────────────────────────────── */
    onClickPhotoZone() {
        if (this.photoInputRef.el) this.photoInputRef.el.click();
    }
    onPhotoFileChange(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            const dataUrl = reader.result;
            this.state.form.photoPreview = dataUrl;
            this.state.form.image_1920 = dataUrl.split(",")[1];
        };
        reader.readAsDataURL(file);
        ev.target.value = "";
    }
    onClearPhoto() {
        this.state.form.photoPreview = "";
        this.state.form.image_1920 = "";
    }
    onOpenPhotoViewer() { this.state.showPhotoViewer = true; }
    onClosePhotoViewer() { this.state.showPhotoViewer = false; }

    /* ── Manager dropdown ──────────────────────────────────────── */
    get selectedManagerLabel() {
        if (!this.state.form.manager_id) return "N/A";
        const m = this.state.employees.find(e => this.isSel(e.id, this.state.form.manager_id));
        return m ? m.name : "N/A";
    }
    onSelectManager(id) {
        this.state.form.manager_id = id;
        this.state.dd.open = null;
    }
    get filteredManagerOptions() {
        const kw = (this.state.dd.search || "").toLowerCase().trim();
        let list = this.state.employees;
        if (kw) list = list.filter(e => (e.name || "").toLowerCase().includes(kw));
        return list;
    }
    onToggleDd(kind) {
        if (this.state.isSelf) return;
        this.state.dd.open = this.state.dd.open === kind ? null : kind;
        this.state.dd.search = "";
    }
    onDdSearchInput(ev) { this.state.dd.search = ev.target.value; }
    onDdHandlePointerDown(ev) {
        const panel = ev.currentTarget.closest(".sf-dd-panel");
        if (!panel) return;
        ev.preventDefault();
        this._ddDragPanel = panel;
        this._ddDragStartY = ev.clientY;
        this._ddDragStartHeight = panel.getBoundingClientRect().height;
        panel.classList.add("sf-dd-dragging");
        window.addEventListener("pointermove", this._ddDragMove);
        window.addEventListener("pointerup", this._ddDragUp);
    }

    /* ── Login credentials ─────────────────────────────────────── */
    onToggleLoginCredentials() { this.state.showLoginCredentials = !this.state.showLoginCredentials; }
    onChangeEmail() {
        this.state.originalEmail = this.state.form.email;
        this.state.emailEditable = true;
    }
    onCancelChangeEmail() {
        this.state.emailEditable = false;
        this.state.form.email = this.state.originalEmail;
    }

    /* ── Documents ─────────────────────────────────────────────── */
    get selectedDocument() {
        return this.state.documents.find(d => d.key === this.state.selectedDocKey) || this.state.documents[0];
    }
    onSelectDocument(key) { this.state.selectedDocKey = key; }
    onAddNewDocument() {
        const doc = { key: "d" + (_docSeq++), id: false, document_name: "", file_name: "", file_data: "", fileChanged: false, license_number: "", expiry: "", address: "" };
        this.state.documents.push(doc);
        this.state.selectedDocKey = doc.key;
    }
    onDocField(doc, key, value) { doc[key] = value; }
    onClickDocChangeZone() {
        if (this.docFileInputRef.el) this.docFileInputRef.el.click();
    }
    _readDocFile(file) {
        const doc = this.selectedDocument;
        if (!doc || !file) return;
        const reader = new FileReader();
        reader.onload = () => {
            doc.file_name = file.name;
            doc.file_data = reader.result.split(",")[1];
            doc.fileChanged = true;
        };
        reader.readAsDataURL(file);
    }
    onDocFileChange(ev) {
        const file = ev.target.files && ev.target.files[0];
        this._readDocFile(file);
        ev.target.value = "";
    }
    onDocFileDrop(ev) {
        const file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
        this._readDocFile(file);
    }
    onClearDocFile(doc) {
        doc.file_name = "";
        doc.file_data = "";
        doc.fileChanged = true;
    }
    onOpenDocViewer() { this.state.showDocViewer = true; }
    onCloseDocViewer() { this.state.showDocViewer = false; }
    onRemoveDocument(doc) {
        const idx = this.state.documents.findIndex(d => d.key === doc.key);
        if (idx === -1) return;
        if (doc.id) this.state.deletedDocumentIds.push(doc.id);
        this.state.documents.splice(idx, 1);
        this.state.selectedDocKey = this.state.documents.length ? this.state.documents[0].key : "";
    }
    async _saveDocuments(userId) {
        for (const id of this.state.deletedDocumentIds) {
            await this.orm.unlink("simply.fleet.user.document", [id]);
        }
        for (const d of this.state.documents) {
            if (!d.document_name) continue;
            const vals = {
                user_id: userId,
                document_name: d.document_name,
                license_number: d.license_number || false,
                expiry: d.expiry || false,
                address: d.address || false,
            };
            if (d.fileChanged) {
                vals.document_file = d.file_data || false;
                vals.file_name = d.file_name || false;
            }
            if (d.id) {
                await this.orm.write("simply.fleet.user.document", [d.id], vals);
            } else {
                await this.orm.create("simply.fleet.user.document", [vals]);
            }
        }
    }

    /* ── Asset assignment ──────────────────────────────────────── */
    onToggleAssignedVehicle(id) {
        const ids = this.state.form.assignedVehicleIds;
        const idx = ids.indexOf(id);
        if (idx === -1) ids.push(id);
        else ids.splice(idx, 1);
    }
    onToggleAssignedEquipment(id) {
        const ids = this.state.form.assignedEquipmentIds;
        const idx = ids.indexOf(id);
        if (idx === -1) ids.push(id);
        else ids.splice(idx, 1);
    }
    async _saveAssetAssignments(userId) {
        for (const v of this.state.vehicles) {
            const shouldHave = this.state.form.assignedVehicleIds.includes(v.id);
            const has = (v.assigned_user_ids || []).includes(userId);
            if (shouldHave && !has) await this.orm.write("simply.fleet.vehicle", [v.id], { assigned_user_ids: [[4, userId]] });
            else if (!shouldHave && has) await this.orm.write("simply.fleet.vehicle", [v.id], { assigned_user_ids: [[3, userId]] });
        }
        for (const e of this.state.equipmentList) {
            const shouldHave = this.state.form.assignedEquipmentIds.includes(e.id);
            const has = (e.assigned_user_ids || []).includes(userId);
            if (shouldHave && !has) await this.orm.write("simply.fleet.equipment", [e.id], { assigned_user_ids: [[4, userId]] });
            else if (!shouldHave && has) await this.orm.write("simply.fleet.equipment", [e.id], { assigned_user_ids: [[3, userId]] });
        }
    }

    async onCancel() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_users_shell" });
    }

    async _resolveRoleGroupId(roleKey) {
        const map = {
            admin: ["base", "group_system"],
            fleet_manager: ["simply_fleet", "group_simply_fleet_manager"],
            fleet_user: ["simply_fleet", "group_simply_fleet_user"],
        };
        const [module, name] = map[roleKey] || map.fleet_user;
        const [rec] = await this.orm.searchRead("ir.model.data", [["module", "=", module], ["name", "=", name]], ["res_id"], { limit: 1 });
        return rec ? rec.res_id : false;
    }
    async _resolveInternalGroupId() {
        const [rec] = await this.orm.searchRead("ir.model.data", [["module", "=", "base"], ["name", "=", "group_user"]], ["res_id"], { limit: 1 });
        return rec ? rec.res_id : false;
    }

    async onSave() {
        this.state.attemptedSave = true;
        if (!this.state.form.name || !this.state.form.email) {
            this.state.activeTab = "details";
            return;
        }
        if ((this.state.newPassword || this.state.confirmPassword) && this.state.newPassword !== this.state.confirmPassword) {
            this.notification.add("New Password and Confirm Password do not match", { type: "danger", sticky: false });
            this.state.activeTab = "details";
            return;
        }

        const f = this.state.form;
        const vals = {
            name: f.name,
            phone: f.phone || false,
            joining_date: f.joining_date || false,
            address: f.address || false,
            comments: f.comments || false,
            active: f.active,
            image_1920: f.image_1920 || false,
        };
        if (!this.state.isSelf) {
            const roleGroupId = await this._resolveRoleGroupId(f.role);
            const internalGroupId = await this._resolveInternalGroupId();
            vals.groups_id = [[6, 0, [internalGroupId, roleGroupId].filter(Boolean)]];
        }
        if (this.state.emailEditable) {
            vals.email = f.email;
            vals.login = f.email;
        }
        if (this.state.newPassword) {
            vals.password = this.state.newPassword;
        }

        let resId = this.state.resId;
        const isNew = !resId;
        if (resId) {
            await this.orm.write("res.users", [resId], vals);
        } else {
            vals.login = f.email;
            vals.email = f.email;
            const roleGroupId = await this._resolveRoleGroupId(f.role);
            const internalGroupId = await this._resolveInternalGroupId();
            vals.groups_id = [[6, 0, [internalGroupId, roleGroupId].filter(Boolean)]];
            const created = await this.orm.create("res.users", [vals]);
            resId = created[0];
        }

        /* Manager is stored on the linked hr.employee, not on res.users itself. */
        if (!this.state.isSelf) {
            const [existingEmployee] = await this.orm.searchRead("hr.employee", [["user_id", "=", resId]], ["id"], { limit: 1 });
            const managerVals = { parent_id: f.manager_id ? parseInt(f.manager_id) : false };
            if (existingEmployee) {
                await this.orm.write("hr.employee", [existingEmployee.id], managerVals);
            } else if (f.manager_id) {
                await this.orm.create("hr.employee", [{ name: f.name, user_id: resId, ...managerVals }]);
            }
        }

        await this._saveDocuments(resId);
        if (f.role !== "admin") await this._saveAssetAssignments(resId);

        const closeNotif = this.notification.add(
            isNew ? "User added successfully" : "User updated successfully",
            { type: "success", sticky: false }
        );
        setTimeout(() => {
            try {
                if (typeof closeNotif === "function") closeNotif();
                else if (closeNotif && typeof closeNotif.close === "function") closeNotif.close();
            } catch (e) { /* no-op */ }
        }, 2000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_users_shell" });
    }
}

registry.category("actions").add("sf_user_form", SfUserFormView);
