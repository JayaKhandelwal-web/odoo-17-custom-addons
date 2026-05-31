/** @odoo-module **/

import { Component, useState, onWillStart } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

class VehicleDashboard extends Component {
    static template = "transport_logbook.VehicleDashboard";
    static props = ["*"];

    setup() {
        this.orm    = useService("orm");
        this.action = useService("action");

        this.state = useState({
            loading:    true,
            summary:    {},
            vehicles:   [],
            searchText: "",
        });

        onWillStart(async () => {
            await this._loadData();
        });
    }

    async _loadData() {
        const data = await this.orm.call(
            "simply.fleet.vehicle",
            "get_dashboard_data",
            []
        );
        this.state.summary  = data.summary;
        this.state.vehicles = data.vehicles;
        this.state.loading  = false;
    }

    get filteredVehicles() {
        const q = (this.state.searchText || "").toLowerCase().trim();
        if (!q) return this.state.vehicles;
        return this.state.vehicles.filter(v => v.name.toLowerCase().includes(q));
    }

    onSearch(ev) {
        this.state.searchText = ev.target.value;
    }

    viewLogbook(vehicleId, vehicleName) {
        this.action.doAction({
            name:      `Logbook — ${vehicleName}`,
            type:      "ir.actions.act_window",
            res_model: "transport.logbook.entry",
            view_mode: "tree,form",
            views:     [[false, "tree"], [false, "form"]],
            domain:    [["vehicle_id", "=", vehicleId]],
            context:   { search_default_vehicle_id: vehicleId },
        });
    }

    formatDistance(val) {
        if (val >= 1000) {
            return (val / 1000).toFixed(1) + " K km";
        }
        return val + " km";
    }
}

registry.category("actions").add(
    "transport_logbook.vehicle_dashboard",
    VehicleDashboard
);
