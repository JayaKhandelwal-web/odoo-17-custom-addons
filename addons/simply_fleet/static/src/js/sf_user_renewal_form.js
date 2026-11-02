/** @odoo-module **/

import { Component, useState, onWillStart, useExternalListener, xml } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";

/* Add/Edit User Renewal — rendered as a modal dialog by sf_user_renewals_shell.js
   (the reference design opens this over the list rather than navigating to a
   separate page, unlike Vehicle Renewals/Maintenance Reminders). Backed by
   simply.fleet.user.renewal: tracks a document expiry against an employee
   (hr.employee) instead of a vehicle, so there's no odometer axis anywhere —
   just date intervals. Uses the same custom calendar dropdown as Vehicle
   Renewals (native <input type="date"> had a click-to-select reliability issue). */
const SF_CAL_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function sfCalYearOptions(centerYear) {
    const years = [];
    for (let y = centerYear - 5; y <= centerYear + 10; y++) years.push(y);
    return years;
}

export class SfUserRenewalFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-user-renewal-modal" id="sf_user_renewal_form_root" t-on-click.stop="() => {}">
    <div class="sf-task-modal-hdr">
        <span><t t-esc="state.resId ? 'Edit User Renewal' : 'Add User Renewal'"/></span>
        <button class="sf-mf-close" t-on-click="onCancel">&#10005;</button>
    </div>

    <t t-if="state.loading">
        <div class="sf-user-renewal-modal-body">
            <div class="sf-loading">Loading&#8230;</div>
        </div>
    </t>
    <t t-else="">
        <div class="sf-mr-form-layout sf-user-renewal-modal-body">
        <div class="sf-mr-form-main">
            <div class="sf-form-grid">
                <div class="sf-form-col">
                    <div class="sf-form-field sf-form-field-vehicle">
                        <label class="sf-form-label">User</label>
                        <div class="sf-dd-wrap">
                            <button type="button" class="sf-form-select sf-dd-toggle" t-on-click="onToggleEmployeeDropdown">
                                <span><t t-esc="selectedEmployee ? selectedEmployee.name : 'Select User'"/></span>
                            </button>
                            <t t-if="state.showEmployeeDropdown">
                                <div class="sf-dd-panel" t-on-click.stop="() => {}">
                                    <div class="sf-dd-search">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                        <input type="text" t-att-value="state.employeeSearchText" t-on-input="onEmployeeSearchInput" placeholder="Search" autofocus="autofocus"/>
                                        <t t-if="state.employeeSearchText">
                                            <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearEmployeeSearch" aria-label="Clear search">&#10005;</button>
                                        </t>
                                    </div>
                                    <div class="sf-dd-list">
                                        <t t-foreach="filteredEmployees" t-as="e" t-key="e.id">
                                            <div class="sf-dd-item" t-att-class="isSel(e.id, state.form.employee_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectEmployee(e.id)">
                                                <span><t t-esc="e.name"/></span>
                                            </div>
                                        </t>
                                        <t t-if="filteredEmployees.length === 0">
                                            <div class="sf-dd-empty">No matches</div>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>
                </div>
                <div class="sf-form-col">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Document</label>
                        <div class="sf-tpl-select-wrap">
                            <button type="button" class="sf-form-select sf-tpl-select-btn" t-att-disabled="!state.form.employee_id" t-on-click="onToggleDocDropdown">
                                <span><t t-esc="selectedDoc ? selectedDoc.name : 'Select or Create Document'"/></span>
                            </button>
                            <t t-if="state.showDocDropdown">
                                <div class="sf-tpl-dropdown">
                                    <div class="sf-tpl-dropdown-item sf-tpl-create-item" t-on-click="onOpenCreateDoc">Create a new Document</div>
                                    <t t-if="state.docs.length === 0">
                                        <div class="sf-tpl-dropdown-empty">No options</div>
                                    </t>
                                    <t t-foreach="state.docs" t-as="d" t-key="d.id">
                                        <div class="sf-tpl-dropdown-item" t-on-click="() => this.onSelectDoc(d)">
                                            <span><t t-esc="d.name"/></span>
                                        </div>
                                    </t>
                                </div>
                            </t>
                        </div>
                    </div>
                </div>
            </div>

            <t t-if="state.attemptedSave and (!state.form.employee_id or !state.form.document_name_id)">
                <div class="sf-required-msg">User and Document are required</div>
            </t>

            <t t-if="state.form.employee_id and state.form.document_name_id">
                    <div class="sf-mr-section-title">Expiry Date</div>
                    <div class="sf-mr-interval-row">
                        <div class="sf-mr-field-col">
                            <div class="sf-mr-onetime-date-field sf-cal-wrap">
                                <button type="button" class="sf-form-input sf-cal-toggle" t-on-click="onToggleDueDateCalendar">
                                    <span t-att-class="state.form.due_date ? '' : 'sf-cal-placeholder'"><t t-esc="dueDateDisplay || 'Date'"/></span>
                                    <svg class="sf-cal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                </button>
                                <t t-if="state.showDueDateCalendar">
                                    <div class="sf-cal-panel" t-on-click.stop="() => {}">
                                        <div class="sf-cal-header">
                                            <span class="sf-cal-title"><t t-esc="dueDateCalendarLabel"/></span>
                                            <button type="button" class="sf-cal-nav" t-on-click="onDueDateCalendarNextMonth">&#8250;</button>
                                        </div>
                                        <div class="sf-cal-dropdown-row">
                                            <select class="sf-cal-select" t-on-change="onDueDateCalendarMonthSelect">
                                                <t t-foreach="dueDateCalendarMonthOptions" t-as="mo" t-key="mo.value">
                                                    <option t-att-value="mo.value" t-att-selected="mo.value === state.dueDateCalendarMonth.getMonth()"><t t-esc="mo.label"/></option>
                                                </t>
                                            </select>
                                            <select class="sf-cal-select" t-on-change="onDueDateCalendarYearSelect">
                                                <t t-foreach="dueDateCalendarYearOptions" t-as="yr" t-key="yr">
                                                    <option t-att-value="yr" t-att-selected="yr === state.dueDateCalendarMonth.getFullYear()"><t t-esc="yr"/></option>
                                                </t>
                                            </select>
                                        </div>
                                        <div class="sf-cal-weekdays">
                                            <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                                        </div>
                                        <div class="sf-cal-grid">
                                            <t t-foreach="dueDateCalendarDays" t-as="c" t-key="c_index">
                                                <button type="button"
                                                        t-att-class="'sf-cal-day' + (c.muted ? ' sf-cal-day-muted' : '') + (!c.muted and c.iso === state.form.due_date ? ' sf-cal-day-selected' : '')"
                                                        t-att-disabled="c.muted"
                                                        t-on-click="() => this.onSelectDueDate(c.iso)">
                                                    <t t-esc="c.day"/>
                                                </button>
                                            </t>
                                        </div>
                                    </div>
                                </t>
                            </div>
                            <t t-if="state.attemptedSave and !state.form.due_date">
                                <div class="sf-required-msg">This is required</div>
                            </t>
                        </div>
                    </div>

                    <div class="sf-mr-section-title sf-mr-section-title-with-badge">
                        Notification Settings
                        <span class="sf-mr-info-badge">i</span>
                    </div>
                    <div class="sf-mr-schedule-hint">Notifications will be sent on the mobile app and via email (this is a paid feature)</div>

                    <div class="sf-form-label">Notify me</div>
                    <div class="sf-mr-interval-row">
                        <div class="sf-input-suffix-wrap sf-input-suffix-wrap-select sf-mr-duration-field">
                            <input class="sf-form-input" type="number" placeholder="Duration" t-att-value="state.form.notify_before_days" t-on-input="(ev) => state.form.notify_before_days = ev.target.value"/>
                            <select class="sf-qty-unit-select sf-mr-duration-select" t-on-change="(ev) => state.form.notify_before_unit = ev.target.value">
                                <option value="days" t-att-selected="state.form.notify_before_unit === 'days'">Days</option>
                                <option value="weeks" t-att-selected="state.form.notify_before_unit === 'weeks'">Weeks</option>
                                <option value="months" t-att-selected="state.form.notify_before_unit === 'months'">Months</option>
                                <option value="years" t-att-selected="state.form.notify_before_unit === 'years'">Years</option>
                            </select>
                        </div>
                        <span class="sf-mr-interval-whichever">before expiry date</span>
                    </div>

                    <div class="sf-form-field">
                        <label class="sf-form-label">Send notification to</label>
                        <button type="button" class="sf-form-select sf-tpl-select-btn" disabled="disabled">
                            <span>Notification Recipients</span>
                        </button>
                    </div>

                    <div class="sf-form-field">
                        <label class="sf-form-label">Notification Email Preview</label>
                        <textarea class="sf-form-input sf-mr-email-preview" placeholder="Any instructions to be added in the notification email (optional)"></textarea>
                    </div>

                    <t t-if="state.resId">
                        <div class="sf-mr-section-title">Renewal Status</div>
                        <div t-att-class="'sf-renewal-status-box' + (state.markRenewedIsOverdue ? ' sf-renewal-status-overdue' : '')">
                            <span>
                                <t t-if="state.markRenewedIsOverdue">This document is overdue for renewal since <t t-esc="dueDateDisplayLong"/></t>
                                <t t-else="">This document needs to be renewed before <t t-esc="dueDateDisplayLong"/></t>
                            </span>
                            <button type="button" class="sf-renewal-status-btn" t-on-click="onClickMarkAsRenewed">Mark as Renewed</button>
                        </div>
                    </t>
            </t>
        </div>

        <t t-if="state.form.employee_id and state.form.document_name_id">
            <div class="sf-mr-schedule-preview">
                <div class="sf-mr-schedule-preview-title">Reminder Preview</div>
                <t t-if="state.form.due_date">
                    <div class="sf-mr-schedule-preview-subtitle">Document Expires On</div>
                    <div class="sf-mr-schedule-list">
                        <div class="sf-mr-schedule-item">
                            <span><t t-esc="dueDateDisplayLong"/></span>
                        </div>
                    </div>
                </t>
                <t t-if="state.documentAttachment">
                    <div class="sf-mr-schedule-preview-title sf-document-preview-title">Document Preview</div>
                    <div class="sf-document-preview-card">
                        <img t-if="state.documentAttachment.isImage" class="sf-document-preview-img" t-att-src="state.documentAttachment.url"/>
                        <div class="sf-document-preview-name"><t t-esc="documentNameLabel"/></div>
                        <div class="sf-document-preview-expiry">Expires: <t t-esc="dueDateDisplayLong"/></div>
                    </div>
                </t>
            </div>
        </t>
        </div>
    </t>
    <div class="sf-task-modal-footer">
        <button class="sf-save-btn" t-on-click="onSave">Save</button>
    </div>

    <!-- ═══════════════ CREATE DOCUMENT NAME MODAL ═══════════════ -->
    <t t-if="state.showAddDocModal">
        <div class="sf-tpl-modal-overlay" t-on-click="onCloseCreateDoc">
            <div class="sf-add-category-modal" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Add Document Name</span>
                    <button class="sf-mf-close" t-on-click="onCloseCreateDoc">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Document name</label>
                        <input t-attf-class="sf-form-input{{ state.attemptedSaveDoc and !state.newDocName ? ' sf-input-invalid' : '' }}" type="text" placeholder="Document name" t-att-value="state.newDocName" t-on-input="(ev) => state.newDocName = ev.target.value"/>
                        <t t-if="state.attemptedSaveDoc and !state.newDocName">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onSaveNewDoc">Save</button>
                </div>
            </div>
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.notification = useService("notification");
        useExternalListener(window, "click", (ev) => {
            if (!ev.target.closest(".sf-dd-wrap")) this.state.showEmployeeDropdown = false;
            if (!ev.target.closest(".sf-tpl-select-wrap")) this.state.showDocDropdown = false;
            if (!ev.target.closest(".sf-cal-wrap")) this.state.showDueDateCalendar = false;
        });

        this.state = useState({
            loading: true,
            resId: this.props.resId || false,
            employees: [],
            docs: [],
            showEmployeeDropdown: false,
            employeeSearchText: "",
            showDocDropdown: false,
            showAddDocModal: false,
            newDocName: "",
            attemptedSaveDoc: false,
            attemptedSave: false,
            showDueDateCalendar: false,
            dueDateCalendarMonth: new Date(),
            documentAttachment: null,
            markRenewedIsOverdue: false,
            form: {
                employee_id: "", document_name_id: "",
                is_recurring: true,
                due_date: "",
                notify_before_days: "", notify_before_unit: "days",
            },
        });

        onWillStart(async () => { await this._load(); });
    }

    async _load() {
        const [employees, docs] = await Promise.all([
            this.orm.searchRead("hr.employee", [], ["id", "name"], { order: "name", limit: 0 }),
            this.orm.searchRead("simply.fleet.document.name", [], ["id", "name"], { order: "name", limit: 0 }),
        ]);
        this.state.employees = employees;
        this.state.docs = docs;

        if (this.state.resId) {
            const [rec] = await this.orm.read("simply.fleet.user.renewal", [this.state.resId], [
                "employee_id", "document_name_id", "due_date", "notify_before_days",
            ]);
            this.state.form = {
                employee_id: Array.isArray(rec.employee_id) ? rec.employee_id[0] : "",
                document_name_id: Array.isArray(rec.document_name_id) ? rec.document_name_id[0] : "",
                is_recurring: true,
                due_date: rec.due_date || "",
                notify_before_days: rec.notify_before_days || "",
                notify_before_unit: "days",
            };
            this.state.markRenewedIsOverdue = !!(rec.due_date && rec.due_date < this._todayIso());

            const attachments = await this.orm.searchRead(
                "ir.attachment",
                [["res_model", "=", "simply.fleet.user.renewal"], ["res_id", "=", this.state.resId]],
                ["id", "name", "mimetype"],
                { order: "id desc", limit: 1 }
            );
            this.state.documentAttachment = attachments.length ? {
                id: attachments[0].id,
                name: attachments[0].name,
                isImage: (attachments[0].mimetype || "").startsWith("image/"),
                url: `/web/image/${attachments[0].id}`,
            } : null;
        }
        this.state.loading = false;
    }

    _todayIso() {
        const t = new Date();
        return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
    }

    isSel(a, b) { return String(a) === String(b); }

    get documentNameLabel() {
        const doc = this.state.docs.find(d => this.isSel(d.id, this.state.form.document_name_id));
        return doc ? doc.name : "";
    }
    onClickMarkAsRenewed() {
        if (this.props.onMarkRenewed) this.props.onMarkRenewed(this.state.resId);
    }
    get selectedEmployee() {
        return this.state.employees.find(e => this.isSel(e.id, this.state.form.employee_id));
    }
    get filteredEmployees() {
        const kw = (this.state.employeeSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.employees;
        return this.state.employees.filter(e => (e.name || "").toLowerCase().includes(kw));
    }
    onToggleEmployeeDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showDocDropdown = false;
        this.state.showEmployeeDropdown = !this.state.showEmployeeDropdown;
        this.state.employeeSearchText = "";
    }
    onEmployeeSearchInput(ev) { this.state.employeeSearchText = ev.target.value; }
    onClearEmployeeSearch() { this.state.employeeSearchText = ""; }
    onSelectEmployee(id) {
        this.state.form.employee_id = id;
        this.state.showEmployeeDropdown = false;
    }

    get selectedDoc() {
        return this.state.docs.find(d => this.isSel(d.id, this.state.form.document_name_id));
    }
    onToggleDocDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showEmployeeDropdown = false;
        this.state.showDocDropdown = !this.state.showDocDropdown;
    }
    onSelectDoc(d) {
        this.state.form.document_name_id = d.id;
        this.state.showDocDropdown = false;
    }
    onOpenCreateDoc() {
        this.state.showDocDropdown = false;
        this.state.newDocName = "";
        this.state.attemptedSaveDoc = false;
        this.state.showAddDocModal = true;
    }
    onCloseCreateDoc() { this.state.showAddDocModal = false; }
    async onSaveNewDoc() {
        if (!this.state.newDocName) {
            this.state.attemptedSaveDoc = true;
            return;
        }
        const created = await this.orm.create("simply.fleet.document.name", [{ name: this.state.newDocName }]);
        this.state.docs = await this.orm.searchRead("simply.fleet.document.name", [], ["id", "name"], { order: "name", limit: 0 });
        const d = this.state.docs.find(x => x.id === created[0]);
        if (d) this.onSelectDoc(d);
        this.state.showAddDocModal = false;
    }

    _toDays(value, unit) {
        const n = parseInt(value) || 0;
        const multiplier = { days: 1, weeks: 7, months: 30, years: 365 }[unit] || 1;
        return n * multiplier;
    }

    /* Custom calendar dropdown for Expiry Date (native <input type="date">
       had a click-to-select reliability issue — see Vehicle Renewals). */
    get dueDateDisplay() {
        if (!this.state.form.due_date) return "";
        const d = new Date(this.state.form.due_date + "T00:00:00");
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        return `${dd}-${mm}-${d.getFullYear()}`;
    }
    get dueDateDisplayLong() {
        if (!this.state.form.due_date) return "";
        const d = new Date(this.state.form.due_date + "T00:00:00");
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }
    get dueDateCalendarLabel() {
        return this.state.dueDateCalendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    get dueDateCalendarMonthOptions() {
        return SF_CAL_MONTH_NAMES.map((name, i) => ({ value: i, label: name }));
    }
    get dueDateCalendarYearOptions() {
        return sfCalYearOptions(this.state.dueDateCalendarMonth.getFullYear());
    }
    onDueDateCalendarMonthSelect(ev) {
        const m = this.state.dueDateCalendarMonth;
        this.state.dueDateCalendarMonth = new Date(m.getFullYear(), parseInt(ev.target.value), 1);
    }
    onDueDateCalendarYearSelect(ev) {
        const m = this.state.dueDateCalendarMonth;
        this.state.dueDateCalendarMonth = new Date(parseInt(ev.target.value), m.getMonth(), 1);
    }
    get dueDateCalendarDays() {
        const view = this.state.dueDateCalendarMonth;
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
    onToggleDueDateCalendar(ev) {
        if (ev) ev.stopPropagation();
        if (!this.state.showDueDateCalendar) {
            const base = this.state.form.due_date ? new Date(this.state.form.due_date + "T00:00:00") : new Date();
            this.state.dueDateCalendarMonth = new Date(base.getFullYear(), base.getMonth(), 1);
        }
        this.state.showDueDateCalendar = !this.state.showDueDateCalendar;
    }
    onDueDateCalendarPrevMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.dueDateCalendarMonth;
        this.state.dueDateCalendarMonth = new Date(m.getFullYear(), m.getMonth() - 1, 1);
    }
    onDueDateCalendarNextMonth(ev) {
        if (ev) ev.stopPropagation();
        const m = this.state.dueDateCalendarMonth;
        this.state.dueDateCalendarMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    onSelectDueDate(iso) {
        if (!iso) return;
        this.state.form.due_date = iso;
        this.state.showDueDateCalendar = false;
    }

    async onSave() {
        this.state.attemptedSave = true;
        if (!this.state.form.employee_id || !this.state.form.document_name_id) return;
        if (!this.state.form.due_date) return;

        const f = this.state.form;
        const notifyDays = this._toDays(f.notify_before_days, f.notify_before_unit);

        const vals = {
            employee_id: parseInt(f.employee_id),
            document_name_id: parseInt(f.document_name_id),
            is_recurring: true,
            due_date: f.due_date,
            notify_before_days: notifyDays,
        };
        const isNew = !this.state.resId;
        if (this.state.resId) {
            await this.orm.write("simply.fleet.user.renewal", [this.state.resId], vals);
        } else {
            const today = new Date();
            vals.last_renewed_date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
            await this.orm.create("simply.fleet.user.renewal", [vals]);
        }
        const closeNotif = this.notification.add(
            isNew ? "User Renewal added successfully" : "User Renewal updated successfully",
            { type: "success" }
        );
        setTimeout(closeNotif, 3000);
        this.props.onClose(true);
    }

    onCancel() {
        this.props.onClose(false);
    }
}
