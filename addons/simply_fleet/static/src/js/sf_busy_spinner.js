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
const SHOW_AFTER_MS = 250;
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

        env.bus.addEventListener("RPC:REQUEST", (ev) => {
            const { data, url } = ev.detail || {};
            if (!data || !SAVE_ROUTE.test(url || "")) {
                return;
            }
            pending.add(data.id);
            if (!showTimer && !overlay) {
                showTimer = setTimeout(() => { showTimer = null; show(); }, SHOW_AFTER_MS);
            }
        });
        env.bus.addEventListener("RPC:RESPONSE", (ev) => {
            const { data } = ev.detail || {};
            if (data && pending.delete(data.id) && !pending.size) {
                hide();
            }
        });
    },
};

registry.category("services").add("sf_busy_spinner", sfBusySpinner);
