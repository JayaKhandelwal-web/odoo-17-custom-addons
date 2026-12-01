/** @odoo-module */

import { Component, onMounted, useEffect, useState } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";
import { parseNarrative } from "./ai_insights_narrative";
import {
    FREQUENCIES,
    SEVERITIES,
    formatCell,
    isRightAligned,
    moduleLabel,
    normSeverity,
    subtitleText,
    useAiModal,
} from "./ai_insights_utils";

const SEVERITY_LABELS = { critical: "Critical", warning: "Warning", info: "Info" };

/* ── View data modal ──────────────────────────────────────────── */
export class AiDataModal extends Component {
    static template = "simply_fleet_dashboard.AiDataModal";
    static props = ["insight", "currency", "onClose"];

    setup() {
        useAiModal(() => this.props.onClose());
    }

    get columns() {
        const sd = this.props.insight.supporting_data || {};
        return sd.columns || [];
    }

    get rows() {
        const sd = this.props.insight.supporting_data || {};
        return sd.rows || [];
    }

    cell(row, col) {
        return formatCell(row[col.key], col, this.props.currency);
    }

    isRight(col) {
        return isRightAligned(col);
    }
}

/* ── Settings dialog ──────────────────────────────────────────── */
export class AiSettingsDialog extends Component {
    static template = "simply_fleet_dashboard.AiSettingsDialog";
    static props = ["settings", "onSave", "onClose"];

    setup() {
        const s = this.props.settings || {};
        this.frequencies = FREQUENCIES;
        this.state = useState({
            isActive: s.is_active !== false,
            frequency: ["daily", "weekly", "monthly"].includes(s.frequency) ? s.frequency : "weekly",
            saving: false,
        });
        useAiModal(() => this.cancel());
    }

    get pausedInfo() {
        const s = this.props.settings || {};
        if (s.is_active === false) {
            // Already paused on the server: show stored values only, never the viewer.
            return { name: s.paused_by_name || "", date: s.paused_at_label || "" };
        }
        // Unsaved toggle: it will be recorded as the current user, today.
        return { name: s.current_user_name || "", date: s.today_label || "" };
    }

    get runsText() {
        const f = this.frequencies.find((x) => x.key === this.state.frequency);
        return f ? f.runs : "";
    }

    setActive(ev) {
        this.state.isActive = ev.target.checked;
    }

    setFrequency(key) {
        if (this.state.isActive) {
            this.state.frequency = key;
        }
    }

    cancel() {
        if (!this.state.saving) {
            this.props.onClose();
        }
    }

    async save() {
        if (this.state.saving) {
            return;
        }
        this.state.saving = true;
        let ok = false;
        try {
            ok = await this.props.onSave(this.state.isActive, this.state.frequency);
        } finally {
            this.state.saving = false;
        }
        if (ok) {
            this.props.onClose();
        }
    }
}

/* ── Panel ────────────────────────────────────────────────────── */
export class AiInsightsPanel extends Component {
    static template = "simply_fleet_dashboard.AiInsightsPanel";
    static components = { AiDataModal, AiSettingsDialog };
    static props = ["store", "ui", "load", "reload", "onClose"];

    setup() {
        this.action = useService("action");
        this.orm = useService("orm");
        this.notification = useService("notification");
        this.state = useState({
            expanded: {},
            dataInsight: null,
            showSettings: false,
            resuming: false,
        });
        this._blocksCache = new Map();
        // Sit directly under the Odoo top bar (CSS overrides to 0 on mobile).
        const root = document.querySelector(".sf_dashboard");
        const top = root ? Math.max(root.getBoundingClientRect().top, 0) : 46;
        this.panelStyle = `--sf-ai-top: ${top}px`;

        onMounted(() => this.props.load());
        // "Adjust settings" from the intro modal asks us to open the dialog
        // as soon as the settings are available.
        useEffect(
            () => {
                if (this.props.ui.openSettings && this.props.store.loaded) {
                    this.props.ui.openSettings = false;
                    if (this.settings.can_manage) {
                        this.state.showSettings = true;
                    }
                }
            },
            () => [this.props.ui.openSettings, this.props.store.loaded]
        );
    }

    get store() {
        return this.props.store;
    }

    get data() {
        return this.store.data || {};
    }

    get settings() {
        return this.data.settings || {};
    }

    get currency() {
        return this.data.currency || {};
    }

    get insights() {
        return this.data.insights || [];
    }

    get count() {
        return this.store.loaded ? this.insights.length : 0;
    }

    get isLoading() {
        return this.store.loading || (!this.store.loaded && !this.store.error);
    }

    get showGear() {
        return this.store.loaded && !!this.settings.can_manage;
    }

    get subtitle() {
        return this.store.loaded ? subtitleText(this.settings) : "";
    }

    get isPaused() {
        return this.store.loaded && this.settings.is_active === false;
    }

    get groups() {
        // Server order is kept inside each group (never re-sorted).
        const out = [];
        for (const sev of SEVERITIES) {
            const items = this.insights.filter((i) => normSeverity(i.severity) === sev);
            if (items.length) {
                out.push({ sev, label: SEVERITY_LABELS[sev], items });
            }
        }
        return out;
    }

    moduleLabel(key) {
        return moduleLabel(key);
    }

    blocks(ins) {
        const key = `${ins.id}|${ins.narrative}`;
        let b = this._blocksCache.get(key);
        if (!b) {
            b = parseNarrative(ins.narrative);
            this._blocksCache.set(key, b);
        }
        return b;
    }

    hasData(ins) {
        if (ins.action) {
            return true;
        }
        const sd = ins.supporting_data;
        return !!(sd && sd.rows && sd.rows.length);
    }

    isExpanded(ins) {
        return !!this.state.expanded[ins.id];
    }

    toggleExpand(ins) {
        this.state.expanded[ins.id] = !this.state.expanded[ins.id];
    }

    viewData(ins) {
        if (ins.action) {
            this.props.onClose();
            this.action.doAction(ins.action);
            return;
        }
        this.state.dataInsight = ins;
    }

    closeData() {
        this.state.dataInsight = null;
    }

    openSettings() {
        this.state.showSettings = true;
    }

    closeSettings() {
        this.state.showSettings = false;
    }

    /** Returns true when saved. Reloads the panel when insights stay active. */
    async saveSettings(isActive, frequency) {
        let settings;
        try {
            settings = await this.orm.call("simply.fleet.dashboard", "save_insight_settings", [
                isActive,
                frequency,
            ]);
        } catch {
            this.notification.add("Could not save AI Insights settings. Please try again.", { type: "danger" });
            return false;
        }
        if (this.store.data) {
            this.store.data.settings = settings;
        }
        this.notification.add("Insights settings saved", { type: "success" });
        if (settings && settings.is_active) {
            this.props.reload();
        }
        return true;
    }

    async resume() {
        if (this.state.resuming) {
            return;
        }
        this.state.resuming = true;
        try {
            await this.saveSettings(true, this.settings.frequency || "weekly");
        } finally {
            this.state.resuming = false;
        }
    }
}
