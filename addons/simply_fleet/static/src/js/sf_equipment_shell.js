/** @odoo-module **/

import { Component, useState, useRef, onMounted, useExternalListener, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/* Content-only page for Assets > Small Equipment (list). Backed by the
   simply.fleet.equipment model. Mirrors sf_vehicles_shell.js's list-chrome
   conventions (keyword/group/status filters, More Filters, manage-columns
   drag reorder, detail panel, delete confirm) adapted to equipment's
   simpler field set — no fuel/odometer/documents/assigned-users concepts. */

const STATE_META = {
    active:      { label: "Active", cls: "sf-badge-success" },
    maintenance: { label: "In Maintenance", cls: "sf-badge-warning" },
    inactive:    { label: "Inactive", cls: "sf-badge-info" },
};
const STATUS_FILTER_OPTIONS = [
    { value: "active_yes", label: "Active" },
    { value: "active_no", label: "Inactive" },
    { value: "in_service", label: "In Service" },
    { value: "out_of_service", label: "Out of Service" },
];
const COLUMN_DEFS = [
    { key: "year", label: "Year" },
    { key: "type", label: "Type" },
    { key: "status", label: "Status", locked: true },
    { key: "operational_status", label: "Operational Status" },
    { key: "make", label: "Make" },
    { key: "model", label: "Model" },
    { key: "license", label: "License" },
    { key: "serial", label: "VIN / Serial #" },
    { key: "primary_meter", label: "Primary Meter" },
    { key: "group", label: "Group" },
    { key: "linked_vehicle", label: "Linked Vehicle" },
];
const DEFAULT_VISIBLE_COLUMNS = ["year", "type", "status", "operational_status", "make", "model"];
const MORE_FILTER_CATEGORIES = ["Make", "Model", "Equipment Type", "Primary Meter"];
const PRIMARY_METER_LABELS = { miles: "Miles", km: "Kilometers", hours: "Hours" };
const PRIMARY_METER_OPTIONS = [
    { value: "miles", label: "Miles" },
    { value: "km", label: "Kilometers" },
    { value: "hours", label: "Hours" },
];
const TEXT_OPS = [
    { value: "is", label: "Is" },
    { value: "isnot", label: "Is Not" },
    { value: "contains", label: "Contains" },
];
const MOBILE_STATUS_CHIPS = [
    { value: "active_yes", label: "Active" },
    { value: "active_no", label: "Inactive" },
    { value: "out_of_service", label: "Out of service" },
];
const MOBILE_PAGE_CHUNK = 20;

class SfEquipmentShellView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_equipment_shell_root">

    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Small Equipment</span>
            <a class="sf-explore-link">Explore</a>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-add-btn sf-desktop-only" t-on-click="onAddEquipment">Add Equipment</button>
        </div>
    </div>

    <!-- ═══════════════ MOBILE SEARCH BAR ═══════════════ -->
    <div class="sf-mob-only sf-mvc-searchbar sf-mr-mob-searchbar">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
        <input type="text" placeholder="name, make, model or lic" t-att-value="state.keyword" t-on-input="onFilter"/>
        <label class="sf-mvc-search-label">name, make, model or lic</label>
        <t t-if="state.keyword">
            <button type="button" class="sf-mr-mob-icon-btn" t-on-click="onClearKeyword" aria-label="Clear search">&#10005;</button>
        </t>
    </div>

    <!-- ═══════════════ MOBILE STATUS CHIP ROW ═══════════════ -->
    <div class="sf-mob-only sf-trip-chip-row">
        <t t-foreach="mobileStatusChips" t-as="s" t-key="s.value">
            <button type="button" t-attf-class="sf-mvc-chip {{state.mobileStatusFilters.includes(s.value) ? 'sf-mvc-chip-active' : ''}}" t-on-click="() => this.onToggleMobileStatusFilter(s.value)">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                <t t-esc="s.label"/>
            </button>
        </t>
    </div>

    <!-- ═══════════════ MOBILE EQUIPMENT CARD LIST ═══════════════ -->
    <div class="sf-mob-only sf-is-mob-list" t-ref="mobileEquipmentList">
        <t t-if="!state.loading and mobilePaged.length === 0">
            <div class="sf-mmc-empty">
                <div class="sf-mmc-empty-title">No Equipment</div>
            </div>
        </t>
        <t t-foreach="mobilePaged" t-as="r" t-key="r.id">
            <div class="sf-is-mob-row" t-on-click="() => this.onEditEquipment(r.id)">
                <span class="sf-is-mob-avatar">
                    <t t-if="r.image_1920">
                        <img t-attf-src="data:image/png;base64,{{r.image_1920}}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;"/>
                    </t>
                    <t t-else="">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="16" y1="3" x2="8" y2="11"/><rect x="4" y="11" width="14" height="6" rx="2"/><line x1="7" y1="17" x2="7" y2="18"/><line x1="17" y1="17" x2="17" y2="18"/><circle cx="7" cy="20" r="2"/><circle cx="17" cy="20" r="2"/></svg>
                    </t>
                </span>
                <div class="sf-is-mob-main">
                    <div class="sf-is-mob-top">
                        <span class="sf-is-mob-vehicle"><t t-esc="r.name"/></span>
                        <span t-attf-class="sf-badge {{statusMeta(r.state).cls}}"><t t-esc="statusMeta(r.state).label"/></span>
                    </div>
                    <div class="sf-is-mob-line"><t t-esc="((r.brand || '') + ' ' + (r.model || '')).trim() || '-'"/></div>
                    <div class="sf-is-mob-line">License: <t t-esc="r.license_number || '-'"/></div>
                </div>
            </div>
        </t>
    </div>

    <button type="button" class="sf-mobile-fab sf-mob-only" t-on-click="onAddEquipment" aria-label="Add Equipment">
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
        </div>

        <t t-if="!state.loading">
            <div class="sf-mileage-stat-row" style="display:flex;gap:40px;">
                <div>
                    <div class="sf-mileage-stat-label">Active Equipment</div>
                    <div class="sf-mileage-stat-value"><t t-esc="activeCount"/></div>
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
                            <th style="cursor:pointer;" t-on-click="onSort">Equipment<t t-if="state.sortAsc"> &#8743;</t><t t-if="!state.sortAsc"> &#8744;</t></th>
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
                                <td t-attf-style="font-weight:500;{{ r.state !== 'active' ? 'color:#adb5bd;' : '' }}">
                                    <div style="display:flex;align-items:center;gap:10px;">
                                        <t t-if="r.image_1920">
                                            <img t-attf-src="data:image/png;base64,{{r.image_1920}}" style="width:32px;height:32px;border-radius:50%;object-fit:cover;flex-shrink:0;"/>
                                        </t>
                                        <t t-else="">
                                            <span class="sf-asset-avatar" style="width:32px;height:32px;flex-shrink:0;">
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="16" y1="3" x2="8" y2="11"/><rect x="4" y="11" width="14" height="6" rx="2"/><line x1="7" y1="17" x2="7" y2="18"/><line x1="17" y1="17" x2="17" y2="18"/><circle cx="7" cy="20" r="2"/><circle cx="17" cy="20" r="2"/></svg>
                                            </span>
                                        </t>
                                        <span><t t-esc="r.name"/></span>
                                    </div>
                                </td>
                                <t t-foreach="visibleOrderedColumns" t-as="col" t-key="col.key">
                                    <t t-if="col.key === 'status'">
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

            <div class="sf-pgbar" t-if="total">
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
                <span class="sf-log-detail-title">Equipment Details</span>
                <div class="sf-log-detail-actions">
                    <span class="sf-log-detail-icon-btn" title="Edit" t-on-click="() => this.onEditEquipment(state.detail.id)">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                    </span>
                    <span class="sf-log-detail-icon-btn" title="Delete" t-on-click="() => this.onOpenDeleteConfirm(state.detail.id)">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                    </span>
                    <span class="sf-log-detail-icon-btn" title="Close" t-on-click="onCloseDetail">&#10005;</span>
                </div>
            </div>
            <div class="sf-log-detail-veh">
                <span class="sf-asset-avatar sf-log-detail-avatar">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="16" y1="3" x2="8" y2="11"/><rect x="4" y="11" width="14" height="6" rx="2"/><line x1="7" y1="17" x2="7" y2="18"/><line x1="17" y1="17" x2="17" y2="18"/><circle cx="7" cy="20" r="2"/><circle cx="17" cy="20" r="2"/></svg>
                </span>
                <div style="flex:1 1 auto;display:flex;align-items:center;justify-content:space-between;">
                    <div>
                        <a class="sf-log-detail-veh-link" t-on-click="onOpenEquipmentDetailsModal"><t t-esc="state.detail.name"/></a>
                        <div class="sf-log-detail-oos" style="color:#6c757d;"><t t-esc="(state.detail.group_name and state.detail.group_name !== '-') ? state.detail.group_name : 'N/A'"/></div>
                    </div>
                    <span t-attf-class="sf-badge {{statusMeta(state.detail.state).cls}}"><t t-esc="statusMeta(state.detail.state).label"/></span>
                </div>
            </div>
            <div class="sf-log-detail-body">
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Type</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.type_name"/></div>
                    </div>
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">License</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.license_number || '-'"/></div>
                    </div>
                </div>
                <div class="sf-log-detail-field">
                    <div class="sf-log-detail-label">VIN / Serial #</div>
                    <div class="sf-log-detail-value"><t t-esc="state.detail.serial_number || '-'"/></div>
                </div>
                <div class="sf-log-detail-row">
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Make &amp; Model</div>
                        <div class="sf-log-detail-value"><t t-esc="((state.detail.brand || '') + ' ' + (state.detail.model || '')).trim() || '-'"/></div>
                    </div>
                    <div class="sf-log-detail-cell">
                        <div class="sf-log-detail-label">Year</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.year || '-'"/></div>
                    </div>
                </div>
                <div class="sf-log-detail-field">
                    <div class="sf-log-detail-label">Primary Meter</div>
                    <div class="sf-log-detail-value"><t t-esc="primaryMeterLabel(state.detail.primary_meter)"/></div>
                </div>
                <div class="sf-log-detail-field">
                    <div class="sf-log-detail-label">Assigned Users</div>
                    <a class="sf-explore-link" t-on-click="onOpenAssignedUsersModal"><t t-esc="state.detail.assigned_user_count"/> User<t t-if="state.detail.assigned_user_count !== 1">s</t> Assigned</a>
                </div>
                <t t-if="state.detail.linked_vehicle_id">
                    <div class="sf-log-detail-field">
                        <div class="sf-log-detail-label">Linked Vehicle</div>
                        <a class="sf-explore-link" t-on-click="onOpenVehicleDetailsModal"><t t-esc="state.detail.linked_vehicle_name"/></a>
                    </div>
                </t>
            </div>
        </div>
        </t>
        </div>
    </div>

    <!-- ═══════════════ EQUIPMENT DETAILS MODAL ═══════════════ -->
    <t t-if="state.showEquipmentDetailsModal and state.detail">
        <div class="sf-mf-overlay" t-on-click="onCloseEquipmentDetailsModal">
            <div class="sf-task-modal" style="width:480px;" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Equipment Details</span>
                    <button class="sf-mf-close" t-on-click="onCloseEquipmentDetailsModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div style="display:flex;align-items:center;gap:12px;">
                        <span class="sf-asset-avatar" style="width:40px;height:40px;">
                            <t t-if="state.detail.image_1920">
                                <img t-attf-src="data:image/png;base64,{{state.detail.image_1920}}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;"/>
                            </t>
                            <t t-else="">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="16" y1="3" x2="8" y2="11"/><rect x="4" y="11" width="14" height="6" rx="2"/><line x1="7" y1="17" x2="7" y2="18"/><line x1="17" y1="17" x2="17" y2="18"/><circle cx="7" cy="20" r="2"/><circle cx="17" cy="20" r="2"/></svg>
                            </t>
                        </span>
                        <div style="flex:1 1 auto;font-weight:600;font-size:14px;"><t t-esc="state.detail.name"/></div>
                        <span t-attf-class="sf-badge {{statusMeta(state.detail.state).cls}}"><t t-esc="statusMeta(state.detail.state).label"/></span>
                    </div>
                    <div class="sf-vehicle-divider-full" style="margin:14px 0;"></div>
                    <div class="sf-log-detail-row">
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Type</div>
                            <div class="sf-log-detail-value"><t t-esc="state.detail.type_name"/></div>
                        </div>
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">License</div>
                            <div class="sf-log-detail-value"><t t-esc="state.detail.license_number || '-'"/></div>
                        </div>
                    </div>
                    <div class="sf-log-detail-row">
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Make &amp; Model</div>
                            <div class="sf-log-detail-value"><t t-esc="((state.detail.brand || '') + ' ' + (state.detail.model || '')).trim() || '-'"/></div>
                        </div>
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Year</div>
                            <div class="sf-log-detail-value"><t t-esc="state.detail.year || '-'"/></div>
                        </div>
                    </div>
                    <div class="sf-log-detail-field">
                        <div class="sf-log-detail-label">VIN / Serial #</div>
                        <div class="sf-log-detail-value"><t t-esc="state.detail.serial_number || '-'"/></div>
                    </div>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ ASSIGNED USERS MODAL ═══════════════ -->
    <t t-if="state.showAssignedUsersModal">
        <div class="sf-mf-overlay" t-on-click="onCloseAssignedUsersModal">
            <div class="sf-task-modal" style="width:460px;" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Assigned Users</span>
                    <button class="sf-mf-close" t-on-click="onCloseAssignedUsersModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body" style="max-height:320px;overflow-y:auto;">
                    <t t-foreach="assignedUsersForModal" t-as="u" t-key="u.id">
                        <div style="display:flex;align-items:center;gap:10px;padding:8px 4px;">
                            <span style="width:32px;height:32px;border-radius:50%;background:#8a94a6;color:#ffffff;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:600;flex-shrink:0;"><t t-esc="u.name.charAt(0).toUpperCase()"/></span>
                            <span><t t-esc="u.name"/></span>
                        </div>
                    </t>
                    <t t-if="assignedUsersForModal.length === 0">
                        <div class="sf-dd-empty">No users assigned</div>
                    </t>
                </div>
                <div class="sf-task-modal-footer">
                    <button class="sf-save-btn" t-on-click="onCloseAssignedUsersModal">Ok</button>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ VEHICLE DETAILS MODAL ═══════════════ -->
    <t t-if="state.showVehicleDetailsModal and state.vehicleDetailsModalData">
        <div class="sf-mf-overlay" t-on-click="onCloseVehicleDetailsModal">
            <div class="sf-task-modal" style="width:480px;" t-on-click.stop="() => {}">
                <div class="sf-task-modal-hdr">
                    <span>Vehicle Details</span>
                    <button class="sf-mf-close" t-on-click="onCloseVehicleDetailsModal">&#10005;</button>
                </div>
                <div class="sf-task-modal-body">
                    <div style="display:flex;align-items:center;gap:12px;">
                        <span class="sf-asset-avatar" style="width:40px;height:40px;">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8a94a6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>
                        </span>
                        <div style="flex:1 1 auto;">
                            <div style="font-weight:600;font-size:14px;"><t t-esc="state.vehicleDetailsModalData.name"/></div>
                            <div style="font-size:12px;color:#6c757d;"><t t-esc="state.vehicleDetailsModalData.type_name"/></div>
                            <t t-if="state.vehicleDetailsModalData.outOfService">
                                <div style="font-size:11px;color:#dc3545;font-weight:500;">Out of Service</div>
                            </t>
                        </div>
                        <span t-attf-class="sf-badge {{state.vehicleDetailsModalData.active ? 'sf-badge-success' : 'sf-badge-info'}}"><t t-esc="state.vehicleDetailsModalData.active ? 'Active' : 'Inactive'"/></span>
                    </div>
                    <div class="sf-vehicle-divider-full" style="margin:14px 0;"></div>
                    <div class="sf-log-detail-row">
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Type</div>
                            <div class="sf-log-detail-value"><t t-esc="state.vehicleDetailsModalData.type_name"/></div>
                        </div>
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">License</div>
                            <div class="sf-log-detail-value"><t t-esc="state.vehicleDetailsModalData.license_number"/></div>
                        </div>
                    </div>
                    <div class="sf-log-detail-row">
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Make &amp; Model</div>
                            <div class="sf-log-detail-value"><t t-esc="state.vehicleDetailsModalData.make_model"/></div>
                        </div>
                        <div class="sf-log-detail-cell">
                            <div class="sf-log-detail-label">Year</div>
                            <div class="sf-log-detail-value"><t t-esc="state.vehicleDetailsModalData.year"/></div>
                        </div>
                    </div>
                    <div class="sf-log-detail-field">
                        <div class="sf-log-detail-label">VIN / Serial #</div>
                        <div class="sf-log-detail-value"><t t-esc="state.vehicleDetailsModalData.chassis_number"/></div>
                    </div>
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
                    Are you sure you want to delete this equipment?
                </div>
                <div class="sf-confirm-actions">
                    <button class="sf-confirm-btn-no" t-on-click="onCloseDeleteConfirm">No</button>
                    <button class="sf-confirm-btn-yes" t-on-click="onConfirmDelete">Yes</button>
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

                        <t t-if="state.moreFilterCategory === 'Make'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-make" t-att-checked="state.mf.makeOp === op.value" t-on-change="() => this.onMfField('makeOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.makeOp)" t-att-value="state.mf.makeValue" t-on-input="(ev) => this.onMfField('makeValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Model'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-model" t-att-checked="state.mf.modelOp === op.value" t-on-change="() => this.onMfField('modelOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.modelOp)" t-att-value="state.mf.modelValue" t-on-input="(ev) => this.onMfField('modelValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Equipment Type'">
                            <div class="sf-mf-radio-group">
                                <t t-foreach="textOps" t-as="op" t-key="op.value">
                                    <label class="sf-mf-radio-row">
                                        <input type="radio" name="mf-op-etype" t-att-checked="state.mf.etypeOp === op.value" t-on-change="() => this.onMfField('etypeOp', op.value)"/>
                                        <t t-esc="op.label"/>
                                    </label>
                                </t>
                            </div>
                            <input class="sf-mf-input" type="text" t-att-placeholder="this.mfOpLabel(textOps, state.mf.etypeOp)" t-att-value="state.mf.etypeValue" t-on-input="(ev) => this.onMfField('etypeValue', ev.target.value)"/>
                        </t>

                        <t t-if="state.moreFilterCategory === 'Primary Meter'">
                            <div class="sf-mf-checkbox-group">
                                <t t-foreach="primaryMeterOptions" t-as="opt" t-key="opt.value">
                                    <label class="sf-mf-checkbox-row2">
                                        <input type="checkbox" t-att-checked="state.mf.primaryMeters.includes(opt.value)" t-on-change="() => this.onToggleMfPrimaryMeter(opt.value)"/>
                                        <t t-esc="opt.label"/>
                                    </label>
                                </t>
                            </div>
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
        this.colMenuListRef = useRef("colMenuList");
        this.mobileListRef = useRef("mobileEquipmentList");
        useExternalListener(window, "click", (ev) => this.onGlobalDropdownClick(ev));

        this.state = useState({
            loading: true,
            entries: [],
            groups: [],
            users: [],
            keyword: "",
            filterGroup: "",
            filterStatuses: [],
            mobileStatusFilters: ["active_yes", "active_no", "out_of_service"],
            mobileVisibleCount: MOBILE_PAGE_CHUNK,
            page: 1,
            pageSize: 10,
            sortAsc: true,

            detail: null,
            detailSelectedId: null,
            showDeleteConfirm: false,
            deleteTargetId: null,
            showEquipmentDetailsModal: false,
            showAssignedUsersModal: false,
            showVehicleDetailsModal: false,
            vehicleDetailsModalData: null,

            showGroupDropdown: false,
            groupSearchText: "",
            showStatusDropdown: false,

            showColumnsMenu: false,
            columns: Object.fromEntries(COLUMN_DEFS.map(c => [c.key, DEFAULT_VISIBLE_COLUMNS.includes(c.key)])),
            draftColumns: Object.fromEntries(COLUMN_DEFS.map(c => [c.key, DEFAULT_VISIBLE_COLUMNS.includes(c.key)])),
            columnOrder: COLUMN_DEFS.map(c => c.key),
            draftColumnOrder: COLUMN_DEFS.map(c => c.key),
            dragOverKey: null,
            draggingKey: null,

            showMoreFilters: false,
            moreFilterCategory: "Make",
            mf: {
                makeOp: "is", makeValue: "",
                modelOp: "is", modelValue: "",
                etypeOp: "is", etypeValue: "",
                primaryMeters: [],
            },
        });

        onMounted(async () => {
            await this._load();
            const scrollEl = this.mobileListRef.el;
            if (scrollEl) scrollEl.addEventListener("scroll", () => this._onMobileListScroll(scrollEl));
        });
    }

    /* ── Data loading ─────────────────────────────────────────── */
    async _load() {
        this.state.loading = true;
        try {
            const [records, groups, users] = await Promise.all([
                this.orm.searchRead(
                    "simply.fleet.equipment",
                    [],
                    ["id", "name", "year", "equipment_type_id", "state", "active", "brand", "model", "group_id", "license_number", "serial_number", "primary_meter", "linked_vehicle_id", "assigned_user_ids", "notes", "image_1920"],
                    { context: { active_test: false }, limit: 0 }
                ),
                this.orm.searchRead("simply.fleet.vehicle.group", [], ["id", "name"], { limit: 0 }),
                this.orm.searchRead("res.users", [["share", "=", false]], ["id", "name"], { limit: 0 }),
            ]);

            this.state.groups = groups;
            this.state.users = users;
            this.state.entries = records.map(r => ({
                ...r,
                type_name: Array.isArray(r.equipment_type_id) ? r.equipment_type_id[1] : "-",
                group_id_val: Array.isArray(r.group_id) ? r.group_id[0] : false,
                group_name: Array.isArray(r.group_id) ? r.group_id[1] : "-",
                linked_vehicle_name: Array.isArray(r.linked_vehicle_id) ? r.linked_vehicle_id[1] : "-",
                assigned_user_count: (r.assigned_user_ids || []).length,
            }));
        } catch (e) { console.error("[SF Equipment]", e); }
        this.state.loading = false;
    }

    statusMeta(state) { return STATE_META[state] || STATE_META.active; }
    primaryMeterLabel(pm) { return PRIMARY_METER_LABELS[pm] || "-"; }

    /* ── Equipment Details modal ──────────────────────────────── */
    onOpenEquipmentDetailsModal() { this.state.showEquipmentDetailsModal = true; }
    onCloseEquipmentDetailsModal() { this.state.showEquipmentDetailsModal = false; }

    /* ── Assigned Users modal ─────────────────────────────────── */
    get assignedUsersForModal() {
        if (!this.state.detail) return [];
        const ids = this.state.detail.assigned_user_ids || [];
        return this.state.users.filter(u => ids.includes(u.id));
    }
    onOpenAssignedUsersModal() { this.state.showAssignedUsersModal = true; }
    onCloseAssignedUsersModal() { this.state.showAssignedUsersModal = false; }

    /* ── Vehicle Details modal ────────────────────────────────── */
    async onOpenVehicleDetailsModal() {
        const vId = Array.isArray(this.state.detail.linked_vehicle_id) ? this.state.detail.linked_vehicle_id[0] : false;
        if (!vId) return;
        const [v] = await this.orm.read("simply.fleet.vehicle", [vId], [
            "name", "vehicle_type_id", "brand", "model", "year", "license_number", "chassis_number", "state", "active",
        ]);
        this.state.vehicleDetailsModalData = {
            name: v.name || "-",
            type_name: Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : "-",
            make_model: ((v.brand || "") + " " + (v.model || "")).trim() || "-",
            year: v.year || "-",
            license_number: v.license_number || "-",
            chassis_number: v.chassis_number || "-",
            active: v.active !== false,
            outOfService: v.state !== "active",
        };
        this.state.showVehicleDetailsModal = true;
    }
    onCloseVehicleDetailsModal() {
        this.state.showVehicleDetailsModal = false;
        this.state.vehicleDetailsModalData = null;
    }

    get activeCount() { return this.state.entries.filter(r => r.state === "active").length; }

    rowCellValue(row, key) {
        switch (key) {
            case "year": return row.year || "-";
            case "type": return row.type_name;
            case "operational_status": return "-";
            case "make": return row.brand || "-";
            case "model": return row.model || "-";
            case "license": return row.license_number || "-";
            case "serial": return row.serial_number || "-";
            case "primary_meter": return PRIMARY_METER_LABELS[row.primary_meter] || "-";
            case "group": return row.group_name;
            case "linked_vehicle": return row.linked_vehicle_name;
            default: return "-";
        }
    }

    /* ── Filtering / sorting / pagination ────────────────────────── */
    get filtered() {
        const kw = (this.state.keyword || "").toLowerCase().trim();
        let list = this.state.entries;
        if (this.state.filterGroup) list = list.filter(r => String(r.group_id_val) === String(this.state.filterGroup));
        if (this.state.filterStatuses.length) list = list.filter(r => this._matchesStatusFilter(r));
        if (kw) {
            list = list.filter(r =>
                (r.name || "").toLowerCase().includes(kw) ||
                (r.brand || "").toLowerCase().includes(kw) ||
                (r.model || "").toLowerCase().includes(kw) ||
                (r.serial_number || "").toLowerCase().includes(kw)
            );
        }
        list = this._applyMoreFilters(list);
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

    onFilter(ev)   { this.state.keyword = ev.target.value; this.state.page = 1; this.state.mobileVisibleCount = MOBILE_PAGE_CHUNK; }
    onClearKeyword() { this.state.keyword = ""; this.state.page = 1; this.state.mobileVisibleCount = MOBILE_PAGE_CHUNK; }
    onSort()       { this.state.sortAsc = !this.state.sortAsc; }
    gotoPage(p)    { this.state.page = Math.max(1, Math.min(p, this.totalPages)); }
    onPageSize(ev) { this.state.pageSize = parseInt(ev.target.value) || 10; this.state.page = 1; }

    /* ── Mobile card list — separate status chip row (mobileStatusFilters,
       Active/Inactive/Out of service — matches the reference app's 3
       chips) layered on top of the shared keyword filter, plus its own
       infinite-scroll chunk instead of the desktop's numbered pages. */
    get mobileStatusChips() { return MOBILE_STATUS_CHIPS; }
    get mobileFiltered() {
        return this.filtered.filter(r => this.state.mobileStatusFilters.some(v => {
            if (v === "active_yes") return r.active !== false;
            if (v === "active_no") return r.active === false;
            if (v === "out_of_service") return r.state !== "active";
            return false;
        }));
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

    /* ── Group / Status filter dropdowns ─────────────────────────── */
    get selectedGroupLabel() {
        if (!this.state.filterGroup) return "All Groups";
        const g = this.state.groups.find(g => String(g.id) === String(this.state.filterGroup));
        return g ? g.name : "All Groups";
    }
    get statusFilterOptions() { return STATUS_FILTER_OPTIONS; }
    get selectedStatusLabel() {
        const n = this.state.filterStatuses.length;
        if (!n) return "All Statuses";
        if (n === 1) {
            const opt = STATUS_FILTER_OPTIONS.find(o => o.value === this.state.filterStatuses[0]);
            return opt ? opt.label : "All Statuses";
        }
        return n + " Selected";
    }
    get filteredGroupOptions() {
        const kw = (this.state.groupSearchText || "").toLowerCase().trim();
        let list = this.state.groups;
        if (kw) list = list.filter(g => (g.name || "").toLowerCase().includes(kw));
        return list;
    }
    onToggleGroupDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showStatusDropdown = false;
        this.state.showGroupDropdown = !this.state.showGroupDropdown;
        this.state.groupSearchText = "";
    }
    onToggleStatusDropdown(ev) {
        if (ev) ev.stopPropagation();
        this.state.showGroupDropdown = false;
        this.state.showStatusDropdown = !this.state.showStatusDropdown;
    }
    onGroupSearchInput(ev) { this.state.groupSearchText = ev.target.value; }
    onClearGroupSearch() { this.state.groupSearchText = ""; }
    isGroupSelected(id) { return String(this.state.filterGroup) === String(id); }
    onSelectGroup(id) {
        this.state.filterGroup = id;
        this.state.page = 1;
        this.state.showGroupDropdown = false;
    }
    onToggleStatusFilter(value) {
        const ids = this.state.filterStatuses;
        const idx = ids.indexOf(value);
        if (idx === -1) ids.push(value);
        else ids.splice(idx, 1);
        this.state.page = 1;
    }
    _matchesStatusFilter(r) {
        return this.state.filterStatuses.some(v => {
            if (v === "active_yes") return r.active !== false;
            if (v === "active_no") return r.active === false;
            if (v === "in_service") return r.state === "active";
            if (v === "out_of_service") return r.state !== "active";
            return false;
        });
    }

    onGlobalDropdownClick(ev) {
        if (!ev.target.closest(".sf-dd-wrap")) {
            this.state.showGroupDropdown = false;
            this.state.showStatusDropdown = false;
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

    /* ── More Filters modal ───────────────────────────────────── */
    get moreFilterCategories() { return MORE_FILTER_CATEGORIES; }
    get textOps() { return TEXT_OPS; }
    get primaryMeterOptions() { return PRIMARY_METER_OPTIONS; }
    mfOpLabel(ops, value) {
        const found = ops.find(o => o.value === value);
        return found ? found.label : "";
    }
    onOpenMoreFilters()  { this.state.showMoreFilters = true; }
    onCloseMoreFilters() { this.state.showMoreFilters = false; }
    onSelectMoreFilterCategory(cat) { this.state.moreFilterCategory = cat; }
    onMfField(key, value) { this.state.mf[key] = value; this.state.page = 1; }
    onToggleMfPrimaryMeter(value) {
        const ids = this.state.mf.primaryMeters;
        const idx = ids.indexOf(value);
        if (idx === -1) ids.push(value);
        else ids.splice(idx, 1);
        this.state.page = 1;
    }
    onClearMoreFilterCategory() {
        const mf = this.state.mf;
        const cat = this.state.moreFilterCategory;
        if (cat === "Make") { mf.makeOp = "is"; mf.makeValue = ""; }
        else if (cat === "Model") { mf.modelOp = "is"; mf.modelValue = ""; }
        else if (cat === "Equipment Type") { mf.etypeOp = "is"; mf.etypeValue = ""; }
        else if (cat === "Primary Meter") { mf.primaryMeters = []; }
        this.state.page = 1;
    }
    isMfCategoryActive(cat) {
        const mf = this.state.mf;
        if (cat === "Make") return mf.makeValue !== "";
        if (cat === "Model") return mf.modelValue !== "";
        if (cat === "Equipment Type") return mf.etypeValue !== "";
        if (cat === "Primary Meter") return mf.primaryMeters.length > 0;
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
        list = list.filter(r => this._matchText(r.brand, mf.makeOp, mf.makeValue));
        list = list.filter(r => this._matchText(r.model, mf.modelOp, mf.modelValue));
        list = list.filter(r => this._matchText(r.type_name, mf.etypeOp, mf.etypeValue));
        if (mf.primaryMeters.length) list = list.filter(r => mf.primaryMeters.includes(r.primary_meter));
        return list;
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
        await this.orm.unlink("simply.fleet.equipment", [id]);
        const idx = this.state.entries.findIndex(r => r.id === id);
        if (idx !== -1) this.state.entries.splice(idx, 1);
        if (this.state.detailSelectedId === id) this.onCloseDetail();
        this.state.showDeleteConfirm = false;
        this.state.deleteTargetId = null;
    }

    /* ── CRUD nav (custom Add/Edit page) ──────────────────────── */
    async onAddEquipment() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_equipment_form" });
    }
    async onEditEquipment(id) {
        await this.action.doAction({
            type: "ir.actions.client",
            tag: "sf_equipment_form",
            params: { resId: id },
        });
    }
}

registry.category("actions").add("sf_equipment_shell", SfEquipmentShellView);
