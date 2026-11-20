/** @odoo-module **/

import { Component, useState, useRef, useExternalListener, onWillStart, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Custom-styled Add/Edit Small Equipment page (Simply Fleet reference
   look). Mirrors sf_vehicle_form.js's conventions: photo upload circle,
   creatable Group/Equipment Type dropdowns, active/status toggle, and the
   3-tab layout (Equipment Details / User Assignment / Linked Vehicle) —
   Linked Vehicle replaces Vehicle Specifications/Documents since equipment
   has neither, but does have a single vehicle it can be attached to. */

const PRIMARY_METER_OPTIONS = [
    { value: "km", label: "Kilometers" },
    { value: "miles", label: "Miles" },
    { value: "hours", label: "Hours" },
];
const VEHICLE_STATE_META = {
    active:      { label: "Active", cls: "sf-badge-success" },
    maintenance: { label: "Out of Service", cls: "sf-badge-warning" },
    inactive:    { label: "Inactive", cls: "sf-badge-info" },
};

class SfEquipmentFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_equipment_form_root">
    <div class="sf-hdr">
        <button class="sf-mob-back-btn sf-mob-only" t-on-click="onCancel" aria-label="Back">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Small Equipment' : 'Add Small Equipment'"/></span>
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
        <div class="sf-card sf-form-card" id="sf_equipment_form_card">
            <!-- Mobile-only sub-page back bar — shown only when a mobile
                 Associations link has drilled into Users/Linked Vehicle,
                 so there's a way back to the main scroll (desktop uses the
                 tab bar below instead; mobile hides the tab bar entirely
                 and never shows both at once). -->
            <t t-if="state.activeTab !== 'details'">
                <div class="sf-mob-only sf-eq-mob-subpage-bar" t-on-click="() => this.onSelectTab('details')">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
                    <span><t t-esc="state.activeTab === 'users' ? 'User Assignment' : 'Linked Vehicle'"/></span>
                </div>
            </t>

            <div class="sf-vehicle-tabs sf-desktop-only">
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'details' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('details')">
                    Equipment Details
                    <t t-if="hasDetailsError">
                        <i class="fa fa-exclamation-triangle sf-tab-error-icon" title="This tab has required or invalid fields"/>
                    </t>
                </button>
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'users' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('users')">User Assignment</button>
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'linked_vehicle' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('linked_vehicle')">Linked Vehicle</button>
            </div>

            <!-- ═══════════════ MOBILE: single continuous scroll, 5 cards
                 (Basic Details / Status / Registration & Identification /
                 Configuration / Associations) — matches the reference
                 app's Add/Edit Small Equipment screen exactly. Only shown
                 for the 'details' tab; Associations' two links switch to
                 the existing users/linked_vehicle tab content below. ═══ -->
            <t t-if="state.activeTab === 'details'">
            <div class="sf-mob-only sf-eq-mob-scroll">
                <div class="sf-eq-mob-photo-box" t-on-click="onClickPhotoZone">
                    <t t-if="state.form.photoPreview">
                        <img class="sf-eq-mob-photo-box-img" t-att-src="state.form.photoPreview"/>
                    </t>
                    <t t-else="">
                        <span class="sf-eq-mob-photo-box-plus">+</span>
                        <span class="sf-eq-mob-photo-box-label">Add Image</span>
                    </t>
                </div>

                <div class="sf-eq-mob-card">
                    <div class="sf-eq-mob-card-title">Basic Details</div>
                    <div class="sf-form-field">
                        <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.name ? 'sf-input-invalid' : ''" type="text" placeholder="Equipment Name" t-att-value="state.form.name" t-on-input="(ev) => this.onField('name', ev.target.value)"/>
                    </div>
                    <div class="sf-eq-mob-row2">
                        <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.brand ? 'sf-input-invalid' : ''" type="text" placeholder="Make" t-att-value="state.form.brand" t-on-input="(ev) => this.onField('brand', ev.target.value)"/>
                        <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.model ? 'sf-input-invalid' : ''" type="text" placeholder="Model" t-att-value="state.form.model" t-on-input="(ev) => this.onField('model', ev.target.value)"/>
                    </div>
                    <div class="sf-eq-mob-row2">
                        <input class="sf-form-input" type="number" placeholder="Year" t-att-value="state.form.year" t-on-input="(ev) => this.onField('year', ev.target.value)"/>
                        <div class="sf-dd-wrap" style="width:100%;">
                            <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-att-class="state.attemptedSave and !state.form.equipment_type_id ? 'sf-input-invalid' : ''" t-on-click="() => this.onToggleDd('etype')">
                                <span><t t-esc="selectedEquipmentTypeLabel"/></span>
                            </button>
                            <t t-if="state.dd.open === 'etype'">
                                <div class="sf-dd-backdrop sf-mob-only" t-on-click.stop="() => this.onToggleDd('etype')"/>
                                <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                    <div class="sf-dd-handle-wrap sf-mob-only" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                                    <div class="sf-dd-search">
                                        <input type="text" t-att-value="state.dd.search" t-on-input="onDdSearchInput" placeholder="Search Equipment Types" autofocus="autofocus"/>
                                    </div>
                                    <div class="sf-dd-list">
                                        <div class="sf-dd-item sf-tpl-create-item" style="color:#0d6efd;font-weight:500;" t-on-click="onOpenEtypeModal">Create a new Equipment Type</div>
                                        <t t-foreach="filteredDdOptions" t-as="et" t-key="et.id">
                                            <div class="sf-dd-item" t-att-class="this.isSel(et.id, state.form.equipment_type_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectEquipmentType(et.id)"><t t-esc="et.name"/></div>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>
                </div>

                <div class="sf-eq-mob-card">
                    <div class="sf-eq-mob-card-title">Status</div>
                    <div class="sf-eq-mob-toggle-row">
                        <span class="sf-eq-mob-toggle-label">Status: <i class="fa fa-info-circle" title="Active"/></span>
                        <span class="sf-eq-mob-toggle-right">
                            <span class="sf-eq-mob-toggle-val">Active</span>
                            <label class="sf-toggle-switch">
                                <input type="checkbox" t-att-checked="state.form.active" t-on-change="(ev) => this.onToggleActive(ev.target.checked)"/>
                                <span class="sf-toggle-slider"></span>
                            </label>
                        </span>
                    </div>
                    <div class="sf-eq-mob-toggle-row">
                        <span class="sf-eq-mob-toggle-label">Operational Status: <i class="fa fa-info-circle" title="In service"/></span>
                        <span class="sf-eq-mob-toggle-right">
                            <span class="sf-eq-mob-toggle-val">In service</span>
                            <label class="sf-toggle-switch">
                                <input type="checkbox" t-att-checked="!state.form.out_of_service" t-on-change="(ev) => this.onField('out_of_service', !ev.target.checked)"/>
                                <span class="sf-toggle-slider"></span>
                            </label>
                        </span>
                    </div>
                </div>

                <div class="sf-eq-mob-card">
                    <div class="sf-eq-mob-card-title">Registration &amp; Identification</div>
                    <div class="sf-form-field">
                        <input class="sf-form-input" type="text" placeholder="License" t-att-value="state.form.license_number" t-on-input="(ev) => this.onField('license_number', ev.target.value)"/>
                    </div>
                    <div class="sf-form-field sf-eq-mob-serial-field">
                        <input class="sf-form-input" type="text" placeholder="VIN/Serial #" t-att-value="state.form.serial_number" t-on-input="(ev) => this.onField('serial_number', ev.target.value)"/>
                        <svg class="sf-eq-mob-serial-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="1"/><line x1="7" y1="7" x2="7" y2="17"/><line x1="10" y1="7" x2="10" y2="17"/><line x1="13" y1="7" x2="13" y2="17"/><line x1="16" y1="7" x2="16" y2="17"/><line x1="19" y1="7" x2="19" y2="17"/></svg>
                    </div>
                    <div class="sf-form-field">
                        <div class="sf-dd-wrap" style="width:100%;">
                            <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-on-click="() => this.onToggleDd('group')">
                                <span><t t-esc="selectedGroupLabel"/></span>
                            </button>
                            <t t-if="state.dd.open === 'group'">
                                <div class="sf-dd-backdrop sf-mob-only" t-on-click.stop="() => this.onToggleDd('group')"/>
                                <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                    <div class="sf-dd-handle-wrap sf-mob-only" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                                    <div class="sf-dd-search">
                                        <input type="text" t-att-value="state.dd.search" t-on-input="onDdSearchInput" placeholder="Search or Create a Group" autofocus="autofocus"/>
                                    </div>
                                    <div class="sf-dd-list">
                                        <t t-if="canCreateDdOption">
                                            <div class="sf-dd-item sf-tpl-create-item" t-on-click="() => this.onCreateDdOption('group')">+ Create "<t t-esc="state.dd.search"/>"</div>
                                        </t>
                                        <t t-foreach="filteredDdOptions" t-as="g" t-key="g.id">
                                            <div class="sf-dd-item" t-att-class="this.isSel(g.id, state.form.group_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectGroup(g.id)"><t t-esc="g.name"/></div>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>
                </div>

                <div class="sf-eq-mob-card">
                    <div class="sf-eq-mob-card-title">Configuration</div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Primary Meter</label>
                        <select class="sf-form-select" t-on-change="(ev) => this.onField('primary_meter', ev.target.value)">
                            <t t-foreach="primaryMeterOptions" t-as="pm" t-key="pm.value">
                                <option t-att-value="pm.value" t-att-selected="state.form.primary_meter === pm.value"><t t-esc="pm.label"/></option>
                            </t>
                        </select>
                    </div>
                    <div class="sf-form-field">
                        <input class="sf-form-input" type="number" placeholder="Purchase Price" t-att-value="state.form.purchase_price" t-on-input="(ev) => this.onField('purchase_price', ev.target.value)"/>
                    </div>
                </div>

                <div class="sf-eq-mob-card">
                    <div class="sf-eq-mob-card-title">Associations</div>
                    <div class="sf-eq-mob-assoc-row" t-on-click="() => this.onSelectTab('users')">
                        <span class="sf-eq-mob-assoc-label">Assigned Operators</span>
                        <span class="sf-eq-mob-assoc-link"><t t-esc="assignedUsersList.length"/> operator<t t-if="assignedUsersList.length !== 1">s</t> assigned</span>
                    </div>
                    <div class="sf-eq-mob-assoc-row" t-on-click="() => this.onSelectTab('linked_vehicle')">
                        <span class="sf-eq-mob-assoc-label">Linked Vehicle</span>
                        <span class="sf-eq-mob-assoc-link"><t t-esc="linkedVehicleLabel"/></span>
                    </div>
                </div>
            </div>
            </t>

            <div class="sf-vehicle-form-body">

            <!-- ═══════════════ EQUIPMENT DETAILS TAB (desktop only —
                 mobile's version of this tab is the sf-eq-mob-scroll
                 block above) ═══════════════ -->
            <t t-if="state.activeTab === 'details'">
                <div class="sf-vehicle-details-row sf-desktop-only">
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
                            <label class="sf-form-label">Equipment Name</label>
                            <input class="sf-form-input" name="sf-equipment-name" autocomplete="on" t-att-class="state.attemptedSave and !state.form.name ? 'sf-input-invalid' : ''" type="text" placeholder="Equipment Name" t-att-value="state.form.name" t-on-input="(ev) => this.onField('name', ev.target.value)"/>
                            <t t-if="state.attemptedSave and !state.form.name">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Equipment Type</label>
                            <div class="sf-dd-wrap" style="width:100%;">
                                <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-att-class="state.attemptedSave and !state.form.equipment_type_id ? 'sf-input-invalid' : ''" t-on-click="() => this.onToggleDd('etype')">
                                    <span><t t-esc="selectedEquipmentTypeLabel"/></span>
                                </button>
                                <t t-if="state.dd.open === 'etype'">
                                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                        <div class="sf-dd-search">
                                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                            <input type="text" t-att-value="state.dd.search" t-on-input="onDdSearchInput" placeholder="Search Equipment Types" autofocus="autofocus"/>
                                            <t t-if="state.dd.search">
                                                <button type="button" class="sf-dd-search-clear" t-on-click.stop="() => state.dd.search = ''" aria-label="Clear search">&#10005;</button>
                                            </t>
                                        </div>
                                        <div class="sf-dd-list">
                                            <div class="sf-dd-item sf-tpl-create-item" style="color:#0d6efd;font-weight:500;" t-on-click="onOpenEtypeModal">Create a new Equipment Type</div>
                                            <t t-foreach="filteredDdOptions" t-as="et" t-key="et.id">
                                                <div class="sf-dd-item" t-att-class="this.isSel(et.id, state.form.equipment_type_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectEquipmentType(et.id)"><t t-esc="et.name"/></div>
                                            </t>
                                            <t t-if="filteredDdOptions.length === 0">
                                                <div class="sf-dd-empty">No matches</div>
                                            </t>
                                        </div>
                                    </div>
                                </t>
                            </div>
                            <t t-if="state.attemptedSave and !state.form.equipment_type_id">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Make</label>
                            <input class="sf-form-input" name="sf-equipment-make" autocomplete="on" t-att-class="state.attemptedSave and !state.form.brand ? 'sf-input-invalid' : ''" type="text" placeholder="Make" t-att-value="state.form.brand" t-on-input="(ev) => this.onField('brand', ev.target.value)"/>
                            <t t-if="state.attemptedSave and !state.form.brand">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Model</label>
                            <input class="sf-form-input" name="sf-equipment-model" autocomplete="on" t-att-class="state.attemptedSave and !state.form.model ? 'sf-input-invalid' : ''" type="text" placeholder="Model" t-att-value="state.form.model" t-on-input="(ev) => this.onField('model', ev.target.value)"/>
                            <t t-if="state.attemptedSave and !state.form.model">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Year</label>
                            <input class="sf-form-input" type="number" placeholder="Year" t-att-value="state.form.year" t-on-input="(ev) => this.onField('year', ev.target.value)"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Primary Meter</label>
                            <select class="sf-form-select" t-on-change="(ev) => this.onField('primary_meter', ev.target.value)">
                                <t t-foreach="primaryMeterOptions" t-as="pm" t-key="pm.value">
                                    <option t-att-value="pm.value" t-att-selected="state.form.primary_meter === pm.value"><t t-esc="pm.label"/></option>
                                </t>
                            </select>
                        </div>

                        <div class="sf-vehicle-divider-full" style="width:610px;"></div>

                        <div class="sf-form-field" style="margin-left:-6px;display:flex;flex-direction:row;align-items:center;gap:16px;">
                            <div>
                                <label class="sf-form-label">Linked Vehicle</label>
                                <div class="sf-log-detail-value"><t t-esc="linkedVehicleLabel"/></div>
                            </div>
                            <button type="button" class="sf-add-outline-btn" t-on-click="() => this.onSelectTab('linked_vehicle')">Manage</button>
                        </div>

                        </div>
                      </div>
                    </div>

                    <div class="sf-vehicle-details-col">
                        <div class="sf-form-field">
                            <label class="sf-form-label">License #</label>
                            <input class="sf-form-input" name="sf-equipment-license" autocomplete="on" type="text" placeholder="License #" t-att-value="state.form.license_number" t-on-input="(ev) => this.onField('license_number', ev.target.value)"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">VIN / Serial #</label>
                            <input class="sf-form-input" name="sf-equipment-serial" autocomplete="on" type="text" placeholder="VIN / Serial #" t-att-value="state.form.serial_number" t-on-input="(ev) => this.onField('serial_number', ev.target.value)"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Group <t t-if="selectedGroupVehicleCount"><span class="sf-sb-ci-badge"><t t-esc="selectedGroupVehicleCount"/></span></t></label>
                            <div class="sf-dd-wrap" style="width:100%;">
                                <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-on-click="() => this.onToggleDd('group')">
                                    <span><t t-esc="selectedGroupLabel"/></span>
                                </button>
                                <t t-if="state.dd.open === 'group'">
                                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                        <div class="sf-dd-search">
                                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                            <input type="text" t-att-value="state.dd.search" t-on-input="onDdSearchInput" placeholder="Search or Create a Group" autofocus="autofocus"/>
                                            <t t-if="state.dd.search">
                                                <button type="button" class="sf-dd-search-clear" t-on-click.stop="() => state.dd.search = ''" aria-label="Clear search">&#10005;</button>
                                            </t>
                                        </div>
                                        <div class="sf-dd-list">
                                            <t t-if="canCreateDdOption">
                                                <div class="sf-dd-item sf-tpl-create-item" t-on-click="() => this.onCreateDdOption('group')">+ Create "<t t-esc="state.dd.search"/>"</div>
                                            </t>
                                            <t t-foreach="filteredDdOptions" t-as="g" t-key="g.id">
                                                <div class="sf-dd-item" t-att-class="this.isSel(g.id, state.form.group_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectGroup(g.id)"><t t-esc="g.name"/></div>
                                            </t>
                                            <t t-if="filteredDdOptions.length === 0 and !canCreateDdOption">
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
                                    <input type="checkbox" t-att-checked="state.form.active" t-on-change="(ev) => this.onToggleActive(ev.target.checked)"/>
                                    <span class="sf-toggle-slider"></span>
                                </label>
                                <span class="sf-toggle-status-label"><t t-esc="state.form.active ? 'Active' : 'Inactive'"/></span>
                            </div>
                        </div>

                        <label class="sf-mf-checkbox-row2" style="margin-top:36px;">
                            <input type="checkbox" t-att-checked="state.form.out_of_service" t-on-change="(ev) => this.onField('out_of_service', ev.target.checked)"/>
                            Equipment out of service
                        </label>

                        <div class="sf-form-field" style="margin-top:12px;">
                            <label class="sf-form-label">Purchase Price</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" type="number" placeholder="0" t-att-value="state.form.purchase_price" t-on-input="(ev) => this.onField('purchase_price', ev.target.value)"/>
                                <span class="sf-input-suffix">INR</span>
                            </div>
                        </div>

                    </div>
                </div>
            </t>

            <!-- ═══════════════ USER ASSIGNMENT TAB ═══════════════ -->
            <t t-if="state.activeTab === 'users'">
                <div class="sf-userassign-row">
                    <div class="sf-userassign-col">
                        <div class="sf-form-label sf-userassign-heading">Users to be assigned to this equipment</div>
                        <div class="sf-userassign-box">
                            <input class="sf-userassign-search-inner" type="text" placeholder="User Name" t-att-value="state.userSearchText" t-on-input="onUserSearchInput"/>
                            <label class="sf-userassign-selectall-inner">
                                <input type="checkbox" t-att-checked="isAllUsersSelected" t-on-change="onToggleSelectAllUsers"/>
                                Select All
                            </label>
                            <div class="sf-userassign-scroll">
                                <t t-foreach="filteredUsersForAssignment" t-as="u" t-key="u.id">
                                    <label class="sf-userassign-item">
                                        <input type="checkbox" t-att-checked="state.form.assigned_user_ids.includes(u.id)" t-on-change="() => this.onToggleAssignedUser(u.id)"/>
                                        <t t-esc="u.name"/>
                                    </label>
                                </t>
                                <t t-if="filteredUsersForAssignment.length === 0">
                                    <div class="sf-dd-empty">No users found</div>
                                </t>
                            </div>
                        </div>
                    </div>
                    <div class="sf-userassign-col">
                        <div class="sf-form-label sf-userassign-heading">Assigned Users</div>
                        <div class="sf-userassign-box sf-userassign-assigned-box">
                            <t t-if="assignedUsersList.length === 0">
                                <div class="sf-userassign-empty">No users assigned</div>
                            </t>
                            <t t-else="">
                                <div class="sf-userassign-scroll">
                                    <t t-foreach="assignedUsersList" t-as="u" t-key="u.id">
                                        <div class="sf-userassign-item sf-userassign-assigned-item">
                                            <span><t t-esc="u.name"/></span>
                                            <span class="sf-userassign-remove" t-on-click="() => this.onToggleAssignedUser(u.id)">&#10005;</span>
                                        </div>
                                    </t>
                                </div>
                            </t>
                        </div>
                    </div>
                </div>
            </t>

            <!-- ═══════════════ LINKED VEHICLE TAB ═══════════════ -->
            <t t-if="state.activeTab === 'linked_vehicle'">
                <t t-if="state.form.linked_vehicle_id">
                    <div class="sf-vehicle-specs-heading" style="margin-top:0;margin-bottom:16px;">Currently Linked Vehicle</div>
                    <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border:1px solid #e2e8f0;border-radius:6px;background:#ffffff;width:100%;box-sizing:border-box;">
                        <div style="display:flex;align-items:center;gap:12px;">
                            <span class="sf-asset-avatar" style="width:40px;height:40px;">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                            </span>
                            <span class="sf-log-detail-veh-link" t-on-click="() => this.onSelectTab('linked_vehicle')"><t t-esc="linkedVehicleLabel"/></span>
                        </div>
                        <button type="button" class="sf-add-outline-btn" t-on-click="() => this.onSelectVehicle('')">Unlink</button>
                    </div>
                </t>
                <t t-else="">
                    <div class="sf-vehicle-specs-heading" style="margin-top:0;">Link a Vehicle</div>
                    <div class="sf-form-field" style="max-width:400px;margin-top:16px;">
                        <label class="sf-form-label">Select Vehicle</label>
                        <div class="sf-dd-wrap" style="width:100%;">
                            <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-on-click="() => this.onToggleDd('vehicle')">
                                <span><t t-esc="'Search vehicles'"/></span>
                            </button>
                            <t t-if="state.dd.open === 'vehicle'">
                                <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                    <div class="sf-dd-search">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                        <input type="text" t-att-value="state.dd.search" t-on-input="onDdSearchInput" placeholder="Search Vehicles" autofocus="autofocus"/>
                                        <t t-if="state.dd.search">
                                            <button type="button" class="sf-dd-search-clear" t-on-click.stop="() => state.dd.search = ''" aria-label="Clear search">&#10005;</button>
                                        </t>
                                    </div>
                                    <div class="sf-dd-list">
                                        <t t-foreach="filteredDdOptions" t-as="v" t-key="v.id">
                                            <div class="sf-dd-item" style="justify-content:space-between;white-space:normal;overflow:visible;text-overflow:clip;" t-on-click="() => this.onSelectVehicle(v.id)">
                                                <span style="flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><t t-esc="v.name"/></span>
                                                <span style="flex:0 0 auto;margin-left:8px;" t-attf-class="sf-badge {{vehicleStateMeta(v.state).cls}}"><t t-esc="vehicleStateMeta(v.state).label"/></span>
                                            </div>
                                        </t>
                                        <t t-if="filteredDdOptions.length === 0">
                                            <div class="sf-dd-empty">No matches</div>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                        <div class="sf-task-recurring-hint" style="margin-left:0;padding-top:3px;">Select a vehicle and click Save to link it to this equipment.</div>
                    </div>
                </t>

                <div class="sf-vehicle-divider-full"></div>

                <div class="sf-vehicle-specs-heading" style="margin-top:0;margin-bottom:16px;">Link History</div>
                <table class="sf-tbl">
                    <thead>
                        <tr class="sf-col-row">
                            <th>Vehicle Name</th>
                            <th>License Plate</th>
                            <th>Start Date</th>
                            <th>End Date</th>
                            <th>Linked By</th>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="state.linkHistory.length === 0">
                            <tr>
                                <td colspan="5" style="text-align:center;padding:32px 0;color:#6c757d;">No history found</td>
                            </tr>
                        </t>
                        <t t-foreach="state.linkHistory" t-as="h" t-key="h.id">
                            <tr class="sf-row">
                                <td><t t-esc="h.vehicle_name"/></td>
                                <td><t t-esc="h.license_plate || '-'"/></td>
                                <td><t t-esc="h.start_date || '-'"/></td>
                                <td><t t-esc="h.end_date || '-'"/></td>
                                <td><t t-esc="h.linked_by_name || '-'"/></td>
                            </tr>
                        </t>
                    </tbody>
                </table>
            </t>

            </div>
        </div>
    </t>

    <!-- ═══════════════ ADD EQUIPMENT TYPE MODAL ═══════════════ -->
    <t t-if="state.showEtypeModal">
        <div class="sf-mf-overlay" t-on-click="onCloseEtypeModal">
            <div class="sf-task-modal" style="width:420px;" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Add Equipment Type</span>
                    <button class="sf-mf-close" t-on-click="onCloseEtypeModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Equipment Type</label>
                        <input class="sf-form-input" type="text" placeholder="Equipment Type" t-att-value="state.etypeModalValue" t-on-input="onEtypeModalInput" autofocus="autofocus"/>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveEtypeModal">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ PHOTO VIEWER ═══════════════ -->
    <t t-if="state.showPhotoViewer">
        <div class="sf-imgviewer-overlay" t-on-click="onClosePhotoViewer">
            <div class="sf-imgviewer-dialog" t-on-click.stop="() => {}">
                <div class="sf-imgviewer-toolbar">
                    <span class="sf-imgviewer-page">Equipment Photo</span>
                    <button type="button" class="sf-imgviewer-close" t-on-click="onClosePhotoViewer">&#10005;</button>
                </div>
                <div class="sf-imgviewer-body">
                    <img t-att-src="state.form.photoPreview"/>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ INACTIVE WARNING MODAL ═══════════════ -->
    <t t-if="state.showInactiveWarning">
        <div class="sf-mf-overlay" t-on-click="onCloseInactiveWarning">
            <div class="sf-confirm-dialog" style="width:460px;padding:20px 24px;" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseInactiveWarning">&#10005;</span>
                <div style="display:flex;align-items:flex-start;gap:12px;padding-right:16px;">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#f0ad4e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;margin-top:2px;"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    <div class="sf-confirm-text" style="margin-bottom:0;padding-right:0;">Inactivating an equipment will delete all associated reminders and unlink its linked vehicle, if any.</div>
                </div>
            </div>
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        this.photoInputRef = useRef("photoInput");
        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap")) {
                this.state.dd.open = null;
            }
        });

        /* Mobile bottom-sheet drag (Equipment Type/Group picker) —
           imperative, not state-driven, so dragging stays smooth (no
           re-render per pointermove). Copied from sf_issue_form.js. */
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

            equipmentTypes: [],
            groups: [],
            vehicles: [],
            users: [],
            userSearchText: "",
            linkHistory: [],

            dd: { open: null, search: "" },

            showEtypeModal: false,
            showInactiveWarning: false,
            showPhotoViewer: false,
            etypeModalValue: "",

            form: {
                name: "",
                equipment_type_id: "",
                brand: "",
                model: "",
                year: "",
                license_number: "",
                serial_number: "",
                primary_meter: "km",
                group_id: "",
                linked_vehicle_id: "",
                purchase_price: "",
                assigned_user_ids: [],
                active: true,
                out_of_service: false,
                image_1920: "",
                photoPreview: "",
            },
        });

        onWillStart(async () => { await this._load(); });
    }

    async _load() {
        const [equipmentTypes, groups, vehicles, users] = await Promise.all([
            this.orm.searchRead("simply.fleet.equipment.type", [], ["id", "name", "code"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.vehicle.group", [], ["id", "name", "vehicle_count"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.vehicle", [], ["id", "name", "license_number", "state"], { limit: 0 }),
            this.orm.searchRead("res.users", [["share", "=", false]], ["id", "name"], { limit: 0 }),
        ]);
        this.state.equipmentTypes = equipmentTypes;
        this.state.groups = groups;
        this.state.vehicles = vehicles;
        this.state.users = users;

        if (this.state.resId) {
            const [rec] = await this.orm.read("simply.fleet.equipment", [this.state.resId], [
                "name", "equipment_type_id", "brand", "model", "year", "license_number", "serial_number", "primary_meter",
                "group_id", "linked_vehicle_id", "purchase_price", "assigned_user_ids", "active", "state", "image_1920",
            ]);
            Object.assign(this.state.form, {
                name: rec.name || "",
                equipment_type_id: Array.isArray(rec.equipment_type_id) ? rec.equipment_type_id[0] : "",
                brand: rec.brand || "",
                model: rec.model || "",
                year: rec.year || "",
                license_number: rec.license_number || "",
                serial_number: rec.serial_number || "",
                primary_meter: rec.primary_meter || "km",
                group_id: Array.isArray(rec.group_id) ? rec.group_id[0] : "",
                linked_vehicle_id: Array.isArray(rec.linked_vehicle_id) ? rec.linked_vehicle_id[0] : "",
                purchase_price: rec.purchase_price || "",
                assigned_user_ids: rec.assigned_user_ids || [],
                active: rec.active !== false,
                out_of_service: rec.state === "maintenance",
                image_1920: rec.image_1920 || "",
                photoPreview: rec.image_1920 ? ("data:image/png;base64," + rec.image_1920) : "",
            });

            const historyRecs = await this.orm.searchRead(
                "simply.fleet.equipment.vehicle.link",
                [["equipment_id", "=", this.state.resId]],
                ["id", "vehicle_id", "start_date", "end_date", "linked_by"],
                { limit: 0 }
            );
            this.state.linkHistory = historyRecs.map(h => {
                const vId = Array.isArray(h.vehicle_id) ? h.vehicle_id[0] : false;
                const v = this.state.vehicles.find(v => v.id === vId);
                return {
                    id: h.id,
                    vehicle_name: Array.isArray(h.vehicle_id) ? h.vehicle_id[1] : "-",
                    license_plate: v ? (v.license_number || "-") : "-",
                    start_date: h.start_date || "-",
                    end_date: h.end_date || "-",
                    linked_by_name: Array.isArray(h.linked_by) ? h.linked_by[1] : "-",
                };
            });
        }

        this.state.loading = false;
    }

    isSel(id, formVal) { return String(id) === String(formVal); }
    vehicleStateMeta(state) { return VEHICLE_STATE_META[state] || VEHICLE_STATE_META.active; }
    onField(key, value) { this.state.form[key] = value; }
    onToggleActive(checked) {
        this.state.form.active = checked;
        if (!checked) {
            this.state.form.linked_vehicle_id = "";
            this.state.showInactiveWarning = true;
        }
    }
    onCloseInactiveWarning() { this.state.showInactiveWarning = false; }
    onSelectTab(tab) { this.state.activeTab = tab; }
    get hasDetailsError() { return this.state.attemptedSave && (!this.state.form.name || !this.state.form.equipment_type_id || !this.state.form.brand || !this.state.form.model); }
    get primaryMeterOptions() { return PRIMARY_METER_OPTIONS; }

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

    get selectedEquipmentTypeLabel() {
        if (!this.state.form.equipment_type_id) return "Select or Create an Equipment Type";
        const et = this.state.equipmentTypes.find(et => this.isSel(et.id, this.state.form.equipment_type_id));
        return et ? et.name : "Select or Create an Equipment Type";
    }
    onSelectEquipmentType(id) {
        this.state.form.equipment_type_id = id;
        this.state.dd.open = null;
    }

    get selectedGroupLabel() {
        if (!this.state.form.group_id) return "Select or Create a Group";
        const g = this.state.groups.find(g => this.isSel(g.id, this.state.form.group_id));
        return g ? g.name : "Select or Create a Group";
    }
    get selectedGroupVehicleCount() {
        if (!this.state.form.group_id) return 0;
        const g = this.state.groups.find(g => this.isSel(g.id, this.state.form.group_id));
        return g ? (g.vehicle_count || 0) : 0;
    }
    onSelectGroup(id) {
        this.state.form.group_id = id;
        this.state.dd.open = null;
    }

    get linkedVehicleLabel() {
        if (!this.state.form.linked_vehicle_id) return "No vehicle linked";
        const v = this.state.vehicles.find(v => this.isSel(v.id, this.state.form.linked_vehicle_id));
        return v ? v.name : "No vehicle linked";
    }
    onSelectVehicle(id) {
        this.state.form.linked_vehicle_id = id;
        this.state.dd.open = null;
    }

    /* ── Generic creatable-dropdown helper (Group / Equipment Type / Vehicle) ── */
    get ddListFor() {
        if (this.state.dd.open === "group") return this.state.groups;
        if (this.state.dd.open === "etype") return this.state.equipmentTypes;
        if (this.state.dd.open === "vehicle") return this.state.vehicles;
        return [];
    }
    get filteredDdOptions() {
        const kw = (this.state.dd.search || "").toLowerCase().trim();
        let list = this.ddListFor;
        if (kw) list = list.filter(o => (o.name || "").toLowerCase().includes(kw));
        return list;
    }
    get canCreateDdOption() {
        if (this.state.dd.open === "vehicle") return false;
        const kw = (this.state.dd.search || "").trim();
        if (!kw) return false;
        return !this.ddListFor.some(o => (o.name || "").toLowerCase() === kw.toLowerCase());
    }
    onToggleDd(kind) {
        this.state.dd.open = this.state.dd.open === kind ? null : kind;
        this.state.dd.search = "";
    }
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
    onDdSearchInput(ev) { this.state.dd.search = ev.target.value; }
    async onCreateDdOption(kind) {
        const name = (this.state.dd.search || "").trim();
        if (!name || kind !== "group") return;
        const [newId] = await this.orm.create("simply.fleet.vehicle.group", [{ name }]);
        this.state.groups.push({ id: newId, name, vehicle_count: 0 });
        this.onSelectGroup(newId);
    }

    /* ── Add Equipment Type modal ────────────────────────────────── */
    onOpenEtypeModal() {
        this.state.showEtypeModal = true;
        this.state.etypeModalValue = "";
    }
    onCloseEtypeModal() {
        this.state.showEtypeModal = false;
    }
    onEtypeModalInput(ev) { this.state.etypeModalValue = ev.target.value; }
    async onSaveEtypeModal() {
        const name = (this.state.etypeModalValue || "").trim();
        if (!name) return;
        const [newId] = await this.orm.create("simply.fleet.equipment.type", [{ name }]);
        this.state.equipmentTypes.push({ id: newId, name });
        this.onSelectEquipmentType(newId);
        this.state.showEtypeModal = false;
        this.state.dd.open = null;
    }

    /* ── User Assignment ─────────────────────────────────────── */
    get filteredUsersForAssignment() {
        const kw = (this.state.userSearchText || "").toLowerCase().trim();
        let list = this.state.users;
        if (kw) list = list.filter(u => (u.name || "").toLowerCase().includes(kw));
        return list;
    }
    get assignedUsersList() {
        const ids = this.state.form.assigned_user_ids;
        return this.state.users.filter(u => ids.includes(u.id));
    }
    get isAllUsersSelected() {
        const list = this.filteredUsersForAssignment;
        if (!list.length) return false;
        return list.every(u => this.state.form.assigned_user_ids.includes(u.id));
    }
    onUserSearchInput(ev) { this.state.userSearchText = ev.target.value; }
    onToggleAssignedUser(id) {
        const ids = this.state.form.assigned_user_ids;
        const idx = ids.indexOf(id);
        if (idx === -1) ids.push(id);
        else ids.splice(idx, 1);
    }
    onToggleSelectAllUsers(ev) {
        const ids = this.state.form.assigned_user_ids;
        const filteredIds = this.filteredUsersForAssignment.map(u => u.id);
        if (ev.target.checked) {
            filteredIds.forEach(id => { if (!ids.includes(id)) ids.push(id); });
        } else {
            filteredIds.forEach(id => {
                const idx = ids.indexOf(id);
                if (idx !== -1) ids.splice(idx, 1);
            });
        }
    }

    async onCancel() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_equipment_shell" });
    }

    async onSave() {
        this.state.attemptedSave = true;
        if (!this.state.form.name || !this.state.form.equipment_type_id || !this.state.form.brand || !this.state.form.model) {
            this.state.activeTab = "details";
            return;
        }

        const f = this.state.form;
        const vals = {
            name: f.name,
            equipment_type_id: parseInt(f.equipment_type_id),
            brand: f.brand || false,
            model: f.model || false,
            year: f.year !== "" ? parseInt(f.year) : false,
            license_number: f.license_number || false,
            serial_number: f.serial_number || false,
            primary_meter: f.primary_meter || "km",
            group_id: f.group_id ? parseInt(f.group_id) : false,
            linked_vehicle_id: f.linked_vehicle_id ? parseInt(f.linked_vehicle_id) : false,
            purchase_price: f.purchase_price !== "" ? parseFloat(f.purchase_price) : 0,
            assigned_user_ids: [[6, 0, f.assigned_user_ids]],
            active: f.active,
            state: f.out_of_service ? "maintenance" : "active",
            image_1920: f.image_1920 || false,
        };

        let resId = this.state.resId;
        const isNew = !resId;
        if (resId) {
            await this.orm.write("simply.fleet.equipment", [resId], vals);
        } else {
            const created = await this.orm.create("simply.fleet.equipment", [vals]);
            resId = created[0];
        }

        const closeNotif = this.notification.add(
            isNew ? "Equipment added successfully" : "Equipment updated successfully",
            { type: "success", sticky: false }
        );
        setTimeout(() => {
            try {
                if (typeof closeNotif === "function") closeNotif();
                else if (closeNotif && typeof closeNotif.close === "function") closeNotif.close();
            } catch (e) { /* no-op */ }
        }, 2000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_equipment_shell" });
    }
}

registry.category("actions").add("sf_equipment_form", SfEquipmentFormView);
