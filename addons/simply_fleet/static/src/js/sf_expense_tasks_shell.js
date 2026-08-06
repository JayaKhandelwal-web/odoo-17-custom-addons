/** @odoo-module **/

import { Component, useState, onMounted, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Content-only page for Other Expenses > Expense Tasks (catalog management).
   The persistent sidebar + top bar are injected once, globally, by
   inspection_ui.js — this component must NOT render its own copy.
   Kept intentionally simple (Name-only catalog + inline add/edit modal),
   mirroring simply.fleet.service.task's role for Service Log. */

class SfExpenseTasksShellView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_expense_tasks_shell_root">

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Expense Tasks</span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-add-btn" t-on-click="onOpenAdd">Add Task</button>
        </div>
    </div>

    <div class="sf-card sf-log-list-panel">
        <div class="sf-fbar">
            <t t-if="state.selectedIds.length">
                <button class="sf-morefilter-btn" t-on-click="onOpenDeleteSelectedConfirm">Delete Selected</button>
            </t>
            <t t-else="">
            <input class="sf-finput" type="text"
                   placeholder="Filter By Keyword"
                   t-att-value="state.keyword"
                   t-on-input="onFilter"/>
            </t>
        </div>

        <div class="sf-log-panels-row">
        <div class="sf-log-table-col">
        <t t-if="state.loading">
            <div class="sf-loading">Loading&#8230;</div>
        </t>
        <t t-else="">
            <div class="sf-table-wrapper">
                <table class="sf-tbl">
                    <colgroup>
                        <col style="width:44px"/>
                        <col/>
                        <col style="width:60px"/>
                    </colgroup>
                    <thead>
                        <tr class="sf-col-row">
                            <th class="sf-th-chk"><input type="checkbox" t-att-checked="isAllPagedSelected" t-on-change="onToggleSelectAll"/></th>
                            <th class="sf-th-station">Name</th>
                            <th class="sf-th-station"></th>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="filtered.length === 0">
                            <tr>
                                <td colspan="3">
                                    <div style="text-align:center;padding:48px 0;font-weight:600;color:#333;">No Records</div>
                                </td>
                            </tr>
                        </t>
                        <t t-foreach="filtered" t-as="task" t-key="task.id">
                            <tr class="sf-row">
                                <td class="sf-td-chk">
                                    <input type="checkbox" t-att-checked="isRowSelected(task.id)" t-on-click.stop="() => {}" t-on-change="(ev) => this.onToggleRowSelect(task.id, ev)"/>
                                </td>
                                <td class="sf-td-station" t-on-click="() => this.onOpenEdit(task)"><t t-esc="task.name"/></td>
                                <td class="sf-td-station">
                                    <span class="sf-log-detail-icon-btn" title="Delete" t-on-click="() => this.onOpenDeleteConfirm(task)">
                                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                                    </span>
                                </td>
                            </tr>
                        </t>
                    </tbody>
                </table>
            </div>
        </t>
        </div>
        </div>
    </div>

    <!-- ═══════════════ ADD/EDIT TASK MODAL ═══════════════ -->
    <t t-if="state.showEditModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseEdit">
            <div class="sf-task-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span><t t-esc="state.editId ? 'Edit Expense Task' : 'Add Expense Task'"/></span>
                    <button class="sf-mf-close" t-on-click="onCloseEdit">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Name</label>
                        <input class="sf-form-input" t-att-class="state.attemptedSave and !state.editName ? 'sf-input-invalid' : ''" type="text" placeholder="Expense Task Name" t-att-value="state.editName" t-on-input="(ev) => state.editName = ev.target.value"/>
                        <t t-if="state.attemptedSave and !state.editName">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveEdit">Save</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ DELETE CONFIRM MODAL (single) ═══════════════ -->
    <t t-if="state.showDeleteConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseDeleteConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Are you sure you want to delete this expense task?
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDelete">Yes</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ DELETE CONFIRM MODAL (bulk) ═══════════════ -->
    <t t-if="state.showDeleteSelectedConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteSelectedConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseDeleteSelectedConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Are you sure you want to delete the selected expense tasks?
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteSelectedConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteSelected">Yes</button>
                </div>
            </div>
        </div>
    </t>

</div>`;

    setup() {
        this.orm = useService("orm");
        this.notification = useService("notification");

        this.state = useState({
            loading: true,
            tasks: [],
            keyword: "",
            selectedIds: [],
            showDeleteSelectedConfirm: false,

            showEditModal: false,
            editId: false,
            editName: "",
            attemptedSave: false,

            showDeleteConfirm: false,
            deleteId: false,
        });

        onMounted(async () => { await this._load(); });
    }

    async _load() {
        this.state.loading = true;
        try {
            this.state.tasks = await this.orm.searchRead(
                "simply.fleet.expense.task", [], ["id", "name"], { order: "name", limit: 0 }
            );
        } catch (e) { console.error("[SF Expense Tasks]", e); }
        this.state.loading = false;
    }

    get filtered() {
        const kw = (this.state.keyword || "").toLowerCase().trim();
        if (!kw) return this.state.tasks;
        return this.state.tasks.filter(t => (t.name || "").toLowerCase().includes(kw));
    }

    onFilter(ev) { this.state.keyword = ev.target.value; }

    get isAllPagedSelected() {
        return this.filtered.length > 0 && this.filtered.every(t => this.state.selectedIds.includes(t.id));
    }
    isRowSelected(id) { return this.state.selectedIds.includes(id); }
    onToggleSelectAll(ev) {
        if (ev.target.checked) {
            this.state.selectedIds = this.filtered.map(t => t.id);
        } else {
            this.state.selectedIds = [];
        }
    }
    onToggleRowSelect(id, ev) {
        if (ev.target.checked) {
            this.state.selectedIds = [...this.state.selectedIds, id];
        } else {
            this.state.selectedIds = this.state.selectedIds.filter(x => x !== id);
        }
    }
    onOpenDeleteSelectedConfirm()  { this.state.showDeleteSelectedConfirm = true; }
    onCloseDeleteSelectedConfirm() { this.state.showDeleteSelectedConfirm = false; }
    async onConfirmDeleteSelected() {
        if (!this.state.selectedIds.length) { this.state.showDeleteSelectedConfirm = false; return; }
        await this.orm.unlink("simply.fleet.expense.task", this.state.selectedIds);
        this.state.selectedIds = [];
        this.state.showDeleteSelectedConfirm = false;
        await this._load();
    }

    onOpenAdd() {
        this.state.editId = false;
        this.state.editName = "";
        this.state.attemptedSave = false;
        this.state.showEditModal = true;
    }
    onOpenEdit(task) {
        this.state.editId = task.id;
        this.state.editName = task.name;
        this.state.attemptedSave = false;
        this.state.showEditModal = true;
    }
    onCloseEdit() { this.state.showEditModal = false; }
    async onSaveEdit() {
        this.state.attemptedSave = true;
        if (!this.state.editName) return;
        if (this.state.editId) {
            await this.orm.write("simply.fleet.expense.task", [this.state.editId], { name: this.state.editName });
        } else {
            await this.orm.create("simply.fleet.expense.task", [{ name: this.state.editName }]);
        }
        this.state.showEditModal = false;
        await this._load();
    }

    onOpenDeleteConfirm(task) {
        this.state.deleteId = task.id;
        this.state.showDeleteConfirm = true;
    }
    onCloseDeleteConfirm() { this.state.showDeleteConfirm = false; }
    async onConfirmDelete() {
        if (!this.state.deleteId) return;
        await this.orm.unlink("simply.fleet.expense.task", [this.state.deleteId]);
        this.state.showDeleteConfirm = false;
        this.state.deleteId = false;
        await this._load();
    }
}

registry.category("actions").add("sf_expense_tasks_shell", SfExpenseTasksShellView);
