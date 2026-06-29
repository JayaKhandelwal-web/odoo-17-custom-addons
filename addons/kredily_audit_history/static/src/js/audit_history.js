/** @odoo-module **/

import { Component, onWillStart, useState } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

class AuditHistoryAction extends Component {
    static template = "kredily_audit_history.AuditHistoryTemplate";

    setup() {
        this.orm = useService("orm");
        this.state = useState({ records: [], search: "" });

        onWillStart(async () => {
            const raw = await this.orm.searchRead(
                "payroll.audit.history",
                [],
                ["schedule_on", "request_type", "status", "outcome_pass", "outcome_fail", "actioned_by"],
                { order: "schedule_on desc" }
            );
            this.state.records = raw;
        });
    }

    get filteredRecords() {
        const q = this.state.search.toLowerCase();
        if (!q) return this.state.records;
        return this.state.records.filter(r =>
            (r.request_type || "").toLowerCase().includes(q) ||
            (r.actioned_by || "").toLowerCase().includes(q) ||
            (r.status || "").toLowerCase().includes(q)
        );
    }

    onSearchInput(ev) {
        this.state.search = ev.target.value;
    }

    formatDate(dtStr) {
        if (!dtStr) return "";
        const d = new Date(dtStr);
        const months = ["Jan","Feb","Mar","Apr","May","June","July","Aug","Sept","Oct","Nov","Dec"];
        const month = months[d.getMonth()];
        const day = d.getDate();
        const year = d.getFullYear();
        let hours = d.getHours();
        const mins = String(d.getMinutes()).padStart(2, "0");
        const ampm = hours >= 12 ? "p.m." : "a.m.";
        hours = hours % 12 || 12;
        return `${month} ${day}, ${year}, ${hours}:${mins} ${ampm}`;
    }

    isLink(name) {
        return name === "Jaya Khandelwal";
    }
}

registry.category("actions").add("kredily_audit_history_action", AuditHistoryAction);
