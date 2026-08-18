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
};

const MONTHS = [
    "January","February","March","April","May","June",
    "July","August","September","October","November","December"
];

const COMPONENT_NAMES = [
    { value: 'incentive', label: 'Incentive' },
    { value: 'salary_advance', label: 'Salary Advance' },
    { value: 'salary_distribution_advance', label: 'salary distribution advance' },
    { value: 'salary_advance_paid', label: 'salary advance paid' },
    { value: 'extra_duties_15', label: 'EXTRA DUTIES TILL 15 TH' },
    { value: 'salary_advance_1', label: 'Salary Advance 1' },
    { value: 'salary_advance_2', label: 'Salary Advance 2' },
    { value: 'salary_advance_3', label: 'Salary Advance 3' },
];

function safeEval(expr, vars = {}) {
    if (!expr) return 0;
    const str = String(expr).trim();
    // Only allow numbers, operators, spaces, and known variable names
    const safe = str.replace(/\bCTC\b/g, String(vars.CTC || 0))
                    .replace(/\bBASIC\b/g, String(vars.BASIC || 0));
    if (!/^[\d\s\+\-\*\/\.\(\)]+$/.test(safe)) return parseFloat(str) || 0;
    try {
        // eslint-disable-next-line no-new-func
        return new Function(`return ${safe}`)() || 0;
    } catch {
        return 0;
    }
}

function generateTillMonths(fromYear, fromMonth) {
    const months = [];
    for (let i = 0; i < 13; i++) {
        let m = fromMonth + i;
        let y = fromYear;
        while (m > 12) { m -= 12; y++; }
        const shortMonth = MONTHS[m - 1].slice(0, 3);
        const shortYear = String(y).slice(2);
        months.push(`${shortMonth} ${shortYear}`);
    }
    return months;
}

class KredilyDashboard extends Component {
    static template = "kredily.Dashboard";

    setup() {
        this.rpc = useService("rpc");
        this.action = useService("action");
        this.menu = useService("menu");
        this.router = useService("router");
        const uid = session.uid;
        this.avatarUrl = `/web/image/res.users/${uid}/image_128`;
        const now = new Date();

        this.auditRecords = [
            { id:1, scheduleOn:'June 12, 2026, 3:25 p.m.', requestType:'Calculate Monthly Salary.', pass:1, fail:0, actionedBy:'BHAGWAN SINGH', isLink:false },
            { id:2, scheduleOn:'June 12, 2026, 3:25 p.m.', requestType:'Calculate Monthly Salary.', pass:1, fail:0, actionedBy:'BHAGWAN SINGH', isLink:false },
            { id:3, scheduleOn:'June 12, 2026, 3:25 p.m.', requestType:'Calculate Monthly Salary.', pass:1, fail:0, actionedBy:'BHAGWAN SINGH', isLink:false },
            { id:4, scheduleOn:'June 12, 2026, 3:22 p.m.', requestType:'Employee Update',            pass:1, fail:0, actionedBy:'BHAGWAN SINGH', isLink:false },
            { id:5, scheduleOn:'June 10, 2026, 5:11 p.m.', requestType:'Calculate Monthly Salary.', pass:1, fail:0, actionedBy:'Jaya Khandelwal', isLink:true },
            { id:6, scheduleOn:'June 10, 2026, 5:11 p.m.', requestType:'Calculate Monthly Salary.', pass:1, fail:0, actionedBy:'Jaya Khandelwal', isLink:true },
            { id:7, scheduleOn:'June 10, 2026, 5:11 p.m.', requestType:'Calculate Monthly Salary.', pass:1, fail:0, actionedBy:'Jaya Khandelwal', isLink:true },
            { id:8, scheduleOn:'June 10, 2026, 5:11 p.m.', requestType:'Calculate Monthly Salary.', pass:1, fail:0, actionedBy:'Jaya Khandelwal', isLink:true },
        ];
        this.state = useState({
            // Navigation
            activeMainTab: 'run',
            auditSearch: '',
            activeRunSubTab: 'run_payroll',
            activeStep: 'overview',
            activeAdhocTab: 'variable',
            activeMode: 'expert',

            // Period
            currentYear: now.getFullYear(),
            currentMonth: now.getMonth() + 1,
            currentMonthName: MONTHS[now.getMonth()],
            periodLabel: '',
            periodRange: '',
            pendingCount: 0,
            payrollId: null,

            // Overview data
            data: {
                total_employees: 0, new_employees: 0,
                payroll_completed: 0, new_payroll_completed: 0,
                gross_pay: 0, net_pay: 0, total_payout: 0,
                income_tax: 0, pf: 0, esi: 0, pt: 0, payslips_generated: 0,
            },

            // Variable tab
            variableList: [],
            variableSearch: '',

            // Adhoc tab
            adhocList: [],
            adhocSearch: '',
            selectedAdhocIds: [],

            // Attendance & Leave step
            activeAttTab: 'attendance',
            attSearch: '',
            attList: [], attTotal: 0, attPage: 1, attPages: 1,
            leaveList: [], leaveTotal: 0, leavePage: 0, leavePages: 0,
            otList: [], otTotal: 0, otPage: 1, otPages: 1,

            // Inline editing
            attEditId: null, attEditVal: '',
            otEditId: null, otEditVal: '',

            // Salary Revision
            srList: [], srTotal: 0, srPage: 1, srPages: 1,
            srSearch: '', srPerPage: 20, srSelectedIds: [],
            srShowDropdown: false,

            // Tax Override
            txTab: 'income_tax',
            txList: [], txTotal: 0, txPage: 1, txPages: 1,
            txSearch: '', txPerPage: 20,
            txEditId: null, txEditAmount: '', txEditAmountYtd: '',
            txSelectedIds: [],
            txShowExportModal: false,
            txShowPerPageDropdown: false,

            // Pay Register
            prList: [], prTotal: 0, prPage: 1, prPages: 1,
            prSearch: '', prHasChanges: true,
            prSelectedIds: [], prSelectedNetPay: 0,
            prLopEditId: null, prLopEditVal: '',
            prFilterCol: 'dept_pan',
            prShowFilterDrop: false,
            prShowConfirmModal: false, prVerifiedCheck: false, prShowSuccessModal: false,

            // Payout
            poList: [], poTotal: 0, poPage: 1, poPages: 1,
            poSearch: '', poPerPage: 20,
            poSelectedIds: [], poSelectedNetPay: 0,
            poShowPerPageDrop: false,
            poCounts: { paid: 0, initiated: 0, failed: 0, unpaid: 0, pending: 0, uncertain: 0, approval_pending: 0 },

            // Employee autocomplete (Adhoc dialog)
            empSuggestions: [],
            showEmpSuggestions: false,
            empHighlightIdx: -1,
            empSelectedId: null,

            // Wage Based Inputs
            wgTab: 'hourly_wage',
            wgList: [], wgTotal: 0, wgPage: 1, wgPages: 1,
            wgSearch: '', wgPerPage: 20,
            wgSelectedIds: [],
            wgShowPerPageDropdown: false,
            wgShowConfirmModal: false,
            wgShowExportModal: false,
            wgEditId: null,
            wgEditWage: '', wgEditUnits: '', wgEditOt: '', wgEditOtHrs: '',

            // Salary on Hold
            shList: [], shTotal: 0, shPage: 1, shPages: 1,
            shSearch: '', shPerPage: 20, shSelectedIds: [],
            shShowDropdown: false,
            shShowDialog: false,
            shDialogEmpName: '', shDialogEmpId: null,
            shDialogPayAction: 'on_hold',
            shDialogError: '',
            shEmpSuggestions: [], shShowEmpSuggestions: false, shEmpHighlightIdx: -1,

            // Assign Structure
            asAnnual: true,
            asSearch: '',
            asPage: 1,
            asPages: 1,
            asTotal: 0,
            asSelectedIds: [],
            asLoading: false,
            asRows: [],
            asImportModalOpen: false,
            asImportCb1: false,
            asImportCb2: false,
            asImportCb3: false,
            asImportMsg: '',
            asImportMsgType: '',
            // Edit modal
            asShowEditModal: false,
            asEditEmpId: null,
            asEditEmpName: '',
            asEditEffectiveDate: '',
            asEditCtc: '',
            asEditOvertime: '',
            asEditBasic: '',
            asEditHra: '',
            // Assign dialog
            asShowAssignDialog: false,
            asAssignStructureId: null,
            asAssignEffectiveDate: '',
            asAssignError: '',
            asStructureList: [],

            // Create Structure
            csSelectedId: 1,
            csShowCreateTypes: false,
            csCreateType: 'regular',
            csEditingName: false,
            csNameInput: '',
            csStructures: [
                { id: 1,  name: 'Sample Salary Structure 1',  employees: 94 },
                { id: 2,  name: 'SANSKAAR VALLY DRIVER',          employees: 1  },
                { id: 25, name: 'Job based Wage',             employees: 0  },
                { id: 26, name: 'Contractor Salary Structure', employees: 0  },
                { id: 3,  name: 'Custom Salary Structure_3',  employees: 0  },
                { id: 4,  name: 'Custom Salary Structure_4',  employees: 0  },
                { id: 5,  name: 'Custom Salary Structure_5',  employees: 0  },
                { id: 6,  name: 'Custom Salary Structure_6',  employees: 0  },
                { id: 7,  name: 'Custom Salary Structure_7',  employees: 0  },
                { id: 8,  name: 'Custom Salary Structure_8',  employees: 0  },
                { id: 9,  name: 'Custom Salary Structure_9',  employees: 0  },
                { id: 10, name: 'Custom Salary Structure_10', employees: 0  },
                { id: 11, name: 'Custom Salary Structure_11', employees: 0  },
                { id: 12, name: 'Custom Salary Structure_12', employees: 0  },
                { id: 13, name: 'Custom Salary Structure_13', employees: 0  },
                { id: 14, name: 'Custom Salary Structure_14', employees: 0  },
                { id: 15, name: 'Custom Salary Structure_15', employees: 0  },
                { id: 16, name: 'Custom Salary Structure_16', employees: 0  },
                { id: 17, name: 'Custom Salary Structure_17', employees: 0  },
                { id: 18, name: 'Custom Salary Structure_18', employees: 0  },
                { id: 19, name: 'Custom Salary Structure_19', employees: 0  },
                { id: 20, name: 'Custom Salary Structure_20', employees: 0  },
                { id: 21, name: 'Custom Salary Structure_21', employees: 0  },
                { id: 22, name: 'Custom Salary Structure_22', employees: 0  },
                { id: 23, name: 'Custom Salary Structure_23', employees: 0  },
                { id: 24, name: 'Custom Salary Structure_24', employees: 0  },
            ],

            // Advanced Settings
            activeAdvTab: 'payroll_settings',
            activeAdvInnerTab: 'pay_settings',
            activePtInnerTab: 'overview',
            ptList: [], ptTotal: 0, ptPage: 1, ptPages: 1,
            ptSearch: '', ptPerPage: 20,

            // Declaration Settings
            declWindowEnabled: true,
            declEditMode: false,
            declPeriodTab: 'monthly',
            declMonthlyFrom: '', declMonthlyTo: '',
            declCutoffFrom: '', declCutoffTo: '',
            declYearlyFrom: '', declYearlyTo: '',
            declApplyAll: false,
            declSelectedEmps: [],
            declMandatoryProof: false,
            declEmpQuery: '',
            declEmpSuggestions: [],
            declShowEmpSugg: false,
            // saved snapshot for cancel
            _declSnapshot: null,
            advDropOpen: null,
            advSettings: {
                payCycleFrom: 1,
                payCycleTo: 31,
                attCycleFrom: 1,
                attCycleTo: 31,
                attCycleEnabled: false,
                payoutDate: 7,
                payoutDateEnabled: false,
                dojCutOff: 15,
                dojCutOffEnabled: false,
                decimalPayslip: false,
                wageESIOvertime: false,
                enableDA: false,
                daPercentage: 0,
            },
            advSettingsSaved: {
                payCycleFrom: 1,
                payCycleTo: 31,
                attCycleFrom: 1,
                attCycleTo: 31,
                attCycleEnabled: false,
                payoutDate: 7,
                payoutDateEnabled: false,
                dojCutOff: 15,
                dojCutOffEnabled: false,
                decimalPayslip: false,
                wageESIOvertime: false,
                enableDA: false,
                daPercentage: 0,
            },

            // Setup Payroll
            activeSetupTab: 'payroll_settings',
            setupPayCycleDropdown: false,
            setupSettings: {
                payCycleFrom: 1,
                payCycleTo: 31,
                hasPF: true,
                employeeContribution: '',
                pfCeiling: true,
                hasESI: true,
                hasPT: false,
            },

            // Statutory & Reports
            statOpen: {
                pf_ecr: false, pf_bulk_add: false,
                bulk_kyc: false, bulk_exit: false, esi: false,
            },

            // Add/Edit dialog
            showDialog: false,
            dialogMode: 'add',   // 'add' or 'edit'
            editingId: null,
            showFormulaHelp: false,
            dialogForm: {
                employee_name: '',
                component_type: 'earning',
                component_name: 'incentive',
                amount: '',
                frequency: 'one_time',
                till_month: '',
            },
            dialogError: '',
            tillMonths: [],

            // App switcher (9-square icon)
            showAppSwitcher: false,
            showAppsGrid: false,
            showLinkTracker: false,
            appsGridSearch: '',
            installedApps: [],
            installedAppsLoading: false,
        });

        onWillStart(async () => {
            await this.loadData();
        });

        this.router.replaceState({ kd_view: 'dashboard' });
        this._onKdPopState = () => {
            const target = this.router.current.hash.kd_view;
            if (target && target !== 'dashboard' && KD_ACTION_BY_VIEW[target]) {
                this.action.doAction(KD_ACTION_BY_VIEW[target]);
            }
        };
        onMounted(() => {
            window.addEventListener('popstate', this._onKdPopState);
        });
        onWillUnmount(() => {
            window.removeEventListener('popstate', this._onKdPopState);
        });

        this._asSearchTimer = null;

        this._closeDropdowns = () => {
            this.state.srShowDropdown = false;
            this.state.shShowDropdown = false;
            this.state.showEmpSuggestions = false;
            this.state.shShowEmpSuggestions = false;
            this.state.prShowFilterDrop = false;
            this.state.poShowPerPageDrop = false;
            this.state.setupPayCycleDropdown = false;
            this.state.advDropOpen = null;
            this.state.declShowEmpSugg = false;
            this.state.showAppSwitcher = false;
        };
        onMounted(() => {
            document.addEventListener('click', this._closeDropdowns);
            document.body.classList.add('kredily-active');
        });
        onWillUnmount(() => {
            document.removeEventListener('click', this._closeDropdowns);
            document.body.classList.remove('kredily-active');
        });
    }

    openDirectory() {
        this.router.pushState({ kd_view: 'directory' });
        this.action.doAction('kredily.action_kredily_directory');
    }

    openHome() {
        this.router.pushState({ kd_view: 'home' });
        this.action.doAction('kredily.action_kredily_home');
    }

    // ── App switcher (9-square icon) ─────────────────────────

    toggleAppSwitcher(ev) {
        ev.stopPropagation();
        this.state.showAppSwitcher = !this.state.showAppSwitcher;
    }

    openLinkTracker() {
        this.state.showAppSwitcher = false;
        this.state.showLinkTracker = true;
    }

    closeLinkTracker() {
        this.state.showLinkTracker = false;
    }

    async openAppsGrid() {
        this.state.showAppSwitcher = false;
        this.state.showAppsGrid = true;
        this.state.appsGridSearch = '';
        if (!this.state.installedApps.length) {
            this.state.installedAppsLoading = true;
            try {
                const apps = this.menu.getApps().filter((app) => app.actionID);
                apps.sort((a, b) => a.name.localeCompare(b.name));
                this.state.installedApps = apps;
            } catch (e) {
                console.error('Error loading apps:', e);
            } finally {
                this.state.installedAppsLoading = false;
            }
        }
    }

    closeAppsGrid() {
        this.state.showAppsGrid = false;
    }

    onAppsGridSearch(ev) {
        this.state.appsGridSearch = ev.target.value;
    }

    get filteredInstalledApps() {
        const q = this.state.appsGridSearch.trim().toLowerCase();
        if (!q) return this.state.installedApps;
        return this.state.installedApps.filter((app) => app.name.toLowerCase().includes(q));
    }

    getAppIconUrl(app) {
        if (app.webIconData) {
            return `data:${app.webIconDataMimetype || 'image/png'};base64,${app.webIconData}`;
        }
        if (app.webIcon && app.webIcon.includes(',')) {
            const [module, ...rest] = app.webIcon.split(',');
            return `/${module}/${rest.join(',')}`;
        }
        return '/web/static/img/default_icon_app.png';
    }

    selectApp(app) {
        this.state.showAppsGrid = false;
        this.menu.selectMenu(app);
    }

    openSettings() {
        this.state.showAppSwitcher = false;
        this.action.doAction('base_setup.action_general_configuration');
    }

    // ── Data loading ──────────────────────────────────────────

    async loadData() {
        const y = this.state.currentYear;
        const m = String(this.state.currentMonth).padStart(2, '0');
        try {
            const result = await this.rpc('/kredily/dashboard/data', { period_start: `${y}-${m}-01` });
            this.state.data = result;
            this.state.payrollId = result.payroll_id;
            this.state.currentMonthName = MONTHS[this.state.currentMonth - 1];
            this.state.periodLabel = result.period_label;
            this.state.pendingCount = result.pending_count;
            this.state.periodRange = this._formatRange(result.period_start, result.period_end);
            this.state.tillMonths = generateTillMonths(this.state.currentYear, this.state.currentMonth);
            if (this.state.dialogForm.till_month === '' && this.state.tillMonths.length) {
                this.state.dialogForm.till_month = this.state.tillMonths[0];
            }
            if (this.state.activeStep === 'variable_adhoc') {
                await this.loadAdhocData();
            }
        } catch (e) {
            console.error('Kredily load error:', e);
        }
    }

    async loadAdhocData() {
        if (!this.state.payrollId) return;
        try {
            const [adhoc, variable] = await Promise.all([
                this.rpc('/kredily/adhoc/list', { payroll_id: this.state.payrollId }),
                this.rpc('/kredily/variable/list', { payroll_id: this.state.payrollId }),
            ]);
            this.state.adhocList = adhoc || [];
            this.state.variableList = variable || [];
        } catch (e) {
            console.error('Adhoc load error:', e);
        }
    }

    // ── Navigation ────────────────────────────────────────────

    setMainTab(tab) { this.state.activeMainTab = tab; }

    get filteredAuditRecords() {
        const q = (this.state.auditSearch || '').toLowerCase();
        if (!q) return this.auditRecords;
        return this.auditRecords.filter(r =>
            r.requestType.toLowerCase().includes(q) ||
            r.actionedBy.toLowerCase().includes(q)
        );
    }

    onAuditSearch(ev) { this.state.auditSearch = ev.target.value; }

    // ── Advanced Settings ─────────────────────────────────────

    get advDays() { return Array.from({ length: 31 }, (_, i) => i + 1); }

    get advSettingsDirty() {
        const a = this.state.advSettings, b = this.state.advSettingsSaved;
        return Object.keys(a).some((k) => a[k] !== b[k]);
    }

    async setAdvTab(tab) {
        this.state.activeAdvTab = tab;
        this.state.advDropOpen = null;
        if (tab === 'pt') await this._loadPtOverview(1);
    }
    setAdvInnerTab(tab) { this.state.activeAdvInnerTab = tab; this.state.advDropOpen = null; }

    async setPtInnerTab(tab) {
        this.state.activePtInnerTab = tab;
        if (tab === 'overview') await this._loadPtOverview(1);
    }

    async _loadPtOverview(page) {
        const p = page || this.state.ptPage;
        try {
            const r = await this.rpc('/kredily/pt_overview/list', {
                page: p,
                per_page: this.state.ptPerPage,
                search: this.state.ptSearch,
            });
            this.state.ptList = r.rows || [];
            this.state.ptTotal = r.total || 0;
            this.state.ptPage = r.page || 1;
            this.state.ptPages = r.pages || 1;
        } catch(e) { console.error('PT overview load error', e); }
    }

    onPtSearch(ev) {
        this.state.ptSearch = ev.target.value;
        this._loadPtOverview(1);
    }

    async ptGoPage(p) {
        if (p < 1 || p > this.state.ptPages) return;
        await this._loadPtOverview(p);
    }

    get ptPageNumbers() {
        const total = this.state.ptPages;
        if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
        const cur = this.state.ptPage;
        let start = Math.max(1, cur - 3);
        let end = Math.min(total, start + 6);
        if (end - start < 6) start = Math.max(1, end - 6);
        return Array.from({ length: end - start + 1 }, (_, i) => start + i);
    }

    ptExport() {
        const list = this.state.ptList;
        if (!list.length) return;
        const header = ['ID', 'Employee Name', 'Work Location', 'PT Applicable', 'PT State', 'PT Amount'];
        const rows = list.map(r => [r.entry_id, r.employee_name, r.work_location, r.pt_applicable ? 'Yes' : 'No', r.pt_state, r.pt_amount]);
        const csv = [header, ...rows].map(r => r.join(',')).join('\n');
        const a = document.createElement('a');
        a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
        a.download = 'pt_overview.csv';
        a.click();
    }

    // ── Declaration Settings ───────────────────────────────────

    toggleDeclWindow() {
        this.state.declWindowEnabled = !this.state.declWindowEnabled;
        if (!this.state.declWindowEnabled) this.state.declEditMode = false;
    }

    toggleMandatoryProof() {
        this.state.declMandatoryProof = !this.state.declMandatoryProof;
    }

    toggleDeclEditMode() {
        if (!this.state.declEditMode) {
            // save snapshot for cancel
            this.state._declSnapshot = {
                declPeriodTab: this.state.declPeriodTab,
                declMonthlyFrom: this.state.declMonthlyFrom,
                declMonthlyTo: this.state.declMonthlyTo,
                declCutoffFrom: this.state.declCutoffFrom,
                declCutoffTo: this.state.declCutoffTo,
                declYearlyFrom: this.state.declYearlyFrom,
                declYearlyTo: this.state.declYearlyTo,
                declApplyAll: this.state.declApplyAll,
                declSelectedEmps: [...this.state.declSelectedEmps],
            };
            this.state.declEditMode = true;
        } else {
            this.state.declEditMode = false;
        }
    }

    cancelDeclEdit() {
        if (this.state._declSnapshot) {
            const s = this.state._declSnapshot;
            Object.assign(this.state, s);
        }
        this.state.declEditMode = false;
        this.state.declEmpQuery = '';
        this.state.declEmpSuggestions = [];
        this.state.declShowEmpSugg = false;
    }

    saveDeclSettings() {
        this.state._declSnapshot = null;
        this.state.declEditMode = false;
        this.state.declEmpQuery = '';
        this.state.declEmpSuggestions = [];
        this.state.declShowEmpSugg = false;
    }

    setDeclPeriodTab(tab) { this.state.declPeriodTab = tab; }

    async onDeclEmpInput(ev) {
        const q = ev.target.value;
        this.state.declEmpQuery = q;
        if (!q.trim()) {
            this.state.declEmpSuggestions = [];
            this.state.declShowEmpSugg = false;
            return;
        }
        try {
            const res = await this.rpc('/kredily/employees/search', { query: q, limit: 15 });
            const alreadyIds = this.state.declSelectedEmps.map(e => e.id);
            this.state.declEmpSuggestions = (res || []).filter(e => !alreadyIds.includes(e.id));
            this.state.declShowEmpSugg = this.state.declEmpSuggestions.length > 0;
        } catch(e) { console.error('Decl emp search error', e); }
    }

    addDeclEmp(emp) {
        if (!this.state.declSelectedEmps.find(e => e.id === emp.id)) {
            this.state.declSelectedEmps = [...this.state.declSelectedEmps, emp];
        }
        this.state.declApplyAll = false;
        this.state.declEmpQuery = '';
        this.state.declEmpSuggestions = [];
        this.state.declShowEmpSugg = false;
    }

    removeDeclEmp(id) {
        this.state.declSelectedEmps = this.state.declSelectedEmps.filter(e => e.id !== id);
    }

    toggleAdvDrop(key) {
        this.state.advDropOpen = this.state.advDropOpen === key ? null : key;
    }

    setAdvCycle(field, val) {
        this.state.advSettings[field] = val;
        this.state.advDropOpen = null;
    }

    toggleAdvBool(field) {
        this.state.advSettings[field] = !this.state.advSettings[field];
    }

    setAdvNumber(field, val) {
        this.state.advSettings[field] = parseFloat(val) || 0;
    }

    advSave() {
        this.state.advSettingsSaved = Object.assign({}, this.state.advSettings);
    }

    advCancel() {
        if (this.state.advSettingsSaved) {
            this.state.advSettings = Object.assign({}, this.state.advSettingsSaved);
        }
    }

    // ── Setup Payroll ─────────────────────────────────────────

    get payCycleDays() {
        return Array.from({ length: 31 }, (_, i) => i + 1);
    }

    async setSetupTab(tab) {
        this.state.activeSetupTab = tab;
        if (tab === 'assign_structure') await this._loadAssignStructure(1);
    }

    togglePayCycleDropdown() { this.state.setupPayCycleDropdown = !this.state.setupPayCycleDropdown; }

    selectPayCycleFrom(day) {
        this.state.setupSettings.payCycleFrom = day;
        this.state.setupPayCycleDropdown = false;
    }

    togglePF() { this.state.setupSettings.hasPF = !this.state.setupSettings.hasPF; }
    togglePFCeiling() { this.state.setupSettings.pfCeiling = !this.state.setupSettings.pfCeiling; }
    toggleESI() { this.state.setupSettings.hasESI = !this.state.setupSettings.hasESI; }
    togglePT() { this.state.setupSettings.hasPT = !this.state.setupSettings.hasPT; }

    onContributionChange(ev) { this.state.setupSettings.employeeContribution = ev.target.value; }

    // ─────────────────────────────────────────────────────────

    async setRunSubTab(sub) {
        this.state.activeRunSubTab = sub;
        if (sub === 'register') await this._loadPayRegister();
        if (sub === 'payout') await this._loadPayout();
    }
    setMode(mode) { this.state.activeMode = mode; }

    async setStep(step) {
        this.state.activeStep = step;
        if (step === 'variable_adhoc') {
            await this.loadAdhocData();
        } else if (step === 'attendance') {
            await this.loadAttendanceData();
        } else if (step === 'salary_revision') {
            await this._loadSalaryRevision();
        } else if (step === 'salary_hold') {
            await this._loadSalaryHold();
        } else if (step === 'tax_override') {
            await this._loadTaxOverride();
        } else if (step === 'wage_inputs') {
            await this._loadWageInputs();
        }
    }

    // ── Attendance / Leave / Overtime ────────────────────────

    async setAttTab(tab) {
        this.state.activeAttTab = tab;
        this.state.attSearch = '';
        this.state.attEditId = null;
        this.state.otEditId = null;
        if (tab === 'attendance') await this._loadAtt();
        else if (tab === 'leave') await this._loadLeave();
        else if (tab === 'overtime') await this._loadOt();
    }

    async loadAttendanceData() {
        await Promise.all([this._loadAtt(), this._loadLeave(), this._loadOt()]);
    }

    async _loadAtt(page) {
        if (!this.state.payrollId) return;
        const p = page || this.state.attPage;
        try {
            const r = await this.rpc('/kredily/attendance/list', {
                payroll_id: this.state.payrollId, page: p, per_page: 50, search: this.state.attSearch,
            });
            this.state.attList = r.rows || [];
            this.state.attTotal = r.total || 0;
            this.state.attPage = r.page || 1;
            this.state.attPages = r.pages || 1;
        } catch(e) { console.error('Att load error', e); }
    }

    async _loadLeave(page) {
        if (!this.state.payrollId) return;
        const p = page || this.state.leavePage || 1;
        try {
            const r = await this.rpc('/kredily/leave/list', {
                payroll_id: this.state.payrollId, page: p, per_page: 50, search: this.state.attSearch,
            });
            this.state.leaveList = r.rows || [];
            this.state.leaveTotal = r.total || 0;
            this.state.leavePage = r.page || 0;
            this.state.leavePages = r.pages || 0;
        } catch(e) { console.error('Leave load error', e); }
    }

    async _loadOt(page) {
        if (!this.state.payrollId) return;
        const p = page || this.state.otPage;
        try {
            const r = await this.rpc('/kredily/overtime/list', {
                payroll_id: this.state.payrollId, page: p, per_page: 50, search: this.state.attSearch,
            });
            this.state.otList = r.rows || [];
            this.state.otTotal = r.total || 0;
            this.state.otPage = r.page || 1;
            this.state.otPages = r.pages || 1;
        } catch(e) { console.error('OT load error', e); }
    }

    onAttSearch(ev) {
        this.state.attSearch = ev.target.value;
        if (this.state.activeAttTab === 'attendance') this._loadAtt(1);
        else if (this.state.activeAttTab === 'leave') this._loadLeave(1);
        else this._loadOt(1);
    }

    toggleAllAtt(ev) {}

    get attPaginationLabel() {
        const { attTotal, attPage, attList } = this.state;
        if (!attTotal) return '0 to 0 of 0';
        const start = (attPage - 1) * 50 + 1;
        const end = start + attList.length - 1;
        return `${start} to ${end} of ${attTotal}`;
    }
    get leavePaginationLabel() {
        const { leaveTotal, leavePage, leaveList } = this.state;
        if (!leaveTotal) return '0 to 0 of 0';
        const start = (leavePage - 1) * 50 + 1;
        const end = start + leaveList.length - 1;
        return `${start} to ${end} of ${leaveTotal}`;
    }
    get otPaginationLabel() {
        const { otTotal, otPage, otList } = this.state;
        if (!otTotal) return '0 to 0 of 0';
        const start = (otPage - 1) * 50 + 1;
        const end = start + otList.length - 1;
        return `${start} to ${end} of ${otTotal}`;
    }

    async attGoPage(p) {
        if (p < 1 || p > this.state.attPages) return;
        await this._loadAtt(p);
    }
    async otGoPage(p) {
        if (p < 1 || p > this.state.otPages) return;
        await this._loadOt(p);
    }

    // Inline editing - Attendance
    startAttEdit(row) {
        this.state.attEditId = row.id;
        this.state.attEditVal = String(row.total_lop);
    }
    onAttEditInput(ev) { this.state.attEditVal = ev.target.value; }
    onAttEditKeydown(ev) {
        if (ev.key === 'Enter') this.saveAttEdit(this.state.attEditId);
        if (ev.key === 'Escape') this.state.attEditId = null;
    }
    async saveAttEdit(id) {
        try {
            const updated = await this.rpc('/kredily/attendance/update', {
                record_id: id, total_lop: parseInt(this.state.attEditVal) || 0,
            });
            if (updated) {
                const idx = this.state.attList.findIndex(r => r.id === id);
                if (idx !== -1) this.state.attList[idx] = updated;
            }
        } catch(e) { console.error('Save att error', e); }
        this.state.attEditId = null;
    }

    // Inline editing - Overtime
    startOtEdit(row) {
        this.state.otEditId = row.id;
        this.state.otEditVal = String(row.overtime_pay);
    }
    onOtEditInput(ev) { this.state.otEditVal = ev.target.value; }
    onOtEditKeydown(ev) {
        if (ev.key === 'Enter') this.saveOtEdit(this.state.otEditId);
        if (ev.key === 'Escape') this.state.otEditId = null;
    }
    async saveOtEdit(id) {
        try {
            const updated = await this.rpc('/kredily/overtime/update', {
                record_id: id, overtime_pay: parseFloat(this.state.otEditVal) || 0,
            });
            if (updated) {
                const idx = this.state.otList.findIndex(r => r.id === id);
                if (idx !== -1) this.state.otList[idx] = updated;
            }
        } catch(e) { console.error('Save OT error', e); }
        this.state.otEditId = null;
    }

    openAddAttDialog() { /* TODO: implement add attendance dialog */ }

    // ── Salary Revision ───────────────────────────────────────

    async _loadSalaryRevision(page) {
        if (!this.state.payrollId) return;
        const p = page || this.state.srPage;
        try {
            const r = await this.rpc('/kredily/salary_revision/list', {
                payroll_id: this.state.payrollId,
                page: p,
                per_page: this.state.srPerPage,
                search: this.state.srSearch,
            });
            this.state.srList = r.rows || [];
            this.state.srTotal = r.total || 0;
            this.state.srPage = r.page || 1;
            this.state.srPages = r.pages || 1;
        } catch (e) { console.error('SR load error:', e); }
    }

    onSrSearch(ev) {
        this.state.srSearch = ev.target.value;
        this._loadSalaryRevision(1);
    }

    get srPaginationLabel() {
        const { srTotal, srPage, srList, srPerPage } = this.state;
        if (!srTotal) return '0 to 0 of 0';
        const start = (srPage - 1) * srPerPage + 1;
        const end = start + srList.length - 1;
        return `${start} to ${end} of ${srTotal}`;
    }

    async srGoPage(p) {
        if (p < 1 || p > this.state.srPages) return;
        await this._loadSalaryRevision(p);
    }

    toggleAllSr(ev) {
        if (ev.target.checked) {
            this.state.srSelectedIds = this.state.srList.map(r => r.id);
        } else {
            this.state.srSelectedIds = [];
        }
    }

    toggleSrRow(id) {
        const idx = this.state.srSelectedIds.indexOf(id);
        if (idx === -1) this.state.srSelectedIds.push(id);
        else this.state.srSelectedIds.splice(idx, 1);
    }

    isSrSelected(id) { return this.state.srSelectedIds.includes(id); }

    srExport() { /* placeholder */ }

    toggleSrShowDropdown() {
        this.state.srShowDropdown = !this.state.srShowDropdown;
    }

    async setSrPerPage(opt) {
        this.state.srPerPage = opt === 'All' ? 9999 : opt;
        this.state.srShowDropdown = false;
        await this._loadSalaryRevision(1);
    }

    // ── Salary on Hold ────────────────────────────────────────

    async _loadSalaryHold(page) {
        if (!this.state.payrollId) return;
        const p = page || this.state.shPage;
        try {
            const r = await this.rpc('/kredily/salary_hold/list', {
                payroll_id: this.state.payrollId,
                page: p,
                per_page: this.state.shPerPage,
                search: this.state.shSearch,
            });
            this.state.shList   = r.rows  || [];
            this.state.shTotal  = r.total || 0;
            this.state.shPage   = r.page  || 1;
            this.state.shPages  = r.pages || 1;
        } catch (e) { console.error('SH load error:', e); }
    }

    onShSearch(ev) {
        this.state.shSearch = ev.target.value;
        this._loadSalaryHold(1);
    }

    async shGoPage(p) {
        if (p < 1 || p > this.state.shPages) return;
        await this._loadSalaryHold(p);
    }

    toggleShShowDropdown() { this.state.shShowDropdown = !this.state.shShowDropdown; }

    async setShPerPage(opt) {
        this.state.shPerPage = opt === 'All' ? 9999 : opt;
        this.state.shShowDropdown = false;
        await this._loadSalaryHold(1);
    }

    async deleteShEntry(id) {
        try {
            await this.rpc('/kredily/salary_hold/delete', { record_id: id });
            await this._loadSalaryHold();
        } catch (e) { console.error('SH delete error:', e); }
    }

    // ── Salary on Hold dialog ─────────────────────────────────

    openShDialog() {
        this.state.shShowDialog     = true;
        this.state.shDialogEmpName  = '';
        this.state.shDialogEmpId    = null;
        this.state.shDialogPayAction = 'on_hold';
        this.state.shDialogError    = '';
        this.state.shEmpSuggestions = [];
        this.state.shShowEmpSuggestions = false;
        this.state.shEmpHighlightIdx = -1;
    }

    closeShDialog() {
        this.state.shShowDialog = false;
        this.state.shShowEmpSuggestions = false;
    }

    async onShEmpInput(ev) {
        const q = ev.target.value;
        this.state.shDialogEmpName = q;
        this.state.shDialogEmpId   = null;
        if (!q.trim()) {
            this.state.shEmpSuggestions = [];
            this.state.shShowEmpSuggestions = false;
            return;
        }
        try {
            const res = await this.rpc('/kredily/employees/search', { query: q, limit: 15 });
            this.state.shEmpSuggestions     = res || [];
            this.state.shEmpHighlightIdx    = -1;
            this.state.shShowEmpSuggestions = this.state.shEmpSuggestions.length > 0;
        } catch (e) { console.error('SH emp search:', e); }
    }

    onShEmpFocus() {
        if (this.state.shEmpSuggestions.length > 0) this.state.shShowEmpSuggestions = true;
    }

    onShEmpKeydown(ev) {
        const list = this.state.shEmpSuggestions;
        if (!this.state.shShowEmpSuggestions || !list.length) return;
        if (ev.key === 'ArrowDown') {
            ev.preventDefault();
            this.state.shEmpHighlightIdx = Math.min(this.state.shEmpHighlightIdx + 1, list.length - 1);
        } else if (ev.key === 'ArrowUp') {
            ev.preventDefault();
            this.state.shEmpHighlightIdx = Math.max(this.state.shEmpHighlightIdx - 1, 0);
        } else if (ev.key === 'Enter' && this.state.shEmpHighlightIdx >= 0) {
            ev.preventDefault();
            this.selectShEmp(list[this.state.shEmpHighlightIdx]);
        } else if (ev.key === 'Escape') {
            this.state.shShowEmpSuggestions = false;
        }
    }

    selectShEmp(emp) {
        this.state.shDialogEmpName      = emp.name;
        this.state.shDialogEmpId        = emp.id;
        this.state.shShowEmpSuggestions = false;
        this.state.shEmpSuggestions     = [];
        this.state.shEmpHighlightIdx    = -1;
    }

    onShPayActionChange(ev) { this.state.shDialogPayAction = ev.target.value; }

    async saveShDialog() {
        if (!this.state.shDialogEmpName.trim()) {
            this.state.shDialogError = 'Please select an employee.';
            return;
        }
        try {
            await this.rpc('/kredily/salary_hold/create', {
                payroll_id:    this.state.payrollId,
                employee_id:   this.state.shDialogEmpId,
                employee_name: this.state.shDialogEmpName,
                pay_action:    this.state.shDialogPayAction,
            });
            this.state.shShowDialog = false;
            await this._loadSalaryHold(1);
        } catch (e) {
            this.state.shDialogError = 'Failed to save. Please try again.';
            console.error('SH save error:', e);
        }
    }

    // ── Pay Register ──────────────────────────────────────────

    async _loadPayRegister(page) {
        if (!this.state.payrollId) return;
        const p = page || this.state.prPage;
        try {
            const r = await this.rpc('/kredily/pay_register/list', {
                payroll_id: this.state.payrollId, page: p, per_page: 100,
                search: this.state.prSearch,
            });
            this.state.prList = r.rows || [];
            this.state.prTotal = r.total || 0;
            this.state.prPage = r.page || 1;
            this.state.prPages = r.pages || 1;
            this._recalcPrNetPay();
        } catch(e) { console.error('PR load error', e); }
    }

    onPrSearch(ev) {
        this.state.prSearch = ev.target.value;
        this._loadPayRegister(1);
    }

    togglePrFilterDrop(ev) {
        ev.stopPropagation();
        this.state.prShowFilterDrop = !this.state.prShowFilterDrop;
    }

    setPrFilter(col) {
        this.state.prFilterCol = col;
        this.state.prShowFilterDrop = false;
    }

    get prFilterLabel() {
        const map = {
            dept_pan:    'Dept. / Designation / PAN',
            pf_esic_uan: 'PF / ESIC / UAN',
            bank:        'Bank Details',
            payment:     'Payment / Working Days',
            payout:      'Payout / Gross',
        };
        return map[this.state.prFilterCol] || 'Filter Employees';
    }

    get prPaginationLabel() {
        const { prTotal, prPage, prList } = this.state;
        if (!prTotal) return '0 to 0 of 0';
        const start = (prPage - 1) * 100 + 1;
        const end = start + prList.length - 1;
        return `${start} to ${end} of ${prTotal}`;
    }

    async prGoPage(p) {
        if (p < 1 || p > this.state.prPages) return;
        await this._loadPayRegister(p);
    }

    toggleAllPr(ev) {
        if (ev.target.checked) {
            this.state.prSelectedIds = this.state.prList.map(r => r.id);
        } else {
            this.state.prSelectedIds = [];
        }
        this._recalcPrNetPay();
    }

    togglePrRow(id) {
        const ids = this.state.prSelectedIds;
        const idx = ids.indexOf(id);
        if (idx === -1) ids.push(id); else ids.splice(idx, 1);
        this._recalcPrNetPay();
    }

    isPrSelected(id) { return this.state.prSelectedIds.includes(id); }

    _recalcPrNetPay() {
        const selected = this.state.prList.filter(r => this.state.prSelectedIds.includes(r.id));
        this.state.prSelectedNetPay = selected.reduce((s, r) => s + (r.net_pay || 0), 0);
    }

    startPrLop(row) { this.state.prLopEditId = row.id; this.state.prLopEditVal = String(row.lop); }
    onPrLopInput(ev) { this.state.prLopEditVal = ev.target.value; }
    onPrLopKeydown(ev) {
        if (ev.key === 'Enter') this.savePrLop(this.state.prLopEditId);
        if (ev.key === 'Escape') this.state.prLopEditId = null;
    }
    async savePrLop(id) {
        try {
            const updated = await this.rpc('/kredily/pay_register/update_lop', {
                record_id: id, lop: parseFloat(this.state.prLopEditVal) || 0,
            });
            if (updated) {
                const idx = this.state.prList.findIndex(r => r.id === id);
                if (idx !== -1) this.state.prList[idx] = updated;
            }
        } catch(e) { console.error('LOP save error', e); }
        this.state.prLopEditId = null;
    }

    prRunPayroll() {
        if (!this.state.prSelectedIds.length) {
            alert('Please select an employee first.');
            return;
        }
        this.state.prVerifiedCheck = false;
        this.state.prShowConfirmModal = true;
    }
    closePrConfirmModal() {
        this.state.prShowConfirmModal = false;
        this.state.prVerifiedCheck = false;
    }
    togglePrVerifiedCheck(ev) {
        this.state.prVerifiedCheck = ev.target.checked;
    }
    async prConfirmRunPayroll() {
        if (!this.state.prVerifiedCheck || !this.state.payrollId) return;
        this.state.prShowConfirmModal = false;
        this.state.prVerifiedCheck = false;
        await this.rpc('/kredily/pay_register/run', { payroll_id: this.state.payrollId });
        await this._loadPayRegister();
        this.state.prSelectedIds = [];
        this.state.prSelectedNetPay = 0;
        this.showPrSuccessToast();
    }
    showPrSuccessToast() {
        this.state.prShowSuccessModal = true;
        clearTimeout(this._prToastTimer);
        this._prToastTimer = setTimeout(() => {
            this.state.prShowSuccessModal = false;
        }, 3000);
    }
    closePrSuccessModal() {
        clearTimeout(this._prToastTimer);
        this.state.prShowSuccessModal = false;
    }
    async prRevert() {
        if (!this.state.payrollId) return;
        await this.rpc('/kredily/pay_register/revert', { payroll_id: this.state.payrollId });
        await this._loadPayRegister();
    }
    prCalculate() { this._loadPayRegister(); }
    prPreviewPayslips() { /* preview logic */ }
    prLopImport() { /* import logic */ }

    // ── Statutory & Reports ────────────────────────────────────

    toggleSrStat(key) {
        this.state.statOpen[key] = !this.state.statOpen[key];
    }

    srDownload(key, format) {
        /* In production this would POST to a report endpoint.
           For now we just log the intent. */
        console.log(`[Statutory] download ${key} as ${format.toUpperCase()}`);
    }
    prExport() {
        const list = this.state.prList;
        if (!list.length) return;
        const header = ['ID','Employee Name','Change','Location','LOP','Net Pay','Status'];
        const rows = list.map(r => [r.entry_id, r.employee_name, r.change_label, r.location, r.lop, r.net_pay, r.status_label]);
        const csv = [header, ...rows].map(r => r.join(',')).join('\n');
        const a = document.createElement('a');
        a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
        a.download = 'pay_register.csv';
        a.click();
    }

    // ── Payout ────────────────────────────────────────────────

    async _loadPayout(page) {
        if (!this.state.payrollId) return;
        const p = page || this.state.poPage;
        const per_page = this.state.poPerPage === -1 ? 9999 : this.state.poPerPage;
        try {
            const r = await this.rpc('/kredily/payout/list', {
                payroll_id: this.state.payrollId,
                page: p, per_page, search: this.state.poSearch,
            });
            this.state.poList = r.rows || [];
            this.state.poTotal = r.total || 0;
            this.state.poPage = r.page || 1;
            this.state.poPages = r.pages || 1;
            this.state.poCounts = r.counts || {};
            this._recalcPoNetPay();
        } catch(e) { console.error('Payout load error', e); }
    }

    onPoSearch(ev) { this.state.poSearch = ev.target.value; this._loadPayout(1); }

    togglePoPerPageDrop(ev) {
        ev.stopPropagation();
        this.state.poShowPerPageDrop = !this.state.poShowPerPageDrop;
    }

    setPoPerPage(n) {
        this.state.poPerPage = n;
        this.state.poShowPerPageDrop = false;
        this._loadPayout(1);
    }

    get poPerPageLabel() { return this.state.poPerPage === -1 ? 'All' : this.state.poPerPage; }

    get poPaginationInfo() {
        const { poTotal, poPage, poList } = this.state;
        if (!poTotal) return 'No data';
        const per = this.state.poPerPage === -1 ? poTotal : this.state.poPerPage;
        const start = (poPage - 1) * per + 1;
        const end = start + poList.length - 1;
        return `${start} – ${end} of ${poTotal}`;
    }

    async poGoPage(p) {
        if (p < 1 || p > this.state.poPages) return;
        await this._loadPayout(p);
    }

    toggleAllPo(ev) {
        this.state.poSelectedIds = ev.target.checked
            ? this.state.poList.map(r => r.id) : [];
        this._recalcPoNetPay();
    }

    togglePoRow(id) {
        const ids = this.state.poSelectedIds;
        const idx = ids.indexOf(id);
        if (idx === -1) ids.push(id); else ids.splice(idx, 1);
        this._recalcPoNetPay();
    }

    isPoSelected(id) { return this.state.poSelectedIds.includes(id); }

    _recalcPoNetPay() {
        const sel = this.state.poList.filter(r => this.state.poSelectedIds.includes(r.id));
        this.state.poSelectedNetPay = sel.reduce((s, r) => s + (r.net_pay || 0), 0);
    }

    poRunPayout() { /* initiate payout */ }

    poDownloadBankFormat(bank) {
        const a = document.createElement('a');
        a.href = '#';
        a.download = `${bank}_format.xlsx`;
        a.click();
    }

    setAdhocTab(tab) {
        this.state.activeAdhocTab = tab;
        this.state.variableSearch = '';
        this.state.adhocSearch = '';
    }

    async onNext() {
        const steps = ['overview', 'attendance', 'variable_adhoc', 'salary_revision', 'tax_override', 'salary_hold', 'wage_inputs'];
        const idx = steps.indexOf(this.state.activeStep);
        if (idx < steps.length - 1) {
            await this.setStep(steps[idx + 1]);
        }
    }

    async prevMonth() {
        let m = this.state.currentMonth - 1;
        let y = this.state.currentYear;
        if (m < 1) { m = 12; y--; }
        this.state.currentMonth = m;
        this.state.currentYear = y;
        await this.loadData();
    }

    async nextMonth() {
        let m = this.state.currentMonth + 1;
        let y = this.state.currentYear;
        if (m > 12) { m = 1; y++; }
        this.state.currentMonth = m;
        this.state.currentYear = y;
        await this.loadData();
    }

    // ── Variable tab ─────────────────────────────────────────

    get filteredVariableList() {
        const q = (this.state.variableSearch || '').toLowerCase();
        if (!q) return this.state.variableList;
        return this.state.variableList.filter(r =>
            (r.employee_name || '').toLowerCase().includes(q)
        );
    }

    onVariableSearch(ev) { this.state.variableSearch = ev.target.value; }

    // ── Adhoc tab ─────────────────────────────────────────────

    get filteredAdhocList() {
        const q = (this.state.adhocSearch || '').toLowerCase();
        if (!q) return this.state.adhocList;
        return this.state.adhocList.filter(r =>
            (r.employee_name || '').toLowerCase().includes(q)
        );
    }

    onAdhocSearch(ev) { this.state.adhocSearch = ev.target.value; }

    toggleSelectAll(ev) {
        if (ev.target.checked) {
            this.state.selectedAdhocIds = this.filteredAdhocList.map(r => r.id);
        } else {
            this.state.selectedAdhocIds = [];
        }
    }

    toggleSelectRow(id) {
        const ids = this.state.selectedAdhocIds;
        const idx = ids.indexOf(id);
        if (idx === -1) { ids.push(id); } else { ids.splice(idx, 1); }
    }

    isRowSelected(id) { return this.state.selectedAdhocIds.includes(id); }

    async deleteAdhoc(id) {
        try {
            await this.rpc('/kredily/adhoc/delete', { record_id: id });
            this.state.adhocList = this.state.adhocList.filter(r => r.id !== id);
            this.state.selectedAdhocIds = this.state.selectedAdhocIds.filter(i => i !== id);
        } catch (e) {
            console.error('Delete error:', e);
        }
    }

    async copyFromPreviousMonth() {
        if (!this.state.payrollId) return;
        try {
            const ok = await this.rpc('/kredily/adhoc/copy_from_previous', { payroll_id: this.state.payrollId });
            if (ok) await this.loadAdhocData();
        } catch (e) {
            console.error('Copy error:', e);
        }
    }

    exportAdhoc() {
        const list = this.filteredAdhocList;
        if (!list.length) return;
        const header = ['ID', 'Employee Name', 'Component Type', 'Component Name', 'Amount', 'Frequency'];
        const rows = list.map(r => [r.entry_id, r.employee_name, r.component_type, r.component_name, r.amount, r.frequency]);
        const csv = [header, ...rows].map(r => r.join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'adhoc_export.csv'; a.click();
        URL.revokeObjectURL(url);
    }

    // ── Add/Edit Dialog ───────────────────────────────────────

    get componentNames() { return COMPONENT_NAMES; }

    openAddDialog() {
        this.state.dialogMode = 'add';
        this.state.editingId = null;
        this.state.dialogForm = {
            employee_name: '',
            component_type: 'earning',
            component_name: 'incentive',
            amount: '',
            frequency: 'one_time',
            till_month: this.state.tillMonths[0] || '',
        };
        this.state.dialogError = '';
        this.state.showFormulaHelp = false;
        // Reset employee autocomplete
        this.state.empSuggestions = [];
        this.state.showEmpSuggestions = false;
        this.state.empHighlightIdx = -1;
        this.state.empSelectedId = null;
        this.state.showDialog = true;
    }

    openEditDialog(row) {
        this.state.dialogMode = 'edit';
        this.state.editingId = row.id;
        this.state.dialogForm = {
            employee_name: row.employee_name,
            component_type: row.component_type_key || 'earning',
            component_name: row.component_name_key || 'incentive',
            amount: String(row.amount),
            frequency: row.frequency || 'one_time',
            till_month: row.till_month || (this.state.tillMonths[0] || ''),
        };
        this.state.dialogError = '';
        this.state.showFormulaHelp = false;
        this.state.showDialog = true;
    }

    closeDialog() {
        this.state.showDialog = false;
        this.state.showFormulaHelp = false;
        this.state.dialogError = '';
        this.state.showEmpSuggestions = false;
    }

    // ── Employee autocomplete ─────────────────────────────────

    async onEmpNameInput(ev) {
        const q = ev.target.value;
        this.state.dialogForm.employee_name = q;
        this.state.empSelectedId = null;
        if (!q.trim()) {
            this.state.empSuggestions = [];
            this.state.showEmpSuggestions = false;
            return;
        }
        try {
            const res = await this.rpc('/kredily/employees/search', { query: q, limit: 15 });
            this.state.empSuggestions = res || [];
            this.state.empHighlightIdx = -1;
            this.state.showEmpSuggestions = this.state.empSuggestions.length > 0;
        } catch (e) { console.error('emp search error', e); }
    }

    onEmpNameFocus() {
        if (this.state.empSuggestions.length > 0) {
            this.state.showEmpSuggestions = true;
        }
    }

    onEmpKeydown(ev) {
        const list = this.state.empSuggestions;
        if (!this.state.showEmpSuggestions || !list.length) return;
        if (ev.key === 'ArrowDown') {
            ev.preventDefault();
            this.state.empHighlightIdx = Math.min(this.state.empHighlightIdx + 1, list.length - 1);
        } else if (ev.key === 'ArrowUp') {
            ev.preventDefault();
            this.state.empHighlightIdx = Math.max(this.state.empHighlightIdx - 1, 0);
        } else if (ev.key === 'Enter' && this.state.empHighlightIdx >= 0) {
            ev.preventDefault();
            this.selectEmpSuggestion(list[this.state.empHighlightIdx]);
        } else if (ev.key === 'Escape') {
            this.state.showEmpSuggestions = false;
        }
    }

    selectEmpSuggestion(emp) {
        this.state.dialogForm.employee_name = emp.name;
        this.state.empSelectedId = emp.id;
        this.state.showEmpSuggestions = false;
        this.state.empSuggestions = [];
        this.state.empHighlightIdx = -1;
    }

    // ─────────────────────────────────────────────────────────

    onDialogFieldChange(field, ev) {
        this.state.dialogForm[field] = ev.target.value;
    }

    setFrequency(freq) { this.state.dialogForm.frequency = freq; }

    onAmountFocus() { this.state.showFormulaHelp = true; }
    onAmountBlur() {
        setTimeout(() => { this.state.showFormulaHelp = false; }, 200);
    }

    async saveDialog() {
        const form = this.state.dialogForm;
        if (!form.employee_name.trim()) {
            this.state.dialogError = 'Employee name is required.';
            return;
        }
        if (!form.component_name) {
            this.state.dialogError = 'Component name is required.';
            return;
        }
        const amount = safeEval(form.amount);
        if (!amount && amount !== 0) {
            this.state.dialogError = 'Enter a valid amount.';
            return;
        }
        this.state.dialogError = '';

        const vals = {
            payroll_id: this.state.payrollId,
            employee_name: form.employee_name.trim(),
            component_type: form.component_type,
            component_name: form.component_name,
            amount,
            frequency: form.frequency,
            till_month: form.till_month,
        };

        try {
            if (this.state.dialogMode === 'add') {
                const created = await this.rpc('/kredily/adhoc/create', { vals });
                this.state.adhocList = [...this.state.adhocList, created];
            } else {
                const { payroll_id, ...updateVals } = vals;
                const updated = await this.rpc('/kredily/adhoc/update', {
                    record_id: this.state.editingId,
                    vals: updateVals,
                });
                this.state.adhocList = this.state.adhocList.map(r =>
                    r.id === this.state.editingId ? updated : r
                );
            }
            this.closeDialog();
        } catch (e) {
            this.state.dialogError = 'Save failed. Please try again.';
            console.error('Save error:', e);
        }
    }

    // ── Wage Based Inputs ─────────────────────────────────────

    async _loadWageInputs(page) {
        if (!this.state.payrollId) return;
        const p = page || this.state.wgPage;
        try {
            const r = await this.rpc('/kredily/wage_input/list', {
                payroll_id: this.state.payrollId,
                tab: this.state.wgTab,
                page: p,
                per_page: this.state.wgPerPage,
                search: this.state.wgSearch,
            });
            this.state.wgList = r.rows || [];
            this.state.wgTotal = r.total || 0;
            this.state.wgPage = r.page || 1;
            this.state.wgPages = r.pages || 1;
        } catch(e) { console.error('WG load error', e); }
    }

    async setWgTab(tab) {
        this.state.wgTab = tab;
        this.state.wgSearch = '';
        await this._loadWageInputs(1);
    }

    onWgSearch(ev) {
        this.state.wgSearch = ev.target.value;
        this._loadWageInputs(1);
    }

    async wgGoPage(p) {
        if (p < 1 || p > this.state.wgPages) return;
        await this._loadWageInputs(p);
    }

    get wgPageNumbers() {
        const total = this.state.wgPages;
        if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
        const cur = this.state.wgPage;
        let start = Math.max(1, cur - 3);
        let end = Math.min(total, start + 6);
        if (end - start < 6) start = Math.max(1, end - 6);
        return Array.from({ length: end - start + 1 }, (_, i) => start + i);
    }

    get wgColLabel() {
        const map = { hourly_wage: 'Hourly Wage', daily_wage: 'Daily Wage', job_based_wage: 'Wage per job' };
        return map[this.state.wgTab] || 'Wage';
    }
    get wgUnitsLabel() {
        const map = {
            hourly_wage: 'No. of hours worked',
            daily_wage: 'No. of days worked',
            job_based_wage: 'No. of jobs worked',
        };
        return map[this.state.wgTab] || 'Units worked';
    }

    toggleAllWg(ev) {
        this.state.wgSelectedIds = ev.target.checked
            ? this.state.wgList.map(r => r.id)
            : [];
    }
    toggleWgRow(id) {
        const idx = this.state.wgSelectedIds.indexOf(id);
        if (idx === -1) this.state.wgSelectedIds.push(id);
        else this.state.wgSelectedIds.splice(idx, 1);
    }
    isWgSelected(id) { return this.state.wgSelectedIds.includes(id); }

    toggleWgPerPageDropdown() { this.state.wgShowPerPageDropdown = !this.state.wgShowPerPageDropdown; }
    async setWgPerPage(val) {
        this.state.wgPerPage = val === 'All' ? 9999 : val;
        this.state.wgShowPerPageDropdown = false;
        await this._loadWageInputs(1);
    }

    wgExport() { this.state.wgShowExportModal = true; }
    closeWgExportModal() { this.state.wgShowExportModal = false; }
    wgImport() { /* placeholder */ }

    startWgEdit(row) {
        this.state.wgEditId = row.id;
        this.state.wgEditWage = String(row.wage_amount);
        this.state.wgEditUnits = String(row.hours_or_days);
        this.state.wgEditOt = String(row.overtime_amount);
        this.state.wgEditOtHrs = String(row.overtime_hours);
    }
    onWgEditKeydown(ev) {
        if (ev.key === 'Escape') this.state.wgEditId = null;
        if (ev.key === 'Enter') this.saveWgEdit(this.state.wgEditId);
    }
    async saveWgEdit(id) {
        try {
            const updated = await this.rpc('/kredily/wage_input/update', {
                record_id: id,
                wage_amount: parseFloat(this.state.wgEditWage) || 0,
                hours_or_days: parseFloat(this.state.wgEditUnits) || 0,
                overtime_amount: parseFloat(this.state.wgEditOt) || 0,
                overtime_hours: parseFloat(this.state.wgEditOtHrs) || 0,
            });
            if (updated) {
                const idx = this.state.wgList.findIndex(r => r.id === id);
                if (idx !== -1) this.state.wgList[idx] = updated;
            }
        } catch(e) { console.error('WG save error', e); }
        this.state.wgEditId = null;
    }
    async deleteWgEntry(id) {
        try {
            await this.rpc('/kredily/wage_input/delete', { record_id: id });
            this.state.wgList = this.state.wgList.filter(r => r.id !== id);
            this.state.wgTotal = Math.max(0, this.state.wgTotal - 1);
        } catch(e) { console.error('WG delete error', e); }
    }

    wgCopyFromPrevious() { this.state.wgShowConfirmModal = true; }
    closeWgConfirmModal() { this.state.wgShowConfirmModal = false; }
    async wgConfirmCopy() {
        this.state.wgShowConfirmModal = false;
        if (!this.state.payrollId) return;
        try {
            await this.rpc('/kredily/wage_input/copy_from_previous', {
                payroll_id: this.state.payrollId,
                tab: this.state.wgTab,
            });
            await this._loadWageInputs(1);
        } catch(e) { console.error('WG copy error', e); }
    }

    // ── Tax Override ──────────────────────────────────────────

    async _loadTaxOverride(page) {
        if (!this.state.payrollId) return;
        const p = page || this.state.txPage;
        try {
            const r = await this.rpc('/kredily/tax_override/list', {
                payroll_id: this.state.payrollId,
                tab: this.state.txTab,
                page: p,
                per_page: this.state.txPerPage,
                search: this.state.txSearch,
            });
            this.state.txList = r.rows || [];
            this.state.txTotal = r.total || 0;
            this.state.txPage = r.page || 1;
            this.state.txPages = r.pages || 1;
        } catch(e) { console.error('TX load error', e); }
    }

    async setTxTab(tab) {
        this.state.txTab = tab;
        this.state.txSearch = '';
        this.state.txEditId = null;
        await this._loadTaxOverride(1);
    }

    onTxSearch(ev) {
        this.state.txSearch = ev.target.value;
        this._loadTaxOverride(1);
    }

    async txGoPage(p) {
        if (p < 1 || p > this.state.txPages) return;
        await this._loadTaxOverride(p);
    }

    get txPageNumbers() {
        const total = this.state.txPages;
        if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
        const cur = this.state.txPage;
        let start = Math.max(1, cur - 3);
        let end = Math.min(total, start + 6);
        if (end - start < 6) start = Math.max(1, end - 6);
        return Array.from({ length: end - start + 1 }, (_, i) => start + i);
    }

    startTxEdit(row) {
        this.state.txEditId = row.id;
        this.state.txEditAmount = String(row.amount);
        this.state.txEditAmountYtd = String(row.amount_ytd);
    }
    onTxEditAmount(ev) { this.state.txEditAmount = ev.target.value; }
    onTxEditAmountYtd(ev) { this.state.txEditAmountYtd = ev.target.value; }
    onTxEditKeydown(ev) {
        if (ev.key === 'Enter') this.saveTxEdit(this.state.txEditId);
        if (ev.key === 'Escape') this.state.txEditId = null;
    }

    async saveTxEdit(id) {
        try {
            const updated = await this.rpc('/kredily/tax_override/update', {
                record_id: id,
                amount: parseFloat(this.state.txEditAmount) || 0,
                amount_ytd: parseFloat(this.state.txEditAmountYtd) || 0,
            });
            if (updated) {
                const idx = this.state.txList.findIndex(r => r.id === id);
                if (idx !== -1) this.state.txList[idx] = updated;
            }
        } catch(e) { console.error('TX save error', e); }
        this.state.txEditId = null;
    }

    async deleteTxEntry(id) {
        try {
            await this.rpc('/kredily/tax_override/delete', { record_id: id });
            this.state.txList = this.state.txList.filter(r => r.id !== id);
            this.state.txTotal = Math.max(0, this.state.txTotal - 1);
        } catch(e) { console.error('TX delete error', e); }
    }

    async txCopyFromPrevious() {
        if (!this.state.payrollId) return;
        try {
            await this.rpc('/kredily/tax_override/copy_from_previous', {
                payroll_id: this.state.payrollId,
                tab: this.state.txTab,
            });
            await this._loadTaxOverride(1);
        } catch(e) { console.error('TX copy error', e); }
    }

    txExport() { this.state.txShowExportModal = true; }
    closeTxExportModal() { this.state.txShowExportModal = false; }
    txImport() { /* placeholder */ }

    toggleAllTx(ev) {
        this.state.txSelectedIds = ev.target.checked
            ? this.state.txList.map(r => r.id)
            : [];
    }
    toggleTxRow(id) {
        const idx = this.state.txSelectedIds.indexOf(id);
        if (idx === -1) this.state.txSelectedIds.push(id);
        else this.state.txSelectedIds.splice(idx, 1);
    }
    isTxSelected(id) { return this.state.txSelectedIds.includes(id); }

    toggleTxPerPageDropdown() {
        this.state.txShowPerPageDropdown = !this.state.txShowPerPageDropdown;
    }
    async setTxPerPage(val) {
        this.state.txPerPage = val === 'All' ? 9999 : val;
        this.state.txShowPerPageDropdown = false;
        await this._loadTaxOverride(1);
    }

    // ── Assign Structure ──────────────────────────────────────

    async _loadAssignStructure(page) {
        const p = page || this.state.asPage;
        this.state.asLoading = true;
        try {
            const r = await this.rpc('/kredily/assign_structure/list', {
                page: p,
                per_page: 100,
                search: this.state.asSearch,
                annual: this.state.asAnnual,
            });
            this.state.asRows      = r.rows  || [];
            this.state.asTotal     = r.total || 0;
            this.state.asPage      = r.page  || 1;
            this.state.asPages     = r.pages || 1;
            this.state.asSelectedIds = [];
        } catch (e) {
            console.error('AS load error:', e);
        } finally {
            this.state.asLoading = false;
        }
    }

    toggleAsAnnual() {
        this.state.asAnnual = !this.state.asAnnual;
        this._loadAssignStructure(1);
    }

    setAsPeriod(annual) {
        this.state.asAnnual = annual;
        this._loadAssignStructure(1);
    }

    asToggleImportModal() {
        this.state.asImportModalOpen = !this.state.asImportModalOpen;
        this.state.asImportMsg = '';
        this.state.asImportCb1 = false;
        this.state.asImportCb2 = false;
        this.state.asImportCb3 = false;
    }

    asSelectFile() {
        if (!this.state.asImportCb1 && !this.state.asImportCb2 && !this.state.asImportCb3) {
            this.state.asImportMsg = 'Please select at least one option before uploading.';
            this.state.asImportMsgType = 'kd-as-import-msg-warn';
            return;
        }
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.xlsx,.xls,.csv';
        input.onchange = (e) => {
            const file = e.target.files[0];
            if (file) {
                this.state.asImportMsg = `File "${file.name}" selected successfully!`;
                this.state.asImportMsgType = 'kd-as-import-msg-success';
            }
        };
        input.click();
    }

    asDownloadFormat() {
        const type = this.state.asImportCb3 ? 'Update CTC And Components'
            : this.state.asImportCb2 ? 'Assign Salary Structure'
            : this.state.asImportCb1 ? 'Update Only CTC'
            : 'General';
        this.state.asImportMsg = `Downloading format: ${type}`;
        this.state.asImportMsgType = 'kd-as-import-msg-info';
    }

    onAsSearch(ev) {
        this.state.asSearch = ev.target.value;
        clearTimeout(this._asSearchTimer);
        this._asSearchTimer = setTimeout(() => this._loadAssignStructure(1), 350);
    }

    toggleAllAs(ev) {
        this.state.asSelectedIds = ev.target.checked
            ? this.state.asRows.map(r => r.id)
            : [];
    }

    toggleAsRow(id) {
        const idx = this.state.asSelectedIds.indexOf(id);
        if (idx === -1) this.state.asSelectedIds.push(id);
        else this.state.asSelectedIds.splice(idx, 1);
    }

    get asPaginationLabel() {
        const { asTotal, asPage, asRows } = this.state;
        if (!asTotal) return '0 to 0 of 0';
        const start = (asPage - 1) * 100 + 1;
        const end   = start + asRows.length - 1;
        return `${start} to ${end} of ${asTotal}`;
    }

    asGoPage(p) {
        if (p < 1 || p > this.state.asPages) return;
        this._loadAssignStructure(p);
    }

    asFormatVal(val) {
        if (val === null || val === undefined) return '';
        return this.formatNumber(val);
    }

    // ── Assign Structure – Edit modal ─────────────────────────

    openAsEditModal(row) {
        this.state.asEditEmpId          = row.id;
        this.state.asEditEmpName        = row.name;
        this.state.asEditEffectiveDate  = '';
        this.state.asEditCtc            = row.ctc      !== null ? String(row.ctc)      : '';
        this.state.asEditOvertime       = row.overtime !== null ? String(row.overtime) : '';
        this.state.asEditBasic          = row.basic    !== null ? String(row.basic)    : '';
        this.state.asEditHra            = row.hra      !== null ? String(row.hra)      : '';
        this.state.asShowEditModal      = true;
    }

    closeAsEditModal() { this.state.asShowEditModal = false; }

    async saveAsEdit() {
        const annualCtc = parseFloat(this.state.asEditCtc) || 0;
        const monthlyWage = this.state.asAnnual ? annualCtc / 12 : annualCtc;
        try {
            await this.rpc('/kredily/assign_structure/update', {
                employee_id:    this.state.asEditEmpId,
                wage:           monthlyWage,
                effective_date: this.state.asEditEffectiveDate || null,
            });
            await this._loadAssignStructure(this.state.asPage);
        } catch (e) {
            console.error('AS update error:', e);
            // Optimistic local update on failure
            const idx = this.state.asRows.findIndex(r => r.id === this.state.asEditEmpId);
            if (idx !== -1) {
                const row = this.state.asRows[idx];
                if (this.state.asEditCtc      !== '') row.ctc      = annualCtc;
                if (this.state.asEditOvertime !== '') row.overtime  = parseFloat(this.state.asEditOvertime) || 0;
                if (this.state.asEditBasic    !== '') row.basic     = parseFloat(this.state.asEditBasic)    || 0;
                if (this.state.asEditHra      !== '') row.hra       = parseFloat(this.state.asEditHra)      || 0;
            }
        }
        this.state.asShowEditModal = false;
    }

    // ── Assign Structure – Assign dialog ──────────────────────

    async openAssignStructureDialog() {
        if (!this.state.asSelectedIds.length) return;
        this.state.asAssignStructureId   = null;
        this.state.asAssignEffectiveDate = '';
        this.state.asAssignError         = '';
        try {
            const structs = await this.rpc('/kredily/assign_structure/structures', {});
            this.state.asStructureList = structs || [];
        } catch (e) {
            this.state.asStructureList = [];
        }
        this.state.asShowAssignDialog = true;
    }

    closeAssignStructureDialog() { this.state.asShowAssignDialog = false; }

    async saveAssignStructure() {
        if (!this.state.asAssignStructureId) {
            this.state.asAssignError = 'Please select a salary structure.';
            return;
        }
        try {
            await this.rpc('/kredily/assign_structure/assign', {
                employee_ids:   this.state.asSelectedIds,
                structure_id:   this.state.asAssignStructureId,
                effective_date: this.state.asAssignEffectiveDate || null,
            });
            this.state.asShowAssignDialog = false;
            await this._loadAssignStructure(this.state.asPage);
        } catch (e) {
            this.state.asAssignError = 'Failed to assign structure. Please try again.';
            console.error('AS assign error:', e);
        }
    }

    // ── Create Structure ──────────────────────────────────────

    get csSelectedStructure() {
        if (!this.state.csSelectedId) return null;
        return this.state.csStructures.find(s => s.id === this.state.csSelectedId) || null;
    }

    selectCsStructure(id) {
        this.state.csSelectedId = id;
        this.state.csShowCreateTypes = false;
        this.state.csEditingName = false;
    }

    toggleCsCreateTypes() {
        this.state.csShowCreateTypes = !this.state.csShowCreateTypes;
    }

    deleteCsStructure(id) {
        const idx = this.state.csStructures.findIndex(s => s.id === id);
        if (idx !== -1) {
            this.state.csStructures.splice(idx, 1);
            if (this.state.csSelectedId === id) {
                this.state.csSelectedId = this.state.csStructures.length
                    ? this.state.csStructures[0].id
                    : null;
            }
        }
    }

    createCsStructure() {
        const maxId = Math.max(...this.state.csStructures.map(s => s.id), 0);
        const newId = maxId + 1;
        const label = this.state.csCreateType === 'regular'
            ? 'Custom Salary Structure'
            : 'Contractor Structure';
        const newStruct = { id: newId, name: `${label}_${newId}`, employees: 0 };
        this.state.csStructures.push(newStruct);
        this.state.csSelectedId = newId;
        this.state.csShowCreateTypes = false;
    }

    startCsEditName() {
        const s = this.csSelectedStructure;
        if (!s) return;
        this.state.csNameInput = s.name;
        this.state.csEditingName = true;
    }

    saveCsName() {
        const s = this.csSelectedStructure;
        if (!s || !this.state.csNameInput.trim()) {
            this.state.csEditingName = false;
            return;
        }
        s.name = this.state.csNameInput.trim();
        this.state.csEditingName = false;
    }

    // ── Utilities ─────────────────────────────────────────────

    _formatRange(start, end) {
        if (!start || !end) return '';
        const s = new Date(start), e = new Date(end);
        return `${s.getDate()} ${MONTHS[s.getMonth()].slice(0,3)} - ${e.getDate()} ${MONTHS[e.getMonth()].slice(0,3)}, ${e.getFullYear()}`;
    }

    formatNumber(val) {
        if (val === undefined || val === null) return '0';
        return Number(val).toLocaleString('en-IN');
    }
}

registry.category("actions").add("kredily_dashboard", KredilyDashboard);
