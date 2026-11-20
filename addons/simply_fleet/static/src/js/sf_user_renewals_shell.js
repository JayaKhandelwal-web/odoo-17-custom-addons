/** @odoo-module **/

import { Component, useState, onMounted, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/* Content-only page for Reminders > User Renewals. Matches the real
   SimplyFleet mobile app's User Renewals screen (verified against the
   Android build): a read-only report — filter by user, search by document
   name, sort by Due Date / Driver Name, and a per-card kebab with only
   "View Document". No Add/Edit/Delete/Mark-as-Renewed exist there, so this
   page doesn't have them either (unlike Vehicle Renewals / Maintenance
   Reminders, which are admin-editable in the real app too). */
class SfUserRenewalsShellView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_user_renewals_shell_root">

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">User Renewals</span>
        </div>
    </div>

    <div class="sf-card sf-log-list-panel">

        <div class="sf-ur-user-filter-row">
            <div class="sf-dd-wrap sf-ur-user-dd">
                <button type="button" class="sf-fselect sf-dd-toggle sf-ur-user-toggle" t-on-click="onToggleUserDropdown">
                    <span><t t-esc="selectedEmployee ? selectedEmployee.name : 'All users'"/></span>
                </button>
                <t t-if="state.userFilterId">
                    <button type="button" class="sf-dd-toggle-clear sf-ur-user-clear" t-on-click.stop="onClearUserFilter" aria-label="Clear user filter">&#10005;</button>
                </t>
                <t t-if="state.showUserDropdown">
                    <div class="sf-dd-panel sf-ur-user-panel" t-on-click.stop="() => {}">
                        <div class="sf-dd-handle-wrap sf-mob-only"><div class="sf-dd-handle"/></div>
                        <div class="sf-dd-title sf-mob-only">All users</div>
                        <div class="sf-dd-search">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                            <input type="text" t-att-value="state.userSearchText" t-on-input="onUserSearchInput" placeholder="Search" autofocus="autofocus"/>
                            <t t-if="state.userSearchText">
                                <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearUserSearch" aria-label="Clear search">&#10005;</button>
                            </t>
                        </div>
                        <div class="sf-dd-list">
                            <div class="sf-dd-item" t-att-class="!state.userFilterId ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectUserFilter(false)">All users</div>
                            <t t-foreach="filteredEmployeesForFilter" t-as="e" t-key="e.id">
                                <div class="sf-dd-item sf-ur-user-dd-item" t-att-class="isSel(e.id, state.userFilterId) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectUserFilter(e.id)">
                                    <span class="sf-asset-avatar sf-ur-dd-avatar">
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                                    </span>
                                    <span class="sf-ur-dd-item-text">
                                        <span class="sf-ur-dd-item-name"><t t-esc="e.name"/></span>
                                        <span class="sf-ur-dd-item-email"><t t-esc="e.work_email || '-'"/></span>
                                    </span>
                                </div>
                            </t>
                            <t t-if="filteredEmployeesForFilter.length === 0">
                                <div class="sf-dd-empty">No matches</div>
                            </t>
                        </div>
                    </div>
                    <div class="sf-dd-backdrop sf-mob-only" t-on-click="onCloseUserDropdown"/>
                </t>
            </div>
        </div>

        <div class="sf-fbar sf-ur-search-row">
            <div class="sf-ur-search-wrap">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                <input class="sf-ur-search-input" type="text" placeholder="Document Name" t-att-value="state.keyword" t-on-input="onFilter"/>
                <label class="sf-ur-search-label">Document Name</label>
                <t t-if="state.keyword">
                    <button type="button" class="sf-dd-search-clear sf-ur-search-clear" t-on-click="onClearKeyword" aria-label="Clear search">&#10005;</button>
                </t>
            </div>
            <button type="button" class="sf-morebtn sf-ur-sort-dir-btn" title="Reverse order" t-on-click="onToggleSortDir">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="21" y1="6" x2="7" y2="6"/><line x1="21" y1="12" x2="10" y2="12"/><line x1="21" y1="18" x2="13" y2="18"/></svg>
            </button>
            <div class="sf-dd-wrap sf-ur-sort-field-wrap">
                <button type="button" class="sf-morebtn sf-ur-sort-field-btn" title="Sort" t-on-click="onToggleSortMenu">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon></svg>
                </button>
                <t t-if="state.showSortMenu">
                    <div class="sf-ur-sortmenu" t-on-click.stop="() => {}">
                        <div class="sf-ur-sortmenu-item" t-att-class="state.sortField === 'due_date' ? 'sf-ur-sortmenu-item-active' : ''" t-on-click="() => this.onSelectSortField('due_date')">Sort by Due Date</div>
                        <div class="sf-ur-sortmenu-item" t-att-class="state.sortField === 'name' ? 'sf-ur-sortmenu-item-active' : ''" t-on-click="() => this.onSelectSortField('name')">Sort by Driver Name</div>
                    </div>
                </t>
            </div>
        </div>

        <div class="sf-ur-list">
            <t t-if="state.loading">
                <div class="sf-loading">Loading&#8230;</div>
            </t>
            <t t-else="">
                <t t-if="filtered.length === 0">
                    <div class="sf-ur-empty">No Records</div>
                </t>
                <t t-foreach="filtered" t-as="r" t-key="r.id">
                    <div class="sf-ur-card">
                        <span class="sf-asset-avatar sf-ur-card-avatar">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                        </span>
                        <div class="sf-ur-card-body">
                            <div class="sf-ur-card-name"><t t-esc="r.employee_name"/></div>
                            <div class="sf-ur-card-doc"><t t-esc="r.document_name"/></div>
                            <div class="sf-ur-card-date"><t t-esc="r.due_date_display"/></div>
                            <div class="sf-ur-bar-track">
                                <div t-attf-class="sf-ur-bar-fill sf-ur-bar-{{r.status_bucket_class}}" t-attf-style="width: {{r.progress_percent}}%"></div>
                            </div>
                        </div>
                        <button type="button" class="sf-morebtn sf-ur-card-kebab" t-on-click.stop="(ev) => this.onToggleKebab(r.id, ev)">&#8942;</button>
                        <t t-if="state.kebabOpenId === r.id">
                            <div class="sf-task-kebab-menu" t-att-style="'top:' + state.kebabPos.top + 'px; left:' + state.kebabPos.left + 'px;'" t-on-click.stop="() => {}">
                                <div class="sf-task-kebab-item" t-on-click="() => this.onViewDocument(r.id)">View Document</div>
                            </div>
                        </t>
                    </div>
                </t>
            </t>
        </div>
    </div>

    <!-- ═══════════════ VIEW DOCUMENT VIEWER ═══════════════ -->
    <t t-if="state.docViewer">
        <div class="sf-imgv-overlay" t-on-click="onCloseDocViewer">
            <div class="sf-imgv-box" t-on-click.stop="() => {}">
                <span class="sf-imgv-close" t-on-click="onCloseDocViewer">&#10005;</span>
                <t t-if="state.docViewer.loading">
                    <div class="sf-ur-doc-loading">Loading&#8230;</div>
                </t>
                <t t-elif="state.docViewer.error">
                    <div class="sf-ur-doc-error">
                        <div class="sf-ur-doc-error-title">There was an error loading document</div>
                        <div class="sf-ur-doc-error-subtitle">Error loading file</div>
                        <button type="button" class="sf-save-btn sf-ur-doc-retry-btn" t-on-click="onRetryDocument">Retry</button>
                    </div>
                </t>
                <t t-elif="state.docViewer.isImage">
                    <div class="sf-imgv-toolbar">
                        <button class="sf-imgv-btn" title="Zoom In" t-on-click="onImageZoomIn">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>
                        </button>
                        <button class="sf-imgv-btn" title="Zoom Out" t-on-click="onImageZoomOut">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/></svg>
                        </button>
                        <button class="sf-imgv-btn" title="Reset" t-on-click="onImageReset">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
                        </button>
                        <button class="sf-imgv-btn" title="Rotate" t-on-click="onImageRotate">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
                        </button>
                        <button class="sf-imgv-btn" title="Download" t-on-click="onImageDownload">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                        </button>
                    </div>
                    <div class="sf-imgv-frame">
                        <img class="sf-imgv-img" t-att-src="state.docViewer.src" t-att-alt="state.docViewer.name"
                             t-attf-style="transform: scale({{state.docViewer.zoom}}) rotate({{state.docViewer.rotate}}deg);"/>
                    </div>
                </t>
                <t t-else="">
                    <div class="sf-ur-doc-nonimg">
                        <div class="sf-ur-doc-nonimg-name"><t t-esc="state.docViewer.name"/></div>
                        <button type="button" class="sf-save-btn" t-on-click="onImageDownload">Download</button>
                    </div>
                </t>
            </div>
        </div>
    </t>

</div>`;

    setup() {
        this.orm = useService("orm");
        useExternalListener(window, "click", (ev) => {
            this.state.kebabOpenId = false;
            if (!ev.target.closest(".sf-ur-user-dd")) {
                this.state.showUserDropdown = false;
            }
            if (!ev.target.closest(".sf-ur-sort-field-wrap")) {
                this.state.showSortMenu = false;
            }
        });

        this.state = useState({
            loading: true,
            renewals: [],
            employees: [],
            keyword: "",

            userFilterId: false,
            showUserDropdown: false,
            userSearchText: "",

            sortField: "default",
            sortDir: "asc",
            showSortMenu: false,

            kebabOpenId: false,
            kebabPos: { top: 0, left: 0 },

            docViewer: null,
        });

        onMounted(async () => { await this._load(); });
    }

    async _load() {
        this.state.loading = true;
        try {
            const [renewals, employees] = await Promise.all([
                this.orm.searchRead(
                    "simply.fleet.user.renewal", [],
                    ["id", "employee_id", "document_name_id", "due_date", "last_renewed_date", "is_overdue", "status_days"],
                    { order: "id desc", limit: 0 }
                ),
                this.orm.searchRead("hr.employee", [], ["id", "name", "work_email"], { order: "name", limit: 0 }),
            ]);
            this.state.employees = employees;

            this.state.renewals = renewals.map(r => {
                const isOverdue = r.is_overdue;
                let statusBucketClass = "ok";
                if (isOverdue) statusBucketClass = "overdue";
                else if (r.due_date && r.status_days <= 30) statusBucketClass = "due-soon";

                let progressPercent = 5;
                if (r.due_date) {
                    const windowDays = 30;
                    progressPercent = ((windowDays - r.status_days) / windowDays) * 100;
                    progressPercent = Math.min(100, Math.max(5, progressPercent));
                    if (isOverdue) progressPercent = 100;
                }

                return {
                    id: r.id,
                    employee_id_val: Array.isArray(r.employee_id) ? r.employee_id[0] : r.employee_id,
                    employee_name: Array.isArray(r.employee_id) ? r.employee_id[1] : "-",
                    document_name: Array.isArray(r.document_name_id) ? r.document_name_id[1] : "-",
                    due_date: r.due_date || "",
                    due_date_display: r.due_date ? this._formatDate(r.due_date) : "-",
                    is_overdue: isOverdue,
                    status_bucket_class: statusBucketClass,
                    progress_percent: progressPercent,
                };
            });
        } catch (e) { console.error("[SF User Renewals]", e); }
        this.state.loading = false;
    }

    _formatDate(dateStr) {
        const d = new Date(dateStr + "T00:00:00");
        return `${d.getDate()} ${MONTH_SHORT[d.getMonth()]} ${d.getFullYear()}`;
    }

    isSel(a, b) { return String(a) === String(b); }

    get selectedEmployee() {
        return this.state.employees.find(e => this.isSel(e.id, this.state.userFilterId));
    }
    get filteredEmployeesForFilter() {
        const kw = (this.state.userSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.employees;
        return this.state.employees.filter(e =>
            (e.name || "").toLowerCase().includes(kw) || (e.work_email || "").toLowerCase().includes(kw)
        );
    }
    onToggleUserDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showUserDropdown = !this.state.showUserDropdown;
        this.state.userSearchText = "";
    }
    onUserSearchInput(ev) { this.state.userSearchText = ev.target.value; }
    onClearUserSearch() { this.state.userSearchText = ""; }
    onSelectUserFilter(id) {
        this.state.userFilterId = id;
        this.state.showUserDropdown = false;
    }
    onClearUserFilter(ev) {
        if (ev) ev.stopPropagation();
        this.state.userFilterId = false;
    }
    onCloseUserDropdown() { this.state.showUserDropdown = false; }

    onToggleSortDir() { this.state.sortDir = this.state.sortDir === "asc" ? "desc" : "asc"; }
    onToggleSortMenu(ev) {
        if (ev) ev.stopPropagation();
        this.state.showSortMenu = !this.state.showSortMenu;
    }
    onSelectSortField(field) {
        this.state.sortField = field;
        this.state.sortDir = "asc";
        this.state.showSortMenu = false;
    }

    onFilter(ev) { this.state.keyword = ev.target.value; }
    onClearKeyword() { this.state.keyword = ""; }

    get filtered() {
        const kw = (this.state.keyword || "").toLowerCase().trim();
        let list = this.state.renewals;
        if (this.state.userFilterId) list = list.filter(r => this.isSel(r.employee_id_val, this.state.userFilterId));
        if (kw) list = list.filter(r => (r.document_name || "").toLowerCase().includes(kw));

        list = [...list];
        if (this.state.sortField === "due_date") {
            list.sort((a, b) => (a.due_date || "").localeCompare(b.due_date || ""));
        } else if (this.state.sortField === "name") {
            list.sort((a, b) => (a.employee_name || "").localeCompare(b.employee_name || ""));
        }
        if (this.state.sortDir === "desc") list.reverse();
        return list;
    }

    onToggleKebab(id, ev) {
        if (this.state.kebabOpenId === id) {
            this.state.kebabOpenId = false;
            return;
        }
        const rect = ev.currentTarget.getBoundingClientRect();
        const menuWidth = 170;
        this.state.kebabPos = {
            top: rect.bottom + 4,
            left: Math.max(4, rect.right - menuWidth),
        };
        this.state.kebabOpenId = id;
    }

    async onViewDocument(id) {
        this.state.kebabOpenId = false;
        this.state.docViewer = { loading: true, error: false, isImage: false, src: "", name: "", downloadUrl: "", zoom: 1, rotate: 0, recordId: id };
        await this._loadDocument(id);
    }
    async _loadDocument(id) {
        try {
            const attachments = await this.orm.searchRead(
                "ir.attachment",
                [["res_model", "=", "simply.fleet.user.renewal"], ["res_id", "=", id]],
                ["id", "name", "mimetype"],
                { order: "id desc", limit: 1 }
            );
            if (!attachments.length) {
                this.state.docViewer = { ...this.state.docViewer, loading: false, error: true };
                return;
            }
            const att = attachments[0];
            this.state.docViewer = {
                ...this.state.docViewer,
                loading: false,
                error: false,
                isImage: (att.mimetype || "").startsWith("image/"),
                src: `/web/image/${att.id}`,
                downloadUrl: `/web/content/${att.id}?download=true`,
                name: att.name,
            };
        } catch (e) {
            console.error("[SF User Renewals] view document", e);
            this.state.docViewer = { ...this.state.docViewer, loading: false, error: true };
        }
    }
    onRetryDocument() {
        const v = this.state.docViewer;
        if (v && v.recordId) {
            this.state.docViewer = { ...v, loading: true, error: false };
            this._loadDocument(v.recordId);
        }
    }
    onCloseDocViewer() { this.state.docViewer = null; }
    onImageZoomIn() {
        const v = this.state.docViewer;
        if (v) v.zoom = Math.min(v.zoom + 0.25, 3);
    }
    onImageZoomOut() {
        const v = this.state.docViewer;
        if (v) v.zoom = Math.max(v.zoom - 0.25, 0.5);
    }
    onImageReset() {
        const v = this.state.docViewer;
        if (v) { v.zoom = 1; v.rotate = 0; }
    }
    onImageRotate() {
        const v = this.state.docViewer;
        if (v) v.rotate = (v.rotate + 90) % 360;
    }
    onImageDownload() {
        const v = this.state.docViewer;
        if (v) window.open(v.downloadUrl, "_blank");
    }
}

registry.category("actions").add("sf_user_renewals_shell", SfUserRenewalsShellView);
