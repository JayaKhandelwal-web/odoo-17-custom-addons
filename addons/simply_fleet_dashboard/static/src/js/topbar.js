/** @odoo-module */

import { Component, onWillStart, useState, useExternalListener } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const MODEL = "simply.fleet.dashboard";

export class FleetBell extends Component {
    static template = "simply_fleet_dashboard.FleetBell";

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.state = useState({ enabled: false, open: false, items: [], total: 0 });
        useExternalListener(window, "keydown", (ev) => {
            if (ev.key === "Escape") this.state.open = false;
        });
        onWillStart(() => this.load());
    }

    async load() {
        const res = await this.orm.call(MODEL, "get_bell", []);
        this.state.enabled = res.enabled;
        this.state.items = res.items;
        this.state.total = res.total || 0;
    }

    async toggle() {
        if (!this.state.open) await this.load();
        this.state.open = !this.state.open;
    }

    close() {
        this.state.open = false;
    }

    async dismiss(item, ev) {
        ev.stopPropagation();
        await this.orm.call(MODEL, "dismiss_notifications", [[item.key]]);
        this.state.items = this.state.items.filter((i) => i.key !== item.key);
        this.state.total = Math.max(0, this.state.total - 1);
    }

    open(item) {
        this.state.open = false;
        this.action.doAction(
            item.key.startsWith("mr:")
                ? "simply_fleet.action_sf_maintenance_reminders_client"
                : "simply_fleet.action_sf_vehicle_renewals_client"
        );
    }
}

export class FleetWhatsNew extends Component {
    static template = "simply_fleet_dashboard.FleetWhatsNew";

    setup() {
        this.orm = useService("orm");
        this.state = useState({ enabled: false, open: false, notes: [], unread: false });
        useExternalListener(window, "keydown", (ev) => {
            if (ev.key === "Escape") this.state.open = false;
        });
        onWillStart(async () => {
            const res = await this.orm.call(MODEL, "get_whats_new", []);
            Object.assign(this.state, res);
        });
    }

    async toggle() {
        this.state.open = !this.state.open;
        if (this.state.open && this.state.unread) {
            this.state.unread = false;
            await this.orm.call(MODEL, "mark_whats_new_seen", []);
        }
    }

    close() {
        this.state.open = false;
    }
}

registry.category("systray").add("sf_whats_new", { Component: FleetWhatsNew }, { sequence: 30 });
registry.category("systray").add("sf_bell", { Component: FleetBell }, { sequence: 29 });
