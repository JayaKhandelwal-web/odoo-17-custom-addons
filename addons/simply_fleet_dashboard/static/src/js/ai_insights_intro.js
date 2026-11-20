/** @odoo-module */

import { Component } from "@odoo/owl";
import { useAiModal } from "./ai_insights_utils";

/** One-time "Introducing AI Insights" modal (desktop only; the parent decides when to show it). */
export class AiIntroModal extends Component {
    static template = "simply_fleet_dashboard.AiIntroModal";
    static props = ["frequency", "canManage", "onGotIt", "onAdjust"];

    setup() {
        // Escape counts as "Got it".
        useAiModal(() => this.props.onGotIt());
    }

    get frequencyText() {
        return { daily: "daily", weekly: "weekly", monthly: "monthly" }[this.props.frequency] || "weekly";
    }
}
