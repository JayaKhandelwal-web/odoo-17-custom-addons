/** @odoo-module **/

import { Component, useState, useRef, useExternalListener, onWillStart, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Custom-styled Add/Edit Work Order page (Simply Fleet reference look).
   Unlike the other custom forms in this module, the record is NOT created
   until Save is clicked (matches the reference's "Save this work order to
   create it" messaging) — this component always starts from an unsaved
   draft, pre-filled via props.action.params when launched from the Issues
   list's "Create Work Order" flow. */

const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};

/* Matches STATE_META in sf_work_order_shell.js — kept local to this file
   since the two mobile components don't share module state. */
const WO_STATE_META = {
    draft:       { label: "Open" },
    confirmed:   { label: "Open" },
    in_progress: { label: "In Progress" },
    paused:      { label: "Paused" },
    done:        { label: "Closed" },
    cancelled:   { label: "Cancelled" },
};

const DUE_IN_OPTIONS = [
    { value: "2h", label: "2 hrs", hours: 2 },
    { value: "6h", label: "6 hours", hours: 6 },
    { value: "10h", label: "10 hours", hours: 10 },
    { value: "24h", label: "24 hours", hours: 24 },
    { value: "2d", label: "2 days", hours: 48 },
    { value: "nextweek", label: "Next week", hours: 168 },
    { value: "custom", label: "Custom", hours: null },
];

const ASSET_CONDITION_OPTIONS = [
    { value: "good", label: "1 Good", dot: "#28a745" },
    { value: "fair", label: "2 Fair", dot: "#ffc107" },
    { value: "poor", label: "3 Poor", dot: "#fd7e14" },
    { value: "unserviceable", label: "4 Unserviceable", dot: "#dc3545" },
];

/* "Xd:Yh:Zm" (or "Yh:Zm" under a day), matching the reference app's
   Time Since Acceptance / Time Taken To Complete display. */
function sfWoElapsedDisplay(fromStr, toStr) {
    if (!fromStr) return "-";
    const from = new Date(fromStr.replace(" ", "T") + "Z");
    const to = toStr ? new Date(toStr.replace(" ", "T") + "Z") : new Date();
    let mins = Math.max(0, Math.round((to - from) / 60000));
    const days = Math.floor(mins / 1440); mins -= days * 1440;
    const hours = Math.floor(mins / 60); mins -= hours * 60;
    return (days > 0 ? days + "d:" : "") + hours + "h:" + mins + "m";
}

let _lineSeq = 1;
let _attachSeq = 1;
let _batchLocSeq = 1;
let _batchCustomFieldSeq = 1;

const SF_CAL_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function sfCalYearOptions(centerYear) {
    const years = [];
    for (let y = centerYear - 5; y <= centerYear + 10; y++) years.push(y);
    return years;
}

class SfWorkOrderFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_work_order_form_root">
    <div class="sf-hdr">
        <button class="sf-mob-back-btn sf-mob-only" t-on-click="onCancel" aria-label="Back">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Work Order' : 'Add Work Order'"/></span>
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
        <!-- ═══════════════ MOBILE: Work Order Info / Issues /
             Technicians / Timelines cards, matching the reference
             app's mobile Edit Work Order screen exactly (captured
             live). Service Tasks + Attachments + Invoice# reuse the
             existing desktop markup below, just restyled to stack
             full-width on mobile instead of sitting in a right
             column. ═══════════════ -->
        <t t-if="state.form.vehicle_id">
        <div class="sf-mob-only sf-wo-mob-vehbar">
            <span class="sf-mob-veh-icon"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:22px;height:22px;"/></span>
            <span class="sf-mob-veh-name"><t t-esc="selectedVehicle ? selectedVehicle.name : '-'"/></span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            <t t-if="state.resId">
                <span t-attf-class="sf-badge sf-wo-mob-vehbar-badge {{state.form.state === 'in_progress' ? 'sf-badge-warning' : (state.form.state === 'done' ? 'sf-badge-success' : (state.form.state === 'paused' ? 'sf-badge-secondary' : 'sf-badge-info'))}}"><t t-esc="stateLabel"/></span>
            </t>
            <t t-else="">
                <span class="sf-badge sf-badge-success sf-wo-mob-vehbar-badge">New</span>
            </t>
        </div>

        <div class="sf-mob-only sf-wo-mob-tabbar">
            <button type="button" t-attf-class="sf-wo-mob-tab{{state.activeMobTab === 'tasks' ? ' sf-wo-mob-tab-active' : ''}}" t-on-click="() => this.onSelectMobTab('tasks')">TASKS</button>
            <button type="button" t-attf-class="sf-wo-mob-tab{{state.activeMobTab === 'details' ? ' sf-wo-mob-tab-active' : ''}}" t-on-click="() => this.onSelectMobTab('details')">DETAILS</button>
            <button type="button" t-attf-class="sf-wo-mob-tab{{state.activeMobTab === 'notes' ? ' sf-wo-mob-tab-active' : ''}}" t-on-click="() => this.onSelectMobTab('notes')">NOTES</button>
        </div>

        <div class="sf-mob-only sf-wo-mob-scroll">
            <t t-if="state.activeMobTab === 'details'">
            <div class="sf-eq-mob-card">
                <div class="sf-eq-mob-card-title">Work Order Information</div>
                <div class="sf-eq-mob-row2">
                    <div class="sf-form-field" style="margin:0;">
                        <div class="sf-wo-mob-plain-label">Work Order #</div>
                        <div class="sf-wo-mob-plain-value"><t t-esc="state.form.name || 'New'"/></div>
                    </div>
                    <div class="sf-form-field" style="margin:0;">
                        <label class="sf-form-label">Priority</label>
                        <select t-attf-class="sf-form-select{{ state.attemptedSaveOrder and !state.form.priority ? ' sf-input-invalid' : '' }}" t-on-change="(ev) => this.onField('priority', ev.target.value)">
                            <option value="" t-att-selected="state.form.priority === ''">Select Priority</option>
                            <option value="low" t-att-selected="state.form.priority === 'low'">Low</option>
                            <option value="medium" t-att-selected="state.form.priority === 'medium'">Medium</option>
                            <option value="high" t-att-selected="state.form.priority === 'high'">High</option>
                        </select>
                    </div>
                </div>
                <div class="sf-eq-mob-row2">
                    <input class="sf-form-input" type="text" placeholder="Purchase Order #" t-att-value="state.form.purchase_order_number" t-on-input="(ev) => this.onField('purchase_order_number', ev.target.value)"/>
                    <t t-if="state.resId">
                        <input class="sf-form-input" type="text" placeholder="Invoice #" t-att-value="state.form.invoice_number" t-on-input="(ev) => this.onField('invoice_number', ev.target.value)"/>
                    </t>
                </div>
                <div class="sf-form-field">
                    <select class="sf-form-select" t-on-change="(ev) => this.onField('repair_reason', ev.target.value)">
                        <option value="" t-att-selected="state.form.repair_reason === ''">Repair Reason</option>
                        <option value="accident" t-att-selected="state.form.repair_reason === 'accident'">Accident</option>
                        <option value="breakdown" t-att-selected="state.form.repair_reason === 'breakdown'">Breakdown</option>
                        <option value="capital_improvement" t-att-selected="state.form.repair_reason === 'capital_improvement'">Capital Improvement</option>
                        <option value="drivers_report" t-att-selected="state.form.repair_reason === 'drivers_report'">Driver's Report</option>
                        <option value="no_start" t-att-selected="state.form.repair_reason === 'no_start'">No Start</option>
                        <option value="other" t-att-selected="state.form.repair_reason === 'other'">Other</option>
                        <option value="pm_followup" t-att-selected="state.form.repair_reason === 'pm_followup'">PM Follow-up</option>
                    </select>
                </div>
                <div class="sf-form-field">
                    <select class="sf-form-select" t-on-change="(ev) => this.onField('repair_class', ev.target.value)">
                        <option value="" t-att-selected="state.form.repair_class === ''">Repair Class</option>
                        <option value="non_scheduled" t-att-selected="state.form.repair_class === 'non_scheduled'">Non-Scheduled</option>
                        <option value="scheduled" t-att-selected="state.form.repair_class === 'scheduled'">Scheduled</option>
                        <option value="emergency" t-att-selected="state.form.repair_class === 'emergency'">Emergency</option>
                    </select>
                </div>
                <div class="sf-form-field">
                    <select class="sf-form-select" t-on-change="(ev) => this.onField('repair_site_id', ev.target.value)">
                        <option value="" t-att-selected="state.form.repair_site_id === ''">Repair Site</option>
                        <t t-foreach="state.stations" t-as="s" t-key="s.id">
                            <option t-att-value="s.id" t-att-selected="this.isSel(s.id, state.form.repair_site_id)"><t t-esc="s.name"/></option>
                        </t>
                    </select>
                </div>
            </div>

            <div class="sf-eq-mob-card">
                <div class="sf-eq-mob-card-title" style="display:flex;align-items:center;justify-content:space-between;">
                    Issues
                    <button type="button" class="sf-wo-mob-circle-add-btn" t-on-click="onOpenIssuePicker"><span class="sf-wo-mob-circle-add-icon">+</span><span>Add</span></button>
                </div>
                <t t-if="state.linkedIssues.length === 0">
                    <div class="sf-eq-mob-assoc-label">No issues attached</div>
                </t>
                <t t-foreach="state.linkedIssues" t-as="iss" t-key="iss.id">
                    <div class="sf-eq-mob-assoc-row">
                        <span class="sf-eq-mob-assoc-label"><t t-esc="iss.name"/></span>
                        <span class="sf-task-remove-btn" t-on-click="() => this.onRemoveLinkedIssue(iss.id)">&#10005;</span>
                    </div>
                </t>
            </div>

            <div class="sf-eq-mob-card">
                <div class="sf-eq-mob-card-title">Technicians</div>
                <div class="sf-eq-mob-assoc-row" style="cursor:default;" t-on-click="onOpenTechnicianPicker">
                    <span class="sf-eq-mob-assoc-label">Lead Technician</span>
                    <span class="sf-eq-mob-assoc-link"><t t-esc="selectedTechnician ? selectedTechnician.name : 'Not Assigned'"/></span>
                </div>
                <div class="sf-eq-mob-assoc-row" style="cursor:default;" t-on-click="onOpenAssistantTechnicianPicker">
                    <span class="sf-eq-mob-assoc-label">Assistant Technician(s)</span>
                    <span class="sf-eq-mob-assoc-link"><t t-esc="selectedAssistantTechnicians.length ? selectedAssistantTechnicians.map(t => t.name).join(', ') : 'Assign Assistant Technicians'"/></span>
                </div>
                <div class="sf-task-recurring-hint" style="margin-left:0;margin-top:4px;">Assistant technicians can accept, view, add service tasks, and close work orders.</div>
            </div>

            <div class="sf-eq-mob-card">
                <div class="sf-eq-mob-card-title">Timelines</div>
                <div class="sf-eq-mob-row2">
                    <div class="sf-form-field" style="margin:0;">
                        <label class="sf-form-label">Created On</label>
                        <div class="sf-form-input" style="background:#f7f8fa;color:#6c757d;display:flex;align-items:center;"><t t-esc="state.form.create_date_display || '-'"/></div>
                    </div>
                    <div class="sf-form-field" style="margin:0;">
                        <label class="sf-form-label">Created By</label>
                        <div class="sf-form-input" style="background:#f7f8fa;color:#6c757d;display:flex;align-items:center;"><t t-esc="state.form.created_by_name"/></div>
                    </div>
                </div>
                <div class="sf-eq-mob-row2">
                    <div class="sf-form-field" style="margin:0;">
                        <label class="sf-form-label">Due In</label>
                        <select class="sf-form-select" t-on-change="(ev) => this.onField('due_in', ev.target.value)">
                            <option value="" t-att-selected="state.form.due_in === ''">Not Set</option>
                            <t t-foreach="dueInOptions" t-as="opt" t-key="opt.value">
                                <option t-att-value="opt.value" t-att-selected="state.form.due_in === opt.value"><t t-esc="opt.label"/></option>
                            </t>
                        </select>
                    </div>
                    <div class="sf-form-field" style="margin:0;">
                        <label class="sf-form-label">Due On</label>
                        <t t-if="state.form.due_in === 'custom'">
                            <input class="sf-form-input" type="date" t-att-value="state.form.due_on_custom" t-on-input="(ev) => this.onField('due_on_custom', ev.target.value)"/>
                        </t>
                        <t t-else="">
                            <div class="sf-form-input" style="background:#f7f8fa;color:#6c757d;display:flex;align-items:center;"><t t-esc="dueOnDisplay"/></div>
                        </t>
                    </div>
                </div>
                <t t-if="state.resId">
                <div class="sf-eq-mob-row2">
                    <div class="sf-form-field" style="margin:0;">
                        <label class="sf-form-label">Started On</label>
                        <div class="sf-form-input" style="background:#f7f8fa;color:#6c757d;display:flex;align-items:center;"><t t-esc="startedOnDisplay"/></div>
                    </div>
                    <div class="sf-form-field" style="margin:0;">
                        <label class="sf-form-label">Completed On</label>
                        <div class="sf-form-input" style="background:#f7f8fa;color:#6c757d;display:flex;align-items:center;"><t t-esc="completedOnDisplay"/></div>
                    </div>
                </div>
                <t t-if="state.form.state === 'in_progress' or state.form.state === 'paused'">
                    <div class="sf-form-field" style="margin:0;">
                        <label class="sf-form-label">Time Since Acceptance</label>
                        <div class="sf-form-input" style="background:#f7f8fa;color:#6c757d;display:flex;align-items:center;"><t t-esc="timeSinceAcceptanceDisplay"/></div>
                    </div>
                </t>
                <t t-if="state.form.state === 'done'">
                    <div class="sf-form-field" style="margin:0;">
                        <label class="sf-form-label">Time Taken To Complete</label>
                        <div class="sf-form-input" style="background:#f7f8fa;color:#6c757d;display:flex;align-items:center;"><t t-esc="timeTakenToCompleteDisplay"/></div>
                    </div>
                </t>
                </t>
            </div>

            <t t-if="state.associatedReminder">
            <div class="sf-eq-mob-card">
                <div class="sf-eq-mob-card-title">Reminders associated with this Work Order</div>
                <div class="sf-eq-mob-assoc-row" style="cursor:default;">
                    <span class="sf-eq-mob-assoc-label"><t t-esc="state.associatedReminder.task_name"/></span>
                    <span class="sf-eq-mob-assoc-link"><t t-esc="state.associatedReminder.due_date ? this._formatDatePart(state.associatedReminder.due_date) : '-'"/></span>
                </div>
            </div>
            </t>

            </t>

            <t t-if="state.activeMobTab === 'tasks'">
            <div class="sf-wo-mob-tasks-summary-card">
                <div class="sf-wo-mob-tasks-summary-title">Service Tasks (<t t-esc="state.lines.length"/>)</div>
                <button type="button" class="sf-wo-mob-add-tasks-btn" t-on-click="onOpenServiceTaskPicker">
                    <span class="sf-wo-mob-add-tasks-plus">+</span> Add/Modify Service Tasks
                </button>
            </div>

            <div class="sf-eq-mob-card">
                <div class="sf-eq-mob-card-title">Odometer Reading</div>
                <div class="sf-eq-mob-row2">
                    <div class="sf-form-field" style="margin:0;">
                        <label class="sf-form-label">Date</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" type="date" t-att-value="state.form.odometer_date" t-on-change="(ev) => this.onField('odometer_date', ev.target.value)"/>
                            <span class="sf-input-suffix sf-wo-mob-icon-suffix">
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#495057" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                            </span>
                        </div>
                    </div>
                    <div class="sf-form-field" style="margin:0;">
                        <label class="sf-form-label">Time</label>
                        <div class="sf-input-suffix-wrap">
                            <input class="sf-form-input" type="time" t-att-value="state.form.odometer_time" t-on-change="(ev) => this.onField('odometer_time', ev.target.value)"/>
                            <span class="sf-input-suffix sf-wo-mob-icon-suffix">
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#495057" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                            </span>
                        </div>
                    </div>
                </div>
                <div class="sf-form-field">
                    <input class="sf-form-input" type="number" placeholder="Odometer" t-att-value="state.form.odometer" t-on-input="(ev) => this.onField('odometer', ev.target.value)"/>
                </div>
                <t t-if="lastOdoHint">
                    <div class="sf-task-recurring-hint" style="margin-left:0;"><t t-esc="lastOdoHint"/></div>
                </t>
            </div>

            <div class="sf-eq-mob-card">
                <div class="sf-eq-mob-card-title">Asset Condition</div>
                <div class="sf-tpl-select-wrap">
                    <button type="button" class="sf-form-select sf-tpl-select-btn" t-on-click="onToggleAssetConditionDropdown">
                        <t t-if="assetConditionMeta">
                            <span style="display:flex;align-items:center;">
                                <span t-attf-style="display:inline-block;width:10px;height:10px;border-radius:50%;background:{{assetConditionMeta.dot}};margin-right:8px;"></span>
                                <t t-esc="assetConditionMeta.label"/>
                            </span>
                        </t>
                        <t t-else="">
                            <span>Asset Condition</span>
                        </t>
                    </button>
                    <t t-if="state.showAssetConditionDropdown">
                        <div class="sf-tpl-dropdown">
                            <t t-foreach="assetConditionOptions" t-as="opt" t-key="opt.value">
                                <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectAssetCondition(opt.value)">
                                    <span style="display:flex;align-items:center;gap:8px;">
                                        <span t-attf-style="display:inline-block;width:10px;height:10px;border-radius:50%;background:{{opt.dot}};"></span>
                                        <t t-esc="opt.label"/>
                                    </span>
                                </div>
                            </t>
                        </div>
                    </t>
                </div>
            </div>

            <div class="sf-eq-mob-card">
                <div class="sf-eq-mob-card-title">Comments &amp; Attachments</div>
                <div class="sf-form-field">
                    <input class="sf-form-input" type="text" placeholder="Comments" t-att-value="state.form.notes" t-on-input="(ev) => this.onField('notes', ev.target.value)"/>
                </div>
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

            <t t-if="state.resId">
            <div class="sf-eq-mob-card">
                <label class="sf-form-label">Invoice #</label>
                <input class="sf-form-input" type="text" placeholder="Invoice #" t-att-value="state.form.invoice_number" t-on-input="(ev) => this.onField('invoice_number', ev.target.value)"/>
            </div>
            </t>
            </t>

            <t t-if="state.activeMobTab === 'notes'">
            <div class="sf-eq-mob-card">
                <div class="sf-eq-mob-card-title">Notes / Progress Updates</div>
                <t t-if="state.notesList.length === 0">
                    <div class="sf-notes-empty">No Notes</div>
                </t>
                <t t-else="">
                    <t t-foreach="activityTimeline" t-as="n" t-key="n.key">
                        <div class="sf-note-item">
                            <div class="sf-note-item-meta">
                                <t t-esc="n.dateDisplay"/> - <t t-esc="n.author_name"/>
                                <t t-if="n.actionLabel"><span class="sf-badge sf-badge-secondary" style="margin-left:6px;"><t t-esc="n.actionLabel"/></span></t>
                            </div>
                            <t t-if="n.note">
                                <div class="sf-note-item-text"><t t-esc="n.note"/></div>
                            </t>
                            <t t-if="n.issue_names and n.issue_names.length">
                                <div class="sf-note-item-issues">
                                    <t t-foreach="n.issue_names" t-as="iname" t-key="iname">
                                        <span class="sf-note-issue-chip sf-note-issue-chip-static"><t t-esc="iname"/></span>
                                    </t>
                                </div>
                            </t>
                        </div>
                    </t>
                </t>
                <div class="sf-notes-modal-composer" style="padding:0;margin-top:10px;">
                    <textarea class="sf-form-input sf-notes-textarea" placeholder="Add note / progress update" t-att-value="state.newNoteText" t-on-input="(ev) => state.newNoteText = ev.target.value"></textarea>
                    <t t-if="state.linkedIssues.length">
                        <div class="sf-notes-issues-label">Choose relevant issues for this note:</div>
                        <div class="sf-note-issue-chip-row">
                            <t t-foreach="state.linkedIssues" t-as="iss" t-key="iss.id">
                                <span t-attf-class="sf-note-issue-chip{{ state.newNoteIssueIds.includes(iss.id) ? ' sf-note-issue-chip-active' : '' }}" t-on-click="() => this.onToggleNoteIssue(iss.id)"><t t-esc="iss.name"/></span>
                            </t>
                        </div>
                    </t>
                </div>
                <button type="button" class="sf-save-btn" style="width:100%;margin-top:10px;" t-on-click="onSubmitNote">Submit</button>
            </div>
            </t>
        </div>

        <t t-if="state.resId">
        <div class="sf-wo-mob-action-bar sf-mob-only">
            <t t-if="state.form.state === 'draft' or state.form.state === 'confirmed'">
                <button type="button" class="sf-save-btn" style="flex:1;" t-on-click="onAcceptWorkOrder">Accept Work Order</button>
            </t>
            <t t-if="state.form.state === 'in_progress'">
                <button type="button" class="sf-cancel-btn" style="flex:1;" t-on-click="onOpenPauseConfirm">Pause WO</button>
                <button type="button" class="sf-save-btn" style="flex:1;" t-on-click="onOpenCloseConfirm">Close WO</button>
            </t>
            <t t-if="state.form.state === 'paused'">
                <button type="button" class="sf-cancel-btn" style="flex:1;" t-on-click="onOpenResumeConfirm">Resume WO</button>
                <button type="button" class="sf-save-btn" style="flex:1;" t-on-click="onOpenCloseConfirm">Close WO</button>
            </t>
        </div>
        </t>
        </t>

        <!-- ═══════════════ Pause / Resume / Close confirm dialogs ═══ -->
        <t t-if="state.showPauseConfirm">
            <div class="sf-confirm-overlay" t-on-click="onClosePauseConfirm">
                <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                    <span class="sf-confirm-close" t-on-click="onClosePauseConfirm">&#10005;</span>
                    <div class="sf-confirm-icon">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div class="sf-confirm-text">
                        <strong>Pause Work Order?</strong><br/>Pausing will stop all running task timers.
                    </div>
                    <div class="sf-confirm-actions">
                        <button class="sf-confirm-btn-no" t-on-click="onClosePauseConfirm">No</button>
                        <button class="sf-confirm-btn-yes" t-on-click="onConfirmPause">Yes</button>
                    </div>
                </div>
            </div>
        </t>
        <t t-if="state.showResumeConfirm">
            <div class="sf-confirm-overlay" t-on-click="onCloseResumeConfirm">
                <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                    <span class="sf-confirm-close" t-on-click="onCloseResumeConfirm">&#10005;</span>
                    <div class="sf-confirm-icon">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div class="sf-confirm-text">
                        <strong>Resume Work Order?</strong><br/>Starting/Resuming a task will resume the work order.
                    </div>
                    <div class="sf-confirm-actions">
                        <button class="sf-confirm-btn-no" t-on-click="onCloseResumeConfirm">No</button>
                        <button class="sf-confirm-btn-yes" t-on-click="onConfirmResume">Yes</button>
                    </div>
                </div>
            </div>
        </t>
        <t t-if="state.showCloseConfirm">
            <div class="sf-confirm-overlay" t-on-click="onCloseCloseConfirm">
                <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                    <span class="sf-confirm-close" t-on-click="onCloseCloseConfirm">&#10005;</span>
                    <div class="sf-confirm-icon">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div class="sf-confirm-text">
                        Closing this work order will auto-complete all running tasks. Continue?
                    </div>
                    <div class="sf-confirm-actions">
                        <button class="sf-confirm-btn-no" t-on-click="onCloseCloseConfirm">No</button>
                        <button class="sf-confirm-btn-yes" t-on-click="onConfirmClose">Yes</button>
                    </div>
                </div>
            </div>
        </t>
        <t t-if="state.showTechnicianChangeWarning">
            <div class="sf-confirm-overlay" t-on-click="onCloseTechnicianChangeWarning">
                <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                    <span class="sf-confirm-close" t-on-click="onCloseTechnicianChangeWarning">&#10005;</span>
                    <div class="sf-confirm-icon">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div class="sf-confirm-text">
                        <strong>Technician Change</strong><br/>Changing the technician midway might affect the time calculation of the Work Order. Do you want to proceed?
                    </div>
                    <div class="sf-confirm-actions">
                        <button class="sf-confirm-btn-no" t-on-click="onCloseTechnicianChangeWarning">No</button>
                        <button class="sf-confirm-btn-yes" t-on-click="onConfirmTechnicianChange">Yes</button>
                    </div>
                </div>
            </div>
        </t>
        <t t-if="state.showUnsavedChangesConfirm">
            <div class="sf-confirm-overlay" t-on-click="onCloseUnsavedChangesConfirm">
                <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                    <span class="sf-confirm-close" t-on-click="onCloseUnsavedChangesConfirm">&#10005;</span>
                    <div class="sf-confirm-icon">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div class="sf-confirm-text">
                        <strong>Unsaved Changes</strong><br/>Would you like to save the changes?
                    </div>
                    <div class="sf-confirm-actions">
                        <button class="sf-confirm-btn-no" t-on-click="onDontSaveAndLeave">Don't Save</button>
                        <button class="sf-confirm-btn-yes" t-on-click="onSaveAndLeave">Save</button>
                    </div>
                </div>
            </div>
        </t>

        <div class="sf-card sf-form-card sf-desktop-only">
            <div class="sf-wo-form-row">
                <div class="sf-wo-form-col-left">
                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Work Order#</label>
                            <div class="sf-form-input" style="background:#f7f8fa;color:#6c757d;display:flex;align-items:center;"><t t-esc="state.form.name || 'New'"/></div>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Purchase Order#</label>
                            <input class="sf-form-input" type="text" placeholder="Purchase Order#" t-att-value="state.form.purchase_order_number" t-on-input="(ev) => this.onField('purchase_order_number', ev.target.value)"/>
                        </div>
                    </div>

                    <div class="sf-mileage-top-row sf-wo-divider-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Lead Technician</label>
                            <button type="button" class="sf-select-btn" t-on-click="onOpenTechnicianPicker">
                                <t t-esc="selectedTechnician ? selectedTechnician.name : 'Select'"/>
                            </button>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Assistant Technician(s)</label>
                            <button type="button" class="sf-select-btn" t-on-click="onOpenAssistantTechnicianPicker">
                                <t t-esc="selectedAssistantTechnicians.length ? selectedAssistantTechnicians.map(t => t.name).join(', ') : 'Assign Assistant Technicians'"/>
                            </button>
                        </div>
                    </div>

                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Vehicle</label>
                            <div class="sf-dd-wrap">
                                <button type="button" t-attf-class="sf-form-select sf-dd-toggle{{ state.attemptedSaveOrder and !state.form.vehicle_id ? ' sf-input-invalid' : '' }}" t-on-click="onToggleVehicleDropdown">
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
                                        </div>
                                    </div>
                                </t>
                            </div>
                            <t t-if="state.attemptedSaveOrder and !state.form.vehicle_id">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Odometer</label>
                            <div class="sf-input-suffix-wrap">
                                <input class="sf-form-input" type="number" placeholder="Odometer" t-att-value="state.form.odometer" t-on-input="(ev) => this.onField('odometer', ev.target.value)"/>
                                <span class="sf-input-suffix">Km</span>
                            </div>
                            <t t-if="lastOdoHint">
                                <div class="sf-task-recurring-hint" style="margin-left:0;"><t t-esc="lastOdoHint"/></div>
                            </t>
                        </div>
                    </div>

                    <div class="sf-mileage-top-row sf-wo-divider-row">
                        <div class="sf-form-field sf-wo-form-field-full">
                            <label class="sf-form-label">Repair Reason</label>
                            <select class="sf-form-select" t-on-change="(ev) => this.onField('repair_reason', ev.target.value)">
                                <option value="" t-att-selected="state.form.repair_reason === ''">Repair Reason</option>
                                <option value="accident" t-att-selected="state.form.repair_reason === 'accident'">Accident</option>
                                <option value="breakdown" t-att-selected="state.form.repair_reason === 'breakdown'">Breakdown</option>
                                <option value="capital_improvement" t-att-selected="state.form.repair_reason === 'capital_improvement'">Capital Improvement</option>
                                <option value="drivers_report" t-att-selected="state.form.repair_reason === 'drivers_report'">Driver's Report</option>
                                <option value="no_start" t-att-selected="state.form.repair_reason === 'no_start'">No Start</option>
                                <option value="other" t-att-selected="state.form.repair_reason === 'other'">Other</option>
                                <option value="pm_followup" t-att-selected="state.form.repair_reason === 'pm_followup'">PM Follow-up</option>
                            </select>
                        </div>
                    </div>

                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Repair Class</label>
                            <select class="sf-form-select" t-on-change="(ev) => this.onField('repair_class', ev.target.value)">
                                <option value="" t-att-selected="state.form.repair_class === ''">Repair Class</option>
                                <option value="non_scheduled" t-att-selected="state.form.repair_class === 'non_scheduled'">Non-Scheduled</option>
                                <option value="scheduled" t-att-selected="state.form.repair_class === 'scheduled'">Scheduled</option>
                                <option value="emergency" t-att-selected="state.form.repair_class === 'emergency'">Emergency</option>
                            </select>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Repair Site</label>
                            <select class="sf-form-select" t-on-change="(ev) => this.onField('repair_site_id', ev.target.value)">
                                <option value="" t-att-selected="state.form.repair_site_id === ''">Select repair site</option>
                                <t t-foreach="state.stations" t-as="s" t-key="s.id">
                                    <option t-att-value="s.id" t-att-selected="this.isSel(s.id, state.form.repair_site_id)"><t t-esc="s.name"/></option>
                                </t>
                            </select>
                        </div>
                    </div>

                    <div class="sf-mileage-top-row sf-wo-divider-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Work Order Priority</label>
                            <select t-attf-class="sf-form-select{{ state.attemptedSaveOrder and !state.form.priority ? ' sf-input-invalid' : '' }}" t-on-change="(ev) => this.onField('priority', ev.target.value)">
                                <option value="" t-att-selected="state.form.priority === ''">Select Priority</option>
                                <option value="low" t-att-selected="state.form.priority === 'low'">Low</option>
                                <option value="medium" t-att-selected="state.form.priority === 'medium'">Medium</option>
                                <option value="high" t-att-selected="state.form.priority === 'high'">High</option>
                            </select>
                            <t t-if="state.attemptedSaveOrder and !state.form.priority">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>
                    </div>

                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Created On</label>
                            <div class="sf-form-input" style="background:#f7f8fa;color:#6c757d;display:flex;align-items:center;"><t t-esc="state.form.create_date_display || '-'"/></div>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Created By</label>
                            <div class="sf-form-input" style="background:#f7f8fa;color:#6c757d;display:flex;align-items:center;"><t t-esc="state.form.created_by_name"/></div>
                        </div>
                    </div>

                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Due In</label>
                            <select class="sf-form-select" t-on-change="(ev) => this.onField('due_in', ev.target.value)">
                                <option value="" t-att-selected="state.form.due_in === ''">Select due in</option>
                                <t t-foreach="dueInOptions" t-as="opt" t-key="opt.value">
                                    <option t-att-value="opt.value" t-att-selected="state.form.due_in === opt.value"><t t-esc="opt.label"/></option>
                                </t>
                            </select>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Due On</label>
                            <t t-if="state.form.due_in === 'custom'">
                                <input class="sf-form-input" type="date" t-att-value="state.form.due_on_custom" t-on-input="(ev) => this.onField('due_on_custom', ev.target.value)"/>
                            </t>
                            <t t-else="">
                                <div class="sf-form-input" style="background:#f7f8fa;color:#6c757d;display:flex;align-items:center;"><t t-esc="dueOnDisplay"/></div>
                            </t>
                        </div>
                    </div>

                    <div class="sf-form-field sf-wo-form-field-full sf-wo-divider-row">
                        <label class="sf-form-label">Issues associated with this work order</label>
                        <table class="sf-task-tbl sf-linked-issues-tbl">
                            <thead>
                                <tr>
                                    <th>Issue Name</th>
                                    <th>Issue Description</th>
                                    <th style="width:110px">Attachments</th>
                                </tr>
                            </thead>
                            <tbody>
                                <t t-foreach="state.linkedIssues" t-as="iss" t-key="iss.id">
                                    <tr>
                                        <td><t t-esc="iss.name"/></td>
                                        <td><t t-esc="iss.description || '-'"/></td>
                                        <td class="sf-task-remove"><button type="button" class="sf-task-remove-btn" t-on-click="() => this.onRemoveLinkedIssue(iss.id)">&#10005;</button></td>
                                    </tr>
                                </t>
                            </tbody>
                        </table>
                        <button type="button" class="sf-add-task-btn sf-wo-issues-add-btn" t-on-click="onOpenIssuePicker">+ Add</button>
                    </div>

                    <div class="sf-form-field sf-wo-form-field-full sf-wo-divider-row">
                        <label class="sf-form-label">Asset Condition</label>
                        <select class="sf-form-select" t-on-change="(ev) => this.onField('asset_condition', ev.target.value)">
                            <option value="" t-att-selected="!state.form.asset_condition">Asset Condition</option>
                            <t t-foreach="assetConditionOptions" t-as="opt" t-key="opt.value">
                                <option t-att-value="opt.value" t-att-selected="state.form.asset_condition === opt.value"><t t-esc="opt.label"/></option>
                            </t>
                        </select>
                    </div>

                    <div class="sf-form-field sf-wo-form-field-full sf-wo-divider-row">
                        <label class="sf-form-label">Comments</label>
                        <input class="sf-form-input" type="text" t-att-value="state.form.notes" t-on-input="(ev) => this.onField('notes', ev.target.value)" placeholder="Comments"/>
                    </div>
                </div>

                <div class="sf-wo-form-col-right">
                    <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:12px;">
                        <div style="display:flex; align-items:center; gap:10px;">
                            <span class="sf-form-label" style="margin:0;">Work Order Status</span>
                            <span class="sf-badge sf-badge-info"><t t-esc="state.resId ? stateLabel : 'New'"/></span>
                        </div>
                        <span class="sf-explore-link" t-on-click="onOpenNotesModal">Notes / Progress Updates (<t t-esc="state.notesList.length"/>)</span>
                    </div>
                    <t t-if="state.associatedReminder">
                        <div class="sf-task-recurring-hint" style="margin-left:0;margin-bottom:10px;">
                            Reminders associated with this Work Order: <t t-esc="state.associatedReminder.task_name"/>
                            <t t-if="state.associatedReminder.due_date"> (due <t t-esc="this._formatDatePart(state.associatedReminder.due_date)"/>)</t>
                        </div>
                    </t>
                    <t t-if="state.form.vehicle_id">
                    <div class="sf-task-recurring-hint" style="margin-left:0;margin-bottom:14px;">
                        Save this work order to create it. Once created, the technician will be notified about this work order. Service Tasks, Costs, Images and Invoice# can be added after the Work Order is created.
                    </div>
                    <div class="sf-tasks-box">
                        <div style="display:flex; align-items:flex-start; justify-content:space-between; cursor:pointer;" t-on-click="onToggleServiceTasks">
                            <div>
                                <div class="sf-form-section-title">Service Tasks</div>
                                <div class="sf-task-recurring-hint" style="margin-left:0;margin-top:2px;">Add tasks now, or leave it to the technician.</div>
                            </div>
                            <svg t-att-style="state.showServiceTasks ? 'transform:rotate(180deg);' : ''" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#495057" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                        </div>
                        <t t-if="state.showServiceTasks">
                        <div class="sf-tpl-select-wrap" style="margin-top:10px;">
                            <button type="button" class="sf-form-select sf-tpl-select-btn" t-on-click="onToggleTemplateDropdown">
                                <span>Apply or Create a Template</span>
                            </button>
                            <t t-if="state.showTemplateDropdown">
                                <div class="sf-tpl-dropdown">
                                    <t t-foreach="state.templates" t-as="tpl" t-key="tpl.id">
                                        <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectTemplate(tpl.id)">
                                            <span><t t-esc="tpl.name"/></span>
                                        </div>
                                    </t>
                                    <t t-if="state.templates.length === 0">
                                        <div class="sf-dd-empty">No templates available</div>
                                    </t>
                                </div>
                            </t>
                        </div>

                        <table class="sf-task-tbl">
                            <thead>
                                <tr>
                                    <th>Task Name</th>
                                    <th style="width:110px">Parts (INR)</th>
                                    <th style="width:110px">Labor (INR)</th>
                                    <th style="width:110px">Total (INR)</th>
                                    <th style="width:32px"></th>
                                </tr>
                            </thead>
                            <tbody>
                                <t t-foreach="state.lines" t-as="line" t-key="line.key">
                                    <tr>
                                        <td><input class="sf-form-input" type="text" placeholder="Task Name" t-att-value="line.name" t-on-input="(ev) => this.onLineField(line, 'name', ev.target.value)"/></td>
                                        <td><input class="sf-form-input" type="number" t-att-value="line.parts_cost" t-on-input="(ev) => this.onLineField(line, 'parts_cost', ev.target.value)"/></td>
                                        <td><input class="sf-form-input" type="number" t-att-value="line.labor_cost" t-on-input="(ev) => this.onLineField(line, 'labor_cost', ev.target.value)"/></td>
                                        <td class="sf-task-total"><t t-esc="this.lineTotal(line)"/></td>
                                        <td class="sf-task-remove"><button type="button" class="sf-task-remove-btn" t-on-click="() => this.onRemoveLine(line)">&#10005;</button></td>
                                    </tr>
                                </t>
                            </tbody>
                        </table>

                        <div class="sf-task-add-row">
                            <button type="button" class="sf-add-task-btn" t-on-click="onOpenServiceTaskPicker">+ Add Task</button>
                        </div>

                        <table class="sf-task-tbl">
                            <tbody>
                                <tr class="sf-task-tbl-total-row">
                                    <td>Total</td>
                                    <td style="width:110px"><t t-esc="taskTotals.parts"/></td>
                                    <td style="width:110px"><t t-esc="taskTotals.labor"/></td>
                                    <td style="width:110px"><t t-esc="taskTotals.subtotal"/></td>
                                    <td style="width:32px"></td>
                                </tr>
                            </tbody>
                        </table>

                        <div class="sf-tasks-summary">
                            <div class="sf-form-field sf-inline-form-field">
                                <label class="sf-form-label">Discount</label>
                                <div class="sf-input-suffix-wrap">
                                    <input class="sf-form-input" type="number" t-att-value="state.form.discount" t-on-input="(ev) => this.onField('discount', ev.target.value)"/>
                                    <span class="sf-input-suffix">INR</span>
                                </div>
                            </div>
                            <div class="sf-form-field sf-inline-form-field">
                                <label class="sf-form-label">Tax</label>
                                <div class="sf-input-suffix-wrap">
                                    <input class="sf-form-input" type="number" t-att-value="state.form.tax_amount" t-on-input="(ev) => this.onField('tax_amount', ev.target.value)"/>
                                    <span class="sf-input-suffix">INR</span>
                                </div>
                            </div>
                            <div class="sf-form-field sf-inline-form-field">
                                <label class="sf-form-label">Grand Total</label>
                                <div class="sf-form-input" style="background:#f7f8fa;color:#112b3c;display:flex;align-items:center;font-weight:600;"><t t-esc="grandTotalDisplay"/></div>
                            </div>
                        </div>
                        </t>
                    </div>

                    <div class="sf-form-field sf-mileage-comments-field" style="margin-top:16px;">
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

                    <t t-if="state.resId">
                    <div class="sf-form-field sf-mileage-comments-field" style="margin-top:16px;">
                        <label class="sf-form-label">Invoice #</label>
                        <input class="sf-form-input" type="text" placeholder="Invoice #" t-att-value="state.form.invoice_number" t-on-input="(ev) => this.onField('invoice_number', ev.target.value)"/>
                    </div>
                    </t>
                    </t>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ TECHNICIAN PICKER MODAL ═══════════════ -->
    <t t-if="state.showTechnicianPicker">
        <div class="sf-mf-overlay" t-on-click="onCloseTechnicianPicker">
            <div class="sf-tech-picker-dialog" t-on-click.stop="() => {}">
                <div class="sf-mf-header">
                    <span>Select Technician</span>
                    <button class="sf-mf-close" t-on-click="onCloseTechnicianPicker">&#10005;</button>
                </div>
                <div class="sf-tech-picker-body">
                    <table class="sf-task-tbl">
                        <thead>
                            <tr>
                                <th>Name</th>
                                <th>Rate/Hour</th>
                                <th>Working Days</th>
                                <th>Working Hours</th>
                            </tr>
                        </thead>
                        <tbody>
                            <t t-if="state.technicians.length === 0">
                                <tr>
                                    <td colspan="4" class="sf-empty-table-row">No Records</td>
                                </tr>
                            </t>
                            <t t-foreach="state.technicians" t-as="tech" t-key="tech.id">
                                <tr class="sf-tech-picker-row" t-att-class="this.isSel(tech.id, state.draftTechnicianId) ? 'sf-tech-picker-row-active' : ''" t-on-click="() => this.onSelectTechnicianRow(tech.id)">
                                    <td><t t-esc="tech.name"/></td>
                                    <td><t t-esc="tech.rate_per_hour || '-'"/></td>
                                    <td><t t-esc="tech.working_days || '-'"/></td>
                                    <td><t t-esc="tech.working_hours || '-'"/></td>
                                </tr>
                            </t>
                        </tbody>
                    </table>
                </div>
                <div class="sf-mf-footer">
                    <button class="sf-mf-apply-btn" t-on-click="onConfirmTechnicianSelection">Select</button>
                </div>
            </div>
        </div>
    </t>

    <t t-if="state.showAssistantTechnicianPicker">
        <div class="sf-mf-overlay" t-on-click="onCloseAssistantTechnicianPicker">
            <div class="sf-tech-picker-dialog" t-on-click.stop="() => {}">
                <div class="sf-mf-header">
                    <span>Assign Assistant Technicians</span>
                    <button class="sf-mf-close" t-on-click="onCloseAssistantTechnicianPicker">&#10005;</button>
                </div>
                <div class="sf-tech-picker-body">
                    <table class="sf-task-tbl">
                        <thead>
                            <tr>
                                <th style="width:32px"></th>
                                <th>Name</th>
                                <th>Rate/Hour</th>
                                <th>Working Days</th>
                                <th>Working Hours</th>
                            </tr>
                        </thead>
                        <tbody>
                            <t t-if="state.technicians.length === 0">
                                <tr>
                                    <td colspan="5" class="sf-empty-table-row">No Records</td>
                                </tr>
                            </t>
                            <t t-foreach="state.technicians" t-as="tech" t-key="tech.id">
                                <tr class="sf-tech-picker-row" t-att-class="state.draftAssistantTechnicianIds.includes(tech.id) ? 'sf-tech-picker-row-active' : ''" t-on-click="() => this.onToggleAssistantTechnicianRow(tech.id)">
                                    <td><input type="checkbox" t-att-checked="state.draftAssistantTechnicianIds.includes(tech.id)" t-on-click.stop="() => this.onToggleAssistantTechnicianRow(tech.id)"/></td>
                                    <td><t t-esc="tech.name"/></td>
                                    <td><t t-esc="tech.rate_per_hour || '-'"/></td>
                                    <td><t t-esc="tech.working_days || '-'"/></td>
                                    <td><t t-esc="tech.working_hours || '-'"/></td>
                                </tr>
                            </t>
                        </tbody>
                    </table>
                </div>
                <div class="sf-mf-footer">
                    <button class="sf-mf-apply-btn" t-on-click="onConfirmAssistantTechnicianSelection">Select</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ ISSUE PICKER MODAL ═══════════════ -->
    <t t-if="state.showIssuePicker">
        <div class="sf-mf-overlay" t-on-click="onCloseIssuePicker">
            <div class="sf-issue-picker-dialog" t-on-click.stop="() => {}">
                <div class="sf-issue-picker-tagbar">
                    <t t-foreach="draftLinkedIssues" t-as="iss" t-key="iss.id">
                        <span class="sf-issue-picker-chip">
                            <t t-esc="iss.name"/>
                            <span class="sf-issue-picker-chip-remove" t-on-click="() => this.onToggleDraftIssue(iss.id)">&#10005;</span>
                        </span>
                    </t>
                    <input class="sf-issue-picker-search" type="text" t-att-value="state.issuePickerSearch" t-on-input="onIssuePickerSearchInput" placeholder="Search issues"/>
                    <span class="sf-issue-picker-close" t-on-click="onCloseIssuePicker">&#10005;</span>
                </div>
                <div class="sf-issue-picker-body">
                    <div class="sf-issue-picker-create-row" t-on-click="onOpenQuickAddIssue">Create a new Issue</div>
                    <t t-foreach="filteredPickerIssues" t-as="iss" t-key="iss.id">
                        <label class="sf-issue-picker-item">
                            <input type="checkbox" t-att-checked="state.draftLinkedIssueIds.includes(iss.id)" t-on-change="() => this.onToggleDraftIssue(iss.id)"/>
                            <span><t t-esc="iss.name"/></span>
                        </label>
                    </t>
                    <t t-if="filteredPickerIssues.length === 0">
                        <div class="sf-dd-empty">No issues found for this asset</div>
                    </t>
                </div>
                <div class="sf-mf-footer">
                    <button class="sf-mf-apply-btn" t-on-click="onConfirmIssuePicker">Ok</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ CREATE A NEW ISSUE MODAL (nested, launched from the
         Issue picker's "Create a new Issue" — Asset is locked to this work
         order's vehicle) ═══════════════ -->
    <t t-if="state.showQuickAddIssueModal">
        <div class="sf-mf-overlay" t-on-click="onCloseQuickAddIssueModal">
            <div class="sf-quickissue-dialog" t-on-click.stop="() => {}">
                <div class="sf-mf-header">
                    <span>Add Issue</span>
                    <button class="sf-mf-close" t-on-click="onCloseQuickAddIssueModal">&#10005;</button>
                </div>
                <div class="sf-quickissue-body">
                    <div style="display:flex; gap:40px; align-items:flex-start;">
                        <div style="flex:1 1 55%; min-width:0;">
                            <div class="sf-mileage-top-row">
                                <div class="sf-form-field sf-form-field-vehicle">
                                    <label class="sf-form-label">Asset</label>
                                    <div class="sf-form-input" style="background:#f7f8fa;color:#6c757d;display:flex;align-items:center;"><t t-esc="selectedVehicle ? selectedVehicle.name : '-'"/></div>
                                </div>
                                <div class="sf-form-field sf-form-field-vehicle">
                                    <label class="sf-form-label">Odometer</label>
                                    <div class="sf-input-suffix-wrap">
                                        <input class="sf-form-input" t-att-class="quickAddOdometerConflictMessage or (state.quickAddAttemptedSave and state.quickAddForm.odometer === '') ? 'sf-input-invalid' : ''" type="number" placeholder="Odometer" t-att-value="state.quickAddForm.odometer" t-on-input="(ev) => this.onQuickAddField('odometer', ev.target.value)"/>
                                        <span class="sf-input-suffix">Km</span>
                                    </div>
                                    <t t-if="lastOdoHint">
                                        <div class="sf-task-recurring-hint" style="margin-left:0;"><t t-esc="lastOdoHint"/></div>
                                    </t>
                                    <t t-if="quickAddShowHighOdometerWarning">
                                        <div class="sf-required-msg">Unusually high odometer reading detected. Kindly validate for accuracy.</div>
                                    </t>
                                    <t t-if="quickAddOdometerConflictMessage">
                                        <div class="sf-required-msg"><t t-esc="quickAddOdometerConflictMessage"/></div>
                                    </t>
                                    <t t-if="state.quickAddAttemptedSave and state.quickAddForm.odometer === ''">
                                        <div class="sf-required-msg">This is required</div>
                                    </t>
                                </div>
                            </div>

                            <div class="sf-mileage-top-row">
                                <div class="sf-form-field sf-form-field-vehicle">
                                    <label class="sf-form-label">Issue</label>
                                    <input class="sf-form-input" type="text" t-att-class="state.quickAddAttemptedSave and !state.quickAddForm.name ? 'sf-input-invalid' : ''" t-att-value="state.quickAddForm.name" t-on-input="(ev) => this.onQuickAddField('name', ev.target.value)" placeholder="Issue Name"/>
                                    <t t-if="state.quickAddAttemptedSave and !state.quickAddForm.name">
                                        <div class="sf-required-msg">This is required</div>
                                    </t>
                                </div>
                            </div>

                            <div class="sf-mileage-top-row">
                                <div class="sf-form-field sf-form-field-vehicle">
                                    <label class="sf-form-label">Issue Description</label>
                                    <input class="sf-form-input" type="text" t-att-value="state.quickAddForm.description" t-on-input="(ev) => this.onQuickAddField('description', ev.target.value)" placeholder="Describe the issue"/>
                                </div>
                            </div>

                            <div class="sf-mileage-top-row">
                                <div class="sf-form-field sf-form-field-vehicle">
                                    <label class="sf-form-label">Reported Date</label>
                                    <input class="sf-form-input" type="date" t-att-value="state.quickAddForm.reported_date" t-on-change="(ev) => this.onQuickAddField('reported_date', ev.target.value)"/>
                                </div>
                                <div class="sf-form-field sf-form-field-vehicle">
                                    <label class="sf-form-label">Reported Time</label>
                                    <input class="sf-form-input" type="time" t-att-value="state.quickAddForm.reported_time" t-on-change="(ev) => this.onQuickAddField('reported_time', ev.target.value)"/>
                                </div>
                            </div>

                            <div class="sf-mileage-top-row">
                                <div class="sf-form-field sf-form-field-vehicle">
                                    <label class="sf-form-label">Reported By</label>
                                    <select class="sf-form-select" t-on-change="(ev) => this.onQuickAddField('reported_by_id', ev.target.value)">
                                        <t t-foreach="state.users" t-as="u" t-key="u.id">
                                            <option t-att-value="u.id" t-att-selected="this.isSel(u.id, state.quickAddForm.reported_by_id)"><t t-esc="u.name"/></option>
                                        </t>
                                    </select>
                                </div>
                                <div class="sf-form-field sf-form-field-vehicle">
                                    <label class="sf-form-label">Source</label>
                                    <div class="sf-form-input" style="background:#f7f8fa;color:#6c757d;display:flex;align-items:center;"><t t-esc="quickAddSourceLabel"/></div>
                                </div>
                            </div>

                            <div class="sf-form-field sf-mileage-comments-field">
                                <label class="sf-form-label">Comments</label>
                                <input class="sf-form-input" type="text" t-att-value="state.quickAddForm.comments" t-on-input="(ev) => this.onQuickAddField('comments', ev.target.value)" placeholder="Comments"/>
                            </div>

                            <div class="sf-form-field sf-mileage-comments-field">
                                <div class="sf-attach-label-row">
                                    <label class="sf-form-label">Attachments</label>
                                    <t t-if="state.quickAddForm.attachments.length">
                                        <span class="sf-attach-count-badge"><t t-esc="state.quickAddForm.attachments.length"/></span>
                                    </t>
                                </div>
                                <div class="sf-attach-dropzone"
                                     t-on-dragover.prevent="() => {}"
                                     t-on-drop.prevent="onQuickAddAttachmentDrop"
                                     t-on-click="onQuickAddClickAttachmentZone">
                                    <span>Drag &amp; drop your files here <a class="sf-attach-browse-link" t-on-click.stop="onQuickAddClickAttachmentZone">or click to select file</a></span>
                                </div>
                                <input type="file" multiple="multiple" class="sf-attach-file-input" t-ref="quickAddAttachmentInput" t-on-change="onQuickAddAttachmentFileChange" style="display:none;"/>
                                <t t-if="state.quickAddForm.attachments.length">
                                    <div class="sf-attach-list">
                                        <t t-foreach="state.quickAddForm.attachments" t-as="att" t-key="att.key">
                                            <div class="sf-attach-item">
                                                <span class="sf-attach-item-name"><t t-esc="att.name"/></span>
                                                <span class="sf-attach-item-remove" t-on-click="() => this.onQuickAddRemoveAttachment(att.key)">&#10005;</span>
                                            </div>
                                        </t>
                                    </div>
                                </t>
                            </div>
                        </div>

                        <div style="flex:0 0 200px;">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Status</label>
                                <div>
                                    <span class="sf-badge sf-badge-info">New</span>
                                </div>
                            </div>
                            <div class="sf-form-field" style="margin-top:14px;">
                                <label class="sf-form-label">Priority</label>
                                <select class="sf-form-select" t-att-class="state.quickAddAttemptedSave and !state.quickAddForm.priority ? 'sf-input-invalid' : ''" t-on-change="(ev) => this.onQuickAddField('priority', ev.target.value)">
                                    <option value="" t-att-selected="state.quickAddForm.priority === ''">Select Priority</option>
                                    <option value="low" t-att-selected="state.quickAddForm.priority === 'low'">Low</option>
                                    <option value="medium" t-att-selected="state.quickAddForm.priority === 'medium'">Medium</option>
                                    <option value="high" t-att-selected="state.quickAddForm.priority === 'high'">High</option>
                                </select>
                                <t t-if="state.quickAddAttemptedSave and !state.quickAddForm.priority">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>
                            <label style="display:flex;align-items:center;gap:6px;margin-top:14px;font-size:13px;color:#333;cursor:pointer;">
                                <input type="checkbox" t-att-checked="state.quickAddForm.out_of_service" t-on-change="(ev) => this.onQuickAddField('out_of_service', ev.target.checked)"/>
                                Asset out of service
                            </label>
                        </div>
                    </div>
                </div>
                <div class="sf-mf-footer">
                    <button class="sf-mf-apply-btn" t-att-disabled="!state.quickAddForm.name" t-on-click="onSaveQuickAddIssue">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ SERVICE TASK PICKER MODAL ═══════════════ -->
    <t t-if="state.showServiceTaskPicker">
        <div class="sf-mf-overlay" t-on-click="onCloseServiceTaskPicker">
            <div class="sf-task-picker-modal" t-on-click.stop="() => {}">
                <div class="sf-mf-header">
                    <span>Select or Create a Service Task</span>
                    <button class="sf-mf-close" t-on-click="onCloseServiceTaskPicker">&#10005;</button>
                </div>
                <div class="sf-task-picker-body">
                    <input class="sf-form-input" placeholder="Select or Create a Service Task"
                           t-att-value="state.serviceTaskPickerSearch" t-on-input="onServiceTaskPickerSearchInput"/>
                    <a class="sf-task-picker-create-row" t-on-click="onOpenAddTask">Create a new Service Task</a>
                    <div class="sf-tpl-lib-list sf-task-picker-list">
                        <t t-if="filteredServiceTasks.length === 0">
                            <div class="sf-tpl-lib-empty">No tasks found.</div>
                        </t>
                        <t t-foreach="serviceTaskGroups" t-as="grp" t-key="grp.name">
                            <div class="sf-tpl-col-hdr sf-task-picker-group-name"><t t-esc="grp.name"/></div>
                            <t t-foreach="grp.tasks" t-as="tk" t-key="tk.id">
                                <label class="sf-tpl-lib-item">
                                    <input type="checkbox" t-att-checked="state.taskPickerSelected.includes(tk.id)" t-on-change="() => this.onToggleServiceTaskSelect(tk.id)"/>
                                    <span><t t-esc="tk.name"/></span>
                                </label>
                            </t>
                        </t>
                    </div>
                </div>
                <div class="sf-mf-footer">
                    <button class="sf-mf-apply-btn" t-on-click="onConfirmServiceTaskPicker">Ok</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ ADD SERVICE TASK MODAL (launched from the Service Task
         picker's "Create a new Service Task") ═══════════════ -->
    <t t-if="state.showAddTaskModal">
        <div class="sf-tpl-modal-overlay">
            <div class="sf-task-modal">
                <div class="sf-task-modal-hdr">
                    <span><t t-esc="state.newTask.id ? 'Edit Service Task' : 'Add Service Task'"/></span>
                    <button class="sf-mf-close" t-on-click="onCloseAddTask">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-grid">
                        <div class="sf-form-col">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Service task name</label>
                                <input t-attf-class="sf-form-input{{ state.attemptedSaveTask and !state.newTask.name ? ' sf-input-invalid' : '' }}" type="text" placeholder="Service task name" t-att-value="state.newTask.name" t-on-input="(ev) => state.newTask.name = ev.target.value"/>
                                <t t-if="state.attemptedSaveTask and !state.newTask.name">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>
                        </div>
                        <div class="sf-form-col">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Service Task Category</label>
                                <div class="sf-tpl-select-wrap sf-part-category-wrap">
                                    <button type="button" class="sf-form-select sf-tpl-select-btn" t-on-click="onToggleTaskCategoryDropdown">
                                        <span><t t-esc="taskCategoryName"/></span>
                                    </button>
                                    <t t-if="state.showTaskCategoryDropdown">
                                        <div class="sf-tpl-dropdown">
                                            <div class="sf-tpl-dropdown-item sf-tpl-create-item" t-on-click="onOpenAddTaskCategoryModal">Create a new Service Task Category</div>
                                            <t t-if="state.taskCategories.length === 0">
                                                <div class="sf-tpl-dropdown-empty">No options</div>
                                            </t>
                                            <t t-foreach="state.taskCategories" t-as="c" t-key="c.id">
                                                <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectTaskCategory(c)">
                                                    <span><t t-esc="c.name"/></span>
                                                </div>
                                            </t>
                                        </div>
                                    </t>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="sf-form-field">
                        <label class="sf-form-label">Comments</label>
                        <input class="sf-form-input" type="text" placeholder="Comments" t-att-value="state.newTask.comments" t-on-input="(ev) => state.newTask.comments = ev.target.value"/>
                    </div>

                    <div class="sf-task-parts-box">
                        <div class="sf-task-parts-hint">These will be suggested as defaults when this task is used in a work order.</div>
                        <div class="sf-form-label">Suggested Parts</div>
                        <t t-if="state.newTask.parts.length === 0">
                            <div class="sf-tpl-lib-empty">No parts added yet.</div>
                        </t>
                        <t t-else="">
                            <table class="sf-task-parts-table">
                                <thead>
                                    <tr>
                                        <th>PART NAME</th>
                                        <th>PART #</th>
                                        <th></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <t t-foreach="state.newTask.parts" t-as="part" t-key="part.key">
                                        <tr>
                                            <td><t t-esc="this.productNameById(part.product_id)"/></td>
                                            <td class="sf-task-parts-table-code"><t t-esc="this.productCodeById(part.product_id) || '—'"/></td>
                                            <td class="sf-task-parts-table-remove">
                                                <button type="button" class="sf-task-remove-btn" t-on-click="() => this.onRemovePart(part)">&#10005;</button>
                                            </td>
                                        </tr>
                                    </t>
                                </tbody>
                            </table>
                        </t>
                        <a class="sf-tpl-new-task-link sf-task-select-part-link" t-on-click="onOpenTaskPartsModal">+ Add Suggested Parts</a>
                    </div>

                    <div class="sf-form-field">
                        <label class="sf-form-label">Est. Labor Time</label>
                        <div class="sf-labor-time-row">
                            <select class="sf-form-select" t-on-change="(ev) => state.newTask.hours = ev.target.value">
                                <t t-foreach="hourOptions" t-as="h" t-key="h">
                                    <option t-att-value="h" t-att-selected="h === state.newTask.hours"><t t-esc="h"/></option>
                                </t>
                            </select>
                            <span>hrs</span>
                            <select class="sf-form-select" t-on-change="(ev) => state.newTask.minutes = ev.target.value">
                                <t t-foreach="minuteOptions" t-as="m" t-key="m">
                                    <option t-att-value="m" t-att-selected="m === state.newTask.minutes"><t t-esc="m"/></option>
                                </t>
                            </select>
                            <span>min</span>
                        </div>
                    </div>

                    <label class="sf-mf-checkbox-row2">
                        <input type="checkbox" t-att-checked="state.newTask.is_recurring" t-on-change="(ev) => state.newTask.is_recurring = ev.target.checked"/>
                        Recurring task
                    </label>
                    <div class="sf-task-recurring-hint">Recurring reminders can only be set for recurring service tasks</div>
                    <label class="sf-mf-checkbox-row2">
                        <input type="checkbox" t-att-checked="state.newTask.apply_to_all" t-on-change="(ev) => state.newTask.apply_to_all = ev.target.checked"/>
                        Apply to all assets
                    </label>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveNewTask">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ ADD SERVICE TASK CATEGORY MODAL (nested) ═══════════════ -->
    <t t-if="state.showAddTaskCategoryModal">
        <div class="sf-tpl-modal-overlay">
            <div class="sf-add-category-modal">
                <div class="sf-task-modal-hdr">
                    <span>Add Service Task Category</span>
                    <button class="sf-mf-close" t-on-click="onCloseAddTaskCategoryModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Service Task Category</label>
                        <input class="sf-form-input" type="text" placeholder="Service Task Category" t-att-value="state.newTaskCategoryName" t-on-input="(ev) => state.newTaskCategoryName = ev.target.value"/>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveNewTaskCategory">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ SELECT SUGGESTED PARTS MODAL (nested) ═══════════════ -->
    <t t-if="state.showTaskPartsModal">
        <div class="sf-tpl-modal-overlay">
            <div class="sf-line-parts-modal">
                <div class="sf-task-modal-hdr">
                    <span>Select Suggested Parts from Inventory</span>
                    <div class="sf-hdr-right">
                        <button type="button" class="sf-save-btn" t-on-click="onOpenAddPartModal">Add Part</button>
                        <button class="sf-mf-close" t-on-click="onCloseTaskPartsModal">&#10005;</button>
                    </div>
                </div>
                <div class="sf-task-picker-body">
                    <input class="sf-form-input" placeholder="Search Parts"
                           t-att-value="state.taskPartsSearch" t-on-input="(ev) => state.taskPartsSearch = ev.target.value"/>
                    <table class="sf-line-parts-tbl">
                        <thead>
                            <tr>
                                <th style="width:32px"></th>
                                <th>Part Name</th>
                                <th>Part #</th>
                            </tr>
                        </thead>
                        <tbody>
                            <t t-if="filteredTaskParts.length === 0">
                                <tr><td colspan="3" class="sf-line-parts-empty">No Records</td></tr>
                            </t>
                            <t t-foreach="filteredTaskParts" t-as="p" t-key="p.id">
                                <tr>
                                    <td><input type="checkbox" t-att-checked="state.taskPartsSelected.includes(p.id)" t-on-change="() => this.onToggleTaskPartSelect(p.id)"/></td>
                                    <td><t t-esc="p.name"/></td>
                                    <td><t t-esc="p.default_code || '—'"/></td>
                                </tr>
                            </t>
                        </tbody>
                    </table>
                </div>
                <div class="sf-task-modal-footer sf-line-parts-footer">
                    <ul class="sf-line-parts-pager">
                        <li class="disabled"><i class="fa fa-angle-double-left"/></li>
                        <li class="disabled"><i class="fa fa-angle-left"/></li>
                        <li class="disabled"><i class="fa fa-angle-right"/></li>
                        <li class="disabled"><i class="fa fa-angle-double-right"/></li>
                    </ul>
                    <span class="sf-line-parts-pagination">Showing <t t-esc="filteredTaskParts.length ? 1 : 0"/> to <t t-esc="filteredTaskParts.length"/> of <t t-esc="filteredTaskParts.length"/></span>
                </div>
                <div class="sf-task-parts-select-footer">
                    <span>Select one or more parts to suggest for this task.</span>
                    <div class="sf-hdr-right">
                        <button class="sf-cancel-btn" t-on-click="onCloseTaskPartsModal">Cancel</button>
                        <button class="sf-save-btn" t-on-click="onConfirmTaskParts">Submit</button>
                    </div>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ ADD PART MODAL (quick-create product, nested) ═══════════════ -->
    <t t-if="state.showAddPartModal">
        <div class="sf-tpl-modal-overlay">
            <div class="sf-add-part-modal">
                <div class="sf-task-modal-hdr">
                    <span>Add Part</span>
                    <button class="sf-mf-close" t-on-click="onCloseAddPartModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-add-part-body">
                    <div class="sf-add-part-photo">
                        <div class="sf-add-part-photo-circle" t-on-click="onClickPartPhoto">
                            <t t-if="state.newPart.photo">
                                <img t-att-src="state.newPart.photo" class="sf-add-part-photo-img"/>
                            </t>
                            <t t-else="">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                <span>Upload Photo</span>
                            </t>
                        </div>
                        <input type="file" accept="image/*" class="sf-add-part-photo-input" t-ref="partPhotoInput" t-on-change="onPartPhotoChange"/>
                    </div>
                    <div class="sf-add-part-fields">
                        <div class="sf-form-field">
                            <label class="sf-form-label">Part Category</label>
                            <div class="sf-tpl-select-wrap sf-part-category-wrap">
                                <button type="button" class="sf-form-select sf-tpl-select-btn" t-on-click="onTogglePartCategoryDropdown">
                                    <span><t t-esc="state.newPart.category_name || 'Select or Create a Part Category'"/></span>
                                </button>
                                <t t-if="state.showPartCategoryDropdown">
                                    <div class="sf-tpl-dropdown">
                                        <div class="sf-tpl-dropdown-item sf-tpl-create-item" t-on-click="onOpenAddCategoryModal">Create a new Part Category</div>
                                        <t t-if="state.partCategories.length === 0">
                                            <div class="sf-tpl-dropdown-empty">No options</div>
                                        </t>
                                        <t t-foreach="state.partCategories" t-as="cat" t-key="cat.id">
                                            <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectPartCategory(cat)">
                                                <span><t t-esc="cat.name"/></span>
                                            </div>
                                        </t>
                                    </div>
                                </t>
                            </div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Part Name</label>
                            <input t-attf-class="sf-form-input{{ state.attemptedSavePart and !state.newPart.name ? ' sf-input-invalid' : '' }}" type="text" placeholder="Part Name" t-att-value="state.newPart.name" t-on-input="(ev) => state.newPart.name = ev.target.value"/>
                            <t t-if="state.attemptedSavePart and !state.newPart.name">
                                <div class="sf-required-msg">Part Name is required</div>
                            </t>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Part #</label>
                            <input class="sf-form-input" type="text" placeholder="Part #" t-att-value="state.newPart.default_code" t-on-input="(ev) => state.newPart.default_code = ev.target.value"/>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">UPC/Barcode</label>
                            <input class="sf-form-input" type="text" placeholder="UPC/Barcode" t-att-value="state.newPart.barcode" t-on-input="(ev) => state.newPart.barcode = ev.target.value"/>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Assigned Assets</label>
                            <div class="sf-tpl-select-wrap sf-part-category-wrap">
                                <button type="button" class="sf-form-select sf-tpl-select-btn" t-on-click="onToggleAssignedAssetsDropdown">
                                    <span><t t-esc="assignedAssetName"/></span>
                                </button>
                                <t t-if="state.showAssignedAssetsDropdown">
                                    <div class="sf-tpl-dropdown">
                                        <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectAssignedAsset(false)">
                                            <span>Assigned to all assets</span>
                                        </div>
                                        <t t-foreach="state.vehicles" t-as="v" t-key="v.id">
                                            <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectAssignedAsset(v.id)">
                                                <span><t t-esc="v.name"/></span>
                                            </div>
                                        </t>
                                    </div>
                                </t>
                            </div>
                        </div>
                        <div class="sf-form-field">
                            <label class="sf-form-label">Notes</label>
                            <input class="sf-form-input" type="text" placeholder="Notes" t-att-value="state.newPart.notes" t-on-input="(ev) => state.newPart.notes = ev.target.value"/>
                        </div>
                    </div>
                    </div>
                <div class="sf-add-part-batch-row">
                    <a class="sf-tpl-new-task-link sf-add-part-batch-link" t-on-click="onToggleAddPartBatch">
                        <svg t-att-class="state.showAddPartBatch ? 'sf-tpl-lib-group-arrow sf-tpl-lib-group-arrow-open' : 'sf-tpl-lib-group-arrow'" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>
                        <span class="sf-add-part-batch-title">Add Batch</span>
                        <span class="sf-add-part-batch-sub">(I have this part in stock)</span>
                    </a>
                </div>
                <t t-if="state.showAddPartBatch">
                    <div class="sf-add-part-batch-body">
                        <div class="sf-add-part-batch-hint">Add batch details if you already have this part in stock. This will create an inventory entry with the purchase and location information below.</div>

                        <div class="sf-batch-row">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Purchase Date</label>
                                <div class="sf-cal-wrap">
                                    <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onTogglePurchaseDateCalendar">
                                        <span t-att-class="state.newPart.batch.purchaseDate ? '' : 'sf-cal-placeholder'"><t t-esc="purchaseDateCalendarDisplay || 'Date'"/></span>
                                        <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                    </button>
                                    <t t-if="state.showPurchaseDateCalendar">
                                        <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                            <div class="sf-cal-header">
                                                <span class="sf-cal-title"><t t-esc="purchaseDateCalendarLabel"/></span>
                                                <button type="button" class="sf-cal-nav" t-on-click="onPurchaseDateCalendarNextMonth">&#8250;</button>
                                            </div>
                                            <div class="sf-cal-dropdown-row">
                                                <select class="sf-cal-select" t-on-change="onPurchaseDateCalendarMonthSelect">
                                                    <t t-foreach="purchaseDateCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                                        <option t-att-value="mo.value" t-att-selected="mo.value === state.purchaseDateCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                                    </t>
                                                </select>
                                                <select class="sf-cal-select" t-on-change="onPurchaseDateCalendarYearSelect">
                                                    <t t-foreach="purchaseDateCalendarYearOptions" t-as="yr" t-key="yr">
                                                        <option t-att-value="yr" t-att-selected="yr === state.purchaseDateCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                                    </t>
                                                </select>
                                            </div>
                                            <div class="sf-cal-weekdays">
                                                <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                            </div>
                                            <div class="sf-cal-grid">
                                                <t t-foreach="purchaseDateCalendarDays" t-as="c" t-key="c_index">
                                                    <button type="button"
                                                            t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.newPart.batch.purchaseDate ? ' sf-cal-day-selected' : '')"
                                                            t-att-disabled="c.muted"
                                                            t-on-click="() => this.onSelectPurchaseDate(c.iso)">
                                                        <t t-esc="c.day"/>
                                                    </button>
                                                </t>
                                            </div>
                                        </div>
                                    </t>
                                </div>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Vendor</label>
                                <input class="sf-form-input" type="text" placeholder="Vendor" t-att-value="state.newPart.batch.vendor" t-on-input="(ev) => state.newPart.batch.vendor = ev.target.value"/>
                            </div>
                        </div>

                        <div class="sf-batch-row">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Warehouse Location</label>
                                <div class="sf-tpl-select-wrap sf-part-category-wrap">
                                    <button type="button" class="sf-form-select sf-tpl-select-btn" t-on-click="onToggleBatchLocationDropdown">
                                        <span><t t-esc="state.newPart.batch.locationName || 'Select or Create a Location'"/></span>
                                    </button>
                                    <t t-if="state.showBatchLocationDropdown">
                                        <div class="sf-tpl-dropdown">
                                            <div class="sf-tpl-dropdown-item sf-tpl-create-item" t-on-click="onOpenAddBatchLocationModal">Create a new Location</div>
                                            <t t-if="state.batchLocations.length === 0">
                                                <div class="sf-tpl-dropdown-empty">No options</div>
                                            </t>
                                            <t t-foreach="state.batchLocations" t-as="loc" t-key="loc.id">
                                                <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectBatchLocation(loc)">
                                                    <span><t t-esc="loc.name"/></span>
                                                </div>
                                            </t>
                                        </div>
                                    </t>
                                </div>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Store Room</label>
                                <input class="sf-form-input" type="text" placeholder="Store Room" t-att-value="state.newPart.batch.storeRoom" t-on-input="(ev) => state.newPart.batch.storeRoom = ev.target.value"/>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Rack #</label>
                                <input class="sf-form-input" type="text" placeholder="Rack #" t-att-value="state.newPart.batch.rackNo" t-on-input="(ev) => state.newPart.batch.rackNo = ev.target.value"/>
                            </div>
                        </div>

                        <t t-if="state.newPart.batch.customFields.length">
                            <div class="sf-form-label">Custom Fields</div>
                            <t t-foreach="state.newPart.batch.customFields" t-as="cf" t-key="cf.key">
                                <div class="sf-custom-field-row">
                                    <div class="sf-form-field">
                                        <label class="sf-form-label">Detail Title</label>
                                        <input class="sf-form-input" type="text" t-att-value="cf.title" t-on-input="(ev) => cf.title = ev.target.value"/>
                                    </div>
                                    <div class="sf-form-field">
                                        <label class="sf-form-label">Detail</label>
                                        <input class="sf-form-input" type="text" t-att-value="cf.detail" t-on-input="(ev) => cf.detail = ev.target.value"/>
                                    </div>
                                    <span class="sf-custom-field-remove" t-on-click="() => this.onRemoveCustomField(cf.key)">&#10005;</span>
                                </div>
                            </t>
                        </t>
                        <button type="button" class="sf-cancel-btn sf-add-fields-btn" t-on-click="onAddCustomField">+ Add Fields</button>

                        <div class="sf-batch-row">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Purchase Quantity</label>
                                <input class="sf-form-input" type="number" placeholder="Purchase Quantity" t-att-value="state.newPart.batch.quantity" t-on-input="(ev) => state.newPart.batch.quantity = ev.target.value"/>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Cost/unit</label>
                                <input class="sf-form-input" type="number" placeholder="Cost/unit" t-att-value="state.newPart.batch.costPerUnit" t-on-input="(ev) => state.newPart.batch.costPerUnit = ev.target.value"/>
                            </div>
                            <div class="sf-form-field">
                                <label class="sf-form-label">Purchase Cost</label>
                                <input class="sf-form-input" type="number" placeholder="Purchase Cost" t-att-value="state.newPart.batch.purchaseCost" t-on-input="(ev) => state.newPart.batch.purchaseCost = ev.target.value"/>
                            </div>
                        </div>

                        <div class="sf-batch-row sf-batch-row-stacked">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Discount</label>
                                <input class="sf-form-input" type="number" placeholder="Discount" t-att-value="state.newPart.batch.discount" t-on-input="(ev) => state.newPart.batch.discount = ev.target.value"/>
                            </div>
                        </div>
                        <div class="sf-batch-row sf-batch-row-stacked">
                            <div class="sf-form-field">
                                <label class="sf-form-label">Tax</label>
                                <input class="sf-form-input" type="number" placeholder="Tax" t-att-value="state.newPart.batch.tax" t-on-input="(ev) => state.newPart.batch.tax = ev.target.value"/>
                            </div>
                        </div>

                        <div class="sf-batch-grand-total">
                            <span>Grand Total</span>
                            <span><t t-esc="batchGrandTotalDisplay"/></span>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Comments</label>
                            <input class="sf-form-input" type="text" placeholder="Comments" t-att-value="state.newPart.batch.comments" t-on-input="(ev) => state.newPart.batch.comments = ev.target.value"/>
                        </div>

                        <div class="sf-form-field">
                            <label class="sf-form-label">Attachments</label>
                            <div class="sf-attach-dropzone"
                                 t-on-dragover.prevent="() => {}"
                                 t-on-drop.prevent="onBatchAttachmentDrop"
                                 t-on-click="onClickBatchAttachmentZone">
                                <span>Drag &amp; drop your files here <a class="sf-attach-browse-link" t-on-click.stop="onClickBatchAttachmentZone">or click to select file</a></span>
                            </div>
                            <input type="file" multiple="multiple" class="sf-attach-file-input" t-ref="batchAttachmentInput" t-on-change="onBatchAttachmentFileChange" style="display:none;"/>
                            <t t-if="state.newPart.batch.attachments.length">
                                <div class="sf-attach-list">
                                    <t t-foreach="state.newPart.batch.attachments" t-as="att" t-key="att.key">
                                        <div class="sf-attach-item">
                                            <span class="sf-attach-item-name"><t t-esc="att.name"/></span>
                                            <span class="sf-attach-item-remove" t-on-click="() => this.onRemoveBatchAttachment(att.key)">&#10005;</span>
                                        </div>
                                    </t>
                                </div>
                            </t>
                        </div>
                    </div>
                </t>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveNewPart">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ ADD PART CATEGORY MODAL (nested) ═══════════════ -->
    <t t-if="state.showAddCategoryModal">
        <div class="sf-tpl-modal-overlay">
            <div class="sf-add-category-modal">
                <div class="sf-task-modal-hdr">
                    <span>Add Part Category</span>
                    <button class="sf-mf-close" t-on-click="onCloseAddCategoryModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Part Category</label>
                        <input class="sf-form-input" type="text" placeholder="Part Category" t-att-value="state.newCategoryName" t-on-input="(ev) => state.newCategoryName = ev.target.value"/>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveNewCategory">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ ADD BATCH LOCATION MODAL (nested) ═══════════════ -->
    <t t-if="state.showAddBatchLocationModal">
        <div class="sf-tpl-modal-overlay">
            <div class="sf-add-category-modal">
                <div class="sf-task-modal-hdr">
                    <span>Add Location</span>
                    <button class="sf-mf-close" t-on-click="onCloseAddBatchLocationModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Location</label>
                        <input class="sf-form-input" type="text" placeholder="Location" t-att-value="state.newBatchLocationName" t-on-input="(ev) => state.newBatchLocationName = ev.target.value"/>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveNewBatchLocation">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ NOTES / PROGRESS UPDATES MODAL ═══════════════ -->
    <t t-if="state.showNotesModal">
        <div class="sf-mf-overlay" t-on-click="onCloseNotesModal">
            <div class="sf-notes-modal" t-on-click.stop="() => {}">
                <div class="sf-mf-header">
                    <span>Notes / Progress Updates</span>
                    <button class="sf-mf-close" t-on-click="onCloseNotesModal">&#10005;</button>
                </div>
                <div class="sf-notes-modal-body">
                    <t t-if="state.notesList.length === 0">
                        <div class="sf-notes-empty">No Notes</div>
                    </t>
                    <t t-else="">
                        <t t-foreach="activityTimeline" t-as="n" t-key="n.key">
                            <div class="sf-note-item">
                                <div class="sf-note-item-meta">
                                    <t t-esc="n.dateDisplay"/> - <t t-esc="n.author_name"/>
                                    <t t-if="n.actionLabel"><span class="sf-badge sf-badge-secondary" style="margin-left:6px;"><t t-esc="n.actionLabel"/></span></t>
                                </div>
                                <t t-if="n.note">
                                    <div class="sf-note-item-text"><t t-esc="n.note"/></div>
                                </t>
                                <t t-if="n.issue_names and n.issue_names.length">
                                    <div class="sf-note-item-issues">
                                        <t t-foreach="n.issue_names" t-as="iname" t-key="iname">
                                            <span class="sf-note-issue-chip sf-note-issue-chip-static"><t t-esc="iname"/></span>
                                        </t>
                                    </div>
                                </t>
                            </div>
                        </t>
                    </t>
                </div>
                <div class="sf-notes-modal-composer">
                    <textarea class="sf-form-input sf-notes-textarea" placeholder="Add note / progress update" t-att-value="state.newNoteText" t-on-input="(ev) => state.newNoteText = ev.target.value"></textarea>
                    <t t-if="state.linkedIssues.length">
                        <div class="sf-notes-issues-label">Choose relevant issues for this note:</div>
                        <div class="sf-note-issue-chip-row">
                            <t t-foreach="state.linkedIssues" t-as="iss" t-key="iss.id">
                                <span t-attf-class="sf-note-issue-chip{{ state.newNoteIssueIds.includes(iss.id) ? ' sf-note-issue-chip-active' : '' }}" t-on-click="() => this.onToggleNoteIssue(iss.id)"><t t-esc="iss.name"/></span>
                            </t>
                        </div>
                    </t>
                </div>
                <div class="sf-mf-footer">
                    <button class="sf-mf-apply-btn" t-on-click="onSubmitNote">Submit</button>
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
        this.quickAddAttachmentInputRef = useRef("quickAddAttachmentInput");
        this.partPhotoInputRef = useRef("partPhotoInput");
        this.batchAttachmentInputRef = useRef("batchAttachmentInput");
        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap")) {
                this.state.showVehicleDropdown = false;
            }
            if (!ev.target.closest(".sf-tpl-select-wrap")) {
                this.state.showTemplateDropdown = false;
                this.state.showAssetConditionDropdown = false;
            }
            if (!ev.target.closest(".sf-part-category-wrap")) {
                this.state.showTaskCategoryDropdown = false;
                this.state.showPartCategoryDropdown = false;
                this.state.showAssignedAssetsDropdown = false;
                this.state.showBatchLocationDropdown = false;
            }
            if (!ev.target.closest(".sf-cal-wrap")) {
                this.state.showPurchaseDateCalendar = false;
            }
        });

        const params = this.props.action && this.props.action.params || {};
        this.state = useState({
            loading: true,
            attemptedSaveOrder: false,
            resId: params.resId || false,
            vehicles: [],
            users: [],
            stations: [],
            templates: [],
            technicians: [],
            allOpenIssues: [],
            linkedIssues: [],
            showNotesModal: false,
            notesList: [],
            newNoteText: "",
            newNoteIssueIds: [],
            lines: [],
            showVehicleDropdown: false,
            vehicleSearchText: "",
            activeMobTab: "details",
            showTemplateDropdown: false,
            showAssetConditionDropdown: false,
            showServiceTasks: true,
            showIssuePicker: false,
            issuePickerSearch: "",
            draftLinkedIssueIds: [],
            showQuickAddIssueModal: false,
            quickAddAttemptedSave: false,
            quickAddForm: {
                name: "",
                description: "",
                odometer: "",
                priority: "",
                reported_date: "",
                reported_time: "",
                reported_by_id: "",
                comments: "",
                out_of_service: false,
                attachments: [],
            },
            showTechnicianPicker: false,
            showAssistantTechnicianPicker: false,
            draftAssistantTechnicianIds: [],
            draftTechnicianId: "",
            serviceTasks: [],
            showServiceTaskPicker: false,
            serviceTaskPickerSearch: "",
            taskPickerSelected: [],
            taskCategories: [],
            products: [],
            showAddTaskModal: false,
            attemptedSaveTask: false,
            showTaskCategoryDropdown: false,
            showAddTaskCategoryModal: false,
            newTaskCategoryName: "",
            showTaskPartsModal: false,
            taskPartsSearch: "",
            taskPartsSelected: [],
            showAddPartModal: false,
            attemptedSavePart: false,
            showAddPartBatch: false,
            showPartCategoryDropdown: false,
            partCategories: [],
            showAddCategoryModal: false,
            newCategoryName: "",
            showAssignedAssetsDropdown: false,
            batchLocations: [],
            showBatchLocationDropdown: false,
            showAddBatchLocationModal: false,
            newBatchLocationName: "",
            purchaseDateCalendarMonth: new Date(),
            showPurchaseDateCalendar: false,
            newPart: {
                name: "", default_code: "", barcode: "", notes: "", photo: "", category_id: false, category_name: "", assigned_vehicle_id: false,
                batch: {
                    purchaseDate: new Date().toISOString().slice(0, 10),
                    vendor: "",
                    locationId: "", locationName: "",
                    storeRoom: "", rackNo: "",
                    quantity: "", costPerUnit: "", purchaseCost: "",
                    discount: "", tax: "",
                    comments: "",
                    attachments: [],
                    customFields: [],
                },
            },
            newTask: {
                id: false, name: "", category_id: "", comments: "",
                hours: 0, minutes: 0, is_recurring: false, apply_to_all: true,
                parts: [],
            },
            form: {
                name: "",
                vehicle_id: params.vehicleId || "",
                odometer: "",
                technician_id: "",
                purchase_order_number: "",
                repair_reason: "",
                repair_class: "",
                repair_site_id: "",
                priority: "",
                due_in: "",
                notes: params.notes || "",
                discount: "",
                tax_amount: "",
                invoice_number: "",
                attachments: [],
                create_date_display: "",
                created_by_name: "",
                lastOdoValue: null,
                lastOdoDate: "",
                odometer_date: "",
                odometer_time: "",
                state: "draft",
                started_on: "",
                completed_on: "",
                assistant_technician_ids: [],
                asset_condition: "",
                due_on_custom: "",
            },
            showPauseConfirm: false,
            showResumeConfirm: false,
            showCloseConfirm: false,
            associatedReminder: null,
            isDirty: false,
            showUnsavedChangesConfirm: false,
            showTechnicianChangeWarning: false,
            pendingTechnicianId: null,
        });

        if (params.issueIds && params.issueIds.length) {
            this._pendingIssueIds = params.issueIds;
        }

        onWillStart(async () => { await this._load(); });
    }

    async _load() {
        const [vehicles, users, stations, templates, technicians, serviceTasks, taskCategories] = await Promise.all([
            this.orm.searchRead("simply.fleet.vehicle", [], ["id", "name", "vehicle_type_id", "state"], { limit: 0, context: { active_test: false } }),
            this.orm.searchRead("res.users", [["share", "=", false]], ["id", "name"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.service.station", [], ["id", "name"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.service.template", [], ["id", "name"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.technician", [], ["id", "name", "rate_per_hour", "working_days", "working_hours"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.service.task", [], ["id", "name", "category_id"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.service.task.category", [], ["id", "name"], { limit: 0 }),
        ]);
        this.state.vehicles = vehicles.map(v => ({ ...v, type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-" }));
        this.state.users = users;
        this.state.stations = stations;
        this.state.templates = templates;
        this.state.technicians = technicians;
        this.state.serviceTasks = serviceTasks.map(t => ({
            ...t,
            category_name: Array.isArray(t.category_id) ? t.category_id[1].toUpperCase() : "",
        }));
        this.state.taskCategories = taskCategories;
        this.state.form.created_by_name = this.user.name;

        if (this.state.resId) {
            const rec = await this._loadExisting(this.state.resId);
            Object.assign(this.state.form, rec);
        } else {
            if (this._pendingIssueIds) {
                const issues = await this.orm.read("simply.fleet.issue", this._pendingIssueIds, ["id", "name", "description", "status"]);
                this.state.linkedIssues = issues;
            }
            /* New Work Order: default to the first vehicle (matching the
               reference app, which always pre-selects one) so the mobile
               layout — gated on vehicle_id being set — isn't left blank. */
            if (!this.state.form.vehicle_id && this.state.vehicles.length) {
                this.state.form.vehicle_id = this.state.vehicles[0].id;
            }
        }

        if (this.state.form.vehicle_id) await this._recomputeLastOdo();
        await this._loadOpenIssuesForVehicle();

        /* Odometer Reading's Date/Time are a capture-timestamp pair with no
           backing model field (reference app shows them pre-filled to the
           moment the page is opened) — default here rather than persist. */
        if (!this.state.form.odometer_date) {
            const now = new Date();
            this.state.form.odometer_date = now.toISOString().slice(0, 10);
            this.state.form.odometer_time = now.toTimeString().slice(0, 5);
        }

        this.state.loading = false;
    }

    async _loadExisting(resId) {
        const [rec] = await this.orm.read("simply.vehicle.work.order", [resId], [
            "name", "vehicle_id", "technician_id", "purchase_order_number", "odometer", "repair_reason",
            "repair_class", "repair_site_id", "priority", "due_in", "notes", "discount",
            "tax_amount", "invoice_number", "document_ids", "issue_ids", "work_order_line_ids",
            "create_date", "create_uid", "state", "started_on", "completed_on", "assistant_technician_ids", "asset_condition", "due_on", "reminder_id",
        ]);
        if (rec.reminder_id) {
            const [rem] = await this.orm.read("simply.fleet.maintenance.reminder", [rec.reminder_id[0]], ["id", "task_id", "due_date"]);
            this.state.associatedReminder = rem ? {
                id: rem.id,
                task_name: Array.isArray(rem.task_id) ? rem.task_id[1] : "-",
                due_date: rem.due_date || "",
            } : null;
        } else {
            this.state.associatedReminder = null;
        }
        if (rec.work_order_line_ids && rec.work_order_line_ids.length) {
            const lineRecs = await this.orm.read("simply.vehicle.work.order.line", rec.work_order_line_ids, ["name", "parts_cost", "labor_cost"]);
            this.state.lines = lineRecs.map(l => ({ key: "l" + (_lineSeq++), id: l.id, name: l.name, parts_cost: l.parts_cost || "", labor_cost: l.labor_cost || "" }));
        }
        if (rec.issue_ids && rec.issue_ids.length) {
            this.state.linkedIssues = await this.orm.read("simply.fleet.issue", rec.issue_ids, ["id", "name", "description", "status"]);
        }
        if (rec.document_ids && rec.document_ids.length) {
            const attRecs = await this.orm.read("ir.attachment", rec.document_ids, ["name"]);
            this.state.form.attachments = attRecs.map(a => ({ key: "a" + (_attachSeq++), id: a.id, name: a.name, isNew: false }));
        }
        return {
            name: rec.name,
            vehicle_id: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : "",
            technician_id: Array.isArray(rec.technician_id) ? rec.technician_id[0] : "",
            purchase_order_number: rec.purchase_order_number || "",
            odometer: rec.odometer || "",
            repair_reason: rec.repair_reason || "",
            repair_class: rec.repair_class || "",
            repair_site_id: Array.isArray(rec.repair_site_id) ? rec.repair_site_id[0] : "",
            priority: rec.priority || "not_set",
            due_in: rec.due_in || "",
            notes: rec.notes || "",
            discount: rec.discount || "",
            tax_amount: rec.tax_amount || "",
            invoice_number: rec.invoice_number || "",
            create_date_display: rec.create_date ? rec.create_date.slice(0, 10) : "",
            created_by_name: Array.isArray(rec.create_uid) ? rec.create_uid[1] : this.user.name,
            state: rec.state || "draft",
            started_on: rec.started_on || "",
            completed_on: rec.completed_on || "",
            assistant_technician_ids: rec.assistant_technician_ids || [],
            asset_condition: rec.asset_condition || "",
            due_on_custom: rec.due_in === "custom" && rec.due_on ? rec.due_on : "",
        };
    }

    async _loadOpenIssuesForVehicle() {
        if (!this.state.form.vehicle_id) { this.state.allOpenIssues = []; return; }
        this.state.allOpenIssues = await this.orm.searchRead(
            "simply.fleet.issue",
            [["vehicle_id", "=", parseInt(this.state.form.vehicle_id)], ["status", "!=", "closed"]],
            ["id", "name", "description"],
            { limit: 0 }
        );
    }

    isSel(id, formVal) { return String(id) === String(formVal); }

    get selectedVehicle() { return this.state.vehicles.find(v => this.isSel(v.id, this.state.form.vehicle_id)); }
    get filteredVehicles() {
        const kw = (this.state.vehicleSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.vehicles;
        return this.state.vehicles.filter(v => (v.name || "").toLowerCase().includes(kw));
    }
    vehicleStatusMeta(v) { return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active; }
    get selectedTechnician() { return this.state.technicians.find(t => this.isSel(t.id, this.state.form.technician_id)); }
    get selectedAssistantTechnicians() {
        const ids = this.state.form.assistant_technician_ids || [];
        return this.state.technicians.filter(t => ids.includes(t.id));
    }
    get assetConditionOptions() { return ASSET_CONDITION_OPTIONS; }
    get assetConditionMeta() {
        return ASSET_CONDITION_OPTIONS.find(o => o.value === this.state.form.asset_condition) || null;
    }

    get stateLabel() {
        return (WO_STATE_META[this.state.form.state] || WO_STATE_META.draft).label;
    }
    get timeSinceAcceptanceDisplay() {
        if (!this.state.form.started_on) return "-";
        return sfWoElapsedDisplay(this.state.form.started_on, this.state.form.completed_on || null);
    }
    get timeTakenToCompleteDisplay() {
        if (!this.state.form.started_on || !this.state.form.completed_on) return "-";
        return sfWoElapsedDisplay(this.state.form.started_on, this.state.form.completed_on);
    }
    get startedOnDisplay() {
        if (!this.state.form.started_on) return "-";
        return this.state.form.started_on.slice(0, 16).replace("T", " ");
    }
    get completedOnDisplay() {
        if (!this.state.form.completed_on) return "-";
        return this.state.form.completed_on.slice(0, 16).replace("T", " ");
    }
    get unresolvedLinkedIssues() {
        return this.state.linkedIssues.filter(i => i.status && i.status !== "closed");
    }

    get lastOdoHint() {
        if (this.state.form.lastOdoValue === null) return "";
        const val = this.state.form.lastOdoValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        if (!this.state.form.lastOdoDate) return "No previous odometer recorded for this vehicle.";
        return "Last Odo: " + val + " Km (Dt: " + this.state.form.lastOdoDate + ")";
    }
    /* Same conflict/high-value checks as the standalone Add Issue page's
       Odometer field, reused here for the nested "Create a new Issue"
       modal's Odometer field (state.quickAddForm.odometer) — both share
       the same vehicle's lastOdoValue/lastOdoDate already computed above. */
    get quickAddShowHighOdometerWarning() {
        const odo = parseFloat(this.state.quickAddForm.odometer) || 0;
        const prev = this.state.form.lastOdoValue || 0;
        if (!odo || !prev) return false;
        return (odo - prev) > 2000;
    }
    get quickAddOdometerConflictMessage() {
        const odo = parseFloat(this.state.quickAddForm.odometer) || 0;
        if (!odo) return "";
        const prev = this.state.form.lastOdoValue || 0;
        if (!prev || odo >= prev) return "";
        return "You cannot enter " + Math.round(odo) + ". A record with " +
            prev.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
            " exists on " + this.state.form.lastOdoDate + " in Issues.";
    }
    async _recomputeLastOdo() {
        const lastFuelLog = await this.orm.searchRead(
            "simply.fleet.fuel.log",
            [["vehicle_id", "=", parseInt(this.state.form.vehicle_id)]],
            ["odometer", "date"], { order: "date desc, id desc", limit: 1 }
        );
        if (lastFuelLog.length) {
            this.state.form.lastOdoValue = lastFuelLog[0].odometer;
            this.state.form.lastOdoDate = this._formatDatePart(lastFuelLog[0].date);
        } else {
            this.state.form.lastOdoValue = null;
            this.state.form.lastOdoDate = "";
        }
    }
    _formatDatePart(dateStr) {
        if (!dateStr) return "";
        const d = new Date(dateStr + "T00:00:00");
        if (isNaN(d)) return "";
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }

    _computeDueOnIso() {
        const dueIn = this.state.form.due_in;
        if (!dueIn) return false;
        if (dueIn === "custom") return this.state.form.due_on_custom || false;
        const opt = DUE_IN_OPTIONS.find(o => o.value === dueIn);
        if (!opt) return false;
        const base = new Date();
        base.setHours(base.getHours() + opt.hours);
        return base.toISOString().slice(0, 10);
    }
    get dueInOptions() { return DUE_IN_OPTIONS; }
    get dueOnDisplay() {
        const dueIn = this.state.form.due_in;
        if (!dueIn) return "Will be calculated after saving";
        if (dueIn === "custom") {
            return this.state.form.due_on_custom ? this._formatDatePart(this.state.form.due_on_custom) : "Pick a date";
        }
        const opt = DUE_IN_OPTIONS.find(o => o.value === dueIn);
        if (!opt) return "-";
        const base = new Date();
        base.setHours(base.getHours() + opt.hours);
        return base.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }

    onField(key, value) { this.state.form[key] = value; this.state.isDirty = true; }

    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleDropdown = !this.state.showVehicleDropdown;
        this.state.vehicleSearchText = "";
    }
    onVehicleSearchInput(ev) { this.state.vehicleSearchText = ev.target.value; }
    onClearVehicleSearch() { this.state.vehicleSearchText = ""; }
    async onSelectVehicleFromDropdown(id) {
        this.state.form.vehicle_id = id;
        this.state.showVehicleDropdown = false;
        this.state.isDirty = true;
        await this._recomputeLastOdo();
        await this._loadOpenIssuesForVehicle();
    }
    onOpenTechnicianPicker() {
        this.state.draftTechnicianId = this.state.form.technician_id;
        this.state.showTechnicianPicker = true;
    }
    onCloseTechnicianPicker() { this.state.showTechnicianPicker = false; }
    onSelectTechnicianRow(id) { this.state.draftTechnicianId = id; }
    onConfirmTechnicianSelection() {
        const newId = this.state.draftTechnicianId;
        const changingMidway = this.state.resId && this.state.form.technician_id &&
            String(newId) !== String(this.state.form.technician_id) &&
            (this.state.form.state === "in_progress" || this.state.form.state === "paused");
        this.state.showTechnicianPicker = false;
        if (changingMidway) {
            this.state.pendingTechnicianId = newId;
            this.state.showTechnicianChangeWarning = true;
            return;
        }
        this.state.form.technician_id = newId;
        this.state.isDirty = true;
    }
    onCloseTechnicianChangeWarning() {
        this.state.showTechnicianChangeWarning = false;
        this.state.pendingTechnicianId = null;
    }
    onConfirmTechnicianChange() {
        this.state.form.technician_id = this.state.pendingTechnicianId;
        this.state.showTechnicianChangeWarning = false;
        this.state.pendingTechnicianId = null;
        this.state.isDirty = true;
    }
    onOpenAssistantTechnicianPicker() {
        this.state.draftAssistantTechnicianIds = (this.state.form.assistant_technician_ids || []).slice();
        this.state.showAssistantTechnicianPicker = true;
    }
    onCloseAssistantTechnicianPicker() { this.state.showAssistantTechnicianPicker = false; }
    onToggleAssistantTechnicianRow(id) {
        const ids = this.state.draftAssistantTechnicianIds;
        const idx = ids.indexOf(id);
        if (idx === -1) ids.push(id); else ids.splice(idx, 1);
    }
    onConfirmAssistantTechnicianSelection() {
        this.state.form.assistant_technician_ids = this.state.draftAssistantTechnicianIds.slice();
        this.state.showAssistantTechnicianPicker = false;
        this.state.isDirty = true;
    }

    /* ── Issues associated with this work order ─────────────────── */
    onRemoveLinkedIssue(id) {
        this.state.linkedIssues = this.state.linkedIssues.filter(i => i.id !== id);
        this.state.isDirty = true;
    }

    /* ── Notes / Progress Updates modal ──────────────────────────── */
    noteDateDisplay(dateStr) {
        if (!dateStr) return "";
        const d = new Date(dateStr.replace(" ", "T") + "Z");
        const datePart = d.toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" });
        const timePart = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
        return `${datePart}, ${timePart}`;
    }
    /* Merges user-submitted notes with synthetic system-action entries
       (Created/Started/Closed) so the Notes tab reads like the reference
       app's action-tagged activity timeline, without needing a full
       mail.thread chatter feed. */
    get activityTimeline() {
        const entries = this.state.notesList.map(n => ({
            key: "n" + n.id, dateRaw: n.create_date, dateDisplay: this.noteDateDisplay(n.create_date),
            author_name: n.author_name, note: n.note, issue_names: n.issue_names, actionLabel: "",
        }));
        if (this.state.form.create_date_display) {
            entries.push({
                key: "sys-created", dateRaw: this.state.form.create_date_display,
                dateDisplay: this._formatDatePart(this.state.form.create_date_display),
                author_name: this.state.form.created_by_name, note: "", issue_names: [], actionLabel: "Created",
            });
        }
        if (this.state.form.started_on) {
            entries.push({
                key: "sys-started", dateRaw: this.state.form.started_on, dateDisplay: this.noteDateDisplay(this.state.form.started_on),
                author_name: this.state.form.created_by_name, note: "", issue_names: [], actionLabel: "Started",
            });
        }
        if (this.state.form.completed_on) {
            entries.push({
                key: "sys-completed", dateRaw: this.state.form.completed_on, dateDisplay: this.noteDateDisplay(this.state.form.completed_on),
                author_name: this.state.form.created_by_name, note: "", issue_names: [], actionLabel: "Closed",
            });
        }
        return entries.sort((a, b) => (a.dateRaw < b.dateRaw ? 1 : -1));
    }
    async _loadNotes() {
        this.state.newNoteText = "";
        this.state.newNoteIssueIds = [];
        if (this.state.resId) {
            const notes = await this.orm.searchRead("simply.vehicle.work.order.note", [["work_order_id", "=", this.state.resId]], ["id", "note", "issue_ids", "create_date", "create_uid"], { limit: 0 });
            const allIssueIds = [...new Set(notes.flatMap(n => n.issue_ids))];
            const issueRecs = allIssueIds.length ? await this.orm.read("simply.fleet.issue", allIssueIds, ["id", "name"]) : [];
            this.state.notesList = notes.map(n => ({
                ...n,
                author_name: Array.isArray(n.create_uid) ? n.create_uid[1] : "",
                issue_names: n.issue_ids.map(id => { const iss = issueRecs.find(i => i.id === id); return iss ? iss.name : ""; }).filter(Boolean),
            }));
        }
    }
    async onOpenNotesModal() {
        await this._loadNotes();
        this.state.showNotesModal = true;
    }
    onCloseNotesModal() { this.state.showNotesModal = false; }
    async onSelectMobTab(tab) {
        this.state.activeMobTab = tab;
        if (tab === "notes") { await this._loadNotes(); }
    }
    onToggleNoteIssue(id) {
        const ids = this.state.newNoteIssueIds;
        const idx = ids.indexOf(id);
        if (idx === -1) ids.push(id);
        else ids.splice(idx, 1);
    }
    async onSubmitNote() {
        const noteText = this.state.newNoteText.trim();
        if (!noteText) return;
        const issueIds = [...this.state.newNoteIssueIds];
        const issue_names = this.state.linkedIssues.filter(i => issueIds.includes(i.id)).map(i => i.name);
        this.state.newNoteText = "";
        this.state.newNoteIssueIds = [];
        const localId = "tmp" + Date.now();
        this.state.notesList.unshift({
            id: localId,
            note: noteText,
            issue_ids: issueIds,
            issue_names,
            create_date: new Date().toISOString().slice(0, 19).replace("T", " "),
            author_name: this.user.name,
        });
        if (!this.state.resId) {
            // Work order isn't saved yet — this note is kept in memory and
            // gets persisted alongside it when the main Save button is used.
            return;
        }
        const created = await this.orm.create("simply.vehicle.work.order.note", [{
            work_order_id: this.state.resId,
            note: noteText,
            issue_ids: [[6, 0, issueIds]],
        }]);
        const savedEntry = this.state.notesList.find(n => n.id === localId);
        if (savedEntry) savedEntry.id = created[0];
    }

    /* ── Issue picker modal (tag search + checkbox multi-select + quick-add) ── */
    get draftLinkedIssues() {
        return this.state.draftLinkedIssueIds
            .map(id => this.state.allOpenIssues.find(i => i.id === id))
            .filter(Boolean);
    }
    get filteredPickerIssues() {
        const kw = (this.state.issuePickerSearch || "").toLowerCase().trim();
        let list = this.state.allOpenIssues;
        if (kw) list = list.filter(i => (i.name || "").toLowerCase().includes(kw));
        return list;
    }
    onOpenIssuePicker() {
        this.state.draftLinkedIssueIds = this.state.linkedIssues.map(i => i.id);
        this.state.issuePickerSearch = "";
        this.state.showIssuePicker = true;
    }
    onCloseIssuePicker() { this.state.showIssuePicker = false; }
    onIssuePickerSearchInput(ev) { this.state.issuePickerSearch = ev.target.value; }
    onToggleDraftIssue(id) {
        const ids = this.state.draftLinkedIssueIds;
        const idx = ids.indexOf(id);
        if (idx === -1) ids.push(id);
        else ids.splice(idx, 1);
    }

    /* ── "Create a new Issue" nested modal (Asset locked to this work
       order's vehicle; reuses the same field set as the standalone Add
       Issue page, sf_issue_form.js) ─────────────────────────────────── */
    get quickAddSourceLabel() {
        const u = this.state.users.find(x => this.isSel(x.id, this.state.quickAddForm.reported_by_id));
        return "Added via website by " + (u ? u.name : "-");
    }
    onOpenQuickAddIssue() {
        this.state.quickAddAttemptedSave = false;
        const d = new Date();
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        const me = this.state.users.find(u => u.id === this.user.userId);
        this.state.quickAddForm = {
            name: "",
            description: "",
            odometer: "",
            priority: "",
            reported_date: d.toISOString().slice(0, 10),
            reported_time: new Date().toTimeString().slice(0, 5),
            reported_by_id: me ? me.id : "",
            comments: "",
            out_of_service: false,
            attachments: [],
        };
        this.state.showQuickAddIssueModal = true;
    }
    onCloseQuickAddIssueModal() { this.state.showQuickAddIssueModal = false; }
    onQuickAddField(key, value) { this.state.quickAddForm[key] = value; }

    onQuickAddClickAttachmentZone() {
        if (this.quickAddAttachmentInputRef.el) this.quickAddAttachmentInputRef.el.click();
    }
    onQuickAddAttachmentDrop(ev) {
        const files = ev.dataTransfer && ev.dataTransfer.files;
        if (files && files.length) this._addQuickAddAttachmentFiles(files);
    }
    onQuickAddAttachmentFileChange(ev) {
        const files = ev.target.files;
        if (files && files.length) this._addQuickAddAttachmentFiles(files);
        ev.target.value = "";
    }
    _addQuickAddAttachmentFiles(fileList) {
        Array.from(fileList).forEach(file => {
            const reader = new FileReader();
            reader.onload = () => {
                this.state.quickAddForm.attachments.push({
                    key: "a" + (_attachSeq++),
                    name: file.name,
                    data: reader.result.split(",")[1],
                });
            };
            reader.readAsDataURL(file);
        });
    }
    onQuickAddRemoveAttachment(key) {
        const idx = this.state.quickAddForm.attachments.findIndex(a => a.key === key);
        if (idx !== -1) this.state.quickAddForm.attachments.splice(idx, 1);
    }

    async onSaveQuickAddIssue() {
        this.state.quickAddAttemptedSave = true;
        const f = this.state.quickAddForm;
        if (!f.name || !this.state.form.vehicle_id) return;
        if (f.odometer === "") return;
        if (!f.priority) return;
        if (this.quickAddOdometerConflictMessage) return;

        const newIds = await Promise.all(f.attachments.map(async (file) => {
            const createdAtt = await this.orm.create("ir.attachment", [{ name: file.name, datas: file.data }]);
            return createdAtt[0];
        }));

        const created = await this.orm.create("simply.fleet.issue", [{
            vehicle_id: parseInt(this.state.form.vehicle_id),
            name: f.name,
            description: f.description || false,
            status: "open",
            priority: f.priority || "not_set",
            reported_date: f.reported_date || false,
            reported_time: f.reported_time || false,
            reported_by_id: f.reported_by_id ? parseInt(f.reported_by_id) : false,
            odometer: f.odometer !== "" ? parseFloat(f.odometer) : 0,
            out_of_service: f.out_of_service,
            comments: f.comments || false,
            attachment_ids: [[6, 0, newIds]],
        }]);

        const newIssue = { id: created[0], name: f.name, description: f.description || false };
        this.state.allOpenIssues.push(newIssue);
        this.state.draftLinkedIssueIds.push(newIssue.id);
        this.state.showQuickAddIssueModal = false;
    }
    onConfirmIssuePicker() {
        this.state.linkedIssues = this.draftLinkedIssues;
        this.state.showIssuePicker = false;
    }

    /* ── Service Task picker modal (Service Tasks table "+ Add Task") ── */
    get filteredServiceTasks() {
        const kw = (this.state.serviceTaskPickerSearch || "").toLowerCase().trim();
        if (!kw) return this.state.serviceTasks;
        return this.state.serviceTasks.filter(t => (t.name || "").toLowerCase().includes(kw));
    }
    get serviceTaskGroups() {
        const groups = new Map();
        this.filteredServiceTasks.forEach(t => {
            const key = t.category_name || "UNCATEGORIZED";
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(t);
        });
        return [...groups.entries()]
            .map(([name, tasks]) => ({ name, tasks }))
            .sort((a, b) => a.name === "UNCATEGORIZED" ? -1 : b.name === "UNCATEGORIZED" ? 1 : a.name.localeCompare(b.name));
    }
    onOpenServiceTaskPicker() {
        this.state.serviceTaskPickerSearch = "";
        this.state.taskPickerSelected = [];
        this.state.showServiceTaskPicker = true;
    }
    onCloseServiceTaskPicker() { this.state.showServiceTaskPicker = false; }
    onServiceTaskPickerSearchInput(ev) { this.state.serviceTaskPickerSearch = ev.target.value; }
    onToggleServiceTaskSelect(taskId) {
        const ids = this.state.taskPickerSelected;
        const idx = ids.indexOf(taskId);
        if (idx === -1) ids.push(taskId);
        else ids.splice(idx, 1);
    }

    /* ── "Add Service Task" modal (launched from the picker's
       "Create a new Service Task") ──────────────────────────────── */
    get hourOptions() { return Array.from({ length: 13 }, (_, i) => i); }
    get minuteOptions() { return [0, 15, 30, 45]; }
    get taskCategoryName() {
        const cat = this.state.taskCategories.find(c => this.isSel(c.id, this.state.newTask.category_id));
        return cat ? cat.name : "Select or Create a Category";
    }
    async onOpenAddTask() {
        this.state.showTaskCategoryDropdown = false;
        this.state.attemptedSaveTask = false;
        this.state.showServiceTaskPicker = false;
        this.state.newTask = {
            id: false, name: "", category_id: "", comments: "",
            hours: 0, minutes: 0, is_recurring: false, apply_to_all: true,
            parts: [],
        };
        await this._ensureProducts();
        this.state.showAddTaskModal = true;
    }
    onCloseAddTask() {
        this.state.showAddTaskModal = false;
        this.state.showServiceTaskPicker = true;
    }
    onToggleTaskCategoryDropdown() { this.state.showTaskCategoryDropdown = !this.state.showTaskCategoryDropdown; }
    onSelectTaskCategory(cat) {
        this.state.newTask.category_id = cat.id;
        this.state.showTaskCategoryDropdown = false;
    }
    onOpenAddTaskCategoryModal() {
        this.state.showTaskCategoryDropdown = false;
        this.state.newTaskCategoryName = "";
        this.state.showAddTaskCategoryModal = true;
    }
    onCloseAddTaskCategoryModal() { this.state.showAddTaskCategoryModal = false; }
    async onSaveNewTaskCategory() {
        if (!this.state.newTaskCategoryName) return;
        const created = await this.orm.create("simply.fleet.service.task.category", [{ name: this.state.newTaskCategoryName }]);
        this.state.taskCategories = await this.orm.searchRead("simply.fleet.service.task.category", [], ["id", "name"], { limit: 200 });
        const cat = this.state.taskCategories.find(c => c.id === created[0]);
        if (cat) this.onSelectTaskCategory(cat);
        this.state.showAddTaskCategoryModal = false;
    }

    async _ensureProducts(force) {
        if (force || !this.state.products.length) {
            this.state.products = await this.orm.searchRead("product.product", [], ["id", "name", "default_code"], { limit: 200 });
        }
    }
    productNameById(id) {
        const p = this.state.products.find(p => p.id === parseInt(id));
        return p ? p.name : "";
    }
    productCodeById(id) {
        const p = this.state.products.find(p => p.id === parseInt(id));
        return p && p.default_code ? p.default_code : "";
    }
    onRemovePart(part) {
        this.state.newTask.parts = this.state.newTask.parts.filter(p => p.key !== part.key);
    }
    async onOpenTaskPartsModal() {
        this.state.taskPartsSearch = "";
        this.state.taskPartsSelected = this.state.newTask.parts.map(p => parseInt(p.product_id)).filter(Boolean);
        await this._ensureProducts();
        this.state.showTaskPartsModal = true;
    }
    onCloseTaskPartsModal() { this.state.showTaskPartsModal = false; }
    get filteredTaskParts() {
        const kw = (this.state.taskPartsSearch || "").toLowerCase().trim();
        if (!kw) return this.state.products;
        return this.state.products.filter(p => (p.name || "").toLowerCase().includes(kw));
    }
    onToggleTaskPartSelect(productId) {
        const ids = this.state.taskPartsSelected;
        const idx = ids.indexOf(productId);
        if (idx === -1) ids.push(productId);
        else ids.splice(idx, 1);
    }
    onConfirmTaskParts() {
        this.state.newTask.parts = this.state.taskPartsSelected.map(pid => {
            const existing = this.state.newTask.parts.find(p => parseInt(p.product_id) === pid);
            return existing || { key: "l" + (_lineSeq++), product_id: pid, quantity: 1 };
        });
        this.state.showTaskPartsModal = false;
    }
    _blankBatch() {
        return {
            purchaseDate: new Date().toISOString().slice(0, 10),
            vendor: "",
            locationId: "", locationName: "",
            storeRoom: "", rackNo: "",
            quantity: "", costPerUnit: "", purchaseCost: "",
            discount: "", tax: "",
            comments: "",
            attachments: [],
            customFields: [],
        };
    }
    _blankPart() {
        return {
            name: "", default_code: "", barcode: "", notes: "", photo: "", category_id: false, category_name: "", assigned_vehicle_id: false,
            batch: this._blankBatch(),
        };
    }
    async onOpenAddPartModal() {
        this.state.newPart = this._blankPart();
        this.state.attemptedSavePart = false;
        this.state.showAddPartBatch = false;
        this.state.showPartCategoryDropdown = false;
        this.state.showAssignedAssetsDropdown = false;
        this.state.showBatchLocationDropdown = false;
        if (!this.state.partCategories.length) {
            this.state.partCategories = await this.orm.searchRead("product.category", [["name", "not in", ["All", "Expenses", "Saleable"]]], ["id", "name"], { limit: 200 });
        }
        this.state.showAddPartModal = true;
    }
    onCloseAddPartModal() { this.state.showAddPartModal = false; }
    onToggleAddPartBatch() { this.state.showAddPartBatch = !this.state.showAddPartBatch; }

    onTogglePartCategoryDropdown() { this.state.showPartCategoryDropdown = !this.state.showPartCategoryDropdown; }
    onSelectPartCategory(cat) {
        this.state.newPart.category_id = cat.id;
        this.state.newPart.category_name = cat.name;
        this.state.showPartCategoryDropdown = false;
    }
    onOpenAddCategoryModal() {
        this.state.showPartCategoryDropdown = false;
        this.state.newCategoryName = "";
        this.state.showAddCategoryModal = true;
    }
    onCloseAddCategoryModal() { this.state.showAddCategoryModal = false; }
    async onSaveNewCategory() {
        if (!this.state.newCategoryName) return;
        const created = await this.orm.create("product.category", [{ name: this.state.newCategoryName }]);
        this.state.partCategories = await this.orm.searchRead("product.category", [["name", "not in", ["All", "Expenses", "Saleable"]]], ["id", "name"], { limit: 200 });
        const cat = this.state.partCategories.find(c => c.id === created[0]);
        if (cat) this.onSelectPartCategory(cat);
        this.state.showAddCategoryModal = false;
    }

    get assignedAssetName() {
        const vid = this.state.newPart.assigned_vehicle_id;
        if (!vid) return "Assigned to all assets";
        const v = this.state.vehicles.find(v => v.id === vid);
        return v ? v.name : "Assigned to all assets";
    }
    onToggleAssignedAssetsDropdown() { this.state.showAssignedAssetsDropdown = !this.state.showAssignedAssetsDropdown; }
    onSelectAssignedAsset(vehicleId) {
        this.state.newPart.assigned_vehicle_id = vehicleId;
        this.state.showAssignedAssetsDropdown = false;
    }

    onClickPartPhoto() {
        if (this.partPhotoInputRef.el) this.partPhotoInputRef.el.click();
    }
    onPartPhotoChange(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => { this.state.newPart.photo = reader.result; };
        reader.readAsDataURL(file);
    }

    onAddCustomField() {
        this.state.newPart.batch.customFields.push({ key: _batchCustomFieldSeq++, title: "", detail: "" });
    }
    onRemoveCustomField(key) {
        this.state.newPart.batch.customFields = this.state.newPart.batch.customFields.filter(cf => cf.key !== key);
    }
    onToggleBatchLocationDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showBatchLocationDropdown = !this.state.showBatchLocationDropdown;
    }
    onSelectBatchLocation(loc) {
        this.state.newPart.batch.locationId = loc.id;
        this.state.newPart.batch.locationName = loc.name;
        this.state.showBatchLocationDropdown = false;
    }
    onOpenAddBatchLocationModal() {
        this.state.showBatchLocationDropdown = false;
        this.state.newBatchLocationName = "";
        this.state.showAddBatchLocationModal = true;
    }
    onCloseAddBatchLocationModal() { this.state.showAddBatchLocationModal = false; }
    onSaveNewBatchLocation() {
        if (!this.state.newBatchLocationName) return;
        const loc = { id: _batchLocSeq++, name: this.state.newBatchLocationName };
        this.state.batchLocations.push(loc);
        this.onSelectBatchLocation(loc);
        this.state.showAddBatchLocationModal = false;
    }
    get batchGrandTotalDisplay() {
        const b = this.state.newPart.batch;
        const cost = parseFloat(b.purchaseCost) || 0;
        const discount = parseFloat(b.discount) || 0;
        const tax = parseFloat(b.tax) || 0;
        if (!cost && !discount && !tax) return "-";
        const total = cost - discount + tax;
        return total.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    onClickBatchAttachmentZone() {
        if (this.batchAttachmentInputRef.el) this.batchAttachmentInputRef.el.click();
    }
    onBatchAttachmentDrop(ev) {
        const files = ev.dataTransfer && ev.dataTransfer.files;
        if (files && files.length) this._addBatchAttachmentFiles(files);
    }
    onBatchAttachmentFileChange(ev) {
        const files = ev.target.files;
        if (files && files.length) this._addBatchAttachmentFiles(files);
        ev.target.value = "";
    }
    _addBatchAttachmentFiles(fileList) {
        Array.from(fileList).forEach(file => {
            this.state.newPart.batch.attachments.push({ key: "ba" + (_attachSeq++), name: file.name });
        });
    }
    onRemoveBatchAttachment(key) {
        this.state.newPart.batch.attachments = this.state.newPart.batch.attachments.filter(a => a.key !== key);
    }

    get purchaseDateCalendarDisplay() {
        if (!this.state.newPart.batch.purchaseDate) return "";
        const d = new Date(this.state.newPart.batch.purchaseDate + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${dd}-${mm}-${d.getFullYear()}`;
    }
    get purchaseDateCalendarLabel() {
        return this.state.purchaseDateCalendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    get purchaseDateCalendarMonthOptions() { return SF_CAL_MONTH_NAMES.map((name, i) => ({ value: i, label: name })); }
    get purchaseDateCalendarYearOptions() { return sfCalYearOptions(this.state.purchaseDateCalendarMonth.getFullYear()); }
    onPurchaseDateCalendarMonthSelect(ev) {
        const m = this.state.purchaseDateCalendarMonth;
        this.state.purchaseDateCalendarMonth = new Date(m.getFullYear(), parseInt(ev.target.value), 1);
    }
    onPurchaseDateCalendarYearSelect(ev) {
        const m = this.state.purchaseDateCalendarMonth;
        this.state.purchaseDateCalendarMonth = new Date(parseInt(ev.target.value), m.getMonth(), 1);
    }
    get purchaseDateCalendarDays() {
        const view = this.state.purchaseDateCalendarMonth;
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
    onTogglePurchaseDateCalendar(ev) {
        if (ev) ev.stopPropagation();
        if (this.state.showPurchaseDateCalendar) { this.state.showPurchaseDateCalendar = false; return; }
        const base = this.state.newPart.batch.purchaseDate ? new Date(this.state.newPart.batch.purchaseDate + "T00:00:00") : new Date();
        this.state.purchaseDateCalendarMonth = new Date(base.getFullYear(), base.getMonth(), 1);
        this.state.showPurchaseDateCalendar = true;
    }
    onPurchaseDateCalendarNextMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.purchaseDateCalendarMonth;
        this.state.purchaseDateCalendarMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    onSelectPurchaseDate(iso) {
        if (!iso) return;
        this.state.newPart.batch.purchaseDate = iso;
        this.state.showPurchaseDateCalendar = false;
    }

    async onSaveNewPart() {
        const np = this.state.newPart;
        if (!np.name) {
            this.state.attemptedSavePart = true;
            return;
        }
        const created = await this.orm.create("product.product", [{
            name: np.name,
            default_code: np.default_code || false,
            barcode: np.barcode || false,
            image_1920: np.photo ? np.photo.split(",")[1] : false,
            categ_id: np.category_id || undefined,
        }]);
        await this._ensureProducts(true);
        this.state.taskPartsSelected.push(created[0]);
        this.state.showAddPartModal = false;
        this.state.newPart = this._blankPart();
    }
    async onSaveNewTask() {
        const t = this.state.newTask;
        if (!t.name) {
            this.state.attemptedSaveTask = true;
            return;
        }
        const vals = {
            name: t.name,
            category_id: t.category_id ? parseInt(t.category_id) : false,
            comments: t.comments || false,
            estimated_labor_hours: parseInt(t.hours) || 0,
            estimated_labor_minutes: parseInt(t.minutes) || 0,
            is_recurring: t.is_recurring,
            apply_to_all: t.apply_to_all,
        };
        const created = await this.orm.create("simply.fleet.service.task", [{
            ...vals,
            suggested_part_ids: t.parts
                .filter(p => p.product_id)
                .map(p => [0, 0, { product_id: parseInt(p.product_id), quantity: parseFloat(p.quantity) || 1 }]),
        }]);
        const newTaskId = created[0];
        const freshTasks = await this.orm.searchRead("simply.fleet.service.task", [], ["id", "name", "category_id"], { limit: 0 });
        this.state.serviceTasks = freshTasks.map(tk => ({
            ...tk,
            category_name: Array.isArray(tk.category_id) ? tk.category_id[1].toUpperCase() : "",
        }));
        this.state.showAddTaskModal = false;
        this.state.showServiceTaskPicker = true;
        if (!this.state.taskPickerSelected.includes(newTaskId)) {
            this.state.taskPickerSelected.push(newTaskId);
        }
    }

    onConfirmServiceTaskPicker() {
        this.state.taskPickerSelected.forEach(taskId => {
            const task = this.state.serviceTasks.find(t => t.id === taskId);
            this.state.lines.push({ key: "l" + (_lineSeq++), id: false, name: task ? task.name : "", parts_cost: "", labor_cost: "" });
        });
        this.state.showServiceTaskPicker = false;
    }

    /* ── Service Tasks table ──────────────────────────────────── */
    onToggleServiceTasks() { this.state.showServiceTasks = !this.state.showServiceTasks; }
    onAddLine() {
        this.state.lines.push({ key: "l" + (_lineSeq++), id: false, name: "", parts_cost: "", labor_cost: "" });
    }
    onRemoveLine(line) {
        this.state.lines = this.state.lines.filter(l => l.key !== line.key);
    }
    onLineField(line, key, value) { line[key] = value; this.state.isDirty = true; }
    lineTotal(line) {
        return ((parseFloat(line.parts_cost) || 0) + (parseFloat(line.labor_cost) || 0)).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    get taskTotals() {
        const parts = this.state.lines.reduce((s, l) => s + (parseFloat(l.parts_cost) || 0), 0);
        const labor = this.state.lines.reduce((s, l) => s + (parseFloat(l.labor_cost) || 0), 0);
        const fmt = (n) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return { parts: fmt(parts), labor: fmt(labor), subtotal: fmt(parts + labor) };
    }
    get grandTotalDisplay() {
        const parts = this.state.lines.reduce((s, l) => s + (parseFloat(l.parts_cost) || 0), 0);
        const labor = this.state.lines.reduce((s, l) => s + (parseFloat(l.labor_cost) || 0), 0);
        const discount = parseFloat(this.state.form.discount) || 0;
        const tax = parseFloat(this.state.form.tax_amount) || 0;
        const total = parts + labor - discount + tax;
        return total.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    onToggleTemplateDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showTemplateDropdown = !this.state.showTemplateDropdown;
    }
    async onSelectTemplate(id) {
        this.state.showTemplateDropdown = false;
        const [tpl] = await this.orm.read("simply.fleet.service.template", [id], ["task_line_ids"]);
        if (!tpl.task_line_ids || !tpl.task_line_ids.length) return;
        const tplLines = await this.orm.read("simply.fleet.service.template.line", tpl.task_line_ids, ["task_id"]);
        const taskIds = tplLines.map(l => Array.isArray(l.task_id) ? l.task_id[0] : l.task_id).filter(Boolean);
        const tasks = taskIds.length ? await this.orm.read("simply.fleet.service.task", taskIds, ["name"]) : [];
        const taskById = Object.fromEntries(tasks.map(t => [t.id, t.name]));
        this.state.lines = tplLines.map(l => {
            const tid = Array.isArray(l.task_id) ? l.task_id[0] : l.task_id;
            return { key: "l" + (_lineSeq++), id: false, name: taskById[tid] || "", parts_cost: "", labor_cost: "" };
        });
    }

    /* ── Asset Condition (custom dropdown with colour dots, matching the
       reference app — a plain <select> can't render per-option dots). ── */
    onToggleAssetConditionDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showAssetConditionDropdown = !this.state.showAssetConditionDropdown;
    }
    onSelectAssetCondition(value) {
        this.state.form.asset_condition = value;
        this.state.isDirty = true;
        this.state.showAssetConditionDropdown = false;
    }

    /* ── Attachments ──────────────────────────────────────────── */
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
                    name: file.name,
                    data: reader.result.split(",")[1],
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
        if (this.state.isDirty) {
            this.state.showUnsavedChangesConfirm = true;
            return;
        }
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_work_order_shell" });
    }
    onDontSaveAndLeave() {
        this.state.showUnsavedChangesConfirm = false;
        this.action.doAction({ type: "ir.actions.client", tag: "sf_work_order_shell" });
    }
    onCloseUnsavedChangesConfirm() { this.state.showUnsavedChangesConfirm = false; }
    async onSaveAndLeave() {
        this.state.showUnsavedChangesConfirm = false;
        await this.onSave();
    }

    /* ═══════════════ Lifecycle: Accept / Pause / Resume / Close
       (matches the reference Android app's Work Order action buttons) ═══ */
    async onAcceptWorkOrder() {
        if (!this.state.resId) return;
        await this.orm.call("simply.vehicle.work.order", "action_start", [[this.state.resId]]);
        Object.assign(this.state.form, await this._loadExisting(this.state.resId));
        this.notification.add("Work order accepted", { type: "success", sticky: false });
    }
    onOpenPauseConfirm()  { this.state.showPauseConfirm = true; }
    onClosePauseConfirm() { this.state.showPauseConfirm = false; }
    async onConfirmPause() {
        this.state.showPauseConfirm = false;
        await this.orm.call("simply.vehicle.work.order", "action_pause", [[this.state.resId]]);
        Object.assign(this.state.form, await this._loadExisting(this.state.resId));
        this.notification.add("Work order paused", { type: "success", sticky: false });
    }
    onOpenResumeConfirm()  { this.state.showResumeConfirm = true; }
    onCloseResumeConfirm() { this.state.showResumeConfirm = false; }
    async onConfirmResume() {
        this.state.showResumeConfirm = false;
        await this.orm.call("simply.vehicle.work.order", "action_resume", [[this.state.resId]]);
        Object.assign(this.state.form, await this._loadExisting(this.state.resId));
        this.notification.add("Work order resumed", { type: "success", sticky: false });
    }
    onOpenCloseConfirm() {
        if (this.unresolvedLinkedIssues.length) {
            this.notification.add(
                "Cannot close the work order. Please validate all associated issues before proceeding",
                { type: "danger", sticky: false }
            );
            return;
        }
        this.state.showCloseConfirm = true;
    }
    onCloseCloseConfirm() { this.state.showCloseConfirm = false; }
    async onConfirmClose() {
        this.state.showCloseConfirm = false;
        await this.orm.call("simply.vehicle.work.order", "action_close", [[this.state.resId]]);
        Object.assign(this.state.form, await this._loadExisting(this.state.resId));
        this.notification.add("Work order closed", { type: "success", sticky: false });
    }

    async onSave() {
        const f = this.state.form;
        if (!f.vehicle_id || !f.priority) {
            this.state.attemptedSaveOrder = true;
            return;
        }

        const newFiles = f.attachments.filter(a => a.isNew);
        const existingIds = f.attachments.filter(a => !a.isNew).map(a => a.id);
        let newIds = [];
        if (newFiles.length) {
            newIds = await Promise.all(newFiles.map(async (file) => {
                const createdAtt = await this.orm.create("ir.attachment", [{
                    name: file.name,
                    datas: file.data,
                    res_model: "simply.vehicle.work.order",
                    res_id: this.state.resId || false,
                }]);
                return createdAtt[0];
            }));
        }

        const vals = {
            vehicle_id: parseInt(f.vehicle_id),
            technician_id: f.technician_id ? parseInt(f.technician_id) : false,
            assistant_technician_ids: [[6, 0, (f.assistant_technician_ids || []).map(id => parseInt(id))]],
            asset_condition: f.asset_condition || false,
            purchase_order_number: f.purchase_order_number || false,
            odometer: f.odometer !== "" ? parseFloat(f.odometer) : 0,
            repair_reason: f.repair_reason || false,
            repair_class: f.repair_class || false,
            repair_site_id: f.repair_site_id ? parseInt(f.repair_site_id) : false,
            priority: f.priority || "not_set",
            due_in: f.due_in || false,
            due_on: this._computeDueOnIso(),
            notes: f.notes || false,
            discount: parseFloat(f.discount) || 0,
            tax_amount: parseFloat(f.tax_amount) || 0,
            invoice_number: f.invoice_number || false,
            document_ids: [[6, 0, existingIds.concat(newIds)]],
            issue_ids: [[6, 0, this.state.linkedIssues.map(i => i.id)]],
        };

        let resId = this.state.resId;
        if (resId) {
            vals.work_order_line_ids = [[5, 0, 0]].concat(this.state.lines.map(l => [0, 0, {
                name: l.name || "Task",
                parts_cost: parseFloat(l.parts_cost) || 0,
                labor_cost: parseFloat(l.labor_cost) || 0,
            }]));
            await this.orm.write("simply.vehicle.work.order", [resId], vals);
        } else {
            vals.work_order_line_ids = this.state.lines.map(l => [0, 0, {
                name: l.name || "Task",
                parts_cost: parseFloat(l.parts_cost) || 0,
                labor_cost: parseFloat(l.labor_cost) || 0,
            }]);
            const created = await this.orm.create("simply.vehicle.work.order", [vals]);
            resId = created[0];
        }

        const pendingNotes = this.state.notesList.filter(n => typeof n.id === "string");
        for (const n of pendingNotes) {
            await this.orm.create("simply.vehicle.work.order.note", [{
                work_order_id: resId,
                note: n.note,
                issue_ids: [[6, 0, n.issue_ids]],
            }]);
        }

        this.notification.add(
            this.state.resId ? "Work order updated successfully" : "Work order created successfully",
            { type: "success", sticky: false }
        );
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_work_order_shell" });
    }
}

registry.category("actions").add("sf_work_order_form", SfWorkOrderFormView);
