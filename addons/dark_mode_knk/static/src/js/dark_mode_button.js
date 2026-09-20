/** @odoo-module **/
import { registry } from "@web/core/registry";
import { Component, useState, onWillUpdateProps, onWillUnmount } from "@odoo/owl";
import { cookie } from "@web/core/browser/cookie";

const NIGHT_START = 19; // 7:00 PM → dark mode
const NIGHT_END   = 6;  // 6:00 AM → light mode

function isNightTime() {
    const h = new Date().getHours();
    return h >= NIGHT_START || h < NIGHT_END;
}

function msUntilNextSwitch() {
    const now  = new Date();
    const hour = now.getHours();
    const nextHour = (hour >= NIGHT_START || hour < NIGHT_END) ? NIGHT_END : NIGHT_START;
    const next = new Date();
    next.setHours(nextHour, 0, 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);
    return next - now;
}

class DarkModeSystray extends Component {
    static props = {}

    _applyTheme(scheme) {
        if (scheme === 'dark') {
            document.body.classList.add('knk_night_mode');
        } else {
            document.body.classList.remove('knk_night_mode');
        }
        this.state.color_scheme = scheme;
        cookie.set('color_scheme', scheme);
    }

    _scheduleAutoSwitch() {
        if (this._timer) clearTimeout(this._timer);
        this._timer = setTimeout(() => {
            // Auto-switch fires — override any manual choice
            this._applyTheme(isNightTime() ? 'dark' : 'light');
            this.state.manual_override = false;
            this._scheduleAutoSwitch();
        }, msUntilNextSwitch());
    }

    _onClick() {
        // Toggle opposite of current state and mark as manually overridden
        const next = this.state.color_scheme === 'dark' ? 'light' : 'dark';
        this._applyTheme(next);
        this.state.manual_override = true;
    }

    setup() {
        this.state = useState({
            color_scheme: 'light',
            manual_override: false,
        });
        this._timer = null;
        super.setup();

        // Apply time-based theme on load (ignore stale cookie)
        this._applyTheme(isNightTime() ? 'dark' : 'light');

        // Schedule automatic switch at next boundary (6 AM or 7 PM)
        this._scheduleAutoSwitch();

        onWillUpdateProps(() => {
            this._applyTheme(this.state.color_scheme);
        });

        onWillUnmount(() => {
            if (this._timer) clearTimeout(this._timer);
        });
    }
}
DarkModeSystray.template = "dark_mode_knk.SystrayItem";

export const systrayItem = {
    Component: DarkModeSystray,
    isDisplayed: () => true,
};

registry.category("systray").add("DarkModeSystrayItem", systrayItem, { sequence: 1 });
