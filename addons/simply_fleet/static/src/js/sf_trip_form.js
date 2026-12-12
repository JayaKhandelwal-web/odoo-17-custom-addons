/** @odoo-module **/

import { Component, useState, useRef, onWillStart, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Custom-styled Add/Edit Trip page (Simply Fleet reference look).
   Replaces the native ir.actions.act_window form for simply.fleet.trip
   create/edit. Mirrors sf_fillup_form.js's structure (previous-odometer
   lookup, attachment upload) plus a 4-tab layout (Trip Details / Trip
   Fill-ups / Trip Expenses / Trip Income) matching the reference app.
   Trip Expenses and Trip Income have no backing model in this codebase yet,
   so those two tabs are read-only placeholders — only Trip Details and
   Trip Fill-ups (read from the real simply.fleet.fuel.log records for this
   vehicle within the trip's time window) are functional. */

/* Vehicle status badge shown in the vehicle dropdown — driven by
   simply.fleet.vehicle.state, not the archive (active) flag. */
const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};

/* Fuel types offered here: Diesel, Petrol, CNG (the reference app only has Diesel and Gas/Petrol). */
const FUEL_TYPES = [
    { value: "diesel", label: "Diesel" },
    { value: "petrol", label: "Petrol" },
    { value: "cng", label: "CNG" },
];
const FUEL_TO_STATION = { diesel: "petrol_pump", petrol: "petrol_pump", cng: "petrol_pump" };

const SF_CAL_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function sfCalYearOptions(centerYear) {
    const years = [];
    for (let y = centerYear - 5; y <= centerYear + 10; y++) years.push(y);
    return years;
}

const NOTIFICATION_OPTIONS = [
    { value: "not_set", label: "Not Set" },
    { value: "15_min", label: "15 minutes before" },
    { value: "30_min", label: "30 minutes before" },
    { value: "1_hour", label: "1 hour before" },
    { value: "3_hour", label: "3 hours before" },
    { value: "6_hour", label: "6 hours before" },
    { value: "12_hour", label: "12 hours before" },
    { value: "1_day", label: "1 day before" },
];
const NOTIFICATION_MINUTES = {
    not_set: 0, at_time: 0, "15_min": 15, "30_min": 30, "1_hour": 60,
    "3_hour": 180, "6_hour": 360, "12_hour": 720, "1_day": 1440,
};

let _attachSeq = 1;
let _expenseLineSeq = 1;

class SfTripFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_trip_form_root">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Trip' : 'Add Trip'"/></span>
        </div>
        <div class="sf-hdr-right">
            <t t-if="state.resId and state.form.mode === 'schedule' and !state.startedFromScheduled">
                <button class="sf-cancel-btn sf-start-trip-btn" t-on-click="onStartTrip">Start Trip</button>
            </t>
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
        <div class="sf-card sf-form-card">
            <div class="sf-trip-mode-toggle" t-if="!state.resId">
                <button type="button" class="sf-trip-mode-btn" t-att-class="state.form.mode === 'log' ? 'sf-trip-mode-btn-active' : ''" t-on-click="() => this.onSetMode('log')">Log Trip</button>
                <button type="button" class="sf-trip-mode-btn" t-att-class="state.form.mode === 'schedule' ? 'sf-trip-mode-btn-active' : ''" t-on-click="() => this.onSetMode('schedule')">Schedule Trip</button>
            </div>
            <div class="sf-trip-tabs">
                <button type="button" class="sf-tab" t-att-class="state.activeTab === 'details' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('details')">
                    Trip Details
                    <t t-if="this.hasDetailsError()">
                        <i class="fa fa-exclamation-triangle sf-tab-error-icon" title="This tab has required or invalid fields"/>
                    </t>
                </button>
                <t t-if="state.form.vehicle_id and state.form.mode !== 'schedule'">
                    <button type="button" class="sf-tab" t-att-class="state.activeTab === 'fillups' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('fillups')">Trip Fill-ups (<t t-esc="state.fillups.length"/>)</button>
                    <button type="button" class="sf-tab" t-att-class="state.activeTab === 'expenses' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('expenses')">Trip Expenses (<t t-esc="state.expenses.length"/>)</button>
                    <button type="button" class="sf-tab" t-att-class="state.activeTab === 'income' ? 'sf-tab-active' : ''" t-on-click="() => this.onSelectTab('income')">Trip Income (<t t-esc="state.incomes.length"/>)</button>
                </t>
            </div>

            <div class="sf-trip-form-body">
            <t t-if="state.activeTab === 'details'">
            <t t-if="state.form.vehicle_id">
                <div class="sf-trip-asset-tripby-row">
                    <div class="sf-form-field sf-form-field-vehicle">
                        <label class="sf-form-label">Asset</label>
                        <div class="sf-dd-wrap">
                            <button type="button" class="sf-form-select sf-dd-toggle" t-att-disabled="isLockedScheduled" t-on-click="onToggleVehicleDropdown">
                                <span><t t-esc="selectedVehicle ? selectedVehicle.name : 'Search vehicles'"/></span>
                            </button>
                            <t t-if="state.showVehicleDropdown">
                                <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                    <div class="sf-dd-search">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                        <input type="text" t-att-value="state.vehicleSearchText" t-on-input="onVehicleSearchInput" placeholder="Search" autofocus="autofocus"/>
                                        <t t-if="state.vehicleSearchText">
                                            <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearVehicleSearch" aria-label="Clear search">&#10005;</button>
                                        </t>
                                    </div>
                                    <div class="sf-dd-list">
                                        <t t-foreach="filteredVehicles" t-as="v" t-key="v.id">
                                            <div class="sf-dd-item sf-dd-veh-item" t-att-class="this.isSel(v.id, state.form.vehicle_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleFromDropdown(v.id)">
                                                <div class="sf-dd-veh-info">
                                                    <div class="sf-dd-veh-name"><t t-esc="v.name"/></div>
                                                    <div class="sf-dd-veh-type"><t t-esc="v.type_name"/></div>
                                                </div>
                                                <span t-att-class="'sf-dd-status ' + this.vehicleStatusMeta(v).cls"><t t-esc="this.vehicleStatusMeta(v).label"/></span>
                                            </div>
                                        </t>
                                        <t t-if="filteredVehicles.length === 0">
                                            <div class="sf-dd-empty">No matches</div>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label"><t t-esc="state.form.mode === 'schedule' ? 'Assign to Driver' : 'Trip By'"/>
                            <span class="sf-info-icon-wrap" t-on-mouseenter="onInfoIconEnter" t-on-mouseleave="onInfoIconLeave">
                                <i class="fa fa-info-circle sf-info-icon"/>
                            </span>
                        </label>
                        <select class="sf-form-select" t-att-disabled="isLockedScheduled" t-on-change="(ev) => this.onField('driver_id', ev.target.value)">
                            <option value=""><t t-esc="state.form.mode === 'schedule' ? 'Select a Driver' : 'Select driver'"/></option>
                            <t t-foreach="state.drivers" t-as="d" t-key="d.id">
                                <option t-att-value="d.id" t-att-selected="this.isSel(d.id, state.form.driver_id)"><t t-esc="d.name"/></option>
                            </t>
                        </select>
                    </div>
                </div>
            </t>
            <t t-else="">
                <div class="sf-form-field sf-form-field-vehicle">
                    <label class="sf-form-label">Asset</label>
                    <div class="sf-dd-wrap">
                        <button type="button" class="sf-form-select sf-dd-toggle" t-on-click="onToggleVehicleDropdown">
                            <span><t t-esc="selectedVehicle ? selectedVehicle.name : 'Search vehicles'"/></span>
                        </button>
                        <t t-if="state.showVehicleDropdown">
                            <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                <div class="sf-dd-search">
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                    <input type="text" t-att-value="state.vehicleSearchText" t-on-input="onVehicleSearchInput" placeholder="Search" autofocus="autofocus"/>
                                    <t t-if="state.vehicleSearchText">
                                        <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearVehicleSearch" aria-label="Clear search">&#10005;</button>
                                    </t>
                                </div>
                                <div class="sf-dd-list">
                                    <t t-foreach="filteredVehicles" t-as="v" t-key="v.id">
                                        <div class="sf-dd-item sf-dd-veh-item" t-att-class="this.isSel(v.id, state.form.vehicle_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicleFromDropdown(v.id)">
                                            <div class="sf-dd-veh-info">
                                                <div class="sf-dd-veh-name"><t t-esc="v.name"/></div>
                                                <div class="sf-dd-veh-type"><t t-esc="v.type_name"/></div>
                                            </div>
                                            <span t-att-class="'sf-dd-status ' + this.vehicleStatusMeta(v).cls"><t t-esc="this.vehicleStatusMeta(v).label"/></span>
                                        </div>
                                    </t>
                                    <t t-if="filteredVehicles.length === 0">
                                        <div class="sf-dd-empty">No matches</div>
                                    </t>
                                </div>
                            </div>
                        </t>
                    </div>
                </div>
            </t>

            <t t-if="state.form.vehicle_id and state.form.mode !== 'schedule'">

                <div class="sf-form-grid sf-form-grid-3">
                    <div class="sf-form-2col-fields">
                        <div class="sf-form-field">
                            <label class="sf-form-label">Departure Date and Time</label>
                            <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.departure_datetime ? 'sf-input-invalid' : ''" type="datetime-local" t-att-value="state.form.departure_datetime" t-on-change="onDepartureChange"/>
                            <t t-if="state.attemptedSave and !state.form.departure_datetime">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Arrival Date and Time</label>
                            <input class="sf-form-input" t-att-class="isArrivalBeforeDeparture ? 'sf-input-invalid' : ''" type="datetime-local" t-att-value="state.form.arrival_datetime" t-on-change="(ev) => this.onField('arrival_datetime', ev.target.value)"/>
                            <t t-if="isArrivalBeforeDeparture">
                                <div class="sf-required-msg">Departure date cannot be greater than arrival date.</div>
                            </t>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Departure Location</label>
                            <input class="sf-form-input" type="text" placeholder="Departure Location" t-att-value="state.form.departure_location" t-on-input="(ev) => this.onField('departure_location', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Arrival Location</label>
                            <input class="sf-form-input" type="text" placeholder="Arrival Location" t-att-value="state.form.arrival_location" t-on-input="(ev) => this.onField('arrival_location', ev.target.value)"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Starting Odo</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.start_odo ? 'sf-input-invalid' : ''" type="number" placeholder="Starting Odo" t-att-value="state.form.start_odo" t-on-input="(ev) => this.onField('start_odo', ev.target.value)" t-on-change="onStartOdoChange"/>
                                <span class="sf-input-suffix">Km</span>
                            </div>
                            <t t-if="state.attemptedSave and !state.form.start_odo">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                            <t t-if="state.startOdoConflict">
                                <div class="sf-error-msg"><t t-esc="state.startOdoConflict"/></div>
                            </t>
                            <div class="sf-task-recurring-hint" style="margin-left:0;">
                                <t t-if="state.form.previous_odo">
                                    Last Odo: <t t-esc="state.form.previous_odo"/> Km
                                    <t t-if="state.form.previous_odo_date"> (Dt: <t t-esc="state.form.previous_odo_date"/>)</t>
                                </t>
                                <t t-else="">No previous trip recorded for this vehicle.</t>
                            </div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Ending Odo</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" t-att-class="(this.isEndingOdoUnusual() or this.isEndingOdoInvalid()) ? 'sf-input-invalid' : ''" type="number" placeholder="Ending Odo" t-att-value="state.form.end_odo" t-on-input="(ev) => this.onField('end_odo', ev.target.value)"/>
                                <span class="sf-input-suffix">Km</span>
                            </div>
                            <t t-if="this.isEndingOdoInvalid()">
                                <div class="sf-warning-msg">Ending Odo must be greater than Starting Odo</div>
                            </t>
                            <t t-if="this.isEndingOdoUnusual()">
                                <div class="sf-warning-msg">Unusually high odometer reading detected. Kindly validate for accuracy.</div>
                            </t>
                        </div>

                        <div class="sf-form-field-span2 sf-distance-hr"></div>
                        <div class="sf-form-field sf-distance-row-spacing">
                            <label class="sf-form-label">Distance Travelled</label>
                            <div class="sf-log-detail-value"><t t-esc="distanceDisplay"/></div>
                        </div>
                        <div class="sf-form-field sf-distance-row-spacing">
                            <label class="sf-form-label">Total Time</label>
                            <div class="sf-log-detail-value"><t t-esc="durationDisplay"/></div>
                        </div>

                        <div class="sf-form-field sf-form-field-span2">
                            <label class="sf-form-label">Average Speed
                                <span class="sf-info-icon-wrap" data-sf-tooltip="Average Speed is automatically calculated from the mobile app">
                                    <i class="fa fa-info-circle sf-info-icon"/>
                                </span>
                            </label>
                            <div class="sf-log-detail-value"><t t-esc="avgSpeedDisplay"/></div>
                        </div>

                        <div class="sf-form-field sf-form-field-span2">
                            <label class="sf-form-label">Comments</label>
                            <textarea class="sf-form-textarea" placeholder="Comments" t-on-input="(ev) => this.onField('notes', ev.target.value)"><t t-esc="state.form.notes"/></textarea>
                        </div>

                        <div class="sf-form-field sf-form-field-span2">
                            <div class="sf-attach-label-row">
                                <label class="sf-form-label">Attachments</label>
                                <t t-if="state.form.attachments.length">
                                    <span class="sf-attach-count-badge"><t t-esc="state.form.attachments.length"/></span>
                                </t>
                            </div>
                            <div class="sf-attach-dropzone"
                                 t-on-dragover.prevent="() => {}"
                                 t-on-drop.prevent="onAttachmentDrop"
                                 t-on-click="onClickAttachmentZone">
                                <span>Drag &amp; drop your files here <a class="sf-attach-browse-link" t-on-click.stop="onClickAttachmentZone">or click to select file</a></span>
                            </div>
                            <input type="file" multiple="multiple" class="sf-attach-file-input" t-ref="attachmentInput" t-on-change="onAttachmentFileChange" style="display:none;"/>
                            <t t-if="state.form.attachments.length">
                                <div class="sf-attach-list">
                                    <t t-foreach="state.form.attachments" t-as="att" t-key="att.key">
                                        <div class="sf-attach-item">
                                            <span class="sf-attach-item-name"><t t-esc="att.name"/></span>
                                            <span class="sf-attach-item-remove" t-on-click="() => this.onRemoveAttachment(att.key)">&#10005;</span>
                                        </div>
                                    </t>
                                </div>
                            </t>
                        </div>
                    </div>
                </div>
            </t>

            <t t-if="state.form.vehicle_id and state.form.mode === 'schedule'">
                <div class="sf-sched-form-fields">
                    <div class="sf-form-field sf-sched-field-span2 sf-sched-departure-field">
                        <label class="sf-form-label">Scheduled Departure</label>
                        <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.departure_datetime ? 'sf-input-invalid' : ''" type="datetime-local" t-att-value="state.form.departure_datetime" t-on-change="onDepartureChange"/>
                        <t t-if="state.attemptedSave and !state.form.departure_datetime">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>

                    <div class="sf-form-field">
                        <label class="sf-form-label">Departure Location</label>
                        <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.departure_location ? 'sf-input-invalid' : ''" type="text" placeholder="Departure Location" t-att-value="state.form.departure_location" t-on-input="(ev) => this.onField('departure_location', ev.target.value)"/>
                        <t t-if="state.attemptedSave and !state.form.departure_location">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Arrival Location</label>
                        <input class="sf-form-input" type="text" placeholder="Arrival Location" t-att-value="state.form.arrival_location" t-on-input="(ev) => this.onField('arrival_location', ev.target.value)"/>
                    </div>

                    <div class="sf-sched-field-span2 sf-distance-hr"></div>
                    <div class="sf-form-field sf-sched-field-span2 sf-distance-row-spacing">
                        <label class="sf-form-label">Driver Notifications</label>
                        <div class="sf-task-recurring-hint" style="margin-left:0;">Set when the driver should be notified about this scheduled trip</div>
                    </div>

                    <div class="sf-form-field">
                        <label class="sf-form-label">First Notification</label>
                        <select class="sf-form-select" t-on-change="(ev) => this.onFirstNotification(ev.target.value)">
                            <t t-foreach="notificationOptions" t-as="opt" t-key="opt.value">
                                <option t-att-value="opt.value" t-att-selected="opt.value === state.form.first_notification"><t t-esc="opt.label"/></option>
                            </t>
                        </select>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Second Notification</label>
                        <select class="sf-form-select" t-att-disabled="!state.form.driver_id" t-on-change="(ev) => this.onField('second_notification', ev.target.value)">
                            <t t-foreach="secondNotificationOptions" t-as="opt" t-key="opt.value">
                                <option t-att-value="opt.value" t-att-selected="opt.value === state.form.second_notification"><t t-esc="opt.label"/></option>
                            </t>
                        </select>
                    </div>

                    <div class="sf-form-field sf-sched-field-span2">
                        <label class="sf-form-label">Trip Instructions</label>
                        <textarea class="sf-form-textarea sf-sched-instructions-textarea" placeholder="Add any instructions for the driver (loading requirements, contact info, etc.)" t-on-input="(ev) => this.onField('trip_instructions', ev.target.value)"><t t-esc="state.form.trip_instructions"/></textarea>
                    </div>
                </div>
            </t>
            </t>

            <t t-if="state.activeTab === 'fillups'">
                <t t-if="state.fillups.length === 0">
                    <div class="sf-fillups-empty-row">
                        <span class="sf-empty-desc">No Fill-ups recorded during this trip</span>
                        <button type="button" class="sf-add-outline-btn" t-on-click="onAddFillup">Add</button>
                    </div>
                </t>
                <t t-else="">
                    <div class="sf-fillups-empty-row">
                        <span class="sf-empty-desc">Fill-ups recorded during this trip</span>
                        <button type="button" class="sf-add-outline-btn" t-on-click="onAddFillup">Add</button>
                    </div>
                    <div class="sf-table-wrapper">
                        <table class="sf-tbl">
                            <thead>
                                <tr class="sf-col-row">
                                    <th class="sf-th-date">Odo</th>
                                    <th class="sf-th-cost">Qty</th>
                                    <th class="sf-th-cost">Distance</th>
                                    <th class="sf-th-cost">Total Cost</th>
                                    <th class="sf-th-cost">Efficiency</th>
                                    <th class="sf-th-actions"></th>
                                </tr>
                            </thead>
                            <tbody>
                                <t t-foreach="state.fillups" t-as="f" t-key="f.id">
                                    <tr class="sf-row">
                                        <td class="sf-td-date"><t t-esc="f.odo_display"/></td>
                                        <td class="sf-td-cost"><t t-esc="f.quantity_display"/></td>
                                        <td class="sf-td-cost"><t t-esc="f.distance_display"/></td>
                                        <td class="sf-td-cost"><t t-esc="f.cost_display"/></td>
                                        <td class="sf-td-cost"><t t-esc="f.efficiency_display"/></td>
                                        <td class="sf-td-actions">
                                            <span class="sf-log-detail-icon-btn" title="Edit" t-on-click="() => this.onEditFillupRow(f.id)">
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                                            </span>
                                            <span class="sf-log-detail-icon-btn" title="Delete" t-on-click="() => this.onDeleteFillupRow(f.id)">
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                                            </span>
                                        </td>
                                    </tr>
                                </t>
                            </tbody>
                        </table>
                    </div>
                </t>
            </t>

            <t t-if="state.activeTab === 'expenses'">
                <t t-if="state.expenses.length === 0">
                    <div class="sf-fillups-empty-row">
                        <span class="sf-empty-desc">No Expenses recorded during this trip</span>
                        <button type="button" class="sf-add-outline-btn" t-on-click="onAddExpense">Add</button>
                    </div>
                </t>
                <t t-else="">
                    <div class="sf-fillups-empty-row">
                        <span class="sf-empty-desc">Expenses recorded during this trip</span>
                        <button type="button" class="sf-add-outline-btn" t-on-click="onAddExpense">Add</button>
                    </div>
                    <div class="sf-table-wrapper">
                        <table class="sf-tbl">
                            <thead>
                                <tr class="sf-col-row">
                                    <th class="sf-th-date">Date</th>
                                    <th class="sf-th-cost">Vendor</th>
                                    <th class="sf-th-cost">Odometer</th>
                                    <th class="sf-th-cost">Total</th>
                                    <th class="sf-th-actions"></th>
                                </tr>
                            </thead>
                            <tbody>
                                <t t-foreach="state.expenses" t-as="e" t-key="e.id">
                                    <tr class="sf-row">
                                        <td class="sf-td-date"><t t-esc="e.date_display"/></td>
                                        <td class="sf-td-cost"><t t-esc="e.vendor || '-'"/></td>
                                        <td class="sf-td-cost"><t t-esc="e.odo_display"/></td>
                                        <td class="sf-td-cost"><t t-esc="e.total_display"/></td>
                                        <td class="sf-td-actions">
                                            <span class="sf-log-detail-icon-btn" title="Edit" t-on-click="() => this.onEditExpenseRow(e.id)">
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                                            </span>
                                            <span class="sf-log-detail-icon-btn" title="Delete" t-on-click="() => this.onDeleteExpenseRow(e.id)">
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                                            </span>
                                        </td>
                                    </tr>
                                </t>
                            </tbody>
                        </table>
                    </div>
                </t>
            </t>

            <t t-if="state.activeTab === 'income'">
                <t t-if="state.incomes.length === 0">
                    <div class="sf-fillups-empty-row">
                        <span class="sf-empty-desc">No Income recorded during this trip</span>
                        <button type="button" class="sf-add-outline-btn" t-on-click="onAddIncome">Add</button>
                    </div>
                </t>
                <t t-else="">
                    <div class="sf-fillups-empty-row">
                        <span class="sf-empty-desc">Income recorded during this trip</span>
                        <button type="button" class="sf-add-outline-btn" t-on-click="onAddIncome">Add</button>
                    </div>
                    <div class="sf-table-wrapper">
                        <table class="sf-tbl">
                            <thead>
                                <tr class="sf-col-row">
                                    <th class="sf-th-date">Description</th>
                                    <th class="sf-th-cost">Billed To</th>
                                    <th class="sf-th-cost">Amount</th>
                                    <th class="sf-th-cost">Paid/Unpaid</th>
                                    <th class="sf-th-actions"></th>
                                </tr>
                            </thead>
                            <tbody>
                                <t t-foreach="state.incomes" t-as="inc" t-key="inc.id">
                                    <tr class="sf-row">
                                        <td class="sf-td-date"><t t-esc="inc.description || '-'"/></td>
                                        <td class="sf-td-cost"><t t-esc="inc.billed_to || '-'"/></td>
                                        <td class="sf-td-cost"><t t-esc="inc.amount_display"/></td>
                                        <td class="sf-td-cost"><t t-esc="inc.is_paid ? 'Paid' : 'Unpaid'"/></td>
                                        <td class="sf-td-actions">
                                            <span class="sf-log-detail-icon-btn" title="Edit" t-on-click="() => this.onEditIncomeRow(inc.id)">
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                                            </span>
                                            <span class="sf-log-detail-icon-btn" title="Delete" t-on-click="() => this.onDeleteIncomeRow(inc.id)">
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                                            </span>
                                        </td>
                                    </tr>
                                </t>
                            </tbody>
                        </table>
                    </div>
                </t>
            </t>
            </div>
        </div>
    </t>

    <t t-if="state.tooltipVisible">
        <div class="sf-sf-tooltip-fixed" t-att-style="tooltipStyle">
            This list contains all the users assigned to this vehicle + all the admins in the organization
        </div>
    </t>

    <t t-if="state.showFillupModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseFillupModal">
            <div class="sf-task-modal sf-fillup-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Add Fill-up</span>
                    <button class="sf-mf-close" t-on-click="onCloseFillupModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field sf-form-field-vehicle">
                        <label class="sf-form-label">Asset</label>
                        <input class="sf-form-input" type="text" readonly="readonly" t-att-value="selectedVehicle ? selectedVehicle.name : ''"/>
                    </div>

                    <div class="sf-fillup-modal-grid">
                        <div class="sf-fillup-modal-fields">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Date</label>
                                <div class="sf-cal-wrap">
                                    <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onToggleFillupDateCalendar">
                                        <span t-att-class="fillupDateValue ? '' : 'sf-cal-placeholder'"><t t-esc="fillupDateCalendarDisplay || 'Date'"/></span>
                                        <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                    </button>
                                    <t t-if="state.showFillupDateCalendar">
                                        <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                            <div class="sf-cal-header">
                                                <span class="sf-cal-title"><t t-esc="fillupDateCalendarLabel"/></span>
                                                <button type="button" class="sf-cal-nav" t-on-click="onFillupDateCalendarNextMonth">&#8250;</button>
                                            </div>
                                            <div class="sf-cal-dropdown-row">
                                                <select class="sf-cal-select" t-on-change="onFillupDateCalendarMonthSelect">
                                                    <t t-foreach="fillupDateCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                                        <option t-att-value="mo.value" t-att-selected="mo.value === state.fillupDateCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                                    </t>
                                                </select>
                                                <select class="sf-cal-select" t-on-change="onFillupDateCalendarYearSelect">
                                                    <t t-foreach="fillupDateCalendarYearOptions" t-as="yr" t-key="yr">
                                                        <option t-att-value="yr" t-att-selected="yr === state.fillupDateCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                                    </t>
                                                </select>
                                            </div>
                                            <div class="sf-cal-weekdays">
                                                <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                            </div>
                                            <div class="sf-cal-grid">
                                                <t t-foreach="fillupDateCalendarDays" t-as="c" t-key="c_index">
                                                    <button type="button"
                                                            t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === fillupDateValue ? ' sf-cal-day-selected' : '')"
                                                            t-att-disabled="c.muted"
                                                            t-on-click="() => this.onSelectFillupDate(c.iso)">
                                                        <t t-esc="c.day"/>
                                                    </button>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Time</label>
                                <input class="sf-form-input" type="time" t-att-value="fillupTimeValue" t-on-change="onFillupTimeChange"/>
                            </div>

                            <div class="sf-form-field">
                                <label class="sf-form-label">Odometer</label>
                                <div class="sf-input-suffix-wrap">
                                    <input class="sf-form-input" t-att-class="state.fillupAttemptedSave and !state.fillupForm.odometer ? 'sf-input-invalid' : ''" type="number" placeholder="Odometer" t-att-value="state.fillupForm.odometer" t-on-input="(ev) => this.onFillupField('odometer', ev.target.value)"/>
                                    <span class="sf-input-suffix">Km</span>
                                </div>
                                <div class="sf-task-recurring-hint" style="margin-left:0;">
                                    <t t-if="state.fillupForm.previous_odometer">
                                        Last Odo: <t t-esc="state.fillupForm.previous_odometer"/> Km
                                        <t t-if="state.fillupForm.previous_odometer_date"> (Dt: <t t-esc="state.fillupForm.previous_odometer_date"/>)</t>
                                    </t>
                                    <t t-else="">No previous fill-up recorded for this vehicle.</t>
                                </div>
                                <t t-if="fillupShowHighOdometerWarning">
                                    <div class="sf-required-msg">Unusually high odometer reading detected. Kindly validate for accuracy.</div>
                                </t>
                                <t t-if="fillupOdometerConflictMessage">
                                    <div class="sf-required-msg"><t t-esc="fillupOdometerConflictMessage"/></div>
                                </t>
                                <t t-if="state.fillupAttemptedSave and !state.fillupForm.odometer">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Quantity</label>
                                <div class="sf-input-suffix-wrap sf-input-suffix-wrap-select">
                                    <input class="sf-form-input" t-att-class="state.fillupAttemptedSave and !state.fillupForm.liters ? 'sf-input-invalid' : ''" type="number" placeholder="Quantity" t-att-value="state.fillupForm.liters" t-on-input="(ev) => this.onFillupField('liters', ev.target.value)"/>
                                    <select class="sf-qty-unit-select" t-on-change="(ev) => this.onFillupField('quantity_unit', ev.target.value)">
                                        <option value="gal_uk" t-att-selected="state.fillupForm.quantity_unit === 'gal_uk'">Gal (UK)</option>
                                        <option value="gal_us" t-att-selected="state.fillupForm.quantity_unit === 'gal_us'">Gal (US)</option>
                                        <option value="ltr" t-att-selected="state.fillupForm.quantity_unit === 'ltr'">Ltr</option>
                                    </select>
                                </div>
                                <t t-if="state.fillupAttemptedSave and !state.fillupForm.liters">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>

                            <div class="sf-form-field">
                                <label class="sf-form-label">Cost/unit Ltr</label>
                                <input class="sf-form-input" type="number" placeholder="Cost/unit Ltr" t-att-value="state.fillupForm.price_per_liter" t-on-input="(ev) => this.onFillupField('price_per_liter', ev.target.value)"/>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Total Cost</label>
                                <input class="sf-form-input" type="text" readonly="readonly" placeholder="Total Cost" t-att-value="fillupTotalAmountDisplay"/>
                            </div>

                            <div class="sf-form-field">
                                <label class="sf-form-label">Fuel Type</label>
                                <select class="sf-form-select" t-on-change="onFillupFuelTypeChange">
                                    <t t-foreach="fillupFuelTypes" t-as="ft" t-key="ft.value">
                                        <option t-att-value="ft.value" t-att-selected="ft.value === state.fillupForm.fuel_type"><t t-esc="ft.label"/></option>
                                    </t>
                                </select>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Octane</label>
                                <input class="sf-form-input" type="text" placeholder="Octane" t-att-value="state.fillupForm.octane" t-on-input="(ev) => this.onFillupField('octane', ev.target.value)"/>
                            </div>

                            <div class="sf-form-field">
                                <label class="sf-form-label">Fuel Brand</label>
                                <input class="sf-form-input" type="text" placeholder="Fuel Brand" t-att-value="state.fillupForm.fuel_brand" t-on-input="(ev) => this.onFillupField('fuel_brand', ev.target.value)"/>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Filling Station</label>
                                <input class="sf-form-input" type="text" placeholder="Filling Station" t-att-value="state.fillupForm.filling_station" t-on-input="(ev) => this.onFillupField('filling_station', ev.target.value)"/>
                            </div>

                            <div class="sf-form-field">
                                <label class="sf-form-label">Transaction Type</label>
                                <select class="sf-form-select" t-on-change="onFillupTransactionTypeChange">
                                    <t t-foreach="state.transactionTypes" t-as="tt" t-key="tt.id">
                                        <option t-att-value="tt.id" t-att-selected="this.isSel(tt.id, state.fillupForm.transaction_type_id)"><t t-esc="tt.name"/></option>
                                    </t>
                                </select>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label"><t t-esc="fillupCardNumberMeta.label"/></label>
                                <input class="sf-form-input" type="text" t-att-placeholder="fillupCardNumberMeta.placeholder" t-att-value="state.fillupForm.card_number" t-att-disabled="fillupCardNumberMeta.disabled" t-on-input="onFillupCardNumberInput"/>
                            </div>

                            <div class="sf-form-field">
                                <label class="sf-form-label">Filled By</label>
                                <input class="sf-form-input" type="text" readonly="readonly" t-att-value="selectedFillupDriver ? selectedFillupDriver.name : ''"/>
                                <t t-if="state.fillupAttemptedSave and !state.fillupForm.driver_id">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>

                            <div class="sf-form-field sf-form-field-span2">
                                <label class="sf-form-label">Comments</label>
                                <textarea class="sf-form-textarea" placeholder="Comments" t-on-input="(ev) => this.onFillupField('notes', ev.target.value)"><t t-esc="state.fillupForm.notes"/></textarea>
                            </div>

                            <div class="sf-form-field sf-form-field-span2">
                                <div class="sf-attach-label-row">
                                    <label class="sf-form-label">Attachments</label>
                                    <t t-if="state.fillupForm.attachments.length">
                                        <span class="sf-attach-count-badge"><t t-esc="state.fillupForm.attachments.length"/></span>
                                    </t>
                                </div>
                                <div class="sf-attach-dropzone"
                                     t-on-dragover.prevent="() => {}"
                                     t-on-drop.prevent="onFillupAttachmentDrop"
                                     t-on-click="onFillupClickAttachmentZone">
                                    <span>Drag &amp; drop your files here <a class="sf-attach-browse-link" t-on-click.stop="onFillupClickAttachmentZone">or click to select file</a></span>
                                </div>
                                <input type="file" multiple="multiple" class="sf-attach-file-input" t-ref="fillupAttachmentInput" t-on-change="onFillupAttachmentFileChange" style="display:none;"/>
                                <t t-if="state.fillupForm.attachments.length">
                                    <div class="sf-attach-list">
                                        <t t-foreach="state.fillupForm.attachments" t-as="att" t-key="att.key">
                                            <div class="sf-attach-item">
                                                <span class="sf-attach-item-name"><t t-esc="att.name"/></span>
                                                <span class="sf-attach-item-remove" t-on-click="() => this.onRemoveFillupAttachment(att.key)">&#10005;</span>
                                            </div>
                                        </t>
                                    </div>
                                </t>
                            </div>
                        </div>

                        <div class="sf-form-col">
                            <div class="sf-form-field">
                                <label class="sf-mf-checkbox-row2">
                                    <input type="checkbox" t-att-checked="state.fillupForm.fill_type === 'partial'" t-on-change="onFillupTogglePartialTank"/>
                                    Partial Tank
                                </label>
                                <div class="sf-task-recurring-hint">A partial tank fill-up is when the tank is not filled to the brim. The efficiency against this record will be shown as - until a full tank fill-up is performed.</div>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-mf-checkbox-row2">
                                    <input type="checkbox" t-att-checked="state.fillupForm.missed_previous_fillup" t-on-change="(ev) => this.onFillupField('missed_previous_fillup', ev.target.checked)"/>
                                    Missed Previous Fill Up
                                </label>
                                <div class="sf-task-recurring-hint">Select this option when you have missed recording one or more of your previous fill ups.</div>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-att-disabled="state.fillupSaving" t-on-click="onSaveFillup">Save</button>
                </div>
            </div>
        </div>
    </t>

    <t t-if="state.showDeleteFillupConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteFillupConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseDeleteFillupConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Are you sure you want to delete this fill-up record?
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteFillupConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteFillup">Yes</button>
                </div>
            </div>
        </div>
    </t>

    <t t-if="state.showExpenseModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseExpenseModal">
            <div class="sf-task-modal sf-fillup-modal sf-expense-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span><t t-esc="state.expenseResId ? 'Edit Expense' : 'Add Expense'"/></span>
                    <button class="sf-mf-close" t-on-click="onCloseExpenseModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-fillup-modal-grid">
                    <div class="sf-fillup-modal-fields">
                        <div class="sf-form-field">
                            <label class="sf-form-label">Asset</label>
                            <input class="sf-form-input" type="text" readonly="readonly" t-att-value="selectedVehicle ? selectedVehicle.name : ''"/>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Odometer</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" t-att-class="state.expenseAttemptedSave and !state.expenseForm.no_mileage and !state.expenseForm.odometer ? 'sf-input-invalid' : ''" type="number" placeholder="Odometer" t-att-disabled="state.expenseForm.no_mileage" t-att-value="state.expenseForm.odometer" t-on-input="(ev) => this.onExpenseField('odometer', ev.target.value)"/>
                                <span class="sf-input-suffix">Km</span>
                            </div>
                            <t t-if="!state.expenseForm.no_mileage">
                                <div class="sf-task-recurring-hint" style="margin-left:0;">
                                    <t t-if="state.expenseForm.previous_odometer">
                                        Last Odo: <t t-esc="state.expenseForm.previous_odometer"/> Km
                                        <t t-if="state.expenseForm.previous_odometer_date"> (Dt: <t t-esc="state.expenseForm.previous_odometer_date"/>)</t>
                                    </t>
                                    <t t-else="">No previous fill-up recorded for this vehicle.</t>
                                </div>
                            </t>
                            <t t-if="state.expenseAttemptedSave and !state.expenseForm.no_mileage and !state.expenseForm.odometer">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Date</label>
                            <div class="sf-cal-wrap">
                                <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onToggleExpenseDateCalendar2">
                                    <span t-att-class="expenseDateValue ? '' : 'sf-cal-placeholder'"><t t-esc="expenseDateCalendarDisplay2 || 'Date'"/></span>
                                    <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                </button>
                                <t t-if="state.showExpenseDateCalendar2">
                                    <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                        <div class="sf-cal-header">
                                            <span class="sf-cal-title"><t t-esc="expenseDateCalendarLabel2"/></span>
                                            <button type="button" class="sf-cal-nav" t-on-click="onExpenseDateCalendarNextMonth2">&#8250;</button>
                                        </div>
                                        <div class="sf-cal-dropdown-row">
                                            <select class="sf-cal-select" t-on-change="onExpenseDateCalendarMonthSelect2">
                                                <t t-foreach="expenseDateCalendarMonthOptions2" t-as="mo" t-key="mo.value">
                                                    <option t-att-value="mo.value" t-att-selected="mo.value === state.expenseDateCalendarMonth2.getMonth()"><t t-esc="mo.label"/></option>
                                                </t>
                                            </select>
                                            <select class="sf-cal-select" t-on-change="onExpenseDateCalendarYearSelect2">
                                                <t t-foreach="expenseDateCalendarYearOptions2" t-as="yr" t-key="yr">
                                                    <option t-att-value="yr" t-att-selected="yr === state.expenseDateCalendarMonth2.getFullYear()"><t t-esc="yr"/></option>
                                                </t>
                                            </select>
                                        </div>
                                        <div class="sf-cal-weekdays">
                                            <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                        </div>
                                        <div class="sf-cal-grid">
                                            <t t-foreach="expenseDateCalendarDays2" t-as="c" t-key="c_index">
                                                <button type="button"
                                                        t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === expenseDateValue ? ' sf-cal-day-selected' : '')"
                                                        t-att-disabled="c.muted"
                                                        t-on-click="() => this.onSelectExpenseDate2(c.iso)">
                                                    <t t-esc="c.day"/>
                                                </button>
                                            </t>
                                        </div>
                                    </div>
                                </t>
                            </div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Time</label>
                            <input class="sf-form-input" type="time" t-att-value="expenseTimeValue" t-on-change="onExpenseTimeChange"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Expense By</label>
                            <select class="sf-form-select" t-on-change="(ev) => this.onExpenseField('driver_id', ev.target.value)">
                                <option value="">Select...</option>
                                <t t-foreach="state.drivers" t-as="d" t-key="d.id">
                                    <option t-att-value="d.id" t-att-selected="this.isSel(d.id, state.expenseForm.driver_id)"><t t-esc="d.name"/></option>
                                </t>
                            </select>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Vendor</label>
                            <input class="sf-form-input" type="text" placeholder="Vendor" t-att-value="state.expenseForm.vendor" t-on-input="(ev) => this.onExpenseField('vendor', ev.target.value)"/>
                        </div>

                        <div class="sf-form-field sf-form-field-span2">
                            <label class="sf-form-label">Expenses</label>
                            <div class="sf-expense-lines-box">
                                <div class="sf-expense-lines-hdr">
                                    <span>Task Name</span>
                                    <span>Total (INR)</span>
                                </div>
                                <t t-foreach="state.expenseForm.lines" t-as="line" t-key="line.key">
                                    <div class="sf-expense-line-row">
                                        <span class="sf-expense-line-name"><t t-esc="line.task_name"/></span>
                                        <input class="sf-form-input" type="number" placeholder="0" t-att-value="line.total" t-on-input="(ev) => this.onExpenseLineField(line.key, 'total', ev.target.value)"/>
                                        <span class="sf-expense-line-remove" t-on-click="() => this.onRemoveExpenseLine(line.key)">&#10005;</span>
                                    </div>
                                </t>
                                <button type="button" class="sf-expense-add-line-btn" t-on-click="onOpenExpenseTaskPicker">
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                                    Add
                                </button>
                                <div class="sf-expense-lines-total">
                                    <span>Total</span>
                                    <span><t t-esc="expenseLinesTotal.toFixed(2)"/></span>
                                </div>
                            </div>
                            <t t-if="state.expenseAttemptedSave and state.expenseForm.lines.length === 0">
                                <div class="sf-required-msg">At least one expense task needs to be selected</div>
                            </t>
                        </div>

                        <div class="sf-form-field sf-form-field-span2">
                            <div class="sf-expense-totals-block">
                                <div class="sf-expense-totals-row">
                                    <label class="sf-form-label">Tax</label>
                                    <div class="sf-input-suffix-wrap">
                                        <input class="sf-form-input" type="number" placeholder="" t-att-value="state.expenseForm.tax" t-on-input="(ev) => this.onExpenseField('tax', ev.target.value)"/>
                                        <span class="sf-input-suffix">INR</span>
                                    </div>
                                </div>
                                <div class="sf-expense-totals-row">
                                    <label class="sf-form-label">Discount</label>
                                    <div class="sf-input-suffix-wrap">
                                        <input class="sf-form-input" type="number" placeholder="" t-att-value="state.expenseForm.discount" t-on-input="(ev) => this.onExpenseField('discount', ev.target.value)"/>
                                        <span class="sf-input-suffix">INR</span>
                                    </div>
                                </div>
                                <div class="sf-expense-totals-row sf-expense-grand-total">
                                    <span>Grand Total</span>
                                    <span><t t-esc="expenseGrandTotal.toFixed(2)"/></span>
                                </div>
                            </div>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Transaction Type</label>
                            <select class="sf-form-select" t-on-change="onExpenseTransactionTypeChange">
                                <t t-foreach="state.transactionTypes" t-as="tt" t-key="tt.id">
                                    <option t-att-value="tt.id" t-att-selected="this.isSel(tt.id, state.expenseForm.transaction_type_id)"><t t-esc="tt.name"/></option>
                                </t>
                            </select>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label"><t t-esc="expenseCardNumberMeta.label"/></label>
                            <input class="sf-form-input" type="text" t-att-placeholder="expenseCardNumberMeta.placeholder" t-att-value="state.expenseForm.card_number" t-att-disabled="expenseCardNumberMeta.disabled" t-on-input="onExpenseCardNumberInput"/>
                        </div>

                        <div class="sf-form-field sf-form-field-span2">
                            <label class="sf-form-label">Comments</label>
                            <textarea class="sf-form-textarea" placeholder="Comments" t-on-input="(ev) => this.onExpenseField('notes', ev.target.value)"><t t-esc="state.expenseForm.notes"/></textarea>
                        </div>

                        <div class="sf-form-field sf-form-field-span2">
                            <div class="sf-attach-label-row">
                                <label class="sf-form-label">Attachments</label>
                                <t t-if="state.expenseForm.attachments.length">
                                    <span class="sf-attach-count-badge"><t t-esc="state.expenseForm.attachments.length"/></span>
                                </t>
                            </div>
                            <div class="sf-attach-dropzone"
                                 t-on-dragover.prevent="() => {}"
                                 t-on-drop.prevent="onExpenseAttachmentDrop"
                                 t-on-click="onExpenseClickAttachmentZone">
                                <span>Drag &amp; drop your files here <a class="sf-attach-browse-link" t-on-click.stop="onExpenseClickAttachmentZone">or click to select file</a></span>
                            </div>
                            <input type="file" multiple="multiple" class="sf-attach-file-input" t-ref="expenseAttachmentInput" t-on-change="onExpenseAttachmentFileChange" style="display:none;"/>
                            <t t-if="state.expenseForm.attachments.length">
                                <div class="sf-attach-list">
                                    <t t-foreach="state.expenseForm.attachments" t-as="att" t-key="att.key">
                                        <div class="sf-attach-item">
                                            <span class="sf-attach-item-name"><t t-esc="att.name"/></span>
                                            <span class="sf-attach-item-remove" t-on-click="() => this.onRemoveExpenseAttachment(att.key)">&#10005;</span>
                                        </div>
                                    </t>
                                </div>
                            </t>
                        </div>
                    </div>

                    <div class="sf-form-col">
                        <div class="sf-form-field">
                            <label class="sf-mf-checkbox-row2">
                                <input type="checkbox" t-att-checked="state.expenseForm.no_mileage" t-on-change="(ev) => this.onExpenseField('no_mileage', ev.target.checked)"/>
                                I don't want to enter the mileage
                            </label>
                        </div>
                    </div>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-att-disabled="state.expenseSaving" t-on-click="onSaveExpense">Save</button>
                </div>
            </div>
        </div>
    </t>

    <t t-if="state.showExpenseTaskPicker">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseExpenseTaskPicker">
            <div class="sf-task-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span></span>
                    <button class="sf-mf-close" t-on-click="onCloseExpenseTaskPicker">&#10005;</button>
                </div>
                <div class="sf-task-picker-body">
                    <input class="sf-form-input" placeholder="Select or Create an Expense Task"
                           t-att-value="state.expenseTaskPickerSearch" t-on-input="(ev) => state.expenseTaskPickerSearch = ev.target.value"/>
                    <a class="sf-task-picker-create-row" t-on-click="onCreateNewExpenseTask">Create a new Expense Task</a>
                    <div class="sf-tpl-lib-list sf-task-picker-list">
                        <t t-if="filteredExpenseTasks.length === 0">
                            <div class="sf-tpl-lib-empty">No tasks found.</div>
                        </t>
                        <t t-foreach="filteredExpenseTasks" t-as="tk" t-key="tk.id">
                            <label class="sf-tpl-lib-item">
                                <input type="checkbox" t-att-checked="state.expenseTaskPickerSelected.includes(tk.id)" t-on-change="() => this.onToggleExpenseTaskPickerSelect(tk.id)"/>
                                <span><t t-esc="tk.name"/></span>
                            </label>
                        </t>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onConfirmExpenseTaskPicker">Ok</button>
                </div>
            </div>
        </div>
    </t>

    <t t-if="state.showAddExpenseTaskModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseAddExpenseTaskModal">
            <div class="sf-task-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Add Expense Task</span>
                    <button class="sf-mf-close" t-on-click="onCloseAddExpenseTaskModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Expense task name</label>
                        <input class="sf-form-input" t-att-class="state.expenseTaskAttemptedSave and !state.newExpenseTask.name ? 'sf-input-invalid' : ''" type="text" placeholder="Expense task name" t-att-value="state.newExpenseTask.name" t-on-input="(ev) => this.onNewExpenseTaskField('name', ev.target.value)"/>
                        <t t-if="state.expenseTaskAttemptedSave and !state.newExpenseTask.name">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Comments</label>
                        <input class="sf-form-input" type="text" placeholder="Comments" t-att-value="state.newExpenseTask.comments" t-on-input="(ev) => this.onNewExpenseTaskField('comments', ev.target.value)"/>
                    </div>

                    <label class="sf-mf-checkbox-row2">
                        <input type="checkbox" t-att-checked="state.newExpenseTask.is_recurring" t-on-change="(ev) => this.onNewExpenseTaskField('is_recurring', ev.target.checked)"/>
                        Recurring task
                    </label>
                    <div class="sf-task-recurring-hint">Recurring reminders can only be set for recurring expense tasks</div>

                    <label class="sf-mf-checkbox-row2">
                        <input type="checkbox" t-att-checked="state.newExpenseTask.apply_to_all" t-on-change="(ev) => this.onNewExpenseTaskField('apply_to_all', ev.target.checked)"/>
                        Apply to all assets
                    </label>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveNewExpenseTask">Save</button>
                </div>
            </div>
        </div>
    </t>

    <t t-if="state.showIncomeModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseIncomeModal">
            <div class="sf-task-modal sf-income-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span><t t-esc="state.incomeResId ? 'Edit Income' : 'Add Income'"/></span>
                    <button class="sf-mf-close" t-on-click="onCloseIncomeModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-income-modal-fields">
                        <div class="sf-form-field">
                            <label class="sf-form-label">Asset</label>
                            <input class="sf-form-input" type="text" readonly="readonly" t-att-value="selectedVehicle ? selectedVehicle.name : ''"/>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Date</label>
                            <div class="sf-cal-wrap">
                                <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onToggleIncomeDateCalendar">
                                    <span t-att-class="state.incomeForm.date ? '' : 'sf-cal-placeholder'"><t t-esc="incomeDateCalendarDisplay || 'Date'"/></span>
                                    <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                </button>
                                <t t-if="state.showIncomeDateCalendar">
                                    <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                        <div class="sf-cal-header">
                                            <span class="sf-cal-title"><t t-esc="incomeDateCalendarLabel"/></span>
                                            <button type="button" class="sf-cal-nav" t-on-click="onIncomeDateCalendarNextMonth">&#8250;</button>
                                        </div>
                                        <div class="sf-cal-dropdown-row">
                                            <select class="sf-cal-select" t-on-change="onIncomeDateCalendarMonthSelect">
                                                <t t-foreach="incomeDateCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                                    <option t-att-value="mo.value" t-att-selected="mo.value === state.incomeDateCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                                </t>
                                            </select>
                                            <select class="sf-cal-select" t-on-change="onIncomeDateCalendarYearSelect">
                                                <t t-foreach="incomeDateCalendarYearOptions" t-as="yr" t-key="yr">
                                                    <option t-att-value="yr" t-att-selected="yr === state.incomeDateCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                                </t>
                                            </select>
                                        </div>
                                        <div class="sf-cal-weekdays">
                                            <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                        </div>
                                        <div class="sf-cal-grid">
                                            <t t-foreach="incomeDateCalendarDays" t-as="c" t-key="c_index">
                                                <button type="button"
                                                        t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.incomeForm.date ? ' sf-cal-day-selected' : '')"
                                                        t-att-disabled="c.muted"
                                                        t-on-click="() => this.onSelectIncomeDate(c.iso)">
                                                    <t t-esc="c.day"/>
                                                </button>
                                            </t>
                                        </div>
                                    </div>
                                </t>
                            </div>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Invoice #</label>
                            <input class="sf-form-input" type="text" placeholder="Invoice #" t-att-value="state.incomeForm.invoice_number" t-on-input="(ev) => this.onIncomeField('invoice_number', ev.target.value)"/>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Billed To</label>
                            <input class="sf-form-input" type="text" placeholder="Billed To" t-att-value="state.incomeForm.billed_to" t-on-input="(ev) => this.onIncomeField('billed_to', ev.target.value)"/>
                        </div>

                        <div class="sf-form-field sf-form-field-span2">
                            <label class="sf-form-label">Description</label>
                            <input class="sf-form-input" t-att-class="state.incomeAttemptedSave and !state.incomeForm.description ? 'sf-input-invalid' : ''" type="text" placeholder="Description" t-att-value="state.incomeForm.description" t-on-input="(ev) => this.onIncomeField('description', ev.target.value)"/>
                            <t t-if="state.incomeAttemptedSave and !state.incomeForm.description">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Amount</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" type="number" placeholder="Amount" t-att-value="state.incomeForm.amount" t-on-input="(ev) => this.onIncomeField('amount', ev.target.value)"/>
                                <span class="sf-input-suffix">INR</span>
                            </div>
                        </div>
                        <div class="sf-form-field sf-income-paid-field">
                            <label class="sf-mf-checkbox-row2">
                                <input type="checkbox" t-att-checked="state.incomeForm.is_paid" t-on-change="(ev) => this.onIncomeField('is_paid', ev.target.checked)"/>
                                This income is paid
                            </label>
                        </div>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-att-disabled="state.incomeSaving" t-on-click="onSaveIncome">Save</button>
                </div>
            </div>
        </div>
    </t>

    <t t-if="state.showDeleteIncomeConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteIncomeConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseDeleteIncomeConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Are you sure you want to delete this income record?
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteIncomeConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteIncome">Yes</button>
                </div>
            </div>
        </div>
    </t>

    <t t-if="state.showDeleteExpenseConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteExpenseConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseDeleteExpenseConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Are you sure you want to delete this expense record?
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteExpenseConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteExpense">Yes</button>
                </div>
            </div>
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        this.user = useService("user");
        this.attachmentInputRef = useRef("attachmentInput");
        this.fillupAttachmentInputRef = useRef("fillupAttachmentInput");
        this.expenseAttachmentInputRef = useRef("expenseAttachmentInput");
        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap")) {
                this.state.showVehicleDropdown = false;
            }
            if (!ev.target.closest(".sf-cal-wrap")) {
                this.state.showFillupDateCalendar = false;
                this.state.showExpenseDateCalendar2 = false;
                this.state.showIncomeDateCalendar = false;
            }
        });

        const params = this.props.action && this.props.action.params || {};
        this.state = useState({
            loading: true,
            resId: params.resId || false,
            activeTab: "details",
            vehicles: [],
            drivers: [],
            fillups: [],
            showVehicleDropdown: false,
            vehicleSearchText: "",
            attemptedSave: false,
            startedFromScheduled: false,
            showFillupDateCalendar: false,
            fillupDateCalendarMonth: new Date(),
            showExpenseDateCalendar2: false,
            expenseDateCalendarMonth2: new Date(),
            showIncomeDateCalendar: false,
            incomeDateCalendarMonth: new Date(),
            startOdoConflict: null,
            tooltipVisible: false,
            tooltipTop: 0,
            tooltipLeft: 0,
            showFillupModal: false,
            fillupAttemptedSave: false,
            transactionTypes: [],
            fillupForm: this._blankFillupForm(),
            fillupResId: null,
            showDeleteFillupConfirm: false,
            deleteFillupId: null,
            fillupSaving: false,
            expenses: [],
            showExpenseModal: false,
            expenseAttemptedSave: false,
            expenseSaving: false,
            expenseForm: this._blankExpenseForm(),
            expenseResId: null,
            showDeleteExpenseConfirm: false,
            deleteExpenseId: null,
            serviceTasks: [],
            showExpenseTaskPicker: false,
            expenseTaskPickerSearch: "",
            expenseTaskPickerSelected: [],
            showAddExpenseTaskModal: false,
            expenseTaskAttemptedSave: false,
            newExpenseTask: { name: "", comments: "", is_recurring: false, apply_to_all: true },
            incomes: [],
            showIncomeModal: false,
            incomeAttemptedSave: false,
            incomeSaving: false,
            incomeForm: this._blankIncomeForm(),
            incomeResId: null,
            showDeleteIncomeConfirm: false,
            deleteIncomeId: null,
            form: {
                vehicle_id: "",
                mode: "log",
                status: "in_progress",
                departure_datetime: this._nowLocal(),
                departure_location: "",
                arrival_datetime: "",
                arrival_location: "",
                start_odo: "",
                end_odo: "",
                previous_odo: 0,
                previous_odo_date: "",
                driver_id: "",
                notes: "",
                attachments: [],
                first_notification: "not_set",
                second_notification: "not_set",
                trip_instructions: "",
            },
        });

        onWillStart(async () => { await this._load(); });
    }

    _nowLocal() {
        const d = new Date();
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        return d.toISOString().slice(0, 16);
    }

    async _load() {
        const [vehicles, drivers] = await Promise.all([
            this.orm.searchRead(
                "simply.fleet.vehicle",
                [],
                ["id", "name", "vehicle_type_id", "state"],
                { limit: 0, context: { active_test: false } }
            ),
            this.orm.searchRead(
                "hr.employee",
                ["|", ["job_title", "ilike", "driver"], ["user_id", "=", this.user.userId]],
                ["id", "name", "user_id"],
                { limit: 0 }
            ),
        ]);
        this.state.vehicles = vehicles.map(v => ({
            ...v,
            type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
        }));
        this.state.drivers = drivers;

        if (this.state.resId) {
            const [rec] = await this.orm.read("simply.fleet.trip", [this.state.resId], [
                "vehicle_id", "status", "departure_datetime", "departure_location",
                "arrival_datetime", "arrival_location", "start_odo", "end_odo",
                "driver_id", "notes", "attachment_ids",
                "first_notification", "second_notification", "trip_instructions",
            ]);
            Object.assign(this.state.form, {
                vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : "",
                mode: ["draft", "cancelled"].includes(rec.status) ? "schedule" : "log",
                status: rec.status || "draft",
                departure_datetime: rec.departure_datetime ? this._toLocalInput(rec.departure_datetime) : this.state.form.departure_datetime,
                departure_location: rec.departure_location || "",
                arrival_datetime: rec.arrival_datetime ? this._toLocalInput(rec.arrival_datetime) : "",
                arrival_location: rec.arrival_location || "",
                start_odo: rec.start_odo || "",
                end_odo: rec.end_odo || "",
                driver_id: Array.isArray(rec.driver_id) ? rec.driver_id[0] : "",
                notes: rec.notes || "",
                first_notification: rec.first_notification || "not_set",
                second_notification: rec.second_notification || "not_set",
                trip_instructions: rec.trip_instructions || "",
            });
            if (rec.attachment_ids && rec.attachment_ids.length) {
                const attRecs = await this.orm.read("ir.attachment", rec.attachment_ids, ["name"]);
                this.state.form.attachments = attRecs.map(a => ({
                    key: "a" + (_attachSeq++),
                    id: a.id,
                    name: a.name,
                    isNew: false,
                }));
            }
            await this._recomputePreviousOdo();
            await this._loadFillups();
            await this._loadExpenses();
            await this._loadIncomes();
        } else {
            /* Default "Trip By" to the current user's linked employee, matching
               the reference app showing the logged-in user pre-selected. */
            const me = drivers.find(d => Array.isArray(d.user_id) && d.user_id[0] === this.user.userId);
            if (me) this.state.form.driver_id = me.id;
        }

        this.state.loading = false;
    }

    /* datetime field comes back as "YYYY-MM-DD HH:MM:SS" (UTC); the
       datetime-local input needs "YYYY-MM-DDTHH:MM" in local time. */
    _toLocalInput(serverDatetime) {
        const d = new Date(serverDatetime.replace(" ", "T") + "Z");
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        return d.toISOString().slice(0, 16);
    }

    isSel(id, formVal) { return String(id) === String(formVal); }

    get selectedVehicle() {
        return this.state.vehicles.find(v => this.isSel(v.id, this.state.form.vehicle_id));
    }
    get isArrivalBeforeDeparture() {
        const dep = this.state.form.departure_datetime;
        const arr = this.state.form.arrival_datetime;
        if (!dep || !arr) return false;
        return new Date(arr) < new Date(dep);
    }

    get notificationOptions() {
        return NOTIFICATION_OPTIONS;
    }
    /* Second notification may only be earlier than the first one. */
    get secondNotificationOptions() {
        const first = NOTIFICATION_MINUTES[this.state.form.first_notification] || 0;
        return NOTIFICATION_OPTIONS.filter(o =>
            o.value === "not_set" || (first && NOTIFICATION_MINUTES[o.value] < first));
    }
    onFirstNotification(value) {
        this.state.form.first_notification = value;
        const first = NOTIFICATION_MINUTES[value] || 0;
        const second = NOTIFICATION_MINUTES[this.state.form.second_notification] || 0;
        if (!first || second >= first) this.state.form.second_notification = "not_set";
    }
    get isLockedScheduled() {
        return !!this.state.resId && this.state.form.mode === "schedule";
    }
    /* "Start Trip" on a scheduled trip turns the form into a Log Trip form
       for the same vehicle and driver (departure details are re-entered). */
    onStartTrip() {
        const f = this.state.form;
        f.mode = "log";
        f.status = "in_progress";
        f.departure_datetime = this._nowLocal();
        f.departure_location = "";
        f.arrival_datetime = "";
        f.arrival_location = "";
        this.state.startedFromScheduled = true;
        this.state.activeTab = "details";
    }
    get filteredVehicles() {
        const kw = (this.state.vehicleSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.vehicles;
        return this.state.vehicles.filter(v => (v.name || "").toLowerCase().includes(kw));
    }
    vehicleStatusMeta(v) { return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active; }

    onField(key, value) { this.state.form[key] = value; }

    onSelectTab(tab) { this.state.activeTab = tab; }

    /* "Log Trip" records a trip that's happening/already happened (defaults
       to Ongoing); "Schedule Trip" plans one ahead of time (defaults to
       Scheduled). */
    onSetMode(mode) {
        this.state.form.mode = mode;
        this.state.form.status = mode === "schedule" ? "draft" : "in_progress";
        if (mode === "schedule" && this.state.activeTab !== "details") {
            this.state.activeTab = "details";
        }
    }

    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleDropdown = !this.state.showVehicleDropdown;
        this.state.vehicleSearchText = "";
    }
    onVehicleSearchInput(ev) { this.state.vehicleSearchText = ev.target.value; }
    onClearVehicleSearch() { this.state.vehicleSearchText = ""; }

    onInfoIconEnter(ev) {
        const rect = ev.currentTarget.getBoundingClientRect();
        this.state.tooltipTop = rect.top;
        this.state.tooltipLeft = rect.left;
        this.state.tooltipVisible = true;
    }
    onInfoIconLeave() {
        this.state.tooltipVisible = false;
    }
    get tooltipStyle() {
        return "left:" + this.state.tooltipLeft + "px; bottom:" + (window.innerHeight - this.state.tooltipTop + 9) + "px;";
    }

    async onSelectVehicleFromDropdown(id) {
        this.state.form.vehicle_id = id;
        this.state.showVehicleDropdown = false;
        await this._recomputePreviousOdo();
    }

    async onDepartureChange(ev) {
        this.state.form.departure_datetime = ev.target.value;
        await this._recomputePreviousOdo();
    }

    /* Mirrors sf_fillup_form.js's _recomputePreviousOdometer: most recent
       prior trip for this vehicle (by departure time), used for the
       "Last Odo" hint next to Starting Odo. */
    async _recomputePreviousOdo() {
        if (!this.state.form.vehicle_id || !this.state.form.departure_datetime) {
            this.state.form.previous_odo = 0;
            this.state.form.previous_odo_date = "";
            return;
        }
        const serverDatetime = this.state.form.departure_datetime.replace("T", " ") + ":00";
        const domain = [
            ["vehicle_id", "=", parseInt(this.state.form.vehicle_id)],
            ["departure_datetime", "<", serverDatetime],
        ];
        if (this.state.resId) domain.push(["id", "!=", this.state.resId]);

        const prevTrips = await this.orm.searchRead(
            "simply.fleet.trip", domain, ["start_odo", "end_odo", "departure_datetime"],
            { order: "departure_datetime desc, id desc", limit: 1 }
        );
        if (prevTrips.length) {
            const p = prevTrips[0];
            this.state.form.previous_odo = p.end_odo || p.start_odo || 0;
            this.state.form.previous_odo_date = this._formatDate(p.departure_datetime);
        } else {
            this.state.form.previous_odo = 0;
            this.state.form.previous_odo_date = "";
        }
    }

    /* Loads fuel logs made for this vehicle within the trip's departure/
       arrival window, for the read-only Trip Fill-ups tab. */
    async _loadFillups() {
        const f = this.state.form;
        if (!f.vehicle_id || !f.departure_datetime) { this.state.fillups = []; return; }
        const domain = [
            ["vehicle_id", "=", parseInt(f.vehicle_id)],
            ["datetime", ">=", f.departure_datetime.replace("T", " ") + ":00"],
        ];
        if (f.arrival_datetime) domain.push(["datetime", "<=", f.arrival_datetime.replace("T", " ") + ":00"]);
        const records = await this.orm.searchRead(
            "simply.fleet.fuel.log", domain,
            ["datetime", "odometer", "liters", "total_amount", "currency_id", "distance_travelled", "mileage"],
            { order: "datetime asc", limit: 0 }
        );
        this.state.fillups = records.map(r => {
            const currencyName = Array.isArray(r.currency_id) ? r.currency_id[1] : "INR";
            return {
                ...r,
                date_display: this._formatDateTime(r.datetime),
                odo_display: r.odometer ? (Math.round(r.odometer).toLocaleString("en-IN") + " Km") : "-",
                quantity_display: r.liters ? (r.liters.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " Liters") : "-",
                distance_display: r.distance_travelled ? (r.distance_travelled.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " Km") : "-",
                cost_display: r.total_amount ? (r.total_amount.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " " + currencyName) : "-",
                efficiency_display: r.mileage ? (r.mileage.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " Km/l") : "-",
            };
        });
    }

    /* Get last odometer reading from fuel logs instead of trips */
    async _recomputePreviousOdo() {
        if (!this.state.form.vehicle_id || !this.state.form.departure_datetime) {
            this.state.form.previous_odo = 0;
            this.state.form.previous_odo_date = "";
            return;
        }
        const serverDatetime = this.state.form.departure_datetime.replace("T", " ") + ":00";
        const domain = [
            ["vehicle_id", "=", parseInt(this.state.form.vehicle_id)],
            ["datetime", "<", serverDatetime],
        ];

        const prevLogs = await this.orm.searchRead(
            "simply.fleet.fuel.log", domain, ["odometer", "datetime"],
            { order: "datetime desc, id desc", limit: 1 }
        );
        if (prevLogs.length) {
            const p = prevLogs[0];
            this.state.form.previous_odo = p.odometer || 0;
            this.state.form.previous_odo_date = this._formatDate(p.datetime);
        } else {
            this.state.form.previous_odo = 0;
            this.state.form.previous_odo_date = "";
        }
    }

    _formatDate(serverDatetime) {
        if (!serverDatetime) return "";
        const d = new Date(serverDatetime.replace(" ", "T") + "Z");
        if (isNaN(d)) return "";
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }
    _formatDateTime(serverDatetime) {
        if (!serverDatetime) return "-";
        const d = new Date(serverDatetime.replace(" ", "T") + "Z");
        if (isNaN(d)) return "-";
        const datePart = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
        const timePart = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
        return datePart + ", " + timePart;
    }

    /* ── Live-computed summary fields (distance / duration / speed) ──── */
    get distanceDisplay() {
        const start = parseFloat(this.state.form.start_odo) || 0;
        const end = parseFloat(this.state.form.end_odo) || 0;
        const dist = Math.max(end - start, 0);
        return dist.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 1 }) + " Km";
    }
    get durationHours() {
        const dep = this.state.form.departure_datetime;
        const arr = this.state.form.arrival_datetime;
        if (!dep || !arr) return 0;
        const d1 = new Date(dep);
        const d2 = new Date(arr);
        if (isNaN(d1) || isNaN(d2) || d2 <= d1) return 0;
        return (d2 - d1) / (1000 * 60 * 60);
    }
    get durationDisplay() {
        const hrs = this.durationHours;
        if (!hrs) return "-";
        const h = Math.floor(hrs);
        const m = Math.round((hrs - h) * 60);
        return (h ? h + "h " : "") + m + "m";
    }
    get avgSpeedDisplay() {
        const start = parseFloat(this.state.form.start_odo) || 0;
        const end = parseFloat(this.state.form.end_odo) || 0;
        const dist = Math.max(end - start, 0);
        const hrs = this.durationHours;
        const speed = hrs ? dist / hrs : 0;
        return speed.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 1 }) + " Km/hr";
    }

    onClickAttachmentZone() {
        if (this.attachmentInputRef.el) this.attachmentInputRef.el.click();
    }
    onAttachmentDrop(ev) {
        const files = ev.dataTransfer && ev.dataTransfer.files;
        if (files && files.length) this._addAttachmentFiles(files);
    }
    onAttachmentFileChange(ev) {
        const files = ev.target.files;
        if (files && files.length) this._addAttachmentFiles(files);
        ev.target.value = "";
    }
    _addAttachmentFiles(fileList) {
        Array.from(fileList).forEach(file => {
            const reader = new FileReader();
            reader.onload = () => {
                this.state.form.attachments.push({
                    key: "a" + (_attachSeq++),
                    id: false,
                    name: file.name,
                    data: reader.result,
                    isNew: true,
                });
            };
            reader.readAsDataURL(file);
        });
    }
    onRemoveAttachment(key) {
        const idx = this.state.form.attachments.findIndex(a => a.key === key);
        if (idx !== -1) this.state.form.attachments.splice(idx, 1);
    }

    async onCancel() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_trip_shell" });
    }

    _blankFillupForm() {
        return {
            vehicle_id: "",
            datetime: this._nowLocal(),
            station_type: "petrol_pump",
            filling_station: "",
            transaction_type_id: "",
            card_number: "",
            fuel_brand: "",
            octane: "",
            fuel_type: "diesel",
            fill_type: "full",
            missed_previous_fillup: false,
            liters: "",
            quantity_unit: "ltr",
            price_per_liter: "",
            driver_id: "",
            odometer: "",
            previous_odometer: 0,
            previous_odometer_date: "",
            previous_odometer_display: "",
            lastServiceOdometer: 0,
            lastServiceDisplay: "",
            is_odometer_replaced: false,
            notes: "",
            attachments: [],
        };
    }

    async _ensureTransactionTypesLoaded() {
        if (!this.state.transactionTypes.length) {
            this.state.transactionTypes = await this.orm.searchRead(
                "simply.fleet.transaction.type", [], ["id", "name"], { limit: 0 }
            );
        }
    }

    async onAddFillup() {
        this.state.fillupAttemptedSave = false;
        this.state.fillupSaving = false;
        this.state.fillupResId = null;
        this.state.fillupForm = this._blankFillupForm();
        this.state.fillupForm.vehicle_id = this.state.form.vehicle_id || "";
        this.state.fillupForm.odometer = this.state.form.end_odo || this.state.form.start_odo || "";
        await this._ensureTransactionTypesLoaded();
        const creditCard = this.state.transactionTypes.find(tt => (tt.name || "").toLowerCase() === "credit card");
        if (creditCard) this.state.fillupForm.transaction_type_id = creditCard.id;
        const me = this.state.drivers.find(d => Array.isArray(d.user_id) && d.user_id[0] === this.user.userId);
        if (me) this.state.fillupForm.driver_id = me.id;
        this.state.showFillupModal = true;
        await this._recomputeFillupPreviousOdometer();
    }

    async onEditFillupRow(id) {
        this.state.fillupAttemptedSave = false;
        this.state.fillupSaving = false;
        this.state.fillupResId = id;
        this.state.fillupForm = this._blankFillupForm();
        await this._ensureTransactionTypesLoaded();

        const [rec] = await this.orm.read("simply.fleet.fuel.log", [id], [
            "vehicle_id", "datetime", "station_type", "filling_station", "transaction_type_id",
            "card_number", "fuel_brand", "octane", "fuel_type", "fill_type", "missed_previous_fillup",
            "liters", "price_per_liter", "driver_id", "odometer", "is_odometer_replaced", "notes", "attachment_ids",
        ]);
        Object.assign(this.state.fillupForm, {
            vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : "",
            datetime: rec.datetime ? this._toLocalInput(rec.datetime) : this.state.fillupForm.datetime,
            station_type: rec.station_type || this.state.fillupForm.station_type,
            filling_station: rec.filling_station || "",
            transaction_type_id: Array.isArray(rec.transaction_type_id) ? rec.transaction_type_id[0] : "",
            card_number: rec.card_number || "",
            fuel_brand: rec.fuel_brand || "",
            octane: rec.octane || "",
            fuel_type: rec.fuel_type || "",
            fill_type: rec.fill_type || "full",
            missed_previous_fillup: rec.missed_previous_fillup || false,
            liters: rec.liters || "",
            quantity_unit: "ltr",
            price_per_liter: rec.price_per_liter || "",
            driver_id: Array.isArray(rec.driver_id) ? rec.driver_id[0] : "",
            odometer: rec.odometer || "",
            is_odometer_replaced: rec.is_odometer_replaced || false,
            notes: rec.notes || "",
        });
        if (rec.attachment_ids && rec.attachment_ids.length) {
            const attRecs = await this.orm.read("ir.attachment", rec.attachment_ids, ["name"]);
            this.state.fillupForm.attachments = attRecs.map(a => ({
                key: "a" + (_attachSeq++),
                id: a.id,
                name: a.name,
                isNew: false,
            }));
        }
        this.state.showFillupModal = true;
        await this._recomputeFillupPreviousOdometer();
    }

    onDeleteFillupRow(id) {
        this.state.deleteFillupId = id;
        this.state.showDeleteFillupConfirm = true;
    }

    onCloseDeleteFillupConfirm() {
        this.state.showDeleteFillupConfirm = false;
        this.state.deleteFillupId = null;
    }

    async onConfirmDeleteFillup() {
        if (this.state.deleteFillupId) {
            await this.orm.unlink("simply.fleet.fuel.log", [this.state.deleteFillupId]);
            await this._loadFillups();
        }
        this.state.showDeleteFillupConfirm = false;
        this.state.deleteFillupId = null;
    }

    get selectedFillupDriver() {
        return this.state.drivers.find(d => this.isSel(d.id, this.state.fillupForm.driver_id));
    }

    onCloseFillupModal() {
        this.state.showFillupModal = false;
    }

    onFillupField(key, value) { this.state.fillupForm[key] = value; }

    /* "Last 4 digits" (credit/debit card) fields accept only digits, capped
       at 4 characters — other placeholders (Check Number, Fuel card number)
       stay free-text. */
    onFillupCardNumberInput(ev) {
        let value = ev.target.value;
        if (this.fillupCardNumberMeta.placeholder === "Last 4 digits") {
            value = value.replace(/\D/g, "").slice(0, 4);
            ev.target.value = value;
        }
        this.state.fillupForm.card_number = value;
    }

    get fillupFuelTypes() { return FUEL_TYPES; }

    onFillupTransactionTypeChange(ev) {
        this.state.fillupForm.transaction_type_id = ev.target.value;
        const tt = this.state.transactionTypes.find(t => this.isSel(t.id, ev.target.value));
        const name = (tt && tt.name || "").trim().toLowerCase();
        if (name === "cash") this.state.fillupForm.card_number = "";
    }

    get fillupCardNumberMeta() {
        const tt = this.state.transactionTypes.find(t => this.isSel(t.id, this.state.fillupForm.transaction_type_id));
        const name = (tt && tt.name || "").trim().toLowerCase();
        if (name === "cash") return { label: "Card Number", placeholder: "Last 4 digits", disabled: true };
        if (name === "check") return { label: "Check Number", placeholder: "Check Number", disabled: false };
        if (name === "fuel card") return { label: "Card Number", placeholder: "Fuel card number", disabled: false };
        if (name === "debit card") return { label: "Card Number", placeholder: "Last 4 digits", disabled: false };
        if (name === "credit card") return { label: "Card Number", placeholder: "Last 4 digits", disabled: false };
        return { label: "Card Number", placeholder: "Card Number", disabled: false };
    }

    get fillupTotalAmountDisplay() {
        const liters = parseFloat(this.state.fillupForm.liters) || 0;
        const price = parseFloat(this.state.fillupForm.price_per_liter) || 0;
        const total = liters * price;
        return total ? total.toFixed(2) : "";
    }

    get fillupShowHighOdometerWarning() {
        const odo = parseFloat(this.state.fillupForm.odometer) || 0;
        const prev = parseFloat(this.state.fillupForm.previous_odometer) || 0;
        if (!odo || !prev) return false;
        return (odo - prev) > 2000;
    }

    get fillupOdometerConflictMessage() {
        if (this.state.fillupForm.is_odometer_replaced) return "";
        const odo = parseFloat(this.state.fillupForm.odometer) || 0;
        if (!odo) return "";
        const prevFillup = parseFloat(this.state.fillupForm.previous_odometer) || 0;
        const prevService = this.state.fillupForm.lastServiceOdometer || 0;
        let conflict = 0, conflictDisplay = "";
        if (prevFillup > conflict) { conflict = prevFillup; conflictDisplay = this.state.fillupForm.previous_odometer_display; }
        if (prevService > conflict) { conflict = prevService; conflictDisplay = this.state.fillupForm.lastServiceDisplay; }
        if (!conflict || odo >= conflict) return "";
        return "You cannot enter " + Math.round(odo) + ". A record with " +
            conflict.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
            " exists on " + conflictDisplay + " in Fill-ups.";
    }

    get fillupDateValue() { return (this.state.fillupForm.datetime || "").slice(0, 10); }
    get fillupTimeValue() { return (this.state.fillupForm.datetime || "").slice(11, 16); }
    async onFillupDateChange(ev) {
        this.state.fillupForm.datetime = ev.target.value + "T" + (this.fillupTimeValue || "00:00");
        await this._recomputeFillupPreviousOdometer();
    }
    async onFillupTimeChange(ev) {
        this.state.fillupForm.datetime = (this.fillupDateValue || this._nowLocal().slice(0, 10)) + "T" + ev.target.value;
        await this._recomputeFillupPreviousOdometer();
    }

    /* Custom calendar dropdown for the Fill-up modal's Date (native
       <input type="date"> replaced with the reference dropdown pattern
       used across the module). */
    get fillupDateCalendarDisplay() {
        if (!this.fillupDateValue) return "";
        const d = new Date(this.fillupDateValue + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${dd}-${mm}-${d.getFullYear()}`;
    }
    get fillupDateCalendarLabel() {
        return this.state.fillupDateCalendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    get fillupDateCalendarMonthOptions() {
        return SF_CAL_MONTH_NAMES.map((name, i) => ({ value: i, label: name }));
    }
    get fillupDateCalendarYearOptions() {
        return sfCalYearOptions(this.state.fillupDateCalendarMonth.getFullYear());
    }
    onFillupDateCalendarMonthSelect(ev) {
        const m = this.state.fillupDateCalendarMonth;
        this.state.fillupDateCalendarMonth = new Date(m.getFullYear(), parseInt(ev.target.value), 1);
    }
    onFillupDateCalendarYearSelect(ev) {
        const m = this.state.fillupDateCalendarMonth;
        this.state.fillupDateCalendarMonth = new Date(parseInt(ev.target.value), m.getMonth(), 1);
    }
    get fillupDateCalendarDays() {
        const view = this.state.fillupDateCalendarMonth;
        const year = view.getFullYear();
        const month = view.getMonth();
        const firstDay = new Date(year, month, 1);
        const startOffset = firstDay.getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const cells = [];
        for (let i = 0; i < startOffset; i++) cells.push({ day: "", muted: true, iso: null });
        for (let d = 1; d <= daysInMonth; d++) {
            const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            cells.push({ day: d, muted: false, iso });
        }
        while (cells.length % 7 !== 0) cells.push({ day: "", muted: true, iso: null });
        return cells;
    }
    onToggleFillupDateCalendar(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showFillupDateCalendar) { this.state.showFillupDateCalendar = false; return; }
        const base = this.fillupDateValue ? new Date(this.fillupDateValue + "T00:00:00") : new Date();
        this.state.fillupDateCalendarMonth = new Date(base.getFullYear(), base.getMonth(), 1);
        this.state.showFillupDateCalendar = true;
    }
    onFillupDateCalendarNextMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.fillupDateCalendarMonth;
        this.state.fillupDateCalendarMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    async onSelectFillupDate(iso) {
        if (!iso) return;
        this.state.fillupForm.datetime = iso + "T" + (this.fillupTimeValue || "00:00");
        await this._recomputeFillupPreviousOdometer();
        this.state.showFillupDateCalendar = false;
    }

    onFillupFuelTypeChange(ev) {
        this.state.fillupForm.fuel_type = ev.target.value;
        this.state.fillupForm.station_type = FUEL_TO_STATION[this.state.fillupForm.fuel_type] || this.state.fillupForm.station_type;
    }

    onFillupTogglePartialTank(ev) {
        this.state.fillupForm.fill_type = ev.target.checked ? "partial" : "full";
    }

    async _recomputeFillupPreviousOdometer() {
        const f = this.state.fillupForm;
        if (!f.vehicle_id || !f.datetime) {
            f.previous_odometer = 0;
            f.previous_odometer_date = "";
            f.previous_odometer_display = "";
            f.lastServiceOdometer = 0;
            f.lastServiceDisplay = "";
            return;
        }
        const serverDatetime = f.datetime.replace("T", " ") + ":00";
        const domain = [
            ["vehicle_id", "=", parseInt(f.vehicle_id)],
            ["datetime", "<", serverDatetime],
            ["odometer", ">", 0],
        ];
        const [prevLogs, lastServices] = await Promise.all([
            this.orm.searchRead(
                "simply.fleet.fuel.log", domain, ["odometer", "datetime"], { order: "datetime desc, id desc", limit: 1 }
            ),
            this.orm.searchRead(
                "simply.fleet.vehicle.service",
                [
                    ["vehicle_id", "=", parseInt(f.vehicle_id)],
                    ["state", "!=", "cancelled"],
                    ["service_date", "<=", this.fillupDateValue || this._nowLocal().slice(0, 10)],
                ],
                ["odometer_at_service", "service_date", "service_time"],
                { order: "service_date desc, id desc", limit: 1 }
            ),
        ]);
        f.previous_odometer = prevLogs.length ? prevLogs[0].odometer : 0;
        f.previous_odometer_date = prevLogs.length ? this._formatDate(prevLogs[0].datetime) : "";
        f.previous_odometer_display = prevLogs.length ? this._formatDateTime(prevLogs[0].datetime) : "";
        if (lastServices.length) {
            const s = lastServices[0];
            let display = this._formatServiceDate(s.service_date);
            if (s.service_time) display += ", " + this._to12h(s.service_time);
            f.lastServiceOdometer = s.odometer_at_service;
            f.lastServiceDisplay = display;
        } else {
            f.lastServiceOdometer = 0;
            f.lastServiceDisplay = "";
        }
    }

    _formatServiceDate(dateStr) {
        if (!dateStr) return "";
        const [y, m, d] = dateStr.split("-").map(Number);
        const dt = new Date(y, m - 1, d);
        if (isNaN(dt)) return "";
        return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }

    _to12h(value) {
        if (!value) return "";
        const m24 = value.match(/^(\d{1,2}):(\d{2})$/);
        if (m24) {
            let h = parseInt(m24[1]);
            const min = m24[2];
            const ampm = h >= 12 ? "PM" : "AM";
            h = h % 12;
            if (h === 0) h = 12;
            return h + ":" + min + " " + ampm;
        }
        if (/^\d{1,2}:\d{2}\s*(AM|PM)$/i.test(value)) return value;
        return value;
    }

    onFillupClickAttachmentZone() {
        if (this.fillupAttachmentInputRef && this.fillupAttachmentInputRef.el) this.fillupAttachmentInputRef.el.click();
    }
    onFillupAttachmentDrop(ev) {
        const files = ev.dataTransfer && ev.dataTransfer.files;
        if (files && files.length) this._addFillupAttachmentFiles(files);
    }
    onFillupAttachmentFileChange(ev) {
        const files = ev.target.files;
        if (files && files.length) this._addFillupAttachmentFiles(files);
        ev.target.value = "";
    }
    _addFillupAttachmentFiles(fileList) {
        Array.from(fileList).forEach(file => {
            const reader = new FileReader();
            reader.onload = () => {
                this.state.fillupForm.attachments.push({
                    key: "a" + (_attachSeq++),
                    id: false,
                    name: file.name,
                    data: reader.result,
                    isNew: true,
                });
            };
            reader.readAsDataURL(file);
        });
    }
    onRemoveFillupAttachment(key) {
        const idx = this.state.fillupForm.attachments.findIndex(a => a.key === key);
        if (idx !== -1) this.state.fillupForm.attachments.splice(idx, 1);
    }

    _toLiters(qty, unit) {
        if (unit === "gal_uk") return qty * 4.54609;
        if (unit === "gal_us") return qty * 3.78541;
        return qty;
    }

    async onSaveFillup() {
        if (this.state.fillupSaving) return;
        this.state.fillupAttemptedSave = true;
        const f = this.state.fillupForm;
        if (!parseFloat(f.odometer) || !parseFloat(f.liters) || !f.driver_id) {
            return;
        }
        if (this.fillupOdometerConflictMessage) {
            return;
        }
        this.state.fillupSaving = true;
        const vals = {
            vehicle_id: f.vehicle_id ? parseInt(f.vehicle_id) : false,
            datetime: f.datetime ? f.datetime.replace("T", " ") + ":00" : false,
            station_type: f.station_type || false,
            filling_station: f.filling_station || false,
            transaction_type_id: f.transaction_type_id ? parseInt(f.transaction_type_id) : false,
            card_number: f.card_number || false,
            fuel_brand: f.fuel_brand || false,
            octane: f.octane || false,
            fuel_type: f.fuel_type || false,
            fill_type: f.fill_type || "full",
            missed_previous_fillup: f.missed_previous_fillup,
            liters: this._toLiters(parseFloat(f.liters) || 0, f.quantity_unit),
            price_per_liter: parseFloat(f.price_per_liter) || 0,
            driver_id: f.driver_id ? parseInt(f.driver_id) : false,
            odometer: parseFloat(f.odometer) || 0,
            is_odometer_replaced: f.is_odometer_replaced,
            notes: f.notes || false,
        };

        try {
            let resId = this.state.fillupResId;
            const isNew = !resId;
            if (resId) {
                await this.orm.write("simply.fleet.fuel.log", [resId], vals);
            } else {
                const created = await this.orm.create("simply.fleet.fuel.log", [vals]);
                resId = created[0];
            }

            const newFiles = f.attachments.filter(a => a.isNew);
            const existingIds = f.attachments.filter(a => !a.isNew).map(a => a.id);
            if (newFiles.length || this.state.fillupResId) {
                const newIds = [];
                for (const att of newFiles) {
                    const createdAtt = await this.orm.create("ir.attachment", [{
                        name: att.name,
                        datas: att.data.split(",")[1],
                        res_model: "simply.fleet.fuel.log",
                        res_id: resId,
                    }]);
                    newIds.push(createdAtt[0]);
                }
                await this.orm.write("simply.fleet.fuel.log", [resId], {
                    attachment_ids: [[6, 0, existingIds.concat(newIds)]],
                });
            }

            const closeNotif = this.notification.add(
                isNew ? "Fill-up added successfully" : "Fill-up updated successfully",
                { type: "success" }
            );
            setTimeout(closeNotif, 3000);
            this.state.showFillupModal = false;
            await this._loadFillups();
        } finally {
            this.state.fillupSaving = false;
        }
    }

    _blankExpenseForm() {
        return {
            vehicle_id: "",
            datetime: this._nowLocal(),
            odometer: "",
            no_mileage: false,
            previous_odometer: 0,
            previous_odometer_date: "",
            driver_id: "",
            vendor: "",
            lines: [],
            tax: "",
            discount: "",
            transaction_type_id: "",
            card_number: "",
            notes: "",
            attachments: [],
        };
    }

    /* Expenses need a saved trip_id to attach to — silently save the trip
       first (reusing the same required-field validation as the main Save
       button) if the user opens the Expenses tab before saving the trip. */
    async _ensureTripSaved() {
        if (this.state.resId) return this.state.resId;
        const f = this.state.form;
        if (!f.departure_datetime || !f.start_odo) {
            this.state.attemptedSave = true;
            this.state.activeTab = "details";
            this.notification.add("Please complete the required Trip Details first.", { type: "warning" });
            return false;
        }
        const vals = {
            vehicle_id: f.vehicle_id ? parseInt(f.vehicle_id) : false,
            status: f.status || "draft",
            departure_datetime: f.departure_datetime.replace("T", " ") + ":00",
            departure_location: f.departure_location || false,
            arrival_datetime: f.arrival_datetime ? f.arrival_datetime.replace("T", " ") + ":00" : false,
            arrival_location: f.arrival_location || false,
            start_odo: parseFloat(f.start_odo) || 0,
            end_odo: parseFloat(f.end_odo) || 0,
            driver_id: f.driver_id ? parseInt(f.driver_id) : false,
            notes: f.notes || false,
        };
        const created = await this.orm.create("simply.fleet.trip", [vals]);
        this.state.resId = created[0];
        return this.state.resId;
    }

    async onAddExpense() {
        const tripId = await this._ensureTripSaved();
        if (!tripId) return;
        this.state.expenseAttemptedSave = false;
        this.state.expenseSaving = false;
        this.state.expenseResId = null;
        this.state.expenseForm = this._blankExpenseForm();
        this.state.expenseForm.vehicle_id = this.state.form.vehicle_id || "";
        this.state.expenseForm.odometer = this.state.form.end_odo || this.state.form.start_odo || "";
        await this._ensureTransactionTypesLoaded();
        const creditCard = this.state.transactionTypes.find(tt => (tt.name || "").toLowerCase() === "credit card");
        if (creditCard) this.state.expenseForm.transaction_type_id = creditCard.id;
        this.state.showExpenseModal = true;
        await this._recomputeExpensePreviousOdometer();
    }

    async onEditExpenseRow(id) {
        this.state.expenseAttemptedSave = false;
        this.state.expenseSaving = false;
        this.state.expenseResId = id;
        this.state.expenseForm = this._blankExpenseForm();
        await this._ensureTransactionTypesLoaded();

        const [rec] = await this.orm.read("simply.fleet.trip.expense", [id], [
            "vehicle_id", "datetime", "odometer", "no_mileage", "driver_id", "vendor",
            "tax", "discount", "transaction_type_id", "card_number", "notes", "attachment_ids", "line_ids",
        ]);
        Object.assign(this.state.expenseForm, {
            vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : "",
            datetime: rec.datetime ? this._toLocalInput(rec.datetime) : this.state.expenseForm.datetime,
            odometer: rec.odometer || "",
            no_mileage: rec.no_mileage || false,
            driver_id: Array.isArray(rec.driver_id) ? rec.driver_id[0] : "",
            vendor: rec.vendor || "",
            tax: rec.tax || "",
            discount: rec.discount || "",
            transaction_type_id: Array.isArray(rec.transaction_type_id) ? rec.transaction_type_id[0] : "",
            card_number: rec.card_number || "",
            notes: rec.notes || "",
        });
        if (rec.line_ids && rec.line_ids.length) {
            const lines = await this.orm.read("simply.fleet.trip.expense.line", rec.line_ids, ["task_name", "total"]);
            this.state.expenseForm.lines = lines.map(l => ({
                key: "l" + (_expenseLineSeq++),
                id: l.id,
                task_name: l.task_name || "",
                total: l.total || "",
            }));
        }
        if (rec.attachment_ids && rec.attachment_ids.length) {
            const attRecs = await this.orm.read("ir.attachment", rec.attachment_ids, ["name"]);
            this.state.expenseForm.attachments = attRecs.map(a => ({
                key: "a" + (_attachSeq++),
                id: a.id,
                name: a.name,
                isNew: false,
            }));
        }
        this.state.showExpenseModal = true;
        await this._recomputeExpensePreviousOdometer();
    }

    onDeleteExpenseRow(id) {
        this.state.deleteExpenseId = id;
        this.state.showDeleteExpenseConfirm = true;
    }

    onCloseDeleteExpenseConfirm() {
        this.state.showDeleteExpenseConfirm = false;
        this.state.deleteExpenseId = null;
    }

    async onConfirmDeleteExpense() {
        if (this.state.deleteExpenseId) {
            await this.orm.unlink("simply.fleet.trip.expense", [this.state.deleteExpenseId]);
            await this._loadExpenses();
        }
        this.state.showDeleteExpenseConfirm = false;
        this.state.deleteExpenseId = null;
    }

    onCloseExpenseModal() {
        this.state.showExpenseModal = false;
    }

    onExpenseField(key, value) { this.state.expenseForm[key] = value; }

    onExpenseCardNumberInput(ev) {
        let value = ev.target.value;
        if (this.expenseCardNumberMeta.placeholder === "Last 4 digits") {
            value = value.replace(/\D/g, "").slice(0, 4);
            ev.target.value = value;
        }
        this.state.expenseForm.card_number = value;
    }

    async _ensureServiceTasksLoaded() {
        if (!this.state.serviceTasks.length) {
            this.state.serviceTasks = await this.orm.searchRead(
                "simply.fleet.service.task", [], ["id", "name"], { limit: 0 }
            );
        }
    }

    async onOpenExpenseTaskPicker() {
        await this._ensureServiceTasksLoaded();
        this.state.expenseTaskPickerSearch = "";
        this.state.expenseTaskPickerSelected = [];
        this.state.showExpenseTaskPicker = true;
    }
    onCloseExpenseTaskPicker() {
        this.state.showExpenseTaskPicker = false;
    }
    onToggleExpenseTaskPickerSelect(taskId) {
        const ids = this.state.expenseTaskPickerSelected;
        const idx = ids.indexOf(taskId);
        if (idx === -1) ids.push(taskId);
        else ids.splice(idx, 1);
    }
    onCreateNewExpenseTask() {
        this.state.expenseTaskAttemptedSave = false;
        this.state.newExpenseTask = {
            name: this.state.expenseTaskPickerSearch || "",
            comments: "",
            is_recurring: false,
            apply_to_all: true,
        };
        this.state.showAddExpenseTaskModal = true;
    }
    onCloseAddExpenseTaskModal() {
        this.state.showAddExpenseTaskModal = false;
    }
    onNewExpenseTaskField(key, value) {
        this.state.newExpenseTask[key] = value;
    }
    async onSaveNewExpenseTask() {
        this.state.expenseTaskAttemptedSave = true;
        const name = (this.state.newExpenseTask.name || "").trim();
        if (!name) return;
        const vals = {
            name,
            comments: this.state.newExpenseTask.comments || false,
            is_recurring: this.state.newExpenseTask.is_recurring,
            apply_to_all: this.state.newExpenseTask.apply_to_all,
        };
        const created = await this.orm.create("simply.fleet.service.task", [vals]);
        this.state.serviceTasks.push({ id: created[0], name });
        this.state.expenseTaskPickerSelected.push(created[0]);
        this.state.expenseTaskPickerSearch = "";
        this.state.showAddExpenseTaskModal = false;
    }
    onConfirmExpenseTaskPicker() {
        const existingNames = this.state.expenseForm.lines.map(l => l.task_name);
        this.state.expenseTaskPickerSelected.forEach(taskId => {
            const task = this.state.serviceTasks.find(t => t.id === taskId);
            if (task && !existingNames.includes(task.name)) {
                this.state.expenseForm.lines.push({ key: "l" + (_expenseLineSeq++), id: false, task_name: task.name, total: "" });
            }
        });
        this.state.showExpenseTaskPicker = false;
    }
    get filteredExpenseTasks() {
        const kw = (this.state.expenseTaskPickerSearch || "").toLowerCase().trim();
        if (!kw) return this.state.serviceTasks;
        return this.state.serviceTasks.filter(t => (t.name || "").toLowerCase().includes(kw));
    }

    onExpenseLineField(key, field, value) {
        const line = this.state.expenseForm.lines.find(l => l.key === key);
        if (line) line[field] = value;
    }
    onRemoveExpenseLine(key) {
        const idx = this.state.expenseForm.lines.findIndex(l => l.key === key);
        if (idx !== -1) this.state.expenseForm.lines.splice(idx, 1);
    }

    get expenseLinesTotal() {
        return this.state.expenseForm.lines.reduce((sum, l) => sum + (parseFloat(l.total) || 0), 0);
    }
    get expenseGrandTotal() {
        const tax = parseFloat(this.state.expenseForm.tax) || 0;
        const discount = parseFloat(this.state.expenseForm.discount) || 0;
        return this.expenseLinesTotal + tax - discount;
    }

    get expenseDateValue() { return (this.state.expenseForm.datetime || "").slice(0, 10); }
    get expenseTimeValue() { return (this.state.expenseForm.datetime || "").slice(11, 16); }
    async onExpenseDateChange(ev) {
        this.state.expenseForm.datetime = ev.target.value + "T" + (this.expenseTimeValue || "00:00");
        await this._recomputeExpensePreviousOdometer();
    }
    async onExpenseTimeChange(ev) {
        this.state.expenseForm.datetime = (this.expenseDateValue || this._nowLocal().slice(0, 10)) + "T" + ev.target.value;
        await this._recomputeExpensePreviousOdometer();
    }

    /* Custom calendar dropdown for the Expense modal's Date — separate
       instance from the Fill-up modal's calendar above, distinct
       state/getter/method names ("...2" suffix) since both live in this
       same file. */
    get expenseDateCalendarDisplay2() {
        if (!this.expenseDateValue) return "";
        const d = new Date(this.expenseDateValue + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${dd}-${mm}-${d.getFullYear()}`;
    }
    get expenseDateCalendarLabel2() {
        return this.state.expenseDateCalendarMonth2.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    get expenseDateCalendarMonthOptions2() {
        return SF_CAL_MONTH_NAMES.map((name, i) => ({ value: i, label: name }));
    }
    get expenseDateCalendarYearOptions2() {
        return sfCalYearOptions(this.state.expenseDateCalendarMonth2.getFullYear());
    }
    onExpenseDateCalendarMonthSelect2(ev) {
        const m = this.state.expenseDateCalendarMonth2;
        this.state.expenseDateCalendarMonth2 = new Date(m.getFullYear(), parseInt(ev.target.value), 1);
    }
    onExpenseDateCalendarYearSelect2(ev) {
        const m = this.state.expenseDateCalendarMonth2;
        this.state.expenseDateCalendarMonth2 = new Date(parseInt(ev.target.value), m.getMonth(), 1);
    }
    get expenseDateCalendarDays2() {
        const view = this.state.expenseDateCalendarMonth2;
        const year = view.getFullYear();
        const month = view.getMonth();
        const firstDay = new Date(year, month, 1);
        const startOffset = firstDay.getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const cells = [];
        for (let i = 0; i < startOffset; i++) cells.push({ day: "", muted: true, iso: null });
        for (let d = 1; d <= daysInMonth; d++) {
            const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            cells.push({ day: d, muted: false, iso });
        }
        while (cells.length % 7 !== 0) cells.push({ day: "", muted: true, iso: null });
        return cells;
    }
    onToggleExpenseDateCalendar2(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showExpenseDateCalendar2) { this.state.showExpenseDateCalendar2 = false; return; }
        const base = this.expenseDateValue ? new Date(this.expenseDateValue + "T00:00:00") : new Date();
        this.state.expenseDateCalendarMonth2 = new Date(base.getFullYear(), base.getMonth(), 1);
        this.state.showExpenseDateCalendar2 = true;
    }
    onExpenseDateCalendarNextMonth2(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.expenseDateCalendarMonth2;
        this.state.expenseDateCalendarMonth2 = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    async onSelectExpenseDate2(iso) {
        if (!iso) return;
        this.state.expenseForm.datetime = iso + "T" + (this.expenseTimeValue || "00:00");
        await this._recomputeExpensePreviousOdometer();
        this.state.showExpenseDateCalendar2 = false;
    }

    onExpenseTransactionTypeChange(ev) {
        this.state.expenseForm.transaction_type_id = ev.target.value;
        const tt = this.state.transactionTypes.find(t => this.isSel(t.id, ev.target.value));
        const name = (tt && tt.name || "").trim().toLowerCase();
        if (name === "cash") this.state.expenseForm.card_number = "";
    }

    get expenseCardNumberMeta() {
        const tt = this.state.transactionTypes.find(t => this.isSel(t.id, this.state.expenseForm.transaction_type_id));
        const name = (tt && tt.name || "").trim().toLowerCase();
        if (name === "cash") return { label: "Card Number", placeholder: "Last 4 digits", disabled: true };
        if (name === "check") return { label: "Check Number", placeholder: "Check Number", disabled: false };
        if (name === "fuel card") return { label: "Card Number", placeholder: "Fuel card number", disabled: false };
        if (name === "debit card") return { label: "Card Number", placeholder: "Last 4 digits", disabled: false };
        if (name === "credit card") return { label: "Card Number", placeholder: "Last 4 digits", disabled: false };
        return { label: "Card Number", placeholder: "Card Number", disabled: false };
    }

    /* Mirrors the fill-up form's "Last Odo" hint — most recent fuel log
       reading for this vehicle, as a reference point for the expense's
       own odometer entry. */
    async _recomputeExpensePreviousOdometer() {
        const f = this.state.expenseForm;
        if (!f.vehicle_id || !f.datetime) {
            f.previous_odometer = 0;
            f.previous_odometer_date = "";
            return;
        }
        const serverDatetime = f.datetime.replace("T", " ") + ":00";
        const prevLogs = await this.orm.searchRead(
            "simply.fleet.fuel.log",
            [["vehicle_id", "=", parseInt(f.vehicle_id)], ["datetime", "<", serverDatetime], ["odometer", ">", 0]],
            ["odometer", "datetime"],
            { order: "datetime desc, id desc", limit: 1 }
        );
        f.previous_odometer = prevLogs.length ? prevLogs[0].odometer : 0;
        f.previous_odometer_date = prevLogs.length ? this._formatDate(prevLogs[0].datetime) : "";
    }

    onExpenseClickAttachmentZone() {
        if (this.expenseAttachmentInputRef && this.expenseAttachmentInputRef.el) this.expenseAttachmentInputRef.el.click();
    }
    onExpenseAttachmentDrop(ev) {
        const files = ev.dataTransfer && ev.dataTransfer.files;
        if (files && files.length) this._addExpenseAttachmentFiles(files);
    }
    onExpenseAttachmentFileChange(ev) {
        const files = ev.target.files;
        if (files && files.length) this._addExpenseAttachmentFiles(files);
        ev.target.value = "";
    }
    _addExpenseAttachmentFiles(fileList) {
        Array.from(fileList).forEach(file => {
            const reader = new FileReader();
            reader.onload = () => {
                this.state.expenseForm.attachments.push({
                    key: "a" + (_attachSeq++),
                    id: false,
                    name: file.name,
                    data: reader.result,
                    isNew: true,
                });
            };
            reader.readAsDataURL(file);
        });
    }
    onRemoveExpenseAttachment(key) {
        const idx = this.state.expenseForm.attachments.findIndex(a => a.key === key);
        if (idx !== -1) this.state.expenseForm.attachments.splice(idx, 1);
    }

    async onSaveExpense() {
        if (this.state.expenseSaving) return;
        this.state.expenseAttemptedSave = true;
        const f = this.state.expenseForm;
        if (!f.no_mileage && !f.odometer) return;
        if (f.lines.length === 0) return;
        const tripId = await this._ensureTripSaved();
        if (!tripId) return;

        this.state.expenseSaving = true;
        try {
            const vals = {
                trip_id: tripId,
                vehicle_id: f.vehicle_id ? parseInt(f.vehicle_id) : false,
                datetime: f.datetime ? f.datetime.replace("T", " ") + ":00" : false,
                odometer: parseFloat(f.odometer) || 0,
                no_mileage: f.no_mileage,
                driver_id: f.driver_id ? parseInt(f.driver_id) : false,
                vendor: f.vendor || false,
                tax: parseFloat(f.tax) || 0,
                discount: parseFloat(f.discount) || 0,
                transaction_type_id: f.transaction_type_id ? parseInt(f.transaction_type_id) : false,
                card_number: f.card_number || false,
                notes: f.notes || false,
            };

            let resId = this.state.expenseResId;
            const isNew = !resId;
            if (resId) {
                await this.orm.write("simply.fleet.trip.expense", [resId], vals);
                const existingLineIds = f.lines.filter(l => l.id).map(l => l.id);
                const currentLines = await this.orm.searchRead(
                    "simply.fleet.trip.expense.line", [["expense_id", "=", resId]], ["id"], { limit: 0 }
                );
                const toRemove = currentLines.map(l => l.id).filter(id => !existingLineIds.includes(id));
                if (toRemove.length) await this.orm.unlink("simply.fleet.trip.expense.line", toRemove);
            } else {
                const created = await this.orm.create("simply.fleet.trip.expense", [vals]);
                resId = created[0];
            }

            for (const line of f.lines) {
                if (!line.task_name && !line.total) continue;
                const lineVals = { expense_id: resId, task_name: line.task_name || "", total: parseFloat(line.total) || 0 };
                if (line.id) {
                    await this.orm.write("simply.fleet.trip.expense.line", [line.id], lineVals);
                } else {
                    await this.orm.create("simply.fleet.trip.expense.line", [lineVals]);
                }
            }

            const newFiles = f.attachments.filter(a => a.isNew);
            const existingIds = f.attachments.filter(a => !a.isNew).map(a => a.id);
            if (newFiles.length || this.state.expenseResId) {
                const newIds = [];
                for (const att of newFiles) {
                    const createdAtt = await this.orm.create("ir.attachment", [{
                        name: att.name,
                        datas: att.data.split(",")[1],
                        res_model: "simply.fleet.trip.expense",
                        res_id: resId,
                    }]);
                    newIds.push(createdAtt[0]);
                }
                await this.orm.write("simply.fleet.trip.expense", [resId], {
                    attachment_ids: [[6, 0, existingIds.concat(newIds)]],
                });
            }

            const closeNotif = this.notification.add(
                isNew ? "Expense added successfully" : "Expense updated successfully",
                { type: "success" }
            );
            setTimeout(closeNotif, 3000);
            this.state.showExpenseModal = false;
            await this._loadExpenses();
        } finally {
            this.state.expenseSaving = false;
        }
    }

    async _loadExpenses() {
        if (!this.state.resId) { this.state.expenses = []; return; }
        const records = await this.orm.searchRead(
            "simply.fleet.trip.expense",
            [["trip_id", "=", this.state.resId]],
            ["datetime", "vendor", "odometer", "grand_total"],
            { order: "datetime desc", limit: 0 }
        );
        this.state.expenses = records.map(r => ({
            ...r,
            date_display: this._formatDateTime(r.datetime),
            odo_display: r.odometer ? (Math.round(r.odometer).toLocaleString("en-IN") + " Km") : "-",
            total_display: r.grand_total ? (r.grand_total.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " INR") : "-",
        }));
    }

    _blankIncomeForm() {
        return {
            vehicle_id: "",
            date: this._nowLocal().slice(0, 10),
            invoice_number: "",
            billed_to: "",
            description: "",
            amount: "",
            is_paid: false,
        };
    }

    async onAddIncome() {
        const tripId = await this._ensureTripSaved();
        if (!tripId) return;
        this.state.incomeAttemptedSave = false;
        this.state.incomeSaving = false;
        this.state.incomeResId = null;
        this.state.incomeForm = this._blankIncomeForm();
        this.state.incomeForm.vehicle_id = this.state.form.vehicle_id || "";
        this.state.showIncomeModal = true;
    }

    async onEditIncomeRow(id) {
        this.state.incomeAttemptedSave = false;
        this.state.incomeSaving = false;
        this.state.incomeResId = id;
        this.state.incomeForm = this._blankIncomeForm();
        const [rec] = await this.orm.read("simply.fleet.trip.income", [id], [
            "vehicle_id", "date", "invoice_number", "billed_to", "description", "amount", "is_paid",
        ]);
        Object.assign(this.state.incomeForm, {
            vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : "",
            date: rec.date || this.state.incomeForm.date,
            invoice_number: rec.invoice_number || "",
            billed_to: rec.billed_to || "",
            description: rec.description || "",
            amount: rec.amount || "",
            is_paid: rec.is_paid || false,
        });
        this.state.showIncomeModal = true;
    }

    onCloseIncomeModal() {
        this.state.showIncomeModal = false;
    }
    onIncomeField(key, value) { this.state.incomeForm[key] = value; }

    /* Custom calendar dropdown for the Income modal's Date — third
       independent calendar instance in this file, distinct
       state/getter/method names from the Fill-up and Expense ones above. */
    get incomeDateCalendarDisplay() {
        if (!this.state.incomeForm.date) return "";
        const d = new Date(this.state.incomeForm.date + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${dd}-${mm}-${d.getFullYear()}`;
    }
    get incomeDateCalendarLabel() {
        return this.state.incomeDateCalendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    get incomeDateCalendarMonthOptions() {
        return SF_CAL_MONTH_NAMES.map((name, i) => ({ value: i, label: name }));
    }
    get incomeDateCalendarYearOptions() {
        return sfCalYearOptions(this.state.incomeDateCalendarMonth.getFullYear());
    }
    onIncomeDateCalendarMonthSelect(ev) {
        const m = this.state.incomeDateCalendarMonth;
        this.state.incomeDateCalendarMonth = new Date(m.getFullYear(), parseInt(ev.target.value), 1);
    }
    onIncomeDateCalendarYearSelect(ev) {
        const m = this.state.incomeDateCalendarMonth;
        this.state.incomeDateCalendarMonth = new Date(parseInt(ev.target.value), m.getMonth(), 1);
    }
    get incomeDateCalendarDays() {
        const view = this.state.incomeDateCalendarMonth;
        const year = view.getFullYear();
        const month = view.getMonth();
        const firstDay = new Date(year, month, 1);
        const startOffset = firstDay.getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const cells = [];
        for (let i = 0; i < startOffset; i++) cells.push({ day: "", muted: true, iso: null });
        for (let d = 1; d <= daysInMonth; d++) {
            const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            cells.push({ day: d, muted: false, iso });
        }
        while (cells.length % 7 !== 0) cells.push({ day: "", muted: true, iso: null });
        return cells;
    }
    onToggleIncomeDateCalendar(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showIncomeDateCalendar) { this.state.showIncomeDateCalendar = false; return; }
        const base = this.state.incomeForm.date ? new Date(this.state.incomeForm.date + "T00:00:00") : new Date();
        this.state.incomeDateCalendarMonth = new Date(base.getFullYear(), base.getMonth(), 1);
        this.state.showIncomeDateCalendar = true;
    }
    onIncomeDateCalendarNextMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.incomeDateCalendarMonth;
        this.state.incomeDateCalendarMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    onSelectIncomeDate(iso) {
        if (!iso) return;
        this.onIncomeField("date", iso);
        this.state.showIncomeDateCalendar = false;
    }

    onDeleteIncomeRow(id) {
        this.state.deleteIncomeId = id;
        this.state.showDeleteIncomeConfirm = true;
    }
    onCloseDeleteIncomeConfirm() {
        this.state.showDeleteIncomeConfirm = false;
        this.state.deleteIncomeId = null;
    }
    async onConfirmDeleteIncome() {
        if (this.state.deleteIncomeId) {
            await this.orm.unlink("simply.fleet.trip.income", [this.state.deleteIncomeId]);
            await this._loadIncomes();
        }
        this.state.showDeleteIncomeConfirm = false;
        this.state.deleteIncomeId = null;
    }

    async onSaveIncome() {
        if (this.state.incomeSaving) return;
        this.state.incomeAttemptedSave = true;
        const f = this.state.incomeForm;
        if (!f.description) return;
        const tripId = await this._ensureTripSaved();
        if (!tripId) return;

        this.state.incomeSaving = true;
        try {
            const vals = {
                trip_id: tripId,
                vehicle_id: f.vehicle_id ? parseInt(f.vehicle_id) : false,
                date: f.date || false,
                invoice_number: f.invoice_number || false,
                billed_to: f.billed_to || false,
                description: f.description || false,
                amount: parseFloat(f.amount) || 0,
                is_paid: f.is_paid,
            };

            let resId = this.state.incomeResId;
            const isNew = !resId;
            if (resId) {
                await this.orm.write("simply.fleet.trip.income", [resId], vals);
            } else {
                const created = await this.orm.create("simply.fleet.trip.income", [vals]);
                resId = created[0];
            }

            const closeNotif = this.notification.add(
                isNew ? "Income added successfully" : "Income updated successfully",
                { type: "success" }
            );
            setTimeout(closeNotif, 3000);
            this.state.showIncomeModal = false;
            await this._loadIncomes();
        } finally {
            this.state.incomeSaving = false;
        }
    }

    async _loadIncomes() {
        if (!this.state.resId) { this.state.incomes = []; return; }
        const records = await this.orm.searchRead(
            "simply.fleet.trip.income",
            [["trip_id", "=", this.state.resId]],
            ["date", "description", "invoice_number", "billed_to", "amount", "is_paid"],
            { order: "date desc", limit: 0 }
        );
        this.state.incomes = records.map(r => ({
            ...r,
            date_display: this._formatServiceDate(r.date),
            amount_display: r.amount ? (r.amount.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " INR") : "-",
        }));
    }

    async onSave() {
        this.state.attemptedSave = true;
        const f = this.state.form;
        const isSchedule = f.mode === "schedule";
        if (!f.departure_datetime || (!isSchedule && !f.start_odo) || (isSchedule && !f.departure_location)) {
            return;
        }
        if (this.isArrivalBeforeDeparture) {
            return;
        }
        const formatDatetime = (dt) => {
            if (!dt) return false;
            if (typeof dt !== 'string') return false;
            // Ensure format is YYYY-MM-DDTHH:MM or YYYY-MM-DD HH:MM
            if (dt.includes("T")) {
                return dt.replace("T", " ") + (dt.includes(":") && dt.split(":").length === 2 ? ":00" : "");
            } else if (dt.includes(" ")) {
                return dt.includes(":") && dt.split(":").length === 2 ? dt + ":00" : dt;
            }
            return false;
        };

        const vals = {
            vehicle_id: f.vehicle_id ? parseInt(f.vehicle_id) : false,
            status: f.status || "draft",
            departure_datetime: formatDatetime(f.departure_datetime),
            departure_location: f.departure_location || false,
            arrival_datetime: formatDatetime(f.arrival_datetime),
            arrival_location: f.arrival_location || false,
            start_odo: parseFloat(f.start_odo) || 0,
            end_odo: parseFloat(f.end_odo) || 0,
            driver_id: f.driver_id ? parseInt(f.driver_id) : false,
            notes: f.notes || false,
            first_notification: f.first_notification || "not_set",
            second_notification: f.second_notification || "not_set",
            trip_instructions: f.trip_instructions || false,
        };

        let resId = this.state.resId;
        const isNew = !resId;
        if (resId) {
            await this.orm.write("simply.fleet.trip", [resId], vals);
        } else {
            const created = await this.orm.create("simply.fleet.trip", [vals]);
            resId = created[0];
        }

        const newFiles = this.state.form.attachments.filter(a => a.isNew);
        const existingIds = this.state.form.attachments.filter(a => !a.isNew).map(a => a.id);
        if (newFiles.length || this.state.resId) {
            const newIds = [];
            for (const att of newFiles) {
                const created = await this.orm.create("ir.attachment", [{
                    name: att.name,
                    datas: att.data.split(",")[1],
                    res_model: "simply.fleet.trip",
                    res_id: resId,
                }]);
                newIds.push(created[0]);
            }
            await this.orm.write("simply.fleet.trip", [resId], {
                attachment_ids: [[6, 0, existingIds.concat(newIds)]],
            });
        }

        const closeNotif = this.notification.add(
            isNew ? "Trip added successfully" : "Trip updated successfully",
            { type: "success" }
        );
        setTimeout(closeNotif, 3000);
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_trip_shell" });
    }

    hasDetailsError() {
        if (this.state.attemptedSave && !this.state.form.departure_datetime) return true;
        if (this.state.attemptedSave && !this.state.form.start_odo) return true;
        if (this.state.startOdoConflict) return true;
        if (this.isEndingOdoInvalid()) return true;
        if (this.isEndingOdoUnusual()) return true;
        return false;
    }

    isEndingOdoInvalid() {
        const start = parseFloat(this.state.form.start_odo) || 0;
        const end = parseFloat(this.state.form.end_odo) || 0;
        if (!end) return false;
        return end <= start;
    }

    isEndingOdoUnusual() {
        const start = parseFloat(this.state.form.start_odo) || 0;
        const end = parseFloat(this.state.form.end_odo) || 0;
        if (!end || end <= start) return false;
        const difference = end - start;
        return difference > 2000;
    }

    async onStartOdoChange(ev) {
        this.onField('start_odo', ev.target.value);
        await this.checkStartOdoConflict();
    }

    async checkStartOdoConflict() {
        const vehicleId = this.state.form.vehicle_id;
        const startOdo = parseFloat(this.state.form.start_odo) || 0;

        if (!vehicleId || !startOdo) {
            this.state.startOdoConflict = null;
            return;
        }

        const fuelLogs = await this.orm.searchRead(
            "simply.fleet.fuel.log",
            [["vehicle_id", "=", parseInt(vehicleId)], ["odometer", ">", startOdo]],
            ["odometer", "datetime"],
            { order: "datetime desc", limit: 1 }
        );

        if (fuelLogs.length > 0) {
            const log = fuelLogs[0];
            const dateStr = this._formatDateTime(log.datetime);
            this.state.startOdoConflict = `You cannot enter ${startOdo}. A record with ${log.odometer} exists on ${dateStr} in Fill-ups.`;
        } else {
            this.state.startOdoConflict = null;
        }
    }

}

registry.category("actions").add("sf_trip_form", SfTripFormView);
