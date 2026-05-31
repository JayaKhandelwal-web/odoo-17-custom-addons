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
            activeTab:  "all",   // "all" | "bus" | "car"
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
        const q   = (this.state.searchText || "").toLowerCase().trim();
        const tab = this.state.activeTab;
        let list  = this.state.vehicles;

        if (tab === "bus") list = list.filter(v => (v.logbook_type || "").toLowerCase() === "bus");
        if (tab === "car") list = list.filter(v => (v.logbook_type || "").toLowerCase() !== "bus");
        if (q)             list = list.filter(v => v.name.toLowerCase().includes(q));
        return list;
    }

    isBus(v) { return (v.logbook_type || "").toLowerCase() === "bus"; }

    onSearch(ev) { this.state.searchText = ev.target.value; }
    setTab(tab)  { this.state.activeTab  = tab; }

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

    newEntry(vehicleId) {
        this.action.doAction({
            name:      "New Logbook Entry",
            type:      "ir.actions.act_window",
            res_model: "transport.logbook.entry",
            view_mode: "form",
            views:     [[false, "form"]],
            target:    "new",
            context:   { default_vehicle_id: vehicleId },
        });
    }
}

registry.category("actions").add(
    "transport_logbook.vehicle_dashboard",
    VehicleDashboard
);
