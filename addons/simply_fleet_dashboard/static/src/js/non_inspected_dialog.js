/** @odoo-module */

import { Component } from "@odoo/owl";
import { Dialog } from "@web/core/dialog/dialog";

export class NonInspectedDialog extends Component {
    static template = "simply_fleet_dashboard.NonInspectedDialog";
    static components = { Dialog };
    static props = ["rows", "close"];
}
