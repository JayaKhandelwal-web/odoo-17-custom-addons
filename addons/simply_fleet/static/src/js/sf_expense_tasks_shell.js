/** @odoo-module **/

import { Component, useState, useRef, onMounted, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Content-only page for Other Expenses > Expense Tasks (catalog management).
   The persistent sidebar + top bar are injected once, globally, by
   inspection_ui.js — this component must NOT render its own copy.
   Mirrors simply.fleet.service.task's Service Tasks list (Asset column,
   sortable name header, kebab menu, pagination). */

class SfExpenseTasksShellView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_expense_tasks_shell_root">

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Expense Tasks</span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-add-btn" t-on-click="onOpenAdd">Add Expense Task</button>
        </div>
    </div>

    <div class="sf-card sf-log-list-panel">
        <div class="sf-fbar">
            <t t-if="state.selectedIds.length">
                <button class="sf-morefilter-btn" t-on-click="onOpenDeleteSelectedConfirm">Delete Selected</button>
            </t>
            <t t-else="">
            <input class="sf-finput" type="text"
                   placeholder="Expense task name"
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
                        <col style="width:150px"/>
                        <col/>
                        <col style="width:50px"/>
                    </colgroup>
                    <thead>
                        <tr class="sf-col-row">
                            <th class="sf-th-chk"><input type="checkbox" t-ref="selectAllChk" t-att-checked="isAllPagedSelected" t-on-change="onToggleSelectAll"/></th>
                            <th class="sf-th-veh">Asset</th>
                            <th class="sf-th-task" style="cursor:pointer;" t-on-click="onSort">
                                Expense Task
                                <t t-if="state.sortAsc"> &#8743;</t>
                                <t t-else=""> &#8744;</t>
                            </th>
                            <th class="sf-th-chk"></th>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="paged.length === 0">
                            <tr>
                                <td colspan="4">
                                    <div style="text-align:center;padding:48px 0;font-weight:600;color:#333;">No Records</div>
                                </td>
                            </tr>
                        </t>
                        <t t-foreach="paged" t-as="task" t-key="task.id">
                            <tr class="sf-row">
                                <td class="sf-td-chk">
                                    <input type="checkbox" t-att-checked="isRowSelected(task.id)" t-on-change="(ev) => this.onToggleRowSelect(task.id, ev)"/>
                                </td>
                                <td class="sf-td-veh">
                                    <div class="sf-asset-cell">
                                        <span class="sf-asset-avatar">
                                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                                        </span>
                                        <t t-esc="task.vehicle_display || 'All'"/>
                                    </div>
                                </td>
                                <td class="sf-td-task"><t t-esc="task.name"/></td>
                                <td class="sf-td-chk">
                                    <button class="sf-morebtn" t-on-click.stop="(ev) => this.onToggleKebab(task.id, ev)">&#8942;</button>
                                </td>
                            </tr>
                        </t>
                    </tbody>
                </table>
            </div>

            <t t-if="state.kebabOpenId">
                <div class="sf-task-kebab-menu" t-att-style="'top:' + state.kebabPos.top + 'px; left:' + state.kebabPos.left + 'px;'" t-on-click.stop="() => {}">
                    <div class="sf-task-kebab-item" t-on-click="(ev) => this.onEditFromKebab(state.kebabOpenId, ev)">Edit</div>
                    <div class="sf-task-kebab-item sf-task-kebab-item-danger" t-on-click="() => this.onOpenDeleteConfirm(state.kebabOpenId)">Delete</div>
                </div>
            </t>

            <t t-if="total > 0">
                <div class="sf-pgbar">
                    <ul class="pagination sf-pagination">
                        <li class="page-item" t-att-class="isFirstPage ? 'disabled' : ''">
                            <a class="page-link" t-on-click="() => this.gotoPage(1)"><i class="fa fa-angle-double-left"></i></a>
                        </li>
                        <li class="page-item" t-att-class="isFirstPage ? 'disabled' : ''">
                            <a class="page-link" t-on-click="() => this.gotoPage(state.page - 1)"><i class="fa fa-angle-left"></i></a>
                        </li>
                        <t t-foreach="pageNums" t-as="n" t-key="n">
                            <li class="page-item" t-att-class="n === state.page ? 'active' : ''">
                                <a class="page-link" t-on-click="() => this.gotoPage(n)"><t t-esc="n"/></a>
                            </li>
                        </t>
                        <li class="page-item" t-att-class="isLastPage ? 'disabled' : ''">
                            <a class="page-link" t-on-click="() => this.gotoPage(state.page + 1)"><i class="fa fa-angle-right"></i></a>
                        </li>
                        <li class="page-item" t-att-class="isLastPage ? 'disabled' : ''">
                            <a class="page-link" t-on-click="() => this.gotoPage(totalPages)"><i class="fa fa-angle-double-right"></i></a>
                        </li>
                    </ul>
                    <div class="sf-pg-info">
                        Showing <t t-esc="fromRecord"/> to <t t-esc="toRecord"/> of <t t-esc="total"/>
                    </div>
                    <div class="sf-pg-sel-wrap">
                        <select class="sf-pg-sel" t-on-change="onPageSize">
                            <t t-foreach="[10,25,50,100]" t-as="n" t-key="n">
                                <option t-att-value="n" t-att-selected="n === state.pageSize">Show <t t-esc="n"/></option>
                            </t>
                        </select>
                    </div>
                </div>
            </t>
        </t>
        </div>
        </div>
    </div>

    <!-- ═══════════════ DELETE CONFIRM MODAL (single) ═══════════════ -->
    <t t-if="state.showDeleteConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseDeleteConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Deleting this task will delete all associated vehicle renewals for this task. Are you sure you want to delete this task?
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
                    Deleting these tasks will delete all associated vehicle renewals for these tasks. Are you sure you want to delete the selected tasks?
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
        this.action = useService("action");
        this.notification = useService("notification");
        this.selectAllRef = useRef("selectAllChk");
        useExternalListener(window, "click", () => { this.state.kebabOpenId = false; });

        this.state = useState({
            loading: true,
            tasks: [],
            keyword: "",
            sortAsc: false,
            page: 1,
            pageSize: 10,
            selectedIds: [],
            showDeleteSelectedConfirm: false,

            kebabOpenId: false,
            kebabPos: { top: 0, left: 0 },

            showDeleteConfirm: false,
            deleteId: false,
        });

        onMounted(async () => { await this._load(); });
    }

    async _load() {
        this.state.loading = true;
        try {
            this.state.tasks = await this.orm.searchRead(
                "simply.fleet.expense.task", [], ["id", "name", "vehicle_display"], { order: "name", limit: 0 }
            );
        } catch (e) { console.error("[SF Expense Tasks]", e); }
        this.state.loading = false;
    }

    get filtered() {
        const kw = (this.state.keyword || "").toLowerCase().trim();
        let list = this.state.tasks;
        if (kw) list = list.filter(t =>
            (t.name || "").toLowerCase().includes(kw) ||
            (t.vehicle_display || "").toLowerCase().includes(kw)
        );
        return this.state.sortAsc ? list.slice().reverse() : list;
    }
    get total()      { return this.filtered.length; }
    get totalPages() { return Math.max(1, Math.ceil(this.total / this.state.pageSize)); }
    get isFirstPage(){ return this.state.page <= 1; }
    get isLastPage() { return this.state.page >= this.totalPages; }
    get fromRecord() { return this.total ? (this.state.page - 1) * this.state.pageSize + 1 : 0; }
    get toRecord()   { return Math.min(this.state.page * this.state.pageSize, this.total); }
    get paged() {
        const s = (this.state.page - 1) * this.state.pageSize;
        return this.filtered.slice(s, s + this.state.pageSize);
    }
    get pageNums() {
        const t = this.totalPages, p = this.state.page;
        const s = Math.max(1, Math.min(p - 2, t - 4));
        const e = Math.min(t, s + 4);
        const a = [];
        for (let i = s; i <= e; i++) a.push(i);
        return a;
    }

    onFilter(ev)   { this.state.keyword = ev.target.value; this.state.page = 1; }
    onSort()       { this.state.sortAsc = !this.state.sortAsc; }
    gotoPage(p)    { this.state.page = Math.max(1, Math.min(p, this.totalPages)); }
    onPageSize(ev) { this.state.pageSize = parseInt(ev.target.value) || 10; this.state.page = 1; }

    get isAllPagedSelected() {
        return this.paged.length > 0 && this.paged.every(t => this.state.selectedIds.includes(t.id));
    }
    isRowSelected(id) { return this.state.selectedIds.includes(id); }
    onToggleSelectAll(ev) {
        const checked = ev.target.checked;
        const pagedIds = this.paged.map(t => t.id);
        if (checked) {
            const ids = new Set(this.state.selectedIds);
            pagedIds.forEach(id => ids.add(id));
            this.state.selectedIds = Array.from(ids);
        } else {
            const pagedSet = new Set(pagedIds);
            this.state.selectedIds = this.state.selectedIds.filter(id => !pagedSet.has(id));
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

    onToggleKebab(id, ev) {
        if (this.state.kebabOpenId === id) {
            this.state.kebabOpenId = false;
            return;
        }
        const rect = ev.currentTarget.getBoundingClientRect();
        const menuWidth = 130;
        this.state.kebabPos = {
            top: rect.bottom + 4,
            left: Math.max(4, rect.right - menuWidth),
        };
        this.state.kebabOpenId = id;
    }
    async onEditFromKebab(id, ev) {
        if (ev) ev.stopPropagation();
        const task = this.state.tasks.find(t => t.id === id);
        if (task) await this.onOpenEdit(task);
    }

    async onOpenAdd() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_expense_task_form" });
    }
    async onOpenEdit(task, ev) {
        if (ev) ev.stopPropagation();
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_expense_task_form", params: { taskId: task.id } });
    }

    onOpenDeleteConfirm(id) {
        this.state.deleteId = id;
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
