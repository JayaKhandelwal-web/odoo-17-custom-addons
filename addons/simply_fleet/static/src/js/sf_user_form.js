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
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'documents' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('documents')"><t t-esc="documentsTabLabel"/></button>
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'assets' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('assets')"><t t-esc="assetsTabLabel"/></button>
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
                <div style="max-width:1110px;" class="sf-desktop-only">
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
                            <div class="sf-uf-date-wrap">
                                <input class="sf-form-input" type="text" readonly="readonly" placeholder="Date" t-att-value="joiningDateDisplay" t-on-click="onOpenJoiningPicker"/>
                                <span class="sf-uf-date-icon" t-on-click="onOpenJoiningPicker">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                </span>
                                <input type="date" class="sf-uf-date-native" tabindex="-1" t-ref="joiningDate" t-att-value="state.form.joining_date" t-on-change="(ev) => this.onField('joining_date', ev.target.value)"/>
                            </div>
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

                <div style="margin-left:190px;">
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
                <div class="sf-doc-master-detail sf-ud-docs">
                    <div class="sf-doc-list">
                        <t t-foreach="state.documents" t-as="doc" t-key="doc.key">
                            <div class="sf-doc-list-item" t-att-class="doc.key === state.selectedDocKey ? 'sf-doc-list-item-active' : ''" t-on-click="() => this.onSelectDocument(doc.key)">
                                <t t-esc="doc.is_license ? 'License' : (doc.document_name || 'Unnamed document')"/>
                            </div>
                        </t>
                        <div class="sf-doc-list-item sf-doc-list-add" t-on-click="onAddNewDocument">+Add New Document</div>
                    </div>

                    <t t-if="selectedDocument">
                        <div class="sf-doc-detail">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Document Name</label>
                                <t t-if="selectedDocument.is_license">
                                    <div class="sf-ud-fixed-name">License</div>
                                </t>
                                <t t-else="">
                                    <input class="sf-form-input" t-att-class="state.attemptedSave and !selectedDocument.document_name ? 'sf-input-invalid' : ''" type="text" placeholder="Document Name" t-att-value="selectedDocument.document_name" t-on-input="(ev) => this.onDocField(selectedDocument, 'document_name', ev.target.value)"/>
                                    <t t-if="state.attemptedSave and !selectedDocument.document_name">
                                        <div class="sf-required-msg">This is required</div>
                                    </t>
                                </t>
                            </div>

                            <label class="sf-mf-checkbox-row2">
                                <input type="checkbox" t-att-checked="selectedDocument.available_to_driver" t-att-disabled="selectedDocument.is_license" t-on-change="(ev) => this.onDocField(selectedDocument, 'available_to_driver', ev.target.checked)"/>
                                Make this document available to the driver/operator
                            </label>

                            <t t-if="selectedDocument.file_name">
                                <div class="sf-doc-preview-row">
                                    <div class="sf-doc-preview-box sf-ud-preview">
                                        <t t-if="selectedDocument.file_data and isImageDoc(selectedDocument)">
                                            <img t-att-src="'data:image/*;base64,' + selectedDocument.file_data"/>
                                        </t>
                                        <t t-else="">
                                            <div class="sf-ud-file-card">
                                                <span class="sf-ud-file-badge">PDF</span>
                                                <span class="sf-ud-file-name"><t t-esc="selectedDocument.file_name"/></span>
                                                <t t-if="selectedDocument.file_data">
                                                    <a class="sf-ud-file-link" t-on-click="onViewUserDoc">View</a>
                                                </t>
                                            </div>
                                        </t>
                                    </div>
                                    <button type="button" class="sf-add-outline-btn" t-on-click="onClickDocChangeZone">Change</button>
                                </div>
                            </t>
                            <t t-else="">
                                <div class="sf-attach-dropzone sf-ud-dropzone" t-on-dragover.prevent="() => {}" t-on-drop.prevent="onDocFileDrop" t-on-click="onClickDocChangeZone">
                                    <span class="sf-ud-drop-inner">
                                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#333333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                        <span>Upload Document</span>
                                    </span>
                                </div>
                            </t>
                            <input type="file" class="sf-attach-file-input" t-ref="docFileInput" t-on-change="onDocFileChange" style="display:none;"/>

                            <t t-if="selectedDocument.is_license">
                                <div class="sf-ud-license-rows">
                                    <div class="sf-form-field sf-ud-row">
                                        <label class="sf-form-label">License #</label>
                                        <input class="sf-form-input" type="text" placeholder="License #" t-att-value="selectedDocument.license_number" t-on-input="(ev) => this.onDocField(selectedDocument, 'license_number', ev.target.value)"/>
                                    </div>
                                    <div class="sf-form-field sf-ud-row">
                                        <label class="sf-form-label">Expiry</label>
                                        <div class="sf-uf-date-wrap">
                                            <input class="sf-form-input" type="text" readonly="readonly" placeholder="Expiry" t-att-value="fmtDate(selectedDocument.expiry)" t-on-click="onOpenDocDatePicker"/>
                                            <span class="sf-uf-date-icon" t-on-click="onOpenDocDatePicker"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></span>
                                            <input type="date" class="sf-uf-date-native" tabindex="-1" t-att-value="selectedDocument.expiry" t-on-change="(ev) => this.onDocField(selectedDocument, 'expiry', ev.target.value)"/>
                                        </div>
                                    </div>
                                    <div class="sf-form-field sf-ud-row">
                                        <label class="sf-form-label">Address</label>
                                        <input class="sf-form-input" type="text" placeholder="Address" t-att-value="selectedDocument.address" t-on-input="(ev) => this.onDocField(selectedDocument, 'address', ev.target.value)"/>
                                    </div>
                                </div>
                            </t>
                            <t t-else="">
                                <div class="sf-ud-expiry-box">
                                    <label class="sf-ud-expiry-check" t-att-title="docExpiryLocked(selectedDocument) ? 'Enter a user name, document name and upload a document to add or edit an expiry' : ''">
                                        <input type="checkbox" t-att-checked="selectedDocument.has_expiry" t-att-disabled="docExpiryLocked(selectedDocument)" t-on-change="(ev) => this.onToggleExpiry(selectedDocument, ev.target.checked)"/>
                                        This document has an expiry date
                                    </label>
                                    <t t-if="selectedDocument.has_expiry">
                                        <div class="sf-form-field sf-ud-expiry-field">
                                            <label class="sf-form-label">Expiry Date</label>
                                            <div class="sf-uf-date-wrap">
                                                <input class="sf-form-input" type="text" readonly="readonly" placeholder="Date" t-att-value="fmtDate(selectedDocument.expiry)" t-on-click="onOpenDocDatePicker"/>
                                                <span class="sf-uf-date-icon" t-on-click="onOpenDocDatePicker"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></span>
                                                <input type="date" class="sf-uf-date-native" tabindex="-1" t-att-value="selectedDocument.expiry" t-on-change="(ev) => this.onDocField(selectedDocument, 'expiry', ev.target.value)"/>
                                            </div>
                                        </div>
                                        <div class="sf-ud-reminder-row">
                                            <span class="sf-ud-reminder-status">
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                                                <t t-if="selectedDocument.has_reminder">Reminder set: <b><t t-esc="selectedDocument.reminder_days"/> day(s)</b> before expiry</t>
                                                <t t-else="">No reminder set</t>
                                            </span>
                                            <button type="button" class="sf-ud-reminder-btn" t-att-disabled="!selectedDocument.expiry" t-on-click="onToggleReminderEditor">
                                                <t t-esc="selectedDocument.has_reminder ? 'Edit Reminder' : 'Add Reminder'"/>
                                            </button>
                                        </div>
                                        <t t-if="selectedDocument.reminderOpen">
                                            <div class="sf-ud-reminder-editor">
                                                <span>Remind me</span>
                                                <input class="sf-form-input" type="number" min="1" t-att-value="selectedDocument.reminderDraft" t-on-input="(ev) => selectedDocument.reminderDraft = ev.target.value"/>
                                                <span>days before the expiry date</span>
                                                <button type="button" class="sf-add-outline-btn sf-ud-reminder-save" t-on-click="onSetReminder">Set</button>
                                                <t t-if="selectedDocument.has_reminder">
                                                    <button type="button" class="sf-add-outline-btn" t-on-click="onRemoveReminder">Remove</button>
                                                </t>
                                            </div>
                                        </t>
                                    </t>
                                </div>

                                <t t-foreach="selectedDocument.details" t-as="dt" t-key="dt.key">
                                    <div class="sf-ud-detail-row">
                                        <div class="sf-form-field">
                                            <label class="sf-form-label">Detail Title</label>
                                            <input class="sf-form-input" type="text" t-att-value="dt.title" t-on-input="(ev) => dt.title = ev.target.value"/>
                                        </div>
                                        <div class="sf-form-field">
                                            <label class="sf-form-label">Detail</label>
                                            <input class="sf-form-input" type="text" t-att-value="dt.value" t-on-input="(ev) => dt.value = ev.target.value"/>
                                        </div>
                                        <button type="button" class="sf-task-remove-btn" t-on-click="() => this.onRemoveDocDetail(selectedDocument, dt)">&#10005;</button>
                                    </div>
                                </t>
                                <div>
                                    <button type="button" class="sf-add-outline-btn" t-on-click="() => this.onAddDocDetail(selectedDocument)">+ Add Details</button>
                                </div>

                                <div class="sf-vehicle-divider-full sf-doc-details-hr"></div>
                                <button type="button" class="sf-add-outline-btn" t-on-click="() => this.onRemoveDocument(selectedDocument)">Remove Document</button>
                            </t>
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
                    <div class="sf-ua-wrap">
                        <div class="sf-ua-left">
                            <div class="sf-ua-title">Assets to be added to this user</div>
                            <div class="sf-ua-panel">
                                <input class="sf-ua-search" type="text" placeholder="Group / Asset Name" t-att-value="state.assetSearch" t-on-input="onAssetSearch"/>
                                <label class="sf-ua-selectall">
                                    <input type="checkbox" t-att-checked="allAssetsSelected" t-on-change="onToggleSelectAllAssets"/>
                                    <span>Select All</span>
                                </label>
                                <div class="sf-ua-list">
                                    <t t-foreach="visibleAssetGroups" t-as="g" t-key="'g' + g.id">
                                        <div class="sf-ua-row" t-att-class="isGroupOn(g) ? 'sf-ua-row-on' : ''">
                                            <span class="sf-ua-arrow" t-on-click="() => this.onToggleGroupExpand(g)">
                                                <t t-if="g.assets.length"><t t-esc="isGroupExpanded(g) ? '&#8964;' : '&#8250;'"/></t>
                                            </span>
                                            <input type="checkbox" t-att-checked="isGroupOn(g)" t-on-change="() => this.onToggleGroup(g)"/>
                                            <div class="sf-ua-name">
                                                <div><t t-esc="g.name"/></div>
                                                <t t-if="isGroupOn(g)">
                                                    <div class="sf-ua-note">Future assets added to this group will also be automatically assigned.</div>
                                                </t>
                                            </div>
                                        </div>
                                        <t t-if="isGroupExpanded(g)">
                                            <t t-foreach="g.assets" t-as="a" t-key="a.key">
                                                <label class="sf-ua-row sf-ua-child">
                                                    <input type="checkbox" t-att-checked="isAssetOn(a)" t-on-change="() => this.onToggleAsset(a)"/>
                                                    <div class="sf-ua-name"><t t-esc="a.name"/></div>
                                                </label>
                                            </t>
                                        </t>
                                    </t>
                                    <t t-foreach="visibleLooseAssets" t-as="a" t-key="a.key">
                                        <label class="sf-ua-row">
                                            <span class="sf-ua-arrow"/>
                                            <input type="checkbox" t-att-checked="isAssetOn(a)" t-on-change="() => this.onToggleAsset(a)"/>
                                            <div class="sf-ua-name"><t t-esc="a.name"/></div>
                                        </label>
                                    </t>
                                    <t t-if="visibleAssetGroups.length === 0 and visibleLooseAssets.length === 0">
                                        <div class="sf-dd-empty">No assets found</div>
                                    </t>
                                </div>
                            </div>
                        </div>
                        <div class="sf-ua-right">
                            <div class="sf-ua-title">Assigned Assets</div>
                            <div class="sf-ua-assigned">
                                <t t-foreach="assignedAssets" t-as="a" t-key="a.key">
                                    <div class="sf-ua-assigned-row">
                                        <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="" class="sf-ua-assigned-icon"/>
                                        <span class="sf-ua-assigned-name"><t t-esc="a.name"/></span>
                                        <span class="sf-ua-assigned-x" t-on-click="() => this.onToggleAsset(a)">&#10005;</span>
                                    </div>
                                </t>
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
        this.joiningDateRef = useRef("joiningDate");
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
                assignedGroupIds: [],
            },
            groups: [],
            assetSearch: "",
            expandedGroups: {},
        });

        onWillStart(async () => { await this._load(); });
    }

    async _load() {
        const [employees, vehicles, equipmentList, groups] = await Promise.all([
            this.orm.searchRead("hr.employee", [], ["id", "name"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.vehicle", [], ["id", "name", "assigned_user_ids", "group_id"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.equipment", [], ["id", "name", "assigned_user_ids", "group_id"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.vehicle.group", [], ["id", "name", "assigned_user_ids"], { order: "name", limit: 0 }),
        ]);
        this.state.groups = groups;
        this.state.employees = employees;
        if (!this.state.resId) {
            const me = await this.orm.searchRead("hr.employee", [["user_id", "=", this.userService.userId]], ["id"], { limit: 1 });
            if (me.length) this.state.form.manager_id = me[0].id;
        }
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
                ["id", "document_name", "document_file", "file_name", "license_number", "expiry", "address", "available_to_driver", "custom_details", "has_reminder", "reminder_days"],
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
                assignedGroupIds: groups.filter(g => (g.assigned_user_ids || []).includes(this.state.resId)).map(g => g.id),
            });
            this.state.originalEmail = this.state.form.email;
            this.state.documents = docs.map(d => this._docFromRecord(d));
        }
        this._ensureLicenseDocument();
        this.state.selectedDocKey = this.state.documents[0].key;

        this.state.loading = false;
    }

    get joiningDateDisplay() {
        const d = this.state.form.joining_date;
        if (!d) return "";
        const [y, m, day] = d.split("-");
        return `${day}/${m}/${y}`;
    }
    onOpenJoiningPicker() {
        const el = this.joiningDateRef.el;
        if (!el) return;
        if (el.showPicker) { try { el.showPicker(); return; } catch (e) { /* fall through */ } }
        el.focus();
        el.click();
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
    /* A document row. "License" is built in (always first, name fixed, with
       License #, Expiry and Address); every other document has a free name,
       an optional expiry (+ reminder) and extra Detail Title/Detail pairs. */
    _blankDoc(extra) {
        return Object.assign({
            key: "d" + (_docSeq++), id: false, is_license: false,
            document_name: "", file_name: "", file_data: "", fileChanged: false,
            license_number: "", expiry: "", address: "",
            available_to_driver: true, details: [],
            has_expiry: false, has_reminder: false, reminder_days: 0,
            reminderOpen: false, reminderDraft: 7,
        }, extra || {});
    }
    _docFromRecord(d) {
        const isLicense = (d.document_name || "").trim().toLowerCase() === "license";
        let details = [];
        try { details = JSON.parse(d.custom_details || "[]").map(x => ({ key: "dd" + (_docSeq++), title: x.title || "", value: x.value || "" })); } catch (e) { details = []; }
        return this._blankDoc({
            id: d.id, is_license: isLicense,
            document_name: d.document_name || "",
            file_name: d.file_name || "", file_data: d.document_file || "",
            license_number: d.license_number || "", expiry: d.expiry || "", address: d.address || "",
            available_to_driver: d.available_to_driver !== false, details,
            has_expiry: !isLicense && !!d.expiry,
            has_reminder: !!d.has_reminder, reminder_days: d.reminder_days || 0,
            reminderDraft: d.reminder_days || 7,
        });
    }
    _ensureLicenseDocument() {
        let lic = this.state.documents.find(d => d.is_license);
        if (!lic) {
            lic = this._blankDoc({ is_license: true, document_name: "License" });
            this.state.documents.unshift(lic);
        } else {
            this.state.documents = [lic, ...this.state.documents.filter(d => d !== lic)];
        }
        lic.available_to_driver = true;
    }
    get documentsTabLabel() {
        const n = this.state.documents.filter(d => !d.is_license).length;
        return n ? `${n} Document${n === 1 ? "" : "s"} Added` : "Documents";
    }
    get assetsTabLabel() {
        const n = this.assignedAssets.length;
        return n ? `${n} Asset${n === 1 ? "" : "s"} Assigned` : "Asset Assignment";
    }
    onAddNewDocument() {
        const doc = this._blankDoc();
        this.state.documents.push(doc);
        this.state.selectedDocKey = doc.key;
    }
    fmtDate(iso) {
        if (!iso) return "";
        const [y, m, d] = iso.split("-");
        return `${d}/${m}/${y}`;
    }
    onOpenDocDatePicker(ev) {
        const wrap = ev.currentTarget.closest(".sf-uf-date-wrap");
        const el = wrap && wrap.querySelector("input[type=date]");
        if (!el) return;
        if (el.showPicker) { try { el.showPicker(); return; } catch (e) { /* fall through */ } }
        el.focus();
        el.click();
    }
    isImageDoc(doc) {
        return /\.(png|jpe?g|gif|webp|bmp)$/i.test(doc.file_name || "");
    }
    onViewUserDoc() {
        const doc = this.selectedDocument;
        if (!doc || !doc.file_data) return;
        const bytes = Uint8Array.from(atob(doc.file_data), c => c.charCodeAt(0));
        const type = /\.pdf$/i.test(doc.file_name || "") ? "application/pdf" : "application/octet-stream";
        window.open(URL.createObjectURL(new Blob([bytes], { type })), "_blank");
    }
    docExpiryLocked(doc) {
        return !((this.state.form.name || "").trim() && (doc.document_name || "").trim() && doc.file_name);
    }
    onToggleExpiry(doc, on) {
        doc.has_expiry = !!on;
        if (!on) {
            doc.expiry = "";
            doc.has_reminder = false;
            doc.reminder_days = 0;
            doc.reminderOpen = false;
        }
    }
    onToggleReminderEditor() {
        const doc = this.selectedDocument;
        if (!doc || !doc.expiry) return;
        doc.reminderOpen = !doc.reminderOpen;
        doc.reminderDraft = doc.reminder_days || 7;
    }
    onSetReminder() {
        const doc = this.selectedDocument;
        const days = parseInt(doc.reminderDraft);
        if (!doc || !(days > 0)) {
            this.notification.add("Enter the number of days before the expiry date.", { type: "warning" });
            return;
        }
        doc.has_reminder = true;
        doc.reminder_days = days;
        doc.reminderOpen = false;
    }
    onRemoveReminder() {
        const doc = this.selectedDocument;
        if (!doc) return;
        doc.has_reminder = false;
        doc.reminder_days = 0;
        doc.reminderOpen = false;
    }
    onAddDocDetail(doc) { doc.details.push({ key: "dd" + (_docSeq++), title: "", value: "" }); }
    onRemoveDocDetail(doc, dt) { doc.details = doc.details.filter(x => x !== dt); }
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
        if (doc.is_license) return;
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
            const filled = d.is_license
                ? !!(d.file_name || d.license_number || d.expiry || d.address)
                : !!(d.document_name || "").trim();
            if (!filled) continue;
            const vals = {
                user_id: userId,
                document_name: d.is_license ? "License" : d.document_name.trim(),
                license_number: d.is_license ? (d.license_number || false) : false,
                expiry: (d.is_license || d.has_expiry) ? (d.expiry || false) : false,
                address: d.is_license ? (d.address || false) : false,
                available_to_driver: d.is_license ? true : !!d.available_to_driver,
                custom_details: JSON.stringify((d.details || []).filter(x => x.title || x.value).map(x => ({ title: x.title, value: x.value }))),
                has_reminder: !!(!d.is_license && d.has_expiry && d.expiry && d.has_reminder),
                reminder_days: d.has_reminder ? d.reminder_days : 0,
            };
            if (d.fileChanged) {
                vals.document_file = d.file_data || false;
                vals.file_name = d.file_name || false;
            }
            let docId = d.id;
            if (docId) {
                await this.orm.write("simply.fleet.user.document", [docId], vals);
            } else {
                [docId] = await this.orm.create("simply.fleet.user.document", [vals]);
                d.id = docId;
            }
            if (!d.is_license) await this.orm.call("simply.fleet.user.document", "sf_sync_reminder", [[docId]]);
        }
    }

    /* ── Asset assignment ──────────────────────────────────────── */
    /* Groups first (each with its vehicles and equipment), then assets that
       belong to no group. Ticking a group assigns it as a whole, including
       assets added to it later. */
    get _allAssets() {
        const veh = this.state.vehicles.map(v => ({ key: "v" + v.id, type: "vehicle", id: v.id, name: v.name, group_id: Array.isArray(v.group_id) ? v.group_id[0] : false }));
        const eq = this.state.equipmentList.map(e => ({ key: "e" + e.id, type: "equipment", id: e.id, name: e.name, group_id: Array.isArray(e.group_id) ? e.group_id[0] : false }));
        return veh.concat(eq);
    }
    get assetGroups() {
        const all = this._allAssets;
        return this.state.groups.map(g => ({
            id: g.id, name: g.name,
            assets: all.filter(a => a.group_id === g.id).sort((x, y) => x.name.localeCompare(y.name)),
        }));
    }
    get looseAssets() {
        const gids = new Set(this.state.groups.map(g => g.id));
        return this._allAssets.filter(a => !a.group_id || !gids.has(a.group_id)).sort((x, y) => x.name.localeCompare(y.name));
    }
    get visibleAssetGroups() {
        const kw = (this.state.assetSearch || "").toLowerCase().trim();
        if (!kw) return this.assetGroups;
        return this.assetGroups
            .map(g => g.name.toLowerCase().includes(kw) ? g : { ...g, assets: g.assets.filter(a => a.name.toLowerCase().includes(kw)) })
            .filter(g => g.name.toLowerCase().includes(kw) || g.assets.length);
    }
    get visibleLooseAssets() {
        const kw = (this.state.assetSearch || "").toLowerCase().trim();
        return kw ? this.looseAssets.filter(a => a.name.toLowerCase().includes(kw)) : this.looseAssets;
    }
    isAssetOn(a) {
        const list = a.type === "vehicle" ? this.state.form.assignedVehicleIds : this.state.form.assignedEquipmentIds;
        return list.includes(a.id);
    }
    isGroupOn(g) { return this.state.form.assignedGroupIds.includes(g.id); }
    isGroupExpanded(g) {
        return !!g.assets.length && (!!this.state.expandedGroups[g.id] || !!(this.state.assetSearch || "").trim());
    }
    onToggleGroupExpand(g) {
        if (!g.assets.length) return;
        this.state.expandedGroups[g.id] = !this.state.expandedGroups[g.id];
    }
    onAssetSearch(ev) { this.state.assetSearch = ev.target.value; }
    _setAsset(a, on) {
        const list = a.type === "vehicle" ? this.state.form.assignedVehicleIds : this.state.form.assignedEquipmentIds;
        const idx = list.indexOf(a.id);
        if (on && idx === -1) list.push(a.id);
        else if (!on && idx !== -1) list.splice(idx, 1);
    }
    onToggleAsset(a) {
        const turnOn = !this.isAssetOn(a);
        this._setAsset(a, turnOn);
        if (!turnOn && a.group_id) {
            // The group is no longer assigned as a whole.
            this.state.form.assignedGroupIds = this.state.form.assignedGroupIds.filter(id => id !== a.group_id);
        }
    }
    onToggleGroup(g) {
        const full = this.assetGroups.find(x => x.id === g.id) || g;
        if (this.isGroupOn(g)) {
            this.state.form.assignedGroupIds = this.state.form.assignedGroupIds.filter(id => id !== g.id);
            full.assets.forEach(a => this._setAsset(a, false));
        } else {
            this.state.form.assignedGroupIds.push(g.id);
            full.assets.forEach(a => this._setAsset(a, true));
        }
    }
    get allAssetsSelected() {
        const all = this._allAssets;
        if (!all.length && !this.state.groups.length) return false;
        return all.every(a => this.isAssetOn(a)) && this.state.groups.every(g => this.state.form.assignedGroupIds.includes(g.id));
    }
    onToggleSelectAllAssets() {
        const on = !this.allAssetsSelected;
        this._allAssets.forEach(a => this._setAsset(a, on));
        this.state.form.assignedGroupIds = on ? this.state.groups.map(g => g.id) : [];
    }
    get assignedAssets() {
        return this._allAssets.filter(a => this.isAssetOn(a));
    }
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
        for (const g of this.state.groups) {
            const shouldHave = this.state.form.assignedGroupIds.includes(g.id);
            const has = (g.assigned_user_ids || []).includes(userId);
            if (shouldHave && !has) await this.orm.write("simply.fleet.vehicle.group", [g.id], { assigned_user_ids: [[4, userId]] });
            else if (!shouldHave && has) await this.orm.write("simply.fleet.vehicle.group", [g.id], { assigned_user_ids: [[3, userId]] });
        }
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
