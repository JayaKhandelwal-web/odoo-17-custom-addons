/** @odoo-module **/

import { Component, useState } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

class AdvancedPayrollSettings extends Component {
    setup() {
        this.orm = useService("orm");
        this.state = useState({
            pay_cycle: "1",
            leave_cycle: "1",
            payout_date: "7",
            doj_date: "15",
            decimal_value: false,
            wage_esi: false,
            enable_da: false,
            showModal: false
        });
    }

    toggleState(field) {
        this.state[field] = !this.state[field];
    }

    async onSave() {
        // Just show success modal, you can add ORM calls here
        this.state.showModal = true;
    }

    closeModal() {
        this.state.showModal = false;
    }
}

AdvancedPayrollSettings.template = "advanced_payroll_settings.Dashboard";

registry.category("actions").add("advanced_payroll_settings.dashboard", AdvancedPayrollSettings);
