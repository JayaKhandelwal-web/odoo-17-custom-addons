/** @odoo-module **/

import { Component, useState, onMounted, onWillUnmount, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";


class SfInspectionSubmissionsView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-container" id="sf_insp_submissions_root">

    <!-- Trial Warning Banner -->
    <t t-if="state.showWarning">
        <div class="sf-warning-banner">
            <div>You're currently on the <strong>Free</strong> plan. To subscribe, please visit the <strong>Billing</strong> page.</div>
            <button class="sf-warning-close-btn" t-on-click="() => this.state.showWarning = false">
                <i class="fi fi-rr-cross-small"></i>
            </button>
        </div>
    </t>

    <!-- Top Bar -->
    <div class="sf-top-bar">
        <div class="sf-top-left">
            <button class="sf-hamburger-btn">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="3" y1="12" x2="21" y2="12"></line>
                    <line x1="3" y1="6" x2="21" y2="6"></line>
                    <line x1="3" y1="18" x2="21" y2="18"></line>
                </svg>
            </button>
            <div class="sf-logo-area">
                <svg class="sf-logo-svg" viewBox="0 0 24 24" fill="none">
                    <path d="M12 2L2 7l10 5 10-5-10-5z" fill="#e27225" />
                    <path d="M2 17l10 5 10-5" fill="#1e2c40" />
                    <path d="M2 12l10 5 10-5" fill="#1a3a6c" />
                </svg>
            </div>
            <span class="sf-top-company">ANNAPURNA TOUR AND TRAVELS LLP</span>
        </div>
        
        <div class="sf-top-right">
            <button class="sf-top-btn" title="Announcements">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M11 5L6 9H2v6h4l5 4V5z"></path>
                    <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path>
                </svg>
            </button>
            
            <button class="sf-top-btn sf-top-badge-btn" title="Notifications">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"></path>
                    <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
                </svg>
                <span class="sf-top-badge"></span>
            </button>

            <button class="sf-top-btn sf-top-badge-btn" title="Offers">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="8" width="18" height="12" rx="2" ry="2"></rect>
                    <path d="M12 8V4H8"></path>
                    <path d="M12 8V4h4"></path>
                </svg>
                <span class="sf-top-badge"></span>
            </button>

            <div class="sf-top-user">
                <div class="sf-top-avatar">
                    <span class="sf-avatar-letter">T</span>
                </div>
                <span class="sf-top-username">Tanishka</span>
                <span class="sf-top-chevron">&#9662;</span>
            </div>

            <div class="sf-top-lang">
                <svg class="sf-globe-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="2" y1="12" x2="22" y2="12"></line>
                    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
                </svg>
                <span class="sf-top-langname">English</span>
                <span class="sf-top-chevron">&#9662;</span>
            </div>
        </div>
    </div>

    <!-- Main Layout -->
    <div class="sf-main-layout">

    <!-- Left Sidebar -->
    <div class="sf-sidebar">
        <!-- Menu Items -->
        <div class="sf-sidebar-menu">
            <!-- Dashboard -->
            <div t-att-class="state.activeTabName === 'dashboard' ? 'sf-menu-item sf-menu-active-item' : 'sf-menu-item'">
                <a class="sf-menu-link" t-on-click="goToDashboard">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="3" y="3" width="7" height="9"></rect>
                        <rect x="14" y="3" width="7" height="5"></rect>
                        <rect x="14" y="12" width="7" height="9"></rect>
                        <rect x="3" y="16" width="7" height="5"></rect>
                    </svg>
                    Dashboard
                </a>
            </div>

            <!-- Reporting -->
            <div t-att-class="state.activeTabName === 'reporting' ? 'sf-menu-item sf-menu-active-item' : 'sf-menu-item'">
                <a class="sf-menu-link" t-on-click="goToReporting">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <line x1="18" y1="20" x2="18" y2="10"></line>
                        <line x1="12" y1="20" x2="12" y2="4"></line>
                        <line x1="6" y1="20" x2="6" y2="14"></line>
                    </svg>
                    Reporting
                </a>
            </div>

            <!-- Daily Mileage -->
            <div t-att-class="state.activeTabName === 'daily_mileage' ? 'sf-menu-item sf-menu-active-item' : 'sf-menu-item'">
                <a class="sf-menu-link" t-on-click="goToDailyMileage">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>
                    </svg>
                    Daily Mileage
                </a>
            </div>

            <!-- Fill-ups -->
            <div t-att-class="state.activeTabName === 'fillups' ? 'sf-menu-item sf-menu-active-item' : 'sf-menu-item'">
                <a class="sf-menu-link" t-on-click="goToFuelLogs">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M3 22V2a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v20M22 22v-4a2 2 0 0 0-2-2h-3"></path>
                    </svg>
                    Fill-ups
                </a>
            </div>

            <!-- Trips -->
            <div t-att-class="state.activeTabName === 'trips' ? 'sf-menu-item sf-menu-active-item' : 'sf-menu-item'">
                <a class="sf-menu-link" t-on-click="goToTrips">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"></polygon>
                        <line x1="9" y1="18" x2="9" y2="3"></line>
                        <line x1="15" y1="21" x2="15" y2="6"></line>
                    </svg>
                    Trips
                </a>
            </div>

            <!-- Daily Timesheet -->
            <div t-att-class="state.activeTabName === 'timesheet' ? 'sf-menu-item sf-menu-active-item' : 'sf-menu-item'">
                <a class="sf-menu-link" t-on-click="goToTimesheet">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="12" r="10"></circle>
                        <polyline points="12 6 12 12 16 14"></polyline>
                    </svg>
                    Daily Timesheet
                </a>
            </div>

            <!-- Services Group -->
            <div t-att-class="state.expandedGroups.services ? 'sf-menu-item sf-menu-group sf-menu-group-active' : 'sf-menu-item sf-menu-group'">
                <div class="sf-menu-group-title" t-on-click="() => this.toggleGroup('services')">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"></path>
                    </svg>
                    Services
                    <span class="sf-menu-arrow"><t t-if="state.expandedGroups.services">&#9662;</t><t t-else="">&#9656;</t></span>
                </div>
                <div class="sf-sub-menu" t-if="state.expandedGroups.services">
                    <div class="sf-sub-menu-item">
                        <a t-on-click="goToServiceLog">Service Log</a>
                    </div>
                    <div class="sf-sub-menu-item">
                        <a t-on-click="goToServiceTasks">Service Tasks</a>
                    </div>
                </div>
            </div>

            <!-- Other Expenses Group -->
            <div t-att-class="state.expandedGroups.expenses ? 'sf-menu-item sf-menu-group sf-menu-group-active' : 'sf-menu-item sf-menu-group'">
                <div class="sf-menu-group-title" t-on-click="() => this.toggleGroup('expenses')">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <line x1="12" y1="1" x2="12" y2="23"></line>
                        <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>
                    </svg>
                    Other Expenses
                    <span class="sf-menu-arrow"><t t-if="state.expandedGroups.expenses">&#9662;</t><t t-else="">&#9656;</t></span>
                </div>
                <div class="sf-sub-menu" t-if="state.expandedGroups.expenses">
                    <div class="sf-sub-menu-item">
                        <a t-on-click="goToOtherExpenses">Other Expenses</a>
                    </div>
                </div>
            </div>

            <!-- Reminders Group -->
            <div t-att-class="state.expandedGroups.reminders ? 'sf-menu-item sf-menu-group sf-menu-group-active' : 'sf-menu-item sf-menu-group'">
                <div class="sf-menu-group-title" t-on-click="() => this.toggleGroup('reminders')">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
                        <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
                    </svg>
                    Reminders
                    <span class="sf-menu-arrow"><t t-if="state.expandedGroups.reminders">&#9662;</t><t t-else="">&#9656;</t></span>
                </div>
                <div class="sf-sub-menu" t-if="state.expandedGroups.reminders">
                    <div class="sf-sub-menu-item">
                        <a t-on-click="goToReminders">Reminders</a>
                    </div>
                </div>
            </div>

            <!-- Vehicle Inspections Group -->
            <div t-att-class="state.expandedGroups.inspections ? 'sf-menu-item sf-menu-group sf-menu-group-active' : 'sf-menu-item sf-menu-group'">
                <div class="sf-menu-group-title" t-on-click="() => this.toggleGroup('inspections')">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path>
                        <rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect>
                    </svg>
                    Vehicle Inspections
                    <span class="sf-menu-arrow"><t t-if="state.expandedGroups.inspections">&#9662;</t><t t-else="">&#9656;</t></span>
                </div>
                <div class="sf-sub-menu" t-if="state.expandedGroups.inspections">
                    <div t-att-class="state.activeTabName === 'tasks' ? 'sf-sub-menu-item sf-sub-menu-active' : 'sf-sub-menu-item'">
                        <a t-on-click="goToTasks">
                            <svg class="sf-sub-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <line x1="9" y1="6" x2="20" y2="6"></line>
                                <line x1="9" y1="12" x2="20" y2="12"></line>
                                <line x1="9" y1="18" x2="20" y2="18"></line>
                                <path d="M5 6v.01"></path>
                                <path d="M5 12v.01"></path>
                                <path d="M5 18v.01"></path>
                            </svg>
                            Inspection Tasks
                        </a>
                    </div>
                    <div t-att-class="state.activeTabName === 'forms' ? 'sf-sub-menu-item sf-sub-menu-active' : 'sf-sub-menu-item'">
                        <a t-on-click="goToForms">
                            <svg class="sf-sub-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                                <polyline points="14 2 14 8 20 8"></polyline>
                                <line x1="16" y1="13" x2="8" y2="13"></line>
                                <line x1="16" y1="17" x2="8" y2="17"></line>
                                <polyline points="10 9 9 9 8 9"></polyline>
                            </svg>
                            Inspection Forms
                        </a>
                    </div>
                    <div t-att-class="state.activeTabName === 'schedules' ? 'sf-sub-menu-item sf-sub-menu-active' : 'sf-sub-menu-item'">
                        <a t-on-click="goToSchedules">
                            <svg class="sf-sub-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                                <line x1="16" y1="2" x2="16" y2="6"></line>
                                <line x1="8" y1="2" x2="8" y2="6"></line>
                                <line x1="3" y1="10" x2="21" y2="10"></line>
                            </svg>
                            Inspection Schedules
                        </a>
                    </div>
                    <div t-att-class="state.activeTabName === 'submissions' ? 'sf-sub-menu-item sf-sub-menu-active' : 'sf-sub-menu-item'">
                        <a t-on-click="goToSubmissions">
                            <svg class="sf-sub-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                                <line x1="16" y1="2" x2="16" y2="6"></line>
                                <line x1="8" y1="2" x2="8" y2="6"></line>
                                <line x1="3" y1="10" x2="21" y2="10"></line>
                                <polyline points="9 16 11 18 15 13"></polyline>
                            </svg>
                            Inspection Submissions
                        </a>
                    </div>
                </div>
            </div>

            <!-- Issues -->
            <div t-att-class="state.activeTabName === 'issues' ? 'sf-menu-item sf-menu-active-item' : 'sf-menu-item'">
                <a class="sf-menu-link" t-on-click="goToIssues">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    Issues
                </a>
            </div>

            <!-- Work Orders -->
            <div t-att-class="state.activeTabName === 'work_orders' ? 'sf-menu-item sf-menu-active-item' : 'sf-menu-item'">
                <a class="sf-menu-link" t-on-click="goToWorkOrders">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>
                    Work Orders
                </a>
            </div>

            <!-- Inventory Group -->
            <div t-att-class="state.expandedGroups.inventory ? 'sf-menu-item sf-menu-group sf-menu-group-active' : 'sf-menu-item sf-menu-group'">
                <div class="sf-menu-group-title" t-on-click="() => this.toggleGroup('inventory')">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
                    Inventory
                    <span class="sf-menu-arrow"><t t-if="state.expandedGroups.inventory">&#9662;</t><t t-else="">&#9656;</t></span>
                </div>
                <div class="sf-sub-menu" t-if="state.expandedGroups.inventory">
                    <div class="sf-sub-menu-item">
                        <a t-on-click="goToParts">Parts</a>
                    </div>
                    <div class="sf-sub-menu-item">
                        <a t-on-click="goToUsage">Usage</a>
                    </div>
                </div>
            </div>

            <!-- Assets Group -->
            <div t-att-class="state.expandedGroups.assets ? 'sf-menu-item sf-menu-group sf-menu-group-active' : 'sf-menu-item sf-menu-group'">
                <div class="sf-menu-group-title" t-on-click="() => this.toggleGroup('assets')">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>
                    Assets
                    <span class="sf-menu-arrow"><t t-if="state.expandedGroups.assets">&#9662;</t><t t-else="">&#9656;</t></span>
                </div>
                <div class="sf-sub-menu" t-if="state.expandedGroups.assets">
                    <div class="sf-sub-menu-item">
                        <a t-on-click="goToVehicles">Vehicles</a>
                    </div>
                    <div class="sf-sub-menu-item">
                        <a t-on-click="goToDocuments">Documents</a>
                    </div>
                </div>
            </div>

            <!-- Users -->
            <div t-att-class="state.activeTabName === 'users' ? 'sf-menu-item sf-menu-active-item' : 'sf-menu-item'">
                <a class="sf-menu-link" t-on-click="goToUsers">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                    Users
                </a>
            </div>

            <!-- Billing -->
            <div t-att-class="state.activeTabName === 'billing' ? 'sf-menu-item sf-menu-active-item' : 'sf-menu-item'">
                <a class="sf-menu-link" t-on-click="goToBilling">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
                    Billing
                </a>
            </div>

            <!-- Setup Group -->
            <div t-att-class="state.expandedGroups.setup ? 'sf-menu-item sf-menu-group sf-menu-group-active' : 'sf-menu-item sf-menu-group'">
                <div class="sf-menu-group-title" t-on-click="() => this.toggleGroup('setup')">
                    <svg class="sf-side-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
                    Setup
                    <span class="sf-menu-arrow"><t t-if="state.expandedGroups.setup">&#9662;</t><t t-else="">&#9656;</t></span>
                </div>
                <div class="sf-sub-menu" t-if="state.expandedGroups.setup">
                    <div class="sf-sub-menu-item">
                        <a t-on-click="goToVehicleTypes">Vehicle Types</a>
                    </div>
                    <div class="sf-sub-menu-item">
                        <a t-on-click="goToServiceStations">Service Stations</a>
                    </div>
                    <div class="sf-sub-menu-item">
                        <a t-on-click="goToTaskCategories">Task Categories</a>
                    </div>
                    <div class="sf-sub-menu-item">
                        <a t-on-click="goToServiceTemplates">Service Templates</a>
                    </div>
                    <div class="sf-sub-menu-item">
                        <a t-on-click="goToVehicleGroups">Vehicle Groups</a>
                    </div>
                    <div class="sf-sub-menu-item">
                        <a t-on-click="goToFleetManagerAssignments">Fleet Manager Assignments</a>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <!-- Main Content -->
    <div class="sf-inspection-page">

    <!-- Header -->
    <div class="sf-hdr">
        <span class="sf-title">Inspection Submissions</span>
        <button class="sf-add-btn" t-on-click="onAdd">Add Inspection</button>
    </div>

    <!-- Navigation Tabs -->
    <div class="sf-nav-tabs">
        <button class="sf-tab" t-on-click="goToTasks">Inspection Tasks</button>
        <button class="sf-tab" t-on-click="goToForms">Inspection Forms</button>
        <button class="sf-tab" t-on-click="goToSchedules">Inspection Schedules</button>
        <button class="sf-tab sf-tab-active">Inspection Submissions</button>
    </div>

    <!-- Card Wrapper -->
    <div class="sf-card">
        <!-- Filter bar -->
        <div class="sf-fbar">
        <input class="sf-finput" type="text"
               placeholder="Filter By Keyword"
               t-att-value="state.keyword"
               t-on-input="onFilter"/>
        <select class="sf-fselect" t-on-change="onFilterStatus">
            <option value="">All Submissions</option>
            <option value="draft">Draft</option>
            <option value="in_progress">In Progress</option>
            <option value="completed">Completed</option>
        </select>
        <select class="sf-fselect" t-on-change="onFilterDays">
            <option value="7">Last 7 Days</option>
            <option value="30">Last 30 Days</option>
            <option value="90">Last 90 Days</option>
            <option value="0">All Time</option>
        </select>
        <button class="sf-morebtn" t-on-click.stop="toggleMore">&#8942;</button>
    </div>

    <!-- Loading -->
    <t t-if="state.loading">
        <div class="sf-loading">Loading&#8230;</div>
    </t>

    <!-- Content -->
    <t t-else="">

        <!-- Warning: vehicles not inspected -->
        <t t-if="state.uninspectedCount > 0">
            <div class="sf-warning">
                <span>&#9888;</span>
                <span>
                    <t t-esc="state.uninspectedCount"/>/<t t-esc="state.totalVehicles"/> vehicles have not been inspected in the last 7 days.
                    <a t-on-click.stop="onViewDetails">Click here to view details</a>
                </span>
            </div>
        </t>

        <!-- Table -->
        <div class="sf-table-wrapper">
            <table class="sf-tbl">
                <colgroup>
                    <col style="width:44px"/>
                    <col/>
                    <col/>
                    <col style="width:120px"/>
                    <col/>
                    <col style="width:120px"/>
                    <col style="width:100px"/>
                    <col style="width:52px"/>
                </colgroup>
                <thead>
                    <tr class="sf-col-row">
                        <th class="sf-th-chk"><input type="checkbox"/></th>
                        <th class="sf-th-veh">Vehicle</th>
                        <th class="sf-th-form">Form Name</th>
                        <th class="sf-th-name sf-th-date" style="cursor:pointer;" t-on-click="onSort">
                            Date
                            <t t-if="state.sortAsc"> &#8743;</t>
                            <t t-else=""> &#8744;</t>
                        </th>
                        <th class="sf-th-by">Inspection By</th>
                        <th class="sf-th-status">Status</th>
                        <th class="sf-th-issues">Issues</th>
                        <th class="sf-th-act"></th>
                    </tr>
                </thead>
                <tbody>
                    <t t-if="paged.length === 0">
                        <tr>
                            <td colspan="8">
                                <div class="sf-empty-state">
                                    <svg class="sf-empty-svg" viewBox="0 0 64 64" fill="none">
                                        <rect x="8" y="6" width="48" height="56" rx="4" stroke="#dee2e6" stroke-width="2"/>
                                        <line x1="18" y1="22" x2="46" y2="22" stroke="#dee2e6" stroke-width="2" stroke-linecap="round"/>
                                        <line x1="18" y1="31" x2="46" y2="31" stroke="#dee2e6" stroke-width="2" stroke-linecap="round"/>
                                        <line x1="18" y1="40" x2="36" y2="40" stroke="#dee2e6" stroke-width="2" stroke-linecap="round"/>
                                        <circle cx="48" cy="50" r="10" fill="#1a3a6c"/>
                                        <line x1="44" y1="50" x2="52" y2="50" stroke="white" stroke-width="2" stroke-linecap="round"/>
                                        <line x1="48" y1="46" x2="48" y2="54" stroke="white" stroke-width="2" stroke-linecap="round"/>
                                    </svg>
                                    <div class="sf-empty-title">No Submissions Yet</div>
                                    <div class="sf-empty-desc">Completed inspections submitted by drivers or inspectors will appear here.</div>
                                    <button class="sf-add-btn" t-on-click="onAdd">Add Inspection</button>
                                </div>
                            </td>
                        </tr>
                    </t>
                    <t t-foreach="paged" t-as="sub" t-key="sub.id">
                        <tr class="sf-row" t-att-class="sub.row_class" t-on-click="(ev) => this.onEdit(sub.id, ev)">
                            <td class="sf-td-chk">
                                <input type="checkbox" t-on-click.stop="() => {}"/>
                            </td>
                            <td class="sf-td-veh"><t t-esc="sub.vehicle_name || '-'"/></td>
                            <td class="sf-td-form"><t t-esc="sub.form_name || '-'"/></td>
                            <td class="sf-td-date"><t t-esc="sub.inspection_date || '-'"/></td>
                            <td class="sf-td-by"><t t-esc="sub.inspector_name || '-'"/></td>
                            <td class="sf-td-status">
                                <span class="sf-badge" t-att-class="sub.status_badge_class">
                                    <t t-esc="sub.status_display"/>
                                </span>
                            </td>
                            <td class="sf-td-issues">
                                <t t-if="sub.total_issues > 0">
                                    <span class="sf-badge sf-badge-danger"><t t-esc="sub.total_issues"/> issues</span>
                                </t>
                                <t t-else="">0</t>
                            </td>
                            <td class="sf-td-act">
                                <div class="sf-km-wrap">
                                    <button class="sf-km-btn"
                                            t-on-click.stop="(ev) => this.onKebab(sub.id, ev)">
                                        &#8942;
                                    </button>
                                    <div t-att-class="state.openId === sub.id ? 'sf-km-drop sf-km-open' : 'sf-km-drop'">
                                        <button t-on-click.stop="(ev) => this.onEdit(sub.id, ev)">View/Edit</button>
                                        <button class="sf-del-item"
                                                t-on-click.stop="(ev) => this.onDelete(sub.id, ev)">Delete</button>
                                    </div>
                                </div>
                            </td>
                        </tr>
                    </t>
                </tbody>
            </table>
        </div>

        <!-- Pagination -->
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

    </div>

    </div>

</div>`;

    setup() {
        this.orm    = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        this.state  = useState({
            showWarning: true,
            submissions:      [],
            loading:          true,
            keyword:          "",
            filterStatus:     "",
            filterDays:       "7",
            page:             1,
            pageSize:         10,
            sortAsc:          false,   // newest first by default
            openId:           null,
            uninspectedCount: 0,
            totalVehicles:    0,
            activeTabName:    'submissions',
            expandedGroups: {
                services: false,
                expenses: false,
                reminders: false,
                inspections: true,
                inventory: false,
                assets: false,
                setup: false,
            },
        });
        this._closeAll = () => { this.state.openId = null; };
        onMounted(async () => {
            document.addEventListener("click", this._closeAll);
            await this._load();
        });
        onWillUnmount(() => {
            document.removeEventListener("click", this._closeAll);
        });
    }

    async _load() {
        try {
            const [records, vehicles] = await Promise.all([
                this.orm.searchRead(
                    "simply.fleet.vehicle.inspection",
                    [],
                    ["id", "name", "vehicle_id", "inspection_template_id",
                     "inspection_date", "inspector_id", "total_issues", "state"],
                    { order: "inspection_date desc, id desc", limit: 0 }
                ),
                this.orm.searchRead(
                    "simply.fleet.vehicle",
                    [["active", "=", true]],
                    ["id", "name"],
                    { limit: 0 }
                ),
            ]);

            this.state.submissions = records.map(r => {
                let statusDisplay = 'Draft';
                let badgeClass = 'sf-badge-secondary';
                if (r.state === 'in_progress') {
                    statusDisplay = 'In Progress';
                    badgeClass = 'sf-badge-info';
                } else if (r.state === 'completed') {
                    statusDisplay = 'Completed';
                    badgeClass = 'sf-badge-success';
                }

                return {
                    ...r,
                    vehicle_name:   Array.isArray(r.vehicle_id)              ? r.vehicle_id[1]              : (r.vehicle_id || '-'),
                    form_name:      Array.isArray(r.inspection_template_id)  ? r.inspection_template_id[1]  : (r.inspection_template_id || '-'),
                    inspector_name: Array.isArray(r.inspector_id)            ? r.inspector_id[1]            : (r.inspector_id || '-'),
                    status_display: statusDisplay,
                    status_badge_class: badgeClass,
                    row_class: r.state === 'in_progress' ? 'sf-row-in-progress' : (r.state === 'completed' && r.total_issues > 0 ? 'sf-row-has-issues' : ''),
                };
            });

            // Compute uninspected vehicles (not inspected in last 7 days)
            const cutoff7 = this._dateDaysAgo(7);
            const inspectedVehIds = new Set(
                records
                    .filter(r => r.inspection_date >= cutoff7)
                    .map(r => Array.isArray(r.vehicle_id) ? r.vehicle_id[0] : r.vehicle_id)
                    .filter(Boolean)
            );
            this.state.totalVehicles    = vehicles.length;
            this.state.uninspectedCount = vehicles.filter(v => !inspectedVehIds.has(v.id)).length;

        } catch (e) { console.error("[SF Submissions]", e); }
        this.state.loading = false;
    }

    _dateDaysAgo(days) {
        const d = new Date();
        d.setDate(d.getDate() - days);
        return d.toISOString().split('T')[0];
    }

    get filtered() {
        const kw   = (this.state.keyword || "").toLowerCase().trim();
        const days = parseInt(this.state.filterDays) || 0;
        const cutoff = days > 0 ? this._dateDaysAgo(days) : null;
        let list = this.state.submissions;
        if (this.state.filterStatus) list = list.filter(r => r.state === this.state.filterStatus);
        if (cutoff)                  list = list.filter(r => r.inspection_date >= cutoff);
        if (kw)                      list = list.filter(r =>
            (r.vehicle_name   || '').toLowerCase().includes(kw) ||
            (r.form_name      || '').toLowerCase().includes(kw) ||
            (r.inspector_name || '').toLowerCase().includes(kw)
        );
        // Records are already newest-first from server; sortAsc reverses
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

    onFilter(ev)      { this.state.keyword = ev.target.value; this.state.page = 1; }
    onSort()          { this.state.sortAsc = !this.state.sortAsc; }
    onFilterStatus(ev){ this.state.filterStatus = ev.target.value; this.state.page = 1; }
    onFilterDays(ev)  { this.state.filterDays = ev.target.value; this.state.page = 1; }
    toggleMore()      {}
    onViewDetails()   {}
    gotoPage(p)       { this.state.page = Math.max(1, Math.min(p, this.totalPages)); }
    onPageSize(ev)    { this.state.pageSize = parseInt(ev.target.value) || 10; this.state.page = 1; }

    onKebab(id, ev) {
        ev.stopPropagation();
        this.state.openId = this.state.openId === id ? null : id;
    }

    toggleGroup(group) {
        this.state.expandedGroups[group] = !this.state.expandedGroups[group];
    }

    async goToDashboard() {
        this.notification.add("Dashboard is under construction.", { type: "info" });
    }
    async goToReporting() {
        this.notification.add("Reporting dashboard is under construction.", { type: "info" });
    }
    async goToDailyMileage() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_mileage_shell", name: "Daily Mileage", target: "main" });
    }
    async goToFuelLogs() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_fillup_shell", name: "Fill-ups", target: "main" });
    }
    async goToTrips() {
        this.notification.add("Trips tracking is not active in this module.", { type: "info" });
    }
    async goToTimesheet() {
        this.notification.add("Daily Timesheet tracking is not active in this module.", { type: "info" });
    }
    async goToServiceLog() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_service_shell", params: { page: "log" }, name: "Service Log", target: "main" });
    }
    async goToServiceTasks() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_service_shell", params: { page: "tasks" }, name: "Service Tasks", target: "main" });
    }
    async goToOtherExpenses() {
        this.notification.add("Other Expenses tracking is not active in this module.", { type: "info" });
    }
    async goToReminders() {
        this.notification.add("Reminders are configured inside vehicle documents.", { type: "info" });
    }

    async goToTasks() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_inspection_tasks", name: "Inspection Tasks", target: "main" });
    }
    async goToForms() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_inspection_forms", name: "Inspection Forms", target: "main" });
    }
    async goToSchedules() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_inspection_schedules", name: "Inspection Schedules", target: "main" });
    }
    async goToSubmissions() {
        await this.action.doAction({ type: "ir.actions.client", tag: "sf_inspection_submissions", name: "Inspection Submissions", target: "main" });
    }
    async goToIssues() {
        await this.action.doAction({
            type: "ir.actions.act_window",
            res_model: "simply.fleet.vehicle.inspection",
            views: [[false, "list"], [false, "form"]],
            context: { search_default_with_issues: 1 },
            target: "current",
        });
    }
    async goToWorkOrders() {
        await this.action.doAction("simply_fleet.action_simply_fleet_work_order");
    }
    async goToParts() {
        await this.action.doAction({
            type: "ir.actions.act_window",
            res_model: "product.template",
            views: [[false, "kanban"], [false, "list"], [false, "form"]],
            context: { search_default_filter_to_purchase: 1 },
            target: "current",
        });
    }
    async goToUsage() {
        await this.action.doAction({
            type: "ir.actions.act_window",
            res_model: "simply.vehicle.work.order.part.line",
            views: [[false, "list"], [false, "form"]],
            target: "current",
        });
    }
    async goToVehicles() {
        await this.action.doAction("simply_fleet.action_simply_fleet_vehicle");
    }
    async goToDocuments() {
        await this.action.doAction("simply_fleet.action_simply_fleet_document");
    }
    async goToUsers() {
        await this.action.doAction("base.action_res_users");
    }
    async goToBilling() {
        try {
            await this.action.doAction("account.action_move_out_invoice_type");
        } catch (e) {
            this.notification.add("Billing & Invoicing is managed in Odoo Accounting.", { type: "info" });
        }
    }
    async goToVehicleTypes() {
        await this.action.doAction("simply_fleet.action_simply_fleet_vehicle_type");
    }
    async goToServiceStations() {
        await this.action.doAction("simply_fleet.action_fleet_service_station");
    }
    async goToTaskCategories() {
        await this.action.doAction("simply_fleet.action_fleet_service_task_category");
    }
    async goToServiceTemplates() {
        await this.action.doAction("simply_fleet.action_fleet_service_template");
    }
    async goToVehicleGroups() {
        await this.action.doAction("simply_fleet.action_simply_fleet_vehicle_group");
    }
    async goToFleetManagerAssignments() {
        await this.action.doAction("simply_fleet.action_fleet_manager_assignment");
    }

    async onAdd() {
        await this.action.doAction({
            type: "ir.actions.act_window",
            res_model: "simply.fleet.vehicle.inspection",
            views: [[false, "form"]],
            target: "current",
        });
    }

    async onEdit(id, ev) {
        if (ev) ev.stopPropagation();
        this.state.openId = null;
        await this.action.doAction({
            type: "ir.actions.act_window",
            res_model: "simply.fleet.vehicle.inspection",
            res_id: id,
            views: [[false, "form"]],
            target: "current",
        });
    }

    async onDelete(id, ev) {
        ev.stopPropagation();
        this.state.openId = null;
        if (!confirm("Delete this inspection submission?")) return;
        try {
            await this.orm.unlink("simply.fleet.vehicle.inspection", [id]);
            this.state.submissions = this.state.submissions.filter(s => s.id !== id);
        } catch (e) {
            alert("Delete failed: " + (e.data?.message || e.message || "Error"));
        }
    }
}

registry.category("actions").add("sf_inspection_submissions", SfInspectionSubmissionsView);
