/** @odoo-module */

import { onMounted, onWillUnmount, useExternalListener, useRef } from "@odoo/owl";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const SEVERITIES = ["critical", "warning", "info"];

export const MODULE_LABELS = {
    work_orders: "Work Orders",
    reminders: "Reminders",
    inspections: "Inspections",
    data_health: "Data Health",
};

export const FREQUENCIES = [
    { key: "daily", label: "Daily", runs: "Daily ≈ 30 runs/month" },
    { key: "weekly", label: "Weekly", runs: "Weekly ≈ 4 runs/month" },
    { key: "monthly", label: "Monthly", runs: "Monthly ≈ 1 run/month" },
];

export function normSeverity(sev) {
    return SEVERITIES.includes(sev) ? sev : "info";
}

export function moduleLabel(key) {
    return MODULE_LABELS[key] || key || "";
}

/** "Last run ..." text from the settings dict returned by the server. */
export function lastRunText(settings) {
    if (!settings || !settings.has_run || settings.last_run_days === null || settings.last_run_days === undefined) {
        return "Not run yet";
    }
    const n = settings.last_run_days;
    if (n <= 0) {
        return "Last run today";
    }
    return n === 1 ? "Last run 1 day ago" : `Last run ${n} days ago`;
}

export function subtitleText(settings) {
    if (!settings) {
        return "";
    }
    const when = lastRunText(settings);
    if (!settings.is_active) {
        return `${when} · Paused`;
    }
    const freq = { daily: "daily", weekly: "weekly", monthly: "monthly" }[settings.frequency] || "weekly";
    return `${when} · Runs ${freq}`;
}

function isNumericType(type) {
    return type === "number" || type === "money" || type === "multiplier";
}

export function isRightAligned(col) {
    return isNumericType(col && col.type);
}

/** Format one data-modal cell according to its column type. */
export function formatCell(value, col, currency) {
    if (value === null || value === undefined || value === "" || value === false) {
        return "—";
    }
    const type = (col && col.type) || "text";
    if (type === "date") {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
        if (m) {
            return `${parseInt(m[3], 10)} ${MONTHS[parseInt(m[2], 10) - 1]} ${m[1]}`;
        }
        return String(value);
    }
    if (type === "money") {
        const n = Number(value);
        if (Number.isNaN(n)) {
            return String(value);
        }
        const symbol = (currency && currency.symbol) || "";
        const num = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
        return currency && currency.position === "after" ? `${num} ${symbol}`.trim() : `${symbol}${num}`;
    }
    if (type === "multiplier") {
        return `${value}×`;
    }
    return String(value);
}

// Mounted AI modals, oldest first; only the last one reacts to Escape.
const modalStack = [];

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Modal behaviour shared by the AI Insights data modal, settings dialog and
 * intro modal: Escape closes, focus moves in on open and returns to the
 * opener on close, Tab is kept inside the dialog.
 * Call inside setup(); `close` is invoked on Escape.
 */
export function useAiModal(close) {
    const ref = useRef("aiModal");
    const token = {};
    const opener = document.activeElement;
    useExternalListener(
        window,
        "keydown",
        (ev) => {
            if (ev.key === "Escape") {
                if (modalStack[modalStack.length - 1] !== token) {
                    return;
                }
                ev.preventDefault();
                ev.stopImmediatePropagation();
                close();
            } else if (ev.key === "Tab" && ref.el) {
                const items = [...ref.el.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
                if (!items.length) {
                    return;
                }
                const first = items[0];
                const last = items[items.length - 1];
                if (!ref.el.contains(document.activeElement)) {
                    ev.preventDefault();
                    first.focus();
                } else if (ev.shiftKey && document.activeElement === first) {
                    ev.preventDefault();
                    last.focus();
                } else if (!ev.shiftKey && document.activeElement === last) {
                    ev.preventDefault();
                    first.focus();
                }
            }
        },
        { capture: true }
    );
    onMounted(() => {
        modalStack.push(token);
        if (ref.el) {
            const target = ref.el.querySelector("[data-ai-autofocus]") || ref.el;
            target.focus();
        }
    });
    onWillUnmount(() => {
        const i = modalStack.indexOf(token);
        if (i !== -1) {
            modalStack.splice(i, 1);
        }
        // The opener may be gone (e.g. the intro modal that triggered "Adjust settings"):
        // fall back to the panel gear button instead of <body>.
        const usable = opener && opener !== document.body && opener.isConnected;
        const target = usable ? opener : document.querySelector(".sf_ai_gear");
        if (target && typeof target.focus === "function") {
            target.focus();
        }
    });
}
