/** @odoo-module **/

import { registry } from "@web/core/registry";
import { Component, useState, onMounted, onWillUnmount } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";
import { session } from "@web/session";

const MONTHS = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];

const TABS = [
    { key: "hub", label: "Hub" },
    { key: "approvals", label: "Approvals" },
    { key: "leave_rules", label: "Leave Rules" },
    { key: "balances", label: "Balances" },
    { key: "accruals", label: "Accruals" },
    { key: "settings", label: "Settings" },
];

export class KredilyLeave extends Component {
    setup() {
        this.action = useService("action");
        this.router = useService("router");
        this.tabs = TABS;
        this.months = MONTHS;

        const uid = session.uid;
        this.avatarUrl = `/web/image/res.users/${uid}/image_128`;

        this.state = useState({
            activeTab: "hub",
            roleView: "ceo",
            companyName: session.company_display_name || "Company",
            userName: (session.name || "User").toUpperCase(),
            userRole: "CEO",
            data: {
                onLeaveToday: 0,
                pendingOrgWide: 0,
                approvedThisMonth: 0,
                totalRequests: 0,
                bulkApproveCount: 0,
                ruleCount: 8,
                cycleRange: "1 Apr → 31 Mar",
            },
            pendingRequests: [],
            hotLeaveTypes: [],
            deptData: [],
        });

        onMounted(() => document.body.classList.add("kredily-active"));
        onWillUnmount(() => document.body.classList.remove("kredily-active"));
    }

    get activeTabLabel() {
        const tab = this.tabs.find((t) => t.key === this.state.activeTab);
        return tab ? tab.label : "";
    }

    setTab(key) {
        this.state.activeTab = key;
    }

    setRoleView(view) {
        this.state.roleView = view;
    }

    openDirectory() {
        this.router.pushState({ kd_view: "directory" });
        this.action.doAction("kredily.action_kredily_directory");
    }

    openPayroll() {
        this.router.pushState({ kd_view: "dashboard" });
        this.action.doAction("kredily.action_kredily_dashboard");
    }

    openLeaveRulesEdit() {
        this.state.activeTab = "leave_rules";
    }
}

KredilyLeave.template = "kredily.LeaveDashboard";

registry.category("actions").add("kredily_leave", KredilyLeave);
