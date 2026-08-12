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

let _lineSeq = 1;
let _attachSeq = 1;

class SfWorkOrderFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_work_order_form_root">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.resId ? 'Edit Work Order' : 'Add Work Order'"/></span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-save-btn" t-att-disabled="!state.form.vehicle_id" t-on-click="onSave">Save</button>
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

                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Lead Technician</label>
                            <button type="button" class="sf-select-btn" t-on-click="onOpenTechnicianPicker">
                                <t t-esc="selectedTechnician ? selectedTechnician.name : 'Select'"/>
                            </button>
                        </div>
                    </div>

                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Vehicle</label>
                            <div class="sf-dd-wrap">
                                <button type="button" class="sf-form-select sf-dd-toggle" t-on-click="onToggleVehicleDropdown">
                                    <span><t t-esc="selectedVehicle ? selectedVehicle.name : 'Search assets'"/></span>
                                </button>
                                <t t-if="state.showVehicleDropdown">
                                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                        <div class="sf-dd-search">
                                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                            <input type="text" t-att-value="state.vehicleSearchText" t-on-input="onVehicleSearchInput" placeholder="Search" autofocus="autofocus"/>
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

                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-wo-form-field-full">
                            <label class="sf-form-label">Repair Reason</label>
                            <select class="sf-form-select" t-on-change="(ev) => this.onField('repair_reason', ev.target.value)">
                                <option value="" t-att-selected="state.form.repair_reason === ''">Select repair reason</option>
                                <option value="breakdown" t-att-selected="state.form.repair_reason === 'breakdown'">Breakdown</option>
                                <option value="scheduled_maintenance" t-att-selected="state.form.repair_reason === 'scheduled_maintenance'">Scheduled Maintenance</option>
                                <option value="accident" t-att-selected="state.form.repair_reason === 'accident'">Accident</option>
                                <option value="inspection_failure" t-att-selected="state.form.repair_reason === 'inspection_failure'">Inspection Failure</option>
                                <option value="recall" t-att-selected="state.form.repair_reason === 'recall'">Recall</option>
                                <option value="other" t-att-selected="state.form.repair_reason === 'other'">Other</option>
                            </select>
                        </div>
                    </div>

                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Repair Class</label>
                            <select class="sf-form-select" t-on-change="(ev) => this.onField('repair_class', ev.target.value)">
                                <option value="" t-att-selected="state.form.repair_class === ''">Select repair class</option>
                                <option value="preventive" t-att-selected="state.form.repair_class === 'preventive'">Preventive</option>
                                <option value="corrective" t-att-selected="state.form.repair_class === 'corrective'">Corrective</option>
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

                    <div class="sf-mileage-top-row">
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Work Order Priority</label>
                            <select class="sf-form-select" t-on-change="(ev) => this.onField('priority', ev.target.value)">
                                <option value="" t-att-selected="state.form.priority === ''">Select Priority</option>
                                <option value="0" t-att-selected="state.form.priority === '0'">Low</option>
                                <option value="1" t-att-selected="state.form.priority === '1'">Normal</option>
                                <option value="2" t-att-selected="state.form.priority === '2'">High</option>
                                <option value="3" t-att-selected="state.form.priority === '3'">Critical</option>
                            </select>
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
                                <option value="1" t-att-selected="state.form.due_in === '1'">1 Day</option>
                                <option value="3" t-att-selected="state.form.due_in === '3'">3 Days</option>
                                <option value="7" t-att-selected="state.form.due_in === '7'">1 Week</option>
                                <option value="14" t-att-selected="state.form.due_in === '14'">2 Weeks</option>
                                <option value="30" t-att-selected="state.form.due_in === '30'">1 Month</option>
                            </select>
                        </div>
                        <div class="sf-form-field sf-form-field-vehicle">
                            <label class="sf-form-label">Due On</label>
                            <div class="sf-form-input" style="background:#f7f8fa;color:#6c757d;display:flex;align-items:center;"><t t-esc="dueOnDisplay"/></div>
                        </div>
                    </div>

                    <div class="sf-form-field sf-wo-form-field-full">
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
                        <div class="sf-dd-wrap" style="margin-top:8px;">
                            <button type="button" class="sf-add-task-btn" t-on-click="onToggleAddIssueDropdown">+ Add</button>
                            <t t-if="state.showAddIssueDropdown">
                                <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                    <div class="sf-dd-list">
                                        <t t-foreach="addableIssues" t-as="iss" t-key="iss.id">
                                            <div class="sf-dd-item" t-on-click="() => this.onAddLinkedIssue(iss.id)"><t t-esc="iss.name"/></div>
                                        </t>
                                        <t t-if="addableIssues.length === 0">
                                            <div class="sf-dd-empty">No more open issues for this asset</div>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>

                    <div class="sf-form-field sf-wo-form-field-full">
                        <label class="sf-form-label">Comments</label>
                        <input class="sf-form-input" type="text" t-att-value="state.form.notes" t-on-input="(ev) => this.onField('notes', ev.target.value)" placeholder="Comments"/>
                    </div>
                </div>

                <div class="sf-wo-form-col-right">
                    <div class="sf-mileage-top-row" style="justify-content:space-between;">
                        <div class="sf-form-field">
                            <label class="sf-form-label">Work Order Status</label>
                            <div>
                                <span class="sf-badge sf-badge-info"><t t-esc="state.resId ? stateLabel : 'New'"/></span>
                            </div>
                        </div>
                        <span class="sf-explore-link" style="align-self:flex-end;padding-bottom:8px;">Notes / Progress Updates (0)</span>
                    </div>
                    <div class="sf-task-recurring-hint" style="margin-left:0;margin-bottom:14px;">
                        Save this work order to create it. Once created, the technician will be notified about this work order. Service Tasks, Costs, Images and Invoice# can be added after the Work Order is created.
                    </div>

                    <div class="sf-tasks-box">
                        <div class="sf-form-section-title">Service Tasks</div>
                        <div class="sf-tpl-select-wrap">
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
                            <tfoot>
                                <tr class="sf-task-tbl-total-row">
                                    <td>Total</td>
                                    <td><t t-esc="taskTotals.parts"/></td>
                                    <td><t t-esc="taskTotals.labor"/></td>
                                    <td><t t-esc="taskTotals.subtotal"/></td>
                                    <td></td>
                                </tr>
                            </tfoot>
                        </table>

                        <div class="sf-task-add-row">
                            <button type="button" class="sf-add-task-btn" t-on-click="onAddLine">+ Add Task</button>
                        </div>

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

                    <div class="sf-form-field sf-mileage-comments-field" style="margin-top:16px;">
                        <label class="sf-form-label">Invoice #</label>
                        <input class="sf-form-input" type="text" placeholder="Invoice #" t-att-value="state.form.invoice_number" t-on-input="(ev) => this.onField('invoice_number', ev.target.value)"/>
                    </div>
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
</div>`;

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        this.user = useService("user");
        this.attachmentInputRef = useRef("attachmentInput");
        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap")) {
                this.state.showVehicleDropdown = false;
                this.state.showAddIssueDropdown = false;
            }
            if (!ev.target.closest(".sf-tpl-select-wrap")) {
                this.state.showTemplateDropdown = false;
            }
        });

        const params = this.props.action && this.props.action.params || {};
        this.state = useState({
            loading: true,
            resId: params.resId || false,
            vehicles: [],
            users: [],
            stations: [],
            templates: [],
            technicians: [],
            allOpenIssues: [],
            linkedIssues: [],
            lines: [],
            showVehicleDropdown: false,
            vehicleSearchText: "",
            showAddIssueDropdown: false,
            showTemplateDropdown: false,
            showTechnicianPicker: false,
            draftTechnicianId: "",
            form: {
                name: "",
                vehicle_id: params.vehicleId || "",
                odometer: "",
                technician_id: "",
                purchase_order_number: "",
                repair_reason: "",
                repair_class: "",
                repair_site_id: "",
                priority: "1",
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
            },
        });

        if (params.issueIds && params.issueIds.length) {
            this._pendingIssueIds = params.issueIds;
        }

        onWillStart(async () => { await this._load(); });
    }

    async _load() {
        const [vehicles, users, stations, templates, technicians] = await Promise.all([
            this.orm.searchRead("simply.fleet.vehicle", [], ["id", "name", "vehicle_type_id", "state"], { limit: 0, context: { active_test: false } }),
            this.orm.searchRead("res.users", [["share", "=", false]], ["id", "name"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.service.station", [], ["id", "name"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.service.template", [], ["id", "name"], { limit: 0 }),
            this.orm.searchRead("simply.fleet.technician", [], ["id", "name", "rate_per_hour", "working_days", "working_hours"], { limit: 0 }),
        ]);
        this.state.vehicles = vehicles.map(v => ({ ...v, type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-" }));
        this.state.users = users;
        this.state.stations = stations;
        this.state.templates = templates;
        this.state.technicians = technicians;
        this.state.form.created_by_name = this.user.name;

        if (this.state.resId) {
            const rec = await this._loadExisting(this.state.resId);
            Object.assign(this.state.form, rec);
        } else if (this._pendingIssueIds) {
            const issues = await this.orm.read("simply.fleet.issue", this._pendingIssueIds, ["id", "name", "description"]);
            this.state.linkedIssues = issues;
        }

        if (this.state.form.vehicle_id) await this._recomputeLastOdo();
        await this._loadOpenIssuesForVehicle();

        this.state.loading = false;
    }

    async _loadExisting(resId) {
        const [rec] = await this.orm.read("simply.vehicle.work.order", [resId], [
            "name", "vehicle_id", "technician_id", "purchase_order_number", "repair_reason",
            "repair_class", "repair_site_id", "priority", "due_in", "notes", "discount",
            "tax_amount", "invoice_number", "document_ids", "issue_ids", "work_order_line_ids",
            "create_date", "create_uid",
        ]);
        if (rec.work_order_line_ids && rec.work_order_line_ids.length) {
            const lineRecs = await this.orm.read("simply.vehicle.work.order.line", rec.work_order_line_ids, ["name", "parts_cost", "labor_cost"]);
            this.state.lines = lineRecs.map(l => ({ key: "l" + (_lineSeq++), id: l.id, name: l.name, parts_cost: l.parts_cost || "", labor_cost: l.labor_cost || "" }));
        }
        if (rec.issue_ids && rec.issue_ids.length) {
            this.state.linkedIssues = await this.orm.read("simply.fleet.issue", rec.issue_ids, ["id", "name", "description"]);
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
            repair_reason: rec.repair_reason || "",
            repair_class: rec.repair_class || "",
            repair_site_id: Array.isArray(rec.repair_site_id) ? rec.repair_site_id[0] : "",
            priority: rec.priority || "1",
            due_in: rec.due_in || "",
            notes: rec.notes || "",
            discount: rec.discount || "",
            tax_amount: rec.tax_amount || "",
            invoice_number: rec.invoice_number || "",
            create_date_display: rec.create_date ? rec.create_date.slice(0, 10) : "",
            created_by_name: Array.isArray(rec.create_uid) ? rec.create_uid[1] : this.user.name,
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

    get stateLabel() {
        return "New";
    }

    get lastOdoHint() {
        if (this.state.form.lastOdoValue === null) return "";
        const val = this.state.form.lastOdoValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        if (!this.state.form.lastOdoDate) return "No previous odometer recorded for this vehicle.";
        return "Last Odo: " + val + " Km (Dt: " + this.state.form.lastOdoDate + ")";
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

    get dueOnDisplay() {
        if (!this.state.form.due_in) return "Will be calculated after saving";
        const days = parseInt(this.state.form.due_in);
        const base = new Date();
        base.setDate(base.getDate() + days);
        return base.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }

    onField(key, value) { this.state.form[key] = value; }

    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleDropdown = !this.state.showVehicleDropdown;
        this.state.vehicleSearchText = "";
    }
    onVehicleSearchInput(ev) { this.state.vehicleSearchText = ev.target.value; }
    async onSelectVehicleFromDropdown(id) {
        this.state.form.vehicle_id = id;
        this.state.showVehicleDropdown = false;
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
        this.state.form.technician_id = this.state.draftTechnicianId;
        this.state.showTechnicianPicker = false;
    }

    /* ── Issues associated with this work order ─────────────────── */
    get addableIssues() {
        const linkedIds = new Set(this.state.linkedIssues.map(i => i.id));
        return this.state.allOpenIssues.filter(i => !linkedIds.has(i.id));
    }
    onToggleAddIssueDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showAddIssueDropdown = !this.state.showAddIssueDropdown;
    }
    onAddLinkedIssue(id) {
        const issue = this.state.allOpenIssues.find(i => i.id === id);
        if (issue) this.state.linkedIssues.push(issue);
        this.state.showAddIssueDropdown = false;
    }
    onRemoveLinkedIssue(id) {
        this.state.linkedIssues = this.state.linkedIssues.filter(i => i.id !== id);
    }

    /* ── Service Tasks table ──────────────────────────────────── */
    onAddLine() {
        this.state.lines.push({ key: "l" + (_lineSeq++), id: false, name: "", parts_cost: "", labor_cost: "" });
    }
    onRemoveLine(line) {
        this.state.lines = this.state.lines.filter(l => l.key !== line.key);
    }
    onLineField(line, key, value) { line[key] = value; }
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
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_issue_shell" });
    }

    async onSave() {
        const f = this.state.form;
        if (!f.vehicle_id) return;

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
            purchase_order_number: f.purchase_order_number || false,
            repair_reason: f.repair_reason || false,
            repair_class: f.repair_class || false,
            repair_site_id: f.repair_site_id ? parseInt(f.repair_site_id) : false,
            priority: f.priority || "1",
            due_in: f.due_in || false,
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

        this.notification.add(
            this.state.resId ? "Work order updated successfully" : "Work order created successfully",
            { type: "success", sticky: false }
        );
        await this.action.doAction({
            type: "ir.actions.act_window",
            res_model: "simply.vehicle.work.order",
            res_id: resId,
            views: [[false, "form"]],
            target: "current",
        });
    }
}

registry.category("actions").add("sf_work_order_form", SfWorkOrderFormView);
