/** @odoo-module **/
/**
 * One shared "busy" spinner for every Simply Fleet form.
 *
 * While a Simply Fleet record is being saved or deleted (create / write / unlink / web_save on a
 * simply.fleet.* model) and the call takes more than a moment, a rotating circle is shown in the
 * middle of the screen and the page is dimmed, which also stops double clicks on Save.
 * The Fill-up, Mileage and Expense forms already draw their own overlay and are left alone.
 */
import { registry } from "@web/core/registry";

const SAVE_ROUTE = /\/web\/dataset\/call_kw\/(simply\.fleet\.[\w.]+)\/(create|write|unlink|web_save)\b/;
const OWN_OVERLAY_ROOTS = "#sf_fillup_form_root, #sf_mileage_form_root, #sf_expense_form_root";
const BACKGROUND_ROUTE = /\/(longpolling|websocket|bus)\b|\/mail\/(poll|init_messaging)|service-worker/;
const SHOW_AFTER_MS = 250;
const IDLE_HIDE_MS = 2500;
const GLOBAL_SHOW_AFTER_MS = 500;
const MAX_MS = 60000;

const sfBusySpinner = {
    start(env) {
        const pending = new Set();
        let overlay = null;
        let showTimer = null;
        let guardTimer = null;

        const hide = () => {
            clearTimeout(showTimer);
            clearTimeout(guardTimer);
            showTimer = guardTimer = null;
            if (overlay) {
                overlay.remove();
                overlay = null;
            }
        };
        const show = () => {
            if (overlay || !pending.size || document.querySelector(OWN_OVERLAY_ROOTS)) {
                return;
            }
            overlay = document.createElement("div");
            overlay.className = "sf-busy-overlay";
            overlay.innerHTML = '<div class="sf-busy-spinner"></div>';
            document.body.appendChild(overlay);
            guardTimer = setTimeout(hide, MAX_MS);
        };

        /* Odoo draws its own small grey "Loading" box in the corner of the screen. On Simply Fleet
           screens the centred circle replaces it, so mark those screens (see the CSS rule). */
        const markSfScreen = () => {
            document.body.classList.toggle(
                "sf-screen-active",
                !!document.querySelector('.sf-inspection-page, [id^="sf_"][id$="_root"]') ||
                    /simply fleet/i.test(
                        (document.querySelector(".o_menu_brand") || {}).textContent || ""
                    )
            );
        };

        /* Every real server call that is in flight (background polling does not count). */
        const inflight = new Set();
        /* Whole Odoo: Odoo's corner "Loading" box is hidden everywhere, so any server call that takes
           longer than a moment shows the same centred circle (no dimming, clicks still work). */
        let globalEl = null;
        let globalTimer = null;
        const syncGlobal = () => {
            if (inflight.size) {
                if (!globalEl && !globalTimer) {
                    globalTimer = setTimeout(() => {
                        globalTimer = null;
                        if (inflight.size && !globalEl && !overlay) {
                            globalEl = document.createElement("div");
                            globalEl.className = "sf-global-spinner";
                            globalEl.innerHTML = '<div class="sf-busy-spinner"></div>';
                            document.body.appendChild(globalEl);
                        }
                    }, GLOBAL_SHOW_AFTER_MS);
                }
            } else {
                clearTimeout(globalTimer);
                globalTimer = null;
                if (globalEl) {
                    globalEl.remove();
                    globalEl = null;
                }
            }
        };
        env.bus.addEventListener("RPC:REQUEST", (ev) => {
            const { data, url } = ev.detail || {};
            if (!data) {
                return;
            }
            markSfScreen();
            if (!BACKGROUND_ROUTE.test(url || "")) {
                inflight.add(data.id);
                syncGlobal();
            }
            if (!SAVE_ROUTE.test(url || "")) {
                return;
            }
            pending.add(data.id);
            if (!showTimer && !overlay) {
                showTimer = setTimeout(() => { showTimer = null; show(); }, SHOW_AFTER_MS);
            }
        });
        env.bus.addEventListener("RPC:RESPONSE", (ev) => {
            const { data } = ev.detail || {};
            if (!data) {
                return;
            }
            inflight.delete(data.id);
            syncGlobal();
            if (pending.delete(data.id) && !pending.size) {
                hide();
            }
        });

        /* A "Loading" spinner is only meant for a page that is really loading. If one stays on
           screen while nothing is being fetched (a load that failed or never finished), hide it. */
        let idleSince = null;
        setInterval(() => {
            markSfScreen();
            const els = document.querySelectorAll(".sf-loading");
            if (!els.length || inflight.size) {
                idleSince = null;
                els.forEach((el) => el.classList.remove("sf-loading-idle"));
                return;
            }
            if (idleSince === null) {
                idleSince = Date.now();
            } else if (Date.now() - idleSince >= IDLE_HIDE_MS) {
                els.forEach((el) => el.classList.add("sf-loading-idle"));
            }
        }, 1000);
    },
};

registry.category("services").add("sf_busy_spinner", sfBusySpinner);
