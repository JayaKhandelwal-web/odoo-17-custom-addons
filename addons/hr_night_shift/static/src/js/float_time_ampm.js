/** @odoo-module **/
import { _t } from "@web/core/l10n/translation";
import { registry } from "@web/core/registry";
import { standardFieldProps } from "@web/views/fields/standard_field_props";
import { Component, useRef, onMounted, onPatched } from "@odoo/owl";

function floatToAmPm(value) {
    const v = (value === false || value === undefined || value === null) ? 0 : value;
    const normalized = v % 24;
    const totalMinutes = Math.round(Math.abs(normalized) * 60);
    const hours24 = Math.floor(totalMinutes / 60) % 24;
    const minutes = totalMinutes % 60;
    const period = hours24 >= 12 ? "PM" : "AM";
    const h12 = hours24 % 12 || 12;
    return { h12, minutes, period };
}

function amPmToFloat(h12, minutes, period, nextDay) {
    let hours = h12;
    if (period === "PM" && h12 !== 12) hours = h12 + 12;
    if (period === "AM" && h12 === 12) hours = 0;
    if (nextDay) hours += 24;
    return hours + minutes / 60;
}

function parseInput(str) {
    if (!str) return null;
    const match = str.trim().match(/^(\d{1,2})(?::(\d{2}))?$/);
    if (!match) return null;
    return {
        h12: Math.min(12, Math.max(1, parseInt(match[1], 10))),
        minutes: Math.min(59, parseInt(match[2] || "0", 10)),
    };
}

function toDisplayStr(floatVal) {
    const { h12, minutes } = floatToAmPm(floatVal);
    return `${h12}:${String(minutes).padStart(2, "0")}`;
}

export class FloatTimeAmPmField extends Component {
    static template = "hr_night_shift.FloatTimeAmPmField";
    static props = {
        ...standardFieldProps,
        placeholder: { type: String, optional: true },
    };

    setup() {
        this.inputRef = useRef("timeInput");
        // Tracks the last value WE saved — so onPatched won't reset the input
        // after our own AM/PM click causes a re-render.
        this._ourValue = null;

        onMounted(() => {
            this._ourValue = this.rawValue;
            if (this.inputRef.el) {
                this.inputRef.el.value = toDisplayStr(this.rawValue);
            }
        });

        onPatched(() => {
            // Only overwrite the input if the value changed from OUTSIDE
            // (e.g. user navigated to another record, server onchange, etc.)
            if (this.rawValue !== this._ourValue && this.inputRef.el) {
                this._ourValue = this.rawValue;
                this.inputRef.el.value = toDisplayStr(this.rawValue);
            }
        });
    }

    get rawValue() {
        const v = this.props.record.data[this.props.name];
        return (v === false || v === undefined || v === null) ? 0 : v;
    }

    get isNextDay() { return this.rawValue >= 24; }
    get period() { return floatToAmPm(this.rawValue).period; }

    get formattedValue() {
        const { h12, minutes, period } = floatToAmPm(this.rawValue);
        return `${h12}:${String(minutes).padStart(2, "0")} ${period}`;
    }

    _readInput() {
        const el = this.inputRef.el;
        if (el) {
            const parsed = parseInput(el.value);
            if (parsed) return parsed;
        }
        return floatToAmPm(this.rawValue);
    }

    async setPeriod(newPeriod) {
        const { h12, minutes } = this._readInput();
        const newFloat = amPmToFloat(h12, minutes, newPeriod, this.isNextDay);
        this._ourValue = newFloat;   // mark before update to block onPatched reset
        await this.props.record.update({ [this.props.name]: newFloat });
    }

    async toggleNextDay() {
        const { h12, minutes } = this._readInput();
        const newFloat = amPmToFloat(h12, minutes, this.period, !this.isNextDay);
        this._ourValue = newFloat;
        await this.props.record.update({ [this.props.name]: newFloat });
    }

    async onInputChange(ev) {
        const parsed = parseInput(ev.target.value);
        if (!parsed) {
            ev.target.value = toDisplayStr(this.rawValue);
            return;
        }
        const newFloat = amPmToFloat(parsed.h12, parsed.minutes, this.period, this.isNextDay);
        this._ourValue = newFloat;
        await this.props.record.update({ [this.props.name]: newFloat });
    }
}

registry.category("fields").add("float_time_ampm", {
    component: FloatTimeAmPmField,
    displayName: _t("Time (AM/PM)"),
    supportedTypes: ["float"],
    isEmpty: () => false,
    extractProps: ({ attrs }) => ({ placeholder: attrs.placeholder }),
});
