/** @odoo-module **/
/**
 * Simply Fleet always renders in its light theme (the original SF app has no
 * dark mode). dark_mode_knk switches dark by adding `knk_night_mode` to <body>
 * and writing cookie `color_scheme` (the cookie makes the *next* page load
 * serve Odoo core's `web.assets_web_dark` bundle). Other apps must keep that
 * behaviour, so this guard only neutralises it while an SF screen is active:
 *
 *   - on SF: strip `knk_night_mode` the moment it is (re)added, force the
 *     cookie to `light`, hide the toggle (body.sf-force-light, see
 *     sf_force_light.css) and, if the core dark bundle is already loaded,
 *     reload once so the light bundle is served;
 *   - off SF: restore the user's choice (class + cookie) if one was suppressed.
 *
 * The 7PM/6AM auto-switch keeps running inside dark_mode_knk; while on SF its
 * class changes are stripped, and we mirror its boundary to know what to
 * restore when the user leaves SF.
 */
import { cookie } from "@web/core/browser/cookie";

const DARK = "knk_night_mode";
const FORCE = "sf-force-light";
const NIGHT_START = 19;
const NIGHT_END = 6;
const RELOAD_KEY = "sf_force_light_reload_ts";

const SF_SELECTORS = [
    ".sf-inspection-container",
    ".sf-inspection-page",
    "#sf_groups_shell_root",
    ".sf_dashboard",
    '.o_menu_sections [data-menu-xmlid^="simply_fleet"]',
    '[id^="sf_"][id$="_root"]',
].join(",");

let wantDark = false; // user's dark choice remembered while SF is active
let engaged = false; // true while SF is forcing light
let rafPending = false;
let timer = null;

function isNight() {
    const h = new Date().getHours();
    return h >= NIGHT_START || h < NIGHT_END;
}

function isSF() {
    const body = document.body;
    if (!body) {
        return false;
    }
    if (body.classList.contains("sf-on-simply-fleet")) {
        return true;
    }
    if (window.location.href.indexOf("simply.fleet") !== -1) {
        return true;
    }
    return !!document.querySelector(SF_SELECTORS);
}

function scheduleBoundary() {
    if (timer) {
        clearTimeout(timer);
    }
    const now = new Date();
    const next = new Date();
    next.setHours(isNight() ? NIGHT_END : NIGHT_START, 0, 1, 0);
    if (next <= now) {
        next.setDate(next.getDate() + 1);
    }
    timer = setTimeout(() => {
        // dark_mode_knk overrides any manual choice at the boundary; mirror it.
        wantDark = isNight();
        scheduleBoundary();
        sync();
    }, next - now);
}

function darkBundleLoaded() {
    return !!document.querySelector('link[href*="web.assets_web_dark"]');
}

function reloadForLightBundle() {
    try {
        const last = parseInt(sessionStorage.getItem(RELOAD_KEY) || "0", 10);
        if (Date.now() - last < 30000) {
            return;
        }
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    } catch (e) {
        return;
    }
    cookie.set("color_scheme", "light");
    window.location.reload();
}

function sync() {
    const body = document.body;
    if (!body) {
        return;
    }
    if (isSF()) {
        if (!body.classList.contains(FORCE)) {
            body.classList.add(FORCE);
        }
        if (body.classList.contains(DARK)) {
            wantDark = true;
            body.classList.remove(DARK);
        } else if (!engaged) {
            wantDark = false;
        }
        if (!engaged) {
            engaged = true;
            if (darkBundleLoaded()) {
                reloadForLightBundle();
            }
        }
        if (cookie.get("color_scheme") !== "light") {
            cookie.set("color_scheme", "light");
        }
    } else {
        if (body.classList.contains(FORCE)) {
            body.classList.remove(FORCE);
        }
        if (engaged) {
            engaged = false;
            if (wantDark) {
                body.classList.add(DARK);
            }
            cookie.set("color_scheme", wantDark ? "dark" : "light");
        }
    }
}

function scheduleSync() {
    if (rafPending) {
        return;
    }
    rafPending = true;
    requestAnimationFrame(() => {
        rafPending = false;
        sync();
    });
}

function start() {
    // Class changes: handled synchronously (microtask) so no dark frame paints.
    new MutationObserver(sync).observe(document.body, {
        attributes: true,
        attributeFilter: ["class"],
    });
    // Structure changes (SPA navigation, menu change): throttled per frame.
    new MutationObserver(scheduleSync).observe(document.body, {
        childList: true,
        subtree: true,
    });
    window.addEventListener("hashchange", scheduleSync);
    window.addEventListener("popstate", scheduleSync);
    scheduleBoundary();
    sync();
}

if (document.body) {
    start();
} else {
    document.addEventListener("DOMContentLoaded", start);
}
