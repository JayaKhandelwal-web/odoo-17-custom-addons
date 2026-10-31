/** @odoo-module **/

import { Component, useState, onWillStart, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};

/* Standalone Add/Edit Expense Task page (Simply Fleet reference look).
   Replaces the old inline "Add Expense Task" modal — reached from the
   Expense Tasks list's "Add Expense Task" button / row kebab "Edit".
   Mirrors sf_service_form.js's standalone Service Task page, trimmed to
   a subset of fields. Reads/writes simply.fleet.service.task — the same
   shared catalog the Add Expense form's task picker and "+ New Task"
   flow use — not the separate (and effectively unused) expense.task
   model this page originally pointed at. */
class SfExpenseTaskFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_expense_task_form_root">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title"><t t-esc="state.task.id ? 'Edit Expense Task' : 'Add Expense Task'"/></span>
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
        <div class="sf-card sf-form-card">
            <div class="sf-form-grid">
                <div class="sf-form-col">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Expense task name</label>
                        <input class="sf-form-input" t-att-class="state.attemptedSave and !state.task.name ? 'sf-input-invalid' : ''" type="text" placeholder="Expense task name" t-att-value="state.task.name" t-on-input="(ev) => state.task.name = ev.target.value"/>
                        <t t-if="state.attemptedSave and !state.task.name">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Comments</label>
                        <input class="sf-form-input" type="text" placeholder="Comments" t-att-value="state.task.comments" t-on-input="(ev) => state.task.comments = ev.target.value"/>
                    </div>

                    <label class="sf-mf-checkbox-row2">
                        <input type="checkbox" t-att-checked="state.task.is_recurring" t-on-change="(ev) => state.task.is_recurring = ev.target.checked"/>
                        Recurring task
                    </label>
                    <div class="sf-task-recurring-hint">Recurring reminders can only be set for recurring expense tasks</div>

                    <div class="sf-task-apply-row">
                        <label class="sf-mf-checkbox-row2">
                            <input type="checkbox" t-att-checked="state.task.apply_to_all" t-on-change="onToggleApplyToAll"/>
                            Apply to all assets
                        </label>
                        <t t-if="!state.task.apply_to_all">
                            <div class="sf-task-veh-field">
                                <div class="sf-dd-wrap sf-task-veh-wrap">
                                    <input type="text" class="sf-form-input sf-dd-toggle sf-veh-search-input"
                                           t-att-class="state.attemptedSave and !state.task.vehicle_ids.length ? 'sf-input-invalid' : ''"
                                           placeholder="Search vehicles"
                                           t-att-value="state.vehicleSearch"
                                           t-on-focus="onFocusVehicleInput"
                                           t-on-input="onVehicleSearchInput"/>
                                    <t t-if="state.showVehicleDropdown">
                                        <div class="sf-dd-panel sf-task-veh-panel" t-on-click.stop="() => {}">
                                            <div class="sf-dd-list">
                                                <t t-foreach="filteredVehicles" t-as="v" t-key="v.id">
                                                    <div class="sf-dd-item sf-dd-veh-item" t-att-class="isVehicleSelected(v.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicle(v)">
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
                                <t t-if="state.attemptedSave and !state.task.vehicle_ids.length">
                                    <div class="sf-required-msg">This is required</div>
                                </t>
                            </div>
                        </t>
                    </div>
                </div>
            </div>
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap")) {
                this.state.showVehicleDropdown = false;
                this.state.vehicleSearch = this.selectedVehicleName;
            }
        });

        const params = (this.props.action && this.props.action.params) || {};
        this.taskId = params.taskId || false;

        this.state = useState({
            loading: !!this.taskId,
            attemptedSave: false,
            vehicles: [],
            showVehicleDropdown: false,
            vehicleSearch: "",
            task: { id: this.taskId, name: "", comments: "", is_recurring: false, apply_to_all: true, vehicle_ids: [] },
        });

        onWillStart(async () => {
            const vehicles = await this.orm.searchRead(
                "simply.fleet.vehicle", [], ["id", "name", "state", "vehicle_type_id"],
                { order: "name", limit: 0, context: { active_test: false } }
            );
            this.state.vehicles = vehicles.map(v => ({
                ...v,
                type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
            }));
            if (this.taskId) await this._load();
            this.state.vehicleSearch = this.selectedVehicleName;
        });
    }

    async _load() {
        const [rec] = await this.orm.read(
            "simply.fleet.service.task", [this.taskId], ["name", "comments", "is_recurring", "apply_to_all", "vehicle_ids"]
        );
        this.state.task = {
            id: this.taskId,
            name: rec.name || "",
            comments: rec.comments || "",
            is_recurring: rec.is_recurring,
            apply_to_all: rec.apply_to_all,
            vehicle_ids: rec.vehicle_ids || [],
        };
        this.state.loading = false;
    }

    get filteredVehicles() {
        const kw = (this.state.vehicleSearch || "").toLowerCase().trim();
        if (!kw) return this.state.vehicles;
        return this.state.vehicles.filter(v => (v.name || "").toLowerCase().includes(kw));
    }
    get selectedVehicleName() {
        const ids = this.state.task.vehicle_ids;
        if (!ids.length) return "";
        const v = this.state.vehicles.find(v => v.id === ids[0]);
        return v ? v.name : "";
    }
    isVehicleSelected(id) { return this.state.task.vehicle_ids.includes(id); }
    vehicleStatusMeta(v) { return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active; }
    onFocusVehicleInput() {
        this.state.showVehicleDropdown = true;
        this.state.vehicleSearch = "";
    }
    onVehicleSearchInput(ev) {
        this.state.vehicleSearch = ev.target.value;
        this.state.showVehicleDropdown = true;
    }
    onSelectVehicle(v) {
        this.state.task.vehicle_ids = [v.id];
        this.state.vehicleSearch = v.name;
        this.state.showVehicleDropdown = false;
    }
    onToggleApplyToAll(ev) {
        this.state.task.apply_to_all = ev.target.checked;
        if (this.state.task.apply_to_all) {
            this.state.task.vehicle_ids = [];
            this.state.showVehicleDropdown = false;
            this.state.vehicleSearch = "";
        }
    }

    async onSave() {
        this.state.attemptedSave = true;
        if (!this.state.task.name) return;
        if (!this.state.task.apply_to_all && !this.state.task.vehicle_ids.length) return;
        const vals = {
            name: this.state.task.name,
            comments: this.state.task.comments || false,
            is_recurring: this.state.task.is_recurring,
            apply_to_all: this.state.task.apply_to_all,
            vehicle_ids: [[6, 0, this.state.task.apply_to_all ? [] : this.state.task.vehicle_ids]],
        };
        if (this.state.task.id) {
            await this.orm.write("simply.fleet.service.task", [this.state.task.id], vals);
        } else {
            await this.orm.create("simply.fleet.service.task", [vals]);
        }
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_expense_tasks_shell" });
    }

    async onCancel() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_expense_tasks_shell" });
    }
}

registry.category("actions").add("sf_expense_task_form", SfExpenseTaskFormView);
