/** @odoo-module **/
import { Component, useState, onWillStart } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";

// PeopleXP (Culture & Engagement), embedded in the Kredily dashboard shell.
// Layout mirrors the live Kredily PeopleXP page. Manager (CEO) and Employee
// views share the same data; the manager view adds Culture OS and Directory.
// Posts, likes, pulse, recognitions and the directory are saved through the
// /kredily/peoplexp/* routes.

const MOODS = [
    { label: "Great", icon: "😄" },
    { label: "Good", icon: "🙂" },
    { label: "Okay", icon: "😐" },
    { label: "Stressed", icon: "😟" },
    { label: "Burnt Out", icon: "😫" },
];

const TABS_MANAGER = ["Feed", "Recognition", "Culture OS", "Gift Vouchers", "My Insights", "Me", "Directory"];
const TABS_EMPLOYEE = ["Feed", "Recognition", "Gift Vouchers", "My Insights", "Me"];

const FEED_FILTERS = [
    { key: "all", label: "All" },
    { key: "recognition", label: "🏆 Recognition" },
    { key: "general", label: "💬 General" },
    { key: "classifieds", label: "🏷️ Classifieds" },
    { key: "announce", label: "📢 Announce" },
    { key: "celebrate", label: "🎉 Celebrate" },
];

const POST_TO = [
    { name: "My Team", icon: "👥" },
    { name: "My Department", icon: "🏢" },
    { name: "My Location", icon: "📍" },
    { name: "Whole organization", icon: "🌐" },
];
const VALUES = ["Ownership", "Excellence", "Teamwork", "Integrity", "Innovation"];
const POINT_PACKS = [
    { name: "STARTER", points: 100, price: 100 },
    { name: "POPULAR", points: 500, price: 500, popular: true },
    { name: "POWER", points: 1000, price: 1000 },
    { name: "PRO", points: 2500, price: 2500 },
];
const VOUCHER_CATEGORIES = ["All Vouchers", "Jewellery", "Apparel", "Health"];
const WALLET_TABS = ["Browse Vouchers", "My Orders", "My Cards", "Purchase History"];
const ME_VIEWS = [
    { key: "wallet", label: "💳 My Wallet" },
    { key: "profile", label: "🙋 My Profile" },
    { key: "badges", label: "🏅 My Badges" },
];
const CULTURE_FILTERS = ["All departments", "All designations", "All grades", "All locations", "Any status"];

export class KredilyPeopleXP extends Component {
    static template = "kredily.PeopleXP";
    static props = { "*": true };

    setup() {
        this.notification = useService("notification");
        this.rpc = useService("rpc");
        this.moods = MOODS;
        this.feedFilters = FEED_FILTERS;
        this.postTargets = POST_TO;
        this.values = VALUES;
        this.packs = POINT_PACKS;
        this.voucherCategories = VOUCHER_CATEGORIES;
        this.walletTabs = WALLET_TABS;
        this.meViews = ME_VIEWS;
        this.cultureFilters = CULTURE_FILTERS;
        this.state = useState({
            tab: "Feed",
            me: { name: "", initials: "", title: "", email: "", employee_id: null },
            mood: null,
            feedFilter: "all",
            category: "general",
            postTo: "My Team",
            draft: "",
            posts: [],
            birthdays: [],
            anniversaries: [],
            recog: null,
            dir: { total: 0, rows: [], term: "" },
            showRecognize: false,
            recForm: { receiver_id: "", value: "", message: "" },
            cultureView: "dashboard",
            walletView: "Browse Vouchers",
            cultureRange: "30",
            cultureDept: "",
            cultureDesig: "",
            meView: "wallet",
            helpOpen: false,
            notifOpen: false,
        });
        onWillStart(async () => {
            await this.loadData();
            await this.loadRecognitions();
            await this.loadDirectory();
        });
    }

    get isManager() {
        return !!this.props.isManager;
    }

    get tabs() {
        return this.isManager ? TABS_MANAGER : TABS_EMPLOYEE;
    }

    get userName() {
        return this.state.me.name || "";
    }

    get initials() {
        return this.state.me.initials || "";
    }

    get visiblePosts() {
        if (this.state.feedFilter === "all") return this.state.posts;
        return this.state.posts.filter((p) => p.category === this.state.feedFilter);
    }

    filterCount(key) {
        if (key === "all") return this.state.posts.length;
        return this.state.posts.filter((p) => p.category === key).length;
    }

    get walletBalance() {
        return this.state.recog ? this.state.recog.me.points : 0;
    }

    get cultureValues() {
        return this.state.recog ? this.state.recog.values : [];
    }

    get valuesUsedText() {
        const used = this.cultureValues.filter((v) => v.count > 0).length;
        return `${used} of ${this.cultureValues.length}`;
    }

    get overlookedValues() {
        return this.cultureValues.filter((v) => v.count === 0);
    }

    get coveragePct() {
        const t = this.state.recog ? this.state.recog.totals : null;
        if (!t || !t.employees) return 0;
        return Math.round((100.0 * t.active_givers) / t.employees);
    }

    get reachedText() {
        const t = this.state.recog ? this.state.recog.totals : null;
        return t ? `${t.reached} of ${t.employees}` : "0 of 0";
    }

    get impactText() {
        const me = this.state.recog ? this.state.recog.me : null;
        if (!me) return "";
        const stance = me.sent >= me.received ? "a net giver" : "a net receiver";
        const mostly = me.top_value ? `, mostly tagged ${me.top_value}` : "";
        return `You're ${stance} — ${me.sent} sent vs ${me.received} received${mostly}. ` +
            `Tip: recognising someone for ${me.needs_value} would round out your impact.`;
    }

    get scoreText() {
        const me = this.state.recog ? this.state.recog.me : null;
        return me ? `${me.score}/100` : "—";
    }

    get scoreLabelText() {
        const me = this.state.recog ? this.state.recog.me : null;
        return me ? me.score_label : "";
    }

    get summaryText() {
        const t = this.state.recog ? this.state.recog.totals : null;
        if (!t || !t.recognitions) return `No recognitions in the last ${t ? t.period_days : 30} days — culture activity is quiet.`;
        return `${t.recognitions} recognition(s) from ${t.active_givers} giver(s). Top value: ${t.top_value}.`;
    }

    // Kredily shows "—" for culture KPIs until there is data.
    get totalDisplay() {
        const t = this.state.recog ? this.state.recog.totals : null;
        return t && t.recognitions ? t.recognitions : "—";
    }

    get valuesDisplay() {
        const t = this.state.recog ? this.state.recog.totals : null;
        return t && t.recognitions ? this.valuesUsedText : "—";
    }

    get healthDisplay() {
        const t = this.state.recog ? this.state.recog.totals : null;
        return t && t.recognitions ? this.coveragePct + "%" : "—";
    }

    get needsDisplay() {
        const t = this.state.recog ? this.state.recog.totals : null;
        return t && t.recognitions ? this.overlookedValues.length : "—";
    }

    async loadData() {
        const res = await this.rpc("/kredily/peoplexp/data", {});
        this.state.me = res.me;
        this.state.mood = res.mood;
        this.state.posts = res.posts;
        this.state.birthdays = res.birthdays;
        this.state.anniversaries = res.anniversaries;
    }

    async loadRecognitions() {
        this.state.recog = await this.rpc("/kredily/peoplexp/recognitions", {
            days: Number(this.state.cultureRange),
            department: this.state.cultureDept || false,
            designation: this.state.cultureDesig || false,
        });
    }

    get trendHasData() {
        const b = this.state.recog ? this.state.recog.totals.buckets : [];
        return b.filter((x) => x.count > 0).length >= 2;
    }

    get trendMax() {
        const b = this.state.recog ? this.state.recog.totals.buckets : [];
        return Math.max(1, ...b.map((x) => x.count));
    }

    barHeight(count) {
        return Math.round((100.0 * count) / this.trendMax);
    }

    async loadDirectory() {
        const res = await this.rpc("/kredily/peoplexp/directory", { term: this.state.dir.term || false });
        this.state.dir.total = res.total;
        this.state.dir.rows = res.rows;
    }

    setTab(tab) {
        if (!this.tabs.includes(tab)) return;
        this.state.tab = tab;
    }

    setFeedFilter(key) {
        this.state.feedFilter = key;
    }

    setCategory(key) {
        this.state.category = key;
    }

    onPostTo(ev) {
        this.state.postTo = ev.target.value;
    }

    onDraft(ev) {
        this.state.draft = ev.target.value;
    }

    async pickMood(mood) {
        const res = await this.rpc("/kredily/peoplexp/pulse", { mood: mood.label });
        if (res.error) {
            this.notification.add(res.error, { type: "danger" });
            return;
        }
        this.state.mood = mood.label;
    }

    async toggleLike(post) {
        const res = await this.rpc("/kredily/peoplexp/like", { post_id: post.id });
        if (res.error) {
            this.notification.add(res.error, { type: "danger" });
            await this.loadData();
            return;
        }
        post.likes = res.likes;
        post.liked = res.liked;
    }

    async publish() {
        const text = this.state.draft.trim();
        if (!text) return;
        const res = await this.rpc("/kredily/peoplexp/post", {
            content: text,
            category: this.state.category,
            target: this.state.postTo,
        });
        if (res.error) {
            this.notification.add(res.error, { type: "danger" });
            return;
        }
        this.state.posts = [res.post, ...this.state.posts];
        this.state.draft = "";
    }

    // Recognize pop-up (opened by "+ Recognize" buttons)
    openRecognize() {
        this.state.showRecognize = true;
    }

    closeRecognize() {
        this.state.showRecognize = false;
    }

    onRecForm(field, ev) {
        this.state.recForm[field] = ev.target.value;
    }

    setRecValue(v) {
        this.state.recForm.value = v;
    }

    get canSendRecognition() {
        return !!this.state.recForm.receiver_id && !!this.state.recForm.value;
    }

    async sendRecognition() {
        const f = this.state.recForm;
        if (!this.canSendRecognition) {
            return;
        }
        const res = await this.rpc("/kredily/peoplexp/recognize", {
            receiver_id: Number(f.receiver_id),
            value: f.value,
            message: f.message,
        });
        if (res.error) {
            this.notification.add(res.error, { type: "danger" });
            return;
        }
        this.notification.add("Recognition sent.", { type: "success" });
        this.state.recForm = { receiver_id: "", value: "", message: "" };
        this.state.showRecognize = false;
        await this.loadRecognitions();
    }

    setCultureView(v) {
        this.state.cultureView = v;
    }

    setWalletView(v) {
        this.state.walletView = v;
    }

    async setCultureRange(v) {
        this.state.cultureRange = v;
        await this.loadRecognitions();
    }

    async setCultureFilter(field, ev) {
        this.state[field] = ev.target.value;
        await this.loadRecognitions();
    }

    setMeView(v) {
        this.state.meView = v;
    }

    notYet(label) {
        this.notification.add(`${label} isn't set up in this workspace yet.`, { type: "info" });
    }

    openHelp() {
        this.state.helpOpen = true;
    }

    closeHelp() {
        this.state.helpOpen = false;
    }

    openNotifications() {
        this.state.notifOpen = true;
    }

    closeNotifications() {
        this.state.notifOpen = false;
    }

    get recentNotifications() {
        return this.state.posts.slice(0, 8);
    }

    get helpSections() {
        return [
            { title: "Feed", text: "Posts from your team and the company. Use the filters to show one kind of post, and + Recognize to thank a colleague." },
            { title: "Recognition", text: "Who is being recognized most, and who is recognizing others." },
            { title: "Culture OS", text: "Managers see culture metrics and coaching notes for their teams." },
            { title: "Gift Vouchers", text: "Browse vouchers and use your points to redeem them." },
            { title: "My Insights", text: "Your own recognition activity, and suggested next steps." },
            { title: "Me", text: "Your wallet, points and personal details." },
            { title: "Directory", text: "Find colleagues. Managers see the full team list." },
        ];
    }
}
