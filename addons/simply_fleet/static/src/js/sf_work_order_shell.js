/** @odoo-module **/

import { Component, useState, useRef, onMounted, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Content-only page for Work Orders (list). Mirrors sf_issue_shell.js's
   structure/conventions. The persistent sidebar + top bar are injected
   globally by inspection_ui.js — this component only renders the box
   below the Odoo navbar. */

const STATE_META = {
    draft:       { label: "Open", cls: "sf-badge-info" },
    confirmed:   { label: "Open", cls: "sf-badge-info" },
    in_progress: { label: "In Progress", cls: "sf-badge-warning" },
    paused:      { label: "Paused", cls: "sf-badge-warning" },
    done:        { label: "Closed", cls: "sf-badge-success" },
    cancelled:   { label: "Cancelled", cls: "sf-dd-status-maintenance" },
};
const STATE_BUCKET = {
    draft: "open", confirmed: "open", in_progress: "in_progress", paused: "paused", done: "closed", cancelled: "closed",
};
const STATUS_FILTER_OPTIONS = [
    { value: "open", label: "Open" },
    { value: "in_progress", label: "In Progress" },
    { value: "paused", label: "Paused" },
    { value: "closed", label: "Closed" },
];
/* First-visit onboarding carousel — exact slide copy captured live from
   the reference Android app (Simply Fleet, 2026-11-14). Shown once per
   browser via localStorage, matching the app's one-time walkthrough. */
const WO_ONBOARDING_SEEN_KEY = "sf_wo_onboarding_seen";
const WO_ONBOARDING_SLIDES = [
    { title: "Create Work Orders\nfor open Issues", icon: "issue" },
    { title: "Assign Technicians\nand set Due Dates\nfor the Work Order", icon: "technician" },
    { title: "Technician accepts\nthe Work Order to\nstart working on it", icon: "accept" },
    { title: "Technician adds the\nservices performed\nin the Work Order", icon: "tasks" },
    { title: "Closing a Work\nOrder automatically\ncreates a Service record", icon: "close" },
];
const PRIORITY_LABELS = { not_set: "Not Set", low: "Low", medium: "Medium", high: "High" };
const REPAIR_CLASS_LABELS = { non_scheduled: "Non-Scheduled", scheduled: "Scheduled", emergency: "Emergency" };
const PRIORITY_FILTER_OPTIONS = [
    { value: "not_set", label: "Not Set" },
    { value: "low", label: "Low" },
    { value: "medium", label: "Medium" },
    { value: "high", label: "High" },
];
const VEHICLE_STATUS_META = {
    active: { label: "Active", cls: "sf-dd-status-active" },
    maintenance: { label: "Out of Service", cls: "sf-dd-status-maintenance" },
    inactive: { label: "Inactive", cls: "sf-dd-status-inactive" },
};
const MORE_FILTER_CATEGORIES = [
    "Type", "Created Date", "Assigned To", "WO Number", "Due On", "PO Number", "Invoice No", "Comments", "Assistant Technicians",
];
const DATE_PRESETS = [
    "All Time", "This Month", "Last Week", "Last Month",
    "Last 30 Days", "Last 90 Days", "This Year", "Custom",
];
const TEXT_OPS = [
    { value: "is", label: "Is" },
    { value: "isnot", label: "Is Not" },
    { value: "contains", label: "Contains" },
];
const COLUMN_DEFS = [
    { key: "type", label: "Type" },
    { key: "issue", label: "Issue/Reminder" },
    { key: "date", label: "Created Date", locked: true },
    { key: "assigned_to", label: "Assigned To" },
    { key: "status", label: "Status" },
    { key: "duration", label: "Duration" },
    { key: "odometer", label: "Odometer" },
    { key: "wo_number", label: "WO Number" },
    { key: "priority", label: "Work Order Priority" },
    { key: "created_by", label: "Created By" },
    { key: "due_on", label: "Due On" },
    { key: "po_number", label: "PO Number" },
    { key: "invoice_no", label: "Invoice No" },
    { key: "total_cost", label: "Total Cost" },
    { key: "comments", label: "Comments" },
    { key: "assistant_technicians", label: "Assistant Technicians" },
];
const MOBILE_PAGE_CHUNK = 20;

class SfWorkOrderShellView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_work_order_shell_root">

    <t t-if="state.showOnboarding">
        <div class="sf-wo-onboarding-overlay">
            <div class="sf-wo-onboarding-title"><t t-esc="currentOnboardingSlide.title"/></div>
            <div class="sf-wo-onboarding-art">
                <t t-if="currentOnboardingSlide.icon === 'issue'">
                    <svg width="90" height="90" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                </t>
                <t t-if="currentOnboardingSlide.icon === 'technician'">
                    <svg width="90" height="90" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                </t>
                <t t-if="currentOnboardingSlide.icon === 'accept'">
                    <svg width="90" height="90" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                </t>
                <t t-if="currentOnboardingSlide.icon === 'tasks'">
                    <svg width="90" height="90" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
                </t>
                <t t-if="currentOnboardingSlide.icon === 'close'">
                    <svg width="90" height="90" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="9" y1="15" x2="15" y2="15"/></svg>
                </t>
            </div>
            <div class="sf-wo-onboarding-footer">
                <div class="sf-wo-onboarding-dots">
                    <t t-foreach="onboardingSlides" t-as="s" t-key="s_index">
                        <span t-attf-class="sf-wo-onboarding-dot {{s_index === state.onboardingSlide ? 'sf-wo-onboarding-dot-active' : ''}}"></span>
                    </t>
                </div>
                <span class="sf-wo-onboarding-skip" t-on-click="onOnboardingDismiss">SKIP</span>
                <button type="button" class="sf-wo-onboarding-next" t-on-click="onOnboardingNext">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                </button>
            </div>
        </div>
    </t>

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Work Orders</span>
            <a class="sf-explore-link">Explore</a>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-add-btn sf-desktop-only" t-on-click="onAddWorkOrder">Add Work Order</button>
        </div>
    </div>

    <!-- ═══════════════ MOBILE FILTER BAR (All assets / All groups) ═══════════════ -->
    <div class="sf-mob-only sf-mr-mob-filterbar">
        <div class="sf-mr-mob-filterbar-icon">
            <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:20px;height:20px;"/>
        </div>
        <div class="sf-dd-wrap sf-mr-mob-filter-seg" t-on-click="onToggleVehicleDropdown">
            <span><t t-esc="selectedVehicleLabelMobile"/></span>
            <t t-if="state.filterVehicle">
                <button type="button" class="sf-mr-mob-filter-clear" t-on-click.stop="() => this.onSelectVehicle('')" aria-label="Clear asset filter">&#10005;</button>
            </t>
            <t t-else="">
                <svg t-att-class="state.showVehicleDropdown ? 'sf-mr-chevron-open' : ''" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            </t>
            <t t-if="state.showVehicleDropdown">
                <div class="sf-dd-panel" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                    <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                    <div class="sf-dd-title">All assets</div>
                    <div class="sf-dd-list">
                        <div class="sf-dd-item" t-att-class="!state.filterVehicle ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicle('')">All Assets</div>
                        <t t-foreach="state.vehicles" t-as="v" t-key="v.id">
                            <div class="sf-dd-item sf-dd-veh-item" t-att-class="this.isVehicleSelected(v.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicle(v.id)">
                                <span class="sf-dd-veh-icon"><img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:20px;height:20px;"/></span>
                                <div class="sf-dd-veh-info">
                                    <div class="sf-dd-veh-name"><t t-esc="v.name"/></div>
                                    <div class="sf-dd-veh-type"><t t-esc="v.type_name"/></div>
                                </div>
                            </div>
                        </t>
                    </div>
                </div>
            </t>
        </div>
        <div class="sf-mr-mob-filterbar-divider"></div>
        <div class="sf-dd-wrap sf-mr-mob-filter-seg" t-on-click="onToggleGroupDropdown">
            <span><t t-esc="selectedGroupLabel"/></span>
            <t t-if="state.filterGroup">
                <button type="button" class="sf-mr-mob-filter-clear" t-on-click.stop="() => this.onSelectGroup('')" aria-label="Clear group filter">&#10005;</button>
            </t>
            <t t-else="">
                <svg t-att-class="state.showGroupDropdown ? 'sf-mr-chevron-open' : ''" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            </t>
            <t t-if="state.showGroupDropdown">
                <div class="sf-dd-panel" t-att-class="state.dropdownExpanded ? 'sf-dd-expanded' : ''" t-on-click.stop="() => {}">
                    <div class="sf-dd-handle-wrap" t-on-pointerdown="onDdHandlePointerDown"><div class="sf-dd-handle"/></div>
                    <div class="sf-dd-title">All groups</div>
                    <div class="sf-dd-search">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                        <input type="text" t-att-value="state.groupSearchText" t-on-input="onGroupSearchInput" placeholder="Search group" autofocus="autofocus"/>
                        <label class="sf-dd-search-label">Search group</label>
                        <t t-if="state.groupSearchText">
                            <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearGroupSearch" aria-label="Clear search">&#10005;</button>
                        </t>
                    </div>
                    <div class="sf-dd-list">
                        <div class="sf-dd-item" t-att-class="!state.filterGroup ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectGroup('')">All Groups</div>
                        <t t-foreach="filteredGroupOptions" t-as="g" t-key="g.id">
                            <div class="sf-dd-item" t-att-class="this.isGroupSelected(g.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectGroup(g.id)"><t t-esc="g.name"/></div>
                        </t>
                    </div>
                </div>
            </t>
        </div>
    </div>
    <t t-if="state.showVehicleDropdown or state.showGroupDropdown">
        <div class="sf-dd-backdrop sf-mob-only" t-on-click="onCloseAllMobileDropdowns"/>
    </t>

    <!-- ═══════════════ MOBILE SEARCH BAR ═══════════════ -->
    <div class="sf-mob-only sf-mvc-searchbar sf-mr-mob-searchbar">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
        <input type="text" placeholder="Search work orders" t-att-value="state.keyword" t-on-input="onFilter"/>
        <label class="sf-mvc-search-label">Search work orders</label>
        <t t-if="state.keyword">
            <button type="button" class="sf-mr-mob-icon-btn" t-on-click="onClearKeyword" aria-label="Clear search">&#10005;</button>
        </t>
    </div>

    <!-- ═══════════════ MOBILE STATUS CHIP ROW ═══════════════ -->
    <div class="sf-mob-only sf-trip-chip-row">
        <t t-foreach="statusFilterOptions" t-as="s" t-key="s.value">
            <button type="button" t-attf-class="sf-mvc-chip {{state.mobileStatusFilters.includes(s.value) ? 'sf-mvc-chip-active' : ''}}" t-on-click="() => this.onToggleMobileStatusFilter(s.value)">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                <t t-esc="s.label"/>
            </button>
        </t>
    </div>

    <!-- ═══════════════ MOBILE WORK ORDER CARD LIST ═══════════════ -->
    <div class="sf-mob-only sf-is-mob-list" t-ref="mobileWorkOrderList">
        <t t-if="!state.loading and mobilePaged.length === 0">
            <div class="sf-mmc-empty">
                <div class="sf-mmc-empty-title">No Work Orders</div>
            </div>
        </t>
        <t t-foreach="mobilePaged" t-as="r" t-key="r.id">
            <div class="sf-is-mob-row" t-on-click="() => this.onEditWorkOrder(r.id)">
                <span class="sf-is-mob-avatar">
                    <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" style="width:26px;height:26px;"/>
                </span>
                <div class="sf-is-mob-main">
                    <div class="sf-is-mob-top">
                        <span class="sf-is-mob-vehicle"><t t-esc="r.name || '-'"/></span>
                        <span t-attf-class="sf-badge {{statusMeta(r.state).cls}}"><t t-esc="statusMeta(r.state).label"/></span>
                    </div>
                    <div class="sf-is-mob-title"><t t-esc="r.vehicle_name"/></div>
                    <div class="sf-is-mob-line">Assigned To: <t t-esc="r.technician_name || '-'"/></div>
                    <t t-if="(r.state === 'in_progress' or r.state === 'paused') and r.time_since_acceptance">
                        <div class="sf-is-mob-line">Time Since Acceptance: <t t-esc="r.time_since_acceptance"/></div>
                    </t>
                    <t t-else="">
                        <div class="sf-is-mob-line">Created On: <t t-esc="r.date_display"/></div>
                    </t>
                    <div class="sf-wo-chip-row">
                        <t t-foreach="r.issue_chips" t-as="chip" t-key="chip">
                            <span class="sf-note-issue-chip sf-note-issue-chip-static"><t t-esc="chip"/></span>
                        </t>
                        <t t-if="r.issue_overflow">
                            <span class="sf-note-issue-chip sf-note-issue-chip-static">+<t t-esc="r.issue_overflow"/></span>
                        </t>
                        <t t-if="!r.issue_chips.length and !r.issue_overflow">No issues attached</t>
                    </div>
                </div>
            </div>
        </t>
    </div>

    <button type="button" class="sf-mobile-fab sf-mob-only" t-on-click="onAddWorkOrder" aria-label="Add Work Order">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        Add
    </button>

    <div class="sf-card sf-log-list-panel sf-desktop-only">
        <div class="sf-fbar">
            <t t-if="state.selectedIds.length">
                <button class="sf-morefilter-btn" t-on-click="onOpenDeleteSelectedConfirm">Delete Selected</button>
            </t>
            <t t-else="">
            <input class="sf-finput" type="text"
                   placeholder="Filter By Keyword"
                   t-att-value="state.keyword"
                   t-on-input="onFilter"/>
            <div class="sf-dd-wrap">
                <button type="button" class="sf-fselect sf-dd-toggle" t-att-class="state.filterGroup ? 'sf-dd-toggle-filled' : ''" t-on-click="onToggleGroupDropdown">
                    <span><t t-esc="selectedGroupLabel"/></span>
                </button>
                <t t-if="state.filterGroup">
                    <button type="button" class="sf-dd-toggle-clear" t-on-click.stop="() => this.onSelectGroup('')" aria-label="Clear group filter">&#10005;</button>
                </t>
                <t t-if="state.showGroupDropdown">
                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                        <div class="sf-dd-search">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                            <input type="text" t-att-value="state.groupSearchText" t-on-input="onGroupSearchInput" placeholder="Search" autofocus="autofocus"/>
                            <t t-if="state.groupSearchText">
                                <button type="button" class="sf-dd-search-clear" t-on-click.stop="onClearGroupSearch" aria-label="Clear search">&#10005;</button>
                            </t>
                        </div>
                        <div class="sf-dd-list">
                            <div class="sf-dd-item" t-att-class="!state.filterGroup ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectGroup('')">All Groups</div>
                            <t t-foreach="filteredGroupOptions" t-as="g" t-key="g.id">
                                <div class="sf-dd-item" t-att-class="this.isGroupSelected(g.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectGroup(g.id)"><t t-esc="g.name"/></div>
                            </t>
                            <t t-if="filteredGroupOptions.length === 0">
                                <div class="sf-dd-empty">No matches</div>
                            </t>
                        </div>
                    </div>
                </t>
            </div>
            <div class="sf-dd-wrap">
                <button type="button" class="sf-fselect sf-dd-toggle" t-att-class="state.filterVehicle ? 'sf-dd-toggle-filled' : ''" t-on-click="onToggleVehicleDropdown">
                    <span><t t-esc="selectedVehicleLabel"/></span>
                </button>
                <t t-if="state.filterVehicle">
                    <button type="button" class="sf-dd-toggle-clear" t-on-click.stop="() => this.onSelectVehicle('')" aria-label="Clear vehicle filter">&#10005;</button>
                </t>
                <t t-if="state.showVehicleDropdown">
                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                        <div class="sf-dd-list">
                            <div class="sf-dd-item" t-att-class="!state.filterVehicle ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicle('')">Search vehicles</div>
                            <t t-foreach="state.vehicles" t-as="v" t-key="v.id">
                                <div class="sf-dd-item sf-dd-veh-item" t-att-class="this.isVehicleSelected(v.id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectVehicle(v.id)">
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
            <div class="sf-dd-wrap">
                <button type="button" class="sf-fselect sf-dd-toggle" t-on-click="onToggleStatusDropdown">
                    <span><t t-esc="selectedStatusLabel"/></span>
                </button>
                <t t-if="state.showStatusDropdown">
                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                        <div class="sf-mf-checkbox-group" style="padding:6px 4px;">
                            <t t-foreach="statusFilterOptions" t-as="s" t-key="s.value">
                                <label class="sf-mf-checkbox-row2">
                                    <input type="checkbox" t-att-checked="state.filterStatuses.includes(s.value)" t-on-change="() => this.onToggleStatusFilter(s.value)"/>
                                    <t t-esc="s.label"/>
                                </label>
                            </t>
                        </div>
                    </div>
                </t>
            </div>
            <div class="sf-dd-wrap">
                <button type="button" class="sf-fselect sf-dd-toggle" t-on-click="onTogglePriorityDropdown">
                    <span><t t-esc="selectedPriorityLabel"/></span>
                </button>
                <t t-if="state.showPriorityDropdown">
                    <div class="sf-dd-panel" t-on-click.stop="() => {}">
                        <div class="sf-mf-checkbox-group" style="padding:6px 4px;">
                            <t t-foreach="priorityFilterOptions" t-as="p" t-key="p.value">
                                <label class="sf-mf-checkbox-row2">
                                    <input type="checkbox" t-att-checked="state.filterPriorities.includes(p.value)" t-on-change="() => this.onTogglePriorityFilter(p.value)"/>
                                    <t t-esc="p.label"/>
                                </label>
                            </t>
                        </div>
                    </div>
                </t>
            </div>
            <button class="sf-morefilter-btn" type="button" t-on-click="onOpenMoreFilters">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line></svg>
                More Filters
            </button>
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
                                    <input type="checkbox" t-att-checked="state.draftColumns[col.key]" t-att-disabled="col.locked" t-on-change="() => this.onToggleColumn(col.key)"/>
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
            </t>
        </div>

        <t t-if="!state.loading">
            <div class="sf-mileage-stat-row" style="display:flex;gap:40px;">
                <div>
                    <div class="sf-mileage-stat-label">Open Work Orders</div>
                    <div class="sf-mileage-stat-value"><t t-esc="openCount"/></div>
                </div>
                <div>
                    <div class="sf-mileage-stat-label">In Progress Work Orders</div>
                    <div class="sf-mileage-stat-value"><t t-esc="inProgressCount"/></div>
                </div>
                <div>
                    <div class="sf-mileage-stat-label">Completed Work Orders</div>
                    <div class="sf-mileage-stat-value"><t t-esc="completedCount"/></div>
                </div>
            </div>
        </t>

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
                            <th class="sf-th-chk"><input type="checkbox" t-ref="selectAllChk" t-att-checked="isAllPagedSelected" t-on-change="onToggleSelectAll"/></th>
                            <th class="sf-th-veh">Vehicle</th>
                            <t t-foreach="visibleOrderedColumns" t-as="col" t-key="col.key">
                                <th t-att-class="col.key === 'date' ? 'sf-th-date' : ''"
                                    t-att-style="col.key === 'date' ? 'cursor:pointer;' : ''"
                                    t-on-click="() => this.onHeaderClick(col.key)">
                                    <t t-esc="col.label"/>
                                    <t t-if="col.key === 'date' and state.sortAsc"> &#8743;</t>
                                    <t t-if="col.key === 'date' and !state.sortAsc"> &#8744;</t>
                                </th>
                            </t>
                        </tr>
                    </thead>
                    <tbody>
                        <t t-if="paged.length === 0">
                            <tr>
                                <td t-att-colspan="visibleColumnCount">
                                    <div style="text-align:center;padding:48px 0;font-weight:600;color:#333;">No Work Orders</div>
                                </td>
                            </tr>
                        </t>
                        <t t-foreach="paged" t-as="r" t-key="r.id">
                            <tr class="sf-row" t-att-class="r.id === state.detailSelectedId ? 'sf-row-selected' : ''" t-on-click="() => this.onSelectRow(r.id)">
                                <td class="sf-td-chk">
                                    <input type="checkbox" t-att-checked="isRowSelected(r.id)" t-on-click.stop="() => {}" t-on-change="(ev) => this.onToggleRowSelect(r.id, ev)"/>
                                </td>
                                <td class="sf-td-veh">
                                    <div class="sf-asset-cell">
                                        <span class="sf-asset-avatar">
                                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                                        </span>
                                        <t t-esc="r.vehicle_name || '-'"/>
                                    </div>
                                </td>
                                <t t-foreach="visibleOrderedColumns" t-as="col" t-key="col.key">
                                    <t t-if="col.key === 'type'">
                                        <td><t t-esc="r.type_label"/></td>
                                    </t>
                                    <t t-elif="col.key === 'issue'">
                                        <td>
                                            <div class="sf-wo-chip-row">
                                                <t t-foreach="r.issue_chips" t-as="chip" t-key="chip">
                                                    <span class="sf-note-issue-chip sf-note-issue-chip-static"><t t-esc="chip"/></span>
                                                </t>
                                                <t t-if="r.issue_overflow">
                                                    <span class="sf-note-issue-chip sf-note-issue-chip-static">+<t t-esc="r.issue_overflow"/></span>
                                                </t>
                                                <t t-if="!r.issue_chips.length and !r.issue_overflow">-</t>
                                            </div>
                                        </td>
                                    </t>
                                    <t t-elif="col.key === 'date'">
                                        <td class="sf-td-date"><t t-esc="r.date_display"/></td>
                                    </t>
                                    <t t-elif="col.key === 'status'">
                                        <td><span t-attf-class="sf-badge {{statusMeta(r.state).cls}}"><t t-esc="statusMeta(r.state).label"/></span></td>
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
                <span class="sf-log-detail-title">Work Order Details</span>
                <div class="sf-log-detail-actions">
                    <span class="sf-log-detail-icon-btn" title="Edit" t-on-click="() => this.onEditWorkOrder(state.detail.id)">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                    </span>
                    <span class="sf-log-detail-icon-btn" title="Delete" t-on-click="onOpenDetailDeleteConfirm">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                    </span>
                    <span class="sf-log-detail-icon-btn" title="Close" t-on-click="onCloseDetail">&#10005;</span>
                </div>
            </div>
            <div class="sf-log-detail-veh">
                <span class="sf-asset-avatar sf-log-detail-avatar">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                </span>
                <div style="flex:1 1 auto;display:flex;align-items:center;justify-content:space-between;">
                    <div>
                        <a class="sf-log-detail-veh-link" t-on-click="() => this.onEditWorkOrder(state.detail.id)"><t t-esc="state.detail.vehicle_name"/></a>
                        <t t-if="state.detail.out_of_service">
                            <div class="sf-log-detail-oos">Out of Service</div>
                        </t>
                    </div>
                    <span t-attf-class="sf-badge {{statusMeta(state.detail.status).cls}}"><t t-esc="statusMeta(state.detail.status).label"/></span>
                </div>
            </div>
            <div class="sf-log-detail-body">
                <div class="sf-log-detail-field">
                    <div class="sf-log-detail-label">Work Order</div>
                    <div class="sf-log-detail-value"><t t-esc="state.detail.wo_number"/></div>
                </div>
                <div class="sf-log-detail-field">
                    <div class="sf-log-detail-label">Work Order Priority</div>
                    <div class="sf-log-detail-value"><t t-esc="priorityLabel(state.detail.priority)"/></div>
                </div>
                <t t-if="state.detail.issue_names.length">
                    <div class="sf-log-detail-field">
                        <div class="sf-log-detail-label">Associated Issue</div>
                        <div class="sf-wo-chip-row">
                            <t t-foreach="state.detail.issue_names" t-as="iname" t-key="iname">
                                <span class="sf-note-issue-chip sf-note-issue-chip-static"><t t-esc="iname"/></span>
                            </t>
                        </div>
                    </div>
                </t>
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Created On</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.created_on_display"/></div>
                    </div>
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Created By</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.created_by_name"/></div>
                    </div>
                </div>
                <a class="sf-explore-link" t-on-click="onOpenNotesModal">Notes / Progress Updates (<t t-esc="state.detail.note_count"/>)</a>
                <div class="sf-log-detail-section-title" style="text-transform:uppercase;font-size:11px;color:#6c757d;letter-spacing:0.5px;margin-top:6px;">Repair Details</div>
                <div class="sf-log-detail-field">
                    <div class="sf-log-detail-label">Repair Class</div>
                    <div class="sf-log-detail-value"><t t-esc="repairClassLabel(state.detail.repair_class)"/></div>
                </div>
                <div class="sf-log-detail-field">
                    <div class="sf-log-detail-label">Comments</div>
                    <div class="sf-log-detail-value"><t t-esc="state.detail.comments || '-'"/></div>
                </div>
            </div>
        </div>
        </t>
        </div>
    </div>

    <!-- ═══════════════ NOTES / PROGRESS UPDATES MODAL ═══════════════ -->
    <t t-if="state.showNotesModal">
        <div class="sf-mf-overlay" t-on-click="onCloseNotesModal">
            <div class="sf-notes-modal" t-on-click.stop="() => {}">
                <div class="sf-mf-header">
                    <span>Notes / Progress Updates</span>
                    <button class="sf-mf-close" t-on-click="onCloseNotesModal">&#10005;</button>
                </div>
                <div class="sf-notes-modal-body">
                    <t t-if="state.notesList.length === 0">
                        <div class="sf-notes-empty">No Notes</div>
                    </t>
                    <t t-else="">
                        <t t-foreach="state.notesList" t-as="n" t-key="n.id">
                            <div class="sf-note-item">
                                <div class="sf-note-item-meta"><t t-esc="this.noteDateDisplay(n.create_date)"/> - <t t-esc="n.author_name"/></div>
                                <div class="sf-note-item-text"><t t-esc="n.note"/></div>
                                <t t-if="n.issue_names.length">
                                    <div class="sf-note-item-issues">
                                        <t t-foreach="n.issue_names" t-as="iname" t-key="iname">
                                            <span class="sf-note-issue-chip sf-note-issue-chip-static"><t t-esc="iname"/></span>
                                        </t>
                                    </div>
                                </t>
                            </div>
                        </t>
                    </t>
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
                    Are you sure you want to delete the selected work orders?
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteSelectedConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDeleteSelected">Yes</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ MORE FILTERS MODAL ═══════════════ -->
    <t t-if="state.showMoreFilters">
        <div class="sf-mf-overlay" t-on-click="onCloseMoreFilters">
            <div class="sf-mf-dialog" t-on-click.stop="() => {}">
                <div class="sf-mf-header">
                    <span>More Filters</span>
                    <button class="sf-mf-close" t-on-click="onCloseMoreFilters">&#10005;</button>
                </div>
                <div class="sf-mf-body">
                    <div class="sf-mf-nav">
                        <t t-foreach="moreFilterCategories" t-as="cat" t-key="cat">
                            <div class="sf-mf-nav-item"
                                 t-att-class="cat === state.moreFilterCategory ? 'sf-mf-nav-item-active' : ''"
                                 t-on-click="() => this.onSelectMoreFilterCategory(cat)">
                                <span><t t-esc="cat"/></span>
                                <t t-if="this.isMfCategoryActive(cat)">
                                    <svg class="sf-mf-active-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon></svg>
                                </t>
                            </div>
                        </t>
                    </div>
                    <div class="sf-mf-panel">
                        <div class="sf-mf-panel-hdr">
                            <span class="sf-mf-panel-title"><t t-esc="state.moreFilterCategory"/></span>
                            <button class="sf-mf-clear-link" t-on-click="onClearMoreFilterCategory">Clear</button>
                        </div>

                        <t t-if="state.moreFilterCategory === 'Type'">
                            <div class="sf-mf-checkbox-group">
                                <label class="sf-mf-checkbox-row2">
                                    <input type="checkbox" t-att-checked="state.mf.type.includes('scheduled')" t-on-change="() => this.onToggleMfType('scheduled')"/>
                                    Scheduled
                                </label>
                                <label class="sf-mf-checkbox-row2">
                                    <input type="checkbox" t-att-checked="state.mf.type.includes('unscheduled')" t-on-change="() => this.onToggleMfType('unscheduled')"/>
                                    Unscheduled
                                </label>
                            </div>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Created Date'">
                            <select class="sf-mf-select" t-on-change="(ev) => this.onMfDatePreset('created', ev)">
                                <t t-foreach="dateBucketPresets" t-as="p" t-key="p">
                                    <option t-att-value="p" t-att-selected="p === state.mf.createdPreset"><t t-esc="p"/></option>
                                </t>
                            </select>
                            <div class="sf-mf-cal-row">
                                <input class="sf-mf-input" type="date" t-att-value="state.mf.createdFrom" t-on-change="(ev) => this.onMfDateInput('created', 'createdFrom', ev.target.value)"/>
                                <input class="sf-mf-input" type="date" t-att-value="state.mf.createdTo" t-on-change="(ev) => this.onMfDateInput('created', 'createdTo', ev.target.value)"/>
                            </div>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Assigned To'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-assigned" t-att-checked="state.mf.assignedToOp === op.value" t-on-change="() => this.onMfField('assignedToOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.assignedToOp)" t-att-value="state.mf.assignedToValue" t-on-input="(ev) => this.onMfField('assignedToValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'WO Number'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-wo" t-att-checked="state.mf.woNumberOp === op.value" t-on-change="() => this.onMfField('woNumberOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.woNumberOp)" t-att-value="state.mf.woNumberValue" t-on-input="(ev) => this.onMfField('woNumberValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Due On'">
                            <select class="sf-mf-select" t-on-change="(ev) => this.onMfDatePreset('dueOn', ev)">
                                <t t-foreach="dateBucketPresets" t-as="p" t-key="p">
                                    <option t-att-value="p" t-att-selected="p === state.mf.dueOnPreset"><t t-esc="p"/></option>
                                </t>
                            </select>
                            <div class="sf-mf-cal-row">
                                <input class="sf-mf-input" type="date" t-att-value="state.mf.dueOnFrom" t-on-change="(ev) => this.onMfDateInput('dueOn', 'dueOnFrom', ev.target.value)"/>
                                <input class="sf-mf-input" type="date" t-att-value="state.mf.dueOnTo" t-on-change="(ev) => this.onMfDateInput('dueOn', 'dueOnTo', ev.target.value)"/>
                            </div>
                        </t>

                        <t t-if="state.moreFilterCategory === 'PO Number'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-po" t-att-checked="state.mf.poNumberOp === op.value" t-on-change="() => this.onMfField('poNumberOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.poNumberOp)" t-att-value="state.mf.poNumberValue" t-on-input="(ev) => this.onMfField('poNumberValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Invoice No'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-invoice" t-att-checked="state.mf.invoiceNoOp === op.value" t-on-change="() => this.onMfField('invoiceNoOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.invoiceNoOp)" t-att-value="state.mf.invoiceNoValue" t-on-input="(ev) => this.onMfField('invoiceNoValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Comments'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-comments" t-att-checked="state.mf.commentsOp === op.value" t-on-change="() => this.onMfField('commentsOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.commentsOp)" t-att-value="state.mf.commentsValue" t-on-input="(ev) => this.onMfField('commentsValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Assistant Technicians'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-assist" t-att-checked="state.mf.assistantTechOp === op.value" t-on-change="() => this.onMfField('assistantTechOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.assistantTechOp)" t-att-value="state.mf.assistantTechValue" t-on-input="(ev) => this.onMfField('assistantTechValue', ev.target.value)"/>
                        </t>
                    </div>
                </div>
                <div class="sf-mf-footer">
                    <button class="sf-mf-apply-btn" t-on-click="onCloseMoreFilters">Apply</button>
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
        this.colMenuListRef = useRef("colMenuList");
        this.mobileListRef = useRef("mobileWorkOrderList");
        useExternalListener(window, "click", (ev) => this.onGlobalDropdownClick(ev));

        /* Mobile bottom-sheet drag (asset/group picker) — imperative,
           not state-driven, so dragging stays smooth (no re-render per
           pointermove). Bound once here so add/removeEventListener see
           the same function reference. */
        this._ddDragMove = (ev) => {
            if (!this._ddDragPanel) return;
            const dy = ev.clientY - this._ddDragStartY;
            const vh = window.innerHeight;
            const newHeight = Math.max(vh * 0.3, Math.min(vh * 0.94, this._ddDragStartHeight - dy));
            this._ddDragPanel.style.height = newHeight + "px";
        };
        this._ddDragUp = () => {
            window.removeEventListener("pointermove", this._ddDragMove);
            window.removeEventListener("pointerup", this._ddDragUp);
            const panel = this._ddDragPanel;
            this._ddDragPanel = null;
            if (!panel) return;
            panel.classList.remove("sf-dd-dragging");
            const vh = window.innerHeight;
            const h = panel.getBoundingClientRect().height;
            panel.style.height = "";
            if (h < vh * 0.32) {
                this.state.showGroupDropdown = false;
                this.state.showVehicleDropdown = false;
                this.state.dropdownExpanded = false;
            } else {
                this.state.dropdownExpanded = h > vh * 0.72;
            }
        };

        this.state = useState({
            loading: true,
            entries: [],
            groups: [],
            vehicles: [],
            keyword: "",
            filterGroup: "",
            filterVehicle: "",
            filterStatuses: [],
            filterPriorities: [],
            page: 1,
            pageSize: 10,
            sortAsc: false,
            selectedIds: [],
            showDeleteSelectedConfirm: false,
            detail: null,
            detailSelectedId: false,
            showNotesModal: false,
            notesList: [],

            dropdownExpanded: false,
            mobileStatusFilters: ["open", "in_progress", "paused", "closed"],
            mobileVisibleCount: MOBILE_PAGE_CHUNK,

            showGroupDropdown: false,
            showVehicleDropdown: false,
            showStatusDropdown: false,
            showPriorityDropdown: false,
            groupSearchText: "",

            showColumnsMenu: false,
            columns: Object.fromEntries(COLUMN_DEFS.map(c => [c.key, ["type", "issue", "date", "assigned_to", "status", "duration"].includes(c.key)])),
            draftColumns: Object.fromEntries(COLUMN_DEFS.map(c => [c.key, ["type", "issue", "date", "assigned_to", "status", "duration"].includes(c.key)])),
            columnOrder: COLUMN_DEFS.map(c => c.key),
            draftColumnOrder: COLUMN_DEFS.map(c => c.key),
            dragOverKey: null,
            draggingKey: null,

            showMoreFilters: false,
            moreFilterCategory: "Type",
            mf: {
                type: [],
                createdPreset: "All Time", createdFrom: "", createdTo: "",
                assignedToOp: "is", assignedToValue: "",
                woNumberOp: "is", woNumberValue: "",
                dueOnPreset: "All Time", dueOnFrom: "", dueOnTo: "",
                poNumberOp: "is", poNumberValue: "",
                invoiceNoOp: "is", invoiceNoValue: "",
                commentsOp: "is", commentsValue: "",
                assistantTechOp: "is", assistantTechValue: "",
            },
            technicians: [],
            showOnboarding: false,
            onboardingSlide: 0,
        });

        onMounted(async () => {
            await this._load();
            const scrollEl = this.mobileListRef.el;
            if (scrollEl) scrollEl.addEventListener("scroll", () => this._onMobileListScroll(scrollEl));
            if (!window.localStorage.getItem(WO_ONBOARDING_SEEN_KEY)) {
                this.state.showOnboarding = true;
            }
        });
    }

    /* ── First-visit onboarding carousel ──────────────────────────── */
    get onboardingSlides() { return WO_ONBOARDING_SLIDES; }
    get currentOnboardingSlide() { return WO_ONBOARDING_SLIDES[this.state.onboardingSlide]; }
    onOnboardingNext() {
        if (this.state.onboardingSlide < WO_ONBOARDING_SLIDES.length - 1) {
            this.state.onboardingSlide++;
        } else {
            this.onOnboardingDismiss();
        }
    }
    onOnboardingDismiss() {
        window.localStorage.setItem(WO_ONBOARDING_SEEN_KEY, "1");
        this.state.showOnboarding = false;
    }

    /* ── Data loading ─────────────────────────────────────────── */
    async _load() {
        this.state.loading = true;
        try {
            const [records, groups, vehicles, technicians] = await Promise.all([
                this.orm.searchRead(
                    "simply.vehicle.work.order",
                    [],
                    ["id", "name", "vehicle_id", "date", "technician_id", "state", "priority", "issue_ids", "repair_reason", "repair_class", "completion_date", "purchase_order_number", "invoice_number", "notes", "due_on", "odometer", "grand_total", "create_uid", "started_on", "assistant_technician_ids"],
                    { order: "date desc, id desc", limit: 0 }
                ),
                this.orm.searchRead("simply.fleet.vehicle.group", [], ["id", "name"], { limit: 0 }),
                this.orm.searchRead(
                    "simply.fleet.vehicle",
                    [],
                    ["id", "name", "group_id", "vehicle_type_id", "state"],
                    { limit: 0, context: { active_test: false } }
                ),
                this.orm.searchRead("simply.fleet.technician", [], ["id", "name"], { limit: 0 }),
            ]);

            this.state.groups = groups;
            this.state.vehicles = vehicles.map(v => ({
                ...v,
                type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
            }));
            this.state.technicians = technicians;
            const technicianNameById = Object.fromEntries(technicians.map(t => [t.id, t.name]));

            const allIssueIds = [...new Set(records.flatMap(r => r.issue_ids))];
            const issueRecs = allIssueIds.length ? await this.orm.read("simply.fleet.issue", allIssueIds, ["id", "name"]) : [];
            const issueNameById = Object.fromEntries(issueRecs.map(i => [i.id, i.name]));

            this.state.entries = records.map(r => {
                const issueNames = r.issue_ids.map(id => issueNameById[id]).filter(Boolean);
                return {
                    ...r,
                    vehicle_id_val: Array.isArray(r.vehicle_id) ? r.vehicle_id[0] : r.vehicle_id,
                    vehicle_name: Array.isArray(r.vehicle_id) ? r.vehicle_id[1] : "-",
                    technician_id_val: Array.isArray(r.technician_id) ? r.technician_id[0] : r.technician_id,
                    technician_name: Array.isArray(r.technician_id) ? r.technician_id[1] : "-",
                    date_display: this._formatDate(r.date),
                    due_on_display: this._formatDate(r.due_on),
                    created_by_name: Array.isArray(r.create_uid) ? r.create_uid[1] : "-",
                    type_label: r.repair_class === "scheduled" ? "Scheduled" : "Unscheduled",
                    issue_chips: issueNames.slice(0, 2),
                    issue_overflow: issueNames.length > 2 ? issueNames.length - 2 : 0,
                    duration_display: (r.state === "done" && r.completion_date && r.date)
                        ? this._durationDisplay(r.date, r.completion_date)
                        : "-",
                    time_since_acceptance: r.started_on ? this._elapsedDisplay(r.started_on) : "",
                    assistant_technician_names: (r.assistant_technician_ids || []).map(id => technicianNameById[id]).filter(Boolean).join(", ") || "-",
                };
            });
        } catch (e) { console.error("[SF Work Orders]", e); }
        this.state.loading = false;
    }

    _formatDate(dateStr) {
        if (!dateStr) return "-";
        const d = new Date(dateStr + "T00:00:00");
        if (isNaN(d)) return dateStr;
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }
    _durationDisplay(fromStr, toStr) {
        const from = new Date(fromStr + "T00:00:00");
        const to = new Date(toStr + "T00:00:00");
        const days = Math.max(0, Math.round((to - from) / 86400000));
        return days + "d";
    }
    /* "Xd:Yh:Zm" (or "Yh:Zm" under a day) — matches the reference app's
       "Time Since Acceptance" card text for in-progress work orders. */
    _elapsedDisplay(fromStr) {
        if (!fromStr) return "-";
        const from = new Date(fromStr.replace(" ", "T") + "Z");
        let mins = Math.max(0, Math.round((new Date() - from) / 60000));
        const days = Math.floor(mins / 1440); mins -= days * 1440;
        const hours = Math.floor(mins / 60); mins -= hours * 60;
        return (days > 0 ? days + "d:" : "") + hours + "h:" + mins + "m";
    }

    statusMeta(state) { return STATE_META[state] || STATE_META.draft; }
    priorityLabel(priority) { return PRIORITY_LABELS[priority] || PRIORITY_LABELS["1"]; }

    get openCount()       { return this.state.entries.filter(r => STATE_BUCKET[r.state] === "open").length; }
    get inProgressCount() { return this.state.entries.filter(r => STATE_BUCKET[r.state] === "in_progress").length; }
    get completedCount()  { return this.state.entries.filter(r => STATE_BUCKET[r.state] === "closed").length; }

    /* ── Filtering ────────────────────────────────────────────── */
    get filtered() {
        const kw = (this.state.keyword || "").toLowerCase().trim();
        let list = this.state.entries;
        if (this.state.filterVehicle) {
            list = list.filter(r => String(r.vehicle_id_val) === String(this.state.filterVehicle));
        } else if (this.state.filterGroup) {
            const vehIdsInGroup = new Set(
                this.state.vehicles
                    .filter(v => Array.isArray(v.group_id) && String(v.group_id[0]) === String(this.state.filterGroup))
                    .map(v => v.id)
            );
            list = list.filter(r => vehIdsInGroup.has(r.vehicle_id_val));
        }
        if (this.state.filterStatuses.length) list = list.filter(r => this.state.filterStatuses.includes(STATE_BUCKET[r.state]));
        if (this.state.filterPriorities.length) list = list.filter(r => this.state.filterPriorities.includes(r.priority));
        if (kw) {
            list = list.filter(r =>
                (r.vehicle_name || "").toLowerCase().includes(kw) ||
                (r.technician_name || "").toLowerCase().includes(kw) ||
                r.issue_chips.some(c => c.toLowerCase().includes(kw))
            );
        }
        list = this._applyMoreFilters(list);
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

    onFilter(ev)   { this.state.keyword = ev.target.value; this.state.page = 1; this.state.mobileVisibleCount = MOBILE_PAGE_CHUNK; }
    onClearKeyword() { this.state.keyword = ""; this.state.page = 1; this.state.mobileVisibleCount = MOBILE_PAGE_CHUNK; }
    onSort()       { this.state.sortAsc = !this.state.sortAsc; }
    gotoPage(p)    { this.state.page = Math.max(1, Math.min(p, this.totalPages)); }
    onPageSize(ev) { this.state.pageSize = parseInt(ev.target.value) || 10; this.state.page = 1; }

    /* ── Mobile card list — separate status chip row (mobileStatusFilters)
       layered on top of the shared asset/group/keyword filters above, plus
       its own infinite-scroll chunk instead of the desktop's numbered pages. */
    get mobileFiltered() {
        return this.filtered.filter(r => this.state.mobileStatusFilters.includes(STATE_BUCKET[r.state]));
    }
    get mobilePaged() {
        return this.mobileFiltered.slice(0, this.state.mobileVisibleCount);
    }
    onToggleMobileStatusFilter(value) {
        const ids = this.state.mobileStatusFilters;
        const i = ids.indexOf(value);
        if (i === -1) ids.push(value); else ids.splice(i, 1);
    }
    _onMobileListScroll(el) {
        if (this.state.mobileVisibleCount >= this.mobileFiltered.length) return;
        const nearBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 150;
        if (nearBottom) {
            this.state.mobileVisibleCount = Math.min(
                this.state.mobileVisibleCount + MOBILE_PAGE_CHUNK,
                this.mobileFiltered.length
            );
        }
    }
    onCloseAllMobileDropdowns() {
        this.state.showVehicleDropdown = false;
        this.state.showGroupDropdown = false;
    }
    onDdHandlePointerDown(ev) {
        const panel = ev.currentTarget.closest(".sf-dd-panel");
        if (!panel) return;
        ev.preventDefault();
        this._ddDragPanel = panel;
        this._ddDragStartY = ev.clientY;
        this._ddDragStartHeight = panel.getBoundingClientRect().height;
        panel.classList.add("sf-dd-dragging");
        window.addEventListener("pointermove", this._ddDragMove);
        window.addEventListener("pointerup", this._ddDragUp);
    }

    /* ── Group / Vehicle / Status / Priority dropdown filters ───── */
    get selectedGroupLabel() {
        if (!this.state.filterGroup) return "All Groups";
        const g = this.state.groups.find(g => String(g.id) === String(this.state.filterGroup));
        return g ? g.name : "All Groups";
    }
    get selectedVehicleLabel() {
        if (!this.state.filterVehicle) return "Search vehicles";
        const v = this.state.vehicles.find(v => String(v.id) === String(this.state.filterVehicle));
        return v ? v.name : "Search vehicles";
    }
    get selectedVehicleLabelMobile() {
        if (!this.state.filterVehicle) return "All assets";
        const v = this.state.vehicles.find(v => String(v.id) === String(this.state.filterVehicle));
        return v ? v.name : "All assets";
    }
    get statusFilterOptions() { return STATUS_FILTER_OPTIONS; }
    get selectedStatusLabel() {
        const n = this.state.filterStatuses.length;
        if (!n) return "Status";
        if (n === 1) {
            const opt = STATUS_FILTER_OPTIONS.find(o => o.value === this.state.filterStatuses[0]);
            return opt ? opt.label : "Status";
        }
        return n + " Selected";
    }
    get priorityFilterOptions() { return PRIORITY_FILTER_OPTIONS; }
    get selectedPriorityLabel() {
        const n = this.state.filterPriorities.length;
        if (!n) return "Priority";
        if (n === 1) {
            const opt = PRIORITY_FILTER_OPTIONS.find(o => o.value === this.state.filterPriorities[0]);
            return opt ? opt.label : "Priority";
        }
        return n + " Selected";
    }
    get filteredGroupOptions() {
        const kw = (this.state.groupSearchText || "").toLowerCase().trim();
        let list = this.state.groups;
        if (kw) list = list.filter(g => (g.name || "").toLowerCase().includes(kw));
        return list;
    }
    vehicleStatusMeta(v) { return VEHICLE_STATUS_META[v.state] || VEHICLE_STATUS_META.active; }
    onToggleGroupDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showVehicleDropdown = false;
        this.state.showStatusDropdown = false;
        this.state.showPriorityDropdown = false;
        this.state.showGroupDropdown = !this.state.showGroupDropdown;
        this.state.groupSearchText = "";
    }
    onToggleVehicleDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showGroupDropdown = false;
        this.state.showStatusDropdown = false;
        this.state.showPriorityDropdown = false;
        this.state.showVehicleDropdown = !this.state.showVehicleDropdown;
    }
    onToggleStatusDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showGroupDropdown = false;
        this.state.showVehicleDropdown = false;
        this.state.showPriorityDropdown = false;
        this.state.showStatusDropdown = !this.state.showStatusDropdown;
    }
    onTogglePriorityDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showGroupDropdown = false;
        this.state.showVehicleDropdown = false;
        this.state.showStatusDropdown = false;
        this.state.showPriorityDropdown = !this.state.showPriorityDropdown;
    }
    onGroupSearchInput(ev) { this.state.groupSearchText = ev.target.value; }
    onClearGroupSearch() { this.state.groupSearchText = ""; }
    isGroupSelected(id)    { return String(this.state.filterGroup) === String(id); }
    isVehicleSelected(id)  { return String(this.state.filterVehicle) === String(id); }
    onSelectGroup(id) {
        this.state.filterGroup = id;
        this.state.filterVehicle = "";
        this.state.page = 1;
        this.state.showGroupDropdown = false;
    }
    onSelectVehicle(id) {
        this.state.filterVehicle = id;
        this.state.page = 1;
        this.state.showVehicleDropdown = false;
    }
    onToggleStatusFilter(value) {
        const ids = this.state.filterStatuses;
        const idx = ids.indexOf(value);
        if (idx === -1) ids.push(value);
        else ids.splice(idx, 1);
        this.state.page = 1;
    }
    onTogglePriorityFilter(value) {
        const ids = this.state.filterPriorities;
        const idx = ids.indexOf(value);
        if (idx === -1) ids.push(value);
        else ids.splice(idx, 1);
        this.state.page = 1;
    }
    onGlobalDropdownClick(ev) {
        if (!ev.target.closest(".sf-dd-wrap")) {
            this.state.showGroupDropdown = false;
            this.state.showVehicleDropdown = false;
            this.state.showStatusDropdown = false;
            this.state.showPriorityDropdown = false;
        }
        if (!ev.target.closest(".sf-col-menu-wrap")) {
            this.state.showColumnsMenu = false;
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
    get visibleColumnCount() { return 2 + this.visibleOrderedColumns.length; }

    rowCellValue(row, key) {
        switch (key) {
            case "assigned_to": return row.technician_name;
            case "duration": return row.duration_display;
            case "odometer": return row.odometer ? row.odometer + " Km" : "-";
            case "wo_number": return row.name || "-";
            case "priority": return this.priorityLabel(row.priority);
            case "created_by": return row.created_by_name;
            case "due_on": return row.due_on_display;
            case "po_number": return row.purchase_order_number || "-";
            case "invoice_no": return row.invoice_number || "-";
            case "total_cost": return row.grand_total ? row.grand_total.toFixed(2) : "-";
            case "comments": return row.notes || "-";
            case "assistant_technicians": return row.assistant_technician_names;
            default: return "-";
        }
    }
    onHeaderClick(key) {
        if (key === "date") this.onSort();
    }

    onToggleColumnsMenu(ev) {
        if (ev) ev.stopPropagation();
        if (!this.state.showColumnsMenu) {
            this.state.draftColumns = { ...this.state.columns };
            this.state.draftColumnOrder = this.state.columnOrder.slice();
        }
        this.state.showColumnsMenu = !this.state.showColumnsMenu;
    }
    onToggleColumn(key) {
        const col = COLUMN_DEFS.find(c => c.key === key);
        if (col && col.locked) return;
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

    get technicianOptions() { return this.state.technicians; }

    /* ── More Filters ─────────────────────────────────────────── */
    get moreFilterCategories() { return MORE_FILTER_CATEGORIES; }
    get dateBucketPresets()    { return DATE_PRESETS; }
    get textOps()              { return TEXT_OPS; }
    mfOpLabel(ops, value) {
        const found = ops.find(o => o.value === value);
        return found ? found.label : "";
    }
    onOpenMoreFilters()  { this.state.showMoreFilters = true; }
    onCloseMoreFilters() { this.state.showMoreFilters = false; }
    onSelectMoreFilterCategory(cat) { this.state.moreFilterCategory = cat; }
    onMfField(key, value) { this.state.mf[key] = value; this.state.page = 1; }
    onToggleMfType(value) {
        const ids = this.state.mf.type;
        const idx = ids.indexOf(value);
        if (idx === -1) ids.push(value);
        else ids.splice(idx, 1);
        this.state.page = 1;
    }
    /* prefix is "created" or "dueOn" — sets mf[prefix+"Preset"/"From"/"To"] */
    onMfDatePreset(prefix, ev) {
        const preset = ev.target.value;
        const mf = this.state.mf;
        mf[prefix + "Preset"] = preset;
        const today = new Date();
        const toIso = (d) => d.toISOString().slice(0, 10);
        if (preset === "All Time") {
            mf[prefix + "From"] = "";
            mf[prefix + "To"] = "";
        } else if (preset === "This Month") {
            mf[prefix + "From"] = toIso(new Date(today.getFullYear(), today.getMonth(), 1));
            mf[prefix + "To"] = toIso(today);
        } else if (preset === "Last Week") {
            const start = new Date(today); start.setDate(today.getDate() - 7);
            mf[prefix + "From"] = toIso(start);
            mf[prefix + "To"] = toIso(today);
        } else if (preset === "Last Month") {
            mf[prefix + "From"] = toIso(new Date(today.getFullYear(), today.getMonth() - 1, 1));
            mf[prefix + "To"] = toIso(new Date(today.getFullYear(), today.getMonth(), 0));
        } else if (preset === "Last 30 Days") {
            const start = new Date(today); start.setDate(today.getDate() - 30);
            mf[prefix + "From"] = toIso(start);
            mf[prefix + "To"] = toIso(today);
        } else if (preset === "Last 90 Days") {
            const start = new Date(today); start.setDate(today.getDate() - 90);
            mf[prefix + "From"] = toIso(start);
            mf[prefix + "To"] = toIso(today);
        } else if (preset === "This Year") {
            mf[prefix + "From"] = toIso(new Date(today.getFullYear(), 0, 1));
            mf[prefix + "To"] = toIso(today);
        }
        this.state.page = 1;
    }
    onMfDateInput(prefix, key, value) {
        this.state.mf[key] = value;
        this.state.mf[prefix + "Preset"] = "Custom";
        this.state.page = 1;
    }
    onClearMoreFilterCategory() {
        const mf = this.state.mf;
        const cat = this.state.moreFilterCategory;
        if (cat === "Type") mf.type = [];
        else if (cat === "Created Date") { mf.createdPreset = "All Time"; mf.createdFrom = ""; mf.createdTo = ""; }
        else if (cat === "Assigned To") { mf.assignedToOp = "is"; mf.assignedToValue = ""; }
        else if (cat === "WO Number") { mf.woNumberOp = "is"; mf.woNumberValue = ""; }
        else if (cat === "Due On") { mf.dueOnPreset = "All Time"; mf.dueOnFrom = ""; mf.dueOnTo = ""; }
        else if (cat === "PO Number") { mf.poNumberOp = "is"; mf.poNumberValue = ""; }
        else if (cat === "Invoice No") { mf.invoiceNoOp = "is"; mf.invoiceNoValue = ""; }
        else if (cat === "Comments") { mf.commentsOp = "is"; mf.commentsValue = ""; }
        else if (cat === "Assistant Technicians") { mf.assistantTechOp = "is"; mf.assistantTechValue = ""; }
        this.state.page = 1;
    }
    isMfCategoryActive(cat) {
        const mf = this.state.mf;
        if (cat === "Type") return mf.type.length > 0;
        if (cat === "Created Date") return !!(mf.createdFrom || mf.createdTo);
        if (cat === "Assigned To") return mf.assignedToValue !== "";
        if (cat === "WO Number") return mf.woNumberValue !== "";
        if (cat === "Due On") return !!(mf.dueOnFrom || mf.dueOnTo);
        if (cat === "PO Number") return mf.poNumberValue !== "";
        if (cat === "Invoice No") return mf.invoiceNoValue !== "";
        if (cat === "Comments") return mf.commentsValue !== "";
        if (cat === "Assistant Technicians") return mf.assistantTechValue !== "";
        return false;
    }
    _matchText(fieldVal, op, val) {
        if (!val) return true;
        const f = (fieldVal || "").toLowerCase();
        const v = val.toLowerCase();
        if (op === "is") return f === v;
        if (op === "isnot") return f !== v;
        if (op === "contains") return f.includes(v);
        return true;
    }
    _applyMoreFilters(list) {
        const mf = this.state.mf;
        if (mf.type.length) list = list.filter(r => mf.type.includes(r.repair_class === "scheduled" ? "scheduled" : "unscheduled"));
        list = list.filter(r => this._matchText(r.technician_name, mf.assignedToOp, mf.assignedToValue));
        list = list.filter(r => this._matchText(r.name, mf.woNumberOp, mf.woNumberValue));
        list = list.filter(r => this._matchText(r.purchase_order_number, mf.poNumberOp, mf.poNumberValue));
        list = list.filter(r => this._matchText(r.invoice_number, mf.invoiceNoOp, mf.invoiceNoValue));
        list = list.filter(r => this._matchText(r.notes, mf.commentsOp, mf.commentsValue));
        list = list.filter(r => this._matchText(r.assistant_technician_names, mf.assistantTechOp, mf.assistantTechValue));
        if (mf.createdFrom) list = list.filter(r => r.date && r.date >= mf.createdFrom);
        if (mf.createdTo) list = list.filter(r => r.date && r.date <= mf.createdTo);
        if (mf.dueOnFrom) list = list.filter(r => r.due_on && r.due_on >= mf.dueOnFrom);
        if (mf.dueOnTo) list = list.filter(r => r.due_on && r.due_on <= mf.dueOnTo);
        return list;
    }

    /* ── Bulk selection ───────────────────────────────────────── */
    get isAllPagedSelected() {
        return this.paged.length > 0 && this.paged.every(r => this.state.selectedIds.includes(r.id));
    }
    isRowSelected(id) { return this.state.selectedIds.includes(id); }
    onToggleSelectAll(ev) {
        if (ev.target.checked) {
            const ids = new Set(this.state.selectedIds);
            this.paged.forEach(r => ids.add(r.id));
            this.state.selectedIds = Array.from(ids);
        } else {
            const pagedIds = new Set(this.paged.map(r => r.id));
            this.state.selectedIds = this.state.selectedIds.filter(id => !pagedIds.has(id));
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
        await this.orm.unlink("simply.vehicle.work.order", this.state.selectedIds);
        if (this.state.detail && this.state.selectedIds.includes(this.state.detail.id)) this.onCloseDetail();
        this.state.selectedIds = [];
        this.state.showDeleteSelectedConfirm = false;
        await this._load();
    }

    /* ── Row detail panel ─────────────────────────────────────── */
    async onSelectRow(id) {
        if (this.state.detailSelectedId === id) {
            this.onCloseDetail();
            return;
        }
        this.state.detailSelectedId = id;
        const [rec] = await this.orm.read("simply.vehicle.work.order", [id], [
            "vehicle_id", "name", "state", "priority", "issue_ids", "repair_class", "notes", "create_date", "create_uid",
        ]);
        const issueNames = rec.issue_ids.length
            ? (await this.orm.read("simply.fleet.issue", rec.issue_ids, ["id", "name"])).map(i => i.name)
            : [];
        const noteCount = await this.orm.searchCount("simply.vehicle.work.order.note", [["work_order_id", "=", id]]);
        const vehicleId = Array.isArray(rec.vehicle_id) ? rec.vehicle_id[0] : rec.vehicle_id;
        const vehicleRec = this.state.vehicles.find(v => v.id === vehicleId);
        this.state.detail = {
            id,
            vehicle_name: Array.isArray(rec.vehicle_id) ? rec.vehicle_id[1] : "-",
            out_of_service: vehicleRec ? vehicleRec.state === "maintenance" : false,
            wo_number: rec.name || "-",
            status: rec.state,
            priority: rec.priority,
            issue_names: issueNames,
            repair_class: rec.repair_class,
            comments: rec.notes,
            created_on_display: this._formatDateTime(rec.create_date),
            created_by_name: Array.isArray(rec.create_uid) ? rec.create_uid[1] : "-",
            note_count: noteCount,
        };
    }
    onCloseDetail() {
        this.state.detail = null;
        this.state.detailSelectedId = false;
    }
    onOpenDetailDeleteConfirm() {
        if (!this.state.detail) return;
        this.state.selectedIds = [this.state.detail.id];
        this.state.showDeleteSelectedConfirm = true;
    }
    _formatDateTime(dtStr) {
        if (!dtStr) return "-";
        const d = new Date(dtStr.replace(" ", "T") + "Z");
        if (isNaN(d)) return dtStr;
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) +
            ", " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    }
    repairClassLabel(key) { return REPAIR_CLASS_LABELS[key] || "-"; }
    noteDateDisplay(dateStr) {
        if (!dateStr) return "";
        const d = new Date(dateStr.replace(" ", "T") + "Z");
        const datePart = d.toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" });
        const timePart = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
        return `${datePart}, ${timePart}`;
    }
    async onOpenNotesModal() {
        if (!this.state.detail) return;
        const notes = await this.orm.searchRead("simply.vehicle.work.order.note", [["work_order_id", "=", this.state.detail.id]], ["id", "note", "issue_ids", "create_date", "create_uid"], { limit: 0 });
        const allIssueIds = [...new Set(notes.flatMap(n => n.issue_ids))];
        const issueRecs = allIssueIds.length ? await this.orm.read("simply.fleet.issue", allIssueIds, ["id", "name"]) : [];
        this.state.notesList = notes.map(n => ({
            ...n,
            author_name: Array.isArray(n.create_uid) ? n.create_uid[1] : "",
            issue_names: n.issue_ids.map(id => { const iss = issueRecs.find(i => i.id === id); return iss ? iss.name : ""; }).filter(Boolean),
        }));
        this.state.showNotesModal = true;
    }
    onCloseNotesModal() { this.state.showNotesModal = false; }

    /* ── CRUD nav ─────────────────────────────────────────────── */
    async onAddWorkOrder() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_work_order_form", params: {} });
    }
    async onEditWorkOrder(id) {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_work_order_form", params: { resId: id } });
    }
}

registry.category("actions").add("sf_work_order_shell", SfWorkOrderShellView);
