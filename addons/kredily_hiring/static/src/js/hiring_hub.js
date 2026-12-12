/** @odoo-module **/

import { Component, useState, onWillStart } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { session } from "@web/session";

const TABS = [
    { key: "hub", label: "Hub" },
    { key: "requisitions", label: "My Requisitions" },
    { key: "pipeline", label: "Pipeline" },
    { key: "interviews", label: "Interviews" },
    { key: "scorecards", label: "Scorecards" },
    { key: "approvals", label: "Approvals" },
];

// Colours cycle across pipeline stages, matching the Kredily Hiring design.
const STAGE_COLORS = ["#8b5cf6", "#14b8a6", "#f59e0b", "#3b82f6", "#22c55e", "#ec4899", "#6366f1", "#f97316"];
const PIPELINE_STAGES = ["Applied", "Screened", "Interview 1", "Interview 2", "HR Round", "Offer Sent", "Hired"];

const ROUND_LABELS = {
    interview_1: "Interview 1",
    interview_2: "Interview 2",
    hr_round: "HR Round",
};

function roundLabel(key) {
    if (!key) return "";
    return ROUND_LABELS[key] || key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

// Odoo stores datetimes as UTC "YYYY-MM-DD HH:MM:SS".
function parseUtc(value) {
    if (!value) return null;
    return new Date(value.replace(" ", "T") + "Z");
}

function daysSince(value) {
    const d = parseUtc(value);
    return d ? Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000)) : 0;
}

function fmtDate(value) {
    const d = parseUtc(value);
    return d ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "";
}

const VIEWS_KEY = "kredily_hiring_candidate_views";

// Saved candidate views live in this browser only.
function loadSavedViews() {
    try {
        return JSON.parse(window.localStorage.getItem(VIEWS_KEY) || "[]");
    } catch (err) {
        return [];
    }
}

function storeSavedViews(views) {
    try {
        window.localStorage.setItem(VIEWS_KEY, JSON.stringify(views));
    } catch (err) {
        // Storage can be blocked; the views still work for this session.
    }
}

// Splits one CSV line, honouring double-quoted fields.
function parseCsvLine(line) {
    const out = [];
    let cur = "";
    let quoted = false;
    for (const ch of line) {
        if (ch === '"') quoted = !quoted;
        else if (ch === "," && !quoted) { out.push(cur); cur = ""; }
        else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
}

function escapeHtml(value) {
    return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function errorMessage(err) {
    return (err && err.data && err.data.message) || (err && err.message) || "Something went wrong.";
}

export class KredilyHiringHub extends Component {
    static template = "kredily_hiring.HubTemplate";
    static props = ["*"];

    setup() {
        this.orm = useService("orm");
        this.notification = useService("notification");
        this.tabs = TABS;
        this.state = useState({
            tab: "hub",
            loading: false,
            hub: null,
            stages: [],
            cards: [],
            jobs: [],
            jobFilter: 0,
            sourceFilter: "",
            autoPilot: false,
            dragId: null,
            requisitions: [],
            candidates: [],
            candSearch: "",
            candJob: 0,
            candStage: 0,
            candSource: "",
            candPop: null,
            candSort: { key: "score", dir: -1 },
            candPage: 0,
            candPageSize: 10,
            candStages: [],
            candSelected: [],
            candMinScore: 0,
            candMinStageAge: 0,
            candRecentDays: 0,
            candCols: { job: true, stage: true, stageAge: true, source: true, exp: true, kai: true, applied: true, email: false },
            savedViews: loadSavedViews(),
            importRows: [],
            importError: "",
            importing: false,
            importOpen: false,
            addCand: { open: false, firstName: "", lastName: "", email: "", phone: "", company: "", title: "",
                       experience: "", job: 0, skills: "", error: "", saving: false },
            kaiIds: null,
            kaiQuery: "",
            kaiBusy: false,
            kai: { open: false, question: "", answer: "", busy: false, error: "" },
            interviews: [],
            scorecards: [],
            approvals: [],
            decided: [],
            allInterviews: [],
            avgScore: null,
            ivView: "calendar",
            ivMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
            ivSelectedDay: null,
            scheduleOpen: false,
            applicants: [],
            users: [],
            form: { applicant_id: "", round: "interview_1", when: "", interviewer_id: session.uid || false, error: "" },
            scForm: { open: false, interview_id: "", technical: 5, communication: 5, problem_solving: 5,
                      culture_fit: 5, domain: 5, recommendation: "strong_yes", notes: "", error: "", saving: false },
        });

        onWillStart(() => this.load("hub"));
    }

    // ---- Tabs and loading -------------------------------------------------

    setTab(key) {
        this.state.tab = key;
        return this.load(key);
    }

    async load(key) {
        this.state.loading = true;
        try {
            if (key === "hub") await this.loadHub();
            else if (key === "requisitions") await this.loadRequisitions();
            else if (key === "pipeline") await this.loadPipeline();
            else if (key === "candidates") await this.loadCandidates();
            else if (key === "interviews") await this.loadInterviews();
            else if (key === "scorecards") await this.loadScorecards();
            else if (key === "approvals") await this.loadApprovals();
        } catch (err) {
            this.notification.add(errorMessage(err), { type: "danger" });
        } finally {
            this.state.loading = false;
        }
    }

    reload() {
        return this.load(this.state.tab);
    }

    async loadHub() {
        this.state.hub = await this.orm.call("kredily.hiring.applicant", "get_kredily_hub_stats", []);
    }

    async loadRequisitions() {
        this.state.requisitions = await this.orm.searchRead(
            "hr.job", [], ["name", "kredily_req_state", "no_of_recruitment", "kredily_recruiter_id"],
            { order: "id desc" });
    }

    async loadPipeline() {
        const [stages, jobs, cards] = await Promise.all([
            this.orm.searchRead("kredily.hiring.stage", [], ["name", "sequence", "fold"], { order: "sequence, id" }),
            this.orm.searchRead("hr.job", [], ["name"], { order: "name" }),
            this.orm.searchRead(
                "kredily.hiring.applicant", [["active", "=", true]],
                ["partner_name", "display_name", "job_id", "stage_id", "kredily_avg_score", "kredily_offer_state", "source_id"],
                { order: "id desc", limit: 500 }),
        ]);
        // Board shows the main hiring stages; other stages appear only when they hold candidates.
        const inUse = new Set(cards.map((c) => c.stage_id && c.stage_id[0]));
        const visible = stages.filter((s) => PIPELINE_STAGES.includes(s.name) || inUse.has(s.id));
        this.state.stages = visible.map((s, i) => ({ ...s, color: STAGE_COLORS[i % STAGE_COLORS.length] }));
        this.state.jobs = jobs;
        this.state.cards = cards;
    }

    async loadCandidates() {
        const [candidates, jobs, stages] = await Promise.all([
            this.orm.searchRead(
                "kredily.hiring.applicant", [["active", "=", true]],
                ["partner_name", "display_name", "job_id", "stage_id", "kredily_avg_score", "source_id",
                 "create_date", "date_last_stage_update", "email_from", "kredily_experience_years", "kredily_skills"],
                { order: "create_date desc, id desc", limit: 1000 }),
            this.orm.searchRead("hr.job", [], ["name"], { order: "name" }),
            this.orm.searchRead("kredily.hiring.stage", [], ["name"], { order: "sequence, id" }),
        ]);
        this.state.candidates = candidates;
        this.state.jobs = jobs;
        this.state.candStages = stages;
        this.state.candSelected = [];
    }

    get candSources() {
        const names = new Set(this.state.candidates.map((c) => (c.source_id ? c.source_id[1] : "")).filter(Boolean));
        return [...names].sort();
    }

    // Filtered and sorted candidates (all pages).
    get candFiltered() {
        const q = this.state.candSearch.trim().toLowerCase();
        const { key, dir } = this.state.candSort;
        const rows = this.state.candidates
            .filter((c) => {
                if (this.state.candJob && (!c.job_id || c.job_id[0] !== this.state.candJob)) return false;
                if (this.state.candStage && (!c.stage_id || c.stage_id[0] !== this.state.candStage)) return false;
                if (this.state.candSource && (!c.source_id || c.source_id[1] !== this.state.candSource)) return false;
                if (this.state.candMinScore && (c.kredily_avg_score || 0) < this.state.candMinScore) return false;
                if (this.state.candMinStageAge && daysSince(c.date_last_stage_update) < this.state.candMinStageAge) return false;
                if (this.state.candRecentDays) {
                    const applied = parseUtc(c.create_date);
                    if (!applied || applied.getTime() < Date.now() - this.state.candRecentDays * 86400000) return false;
                }
                if (this.state.kaiIds && !this.state.kaiIds.includes(c.id)) return false;
                if (!q) return true;
                const hay = [c.partner_name || c.display_name, c.job_id && c.job_id[1], c.stage_id && c.stage_id[1],
                             c.source_id && c.source_id[1], c.email_from || ""]
                    .join(" ").toLowerCase();
                return hay.includes(q);
            })
            .map((c) => {
                const applied = parseUtc(c.create_date);
                return {
                    id: c.id,
                    name: c.partner_name || c.display_name,
                    job: c.job_id ? c.job_id[1] : "—",
                    stage: c.stage_id ? c.stage_id[1] : "—",
                    stageAge: daysSince(c.date_last_stage_update),
                    source: c.source_id ? c.source_id[1] : "—",
                    score: c.kredily_avg_score || 0,
                    exp: c.kredily_experience_years || 0,
                    skills: c.kredily_skills || "",
                    applied: fmtDate(c.create_date),
                    appliedTs: applied ? applied.getTime() : 0,
                    email: c.email_from || "",
                };
            });
        const kaiIds = this.state.kaiIds;
        const value = (r) => {
            if (key === "rank") return kaiIds ? kaiIds.indexOf(r.id) : 0;
            if (key === "applied") return r.appliedTs;
            if (key === "stageAge" || key === "score" || key === "exp") return r[key];
            return String(r[key] || "").toLowerCase();
        };
        rows.sort((a, b) => {
            const x = value(a), y = value(b);
            return (x < y ? -1 : x > y ? 1 : 0) * dir;
        });
        return rows;
    }

    get candPageCount() {
        return Math.max(1, Math.ceil(this.candFiltered.length / this.state.candPageSize));
    }

    get candPage() {
        return Math.min(this.state.candPage, this.candPageCount - 1);
    }

    get candPageLabel() {
        return `${this.candPage + 1} / ${this.candPageCount}`;
    }

    get candFooter() {
        const n = this.candFiltered.length;
        return n ? `${n} result${n === 1 ? "" : "s"}` : "No results";
    }

    get candidateRows() {
        const size = this.state.candPageSize;
        return this.candFiltered.slice(this.candPage * size, this.candPage * size + size);
    }

    get allPageSelected() {
        const rows = this.candidateRows;
        return rows.length > 0 && rows.every((r) => this.state.candSelected.includes(r.id));
    }

    toggleCandAll() {
        const ids = this.candidateRows.map((r) => r.id);
        if (this.allPageSelected) {
            this.state.candSelected = this.state.candSelected.filter((id) => !ids.includes(id));
        } else {
            this.state.candSelected = [...new Set([...this.state.candSelected, ...ids])];
        }
    }

    toggleCandRow(id) {
        const i = this.state.candSelected.indexOf(id);
        if (i >= 0) this.state.candSelected.splice(i, 1);
        else this.state.candSelected.push(id);
    }

    sortCand(key) {
        const s = this.state.candSort;
        if (s.key === key) {
            s.dir = -s.dir;
        } else {
            s.key = key;
            s.dir = key === "score" || key === "applied" ? -1 : 1;
        }
        this.state.candPage = 0;
    }

    sortMark(key) {
        const s = this.state.candSort;
        if (s.key !== key) return "⇅";
        return s.dir < 0 ? "▼" : "▲";
    }

    togglePop(name, ev) {
        ev.stopPropagation();
        this.state.candPop = this.state.candPop === name ? null : name;
    }

    closePop() {
        this.state.candPop = null;
    }

    pickCandFilter(kind, value) {
        const field = { job: "candJob", stage: "candStage", source: "candSource" }[kind];
        this.state[field] = value;
        this.state.candPop = null;
        this.state.candPage = 0;
    }

    setCandPage(delta) {
        const next = this.candPage + delta;
        this.state.candPage = Math.min(Math.max(0, next), this.candPageCount - 1);
    }

    setCandPageSize(ev) {
        this.state.candPageSize = Number(ev.target.value);
        this.state.candPage = 0;
    }

    exportCandidates() {
        const rows = this.candFiltered;
        const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        const lines = [
            ["Candidate", "Job", "Stage", "Stage age (days)", "Source", "KAI fit", "Applied"].map(esc).join(","),
            ...rows.map((r) => [r.name, r.job, r.stage, r.stageAge, r.source,
                                r.score ? r.score.toFixed(1) : "", r.applied].map(esc).join(",")),
        ];
        const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = "candidates.csv";
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        this.notification.add(`Exported ${rows.length} candidate${rows.length === 1 ? "" : "s"}.`, { type: "success" });
    }

    // Kai Search sends the query and the pipeline to the AI service and keeps the candidates it returns, best first.
    async applyKaiSearch() {
        const query = this.state.candSearch.trim();
        if (!query) {
            this.notification.add("Type what you are looking for first, e.g. \"top candidates for Interview 1\".", { type: "info" });
            return;
        }
        if (this.state.kaiBusy) return;
        this.state.kaiBusy = true;
        try {
            const res = await this.orm.call("kredily.hiring.applicant", "kredily_kai_search", [query]);
            this.state.kaiIds = res.ids;
            this.state.kaiQuery = query;
            this.state.candSearch = "";
            this.state.candSort = { key: "rank", dir: 1 };
            this.state.candPage = 0;
            this.notification.add(res.summary || `Kai found ${res.ids.length} candidate${res.ids.length === 1 ? "" : "s"}.`,
                { type: "success" });
        } catch (err) {
            this.notification.add(errorMessage(err), { type: "danger" });
        } finally {
            this.state.kaiBusy = false;
        }
    }

    clearKai() {
        this.state.kaiIds = null;
        this.state.kaiQuery = "";
        this.state.candSort = { key: "score", dir: -1 };
    }

    // Ask Kai: a question about the pipeline, answered from the candidate data.
    askKai() {
        this.state.kai = { open: true, question: "", answer: "", busy: false, error: "" };
    }

    closeKai() {
        this.state.kai.open = false;
    }

    setKaiQuestion(ev) {
        this.state.kai.question = ev.target.value;
    }

    async submitKai() {
        const k = this.state.kai;
        const question = k.question.trim();
        if (!question || k.busy) return;
        k.busy = true;
        k.error = "";
        k.answer = "";
        try {
            k.answer = await this.orm.call("kredily.hiring.applicant", "kredily_kai_ask", [question]);
        } catch (err) {
            k.error = errorMessage(err);
        } finally {
            k.busy = false;
        }
    }

    get candChips() {
        const s = this.state;
        const chips = [];
        if (s.kaiIds) {
            const q = s.kaiQuery.length > 40 ? `${s.kaiQuery.slice(0, 40)}…` : s.kaiQuery;
            chips.push({ kind: "kai", label: `Kai: “${q}” (${s.kaiIds.length})` });
        }
        if (s.candJob) {
            const job = s.jobs.find((j) => j.id === s.candJob);
            chips.push({ kind: "job", label: `Job: ${job ? job.name : s.candJob}` });
        }
        if (s.candStage) {
            const st = s.candStages.find((x) => x.id === s.candStage);
            chips.push({ kind: "stage", label: `Stage: ${st ? st.name : s.candStage}` });
        }
        if (s.candSource) chips.push({ kind: "source", label: `Source: ${s.candSource}` });
        if (s.candMinScore) chips.push({ kind: "score", label: `KAI fit ≥ ${s.candMinScore}` });
        if (s.candMinStageAge) chips.push({ kind: "age", label: `In stage ≥ ${s.candMinStageAge} days` });
        if (s.candRecentDays) chips.push({ kind: "recent", label: `Applied in last ${s.candRecentDays} days` });
        return chips;
    }

    removeChip(kind) {
        if (kind === "kai") {
            this.clearKai();
            this.state.candPage = 0;
            return;
        }
        const reset = {
            job: ["candJob", 0], stage: ["candStage", 0], source: ["candSource", ""],
            score: ["candMinScore", 0], age: ["candMinStageAge", 0], recent: ["candRecentDays", 0],
        }[kind];
        if (reset) this.state[reset[0]] = reset[1];
        this.state.candPage = 0;
    }

    clearCandFilters() {
        Object.assign(this.state, {
            candJob: 0, candStage: 0, candSource: "", candMinScore: 0, candMinStageAge: 0,
            candRecentDays: 0, candSearch: "", candPage: 0, candPop: null,
        });
        this.clearKai();
    }

    setFilter(field, ev) {
        const numeric = ["candJob", "candStage", "candMinScore", "candMinStageAge", "candRecentDays"].includes(field);
        this.state[field] = numeric ? Number(ev.target.value) : ev.target.value;
        this.state.candPage = 0;
    }

    toggleCol(key) {
        this.state.candCols[key] = !this.state.candCols[key];
    }

    get candColCount() {
        const c = this.state.candCols;
        return 2 + ["job", "stage", "stageAge", "source", "exp", "kai", "applied", "email"].filter((k) => c[k]).length;
    }

    saveCurrentView() {
        const s = this.state;
        s.savedViews.push({
            name: `View ${s.savedViews.length + 1}`,
            candSearch: s.candSearch, candJob: s.candJob, candStage: s.candStage, candSource: s.candSource,
            candMinScore: s.candMinScore, candMinStageAge: s.candMinStageAge, candRecentDays: s.candRecentDays,
            candSort: { ...s.candSort }, candCols: { ...s.candCols },
        });
        storeSavedViews(s.savedViews);
        this.notification.add(`Saved as ${s.savedViews[s.savedViews.length - 1].name}.`, { type: "success" });
    }

    applyView(index) {
        const v = this.state.savedViews[index];
        if (!v) return;
        Object.assign(this.state, {
            candSearch: v.candSearch || "", candJob: v.candJob || 0, candStage: v.candStage || 0,
            candSource: v.candSource || "", candMinScore: v.candMinScore || 0,
            candMinStageAge: v.candMinStageAge || 0, candRecentDays: v.candRecentDays || 0,
            candSort: { ...v.candSort }, candCols: { ...v.candCols }, candPage: 0,
        });
    }

    deleteView(index) {
        this.state.savedViews.splice(index, 1);
        storeSavedViews(this.state.savedViews);
    }

    async uploadCv(ev) {
        const file = ev.target.files && ev.target.files[0];
        ev.target.value = "";
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
            try {
                // Store the file first, then let the server read it and create the candidate from it.
                const stored = await this.orm.create("ir.attachment", [{
                    name: file.name,
                    datas: reader.result.split(",")[1],
                    type: "binary",
                    mimetype: file.type || false,
                }]);
                const attachmentId = Array.isArray(stored) ? stored[0] : stored;
                this.notification.add(`Reading ${file.name}…`, { type: "info" });
                const firstStage = this.state.candStages[0];
                const applicantId = await this.orm.call("kredily.hiring.applicant", "kredily_create_from_cv",
                    [attachmentId, false, firstStage ? firstStage.id : false]);
                this.notification.add(`Added candidate from ${file.name}.`, { type: "success" });
                await this.loadCandidates();
                return applicantId;
            } catch (err) {
                this.notification.add(errorMessage(err), { type: "danger" });
            }
        };
        reader.readAsDataURL(file);
    }

    openImport() {
        this.state.importOpen = true;
        this.state.importRows = [];
        this.state.importError = "";
    }

    closeImport() {
        this.state.importOpen = false;
    }

    onImportFile(ev) {
        const file = ev.target.files && ev.target.files[0];
        ev.target.value = "";
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            const lines = String(reader.result).split(/\r?\n/).filter((l) => l.trim());
            if (lines.length < 2) {
                this.state.importRows = [];
                this.state.importError = "The file needs a header row and at least one candidate.";
                return;
            }
            const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
            const col = (name) => header.indexOf(name);
            if (col("name") < 0) {
                this.state.importRows = [];
                this.state.importError = "The header row must include a 'name' column (optional: email, job, experience).";
                return;
            }
            this.state.importError = "";
            this.state.importRows = lines.slice(1).map((line) => {
                const cells = parseCsvLine(line);
                return {
                    name: cells[col("name")] || "",
                    email: col("email") >= 0 ? cells[col("email")] || "" : "",
                    job: col("job") >= 0 ? cells[col("job")] || "" : "",
                    experience: col("experience") >= 0 ? cells[col("experience")] || "" : "",
                };
            }).filter((r) => r.name);
        };
        reader.readAsText(file);
    }

    async confirmImport() {
        const rows = this.state.importRows;
        if (!rows.length) return;
        this.state.importing = true;
        try {
            const vals = rows.map((r) => {
                const job = this.state.jobs.find((j) => j.name.toLowerCase() === r.job.toLowerCase());
                return {
                    name: r.name,
                    partner_name: r.name,
                    email_from: r.email || false,
                    job_id: job ? job.id : false,
                    kredily_experience_years: parseFloat(r.experience) || 0,
                    ...this.firstStageVals(),
                };
            });
            await this.orm.create("kredily.hiring.applicant", vals);
            this.state.importOpen = false;
            this.notification.add(`Imported ${vals.length} candidate${vals.length === 1 ? "" : "s"}.`, { type: "success" });
            await this.loadCandidates();
        } catch (err) {
            this.state.importError = errorMessage(err);
        } finally {
            this.state.importing = false;
        }
    }

    // New candidates start in the first pipeline stage, as they do in Odoo.
    firstStageVals() {
        const first = this.state.candStages[0];
        return first ? { stage_id: first.id } : {};
    }

    openAddCandidate() {
        this.state.addCand = {
            open: true, firstName: "", lastName: "", email: "", phone: "", company: "", title: "",
            experience: "", job: 0, skills: "", error: "", saving: false,
        };
    }

    closeAddCandidate() {
        this.state.addCand.open = false;
    }

    setAddField(name, ev) {
        this.state.addCand[name] = name === "job" ? Number(ev.target.value) : ev.target.value;
    }

    // Every field on the Add candidate form is required.
    get addCandMissing() {
        const f = this.state.addCand;
        const checks = [
            ["first name", f.firstName], ["last name", f.lastName], ["email", f.email], ["phone", f.phone],
            ["current company", f.company], ["current title", f.title], ["experience", f.experience],
            ["skills", f.skills],
        ];
        const missing = checks.filter(([, v]) => !String(v || "").trim()).map(([label]) => label);
        if (!f.job) missing.push("job");
        return missing;
    }

    get addCandValid() {
        return this.addCandMissing.length === 0;
    }

    async saveAddCandidate() {
        const f = this.state.addCand;
        const first = f.firstName.trim();
        if (!this.addCandValid) {
            f.error = `Fill in every field before creating the candidate. Missing: ${this.addCandMissing.join(", ")}.`;
            return;
        }
        const fullName = [first, f.lastName.trim()].filter(Boolean).join(" ");
        // Company and title have no field on a candidate, so they go in the notes.
        const notes = [
            f.company.trim() && `Current company: ${f.company.trim()}`,
            f.title.trim() && `Current title: ${f.title.trim()}`,
        ].filter(Boolean);
        f.saving = true;
        f.error = "";
        try {
            const vals = {
                name: fullName,
                partner_name: fullName,
                email_from: f.email.trim() || false,
                partner_phone: f.phone.trim() || false,
                kredily_experience_years: parseFloat(f.experience) || 0,
                kredily_skills: f.skills.trim() || false,
                ...this.firstStageVals(),
            };
            if (f.job) vals.job_id = f.job;
            if (notes.length) vals.description = `<p>${notes.map(escapeHtml).join("<br/>")}</p>`;
            await this.orm.create("kredily.hiring.applicant", [vals]);
            this.state.addCand.open = false;
            this.notification.add("Candidate created.", { type: "success" });
            await this.loadCandidates();
        } catch (err) {
            f.error = errorMessage(err);
        } finally {
            f.saving = false;
        }
    }

    setCandSearch(ev) {
        this.state.candSearch = ev.target.value;
        this.state.candPage = 0;
    }

    async loadInterviews() {
        const [all, scores] = await Promise.all([
            this.orm.searchRead(
                "kredily.hiring.interview", [],
                ["applicant_id", "round", "interview_type", "interviewer_id", "scheduled_at", "state"],
                { order: "scheduled_at, id" }),
            this.orm.searchRead("kredily.hiring.scorecard", [], ["score"]),
        ]);
        this.state.allInterviews = all;
        this.state.interviews = all.filter((iv) => iv.state === "scheduled");
        this.state.avgScore = scores.length
            ? scores.reduce((sum, s) => sum + s.score, 0) / scores.length
            : null;
    }

    // ---- Interviews view: stats, calendar, schedule ------------------------

    get ivStats() {
        const all = this.state.allInterviews;
        const today = new Date();
        const isToday = (iv) => {
            const d = this.parseUtc(iv.scheduled_at);
            return d && d.toDateString() === today.toDateString();
        };
        return {
            today: all.filter((iv) => iv.state === "scheduled" && isToday(iv)).length,
            scheduled: all.filter((iv) => iv.state === "scheduled").length,
            completed: all.filter((iv) => iv.state === "done").length,
            avgScore: this.state.avgScore === null ? "–" : this.state.avgScore.toFixed(1),
        };
    }

    parseUtc(value) {
        if (!value) return null;
        const d = new Date(value.replace(" ", "T") + "Z");
        return isNaN(d) ? null : d;
    }

    // Interviews grouped by local calendar day, for the visible month.
    get monthCells() {
        const first = this.state.ivMonth;
        const year = first.getFullYear();
        const month = first.getMonth();
        const offset = first.getDay(); // Sunday = 0
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const byDay = {};
        for (const iv of this.state.allInterviews) {
            const d = this.parseUtc(iv.scheduled_at);
            if (!d || d.getFullYear() !== year || d.getMonth() !== month) continue;
            (byDay[d.getDate()] = byDay[d.getDate()] || []).push(iv);
        }
        const now = new Date();
        const cells = [];
        for (let i = 0; i < offset; i++) cells.push({ key: "pad" + i, day: null });
        for (let day = 1; day <= daysInMonth; day++) {
            cells.push({
                key: "d" + day,
                day,
                items: (byDay[day] || []).sort((a, b) => (a.scheduled_at > b.scheduled_at ? 1 : -1)),
                isToday: now.getFullYear() === year && now.getMonth() === month && now.getDate() === day,
                selected: this.state.ivSelectedDay === day,
            });
        }
        return cells;
    }

    get monthLabel() {
        return this.state.ivMonth.toLocaleString("en-IN", { month: "long", year: "numeric" });
    }

    get selectedDayItems() {
        if (!this.state.ivSelectedDay) return null;
        const cell = this.monthCells.find((c) => c.day === this.state.ivSelectedDay);
        return cell ? cell.items : [];
    }

    get upcoming() {
        const now = new Date();
        return this.state.allInterviews
            .filter((iv) => iv.state === "scheduled")
            .filter((iv) => { const d = this.parseUtc(iv.scheduled_at); return d && d >= new Date(now.toDateString()); })
            .slice(0, 12);
    }

    setIvView(view) {
        this.state.ivView = view;
    }

    shiftMonth(step) {
        const m = this.state.ivMonth;
        this.state.ivMonth = new Date(m.getFullYear(), m.getMonth() + step, 1);
        this.state.ivSelectedDay = null;
    }

    selectDay(cell) {
        if (cell.day) this.state.ivSelectedDay = this.state.ivSelectedDay === cell.day ? null : cell.day;
    }

    async openSchedule() {
        const slots = this.quickSlots;
        this.state.form = {
            applicant_id: "", round: "interview_1", interview_type: "technical",
            when: slots[0] || "", custom: false, interviewer_id: session.uid || false,
            meeting_link: "", error: "",
        };
        this.state.scheduleOpen = true;
        try {
            const [applicants, users] = await Promise.all([
                this.orm.searchRead("kredily.hiring.applicant", [["active", "=", true]], ["partner_name", "display_name"], { order: "id desc", limit: 300 }),
                this.orm.searchRead("res.users", [["share", "=", false]], ["name"], { order: "name", limit: 100 }),
            ]);
            this.state.applicants = applicants;
            this.state.users = users;
        } catch (err) {
            this.notification.add(errorMessage(err), { type: "danger" });
        }
    }

    // Quick slots: 10:00 and 14:30 on the next two days, plus 11:00 and 16:00 on the second day.
    get quickSlots() {
        const pad = (n) => String(n).padStart(2, "0");
        const stamp = (d, h, m) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(h)}:${pad(m)}`;
        const base = new Date();
        const d1 = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 2);
        const d2 = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 3);
        return [stamp(d1, 10, 0), stamp(d1, 14, 30), stamp(d2, 11, 0), stamp(d2, 16, 0)];
    }

    slotLabel(value) {
        const d = new Date(value);
        return d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
    }

    selectSlot(value) {
        this.state.form.when = value;
        this.state.form.custom = false;
    }

    toggleCustomSlot() {
        this.state.form.custom = true;
    }

    closeSchedule() {
        this.state.scheduleOpen = false;
    }

    async saveSchedule() {
        const f = this.state.form;
        if (!f.applicant_id) { f.error = "Choose a candidate."; return; }
        if (!f.when) { f.error = "Pick a date and time."; return; }
        // datetime-local gives local time; the server stores UTC.
        const utc = new Date(f.when).toISOString().slice(0, 19).replace("T", " ");
        try {
            await this.orm.create("kredily.hiring.interview", [{
                applicant_id: parseInt(f.applicant_id, 10),
                round: f.round,
                interview_type: f.interview_type,
                meeting_link: f.meeting_link || false,
                interviewer_id: f.interviewer_id || false,
                scheduled_at: utc,
                state: "scheduled",
            }]);
            this.state.scheduleOpen = false;
            this.notification.add("Interview scheduled.", { type: "success" });
            await this.loadInterviews();
        } catch (err) {
            f.error = errorMessage(err);
        }
    }

    cancelInterview(iv) {
        return this.runAction("kredily.hiring.interview", "action_kredily_cancel", [iv.id], "Interview cancelled.")
            .then(() => this.loadInterviews());
    }

    setFormField(name, ev) {
        this.state.form[name] = ev.target.value;
    }

    roundColor(round) {
        return { interview_1: "#3b82f6", interview_2: "#8b5cf6", hr_round: "#22c55e" }[round] || "#f59e0b";
    }

    typeColor(type) {
        return { technical: "#3b82f6", hr: "#22c55e", video: "#8b5cf6", onsite: "#f59e0b" }[type] || "#64748b";
    }

    async loadScorecards() {
        const [cards] = await Promise.all([
            this.orm.searchRead(
                "kredily.hiring.scorecard", [],
                ["applicant_id", "interview_id", "round", "interviewer_id", "score", "recommendation", "notes",
                 "competency_technical", "competency_communication", "competency_problem_solving",
                 "competency_culture_fit", "competency_domain"],
                { order: "create_date desc, id desc", limit: 200 }),
            this.loadInterviews(),
        ]);
        this.state.scorecards = cards;
    }

    // ---- Scorecards view: stats, awaiting list, feedback, submit form ------

    get scStats() {
        const cards = this.state.scorecards;
        return {
            strongYes: cards.filter((c) => c.recommendation === "strong_yes").length,
            maybe: cards.filter((c) => c.recommendation === "maybe").length,
            submissions: cards.length,
        };
    }

    // Interviews that happened but have no scorecard yet.
    get scAwaiting() {
        const rated = new Set(this.state.scorecards.filter((c) => c.interview_id).map((c) => c.interview_id[0]));
        return this.state.allInterviews.filter((iv) => iv.state === "done" && !rated.has(iv.id));
    }

    // Interviews a scorecard can be written for (not cancelled).
    get scInterviewOptions() {
        return this.state.allInterviews.filter((iv) => iv.state !== "cancelled");
    }

    scAverage(card) {
        const parts = [card.competency_technical, card.competency_communication, card.competency_problem_solving,
                       card.competency_culture_fit, card.competency_domain].filter((v) => v);
        return parts.length ? (parts.reduce((a, b) => a + b, 0) / parts.length).toFixed(1) : String(card.score);
    }

    recommendationLabel(key) {
        return { strong_yes: "Strong Yes", yes: "Yes", maybe: "Maybe", no: "No", strong_no: "Strong No" }[key] || key;
    }

    openScorecard(iv = null) {
        this.state.scForm = {
            open: true,
            interview_id: iv ? String(iv.id) : "",
            technical: 5, communication: 5, problem_solving: 5, culture_fit: 5, domain: 5,
            recommendation: "strong_yes",
            notes: "",
            error: "",
            saving: false,
        };
    }

    closeScorecard() {
        this.state.scForm.open = false;
    }

    setScField(name, ev) {
        const value = ev.target.value;
        this.state.scForm[name] = ["technical", "communication", "problem_solving", "culture_fit", "domain"].includes(name)
            ? parseInt(value, 10) : value;
    }

    async submitScorecard() {
        const f = this.state.scForm;
        if (!f.interview_id) { f.error = "Choose an interview."; return; }
        const iv = this.state.allInterviews.find((x) => x.id === parseInt(f.interview_id, 10));
        if (!iv) { f.error = "That interview could not be found."; return; }
        const ratings = [f.technical, f.communication, f.problem_solving, f.culture_fit, f.domain];
        f.saving = true;
        try {
            await this.orm.create("kredily.hiring.scorecard", [{
                applicant_id: iv.applicant_id[0],
                interview_id: iv.id,
                round: iv.round,
                interviewer_id: session.uid || false,
                score: Math.round(ratings.reduce((a, b) => a + b, 0) / ratings.length),
                competency_technical: f.technical,
                competency_communication: f.communication,
                competency_problem_solving: f.problem_solving,
                competency_culture_fit: f.culture_fit,
                competency_domain: f.domain,
                recommendation: f.recommendation,
                notes: f.notes,
            }]);
            this.state.scForm.open = false;
            this.notification.add("Scorecard submitted.", { type: "success" });
            await this.loadScorecards();
        } catch (err) {
            f.error = errorMessage(err);
            f.saving = false;
        }
    }

    async loadApprovals() {
        const all = await this.orm.searchRead(
            "kredily.hiring.applicant", [["kredily_offer_state", "in", ["pending", "approved", "sent"]]],
            ["partner_name", "display_name", "job_id", "kredily_avg_score", "kredily_offer_state",
             "create_date", "write_date"],
            { order: "write_date desc" });
        this.state.approvals = all.filter((a) => a.kredily_offer_state !== "sent");
        this.state.decided = all.filter((a) => a.kredily_offer_state === "approved" || a.kredily_offer_state === "sent");
    }

    get apStats() {
        const now = new Date();
        const pending = this.state.approvals.filter((a) => a.kredily_offer_state === "pending").length;
        const inMonth = (value) => {
            const d = this.parseUtc(value);
            return d && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
        };
        const approvedMonth = this.state.decided.filter((a) => inMonth(a.write_date)).length;
        // Days from the offer being created to its last update (approval or send).
        const spans = this.state.decided.map((a) => {
            const start = this.parseUtc(a.create_date), end = this.parseUtc(a.write_date);
            return start && end ? (end - start) / 86400000 : null;
        }).filter((d) => d !== null);
        const avg = spans.length ? (spans.reduce((x, y) => x + y, 0) / spans.length).toFixed(1) + "d" : "–";
        return { pending, approvedMonth, avgDecision: avg };
    }

    // ---- Helpers used by the template -------------------------------------

    count(key) {
        if (!this.state.hub) return "–";
        return this.state.hub.tiles[key] ?? "–";
    }

    // Funnel shows the main hiring stages, with conversion measured from Applied.
    get hubFunnel() {
        const names = ["Applied", "Screened", "Interview 1", "Interview 2", "HR Round", "Offer Sent", "Hired"];
        const rows = (this.state.hub?.funnel || []).filter((r) => names.includes(r.name));
        const base = rows.find((r) => r.name === "Applied")?.count || 0;
        return rows
            .sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name))
            .map((r) => ({ ...r, pct: base ? Math.round((100 * r.count) / base) : 0 }));
    }

    get sourceRows() {
        const list = this.state.hub?.sources || [];
        const total = list.reduce((s, r) => s + r.count, 0) || 1;
        return list.map((r) => ({ ...r, pct: Math.round((100 * r.count) / total) }));
    }

    get autoPilotCount() {
        return this.state.hub?.total_applied ?? 0;
    }

    get briefing() {
        if (!this.state.hub) return "Loading your hiring queue…";
        const review = this.state.hub.needs_action.new_to_review;
        const approvals = this.state.hub.tiles.pending_approvals;
        return { review, approvals };
    }

    roundLabel(key) {
        return roundLabel(key);
    }

    formatWhen(value) {
        if (!value) return "";
        const d = new Date(value.replace(" ", "T") + "Z");
        return isNaN(d) ? value : d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    }

    cardsFor(stage) {
        const list = this.state.cards.filter((c) =>
            c.stage_id && c.stage_id[0] === stage.id &&
            (!this.state.jobFilter || (c.job_id && c.job_id[0] === this.state.jobFilter)) &&
            (!this.state.sourceFilter || (c.source_id && c.source_id[1] === this.state.sourceFilter)));
        if (this.state.autoPilot) {
            // Auto-Pilot ranks candidates by their average scorecard score (highest first).
            return [...list].sort((a, b) => (b.kredily_avg_score || 0) - (a.kredily_avg_score || 0));
        }
        return list;
    }

    get sourceNames() {
        const names = new Set();
        this.state.cards.forEach((c) => { if (c.source_id) names.add(c.source_id[1]); });
        return [...names].sort();
    }

    onSourceFilter(ev) {
        this.state.sourceFilter = ev.target.value;
    }

    toggleAutoPilot() {
        this.state.autoPilot = !this.state.autoPilot;
        this.notification.add(
            this.state.autoPilot
                ? "Auto-Pilot is ranking candidates by average scorecard score."
                : "Auto-Pilot is off.",
            { type: "info" });
    }

    // ---- Actions ----------------------------------------------------------

    async runAction(model, method, ids, okMessage) {
        try {
            await this.orm.call(model, method, [ids]);
            if (okMessage) this.notification.add(okMessage, { type: "success" });
            await this.reload();
        } catch (err) {
            this.notification.add(errorMessage(err), { type: "danger" });
        }
    }

    toggleRequisition(job) {
        const method = job.kredily_req_state === "open"
            ? "action_kredily_close_requisition" : "action_kredily_reopen_requisition";
        return this.runAction("hr.job", method, [job.id], job.kredily_req_state === "open" ? "Requisition closed." : "Requisition reopened.");
    }

    markInterviewDone(iv) {
        return this.runAction("kredily.hiring.interview", "action_kredily_mark_done", [iv.id], "Interview marked done.");
    }

    approveOffer(app) {
        return this.runAction("kredily.hiring.applicant", "action_kredily_approve_offer", [app.id], "Offer approved.");
    }

    sendOffer(app) {
        return this.runAction("kredily.hiring.applicant", "action_kredily_send_offer", [app.id], "Offer sent.");
    }

    // Pipeline drag and drop: move a candidate to another stage.
    onDragStart(ev, card) {
        this.state.dragId = card.id;
        if (ev.dataTransfer) {
            ev.dataTransfer.effectAllowed = "move";
            ev.dataTransfer.setData("text/plain", String(card.id));
        }
    }

    onDragOver(ev) {
        ev.preventDefault();
    }

    async onDrop(ev, stage) {
        ev.preventDefault();
        const id = this.state.dragId;
        this.state.dragId = null;
        if (!id) return;
        const card = this.state.cards.find((c) => c.id === id);
        if (!card || (card.stage_id && card.stage_id[0] === stage.id)) return;
        try {
            await this.orm.write("kredily.hiring.applicant", [id], { stage_id: stage.id });
            this.notification.add(`Moved to ${stage.name}.`, { type: "success" });
            await this.loadPipeline();
        } catch (err) {
            this.notification.add(errorMessage(err), { type: "danger" });
        }
    }

    onJobFilter(ev) {
        this.state.jobFilter = parseInt(ev.target.value, 10) || 0;
    }

    onKey(ev, fn) {
        if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            fn();
        }
    }
}

registry.category("actions").add("kredily_hiring_hub", KredilyHiringHub);
