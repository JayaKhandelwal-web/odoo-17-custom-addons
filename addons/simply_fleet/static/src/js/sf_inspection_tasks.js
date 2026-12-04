/** @odoo-module **/

import { Component, useState, onMounted, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const TOOLTIPS = {
    has_pass_fail: "Lets the driver/inspector mark this task as Pass or Fail. If the task is marked as a Fail, then the driver/inspector will have to enter the reason for failure.",
    has_info: "Lets the driver/inspector enter a value for this task. Eg, for the task Tire Pressure you may want the PSI value recorded.",
    has_photo: "Lets the driver/inspector click an image while inspecting this task. This option only allows clicking of an image from the phone's camera app. It does not allow uploading older images from the phone.",
};

/* Content-only page for Vehicle Inspections > Inspection Tasks. Matches
   the real SimplyFleet mobile app's Inspection Tasks screen: a plain
   search bar, a flat list of task names, a "+ Add" FAB, and an Add/Edit
   modal with Task Name / Task Instruction fields plus Pass-Fail/Info/Photo
   action checkboxes (each with an info tooltip; Pass/Fail and Photo also
   carry an Optional/Mandatory select) and a Delete/Save (or Cancel/Save)
   footer. Root uses .sf-inspection-page (not the legacy .sf-inspection-container
   self-contained-sidebar marker) so the global sidebar+topbar from
   inspection_ui.js renders normally, same as Maintenance Reminders /
   Vehicle Renewals / User Renewals. */
class SfInspectionTasksView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_inspection_tasks_root">

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Inspection Tasks</span>
        </div>
    </div>

    <div class="sf-card sf-log-list-panel">
        <div class="sf-it-search-row">
            <div class="sf-it-search-wrap">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                <input class="sf-it-search-input" type="text" placeholder="Search" t-att-value="state.keyword" t-on-input="onFilter"/>
                <label class="sf-it-search-label">Search</label>
                <t t-if="state.keyword">
                    <button type="button" class="sf-dd-search-clear sf-it-search-clear" t-on-click="onClearKeyword" aria-label="Clear search">&#10005;</button>
                </t>
            </div>
        </div>

        <div class="sf-it-list">
            <t t-if="state.loading">
                <div class="sf-loading">Loading&#8230;</div>
            </t>
            <t t-else="">
                <t t-if="filtered.length === 0">
                    <div class="sf-it-empty">No Inspection Tasks Yet</div>
                </t>
                <t t-foreach="filtered" t-as="task" t-key="task.id">
                    <div class="sf-it-row" t-on-click="() => this.onEdit(task.id)"><t t-esc="task.name"/></div>
                </t>
            </t>
        </div>
    </div>

    <button type="button" class="sf-mobile-fab sf-it-fab" t-on-click="onOpenAdd" aria-label="Add Inspection Task">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        Add
    </button>

    <!-- ═══════════════ ADD/EDIT INSPECTION TASK MODAL ═══════════════ -->
    <t t-if="state.showFormModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseForm">
            <div class="sf-it-form-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Inspection Task</span>
                    <button class="sf-mf-close" t-on-click="onCloseForm">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field">
                        <div class="sf-it-floating-field">
                            <input class="sf-form-input sf-it-name-input" type="text" placeholder="Task Name" t-att-value="state.form.name" t-on-input="(ev) => state.form.name = ev.target.value"/>
                            <label class="sf-it-floating-label">Task Name</label>
                        </div>
                        <t t-if="state.attemptedSave and !state.form.name">
                            <div class="sf-required-msg">Please add inspection task name</div>
                        </t>
                    </div>
                    <div class="sf-form-field">
                        <input class="sf-form-input" type="text" placeholder="Task Instruction" t-att-value="state.form.instructions" t-on-input="(ev) => state.form.instructions = ev.target.value"/>
                    </div>

                    <div class="sf-it-actions-title">Actions</div>
                    <t t-if="state.attemptedSave and !hasAnyAction">
                        <div class="sf-required-msg">Atleast one action is required.</div>
                    </t>

                    <div class="sf-it-action-row">
                        <label class="sf-it-action-chk">
                            <input type="checkbox" t-att-checked="state.form.has_pass_fail" t-on-change="onToggleHasPassFail"/>
                            <span>Pass/Fail</span>
                        </label>
                        <button type="button" class="sf-it-info-btn" t-on-click.stop="(ev) => this.onToggleTooltip('has_pass_fail', ev)" aria-label="About Pass/Fail">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                        </button>
                        <select class="sf-it-mandatory-select" t-att-disabled="!state.form.has_pass_fail" t-on-change="(ev) => state.form.pass_fail_mandatory = ev.target.value">
                            <option value="optional" t-att-selected="state.form.pass_fail_mandatory === 'optional'">Optional</option>
                            <option value="mandatory" t-att-selected="state.form.pass_fail_mandatory === 'mandatory'">Mandatory</option>
                        </select>
                    </div>
                    <t t-if="state.activeTooltip === 'has_pass_fail'">
                        <div class="sf-it-tooltip" t-on-click.stop="() => {}"><t t-esc="tooltips.has_pass_fail"/></div>
                    </t>

                    <div class="sf-it-action-row">
                        <label class="sf-it-action-chk">
                            <input type="checkbox" t-att-checked="state.form.has_info" t-on-change="(ev) => state.form.has_info = ev.target.checked"/>
                            <span>Info</span>
                        </label>
                        <button type="button" class="sf-it-info-btn" t-on-click.stop="(ev) => this.onToggleTooltip('has_info', ev)" aria-label="About Info">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                        </button>
                    </div>
                    <t t-if="state.activeTooltip === 'has_info'">
                        <div class="sf-it-tooltip" t-on-click.stop="() => {}"><t t-esc="tooltips.has_info"/></div>
                    </t>

                    <div class="sf-it-action-row">
                        <label class="sf-it-action-chk">
                            <input type="checkbox" t-att-checked="state.form.has_photo" t-on-change="onToggleHasPhoto"/>
                            <span>Photo</span>
                        </label>
                        <button type="button" class="sf-it-info-btn" t-on-click.stop="(ev) => this.onToggleTooltip('has_photo', ev)" aria-label="About Photo">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                        </button>
                        <select class="sf-it-mandatory-select" t-att-disabled="!state.form.has_photo" t-on-change="(ev) => state.form.photo_mandatory = ev.target.value">
                            <option value="optional" t-att-selected="state.form.photo_mandatory === 'optional'">Optional</option>
                            <option value="mandatory" t-att-selected="state.form.photo_mandatory === 'mandatory'">Mandatory</option>
                        </select>
                    </div>
                    <t t-if="state.activeTooltip === 'has_photo'">
                        <div class="sf-it-tooltip" t-on-click.stop="() => {}"><t t-esc="tooltips.has_photo"/></div>
                    </t>

                    <t t-if="state.form.id">
                        <a href="#" class="sf-it-assoc-link" t-on-click.prevent="onOpenAssocForms">
                            <t t-esc="state.form.associated_form_count"/> form<t t-if="state.form.associated_form_count !== 1">s</t> associated
                        </a>
                    </t>
                </div>
                <div class="sf-task-modal-footer sf-it-form-footer">
                    <t t-if="state.form.id">
                        <button type="button" class="sf-it-delete-btn" t-on-click="onOpenDeleteConfirm">Delete</button>
                    </t>
                    <t t-else="">
                        <button type="button" class="sf-cancel-btn" t-on-click="onCloseForm">Cancel</button>
                    </t>
                    <button type="button" class="sf-save-btn" t-on-click="onSave">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ ASSOCIATED FORMS BOTTOM SHEET ═══════════════ -->
    <t t-if="state.showAssocForms">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseAssocForms">
            <div class="sf-it-assoc-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Associated Forms</span>
                    <button class="sf-mf-close" t-on-click="onCloseAssocForms">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <t t-if="state.assocFormsList.length === 0">
                        <div class="sf-it-empty">No forms associated</div>
                    </t>
                    <t t-foreach="state.assocFormsList" t-as="f" t-key="f.id">
                        <div class="sf-it-assoc-row"><t t-esc="f.name"/></div>
                    </t>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ DELETE CONFIRM MODAL ═══════════════ -->
    <t t-if="state.showDeleteConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseDeleteConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Are you sure you want to delete this inspection task?
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDelete">Yes</button>
                </div>
            </div>
        </div>
    </t>

</div>`;

    setup() {
        this.orm = useService("orm");
        this.notification = useService("notification");
        useExternalListener(window, "click", () => {
            this.state.activeTooltip = null;
        });

        this.state = useState({
            loading: true,
            tasks: [],
            keyword: "",

            showFormModal: false,
            form: this._emptyForm(),
            attemptedSave: false,
            activeTooltip: null,

            showAssocForms: false,
            assocFormsList: [],

            showDeleteConfirm: false,
            deleteId: false,
        });

        onMounted(async () => { await this._load(); });
    }

    get tooltips() { return TOOLTIPS; }

    _emptyForm() {
        return {
            id: false,
            name: "",
            instructions: "",
            has_pass_fail: false,
            pass_fail_mandatory: "optional",
            has_info: false,
            has_photo: false,
            photo_mandatory: "optional",
            associated_form_count: 0,
        };
    }

    async _load() {
        this.state.loading = true;
        try {
            this.state.tasks = await this.orm.searchRead(
                "simply.fleet.inspection.task", [],
                ["id", "name"],
                { order: "name asc", limit: 0 }
            );
        } catch (e) { console.error("[SF Inspection Tasks]", e); }
        this.state.loading = false;
    }

    get filtered() {
        const kw = (this.state.keyword || "").toLowerCase().trim();
        if (!kw) return this.state.tasks;
        return this.state.tasks.filter(t => (t.name || "").toLowerCase().includes(kw));
    }
    get hasAnyAction() {
        return this.state.form.has_pass_fail || this.state.form.has_info || this.state.form.has_photo;
    }

    onFilter(ev) { this.state.keyword = ev.target.value; }
    onClearKeyword() { this.state.keyword = ""; }

    onToggleTooltip(key, ev) {
        if (ev) ev.stopPropagation();
        this.state.activeTooltip = this.state.activeTooltip === key ? null : key;
    }
    onToggleHasPassFail(ev) {
        const checked = ev.target.checked;
        this.state.form.has_pass_fail = checked;
        this.state.form.pass_fail_mandatory = checked ? "mandatory" : "optional";
    }
    onToggleHasPhoto(ev) {
        const checked = ev.target.checked;
        this.state.form.has_photo = checked;
        this.state.form.photo_mandatory = checked ? "mandatory" : "optional";
    }

    onOpenAdd() {
        this.state.form = this._emptyForm();
        this.state.attemptedSave = false;
        this.state.activeTooltip = null;
        this.state.showFormModal = true;
    }
    async onEdit(id) {
        this.state.activeTooltip = null;
        try {
            const [rec] = await this.orm.read("simply.fleet.inspection.task", [id], [
                "id", "name", "instructions", "has_pass_fail", "pass_fail_mandatory",
                "has_info", "has_photo", "photo_mandatory", "associated_form_count",
            ]);
            this.state.form = {
                id: rec.id,
                name: rec.name || "",
                instructions: rec.instructions || "",
                has_pass_fail: rec.has_pass_fail,
                pass_fail_mandatory: rec.pass_fail_mandatory || "optional",
                has_info: rec.has_info,
                has_photo: rec.has_photo,
                photo_mandatory: rec.photo_mandatory || "optional",
                associated_form_count: rec.associated_form_count || 0,
            };
            this.state.attemptedSave = false;
            this.state.showFormModal = true;
        } catch (e) { console.error("[SF Inspection Tasks] edit", e); }
    }
    onCloseForm() { this.state.showFormModal = false; }

    async onSave() {
        this.state.attemptedSave = true;
        if (!this.state.form.name || !this.hasAnyAction) return;

        const f = this.state.form;
        const vals = {
            name: f.name,
            instructions: f.instructions || false,
            has_pass_fail: f.has_pass_fail,
            pass_fail_mandatory: f.pass_fail_mandatory,
            has_info: f.has_info,
            has_photo: f.has_photo,
            photo_mandatory: f.photo_mandatory,
        };
        try {
            if (f.id) {
                await this.orm.write("simply.fleet.inspection.task", [f.id], vals);
            } else {
                await this.orm.create("simply.fleet.inspection.task", [vals]);
            }
            const closeNotif = this.notification.add(
                f.id ? "Inspection Task updated successfully" : "Inspection Task added successfully",
                { type: "success" }
            );
            setTimeout(closeNotif, 3000);
            this.state.showFormModal = false;
            await this._load();
        } catch (e) {
            this.notification.add(e.data?.message || e.message || "Save failed", { type: "danger" });
        }
    }

    async onOpenAssocForms() {
        this.state.assocFormsList = [];
        this.state.showAssocForms = true;
        try {
            const [rec] = await this.orm.read("simply.fleet.inspection.task", [this.state.form.id], ["associated_template_ids"]);
            const ids = rec.associated_template_ids || [];
            if (ids.length) {
                this.state.assocFormsList = await this.orm.read("simply.fleet.inspection.template", ids, ["id", "name"]);
            }
        } catch (e) { console.error("[SF Inspection Tasks] assoc forms", e); }
    }
    onCloseAssocForms() { this.state.showAssocForms = false; }

    onOpenDeleteConfirm() { this.state.showDeleteConfirm = true; }
    onCloseDeleteConfirm() { this.state.showDeleteConfirm = false; }
    async onConfirmDelete() {
        if (!this.state.form.id) return;
        try {
            await this.orm.unlink("simply.fleet.inspection.task", [this.state.form.id]);
            this.state.showDeleteConfirm = false;
            this.state.showFormModal = false;
            await this._load();
        } catch (e) {
            this.notification.add(e.data?.message || e.message || "Delete failed", { type: "danger" });
        }
    }
}

registry.category("actions").add("sf_inspection_tasks", SfInspectionTasksView);
