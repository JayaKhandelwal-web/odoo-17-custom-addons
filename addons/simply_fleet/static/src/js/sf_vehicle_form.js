/** @odoo-module **/

import { Component, useState, useRef, useExternalListener, onWillStart, onWillUnmount, useEffect, xml } from "@odoo/owl";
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

/* Make options. MAKES_BY_VEHICLE_TYPE is keyed by the lower-cased,
   space-less vehicle type name; a type with no entry (e.g. a custom type)
   or no type selected falls back to MAKE_OPTIONS (every brand). */
const MAKE_OPTIONS = ["Ajax Fiori", "Ashok Leyland", "Ather", "Atlas Copco", "Atul Auto", "Audi", "Bajaj", "Bentley", "BharatBenz", "BMW", "Bobcat", "BYD", "Case", "Caterpillar", "Chevrolet", "Citroën", "Cummins", "Datsun", "Doosan", "Ducati", "Eicher", "EKA Mobility", "Escorts Kubota", "Force Motors", "Ford", "Greaves", "Harley-Davidson", "Hero", "Honda", "Husqvarna", "Hyundai", "Isuzu", "Jackson", "Jaguar", "Jawa", "JBM", "JCB", "Jeep", "Kawasaki", "Kia", "Kirloskar", "Kohler", "Komatsu", "KTM", "L&T", "Land Rover", "Lexus", "Liugong", "Mahindra", "Mahindra Powerol", "MAN", "Maruti Suzuki", "Maserati", "Mercedes-Benz", "MG", "Mini", "Nissan", "Ola Electric", "Olectra", "Perkins", "Piaggio", "PMI Electro", "Porsche", "Putzmeister", "Renault", "Royal Enfield", "SANY", "Scania", "Schmitz Cargobull", "Schwing Stetter", "Skoda", "SML Isuzu", "Sudhir", "Suzuki", "Switch Mobility", "Tata Hitachi", "Tata Motors", "Tesla", "Toyota", "Triumph", "TVS", "Vespa", "Volkswagen", "Volvo", "Volvo Penta", "XCMG", "Yamaha"];
const MAKES_BY_VEHICLE_TYPE = {"car": ["Audi", "Bentley", "BMW", "BYD", "Chevrolet", "Citroën", "Datsun", "Ford", "Honda", "Hyundai", "Jaguar", "Jeep", "Kia", "Land Rover", "Lexus", "Mahindra", "Maruti Suzuki", "Maserati", "Mercedes-Benz", "MG", "Mini", "Nissan", "Porsche", "Renault", "Skoda", "Tata Motors", "Tesla", "Toyota", "Volkswagen", "Volvo"], "bus": ["Ashok Leyland", "BharatBenz", "Eicher", "EKA Mobility", "Force Motors", "Isuzu", "JBM", "Mahindra", "Mercedes-Benz", "Olectra", "PMI Electro", "Scania", "SML Isuzu", "Switch Mobility", "Tata Motors", "Volvo"], "truck": ["Ashok Leyland", "Atul Auto", "BharatBenz", "Eicher", "Isuzu", "Mahindra", "MAN", "Maruti Suzuki", "Mercedes-Benz", "Piaggio", "Scania", "SML Isuzu", "Tata Motors", "Volvo"], "pickuptruck": ["Ashok Leyland", "Force Motors", "Ford", "Isuzu", "Mahindra", "Maruti Suzuki", "Piaggio", "Tata Motors", "Toyota"], "van": ["Force Motors", "Isuzu", "Kia", "Mahindra", "Maruti Suzuki", "Mercedes-Benz", "Piaggio", "Renault", "Tata Motors", "Toyota"], "tow": ["Ashok Leyland", "BharatBenz", "Eicher", "Isuzu", "Mahindra", "MAN", "Scania", "Tata Motors", "Volvo"], "trailer": ["Ashok Leyland", "BharatBenz", "Eicher", "MAN", "Scania", "Schmitz Cargobull", "Tata Motors", "Volvo"], "motorcycle": ["Ather", "Bajaj", "BMW", "Ducati", "Harley-Davidson", "Hero", "Honda", "Husqvarna", "Jawa", "Kawasaki", "KTM", "Ola Electric", "Piaggio", "Royal Enfield", "Suzuki", "Triumph", "TVS", "Vespa", "Yamaha"], "generator": ["Ashok Leyland", "Atlas Copco", "Caterpillar", "Cummins", "Eicher", "Escorts Kubota", "Greaves", "Honda", "Jackson", "Kirloskar", "Kohler", "Mahindra Powerol", "Perkins", "Sudhir", "Volvo Penta", "Yamaha"], "mover": ["Ashok Leyland", "Bobcat", "Case", "Caterpillar", "Doosan", "Escorts Kubota", "Hyundai", "JCB", "Komatsu", "L&T", "Liugong", "Mahindra", "SANY", "Tata Hitachi", "Tata Motors", "Volvo", "XCMG"], "loader": ["Ashok Leyland", "Bobcat", "Case", "Caterpillar", "Doosan", "Escorts Kubota", "Hyundai", "JCB", "Komatsu", "L&T", "Liugong", "Mahindra", "SANY", "Tata Hitachi", "Tata Motors", "Volvo", "XCMG"], "mixer": ["Ajax Fiori", "Ashok Leyland", "BharatBenz", "Eicher", "Mahindra", "MAN", "Putzmeister", "Scania", "Schwing Stetter", "Tata Motors", "Volvo"]};
const FUEL_TYPE_OPTIONS = [
    { value: "petrol", label: "Petrol" },
    { value: "diesel", label: "Diesel" },
    { value: "cng", label: "CNG" },
];
const PRIMARY_METER_OPTIONS = [
    { value: "hours", label: "Hours" },
    { value: "km", label: "Kilometers" },
    { value: "miles", label: "Miles" },
];
/* Desktop Fuel Type list: Diesel, Petrol, CNG (a fleet choice; the reference
   app only offers Diesel and Gas/Petrol). A dual-fuel vehicle (e.g. CNG +
   Petrol) picks its primary fuel here and enables the Dual Fuel toggle for
   the secondary one. Any other value already stored on a vehicle is
   appended by desktopFuelTypeOptions so editing never silently drops it. */
const DESKTOP_FUEL_TYPE_OPTIONS = [
    { value: "diesel", label: "Diesel" },
    { value: "petrol", label: "Petrol" },
    { value: "cng", label: "CNG" },
];
const ASSET_CONDITION_OPTIONS = [
    { value: "good", label: "Good", num: 1, color: "#28a745" },
    { value: "fair", label: "Fair", num: 2, color: "#f0b400" },
    { value: "poor", label: "Poor", num: 3, color: "#fd7e14" },
    { value: "unserviceable", label: "Unserviceable", num: 4, color: "#dc3545" },
];
/* Mobile Fuel Type picker only offers these two — the full 7-option list
   (CNG/Electric/Hybrid/LPG/Other) stays available on desktop's <select>. */
const MOBILE_FUEL_TYPE_OPTIONS = [
    { value: "diesel", label: "Diesel" },
    { value: "petrol", label: "Petrol" },
    { value: "cng", label: "CNG" },
];

let _docSeq = 1;
let _specSeq = 1;
let _docDetailSeq = 1;
let _docImageSeq = 1;

class SfVehicleFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_vehicle_form_root" t-att-class="state.activeTab === 'documents' and state.mobDocDetailOpen ? 'sf-mob-doc-detail-active' : ''">
    <div class="sf-hdr" t-att-class="state.activeTab === 'documents' and state.mobDocDetailOpen ? 'sf-mob-hidden' : ''">
        <button class="sf-mob-back-btn sf-mob-only" t-on-click="onCancel" aria-label="Back">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Vehicle' : 'Add Vehicle'"/></span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-save-btn" t-on-click="onSave">Save</button>
            <t t-if="state.resId and state.canManage">
                <span class="sf-mob-delete-btn sf-mob-only" aria-label="Delete" t-on-click="onOpenDeleteConfirm">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
                </span>
            </t>
            <button class="sf-cancel-btn" t-on-click="onCancel">Cancel</button>
        </div>
    </div>

    <t t-if="state.activeTab === 'documents' and state.mobDocDetailOpen">
        <div class="sf-hdr sf-mob-only">
            <button class="sf-mob-back-btn sf-mob-only" t-on-click="onCloseDocDetailMobile" aria-label="Back">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
            </button>
            <div class="sf-title-wrap">
                <span class="sf-title"><t t-esc="(selectedDocument and selectedDocument.id) ? (selectedDocument.document_name_label || 'Untitled Document') : 'New Document'"/></span>
            </div>
            <t t-if="selectedDocument and selectedDocument.document_name_label and selectedDocument.file_name">
                <button class="sf-save-btn" t-on-click="onSaveDocumentMobile">Save</button>
            </t>
            <t t-if="selectedDocument and selectedDocument.id and state.isAdmin">
                <span class="sf-mob-delete-btn sf-mob-only" aria-label="Delete" t-on-click="onConfirmDeleteDoc">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
                </span>
            </t>
        </div>
    </t>

    <t t-if="state.showDeleteConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteConfirm">
            <div class="sf-confirm-dialog sf-confirm-dialog-center" t-on-click.stop="() => {}">
                <div class="sf-confirm-icon sf-confirm-icon-center">
                    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#f5a623" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-title">Are you sure?</div>
                <div class="sf-confirm-text sf-confirm-text-center">
                    Are you sure you want to delete this vehicle? This will delete all fill-ups, services, expenses and reminders associated with this vehicle. You can change the status to Inactive instead.
                </div>
                <div class="sf-confirm-actions sf-confirm-actions-center">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteVehicle">Yes, delete it</button>
                </div>
            </div>
        </div>
    </t>

    <t t-if="state.showInactivateConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCancelInactivate">
            <div class="sf-confirm-dialog sf-confirm-dialog-center" t-on-click.stop="() => {}">
                <div class="sf-confirm-icon sf-confirm-icon-center">
                    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#dc3545" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-title">Are you sure?</div>
                <div class="sf-confirm-text sf-confirm-text-center">
                    Inactivating a vehicle will delete its reminders and scheduled inspections, unassign any users and parts linked to it, and unlink any associated small equipment.
                </div>
                <div class="sf-confirm-actions sf-confirm-actions-center">
                    <button class="sf-confirm-btn-no" t-on-click="onCancelInactivate">Cancel</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmInactivate">OK</button>
                </div>
            </div>
        </div>
    </t>

    <t t-if="state.loading">
        <div class="sf-card sf-form-card">
            <div class="sf-loading">Loading&#8230;</div>
        </div>
    </t>
    <t t-else="">
        <div class="sf-card sf-form-card" id="sf_vehicle_form_card">
            <div class="sf-vehicle-tabs" t-att-class="state.activeTab === 'documents' and state.mobDocDetailOpen ? 'sf-mob-hidden' : ''">
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'details' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('details')">
                    <span class="sf-desktop-only">Vehicle Details</span>
                    <span class="sf-mob-only">DETAILS</span>
                    <t t-if="hasDetailsError">
                        <i class="fa fa-exclamation-triangle sf-tab-error-icon" title="This tab has required or invalid fields"/>
                    </t>
                </button>
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'specs' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('specs')">
                    <span class="sf-desktop-only">Vehicle Specifications</span>
                    <span class="sf-mob-only">SPECS</span>
                    <t t-if="hasSpecsError">
                        <i class="fa fa-exclamation-triangle sf-tab-error-icon" title="This tab has required or invalid fields"/>
                    </t>
                </button>
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'documents' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('documents')">
                    <span class="sf-desktop-only"><t t-esc="documentsTabLabel"/></span>
                    <span class="sf-mob-only">DOCS</span>
                    <t t-if="hasDocumentsError">
                        <i class="fa fa-exclamation-triangle sf-tab-error-icon" title="This tab has required or invalid fields"/>
                    </t>
                </button>
                <button type="button" class="sf-tab sf-desktop-only" t-att-class="state.activeTab === 'users' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('users')">User Assignment</button>
            </div>

            <div class="sf-vehicle-form-body">

            <!-- ═══════════════ VEHICLE DETAILS TAB ═══════════════ -->
            <t t-if="state.activeTab === 'details'">
                <!-- Desktop layout: mirrors the reference app's Add Vehicle
                     form field-for-field. The mobile layout below
                     (.sf-vf-legacy) is untouched and hidden on desktop. -->
                <div class="sf-vf-desktop">
                    <div class="sf-vf-top">
                        <div class="sf-vf-photo">
                            <div class="sf-photo-upload-circle" t-on-click="onClickPhotoZone">
                                <t t-if="state.form.photoPreview">
                                    <img t-att-src="state.form.photoPreview"/>
                                </t>
                                <t t-else="">
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#333333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                    <span class="sf-photo-upload-label">Upload Photo</span>
                                </t>
                            </div>
                        </div>
                        <div class="sf-vf-grid">
                            <div class="sf-vf-field">
                                <label class="sf-vf-label">Vehicle Name</label>
                                <input class="sf-vf-input" t-att-class="state.attemptedSave and !state.form.name ? 'sf-input-invalid' : ''" type="text" placeholder="Vehicle Name" t-att-value="state.form.name" t-on-input="(ev) => { ev.target.value = ev.target.value.toUpperCase(); this.onField('name', ev.target.value); }"/>
                                <t t-if="state.attemptedSave and !state.form.name">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>
                            <div class="sf-vf-field">
                                <label class="sf-vf-label">License #</label>
                                <input class="sf-vf-input" type="text" placeholder="License #" t-att-value="state.form.license_number" t-on-input="(ev) => this.onField('license_number', ev.target.value)"/>
                            </div>

                            <div class="sf-vf-field">
                                <label class="sf-vf-label">Vehicle Type</label>
                                <div class="sf-dd-wrap sf-vf-dd">
                                    <button type="button" class="sf-vf-input sf-vf-select" t-att-class="(state.attemptedSave and !state.form.vehicle_type_id ? 'sf-input-invalid ' : '') + (state.form.vehicle_type_id ? '' : 'sf-vf-placeholder')" t-on-click="() => this.onToggleDd('vtype')">
                                        <span><t t-esc="state.form.vehicle_type_id ? selectedVehicleTypeLabel : 'Select or Create a Vehicle Type'"/></span>
                                    </button>
                                    <t t-if="state.dd.open === 'vtype'">
                                        <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                            <div class="sf-dd-search">
                                                <input type="text" t-att-value="state.dd.search" t-on-input="onDdSearchInput" placeholder="Search or Create a Vehicle Type" autofocus="autofocus"/>
                                            </div>
                                            <div class="sf-dd-list">
                                                <t t-if="canCreateDdOption">
                                                    <div class="sf-dd-item sf-tpl-create-item" t-on-click="() => this.onCreateDdOption('vtype')">+ Create "<t t-esc="state.dd.search"/>"</div>
                                                </t>
                                                <t t-foreach="filteredDdOptions" t-as="vt" t-key="vt.id">
                                                    <div class="sf-dd-item" t-att-class="this.isSel(vt.id, state.form.vehicle_type_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleTypeDd(vt.id)"><t t-esc="vt.name"/></div>
                                                </t>
                                                <t t-if="filteredDdOptions.length === 0 and !canCreateDdOption">
                                                    <div class="sf-dd-empty">No matches</div>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                                <t t-if="state.attemptedSave and !state.form.vehicle_type_id">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>
                            <div class="sf-vf-field">
                                <label class="sf-vf-label">VIN / Serial #</label>
                                <input class="sf-vf-input" type="text" placeholder="VIN / Serial #" t-att-value="state.form.chassis_number" t-on-input="(ev) => this.onField('chassis_number', ev.target.value)"/>
                            </div>

                            <div class="sf-vf-field">
                                <label class="sf-vf-label">Make</label>
                                <div class="sf-dd-wrap sf-vf-dd">
                                    <button type="button" class="sf-vf-input sf-vf-select" t-att-class="(state.attemptedSave and !state.form.brand ? 'sf-input-invalid ' : '') + (state.form.brand ? '' : 'sf-vf-placeholder')" t-on-click="() => this.onToggleDd('make')">
                                        <span><t t-esc="state.form.brand or 'Select or Create a Make'"/></span>
                                    </button>
                                    <t t-if="state.dd.open === 'make'">
                                        <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                            <div class="sf-dd-search">
                                                <input type="text" t-att-value="state.dd.search" t-on-input="onDdSearchInput" placeholder="Search or Create a Make" autofocus="autofocus"/>
                                            </div>
                                            <div class="sf-dd-list">
                                                <t t-if="canCreateDdOption">
                                                    <div class="sf-dd-item sf-tpl-create-item" t-on-click="() => this.onCreateDdOption('make')">+ Create "<t t-esc="state.dd.search"/>"</div>
                                                </t>
                                                <t t-foreach="filteredDdOptions" t-as="mk" t-key="mk.id">
                                                    <div class="sf-dd-item" t-att-class="state.form.brand === mk.name ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectMake(mk.name)"><t t-esc="mk.name"/></div>
                                                </t>
                                                <t t-if="filteredDdOptions.length === 0 and !canCreateDdOption">
                                                    <div class="sf-dd-empty">No matches</div>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                                <t t-if="state.attemptedSave and !state.form.brand">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>
                            <div class="sf-vf-field">
                                <label class="sf-vf-label">Group</label>
                                <div class="sf-dd-wrap sf-vf-dd">
                                    <button type="button" class="sf-vf-input sf-vf-select" t-att-class="state.form.group_id ? '' : 'sf-vf-placeholder'" t-on-click="() => this.onToggleDd('group')">
                                        <span><t t-esc="state.form.group_id ? selectedGroupLabel : 'Select or Create a Group'"/></span>
                                    </button>
                                    <t t-if="state.dd.open === 'group'">
                                        <div class="sf-dd-panel" t-on-click.stop="() => {}">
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
                                                <t t-if="filteredDdOptions.length === 0 and !canCreateDdOption">
                                                    <div class="sf-dd-empty">No matches</div>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                            </div>

                            <div class="sf-vf-field">
                                <label class="sf-vf-label">Model</label>
                                <div class="sf-dd-wrap sf-vf-dd">
                                    <button type="button" class="sf-vf-input sf-vf-select" t-att-class="(state.attemptedSave and !state.form.model ? 'sf-input-invalid ' : '') + (state.form.model ? '' : 'sf-vf-placeholder')" t-on-click="() => this.onToggleDd('model')">
                                        <span><t t-esc="state.form.model or (state.isAdmin ? 'Select or Create a Model' : 'Select a Model')"/></span>
                                    </button>
                                    <t t-if="state.dd.open === 'model'">
                                        <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                            <div class="sf-dd-search">
                                                <input type="text" t-att-value="state.dd.search" t-on-input="onDdSearchInput" placeholder="Search or Create a Model" autofocus="autofocus"/>
                                            </div>
                                            <div class="sf-dd-list">
                                                <t t-if="canCreateDdOption">
                                                    <div class="sf-dd-item sf-tpl-create-item" t-on-click="() => this.onCreateDdOption('model')">+ Create "<t t-esc="state.dd.search"/>"</div>
                                                </t>
                                                <t t-foreach="filteredDdOptions" t-as="md" t-key="md.id">
                                                    <div class="sf-dd-item" t-att-class="state.form.model === md.name ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectModel(md.name)"><t t-esc="md.name"/></div>
                                                </t>
                                                <t t-if="filteredDdOptions.length === 0 and !canCreateDdOption">
                                                    <div class="sf-dd-empty">No matches</div>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                                <t t-if="state.attemptedSave and !state.form.model">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>
                            <div class="sf-vf-field">
                                <label class="sf-vf-label">Status</label>
                                <div class="sf-vf-toggle-row">
                                    <label class="sf-toggle-switch sf-vf-toggle">
                                        <input type="checkbox" t-att-checked="state.form.active" t-att-disabled="!state.isAdmin" t-att-title="state.isAdmin ? '' : 'Only an Admin can make a vehicle active or inactive'" t-on-change="(ev) => this.onField('active', ev.target.checked)"/>
                                        <span class="sf-toggle-slider"></span>
                                    </label>
                                    <span class="sf-vf-toggle-label"><t t-esc="state.form.active ? 'Active' : 'Inactive'"/></span>
                                </div>
                            </div>

                            <div class="sf-vf-field">
                                <label class="sf-vf-label">Year</label>
                                <input class="sf-vf-input" t-att-class="state.attemptedSave and !state.form.year ? 'sf-input-invalid' : ''" type="number" placeholder="Year" t-att-value="state.form.year" t-on-input="(ev) => this.onField('year', ev.target.value)"/>
                                <t t-if="state.attemptedSave and !state.form.year">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>
                            <div class="sf-vf-field sf-vf-field-check">
                                <label class="sf-vf-check">
                                    <input type="checkbox" t-att-checked="state.form.out_of_service" t-on-change="(ev) => this.onField('out_of_service', ev.target.checked)"/>
                                    Vehicle out of service
                                </label>
                            </div>

                            <div class="sf-vf-field">
                                <label class="sf-vf-label">Asset Condition</label>
                                <div class="sf-dd-wrap sf-vf-dd">
                                    <button type="button" class="sf-vf-input sf-vf-select" t-att-class="state.form.asset_condition ? '' : 'sf-vf-placeholder'" t-on-click="() => this.onToggleDd('cond')">
                                        <t t-if="selectedAssetCondition">
                                            <span class="sf-vf-cond"><span class="sf-vf-cond-dot" t-attf-style="background:{{selectedAssetCondition.color}};"/><span class="sf-vf-cond-num"><t t-esc="selectedAssetCondition.num"/></span><t t-esc="selectedAssetCondition.label"/></span>
                                        </t>
                                        <t t-else=""><span>Select condition</span></t>
                                    </button>
                                    <t t-if="state.dd.open === 'cond'">
                                        <div class="sf-dd-panel sf-vf-cond-panel" t-on-click.stop="() => {}">
                                            <div class="sf-dd-list">
                                                <t t-foreach="assetConditionOptions" t-as="c" t-key="c.value">
                                                    <div class="sf-dd-item sf-vf-cond" t-att-class="state.form.asset_condition === c.value ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectAssetCondition(c.value)">
                                                        <span class="sf-vf-cond-dot" t-attf-style="background:{{c.color}};"/><span class="sf-vf-cond-num"><t t-esc="c.num"/></span><t t-esc="c.label"/>
                                                    </div>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                            </div>
                            <div class="sf-vf-field">
                                <t t-if="state.resId">
                                    <label class="sf-vf-label">Current Odometer</label>
                                    <t t-if="!state.showOdoEdit">
                                        <div class="sf-odo-display-row">
                                            <span class="sf-odo-value-blue"><t t-esc="currentOdometerDisplay"/></span>
                                            <button type="button" class="sf-odo-edit-btn" title="Edit" t-on-click="onToggleOdoEdit">
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                                            </button>
                                        </div>
                                    </t>
                                    <t t-else="">
                                        <input class="sf-vf-input" type="number" t-att-value="state.form.current_odometer" t-on-input="(ev) => this.onField('current_odometer', ev.target.value)" t-on-blur="onOdoEditBlur" autofocus="autofocus"/>
                                        <div class="sf-task-recurring-hint" style="margin-left:0;">*Overriding the odometer might lead to a change in fuel efficiency values and triggering of reminders.</div>
                                    </t>
                                </t>
                            </div>
                        </div>
                    </div>

                    <div class="sf-vf-body">
                        <div class="sf-vf-sep"/>
                        <t t-if="!state.resId">
                        <label class="sf-vf-check sf-vf-recommend">
                            <input type="checkbox" t-att-checked="state.form.recommend_maintenance_schedule" t-on-change="(ev) => this.onField('recommend_maintenance_schedule', ev.target.checked)"/>
                            Recommend a maintenance schedule for this vehicle based on its make, model, vehicle type and year.
                        </label>
                        <div class="sf-vf-sep"/>
                        </t>

                        <div class="sf-vf-grid">
                            <div class="sf-vf-field">
                                <label class="sf-vf-label">Fuel Type</label>
                                <select class="sf-vf-input sf-vf-native-select" t-att-class="state.attemptedSave and !state.form.fuel_type ? 'sf-input-invalid' : ''" t-on-change="(ev) => this.onField('fuel_type', ev.target.value)">
                                    <t t-if="!state.form.fuel_type">
                                        <option value="" selected="selected">Select Fuel Type</option>
                                    </t>
                                    <t t-foreach="desktopFuelTypeOptions" t-as="ft" t-key="ft.value">
                                        <option t-att-value="ft.value" t-att-selected="state.form.fuel_type === ft.value"><t t-esc="ft.label"/></option>
                                    </t>
                                </select>
                                <t t-if="state.attemptedSave and !state.form.fuel_type">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>
                            <div class="sf-vf-field">
                                <label class="sf-vf-label">Primary Meter</label>
                                <select class="sf-vf-input sf-vf-native-select" t-on-change="(ev) => this.onField('primary_meter', ev.target.value)">
                                    <t t-foreach="primaryMeterOptions" t-as="pm" t-key="pm.value">
                                        <option t-att-value="pm.value" t-att-selected="state.form.primary_meter === pm.value"><t t-esc="pm.label"/></option>
                                    </t>
                                </select>
                            </div>

                            <div class="sf-vf-field">
                                <label class="sf-vf-label">Purchase Price</label>
                                <div class="sf-vf-suffix-wrap">
                                    <input class="sf-vf-input" type="number" placeholder="Purchase Price" t-att-value="state.form.purchase_price" t-on-input="(ev) => this.onField('purchase_price', ev.target.value)"/>
                                    <span class="sf-vf-suffix">INR</span>
                                </div>
                            </div>
                            <div class="sf-vf-field">
                                <label class="sf-vf-label">Starting Odo</label>
                                <input class="sf-vf-input" type="number" placeholder="Starting Odo" t-att-value="state.form.initial_odometer" t-on-input="(ev) => this.onField('initial_odometer', ev.target.value)"/>
                            </div>

                            <!-- Fuel extras (fleet requirement, not in the reference app): the Dual Fuel toggle
                                 is available on Add and Edit for every primary fuel so a vehicle that runs on two
                                 fuels (e.g. Petrol + CNG) can be set up; DEF/AdBlue only for diesel. -->
                            <t t-if="true">
                                <t t-if="state.form.fuel_type === 'diesel'">
                                    <div class="sf-vf-field">
                                        <label class="sf-vf-label">Uses DEF/AdBlue</label>
                                        <div class="sf-vf-toggle-row">
                                            <label class="sf-toggle-switch sf-vf-toggle">
                                                <input type="checkbox" t-att-checked="state.form.has_def" t-on-change="(ev) => this.onField('has_def', ev.target.checked)"/>
                                                <span class="sf-toggle-slider"/>
                                            </label>
                                            <span class="sf-vf-toggle-label"><t t-esc="state.form.has_def ? 'Enabled' : 'Disabled'"/></span>
                                        </div>
                                    </div>
                                </t>
                                <t t-if="dualFuelEligible">
                                    <div class="sf-vf-field">
                                        <label class="sf-vf-label">Dual Fuel</label>
                                        <div class="sf-vf-toggle-row">
                                            <label class="sf-toggle-switch sf-vf-toggle">
                                                <input type="checkbox" t-att-checked="state.form.dual_fuel" t-on-change="(ev) => this.onField('dual_fuel', ev.target.checked)"/>
                                                <span class="sf-toggle-slider"/>
                                            </label>
                                            <span class="sf-vf-toggle-label"><t t-esc="state.form.dual_fuel ? 'Enabled' : 'Disabled'"/></span>
                                        </div>
                                    </div>
                                    <t t-if="state.form.dual_fuel">
                                        <div class="sf-vf-field">
                                            <label class="sf-vf-label">Secondary Fuel Type</label>
                                            <select class="sf-vf-input sf-vf-native-select" t-on-change="(ev) => this.onField('fuel_type_secondary', ev.target.value)">
                                                <option value="" t-att-selected="state.form.fuel_type_secondary === ''">Select Fuel Type</option>
                                                <t t-foreach="secondaryFuelTypeOptions" t-as="ft" t-key="ft.value">
                                                    <option t-att-value="ft.value" t-att-selected="state.form.fuel_type_secondary === ft.value"><t t-esc="ft.label"/></option>
                                                </t>
                                            </select>
                                        </div>
                                    </t>
                                </t>
                            </t>
                        </div>
                    </div>
                </div>

                <div class="sf-vf-legacy">
                <div class="sf-mob-only sf-mob-image-box" t-on-click="onClickPhotoZone">
                    <t t-if="state.form.photoPreview">
                        <img t-att-src="state.form.photoPreview"/>
                    </t>
                    <t t-else="">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#112b3c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                        <span>Add Image</span>
                    </t>
                </div>
                <div class="sf-mob-only sf-mob-section-card sf-mob-summary-card">
                    <div class="sf-mob-section-title sf-mob-section-title-first">Vehicle Summary</div>
                    <div class="sf-mob-summary-row">
                        <span class="sf-mob-summary-label">Current Odo:</span>
                        <span class="sf-mob-summary-value"><t t-esc="currentOdometerDisplay"/></span>
                    </div>
                </div>

                <div class="sf-vehicle-details-row">
                    <div class="sf-vehicle-details-col sf-vehicle-details-col-primary">
                      <div class="sf-vehicle-photo-row">
                        <div class="sf-photo-block sf-desktop-only">
                            <div class="sf-photo-upload-circle" t-on-click="onClickPhotoZone">
                                <t t-if="state.form.photoPreview">
                                    <img t-att-src="state.form.photoPreview"/>
                                </t>
                                <t t-else="">
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                    <span class="sf-photo-upload-label">Upload Photo</span>
                                </t>
                            </div>
                        </div>
                        <input type="file" accept="image/*" class="sf-attach-file-input" t-ref="photoInput" t-on-change="onPhotoFileChange" style="display:none;"/>
                        <div class="sf-vehicle-fields-col">

                        <div class="sf-mob-section-card sf-mob-basic-details-card">
                        <div class="sf-mob-section-title sf-mob-only">Basic Details</div>

                        <div class="sf-form-field sf-form-field-span2" style="order:1;">
                            <label class="sf-form-label">Vehicle Name</label>
                            <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.name ? 'sf-input-invalid' : ''" type="text" placeholder="Vehicle Name" t-att-value="state.form.name" t-on-input="(ev) => { ev.target.value = ev.target.value.toUpperCase(); this.onField('name', ev.target.value); }"/>
                            <t t-if="state.attemptedSave and !state.form.name">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        <div class="sf-form-field sf-desktop-only" style="order:5;">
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

                        <div class="sf-form-field sf-mob-only" style="order:5;position:relative;">
                            <label class="sf-form-label">Vehicle Type</label>
                            <button type="button" class="sf-form-select sf-mob-txn-toggle" t-att-class="state.attemptedSave and !state.form.vehicle_type_id ? 'sf-input-invalid' : ''" t-on-click.stop="onToggleVehicleTypeDropdown">
                                <t t-esc="selectedVehicleTypeLabel"/>
                            </button>
                            <t t-if="state.showVehicleTypeDropdown">
                                <div class="sf-mob-inline-panel" t-on-click.stop="() => {}">
                                    <t t-foreach="state.vehicleTypes" t-as="vt" t-key="vt.id">
                                        <div class="sf-mob-inline-panel-item" t-att-class="this.isSel(vt.id, state.form.vehicle_type_id) ? 'sf-mob-inline-panel-item-active' : ''" t-on-click="() => this.onSelectVehicleType(vt.id)"><t t-esc="vt.name"/></div>
                                    </t>
                                </div>
                            </t>
                            <t t-if="state.attemptedSave and !state.form.vehicle_type_id">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        <div class="sf-form-field" style="order:2;position:relative;">
                            <label class="sf-form-label">Make</label>
                            <button type="button" class="sf-form-select sf-mob-txn-toggle" t-att-class="state.attemptedSave and !state.form.brand ? 'sf-input-invalid' : ''" t-on-click.stop="onToggleMakeDropdown">
                                <t t-esc="state.form.brand or 'Select Make'"/>
                            </button>
                            <t t-if="state.showMakeDropdown">
                                <div class="sf-mob-inline-panel" t-on-click.stop="() => {}">
                                    <t t-foreach="makeOptions" t-as="mk" t-key="mk">
                                        <div class="sf-mob-inline-panel-item" t-att-class="state.form.brand === mk ? 'sf-mob-inline-panel-item-active' : ''" t-on-click="() => this.onSelectMakeMobile(mk)"><t t-esc="mk"/></div>
                                    </t>
                                </div>
                            </t>
                            <t t-if="state.attemptedSave and !state.form.brand">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        <div class="sf-form-field" style="order:3;position:relative;">
                            <label class="sf-form-label">Model</label>
                            <button type="button" class="sf-form-select sf-mob-txn-toggle" t-att-class="state.attemptedSave and !state.form.model ? 'sf-input-invalid' : ''" t-on-click.stop="onToggleModelDropdown">
                                <t t-esc="state.form.model or 'Select Model'"/>
                            </button>
                            <t t-if="state.showModelDropdown">
                                <div class="sf-mob-inline-panel" t-on-click.stop="() => {}">
                                    <t t-foreach="modelOptionList" t-as="md" t-key="md.id">
                                        <div class="sf-mob-inline-panel-item" t-att-class="state.form.model === md.name ? 'sf-mob-inline-panel-item-active' : ''" t-on-click="() => this.onSelectModelMobile(md.name)"><t t-esc="md.name"/></div>
                                    </t>
                                </div>
                            </t>
                            <t t-if="state.attemptedSave and !state.form.model">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        <div class="sf-form-field" style="order:4;">
                            <label class="sf-form-label">Year</label>
                            <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.year ? 'sf-input-invalid' : ''" type="number" placeholder="Year" t-att-value="state.form.year" t-on-input="(ev) => this.onField('year', ev.target.value)"/>
                            <t t-if="state.attemptedSave and !state.form.year">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        </div>

                        <div class="sf-form-field sf-desktop-only">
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
                                    <input class="sf-form-input" type="number" t-att-value="state.form.current_odometer" t-on-input="(ev) => this.onField('current_odometer', ev.target.value)" t-on-blur="onOdoEditBlur" autofocus="autofocus"/>
                                    <span class="sf-input-suffix"><t t-esc="odometerUnit"/></span>
                                </div>
                                <div class="sf-task-recurring-hint" style="margin-left:0;">*Overriding the odometer might lead to a change in fuel efficiency values and triggering of reminders.</div>
                            </t>
                        </div>

                      </div>
                    </div>
                    </div>

                    <div class="sf-vehicle-details-col">
                        <div class="sf-mob-section-card sf-mob-status-card" style="order:1;">
                        <div class="sf-mob-section-title sf-mob-only">Vehicle Status</div>
                        <div class="sf-form-field sf-desktop-only">
                            <label class="sf-form-label">Status</label>
                            <div>
                                <label class="sf-toggle-switch">
                                    <input type="checkbox" t-att-checked="state.form.active" t-att-disabled="!state.isAdmin" t-att-title="state.isAdmin ? '' : 'Only an Admin can make a vehicle active or inactive'" t-on-change="(ev) => this.onField('active', ev.target.checked)"/>
                                    <span class="sf-toggle-slider"></span>
                                </label>
                                <span class="sf-toggle-status-label"><t t-esc="state.form.active ? 'Active' : 'Inactive'"/></span>
                            </div>
                        </div>

                        <div class="sf-mob-only sf-mob-status-wrap">
                            <t t-if="state.statusTooltip === 'active'">
                                <div class="sf-mob-info-banner">Active vehicles can be used for operations and data entry. Inactive vehicles are disabled and cannot be used.</div>
                            </t>
                            <div class="sf-mob-status-row">
                                <span class="sf-mob-status-label">Status:
                                    <button type="button" class="sf-info-icon-wrap" t-on-click.stop="() => this.onToggleStatusTooltip('active')">
                                        <i class="fa fa-info-circle sf-info-icon"/>
                                    </button>
                                </span>
                                <span class="sf-mob-status-value">
                                    <t t-esc="state.form.active ? 'Active' : 'Inactive'"/>
                                    <label class="sf-toggle-switch">
                                        <input type="checkbox" t-att-checked="state.form.active" t-att-disabled="!state.isAdmin" t-att-title="state.isAdmin ? '' : 'Only an Admin can make a vehicle active or inactive'" t-on-change="(ev) => this.onToggleActiveMob(ev)"/>
                                        <span class="sf-toggle-slider"></span>
                                    </label>
                                </span>
                            </div>
                        </div>

                        <div class="sf-form-field sf-desktop-only">
                            <label class="sf-form-label">Operational Status</label>
                            <div>
                                <label class="sf-toggle-switch">
                                    <input type="checkbox" t-att-checked="!state.form.out_of_service" t-on-change="(ev) => this.onField('out_of_service', !ev.target.checked)"/>
                                    <span class="sf-toggle-slider"></span>
                                </label>
                                <span class="sf-toggle-status-label"><t t-esc="state.form.out_of_service ? 'Out of Service' : 'In Service'"/></span>
                            </div>
                        </div>

                        <div class="sf-mob-only sf-mob-status-wrap">
                            <t t-if="state.statusTooltip === 'operational'">
                                <div class="sf-mob-info-banner">In Service vehicles are operational and available for use. Out of Service vehicles are temporarily unavailable due to maintenance or issues.</div>
                            </t>
                            <div class="sf-mob-status-row" t-att-class="!state.form.active ? 'sf-mob-status-row-disabled' : ''">
                                <span class="sf-mob-status-label">Operational Status:
                                    <button type="button" class="sf-info-icon-wrap" t-on-click.stop="() => this.onToggleStatusTooltip('operational')">
                                        <i class="fa fa-info-circle sf-info-icon"/>
                                    </button>
                                </span>
                                <span class="sf-mob-status-value">
                                    <t t-esc="state.form.out_of_service ? 'Out of Service' : 'In Service'"/>
                                    <label class="sf-toggle-switch">
                                        <input type="checkbox" t-att-checked="!state.form.out_of_service" t-att-disabled="!state.form.active" t-on-change="(ev) => this.onField('out_of_service', !ev.target.checked)"/>
                                        <span class="sf-toggle-slider"></span>
                                    </label>
                                </span>
                            </div>
                        </div>

                        <label class="sf-mf-checkbox-row2 sf-desktop-only" style="margin-top:4px;">
                            <input type="checkbox" t-att-checked="state.form.out_of_service" t-on-change="(ev) => this.onField('out_of_service', ev.target.checked)"/>
                            Vehicle out of service
                        </label>
                        </div>

                        <div class="sf-mob-section-card sf-mob-reg-card" style="order:2;">
                        <div class="sf-mob-section-title sf-mob-only">Registration &amp; Identification</div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">License</label>
                            <input class="sf-form-input" type="text" placeholder="License" t-att-value="state.form.license_number" t-on-input="(ev) => this.onField('license_number', ev.target.value)"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">VIN / Serial #</label>
                            <div class="sf-vin-input-wrap">
                                <input class="sf-form-input" type="text" placeholder="VIN / Serial #" t-att-value="state.form.chassis_number" t-on-input="(ev) => this.onField('chassis_number', ev.target.value)"/>
                                <button type="button" class="sf-vin-scan-btn sf-mob-only" aria-label="Scan VIN" t-on-click="onClickScanVin">
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                                        <path d="M3 7V4a1 1 0 0 1 1-1h3"/>
                                        <path d="M17 3h3a1 1 0 0 1 1 1v3"/>
                                        <path d="M21 17v3a1 1 0 0 1-1 1h-3"/>
                                        <path d="M7 21H4a1 1 0 0 1-1-1v-3"/>
                                        <line x1="8" y1="8" x2="8" y2="16"/>
                                        <line x1="11" y1="8" x2="11" y2="16"/>
                                        <line x1="14" y1="8" x2="14" y2="16"/>
                                        <line x1="17" y1="8" x2="17" y2="16"/>
                                    </svg>
                                </button>
                            </div>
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
                        </div>
                    </div>
                </div>

                <div class="sf-mob-only sf-mob-section-card sf-mob-config-card">
                    <div class="sf-mob-section-title sf-mob-section-title-first">Vehicle Configuration</div>
                    <div class="sf-form-field" style="position:relative;">
                        <label class="sf-form-label">Fuel Type</label>
                        <button type="button" class="sf-form-select sf-mob-txn-toggle" t-att-class="state.attemptedSave and !state.form.fuel_type ? 'sf-input-invalid' : ''" t-on-click.stop="onToggleFuelTypeDropdown">
                            <t t-esc="selectedFuelTypeLabel"/>
                        </button>
                        <t t-if="state.showFuelTypeDropdown">
                            <div class="sf-mob-inline-panel" t-on-click.stop="() => {}">
                                <t t-foreach="mobileFuelTypeOptions" t-as="ft" t-key="ft.value">
                                    <div class="sf-mob-inline-panel-item" t-att-class="state.form.fuel_type === ft.value ? 'sf-mob-inline-panel-item-active' : ''" t-on-click="() => this.onSelectFuelType(ft.value)"><t t-esc="ft.label"/></div>
                                </t>
                            </div>
                        </t>
                        <t t-if="state.attemptedSave and !state.form.fuel_type">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>
                    <div class="sf-form-field" style="position:relative;">
                        <label class="sf-form-label">Primary Meter</label>
                        <button type="button" class="sf-form-select sf-mob-txn-toggle" t-on-click.stop="onTogglePrimaryMeterDropdown">
                            <t t-esc="selectedPrimaryMeterLabel"/>
                        </button>
                        <t t-if="state.showPrimaryMeterDropdown">
                            <div class="sf-mob-inline-panel" t-on-click.stop="() => {}">
                                <t t-foreach="primaryMeterOptions" t-as="pm" t-key="pm.value">
                                    <div class="sf-mob-inline-panel-item" t-att-class="state.form.primary_meter === pm.value ? 'sf-mob-inline-panel-item-active' : ''" t-on-click="() => this.onSelectPrimaryMeter(pm.value)"><t t-esc="pm.label"/></div>
                                </t>
                            </div>
                        </t>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Purchase Price</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" type="number" placeholder="0" t-att-value="state.form.purchase_price" t-on-input="(ev) => this.onField('purchase_price', ev.target.value)"/>
                            <span class="sf-input-suffix sf-mob-currency-suffix">INR</span>
                        </div>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Starting Odo</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" type="number" placeholder="Starting Odo" t-att-value="state.form.initial_odometer" t-on-input="(ev) => this.onField('initial_odometer', ev.target.value)"/>
                            <span class="sf-input-suffix sf-mob-odo-suffix">Km</span>
                        </div>
                    </div>
                </div>

                <div class="sf-mob-only sf-mob-section-card sf-mob-assoc-card">
                    <div class="sf-mob-section-title sf-mob-section-title-first">Associations</div>
                    <div class="sf-mob-assoc-row" t-on-click="onOpenAssignedUsersSheet">
                        <div class="sf-mob-assoc-label">Assigned Operators</div>
                        <t t-if="assignedUsersList.length === 0">
                            <div class="sf-mob-assoc-empty sf-mob-assoc-empty-clickable">No operators assigned</div>
                        </t>
                        <t t-else="">
                            <div class="sf-mob-assoc-value"><t t-esc="assignedUsersList.length"/> operator<t t-if="assignedUsersList.length !== 1">s</t> assigned</div>
                        </t>
                    </div>
                    <div class="sf-mob-assoc-row" t-on-click="onOpenLinkedEquipmentSheet">
                        <div class="sf-mob-assoc-label">Linked Small Equipment</div>
                        <t t-if="state.linkedEquipment.length === 0">
                            <div class="sf-mob-assoc-empty sf-mob-assoc-empty-clickable">No linked equipment</div>
                        </t>
                        <t t-else="">
                            <div class="sf-mob-assoc-value"><t t-esc="state.linkedEquipment.length"/> linked</div>
                        </t>
                    </div>
                </div>

                <div class="sf-vehicle-divider-full sf-desktop-only"></div>

                <div class="sf-vehicle-details-row sf-desktop-only">
                    <div class="sf-vehicle-details-col sf-vehicle-details-col-primary">
                      <div class="sf-vehicle-photo-row">
                        <div class="sf-photo-block-spacer"></div>
                        <div class="sf-vehicle-fields-col">

                        <div class="sf-form-field">
                            <label class="sf-form-label">Fuel Type</label>
                            <select class="sf-form-select" t-att-class="state.attemptedSave and !state.form.fuel_type ? 'sf-input-invalid' : ''" t-on-change="(ev) => this.onField('fuel_type', ev.target.value)">
                                <option value="" t-att-selected="state.form.fuel_type === ''">Select Fuel Type</option>
                                <t t-foreach="fuelTypeOptions" t-as="ft" t-key="ft.value">
                                    <option t-att-value="ft.value" t-att-selected="state.form.fuel_type === ft.value"><t t-esc="ft.label"/></option>
                                </t>
                            </select>
                            <t t-if="state.attemptedSave and !state.form.fuel_type">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        <t t-if="dualFuelEligible">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Dual Fuel</label>
                                <div class="sf-dual-fuel-toggle-row">
                                    <label class="sf-toggle-switch">
                                        <input type="checkbox" t-att-checked="state.form.dual_fuel" t-on-change="(ev) => this.onField('dual_fuel', ev.target.checked)"/>
                                        <span class="sf-toggle-slider"/>
                                    </label>
                                    <span class="sf-dual-fuel-toggle-label"><t t-esc="state.form.dual_fuel ? 'Enabled' : 'Disabled'"/></span>
                                </div>
                            </div>
                        </t>

                        <t t-if="state.form.fuel_type === 'diesel'">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Uses DEF/AdBlue</label>
                                <div class="sf-dual-fuel-toggle-row">
                                    <label class="sf-toggle-switch">
                                        <input type="checkbox" t-att-checked="state.form.has_def" t-on-change="(ev) => this.onField('has_def', ev.target.checked)"/>
                                        <span class="sf-toggle-slider"/>
                                    </label>
                                    <span class="sf-dual-fuel-toggle-label"><t t-esc="state.form.has_def ? 'Enabled' : 'Disabled'"/></span>
                                </div>
                            </div>
                        </t>

                        <t t-if="state.form.dual_fuel">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Secondary Fuel Type</label>
                                <select class="sf-form-select" t-on-change="(ev) => this.onField('fuel_type_secondary', ev.target.value)">
                                    <option value="" t-att-selected="state.form.fuel_type_secondary === ''">Select Fuel Type</option>
                                    <t t-foreach="secondaryFuelTypeOptions" t-as="ft" t-key="ft.value">
                                        <option t-att-value="ft.value" t-att-selected="state.form.fuel_type_secondary === ft.value"><t t-esc="ft.label"/></option>
                                    </t>
                                </select>
                            </div>
                        </t>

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
                </div>
            </t>

            <!-- ═══════════════ VEHICLE SPECIFICATIONS TAB ═══════════════ -->
            <t t-if="state.activeTab === 'specs'">
                <div class="sf-vehicle-specs-wrap">
                    <div class="sf-mob-section-card sf-mob-specs-card">
                    <div class="sf-vehicle-specs-heading sf-desktop-only">Vehicle Specifications</div>
                    <div class="sf-vehicle-divider-full sf-vehicle-specs-hr sf-desktop-only"></div>
                    <div class="sf-mob-section-title sf-mob-only">Vehicle Dimensions</div>
                    <div class="sf-mileage-top-row sf-specs-dim-grid">
                        <div class="sf-form-field sf-form-field-vehicle sf-spec-width">
                            <label class="sf-form-label">Width</label>
                            <input class="sf-form-input" type="text" placeholder="Width" t-att-value="state.form.spec_width" t-on-input="(ev) => this.onField('spec_width', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle sf-spec-height">
                            <label class="sf-form-label">Height</label>
                            <input class="sf-form-input" type="text" placeholder="Height" t-att-value="state.form.spec_height" t-on-input="(ev) => this.onField('spec_height', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle sf-spec-length">
                            <label class="sf-form-label">Length</label>
                            <input class="sf-form-input" type="text" placeholder="Length" t-att-value="state.form.spec_length" t-on-input="(ev) => this.onField('spec_length', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle sf-spec-weight">
                            <label class="sf-form-label">Weight</label>
                            <input class="sf-form-input" type="text" placeholder="Weight" t-att-value="state.form.spec_weight" t-on-input="(ev) => this.onField('spec_weight', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle sf-spec-cargo">
                            <label class="sf-form-label">Cargo Volume</label>
                            <input class="sf-form-input" type="text" placeholder="Cargo Volume" t-att-value="state.form.spec_cargo_volume" t-on-input="(ev) => this.onField('spec_cargo_volume', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle sf-spec-payload">
                            <label class="sf-form-label">Max Payload</label>
                            <input class="sf-form-input" type="text" placeholder="Max Payload" t-att-value="state.form.spec_max_payload" t-on-input="(ev) => this.onField('spec_max_payload', ev.target.value)"/>
                        </div>
                    </div>
                    </div>

                    <div class="sf-mob-section-card sf-mob-specs-card">
                    <div class="sf-vehicle-specs-heading sf-desktop-only">Tire Information</div>
                    <div class="sf-vehicle-divider-full sf-vehicle-specs-hr sf-desktop-only"></div>
                    <div class="sf-mob-section-title sf-mob-only">Tire Specifications</div>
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
                    </div>

                    <div class="sf-mob-section-card sf-mob-specs-card">
                    <div class="sf-vehicle-specs-heading sf-desktop-only">Fluid Information</div>
                    <div class="sf-vehicle-divider-full sf-vehicle-specs-hr sf-desktop-only"></div>
                    <div class="sf-mob-section-title sf-mob-only">Fluids &amp; Capacity</div>
                    <div class="sf-mileage-top-row sf-specs-fluid-grid">
                        <div class="sf-form-field sf-form-field-vehicle sf-spec-fuel-quality">
                            <label class="sf-form-label">Fuel Quality</label>
                            <input class="sf-form-input" type="text" placeholder="Fuel Quality" t-att-value="state.form.fuel_quality" t-on-input="(ev) => this.onField('fuel_quality', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle sf-spec-oil">
                            <label class="sf-form-label">Oil</label>
                            <input class="sf-form-input" type="text" placeholder="Oil" t-att-value="state.form.oil" t-on-input="(ev) => this.onField('oil', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle sf-spec-oil-capacity">
                            <label class="sf-form-label">Oil Capacity</label>
                            <input class="sf-form-input" type="text" placeholder="Oil Capacity" t-att-value="state.form.oil_capacity" t-on-input="(ev) => this.onField('oil_capacity', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle sf-spec-fuel-tank">
                            <label class="sf-form-label">Fuel Tank Capacity<t t-if="state.form.dual_fuel"> (<t t-esc="fuelLabel(state.form.fuel_type)"/>)</t></label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" t-att-class="state.attemptedSave and state.form.fuel_tank_capacity === '' ? 'sf-input-invalid' : ''" type="text" placeholder="Fuel Tank Capacity" t-att-value="state.form.fuel_tank_capacity" t-on-input="(ev) => this.onField('fuel_tank_capacity', ev.target.value)"/>
                                <span class="sf-input-suffix"><t t-esc="tankUnit(state.form.fuel_type)"/></span>
                            </div>
                            <t t-if="state.attemptedSave and state.form.fuel_tank_capacity === ''">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle sf-spec-fuel-tank-secondary" t-if="state.form.dual_fuel">
                            <label class="sf-form-label">Fuel Tank Capacity (<t t-esc="fuelLabel(state.form.fuel_type_secondary) || 'Secondary fuel'"/>)</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" t-att-class="state.attemptedSave and !(state.form.fuel_tank_capacity_secondary || '').trim() ? 'sf-input-invalid' : ''" type="text" placeholder="Fuel Tank Capacity" t-att-value="state.form.fuel_tank_capacity_secondary" t-on-input="(ev) => this.onField('fuel_tank_capacity_secondary', ev.target.value)"/>
                                <span class="sf-input-suffix"><t t-esc="tankUnit(state.form.fuel_type_secondary)"/></span>
                            </div>
                            <t t-if="state.attemptedSave and !(state.form.fuel_tank_capacity_secondary || '').trim()">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>
                    </div>
                    </div>

                </div>
            </t>

            <!-- ═══════════════ DOCUMENTS ADDED TAB ═══════════════ -->
            <t t-if="state.activeTab === 'documents'">
                <div class="sf-doc-master-detail">
                    <div class="sf-doc-list sf-desktop-only">
                        <t t-foreach="state.documents" t-as="doc" t-key="doc.key">
                            <div class="sf-doc-list-item" t-att-class="doc.key === state.selectedDocKey ? 'sf-doc-list-item-active' : ''" t-on-click="() => this.onSelectDocument(doc.key)">
                                <t t-esc="doc.document_name_label || 'Unnamed document'"/>
                            </div>
                        </t>
                        <div class="sf-doc-list-item sf-doc-list-add" t-on-click="onAddNewDocument">+Add New Document</div>
                    </div>

                    <t t-if="!state.mobDocDetailOpen">
                        <div class="sf-mob-only sf-mob-doc-list-wrap">
                            <t t-foreach="state.documents" t-as="doc" t-key="doc.key">
                                <div class="sf-mob-doc-card" t-on-click="() => this.onSelectDocument(doc.key)">
                                    <div class="sf-mob-doc-icon">
                                        <svg width="55" height="55" viewBox="0 0 24 24" fill="none">
                                            <path d="M5 4v13h13" stroke="#14325c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                                            <rect x="9" y="2" width="12" height="12" rx="2.5" fill="#14325c"/>
                                            <text x="15" y="10.3" font-size="4.6" font-weight="700" fill="#ffffff" text-anchor="middle" font-family="Arial, sans-serif">PDF</text>
                                        </svg>
                                    </div>
                                    <div class="sf-mob-doc-info">
                                        <div class="sf-mob-doc-name"><t t-esc="doc.document_name_label || 'Untitled Document'"/></div>
                                        <div class="sf-mob-doc-date"><t t-esc="this.docCardDateDisplay(doc)"/></div>
                                        <div class="sf-mob-doc-updated">
                                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                            Updated: <t t-esc="this.docCardDateDisplay(doc)"/>
                                        </div>
                                    </div>
                                </div>
                            </t>
                            <t t-if="state.documents.length === 0">
                                <div class="sf-dd-empty">No documents added yet</div>
                            </t>
                            <button type="button" class="sf-mob-doc-fab" t-on-click="onAddNewDocument" aria-label="Add Document">
                                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                            </button>
                        </div>
                    </t>

                    <t t-if="selectedDocument">
                        <div class="sf-doc-detail" t-att-class="!state.mobDocDetailOpen ? 'sf-mob-doc-detail-hidden' : ''">
                            <div class="sf-form-field sf-mob-doc-name-field">
                                <label class="sf-form-label">Document Name</label>
                                <div class="sf-dd-wrap sf-vf-dd">
                                    <button type="button" class="sf-form-select sf-dd-toggle sf-docname-toggle" t-att-class="state.attemptedSave and !selectedDocument.document_name_label ? 'sf-input-invalid' : ''" t-on-click="() => this.onToggleDd('docname')">
                                        <span t-att-class="selectedDocument.document_name_label ? '' : 'sf-vf-placeholder'"><t t-esc="selectedDocument.document_name_label or (state.isAdmin ? 'Select or Create a Document Name' : 'Select a Document Name')"/></span>
                                    </button>
                                    <t t-if="state.dd.open === 'docname'">
                                        <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                            <div class="sf-dd-search">
                                                <input type="text" t-att-value="state.dd.search" t-on-input="onDdSearchInput" placeholder="Search or Create a Document Name" autofocus="autofocus"/>
                                            </div>
                                            <div class="sf-dd-list">
                                                <t t-if="canCreateDdOption">
                                                    <div class="sf-dd-item sf-tpl-create-item" t-on-click="() => this.onCreateDdOption('docname')">+ Create "<t t-esc="state.dd.search"/>"</div>
                                                </t>
                                                <t t-foreach="filteredDdOptions" t-as="dn" t-key="dn.id">
                                                    <div class="sf-dd-item sf-docname-item" t-att-class="selectedDocument.document_name_label === dn.name ? 'sf-dd-item-active' : ''" t-on-click="() => state.docNameDeleteId === dn.id ? null : this.onSelectDocName(dn.name)">
                                                        <t t-if="state.docNameDeleteId === dn.id">
                                                            <span class="sf-docname-ask">Delete "<t t-esc="dn.name"/>"?</span>
                                                            <span class="sf-docname-actions">
                                                                <b class="sf-docname-yes" t-on-click.stop="() => this.onConfirmDeleteDocName(dn)">Yes</b>
                                                                <b class="sf-docname-no" t-on-click.stop="onCancelDeleteDocName">No</b>
                                                            </span>
                                                        </t>
                                                        <t t-else="">
                                                            <span><t t-esc="dn.name"/></span>
                                                            <t t-if="state.isAdmin">
                                                                <b class="sf-docname-del" title="Delete this name" t-on-click.stop="() => this.onAskDeleteDocName(dn.id)">&#10005;</b>
                                                            </t>
                                                        </t>
                                                    </div>
                                                </t>
                                                <t t-if="filteredDdOptions.length === 0 and !canCreateDdOption">
                                                    <div class="sf-dd-empty">No matches</div>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                                <t t-if="state.attemptedSave and !selectedDocument.document_name_label">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>

                            <div class="sf-doc-agent-wrap">
                                <div class="sf-doc-agent-row">
                                    <div class="sf-form-field sf-doc-agent-field">
                                        <label class="sf-form-label">Agent Name</label>
                                        <div class="sf-dd-wrap sf-vf-dd">
                                            <button type="button" class="sf-form-select sf-dd-toggle sf-docname-toggle" t-on-click="() => this.onToggleDd('agent')">
                                                <span t-att-class="selectedDocument.agent_label ? '' : 'sf-vf-placeholder'"><t t-esc="selectedDocument.agent_label or 'Select or Create an Agent'"/></span>
                                            </button>
                                            <t t-if="state.dd.open === 'agent'">
                                                <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                                    <t t-if="state.agentForm.open">
                                                        <div class="sf-agent-form">
                                                            <div class="sf-agent-form-title">New Agent</div>
                                                            <label class="sf-form-label">Agent Name <b class="sf-doc-rem-req">*</b></label>
                                                            <input class="sf-form-input" type="text" placeholder="Agent Name" t-att-class="state.agentForm.attempted and !state.agentForm.name.trim() ? 'sf-input-invalid' : ''" t-att-value="state.agentForm.name" t-on-input="(ev) => state.agentForm.name = ev.target.value"/>
                                                            <label class="sf-form-label">Mobile Number <b class="sf-doc-rem-req">*</b></label>
                                                            <input class="sf-form-input" type="tel" inputmode="tel" placeholder="Mobile Number" t-att-class="state.agentForm.attempted and !agentFormPhoneOk ? 'sf-input-invalid' : ''" t-att-value="state.agentForm.phone" t-on-input="onAgentFormPhone"/>
                                                            <t t-if="state.agentForm.attempted and !agentFormPhoneOk">
                                                                <div class="sf-required-msg">Enter a mobile number with at least 10 digits</div>
                                                            </t>
                                                            <div class="sf-agent-form-actions">
                                                                <button type="button" class="sf-add-outline-btn" t-on-click="onCancelAgentForm">Cancel</button>
                                                                <button type="button" class="sf-add-outline-btn sf-agent-form-save" t-on-click="onSaveAgentForm">Add Agent</button>
                                                            </div>
                                                        </div>
                                                    </t>
                                                    <t t-else="">
                                                    <div class="sf-dd-search">
                                                        <input type="text" t-att-value="state.dd.search" t-on-input="onDdSearchInput" placeholder="Search or Create an Agent" autofocus="autofocus"/>
                                                    </div>
                                                    <div class="sf-dd-list">
                                                        <t t-if="canCreateDdOption">
                                                            <div class="sf-dd-item sf-tpl-create-item" t-on-click="() => this.onCreateDdOption('agent')">+ Create "<t t-esc="state.dd.search"/>"</div>
                                                        </t>
                                                        <t t-foreach="filteredDdOptions" t-as="ag" t-key="ag.id">
                                                            <div class="sf-dd-item sf-docname-item" t-att-class="selectedDocument.agent_id === ag.id ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectAgent(ag)">
                                                                <span><t t-esc="ag.name"/></span>
                                                                <t t-if="ag.phone"><span class="sf-agent-phone"><t t-esc="ag.phone"/></span></t>
                                                            </div>
                                                        </t>
                                                        <t t-if="filteredDdOptions.length === 0 and !canCreateDdOption">
                                                            <div class="sf-dd-empty">No matches</div>
                                                        </t>
                                                    </div>
                                                    </t>
                                                </div>
                                            </t>
                                        </div>
                                    </div>
                                    <div class="sf-form-field sf-doc-agent-field">
                                        <label class="sf-form-label">Agent Mobile Number</label>
                                        <input class="sf-form-input" type="tel" inputmode="tel" placeholder="Mobile Number" t-att-class="state.attemptedSave and selectedDocument.agent_id and !isPhoneOk(selectedDocument.agent_phone) ? 'sf-input-invalid' : ''" t-att-disabled="!selectedDocument.agent_id" t-att-value="selectedDocument.agent_phone" t-on-input="onDocAgentPhone"/>
                                        <t t-if="state.attemptedSave and selectedDocument.agent_id and !isPhoneOk(selectedDocument.agent_phone)">
                                            <div class="sf-required-msg">Enter a mobile number with at least 10 digits</div>
                                        </t>
                                    </div>
                                </div>
                                <div class="sf-doc-rem-hint sf-doc-agent-hint">Who this document was made through &#8211; pick an agent you added before, or create a new one. Contact them for renewal or any issue.</div>
                            </div>

                            <label class="sf-mf-checkbox-row2 sf-desktop-only">
                                <input type="checkbox" t-att-checked="selectedDocument.available_to_driver" t-on-change="(ev) => this.onDocInlineField(selectedDocument, 'available_to_driver', ev.target.checked)"/>
                                Make this document available to the driver/operator
                            </label>

                            <t t-if="selectedDocument.file_name">
                                <div class="sf-doc-preview-row sf-desktop-only">
                                    <div class="sf-doc-preview-box">
                                        <t t-if="selectedDocument.file_data and !isPdfDoc(selectedDocument)">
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
                                            <div class="sf-doc-preview-filename sf-doc-pdf-card">
                                                <svg width="34" height="34" viewBox="0 0 24 24" fill="none"><path d="M5 4v13h13" stroke="#14325c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><rect x="9" y="2" width="12" height="12" rx="2.5" fill="#14325c"/><text x="15" y="10.3" font-size="4.6" font-weight="700" fill="#ffffff" text-anchor="middle" font-family="Arial, sans-serif">PDF</text></svg>
                                                <t t-if="selectedDocument.file_data">
                                                    <a class="sf-doc-pdf-name sf-doc-pdf-name-link" title="Open this document" t-on-click="onViewDocPdf"><t t-esc="selectedDocument.file_name"/></a>
                                                    <a class="sf-doc-pdf-view" t-on-click="onViewDocPdf">View PDF</a>
                                                    <a class="sf-doc-pdf-view" t-on-click="onDownloadDocPdf">Download</a>
                                                </t>
                                                <t t-else="">
                                                    <span class="sf-doc-pdf-name"><t t-esc="selectedDocument.file_name"/></span>
                                                    <span class="sf-doc-pdf-missing">No file stored &#8211; use Update / Renew Document to upload it again</span>
                                                </t>
                                            </div>
                                        </t>
                                    </div>
                                    <div class="sf-doc-update-wrap">
                                        <button type="button" class="sf-doc-update-btn" t-on-click="onClickDocChangeZone">
                                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                            Update / Renew Document
                                        </button>
                                        <div class="sf-doc-update-hint">Expiring or expired? Upload the renewed PDF here, then set the new expiry date. The current file is kept under <b>Previous versions</b>: nothing is deleted.</div>
                                        <t t-if="selectedDocument.fileChanged and selectedDocument.file_data">
                                            <label class="sf-doc-readable-tick" t-att-class="state.attemptedSave and !selectedDocument.readableOk ? 'sf-doc-readable-tick-err' : ''">
                                                <input type="checkbox" t-att-checked="selectedDocument.readableOk" t-on-change="onToggleReadableOk"/>
                                                <span>I checked this document: <b>every number and figure</b> (engine no., chassis no., dates, amounts) is clearly readable.</span>
                                            </label>
                                        </t>
                                    </div>
                                </div>

                                <div class="sf-mob-only sf-mob-doc-preview-wrap">
                                    <t t-if="currentDocPhoto and !isPdfDoc(selectedDocument)">
                                        <div class="sf-mob-doc-preview-imgwrap">
                                            <img t-att-src="'data:image/*;base64,' + currentDocPhoto.file_data" t-attf-style="transform: rotate({{currentDocPhoto.rotation}}deg);"/>
                                            <span class="sf-mob-doc-preview-badge"><t t-esc="state.docPreviewIndex + 1"/> of <t t-esc="currentDocPhotoCount"/></span>
                                            <div class="sf-mob-doc-preview-actions">
                                                                                                <button type="button" class="sf-mob-doc-preview-action-btn" t-on-click="onShareDocFile" aria-label="Share">
                                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
                                                </button>
                                            </div>
                                            <div class="sf-mob-doc-rotate-row">
                                                <div class="sf-mob-doc-rotate-group">
                                                    <button type="button" class="sf-mob-doc-rotate-btn" t-on-click="() => this.onRotateDocPreview(-90)" aria-label="Rotate left">
                                                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
                                                    </button>
                                                    <button type="button" class="sf-mob-doc-rotate-btn" t-on-click="() => this.onRotateDocPreview(90)" aria-label="Rotate right">
                                                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.13-9.36L23 10"/></svg>
                                                    </button>
                                                </div>
                                                <div class="sf-mob-doc-nav-group">
                                                    <t t-if="state.docPreviewIndex > 0">
                                                        <button type="button" class="sf-mob-doc-rotate-btn" t-on-click="onDocPhotoPrev" aria-label="Previous photo">
                                                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
                                                        </button>
                                                    </t>
                                                    <t t-if="state.docPreviewIndex &lt; currentDocPhotoCount - 1">
                                                        <button type="button" class="sf-mob-doc-rotate-btn" t-on-click="onDocPhotoNext" aria-label="Next photo">
                                                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
                                                        </button>
                                                    </t>
                                                </div>
                                            </div>
                                        </div>
                                    </t>
                                    <t t-else="">
                                        <div class="sf-doc-preview-filename sf-doc-pdf-card">
                                                <svg width="34" height="34" viewBox="0 0 24 24" fill="none"><path d="M5 4v13h13" stroke="#14325c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><rect x="9" y="2" width="12" height="12" rx="2.5" fill="#14325c"/><text x="15" y="10.3" font-size="4.6" font-weight="700" fill="#ffffff" text-anchor="middle" font-family="Arial, sans-serif">PDF</text></svg>
                                                <t t-if="selectedDocument.file_data">
                                                    <a class="sf-doc-pdf-name sf-doc-pdf-name-link" title="Open this document" t-on-click="onViewDocPdf"><t t-esc="selectedDocument.file_name"/></a>
                                                    <a class="sf-doc-pdf-view" t-on-click="onViewDocPdf">View PDF</a>
                                                    <a class="sf-doc-pdf-view" t-on-click="onDownloadDocPdf">Download</a>
                                                </t>
                                                <t t-else="">
                                                    <span class="sf-doc-pdf-name"><t t-esc="selectedDocument.file_name"/></span>
                                                    <span class="sf-doc-pdf-missing">No file stored &#8211; use Update / Renew Document to upload it again</span>
                                                </t>
                                            </div>
                                    </t>
                                    <div class="sf-mob-specs-summary sf-mob-doc-fields-summary" t-on-click="onOpenDocDetailSheet">
                                        <t t-esc="selectedDocument.customDetails.length"/> field<t t-if="selectedDocument.customDetails.length !== 1">s</t> added
                                    </div>
                                </div>
                            </t>
                            <t t-else="">
                                <div class="sf-attach-dropzone sf-mob-doc-dropzone" t-on-dragover.prevent="() => {}" t-on-drop.prevent="onDocFileDrop" t-on-click="onClickDocChangeZone">
                                    <t t-if="state.docImporting">
                                        <span class="sf-mob-doc-importing sf-mob-only">
                                            <span class="sf-mob-doc-spinner"/>
                                            <span class="sf-mob-doc-importing-text">Please wait while we import the document</span>
                                        </span>
                                    </t>
                                    <t t-else="">
                                        <span class="sf-mob-doc-upload-icon sf-mob-only">
                                            <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                                                <path d="M14.5 2H6.5a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7.5z"/>
                                                <path d="M14.5 2v5.5H20"/>
                                                <path d="M9 13.2l3-3 3 3"/>
                                                <line x1="12" y1="10.2" x2="12" y2="15.7"/>
                                                <path d="M9.3 17.3h5.4"/>
                                            </svg>
                                        </span>
                                    </t>
                                    <span class="sf-desktop-only sf-vf-upload-doc">
                                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#333333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                        <span>Upload Document</span>
                                    </span>
                                </div>
                                <t t-if="state.attemptedSave and !selectedDocument.file_name">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </t>

                            <t t-if="state.showDocUploadSheet">
                                <div class="sf-dd-backdrop sf-mob-only" t-on-click="onCloseDocUploadSheet"/>
                                <div class="sf-mob-settings-sheet sf-mob-doc-upload-sheet sf-mob-only">
                                    <div class="sf-dd-handle-wrap" t-on-click="onCloseDocUploadSheet"><div class="sf-dd-handle"/></div>
                                    <div class="sf-mob-doc-upload-title">Select action</div>
                                    <div class="sf-mob-doc-upload-options">
                                        <div class="sf-mob-doc-upload-option" t-on-click="onClickDocTakePhoto">
                                            <span class="sf-mob-doc-upload-icon-circle sf-mob-doc-upload-icon-camera">
                                                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
                                            </span>
                                            <span>Camera</span>
                                        </div>
                                        <div class="sf-mob-doc-upload-option" t-on-click="onClickDocChooseGallery">
                                            <span class="sf-mob-doc-upload-icon-circle sf-mob-doc-upload-icon-gallery">
                                                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                                            </span>
                                            <span>Gallery</span>
                                        </div>
                                        <div class="sf-mob-doc-upload-option" t-on-click="onClickDocUploadFile">
                                            <span class="sf-mob-doc-upload-icon-circle sf-mob-doc-upload-icon-files">
                                                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                                            </span>
                                            <span>Files</span>
                                        </div>
                                    </div>
                                    <button type="button" class="sf-mob-doc-upload-cancel" t-on-click="onCloseDocUploadSheet">Cancel</button>
                                </div>
                            </t>

                            <t t-if="state.showDocDetailSheet">
                                <div class="sf-confirm-overlay" t-on-click="onCloseDocDetailSheet">
                                    <div class="sf-mob-doc-details-modal" t-on-click.stop="() => {}">
                                        <div class="sf-mob-settings-title">Details</div>
                                        <t t-if="selectedDocument">
                                            <t t-foreach="selectedDocument.customDetails" t-as="cd" t-key="cd.key">
                                                <div class="sf-mob-doc-detail-row">
                                                    <div class="sf-form-field">
                                                        <label class="sf-form-label">Details Title</label>
                                                        <input class="sf-form-input" type="text" placeholder="Details Title" t-att-value="cd.title" t-on-input="(ev) => this.onDocDetailField(cd, 'title', ev.target.value)"/>
                                                    </div>
                                                    <div class="sf-form-field">
                                                        <label class="sf-form-label">Detail</label>
                                                        <input class="sf-form-input" type="text" placeholder="Detail" t-att-value="cd.value" t-on-input="(ev) => this.onDocDetailField(cd, 'value', ev.target.value)"/>
                                                    </div>
                                                    <button type="button" class="sf-mob-existing-spec-remove" t-on-click="() => this.onRemoveDocDetail(selectedDocument, cd)">&#10005;</button>
                                                </div>
                                            </t>
                                            <button type="button" class="sf-mob-doc-add-details-btn" t-att-disabled="!this.canAddMoreDocDetails" t-on-click="() => this.onAddDocDetail(selectedDocument)">
                                                Add Details
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                                            </button>
                                        </t>
                                    </div>
                                </div>
                            </t>
                            <input type="file" accept=".pdf,application/pdf,.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" class="sf-attach-file-input" t-ref="docFileInput" t-on-change="onDocFileChange" style="display:none;"/>
                            <input type="file" accept="image/*" capture="environment" class="sf-attach-file-input" t-ref="docFileInputCamera" t-on-change="onDocFileChange" style="display:none;"/>
                            <input type="file" accept="image/*" class="sf-attach-file-input" t-ref="docFileInputGallery" t-on-change="onDocFileChange" style="display:none;"/>

                            <t t-if="selectedDocument.id">
                                <div class="sf-doc-updated-row sf-desktop-only">
                                    <span class="sf-form-label">Updated Date</span>
                                    <span><t t-esc="docUpdatedDateDisplay(selectedDocument)"/></span>
                                </div>
                            </t>

                            <t t-foreach="selectedDocument.customDetails" t-as="cd" t-key="cd.key">
                                <div class="sf-mileage-top-row sf-custom-spec-row sf-desktop-only">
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
                            <div class="sf-desktop-only">
                                <button type="button" class="sf-add-outline-btn" t-on-click="() => this.onAddDocDetail(selectedDocument)">+ Add Details</button>
                            </div>

                            <t t-if="selectedDocument.versions.length">
                                <div class="sf-doc-versions sf-desktop-only">
                                    <div class="sf-doc-versions-title">Previous versions (<t t-esc="selectedDocument.versions.length"/>)</div>
                                    <div class="sf-doc-versions-hint">Replaced files are always kept.</div>
                                    <t t-foreach="selectedDocument.versions" t-as="pv" t-key="pv.id">
                                        <div class="sf-doc-version-row">
                                            <span class="sf-doc-version-name"><t t-esc="pv.file_name"/></span>
                                            <span class="sf-doc-version-date">replaced <t t-esc="pv.replaced_on"/><t t-if="pv.replaced_by"> by <t t-esc="pv.replaced_by"/></t></span>
                                            <a class="sf-doc-pdf-view" t-on-click="() => this.onViewDocVersion(pv)">View PDF</a>
                                            <a class="sf-doc-pdf-view" t-on-click="() => this.onDownloadDocVersion(pv)">Download</a>
                                        </div>
                                    </t>
                                </div>
                            </t>

                            <div class="sf-doc-reminder">
                                <label class="sf-mf-checkbox-row2">
                                    <input type="checkbox" t-att-checked="selectedDocument.reminder.enabled" t-att-disabled="isReminderLocked(selectedDocument)" t-on-change="(ev) => selectedDocument.reminder.enabled = ev.target.checked"/>
                                    <t t-if="isReminderLocked(selectedDocument)">Expiry reminder <b class="sf-doc-rem-req">(required)</b></t>
                                    <t t-else="">Set an expiry reminder for this document</t>
                                </label>
                                <t t-if="selectedDocument.reminder.enabled">
                                    <div class="sf-doc-rem-hint">Shows up under Reminders &#8250; Vehicle Renewals.
                                        <t t-if="selectedDocument.id and selectedDocument.fileChanged"> You changed the file, so set its expiry date again<t t-if="selectedDocument.reminder.prevDue"> (previous expiry: <t t-esc="selectedDocument.reminder.prevDue"/>)</t>.</t>
                                    </div>
                                    <div class="sf-doc-rem-body">
                                        <div class="sf-form-field sf-doc-rem-field">
                                            <label class="sf-form-label">Expiry Date</label>
                                            <input class="sf-form-input" type="date" t-att-class="state.attemptedSave and !selectedDocument.reminder.due_date ? 'sf-input-invalid' : ''" t-att-value="selectedDocument.reminder.due_date" t-on-input="(ev) => selectedDocument.reminder.due_date = ev.target.value"/>
                                            <t t-if="state.attemptedSave and !selectedDocument.reminder.due_date">
                                                <div class="sf-required-msg">This is required</div>
                                            </t>
                                        </div>
                                        <div class="sf-form-field sf-doc-rem-field">
                                            <label class="sf-form-label">Renew every <span class="sf-doc-rem-opt">(optional, if it renews regularly)</span></label>
                                            <div class="sf-input-suffix-wrap sf-input-suffix-wrap-select sf-doc-rem-duration">
                                                <input class="sf-form-input" type="number" min="0" placeholder="Duration" t-att-value="selectedDocument.reminder.renew_value" t-on-input="(ev) => selectedDocument.reminder.renew_value = ev.target.value"/>
                                                <select class="sf-qty-unit-select" t-on-change="(ev) => selectedDocument.reminder.renew_unit = ev.target.value">
                                                    <option value="days" t-att-selected="selectedDocument.reminder.renew_unit === 'days'">Days</option>
                                                    <option value="weeks" t-att-selected="selectedDocument.reminder.renew_unit === 'weeks'">Weeks</option>
                                                    <option value="months" t-att-selected="selectedDocument.reminder.renew_unit === 'months'">Months</option>
                                                    <option value="years" t-att-selected="selectedDocument.reminder.renew_unit === 'years'">Years</option>
                                                </select>
                                            </div>
                                        </div>
                                        <div class="sf-form-field sf-doc-rem-field">
                                            <label class="sf-form-label">Notify me <span class="sf-doc-rem-opt">before it expires</span></label>
                                            <div class="sf-input-suffix-wrap sf-input-suffix-wrap-select sf-doc-rem-duration">
                                                <input class="sf-form-input" type="number" min="0" placeholder="Duration" t-att-value="selectedDocument.reminder.notify_value" t-on-input="(ev) => selectedDocument.reminder.notify_value = ev.target.value"/>
                                                <select class="sf-qty-unit-select" t-on-change="(ev) => selectedDocument.reminder.notify_unit = ev.target.value">
                                                    <option value="days" t-att-selected="selectedDocument.reminder.notify_unit === 'days'">Days</option>
                                                    <option value="weeks" t-att-selected="selectedDocument.reminder.notify_unit === 'weeks'">Weeks</option>
                                                    <option value="months" t-att-selected="selectedDocument.reminder.notify_unit === 'months'">Months</option>
                                                    <option value="years" t-att-selected="selectedDocument.reminder.notify_unit === 'years'">Years</option>
                                                </select>
                                            </div>
                                        </div>
                                        <div class="sf-form-field sf-doc-rem-field sf-doc-rem-wide">
                                            <label class="sf-form-label">Send notification to <b class="sf-doc-rem-req">*</b></label>
                                            <div class="sf-doc-recip-wrap">
                                                <div class="sf-mr-recip-box" t-att-class="state.attemptedSave and !selectedDocument.reminder.user_ids.length ? 'sf-input-invalid' : ''" t-on-click="onOpenDocRecipients">
                                                    <t t-foreach="docReminderRecipients" t-as="ru" t-key="ru.id">
                                                        <span class="sf-mr-recip-chip"><t t-esc="ru.name"/><b t-on-click.stop="() => this.onRemoveDocRecipient(ru.id)">&#10005;</b></span>
                                                    </t>
                                                    <input type="text" class="sf-mr-recip-input" placeholder="Notification Recipients" t-att-value="selectedDocument.reminder.recipSearch" t-on-input="onDocRecipientSearch" t-on-focus="onOpenDocRecipients"/>
                                                    <span class="sf-mr-recip-chevron">&#8964;</span>
                                                </div>
                                                <t t-if="state.attemptedSave and !selectedDocument.reminder.user_ids.length">
                                                    <div class="sf-required-msg">Choose at least one user to notify</div>
                                                </t>
                                                <t t-if="selectedDocument.reminder.showRecip">
                                                    <div class="sf-mr-recip-panel">
                                                        <t t-if="docReminderFilteredUsers.length === 0">
                                                            <div class="sf-tpl-dropdown-empty">No options</div>
                                                        </t>
                                                        <t t-foreach="docReminderFilteredUsers" t-as="ru" t-key="ru.id">
                                                            <div class="sf-mr-recip-item" t-on-click="() => this.onAddDocRecipient(ru.id)"><t t-esc="ru.name"/></div>
                                                        </t>
                                                    </div>
                                                </t>
                                            </div>
                                        </div>
                                        <div class="sf-form-field sf-doc-rem-field sf-doc-rem-wide">
                                            <label class="sf-form-label">Notification Email Preview</label>
                                            <textarea class="sf-form-input sf-mr-email-preview" placeholder="Any instructions to be added in the notification email (optional)" t-att-value="selectedDocument.reminder.note" t-on-input="(ev) => selectedDocument.reminder.note = ev.target.value"></textarea>
                                        </div>
                                    </div>
                                </t>
                            </div>

                            <div class="sf-vehicle-divider-full sf-doc-details-hr sf-desktop-only"></div>
                            <t t-if="!selectedDocument.id or state.isAdmin">
                                <button type="button" class="sf-add-outline-btn sf-desktop-only" t-on-click="() => this.onRemoveDocumentInline(selectedDocument)">Remove Document</button>
                            </t>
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

    <t t-if="state.showVinScanner">
        <div class="sf-vin-scan-overlay">
            <div class="sf-vin-scan-header">
                <button type="button" class="sf-vin-scan-back" t-on-click="onCloseVinScanner" aria-label="Back">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
                </button>
                <span class="sf-vin-scan-title">Scan VIN/Serial #</span>
            </div>
            <div class="sf-vin-scan-video-wrap">
                <video t-ref="vinVideoEl" class="sf-vin-scan-video" autoplay="autoplay" playsinline="playsinline" muted="muted"></video>
                <div class="sf-vin-scan-frame">
                    <span class="sf-vin-scan-line"></span>
                </div>
            </div>
            <div class="sf-vin-scan-footer">
                <button type="button" class="sf-vin-scan-torch" t-att-class="state.vinTorchOn ? 'sf-vin-scan-torch-on' : ''" t-on-click="onToggleVinTorch" aria-label="Toggle flashlight">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 3 14h7l-1 8 10-12h-7l1-8z"/></svg>
                </button>
            </div>
        </div>
    </t>

    <t t-if="state.showAssignedUsersSheet">
        <div class="sf-dd-backdrop sf-mob-only" t-on-click="onCloseAssignedUsersSheet"/>
        <div class="sf-mob-settings-sheet sf-mob-info-sheet sf-mob-only">
            <div class="sf-dd-handle-wrap" t-on-click="onCloseAssignedUsersSheet"><div class="sf-dd-handle"/></div>
            <div class="sf-mob-settings-title">Assigned Users</div>
            <div class="sf-mob-info-sheet-text">Assign users by logging into our web app at <strong>simplyfleet.app</strong></div>
        </div>
    </t>

    <t t-if="state.showLinkedEquipmentSheet">
        <div class="sf-dd-backdrop sf-mob-only" t-on-click="onCloseLinkedEquipmentSheet"/>
        <div class="sf-mob-settings-sheet sf-mob-info-sheet sf-mob-only">
            <div class="sf-dd-handle-wrap" t-on-click="onCloseLinkedEquipmentSheet"><div class="sf-dd-handle"/></div>
            <div class="sf-mob-settings-title">Linked Small Equipment</div>
            <t t-if="state.linkedEquipment.length">
                <div class="sf-mob-equip-list">
                    <t t-foreach="state.linkedEquipment" t-as="eq" t-key="eq.id">
                        <div class="sf-mob-equip-row">
                            <span class="sf-mob-equip-avatar">
                                <t t-if="eq.image_1920">
                                    <img t-att-src="'data:image/png;base64,' + eq.image_1920"/>
                                </t>
                                <t t-else="">
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="7" width="15" height="10" rx="1"/><path d="M16 10h4l3 3v4h-7z"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/></svg>
                                </t>
                            </span>
                            <span class="sf-mob-equip-text">
                                <span class="sf-mob-equip-name"><t t-esc="eq.name"/></span>
                                <span class="sf-mob-equip-sub"><t t-esc="this.equipmentSubtext(eq)"/></span>
                            </span>
                        </div>
                    </t>
                </div>
            </t>
            <div class="sf-mob-info-sheet-text">Link equipment by logging into our web app at <strong>simplyfleet.app</strong></div>
        </div>
    </t>

    <t t-if="state.showAddSpecSheet">
        <div class="sf-confirm-overlay" t-on-click="onCloseAddSpecSheet">
            <div class="sf-mob-add-spec-modal" t-on-click.stop="() => {}">
                <div class="sf-dd-handle-wrap" t-on-click="onCloseAddSpecSheet"><div class="sf-dd-handle"/></div>
                <div class="sf-mob-settings-title">Additional Specifications</div>
                <t t-if="state.form.customSpecs.length">
                    <div class="sf-mob-add-spec-fields sf-mob-existing-spec-header">
                        <span class="sf-mob-existing-spec-label">Detail Title</span>
                        <span class="sf-mob-existing-spec-label">Detail</span>
                    </div>
                    <t t-foreach="state.form.customSpecs" t-as="cs" t-key="cs.key">
                        <div class="sf-mob-existing-spec-row">
                            <div class="sf-mob-existing-spec-value"><t t-esc="cs.name"/></div>
                            <div class="sf-mob-existing-spec-value"><t t-esc="cs.value"/></div>
                            <button type="button" class="sf-mob-existing-spec-remove" t-on-click="() => this.onRemoveCustomSpec(cs)">&#10005;</button>
                        </div>
                    </t>
                </t>
                <div class="sf-mob-add-spec-sub">Add New Specification</div>
                <div class="sf-mob-add-spec-fields">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Detail Title</label>
                        <input class="sf-form-input" type="text" placeholder="Detail Title" t-att-value="state.newSpecTitle" t-on-input="(ev) => this.state.newSpecTitle = ev.target.value"/>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Detail</label>
                        <input class="sf-form-input" type="text" placeholder="Detail" t-att-value="state.newSpecDetail" t-on-input="(ev) => this.state.newSpecDetail = ev.target.value"/>
                    </div>
                </div>
                <button type="button" class="sf-mob-add-specs-btn" t-att-disabled="!state.newSpecTitle.trim()" t-on-click="onSaveNewSpec">Save Specification</button>
            </div>
        </div>
    </t>
</div>`;

    /* Models offered for the chosen Make (all models when no Make is set). */
    get modelOptionList() {
        const brand = (this.state.form.brand || "").trim().toLowerCase();
        const seen = new Set();
        const out = [];
        for (const m of this.state.vehicleModels) {
            if (brand && (m.brand || "").toLowerCase() !== brand) continue;
            const key = (m.name || "").toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({ id: m.id, name: m.name });
        }
        return out.sort((a, b) => a.name.localeCompare(b.name));
    }

    get makeOptions() {
        const vt = this.state.vehicleTypes.find(t => this.isSel(t.id, this.state.form.vehicle_type_id));
        const key = vt ? (vt.name || "").replace(/\s+/g, "").toLowerCase() : "";
        return MAKES_BY_VEHICLE_TYPE[key] || MAKE_OPTIONS;
    }

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        this.photoInputRef = useRef("photoInput");
        this.docFileInputRef = useRef("docFileInput");
        this.docFileInputCameraRef = useRef("docFileInputCamera");
        this.docFileInputGalleryRef = useRef("docFileInputGallery");
        this.vinVideoRef = useRef("vinVideoEl");
        this._vinStream = null;
        useEffect(
            () => {
                if (this.vinVideoRef.el && this._vinStream) {
                    this.vinVideoRef.el.srcObject = this._vinStream;
                }
            },
            () => [this.state.showVinScanner, this.vinVideoRef.el]
        );
        onWillUnmount(() => {
            if (this._vinStream) {
                this._vinStream.getTracks().forEach((t) => t.stop());
                this._vinStream = null;
            }
        });
        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap")) {
                this.state.dd.open = null;
            }
            const _sd = this.selectedDocument;
            if (_sd && _sd.reminder && !ev.target.closest(".sf-doc-recip-wrap")) _sd.reminder.showRecip = false;
            if (!ev.target.closest(".sf-mob-txn-toggle") && !ev.target.closest(".sf-mob-inline-panel")) {
                this.state.showVehicleTypeDropdown = false;
                this.state.showMakeDropdown = false;
                this.state.showModelDropdown = false;
                this.state.showFuelTypeDropdown = false;
                this.state.showPrimaryMeterDropdown = false;
            }
            if (!ev.target.closest(".sf-info-icon-wrap")) {
                this.state.statusTooltip = null;
            }
        });

        const params = (this.props.action && this.props.action.params) || {};
        this.state = useState({
            loading: true,
            resId: params.resId || false,
            activeTab: "details",
            attemptedSave: false,
            showOdoEdit: false,
            showVehicleTypeDropdown: false,
            showMakeDropdown: false,
            docNameDeleteId: null,
            showModelDropdown: false,
            vehicleModels: [],
            showFuelTypeDropdown: false,
            showPrimaryMeterDropdown: false,
            showAssignedUsersSheet: false,
            originalOdometer: 0,
            showOdoOverrideConfirm: false,
            canManage: false,
            isAdmin: false,
            showDeleteConfirm: false,
            showInactivateConfirm: false,
            showVinScanner: false,
            vinTorchOn: false,

            vehicleTypes: [],
            groups: [],
            users: [],
            documentNames: [],
            agents: [],
            agentForm: { open: false, name: "", phone: "", attempted: false },
            userSearchText: "",

            dd: { open: null, search: "" },
            statusTooltip: null,

            documents: [],
            selectedDocKey: "",
            linkedEquipment: [],
            showLinkedEquipmentSheet: false,
            showAddSpecSheet: false,
            mobDocDetailOpen: false,
            showDocUploadSheet: false,
            docImporting: false,
            docPreviewIndex: 0,
            docUploadMode: "replace",
            showDocDetailSheet: false,
            newSpecTitle: "",
            newSpecDetail: "",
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
                current_odometer: 0,
                fuel_type: "diesel",
                dual_fuel: false,
                fuel_type_secondary: "",
                has_def: false,
                fuel_tank_capacity: "",
                fuel_tank_capacity_secondary: "",
                purchase_price: "",
                primary_meter: "km",
                active: true,
                out_of_service: false,
                asset_condition: "",
                recommend_maintenance_schedule: false,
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
    onOpenAddSpecSheet() {
        this.state.newSpecTitle = "";
        this.state.newSpecDetail = "";
        this.state.showAddSpecSheet = true;
    }
    onCloseAddSpecSheet() { this.state.showAddSpecSheet = false; }
    onSaveNewSpec() {
        if (!this.state.newSpecTitle.trim()) return;
        this.state.form.customSpecs.push({ key: "cs" + (_specSeq++), name: this.state.newSpecTitle, value: this.state.newSpecDetail });
        this.state.showAddSpecSheet = false;
    }

    _newDocument() {
        return {
            key: "d" + (_docSeq++),
            id: false,
            document_name_id: "",
            document_name_label: "",
            agent_id: "",
            agent_label: "",
            agent_phone: "",
            available_to_driver: true,
            file_name: "",
            file_data: "",
            fileChanged: false,
            previewRotation: 0,
            updated_date: this._todayLocal(),
            customDetails: [],
            extraImages: [],
            reminder: { ...this._emptyReminder(), enabled: true },
            versions: [],
        };
    }
    /* The expiry reminder is mandatory for a new document, for any document that
       already has one, and for a document whose file was just changed. */
    isReminderLocked(doc) {
        return !!doc && (!doc.id || doc.reminder.loaded || doc.fileChanged);
    }
    _emptyReminder() {
        return {
            enabled: false, loaded: false, due_date: "", prevDue: "",
            renew_value: "", renew_unit: "days",
            notify_value: "", notify_unit: "days",
            user_ids: [], note: "", recipSearch: "", showRecip: false,
        };
    }
    _toDays(value, unit) {
        const n = parseInt(value) || 0;
        return n * ({ days: 1, weeks: 7, months: 30, years: 365 }[unit] || 1);
    }
    _fromDays(days) {
        const n = parseInt(days) || 0;
        if (!n) return { value: "", unit: "days" };
        if (n % 365 === 0) return { value: n / 365, unit: "years" };
        if (n % 30 === 0) return { value: n / 30, unit: "months" };
        if (n % 7 === 0) return { value: n / 7, unit: "weeks" };
        return { value: n, unit: "days" };
    }
    /* Earlier files of a document (kept whenever a file is replaced). */
    async _loadDocVersions(docIds) {
        if (!docIds.length) return;
        try {
            const vers = await this.orm.searchRead(
                "simply.fleet.document.version",
                [["document_id", "in", docIds]],
                ["document_id", "file_name", "replaced_on", "replaced_by_id"],
                { limit: 0, order: "id desc" }
            );
            this._applyDocVersions(vers, docIds);
        } catch (e) { /* versions are optional */ }
    }
    _applyDocVersions(vers, docIds) {
        try {
            for (const doc of this.state.documents) {
                if (!docIds.includes(doc.id)) continue;
                doc.versions = vers
                    .filter(v => v.document_id[0] === doc.id)
                    .map(v => ({
                        id: v.id,
                        file_name: v.file_name || "Earlier file",
                        replaced_on: (v.replaced_on || "").slice(0, 10),
                        replaced_by: Array.isArray(v.replaced_by_id) ? v.replaced_by_id[1] : "",
                    }));
            }
        } catch (e) { /* versions are optional */ }
    }
    async onViewDocVersion(v) {
        const [rec] = await this.orm.read("simply.fleet.document.version", [v.id], ["document_file"]);
        if (rec && rec.document_file) window.open(this._pdfBlobUrl(rec.document_file), "_blank");
    }
    async onDownloadDocVersion(v) {
        const [rec] = await this.orm.read("simply.fleet.document.version", [v.id], ["document_file"]);
        if (rec && rec.document_file) this._downloadPdf(rec.document_file, v.file_name);
    }
    _reminderSig(r) {
        return JSON.stringify([!!r.enabled, r.due_date || "", String(r.renew_value ?? ""), r.renew_unit, String(r.notify_value ?? ""), r.notify_unit,
            [...(r.user_ids || [])].sort(), r.note || ""]);
    }
    /* A saved document whose reminder was neither edited nor re-armed by a new
       file is left exactly as it is: it needs no recipients just to be saved
       along with the vehicle. */
    /* A newly chosen file must be confirmed as clearly readable. */
    _needsReadableTick(d) {
        return !!(d.fileChanged && d.file_data && !d.readableOk);
    }
    onToggleReadableOk(ev) {
        const doc = this.selectedDocument;
        if (doc) doc.readableOk = ev.target.checked;
    }
    _reminderUntouched(d) {
        return !!(d.id && d.reminder.loaded && !d.fileChanged && d.reminderSig && d.reminderSig === this._reminderSig(d.reminder));
    }
    async _loadDocReminders(docIds) {
        if (!docIds.length) return;
        try {
            const rems = await this.orm.searchRead(
                "simply.fleet.vehicle.renewal",
                [["document_id", "in", docIds]],
                ["document_id", "due_date", "recurring_interval_days", "notify_before_days", "notify_user_ids", "notify_email_note"],
                { limit: 0, context: { active_test: false } }
            );
            this._applyDocReminders(rems);
        } catch (e) { /* no access to renewals: documents still load */ }
    }
    _applyDocReminders(rems) {
        try {
            for (const r of rems) {
                const doc = this.state.documents.find(d => d.id === r.document_id[0]);
                if (!doc) continue;
                const renew = this._fromDays(r.recurring_interval_days);
                const notify = this._fromDays(r.notify_before_days);
                doc.reminder = {
                    ...this._emptyReminder(),
                    enabled: true, loaded: true, due_date: r.due_date || "",
                    renew_value: renew.value, renew_unit: renew.unit,
                    notify_value: notify.value, notify_unit: notify.unit,
                    user_ids: r.notify_user_ids || [], note: r.notify_email_note || "",
                };
                doc.reminderSig = this._reminderSig(doc.reminder);
            }
        } catch (e) { /* no access to renewals: documents still load */ }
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
        /* ONE request brings everything the form needs (see
           sf_vehicle_form_bootstrap). The heavy binaries - the vehicle photo and
           the documents' files - are NOT in it: they are fetched right after the
           form is on screen, so Edit opens straight away. */
        const resId = this.state.resId;
        const data = await this.orm.call("simply.fleet.vehicle", "sf_vehicle_form_bootstrap", [resId || false]);
        const vehicleRecs = data.vehicle ? [data.vehicle] : [];
        const docs = data.documents || [];
        const linkedEquipment = data.equipment || [];
        this.state.canManage = !!data.canManage;
        this.state.isAdmin = !!data.isAdmin;
        this.state.vehicleTypes = data.vehicleTypes;
        this.state.vehicleModels = data.vehicleModels || [];
        this.state.groups = data.groups;
        this.state.users = data.users;
        this.state.documentNames = data.documentNames;
        this.state.agents = data.agents || [];

        if (this.state.resId) {
            const [rec] = vehicleRecs;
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
                current_odometer: rec.current_odometer || 0,
                fuel_type: rec.fuel_type || "",
                dual_fuel: rec.dual_fuel || false,
                fuel_type_secondary: rec.fuel_type_secondary || "",
                has_def: rec.has_def || false,
                fuel_tank_capacity: rec.fuel_tank_capacity || "",
                fuel_tank_capacity_secondary: rec.fuel_tank_capacity_secondary || "",
                purchase_price: rec.purchase_price || "",
                primary_meter: rec.primary_meter || "km",
                active: rec.active !== false,
                out_of_service: rec.state === "maintenance",
                asset_condition: rec.asset_condition || "",
                recommend_maintenance_schedule: !!rec.recommend_maintenance_schedule,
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
            this.state.originalOdometer = rec.current_odometer || 0;

            const docIds = docs.map(d => d.id);
            const extraImageRecs = data.extraImages || [];
            this.state.documents = docs.map(d => ({
                key: "d" + (_docSeq++),
                id: d.id,
                document_name_id: Array.isArray(d.document_name_id) ? d.document_name_id[0] : "",
                document_name_label: Array.isArray(d.document_name_id) ? d.document_name_id[1] : "",
                available_to_driver: !!d.available_to_driver,
                agent_id: Array.isArray(d.agent_id) ? d.agent_id[0] : "",
                agent_label: Array.isArray(d.agent_id) ? d.agent_id[1] : "",
                agent_phone: (this.state.agents.find(a => Array.isArray(d.agent_id) && a.id === d.agent_id[0]) || {}).phone || "",
                file_name: d.file_name || "",
                file_data: "",
                filesLoaded: false,
                fileChanged: false,
                previewRotation: 0,
                updated_date: d.write_date ? d.write_date.slice(0, 10) : "",
                customDetails: this._parseDocDetails(d.custom_details),
                reminder: this._emptyReminder(),
                versions: [],
                extraImages: extraImageRecs
                    .filter(img => Array.isArray(img.document_id) && img.document_id[0] === d.id)
                    .map(img => ({
                        key: "di" + (_docImageSeq++),
                        id: img.id,
                        file_data: "",
                        file_name: img.file_name || "",
                        rotation: 0,
                        removed: false,
                    })),
            }));
            if (this.state.documents.length) this.state.selectedDocKey = this.state.documents[0].key;
            this._applyDocReminders(data.reminders || []);
            this._applyDocVersions(data.versions || [], docIds);
            this.state.linkedEquipment = linkedEquipment;
        }

        this.state.loading = false;
        /* Now that the form is showing: photos and the documents' files. */
        this._photoPromise = this._loadPhotos();
        const first = this.state.documents[0];
        if (first) this._ensureDocFiles(first).then(() => this._prefetchDocFiles());
    }

    async _loadPhotos() {
        if (!this.state.resId) return;
        try {
            const p = await this.orm.call("simply.fleet.vehicle", "sf_vehicle_photos", [this.state.resId]);
            if (!this.state.form.photoChangedByUser) {
                this.state.form.image_1920 = p.image_1920 || "";
                this.state.form.photoPreview = p.image_1920 ? ("data:image/png;base64," + p.image_1920) : "";
            }
            for (const eq of this.state.linkedEquipment) eq.image_1920 = p.equipment[eq.id] || "";
        } catch (e) { /* the form works without the photos */ }
    }

    /* Download a saved document's file and extra photos (once). */
    _ensureDocFiles(doc) {
        if (!doc || !doc.id || doc.filesLoaded) return Promise.resolve();
        if (doc._filesPromise) return doc._filesPromise;
        doc._filesPromise = (async () => {
            try {
                const imgIds = doc.extraImages.filter(i => i.id).map(i => i.id);
                const [[rec], imgs] = await Promise.all([
                    this.orm.read("simply.fleet.document", [doc.id], ["document_file"]),
                    imgIds.length ? this.orm.read("simply.fleet.document.image", imgIds, ["image"]) : Promise.resolve([]),
                ]);
                /* A file the user already replaced/removed while this was loading wins. */
                if (!doc.fileChanged) doc.file_data = (rec && rec.document_file) || "";
                for (const im of imgs) {
                    const e = doc.extraImages.find(x => x.id === im.id);
                    if (e && !e.file_data) e.file_data = im.image || "";
                }
                doc.filesLoaded = true;
            } catch (e) {
                doc._filesPromise = null;
            }
        })();
        return doc._filesPromise;
    }
    /* The other documents' files arrive quietly after the form is on screen. */
    async _prefetchDocFiles() {
        for (const doc of this.state.documents.slice()) {
            await this._ensureDocFiles(doc);
        }
    }

    isSel(id, formVal) { return String(id) === String(formVal); }
    onField(key, value) {
        this.state.form[key] = value;
        if (key === "active" && !value) this.state.form.out_of_service = false;
        // Dual fuel exists only for Petrol + CNG: Diesel can never be dual, and the second
        // fuel is always the counterpart of the primary one.
        const f = this.state.form;
        if (key === "fuel_type") {
            if (value !== "petrol" && value !== "cng") {
                f.dual_fuel = false;
                f.fuel_type_secondary = "";
                f.fuel_tank_capacity_secondary = "";
            } else if (f.dual_fuel) {
                f.fuel_type_secondary = value === "petrol" ? "cng" : "petrol";
            } else if (f.fuel_type_secondary === value) {
                f.fuel_type_secondary = "";
            }
        }
        if (key === "dual_fuel") {
            if (value && (f.fuel_type === "petrol" || f.fuel_type === "cng")) {
                f.fuel_type_secondary = f.fuel_type === "petrol" ? "cng" : "petrol";
            } else if (!value) {
                f.fuel_type_secondary = "";
                f.fuel_tank_capacity_secondary = "";
            }
        }
    }
    /* Scan VIN — opens a live camera view for the user to line up the
       VIN/barcode. No OCR/barcode-decoding library is wired up yet, so
       this doesn't auto-fill the field — it's a real camera feed (with
       working flashlight toggle where supported), not a placeholder. */
    async onClickScanVin() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            this.notification.add("Camera not available on this device", { type: "danger" });
            return;
        }
        try {
            this._vinStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: "environment" } },
                audio: false,
            });
        } catch (e) {
            this.notification.add("Camera access denied or unavailable", { type: "danger" });
            return;
        }
        this.state.vinTorchOn = false;
        this.state.showVinScanner = true;
    }
    onCloseVinScanner() {
        this.state.showVinScanner = false;
        if (this._vinStream) {
            this._vinStream.getTracks().forEach((t) => t.stop());
            this._vinStream = null;
        }
    }
    async onToggleVinTorch() {
        if (!this._vinStream) return;
        const track = this._vinStream.getVideoTracks()[0];
        const caps = track && track.getCapabilities ? track.getCapabilities() : {};
        if (!caps.torch) {
            this.notification.add("Flashlight not supported on this device", { type: "info" });
            return;
        }
        this.state.vinTorchOn = !this.state.vinTorchOn;
        try {
            await track.applyConstraints({ advanced: [{ torch: this.state.vinTorchOn }] });
        } catch (e) {
            this.state.vinTorchOn = !this.state.vinTorchOn;
        }
    }
    onToggleActiveMob(ev) {
        if (!ev.target.checked) {
            this.state.showInactivateConfirm = true;
            return;
        }
        this.onField('active', true);
    }
    onCancelInactivate() { this.state.showInactivateConfirm = false; }
    onConfirmInactivate() {
        this.state.showInactivateConfirm = false;
        this.onField('active', false);
    }
    onSelectTab(tab) { this.state.activeTab = tab; }

    /* ── Vehicle Details ─────────────────────────────────────── */
    get fuelTypeOptions() { return FUEL_TYPE_OPTIONS; }
    /* Secondary fuel of a dual-fuel vehicle: any fuel except the primary one. */
    /* Tank capacity unit: CNG is measured in kilograms, every other fuel in litres. */
    tankUnit(fuel) {
        return fuel === "cng" ? "kg" : "L";
    }
    fuelLabel(v) {
        const o = FUEL_TYPE_OPTIONS.find(x => x.value === v);
        return o ? o.label : "";
    }
    get dualFuelEligible() {
        return this.state.form.fuel_type === "petrol" || this.state.form.fuel_type === "cng";
    }
    get secondaryFuelTypeOptions() {
        // Only Petrol + CNG can be combined.
        const pair = { petrol: "cng", cng: "petrol" }[this.state.form.fuel_type];
        return FUEL_TYPE_OPTIONS.filter(o => o.value === pair);
    }
    get primaryMeterOptions() { return PRIMARY_METER_OPTIONS; }
    get desktopFuelTypeOptions() {
        const cur = this.state.form.fuel_type;
        if (!cur || DESKTOP_FUEL_TYPE_OPTIONS.some(o => o.value === cur)) {
            return DESKTOP_FUEL_TYPE_OPTIONS;
        }
        const extra = FUEL_TYPE_OPTIONS.find(o => o.value === cur) || { value: cur, label: cur };
        return [...DESKTOP_FUEL_TYPE_OPTIONS, extra];
    }
    get assetConditionOptions() { return ASSET_CONDITION_OPTIONS; }
    get selectedAssetCondition() {
        return ASSET_CONDITION_OPTIONS.find(o => o.value === this.state.form.asset_condition) || null;
    }
    onSelectAssetCondition(value) {
        this.state.form.asset_condition = value;
        this.state.dd.open = null;
    }
    onSelectVehicleTypeDd(id) {
        this.state.form.vehicle_type_id = id;
        this.state.dd.open = null;
    }
    get documentsTabLabel() {
        const n = this.state.documents.length;
        if (!n) return "Documents";
        return `${n} Document${n === 1 ? "" : "s"} Added`;
    }

    get currentOdometerDisplay() {
        const v = parseFloat(this.state.form.current_odometer) || 0;
        return v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " " + this.odometerUnit;
    }
    get odometerUnit() {
        return { km: "Km", miles: "Miles", hours: "Hours" }[this.state.form.primary_meter || "km"] || "Km";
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
            this.state.form.photoChangedByUser = true;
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

    get selectedVehicleTypeLabel() {
        if (!this.state.form.vehicle_type_id) return "Select Vehicle Type";
        const vt = this.state.vehicleTypes.find(vt => this.isSel(vt.id, this.state.form.vehicle_type_id));
        return vt ? vt.name : "Select Vehicle Type";
    }
    onToggleVehicleTypeDropdown() {
        this.state.showFuelTypeDropdown = false;
        this.state.showPrimaryMeterDropdown = false;
        this.state.showVehicleTypeDropdown = !this.state.showVehicleTypeDropdown;
    }
    onSelectVehicleType(id) {
        this.onField("vehicle_type_id", id);
        this.state.showVehicleTypeDropdown = false;
    }

    get mobileFuelTypeOptions() { return MOBILE_FUEL_TYPE_OPTIONS; }
    get selectedFuelTypeLabel() {
        const opt = MOBILE_FUEL_TYPE_OPTIONS.find(o => o.value === this.state.form.fuel_type)
            || FUEL_TYPE_OPTIONS.find(o => o.value === this.state.form.fuel_type);
        return opt ? opt.label : "Select Fuel Type";
    }
    onToggleFuelTypeDropdown() {
        this.state.showVehicleTypeDropdown = false;
        this.state.showPrimaryMeterDropdown = false;
        this.state.showFuelTypeDropdown = !this.state.showFuelTypeDropdown;
    }
    onSelectFuelType(value) {
        this.onField("fuel_type", value);
        this.state.showFuelTypeDropdown = false;
    }

    get selectedPrimaryMeterLabel() {
        const opt = PRIMARY_METER_OPTIONS.find(o => o.value === this.state.form.primary_meter);
        return opt ? opt.label : "Select Primary Meter";
    }
    onTogglePrimaryMeterDropdown() {
        this.state.showVehicleTypeDropdown = false;
        this.state.showFuelTypeDropdown = false;
        this.state.showPrimaryMeterDropdown = !this.state.showPrimaryMeterDropdown;
    }
    onSelectPrimaryMeter(value) {
        this.onField("primary_meter", value);
        this.state.showPrimaryMeterDropdown = false;
    }
    onOpenAssignedUsersSheet() { this.state.showAssignedUsersSheet = true; }
    onCloseAssignedUsersSheet() { this.state.showAssignedUsersSheet = false; }
    onOpenLinkedEquipmentSheet() { this.state.showLinkedEquipmentSheet = true; }
    onCloseLinkedEquipmentSheet() { this.state.showLinkedEquipmentSheet = false; }
    equipmentSubtext(eq) {
        const parts = [];
        if (Array.isArray(eq.equipment_type_id)) parts.push(eq.equipment_type_id[1]);
        if (eq.license_number) parts.push(eq.license_number);
        return parts.join(" • ");
    }
    onSelectGroup(id) {
        this.state.form.group_id = id;
        this.state.dd.open = null;
    }

    /* ── Generic creatable-dropdown helper (Group) ────────────────── */
    get ddListFor() {
        if (this.state.dd.open === "group") return this.state.groups;
        if (this.state.dd.open === "vtype") return this.state.vehicleTypes;
        if (this.state.dd.open === "make") return this.makeOptions.map(n => ({ id: n, name: n }));
        if (this.state.dd.open === "model") return this.modelOptionList;
        if (this.state.dd.open === "docname") {
            /* A name already used by another document of this vehicle is not offered
               again (a renewal updates that document); this document's own name stays. */
            const cur = this.selectedDocument;
            const taken = new Set(this.state.documents
                .filter(d => d !== cur && d.document_name_label)
                .map(d => d.document_name_label.trim().toLowerCase()));
            return this.state.documentNames.filter(n => !taken.has((n.name || "").trim().toLowerCase()));
        }
        if (this.state.dd.open === "agent") return this.state.agents;
        return [];
    }
    get filteredDdOptions() {
        const kw = (this.state.dd.search || "").toLowerCase().trim();
        let list = this.ddListFor;
        if (kw) list = list.filter(o => (o.name || "").toLowerCase().includes(kw) || (o.phone || "").toLowerCase().includes(kw));
        return list;
    }
    get canCreateDdOption() {
        const kw = (this.state.dd.search || "").trim();
        if (!kw) return false;
        const open = this.state.dd.open;
        if (open !== "agent" && ((open === "vtype" || open === "make" || open === "model" || open === "docname") ? !this.state.isAdmin : !this.state.canManage)) return false;
        /* A document name that exists but is hidden because this vehicle already has it must not be offered for creation either. */
        const all = open === "docname" ? this.state.documentNames : this.ddListFor;
        return !all.some(o => (o.name || "").toLowerCase() === kw.toLowerCase());
    }
    isPhoneOk(phone) {
        return (phone || "").replace(/\D/g, "").length >= 10;
    }
    get agentFormPhoneOk() {
        return this.isPhoneOk(this.state.agentForm.phone);
    }
    onAgentFormPhone(ev) {
        const clean = ev.target.value.replace(/[^0-9+\-\s()]/g, "");
        if (clean !== ev.target.value) ev.target.value = clean;
        this.state.agentForm.phone = clean;
    }
    onCancelAgentForm() {
        this.state.agentForm = { open: false, name: "", phone: "", attempted: false };
    }
    async onSaveAgentForm() {
        const f = this.state.agentForm;
        f.attempted = true;
        const name = (f.name || "").trim();
        if (!name || !this.isPhoneOk(f.phone)) return;
        try {
            const phone = f.phone.trim();
            const [id] = await this.orm.create("simply.fleet.document.agent", [{ name, phone }]);
            const agent = { id, name, phone };
            this.state.agents.push(agent);
            this.onSelectAgent(agent);
            this.onCancelAgentForm();
        } catch (e) {
            this.notification.add((e && e.data && e.data.message) || "Could not create the agent.", { type: "danger" });
        }
    }
    onSelectAgent(agent) {
        const doc = this.selectedDocument;
        if (doc) {
            doc.agent_id = agent.id;
            doc.agent_label = agent.name;
            doc.agent_phone = agent.phone || "";
        }
        this.state.dd.open = null;
    }
    onDocAgentPhone(ev) {
        const doc = this.selectedDocument;
        if (!doc) return;
        const clean = ev.target.value.replace(/[^0-9+\-\s()]/g, "");
        if (clean !== ev.target.value) ev.target.value = clean;
        doc.agent_phone = clean;
    }
    onSelectDocName(name) {
        const cur = this.selectedDocument;
        /* One document of each name per vehicle: a renewal replaces the file of
           the existing one (the old file is kept), it never adds a second. */
        const clash = cur && this.state.documents.find(d =>
            d !== cur && (d.document_name_label || "").trim().toLowerCase() === (name || "").trim().toLowerCase());
        if (clash) {
            this.notification.add(
                `${name} already exists for this vehicle. Open it and use "Update / Renew Document" to upload the new file; the old one is kept as a previous version.`,
                { type: "warning" });
            this.state.dd.open = null;
            return;
        }
        const prevName = cur ? cur.document_name_label : "";
        if (cur) cur.document_name_label = name;
        this.state.dd.open = null;
        /* A file already chosen must be what this name says it is. */
        if (cur && cur.fileChanged && cur.file_data) {
            this.orm.call("simply.fleet.document", "sf_check_document", [cur.file_data, this._docNameId(cur)])
                .then((problem) => {
                    if (problem) {
                        cur.document_name_label = prevName;
                        this.notification.add(problem, { type: "danger", sticky: true });
                    }
                }).catch(() => {});
        }
    }
    _docNameId(doc) {
        const n = (this.state.documentNames || []).find(x => x.name === doc.document_name_label);
        return n ? n.id : false;
    }
    onSelectModel(name) {
        this.onField("model", name);
        this.state.dd.open = null;
    }
    onToggleModelDropdown() {
        this.state.showVehicleTypeDropdown = false;
        this.state.showMakeDropdown = false;
        this.state.showFuelTypeDropdown = false;
        this.state.showPrimaryMeterDropdown = false;
        this.state.showModelDropdown = !this.state.showModelDropdown;
    }
    onSelectModelMobile(name) {
        this.onField("model", name);
        this.state.showModelDropdown = false;
    }
    onSelectMake(name) {
        this.onField("brand", name);
        this.state.dd.open = null;
    }
    onToggleMakeDropdown() {
        this.state.showVehicleTypeDropdown = false;
        this.state.showModelDropdown = false;
        this.state.showFuelTypeDropdown = false;
        this.state.showPrimaryMeterDropdown = false;
        this.state.showMakeDropdown = !this.state.showMakeDropdown;
    }
    onSelectMakeMobile(name) {
        this.onField("brand", name);
        this.state.showMakeDropdown = false;
    }
    onAskDeleteDocName(id) { this.state.docNameDeleteId = id; }
    onCancelDeleteDocName() { this.state.docNameDeleteId = null; }
    async onConfirmDeleteDocName(dn) {
        this.state.docNameDeleteId = null;
        // A name that documents still use can't be deleted; say how many.
        const used = await this.orm.searchCount(
            "simply.fleet.document", [["document_name_id", "=", dn.id]],
            { context: { active_test: false } }
        );
        const inForm = this.state.documents.filter(d => d.document_name_label === dn.name).length;
        if (used || inForm) {
            const n = Math.max(used, inForm);
            this.notification.add(`"${dn.name}" is used by ${n} document${n === 1 ? "" : "s"} and can't be deleted.`, { type: "warning" });
            return;
        }
        try {
            await this.orm.unlink("simply.fleet.document.name", [dn.id]);
        } catch (e) {
            this.notification.add((e && e.data && e.data.message) || "You are not allowed to delete a document name.", { type: "danger" });
            return;
        }
        this.state.documentNames = this.state.documentNames.filter(o => o.id !== dn.id);
        this.notification.add(`Deleted "${dn.name}".`, { type: "success" });
    }
    onToggleDd(kind) {
        this.state.docNameDeleteId = null;
        this.state.agentForm = { open: false, name: "", phone: "", attempted: false };
        this.state.dd.open = this.state.dd.open === kind ? null : kind;
        this.state.dd.search = "";
    }
    onToggleStatusTooltip(kind) {
        this.state.statusTooltip = this.state.statusTooltip === kind ? null : kind;
    }
    onDdSearchInput(ev) { this.state.dd.search = ev.target.value; }
    async onCreateDdOption(kind) {
        const name = (this.state.dd.search || "").trim();
        if (!name) return;
        if (kind === "agent") {
            // An agent needs a mobile number too: ask for both before creating.
            this.state.agentForm = { open: true, name, phone: "", attempted: false };
            return;
        }
        if (kind === "docname") {
            try {
                await this._resolveNamedRecord("simply.fleet.document.name", "documentNames", name);
            } catch (e) {
                this.notification.add((e && e.data && e.data.message) || "You are not allowed to create a document name.", { type: "danger" });
                return;
            }
            this.onSelectDocName(name);
            return;
        }
        if (kind === "make") {
            this.onSelectMake(name);
            return;
        }
        if (kind === "model") {
            try {
                const brand = (this.state.form.brand || "").trim();
                const [mId] = await this.orm.create("simply.fleet.vehicle.model", [{ name, brand: brand || false }]);
                this.state.vehicleModels.push({ id: mId, name, brand });
            } catch (e) {
                this.notification.add((e && e.data && e.data.message) || "You are not allowed to create a model.", { type: "danger" });
                return;
            }
            this.onSelectModel(name);
            return;
        }
        if (kind === "vtype") {
            /* Vehicle Type needs a unique code; derive one from the name
               and add a suffix only if it collides with an existing type. */
            const base = name.replace(/\s+/g, "_");
            const taken = new Set(this.state.vehicleTypes.map(t => (t.code || "").toLowerCase()));
            let code = base;
            for (let i = 2; taken.has(code.toLowerCase()); i++) code = `${base}_${i}`;
            let vtId;
            try {
                [vtId] = await this.orm.create("simply.fleet.vehicle.type", [{ name, code }]);
            } catch (e) {
                this.notification.add((e && e.data && e.data.message) || "You are not allowed to create a vehicle type.", { type: "danger" });
                return;
            }
            this.state.vehicleTypes.push({ id: vtId, name, code });
            this.onSelectVehicleTypeDd(vtId);
            return;
        }
        if (kind !== "group") return;
        let newId;
        try {
            [newId] = await this.orm.create("simply.fleet.vehicle.group", [{ name }]);
        } catch (e) {
            this.notification.add((e && e.data && e.data.message) || "You are not allowed to create a group.", { type: "danger" });
            return;
        }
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
    async onSelectDocument(key) {
        this.state.selectedDocKey = key;
        this.state.mobDocDetailOpen = true;
        this.state.docPreviewIndex = 0;
        const doc = this.selectedDocument;
        /* Its file must be here before the snapshot below is taken. */
        await this._ensureDocFiles(doc);
        /* Snapshot an already-saved document's fields on open, so that
           leaving via Back (instead of the navbar Save icon) can revert
           any edits instead of silently letting them ride along on the
           next unrelated Save. */
        this._docEditSnapshot = doc && doc.id ? { key: doc.key, data: JSON.parse(JSON.stringify(doc)) } : null;
    }
    onAddNewDocument() {
        const doc = this._newDocument();
        this.state.documents.push(doc);
        this.state.selectedDocKey = doc.key;
        this.state.mobDocDetailOpen = true;
        this.state.docPreviewIndex = 0;
        this._docEditSnapshot = null;
    }
    docCardDateDisplay(doc) {
        if (!doc || !doc.updated_date) return "-";
        const d = new Date(doc.updated_date + "T00:00:00");
        if (isNaN(d)) return "-";
        return `${d.getDate()} ${d.toLocaleDateString("en-US", { month: "short" })} ${d.getFullYear()}`;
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

    get isMobileView() {
        return window.innerWidth <= 767;
    }
    /* Mobile taps the dropzone → "Select action" sheet (Camera / Gallery /
       Files), matching the Fill-up form's Add Receipt pattern, instead of
       going straight to a native file picker. Desktop keeps the direct
       click-to-browse behavior. */
    onClickDocChangeZone() {
        this.state.docUploadMode = "replace";
        // PDF only: the camera / gallery options are gone, so go straight to the file picker.
        if (this.docFileInputRef.el) this.docFileInputRef.el.click();
    }
    /* Mobile preview's "+" icon — adds another photo alongside the
       existing one instead of replacing it (only meaningful once a
       primary file is already set; before that it behaves like Change). */
    onClickDocAddPhoto() {
        this.state.docUploadMode = "add";
        this.state.showDocUploadSheet = true;
    }
    onCloseDocUploadSheet() { this.state.showDocUploadSheet = false; }
    onClickDocTakePhoto() {
        this.state.showDocUploadSheet = false;
        if (this.docFileInputCameraRef.el) this.docFileInputCameraRef.el.click();
    }
    onClickDocChooseGallery() {
        this.state.showDocUploadSheet = false;
        if (this.docFileInputGalleryRef.el) this.docFileInputGalleryRef.el.click();
    }
    onClickDocUploadFile() {
        this.state.showDocUploadSheet = false;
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
    isPdfDoc(doc) {
        return !!doc && /\.pdf$/i.test(doc.file_name || "");
    }
    _pdfBlobUrl(b64) {
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        return URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    }
    _downloadPdf(b64, fileName) {
        const a = document.createElement("a");
        a.href = this._pdfBlobUrl(b64);
        a.download = /\.pdf$/i.test(fileName || "") ? fileName : ((fileName || "document") + ".pdf");
        document.body.appendChild(a);
        a.click();
        a.remove();
    }
    onViewDocPdf(ev) {
        if (ev) ev.stopPropagation();
        const doc = this.selectedDocument;
        if (!doc || !doc.file_data) return;
        window.open(this._pdfBlobUrl(doc.file_data), "_blank");
    }
    onDownloadDocPdf(ev) {
        if (ev) ev.stopPropagation();
        const doc = this.selectedDocument;
        if (doc && doc.file_data) this._downloadPdf(doc.file_data, doc.file_name);
    }
    _setDocFile(file) {
        const doc = this.selectedDocument;
        if (!doc) return;
        // PDF, or a photo (JPG / PNG): a photo is cleaned on the server (cut out of its
        // background, straightened, white A4 page) and saved as a PDF.
        const isPdf = /\.pdf$/i.test(file.name || "") && (!file.type || file.type === "application/pdf");
        const isPhoto = /\.(jpe?g|png|webp)$/i.test(file.name || "") && (!file.type || /^image\/(jpeg|png|webp)$/.test(file.type));
        if (!isPdf && !isPhoto) {
            this.notification.add("Please upload a PDF, or a JPG / PNG photo of the document.", { type: "warning" });
            return;
        }
        this.state.docImporting = true;
        const reader = new FileReader();
        reader.onload = async () => {
            let base64 = reader.result.split(",")[1];
            /* One server step: clean the photo into a white A4 PDF, refuse a file that is too small or
               blurry, and refuse a file that is not what its document name says. */
            let res = null;
            const closeWait = this.notification.add(
                isPdf ? "Checking the document - please wait..."
                      : "Cleaning the photo - straightening it and making the background white. This can take up to 20 seconds, please wait...",
                { type: "info", sticky: true });
            try { res = await this.orm.call("simply.fleet.document", "sf_prepare_document", [base64, file.name, this._docNameId(doc)]); } catch (e) { res = null; }
            if (typeof closeWait === "function") closeWait();
            if (res && res.error) {
                this.state.docImporting = false;
                this.notification.add(res.error, { type: "danger", sticky: true });
                return;
            }
            if (res && res.file_data) {
                base64 = res.file_data;
                file = new File([new Blob([])], res.file_name, { type: "application/pdf" });
                if (!isPdf) this.notification.add("The photo was straightened, put on a white A4 page and saved as a PDF. Please check it below.", { type: "info" });
            } else if (!isPdf) {
                this.state.docImporting = false;
                this.notification.add("This photo could not be processed. Please upload a PDF.", { type: "danger", sticky: true });
                return;
            }
            if (this.state.docUploadMode === "add" && doc.file_data) {
                doc.extraImages.push({ key: "di" + (_docImageSeq++), id: false, file_data: base64, file_name: file.name, rotation: 0, removed: false });
                this.state.docPreviewIndex = doc.extraImages.filter(i => !i.removed).length;
            } else {
                if (doc.id && !doc.fileChanged) {
                    // A replaced file needs its own expiry date: ask for it again.
                    doc.reminder.prevDue = doc.reminder.due_date || "";
                    doc.reminder.enabled = true;
                    doc.reminder.due_date = "";
                }
                doc.file_name = file.name;
                doc.file_data = base64;
                doc.fileChanged = true;
                doc.readableOk = false;
                this.state.docPreviewIndex = 0;
            }
            doc.updated_date = this._todayLocal();
            this.state.docImporting = false;
            this.state.docUploadMode = "replace";
        };
        reader.onerror = () => { this.state.docImporting = false; };
        reader.readAsDataURL(file);
    }
    onClearDocFile(doc) {
        doc.file_name = "";
        doc.file_data = "";
        doc.fileChanged = true;
    }
    /* ── Multi-photo carousel (mobile) ────────────────────────── */
    get currentDocPhotoCount() {
        const doc = this.selectedDocument;
        if (!doc) return 0;
        return (doc.file_data ? 1 : 0) + doc.extraImages.filter(i => !i.removed).length;
    }
    get currentDocPhoto() {
        const doc = this.selectedDocument;
        if (!doc) return null;
        const idx = this.state.docPreviewIndex;
        const extras = doc.extraImages.filter(i => !i.removed);
        if (doc.file_data) {
            if (idx === 0) return { file_data: doc.file_data, rotation: doc.previewRotation || 0, isPrimary: true };
            const extra = extras[idx - 1];
            return extra ? { file_data: extra.file_data, rotation: extra.rotation || 0, isPrimary: false, ref: extra } : null;
        }
        const extra = extras[idx];
        return extra ? { file_data: extra.file_data, rotation: extra.rotation || 0, isPrimary: false, ref: extra } : null;
    }
    onDocPhotoPrev() {
        if (this.state.docPreviewIndex > 0) this.state.docPreviewIndex--;
    }
    onDocPhotoNext() {
        if (this.state.docPreviewIndex < this.currentDocPhotoCount - 1) this.state.docPreviewIndex++;
    }
    onRotateDocPreview(delta) {
        const photo = this.currentDocPhoto;
        const doc = this.selectedDocument;
        if (!photo || !doc) return;
        if (photo.isPrimary) {
            doc.previewRotation = ((doc.previewRotation || 0) + delta + 360) % 360;
        } else if (photo.ref) {
            photo.ref.rotation = ((photo.ref.rotation || 0) + delta + 360) % 360;
        }
    }
    async onShareDocFile() {
        const doc = this.selectedDocument;
        const photo = this.currentDocPhoto;
        if (!doc || !photo) return;
        try {
            const byteChars = atob(photo.file_data);
            const byteNumbers = new Array(byteChars.length);
            for (let i = 0; i < byteChars.length; i++) byteNumbers[i] = byteChars.charCodeAt(i);
            const file = new File([new Uint8Array(byteNumbers)], doc.file_name || "document", { type: "image/png" });
            if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
                await navigator.share({ files: [file] });
            } else {
                this.notification.add("Sharing not supported on this device", { type: "info" });
            }
        } catch (e) {
            this.notification.add("Unable to share this file", { type: "danger" });
        }
    }
    onOpenDocDetailSheet() { this.state.showDocDetailSheet = true; }
    get canAddMoreDocDetails() {
        const doc = this.selectedDocument;
        if (!doc || !doc.customDetails.length) return true;
        const last = doc.customDetails[doc.customDetails.length - 1];
        return !!(last.title || "").trim();
    }
    onCloseDocDetailSheet() { this.state.showDocDetailSheet = false; }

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
    async onConfirmDeleteDoc() {
        const doc = this.selectedDocument;
        if (!doc) return;
        if (doc.id) {
            try {
                await this.orm.unlink("simply.fleet.document", [doc.id]);
            } catch (e) {
                this.notification.add("Failed to delete document", { type: "danger" });
                return;
            }
        }
        const idx = this.state.documents.findIndex(d => d.key === doc.key);
        if (idx !== -1) this.state.documents.splice(idx, 1);
        this.state.selectedDocKey = this.state.documents.length ? this.state.documents[0].key : "";
        this.state.mobDocDetailOpen = false;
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
            await this._saveOneDocument(d, vehicleId);
        }
        if (this.state.deletedDocumentIds.length) {
            await this.orm.unlink("simply.fleet.document", this.state.deletedDocumentIds);
            this.state.deletedDocumentIds = [];
        }
    }
    async _saveOneDocument(d, vehicleId) {
        await this._saveAgentPhone(d);
        const documentNameId = await this._resolveNamedRecord("simply.fleet.document.name", "documentNames", d.document_name_label);
        const vals = {
            document_name_id: documentNameId,
            available_to_driver: !!d.available_to_driver,
            agent_id: d.agent_id || false,
            custom_details: JSON.stringify(d.customDetails.filter(cd => cd.title || cd.value).map(cd => ({ title: cd.title, value: cd.value }))),
        };
        if (d.fileChanged) {
            vals.document_file = d.file_data;
            vals.file_name = d.file_name;
        }
        if (d.reminder && d.reminder.enabled && d.reminder.due_date) vals.expiry_date = d.reminder.due_date;
        if (d.id) {
            const replacing = !!d.fileChanged;
            await this.orm.write("simply.fleet.document", [d.id], vals);
            if (replacing) await this._loadDocVersions([d.id]);
        } else {
            vals.vehicle_id = vehicleId;
            const [newId] = await this.orm.create("simply.fleet.document", [vals]);
            d.id = newId;
        }
        d.fileChanged = false;
        await this._saveDocExtraImages(d);
        await this._saveDocReminder(d);
    }
    /* The phone number belongs to the agent, so changing it here updates the
       agent for every document that uses them. */
    async _saveAgentPhone(d) {
        if (!d.agent_id) return;
        const agent = this.state.agents.find(a => a.id === d.agent_id);
        if (!agent) return;
        const phone = (d.agent_phone || "").trim();
        if ((agent.phone || "") === phone) return;
        await this.orm.write("simply.fleet.document.agent", [agent.id], { phone: phone || false });
        agent.phone = phone || false;
    }
    /* The document's expiry reminder is stored as a Vehicle Renewal (linked to
       the document) so it also appears under Reminders > Vehicle Renewals. */
    async _saveDocReminder(d) {
        const r = d.reminder;
        if (!r || (!r.enabled && !r.loaded)) return;
        if (this._reminderUntouched(d)) return;
        await this.orm.call("simply.fleet.document", "sf_save_reminder", [[d.id], {
            enabled: r.enabled,
            due_date: r.due_date || false,
            renew_days: this._toDays(r.renew_value, r.renew_unit),
            notify_days: this._toDays(r.notify_value, r.notify_unit),
            user_ids: r.user_ids,
            note: r.note || false,
        }]);
        r.loaded = r.enabled;
        d.reminderSig = this._reminderSig(r);
    }
    get docReminderRecipients() {
        const doc = this.selectedDocument;
        const ids = (doc && doc.reminder.user_ids) || [];
        return this.state.users.filter(u => ids.includes(u.id));
    }
    get docReminderFilteredUsers() {
        const doc = this.selectedDocument;
        if (!doc) return [];
        const kw = (doc.reminder.recipSearch || "").toLowerCase().trim();
        return this.state.users.filter(u => !doc.reminder.user_ids.includes(u.id) && (!kw || (u.name || "").toLowerCase().includes(kw)));
    }
    onOpenDocRecipients() { if (this.selectedDocument) this.selectedDocument.reminder.showRecip = true; }
    onDocRecipientSearch(ev) {
        const doc = this.selectedDocument;
        if (!doc) return;
        doc.reminder.recipSearch = ev.target.value;
        doc.reminder.showRecip = true;
    }
    onAddDocRecipient(id) {
        const doc = this.selectedDocument;
        if (doc && !doc.reminder.user_ids.includes(id)) doc.reminder.user_ids.push(id);
        if (doc) doc.reminder.recipSearch = "";
    }
    onRemoveDocRecipient(id) {
        const doc = this.selectedDocument;
        if (doc) doc.reminder.user_ids = doc.reminder.user_ids.filter(x => x !== id);
    }
    /* Mobile "New Document" header Save — persists just this one document
       immediately (rather than waiting for the whole vehicle Save), then
       returns to the Docs list, matching the reference flow. Only shown
       once a name and file are present. Requires the vehicle itself to
       already be saved (has an id) since the document needs a
       vehicle_id; for a brand-new unsaved vehicle it just stages the
       document locally like before. */
    async onSaveDocumentMobile() {
        const doc = this.selectedDocument;
        if (!doc || !doc.document_name_label || !doc.file_name) return;
        if (this._needsReadableTick(doc)) {
            this.state.attemptedSave = true;
            this.notification.add("Tick the box to confirm every number and figure in the document is clearly readable.", { type: "warning" });
            return;
        }
        if (doc.agent_id && !this.isPhoneOk(doc.agent_phone)) {
            this.state.attemptedSave = true;
            this.notification.add("The agent needs a mobile number with at least 10 digits.", { type: "warning" });
            return;
        }
        if (doc.reminder.enabled && !doc.reminder.due_date) {
            this.state.attemptedSave = true;
            this.notification.add("Set the expiry date for this document's reminder.", { type: "warning" });
            return;
        }
        if (doc.reminder.enabled && !doc.reminder.user_ids.length) {
            this.state.attemptedSave = true;
            this.notification.add("Choose at least one user to send the reminder notification to.", { type: "warning" });
            return;
        }
        if (this.state.resId) {
            try {
                await this._saveOneDocument(doc, this.state.resId);
                this.notification.add("Document saved", { type: "success" });
            } catch (e) {
                this.notification.add("Failed to save document", { type: "danger" });
                return;
            }
        }
        this._docEditSnapshot = null;
        this.state.mobDocDetailOpen = false;
    }
    /* Back button on the mobile document detail/"New Document" screen —
       reached only when the user leaves WITHOUT tapping the navbar Save
       (Save exits straight to mobDocDetailOpen=false above, bypassing
       this). A brand-new document is discarded outright rather than left
       as a partial "Untitled Document" stub; an already-saved document
       has its fields reverted to the snapshot taken when it was opened,
       so edits never silently ride along on some later unrelated Save. */
    onCloseDocDetailMobile() {
        const doc = this.selectedDocument;
        if (doc && !doc.id) {
            const idx = this.state.documents.findIndex(d => d.key === doc.key);
            if (idx !== -1) this.state.documents.splice(idx, 1);
            this.state.selectedDocKey = this.state.documents.length ? this.state.documents[0].key : "";
        } else if (doc && this._docEditSnapshot && this._docEditSnapshot.key === doc.key) {
            Object.assign(doc, JSON.parse(JSON.stringify(this._docEditSnapshot.data)));
        }
        this._docEditSnapshot = null;
        this.state.mobDocDetailOpen = false;
    }
    async _saveDocExtraImages(d) {
        for (const img of d.extraImages) {
            if (img.removed) {
                if (img.id && this.state.isAdmin) await this.orm.unlink("simply.fleet.document.image", [img.id]);
                continue;
            }
            if (!img.id) {
                const [newId] = await this.orm.create("simply.fleet.document.image", [{
                    document_id: d.id,
                    image: img.file_data,
                    file_name: img.file_name,
                }]);
                img.id = newId;
            }
        }
        d.extraImages = d.extraImages.filter(img => !img.removed);
    }
    get hasDocumentsError() {
        if (!this.state.attemptedSave) return false;
        return this.state.documents.some(d => !d.document_name_label || !d.file_name || (d.reminder.enabled && !d.reminder.due_date) || (d.reminder.enabled && !d.reminder.user_ids.length && !this._reminderUntouched(d)) || (d.agent_id && !this.isPhoneOk(d.agent_phone)) || this._needsReadableTick(d));
    }

    /* ── Tab error indicators ─────────────────────────────────── */
    get hasDetailsError() {
        if (!this.state.attemptedSave) return false;
        return !this.state.form.name || !this.state.form.vehicle_type_id || !this.state.form.brand ||
            !this.state.form.model || !this.state.form.year || !this.state.form.fuel_type;
    }
    get hasSpecsError() {
        if (!this.state.attemptedSave) return false;
        return this.state.form.fuel_tank_capacity === "" ||
            (this.state.form.dual_fuel && !(this.state.form.fuel_tank_capacity_secondary || "").trim());
    }

    /* ── Save / Cancel ────────────────────────────────────────── */
    async onCancel() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_vehicles_shell" });
    }

    onOpenDeleteConfirm() { this.state.showDeleteConfirm = true; }
    onCloseDeleteConfirm() { this.state.showDeleteConfirm = false; }
    async onConfirmDeleteVehicle() {
        if (!this.state.resId) return;
        try {
            await this.orm.call("simply.fleet.vehicle", "sf_delete_vehicle", [[this.state.resId]]);
        } catch (e) {
            this.state.showDeleteConfirm = false;
            const msg = (e && e.data && e.data.message) || (e && e.message) || "The vehicle could not be deleted.";
            this.notification.add(msg, { type: "danger", sticky: true });
            return;
        }
        this.state.showDeleteConfirm = false;
        await this.onCancel();
    }

    async onSave() {
        /* The photo arrives just after the form opens: never save before it is
           here, or the stored photo would be overwritten with an empty one. */
        if (this._photoPromise) await this._photoPromise;
        this.state.attemptedSave = true;
        if (!this.state.form.name || !this.state.form.vehicle_type_id || !this.state.form.brand ||
            !this.state.form.model || !this.state.form.year || !this.state.form.fuel_type) {
            this.state.activeTab = "details";
            return;
        }
        if (this.state.form.fuel_tank_capacity === "") {
            this.state.activeTab = "specs";
            return;
        }
        if (this.state.form.dual_fuel && !(this.state.form.fuel_tank_capacity_secondary || "").trim()) {
            this.state.activeTab = "specs";
            return;
        }
        // A dual-fuel vehicle needs its second fuel, otherwise the Fill-up form cannot offer a choice.
        const _pair = { petrol: "cng", cng: "petrol" }[this.state.form.fuel_type];
        if (this.state.form.dual_fuel && this.state.form.fuel_type_secondary !== _pair) {
            this.state.activeTab = "details";
            this.notification.add("Dual fuel is only available for Petrol + CNG. Select the Secondary Fuel Type.", { type: "danger" });
            return;
        }
        const invalidDoc = this.state.documents.find(d => !d.document_name_label || !d.file_name || (d.reminder.enabled && !d.reminder.due_date) || (d.reminder.enabled && !d.reminder.user_ids.length && !this._reminderUntouched(d)) || (d.agent_id && !this.isPhoneOk(d.agent_phone)) || this._needsReadableTick(d));
        if (invalidDoc) {
            this.state.selectedDocKey = invalidDoc.key;
            this.state.activeTab = "documents";
            return;
        }

        const odoChanged = this.state.resId &&
            parseFloat(this.state.form.current_odometer || 0) !== this.state.originalOdometer;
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
            dual_fuel: f.dual_fuel || false,
            fuel_type_secondary: f.fuel_type_secondary || false,
            has_def: f.has_def || false,
            fuel_tank_capacity: parseFloat(f.fuel_tank_capacity),
            fuel_tank_capacity_secondary: f.dual_fuel ? String(parseFloat(f.fuel_tank_capacity_secondary)) : false,
            purchase_price: f.purchase_price !== "" ? parseFloat(f.purchase_price) : 0,
            primary_meter: f.primary_meter || "km",
            active: f.active,
            state: !f.active ? "inactive" : (f.out_of_service ? "maintenance" : "active"),
            asset_condition: f.asset_condition || false,
            recommend_maintenance_schedule: !!f.recommend_maintenance_schedule,
            image_1920: f.image_1920 || false,
            spec_width: f.spec_width || false,
            spec_height: f.spec_height || false,
            spec_length: f.spec_length || false,
            spec_weight: f.spec_weight || false,
            spec_cargo_volume: f.spec_cargo_volume || false,
            spec_max_payload: f.spec_max_payload || false,
            front_tire_info: f.front_tire_info || false,
            front_tire_psi: f.front_tire_psi !== "" ? parseFloat(f.front_tire_psi) : 0,
            rear_tire_info: f.rear_tire_info || false,
            rear_tire_psi: f.rear_tire_psi !== "" ? parseFloat(f.rear_tire_psi) : 0,
            fuel_quality: f.fuel_quality || false,
            oil: f.oil || false,
            oil_capacity: f.oil_capacity || false,
            custom_specs: JSON.stringify(f.customSpecs.filter(cs => cs.name || cs.value).map(cs => ({ name: cs.name, value: cs.value }))),
        };

        let resId = this.state.resId;
        const isNew = !resId;
        if (resId && parseFloat(f.current_odometer || 0) !== this.state.originalOdometer) {
            // Manual override competes with fuel-log/mileage readings by date; Starting Odo is untouched.
            vals.odometer_manual = parseFloat(f.current_odometer) || 0;
            vals.odometer_manual_date = new Date().toISOString().slice(0, 19).replace("T", " ");
        }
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
