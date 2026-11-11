/** @odoo-module **/

import { registry } from "@web/core/registry";
import { Component, useState, onWillStart, onMounted, onWillUnmount } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";
import { session } from "@web/session";

// Kredily is split across separate ir.actions.client (Home/Dashboard/
// Directory) that navigate via doAction, so the URL hash needs its own
// kd_view marker to let browser back/forward move between them.
const KD_ACTION_BY_VIEW = {
    home: 'kredily.action_kredily_home',
    dashboard: 'kredily.action_kredily_dashboard',
    directory: 'kredily.action_kredily_directory',
    leave: 'kredily.action_kredily_leave',
};

export class KredilyHome extends Component {
    setup() {
        this.rpc = useService("rpc");
        this.action = useService("action");
        this.router = useService("router");
        const uid = session.uid;
        this.avatarUrl = `/web/image/res.users/${uid}/image_128`;
        const now = new Date();

        this.state = useState({
            userName: session.name || "User",
            companyName: session.company_display_name || "Company",
            todayLabel: this._formatDate(now),
            year: now.getFullYear(),
            notActivated: 0,
            onboarded: 0,
            invalidEmail: 0,
            customerId: "91615",
            planType: "Enterprise Plan",
            validTill: "26 May 2027",
            accountManager: {
                name: "Kiranmai K",
                phone: "080 470 92711",
                email: "support@kredily.com",
            },
            referralLink: "http://app.kredily.com/q/?short_key=KBU1CT",
            apps: [
                { key: "setup", label: "Setup Wizard", icon: "fa-calendar-check-o", color: "#7c3aed", bg: "#f3e8ff" },
                { key: "attendance", label: "Attendance", icon: "fa-calendar", color: "#2563eb", bg: "#dbeafe" },
                { key: "leave", label: "Leave", icon: "fa-umbrella", color: "#a21caf", bg: "#fae8ff" },
                { key: "payroll", label: "Payroll", icon: "fa-money", color: "#7c3aed", bg: "#f3e8ff" },
                { key: "directory", label: "Directory", icon: "fa-address-book", color: "#ca8a04", bg: "#fef9c3" },
                { key: "konnect", label: "Konnect", icon: "fa-users", color: "#ea580c", bg: "#ffedd5" },
                { key: "id_card", label: "ID & Visiting Card", icon: "fa-id-card-o", color: "#0891b2", bg: "#cffafe" },
                { key: "letter_ai", label: "Letter AI", icon: "fa-file-text-o", color: "#475569", bg: "#f1f5f9" },
                { key: "insurance", label: "Insurance Management", icon: "fa-shield", color: "#0284c7", bg: "#dbeafe", isNew: true },
                { key: "pms", label: "PMS", icon: "fa-tachometer", color: "#16a34a", bg: "#dcfce7" },
                { key: "expense", label: "Expense", icon: "fa-credit-card", color: "#7c3aed", bg: "#f3e8ff" },
                { key: "support", label: "Support", icon: "fa-headphones", color: "#0891b2", bg: "#cffafe" },
            ],
        });

        onWillStart(async () => {
            await this.loadStats();
        });

        onMounted(() => {
            document.body.classList.add('kredily-force-fullscreen');
        });

        onWillUnmount(() => {
            document.body.classList.remove('kredily-force-fullscreen');
        });

        this.router.replaceState({ kd_view: 'home' });
        this._onKdPopState = () => {
            const target = this.router.current.hash.kd_view;
            if (target && target !== 'home' && KD_ACTION_BY_VIEW[target]) {
                this.action.doAction(KD_ACTION_BY_VIEW[target]);
            }
        };
        onMounted(() => {
            window.addEventListener('popstate', this._onKdPopState);
        });
        onWillUnmount(() => {
            window.removeEventListener('popstate', this._onKdPopState);
        });
    }

    _formatDate(d) {
        const days = ["SUN","MON","TUE","WED","THU","FRI","SAT"];
        const months = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
        return `${days[d.getDay()]} ${d.getDate()}, ${months[d.getMonth()]} ${d.getFullYear()}`;
    }

    async loadStats() {
        try {
            const res = await this.rpc('/kredily/directory/data', { search: '', filters: {}, page: 1, per_page: 1 });
            this.state.onboarded = res.total || 0;
        } catch (e) {
            console.error('Error loading home stats:', e);
        }
    }

    onAppClick(key) {
        if (key === 'directory') {
            this.openDirectory();
        } else if (key === 'payroll') {
            this.openPayroll();
        } else if (key === 'leave') {
            this.openLeave();
        }
    }

    openDirectory() {
        this.router.pushState({ kd_view: 'directory' });
        this.action.doAction('kredily.action_kredily_directory');
    }

    openPayroll() {
        this.router.pushState({ kd_view: 'dashboard' });
        this.action.doAction('kredily.action_kredily_dashboard');
    }

    openLeave() {
        this.router.pushState({ kd_view: 'leave' });
        this.action.doAction('kredily.action_kredily_leave');
    }

}

KredilyHome.template = "kredily.Home";

registry.category("actions").add("kredily_home", KredilyHome);
