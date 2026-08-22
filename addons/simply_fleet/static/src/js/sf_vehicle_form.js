/** @odoo-module **/

import { Component, useState, useRef, useExternalListener, onWillStart, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Custom-styled Add/Edit Vehicle page (Simply Fleet reference look).
   Replaces the native ir.actions.act_window form for simply.fleet.vehicle
   create/edit, matching the reference app's 4-tab layout: Vehicle Details,
   Vehicle Specifications, Documents Added, User Assignment. Mirrors
   sf_trip_form.js's in-form tab pattern and sf_issue_form.js/
   sf_work_order_form.js's dropdown/attachment conventions.

   Documents Added: for an existing vehicle (resId set), document rows are
   simply.fleet.document records and CRUD hits the ORM immediately. For a
   new vehicle (no resId yet), rows are staged locally and created only
   after the vehicle itself is saved — mirrors the attachment-staging
   pattern used elsewhere in this module. */

const FUEL_TYPE_OPTIONS = [
    { value: "petrol", label: "Petrol" },
    { value: "diesel", label: "Diesel" },
    { value: "cng", label: "CNG" },
    { value: "electric", label: "Electric" },
    { value: "hybrid", label: "Hybrid" },
    { value: "lpg", label: "LPG" },
    { value: "other", label: "Other" },
];
const PRIMARY_METER_OPTIONS = [
    { value: "km", label: "Kilometers" },
    { value: "miles", label: "Miles" },
    { value: "hours", label: "Hours" },
];

let _docSeq = 1;
let _specSeq = 1;
let _docDetailSeq = 1;

class SfVehicleFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_vehicle_form_root">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Vehicle' : 'Add Vehicle'"/></span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-save-btn" t-on-click="onSave">Save</button>
            <button class="sf-cancel-btn" t-on-click="onCancel">Cancel</button>
        </div>
    </div>

    <t t-if="state.loading">
        <div class="sf-card sf-form-card">
            <div class="sf-loading">Loading&#8230;</div>
        </div>
    </t>
    <t t-else="">
        <div class="sf-card sf-form-card" id="sf_vehicle_form_card">
            <div class="sf-vehicle-tabs">
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'details' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('details')">
                    Vehicle Details
                    <t t-if="hasDetailsError">
                        <i class="fa fa-exclamation-triangle sf-tab-error-icon" title="This tab has required or invalid fields"/>
                    </t>
                </button>
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'specs' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('specs')">
                    Vehicle Specifications
                    <t t-if="hasSpecsError">
                        <i class="fa fa-exclamation-triangle sf-tab-error-icon" title="This tab has required or invalid fields"/>
                    </t>
                </button>
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'documents' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('documents')">
                    <t t-esc="state.documents.length"/> Documents Added
                    <t t-if="hasDocumentsError">
                        <i class="fa fa-exclamation-triangle sf-tab-error-icon" title="This tab has required or invalid fields"/>
                    </t>
                </button>
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'users' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('users')">User Assignment</button>
            </div>

            <div class="sf-vehicle-form-body">

            <!-- ═══════════════ VEHICLE DETAILS TAB ═══════════════ -->
            <t t-if="state.activeTab === 'details'">
                <div class="sf-vehicle-details-row">
                    <div class="sf-vehicle-details-col sf-vehicle-details-col-primary">
                      <div class="sf-vehicle-photo-row">
                        <div class="sf-photo-block">
                            <div class="sf-photo-upload-circle" t-on-click="onClickPhotoZone">
                                <t t-if="state.form.photoPreview">
                                    <img t-att-src="state.form.photoPreview"/>
                                </t>
                                <t t-else="">
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                    <span class="sf-photo-upload-label">Upload Photo</span>
                                </t>
                            </div>
                            <input type="file" accept="image/*" class="sf-attach-file-input" t-ref="photoInput" t-on-change="onPhotoFileChange" style="display:none;"/>
                        </div>
                        <div class="sf-vehicle-fields-col">

                        <div class="sf-form-field">
                            <label class="sf-form-label">Vehicle Name</label>
                            <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.name ? 'sf-input-invalid' : ''" type="text" placeholder="Vehicle Name" t-att-value="state.form.name" t-on-input="(ev) => this.onField('name', ev.target.value)"/>
                            <t t-if="state.attemptedSave and !state.form.name">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Vehicle Type</label>
                            <select class="sf-form-select" t-att-class="state.attemptedSave and !state.form.vehicle_type_id ? 'sf-input-invalid' : ''" t-on-change="(ev) => this.onField('vehicle_type_id', ev.target.value)">
                                <option value="" t-att-selected="state.form.vehicle_type_id === ''">Select Vehicle Type</option>
                                <t t-foreach="state.vehicleTypes" t-as="vt" t-key="vt.id">
                                    <option t-att-value="vt.id" t-att-selected="this.isSel(vt.id, state.form.vehicle_type_id)"><t t-esc="vt.name"/></option>
                                </t>
                            </select>
                            <t t-if="state.attemptedSave and !state.form.vehicle_type_id">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Make</label>
                            <input class="sf-form-input" type="text" placeholder="Make" t-att-value="state.form.brand" t-on-input="(ev) => this.onField('brand', ev.target.value)"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Model</label>
                            <input class="sf-form-input" type="text" placeholder="Model" t-att-value="state.form.model" t-on-input="(ev) => this.onField('model', ev.target.value)"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Year</label>
                            <input class="sf-form-input" type="number" placeholder="Year" t-att-value="state.form.year" t-on-input="(ev) => this.onField('year', ev.target.value)"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Current Odometer</label>
                            <t t-if="!state.showOdoEdit">
                                <div class="sf-odo-display-row">
                                    <span class="sf-odo-value-blue"><t t-esc="currentOdometerDisplay"/></span>
                                    <button type="button" class="sf-odo-edit-btn" title="Edit" t-on-click="onToggleOdoEdit">
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                                    </button>
                                </div>
                            </t>
                            <t t-else="">
                                <div class="sf-input-suffix-wrap">
                                    <input class="sf-form-input" type="number" t-att-value="state.form.initial_odometer" t-on-input="(ev) => this.onField('initial_odometer', ev.target.value)" t-on-blur="onOdoEditBlur" autofocus="autofocus"/>
                                    <span class="sf-input-suffix">Km</span>
                                </div>
                                <div class="sf-task-recurring-hint" style="margin-left:0;">*Overriding the odometer might lead to a change in fuel efficiency values and triggering of reminders.</div>
                            </t>
                        </div>

                        </div>
                      </div>
                    </div>

                    <div class="sf-vehicle-details-col">
                        <div class="sf-form-field">
                            <label class="sf-form-label">License #</label>
                            <input class="sf-form-input" type="text" placeholder="License #" t-att-value="state.form.license_number" t-on-input="(ev) => this.onField('license_number', ev.target.value)"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">VIN / Serial #</label>
                            <input class="sf-form-input" type="text" placeholder="VIN / Serial #" t-att-value="state.form.chassis_number" t-on-input="(ev) => this.onField('chassis_number', ev.target.value)"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Group</label>
                            <div class="sf-dd-wrap">
                                <button type="button" class="sf-form-select sf-dd-toggle" t-on-click="() => this.onToggleDd('group')">
                                    <span><t t-esc="selectedGroupLabel"/></span>
                                </button>
                                <t t-if="state.dd.open === 'group'">
                                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                        <div class="sf-dd-search">
                                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                            <input type="text" t-att-value="state.dd.search" t-on-input="onDdSearchInput" placeholder="Search or Create a Group" autofocus="autofocus"/>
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
                                    <input type="checkbox" t-att-checked="state.form.active" t-on-change="(ev) => this.onField('active', ev.target.checked)"/>
                                    <span class="sf-toggle-slider"></span>
                                </label>
                                <span class="sf-toggle-status-label"><t t-esc="state.form.active ? 'Active' : 'Inactive'"/></span>
                            </div>
                        </div>

                        <label class="sf-mf-checkbox-row2" style="margin-top:4px;">
                            <input type="checkbox" t-att-checked="state.form.out_of_service" t-on-change="(ev) => this.onField('out_of_service', ev.target.checked)"/>
                            Vehicle out of service
                        </label>
                    </div>
                </div>

                <div class="sf-vehicle-divider-full"></div>

                <div class="sf-vehicle-details-row">
                    <div class="sf-vehicle-details-col sf-vehicle-details-col-primary">
                      <div class="sf-vehicle-photo-row">
                        <div class="sf-photo-block-spacer"></div>
                        <div class="sf-vehicle-fields-col">

                        <div class="sf-form-field">
                            <label class="sf-form-label">Fuel Type</label>
                            <select class="sf-form-select" t-on-change="(ev) => this.onField('fuel_type', ev.target.value)">
                                <option value="" t-att-selected="state.form.fuel_type === ''">Select Fuel Type</option>
                                <t t-foreach="fuelTypeOptions" t-as="ft" t-key="ft.value">
                                    <option t-att-value="ft.value" t-att-selected="state.form.fuel_type === ft.value"><t t-esc="ft.label"/></option>
                                </t>
                            </select>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Purchase Price</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" type="number" placeholder="0" t-att-value="state.form.purchase_price" t-on-input="(ev) => this.onField('purchase_price', ev.target.value)"/>
                                <span class="sf-input-suffix">INR</span>
                            </div>
                        </div>
                        </div>
                      </div>
                    </div>

                    <div class="sf-vehicle-details-col">
                        <div class="sf-form-field">
                            <label class="sf-form-label">Primary Meter</label>
                            <select class="sf-form-select" t-on-change="(ev) => this.onField('primary_meter', ev.target.value)">
                                <t t-foreach="primaryMeterOptions" t-as="pm" t-key="pm.value">
                                    <option t-att-value="pm.value" t-att-selected="state.form.primary_meter === pm.value"><t t-esc="pm.label"/></option>
                                </t>
                            </select>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Starting Odo</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" type="number" placeholder="Starting Odo" t-att-value="state.form.initial_odometer" t-on-input="(ev) => this.onField('initial_odometer', ev.target.value)"/>
                                <span class="sf-input-suffix">Km</span>
                            </div>
                        </div>
                    </div>
                </div>
            </t>

            <!-- ═══════════════ VEHICLE SPECIFICATIONS TAB ═══════════════ -->
            <t t-if="state.activeTab === 'specs'">
                <div class="sf-vehicle-specs-wrap">
                    <div class="sf-vehicle-specs-heading">Vehicle Specifications</div>
                    <div class="sf-vehicle-divider-full sf-vehicle-specs-hr"></div>
                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Width</label>
                            <input class="sf-form-input" type="number" placeholder="Width" t-att-value="state.form.spec_width" t-on-input="(ev) => this.onField('spec_width', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Height</label>
                            <input class="sf-form-input" type="number" placeholder="Height" t-att-value="state.form.spec_height" t-on-input="(ev) => this.onField('spec_height', ev.target.value)"/>
                        </div>
                    </div>
                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Length</label>
                            <input class="sf-form-input" type="number" placeholder="Length" t-att-value="state.form.spec_length" t-on-input="(ev) => this.onField('spec_length', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Weight</label>
                            <input class="sf-form-input" type="number" placeholder="Weight" t-att-value="state.form.spec_weight" t-on-input="(ev) => this.onField('spec_weight', ev.target.value)"/>
                        </div>
                    </div>
                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Cargo Volume</label>
                            <input class="sf-form-input" type="number" placeholder="Cargo Volume" t-att-value="state.form.spec_cargo_volume" t-on-input="(ev) => this.onField('spec_cargo_volume', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Max Payload</label>
                            <input class="sf-form-input" type="number" placeholder="Max Payload" t-att-value="state.form.spec_max_payload" t-on-input="(ev) => this.onField('spec_max_payload', ev.target.value)"/>
                        </div>
                    </div>

                    <div class="sf-vehicle-specs-heading">Tire Information</div>
                    <div class="sf-vehicle-divider-full sf-vehicle-specs-hr"></div>
                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Front Tire Info</label>
                            <input class="sf-form-input" type="text" placeholder="Front Tire Info" t-att-value="state.form.front_tire_info" t-on-input="(ev) => this.onField('front_tire_info', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Front Tire PSI</label>
                            <input class="sf-form-input" type="number" placeholder="Front Tire PSI" t-att-value="state.form.front_tire_psi" t-on-input="(ev) => this.onField('front_tire_psi', ev.target.value)"/>
                        </div>
                    </div>
                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Rear Tire Info</label>
                            <input class="sf-form-input" type="text" placeholder="Rear Tire Info" t-att-value="state.form.rear_tire_info" t-on-input="(ev) => this.onField('rear_tire_info', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Rear Tire PSI</label>
                            <input class="sf-form-input" type="number" placeholder="Rear Tire PSI" t-att-value="state.form.rear_tire_psi" t-on-input="(ev) => this.onField('rear_tire_psi', ev.target.value)"/>
                        </div>
                    </div>

                    <div class="sf-vehicle-specs-heading">Fluid Information</div>
                    <div class="sf-vehicle-divider-full sf-vehicle-specs-hr"></div>
                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Fuel Quality</label>
                            <input class="sf-form-input" type="text" placeholder="Fuel Quality" t-att-value="state.form.fuel_quality" t-on-input="(ev) => this.onField('fuel_quality', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Oil</label>
                            <input class="sf-form-input" type="text" placeholder="Oil" t-att-value="state.form.oil" t-on-input="(ev) => this.onField('oil', ev.target.value)"/>
                        </div>
                    </div>
                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Oil Capacity</label>
                            <input class="sf-form-input" type="number" placeholder="Oil Capacity" t-att-value="state.form.oil_capacity" t-on-input="(ev) => this.onField('oil_capacity', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Fuel Tank Capacity</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" t-att-class="state.attemptedSave and state.form.fuel_tank_capacity === '' ? 'sf-input-invalid' : ''" type="number" placeholder="Fuel Tank Capacity" t-att-value="state.form.fuel_tank_capacity" t-on-input="(ev) => this.onField('fuel_tank_capacity', ev.target.value)"/>
                                <span class="sf-input-suffix">L</span>
                            </div>
                            <t t-if="state.attemptedSave and state.form.fuel_tank_capacity === ''">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>
                    </div>

                    <div class="sf-vehicle-specs-heading">Custom Specifications</div>
                    <div class="sf-vehicle-divider-full sf-vehicle-specs-hr"></div>
                    <t t-foreach="state.form.customSpecs" t-as="cs" t-key="cs.key">
                        <div class="sf-mileage-top-row sf-custom-spec-row">
                            <div class="sf-form-field sf-custom-spec-field">
                                <label class="sf-form-label">Detail Title</label>
                                <input class="sf-form-input" type="text" t-att-value="cs.name" t-on-input="(ev) => this.onCustomSpecField(cs, 'name', ev.target.value)"/>
                            </div>
                            <div class="sf-form-field sf-custom-spec-field">
                                <label class="sf-form-label">Detail</label>
                                <input class="sf-form-input" type="text" t-att-value="cs.value" t-on-input="(ev) => this.onCustomSpecField(cs, 'value', ev.target.value)"/>
                            </div>
                            <button type="button" class="sf-task-remove-btn sf-custom-spec-remove" t-on-click="() => this.onRemoveCustomSpec(cs)">&#10005;</button>
                        </div>
                    </t>
                    <button type="button" class="sf-add-outline-btn" t-on-click="onAddCustomSpec">+ Add Fields</button>
                </div>
            </t>

            <!-- ═══════════════ DOCUMENTS ADDED TAB ═══════════════ -->
            <t t-if="state.activeTab === 'documents'">
                <div class="sf-doc-master-detail">
                    <div class="sf-doc-list">
                        <t t-foreach="state.documents" t-as="doc" t-key="doc.key">
                            <div class="sf-doc-list-item" t-att-class="doc.key === state.selectedDocKey ? 'sf-doc-list-item-active' : ''" t-on-click="() => this.onSelectDocument(doc.key)">
                                <t t-esc="doc.document_name_label || 'Untitled Document'"/>
                            </div>
                        </t>
                        <div class="sf-doc-list-item sf-doc-list-add" t-on-click="onAddNewDocument">+ Add New Document</div>
                    </div>

                    <t t-if="selectedDocument">
                        <div class="sf-doc-detail">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Document Name</label>
                                <input class="sf-form-input" t-att-class="state.attemptedSave and !selectedDocument.document_name_label ? 'sf-input-invalid' : ''" type="text" placeholder="Document Name" t-att-value="selectedDocument.document_name_label" t-on-input="(ev) => this.onDocInlineField(selectedDocument, 'document_name_label', ev.target.value)"/>
                                <t t-if="state.attemptedSave and !selectedDocument.document_name_label">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>

                            <label class="sf-mf-checkbox-row2">
                                <input type="checkbox" t-att-checked="selectedDocument.available_to_driver" t-on-change="(ev) => this.onDocInlineField(selectedDocument, 'available_to_driver', ev.target.checked)"/>
                                Make this document available to the driver/operator
                            </label>

                            <t t-if="selectedDocument.file_name">
                                <div class="sf-doc-preview-row">
                                    <div class="sf-doc-preview-box">
                                        <t t-if="selectedDocument.file_data">
                                            <div class="sf-doc-preview-imgwrap">
                                                <img t-att-src="'data:image/*;base64,' + selectedDocument.file_data"/>
                                                <div class="sf-doc-preview-overlay">
                                                    <button type="button" class="sf-doc-preview-overlay-btn" title="View" t-on-click="onOpenImageViewer">
                                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>
                                                    </button>
                                                    <button type="button" class="sf-doc-preview-overlay-btn" title="Remove" t-on-click="() => this.onClearDocFile(selectedDocument)">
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
                                <t t-if="state.attemptedSave and !selectedDocument.file_name">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </t>
                            <input type="file" class="sf-attach-file-input" t-ref="docFileInput" t-on-change="onDocFileChange" style="display:none;"/>

                            <div class="sf-doc-updated-row">
                                <span class="sf-form-label">Updated Date</span>
                                <span><t t-esc="docUpdatedDateDisplay(selectedDocument)"/></span>
                            </div>

                            <t t-foreach="selectedDocument.customDetails" t-as="cd" t-key="cd.key">
                                <div class="sf-mileage-top-row sf-custom-spec-row">
                                    <div class="sf-form-field sf-custom-spec-field">
                                        <label class="sf-form-label">Detail Title</label>
                                        <input class="sf-form-input" type="text" t-att-value="cd.title" t-on-input="(ev) => this.onDocDetailField(cd, 'title', ev.target.value)"/>
                                    </div>
                                    <div class="sf-form-field sf-custom-spec-field">
                                        <label class="sf-form-label">Detail</label>
                                        <input class="sf-form-input" type="text" t-att-value="cd.value" t-on-input="(ev) => this.onDocDetailField(cd, 'value', ev.target.value)"/>
                                    </div>
                                    <button type="button" class="sf-task-remove-btn sf-custom-spec-remove" t-on-click="() => this.onRemoveDocDetail(selectedDocument, cd)">&#10005;</button>
                                </div>
                            </t>
                            <div>
                                <button type="button" class="sf-add-outline-btn" t-on-click="() => this.onAddDocDetail(selectedDocument)">+ Add Details</button>
                            </div>

                            <div class="sf-vehicle-divider-full sf-doc-details-hr"></div>
                            <button type="button" class="sf-add-outline-btn" t-on-click="() => this.onRemoveDocumentInline(selectedDocument)">Remove Document</button>
                        </div>
                    </t>
                </div>
            </t>

            <!-- ═══════════════ USER ASSIGNMENT TAB ═══════════════ -->
            <t t-if="state.activeTab === 'users'">
                <div class="sf-userassign-row">
                    <div class="sf-userassign-col">
                        <div class="sf-form-label sf-userassign-heading">Users to be assigned to this vehicle</div>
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

            </div>
        </div>
    </t>

    <!-- ═══════════════ DOCUMENT IMAGE VIEWER ═══════════════ -->
    <t t-if="state.showImageViewer and selectedDocument">
        <div class="sf-imgviewer-overlay" t-on-click="onCloseImageViewer">
            <div class="sf-imgviewer-dialog" t-on-click.stop="() => {}">
                <div class="sf-imgviewer-toolbar">
                    <span class="sf-imgviewer-page">1 / 1</span>
                    <div class="sf-imgviewer-toolbar-actions">
                        <button type="button" class="sf-imgviewer-btn" title="Zoom Out" t-on-click="onImageViewerZoomOut">&#8722;</button>
                        <button type="button" class="sf-imgviewer-btn" title="Zoom In" t-on-click="onImageViewerZoomIn">&#43;</button>
                        <button type="button" class="sf-imgviewer-btn" title="Rotate" t-on-click="onImageViewerRotate">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2v6h-6"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M3 22v-6h6"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/></svg>
                        </button>
                        <button type="button" class="sf-imgviewer-btn" title="Download" t-on-click="onImageViewerDownload">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                        </button>
                        <button type="button" class="sf-imgviewer-btn" title="Print" t-on-click="onImageViewerPrint">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                        </button>
                    </div>
                    <button type="button" class="sf-imgviewer-close" t-on-click="onCloseImageViewer">&#10005;</button>
                </div>
                <div class="sf-imgviewer-body">
                    <img t-att-src="'data:image/*;base64,' + selectedDocument.file_data"
                         t-attf-style="transform: scale({{state.imageViewerZoom / 100}}) rotate({{state.imageViewerRotation}}deg);"/>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ ODOMETER OVERRIDE CONFIRM MODAL ═══════════════ -->
    <t t-if="state.showOdoOverrideConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCancelOdoOverride">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCancelOdoOverride">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    You are overriding the current odometer for this asset. This might lead to a change in fuel efficiency and trigering of reminders.
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCancelOdoOverride">Cancel</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmOdoOverride">Confirm</button>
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
        this.docFileInputRef = useRef("docFileInput");
        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap")) {
                this.state.dd.open = null;
            }
        });

        const params = (this.props.action && this.props.action.params) || {};
        this.state = useState({
            loading: true,
            resId: params.resId || false,
            activeTab: "details",
            attemptedSave: false,
            showOdoEdit: false,
            originalOdometer: 0,
            showOdoOverrideConfirm: false,

            vehicleTypes: [],
            groups: [],
            users: [],
            documentNames: [],
            userSearchText: "",

            dd: { open: null, search: "" },

            documents: [],
            selectedDocKey: "",
            deletedDocumentIds: [],
            showImageViewer: false,
            imageViewerZoom: 100,
            imageViewerRotation: 0,

            form: {
                name: "",
                license_number: "",
                vehicle_type_id: "",
                brand: "",
                model: "",
                year: "",
                chassis_number: "",
                group_id: "",
                assigned_user_ids: [],
                initial_odometer: "",
                fuel_type: "",
                fuel_tank_capacity: "",
                purchase_price: "",
                primary_meter: "km",
                active: true,
                out_of_service: false,
                image_1920: "",
                photoPreview: "",
                spec_width: "",
                spec_height: "",
                spec_length: "",
                spec_weight: "",
                spec_cargo_volume: "",
                spec_max_payload: "",
                front_tire_info: "",
                front_tire_psi: "",
                rear_tire_info: "",
                rear_tire_psi: "",
                fuel_quality: "",
                oil: "",
                oil_capacity: "",
                customSpecs: [],
            },
        });

        onWillStart(async () => { await this._load(); });
    }

    _parseCustomSpecs(raw) {
        if (!raw) return [];
        try {
            const list = JSON.parse(raw);
            if (!Array.isArray(list)) return [];
            return list.map(cs => ({ key: "cs" + (_specSeq++), name: cs.name || "", value: cs.value || "" }));
        } catch (e) {
            return [];
        }
    }
    onAddCustomSpec() {
        this.state.form.customSpecs.push({ key: "cs" + (_specSeq++), name: "", value: "" });
    }
    onRemoveCustomSpec(cs) {
        const idx = this.state.form.customSpecs.findIndex(c => c.key === cs.key);
        if (idx !== -1) this.state.form.customSpecs.splice(idx, 1);
    }
    onCustomSpecField(cs, key, value) { cs[key] = value; }

    _newDocument() {
        return {
            key: "d" + (_docSeq++),
            id: false,
            document_name_id: "",
            document_name_label: "",
            available_to_driver: false,
            file_name: "",
            file_data: "",
            fileChanged: false,
            updated_date: this._todayLocal(),
            customDetails: [],
        };
    }
    _parseDocDetails(raw) {
        if (!raw) return [];
        try {
            const list = JSON.parse(raw);
            if (!Array.isArray(list)) return [];
            return list.map(cd => ({ key: "cd" + (_docDetailSeq++), title: cd.title || "", value: cd.value || "" }));
        } catch (e) {
            return [];
        }
    }
    _todayLocal() {
        const d = new Date();
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        return d.toISOString().slice(0, 10);
    }

    async _load() {
        const [vehicleTypes, groups, users, documentNames] = await Promise.all([
            this.orm.searchRead("simply.fleet.vehicle.type", [], ["id", "name", "code"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.vehicle.group", [], ["id", "name", "fleet_manager_ids"], { limit: 0 }),
            this.orm.searchRead("res.users", [["share", "=", false]], ["id", "name"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.document.name", [], ["id", "name"], { limit: 0 }),
        ]);
        this.state.vehicleTypes = vehicleTypes;
        this.state.groups = groups;
        this.state.users = users;
        this.state.documentNames = documentNames;

        if (this.state.resId) {
            const [rec] = await this.orm.read("simply.fleet.vehicle", [this.state.resId], [
                "name", "license_number", "vehicle_type_id", "brand", "model", "year", "chassis_number",
                "group_id", "assigned_user_ids", "initial_odometer",
                "fuel_type", "fuel_tank_capacity", "purchase_price", "primary_meter", "active",
                "state", "image_1920",
                "spec_width", "spec_height", "spec_length", "spec_weight", "spec_cargo_volume", "spec_max_payload",
                "front_tire_info", "front_tire_psi", "rear_tire_info", "rear_tire_psi",
                "fuel_quality", "oil", "oil_capacity", "custom_specs",
            ]);
            Object.assign(this.state.form, {
                name: rec.name || "",
                license_number: rec.license_number || "",
                vehicle_type_id: Array.isArray(rec.vehicle_type_id) ? rec.vehicle_type_id[0] : "",
                brand: rec.brand || "",
                model: rec.model || "",
                year: rec.year || "",
                chassis_number: rec.chassis_number || "",
                group_id: Array.isArray(rec.group_id) ? rec.group_id[0] : "",
                assigned_user_ids: rec.assigned_user_ids || [],
                initial_odometer: rec.initial_odometer || "",
                fuel_type: rec.fuel_type || "",
                fuel_tank_capacity: rec.fuel_tank_capacity || "",
                purchase_price: rec.purchase_price || "",
                primary_meter: rec.primary_meter || "km",
                active: rec.active !== false,
                out_of_service: rec.state === "maintenance",
                spec_width: rec.spec_width || "",
                spec_height: rec.spec_height || "",
                spec_length: rec.spec_length || "",
                spec_weight: rec.spec_weight || "",
                spec_cargo_volume: rec.spec_cargo_volume || "",
                spec_max_payload: rec.spec_max_payload || "",
                front_tire_info: rec.front_tire_info || "",
                front_tire_psi: rec.front_tire_psi || "",
                rear_tire_info: rec.rear_tire_info || "",
                rear_tire_psi: rec.rear_tire_psi || "",
                fuel_quality: rec.fuel_quality || "",
                oil: rec.oil || "",
                oil_capacity: rec.oil_capacity || "",
                customSpecs: this._parseCustomSpecs(rec.custom_specs),
                image_1920: rec.image_1920 || "",
                photoPreview: rec.image_1920 ? ("data:image/png;base64," + rec.image_1920) : "",
            });
            this.state.originalOdometer = rec.initial_odometer || 0;

            const docs = await this.orm.searchRead(
                "simply.fleet.document",
                [["vehicle_id", "=", this.state.resId]],
                ["id", "document_name_id", "file_name", "document_file", "available_to_driver", "custom_details", "write_date"],
                { limit: 0 }
            );
            this.state.documents = docs.map(d => ({
                key: "d" + (_docSeq++),
                id: d.id,
                document_name_id: Array.isArray(d.document_name_id) ? d.document_name_id[0] : "",
                document_name_label: Array.isArray(d.document_name_id) ? d.document_name_id[1] : "",
                available_to_driver: !!d.available_to_driver,
                file_name: d.file_name || "",
                file_data: d.document_file || "",
                fileChanged: false,
                updated_date: d.write_date ? d.write_date.slice(0, 10) : "",
                customDetails: this._parseDocDetails(d.custom_details),
            }));
            if (this.state.documents.length) this.state.selectedDocKey = this.state.documents[0].key;
        }

        this.state.loading = false;
    }

    isSel(id, formVal) { return String(id) === String(formVal); }
    onField(key, value) { this.state.form[key] = value; }
    onSelectTab(tab) { this.state.activeTab = tab; }

    /* ── Vehicle Details ─────────────────────────────────────── */
    get fuelTypeOptions() { return FUEL_TYPE_OPTIONS; }
    get primaryMeterOptions() { return PRIMARY_METER_OPTIONS; }

    get currentOdometerDisplay() {
        const v = parseFloat(this.state.form.initial_odometer) || 0;
        return v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " Km";
    }
    onToggleOdoEdit() { this.state.showOdoEdit = !this.state.showOdoEdit; }
    onOdoEditBlur() { this.state.showOdoEdit = false; }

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

    get selectedGroupLabel() {
        if (!this.state.form.group_id) return "Select or Create a Group";
        const g = this.state.groups.find(g => this.isSel(g.id, this.state.form.group_id));
        return g ? g.name : "Select or Create a Group";
    }
    onSelectGroup(id) {
        this.state.form.group_id = id;
        this.state.dd.open = null;
    }

    /* ── Generic creatable-dropdown helper (Group) ────────────────── */
    get ddListFor() {
        return this.state.dd.open === "group" ? this.state.groups : [];
    }
    get filteredDdOptions() {
        const kw = (this.state.dd.search || "").toLowerCase().trim();
        let list = this.ddListFor;
        if (kw) list = list.filter(o => (o.name || "").toLowerCase().includes(kw));
        return list;
    }
    get canCreateDdOption() {
        const kw = (this.state.dd.search || "").trim();
        if (!kw) return false;
        return !this.ddListFor.some(o => (o.name || "").toLowerCase() === kw.toLowerCase());
    }
    onToggleDd(kind) {
        this.state.dd.open = this.state.dd.open === kind ? null : kind;
        this.state.dd.search = "";
    }
    onDdSearchInput(ev) { this.state.dd.search = ev.target.value; }
    async onCreateDdOption(kind) {
        const name = (this.state.dd.search || "").trim();
        if (!name || kind !== "group") return;
        const [newId] = await this.orm.create("simply.fleet.vehicle.group", [{ name }]);
        this.state.groups.push({ id: newId, name });
        this.onSelectGroup(newId);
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

    /* ── Documents Added (master-detail, inline editing) ─────────── */
    get selectedDocument() {
        return this.state.documents.find(d => d.key === this.state.selectedDocKey) || this.state.documents[0];
    }
    onSelectDocument(key) { this.state.selectedDocKey = key; }
    onAddNewDocument() {
        const doc = this._newDocument();
        this.state.documents.push(doc);
        this.state.selectedDocKey = doc.key;
    }
    onDocInlineField(doc, key, value) { doc[key] = value; }
    onAddDocDetail(doc) {
        doc.customDetails.push({ key: "cd" + (_docDetailSeq++), title: "", value: "" });
    }
    onRemoveDocDetail(doc, item) {
        const idx = doc.customDetails.findIndex(c => c.key === item.key);
        if (idx !== -1) doc.customDetails.splice(idx, 1);
    }
    onDocDetailField(item, key, value) { item[key] = value; }
    docUpdatedDateDisplay(doc) {
        if (!doc || !doc.updated_date) return "-";
        const d = new Date(doc.updated_date + "T00:00:00");
        if (isNaN(d)) return "-";
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }

    onClickDocChangeZone() {
        if (this.docFileInputRef.el) this.docFileInputRef.el.click();
    }
    onDocFileDrop(ev) {
        const files = ev.dataTransfer && ev.dataTransfer.files;
        if (files && files.length) this._setDocFile(files[0]);
    }
    onDocFileChange(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (file) this._setDocFile(file);
        ev.target.value = "";
    }
    _setDocFile(file) {
        const doc = this.selectedDocument;
        if (!doc) return;
        const reader = new FileReader();
        reader.onload = () => {
            doc.file_name = file.name;
            doc.file_data = reader.result.split(",")[1];
            doc.fileChanged = true;
            doc.updated_date = this._todayLocal();
        };
        reader.readAsDataURL(file);
    }
    onClearDocFile(doc) {
        doc.file_name = "";
        doc.file_data = "";
        doc.fileChanged = true;
    }

    /* ── Document image viewer (lightbox) ─────────────────────── */
    onOpenImageViewer() {
        this.state.imageViewerZoom = 100;
        this.state.imageViewerRotation = 0;
        this.state.showImageViewer = true;
    }
    onCloseImageViewer() { this.state.showImageViewer = false; }
    onImageViewerZoomIn() { this.state.imageViewerZoom = Math.min(300, this.state.imageViewerZoom + 25); }
    onImageViewerZoomOut() { this.state.imageViewerZoom = Math.max(25, this.state.imageViewerZoom - 25); }
    onImageViewerRotate() { this.state.imageViewerRotation = (this.state.imageViewerRotation + 90) % 360; }
    onImageViewerDownload() {
        const doc = this.selectedDocument;
        if (!doc || !doc.file_data) return;
        const a = document.createElement("a");
        a.href = "data:image/*;base64," + doc.file_data;
        a.download = doc.file_name || "document";
        a.click();
    }
    onImageViewerPrint() {
        const doc = this.selectedDocument;
        if (!doc || !doc.file_data) return;
        const w = window.open("", "_blank");
        w.document.write('<img src="data:image/*;base64,' + doc.file_data + '" style="max-width:100%;" onload="window.print();"/>');
        w.document.close();
    }

    onRemoveDocumentInline(doc) {
        if (doc.id) this.state.deletedDocumentIds.push(doc.id);
        const idx = this.state.documents.findIndex(d => d.key === doc.key);
        if (idx !== -1) this.state.documents.splice(idx, 1);
        if (this.state.selectedDocKey === doc.key) {
            this.state.selectedDocKey = this.state.documents.length ? this.state.documents[0].key : "";
        }
    }

    async _resolveNamedRecord(model, listStateKey, label) {
        const name = (label || "").trim();
        if (!name) return false;
        const list = this.state[listStateKey];
        const existing = list.find(o => (o.name || "").toLowerCase() === name.toLowerCase());
        if (existing) return existing.id;
        const [newId] = await this.orm.create(model, [{ name }]);
        list.push({ id: newId, name });
        return newId;
    }
    async _saveDocuments(vehicleId) {
        for (const d of this.state.documents) {
            const documentNameId = await this._resolveNamedRecord("simply.fleet.document.name", "documentNames", d.document_name_label);
            const vals = {
                document_name_id: documentNameId,
                available_to_driver: !!d.available_to_driver,
                custom_details: JSON.stringify(d.customDetails.filter(cd => cd.title || cd.value).map(cd => ({ title: cd.title, value: cd.value }))),
            };
            if (d.fileChanged) {
                vals.document_file = d.file_data;
                vals.file_name = d.file_name;
            }
            if (d.id) {
                await this.orm.write("simply.fleet.document", [d.id], vals);
            } else {
                vals.vehicle_id = vehicleId;
                const [newId] = await this.orm.create("simply.fleet.document", [vals]);
                d.id = newId;
            }
        }
        if (this.state.deletedDocumentIds.length) {
            await this.orm.unlink("simply.fleet.document", this.state.deletedDocumentIds);
            this.state.deletedDocumentIds = [];
        }
    }
    get hasDocumentsError() {
        if (!this.state.attemptedSave) return false;
        return this.state.documents.some(d => !d.document_name_label || !d.file_name);
    }

    /* ── Tab error indicators ─────────────────────────────────── */
    get hasDetailsError() {
        if (!this.state.attemptedSave) return false;
        return !this.state.form.name || !this.state.form.vehicle_type_id;
    }
    get hasSpecsError() {
        if (!this.state.attemptedSave) return false;
        return this.state.form.fuel_tank_capacity === "";
    }

    /* ── Save / Cancel ────────────────────────────────────────── */
    async onCancel() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_vehicles_shell" });
    }

    async onSave() {
        this.state.attemptedSave = true;
        if (!this.state.form.name || !this.state.form.vehicle_type_id) {
            this.state.activeTab = "details";
            return;
        }
        if (this.state.form.fuel_tank_capacity === "") {
            this.state.activeTab = "specs";
            return;
        }
        const invalidDoc = this.state.documents.find(d => !d.document_name_label || !d.file_name);
        if (invalidDoc) {
            this.state.selectedDocKey = invalidDoc.key;
            this.state.activeTab = "documents";
            return;
        }

        const odoChanged = this.state.resId &&
            parseFloat(this.state.form.initial_odometer || 0) !== this.state.originalOdometer;
        if (odoChanged) {
            this.state.showOdoOverrideConfirm = true;
            return;
        }

        await this._doSave();
    }

    onCancelOdoOverride() {
        this.state.showOdoOverrideConfirm = false;
    }

    async onConfirmOdoOverride() {
        this.state.showOdoOverrideConfirm = false;
        await this._doSave();
    }

    async _doSave() {
        const f = this.state.form;
        const vals = {
            name: f.name,
            license_number: f.license_number || false,
            vehicle_type_id: parseInt(f.vehicle_type_id),
            brand: f.brand || false,
            model: f.model || false,
            year: f.year !== "" ? parseInt(f.year) : false,
            chassis_number: f.chassis_number || false,
            group_id: f.group_id ? parseInt(f.group_id) : false,
            assigned_user_ids: [[6, 0, f.assigned_user_ids]],
            initial_odometer: f.initial_odometer !== "" ? parseFloat(f.initial_odometer) : 0,
            fuel_type: f.fuel_type || false,
            fuel_tank_capacity: parseFloat(f.fuel_tank_capacity),
            purchase_price: f.purchase_price !== "" ? parseFloat(f.purchase_price) : 0,
            primary_meter: f.primary_meter || "km",
            active: f.active,
            state: f.out_of_service ? "maintenance" : "active",
            image_1920: f.image_1920 || false,
            spec_width: f.spec_width !== "" ? parseFloat(f.spec_width) : 0,
            spec_height: f.spec_height !== "" ? parseFloat(f.spec_height) : 0,
            spec_length: f.spec_length !== "" ? parseFloat(f.spec_length) : 0,
            spec_weight: f.spec_weight !== "" ? parseFloat(f.spec_weight) : 0,
            spec_cargo_volume: f.spec_cargo_volume !== "" ? parseFloat(f.spec_cargo_volume) : 0,
            spec_max_payload: f.spec_max_payload !== "" ? parseFloat(f.spec_max_payload) : 0,
            front_tire_info: f.front_tire_info || false,
            front_tire_psi: f.front_tire_psi !== "" ? parseFloat(f.front_tire_psi) : 0,
            rear_tire_info: f.rear_tire_info || false,
            rear_tire_psi: f.rear_tire_psi !== "" ? parseFloat(f.rear_tire_psi) : 0,
            fuel_quality: f.fuel_quality || false,
            oil: f.oil || false,
            oil_capacity: f.oil_capacity !== "" ? parseFloat(f.oil_capacity) : 0,
            custom_specs: JSON.stringify(f.customSpecs.filter(cs => cs.name || cs.value).map(cs => ({ name: cs.name, value: cs.value }))),
        };

        let resId = this.state.resId;
        const isNew = !resId;
        if (resId) {
            await this.orm.write("simply.fleet.vehicle", [resId], vals);
        } else {
            const created = await this.orm.create("simply.fleet.vehicle", [vals]);
            resId = created[0];
        }

        await this._saveDocuments(resId);

        const closeNotif = this.notification.add(
            isNew ? "Vehicle added successfully" : "Vehicle updated successfully",
            { type: "success", sticky: false }
        );
        setTimeout(() => {
            try {
                if (typeof closeNotif === "function") closeNotif();
                else if (closeNotif && typeof closeNotif.close === "function") closeNotif.close();
            } catch (e) { /* no-op */ }
        }, 2000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_vehicles_shell" });
    }
}

registry.category("actions").add("sf_vehicle_form", SfVehicleFormView);
