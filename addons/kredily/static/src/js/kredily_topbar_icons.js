/** @odoo-module **/
// Shared topbar icons used by every Kredily header:
//  - Guide (graduation cap): right-hand help drawer with search, Home / Tours /
//    Videos / What's new tabs, "Ask Kai" and "Help centre".
//  - Notifications (bell): popover listing the user's Odoo inbox.
import { Component, useState, onMounted, onWillUnmount, useRef } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";

const HELP_CENTRE_URL = "https://www.kredily.com/";
const YT = (q) => "https://www.youtube.com/results?search_query=" + encodeURIComponent(q);

// Videos. `embed` = playable source: a YouTube embed URL
// (https://www.youtube.com/embed/<id>) or a direct .mp4/.webm URL. Leave it
// empty and the player shows a "not uploaded yet" note with a YouTube search.
// `soon: true` renders the greyed "Coming soon" card like the real Guide.
const VIDEOS = [
    { id: "v1", title: "Claim an expense", desc: "Snap the bill, submit, get paid with salary.", duration: "1:51", who: "Employee", embed: "", url: YT("kredily claim an expense") },
    { id: "v2", title: "Hiring OS full tour", desc: "From plan to offer, as the recruiter and as the hiring manager.", duration: "10:03", who: "Everyone", embed: "", url: YT("kredily hiring tour") },
    { id: "v3", title: "Your first day: clock in, leave, payslip", desc: "The video to share with your team.", who: "Employee", soon: true },
    { id: "v4", title: "Declare your taxes", desc: "Regime, declarations and proofs.", who: "Employee", soon: true },
    { id: "v5", title: "Kredily in 3 minutes", desc: "The whole product, quickly.", who: "Everyone", soon: true },
];

// Guided tours. Each step highlights an element on the Payroll/HR dashboard:
//   sel  = CSS selector, text = optional text the element must contain,
//   title/body = tooltip copy. A step with no match is shown centred.
// Tours always run on the dashboard shell (they navigate there first).
const NAV = (text, title, body) => ({ sel: ".knd2-nav-item", text, title, body });
const TOURS = [
    { id: "t1", title: "Welcome to Kredily", desc: "A 1-minute look around: search, roles, guide and your account.", who: "Everyone", tag: "kredily_dashboard",
      steps: [
        { sel: ".knd2-tb-search", title: "Search anything", body: "Find employees, payslips and more. Press Ctrl/⌘ + K from anywhere to open the command palette." },
        { sel: ".knd2-tb-roles", title: "Switch your view", body: "Flip between the Manager and Employee dashboards to see the product the way each role does." },
        { sel: ".atb-icons", title: "Guide & notifications", body: "The cap opens this Guide with tours, videos and updates. The bell shows your latest notifications." },
        { sel: ".knd2-tb-avatar", title: "Your account", body: "Open your account menu to jump to My Profile." },
        { sel: ".knd2-nav", title: "Everything lives in the sidebar", body: "Core HR, time & attendance, payroll and talent are all one click away." },
      ] },
    { id: "t2", title: "Explore Core HR", desc: "People, company profile, your profile, letters and insurance.", who: "Employee", tag: "kredily_dashboard",
      steps: [
        NAV("People", "People", "The employee directory: search colleagues, view cards and the org chart."),
        NAV("Company Profile", "Company Profile", "Company details, policies and settings in one place."),
        NAV("My Profile", "My Profile", "Your personal info, work details, team and documents."),
        NAV("Letters", "Letters", "Generate offer, experience and other letters from templates."),
        NAV("Insurance", "Insurance", "Review your insurance cover and dependants."),
      ] },
    { id: "t3", title: "Time & attendance", desc: "Mark attendance, apply for leave and check holidays.", who: "Employee", tag: "kredily_dashboard",
      steps: [
        NAV("Attendance", "Attendance", "Check in, see your logs and regularise a missed day."),
        NAV("Leave", "Leave", "Apply for leave, track your balance and approvals."),
        NAV("Holiday Calendar", "Holiday Calendar", "All company holidays for the year."),
        NAV("Timesheet", "Timesheet", "Log the hours you spend on projects."),
      ] },
    { id: "t4", title: "Payroll & expenses", desc: "Run payroll, claim expenses, manage loans and assets.", who: "Admin", tag: "kredily_dashboard",
      steps: [
        NAV("Payroll", "Payroll", "Run payroll, preview salaries and publish payslips."),
        NAV("Expense", "Expense", "Submit and approve expense claims."),
        NAV("Loans", "Loans", "Salary advances and loan repayments."),
        NAV("Assets", "Assets", "Track laptops, phones and other company assets."),
      ] },
];
const TOURS_DONE_KEY = "kredily_guide_tours_done";
const TOUR_PENDING_KEY = "kredily_guide_tour_pending";

// What's new (placeholder release notes — replace with real ones).
// date: YYYY-MM-DD, tag: "New" | "Improved" | "Fixed", points: bullet list shown
// when the card is expanded, tour: optional client-action tag for the "Try it" button.
const WHATS_NEW = [
    { id: "n1", date: "2026-12-15", tag: "New", title: "Guide & Learning panel", desc: "Tours, videos and quick answers are now one click away from the top bar.",
      points: ["Search 'How do I...' across tours, videos and updates", "Watch short product videos without leaving the page", "Jump straight into the page a tour covers"], tour: "kredily_dashboard" },
    { id: "n2", date: "2026-12-15", tag: "New", title: "Notifications bell", desc: "Your Odoo inbox is now available from every Kredily page.",
      points: ["Unread count on the bell", "Mark everything as read in one click"] },
    { id: "n3", date: "2026-12-10", tag: "Improved", title: "Directory search", desc: "Find colleagues faster with the improved search and employee cards.",
      points: ["Results update as you type", "Designation and department shown under each name"], tour: "kredily_directory" },
    { id: "n4", date: "2026-11-28", tag: "Improved", title: "Letter management", desc: "Generate offer and experience letters from reusable templates.",
      points: ["Pick a letter type and template", "Preview before you generate"], tour: "kredily_letter_dashboard" },
    { id: "n5", date: "2026-11-12", tag: "Fixed", title: "Holiday calendar", desc: "Holidays now show on the correct dates for every region.",
      points: [], tour: "kredily_holiday_dashboard" },
];
const NEWS_SEEN_KEY = "kredily_guide_news_seen";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export class KredilyTopbarIcons extends Component {
    static template = "kredily.TopbarIcons";
    static props = {};

    setup() {
        this.rpc = useService("rpc");
        this.action = useService("action");
        this.root = useRef("root");
        this.searchRef = useRef("guideSearch");
        this.helpUrl = HELP_CENTRE_URL;
        this.state = useState({
            open: null,          // 'bell' | null
            guide: false,
            video: null,
            tour: null,
            tourRect: null,
            toursDone: (() => { try { return JSON.parse(localStorage.getItem(TOURS_DONE_KEY) || "[]"); } catch (e) { return []; } })(),
            newsOpen: null,
            newsViewed: false,
            newsSeen: (() => { try { return localStorage.getItem(NEWS_SEEN_KEY) || ""; } catch (e) { return ""; } })(),
            tab: "home",
            query: "",
            loading: false,
            items: [],
            unread: 0,
        });
        this._outside = (ev) => {
            if (this.state.open && this.root.el && !this.root.el.contains(ev.target)) {
                this.state.open = null;
            }
        };
        this._key = (ev) => {
            if (ev.key === "Escape") {
                if (this.state.tour) {
                    this.endTour();
                    return;
                }
                if (this.state.video) {
                    this.state.video = null;
                    return;
                }
                this.state.guide = false;
                this.state.open = null;
            }
        };
        this._reflow = () => { if (this.state.tour) { this._placeStep(); } };
        onMounted(() => {
            document.addEventListener("mousedown", this._outside);
            document.addEventListener("keydown", this._key);
            window.addEventListener("resize", this._reflow);
            window.addEventListener("scroll", this._reflow, true);
            this.loadNotifications();
            this.resumePendingTour();
        });
        onWillUnmount(() => {
            window.removeEventListener("resize", this._reflow);
            window.removeEventListener("scroll", this._reflow, true);
            document.removeEventListener("mousedown", this._outside);
            document.removeEventListener("keydown", this._key);
        });
    }

    // ---- Guide drawer -------------------------------------------------
    toggleGuide() {
        this.state.open = null;
        this.state.guide = !this.state.guide;
    }
    closeGuide() {
        this.state.guide = false;
        this.state.video = null;
    }
    setTab(tab) {
        this.state.tab = tab;
        if (tab === "news") {
            this.markNewsSeen();
        }
    }
    // ---- What's new ---------------------------------------------------
    get latestNewsDate() {
        return WHATS_NEW.reduce((m, n) => (n.date > m ? n.date : m), "");
    }
    get newsUnread() {
        return !this.state.newsViewed && this.latestNewsDate > this.state.newsSeen;
    }
    isNewNews(n) {
        return n.date > this.state.newsSeen;
    }
    markNewsSeen() {
        // keep the "New" markers visible for this visit, clear the tab dot next time
        try {
            localStorage.setItem(NEWS_SEEN_KEY, this.latestNewsDate);
        } catch (e) { /* storage unavailable */ }
        this.state.newsViewed = true;
    }
    toggleNews(n) {
        this.state.newsOpen = this.state.newsOpen === n.id ? null : n.id;
    }
    tryNews(n) {
        if (n.tour) {
            this.state.guide = false;
            this.action.doAction({ type: "ir.actions.client", tag: n.tour });
        }
    }
    formatNewsDate(iso) {
        const [y, m, d] = iso.split("-").map(Number);
        return d + " " + MONTHS[m - 1].slice(0, 3) + " " + y;
    }
    get newsGroups() {
        const groups = [];
        for (const n of this.news) {
            const [y, m] = n.date.split("-").map(Number);
            const label = MONTHS[m - 1] + " " + y;
            let g = groups.find((x) => x.label === label);
            if (!g) {
                g = { label, items: [] };
                groups.push(g);
            }
            g.items.push(n);
        }
        return groups;
    }
    onQuery(ev) {
        this.state.query = ev.target.value;
    }
    // Opens the real Kai assistant drawer (lives on the dashboard shell). Whatever
    // is typed in the Guide search box is sent to Kai as the first question.
    async askKai() {
        const message = this.state.query.trim();
        this.state.guide = false;
        this.state.video = null;
        if (document.querySelector(".kai-fab, .kai-drawer")) {
            window.dispatchEvent(new CustomEvent("kredily:open-kai", { detail: { message } }));
            return;
        }
        // not on the dashboard shell: go there and let it open Kai once it has mounted
        try { sessionStorage.setItem("kredily_open_kai_pending", JSON.stringify({ message })); } catch (e) { /* ignore */ }
        await this.action.doAction({ type: "ir.actions.client", tag: "kredily_dashboard" });
    }
    _matches(item) {
        const q = this.state.query.trim().toLowerCase();
        return !q || (item.title + " " + item.desc).toLowerCase().includes(q);
    }
    get videos() { return VIDEOS.filter((i) => this._matches(i)); }
    get tours() { return TOURS.filter((i) => this._matches(i)); }
    get news() { return WHATS_NEW.filter((i) => this._matches(i)); }
    get searching() { return !!this.state.query.trim(); }
    get noResults() {
        return this.searching && !this.videos.length && !this.tours.length && !this.news.length;
    }
    openVideo(v) {
        if (v.soon) {
            return;
        }
        this.state.video = v;
    }
    closeVideo() {
        this.state.video = null;
    }
    get videoIsFile() {
        const e = (this.state.video && this.state.video.embed) || "";
        return /\.(mp4|webm|ogg)(\?|$)/i.test(e);
    }
    searchVideoOnYoutube() {
        if (this.state.video) {
            window.open(this.state.video.url, "_blank", "noopener");
        }
    }
    // ---- Guided tours -------------------------------------------------
    isTourDone(t) {
        return this.state.toursDone.includes(t.id);
    }
    _saveDone() {
        try { localStorage.setItem(TOURS_DONE_KEY, JSON.stringify(this.state.toursDone)); } catch (e) { /* ignore */ }
    }
    _setPending(p) {
        try {
            if (p) { sessionStorage.setItem(TOUR_PENDING_KEY, JSON.stringify(p)); }
            else { sessionStorage.removeItem(TOUR_PENDING_KEY); }
        } catch (e) { /* ignore */ }
    }
    _findTarget(step) {
        if (!step || !step.sel) { return null; }
        const els = [...document.querySelectorAll(step.sel)].filter((e) => e.getClientRects().length);
        if (step.text) {
            return els.find((e) => (e.innerText || "").trim().toLowerCase().startsWith(step.text.toLowerCase())) || null;
        }
        return els[0] || null;
    }
    async _waitForShell() {
        // wait (up to ~8s) until the dashboard shell has rendered its sidebar
        for (let i = 0; i < 40; i++) {
            if (document.querySelector(".knd2-nav-item")) { return true; }
            await new Promise((r) => setTimeout(r, 200));
        }
        return false;
    }
    async startTour(t) {
        this.state.guide = false;
        this.state.video = null;
        if (!document.querySelector(".knd2-nav-item")) {
            // tours run on the dashboard shell: go there first, the new page resumes the tour
            this._setPending({ id: t.id, idx: 0 });
            await this.action.doAction({ type: "ir.actions.client", tag: t.tag });
            return;
        }
        this._showStep(t, 0);
    }
    async resumePendingTour() {
        let p = null;
        try { p = JSON.parse(sessionStorage.getItem(TOUR_PENDING_KEY) || "null"); } catch (e) { p = null; }
        this._setPending(null);
        const t = p && TOURS.find((x) => x.id === p.id);
        if (t && (await this._waitForShell())) {
            this._showStep(t, p.idx || 0);
        }
    }
    _showStep(t, idx) {
        this.state.tour = { id: t.id, idx, total: t.steps.length };
        this._placeStep();
    }
    _placeStep() {
        const tour = this.state.tour;
        if (!tour) { return; }
        const t = TOURS.find((x) => x.id === tour.id);
        const el = this._findTarget(t.steps[tour.idx]);
        if (el) {
            el.scrollIntoView({ block: "nearest", inline: "nearest" });
            const r = el.getBoundingClientRect();
            this.state.tourRect = { top: r.top, left: r.left, width: r.width, height: r.height };
        } else {
            this.state.tourRect = null;
        }
    }
    get tourStep() {
        const tour = this.state.tour;
        if (!tour) { return null; }
        const t = TOURS.find((x) => x.id === tour.id);
        return { ...t.steps[tour.idx], n: tour.idx + 1, total: tour.total, tourTitle: t.title, last: tour.idx === tour.total - 1 };
    }
    get spotStyle() {
        const r = this.state.tourRect;
        if (!r) { return "display:none"; }
        const p = 6;
        return `top:${r.top - p}px;left:${r.left - p}px;width:${r.width + 2 * p}px;height:${r.height + 2 * p}px`;
    }
    get tipStyle() {
        const r = this.state.tourRect;
        const W = 330, H = 210, gap = 14, vw = window.innerWidth, vh = window.innerHeight;
        if (!r) {
            return `top:${Math.max(16, (vh - H) / 2)}px;left:${Math.max(16, (vw - W) / 2)}px`;
        }
        let top, left;
        if (r.left + r.width + gap + W < vw && r.left < 320) {          // sidebar-like: put it on the right
            left = r.left + r.width + gap + 6;
            top = r.top + r.height / 2 - 60;
        } else if (r.top + r.height + gap + H < vh) {                   // below
            top = r.top + r.height + gap + 6;
            left = r.left + r.width / 2 - W / 2;
        } else {                                                        // above
            top = r.top - gap - H - 6;
            left = r.left + r.width / 2 - W / 2;
        }
        left = Math.min(Math.max(12, left), vw - W - 12);
        top = Math.min(Math.max(12, top), vh - H - 12);
        return `top:${top}px;left:${left}px`;
    }
    tourNext() {
        const tour = this.state.tour;
        if (!tour) { return; }
        if (tour.idx + 1 >= tour.total) {
            if (!this.state.toursDone.includes(tour.id)) {
                this.state.toursDone.push(tour.id);
                this._saveDone();
            }
            this.endTour();
            return;
        }
        tour.idx += 1;
        this._placeStep();
    }
    tourBack() {
        const tour = this.state.tour;
        if (tour && tour.idx > 0) {
            tour.idx -= 1;
            this._placeStep();
        }
    }
    endTour() {
        this.state.tour = null;
        this.state.tourRect = null;
    }
    openHelp() {
        window.open(this.helpUrl, "_blank", "noopener");
    }

    // ---- Notifications ------------------------------------------------
    toggleBell() {
        this.state.guide = false;
        this.state.open = this.state.open === "bell" ? null : "bell";
        if (this.state.open === "bell") {
            this.loadNotifications();
        }
    }

    async loadNotifications() {
        this.state.loading = true;
        try {
            const msgs = await this.rpc("/mail/inbox/messages", { limit: 15 });
            this.state.items = (msgs || []).map((m) => ({
                id: m.id,
                title: (m.record_name || m.subject || (m.author && m.author.name) || "Notification"),
                body: (m.body || "").replace(/<[^>]*>/g, "").trim(),
                date: m.date || "",
            }));
            this.state.unread = this.state.items.length;
        } catch (e) {
            this.state.items = [];
            this.state.unread = 0;
        }
        this.state.loading = false;
    }

    async markAllRead() {
        try {
            await this.rpc("/web/dataset/call_kw/mail.message/mark_all_as_read", {
                model: "mail.message", method: "mark_all_as_read", args: [], kwargs: {},
            });
        } catch (e) { /* ignore */ }
        this.state.items = [];
        this.state.unread = 0;
    }
}
