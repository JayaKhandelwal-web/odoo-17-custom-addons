/** @odoo-module **/

import { Component, useState, useRef, onMounted, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Content-only page for Users (list). Backed by res.users, cross-referenced
   with this module's own security groups (group_simply_fleet_manager /
   group_simply_fleet_user) plus base.group_system for the "Role" column,
   and hr.employee (user_id -> parent_id) for "Manager" — no new models,
   just read/derive from what Odoo/HR already track. Mirrors the other
   shells' list-chrome conventions (column manager with drag-to-reorder,
   no side detail panel — row click opens Edit directly). */

const ROLE_DEFS = [
    { key: "admin", label: "Admin" },
    { key: "fleet_manager", label: "Manager" },
    { key: "fleet_user", label: "Driver/Operator" },
    { key: "other", label: "Technician" },
];

const COLUMN_DEFS = [
    { key: "email", label: "Email" },
    { key: "phone", label: "Phone" },
    { key: "role", label: "Role" },
    { key: "manager", label: "Manager" },
    { key: "joining_date", label: "Joining Date" },
    { key: "status", label: "Status" },
];
const DEFAULT_VISIBLE_COLUMNS = ["email", "phone", "role", "manager"];
const MOBILE_PAGE_CHUNK = 20;

class SfUsersShellView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_users_shell_root">

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Users</span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-add-btn sf-desktop-only" t-on-click="onAddUser">Add User</button>
        </div>
    </div>

    <!-- ═══════════════ MOBILE SEARCH BAR ═══════════════ -->
    <div class="sf-mob-only sf-mvc-searchbar sf-mr-mob-searchbar">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
        <input type="text" placeholder="Search by name or email" t-att-value="state.keyword" t-on-input="onFilter"/>
        <label class="sf-mvc-search-label">Search by name or email</label>
        <t t-if="state.keyword">
            <button type="button" class="sf-mr-mob-icon-btn" t-on-click="onClearKeyword" aria-label="Clear search">&#10005;</button>
        </t>
    </div>

    <!-- ═══════════════ MOBILE USER CARD LIST ═══════════════ -->
    <div class="sf-mob-only sf-is-mob-list" t-ref="mobileUserList">
        <t t-if="!state.loading and mobilePaged.length === 0">
            <div class="sf-mmc-empty">
                <div class="sf-mmc-empty-title">No Users</div>
            </div>
        </t>
        <t t-foreach="mobilePaged" t-as="r" t-key="r.id">
            <div class="sf-is-mob-row" t-on-click="() => this.onEditUser(r.id)">
                <span class="sf-is-mob-avatar sf-is-mob-avatar-initial"><t t-esc="initials(r.name)"/></span>
                <div class="sf-is-mob-main">
                    <div class="sf-is-mob-top">
                        <span class="sf-is-mob-vehicle"><t t-esc="r.name"/></span>
                        <span class="sf-badge sf-badge-info"><t t-esc="roleLabel(r.role_key)"/></span>
                    </div>
                    <div class="sf-is-mob-line"><t t-esc="r.email || '-'"/></div>
                    <div class="sf-is-mob-line"><t t-esc="r.phone || '-'"/></div>
                </div>
            </div>
        </t>
    </div>

    <button type="button" class="sf-mobile-fab sf-mob-only" t-on-click="onAddUser" aria-label="Add User">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        Add
    </button>

    <div class="sf-card sf-log-list-panel sf-desktop-only">
        <div class="sf-fbar">
            <input class="sf-finput" type="text"
                   placeholder="Filter By Keyword"
                   t-att-value="state.keyword"
                   t-on-input="onFilter"/>
            <div class="sf-dd-wrap">
                <button type="button" class="sf-fselect sf-dd-toggle" t-on-click="onToggleRoleDropdown">
                    <span><t t-esc="selectedRoleLabel"/></span>
                </button>
                <t t-if="state.showRoleDropdown">
                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                        <div class="sf-dd-list">
                            <t t-foreach="roleDefs" t-as="r" t-key="r.key">
                                <label class="sf-dd-item sf-dd-check-item">
                                    <input type="checkbox" t-att-checked="state.filterRoles.includes(r.key)" t-on-change="() => this.onToggleRoleOption(r.key)"/>
                                    <span><t t-esc="r.label"/></span>
                                </label>
                            </t>
                        </div>
                    </div>
                </t>
            </div>
            <div class="sf-dd-wrap">
                <button type="button" class="sf-fselect sf-dd-toggle" t-on-click="onToggleActiveDropdown">
                    <span><t t-esc="selectedActiveLabel"/></span>
                </button>
                <t t-if="state.showActiveDropdown">
                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                        <div class="sf-dd-list">
                            <div class="sf-dd-item" t-att-class="!state.filterActive ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectActive('')">All Users</div>
                            <div class="sf-dd-item" t-att-class="state.filterActive === 'active' ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectActive('active')">Active</div>
                            <div class="sf-dd-item" t-att-class="state.filterActive === 'archived' ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectActive('archived')">Inactive</div>
                        </div>
                    </div>
                </t>
            </div>
            <div class="sf-col-menu-wrap">
                <button class="sf-fbar-icon-btn" title="Manage Columns" t-on-click="onToggleColumnsMenu">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="9" y1="3" x2="9" y2="21"></line><line x1="15" y1="3" x2="15" y2="21"></line></svg>
                </button>
                <t t-if="state.showColumnsMenu">
                    <div class="sf-col-menu">
                        <div class="sf-col-menu-list" t-ref="colMenuList">
                            <t t-foreach="draftColumnDefs" t-as="col" t-key="col.key">
                                <label class="sf-col-menu-item"
                                       t-att-class="(state.dragOverKey === col.key ? 'sf-col-menu-item-dragover ' : '') + (state.draggingKey === col.key ? 'sf-col-menu-item-dragging' : '')"
                                       t-att-data-col-key="col.key"
                                       draggable="true"
                                       t-on-dragstart="(ev) => this.onColDragStart(ev, col.key)"
                                       t-on-dragover="(ev) => this.onColDragOver(ev, col.key)"
                                       t-on-drop="(ev) => this.onColDrop(ev, col.key)"
                                       t-on-dragend="onColDragEnd">
                                    <input type="checkbox" t-att-checked="state.draftColumns[col.key]" t-on-change="() => this.onToggleColumn(col.key)"/>
                                    <span><t t-esc="col.label"/></span>
                                    <svg class="sf-col-drag-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
                                </label>
                            </t>
                        </div>
                        <button class="sf-col-menu-apply" t-on-click="onApplyColumns">Apply</button>
                    </div>
                </t>
            </div>
            <button class="sf-morebtn">&#8942;</button>
        </div>

        <div class="sf-log-panels-row">
        <div class="sf-log-table-col">
        <t t-if="state.loading">
            <div class="sf-loading">Loading&#8230;</div>
        </t>
        <t t-else="">
            <div class="sf-table-wrapper">
                <table class="sf-tbl">
                    <thead>
                        <tr class="sf-col-row">
                            <th style="cursor:pointer;" t-on-click="onSort">Name<t t-if="state.sortAsc"> &#8743;</t><t t-if="!state.sortAsc"> &#8744;</t></th>
                            <t t-foreach="visibleOrderedColumns" t-as="col" t-key="col.key">
                                <th><t t-esc="col.label"/></th>
                            </t>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="paged.length === 0">
                            <tr>
                                <td t-att-colspan="visibleColumnCount">
                                    <div style="text-align:center;padding:48px 0;font-weight:600;color:#333;">No Records</div>
                                </td>
                            </tr>
                        </t>
                        <t t-foreach="paged" t-as="r" t-key="r.id">
                            <tr class="sf-row" t-att-class="r.id === state.detailSelectedId ? 'sf-row-selected' : ''" t-on-click="() => this.onSelectRow(r.id)">
                                <td style="font-weight:500;">
                                    <div style="display:flex;align-items:center;gap:10px;">
                                        <span style="width:20px;height:20px;border-radius:50%;background:#8a94a6;color:#ffffff;display:flex;align-items:center;justify-content:center;font-size:8px;font-weight:400;flex-shrink:0;"><t t-esc="initials(r.name)"/></span>
                                        <span><t t-esc="r.name"/></span>
                                    </div>
                                </td>
                                <t t-foreach="visibleOrderedColumns" t-as="col" t-key="col.key">
                                    <t t-if="col.key === 'status'">
                                        <td><span t-attf-class="sf-badge {{r.active !== false ? 'sf-badge-success' : 'sf-badge-info'}}"><t t-esc="r.active !== false ? 'Active' : 'Inactive'"/></span></td>
                                    </t>
                                    <t t-else="">
                                        <td><t t-esc="this.rowCellValue(r, col.key)"/></td>
                                    </t>
                                </t>
                            </tr>
                        </t>
                    </tbody>
                </table>
            </div>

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
        </div>

        <t t-if="state.detail">
        <div class="sf-log-detail-panel">
            <div class="sf-log-detail-hdr">
                <span class="sf-log-detail-title">User Details</span>
                <div class="sf-log-detail-actions">
                    <span class="sf-log-detail-icon-btn" title="Edit" t-on-click="() => this.onEditUser(state.detail.id)">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                    </span>
                    <span class="sf-log-detail-icon-btn" title="Delete" t-on-click="() => this.onOpenDeleteConfirm(state.detail.id)">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                    </span>
                    <span class="sf-log-detail-icon-btn" title="Close" t-on-click="onCloseDetail">&#10005;</span>
                </div>
            </div>
            <div class="sf-log-detail-veh">
                <span class="sf-log-detail-avatar" style="border-radius:50%;background:#8a94a6;color:#ffffff;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:600;flex-shrink:0;"><t t-esc="initials(state.detail.name)"/></span>
                <div style="flex:1 1 auto;display:flex;align-items:center;justify-content:space-between;">
                    <div>
                        <a class="sf-log-detail-veh-link" t-on-click="() => this.onEditUser(state.detail.id)"><t t-esc="state.detail.name"/></a>
                        <div class="sf-log-detail-oos" style="color:#6c757d;"><t t-esc="roleLabel(state.detail.role_key)"/></div>
                    </div>
                    <span t-attf-class="sf-badge {{state.detail.active !== false ? 'sf-badge-success' : 'sf-badge-info'}}"><t t-esc="state.detail.active !== false ? 'Active' : 'Inactive'"/></span>
                </div>
            </div>
            <div class="sf-log-detail-body">
                <div class="sf-log-detail-field">
                    <div class="sf-log-detail-label">Email</div>
                    <div class="sf-log-detail-value"><t t-esc="state.detail.email || '-'"/></div>
                </div>
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Phone</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.phone || '-'"/></div>
                    </div>
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Manager</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.manager_name || '-'"/></div>
                    </div>
                </div>
                <div class="sf-log-detail-field">
                    <div class="sf-log-detail-label">Address</div>
                    <div class="sf-log-detail-value"><t t-esc="state.detail.address || '-'"/></div>
                </div>
            </div>
        </div>
        </t>
        </div>
    </div>

    <!-- ═══════════════ DELETE CONFIRM MODAL ═══════════════ -->
    <t t-if="state.showDeleteConfirm">
        <div class="sf-confirm-overlay" t-on-click="onCloseDeleteConfirm">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseDeleteConfirm">&#10005;</span>
                <div class="sf-confirm-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="sf-confirm-text">
                    Are you sure you want to delete this user?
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
        this.action = useService("action");
        this.notification = useService("notification");
        this.colMenuListRef = useRef("colMenuList");
        this.mobileListRef = useRef("mobileUserList");

        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap")) {
                this.state.showRoleDropdown = false;
                this.state.showActiveDropdown = false;
            }
            if (!ev.target.closest(".sf-col-menu-wrap")) {
                this.state.showColumnsMenu = false;
            }
        });

        this.state = useState({
            loading: true,
            entries: [],
            keyword: "",
            managerKeyword: "",
            filterRoles: [],
            filterActive: "",
            mobileVisibleCount: MOBILE_PAGE_CHUNK,
            page: 1,
            pageSize: 10,
            sortAsc: true,
            showRoleDropdown: false,
            showActiveDropdown: false,

            showColumnsMenu: false,
            columns: Object.fromEntries(COLUMN_DEFS.map(c => [c.key, DEFAULT_VISIBLE_COLUMNS.includes(c.key)])),
            draftColumns: Object.fromEntries(COLUMN_DEFS.map(c => [c.key, DEFAULT_VISIBLE_COLUMNS.includes(c.key)])),
            columnOrder: COLUMN_DEFS.map(c => c.key),
            draftColumnOrder: COLUMN_DEFS.map(c => c.key),
            dragOverKey: null,
            draggingKey: null,

            detail: null,
            detailSelectedId: null,
            showDeleteConfirm: false,
            deleteTargetId: null,
        });

        onMounted(async () => {
            await this._load();
            const scrollEl = this.mobileListRef.el;
            if (scrollEl) scrollEl.addEventListener("scroll", () => this._onMobileListScroll(scrollEl));
        });
    }

    get roleDefs() { return ROLE_DEFS; }
    roleLabel(key) {
        const found = ROLE_DEFS.find(r => r.key === key);
        return found ? found.label : "User";
    }

    _formatDate(dateStr) {
        const d = new Date(dateStr + "T00:00:00");
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }
    rowCellValue(row, key) {
        switch (key) {
            case "email": return row.email || "-";
            case "phone": return row.phone || "-";
            case "role": return this.roleLabel(row.role_key);
            case "manager": return row.manager_name || "-";
            case "joining_date": return row.joining_date ? this._formatDate(row.joining_date) : "-";
            default: return "-";
        }
    }

    /* ── Columns visibility + order menu ──────────────────────────── */
    get columnDefs() { return COLUMN_DEFS; }
    get orderedColumnDefs() {
        return this.state.columnOrder.map(key => COLUMN_DEFS.find(c => c.key === key)).filter(Boolean);
    }
    get draftColumnDefs() {
        const order = this.state.draftColumnOrder || this.state.columnOrder;
        return order.map(key => COLUMN_DEFS.find(c => c.key === key)).filter(Boolean);
    }
    get visibleOrderedColumns() {
        return this.orderedColumnDefs.filter(col => this.state.columns[col.key]);
    }
    get visibleColumnCount() { return 1 + this.visibleOrderedColumns.length; }

    onToggleColumnsMenu(ev) {
        if (ev) ev.stopPropagation();
        if (!this.state.showColumnsMenu) {
            this.state.draftColumns = { ...this.state.columns };
            this.state.draftColumnOrder = this.state.columnOrder.slice();
        }
        this.state.showColumnsMenu = !this.state.showColumnsMenu;
    }
    onToggleColumn(key) {
        this.state.draftColumns[key] = !this.state.draftColumns[key];
    }
    onApplyColumns() {
        this.state.columns = { ...this.state.draftColumns };
        this.state.columnOrder = this.state.draftColumnOrder;
        this.state.showColumnsMenu = false;
    }

    _captureColRects() {
        const container = this.colMenuListRef.el;
        const rects = new Map();
        if (!container) return rects;
        container.querySelectorAll(".sf-col-menu-item").forEach(el => {
            rects.set(el.dataset.colKey, el.getBoundingClientRect());
        });
        return rects;
    }
    _playColFlip(firstRects) {
        const container = this.colMenuListRef.el;
        if (!container) return;
        container.querySelectorAll(".sf-col-menu-item").forEach(el => {
            const first = firstRects.get(el.dataset.colKey);
            if (!first) return;
            const last = el.getBoundingClientRect();
            const dy = first.top - last.top;
            if (!dy) return;
            el.style.transition = "none";
            el.style.transform = `translateY(${dy}px)`;
            requestAnimationFrame(() => {
                el.style.transition = "transform 0.18s ease";
                el.style.transform = "";
            });
        });
    }
    onColDragStart(ev, key) {
        this._dragColKey = key;
        this.state.draggingKey = key;
        if (ev.dataTransfer) {
            ev.dataTransfer.effectAllowed = "move";
            ev.dataTransfer.setData("text/plain", key);
        }
    }
    onColDragOver(ev, key) {
        ev.preventDefault();
        this.state.dragOverKey = key;
    }
    onColDrop(ev, key) {
        ev.preventDefault();
        this.state.dragOverKey = null;
        const order = this.state.draftColumnOrder;
        const from = order.indexOf(this._dragColKey);
        const to = order.indexOf(key);
        if (from === -1 || to === -1 || from === to) return;
        const firstRects = this._captureColRects();
        const next = order.slice();
        next.splice(from, 1);
        next.splice(to, 0, this._dragColKey);
        this.state.draftColumnOrder = next;
        requestAnimationFrame(() => this._playColFlip(firstRects));
    }
    onColDragEnd() {
        this.state.dragOverKey = null;
        this.state.draggingKey = null;
        this._dragColKey = null;
    }

    /* Avatar text: first letters of the first two words ("Anchal Gupta" -> "AG"). */
    initials(name) {
        const words = (name || "").trim().split(/\s+/).filter(Boolean);
        if (!words.length) return "?";
        return words.slice(0, 2).map(w => w.charAt(0).toUpperCase()).join("");
    }

    /* ── Data loading ─────────────────────────────────────────── */
    async _load() {
        this.state.loading = true;
        try {
            const groupData = await this.orm.searchRead(
                "ir.model.data",
                ["|", "|",
                    "&", ["module", "=", "base"], ["name", "=", "group_system"],
                    "&", ["module", "=", "simply_fleet"], ["name", "=", "group_simply_fleet_manager"],
                    "&", ["module", "=", "simply_fleet"], ["name", "=", "group_simply_fleet_user"],
                ],
                ["module", "name", "res_id"],
                { limit: 0 }
            );
            const groupIds = { admin: null, fleet_manager: null, fleet_user: null };
            groupData.forEach(g => {
                if (g.module === "base" && g.name === "group_system") groupIds.admin = g.res_id;
                else if (g.module === "simply_fleet" && g.name === "group_simply_fleet_manager") groupIds.fleet_manager = g.res_id;
                else if (g.module === "simply_fleet" && g.name === "group_simply_fleet_user") groupIds.fleet_user = g.res_id;
            });

            const sysRefs = await this.orm.searchRead(
                "ir.model.data",
                [["module", "=", "base"], ["name", "in", ["user_root", "default_user", "public_user"]], ["model", "=", "res.users"]],
                ["res_id"], { limit: 0 }
            );
            const systemUserIds = sysRefs.map(x => x.res_id);
            const [users, employees] = await Promise.all([
                this.orm.searchRead(
                    "res.users",
                    [["share", "=", false], ["id", "not in", systemUserIds]],
                    ["id", "name", "email", "phone", "login", "active", "groups_id", "joining_date", "address"],
                    { context: { active_test: false }, limit: 0 }
                ),
                this.orm.searchRead("hr.employee", [], ["user_id", "parent_id"], { limit: 0 }),
            ]);

            const managerByUserId = {};
            employees.forEach(e => {
                const uid = Array.isArray(e.user_id) ? e.user_id[0] : false;
                if (uid && Array.isArray(e.parent_id)) managerByUserId[uid] = e.parent_id[1];
            });

            this.state.entries = users.map(u => {
                const gset = u.groups_id || [];
                let role_key = "other";
                if (groupIds.admin && gset.includes(groupIds.admin)) role_key = "admin";
                else if (groupIds.fleet_manager && gset.includes(groupIds.fleet_manager)) role_key = "fleet_manager";
                else if (groupIds.fleet_user && gset.includes(groupIds.fleet_user)) role_key = "fleet_user";
                return {
                    ...u,
                    email: u.email || u.login || "",
                    role_key,
                    manager_name: managerByUserId[u.id] || "-",
                };
            });
        } catch (e) { console.error("[SF Users]", e); }
        this.state.loading = false;
    }

    /* ── Filtering / sorting / pagination ────────────────────────── */
    get filtered() {
        const kw = (this.state.keyword || "").toLowerCase().trim();
        const mkw = (this.state.managerKeyword || "").toLowerCase().trim();
        let list = this.state.entries;
        if (kw) list = list.filter(r => (r.name || "").toLowerCase().includes(kw) || (r.email || "").toLowerCase().includes(kw) || (r.phone || "").toLowerCase().includes(kw));
        if (mkw) list = list.filter(r => (r.manager_name || "").toLowerCase().includes(mkw));
        if (this.state.filterRoles.length) list = list.filter(r => this.state.filterRoles.includes(r.role_key));
        if (this.state.filterActive === "active") list = list.filter(r => r.active !== false);
        else if (this.state.filterActive === "archived") list = list.filter(r => r.active === false);
        list = list.slice().sort((a, b) => (a.name || "").localeCompare(b.name || ""));
        return this.state.sortAsc ? list : list.reverse();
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

    onFilter(ev)        { this.state.keyword = ev.target.value; this.state.page = 1; this.state.mobileVisibleCount = MOBILE_PAGE_CHUNK; }
    onClearKeyword()    { this.state.keyword = ""; this.state.page = 1; this.state.mobileVisibleCount = MOBILE_PAGE_CHUNK; }
    onManagerFilter(ev) { this.state.managerKeyword = ev.target.value; this.state.page = 1; }
    onSort()            { this.state.sortAsc = !this.state.sortAsc; }
    gotoPage(p)          { this.state.page = Math.max(1, Math.min(p, this.totalPages)); }
    onPageSize(ev)       { this.state.pageSize = parseInt(ev.target.value) || 10; this.state.page = 1; }

    /* ── Mobile card list — infinite-scroll chunk over the same
       filtered/sorted list the desktop table paginates numerically. */
    get mobilePaged() {
        return this.filtered.slice(0, this.state.mobileVisibleCount);
    }
    _onMobileListScroll(el) {
        if (this.state.mobileVisibleCount >= this.filtered.length) return;
        const nearBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 150;
        if (nearBottom) {
            this.state.mobileVisibleCount = Math.min(
                this.state.mobileVisibleCount + MOBILE_PAGE_CHUNK,
                this.filtered.length
            );
        }
    }

    get selectedRoleLabel() {
        if (!this.state.filterRoles.length) return "All Roles";
        return this.state.filterRoles.map(k => this.roleLabel(k)).join(", ");
    }
    onToggleRoleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showActiveDropdown = false;
        this.state.showRoleDropdown = !this.state.showRoleDropdown;
    }
    onToggleRoleOption(key) {
        const idx = this.state.filterRoles.indexOf(key);
        if (idx === -1) this.state.filterRoles.push(key);
        else this.state.filterRoles.splice(idx, 1);
        this.state.page = 1;
    }

    get selectedActiveLabel() {
        if (this.state.filterActive === "active") return "Active";
        if (this.state.filterActive === "archived") return "Inactive";
        return "All Users";
    }
    onToggleActiveDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showRoleDropdown = false;
        this.state.showActiveDropdown = !this.state.showActiveDropdown;
    }
    onSelectActive(val) {
        this.state.filterActive = val;
        this.state.page = 1;
        this.state.showActiveDropdown = false;
    }

    /* ── Row detail panel ─────────────────────────────────────── */
    onSelectRow(id) {
        if (this.state.detailSelectedId === id) {
            this.onCloseDetail();
            return;
        }
        this.state.detail = this.state.entries.find(r => r.id === id) || null;
        this.state.detailSelectedId = this.state.detail ? id : null;
    }
    onCloseDetail() {
        this.state.detail = null;
        this.state.detailSelectedId = null;
    }

    /* ── Delete confirmation ──────────────────────────────────── */
    onOpenDeleteConfirm(id) {
        this.state.deleteTargetId = id;
        this.state.showDeleteConfirm = true;
    }
    onCloseDeleteConfirm() {
        this.state.showDeleteConfirm = false;
        this.state.deleteTargetId = null;
    }
    async onConfirmDelete() {
        const id = this.state.deleteTargetId;
        if (!id) return;
        try {
            await this.orm.unlink("res.users", [id]);
            const idx = this.state.entries.findIndex(r => r.id === id);
            if (idx !== -1) this.state.entries.splice(idx, 1);
            if (this.state.detailSelectedId === id) this.onCloseDetail();
        } catch (e) {
            this.notification.add("This user can't be deleted — it's referenced elsewhere. Try archiving it instead.", { type: "danger", sticky: false });
        }
        this.state.showDeleteConfirm = false;
        this.state.deleteTargetId = null;
    }

    /* ── CRUD nav ──────────────────────────────────────────────── */
    async onAddUser() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_user_form" });
    }
    async onEditUser(id) {
        await this.action.doAction({
            type: "ir.actions.client",
            tag: "sf_user_form",
            params: { resId: id },
        });
    }
}

registry.category("actions").add("sf_users_shell", SfUsersShellView);
