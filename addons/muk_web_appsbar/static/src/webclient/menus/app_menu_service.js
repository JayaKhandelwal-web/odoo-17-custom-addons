/** @odoo-module **/

import { registry } from "@web/core/registry";

export const appMenuService = {
    dependencies: ["menu"],
    async start(env, { menu }) {
        return {
        	getCurrentApp () {
        		return menu.getCurrentApp();
        	},
        	getAppsMenuItems() {
        		return [];
            },
        };
    },
};

registry.category("services").add("app_menu", appMenuService);
