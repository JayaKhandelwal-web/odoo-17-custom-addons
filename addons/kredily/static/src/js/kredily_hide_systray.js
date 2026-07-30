/** @odoo-module **/

import { registry } from "@web/core/registry";

const HIDDEN_SYSTRAY_KEYS = [
    "web.user_menu",
    "mail.messaging_menu",
    "mail.activity_menu",
    "DarkModeSystrayItem",
    "reminder_menu",
    "hr_attendance.attendance_menu",
];

const systray = registry.category("systray");

function hideSystrayItems() {
    for (const key of HIDDEN_SYSTRAY_KEYS) {
        if (systray.contains(key)) {
            systray.remove(key);
        }
    }
}

hideSystrayItems();
systray.addEventListener("UPDATE", hideSystrayItems);
