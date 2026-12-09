/** @odoo-module **/
import { Component, useState, onWillStart } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";

// Performance (PMS 2.0) entry screen. Shows the original Kredily notice until the add-on is enabled.
export class KredilyPerformance extends Component {
    static template = "kredily.Performance";
    static props = { "*": true };

    setup() {
        this.orm = useService("orm");
        this.state = useState({ loading: true, enabled: false, error: "" });
        onWillStart(async () => {
            try {
                const res = await this.orm.call("kredily.performance", "status", []);
                this.state.enabled = !!res.enabled;
            } catch (e) {
                this.state.error = "Failed to load performance data.";
            }
            this.state.loading = false;
        });
    }
}
