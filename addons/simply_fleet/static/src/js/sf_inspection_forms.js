/** @odoo-module **/

import { Component, useState, useExternalListener, onWillStart, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

let _lineSeq = 1;

/* Setup > Vehicle Inspections > Inspection Forms. Previously this page
   carried its own fully custom top bar + sidebar (a legacy "sf-inspection-
   container" copy of the whole app chrome, duplicated from before the
   shared inspection_ui.js sidebar/topbar existed) and routed Add/Edit to
   a bare native Odoo form view on simply.fleet.inspection.template — no
   custom styling at all. Rebuilt to the same .sf-inspection-page + global
   sidebar convention every other module uses, with a real mobile list +
   full-page Add/Edit (matching the reference app exactly: Form Name /
   Description fields, Odometer/Signature mandatory checkboxes, an
   "Inspection Task +" bar opening a bottom-sheet picker, and a drag-
   reorderable task list with a per-row remove). The desktop table/
   pagination/sort logic is unchanged. */
class SfInspectionFormsView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_insp_forms_root">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Inspection Forms</span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-add-btn sf-desktop-only" t-on-click="onAdd">Add Inspection Form</button>
        </div>
    </div>

    <!-- ═══════════════ MOBILE SEARCH BAR ═══════════════ -->
    <div class="sf-mob-only sf-mvc-searchbar">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
        <input type="text" placeholder="Search" t-att-value="state.keyword" t-on-input="onFilter"/>
        <label class="sf-mvc-search-label">Search</label>
        <t t-if="state.keyword">
            <button type="button" class="sf-mr-mob-icon-btn" t-on-click="onClearKeyword" aria-label="Clear search">&#10005;</button>
        </t>
    </div>

    <!-- ═══════════════ MOBILE FLAT LIST ═══════════════ -->
    <div class="sf-mob-only sf-if-mob-list">
        <t t-if="!state.loading and filtered.length === 0">
            <div class="sf-mmc-empty">
                <div class="sf-mmc-empty-title">No Inspection Forms Yet</div>
            </div>
        </t>
        <t t-foreach="filtered" t-as="f" t-key="f.id">
            <div class="sf-if-mob-row" t-on-click="() => this.onEdit(f.id)"><t t-esc="f.name"/></div>
        </t>
    </div>

    <button type="button" class="sf-mobile-fab sf-mob-only" t-on-click="onAdd" aria-label="Add Inspection Form">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        Add
    </button>

    <!-- ═══════════════ DESKTOP: Active/Archived tabs + table ═══════════════ -->
    <div class="sf-sub-tabs sf-desktop-only">
        <button class="sf-sub-tab" t-att-class="state.activeTab === 'active' ? 'sf-sub-tab-active' : ''" t-on-click="() => this.setActiveTab('active')">Active</button>
        <button class="sf-sub-tab" t-att-class="state.activeTab === 'archived' ? 'sf-sub-tab-active' : ''" t-on-click="() => this.setActiveTab('archived')">Archived</button>
    </div>
    <div class="sf-card sf-log-list-panel sf-desktop-only">
        <div class="sf-fbar">
            <input class="sf-finput" type="text"
                   placeholder="Filter By Keyword"
                   t-att-value="state.keyword"
                   t-on-input="onFilter"/>
        </div>

        <t t-if="state.loading">
            <div class="sf-loading">Loading&#8230;</div>
        </t>
        <t t-else="">
            <div class="sf-table-wrapper">
                <table class="sf-tbl">
                    <colgroup>
                        <col style="width:44px"/>
                        <col/>
                        <col style="width:280px"/>
                        <col style="width:120px"/>
                        <col style="width:52px"/>
                    </colgroup>
                    <thead>
                        <tr class="sf-col-row">
                            <th class="sf-th-chk"><input type="checkbox"/></th>
                            <th class="sf-th-name" t-on-click="onSort">
                                Inspection Form
                                <t t-if="state.sortAsc"> &#8743;</t>
                                <t t-else=""> &#8744;</t>
                            </th>
                            <th class="sf-th-desc">Short Description</th>
                            <th class="sf-th-count">Task Count</th>
                            <th class="sf-th-act"></th>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="paged.length === 0">
                            <tr>
                                <td colspan="5">
                                    <div class="sf-empty-state">
                                        <div class="sf-empty-title">No Inspection Forms Yet</div>
                                        <div class="sf-empty-desc">Create reusable checklists to inspect your vehicles.</div>
                                        <button class="sf-add-btn" t-on-click="onAdd">Add Inspection Form</button>
                                    </div>
                                </td>
                            </tr>
                        </t>
                        <t t-foreach="paged" t-as="form" t-key="form.id">
                            <tr class="sf-row" t-on-click="(ev) => this.onEdit(form.id, ev)">
                                <td class="sf-td-chk">
                                    <input type="checkbox" t-on-click.stop="() => {}"/>
                                </td>
                                <td class="sf-td-name"><t t-esc="form.name"/></td>
                                <td class="sf-td-desc"><t t-esc="form.description || '-'"/></td>
                                <td class="sf-td-count"><t t-esc="form.task_ids ? form.task_ids.length : 0"/> tasks</td>
                                <td class="sf-td-act">
                                    <div class="sf-km-wrap">
                                        <button class="sf-km-btn"
                                                t-on-click.stop="(ev) => this.onKebab(form.id, ev)">
                                            &#8942;
                                        </button>
                                        <div t-att-class="state.openId === form.id ? 'sf-km-drop sf-km-open' : 'sf-km-drop'">
                                            <button t-on-click.stop="(ev) => this.onEdit(form.id, ev)">Edit</button>
                                            <button class="sf-del-item"
                                                    t-on-click.stop="(ev) => this.onDelete(form.id, ev)">Delete</button>
                                        </div>
                                    </div>
                                </td>
                            </tr>
                        </t>
                    </tbody>
                </table>
            </div>

            <t t-if="total > 0">
                <div class="sf-pgbar">
                    <ul class="pagination sf-pagination">
                        <li class="page-item" t-att-class="isFirstPage ? 'disabled' : ''">
                            <a class="page-link" t-on-click="() => this.gotoPage(1)">
                                <i class="fa fa-angle-double-left"></i>
                            </a>
                        </li>
                        <li class="page-item" t-att-class="isFirstPage ? 'disabled' : ''">
                            <a class="page-link" t-on-click="() => this.gotoPage(state.page - 1)">
                                <i class="fa fa-angle-left"></i>
                            </a>
                        </li>
                        <t t-foreach="pageNums" t-as="n" t-key="n">
                            <li class="page-item" t-att-class="n === state.page ? 'active' : ''">
                                <a class="page-link" t-on-click="() => this.gotoPage(n)">
                                    <t t-esc="n"/>
                                </a>
                            </li>
                        </t>
                        <li class="page-item" t-att-class="isLastPage ? 'disabled' : ''">
                            <a class="page-link" t-on-click="() => this.gotoPage(state.page + 1)">
                                <i class="fa fa-angle-right"></i>
                            </a>
                        </li>
                        <li class="page-item" t-att-class="isLastPage ? 'disabled' : ''">
                            <a class="page-link" t-on-click="() => this.gotoPage(totalPages)">
                                <i class="fa fa-angle-double-right"></i>
                            </a>
                        </li>
                    </ul>
                    <div class="sf-pg-info">
                        Showing <t t-esc="fromRecord"/> to <t t-esc="toRecord"/> of <t t-esc="total"/>
                    </div>
                    <div class="sf-pg-sel-wrap">
                        <select class="sf-pg-sel" t-on-change="onPageSize">
                            <t t-foreach="[10,25,50,100]" t-as="n" t-key="n">
                                <option t-att-value="n" t-att-selected="n === state.pageSize">
                                    Show <t t-esc="n"/>
                                </option>
                            </t>
                        </select>
                    </div>
                </div>
            </t>
        </t>
    </div>

    <!-- ═══════════════ FULL-PAGE ADD/EDIT INSPECTION FORM ═══════════════
         Matches the reference app exactly: back arrow + title + save/
         delete icons in the header, Form Name / Description fields,
         Odometer/Signature mandatory checkboxes, a navy "Inspection Task"
         bar with a + that opens the task picker, and the resulting task
         list with a drag handle + remove per row. Used for both mobile
         and desktop — there was no separate desktop design to preserve
         (Add/Edit previously fell through to a bare native form). -->
    <t t-if="state.showFormPage">
        <div class="sf-if-form-page">
            <div class="sf-hdr">
                <button type="button" class="sf-mob-back-btn" t-on-click="onCloseForm" aria-label="Back">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
                </button>
                <div class="sf-title-wrap">
                    <span class="sf-title"><t t-esc="state.form.id ? 'Edit Inspection Form' : 'Add Inspection Form'"/></span>
                </div>
                <div class="sf-hdr-right">
                    <t t-if="state.form.id">
                        <button type="button" class="sf-if-hdr-icon-btn" t-on-click="onOpenDeleteConfirm" aria-label="Delete">
                            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                        </button>
                    </t>
                    <button class="sf-save-btn" t-on-click="onSaveForm">Save</button>
                </div>
            </div>
            <div class="sf-if-form-scroll">
                <div t-attf-class="sf-form-field{{ state.attemptedSave and !state.form.name ? ' sf-input-invalid' : '' }}">
                    <label class="sf-form-label">Form Name</label>
                    <input class="sf-form-input" type="text" placeholder="Form Name" t-att-value="state.form.name" t-on-input="(ev) => state.form.name = ev.target.value"/>
                    <t t-if="state.attemptedSave and !state.form.name">
                        <div class="sf-required-msg">This is required</div>
                    </t>
                </div>
                <div class="sf-form-field">
                    <label class="sf-form-label">Description</label>
                    <input class="sf-form-input" type="text" placeholder="Description" t-att-value="state.form.description" t-on-input="(ev) => state.form.description = ev.target.value"/>
                </div>

                <label class="sf-if-checkbox-row">
                    <input type="checkbox" t-att-checked="state.form.odometer_mandatory" t-on-change="(ev) => state.form.odometer_mandatory = ev.target.checked"/>
                    <span>Odometer is mandatory during submission</span>
                </label>
                <label class="sf-if-checkbox-row">
                    <input type="checkbox" t-att-checked="state.form.signature_mandatory" t-on-change="(ev) => state.form.signature_mandatory = ev.target.checked"/>
                    <span>Signature is mandatory during submission</span>
                </label>

                <button type="button" class="sf-if-task-header-btn" t-on-click="onOpenTaskPicker">
                    <span>Inspection Task</span>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                </button>
                <t t-if="state.attemptedSave and state.form.lines.length === 0">
                    <div class="sf-required-msg">Please add at least one inspection task</div>
                </t>

                <t t-if="state.form.lines.length">
                    <div class="sf-if-reorder-hint">Long press on a task to reorder it</div>
                    <t t-foreach="state.form.lines" t-as="line" t-key="line.key">
                        <div class="sf-if-task-row"
                             t-att-class="state.dragOverKey === line.key ? 'sf-if-task-row-dragover' : ''"
                             draggable="true"
                             t-on-dragstart="(ev) => this.onLineDragStart(ev, line.key)"
                             t-on-dragover="(ev) => this.onLineDragOver(ev, line.key)"
                             t-on-drop="(ev) => this.onLineDrop(ev, line.key)"
                             t-on-dragend="onLineDragEnd">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
                            <span class="sf-if-task-row-name"><t t-esc="line.task_name"/></span>
                            <span class="sf-if-task-row-remove" t-on-click.stop="() => this.onRemoveLine(line.key)">&#10005;</span>
                        </div>
                    </t>
                </t>
            </div>
        </div>
    </t>

    <!-- ═══════════════ TASK PICKER BOTTOM SHEET ═══════════════ -->
    <t t-if="state.showTaskPicker">
        <div class="sf-dd-backdrop" t-on-click="onCloseTaskPicker"/>
        <div class="sf-dd-panel sf-if-task-picker-sheet" t-att-class="state.pickerExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
            <div class="sf-dd-handle-wrap" t-on-pointerdown="onPickerHandlePointerDown"><div class="sf-dd-handle"/></div>
            <div class="sf-dd-title">Inspection Tasks</div>
            <div class="sf-dd-search">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                <input type="text" t-att-value="state.pickerSearch" t-on-input="onPickerSearchInput" placeholder="Search" autofocus="autofocus"/>
                <t t-if="state.pickerSearch">
                    <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearPickerSearch" aria-label="Clear search">&#10005;</button>
                </t>
            </div>
            <div class="sf-dd-list">
                <t t-foreach="filteredPickerTasks" t-as="task" t-key="task.id">
                    <label class="sf-if-picker-row">
                        <span><t t-esc="task.name"/></span>
                        <input type="checkbox" t-att-checked="isTaskPicked(task.id)" t-on-change="() => this.onTogglePickerTask(task)"/>
                    </label>
                </t>
                <t t-if="filteredPickerTasks.length === 0">
                    <div class="sf-dd-empty">No matches</div>
                </t>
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
                    Are you sure you want to delete this inspection form?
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
        useExternalListener(window, "click", () => { this.state.openId = null; });

        this.state = useState({
            forms: [],
            loading: true,
            keyword: "",
            page: 1,
            pageSize: 10,
            sortAsc: true,
            openId: null,
            activeTab: "active",

            allTasks: [],
            showFormPage: false,
            attemptedSave: false,
            form: this._emptyForm(),

            showTaskPicker: false,
            pickerSearch: "",
            pickerExpanded: false,

            dragOverKey: null,

            showDeleteConfirm: false,
            deleteId: null,
        });

        onWillStart(async () => { await this._load(); });
    }

    _emptyForm() {
        return {
            id: false,
            name: "",
            description: "",
            odometer_mandatory: true,
            signature_mandatory: false,
            lines: [],
        };
    }

    async _load() {
        try {
            const [forms, tasks] = await Promise.all([
                this.orm.searchRead(
                    "simply.fleet.inspection.template", [],
                    ["id", "name", "description", "active", "task_ids"],
                    { order: "name asc", limit: 0, context: { active_test: false } }
                ),
                this.orm.searchRead(
                    "simply.fleet.inspection.task", [["active", "=", true]],
                    ["id", "name"], { order: "name asc", limit: 0 }
                ),
            ]);
            this.state.forms = forms;
            this.state.allTasks = tasks;
        } catch (e) { console.error("[SF Inspection Forms]", e); }
        this.state.loading = false;
    }

    get filtered() {
        const showActive = this.state.activeTab === "active";
        let f = this.state.forms.filter(r => r.active === showActive);
        const kw = (this.state.keyword || "").toLowerCase().trim();
        if (kw) f = f.filter(r => r.name.toLowerCase().includes(kw));
        return this.state.sortAsc ? f : f.slice().reverse();
    }
    get total() { return this.filtered.length; }
    get totalPages() { return Math.max(1, Math.ceil(this.total / this.state.pageSize)); }
    get isFirstPage() { return this.state.page <= 1; }
    get isLastPage() { return this.state.page >= this.totalPages; }
    get fromRecord() { return this.total ? (this.state.page - 1) * this.state.pageSize + 1 : 0; }
    get toRecord() { return Math.min(this.state.page * this.state.pageSize, this.total); }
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

    onFilter(ev) { this.state.keyword = ev.target.value; this.state.page = 1; }
    onClearKeyword() { this.state.keyword = ""; this.state.page = 1; }
    onSort() { this.state.sortAsc = !this.state.sortAsc; }
    setActiveTab(tab) { this.state.activeTab = tab; this.state.page = 1; }
    gotoPage(p) { this.state.page = Math.max(1, Math.min(p, this.totalPages)); }
    onPageSize(ev) { this.state.pageSize = parseInt(ev.target.value) || 10; this.state.page = 1; }

    onKebab(id, ev) {
        ev.stopPropagation();
        this.state.openId = this.state.openId === id ? null : id;
    }

    /* ── Add/Edit full-page form ──────────────────────────────── */
    onAdd() {
        this.state.openId = null;
        this.state.form = this._emptyForm();
        this.state.attemptedSave = false;
        this.state.showFormPage = true;
    }
    async onEdit(id, ev) {
        if (ev) ev.stopPropagation();
        this.state.openId = null;
        try {
            const [rec] = await this.orm.read(
                "simply.fleet.inspection.template", [id],
                ["id", "name", "description", "odometer_mandatory", "signature_mandatory", "template_line_ids"]
            );
            const lineRecs = rec.template_line_ids.length
                ? await this.orm.read("simply.fleet.inspection.template.line", rec.template_line_ids, ["id", "task_id", "sequence"])
                : [];
            lineRecs.sort((a, b) => a.sequence - b.sequence);
            this.state.form = {
                id: rec.id,
                name: rec.name || "",
                description: rec.description || "",
                odometer_mandatory: rec.odometer_mandatory,
                signature_mandatory: rec.signature_mandatory,
                lines: lineRecs.map(l => ({
                    key: "l" + (_lineSeq++),
                    lineId: l.id,
                    task_id: Array.isArray(l.task_id) ? l.task_id[0] : l.task_id,
                    task_name: Array.isArray(l.task_id) ? l.task_id[1] : "",
                })),
            };
            this.state.attemptedSave = false;
            this.state.showFormPage = true;
        } catch (e) { console.error("[SF Inspection Forms] edit", e); }
    }
    onCloseForm() { this.state.showFormPage = false; }

    async onSaveForm() {
        this.state.attemptedSave = true;
        const f = this.state.form;
        if (!f.name || f.lines.length === 0) return;

        const vals = {
            name: f.name,
            description: f.description || false,
            odometer_mandatory: f.odometer_mandatory,
            signature_mandatory: f.signature_mandatory,
            task_ids: [[6, 0, f.lines.map(l => l.task_id)]],
        };
        try {
            let id = f.id;
            if (id) {
                await this.orm.write("simply.fleet.inspection.template", [id], vals);
            } else {
                id = await this.orm.create("simply.fleet.inspection.template", [vals]);
            }
            // task_ids write (re)builds template_line_ids with default
            // sequencing — re-apply this form's own order on top of that.
            const [saved] = await this.orm.read("simply.fleet.inspection.template", [id], ["template_line_ids"]);
            const lineRecs = saved.template_line_ids.length
                ? await this.orm.read("simply.fleet.inspection.template.line", saved.template_line_ids, ["id", "task_id"])
                : [];
            const lineIdByTask = Object.fromEntries(lineRecs.map(l => [Array.isArray(l.task_id) ? l.task_id[0] : l.task_id, l.id]));
            let seq = 10;
            for (const line of f.lines) {
                const lineId = lineIdByTask[line.task_id];
                if (lineId) await this.orm.write("simply.fleet.inspection.template.line", [lineId], { sequence: seq });
                seq += 10;
            }

            this.notification.add(
                f.id ? "Inspection Form updated successfully" : "Inspection Form added successfully",
                { type: "success" }
            );
            this.state.showFormPage = false;
            await this._load();
        } catch (e) {
            this.notification.add(e.data?.message || e.message || "Save failed", { type: "danger" });
        }
    }

    /* ── Task picker bottom sheet ──────────────────────────────── */
    onOpenTaskPicker() {
        this.state.pickerSearch = "";
        this.state.pickerExpanded = false;
        this.state.showTaskPicker = true;
    }
    onCloseTaskPicker() { this.state.showTaskPicker = false; }
    onPickerSearchInput(ev) { this.state.pickerSearch = ev.target.value; }
    onClearPickerSearch() { this.state.pickerSearch = ""; }
    get filteredPickerTasks() {
        const kw = (this.state.pickerSearch || "").toLowerCase().trim();
        if (!kw) return this.state.allTasks;
        return this.state.allTasks.filter(t => (t.name || "").toLowerCase().includes(kw));
    }
    isTaskPicked(taskId) {
        return this.state.form.lines.some(l => l.task_id === taskId);
    }
    onTogglePickerTask(task) {
        const idx = this.state.form.lines.findIndex(l => l.task_id === task.id);
        if (idx !== -1) {
            this.state.form.lines.splice(idx, 1);
        } else {
            this.state.form.lines.push({ key: "l" + (_lineSeq++), lineId: false, task_id: task.id, task_name: task.name });
        }
    }
    onPickerHandlePointerDown(ev) {
        const panel = ev.currentTarget.closest(".sf-if-task-picker-sheet");
        if (!panel) return;
        const startY = ev.clientY;
        const startExpanded = this.state.pickerExpanded;
        const onMove = (mv) => {
            const dy = mv.clientY - startY;
            if (!startExpanded && dy < -40) this.state.pickerExpanded = true;
            if (startExpanded && dy > 40) this.state.pickerExpanded = false;
        };
        const onUp = () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
    }

    onRemoveLine(key) {
        const idx = this.state.form.lines.findIndex(l => l.key === key);
        if (idx !== -1) this.state.form.lines.splice(idx, 1);
    }

    /* ── Task line drag-reorder — same recipe as the Work Order shell's
       column drag-reorder. ──────────────────────────────────────── */
    onLineDragStart(ev, key) {
        this._dragLineKey = key;
        if (ev.dataTransfer) {
            ev.dataTransfer.effectAllowed = "move";
            ev.dataTransfer.setData("text/plain", key);
        }
    }
    onLineDragOver(ev, key) {
        ev.preventDefault();
        this.state.dragOverKey = key;
    }
    onLineDrop(ev, key) {
        ev.preventDefault();
        this.state.dragOverKey = null;
        const lines = this.state.form.lines;
        const from = lines.findIndex(l => l.key === this._dragLineKey);
        const to = lines.findIndex(l => l.key === key);
        if (from === -1 || to === -1 || from === to) return;
        const next = lines.slice();
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved);
        this.state.form.lines = next;
    }
    onLineDragEnd() {
        this.state.dragOverKey = null;
        this._dragLineKey = null;
    }

    onOpenDeleteConfirm() { this.state.showDeleteConfirm = true; }
    onCloseDeleteConfirm() { this.state.showDeleteConfirm = false; }
    async onConfirmDelete() {
        const id = this.state.deleteId || this.state.form.id;
        if (!id) return;
        try {
            await this.orm.unlink("simply.fleet.inspection.template", [id]);
            this.state.forms = this.state.forms.filter(f => f.id !== id);
            this.state.showDeleteConfirm = false;
            this.state.showFormPage = false;
            this.state.deleteId = null;
        } catch (e) {
            this.notification.add(e.data?.message || e.message || "Delete failed", { type: "danger" });
        }
    }
    onDelete(id, ev) {
        if (ev) ev.stopPropagation();
        this.state.openId = null;
        this.state.deleteId = id;
        this.state.showDeleteConfirm = true;
    }
}

registry.category("actions").add("sf_inspection_forms", SfInspectionFormsView);
