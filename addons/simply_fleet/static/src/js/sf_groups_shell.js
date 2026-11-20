/** @odoo-module **/

import { Component, useState, useRef, onMounted, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const MOBILE_PAGE_CHUNK = 20;

/* Setup > Groups (list). Backed by simply.fleet.vehicle.group — the same
   shared "fleet group" model already used to filter Vehicles/Equipment.
   Simple name list + per-row "..." menu (Edit/Delete). Add/Edit is an
   in-page modal (not a separate page navigation) with Group Name, a
   self-referencing Parent Group picker, and Description — matches the
   reference's popup exactly rather than a full-page form. */

class SfGroupsShellView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_groups_shell_root">

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Groups</span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-add-btn sf-desktop-only" t-on-click="onAddGroup">Add Group</button>
        </div>
    </div>

    <!-- ═══════════════ MOBILE SEARCH BAR ═══════════════ -->
    <div class="sf-mob-only sf-mvc-searchbar sf-mr-mob-searchbar">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
        <input type="text" placeholder="Filter by group name" t-att-value="state.keyword" t-on-input="onFilter"/>
        <label class="sf-mvc-search-label">Filter by group name</label>
        <t t-if="state.keyword">
            <button type="button" class="sf-mr-mob-icon-btn" t-on-click="onClearKeyword" aria-label="Clear search">&#10005;</button>
        </t>
    </div>

    <!-- ═══════════════ MOBILE GROUP CARD LIST ═══════════════ -->
    <div class="sf-mob-only sf-is-mob-list" t-ref="mobileGroupList">
        <t t-if="!state.loading and mobilePaged.length === 0">
            <div class="sf-mmc-empty">
                <div class="sf-mmc-empty-title">No Groups</div>
            </div>
        </t>
        <t t-foreach="mobilePaged" t-as="g" t-key="g.id">
            <div class="sf-is-mob-row sf-groups-mob-row" t-on-click="() => this.onEditGroup(g.id)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                <div class="sf-is-mob-main">
                    <div class="sf-is-mob-top">
                        <span class="sf-is-mob-vehicle"><t t-esc="g.name"/></span>
                    </div>
                    <t t-if="g.parent_name">
                        <div class="sf-is-mob-line">Sub-group of: <t t-esc="g.parent_name"/></div>
                    </t>
                </div>
            </div>
        </t>
    </div>

    <div class="sf-card sf-log-list-panel sf-desktop-only">
        <div class="sf-fbar">
            <input class="sf-finput" type="text"
                   placeholder="Filter by group name"
                   t-att-value="state.keyword"
                   t-on-input="onFilter"/>
        </div>

        <t t-if="state.loading">
            <div class="sf-loading">Loading&#8230;</div>
        </t>
        <t t-else="">
            <div class="sf-table-wrapper">
                <table class="sf-tbl">
                    <tbody>
                        <t t-if="filtered.length === 0">
                            <tr>
                                <td style="text-align:center;padding:48px 0;font-weight:600;color:#333;">No Groups</td>
                            </tr>
                        </t>
                        <t t-foreach="filtered" t-as="g" t-key="g.id">
                            <tr class="sf-row">
                                <td style="font-weight:500;padding:16px 20px 16px 60px;"><t t-esc="g.name"/></td>
                                <td class="sf-dd-wrap" style="width:44px;text-align:right;padding:16px 60px 16px 20px;position:relative;">
                                    <button type="button" class="sf-fbar-icon-btn" t-on-click.stop="(ev) => this.onToggleRowMenu(ev, g.id)">&#8942;</button>
                                    <t t-if="state.openRowMenuId === g.id">
                                        <div class="sf-dd-panel" t-att-style="'position:fixed;left:auto;width:120px;' + state.rowMenuStyle" t-on-click.stop="() => {}">
                                            <div class="sf-dd-list">
                                                <div class="sf-dd-item" t-on-click="() => this.onAddSubGroup(g.id)">Add Sub group</div>
                                                <div class="sf-dd-item" t-on-click="() => this.onEditGroup(g.id)">Edit</div>
                                                <div class="sf-dd-item" t-on-click="() => this.onOpenDeleteConfirm(g.id)">Delete</div>
                                            </div>
                                        </div>
                                    </t>
                                </td>
                            </tr>
                        </t>
                    </tbody>
                </table>
            </div>
        </t>
    </div>

    <!-- ═══════════════ ADD/EDIT GROUP MODAL ═══════════════ -->
    <t t-if="state.showGroupModal">
        <div class="sf-mf-overlay" t-on-click="onCloseGroupModal">
            <div class="sf-task-modal" style="width:560px;" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span><t t-esc="state.groupModalResId ? 'Edit Group' : 'Add Group'"/></span>
                    <button class="sf-mf-close" t-on-click="onCloseGroupModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-vehicle-details-row">
                        <div class="sf-form-field" style="flex:1 1 0;">
                            <label class="sf-form-label">Group Name</label>
                            <input class="sf-form-input" t-att-class="state.attemptedSaveGroup and !state.groupForm.name ? 'sf-input-invalid' : ''" type="text" placeholder="Group Name" t-att-value="state.groupForm.name" t-on-input="(ev) => this.onGroupField('name', ev.target.value)"/>
                            <t t-if="state.attemptedSaveGroup and !state.groupForm.name">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>
                        <div class="sf-form-field" style="flex:1 1 0;">
                            <label class="sf-form-label">Parent Group</label>
                            <div class="sf-dd-wrap" style="width:100%;">
                                <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-on-click="onToggleParentDd">
                                    <span><t t-esc="selectedParentLabel"/></span>
                                </button>
                                <t t-if="state.showParentDd">
                                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                        <div class="sf-dd-list">
                                            <div class="sf-dd-item" t-att-class="!state.groupForm.parent_id ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectParent('')">Parent Group</div>
                                            <t t-foreach="parentOptions" t-as="p" t-key="p.id">
                                                <div class="sf-dd-item" t-att-class="this.isSel(p.id, state.groupForm.parent_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectParent(p.id)"><t t-esc="p.name"/></div>
                                            </t>
                                        </div>
                                    </div>
                                </t>
                            </div>
                        </div>
                    </div>
                    <div class="sf-form-field" style="margin-top:14px;">
                        <label class="sf-form-label">Description</label>
                        <input class="sf-form-input" type="text" placeholder="Description" t-att-value="state.groupForm.description" t-on-input="(ev) => this.onGroupField('description', ev.target.value)"/>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveGroup">Save</button>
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
                    Are you sure you want to delete this group? This will delete all sub groups associated with this group. Deleting a group will not automatically disassociate the users from the assets assigned to this group.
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
        this.mobileListRef = useRef("mobileGroupList");
        useExternalListener(window, "click", () => {
            this.state.openRowMenuId = null;
            this.state.showParentDd = false;
        });

        this.state = useState({
            loading: true,
            entries: [],
            keyword: "",
            mobileVisibleCount: MOBILE_PAGE_CHUNK,
            openRowMenuId: null,
            rowMenuStyle: "",
            showDeleteConfirm: false,
            deleteTargetId: null,

            showGroupModal: false,
            groupModalResId: false,
            attemptedSaveGroup: false,
            showParentDd: false,
            groupForm: { name: "", description: "", parent_id: "" },
        });

        onMounted(async () => {
            await this._load();
            const scrollEl = this.mobileListRef.el;
            if (scrollEl) scrollEl.addEventListener("scroll", () => this._onMobileListScroll(scrollEl));
        });
    }

    async _load() {
        this.state.loading = true;
        try {
            const records = await this.orm.searchRead(
                "simply.fleet.vehicle.group", [], ["id", "name", "parent_id"], { limit: 0 }
            );
            const nameById = Object.fromEntries(records.map(r => [r.id, r.name]));
            this.state.entries = records.map(r => ({
                ...r,
                parent_id_val: Array.isArray(r.parent_id) ? r.parent_id[0] : false,
                parent_name: Array.isArray(r.parent_id) ? (nameById[r.parent_id[0]] || r.parent_id[1]) : "",
            }));
        } catch (e) { console.error("[SF Groups]", e); }
        this.state.loading = false;
    }

    get filtered() {
        const kw = (this.state.keyword || "").toLowerCase().trim();
        let list = this.state.entries;
        if (kw) list = list.filter(r => (r.name || "").toLowerCase().includes(kw));
        return list.slice().sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    }

    onFilter(ev) { this.state.keyword = ev.target.value; this.state.mobileVisibleCount = MOBILE_PAGE_CHUNK; }
    onClearKeyword() { this.state.keyword = ""; this.state.mobileVisibleCount = MOBILE_PAGE_CHUNK; }

    /* ── Mobile card list — infinite-scroll chunk over the same
       filtered/sorted list the desktop table shows in full. */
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

    onToggleRowMenu(ev, id) {
        if (this.state.openRowMenuId === id) {
            this.state.openRowMenuId = null;
            return;
        }
        const rect = ev.currentTarget.getBoundingClientRect();
        const panelHeight = 116;
        const openUpward = rect.bottom + panelHeight > window.innerHeight;
        const top = openUpward ? rect.top - panelHeight : rect.bottom + 4;
        const right = window.innerWidth - rect.right;
        this.state.rowMenuStyle = `top:${top}px;right:${right}px;`;
        this.state.openRowMenuId = id;
    }

    onOpenDeleteConfirm(id) {
        this.state.openRowMenuId = null;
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
        await this.orm.unlink("simply.fleet.vehicle.group", [id]);
        const idx = this.state.entries.findIndex(r => r.id === id);
        if (idx !== -1) this.state.entries.splice(idx, 1);
        this.state.showDeleteConfirm = false;
        this.state.deleteTargetId = null;
    }

    isSel(id, formVal) { return String(id) === String(formVal); }

    /* ── Add/Edit Group modal ─────────────────────────────────── */
    get parentOptions() {
        return this.state.entries.filter(g => g.id !== this.state.groupModalResId);
    }
    get selectedParentLabel() {
        if (!this.state.groupForm.parent_id) return "Parent Group";
        const p = this.state.entries.find(g => this.isSel(g.id, this.state.groupForm.parent_id));
        return p ? p.name : "Parent Group";
    }
    onToggleParentDd(ev) {
        if (ev) ev.stopPropagation();
        this.state.showParentDd = !this.state.showParentDd;
    }
    onSelectParent(id) {
        this.state.groupForm.parent_id = id;
        this.state.showParentDd = false;
    }
    onGroupField(key, value) { this.state.groupForm[key] = value; }

    onAddGroup() {
        this.state.groupModalResId = false;
        this.state.attemptedSaveGroup = false;
        this.state.groupForm = { name: "", description: "", parent_id: "" };
        this.state.showGroupModal = true;
    }
    onAddSubGroup(parentId) {
        this.state.openRowMenuId = null;
        this.state.groupModalResId = false;
        this.state.attemptedSaveGroup = false;
        this.state.groupForm = { name: "", description: "", parent_id: parentId };
        this.state.showGroupModal = true;
    }
    async onEditGroup(id) {
        this.state.openRowMenuId = null;
        this.state.groupModalResId = id;
        this.state.attemptedSaveGroup = false;
        const [rec] = await this.orm.read("simply.fleet.vehicle.group", [id], ["name", "description", "parent_id"]);
        this.state.groupForm = {
            name: rec.name || "",
            description: rec.description || "",
            parent_id: Array.isArray(rec.parent_id) ? rec.parent_id[0] : "",
        };
        this.state.showGroupModal = true;
    }
    onCloseGroupModal() { this.state.showGroupModal = false; }

    async onSaveGroup() {
        this.state.attemptedSaveGroup = true;
        if (!this.state.groupForm.name) return;

        const vals = {
            name: this.state.groupForm.name,
            description: this.state.groupForm.description || false,
            parent_id: this.state.groupForm.parent_id ? parseInt(this.state.groupForm.parent_id) : false,
        };

        const resId = this.state.groupModalResId;
        const isNew = !resId;
        if (resId) {
            await this.orm.write("simply.fleet.vehicle.group", [resId], vals);
        } else {
            await this.orm.create("simply.fleet.vehicle.group", [vals]);
        }

        this.notification.add(
            isNew ? "Group added successfully" : "Group updated successfully",
            { type: "success", sticky: false }
        );
        this.state.showGroupModal = false;
        await this._load();
    }
}

registry.category("actions").add("sf_groups_shell", SfGroupsShellView);
