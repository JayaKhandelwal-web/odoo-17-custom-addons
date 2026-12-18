/** @odoo-module **/

import { registry } from "@web/core/registry";
import { Component, useState, useRef, onWillStart, onMounted, onPatched, onWillUnmount, useEffect } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";
import { session } from "@web/session";
import { KredilyTopbarIcons } from "./kredily_topbar_icons";
import { KredilyExpenseAdmin } from "./kredily_expense_admin";
import { KredilyAssetsHub } from "./kredily_assets_hub";
import { KredilyInsurance } from "./kredily_insurance";
import { KredilyPerformance } from "./kredily_performance";
import { KredilyTimesheet } from "./kredily_timesheet";
import { KredilyPeopleXP } from "./kredily_peoplexp";
import { KredilyHiringHub } from "@kredily_hiring/js/hiring_hub";

// The Kredily wordmark uses Open Sans, which Odoo only bundles for its
// print/report assets, not the backend UI this app runs in - load it
// ourselves so the inline SVG logo can actually render in it.
function _ensureKredilyFont() {
    if (!document.getElementById('kd-font-inter')) {
        const link = document.createElement('link');
        link.id = 'kd-font-inter';
        link.rel = 'stylesheet';
        link.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap';
        document.head.appendChild(link);
    }
}

// Onboarding draft (active tab/step + the "Add Individually" list) survives a page refresh.
const ONB_DRAFT_KEY = 'kd_onb_draft';
function _loadOnbDraft() {
    try {
        const d = JSON.parse(localStorage.getItem(ONB_DRAFT_KEY) || 'null');
        if (d && typeof d === 'object') {
            if (d.quickAdd) d.quickAdd.saving = false;
            return d;
        }
    } catch (e) { /* ignore corrupt draft */ }
    return {};
}
function _saveOnbDraft(draft) {
    try {
        localStorage.setItem(ONB_DRAFT_KEY, JSON.stringify(draft));
    } catch (e) { /* storage unavailable */ }
}

// ID Studio custom fields added with "+ Add field": [{ key, label, value, slot }]
const ID_CUSTOM_FIELDS_KEY = 'kd_ids_custom_fields';
function _loadIdCustomFields() {
    try {
        const list = JSON.parse(localStorage.getItem(ID_CUSTOM_FIELDS_KEY) || '[]');
        return Array.isArray(list) ? list.filter((f) => f && f.key && f.label) : [];
    } catch (e) { return []; }
}
function _saveIdCustomFields(list) {
    try {
        localStorage.setItem(ID_CUSTOM_FIELDS_KEY, JSON.stringify(list));
    } catch (e) { /* storage unavailable */ }
}

const MONTHS = [
    "January","February","March","April","May","June",
    "July","August","September","October","November","December"
];

const VISITING_STUDIO_TEMPLATES = [
    { id: 'minimal_white', name: 'Minimal White', desc: 'Ultra-clean centered, hairline divider' },
    { id: 'gradient_pro', name: 'Gradient Pro', desc: 'Soft gradient wash, white content plate' },
    { id: 'left_rail_qr', name: 'Left Rail QR', desc: 'Vertical brand rail, scan-to-save QR' },
    { id: 'monogram', name: 'Monogram', desc: 'Oversized brand monogram watermark' },
    { id: 'centered_serif', name: 'Centered Serif', desc: 'Elegant centered — founders / execs' },
    { id: 'split_duo', name: 'Split Duo', desc: 'Two-tone split panel, contact stack' },
    { id: 'bordered_classic', name: 'Bordered Classic', desc: 'Thin brand border, formal layout' },
    { id: 'photo_corner', name: 'Photo Corner', desc: 'Small circular photo, top corner' },
    { id: 'bold_stripe', name: 'Bold Stripe', desc: 'Thick brand stripe along the base' },
    { id: 'dark_luxe', name: 'Dark Luxe', desc: 'Near-black card, metallic brand text' },
    { id: 'outline_frame', name: 'Outline Frame', desc: 'Inset outline frame, airy spacing' },
    { id: 'diagonal_cut', name: 'Diagonal Cut', desc: 'Diagonal brand wash across the corner' },
    { id: 'stacked_badge', name: 'Stacked Badge', desc: 'Rounded brand badge above the name' },
    { id: 'twin_dots', name: 'Twin Dots', desc: 'Brand dot accents framing the name' },
    { id: 'corner_fold', name: 'Corner Fold', desc: 'Folded-corner brand accent, top right' },
];

const ID_STUDIO_TEMPLATES = [
    { id: 'glass_hero', name: 'Glass Hero', desc: 'Refined legacy — brand header + info card' },
    { id: 'minimal_pro', name: 'Minimal Pro', desc: 'Clean white, photo top-right, accent foot bar' },
    { id: 'split_pro', name: 'Split Pro', desc: 'Brand rail with QR, content on the right' },
    { id: 'modern_edge', name: 'Modern Edge', desc: 'Top gradient bar, centered photo, split fields' },
    { id: 'corporate_bold', name: 'Corporate Bold', desc: 'Full header block, structured field grid' },
    { id: 'vertical_band', name: 'Vertical Band', desc: 'Full-height brand band, rotated company' },
    { id: 'photo_focus', name: 'Photo Focus', desc: 'Large photo bleed, name overlaid on scrim' },
    { id: 'mono_line', name: 'Mono Line', desc: 'Ultra-minimal — hairlines, monospace ID' },
    { id: 'wave_crest', name: 'Wave Crest', desc: 'Soft curved crest, photo in the notch' },
    { id: 'grid_tech', name: 'Grid Tech', desc: 'Dotted grid, barcode + NFC — access-ready' },
    { id: 'badge_classic', name: 'Badge Classic', desc: 'Lanyard badge, valid-until band, org top' },
    { id: 'gradient_mesh', name: 'Gradient Mesh', desc: 'Full-bleed mesh + glassmorphic info card' },
    { id: 'duotone', name: 'Duotone', desc: 'Brand-tinted photo panel, sharp footer' },
    { id: 'ribbon', name: 'Ribbon', desc: 'Diagonal brand ribbon corner, clean fields' },
    { id: 'dark_executive', name: 'Dark Executive', desc: 'Premium near-black card, metallic accent' },
];

// Deterministic pseudo-random particle layout for the weather background FX
// (fixed formula, not Math.random, so particles don't jump around on every
// re-render of this component).
const WEATHER_RAIN_DROPS = Array.from({ length: 70 }, (_, i) => ({
    left: (i * 13.7) % 100,
    delay: (i % 23) * 0.09,
    dur: 0.6 + (i % 7) * 0.09,
    drift: ((i % 5) - 2) * 6,
}));
const WEATHER_SNOW_FLAKES = Array.from({ length: 45 }, (_, i) => ({
    left: (i * 17.3) % 100,
    delay: (i % 29) * 0.28,
    dur: 6 + (i % 9) * 0.9,
    size: 3 + (i % 4),
    drift: ((i % 6) - 3) * 18,
}));
const WEATHER_CLOUD_PUFFS = Array.from({ length: 6 }, (_, i) => ({
    top: 4 + (i * 14) % 60,
    delay: i * -7.5,
    dur: 38 + (i % 3) * 10,
    scale: 0.7 + (i % 4) * 0.18,
}));

function planCell(v) {
    if (v === '✓') return { type: 'check' };
    if (v === '✗') return { type: 'cross' };
    if (typeof v === 'string' && v.startsWith('addon:')) return { type: 'addon', value: v.slice(6) };
    return { type: 'text', value: v };
}
function planRow(name, free, pro, ent) {
    return { rtype: 'feature', name, cells: [planCell(free), planCell(pro), planCell(ent)] };
}
function planCategory(name) {
    return { rtype: 'category', name };
}

const PLAN_FEATURE_ROWS = [
    planCategory('HR Management'),
    planRow('Announcements', '✓', '✓', '✓'),
    planRow('Reminders and Alerts', '✓', '✓', '✓'),
    planRow('Automated Birthday/Anniversary Messages', '✓', '✓', '✓'),
    planRow('Employee Database & KYC Upload', '✓', '✓', '✓'),
    planRow('Login Using OTP', '✓', '✓', '✓'),
    planRow('Data Storage', '250 MB', 'Unlimited', 'Unlimited'),
    planRow('Verification Dashboard', '✗', '✓', '✓'),

    planCategory('Leave & Attendance'),
    planRow('Web Clock for Attendance', '✓', '✓', '✓'),
    planRow('Customizable Leave Rules', '1', 'Unlimited', 'Unlimited'),
    planRow('Customizable Attendance Rules', '1', 'Unlimited', 'Unlimited'),
    planRow('Attendance Penalty Rules', '✗', '✓', '✓'),
    planRow('Selfie / GPS Attendance', '✗', '✓', '✓'),
    planRow('Attendance IP Restriction', '✗', 'addon:₹10/user/mo', '✓'),
    planRow('Geo-Fencing', '✗', 'addon:₹20/user/mo', '✓'),

    planCategory('Payroll'),
    planRow('Customized Salary Structure', '1', 'Unlimited', 'Unlimited'),
    planRow('Audit Logs', '✓', '✓', '✓'),
    planRow('Salary Payout through ICICI Bank', '✓', '✓', '✓'),
    planRow('Bank Transfers through NEFT', '✓', 'Unlimited', 'Unlimited'),
    planRow('PF, ESI, PT & TDS Statutory calculation', '✓', '✓', '✓'),
    planRow('PF, ESI Challan generation', '✗', '✓', '✓'),
    planRow('Form 16 & 12BB', '✗', '✓', '✓'),
    planRow('Income Tax Projections for Employees', '✗', '✓', '✓'),
    planRow('Income Tax Computation', '✗', 'addon:₹20/user/mo', '✓'),
    planRow('Overtime Calculation', '✗', '✓', '✓'),
    planRow('Daily/Weekly Wages with OT', '✗', '✓', '✓'),
    planRow('Payslips Bulk Download', '✗', 'addon:₹10/user/mo', '✓'),
    planRow('Mid Month Variable Payout', '✗', '✓', '✓'),
    planRow('Exit Management', '✗', 'addon:₹20/user/mo', '✓'),

    planCategory('Expense Management'),
    planRow('Expense Payout', '✗', '✓', '✓'),
    planRow('Expense Approval Workflow', '✗', 'addon:₹20/user/mo', '✓'),

    planCategory('Additional Features'),
    planRow('ESS Portal', '✓', '✓', '✓'),
    planRow('Letter Generation', '✗', 'addon:₹30/user/mo', '✓'),
    planRow('Asset Management', '✗', 'addon:₹10/user/mo', '✓'),
    planRow('Kredily Prime', '✓', '✓', '✓'),
    planRow('Analytics & Reports', '✗', '✓', '✓'),
    planRow('Konnect (Employee Social Network)', '✗', '✓', '✓'),
    planRow('Automated ID/ Visiting', '✓', '✓', '✓'),
    planRow('Multicity Calendar', '✗', '✓', '✓'),
    planRow('Kredsync (Real-time with ESSL biometric Integration) Onetime Setup at 5000+GST', '✗', '✓', '✓'),
    planRow('Kredsync Annual Maintenance Charges', '✗', 'Rs 5000', 'Rs 5000'),

    planCategory('Implementation & Support'),
    planRow('Setup Support - 2 Hours', '✓', '✓', '✓'),
    planRow('Live Webinar', '✓', '✓', '✓'),
    planRow('Support via Email', '✓', '✓', '✓'),
    planRow('Support via Chat & Phone', '✗', '✓', '✓'),
    planRow('Training for Employees', '✗', '✗', '✓'),

    planCategory('Add Ons'),
    planRow('Multicompany Support', '✗', 'addon:₹20/user/mo', 'addon:₹20/user/mo'),
    planRow('Live Tracking (Android Only)', '✗', 'addon:₹50/user/mo', 'addon:₹50/user/mo'),
    planRow('Rewards and Recognition', '✗', 'addon:₹30/user/mo', 'addon:₹30/user/mo'),
    planRow('Roster/Rotational Shift', '✗', 'addon:₹30/user/mo', 'addon:₹30/user/mo'),
    planRow('Performance Management', '✗', 'addon:₹40/user/mo', 'addon:₹40/user/mo'),
    planRow('Kredeye-AI Attendance System', '✗', 'addon:₹50/user/mo', 'addon:₹50/user/mo'),
    planRow('Klocky', '✗', 'addon:₹50/user/mo', 'addon:₹50/user/mo'),
    planRow('Custom Branding', '✗', '✓', '✓'),
    planRow('Timesheet', '✗', 'Coming Soon', 'Coming Soon'),
    planRow('Background Verification', '✗', 'Coming Soon', 'Coming Soon'),
];

const PLAN_CONFIG = {
    professional: { label: 'Professional', monthlyBase: 1749, perAdditionalEmp: 70 },
    enterprise: { label: 'Enterprise', monthlyBase: 3750, perAdditionalEmp: 150 },
};

const RULE_FIELD_MAP = {
    name: 'name', description: 'description', effectiveDate: 'effective_date',
    inTime: 'in_time', outTime: 'out_time',
    autoDeduction: 'auto_deduction', manualDeductionDate: 'manual_deduction_date',
    anomalyTracking: 'anomaly_tracking',
    inTimeEnabled: 'in_time_enabled', inTimeGrace: 'in_time_grace',
    outTimeEnabled: 'out_time_enabled', outTimeGrace: 'out_time_grace',
    workDurationEnabled: 'work_duration_enabled', fullDayHours: 'full_day_hours', halfDayHours: 'half_day_hours',
    maxBreakDurationEnabled: 'max_break_duration_enabled', maxBreakDuration: 'max_break_duration',
    maxBreaksEnabled: 'max_breaks_enabled', maxBreaksCount: 'max_breaks_count',
    autoClockOutEnabled: 'auto_clock_out_enabled',
    clockDevice: 'clock_device',
    overtimeEnabled: 'overtime_enabled', overtimeApprovalEnabled: 'overtime_approval_enabled',
    shift24HoursEnabled: 'shift_24_hours_enabled', webClockEnabled: 'web_clock_enabled',
    liveGpsTrackingEnabled: 'live_gps_tracking_enabled', ipRestrictionEnabled: 'ip_restriction_enabled',
    kredEyeEnabled: 'kredeye_enabled', autoClockInOutEnabled: 'auto_clock_in_out_enabled',
    selfieAttendanceEnabled: 'selfie_attendance_enabled', geoFencingEnabled: 'geo_fencing_enabled',
    attendanceRadius: 'attendance_radius', mapType: 'map_type',
    compOffEnabled: 'comp_off_enabled', compOffAutoApproveEnabled: 'comp_off_auto_approve_enabled',
    simplePunchesEnabled: 'simple_punches_enabled', penaltyRulesEnabled: 'penalty_rules_enabled',
    penaltyInTimeEnabled: 'pen_in_time_enabled', penaltyInTimeHourlyEnabled: 'pen_in_time_hourly_enabled',
    penaltyInTimeAllowed: 'pen_in_time_allowed', penaltyInTimeInterval: 'pen_in_time_interval', penaltyInTimePenalty: 'pen_in_time_penalty',
    penaltyOutTimeEnabled: 'pen_out_time_enabled', penaltyOutTimeHourlyEnabled: 'pen_out_time_hourly_enabled',
    penaltyOutTimeAllowed: 'pen_out_time_allowed', penaltyOutTimeInterval: 'pen_out_time_interval', penaltyOutTimePenalty: 'pen_out_time_penalty',
    penaltyWorkDurationEnabled: 'pen_work_duration_enabled', penaltyWorkDurationHourlyEnabled: 'pen_work_duration_hourly_enabled',
    penaltyWorkDurationHalfDayBasedEnabled: 'pen_work_duration_half_day_based_enabled',
    penaltyWorkDurationAllowed: 'pen_work_duration_allowed', penaltyWorkDurationInterval: 'pen_work_duration_interval',
    penaltyWorkDurationPenalty: 'pen_work_duration_penalty',
};

const MINUTE_OPTIONS = Array.from({ length: 60 }, (_, i) => i);

const PENALTY_DEDUCTION_LABELS = {
    casual_leave: 'Casual Leave',
    earned_leave: 'Earned Leave',
    loss_of_pay: 'Loss of Pay',
};

const RULE_GENERAL_TOGGLE_KEYS = [
    'inTimeEnabled', 'outTimeEnabled', 'workDurationEnabled',
    'maxBreakDurationEnabled', 'maxBreaksEnabled', 'autoClockOutEnabled',
];

const COMPANY_LIST_CONFIG = {
    designation: {
        stateKey: 'companyDesignations',
        editingKey: 'editingDesignationId',
        editFormKey: 'editDesignationForm',
        addingKey: 'addingDesignation',
        newFormKey: 'newDesignationForm',
        listUrl: '/kredily/company/designation/list',
        addUrl: '/kredily/company/designation/add',
        updateUrl: '/kredily/company/designation/update',
        deleteUrl: '/kredily/company/designation/delete',
        deleteConfirm: 'Delete this designation?',
        deleteFailMsg: 'Failed to delete designation.',
    },
    grade: {
        stateKey: 'companyGrades',
        editingKey: 'editingGradeId',
        editFormKey: 'editGradeForm',
        addingKey: 'addingGrade',
        newFormKey: 'newGradeForm',
        listUrl: '/kredily/company/grade/list',
        addUrl: '/kredily/company/grade/add',
        updateUrl: '/kredily/company/grade/update',
        deleteUrl: '/kredily/company/grade/delete',
        deleteConfirm: 'Delete this grade?',
        deleteFailMsg: 'Failed to delete grade.',
    },
};

const ADMIN_ROLE_CONFIG = {
    ceo: { listKey: 'admins', addUrl: '/kredily/company/admin/add', removeUrl: '/kredily/company/admin/remove' },
    hr_admin: { listKey: 'admins', addUrl: '/kredily/company/admin/add', removeUrl: '/kredily/company/admin/remove' },
    company_ceo: { listKey: 'ceos', addUrl: '/kredily/company/ceo/add', removeUrl: '/kredily/company/ceo/remove', singleSelect: true },
    finance_admin: { listKey: 'financeAdmins', addUrl: '/kredily/company/finance_admin/add', removeUrl: '/kredily/company/finance_admin/remove' },
    hr_executive: { listKey: 'hrExecutives', addUrl: '/kredily/company/hr_executive/add', removeUrl: '/kredily/company/hr_executive/remove' },
};

const ADMIN_ROLE_CARDS_BASE = [
    {
        key: 'company_ceo', badge: 'CEO', name: 'CEO', listKey: 'ceos', singleSelect: true,
        subtitle: 'Head of the organization & HR Admin.',
        payroll: true, permCount: 5,
        checklist: [
            'View all employee profiles',
            'View sensitive info — PAN, IDs & salary',
            'Edit employee profiles',
            'Approve attendance & leave',
            'Create / manage admins',
        ],
    },
    {
        key: 'hr_admin', badge: 'HR', name: 'HR Admin', listKey: 'admins', singleSelect: false,
        subtitle: 'Full people + payroll control.',
        payroll: true, permCount: 5,
        checklist: [
            'View all employee profiles',
            'View sensitive info — PAN, IDs & salary',
            'Edit employee profiles',
            'Approve attendance & leave',
            'Create / manage admins',
        ],
    },
    {
        key: 'finance_admin', badge: 'FIN', name: 'Finance Admin', listKey: 'financeAdmins', singleSelect: false,
        subtitle: 'Salary, bank & sensitive ID details.',
        payroll: true, permCount: 2,
        checklist: [
            'View salary & bank details',
            'View sensitive info — PAN & IDs',
        ],
    },
    {
        key: 'hr_executive', badge: 'HRX', name: 'HR Executive', listKey: 'hrExecutives', singleSelect: false,
        subtitle: 'People ops without payroll access.',
        payroll: false, permCount: 4,
        checklist: [
            'View all profiles (non-payroll)',
            'View sensitive info — PAN, IDs, DOB',
            'Add & edit employee profiles',
            'Edit, upload & approve attendance/leave',
        ],
        noPayrollNote: true,
    },
];

const ADMIN_PERMISSION_MATRIX = [
    { label: 'View all employee profiles', company_ceo: true, hr_admin: true, finance_admin: false, hr_executive: true },
    { label: 'View sensitive info (PAN / IDs)', company_ceo: true, hr_admin: true, finance_admin: true, hr_executive: true },
    { label: 'Edit employee profiles', company_ceo: true, hr_admin: true, finance_admin: false, hr_executive: true },
    { label: 'Approve attendance & leave', company_ceo: true, hr_admin: true, finance_admin: false, hr_executive: true },
    { label: 'Salary & bank details', company_ceo: true, hr_admin: true, finance_admin: true, hr_executive: false },
    { label: 'Payroll access', company_ceo: true, hr_admin: true, finance_admin: true, hr_executive: false },
    { label: 'Create / manage admins', company_ceo: true, hr_admin: true, finance_admin: false, hr_executive: false },
    { label: 'Attendance device & face setup', company_ceo: true, hr_admin: false, finance_admin: false, hr_executive: false },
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

// Load Inter once so all Kredily screens use the same font as the live app.
(function loadKredilyFont() {
    try {
        if (!document.getElementById('kd-inter-font')) {
            const link = document.createElement('link');
            link.id = 'kd-inter-font';
            link.rel = 'stylesheet';
            link.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap';
            document.head.appendChild(link);
        }
    } catch (e) {
        // Font is optional; the system font is the fallback.
    }
})();

export class KredilyDashboard extends Component {
    static template = "kredily.Dashboard";
    static components = { KredilyTopbarIcons, KredilyExpenseAdmin, KredilyAssetsHub, KredilyTimesheet, KredilyPeopleXP, KredilyHiringHub, KredilyInsurance, KredilyPerformance };

    setup() {
        _ensureKredilyFont();
        this.rpc = useService("rpc");
        this.orm = useService("orm");
        this.action = useService("action");
        this.router = useService("router");
        this.notification = useService("notification");
        const uid = session.uid;
        // Show a dummy picture until the user has a real photo (Odoo's default is a camera placeholder).
        this.avatarUrl = "/kredily/static/src/img/avatar-dummy.svg";
        this.orm.read("res.users", [uid], ["image_128"]).then((rows) => {
            if (rows && rows[0] && rows[0].image_128) {
                this.avatarUrl = `/web/image/res.users/${uid}/image_128`;
                this.render();
            }
        }).catch(() => {});
        const companyId = session.user_companies ? session.user_companies.current_company : session.company_id;
        this.companyLogoUrl = `/web/image/res.company/${companyId}/logo?v=${Date.now()}`;
        this.companyName = 'Annapurna Travels';
        this.userName = (session.name || '').split(' ')[0] || 'there';
        const DOW = ['SUN','MON','TUE','WED','THU','FRI','SAT'];
        const MON = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
        const DOW_FULL = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
        const MON_FULL = ['January','February','March','April','May','June','July','August','September','October','November','December'];
        const today = new Date();
        this.dateLabel = `${DOW[today.getDay()]} ${today.getDate()}, ${MON[today.getMonth()]} ${today.getFullYear()}`;
        this.dateLabelFull = `${DOW_FULL[today.getDay()]}, ${today.getDate()} ${MON_FULL[today.getMonth()]} ${today.getFullYear()}`;
        const nameParts = (session.name || '').trim().split(' ');
        this.userInitials = (nameParts[0] ? nameParts[0][0] : '') + (nameParts.length > 1 ? nameParts[nameParts.length - 1][0] : '');
        this.userInitials = this.userInitials.toUpperCase() || 'U';
        const now = new Date();

        this.minuteOptions = MINUTE_OPTIONS;
        this.penaltyDeductionLabels = PENALTY_DEDUCTION_LABELS;

        this.form16Records = [];

        this.attColumnDefs = [
            { key: 'id', label: 'ID' },
            { key: 'name', label: 'Employee Name' },
            { key: 'status', label: 'Status' },
            { key: 'in_time', label: 'In Time' },
            { key: 'out_time', label: 'Out Time' },
            { key: 'work_duration', label: 'Work Duration' },
            { key: 'location', label: 'Location' },
            { key: 'department', label: 'Department' },
            { key: 'grade', label: 'Grade' },
            { key: 'outstanding_anomalies', label: 'Outstanding Anomalies' },
            { key: 'late_arrived', label: 'Late Arrived' },
            { key: 'late_duration', label: 'Late Duration' },
            { key: 'overtime_duration', label: 'Overtime Duration' },
            { key: 'break_duration', label: 'Break Duration' },
            { key: 'breaks', label: 'Breaks' },
            { key: 'manager', label: 'Manager' },
            { key: 'clock_in_device', label: 'Clock-In Device' },
            { key: 'clock_out_device', label: 'Clock-Out Device' },
        ];

        this.leaveBalColumnDefs = [
            { key: 'id', label: 'ID' },
            { key: 'name', label: 'Employee Name' },
            { key: 'department', label: 'Department' },
            { key: 'location', label: 'Location' },
        ];

        this.leaveBalRiskLabels = {
            no_policy: 'No policy',
            under_utilised: 'Under-utilised',
            on_track: 'On track',
            over_utilised: 'Over-utilised',
        };

        this.leaveAssignColumnDefs = [
            { key: 'sub_department', label: 'Sub Department' },
            { key: 'designation', label: 'Designation' },
            { key: 'location', label: 'Location' },
            { key: 'date_of_joining', label: 'Date of Joining' },
        ];

        const _onbDraft = _loadOnbDraft();
        this.state = useState({
            // Navigation
            notActivatedCount: 87,
            onboardedCount: 92,
            invalidEmailCount: 1,
            mobileNotVerifiedCount: 2,
            clockedIn: false,
            clockLoading: false,
            accountMenuOpen: false,
            clockOfficeHours: '',
            clockNoEmployee: false,
            attV2Tab: 'hub',
            attClockInIso: null,
            clockLockUntil: 0,
            attElapsedSeconds: 0,
            attClosedTodaySeconds: 0,
            attCalMonth: new Date().getMonth(),
            attCalYear: new Date().getFullYear(),
            attLogsSubTab: 'daily',
            attDailyLog: {
                date: new Date().toISOString().slice(0, 10),
                loading: false,
                rows: [],
                firstPunch: null,
                lastPunch: null,
                workDuration: null,
                anomalies: 0,
            },
            attMonthlyLog: {
                dateFrom: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10),
                dateTo: new Date().toISOString().slice(0, 10),
                loading: false,
                rows: [],
                summary: { present: 0, anomalies: 0, avgWork: '—', leaveOff: 0 },
                page: 1,
                perPage: 25,
            },
            attRule: { loading: false, data: null, subTab: 'schedule' },
            attHub: { loaded: false, loading: false, data: null },
            attRequests: { loaded: false, loading: false, rows: [] },
            attRequestModalOpen: false,
            attRequestForm: {},
            attInsights: { loaded: false, loading: false, data: null },
            attCC: { loaded: false, loading: false, data: null, search: '', statusFilter: '', loadedAt: null, tick: 0 },
            attCCTab: 'hub',
            attCCApprovals: {
                loaded: false, loading: false, rows: [], total: 0, search: '', statusTab: 'open',
                month: new Date().getMonth() + 1, year: new Date().getFullYear(), selectedIds: [],
            },
            attCCAnalytics: { loaded: false, loading: false, data: null },
            attCCDevices: {
                loaded: false, loading: false, devices: [], subTab: 'management',
                logsDate: new Date().toISOString().slice(0, 10), logsDateLabel: '', logsRows: [], logsLoading: false,
                logsFilters: { serial: '', date: '', status: '' }, logsFilterOpen: '', logsSortBy: '', logsSortDir: 'asc', logsPage: 1, logsPerPage: 10,
            },
            leaveV2Tab: 'hub',
            leaveTeamCal: {
                loaded: false, loading: false, token: 0, rows: [],
                year: new Date().getFullYear(), month: new Date().getMonth() + 1, filter: '',
            },
            myLeaveTab: 'hub',
            myLeaveEmp: {
                loaded: false, loading: false, apps: [], holidays: [], team: [],
                calY: new Date().getFullYear(), calM: new Date().getMonth(), scope: 'both',
                search: '', statusFilter: '', typeFilter: '', pendingOnly: false, sortBy: 'start_date', sortDir: 'desc',
                page: 1, perPage: 25, filterOpen: false,
            },
            leaveHub: { loaded: false, loading: false, data: {} },
            leaveEncashments: { rows: [], loading: false },
            leaveApprovals: {
                loaded: false, loading: false, rows: [], total: 0, page: 1, pages: 1, perPage: 25,
                search: '', statusFilter: 'pending', sortBy: 'id', sortDir: 'desc',
                selectedIds: [], showPerPageMenu: false, showFilterMenu: false,
            },
            leaveV2Rules: {
                loaded: false, loading: false, list: [], activeSubTab: 'rules',
                showEditModal: false, editMode: 'create', editRuleId: null, editForm: {}, editError: '', editSaving: false,
                showAssignModal: false, assignRuleId: null, assignRuleName: '', assignEffectiveDate: '',
                assignSearch: '', assignRows: [], assignSelectedIds: [], assignLoading: false, assignSaving: false,
                assignSortBy: 'id', assignSortDir: 'asc', assignPage: 1, assignPerPage: 50, assignTotal: 0, assignPages: 1,
                assignRuleCounts: {}, assignFilters: { department: [], location: [], grade: [] },
                assignFilterOptions: { departments: [], locations: [], grades: [] }, assignFiltersLoaded: false,
                showAssignFilterMenu: null, showPerPageMenuAssign: false,
            },
            leaveV2Assignments: {
                loaded: false, loading: false, rows: [], total: 0, page: 1, perPage: 25, pages: 1,
                search: '', selectedIds: [], ruleChips: {}, showPerPageMenu: false,
                showAssignPopup: false, assignPopupRuleId: '', assignPopupEffectiveDate: '', assignPopupSaving: false,
                showBulkDeleteConfirm: false, bulkDeleting: false, importing: false,
            },
            attCCLogs: {
                loaded: false, loading: false, rows: [], total: 0, page: 1, perPage: 25,
                search: '', date: new Date().toISOString().slice(0, 10), dateLabel: '', view: 'table',
                monthLoaded: false, monthLoading: false, monthRows: [], monthDays: [], monthLabel: '',
                subTab: 'daily', penaltyMonthDate: new Date().toISOString().slice(0, 10),
                selectedIds: [],
                filterOpen: false, statusFilter: '', deptFilter: '', designationFilter: '', nameFilter: '', filterDraft: [], sortBy: '', sortDir: 'asc', departments: [], designations: [],
            },
            selfieModalOpen: false,
            selfieStage: 'camera',
            selfieCapturedData: '',
            selfieError: '',
            hasAvatar: false,
            showLeaveAssignInfoModal: false,
            activeApp: 'launcher',
            showNewDashboardBanner: true,
            uiVersion: localStorage.getItem('kd_ui_version') === 'legacy' ? 'legacy' : 'new',
            teamSize: 1,
            pendingApprovalsCount: 0,
            presentTodayCount: 0,
            presentTodayPct: 0,
            onLeaveTodayCount: 0,
            wfhTodayCount: 0,
            teamAbsentList: [],
            sidebarCollapsed: localStorage.getItem('kd_sidebar_collapsed') !== '0',
            peopleDiscover: {
                tab: 'discover',
                search: '',
                dirSearch: '',
                filter: 'all',
                rows: [],
                loading: false,
                loaded: false,
                mobileUsersCount: 0,
                signedInCount: 0,
                notSignedInCount: 0,
                dirSortDir: 'asc',
                dirFilterOpen: false,
                dirStatusFilter: 'all',
                dirDeptFilter: 'all',
                dirColumnsMenuOpen: false,
                dirColumns: { department: true, designation: true, grade: true, manager: true, email: true, phone: true, status: true },
                dirViewMode: 'table',
                favorites: JSON.parse(localStorage.getItem('kd_directory_favorites') || '[]'),
                dirFavoritesOnly: false,
            },
            onboardingInviting: {},
            onboardingBulkInviting: false,
            reports: {
                columnsMenuOpen: false,
                columns: { category: true, description: true },
                favorites: JSON.parse(localStorage.getItem('kd_reports_favorites') || '[]'),
                favoritesOnly: false,
            },
            myProfileV2: {
                tab: 'personal',
                empId: null,
                letterheads: [],
                otp: { policyId: null, sent: false, code: '', masked: '', error: '', busy: false },
                viewingOther: false,
                editSection: null,
                basicForm: {},
                workForm: {},
                resignForm: {},
                data: null,
                loading: false,
                eduModalOpen: false,
                eduForm: {},
                famModalOpen: false,
                famKind: 'member',
                famForm: {},
                docTab: 'ids',
                policies: [],
                docModalOpen: false,
                docForm: {},
                updateModalOpen: false,
                updateForm: {},
                saving: false,
                leaveTab: 'balances',
                leaveRequests: { loading: false, loaded: false, rows: [], search: '' },
                expenseTab: 'hub',
                expenseHub: { loaded: false, loading: false, data: null },
                expenseClaims: { loading: false, loaded: false, rows: [], search: '' },
                expenseModalOpen: false,
                expenseForm: {},
                pms: { loaded: false, loading: false, data: null },
                fileManager: { loaded: false, loading: false, rows: [], search: '' },
                resignationModalOpen: false,
                resignationForm: { date: '' },
                resignationApplying: false,
            },
            myNetwork: {
                manager: null,
                skipLevel: null,
                directReports: [],
                loading: false,
                loaded: false,
            },
            sceneMenuOpen: false,
            learnTab: 'my',
            learnEmpTab: 'home',
            learnFilter: 'all',
            learnExploreCat: 'All',
            learnExploreQuery: '',
            // Courses and journeys come from the server later; empty until then (matches live Kredily).
            learnCatalog: [],
            learnSkills: [],
            learnBadges: [
                { name: 'First Course', icon: '🥇', earned: false },
                { name: 'Path Finisher', icon: '🛤️', earned: false },
                { name: 'Perfect Score', icon: '💯', earned: false },
                { name: '4-Week Streak', icon: '🔥', earned: false },
                { name: 'Early Bird', icon: '🌅', earned: false },
                { name: 'Top 3 Monthly', icon: '🏆', earned: false }
            ],
            scene: localStorage.getItem('kd_scene') || 'morning',
            weather: localStorage.getItem('kd_weather') || 'clear',
            darkMode: localStorage.getItem('kd_dark_mode') === '1',

            dashboardSearchTerm: '',
            dashboardSearchDropdownResults: [],
            dashboardSearchDropdownOpen: false,
            cmdPaletteOpen: false,
            qaShortcutsOpen: false,
            qaPinned: (() => {
                try {
                    const v = JSON.parse(localStorage.getItem('kd_qa_pinned') || 'null');
                    if (Array.isArray(v)) return v;
                } catch (e) { /* ignore */ }
                return ['attendance', 'leave', 'payroll', 'directory', 'performance', 'id_card', 'insurance', 'expense', 'konnect', 'timesheet'];
            })(),
            companyProfileTab: 'overview',
            companyProfile: null,
            companyProfileEditing: false,
            myPlan: {
                selectedPlan: 'enterprise',
                duration: '1 Year',
                employees: 94,
                seatsUsed: 0,
                seatsTotal: 0,
                validTill: '',
                activeSince: '',
                canEdit: false,
            },
            companyProfileForm: {},
            companyAddresses: [],
            editingAddressId: null,
            editAddressForm: {},
            addingAddress: false,
            newAddressForm: {},
            announcements: [],
            announcementsLoading: false,
            newAnnouncementMessage: '',
            postingAnnouncement: false,
            showAnnouncementComposer: false,
            sideAnn: { composing: false, editingId: null, text: '', saving: false },
            admins: [],
            adminsLoading: false,
            ceos: [],
            ceosLoading: false,
            financeAdmins: [],
            financeAdminsLoading: false,
            hrExecutives: [],
            hrExecutivesLoading: false,
            showAdminPicker: false,
            adminPickerRole: null,
            adminPickerSearch: '',
            selectedAdminEmployeeId: null,
            companyDepartments: [],
            companyEmployeesList: [],
            departmentSearch: '',
            departmentHeadFilter: 'all',
            departmentFilterOpen: false,
            departmentColumnsMenuOpen: false,
            departmentColumns: { head: true, headcount: true },
            designationSearch: '',
            designationCountFilter: 'all',
            designationFilterOpen: false,
            designationColumnsMenuOpen: false,
            designationColumns: { headcount: true },
            editingDepartmentId: null,
            editDepartmentForm: {},
            addingDepartment: false,
            newDepartmentForm: {},
            subDeptModal: null,
            attQuickMenuOpen: false,
            attReminderSending: false,
            attQuickToast: '',
            onbAddModal: null,
            onbQuickAdd: _onbDraft.quickAdd || null,
            myLeaveBalance: [],
            personPanel: null,
            companyCustomFields: [],
            editingCustomFieldId: null,
            editCustomFieldForm: {},
            addingCustomField: false,
            newCustomFieldForm: {},
            designationSubTab: 'designations',
            companyDesignations: [],
            editingDesignationId: null,
            editDesignationForm: {},
            addingDesignation: false,
            newDesignationForm: {},
            companyGrades: [],
            editingGradeId: null,
            editGradeForm: {},
            addingGrade: false,
            newGradeForm: {},
            policiesSubTab: 'company_policies',
            esign: { rows: [], loading: false, error: '', selectedId: null, detail: null },
            companyPolicies: [],
            expandedPolicyId: null,
            policyRowsCollapsed: {},
            policyModalOpen: false,
            policyModalMode: 'add',
            policyForm: {},
            policyErrorMessage: '',
            statutoryCompanyId: {},
            statutoryEditing: false,
            statutoryForm: {},
            personsSubTab: 'director',
            companyPersons: [],
            personsCounts: { director: 0, auditor: 0, company_secretary: 0 },
            editingPersonId: null,
            editPersonForm: {},
            addingPerson: false,
            newPersonForm: {},
            companyBankAccounts: [],
            editingBankId: null,
            editBankForm: {},
            addingBank: false,
            newBankForm: {},

            showMenuDrawer: false,
            menuDrawerOpenGroups: {},
            activeAttSubTab: 'logs',
            analyticsView: 'monthly',
            analyticsRangeOffset: 0,
            activeLeaveSubTab: 'logs',
            leaveLogs: {
                year: '2026',
                search: '',
                perPage: 20,
                rows: [],
                selectedCount: 0,
            },
            leaveSettings: {
                financialYearCycle: false,
                skipLevelApproval: false,
            },
            leaveSettingsV2: {
                loading: false,
                loaded: false,
                yearStartMonth: 1,
                carryForwardExpiry: 'end_of_leave_year',
                skipLevelApproval: false,
                peerToPeerDonation: false,
                savingCycle: false,
                savingApproval: false,
                cycleSaved: false,
                approvalSaved: false,
            },
            leaveAnalytics: {
                view: 'Weekly',
                rangeOffset: 0,
                byLeaveType: 'Comp Off',
                byDepartmentTags: ['Crompton Greaves', 'Mandideep'],
            },
            leaveBalance: {
                search: '',
                page: 1,
                perPage: 20,
                loading: false,
                loaded: false,
                rows: [],
                selectedIds: [],
            },
            leaveBalTypes: [],
            leaveBalColumns: {
                id: true,
                name: true,
                department: true,
                location: true,
            },
            leaveBalColumnsDropdownOpen: false,
            leaveAssignColumnsDropdownOpen: false,
            leaveAssignShowDropdownOpen: false,
            leaveBalShowDropdownOpen: false,
            leaveRules: {
                activeTab: 'rules',
                detailTab: 'general',
                selectedId: 'earned',
                editingGeneral: false,
                editingAdvanced: false,
                deleteConfirmId: null,
                removeRuleConfirm: null,
                customTypesLoaded: false,
                assign: {
                    search: '',
                    selectedIds: [],
                    page: 1,
                    perPage: 20,
                    total: 0,
                    pages: 1,
                    loading: false,
                    showAssignRuleModal: false,
                    assignRuleSelectedIds: [],
                    assignEffectiveDate: '',
                    // Optional columns, toggled via the "+" Choose Columns
                    // dropdown; hidden by default like the reference design.
                    columns: {
                        sub_department: false,
                        designation: false,
                        location: false,
                        date_of_joining: false,
                    },
                    // Loaded from /kredily/directory/data (same source as the
                    // Directory module) so only real employees that exist in
                    // Directory appear here. See loadLeaveAssignRows().
                    rows: [],
                },
                types: [
                    { id: 'earned', name: 'Earned Leave', employees: 'No Employees', disabled: false },
                    { id: 'lop', name: 'Loss Of Pay', employees: '7 Employees', disabled: false },
                    { id: 'casual', name: 'Casual Leave', employees: 'No Employees', disabled: true },
                    { id: 'wfh', name: 'Work From Home', employees: 'No Employees', disabled: true },
                    { id: 'sick', name: 'Sick Leave', employees: 'No Employees', disabled: true },
                    { id: 'maternity', name: 'Maternity Leave', employees: 'No Employees', disabled: true },
                    { id: 'paternity', name: 'Paternity Leave', employees: 'No Employees', disabled: true },
                    { id: 'onduty', name: 'ON Duty Leave', employees: 'No Employees', disabled: true },
                    { id: 'event', name: 'Event Leave', employees: 'No Employees', disabled: true },
                    { id: 'compoff', name: 'Comp Off', employees: 'No Employees', disabled: true },
                    { id: 'officestaff', name: 'Office Staff Leave', employees: '1 Employee', disabled: true },
                    { id: 'leavetype2', name: 'Leave Type 2', employees: 'No Employees', disabled: true },
                ],
                details: {
                    earned: {
                        name: 'Earned Leave',
                        effectiveDate: '01/01/26',
                        description: 'This is a default description for the Leave Type. You can customise this.',
                        shortName: '',
                        leavesAllowed: '48.0',
                        weekendsCountAsLeave: false,
                        holidaysBetweenLeave: false,
                        accrualBasis: true,
                        presentDayBasis: false,
                        accrualFrequency: 'Monthly',
                        accrualPeriod: 'End',
                        allowedUnderProbation: false,
                        allowedUnderNotice: false,
                        leaveEncashEnabled: true,
                        maxLeavesEncashable: '01',
                        carryForwardEnabled: true,
                        allRemainingLeaves: true,
                        maxLeavesAllowedInMonth: '4',
                        continuousLeavesAllowed: '2',
                        negativeLeavesAllowed: true,
                        negativeLeavesCount: '01',
                        futureDatedLeavesAllowed: true,
                        futureDatedLeavesAllowedAfter: '120',
                        backdatedLeavesAllowed: true,
                        backdatedLeavesAllowedUpTo: '120',
                        applyLeavesForNextYearTill: 'February',
                    },
                    casual: {
                        name: 'Casual Leave',
                        description: 'This is a default description for the Leave Type. You can customise this.',
                        shortName: '',
                        leavesAllowed: '12.0',
                        weekendsCountAsLeave: false,
                        holidaysBetweenLeave: false,
                        accrualBasis: true,
                        presentDayBasis: false,
                        accrualFrequency: 'Monthly',
                        accrualPeriod: 'End',
                        allowedUnderProbation: false,
                        allowedUnderNotice: false,
                        leaveEncashEnabled: false,
                        maxLeavesEncashable: '01',
                        carryForwardEnabled: false,
                        allRemainingLeaves: false,
                        maxLeavesAllowedInMonth: '4',
                        continuousLeavesAllowed: '4',
                        negativeLeavesAllowed: false,
                        negativeLeavesCount: '01',
                        futureDatedLeavesAllowed: true,
                        futureDatedLeavesAllowedAfter: '0',
                        backdatedLeavesAllowed: true,
                        backdatedLeavesAllowedUpTo: '15',
                        applyLeavesForNextYearTill: 'February',
                    },
                    lop: {
                        isLOP: true,
                        name: 'Loss of Pay',
                        effectiveDate: '04/01/26',
                        description: 'This is a default description for the Leave Type. You can customise this.',
                        shortName: '--',
                        weekendsCountAsLeave: true,
                        holidaysBetweenLeave: true,
                        allowedUnderProbation: true,
                        allowedUnderNotice: false,
                        lopSummaryToEmployee: false,
                        futureDatedLeavesAllowed: true,
                        futureDatedLeavesAllowedAfter: '0',
                        backdatedLeavesAllowed: false,
                        applyLeavesForNextYearTill: 'February',
                    },
                },
            },
            attLogs: {
                date: new Date().toISOString().slice(0, 10),
                search: '',
                departmentIds: [],
                gradeIds: [],
                locationIds: [],
                managerIds: [],
                statusIds: [],
                filterDraft: { department: [], grade: [], location: [], manager: [], status: [] },
                page: 1,
                pages: 1,
                perPage: 10,
                total: 0,
                rows: [],
                summary: { present: 0, absent: 0, leave: 0, anomaly: 0 },
                selectedIds: [],
                loading: false,
                sortBy: 'name',
                sortDir: 'asc',
                view: 'table',
                calYear: new Date().getFullYear(),
                calMonth: new Date().getMonth() + 1,
                calSearch: '',
                calPage: 1,
                calPages: 1,
                calPerPage: 10,
                calTotal: 0,
                calRows: [],
                calLoading: false,
            },
            attLogColumns: {
                id: true,
                name: true,
                status: true,
                in_time: true,
                out_time: true,
                work_duration: true,
                location: true,
                department: true,
                grade: true,
                outstanding_anomalies: true,
                late_arrived: true,
                late_duration: true,
                overtime_duration: true,
                break_duration: true,
                breaks: true,
                manager: true,
                clock_in_device: true,
                clock_out_device: true,
            },
            attColumnsDropdownOpen: false,
            attSortDropdownOpen: false,
            attShowDropdownOpen: false,
            attFilterDropdownOpen: null,
            attRoleView: 'admin',
            myEmployeeId: null,
            myEmployeeName: '',
            myAnomalyCount: 0,
            myLeaveApply: {
                leaveType: '',
                startDate: '',
                endDate: '',
                reason: '',
                error: '',
                submitting: false,
                submitted: false,
            },
            leaveEmpDetail: {
                show: false,
                employeeId: null,
                employeeName: '',
                subTab: 'apply',
                selectedRuleId: null,
                ruleDetailTab: 'general',
                myApplications: { loading: false, rows: [] },
                applyModal: {
                    show: false,
                    leaveType: '',
                    startDate: '',
                    startHalf: 'first_half',
                    endDate: '',
                    endHalf: 'second_half',
                    reason: '',
                    error: '',
                    submitting: false,
                },
            },
            myAttendanceLog: {
                date: new Date().toISOString().slice(0, 10),
                rows: [],
                sessions: [],
                hasAnomaly: false,
                summary: { work_duration: '-', break_duration: '-', overtime_duration: '-' },
                loading: false,
            },
            myAttendanceLogTab: 'daily',
            myAttendanceMonthlyLog: {
                loading: false,
                rows: [],
                total: 0,
                page: 1,
                perPage: 10,
                pages: 1,
                dateFrom: '',
                dateTo: '',
                selectedIds: [],
            },
            prEmpDetail: {
                show: false,
                employeeId: null,
                employeeName: '',
                profile: null,
                subTab: 'payslip',
                paySlip: { year: new Date().getFullYear(), month: new Date().getMonth() + 1, loading: false, found: false, data: null },
                salaryStructure: { loading: false, found: false, data: null },
                incomeTax: { loading: false, found: false, data: null },
                bankAccountForm: {},
                bankAccountSaving: false,
                bankAccountEditing: false,
                taxDeclaration: { fy: '2026-2027', selectedScheme: 'new' },
            },
            attManualAdd: {
                show: false,
                empId: null,
                empName: '',
                date: '',
                inTime: '',
                outTime: '',
                error: '',
                saving: false,
                suggestions: [],
                showSuggestions: false,
            },
            attDepartments: [],
            attGrades: [],
            attLocations: [],
            attManagers: [],
            autoLogTab: 'penalty',
            penaltyLogs: {
                loading: false,
                allRows: [],
                search: '',
                page: 1,
                perPage: 20,
                selectedIds: [],
            },
            compOffLogs: {
                loading: false,
                loaded: false,
                rows: [],
                page: 1,
                perPage: 20,
                pages: 1,
                total: 0,
                selectedIds: [],
                search: '',
                monthDate: new Date().toISOString().slice(0, 10),
            },
            overtimeLogs: {
                loading: false,
                loaded: false,
                rows: [],
                page: 0,
                perPage: 20,
                pages: 0,
                total: 0,
                selectedIds: [],
                search: '',
                monthDate: new Date().toISOString().slice(0, 10),
            },
            attSettings: {
                mobilePunchIn: true,
                geoFencing: false,
                autoClockoutHours: 12,
                missedPunchReminder: true,
                cycleFrom: 1,
                limitBackdatedAR: false,
                backdatedARDays: '',
                limitARPerMonth: false,
                arPerMonthLimit: '',
                manualPenaltyDeduction: false,
                compOffReminder: false,
                skipLevelApproval: true,
                pendingApprovalDigest: false,
                anomalyAlertSlack: false,
                dailyAttendanceReportReminder: false,
                lateEarlyPunchReminder: false,
            },
            clockReq: { ask_selfie: true, geo_required: false },
            attCycleEditMode: false,
            attCycleDayDropOpen: false,
            attCyclePenaltyRunning: false,
            attendanceApprovals: {
                rows: [],
                selectedIds: [],
                search: '',
                closedAnomalies: false,
            },
            attRules: {
                shiftTab: 'normal',
                rulesSubTab: 'attendance',
                detailTab: 'general',
                selectedGroupId: null,
                groups: [],
                assigned: [], assignedLoading: false,
                rulesLoading: false,
                deleteConfirmId: null,
                editingName: false,
                editingDescription: false,
                name: '',
                description: '',
                effectiveDate: '',
                inTime: '10:30 AM',
                outTime: '07:30 PM',
                autoDeduction: false,
                manualDeductionDate: 31,
                anomalyTracking: true,
                inTimeEnabled: true,
                inTimeGrace: '00:10',
                outTimeEnabled: true,
                outTimeGrace: '00:30',
                workDurationEnabled: true,
                fullDayHours: '07:00',
                halfDayHours: '04:00',
                maxBreakDurationEnabled: false,
                maxBreakDuration: '03:00',
                maxBreaksEnabled: false,
                maxBreaksCount: 2,
                autoClockOutEnabled: true,
                timePickerField: null,
                timePickerHour: 12,
                timePickerMinute: 0,
                timePickerMeridiem: null,
                clockDevice: 'mobile',
                overtimeEnabled: false,
                overtimeApprovalEnabled: false,
                overtimeBasis: 'shift_hours',
                overtimeMinWorkHours: 7.0,
                overtimeBeforeShiftEnabled: false,
                overtimeAfterShiftEnabled: false,
                overtimeBreakImpact: 'excluding',
                overtimeRoundUpFrom: 31,
                overtimeIgnoreUpTill: 15,
                overtimeRoundUpDropOpen: false,
                overtimeIgnoreTillDropOpen: false,
                rulesErrorMessage: '',
                shift24HoursEnabled: false,
                webClockEnabled: false,
                liveGpsTrackingEnabled: false,
                ccTab: 'schedule',
                ccSearch: '',
                assignModal: {
                    open: false, search: '', rows: [], selectedIds: [], loading: false, effectiveDate: '',
                    department: '', grade: '', location: '', sortBy: 'id', sortDir: 'asc', page: 1, perPage: 50,
                    departments: [], grades: [], locations: [],
                },
                ipRestrictionEnabled: false,
                allowedIps: '',
                kredEyeEnabled: false,
                autoClockInOutEnabled: false,
                selfieAttendanceEnabled: false,
                geoFencingEnabled: true,
                geoLocations: [],
                selectedLocationId: '',
                attendanceRadius: 50,
                mapType: 'roadmap',
                compOffEnabled: false,
                compOffAutoApproveEnabled: false,
                simplePunchesEnabled: false,
                penaltyRulesEnabled: false,
                penaltyInTimeEnabled: true,
                penaltyInTimeHourlyEnabled: false,
                penaltyInTimeAllowed: 4,
                penaltyInTimeInterval: 3,
                penaltyInTimePenalty: 'half_day',
                penaltyInTimeDeduction: ['casual_leave', 'earned_leave', 'loss_of_pay'],
                penaltyOutTimeEnabled: true,
                penaltyOutTimeHourlyEnabled: false,
                penaltyOutTimeAllowed: 4,
                penaltyOutTimeInterval: 3,
                penaltyOutTimePenalty: 'half_day',
                penaltyOutTimeDeduction: ['casual_leave', 'earned_leave', 'loss_of_pay'],
                penaltyWorkDurationEnabled: true,
                penaltyWorkDurationHourlyEnabled: false,
                penaltyWorkDurationHalfDayBasedEnabled: false,
                penaltyWorkDurationAllowed: 4,
                penaltyWorkDurationInterval: 3,
                penaltyWorkDurationPenalty: 'half_day',
                penaltyWorkDurationDeduction: ['casual_leave', 'earned_leave', 'loss_of_pay'],
                isDefault: false,
                assign: {
                    rows: [],
                    total: 0,
                    page: 1,
                    pages: 1,
                    perPage: 100,
                    selectedIds: [],
                    search: '',
                    loading: false,
                    showSelectRuleModal: false,
                    showEffectiveDateModal: false,
                    pendingRuleId: null,
                    effectiveDate: '',
                    removeRuleConfirm: null,
                },
                rotSubTab: 'roster',
                rostersLoaded: false, rosterSearch: '', rotWeekOffset: 0,
                rosters: [],
                selectedRosterId: null,
                rosterShowConfirmModal: false,
                rosterShowSuccessToast: false,
                rosterToastMessage: '',
                rosterAssignedExpanded: false,
                rosterAssign: {
                    showModal: false,
                    search: '',
                    page: 1,
                    pages: 1,
                    perPage: 100,
                    total: 0,
                    rows: [],
                    selectedIds: [],
                    selectedRows: {},
                    loading: false,
                },
                rosterCalendar: {
                    search: '',
                    ruleTimes: {},
                },
            },
            activeMainTab: 'run',
            auditSearch: '',
            auditRecords: [],
            statSubTab: 'form16',
            form16Rows: [], form16Msg: '', form16Busy: false,
            planNote: '', couponNote: '',
            form16InnerTab: 'generation',
            financialYear: '2026-2027',
            form16Search: '',
            partAFileName: '',
            partBFileName: '',
            f16admin: { name: '', designation: '', fatherName: '', location: '', tdsAddress: '', signingDate: '', generatedDate: '' },
            f16adminEditMode: false,
            f24qData: [],
            form12bbRows: [],
            insights: { loaded: false, loading: false, data: null },
            claudeInsight: '',
            f24qTab: 'overview',
            f24qActiveQuarter: 'q1',
            f24qChallanQuarter: 'q4',
            f24qSettings: {
                typeOfEmployer: '', statusOfEmployer: '',
                tanOfEmployer: '', panOfEmployer: '', nameOfEmployer: '',
                branchOfEmployer: '', empFlatNo: '', empPremises: '',
                empRoad: '', empArea: '', empTown: '', empState: '',
                empPin: '', empEmail: '', empStdCode: '', empTelephone: '',
                empAddressChanged: false,
                respName: '', respDesignation: '', respFlatNo: '',
                respPremises: '', respRoad: '', respArea: '', respTown: '',
                respState: '', respPin: '', respEmail: '', respStdCode: '',
                respTelephone: '', respMobile: '', respPan: '',
                respAddressChanged: false,
            },
            showAddChallan: false,
            challan: {
                payrollMonth: 'January 2027', minorHeadCode: 'TDS payable by taxpayer',
                serialNo: '', totalAmount: '', paymentDate: '', chequeNo: '', bankName: '',
                incomeTax: '', surcharge: '', educationCess: '',
                interest: '', penalty: '', others: '',
                bsrCode: '', voucherDate: '', bankChallanNo: '',
            },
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
                missing_pan_count: 0,
                missing_bank_count: 0,
                avg_presence_pct: 0,
                attrition_pct: 0,
            },
            p2Tab: 'hub',
            p2CfgSection: '',
            p2Pfesi: {
                loading: false, editPf: false, editEsi: false, search: '', importMsg: '',
                pf: { enabled: true, effDate: '', formula: 'basic_12', ceiling: true, inCtc: true, edli: false },
                esi: { enabled: true, effDate: '', inCtc: true, override: true, wageBased: false },
                draftPf: {}, draftEsi: {},
            },
            myPay: { loaded: false, loading: false, data: null, tab: 'hub', search: '', fy: '', taxTab: 'summary', tax: null, decl: null, declForm: {}, declMsg: '', structure: null, bank: null, declTab: 'overview', formTab: '12bb', declOpen: true, scheme: 'New Tax Scheme', idModal: { open: false, aadhaar: '', saving: false, error: '' }, addrModal: { open: false, line1: '', line2: '', city: '', state: '', pincode: '', saving: false, error: '' }, bankModal: { open: false, holder: '', account: '', ifsc: '', date: '', saving: false, error: '', errors: {} } },
            pplTab: 'structures',
            complianceTab: 'filings',
            complianceExportQueued: false,
            complianceAuditRows: [],
            complianceAuditTotal: 0,
            p2Activity: [],
            p2ActivityLoading: false,
            trendsLoading: false,
            headcountTrend: [],
            payrollTrend: [],
            peopleV2Tab: 'overview',
            orgChart: { loading: false, loaded: false, employees: [], zoom: 1 },
            lifecycleNudgeMsg: '',
            empIdSettings: { enabled: false, prefix: '', digits: '', starting_from: '', suggestedStart: 1 },
            empIdEditing: false,
            empIdSaving: false,
            onbNewIds: [],
            peopleTabFilter: 'active',
            peopleViewMode: 'grid',
            peopleColsOpen: false,
            peopleCols: { designation: true, department: true, email: true, phone: true, status: true },
            peopleTabSearch: '',
            peopleTabPage: 1,
            peopleTabPerPage: 25,
            showOnboardEmpModal: false,
            onboardEmpStep: 1,
            onboardEmpSaving: false,
            onboardEmpError: '',
            onboardEmpForm: {
                firstName: '', middleName: '', lastName: '',
                email: '', phone: '', doj: '', preOnboarding: false,
                jobTitle: '', dob: '', gender: '',
                employeeCode: '', departmentId: '', subDepartment: '', designationId: '',
                managerId: '', locationId: '', employeeType: '', probationPeriod: '',
                doj2: '', billingStatus: 'non_billable',
                ctc: '', accountHolderName: '', bankName: '', city: '', branchName: '',
                ifscCode: '', accountNumber: '', notes: '',
            },
            onboardOptionsLoaded: false,
            onboardOptions: { departments: [], designations: [], locations: [], managers: [] },
            onboardBranchLookupMsg: '',
            peopleOverviewLoading: false,
            peopleOverview: {
                total_employees: 0, department_count: 0, location_count: 0, signed_in_count: 0,
                new_joiners_30d: 0, avg_tenure_years: 0,
                gender: { female: 0, male: 0, other: 0 },
                profile_gaps_count: 0,
                lifecycle: {
                    prejoiners: 0, onboarding: 0, active: 0, notice: 0, exited_90d: 0,
                    prejoiners_list: [], onboarding_list: [], active_list: [], notice_list: [], exited_list: [],
                },
                dept_breakdown: [], tenure_breakdown: { '0-1y': 0, '1-3y': 0, '3-5y': 0, '5y+': 0 },
                employment_type_breakdown: [],
            },
            attSnapLoading: false,
            attSnap: {
                total_employees: 0,
                late_count: 0, late_list: [],
                on_leave_count: 0, on_leave_list: [],
                absent_count: 0, absent_list: [],
            },
            p2MonthPickerOpen: false,
            dashExtrasLoaded: false,
            holidaysList: [],
            hol: {
                tab: 'calendar', view: 'month', loaded: false, loading: false, items: [],
                year: new Date().getFullYear(), month: new Date().getMonth() + 1,
                selected: this._todayIso(), location: '', typeFilter: '', search: '',
                sortBy: 'date', sortDir: 1, showFilter: false,
                modal: false, mode: 'add', saving: false, deleteId: null, locs: [],
                form: { id: null, kind: 'holiday', name: '', date: '', picks: {} },
            },
            upcomingBirthdays: [],
            upcomingAnniversaries: [],
            aiInsightDismissed: false,
            compliance: null,
            lastCycle: null,
            verify: { loaded: false, loading: false, columns: [], rows: [], filter: 'all', selected: [], msg: '' },
            kai: { open: false, view: 'menu', messages: [], input: '', loading: false, wide: false, status: null,
                   settingsOpen: false,
                   support: { active: false, waiting: true, lastId: 0, timer: null },
                   nav: (() => { try { return localStorage.getItem('kd_kai_nav') !== '0'; } catch (e) { return true; } })(),
                   dock: (() => { try { return localStorage.getItem('kd_kai_dock') !== '0'; } catch (e) { return true; } })() },
            onbDescribe: { open: false, rows: [], search: '', saving: false, msg: '' },
            onbMeta: { loaded: false, isNewSignup: false },
            dashRole: 'ceo',
            onbTab: _onbDraft.tab || 'ai_setup',
            onbStep: _onbDraft.step || 1,
            onbCountsLoaded: false,
            onbCounts: { designations: 0, locations: 0, attendanceRules: 0, leaveTypes: 0, holidaysTotal: 0, biometric: 0, mailServers: 0 },
            onbDesignations: [],
            onbLocations: [],
            onbDragging: false,
            onbUploading: false,
            onbUploadResult: null,

            letterTab: 'hub',
            letterDataLoaded: false,
            letterStudioOpen: false,
            myLetters: { tab: 'mine', rows: [], types: [], loaded: false, loading: false, letterType: '', reason: '', sending: false, msg: '', team: [], teamLoaded: false, teamLoading: false, teamForm: { open: false, loaded: false, members: [], memberId: "", letterType: "", reason: "" } },
            letterRequests: [],
            letterTemplates: [],
            letterTypes: [],
            letterGenMode: 'manual',
            letterGenType: '',
            letterGenTemplateId: '',
            letterGenTemplatesForType: [],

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
            p2Sort: { att: { key: '', dir: '' }, leave: { key: '', dir: '' }, ot: { key: '', dir: '' }, sr: { key: '', dir: '' }, ar: { key: '', dir: '' } },
            attPerPage: 25,
            arTab: 'lop_reversal', arRows: { lop_reversal: [], salary_revision: [] }, arQuery: '', arPage: 1, arPerPage: 10, arDialog: null,
            srAll: [], srQuery: '', srP2Page: 1, srP2PerPage: 10,
            variablePage: 1, variablePerPage: 25,
            adhocPage: 1, adhocPerPage: 25,
            attList: [], attTotal: 0, attPage: 1, attPages: 1, attSelectedIds: [],
            leaveList: [], leaveTotal: 0, leavePage: 0, leavePages: 0, leaveSelectedIds: [],
            otList: [], otTotal: 0, otPage: 1, otPages: 1, otSelectedIds: [],

            // Inline editing
            attEditId: null, attEditVal: '',
            otEditId: null, otEditVal: '',

            // Attendance - Add Employee dialog
            attAddShowDialog: false,
            attAddEmpName: '', attAddEmpId: null,
            attAddLop: '', attAddError: '',
            attAddSuggestions: [], attAddShowSuggestions: false, attAddHighlightIdx: -1,

            // Salary Revision
            srList: [], srTotal: 0, srPage: 1, srPages: 1,
            srSearch: '', srPerPage: 20, srSelectedIds: [],
            srShowDropdown: false,

            // Tax Override
            txTab: 'income_tax',
            txList: [], txTotal: 0, txPage: 1, txPages: 1,
            txSearch: '', txPerPage: 25,
            txEditId: null, txEditAmount: '', txEditAmountYtd: '',
            txSelectedIds: [],
            txShowExportModal: false,
            txShowPerPageDropdown: false,
            txAddShowDialog: false,
            txAddEmpName: '', txAddEmpId: null,
            txAddAmount: '', txAddError: '',
            txAddSuggestions: [], txAddShowSuggestions: false, txAddHighlightIdx: -1,

            // Pay Register
            prPerPage: 25,
            prList: [], prTotal: 0, prPage: 1, prPages: 1, prChangedIds: [],
            prSearch: '', prHasChanges: true,
            prStatusFilter: '', prDeptFilter: '', prDepartments: [],
            prLopOpen: false, prLopRows: [], prLopFileName: '', prLopMsg: '', prLopOk: true,
            prSelectedIds: [], prSelectedNetPay: 0,
            prLopEditId: null, prLopEditVal: '',
            prFilterCol: 'dept_pan',
            prShowFilterDrop: false,
            prShowConfirmModal: false, prVerifiedCheck: false, prShowSuccessModal: false,
            prShowPayslipModal: false, prPayslipIndex: -1,

            // JV Output
            jvRows: [], jvTotalDebit: 0, jvTotalCredit: 0,
            jvShowExportModal: false,

            // Payout
            poList: [], poTotal: 0, poPage: 1, poPages: 1,
            poSearch: '', poPerPage: 20,
            poSelectedIds: [], poSelectedNetPay: 0,
            poShowPerPageDrop: false,
            poCounts: { paid: 0, initiated: 0, failed: 0, unpaid: 0, pending: 0, uncertain: 0, approval_pending: 0 },
            poShowStatusModal: false, poStatusEditRow: null, poBulkMode: false,
            poStatusNewValue: '', poStatusTransactionRef: '', poStatusReason: '',
            poModeFilter: '', poShowModeDrop: false,
            poSortCol: '', poSortDir: 'asc', poColFilters: {}, poFilterOpen: '',

            // Employee autocomplete (Adhoc dialog)
            empSuggestions: [],
            showEmpSuggestions: false,
            empHighlightIdx: -1,
            empSelectedId: null,

            // Wage Based Inputs
            wgTab: 'hourly_wage',
            wgList: [], wgTotal: 0, wgPage: 1, wgPages: 1,
            wgSearch: '', wgPerPage: 20,
            wgSortCol: '', wgSortDir: 'asc',
            wgImportMsg: '', wgImportOk: true,
            wgSelectedIds: [],
            wgShowPerPageDropdown: false,
            wgShowConfirmModal: false,
            wgShowExportModal: false,
            wgEditId: null,
            wgEditWage: '', wgEditUnits: '', wgEditOt: '', wgEditOtHrs: '',

            // Salary on Hold
            shList: [], shTotal: 0, shPage: 1, shPages: 1,
            shSearch: '', shPerPage: 20, shSelectedIds: [],
            shSortCol: '', shSortDir: 'asc',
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
            asPerPage: 100000,
            asTotal: 0,
            asSelectedIds: [],
            asLoading: false,
            asRows: [],
            // People & Salaries → Salary View: filters + dynamic component columns
            asDeptId: '',
            asFilterStructId: '',
            asDepartments: [],
            asFilterStructures: [],
            asComponents: [],
            asColumnsDropdownOpen: false,
            asVisibleColumns: {
                ctc: true, overtime: true, basic: true, hra: true,
                employee_pf: false, employee_esi: false, esi_employer: true, pf_employer: true,
                special: true, medical_allowance: false, hostel_allowance: false, petrol_allowance: false,
            },
            // Inline cell edit
            asCellEdit: { rowId: null, field: null, val: '' },
            // Edit modal
            asShowEditModal: false,
            asEditEmpId: null,
            asEditEmpName: '',
            asEditEffectiveDate: '',
            asEditCtc: '',
            asEditOvertime: '',
            asEditBasic: '',
            asEditHra: '',
            // Export queued modal
            asExportModalOpen: false,
            // Delete confirmation modal
            asDeleteConfirmOpen: false,
            asDeleteRowId: null,
            asDeleteRowName: '',
            // Import modal
            asImportModalOpen: false,
            asImportCb1: false,
            asImportCb2: false,
            asImportCb3: false,
            asImportMsg: '',
            asImportMsgType: '',
            // Assign dialog
            asShowAssignDialog: false,
            asAssignStructureId: null,
            asAssignEffectiveDate: '',
            asAssignError: '',
            asStructureList: [],
            asPopup: null,
            asAssignResult: null,
            asBigAssignOpen: false,

            // Create Structure
            csSelectedId: 1,
            csShowCreateTypes: false,
            csCreateType: 'regular',
            csNewStructureName: '',
            csCreateError: '',
            csEditingName: false,
            csNameInput: '',
            csDescriptionInput: '',
            csEarningsInput: [],
            csDeductionsInput: [],
            csAddEarningMenuOpen: false,
            csAddDeductionMenuOpen: false,
            csPreviewCtc: 1200000,
            csStructures: [
                { id: 1,  name: 'Sample Salary Structure 1',  employees: 94, isDefault: true,
                  earnings: [
                    { name: 'Basic',              calc: '0' },
                    { name: 'HRA',                calc: '0' },
                    { name: 'Special Allowances', calc: 'Balancing Amount of CTC' },
                    { name: 'Overtime',           calc: '0' },
                  ],
                  deductions: [
                    { name: 'PF Employer',  calc: 'System Calculated' },
                    { name: 'ESI Employer', calc: 'System Calculated' },
                  ],
                },
                { id: 2,  name: 'SANSKAAR VALLY DRIVER',      employees: 1,  isDefault: false, earnings: [{ name: 'Basic', calc: '0' }], deductions: [] },
                { id: 25, name: 'Job based Wage',             employees: 0,  isDefault: false, earnings: [], deductions: [] },
                { id: 26, name: 'Contractor Salary Structure',employees: 0,  isDefault: false, earnings: [], deductions: [] },
                { id: 7,  name: 'Custom Salary Structure_7',  employees: 0,  isDefault: false, earnings: [], deductions: [] },
                { id: 8,  name: 'Custom Salary Structure_8',  employees: 0,  isDefault: false, earnings: [], deductions: [] },
                { id: 9,  name: 'Custom Salary Structure_9',  employees: 0,  isDefault: false, earnings: [], deductions: [] },
                { id: 10, name: 'Custom Salary Structure_10', employees: 0,  isDefault: false, earnings: [], deductions: [] },
                { id: 11, name: 'Custom Salary Structure_11', employees: 0,  isDefault: false, earnings: [], deductions: [] },
                { id: 12, name: 'Custom Salary Structure_12', employees: 0,  isDefault: false, earnings: [], deductions: [] },
                { id: 13, name: 'Custom Salary Structure_13', employees: 0,  isDefault: false, earnings: [], deductions: [] },
                { id: 14, name: 'Custom Salary Structure_14', employees: 0,  isDefault: false, earnings: [], deductions: [] },
                { id: 15, name: 'Custom Salary Structure_15', employees: 0,  isDefault: false, earnings: [], deductions: [] },
            ],

            // Setup Payroll
            activeSetupTab: 'payroll_settings',
            wzFileName: '',
            raOpen: false,
            raRules: [],
            raEmpName: '',
            psHasChanges: false,
            psSaving: false,
            setupSettingsLoaded: false,
            setupPayCycleDropdown: false,
            setupSettings: {
                payCycleFrom: 1,
                payCycleTo: 31,
                hasPF: true,
                employeeContribution: '',
                pfCeiling: true,
                hasESI: true,
                hasPT: false,
                dirShowDepartment: false,
                dirShowDesignation: false,
                dirShowEmail: false,
                dirShowPhone: false,
                dirShowLocation: false,
            },

            // Statutory & Reports
            statOpen: {
                pf_ecr: false, pf_bulk_add: false,
                bulk_kyc: false, bulk_exit: false, esi: false,
            },

            // Advanced Settings
            activeAdvTab: 'payroll_settings',
            showExtraAdvTabs: true,
            advTabs: [
                { key: 'payroll_settings', label: 'Payroll Settings' },
                { key: 'pf_esi',           label: 'PF & ESI Settings' },
                { key: 'pt',               label: 'PT Settings' },
                { key: 'declaration',      label: 'Declaration Settings' },
                { key: 'component',        label: 'Component' },
                { key: 'payout',           label: 'Payout Settings' },
                { key: 'payslip',          label: 'Payslip Settings' },
                { key: 'bank',             label: 'Bank Integration' },
            ],
            payrollEnabled: true,
            activePayTab: 'pay_settings',
            advEffDate: '',
            savedAdvEffDate: '',
            payDaysEffDate: '',
            savedPayDaysEffDate: '',
            accessControlEffDate: '',
            savedAccessControlEffDate: '',
            advEffDateDisplay: 'April 1, 2026',
            advEditingEffDate: false,
            payCycleFrom: 1,
            leaveCycleFrom: 1,
            payoutDate: 7,
            dojCutOff: 15,
            payDropOpen: null,
            // Bank Integration tabs
            bankActiveTab: 'kredpay',
            // Payout Settings employee table
            payoutEmpList: [],
            payoutEmpLoading: false,
            payoutEmpSearch: '',
            payoutEmpPage: 1,
            payoutEmpPerPage: 20,
            payoutEmpSelected: [],
            payoutEmpAllChecked: false,
            showPayoutEditModal: false,
            payoutEditEmp: null,
            payoutEditForm: { city: '', branch_name: '', ifsc_code: '', account_number: '', payment_mode: '', bank_name: '', account_holder: '', effective_date: '' },
            decimalPayslip: false,
            // Payslip Settings
            payslipActiveFormat: 1,
            payslipDefaultFormat: '1',
            ptStateList: [], ptStatesSel: [], ptDefaultState: '', ptSlabState: '', ptSlabs: [], ptSlabMsg: '', ptEmpEdit: null,
            bank: { kredpay: {}, icici: {} },
            bankStmt: { rows: [], total: 0 },
            bankEditing: '', bankForm: {}, bankError: '', bankFundsAmount: '',
            payslipFormats: [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,'Custom'],
            wageEsiOvertime: false,
            enableDA: false,
            paySettingsDirty: false,
            paySettingsError: '',
            savedPayCycleFrom: 1,
            savedLeaveCycleFrom: 1,
            savedPayoutDate: 7,
            savedDojCutOff: 15,
            savedDecimalPayslip: false,
            savedWageEsiOvertime: false,
            savedEnableDA: false,
            savedPtEffDate: '',
            allowPtStateOverride: true,
            savedAllowPtStateOverride: true,
            ptCardEditMode: false,
            ptSettingsError: '',
            showSuccessModal: false,
            successMessage: '',
            selectedPayDays: [],
            fixedPaydays: false,
            fixedPaydayVal: 30,
            payDaysDirty: false,
            payDaysError: '',
            accessControlDirty: false,
            accessControlError: '',
            savedIncludeWeeklyOffs: true,
            savedIncludeHolidays: true,
            savedFixedPaydays: false,
            savedFixedPaydayVal: 30,
            savedShowTaxProjection: false,
            savedShowTaxComputation: false,
            // PF & ESI Settings
            activePFESITab: 'pf_settings',
            pfEnabled: true,
            pfEffDate: '',
            savedPfEffDate: '',
            pfEffDateDisplay: 'April 1, 2026',
            pfEmployeeContrib: 'Basic * 12%',
            pfFixedAmount: '',
            enableStatMinCeiling: true,
            lopDependant: false,
            pfInCTC: true,
            edliInCTC: false,
            pfSettingsDirty: false,
            esiEnabled: true,
            esiEffDateDisplay: 'April 1, 2026',
            esiEffDate: '',
            savedEsiEffDate: '',
            includeEsiInCTC: true,
            allowIndividualOverride: true,
            enableWageBasedESI: false,
            esiSettingsDirty: false,
            // PF Overview
            overviewSearch: '',
            overviewAnnual: true,
            overviewPage: 1,
            overviewPageSize: 20,
            overviewSelected: [],
            overviewSelectAll: false,
            overviewEmployees: [],
            // Individual PF & ESI Modal
            indivModalOpen: false,
            indivModalEmpId: null,
            indivModalEmpName: '',
            indivPfApplicable: true,
            indivPfEffDate: '',
            indivPfNumber: '',
            indivPfDateJoined: '',
            indivUan: '',
            indivEpsNumber: '',
            indivVpf: 0,
            indivPfOverride: false,
            indivPfEmployee: '',
            indivPfEmployer: '',
            indivExcludePfFromCTC: false,
            indivStatutoryMinimum: false,
            indivEdliAdminCharges: false,
            indivEsiApplicable: true,
            indivEsiEffDate: '',
            indivEsiNumber: '',
            indivEsiOverride: false,
            indivEsiEmployee: '.0075 * Gross',
            indivEsiEmployer: '.0325 * Gross',
            // PT Settings
            activePTTab: 'pt_settings',
            ptEnabled: false,
            ptEffDate: this._todayIso(),
            ptAllStates: false,
            ptStateValue: '',
            ptStateOverride: false,
            ptSettingsDirty: false,
            // PT Overview
            ptOverviewSearch: '',
            ptOverviewPage: 1,
            ptOverviewPageSize: 20,
            ptOverviewSelected: [],
            ptOverviewSelectAll: false,
            ptOverviewEmployees: [],
            // Component Settings
            activeCompTab: 'base',
            baseComponents: [
                { id: 1, name: 'Basic',              formula: 'CTC * 0.45',              infoTip: '', muted: false, editable: true },
                { id: 2, name: 'HRA',                formula: '0',                      infoTip: 'For Income Tax Calculation, HRA Exemption is available up to 50% of Basic for Metro City and 40% of Basic for Non-Metro City.', muted: false, editable: false },
                { id: 3, name: 'PF Employer',        formula: 'System Calculated',      infoTip: 'PF will be calculated based on the settings in the PF settings tab. If the setting is Off, then the value will reflect as 0.', muted: true, editable: false },
                { id: 4, name: 'ESI Employer',       formula: 'System Calculated',      infoTip: 'ESI will be calculated based on the settings in the ESI settings tab. If the setting is Off, then the value will reflect as 0.', muted: true, editable: false },
                { id: 5, name: 'Special Allowances', formula: 'Balancing Amount of CTC', infoTip: '', muted: true, editable: false },
            ],
            baseCardEditMode: false,
            recurringComponents: [],
            recurringLoading: false,
            recurringSearch: '',
            variableComponents: [],
            variableCompList: [],
            variableCompLoading: false,
            variableCompSearch: '',
            showVarCompModal: false,
            varCompModalMode: 'add',
            varCompEditId: null,
            showVarFormulaHelp: false,
            varCompForm: {
                name: '', frequency: 'monthly', taxable: false,
                annual_limit: '', individual_override: false,
                esi_applicable: false, prorate: false, included_in_ctc: false,
            },
            varCompFormError: '',
            // Adhoc component types
            adhocEarnings: [],
            adhocDeductions: [],
            adhocCompLoading: false,
            showAdhocCompModal: false,
            adhocCompModalMode: 'add',
            adhocCompEditId: null,
            adhocCompForm: { name: '', adhoc_type: 'earning', taxable: false, included_in_ctc: false },
            adhocCompFormError: '',
            // Create Component modal
            showCreateCompModal: false,
            compModalMode: 'add',
            compEditId: null,
            compForm: {
                name: '',
                kredily_type: 'allowance',
                taxable: false,
                annual_limit: '',
                individual_override: false,
                proof_required: false,
                esi_applicable: false,
                included_in_ctc: false,
                lop_dependant: false,
                calc_type: 'flat',
            },
            compFormError: '',
            compStructureList: [],
            // Declaration Page
            declPageTab: 'tax_scheme',
            declFinYear: '2026 - 2027',
            declFinYearOpen: false,
            declFinYearList: [
                '2026 - 2027','2025 - 2026','2024 - 2025','2023 - 2024',
                '2022 - 2023','2021 - 2022','2020 - 2021','2019 - 2020','2018 - 2019'
            ],
            declSearch: '',
            declPage: 1,
            declShowExportPopup: false,
            declShowDownloadModal: false,
            formsInnerTab: 'form12bb',
            declExportApproved: false,
            declExportSubmitted: false,
            declPerPage: 10,
            declTotal: 0,
            declRows: [],
            declTaxSchemeRows: [],
            declSelectedIds: [],
            declLoading: false,
            declSortCol: '',
            declSortDir: 'asc',
            dedInnerTab: 'sec80c',
            // Declaration Settings
            declarationWindowEnabled: true,
            declMonthlyYearly: 'monthly',
            mandatoryProofSubmission: false,
            declEditing: false,
            declMonthFrom: '01',
            declMonthTo: '01',
            declCutoffMonth: 'January',
            declCutoffDay: '01',
            declYearlyFrom: '',
            declYearlyTo: '',
            declApplyAll: false,
            declSelectEmployee: '',
            declEmpSearch: '',
            declSelectedEmpIds: [],
            declAllEmployees: [],
            declEmpListLoading: false,
            dontConsiderHraDefault: false,
            oneTimePaymentTaxable: false,
            declDayOptions: Array.from({length: 31}, (_, i) => ({ val: String(i+1).padStart(2,'0'), lbl: String(i+1).padStart(2,'0') })),
            declMonthOptions: ['January','February','March','April','May','June','July','August','September','October','November','December'],
            // ID Studio
            idStudio: {
                level: 'L1',
                cardType: 'id',
                idTemplate: 'minimal_pro',
                visitingTemplate: 'minimal_white',
                side: 'front',
                primaryColor: '#5b5bff',
                secondaryColor: '#EF4444',
                dualColor: true,
                optLogo: true,
                optQr: true,
                optValid: true,
                optNfc: true,
                fieldSlots: {
                    employee_id: 'header', department: 'info', grade: 'info',
                    blood_group: 'undername', joining_date: 'hidden', valid_until: 'footer',
                    emergency_contact: 'back', office_address: 'back', custom_access: 'hidden',
                    ..._loadIdCustomFields().reduce((acc, f) => ({ ...acc, [f.key]: f.slot || 'info' }), {}),
                },
                customFields: _loadIdCustomFields(),
                addFieldOpen: false,
                newField: { label: '', value: '', slot: 'info' },
                employees: [],
                employeesLoaded: false,
                selectedEmployeeId: null,
                employeeDetail: null,
                loadingEmployee: false,
                settingsLoaded: false,
                saving: false,
            },
            // Pay Days Calculation
            includeWeeklyOffs: false,
            includeHolidays: false,
            // Access Control
            showTaxProjection: false,
            showTaxComputation: false,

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
        });

        this._hashInitialized = false;

        // "Ask Kai" from the top-bar Guide panel: open the Kai drawer (optionally with a first question).
        this._onKaiOpenEvent = (ev) => this.kaiOpenFromGuide(ev && ev.detail && ev.detail.message);
        onMounted(() => {
            window.addEventListener('kredily:open-kai', this._onKaiOpenEvent);
            let pending = null;
            try {
                pending = JSON.parse(sessionStorage.getItem('kredily_open_kai_pending') || 'null');
                sessionStorage.removeItem('kredily_open_kai_pending');
            } catch (e) { pending = null; }
            if (pending) this.kaiOpenFromGuide(pending.message);
        });
        onWillUnmount(() => window.removeEventListener('kredily:open-kai', this._onKaiOpenEvent));
        onMounted(() => this.startLiveRefresh());
        onMounted(() => this.applyNavTitles());
        onPatched(() => this.applyNavTitles());
        onWillUnmount(() => { if (this._liveTimer) clearInterval(this._liveTimer); });

        onWillStart(async () => {
            this.loadPlanForSidebar();
            const _earlyCtx = this.props.action && this.props.action.context;
            const _earlyApp = this.router.current.hash.kd_app;
            const _landsOnLauncher = !(_earlyCtx && _earlyCtx.open_module && _earlyCtx.open_module !== 'launcher')
                && (!_earlyApp || _earlyApp === 'launcher' || !this._SWITCHABLE_APPS.includes(_earlyApp))
                && this.state.activeApp === 'launcher';
            if (_landsOnLauncher) {
                // Fire the dashboard widgets in parallel with the main data call instead of after it.
                this.loadLauncherExtras();
            }
            const nameLookup = this.orm.searchRead('hr.employee', [['user_id', '=', uid]], ['name'], { limit: 1 })
                .then((emps) => {
                    if (emps.length && emps[0].name) {
                        const empName = emps[0].name.trim();
                        this.userName = empName.split(' ')[0];
                        const parts = empName.split(' ');
                        this.userInitials = ((parts[0] ? parts[0][0] : '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || this.userInitials;
                    }
                })
                .catch((e) => console.error('Employee name lookup error:', e));
            await Promise.all([nameLookup, this.loadData(false, _landsOnLauncher)]);
            this.loadMyLeaveBalance();
            this.loadMyMonthlyForCard();
            const ctx = this.props.action && this.props.action.context;
            const initialModule = ctx && ctx.open_module;
            const hashApp = this.router.current.hash.kd_app;
            if (initialModule && initialModule !== 'launcher') {
                this.openSidebarModule(initialModule);
                if (initialModule === 'company' && ctx.open_company_tab) {
                    this.setCompanyProfileTab(ctx.open_company_tab);
                } else if (initialModule === 'attendance' && ctx.open_att_subtab) {
                    this.setAttSubTab(ctx.open_att_subtab);
                } else if (initialModule === 'leave' && ctx.open_leave_subtab) {
                    this.setLeaveSubTab(ctx.open_leave_subtab);
                } else if (initialModule === 'payroll' && ctx.open_payroll_tab) {
                    this.setMainTab(ctx.open_payroll_tab);
                }
            } else if (hashApp && hashApp !== 'launcher' && this._SWITCHABLE_APPS.includes(hashApp)) {
                this._activateAppFromHash(hashApp);
                this._hashInitialized = true;
                this.ensureMyLettersLoaded();
                this.ensureAttHubLoaded();
            } else {
                this._syncAppHash(this.state.activeApp);
                if (this.state.activeApp === 'launcher') {
                    this.loadLauncherExtras();
                }
            }
        });

        onMounted(() => {
            document.body.classList.add('kredily-force-fullscreen');
        });

        useEffect(
            () => {
                const q = this.state.onbQuickAdd;
                _saveOnbDraft({
                    tab: this.state.onbTab,
                    step: this.state.onbStep,
                    quickAdd: q ? { first: q.first, last: q.last, contact: q.contact, rows: q.rows.map((r) => ({ ...r })), error: '', saving: false } : null,
                });
            },
            () => {
                const q = this.state.onbQuickAdd;
                return [this.state.onbTab, this.state.onbStep, q && q.first, q && q.last, q && q.contact, q && q.rows.length];
            }
        );

        onMounted(() => {
            this._attTimerId = setInterval(() => {
                if (this.state.clockedIn && this.state.attClockInIso) {
                    this.state.attElapsedSeconds = Math.max(0, Math.floor((Date.now() - new Date(this.state.attClockInIso).getTime()) / 1000));
                }
            }, 1000);
            this._attCCTickId = setInterval(() => {
                if (this.state.attCC.loadedAt) this.state.attCC.tick = (this.state.attCC.tick || 0) + 1;
            }, 15000);
        });

        onWillUnmount(() => {
            document.body.classList.remove('kredily-force-fullscreen');
            this._stopSelfieCamera();
            clearInterval(this._attTimerId);
            clearInterval(this._attCCTickId);
        });

        const SWITCHABLE_APPS = ['attendance', 'attendance_v2', 'payroll', 'payroll_v2', 'launcher', 'leave', 'leave_v2', 'company', 'people_discover', 'company_v2', 'my_profile_v2', 'onboarding_v2', 'reports_v2', 'compliance_v2', 'letter_v2', 'holiday_v2', 'expense_v2', 'assets_v2', 'timesheet_v2', 'peoplexp_v2', 'insurance_v2', 'performance_v2', 'hiring_v2', 'learn_v2', 'idstudio'];
        this._SWITCHABLE_APPS = SWITCHABLE_APPS;
        this._activateAppFromHash = (target) => {
            this._applyActiveApp(target);
            if (target === 'people_discover' && !this.state.peopleDiscover.loaded) {
                this.loadPeopleDiscover();
            }
            if (target === 'people_discover' && !this.state.peopleOverview.total_employees) {
                this.loadPeopleOverview();
            }
            if (target === 'company_v2' && !this.state.companyProfile) {
                this.loadCompanyProfile();
            }
            if (target === 'my_profile_v2' && !this.state.myProfileV2.data) {
                this._initProfileV2();
            }
            if (target === 'onboarding_v2' && !this.state.peopleDiscover.loaded) {
                this.loadPeopleDiscover();
            }
            if (target === 'compliance_v2' && !Object.keys(this.state.statutoryCompanyId || {}).length) {
                this.loadStatutoryCompanyId();
            }
            if (target === 'idstudio') {
                this.openIdStudio();
            }
            if (target === 'attendance_v2') {
                this.loadClockStatus();
            }
            if (target === 'payroll_v2') {
                this.loadData(true);
                this.loadLauncherExtras();
                this.loadP2Activity();
            }
            if (target === 'holiday_v2' && !this.state.hol.loaded) {
                this.loadHolV2();
            }
            if (target === 'letter_v2' && !this.state.letterDataLoaded) {
                this.loadLetterData();
            }
            if (target === 'leave_v2' && !this.state.leaveHub.loaded && !this.state.leaveHub.loading) {
                this.loadLeaveV2Hub();
            }
            if (target === 'launcher') {
                this.loadLauncherExtras();
            }
        };
        this._onPopState = () => {
            const target = this.router.current.hash.kd_app;
            if (target && target !== this.state.activeApp && SWITCHABLE_APPS.includes(target)) {
                this._activateAppFromHash(target);
            }
        };
        onMounted(() => {
            window.addEventListener('popstate', this._onPopState);
        });
        onWillUnmount(() => {
            window.removeEventListener('popstate', this._onPopState);
        });

        this._asSearchTimer = null;

        this._closeDropdowns = () => {
            this.state.attQuickMenuOpen = false;
            this.state.srShowDropdown = false;
            this.state.shShowDropdown = false;
            this.state.poFilterOpen = '';
            this.state.showEmpSuggestions = false;
            this.state.shShowEmpSuggestions = false;
            this.state.prShowFilterDrop = false;
            this.state.poShowPerPageDrop = false;
            this.state.setupPayCycleDropdown = false;
            this.state.attCycleDayDropOpen = false;
            this.state.attColumnsDropdownOpen = false;
            this.state.attSortDropdownOpen = false;
            this.state.attShowDropdownOpen = false;
            this.state.attFilterDropdownOpen = null;
            this.state.leaveBalColumnsDropdownOpen = false;
            this.state.leaveAssignColumnsDropdownOpen = false;
            this.state.leaveAssignShowDropdownOpen = false;
            this.state.leaveBalShowDropdownOpen = false;
            this.state.attRules.timePickerField = null;
            this.state.attRules.overtimeRoundUpDropOpen = false;
            this.state.attRules.overtimeIgnoreTillDropOpen = false;
            this.state.leaveApprovals.showFilterMenu = false;
            this.state.leaveApprovals.showPerPageMenu = false;
            this.state.leaveV2Rules.showAssignFilterMenu = null;
            this.state.leaveV2Rules.showPerPageMenuAssign = false;
            this.state.leaveV2Assignments.showPerPageMenu = false;
        };
        onMounted(() => {
            document.addEventListener('click', this._closeDropdowns);
            document.body.classList.add('kredily-active');
        });
        onWillUnmount(() => {
            document.removeEventListener('click', this._closeDropdowns);
            document.body.classList.remove('kredily-active');
            document.body.classList.remove('kredily-show-home');
        });

        // Publishes the rendered height of the sticky payroll header+tabs so
        // inner sub-nav bars (e.g. Advanced Settings tab strip) can offset
        // their own `position: sticky; top` and stack below it without overlap.
        this.attDateInputRef = useRef("attDateInputRef");
        this.payrollNavRef = useRef("payrollNavRef");
        this.selfieVideoRef = useRef("selfieVideo");
        const syncPayrollNavHeight = () => {
            const el = this.payrollNavRef.el;
            // Set on the parent (.kd-body) so the CSS var inherits down to
            // sibling content, e.g. .kd-adv-tabbar inside .kd-tab-content.
            if (el && el.parentElement) {
                el.parentElement.style.setProperty('--kd-payroll-nav-h', el.offsetHeight + 'px');
            }
        };
        onMounted(syncPayrollNavHeight);
        onPatched(syncPayrollNavHeight);
    }

    // ── Data loading ──────────────────────────────────────────

    loadData(openActiveCycle = false, light = false) {
        // Opening Payroll 2.0 triggers loadData from several places at once; they all
        // want the same cycle, so share the request that is already in flight.
        // `light` = home dashboard landing: read-only, no payroll recompute.
        const key = ((openActiveCycle || !this._activeCycleResolved)
            ? 'active' : `${this.state.currentYear}-${this.state.currentMonth}`) + (light ? ':light' : '');
        if (this._loadDataPromise && this._loadDataKey === key) return this._loadDataPromise;
        this._loadDataKey = key;
        this._loadDataPromise = this._loadDataNow(openActiveCycle, light).finally(() => {
            this._loadDataPromise = null;
        });
        return this._loadDataPromise;
    }

    async loadClaudeInsight() {
        if (this.state.dashRole !== 'ceo') return;
        try {
            const res = await this.rpc('/kredily/dashboard/insight', {});
            this.state.claudeInsight = (res && res.text) || '';
        } catch (e) {
            console.warn('Live insight unavailable:', e);
        }
    }

    // Icon rail: tooltips worded like the Kredily app.
    applyNavTitles() {
        const TITLES = {
            'Dashboard': 'Dashboard',
            'Onboarding 2.0': 'Onboarding · Setup OS (Preview)',
            'People 2.0': 'People · Directory (Preview)',
            'Company Profile': 'Company Profile (Preview)',
            'My Profile': 'My Profile (Preview)',
            'Letters': 'Letters · Letter Studio (Preview)',
            'Insurance 2.0': 'Insurance · Group Health (Preview)',
            'Attendance 2.0': 'Attendance · Command Center (Preview)',
            'Leave 2.0': 'Leave · Reimagined (Preview)',
            'Holiday Calendar': 'Holiday Calendar — company holidays & multi-location calendars',
            'Timesheet': 'Timesheet · Time & Billing (Preview)',
            'Payroll 2.0': 'Payroll · Command Center (Preview)',
            'Expense 2.0': 'Expense · Reimagined (Preview)',
            'Loans': 'Loans & Advances · payroll-native lending (Preview)',
            'Assets 2.0': 'Assets · Asset Management (Preview)',
            'PeopleXP': 'PeopleXP · Culture & Engagement',
            'Performance 2.0': 'Performance · PMS (Preview)',
            'Learn 2.0': 'Learn · Learning Journeys (Preview)',
            'Learn': 'Learn · Learning Journeys',
            'Hiring OS': 'Hiring OS · ATS (Preview)',
            'Reports': 'Reports',
            'Compliance': 'Compliance · Statutory Engine (Preview)',
            'Referrals': 'Referrals — Kredily Circle referral engine',
            'Subscription': 'Subscription — plans, add-ons & billing',
            'Settings': 'Settings',
            'ID Studio': 'ID Studio · Identity & Cards (Preview)',
        };
        document.querySelectorAll('.knd2-nav .knd2-nav-item').forEach((n) => {
            const label = n.querySelector('span');
            const key = label && label.textContent.trim();
            if (key) n.title = TITLES[key] || key;
        });
    }

    openSubscription() {
        this.notification.add('Subscription plans and billing are not set up in this workspace yet.', { type: 'info' });
    }

    // Home dashboard stays live: re-read the widgets every minute while it is visible.
    startLiveRefresh() {
        this._liveTimer = setInterval(() => {
            if (document.hidden || this.state.activeApp !== 'launcher') return;
            this.loadAttendanceSnapshot();
            this.loadCompliance();
            this.loadLastCycle();
            this.loadDashboardTrends();
            this.loadData(false, true);
        }, 60000);
    }

    async _loadDataNow(openActiveCycle = false, light = false) {
        // First load (and every fresh entry into Payroll 2.0) asks the server for
        // the cycle that is active today instead of a month picked by the client.
        const ask = openActiveCycle || !this._activeCycleResolved;
        const y = this.state.currentYear;
        const m = String(this.state.currentMonth).padStart(2, '0');
        try {
            const params = ask ? {} : { period_start: `${y}-${m}-01` };
            if (light) params.refresh = false;
            const result = await this.rpc('/kredily/dashboard/data', params);
            if (ask && result.month_start) {
                const [ay, am] = result.month_start.split('-').map(Number);
                this.state.currentYear = ay;
                this.state.currentMonth = am;
                this._activeCycleResolved = true;
            }
            this.state.data = result;
            this.state.payrollId = result.payroll_id;
            this.state.onboardedCount = result.total_employees;
            this.state.notActivatedCount = result.not_activated_count;
            this.state.invalidEmailCount = result.invalid_email_count;
            this.state.mobileNotVerifiedCount = result.mobile_not_verified_count;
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
            this.loadSalaryStructures();
            this.loadClaudeInsight();
        } catch (e) {
            console.error('Kredily load error:', e);
        }
        this.loadClockStatus();
    }

    async loadClockStatus() {
        try {
            const res = await this.rpc('/kredily/attendance/clock_status', {});
            if (res) {
                this.state.clockOfficeHours = res.office_hours || '';
                this.state.clockNoEmployee = !!res.error;
            }
            if (res && !res.error) {
                this.state.clockedIn = res.checked_in;
                this.state.clockReq = res.requirements || this.state.clockReq;
                this.state.attClockInIso = res.check_in_iso || null;
                this.state.attClosedTodaySeconds = res.closed_seconds_today || 0;
                this.state.attElapsedSeconds = res.check_in_iso
                    ? Math.max(0, Math.floor((Date.now() - new Date(res.check_in_iso).getTime()) / 1000))
                    : 0;
                this.state.clockLockUntil = res.lock_seconds ? Date.now() + res.lock_seconds * 1000 : 0;
            }
        } catch (e) {
            console.error('Error loading clock status:', e);
        }
    }

    async toggleClock() {
        // After clocking in, clock-out stays locked for 1 minute (the server enforces it too).
        if (this.state.clockedIn && this.clockLockLeft > 0) return;
        if (!this.state.clockReq.ask_selfie) {
            await this.confirmClockIn();
            return;
        }
        this.state.selfieModalOpen = true;
        this.state.selfieStage = 'camera';
        this.state.selfieCapturedData = '';
        this.state.selfieError = '';
        await this._startSelfieCamera();
    }

    async _startSelfieCamera() {
        try {
            this._selfieStream = await navigator.mediaDevices.getUserMedia({ video: true });
            // Video element only exists once OWL has rendered the 'camera' stage,
            // and videoWidth/videoHeight (needed by captureSelfie) aren't populated
            // until 'loadedmetadata' fires - wait for both before resolving so the
            // capture button is never clickable before the frame is actually ready.
            await new Promise((resolve) => {
                const attach = () => {
                    const video = this.selfieVideoRef.el;
                    if (!video) {
                        requestAnimationFrame(attach);
                        return;
                    }
                    video.srcObject = this._selfieStream;
                    if (video.readyState >= 1) {
                        resolve();
                    } else {
                        video.onloadedmetadata = () => resolve();
                    }
                };
                attach();
            });
        } catch (e) {
            console.error('Camera access error:', e);
            this.state.selfieError = 'Could not access the camera. Please allow camera permission and try again.';
        }
    }

    _stopSelfieCamera() {
        if (this._selfieStream) {
            this._selfieStream.getTracks().forEach((track) => track.stop());
            this._selfieStream = null;
        }
    }

    closeSelfieModal() {
        this._stopSelfieCamera();
        this.state.selfieModalOpen = false;
    }

    captureSelfie() {
        const video = this.selfieVideoRef.el;
        if (!video) {
            this.state.selfieError = 'Camera is not ready yet. Please try again.';
            return;
        }
        const width = video.videoWidth || video.clientWidth || 480;
        const height = video.videoHeight || video.clientHeight || 360;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(video, 0, 0, width, height);
        this.state.selfieCapturedData = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
        this.state.selfieStage = 'preview';
        this._stopSelfieCamera();
    }

    async discardSelfie() {
        this.state.selfieStage = 'camera';
        this.state.selfieCapturedData = '';
        this.state.selfieError = '';
        await this._startSelfieCamera();
    }

    async confirmClockIn() {
        if (this.state.clockLoading) return;
        this.state.clockLoading = true;
        try {
            let latitude = null;
            let longitude = null;
            if (this.state.clockReq.geo_required) {
                try {
                    const pos = await new Promise((resolve, reject) =>
                        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 10000 }));
                    latitude = pos.coords.latitude;
                    longitude = pos.coords.longitude;
                } catch (geoErr) {
                    alert('Location access is required to clock in or out under your attendance rule. Please allow location permission and try again.');
                    this.closeSelfieModal();
                    return;
                }
            }
            const res = await this.rpc('/kredily/attendance/clock_toggle', {
                photo: this.state.selfieCapturedData || null,
                latitude,
                longitude,
            });
            if (res.error) {
                if (res.lock_seconds) this.state.clockLockUntil = Date.now() + res.lock_seconds * 1000;
                alert(res.error);
                this.closeSelfieModal();
                return;
            }
            this.state.clockedIn = res.checked_in;
            this.state.clockLockUntil = res.checked_in && res.lock_seconds ? Date.now() + res.lock_seconds * 1000 : 0;
            this.state.attClockInIso = res.check_in_iso || null;
            this.state.attElapsedSeconds = res.check_in_iso
                ? Math.max(0, Math.floor((Date.now() - new Date(res.check_in_iso).getTime()) / 1000))
                : 0;
            this.closeSelfieModal();
            this.loadClockStatus();
        } catch (e) {
            console.error('Error toggling clock:', e);
            alert('Failed to record attendance.');
        } finally {
            this.state.clockLoading = false;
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

    async loadSalaryStructures() {
        try {
            const res = await this.rpc('/kredily/salary_structure/list', {});
            if (res && res.structures) {
                this.state.csStructures = res.structures;
                if (this.state.csStructures.length && !this.state.csStructures.find(s => s.id === this.state.csSelectedId)) {
                    this.state.csSelectedId = this.state.csStructures[0].id;
                }
            }
        } catch(e) {
            console.error('Load salary structures error:', e);
        }
    }

    // ── Navigation ────────────────────────────────────────────

    setMainTab(tab) {
        if (tab === 'advanced') this.state.showExtraAdvTabs = true;
        this.state.activeMainTab = tab;
        if (tab === 'statutory') { this.loadForm16(); this.loadF24q(); }
        if ((tab === 'setup' || tab === 'advanced') && !this.state.setupSettingsLoaded) {
            this.loadPayrollSettings();
        }
        if (tab === 'audit') {
            this.loadAuditHistory();
        }
        if (tab === 'declaration' && this.state.declPageTab === 'tax_scheme') {
            this._loadDeclarations();
        }
    }

    async loadAuditHistory() {
        try {
            const r = await this.rpc('/kredily/audit/list', {});
            this.state.auditRecords = r.rows || [];
        } catch (e) { console.error('Audit history load error:', e); }
    }

    setAttSubTab(tab) {
        this.state.activeAttSubTab = tab;
        if (tab === 'logs' && this.state.attLogs.rows.length === 0) {
            this.loadAttLogs();
        }
        if (tab === 'automation' && this.state.penaltyLogs.allRows.length === 0) {
            this.loadPenaltyLogs();
        }
        if (tab === 'rules' && this.state.attRules.groups.length === 0) {
            this.loadAttendanceRules();
        }
        if (tab === 'settings') {
            this.loadAttSettings();
        }
    }

    setAutoLogTab(tab) {
        this.state.autoLogTab = tab;
        if (tab === 'compoff' && !this.state.compOffLogs.loaded) {
            this.loadCompOffLogs();
        }
        if (tab === 'overtime' && !this.state.overtimeLogs.loaded) {
            this.loadOvertimeLogs();
        }
    }

    async loadOvertimeLogs() {
        const o = this.state.overtimeLogs;
        o.loading = true;
        try {
            const res = await this.rpc('/kredily/attendance/overtime/logs', {
                page: o.page || 1,
                per_page: o.perPage,
                month: o.monthDate.slice(0, 7),
                search: o.search,
            });
            o.rows = res.rows;
            o.total = res.total;
            o.pages = res.pages;
            o.page = res.page;
            o.loaded = true;
        } catch (e) {
            console.error('Error loading overtime logs:', e);
        } finally {
            o.loading = false;
        }
    }

    setOvertimePage(p) {
        const o = this.state.overtimeLogs;
        if (p >= 1 && p <= o.pages) {
            o.page = p;
            this.loadOvertimeLogs();
        }
    }

    get greetingLabel() {
        const hour = new Date().getHours();
        if (hour < 12) return 'Good morning';
        if (hour < 17) return 'Good afternoon';
        return 'Good evening';
    }

    get attSelectAll() {
        const rows = this.state.attList;
        return rows.length > 0 && rows.every(r => this.state.attSelectedIds.includes(r.id));
    }

    toggleAllAtt(ev) {
        const pageIds = this.state.attList.map(r => r.id);
        if (ev.target.checked) {
            this.state.attSelectedIds = [...new Set([...this.state.attSelectedIds, ...pageIds])];
        } else {
            this.state.attSelectedIds = this.state.attSelectedIds.filter(id => !pageIds.includes(id));
        }
    }

    toggleAttRowSelect(id) {
        const idx = this.state.attSelectedIds.indexOf(id);
        if (idx === -1) this.state.attSelectedIds.push(id);
        else this.state.attSelectedIds.splice(idx, 1);
    }

    get leaveTabSelectAll() {
        const rows = this.state.leaveList;
        return rows.length > 0 && rows.every(r => this.state.leaveSelectedIds.includes(r.id));
    }

    toggleAllLeaveTab(ev) {
        const pageIds = this.state.leaveList.map(r => r.id);
        if (ev.target.checked) {
            this.state.leaveSelectedIds = [...new Set([...this.state.leaveSelectedIds, ...pageIds])];
        } else {
            this.state.leaveSelectedIds = this.state.leaveSelectedIds.filter(id => !pageIds.includes(id));
        }
    }

    toggleLeaveTabRowSelect(id) {
        const idx = this.state.leaveSelectedIds.indexOf(id);
        if (idx === -1) this.state.leaveSelectedIds.push(id);
        else this.state.leaveSelectedIds.splice(idx, 1);
    }

    get otSelectAll() {
        const rows = this.state.otList;
        return rows.length > 0 && rows.every(r => this.state.otSelectedIds.includes(r.id));
    }

    toggleAllOt(ev) {
        const pageIds = this.state.otList.map(r => r.id);
        if (ev.target.checked) {
            this.state.otSelectedIds = [...new Set([...this.state.otSelectedIds, ...pageIds])];
        } else {
            this.state.otSelectedIds = this.state.otSelectedIds.filter(id => !pageIds.includes(id));
        }
    }

    toggleOtRowSelect(id) {
        const idx = this.state.otSelectedIds.indexOf(id);
        if (idx === -1) this.state.otSelectedIds.push(id);
        else this.state.otSelectedIds.splice(idx, 1);
    }

    get overtimeSelectAll() {
        const rows = this.state.overtimeLogs.rows;
        return rows.length > 0 && rows.every(r => this.state.overtimeLogs.selectedIds.includes(r.id));
    }

    toggleSelectOvertime(id) {
        const idx = this.state.overtimeLogs.selectedIds.indexOf(id);
        if (idx === -1) this.state.overtimeLogs.selectedIds.push(id);
        else this.state.overtimeLogs.selectedIds.splice(idx, 1);
    }

    toggleSelectAllOvertime(ev) {
        const pageIds = this.state.overtimeLogs.rows.map(r => r.id);
        if (ev.target.checked) {
            this.state.overtimeLogs.selectedIds = [...new Set([...this.state.overtimeLogs.selectedIds, ...pageIds])];
        } else {
            this.state.overtimeLogs.selectedIds = this.state.overtimeLogs.selectedIds.filter(id => !pageIds.includes(id));
        }
    }

    onApproveOvertime(id) {
        this.state.overtimeLogs.rows = this.state.overtimeLogs.rows.filter(r => r.id !== id);
    }

    onRejectOvertime(id) {
        this.state.overtimeLogs.rows = this.state.overtimeLogs.rows.filter(r => r.id !== id);
    }

    async loadCompOffLogs() {
        const c = this.state.compOffLogs;
        c.loading = true;
        try {
            const res = await this.rpc('/kredily/attendance/compoff/logs', {
                page: c.page,
                per_page: c.perPage,
                month: c.monthDate.slice(0, 7),
                search: c.search,
            });
            c.rows = res.rows;
            c.total = res.total;
            c.pages = res.pages;
            c.page = res.page;
            c.loaded = true;
        } catch (e) {
            console.error('Error loading comp off logs:', e);
        } finally {
            c.loading = false;
        }
    }

    setCompOffPage(p) {
        const c = this.state.compOffLogs;
        if (p >= 1 && p <= c.pages) {
            c.page = p;
            this.loadCompOffLogs();
        }
    }

    get compOffSelectAll() {
        const rows = this.state.compOffLogs.rows;
        return rows.length > 0 && rows.every(r => this.state.compOffLogs.selectedIds.includes(r.id));
    }

    toggleSelectCompOff(id) {
        const idx = this.state.compOffLogs.selectedIds.indexOf(id);
        if (idx === -1) this.state.compOffLogs.selectedIds.push(id);
        else this.state.compOffLogs.selectedIds.splice(idx, 1);
    }

    toggleSelectAllCompOff(ev) {
        const pageIds = this.state.compOffLogs.rows.map(r => r.id);
        if (ev.target.checked) {
            this.state.compOffLogs.selectedIds = [...new Set([...this.state.compOffLogs.selectedIds, ...pageIds])];
        } else {
            this.state.compOffLogs.selectedIds = this.state.compOffLogs.selectedIds.filter(id => !pageIds.includes(id));
        }
    }

    async loadPenaltyLogs() {
        this.state.penaltyLogs.loading = true;
        try {
            const res = await this.rpc('/kredily/attendance/penalty/logs', { search: '' });
            this.state.penaltyLogs.allRows = res.rows.map((r) => ({
                id: r.id,
                entryId: r.entry_id,
                name: r.name,
                avatar: r.avatar,
                avatarColor: r.avatar_color,
                anomalyType: r.anomaly_type,
                penaltyType: r.penalty_type,
                leaveType: r.leave_type,
                deduction: r.deduction,
                month: r.month,
                appliedOn: r.applied_on,
                reverted: r.reverted,
            }));
        } catch (e) {
            console.error('Error loading penalty logs:', e);
        } finally {
            this.state.penaltyLogs.loading = false;
        }
    }

    onPenaltySearch(ev) {
        this.state.penaltyLogs.search = ev.target.value;
        this.state.penaltyLogs.page = 1;
    }

    get penaltyFilteredRows() {
        const q = (this.state.penaltyLogs.search || '').toLowerCase();
        if (!q) return this.state.penaltyLogs.allRows;
        return this.state.penaltyLogs.allRows.filter(r => r.name.toLowerCase().includes(q) || r.entryId.toLowerCase().includes(q));
    }

    get penaltyTotalPages() {
        return Math.max(1, Math.ceil(this.penaltyFilteredRows.length / this.state.penaltyLogs.perPage));
    }

    get penaltyPageRows() {
        const start = (this.state.penaltyLogs.page - 1) * this.state.penaltyLogs.perPage;
        return this.penaltyFilteredRows.slice(start, start + this.state.penaltyLogs.perPage);
    }

    get penaltyPageNumbers() {
        const total = this.penaltyTotalPages;
        const current = this.state.penaltyLogs.page;
        const pages = [];
        const maxVisible = 5;
        if (total <= maxVisible + 2) {
            for (let i = 1; i <= total; i++) pages.push(i);
        } else {
            pages.push(1, 2, 3, 4, 5);
            if (current > 6) pages.push('...');
            pages.push(total);
        }
        return pages;
    }

    get penaltySelectAll() {
        return this.penaltyPageRows.length > 0 && this.penaltyPageRows.every(r => this.state.penaltyLogs.selectedIds.includes(r.id));
    }

    setPenaltyPage(p) {
        if (p >= 1 && p <= this.penaltyTotalPages) {
            this.state.penaltyLogs.page = p;
        }
    }

    toggleSelectPenalty(id) {
        const idx = this.state.penaltyLogs.selectedIds.indexOf(id);
        if (idx === -1) this.state.penaltyLogs.selectedIds.push(id);
        else this.state.penaltyLogs.selectedIds.splice(idx, 1);
    }

    get attLogsVisibleRows() {
        const L = this.state.attCCLogs;
        return (L.view === 'calendar' ? L.monthRows : L.rows) || [];
    }

    get attLogsAllSelected() {
        const rows = this.attLogsVisibleRows;
        return rows.length > 0 && rows.every((r) => this.state.attCCLogs.selectedIds.includes(r.id));
    }

    toggleSelectAllAttLogs(ev) {
        const ids = this.attLogsVisibleRows.map((r) => r.id);
        const cur = this.state.attCCLogs.selectedIds;
        this.state.attCCLogs.selectedIds = ev.target.checked
            ? [...new Set([...cur, ...ids])]
            : cur.filter((id) => !ids.includes(id));
    }

    toggleSelectAttLog(id) {
        const cur = this.state.attCCLogs.selectedIds;
        this.state.attCCLogs.selectedIds = cur.includes(id) ? cur.filter((i) => i !== id) : [...cur, id];
    }

    toggleSelectAllPenalty(ev) {
        const pageIds = this.penaltyPageRows.map(r => r.id);
        if (ev.target.checked) {
            this.state.penaltyLogs.selectedIds = [...new Set([...this.state.penaltyLogs.selectedIds, ...pageIds])];
        } else {
            this.state.penaltyLogs.selectedIds = this.state.penaltyLogs.selectedIds.filter(id => !pageIds.includes(id));
        }
    }

    onRevertPenalty(id) {
        this.state.penaltyLogs.allRows = this.state.penaltyLogs.allRows.filter(r => r.id !== id);
        this.state.penaltyLogs.selectedIds = this.state.penaltyLogs.selectedIds.filter(i => i !== id);
    }

    onBulkRevertPenalty() {
        const ids = this.state.penaltyLogs.selectedIds;
        this.state.penaltyLogs.allRows = this.state.penaltyLogs.allRows.filter(r => !ids.includes(r.id));
        this.state.penaltyLogs.selectedIds = [];
    }

    setAttCCLogsSubTab(tab) {
        this.state.attCCLogs.subTab = tab;
        if (tab === 'compoff' && !this.state.compOffLogs.loaded && !this.state.compOffLogs.loading) {
            this.loadCompOffLogs();
        }
        if (tab === 'overtime' && !this.state.overtimeLogs.loaded && !this.state.overtimeLogs.loading) {
            this.loadOvertimeLogs();
        }
        if (tab === 'penalty' && !this.state.penaltyLogs.allRows.length && !this.state.penaltyLogs.loading) {
            this.loadPenaltyLogs();
        }
    }

    onRevertCCPenalty(id) {
        const row = this.state.penaltyLogs.allRows.find((r) => r.id === id);
        if (row) row.reverted = true;
        this.state.penaltyLogs.selectedIds = this.state.penaltyLogs.selectedIds.filter((i) => i !== id);
    }

    async onBulkRevertCCPenalty() {
        const ids = [...this.state.penaltyLogs.selectedIds];
        if (!ids.length) return;
        try {
            const res = await this.rpc('/kredily/attendance/penalty/revert', { ids });
            if (!res.success) {
                alert(res.error || 'Could not revert the selected penalties.');
                return;
            }
            this.state.penaltyLogs.allRows.forEach((r) => { if (ids.includes(r.id)) r.reverted = true; });
            this.state.penaltyLogs.selectedIds = [];
        } catch (e) {
            console.error('Penalty revert error:', e);
            alert('Could not revert the selected penalties.');
        }
    }

    onPenaltyPerPageChange(ev) {
        this.state.penaltyLogs.perPage = parseInt(ev.target.value, 10) || 20;
        this.state.penaltyLogs.page = 1;
    }

    onCompOffSearch(ev) {
        const c = this.state.compOffLogs;
        c.search = ev.target.value;
        c.page = 1;
        clearTimeout(this._compOffSearchTimer);
        this._compOffSearchTimer = setTimeout(() => this.loadCompOffLogs(), 300);
    }

    onCompOffPerPageChange(ev) {
        const c = this.state.compOffLogs;
        c.perPage = parseInt(ev.target.value, 10) || 20;
        c.page = 1;
        this.loadCompOffLogs();
    }

    get compOffMonthLabel() {
        const d = new Date(`${this.state.compOffLogs.monthDate}T00:00:00`);
        return d.toLocaleString('default', { month: 'long', year: 'numeric' });
    }

    compOffShiftMonth(delta) {
        const c = this.state.compOffLogs;
        const d = new Date(`${c.monthDate}T00:00:00`);
        d.setMonth(d.getMonth() + delta, 1);
        c.monthDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
        c.page = 1;
        c.selectedIds = [];
        this.loadCompOffLogs();
    }

    get compOffPageNumbers() {
        const total = this.state.compOffLogs.pages;
        const pages = [];
        for (let i = 1; i <= Math.min(total, 5); i++) pages.push(i);
        if (total > 5) {
            if (this.state.compOffLogs.page > 6) pages.push('...');
            pages.push(total);
        }
        return pages;
    }

    async _decideCredits(ids, status) {
        try {
            const res = await this.rpc('/kredily/attendance/credit/decide', { ids, status });
            if (!res.success) {
                alert(res.error || 'Could not update the selected records.');
                return false;
            }
            return true;
        } catch (e) {
            console.error('Overtime / comp-off update error:', e);
            alert('Could not update the selected records.');
            return false;
        }
    }

    async onRevertCompOff(id) {
        if (await this._decideCredits([id], 'reverted')) {
            this.state.compOffLogs.selectedIds = this.state.compOffLogs.selectedIds.filter((i) => i !== id);
            await this.loadCompOffLogs();
        }
    }

    async onApproveCompOff(id) {
        if (await this._decideCredits([id], 'credited')) await this.loadCompOffLogs();
    }

    async onBulkRevertCompOff() {
        const c = this.state.compOffLogs;
        if (await this._decideCredits([...c.selectedIds], 'reverted')) {
            c.selectedIds = [];
            await this.loadCompOffLogs();
        }
    }

    async onBulkApproveCompOff() {
        const c = this.state.compOffLogs;
        if (await this._decideCredits([...c.selectedIds], 'credited')) {
            c.selectedIds = [];
            await this.loadCompOffLogs();
        }
    }

    onOvertimeSearch(ev) {
        const o = this.state.overtimeLogs;
        o.search = ev.target.value;
        o.page = 1;
        clearTimeout(this._overtimeSearchTimer);
        this._overtimeSearchTimer = setTimeout(() => this.loadOvertimeLogs(), 300);
    }

    onOvertimePerPageChange(ev) {
        const o = this.state.overtimeLogs;
        o.perPage = parseInt(ev.target.value, 10) || 20;
        o.page = 1;
        this.loadOvertimeLogs();
    }

    get overtimeMonthLabel() {
        const d = new Date(`${this.state.overtimeLogs.monthDate}T00:00:00`);
        return d.toLocaleString('default', { month: 'long', year: 'numeric' });
    }

    overtimeShiftMonth(delta) {
        const o = this.state.overtimeLogs;
        const d = new Date(`${o.monthDate}T00:00:00`);
        d.setMonth(d.getMonth() + delta, 1);
        o.monthDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
        o.page = 1;
        o.selectedIds = [];
        this.loadOvertimeLogs();
    }

    get overtimePageNumbers() {
        const total = this.state.overtimeLogs.pages;
        const pages = [];
        for (let i = 1; i <= Math.min(total, 5); i++) pages.push(i);
        if (total > 5) {
            if (this.state.overtimeLogs.page > 6) pages.push('...');
            pages.push(total);
        }
        return pages;
    }

    get overtimeSelectableIds() {
        return this.state.overtimeLogs.rows.filter((r) => r.status === 'Open').map((r) => r.id);
    }

    get overtimeOpenSelectAll() {
        const ids = this.overtimeSelectableIds;
        return ids.length > 0 && ids.every((id) => this.state.overtimeLogs.selectedIds.includes(id));
    }

    toggleSelectAllOvertimeOpen(ev) {
        const o = this.state.overtimeLogs;
        const ids = this.overtimeSelectableIds;
        o.selectedIds = ev.target.checked
            ? [...new Set([...o.selectedIds, ...ids])]
            : o.selectedIds.filter((id) => !ids.includes(id));
    }

    async setOvertimeStatus(id, status) {
        const o = this.state.overtimeLogs;
        if (await this._decideCredits([id], status.toLowerCase())) {
            o.selectedIds = o.selectedIds.filter((i) => i !== id);
            await this.loadOvertimeLogs();
        }
    }

    async setOvertimeBulkStatus(status) {
        const o = this.state.overtimeLogs;
        const ids = o.rows.filter((r) => o.selectedIds.includes(r.id) && r.status === 'Open').map((r) => r.id);
        if (ids.length && await this._decideCredits(ids, status.toLowerCase())) {
            o.selectedIds = [];
            await this.loadOvertimeLogs();
        }
    }

    penaltyInitials(name) {
        return (name || '').trim().split(' ').filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
    }

    get penaltyMonthLabel() {
        const d = new Date(`${this.state.attCCLogs.penaltyMonthDate}T00:00:00`);
        return d.toLocaleString('default', { month: 'long', year: 'numeric' });
    }

    penaltyShiftMonth(delta) {
        const d = new Date(`${this.state.attCCLogs.penaltyMonthDate}T00:00:00`);
        d.setMonth(d.getMonth() + delta, 1);
        this.state.attCCLogs.penaltyMonthDate = d.toISOString().slice(0, 10);
    }

    async loadAttLogs() {
        this.state.attLogs.loading = true;
        try {
            if (!this.state.attDepartments.length) {
                const f = await this.rpc('/kredily/directory/filters', {});
                this.state.attDepartments = f.departments || [];
                this.state.attLocations = f.locations || [];
                this.state.attManagers = f.managers || [];
                this.state.attGrades = f.grades || [];
            }
            const res = await this.rpc('/kredily/attendance/logs', {
                date: this.state.attLogs.date,
                search: this.state.attLogs.search,
                department_ids: this.state.attLogs.departmentIds,
                grade_ids: this.state.attLogs.gradeIds,
                location_ids: this.state.attLogs.locationIds,
                manager_ids: this.state.attLogs.managerIds,
                statuses: this.state.attLogs.statusIds,
                sort_by: this.state.attLogs.sortBy,
                sort_dir: this.state.attLogs.sortDir,
                page: this.state.attLogs.page,
                per_page: this.state.attLogs.perPage,
            });
            this.state.attLogs.rows = res.rows;
            this.state.attLogs.total = res.total;
            this.state.attLogs.pages = res.pages;
            this.state.attLogs.page = res.page;
            this.state.attLogs.summary = res.summary || { present: 0, absent: 0, leave: 0, anomaly: 0 };
        } catch (e) {
            console.error('Error loading attendance logs:', e);
        } finally {
            this.state.attLogs.loading = false;
        }
    }

    onAttLogsSearch(ev) {
        this.state.attLogs.search = ev.target.value;
        this.state.attLogs.page = 1;
        this.loadAttLogs();
    }

    onAttDateChange(ev) {
        this.state.attLogs.date = ev.target.value;
        this.state.attLogs.page = 1;
        this.loadAttLogs();
    }

    shiftAttDate(days) {
        const d = new Date(this.state.attLogs.date);
        d.setDate(d.getDate() + days);
        this.state.attLogs.date = d.toISOString().slice(0, 10);
        this.state.attLogs.page = 1;
        this.loadAttLogs();
    }

    get attLogFilterDefs() {
        return [
            { key: 'department', label: 'Department', options: this.state.attDepartments },
            { key: 'grade', label: 'Grade', options: this.state.attGrades },
            { key: 'location', label: 'Location', options: this.state.attLocations },
            { key: 'manager', label: 'Manager Name', options: this.state.attManagers },
            { key: 'status', label: 'Status', options: [
                { id: 'P', name: 'Present' },
                { id: 'A', name: 'Absent' },
                { id: 'WO', name: 'Weekly Off' },
                { id: 'AC', name: 'Auto Clock-out' },
            ] },
        ];
    }

    toggleAttFilterDropdown(key) {
        if (this.state.attFilterDropdownOpen === key) {
            this.state.attFilterDropdownOpen = null;
            return;
        }
        this.state.attLogs.filterDraft[key] = [...this.state.attLogs[key + 'Ids']];
        this.state.attFilterDropdownOpen = key;
    }

    toggleAttFilterDraftItem(key, id) {
        const draft = this.state.attLogs.filterDraft[key];
        const idx = draft.indexOf(id);
        if (idx === -1) draft.push(id); else draft.splice(idx, 1);
    }

    applyAttFilter(key) {
        this.state.attLogs[key + 'Ids'] = [...this.state.attLogs.filterDraft[key]];
        this.state.attFilterDropdownOpen = null;
        this.state.attLogs.page = 1;
        this.loadAttLogs();
    }

    resetAttFilter(key) {
        this.state.attLogs.filterDraft[key] = [];
        this.state.attLogs[key + 'Ids'] = [];
        this.state.attFilterDropdownOpen = null;
        this.state.attLogs.page = 1;
        this.loadAttLogs();
    }

    setAttPage(p) {
        if (p >= 1 && p <= this.state.attLogs.pages) {
            this.state.attLogs.page = p;
            this.loadAttLogs();
        }
    }

    toggleAttColumnsDropdown() {
        this.state.attColumnsDropdownOpen = !this.state.attColumnsDropdownOpen;
    }

    toggleAttColumn(key) {
        this.state.attLogColumns[key] = !this.state.attLogColumns[key];
    }

    toggleLeaveBalColumnsDropdown() {
        this.state.leaveBalColumnsDropdownOpen = !this.state.leaveBalColumnsDropdownOpen;
    }

    toggleLeaveBalColumn(key) {
        this.state.leaveBalColumns[key] = !this.state.leaveBalColumns[key];
    }

    toggleLeaveAssignColumnsDropdown() {
        this.state.leaveAssignColumnsDropdownOpen = !this.state.leaveAssignColumnsDropdownOpen;
    }

    toggleLeaveAssignColumn(key) {
        this.state.leaveRules.assign.columns[key] = !this.state.leaveRules.assign.columns[key];
    }

    toggleLeaveAssignShowDropdown() {
        this.state.leaveAssignShowDropdownOpen = !this.state.leaveAssignShowDropdownOpen;
    }

    setLeaveAssignPerPage(n) {
        this.state.leaveRules.assign.perPage = n;
        this.state.leaveAssignShowDropdownOpen = false;
        this.state.leaveRules.assign.page = 1;
        this.loadLeaveAssignRows();
    }

    toggleLeaveBalShowDropdown() {
        this.state.leaveBalShowDropdownOpen = !this.state.leaveBalShowDropdownOpen;
    }

    setLeaveBalPerPage(n) {
        this.state.leaveBalance.perPage = n;
        this.state.leaveBalShowDropdownOpen = false;
        this.state.leaveBalance.page = 1;
    }

    get leaveBalVisibleColCount() {
        // +1 checkbox column, +2 for the Used % and Risk summary columns
        return Object.values(this.state.leaveBalColumns).filter(Boolean).length + this.state.leaveBalTypes.length + 3;
    }

    get leaveAssignVisibleColCount() {
        // Fixed columns: checkbox, ID, Employee Name, Department, Manager, Type, Rules Applied
        return Object.values(this.state.leaveRules.assign.columns).filter(Boolean).length + 7;
    }

    get attVisibleColCount() {
        return Object.values(this.state.attLogColumns).filter(Boolean).length + 2;
    }

    get attLogsSelectAll() {
        return this.state.attLogs.rows.length > 0 && this.state.attLogs.rows.every(r => this.state.attLogs.selectedIds.includes(r.id));
    }

    toggleAttLogSelect(id) {
        const idx = this.state.attLogs.selectedIds.indexOf(id);
        if (idx === -1) this.state.attLogs.selectedIds.push(id);
        else this.state.attLogs.selectedIds.splice(idx, 1);
    }

    toggleAttLogSelectAll(ev) {
        const pageIds = this.state.attLogs.rows.map(r => r.id);
        if (ev.target.checked) {
            this.state.attLogs.selectedIds = [...new Set([...this.state.attLogs.selectedIds, ...pageIds])];
        } else {
            this.state.attLogs.selectedIds = this.state.attLogs.selectedIds.filter(id => !pageIds.includes(id));
        }
    }

    toggleAttSortDropdown() {
        this.state.attSortDropdownOpen = !this.state.attSortDropdownOpen;
    }

    setAttSortBy(key) {
        this.state.attLogs.sortBy = key;
        this.state.attSortDropdownOpen = false;
        this.state.attLogs.page = 1;
        this.loadAttLogs();
    }

    setAttSortDir(dir) {
        this.state.attLogs.sortDir = dir;
        this.state.attLogs.page = 1;
        this.loadAttLogs();
    }

    get attSortLabel() {
        const col = this.attColumnDefs.find(c => c.key === this.state.attLogs.sortBy);
        return col ? col.label : 'Employee Name';
    }

    toggleAttShowDropdown() {
        this.state.attShowDropdownOpen = !this.state.attShowDropdownOpen;
    }

    setAttPerPage(n) {
        this.state.attLogs.perPage = n;
        this.state.attShowDropdownOpen = false;
        this.state.attLogs.page = 1;
        this.loadAttLogs();
    }

    get attDateDisplay() {
        const iso = this.state.attLogs.date;
        if (!iso) return '';
        const [y, m, d] = iso.split('-');
        return `${d}/${m}/${y}`;
    }

    async toggleAttRoleView() {
        this.state.attRoleView = this.state.attRoleView === 'admin' ? 'user' : 'admin';
        if (this.state.attRoleView === 'user') {
            if (this.state.prEmpDetail.show && this.state.prEmpDetail.subTab === 'income_tax') {
                this.setEmpPayrollSubTab('payslip');
            }
            if (!this.state.myEmployeeId) {
                const res = await this.rpc('/kredily/my_employee_id', {});
                this.state.myEmployeeId = (res && res.employee_id) || null;
                this.state.myEmployeeName = (res && res.name) || '';
            }
            if (this.state.myEmployeeId) {
                if (this.state.activeApp === 'attendance') {
                    if (this.state.myAttendanceLog.rows.length === 0 && !this.state.myAttendanceLog.loading) {
                        this.loadMyAttendanceLog();
                    }
                    this.loadMyAnomalyCount();
                } else if (this.state.activeApp === 'payroll') {
                    this.openPrEmployeeDetail({ emp_id: this.state.myEmployeeId, employee_name: this.state.myEmployeeName });
                } else if (this.state.activeApp === 'leave') {
                    this.openLeaveEmployeeDetail({ id: this.state.myEmployeeId, employee_name: this.state.myEmployeeName });
                }
            }
        } else {
            this.state.prEmpDetail.show = false;
            this.state.leaveEmpDetail.show = false;
        }
    }

    openLeaveEmployeeDetail({ id, employee_name }) {
        this.state.leaveEmpDetail.show = true;
        this.state.leaveEmpDetail.employeeId = id;
        this.state.leaveEmpDetail.employeeName = employee_name;
        this.state.leaveEmpDetail.subTab = 'apply';
        this.state.leaveEmpDetail.myApplications.rows = [];
        this.loadMyLeaveApplications();
        if (!this.state.leaveRules.customTypesLoaded) {
            this.loadCustomLeaveRuleTypes();
        }
        const defaultRule = this.availableLeaveTypes.find(t => t.id === 'lop') || this.availableLeaveTypes[0];
        if (defaultRule) {
            this.selectLeaveEmpRule(defaultRule.id);
        }
    }

    // Read-only "Rules" sub-tab of the employee's own Leaves page (shown when
    // the Admin/User toggle is set to User). Reuses the same
    // state.leaveRules.types/details already loaded for the admin Leave
    // Rules editor, just rendered without any edit affordances.
    selectLeaveEmpRule(id) {
        this.selectLeaveRule(id);
        this.state.leaveEmpDetail.selectedRuleId = id;
        this.state.leaveEmpDetail.ruleDetailTab = 'general';
    }

    setLeaveEmpRuleDetailTab(tab) {
        this.state.leaveEmpDetail.ruleDetailTab = tab;
    }

    get selectedLeaveEmpRule() {
        return this.state.leaveRules.details[this.state.leaveEmpDetail.selectedRuleId];
    }

    async loadMyLeaveApplications() {
        this.state.leaveEmpDetail.myApplications.loading = true;
        try {
            const res = await this.rpc('/kredily/leave/my_applications', {
                employee_id: this.state.leaveEmpDetail.employeeId,
            });
            this.state.leaveEmpDetail.myApplications.rows = res.rows || [];
        } catch (e) {
            console.error('Error loading my leave applications:', e);
        } finally {
            this.state.leaveEmpDetail.myApplications.loading = false;
        }
    }

    get availableLeaveTypes() {
        return this.state.leaveRules.types.filter(t => !t.disabled);
    }

    openApplyLeaveModal() {
        this.state.leaveEmpDetail.applyModal = {
            show: true,
            leaveType: '',
            startDate: '',
            startHalf: 'first_half',
            endDate: '',
            endHalf: 'second_half',
            reason: '',
            error: '',
            submitting: false,
        };
    }

    closeApplyLeaveModal() {
        this.state.leaveEmpDetail.applyModal.show = false;
    }

    async submitLeaveApplication() {
        const m = this.state.leaveEmpDetail.applyModal;
        if (!m.leaveType) { m.error = 'Please select a leave type.'; return; }
        if (!m.startDate) { m.error = 'Please select a start date.'; return; }
        if (!m.endDate) { m.error = 'Please select an end date.'; return; }
        if (!m.reason || !m.reason.trim()) { m.error = 'Please write a reason.'; return; }
        m.error = '';
        m.submitting = true;
        try {
            const res = await this.rpc('/kredily/leave/apply', {
                vals: {
                    employee_id: this.state.leaveEmpDetail.employeeId,
                    leave_type: m.leaveType,
                    start_date: m.startDate,
                    start_half: m.startHalf,
                    end_date: m.endDate,
                    end_half: m.endHalf,
                    reason: m.reason,
                },
            });
            if (res.success) {
                this.state.leaveEmpDetail.applyModal.show = false;
                await this.loadMyLeaveApplications();
                this.state.leaveEmpDetail.subTab = 'logs';
            } else {
                m.error = res.error || 'Failed to submit leave application.';
            }
        } catch (e) {
            m.error = 'Failed to submit leave application.';
            console.error('Error applying for leave:', e);
        } finally {
            m.submitting = false;
        }
    }

    closeLeaveEmployeeDetail() {
        this.state.leaveEmpDetail.show = false;
    }

    setLeaveEmpDetailSubTab(tab) {
        this.state.leaveEmpDetail.subTab = tab;
    }

    onApplyForLeaveClick() {
        this.openApplyLeaveModal();
    }

    onMyLeaveApplyFieldChange(field, ev) {
        this.state.myLeaveApply[field] = ev.target.value;
        this.state.myLeaveApply.submitted = false;
    }

    async submitMyLeaveApply() {
        const m = this.state.myLeaveApply;
        if (!m.leaveType) { m.error = 'Please select a leave type.'; return; }
        if (!m.startDate) { m.error = 'Please select a start date.'; return; }
        if (!m.endDate) { m.error = 'Please select an end date.'; return; }
        if (!m.reason || !m.reason.trim()) { m.error = 'Please write a reason.'; return; }
        m.error = '';
        m.submitting = true;
        try {
            const employeeId = await this._resolveMyEmployeeId();
            if (!employeeId) {
                m.error = 'Could not find your employee record.';
                return;
            }
            const res = await this.rpc('/kredily/leave/apply', {
                vals: {
                    employee_id: employeeId,
                    leave_type: m.leaveType,
                    start_date: m.startDate,
                    end_date: m.endDate,
                    reason: m.reason,
                },
            });
            if (res.success) {
                m.leaveType = '';
                m.startDate = '';
                m.endDate = '';
                m.reason = '';
                m.submitted = true;
            } else {
                m.error = res.error || 'Failed to submit leave application.';
            }
        } catch (e) {
            m.error = 'Failed to submit leave application.';
            console.error('Error applying for leave:', e);
        } finally {
            m.submitting = false;
        }
    }

    async loadMyAnomalyCount() {
        try {
            const res = await this.rpc('/kredily/attendance/anomaly_count', { employee_id: this.state.myEmployeeId });
            this.state.myAnomalyCount = (res && res.count) || 0;
        } catch (e) {
            console.error('Error loading anomaly count:', e);
        }
    }

    async loadMyAttendanceLog() {
        if (!this.state.myEmployeeId) return;
        this.state.myAttendanceLog.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/attendance/daily_log', {
                employee_id: this.state.myEmployeeId,
                date: this.state.myAttendanceLog.date,
            });
            this.state.myAttendanceLog.rows = res.rows;
            this.state.myAttendanceLog.sessions = res.sessions;
            this.state.myAttendanceLog.hasAnomaly = res.has_anomaly;
            this.state.myAttendanceLog.summary = res.summary;
        } catch (e) {
            console.error('Error loading my attendance log:', e);
        } finally {
            this.state.myAttendanceLog.loading = false;
        }
    }

    onMyAttendanceLogDateChange(ev) {
        this.state.myAttendanceLog.date = ev.target.value;
        this.loadMyAttendanceLog();
    }

    shiftMyAttendanceLogDate(days) {
        const d = new Date(this.state.myAttendanceLog.date);
        d.setDate(d.getDate() + days);
        this.state.myAttendanceLog.date = d.toISOString().slice(0, 10);
        this.loadMyAttendanceLog();
    }

    setMyAttendanceLogTab(tab) {
        this.state.myAttendanceLogTab = tab;
        if (tab === 'monthly' && !this.state.myAttendanceMonthlyLog.rows.length) {
            this.loadMyAttendanceMonthlyLog();
        }
    }

    // Loads the employee's own id first (if not known yet), then the monthly log.
    async loadMyMonthlyForCard() {
        if (!this.state.myEmployeeId) {
            try {
                const res = await this.rpc('/kredily/my_employee_id', {});
                this.state.myEmployeeId = (res && res.employee_id) || null;
                this.state.myEmployeeName = (res && res.name) || '';
            } catch (e) {
                console.error('My employee id lookup error:', e);
            }
        }
        return this.loadMyAttendanceMonthlyLog();
    }

    async loadMyAttendanceMonthlyLog() {
        if (!this.state.myEmployeeId) return;
        const m = this.state.myAttendanceMonthlyLog;
        m.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/attendance/monthly_log', {
                employee_id: this.state.myEmployeeId,
                date_from: m.dateFrom || undefined,
                date_to: m.dateTo || undefined,
                page: m.page,
                per_page: m.perPage,
            });
            m.rows = res.rows;
            m.total = res.total;
            m.pages = res.pages;
            m.page = res.page;
            m.dateFrom = res.date_from;
            m.dateTo = res.date_to;
        } catch (e) {
            console.error('Error loading my monthly attendance log:', e);
        } finally {
            m.loading = false;
        }
    }

    onMyMonthlyDateFromChange(ev) {
        this.state.myAttendanceMonthlyLog.dateFrom = ev.target.value;
        this.state.myAttendanceMonthlyLog.page = 1;
        this.loadMyAttendanceMonthlyLog();
    }

    onMyMonthlyDateToChange(ev) {
        this.state.myAttendanceMonthlyLog.dateTo = ev.target.value;
        this.state.myAttendanceMonthlyLog.page = 1;
        this.loadMyAttendanceMonthlyLog();
    }

    setMyMonthlyLogPage(p) {
        const m = this.state.myAttendanceMonthlyLog;
        if (p >= 1 && p <= m.pages) {
            m.page = p;
            this.loadMyAttendanceMonthlyLog();
        }
    }

    onMyMonthlyLogPerPageChange(ev) {
        this.state.myAttendanceMonthlyLog.perPage = parseInt(ev.target.value, 10);
        this.state.myAttendanceMonthlyLog.page = 1;
        this.loadMyAttendanceMonthlyLog();
    }

    resetMyMonthlyLogFilter() {
        const m = this.state.myAttendanceMonthlyLog;
        m.dateFrom = '';
        m.dateTo = '';
        m.page = 1;
        this.loadMyAttendanceMonthlyLog();
    }

    toggleSelectMyMonthlyRow(idx) {
        const ids = this.state.myAttendanceMonthlyLog.selectedIds;
        const i = ids.indexOf(idx);
        if (i === -1) ids.push(idx);
        else ids.splice(i, 1);
    }

    toggleSelectAllMyMonthly(ev) {
        const m = this.state.myAttendanceMonthlyLog;
        if (ev.target.checked) {
            m.selectedIds = m.rows.map((r, idx) => idx);
        } else {
            m.selectedIds = [];
        }
    }

    onMyMonthlyExport() {
        const m = this.state.myAttendanceMonthlyLog;
        if (!m.rows.length) {
            alert('There is no attendance to export for this date range.');
            return;
        }
        const rows = [['Date', 'Status', 'In Time', 'Out Time', 'Work Duration', 'Overtime Duration', 'Break Duration']];
        m.rows.forEach((r) => rows.push([r.iso || r.date, r.status, r.in_time, r.out_time, r.work_duration, r.overtime_duration, r.break_duration]));
        const from = m.dateFrom || (m.rows[m.rows.length - 1].iso || '');
        const to = m.dateTo || (m.rows[0].iso || '');
        this._downloadCsv(`my_attendance_${from}_to_${to}.csv`, rows);
    }

    async onMyMonthlyBulkApproval() {
        const m = this.state.myAttendanceMonthlyLog;
        const dates = m.selectedIds.map((i) => m.rows[i]).filter((r) => r && r.iso).map((r) => r.iso);
        if (!dates.length) {
            alert('Select the days you want to send for regularisation first.');
            return;
        }
        const reason = prompt(`Reason for regularising ${dates.length} day(s):`, 'Missed punch');
        if (reason === null) return;
        try {
            const res = await this.rpc('/kredily/attendance/my_requests/bulk_add', { dates, reason });
            if (!res.success) {
                alert(res.error || 'Could not send the regularisation requests.');
                return;
            }
            let msg = `${res.created} regularisation request(s) sent for approval.`;
            if (res.skipped.length) {
                msg += '\n\nSkipped:\n' + res.skipped.slice(0, 8).map((s) => `${s.date}: ${s.reason}`).join('\n')
                    + (res.skipped.length > 8 ? `\n...and ${res.skipped.length - 8} more.` : '');
            }
            alert(msg);
            m.selectedIds = [];
            await this.loadMyAttendanceMonthlyLog();
        } catch (e) {
            console.error('Bulk regularisation error:', e);
            alert('Could not send the regularisation requests.');
        }
    }

    async openPrEmployeeDetail(row, source = 'register') {
        this.state.prEmpDetail = {
            show: true,
            source: source,
            employeeId: row.emp_id,
            employeeName: row.employee_name,
            profile: null,
            subTab: 'payslip',
            paySlip: { year: new Date().getFullYear(), month: new Date().getMonth() + 1, loading: false, found: false, data: null },
            salaryStructure: { loading: false, found: false, data: null },
            incomeTax: { loading: false, found: false, data: null },
            bankAccountForm: {},
            bankAccountSaving: false,
            bankAccountEditing: false,
            taxDeclaration: { fy: '2026-2027', selectedScheme: 'new' },
        };
        this.loadEmpPaySlip();
        this.state.prEmpDetail.profile = await this.rpc('/kredily/directory/employee_profile', { employee_id: row.emp_id });
    }

    closePrEmployeeDetail() {
        if (this.state.attRoleView === 'user') {
            this.state.attRoleView = 'admin';
        }
        this.state.prEmpDetail.show = false;
    }

    setEmpPayrollSubTab(tab) {
        this.state.prEmpDetail.subTab = tab;
        if (tab === 'payslip') {
            this.loadEmpPaySlip();
        } else if (tab === 'salary_structure') {
            this.loadEmpSalaryStructure();
        } else if (tab === 'income_tax') {
            this.loadEmpIncomeTax();
        } else if (tab === 'bank_account') {
            this.state.prEmpDetail.bankAccountEditing = false;
            this._loadEmpBankAccountForm();
        }
    }

    _loadEmpBankAccountForm() {
        const emp = this.state.prEmpDetail.profile || {};
        this.state.prEmpDetail.bankAccountForm = {
            payment_mode: emp.kredily_payment_mode || '',
            account_holder_name: emp.kredily_bank_account_holder_name || emp.name || '',
            effective_date: emp.kredily_bank_effective_date || this._todayIso(),
            bank_name: emp.kredily_bank_name || '',
            city: emp.kredily_city || '',
            branch_name: emp.kredily_branch_name || '',
            ifsc_code: emp.kredily_ifsc_code || '',
            account_number: emp.kredily_account_number || '',
        };
    }

    startEditEmpBankAccount() {
        this.state.prEmpDetail.bankAccountEditing = true;
    }

    cancelEditEmpBankAccount() {
        this._loadEmpBankAccountForm();
        this.state.prEmpDetail.bankAccountEditing = false;
    }

    onFindEmpBankBranch() {
        alert('IFSC branch lookup is not available yet.');
    }

    selectEmpTaxScheme() {
        alert('Please connect your HR to change your tax scheme.');
    }

    onCopyEmpFromPreviousYear() {
        alert('Copy from previous year is not available yet.');
    }

    async loadEmpPaySlip() {
        const p = this.state.prEmpDetail.paySlip;
        p.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/employee_payslip', {
                employee_id: this.state.prEmpDetail.employeeId,
                year: p.year,
                month: p.month,
            });
            p.found = res.found;
            p.data = res;
        } catch (e) {
            console.error('Error loading pay slip:', e);
        } finally {
            p.loading = false;
        }
    }

    shiftEmpPaySlipMonth(delta) {
        const p = this.state.prEmpDetail.paySlip;
        let month = p.month + delta;
        let year = p.year;
        if (month > 12) { month = 1; year += 1; }
        else if (month < 1) { month = 12; year -= 1; }
        p.month = month;
        p.year = year;
        this.loadEmpPaySlip();
    }

    onEmpPaySlipYearChange(ev) {
        this.state.prEmpDetail.paySlip.year = parseInt(ev.target.value, 10);
        this.loadEmpPaySlip();
    }

    onEmpPaySlipMonthChange(ev) {
        this.state.prEmpDetail.paySlip.month = parseInt(ev.target.value, 10);
        this.loadEmpPaySlip();
    }

    onEmpDownloadPaySlip() {
        alert('PDF download is not available yet.');
    }

    async loadEmpSalaryStructure() {
        const s = this.state.prEmpDetail.salaryStructure;
        s.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/employee_salary_structure', {
                employee_id: this.state.prEmpDetail.employeeId,
            });
            s.found = res.found;
            s.data = res;
        } catch (e) {
            console.error('Error loading salary structure:', e);
        } finally {
            s.loading = false;
        }
    }

    async loadEmpIncomeTax() {
        const t = this.state.prEmpDetail.incomeTax;
        t.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/employee_income_tax', {
                employee_id: this.state.prEmpDetail.employeeId,
            });
            t.found = res.found;
            t.data = res;
        } catch (e) {
            console.error('Error loading income tax:', e);
        } finally {
            t.loading = false;
        }
    }

    async saveEmpBankAccount() {
        const d = this.state.prEmpDetail;
        if (!d.bankAccountForm.effective_date) {
            this.state.asPopup = { type: 'error', title: 'Error', message: 'Select an effective date.' };
            return;
        }
        d.bankAccountSaving = true;
        try {
            await this.rpc('/kredily/payout_settings/update', {
                emp_id: d.employeeId,
                vals: d.bankAccountForm,
            });
            if (d.profile) {
                Object.assign(d.profile, {
                    kredily_payment_mode: d.bankAccountForm.payment_mode,
                    kredily_bank_account_holder_name: d.bankAccountForm.account_holder_name,
                    kredily_bank_effective_date: d.bankAccountForm.effective_date,
                    kredily_bank_name: d.bankAccountForm.bank_name,
                    kredily_city: d.bankAccountForm.city,
                    kredily_branch_name: d.bankAccountForm.branch_name,
                    kredily_ifsc_code: d.bankAccountForm.ifsc_code,
                    kredily_account_number: d.bankAccountForm.account_number,
                });
            }
            d.bankAccountEditing = false;
        } catch (e) {
            console.error('Error saving bank account:', e);
            alert('Failed to save bank account details.');
        } finally {
            d.bankAccountSaving = false;
        }
    }

    openManualAttDialog() {
        this.state.attManualAdd = {
            show: true,
            empId: null,
            empName: '',
            date: this.state.attLogs.date,
            inTime: '',
            outTime: '',
            error: '',
            saving: false,
            suggestions: [],
            showSuggestions: false,
        };
    }

    closeManualAttDialog() {
        this.state.attManualAdd.show = false;
    }

    async onManualAttEmpInput(ev) {
        const q = ev.target.value;
        this.state.attManualAdd.empName = q;
        this.state.attManualAdd.empId = null;
        if (!q || q.length < 2) {
            this.state.attManualAdd.suggestions = [];
            this.state.attManualAdd.showSuggestions = false;
            return;
        }
        const res = await this.rpc('/kredily/directory/data', {
            search: q, filters: {}, page: 1, per_page: 10, sort_by: 'name', sort_dir: 'asc',
        });
        this.state.attManualAdd.suggestions = res.rows || [];
        this.state.attManualAdd.showSuggestions = this.state.attManualAdd.suggestions.length > 0;
    }

    onManualAttEmpFocus() {
        if (this.state.attManualAdd.suggestions.length > 0) this.state.attManualAdd.showSuggestions = true;
    }

    selectManualAttEmp(row) {
        this.state.attManualAdd.empId = row.id;
        this.state.attManualAdd.empName = row.name;
        this.state.attManualAdd.showSuggestions = false;
        this.state.attManualAdd.suggestions = [];
    }

    onManualAttDateChange(ev) {
        this.state.attManualAdd.date = ev.target.value;
    }

    onManualAttInTimeChange(ev) {
        this.state.attManualAdd.inTime = ev.target.value;
    }

    onManualAttOutTimeChange(ev) {
        this.state.attManualAdd.outTime = ev.target.value;
    }

    async saveManualAttDialog() {
        const m = this.state.attManualAdd;
        m.error = '';
        if (!m.empId) { m.error = 'Please select an employee from the list.'; return; }
        if (!m.date) { m.error = 'Please select a date.'; return; }
        if (!m.inTime) { m.error = 'Please enter an in-time.'; return; }
        m.saving = true;
        try {
            const res = await this.rpc('/kredily/attendance/manual/create', {
                employee_id: m.empId,
                date: m.date,
                in_time: m.inTime,
                out_time: m.outTime || undefined,
            });
            if (res && res.error) {
                m.error = res.error;
                return;
            }
            this.state.attManualAdd.show = false;
            if (m.date === this.state.attLogs.date) {
                this.loadAttLogs();
            }
        } catch (e) {
            m.error = 'Failed to save attendance.';
        } finally {
            m.saving = false;
        }
    }

    openAttDatePicker() {
        const el = this.attDateInputRef.el;
        if (el && typeof el.showPicker === 'function') {
            try { el.showPicker(); } catch (e) { /* ignore, e.g. not user-activated */ }
        } else if (el) {
            el.focus();
        }
    }

    setAttView(view) {
        this.state.attLogs.view = view;
        if (view === 'calendar' && this.state.attLogs.calRows.length === 0) {
            this.loadAttCalendar();
        }
    }

    get monthDays() {
        const { calYear, calMonth } = this.state.attLogs;
        const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const lastDay = new Date(calYear, calMonth, 0).getDate();
        const days = [];
        for (let d = 1; d <= lastDay; d++) {
            const date = new Date(calYear, calMonth - 1, d);
            days.push({ day: d, weekday: weekdayNames[date.getDay()] });
        }
        return days;
    }

    get calYearOptions() {
        const current = new Date().getFullYear();
        return [current - 1, current, current + 1];
    }

    get calMonthOptions() {
        return [
            { value: 1, label: 'January' }, { value: 2, label: 'February' }, { value: 3, label: 'March' },
            { value: 4, label: 'April' }, { value: 5, label: 'May' }, { value: 6, label: 'June' },
            { value: 7, label: 'July' }, { value: 8, label: 'August' }, { value: 9, label: 'September' },
            { value: 10, label: 'October' }, { value: 11, label: 'November' }, { value: 12, label: 'December' },
        ];
    }

    async loadAttCalendar() {
        this.state.attLogs.calLoading = true;
        try {
            const res = await this.rpc('/kredily/directory/data', {
                search: this.state.attLogs.calSearch,
                filters: {},
                page: this.state.attLogs.calPage,
                per_page: this.state.attLogs.calPerPage,
                sort_by: 'name',
                sort_dir: 'asc',
            });
            this.state.attLogs.calRows = res.rows;
            this.state.attLogs.calTotal = res.total;
            this.state.attLogs.calPages = res.pages;
            this.state.attLogs.calPage = res.page;
        } catch (e) {
            console.error('Error loading attendance calendar:', e);
        } finally {
            this.state.attLogs.calLoading = false;
        }
    }

    onAttCalSearch(ev) {
        this.state.attLogs.calSearch = ev.target.value;
        this.state.attLogs.calPage = 1;
        this.loadAttCalendar();
    }

    onAttCalYearChange(ev) {
        this.state.attLogs.calYear = parseInt(ev.target.value, 10);
    }

    onAttCalMonthChange(ev) {
        this.state.attLogs.calMonth = parseInt(ev.target.value, 10);
    }

    setAttCalPage(p) {
        if (p >= 1 && p <= this.state.attLogs.calPages) {
            this.state.attLogs.calPage = p;
            this.loadAttCalendar();
        }
    }


    get attendanceAnalytics() {
        const total = this.state.employees ? this.state.employees.length || 92 : 92;
        return { present: 5, absent: 87, onLeave: 0, avgHours: '8.2 hrs' };
    }

    _donutGradient(early, onTime, late) {
        const total = early + onTime + late || 1;
        const p1 = (early / total) * 100;
        const p2 = p1 + (onTime / total) * 100;
        return `#2ecc71 0% ${p1}%, #3b82f6 ${p1}% ${p2}%, #f5a623 ${p2}% 100%`;
    }

    get analyticsInTime() {
        const early = 0, onTime = 0, late = 1;
        return { early, onTime, late, average: '01:14 PM', gradient: this._donutGradient(early, onTime, late) };
    }

    get analyticsOutTime() {
        const early = 1, onTime = 0, late = 0;
        return { early, onTime, late, average: '01:14 PM', gradient: this._donutGradient(early, onTime, late) };
    }

    get analyticsRangeLabel() {
        const end = new Date();
        end.setDate(end.getDate() - (this.state.analyticsRangeOffset * 30));
        const start = new Date(end);
        start.setDate(start.getDate() - 30);
        const fmt = (d) => `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}, ${d.getFullYear()}`;
        return `${fmt(start)} - ${fmt(end)}`;
    }

    prevAnalyticsRange() {
        this.state.analyticsRangeOffset += 1;
    }

    nextAnalyticsRange() {
        if (this.state.analyticsRangeOffset > 0) this.state.analyticsRangeOffset -= 1;
    }

    get analyticsWorkDuration() {
        const xs = [30, 167, 305, 442, 580];
        const points = xs.map(x => `${x},75`).join(' ');
        const end = new Date();
        end.setDate(end.getDate() - (this.state.analyticsRangeOffset * 30));
        const labels = [];
        for (let i = 0; i < xs.length; i++) {
            const d = new Date(end);
            d.setDate(d.getDate() - (xs.length - 1 - i) * 7);
            labels.push({ x: xs[i] - 14, text: `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}` });
        }
        return { points, xLabels: labels };
    }

    _multiSegmentGradient(segments) {
        let pos = 0;
        const parts = segments.map(seg => {
            const start = pos;
            pos += seg.pct;
            return `${seg.color} ${start}% ${pos}%`;
        });
        return parts.join(', ');
    }

    get leaveAnalyticsDonutData() {
        const segments = [
            { name: 'Casual Leave', count: 110, pct: 37.9, color: '#2563eb' },
            { name: 'Earned Leave', count: 20, pct: 6.9, color: '#e53935' },
            { name: 'Sick Leave', count: 70, pct: 24.1, color: '#5c6bc0' },
            { name: 'On Duty', count: 70, pct: 6.9, color: '#43a047' },
            { name: 'Others', count: 70, pct: 24.1, color: '#f5a623' },
        ];
        return { segments, total: 44, gradient: this._multiSegmentGradient(segments) };
    }

    get leaveAnalyticsRangeLabel() {
        const end = new Date();
        end.setDate(end.getDate() - (this.state.leaveAnalytics.rangeOffset * 7));
        const start = new Date(end);
        start.setDate(start.getDate() - 7);
        const fmt = (d) => `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}, ${d.getFullYear()}`;
        return `${fmt(start)} - ${fmt(end)}`;
    }

    prevLeaveAnalyticsRange() {
        this.state.leaveAnalytics.rangeOffset += 1;
    }

    nextLeaveAnalyticsRange() {
        if (this.state.leaveAnalytics.rangeOffset > 0) this.state.leaveAnalytics.rangeOffset -= 1;
    }

    get leaveAnalyticsMonthChart() {
        const months = MONTHS.map(m => m.slice(0, 3));
        const usableWidth = 540;
        const xStep = usableWidth / (months.length - 1);
        const points = months.map((m, i) => `${30 + i * xStep},75`).join(' ');
        const labels = months.map((m, i) => ({ x: 30 + i * xStep, text: m }));
        const dots = months.map((m, i) => ({ cx: 30 + i * xStep, cy: 75 }));
        return { points, xLabels: labels, dots };
    }

    onLeaveAnalyticsViewChange(ev) {
        this.state.leaveAnalytics.view = ev.target.value;
    }

    onLeaveAnalyticsByLeaveTypeChange(ev) {
        this.state.leaveAnalytics.byLeaveType = ev.target.value;
    }

    onApproveAttendance(id) {
        this.state.attendanceApprovals.rows = this.state.attendanceApprovals.rows.filter(a => a.id !== id);
    }

    onRejectAttendance(id) {
        this.state.attendanceApprovals.rows = this.state.attendanceApprovals.rows.filter(a => a.id !== id);
    }

    resetApprovalFilters() {
        this.state.attendanceApprovals.search = '';
        this.state.attendanceApprovals.closedAnomalies = false;
        this.state.attendanceApprovals.selectedIds = [];
    }

    setRulesShiftTab(tab) {
        this.state.attRules.shiftTab = tab;
        if (tab === 'rotational' && !this.state.attRules.rostersLoaded) this.loadRosters();
    }

    setRulesSubTab(tab) {
        this.state.attRules.rulesSubTab = tab;
        if (tab === 'assign' && this.state.attRules.assign.rows.length === 0) {
            this.loadAssignRules();
        }
    }

    async loadAssignRules() {
        this.state.attRules.assign.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/data', {
                search: this.state.attRules.assign.search,
                filters: {},
                page: this.state.attRules.assign.page,
                per_page: this.state.attRules.assign.perPage,
                sort_by: 'name',
                sort_dir: 'asc',
            });
            this.state.attRules.assign.rows = res.rows.map(r => ({
                id: r.id, emp_code: r.emp_code, name: r.name, avatar: r.avatar, avatar_color: r.avatar_color,
                department: r.department, manager: r.manager === 'No Manager' ? '' : r.manager,
                rulesApplied: r.attendance_rule_name || '',
            }));
            this.state.attRules.assign.total = res.total;
            this.state.attRules.assign.pages = res.pages;
            this.state.attRules.assign.page = res.page;
        } catch (e) {
            console.error('Error loading assign rules data:', e);
        } finally {
            this.state.attRules.assign.loading = false;
        }
    }

    onAssignSearch(ev) {
        this.state.attRules.assign.search = ev.target.value;
        this.state.attRules.assign.page = 1;
        this.loadAssignRules();
    }

    confirmRemoveAttRuleApplied(employeeId, rule) {
        this.state.attRules.assign.removeRuleConfirm = { employeeId, rule };
    }

    cancelRemoveAttRuleApplied() {
        this.state.attRules.assign.removeRuleConfirm = null;
    }

    async confirmRemoveAttRuleAppliedYes() {
        const { employeeId } = this.state.attRules.assign.removeRuleConfirm;
        await this.rpc('/kredily/attendance/rules/unassign', { employee_id: employeeId });
        const row = this.state.attRules.assign.rows.find(r => r.id === employeeId);
        if (row) row.rulesApplied = '';
        this.state.attRules.assign.removeRuleConfirm = null;
    }

    setAssignPage(p) {
        if (p >= 1 && p <= this.state.attRules.assign.pages) {
            this.state.attRules.assign.page = p;
            this.loadAssignRules();
        }
    }

    get assignPageRows() {
        return this.state.attRules.assign.rows;
    }

    get assignSelectAll() {
        return this.assignPageRows.length > 0 && this.assignPageRows.every(r => this.state.attRules.assign.selectedIds.includes(r.id));
    }

    toggleSelectAssign(id) {
        const ids = this.state.attRules.assign.selectedIds;
        const idx = ids.indexOf(id);
        if (idx === -1) ids.push(id);
        else ids.splice(idx, 1);
    }

    toggleSelectAllAssign(ev) {
        const pageIds = this.assignPageRows.map(r => r.id);
        if (ev.target.checked) {
            this.state.attRules.assign.selectedIds = [...new Set([...this.state.attRules.assign.selectedIds, ...pageIds])];
        } else {
            this.state.attRules.assign.selectedIds = this.state.attRules.assign.selectedIds.filter(id => !pageIds.includes(id));
        }
    }

    onAssignRulesClick() {
        if (this.state.attRules.assign.selectedIds.length === 0) {
            alert('Please select at least one employee.');
            return;
        }
        this.state.attRules.assign.pendingRuleId = this.state.attRules.selectedGroupId || null;
        this.state.attRules.assign.showSelectRuleModal = true;
    }

    closeSelectRuleModal() {
        this.state.attRules.assign.showSelectRuleModal = false;
        this.state.attRules.assign.pendingRuleId = null;
    }

    selectAssignRule(id) {
        const assign = this.state.attRules.assign;
        assign.pendingRuleId = assign.pendingRuleId === id ? null : id;
    }

    proceedToEffectiveDate() {
        if (!this.state.attRules.assign.pendingRuleId) {
            alert('Please select a rule.');
            return;
        }
        this.state.attRules.assign.showSelectRuleModal = false;
        const today = new Date().toISOString().slice(0, 10);
        this.state.attRules.assign.effectiveDate = today;
        this.state.attRules.assign.showEffectiveDateModal = true;
    }

    closeEffectiveDateModal() {
        this.state.attRules.assign.showEffectiveDateModal = false;
        this.state.attRules.assign.pendingRuleId = null;
    }

    async confirmAssignRule() {
        const assign = this.state.attRules.assign;
        if (!assign.effectiveDate) {
            alert('Please select an effective date.');
            return;
        }
        const res = await this.rpc('/kredily/attendance/rules/assign', {
            employee_ids: assign.selectedIds,
            rule_id: assign.pendingRuleId,
            effective_date: assign.effectiveDate,
        });
        if (!res.success) {
            alert(res.error || 'Failed to assign rule.');
            return;
        }
        assign.rows.forEach(r => {
            if (assign.selectedIds.includes(r.id)) {
                r.rulesApplied = res.rule_name;
            }
        });
        assign.selectedIds = [];
        assign.showEffectiveDateModal = false;
        assign.pendingRuleId = null;
        assign.effectiveDate = '';
        const listRes = await this.rpc('/kredily/attendance/rules/list', {});
        this.state.attRules.groups = listRes.rules.map(g => ({
            id: g.id, name: g.name, employeeCount: g.employee_count, isDefault: g.is_default,
        }));
        this.state.successMessage = 'Rule Applied';
        this.state.showSuccessModal = true;
    }

    onAddAssignRule() {
        alert('Use "Create New Rule" under Attendance Rules to add a new shift rule.');
    }

    setRotSubTab(tab) {
        this.state.attRules.rotSubTab = tab;
        if (tab === 'calendar') this.loadRosterCalendarData();
    }

    get selectedRoster() {
        return this.state.attRules.rosters.find(r => r.id === this.state.attRules.selectedRosterId) || null;
    }

    get rosterShifts() {
        const roster = this.selectedRoster;
        const count = roster ? roster.shiftRows.length : 0;
        if (count <= 1) return [];
        if (count <= 4) {
            return Array.from({ length: count }, (_, i) => `Shift ${i + 1}`);
        }
        return ['Shift 1', 'Shift 2', 'Shift 3', '....', `Shift ${count}`];
    }

    get rosterWorkWeekOptions() {
        return ['Sunday Off', 'Saturday Off', 'Saturday & Sunday Off', 'All Days', 'Custom'];
    }

    get rosterFrequencyValues() {
        return Array.from({ length: 31 }, (_, i) => i + 1);
    }

    _newRosterShiftRow() {
        return { shiftName: 'New Shift', attendanceRule: '', workWeek: '', frequencyValue: 1, frequencyUnit: 'Day', editing: true };
    }

    selectRoster(id) {
        this.state.attRules.selectedRosterId = id;
    }

    async duplicateRoster(id) {
        const roster = this.state.attRules.rosters.find(r => r.id === id);
        if (roster) {
            const res = await this.rpc('/kredily/attendance/roster/save', {
                name: `${roster.name} (Copy)`, effective_date: '',
                shift_rows: roster.shiftRows.map((r) => ({ ...r })), employee_ids: [],
            });
            if (res && res.success) {
                const r = res.roster;
                r.shiftRows = (r.shiftRows || []).map((x) => ({ ...x, editing: false }));
                this.state.attRules.rosters.push(r);
                this.state.attRules.selectedRosterId = r.id;
                this.showRosterToast('Roster duplicated');
            }
        }
    }

    async deleteRoster(id) {
        if (!window.confirm('Delete this roster?')) return;
        await this.rpc('/kredily/attendance/roster/delete', { roster_id: id });
        this.state.attRules.rosters = this.state.attRules.rosters.filter(r => r.id !== id);
        if (this.state.attRules.selectedRosterId === id) {
            this.state.attRules.selectedRosterId = this.state.attRules.rosters[0] ? this.state.attRules.rosters[0].id : null;
        }
    }

    get rostersFiltered() {
        const q = (this.state.attRules.rosterSearch || '').toLowerCase().trim();
        const list = this.state.attRules.rosters;
        return q ? list.filter((r) => (r.name || '').toLowerCase().includes(q)) : list;
    }

    onRosterSearchInput(ev) {
        this.state.attRules.rosterSearch = ev.target.value;
    }

    get rotChain() {
        const r = this.selectedRoster;
        return r ? r.shiftRows.map((row, i) => ({ title: 'Shift ' + (i + 1), sub: row.shiftName || '\u2014' })) : [];
    }

    _rotShiftDays(row) {
        const v = Math.max(1, parseInt(row.frequencyValue, 10) || 1);
        return v * (row.frequencyUnit === 'Week' ? 7 : row.frequencyUnit === 'Month' ? 30 : 1);
    }

    _rotWeekStart() {
        const d = new Date();
        d.setHours(0, 0, 0, 0);
        const dow = (d.getDay() + 6) % 7;
        d.setDate(d.getDate() - dow + this.state.attRules.rotWeekOffset * 7);
        return d;
    }

    get rotWeekDays() {
        const start = this._rotWeekStart();
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
        return Array.from({ length: 7 }, (_, i) => {
            const d = new Date(start);
            d.setDate(start.getDate() + i);
            return { date: d, label: names[i] + ' ' + d.getDate(), isToday: d.getTime() === today.getTime() };
        });
    }

    get rotWeekRangeLabel() {
        const days = this.rotWeekDays;
        const a = days[0].date;
        const b = days[6].date;
        const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        return a.getDate() + ' \u2013 ' + b.getDate() + ' ' + mon[b.getMonth()];
    }

    prevRotWeek() { this.state.attRules.rotWeekOffset -= 1; }
    nextRotWeek() { this.state.attRules.rotWeekOffset += 1; }

    _rotShiftIndexOn(date) {
        const roster = this.selectedRoster;
        if (!roster || !roster.shiftRows.length) return -1;
        const durs = roster.shiftRows.map((r) => this._rotShiftDays(r));
        const cycle = durs.reduce((a, b) => a + b, 0);
        let base;
        if (roster.effectiveDate) {
            base = new Date(roster.effectiveDate + 'T00:00:00');
        } else {
            base = new Date();
            base.setHours(0, 0, 0, 0);
            base.setDate(base.getDate() - ((base.getDay() + 6) % 7));
        }
        const diff = Math.floor((date.getTime() - base.getTime()) / 86400000);
        let off = ((diff % cycle) + cycle) % cycle;
        for (let i = 0; i < durs.length; i++) {
            if (off < durs[i]) return i;
            off -= durs[i];
        }
        return 0;
    }

    _rotRuleTimes(row) {
        const t = this.state.attRules.rosterCalendar.ruleTimes[row.attendanceRule];
        return t && t.inTime ? t.inTime + '\u2013' + t.outTime : '';
    }

    get rotWeekRows() {
        const roster = this.selectedRoster;
        if (!roster) return [];
        const days = this.rotWeekDays;
        return this.rosterCalendarEmployees.map((emp) => ({
            emp,
            initials: this.initialsOf(emp.name),
            cells: days.map((d) => {
                const idx = this._rotShiftIndexOn(d.date);
                const row = idx >= 0 ? roster.shiftRows[idx] : null;
                const nm = row ? (row.shiftName || '').toLowerCase() : '';
                let kind = ['morning', 'evening', 'night'][idx >= 0 ? idx % 3 : 0];
                if (/even/.test(nm)) kind = 'evening';
                else if (/night/.test(nm)) kind = 'night';
                else if (/morn/.test(nm)) kind = 'morning';
                else if (/(week ?off|\boff\b)/.test(nm)) kind = 'off';
                return {
                    idx, color: idx >= 0 ? idx % 4 : 0, kind,
                    name: row ? (row.shiftName || 'Shift ' + (idx + 1)) : '\u2014',
                    time: row ? this._rotRuleTimes(row) : '',
                };
            }),
        }));
    }

    get rotLegend() {
        const roster = this.selectedRoster;
        if (!roster) return [];
        return roster.shiftRows.map((r, i) => ({
            color: i % 4, label: (r.shiftName || 'Shift ' + (i + 1)) + (this._rotRuleTimes(r) ? ' ' + this._rotRuleTimes(r) : ''),
        }));
    }

    async onCalendarTabOpen() {
        await this.loadRosterCalendarData();
    }

    onCreateRoster() {
        this.state.attRules.rosterShowConfirmModal = true;
    }

    closeRosterConfirmModal() {
        this.state.attRules.rosterShowConfirmModal = false;
    }

    async confirmCreateRoster() {
        this.state.attRules.rosterShowConfirmModal = false;
        const row = this._newRosterShiftRow();
        const res = await this.rpc('/kredily/attendance/roster/save', {
            name: 'New Roster', effective_date: '', shift_rows: [row], employee_ids: [],
        });
        if (res && res.success) {
            const r = res.roster;
            r.shiftRows = (r.shiftRows || []).map((x) => ({ ...x, editing: true }));
            this.state.attRules.rosters.push(r);
            this.state.attRules.selectedRosterId = r.id;
            this.showRosterToast('Roster created successfully');
        }
    }

    async loadRosters(keepId) {
        try {
            const res = await this.rpc('/kredily/attendance/roster/list', {});
            const list = (res.rosters || []).map((r) => ({
                ...r, shiftRows: (r.shiftRows || []).map((x) => ({ ...x, editing: false })),
            }));
            this.state.attRules.rosters = list;
            this.state.attRules.rostersLoaded = true;
            const want = keepId || this.state.attRules.selectedRosterId;
            this.state.attRules.selectedRosterId = list.find((r) => r.id === want) ? want : (list[0] ? list[0].id : null);
        } catch (e) {
            console.error('Roster load error:', e);
        }
    }

    async persistRoster(roster, message) {
        if (!roster) return;
        try {
            const res = await this.rpc('/kredily/attendance/roster/save', {
                roster_id: roster.id, name: roster.name, effective_date: roster.effectiveDate || '',
                shift_rows: roster.shiftRows.map((r) => ({
                    shiftName: r.shiftName, attendanceRule: r.attendanceRule, workWeek: r.workWeek,
                    frequencyValue: r.frequencyValue, frequencyUnit: r.frequencyUnit,
                })),
                employee_ids: (roster.assignedEmployees || []).map((e) => e.id),
            });
            if (res && res.success && message) this.showRosterToast(message);
        } catch (e) {
            console.error('Roster save error:', e);
        }
    }

    showRosterToast(message) {
        this.state.attRules.rosterToastMessage = message;
        this.state.attRules.rosterShowSuccessToast = true;
        clearTimeout(this._rosterToastTimer);
        this._rosterToastTimer = setTimeout(() => {
            this.state.attRules.rosterShowSuccessToast = false;
        }, 3000);
    }

    closeRosterToast() {
        clearTimeout(this._rosterToastTimer);
        this.state.attRules.rosterShowSuccessToast = false;
    }

    updateRosterName(value) {
        if (this.selectedRoster) {
            this.selectedRoster.name = (value || '').trim() || 'New Roster';
            this.persistRoster(this.selectedRoster);
        }
    }
    onRosterNameChange(ev) {
        this.updateRosterName(ev.target.value);
    }

    updateRosterShiftField(index, field, value) {
        const roster = this.selectedRoster;
        if (roster && roster.shiftRows[index]) roster.shiftRows[index][field] = value;
    }
    onRosterShiftFieldChange(ev) {
        const index = parseInt(ev.target.dataset.rowIndex, 10);
        const field = ev.target.dataset.field;
        const value = field === 'frequencyValue' ? parseInt(ev.target.value, 10) : ev.target.value;
        this.updateRosterShiftField(index, field, value);
    }

    toggleRosterShiftEdit(index) {
        const roster = this.selectedRoster;
        if (roster && roster.shiftRows[index]) roster.shiftRows[index].editing = !roster.shiftRows[index].editing;
    }

    addRosterShift() {
        const roster = this.selectedRoster;
        if (roster) roster.shiftRows.push(this._newRosterShiftRow());
    }

    removeRosterShift(index) {
        const roster = this.selectedRoster;
        if (roster && roster.shiftRows.length > 1) roster.shiftRows.splice(index, 1);
    }

    cancelRosterEdit() {
        this.loadRosters(this.state.attRules.selectedRosterId);
    }

    saveRosterEdit() {
        const roster = this.selectedRoster;
        if (!roster) return;
        const bad = roster.shiftRows.find((r) => !(r.shiftName || '').trim());
        if (bad) {
            alert('Every shift needs a name.');
            return;
        }
        const noRule = roster.shiftRows.find((r) => !r.attendanceRule);
        if (noRule) {
            alert('Select an attendance rule for every shift.');
            return;
        }
        roster.shiftRows.forEach((r) => { r.editing = false; });
        this.persistRoster(roster, 'Roster saved successfully');
    }

    _csvEscape(value) {
        let s = value === null || value === undefined ? '' : String(value);
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;  // keep spreadsheets from running cell contents as formulas
        return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }

    _downloadCsv(filename, rows) {
        const csv = '\ufeff' + rows.map((r) => r.map((c) => this._csvEscape(c)).join(',')).join('\r\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    _parseCsv(text) {
        const rows = [];
        let row = [];
        let cell = '';
        let quoted = false;
        const src = text.replace(/^\ufeff/, '');
        for (let i = 0; i < src.length; i++) {
            const ch = src[i];
            if (quoted) {
                if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
                else if (ch === '"') quoted = false;
                else cell += ch;
            } else if (ch === '"') quoted = true;
            else if (ch === ',') { row.push(cell); cell = ''; }
            else if (ch === '\n' || ch === '\r') {
                if (ch === '\r' && src[i + 1] === '\n') i++;
                row.push(cell);
                cell = '';
                rows.push(row);
                row = [];
            } else cell += ch;
        }
        if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
        return rows.filter((r) => r.some((c) => c.trim() !== ''));
    }

    _rosterFileSlug(roster) {
        return (roster.name || 'roster').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'roster';
    }

    onExportRosterShifts() {
        const roster = this.selectedRoster;
        if (!roster) return;
        const rows = [['Shift Name', 'Attendance Rule', 'Work Week', 'Frequency Value', 'Frequency Unit']];
        roster.shiftRows.forEach((r) => rows.push([r.shiftName, r.attendanceRule, r.workWeek, r.frequencyValue, r.frequencyUnit]));
        this._downloadCsv(`${this._rosterFileSlug(roster)}_shifts.csv`, rows);
    }

    onExportRosterCalendar() {
        const roster = this.selectedRoster;
        if (!roster) return;
        const days = this.rotWeekDays;
        const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const dayLabel = (d) => isoLocal(d.date) + ' ' + d.label.split(' ')[0];
        const rows = [['Employee Code', 'Employee', 'Department', 'Manager', ...days.map(dayLabel)]];
        this.rotWeekRows.forEach((wr) => rows.push([
            wr.emp.emp_code, wr.emp.name, wr.emp.department, wr.emp.manager,
            ...wr.cells.map((c) => (c.name === '\u2014' ? '' : c.name + (c.time ? ' (' + c.time + ')' : ''))),
        ]));
        const start = isoLocal(days[0].date);
        this._downloadCsv(`${this._rosterFileSlug(roster)}_calendar_${start}.csv`, rows);
    }

    onImportRoster() {
        const roster = this.selectedRoster;
        if (!roster) {
            alert('Create or select a roster before importing shifts.');
            return;
        }
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.csv,text/csv';
        input.onchange = async () => {
            const file = input.files && input.files[0];
            if (!file) return;
            if (file.size > 1024 * 1024) {
                alert('The file is too large. Roster files must be under 1 MB.');
                return;
            }
            const parsed = this._parseRosterShiftCsv(await file.text());
            if (parsed.errors.length) {
                alert('Import failed. Nothing was changed.\n\n' + parsed.errors.slice(0, 6).join('\n')
                    + (parsed.errors.length > 6 ? `\n...and ${parsed.errors.length - 6} more.` : ''));
                return;
            }
            if (!confirm(`Replace the ${roster.shiftRows.length} shift(s) in "${roster.name}" with the ${parsed.rows.length} shift(s) from ${file.name}?`)) return;
            const res = await this.rpc('/kredily/attendance/roster/save', {
                roster_id: roster.id,
                name: roster.name,
                effective_date: roster.effectiveDate || '',
                shift_rows: parsed.rows,
                employee_ids: (roster.assignedEmployees || []).map((e) => e.id),
            });
            if (res && res.success) {
                await this.loadRosters(roster.id);
                this.showRosterToast(`Imported ${parsed.rows.length} shift(s)`);
            } else {
                alert((res && res.error) || 'Could not import the roster shifts.');
            }
        };
        input.click();
    }

    _parseRosterShiftCsv(text) {
        const errors = [];
        const table = this._parseCsv(text);
        const wanted = ['shift name', 'attendance rule', 'work week', 'frequency value', 'frequency unit'];
        if (!table.length) return { rows: [], errors: ['The file is empty.'] };
        const header = table[0].map((h) => h.trim().toLowerCase());
        if (!header.includes('shift name')) {
            return { rows: [], errors: ['The first row must be a header containing at least "Shift Name". Expected columns: Shift Name, Attendance Rule, Work Week, Frequency Value, Frequency Unit.'] };
        }
        const col = Object.fromEntries(wanted.map((w) => [w, header.indexOf(w)]));
        const get = (r, key) => (col[key] >= 0 ? (r[col[key]] || '').trim().replace(/^'(?=[=+\-@])/, '') : '');
        const ruleNames = new Map((this.state.attRules.groups || []).map((g) => [g.name.toLowerCase(), g.name]));
        const weekOptions = new Map(this.rosterWorkWeekOptions.map((o) => [o.toLowerCase(), o]));
        const units = new Map([['day', 'Day'], ['week', 'Week'], ['month', 'Month']]);
        const body = table.slice(1);
        if (!body.length) errors.push('The file has a header but no shifts.');
        if (body.length > 50) errors.push('A roster can have at most 50 shifts.');
        const rows = [];
        body.forEach((r, i) => {
            const line = i + 2;
            const shiftName = get(r, 'shift name');
            if (!shiftName) { errors.push(`Row ${line}: Shift Name is required.`); return; }
            if (shiftName.length > 80) errors.push(`Row ${line}: Shift Name is longer than 80 characters.`);
            const ruleRaw = get(r, 'attendance rule');
            const attendanceRule = ruleRaw ? ruleNames.get(ruleRaw.toLowerCase()) : '';
            if (ruleRaw && !attendanceRule) errors.push(`Row ${line}: attendance rule "${ruleRaw}" does not exist.`);
            const weekRaw = get(r, 'work week');
            const workWeek = weekRaw ? weekOptions.get(weekRaw.toLowerCase()) : '';
            if (weekRaw && !workWeek) errors.push(`Row ${line}: work week "${weekRaw}" must be one of ${this.rosterWorkWeekOptions.join(', ')}.`);
            const freqRaw = get(r, 'frequency value');
            const frequencyValue = freqRaw === '' ? 1 : Number(freqRaw);
            if (!Number.isInteger(frequencyValue) || frequencyValue < 1 || frequencyValue > 31) errors.push(`Row ${line}: frequency value must be a whole number from 1 to 31.`);
            const unitRaw = get(r, 'frequency unit');
            const frequencyUnit = unitRaw === '' ? 'Day' : units.get(unitRaw.toLowerCase());
            if (!frequencyUnit) errors.push(`Row ${line}: frequency unit must be Day, Week or Month.`);
            rows.push({ shiftName, attendanceRule: attendanceRule || '', workWeek: workWeek || '', frequencyValue, frequencyUnit });
        });
        return { rows, errors };
    }

    updateRosterEffectiveDate(value) {
        if (this.selectedRoster) {
            this.selectedRoster.effectiveDate = value;
            this.persistRoster(this.selectedRoster);
        }
    }
    onRosterEffectiveDateChange(ev) {
        this.updateRosterEffectiveDate(ev.target.value);
    }

    get rosterAssignedVisibleEmployees() {
        const roster = this.selectedRoster;
        if (!roster) return [];
        const list = roster.assignedEmployees || [];
        return this.state.attRules.rosterAssignedExpanded ? list : list.slice(0, 2);
    }

    toggleRosterAssignedView() {
        this.state.attRules.rosterAssignedExpanded = !this.state.attRules.rosterAssignedExpanded;
    }

    openAssignRosterModal() {
        if (!this.selectedRoster) return;
        const ra = this.state.attRules.rosterAssign;
        ra.showModal = true;
        ra.search = '';
        ra.page = 1;
        ra.selectedRows = {};
        (this.selectedRoster.assignedEmployees || []).forEach((e) => { ra.selectedRows[e.id] = e; });
        ra.selectedIds = Object.keys(ra.selectedRows).map((k) => parseInt(k, 10));
        this.loadRosterAssignRows();
    }

    closeAssignRosterModal() {
        this.state.attRules.rosterAssign.showModal = false;
    }

    async loadRosterAssignRows() {
        const ra = this.state.attRules.rosterAssign;
        ra.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/data', {
                search: ra.search,
                filters: {},
                page: ra.page,
                per_page: ra.perPage,
                sort_by: 'name',
                sort_dir: 'asc',
            });
            ra.rows = res.rows.map((r) => ({
                id: r.id, emp_code: r.emp_code, name: r.name, avatar: r.avatar, avatar_color: r.avatar_color,
                department: r.department, manager: r.manager === 'No Manager' ? '' : r.manager,
            }));
            ra.total = res.total;
            ra.pages = res.pages;
            ra.page = res.page;
        } catch (e) {
            console.error('Error loading employee directory data:', e);
        } finally {
            ra.loading = false;
        }
    }

    onRosterAssignSearch(ev) {
        const ra = this.state.attRules.rosterAssign;
        ra.search = ev.target.value;
        ra.page = 1;
        this.loadRosterAssignRows();
    }

    setRosterAssignPage(p) {
        const ra = this.state.attRules.rosterAssign;
        if (p >= 1 && p <= ra.pages) {
            ra.page = p;
            this.loadRosterAssignRows();
        }
    }

    get rosterAssignPageRows() {
        return this.state.attRules.rosterAssign.rows;
    }

    get rosterAssignSelectAll() {
        const rows = this.rosterAssignPageRows;
        return rows.length > 0 && rows.every((r) => this.state.attRules.rosterAssign.selectedIds.includes(r.id));
    }

    toggleSelectRosterAssign(row) {
        const ra = this.state.attRules.rosterAssign;
        const idx = ra.selectedIds.indexOf(row.id);
        if (idx === -1) {
            ra.selectedIds.push(row.id);
            ra.selectedRows[row.id] = row;
        } else {
            ra.selectedIds.splice(idx, 1);
            delete ra.selectedRows[row.id];
        }
    }

    toggleSelectAllRosterAssign(ev) {
        const ra = this.state.attRules.rosterAssign;
        const pageRows = this.rosterAssignPageRows;
        if (ev.target.checked) {
            pageRows.forEach((r) => {
                if (!ra.selectedIds.includes(r.id)) ra.selectedIds.push(r.id);
                ra.selectedRows[r.id] = r;
            });
        } else {
            const pageIds = pageRows.map((r) => r.id);
            ra.selectedIds = ra.selectedIds.filter((id) => !pageIds.includes(id));
            pageIds.forEach((id) => { delete ra.selectedRows[id]; });
        }
    }

    confirmAddEmployeesToRoster() {
        const roster = this.selectedRoster;
        const ra = this.state.attRules.rosterAssign;
        if (!roster) return;
        if (!ra.selectedIds.length) {
            alert('Please select at least one employee.');
            return;
        }
        roster.assignedEmployees = ra.selectedIds.map((id) => ra.selectedRows[id]).filter(Boolean);
        roster.employeeCount = roster.assignedEmployees.length;
        ra.showModal = false;
        this.persistRoster(roster, 'Employees assigned successfully');
    }

    onRosterCalendarSearch(ev) {
        this.state.attRules.rosterCalendar.search = ev.target.value;
    }

    get rosterCalendarEmployees() {
        const roster = this.selectedRoster;
        if (!roster) return [];
        const list = roster.assignedEmployees || [];
        const q = (this.state.attRules.rosterCalendar.search || '').toLowerCase().trim();
        if (!q) return list;
        return list.filter((e) =>
            (e.name || '').toLowerCase().includes(q) ||
            (e.department || '').toLowerCase().includes(q) ||
            (e.manager || '').toLowerCase().includes(q)
        );
    }

    get rosterCalendarMonthLabel() {
        const roster = this.selectedRoster;
        const base = roster && roster.effectiveDate ? new Date(`${roster.effectiveDate}T00:00:00`) : new Date();
        const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        return `${monthNames[base.getMonth()]} ${base.getFullYear()}`;
    }

    get rosterCalendarDays() {
        const roster = this.selectedRoster;
        const base = roster && roster.effectiveDate ? new Date(`${roster.effectiveDate}T00:00:00`) : new Date();
        const year = base.getFullYear();
        const month = base.getMonth();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const days = [];
        for (let d = 1; d <= daysInMonth; d++) {
            const date = new Date(year, month, d);
            const weekday = date.getDay();
            days.push({
                day: d,
                weekdayShort: weekdayNames[weekday],
                isWeekend: weekday === 0 || weekday === 6,
                date,
            });
        }
        return days;
    }

    _isRosterOffDay(workWeek, weekdayIndex) {
        if (!workWeek) return false;
        const wk = workWeek.toLowerCase();
        if (wk === 'sunday off') return weekdayIndex === 0;
        if (wk === 'saturday off') return weekdayIndex === 6;
        if (wk === 'saturday & sunday off') return weekdayIndex === 0 || weekdayIndex === 6;
        return false;
    }

    _activeRosterShiftForDate(roster, date) {
        const shifts = roster.shiftRows;
        if (!shifts.length) return null;
        if (shifts.length === 1 || !roster.effectiveDate) return shifts[0];
        const effDate = new Date(`${roster.effectiveDate}T00:00:00`);
        const msPerDay = 24 * 60 * 60 * 1000;
        const daysSince = Math.floor((date - effDate) / msPerDay);
        if (daysSince < 0) return shifts[0];
        const freqUnit = shifts[0].frequencyUnit;
        const freqValue = Math.max(1, shifts[0].frequencyValue || 1);
        let unitsSince;
        if (freqUnit === 'Week') unitsSince = Math.floor(daysSince / 7 / freqValue);
        else if (freqUnit === 'Month') unitsSince = Math.floor(daysSince / 30 / freqValue);
        else unitsSince = Math.floor(daysSince / freqValue);
        return shifts[unitsSince % shifts.length];
    }

    get rosterCalendarDayCells() {
        const roster = this.selectedRoster;
        if (!roster) return [];
        const effDate = roster.effectiveDate ? new Date(`${roster.effectiveDate}T00:00:00`) : null;
        const ruleTimes = this.state.attRules.rosterCalendar.ruleTimes;
        return this.rosterCalendarDays.map((d) => {
            if (effDate && d.date < effDate) {
                return { ...d, kind: 'dash' };
            }
            const shift = this._activeRosterShiftForDate(roster, d.date);
            if (!shift) return { ...d, kind: 'dash' };
            if (this._isRosterOffDay(shift.workWeek, d.date.getDay())) {
                return { ...d, kind: 'wo' };
            }
            const times = ruleTimes[shift.attendanceRule];
            if (!times) return { ...d, kind: 'dash' };
            return { ...d, kind: 'time', inTime: times.inTime, outTime: times.outTime };
        });
    }

    _to24Hour(timeStr) {
        if (!timeStr || timeStr === '--') return '--';
        const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(timeStr.trim());
        if (!m) return timeStr;
        let hh = parseInt(m[1], 10);
        const mm = m[2];
        const ap = m[3].toUpperCase();
        if (ap === 'PM' && hh !== 12) hh += 12;
        if (ap === 'AM' && hh === 12) hh = 0;
        return `${String(hh).padStart(2, '0')}:${mm}`;
    }

    async loadRosterCalendarData() {
        const roster = this.selectedRoster;
        if (!roster) return;
        const names = [...new Set(roster.shiftRows.map((r) => r.attendanceRule).filter(Boolean))];
        const cache = this.state.attRules.rosterCalendar.ruleTimes;
        for (const name of names) {
            if (cache[name]) continue;
            const grp = this.state.attRules.groups.find((g) => g.name === name);
            if (!grp) continue;
            try {
                const res = await this.rpc('/kredily/attendance/rules/get', { rule_id: grp.id });
                if (res.success) {
                    cache[name] = { inTime: this._to24Hour(res.rule.in_time), outTime: this._to24Hour(res.rule.out_time) };
                }
            } catch (e) {
                console.error('Error loading attendance rule times:', e);
            }
        }
    }

    setRulesDetailTab(tab) {
        this.state.attRules.detailTab = tab;
    }

    async loadAttendanceRules() {
        this.state.attRules.rulesLoading = true;
        try {
            const res = await this.rpc('/kredily/attendance/rules/list', {});
            this.state.attRules.groups = res.rules.map(r => ({
                id: r.id, name: r.name, employeeCount: r.employee_count, isDefault: r.is_default,
            }));
            await this.loadGeoLocations();
            if (this.state.attRules.groups.length > 0) {
                const keepId = this.state.attRules.groups.find(g => g.id === this.state.attRules.selectedGroupId)
                    ? this.state.attRules.selectedGroupId : this.state.attRules.groups[0].id;
                await this.selectRuleGroup(keepId);
            } else {
                this.state.attRules.selectedGroupId = null;
            }
        } catch (e) {
            console.error('Error loading attendance rules:', e);
        } finally {
            this.state.attRules.rulesLoading = false;
        }
    }

    async loadGeoLocations() {
        try {
            const res = await this.rpc('/kredily/attendance/geo/list', {});
            this.state.attRules.geoLocations = res.locations;
        } catch (e) {
            console.error('Error loading geo locations:', e);
        }
    }

    async selectRuleGroup(id) {
        this.state.attRules.selectedGroupId = id;
        const res = await this.rpc('/kredily/attendance/rules/get', { rule_id: id });
        if (res.success) {
            this._applyRuleData(res.rule);
        }
    }

    _applyRuleData(rule) {
        const r = this.state.attRules;
        r.name = rule.name;
        r.description = rule.description;
        r.effectiveDate = rule.effective_date || '';
        r.isDefault = rule.is_default;
        r.inTime = rule.in_time;
        r.outTime = rule.out_time;
        r.autoDeduction = rule.auto_deduction;
        r.manualDeductionDate = rule.manual_deduction_date;
        r.anomalyTracking = rule.anomaly_tracking;
        r.inTimeEnabled = rule.in_time_enabled;
        r.inTimeGrace = rule.in_time_grace;
        r.outTimeEnabled = rule.out_time_enabled;
        r.outTimeGrace = rule.out_time_grace;
        r.workDurationEnabled = rule.work_duration_enabled;
        r.fullDayHours = rule.full_day_hours;
        r.halfDayHours = rule.half_day_hours;
        r.maxBreakDurationEnabled = rule.max_break_duration_enabled;
        r.maxBreakDuration = rule.max_break_duration;
        r.maxBreaksEnabled = rule.max_breaks_enabled;
        r.maxBreaksCount = rule.max_breaks_count;
        r.autoClockOutEnabled = rule.auto_clock_out_enabled;
        r.clockDevice = rule.clock_device;
        r.overtimeEnabled = rule.overtime_enabled;
        r.overtimeApprovalEnabled = rule.overtime_approval_enabled;
        r.overtimeBasis = rule.overtime_basis;
        r.overtimeMinWorkHours = rule.overtime_min_work_hours;
        r.overtimeBeforeShiftEnabled = rule.overtime_before_shift_enabled;
        r.overtimeAfterShiftEnabled = rule.overtime_after_shift_enabled;
        r.overtimeBreakImpact = rule.overtime_break_impact;
        r.overtimeRoundUpFrom = rule.overtime_round_up_from;
        r.overtimeIgnoreUpTill = rule.overtime_ignore_up_till;
        r.shift24HoursEnabled = rule.shift_24_hours_enabled;
        r.webClockEnabled = rule.web_clock_enabled;
        r.liveGpsTrackingEnabled = rule.live_gps_tracking_enabled;
        r.ipRestrictionEnabled = rule.ip_restriction_enabled;
        r.allowedIps = rule.allowed_ips || '';
        r.kredEyeEnabled = rule.kredeye_enabled;
        r.autoClockInOutEnabled = rule.auto_clock_in_out_enabled;
        r.selfieAttendanceEnabled = rule.selfie_attendance_enabled;
        r.geoFencingEnabled = rule.geo_fencing_enabled;
        r.selectedLocationId = rule.geo_location_id || '';
        r.attendanceRadius = rule.attendance_radius;
        r.mapType = rule.map_type;
        r.compOffEnabled = rule.comp_off_enabled;
        r.compOffAutoApproveEnabled = rule.comp_off_auto_approve_enabled;
        r.simplePunchesEnabled = rule.simple_punches_enabled;
        r.penaltyRulesEnabled = rule.penalty_rules_enabled;
        r.penaltyInTimeEnabled = rule.pen_in_time_enabled;
        r.penaltyInTimeHourlyEnabled = rule.pen_in_time_hourly_enabled;
        r.penaltyInTimeAllowed = rule.pen_in_time_allowed;
        r.penaltyInTimeInterval = rule.pen_in_time_interval;
        r.penaltyInTimePenalty = rule.pen_in_time_penalty;
        r.penaltyInTimeDeduction = (rule.pen_in_time_deduction || '').split(',').filter(Boolean);
        r.penaltyOutTimeEnabled = rule.pen_out_time_enabled;
        r.penaltyOutTimeHourlyEnabled = rule.pen_out_time_hourly_enabled;
        r.penaltyOutTimeAllowed = rule.pen_out_time_allowed;
        r.penaltyOutTimeInterval = rule.pen_out_time_interval;
        r.penaltyOutTimePenalty = rule.pen_out_time_penalty;
        r.penaltyOutTimeDeduction = (rule.pen_out_time_deduction || '').split(',').filter(Boolean);
        r.penaltyWorkDurationEnabled = rule.pen_work_duration_enabled;
        r.penaltyWorkDurationHourlyEnabled = rule.pen_work_duration_hourly_enabled;
        r.penaltyWorkDurationHalfDayBasedEnabled = rule.pen_work_duration_half_day_based_enabled;
        r.penaltyWorkDurationAllowed = rule.pen_work_duration_allowed;
        r.penaltyWorkDurationInterval = rule.pen_work_duration_interval;
        r.penaltyWorkDurationPenalty = rule.pen_work_duration_penalty;
        r.penaltyWorkDurationDeduction = (rule.pen_work_duration_deduction || '').split(',').filter(Boolean);
        r.editingName = false;
        r.editingDescription = false;
    }

    async onCreateRule() {
        const name = prompt('Enter a name for the new attendance rule:', 'New Rule');
        if (!name) return;
        const res = await this.rpc('/kredily/attendance/rules/create', { name });
        if (res.success) {
            this.state.attRules.groups.push({ id: res.rule.id, name: res.rule.name, employeeCount: 0, isDefault: false });
            await this.selectRuleGroup(res.rule.id);
        }
    }

    confirmDeleteAttRule(id) {
        this.state.attRules.deleteConfirmId = id;
    }

    cancelDeleteAttRule() {
        this.state.attRules.deleteConfirmId = null;
    }

    async confirmDeleteAttRuleYes() {
        const id = this.state.attRules.deleteConfirmId;
        await this.rpc('/kredily/attendance/rules/delete', { rule_id: id });
        this.state.attRules.groups = this.state.attRules.groups.filter(g => g.id !== id);
        if (this.state.attRules.selectedGroupId === id) {
            const next = this.state.attRules.groups[0];
            if (next) {
                await this.selectRuleGroup(next.id);
            } else {
                this.state.attRules.selectedGroupId = null;
            }
        }
        this.state.attRules.deleteConfirmId = null;
    }

    async _persistRuleField(field, value) {
        if (!this.state.attRules.selectedGroupId) return;
        await this.rpc('/kredily/attendance/rules/update', {
            rule_id: this.state.attRules.selectedGroupId,
            vals: { [field]: value },
        });
        if (field === 'name') {
            const grp = this.state.attRules.groups.find(g => g.id === this.state.attRules.selectedGroupId);
            if (grp) grp.name = value;
        }
    }

    async updateGeneralField(key, value) {
        this.state.attRules[key] = value;
        await this._persistRuleField(RULE_FIELD_MAP[key], value);
    }
    onGeneralFieldChange(ev) {
        this.updateGeneralField(ev.target.dataset.field, ev.target.value);
    }
    onManualDeductionDateChange(ev) {
        this.updateGeneralField('manualDeductionDate', parseInt(ev.target.value, 10) || 31);
    }
    onMaxBreaksCountChange(ev) {
        this.updateGeneralField('maxBreaksCount', parseInt(ev.target.value, 10) || 1);
    }

    // ── Rules tab: time-picker popover (In/Out Time + duration fields) ──
    pad2(n) {
        return String(n).padStart(2, '0');
    }

    _timePickerIsClockField(field) {
        return field === 'inTime' || field === 'outTime';
    }

    openTimePicker(field) {
        const raw = (this.state.attRules[field] || '').trim();
        if (this._timePickerIsClockField(field)) {
            const m = /^(\d{1,2}):(\d{2})\s*([AP]M)?$/i.exec(raw);
            this.state.attRules.timePickerHour = m ? (parseInt(m[1], 10) || 12) : 12;
            this.state.attRules.timePickerMinute = m ? (parseInt(m[2], 10) || 0) : 0;
            this.state.attRules.timePickerMeridiem = m && m[3] ? m[3].toUpperCase() : 'AM';
        } else {
            const m = /^(\d{1,2}):(\d{2})$/.exec(raw);
            this.state.attRules.timePickerHour = m ? (parseInt(m[1], 10) || 0) : 0;
            this.state.attRules.timePickerMinute = m ? (parseInt(m[2], 10) || 0) : 0;
            this.state.attRules.timePickerMeridiem = null;
        }
        this.state.attRules.timePickerField = field;
    }

    _applyTimePickerValue() {
        const field = this.state.attRules.timePickerField;
        if (!field) return;
        const hh = String(this.state.attRules.timePickerHour).padStart(2, '0');
        const mm = String(this.state.attRules.timePickerMinute).padStart(2, '0');
        const value = this._timePickerIsClockField(field)
            ? `${hh}:${mm} ${this.state.attRules.timePickerMeridiem}`
            : `${hh}:${mm}`;
        this.updateGeneralField(field, value);
    }

    incTimePickerHour(delta) {
        const isClock = this._timePickerIsClockField(this.state.attRules.timePickerField);
        const min = isClock ? 1 : 0;
        const max = isClock ? 12 : 23;
        let h = this.state.attRules.timePickerHour + delta;
        if (h > max) h = min;
        if (h < min) h = max;
        this.state.attRules.timePickerHour = h;
        this._applyTimePickerValue();
    }

    incTimePickerMinute(delta) {
        let mnt = this.state.attRules.timePickerMinute + delta;
        if (mnt > 59) mnt = 0;
        if (mnt < 0) mnt = 59;
        this.state.attRules.timePickerMinute = mnt;
        this._applyTimePickerValue();
    }

    toggleTimePickerMeridiem() {
        this.state.attRules.timePickerMeridiem = this.state.attRules.timePickerMeridiem === 'AM' ? 'PM' : 'AM';
        this._applyTimePickerValue();
    }

    startEditRuleName() {
        this.state.attRules.editingName = true;
    }

    async saveRuleName(ev) {
        const value = ev.target.value.trim() || 'New Rule';
        this.state.attRules.editingName = false;
        await this.updateGeneralField('name', value);
    }

    startEditRuleDescription() {
        this.state.attRules.editingDescription = true;
    }

    async saveRuleDescription() {
        this.state.attRules.editingDescription = false;
        await this.updateGeneralField('description', this.state.attRules.description);
    }

    async onSetDefaultRule() {
        if (!this.state.attRules.selectedGroupId) return;
        const res = await this.rpc('/kredily/attendance/rules/set_default', { rule_id: this.state.attRules.selectedGroupId });
        if (res.success) {
            this.state.attRules.groups.forEach(g => { g.isDefault = (g.id === this.state.attRules.selectedGroupId); });
            this.state.attRules.isDefault = true;
        }
    }

    toggleAutoDeduction(ev) {
        this.updateGeneralField('autoDeduction', ev.target.checked);
    }

    toggleAnomalyTracking(ev) {
        this.updateGeneralField('anomalyTracking', ev.target.checked);
    }

    _parseClockTimeToMinutes(value) {
        const m = /^(\d{1,2}):(\d{2})\s*([AP]M)?$/i.exec((value || '').trim());
        if (!m) return null;
        let h = parseInt(m[1], 10) % 12;
        const mins = parseInt(m[2], 10) || 0;
        if ((m[3] || '').toUpperCase() === 'PM') h += 12;
        return h * 60 + mins;
    }

    toggleRulesField(key) {
        const newVal = !this.state.attRules[key];
        if (key === 'shift24HoursEnabled' && newVal) {
            const inMin = this._parseClockTimeToMinutes(this.state.attRules.inTime);
            const outMin = this._parseClockTimeToMinutes(this.state.attRules.outTime);
            if (inMin !== null && outMin !== null) {
                const duration = ((outMin - inMin) + 1440) % 1440 || 1440;
                if (duration < 720) {
                    this.state.attRules.rulesErrorMessage = 'For 24 Hours Shift, the difference between In Time and Out Time should be at least 12 hours.';
                    return;
                }
            }
        }
        this.state.attRules[key] = newVal;
        if (RULE_GENERAL_TOGGLE_KEYS.includes(key)) {
            // General-tab anomaly toggles persist immediately.
            this._persistRuleField(RULE_FIELD_MAP[key], newVal);
        }
        // Advanced-tab toggles are batched and only persisted via the explicit SAVE button.
    }

    closeRulesErrorModal() {
        this.state.attRules.rulesErrorMessage = '';
    }

    setClockDevice(device) {
        this.state.attRules.clockDevice = device;
    }

    setOvertimeBasis(basis) {
        this.state.attRules.overtimeBasis = basis;
    }

    onOvertimeMinWorkHoursChange(ev) {
        this.state.attRules.overtimeMinWorkHours = parseFloat(ev.target.value) || 0;
    }

    onPenaltyFieldChange(ev) {
        const field = ev.target.dataset.field;
        this.state.attRules[field] = ev.target.type === 'number' ? (parseInt(ev.target.value, 10) || 0) : ev.target.value;
    }

    removePenaltyDeduction(panelPrefix, code) {
        const key = panelPrefix + 'Deduction';
        this.state.attRules[key] = this.state.attRules[key].filter(c => c !== code);
    }

    setOvertimeBreakImpact(val) {
        this.state.attRules.overtimeBreakImpact = val;
    }

    toggleOvertimeRoundUpDrop() {
        this.state.attRules.overtimeRoundUpDropOpen = !this.state.attRules.overtimeRoundUpDropOpen;
        this.state.attRules.overtimeIgnoreTillDropOpen = false;
    }

    setOvertimeRoundUpFrom(v) {
        this.state.attRules.overtimeRoundUpFrom = v;
        this.state.attRules.overtimeRoundUpDropOpen = false;
    }

    toggleOvertimeIgnoreTillDrop() {
        this.state.attRules.overtimeIgnoreTillDropOpen = !this.state.attRules.overtimeIgnoreTillDropOpen;
        this.state.attRules.overtimeRoundUpDropOpen = false;
    }

    setOvertimeIgnoreUpTill(v) {
        this.state.attRules.overtimeIgnoreUpTill = v;
        this.state.attRules.overtimeIgnoreTillDropOpen = false;
    }

    onSelectGeoLocation(ev) {
        this.state.attRules.selectedLocationId = ev.target.value ? parseInt(ev.target.value, 10) : '';
    }

    async onAddGeoLocation() {
        const name = prompt('Enter new location name:');
        if (!name) return;
        const coords = prompt('Enter the office coordinates as "latitude, longitude" (e.g. 28.6139, 77.2090).\nClock-in is restricted to the radius around this point:');
        if (!coords) return;
        const [latitude, longitude] = coords.split(',').map((v) => parseFloat(v));
        if (Number.isNaN(latitude) || Number.isNaN(longitude)) {
            alert('Please enter valid coordinates, e.g. 28.6139, 77.2090');
            return;
        }
        const res = await this.rpc('/kredily/attendance/geo/create', { name, latitude, longitude });
        if (res.success) {
            this.state.attRules.geoLocations.push(res.location);
            this.state.attRules.selectedLocationId = res.location.id;
        } else {
            alert(res.error || 'Failed to add location.');
        }
    }

    onRadiusSliderChange(ev) {
        this.state.attRules.attendanceRadius = parseInt(ev.target.value, 10);
    }

    setMapType(type) {
        this.state.attRules.mapType = type;
    }

    get geoMapSrc() {
        const loc = this.state.attRules.geoLocations.find(l => l.id === this.state.attRules.selectedLocationId);
        const query = encodeURIComponent(loc ? loc.name : 'UB City, Bangalore');
        const t = this.state.attRules.mapType === 'satellite' ? '&t=k' : '';
        return `https://maps.google.com/maps?q=${query}&z=16${t}&output=embed`;
    }

    async onCancelAdvancedRules() {
        if (this.state.attRules.selectedGroupId) {
            await this.selectRuleGroup(this.state.attRules.selectedGroupId);
        }
        this.setRulesDetailTab('general');
    }

    async onSaveAdvancedRules() {
        if (!this.state.attRules.selectedGroupId) return;
        const r = this.state.attRules;
        const vals = {
            clock_device: r.clockDevice,
            overtime_enabled: r.overtimeEnabled,
            overtime_approval_enabled: r.overtimeApprovalEnabled,
            overtime_basis: r.overtimeBasis,
            overtime_min_work_hours: r.overtimeMinWorkHours,
            overtime_before_shift_enabled: r.overtimeBeforeShiftEnabled,
            overtime_after_shift_enabled: r.overtimeAfterShiftEnabled,
            overtime_break_impact: r.overtimeBreakImpact,
            overtime_round_up_from: r.overtimeRoundUpFrom,
            overtime_ignore_up_till: r.overtimeIgnoreUpTill,
            shift_24_hours_enabled: r.shift24HoursEnabled,
            web_clock_enabled: r.webClockEnabled,
            live_gps_tracking_enabled: r.liveGpsTrackingEnabled,
            ip_restriction_enabled: r.ipRestrictionEnabled,
            allowed_ips: r.allowedIps,
            kredeye_enabled: r.kredEyeEnabled,
            auto_clock_in_out_enabled: r.autoClockInOutEnabled,
            selfie_attendance_enabled: r.selfieAttendanceEnabled,
            geo_fencing_enabled: r.geoFencingEnabled,
            geo_location_id: r.selectedLocationId || false,
            attendance_radius: r.attendanceRadius,
            map_type: r.mapType,
            comp_off_enabled: r.compOffEnabled,
            comp_off_auto_approve_enabled: r.compOffAutoApproveEnabled,
            simple_punches_enabled: r.simplePunchesEnabled,
            penalty_rules_enabled: r.penaltyRulesEnabled,
            pen_in_time_enabled: r.penaltyInTimeEnabled,
            pen_in_time_hourly_enabled: r.penaltyInTimeHourlyEnabled,
            pen_in_time_allowed: r.penaltyInTimeAllowed,
            pen_in_time_interval: r.penaltyInTimeInterval,
            pen_in_time_penalty: r.penaltyInTimePenalty,
            pen_in_time_deduction: (r.penaltyInTimeDeduction || []).join(','),
            pen_out_time_enabled: r.penaltyOutTimeEnabled,
            pen_out_time_hourly_enabled: r.penaltyOutTimeHourlyEnabled,
            pen_out_time_allowed: r.penaltyOutTimeAllowed,
            pen_out_time_interval: r.penaltyOutTimeInterval,
            pen_out_time_penalty: r.penaltyOutTimePenalty,
            pen_out_time_deduction: (r.penaltyOutTimeDeduction || []).join(','),
            pen_work_duration_enabled: r.penaltyWorkDurationEnabled,
            pen_work_duration_hourly_enabled: r.penaltyWorkDurationHourlyEnabled,
            pen_work_duration_half_day_based_enabled: r.penaltyWorkDurationHalfDayBasedEnabled,
            pen_work_duration_allowed: r.penaltyWorkDurationAllowed,
            pen_work_duration_interval: r.penaltyWorkDurationInterval,
            pen_work_duration_penalty: r.penaltyWorkDurationPenalty,
            pen_work_duration_deduction: (r.penaltyWorkDurationDeduction || []).join(','),
        };
        const res = await this.rpc('/kredily/attendance/rules/update', { rule_id: r.selectedGroupId, vals });
        if (res.success) {
            alert('Advanced attendance rules saved.');
        } else {
            alert(res.error || 'Failed to save advanced rules.');
        }
    }

    async onCancelGeneralRules() {
        this.state.attRules.editingName = false;
        this.state.attRules.editingDescription = false;
        if (this.state.attRules.selectedGroupId) {
            await this.selectRuleGroup(this.state.attRules.selectedGroupId);
        }
    }

    async onSaveGeneralRules() {
        if (!this.state.attRules.selectedGroupId) return;
        alert('General attendance rules saved.');
    }

    async loadAttSettings() {
        try {
            const res = await this.rpc('/kredily/attendance/settings/get', {});
            Object.assign(this.state.attSettings, res.settings || {});
        } catch (e) {
            console.error('Attendance settings load error:', e);
        }
    }

    async saveAttSettings() {
        try {
            const res = await this.rpc('/kredily/attendance/settings/save', { vals: { ...this.state.attSettings } });
            if (!res.success) {
                alert(res.error || 'Could not save attendance settings.');
                await this.loadAttSettings();
            }
        } catch (e) {
            console.error('Attendance settings save error:', e);
            alert('Could not save attendance settings.');
            await this.loadAttSettings();
        }
    }

    toggleAttSetting(key) {
        this.state.attSettings[key] = !this.state.attSettings[key];
        this.saveAttSettings();
    }
    onEditAttCycleFrom() {
        const val = prompt('Attendance cycle start day (1-31):', this.state.attSettings.cycleFrom);
        const num = parseInt(val, 10);
        if (num >= 1 && num <= 31) {
            this.state.attSettings.cycleFrom = num;
            this.saveAttSettings();
        }
    }
    onDownloadBiometricPackage(name) {
        alert(`${name} package isn't available in this preview environment yet.`);
    }
    onBackdatedARDaysChange(ev) {
        this.state.attSettings.backdatedARDays = ev.target.value;
        this.saveAttSettings();
    }
    onArPerMonthLimitChange(ev) {
        this.state.attSettings.arPerMonthLimit = ev.target.value;
        this.saveAttSettings();
    }

    openAttCycleEdit() {
        this.state.attCycleEditMode = true;
    }

    closeAttCycleEdit() {
        this.state.attCycleEditMode = false;
        this.state.attCycleDayDropOpen = false;
    }

    toggleAttCycleDayDrop() {
        this.state.attCycleDayDropOpen = !this.state.attCycleDayDropOpen;
    }

    setAttCycleDay(day) {
        this.state.attSettings.cycleFrom = day;
        this.state.attCycleDayDropOpen = false;
    }

    async saveAttCycle() {
        this.state.attCycleEditMode = false;
        await this.saveAttSettings();
    }

    async runPenaltyDeduction() {
        this.state.attCyclePenaltyRunning = true;
        try {
            const res = await this.rpc('/kredily/attendance/run_nightly', {});
            if (res.success) {
                this.state.penaltyLogs.allRows = [];
                await this.loadPenaltyLogs();
                alert('Attendance processing completed. Penalties are listed under Logs > Penalty Logs.');
            } else {
                alert(res.error || 'Could not run attendance processing.');
            }
        } catch (e) {
            console.error('Attendance processing error:', e);
            alert('Could not run attendance processing.');
        } finally {
            this.state.attCyclePenaltyRunning = false;
        }
    }

    toggleLeaveSetting(key) {
        this.state.leaveSettings[key] = !this.state.leaveSettings[key];
    }

    get filteredAuditRecords() {
        const q = (this.state.auditSearch || '').toLowerCase();
        if (!q) return this.state.auditRecords;
        return this.state.auditRecords.filter(r =>
            r.requestType.toLowerCase().includes(q) ||
            r.actionedBy.toLowerCase().includes(q)
        );
    }

    onAuditSearch(ev) { this.state.auditSearch = ev.target.value; }

    setStatSubTab(tab) { this.state.statSubTab = tab; if (tab === 'form16') this.loadForm16(); if (tab === 'form24q') this.loadF24q(); }
    setF24qTab(tab) { this.state.f24qTab = tab; }
    setF24qQuarter(id) { this.state.f24qActiveQuarter = id; }
    setF24qChallanQuarter(id) { this.state.f24qChallanQuarter = id; }

    get f24qQuarters() { return this.state.f24qData; }
    async loadF24q() {
        try {
            const res = await this.rpc('/kredily/f24q/overview', { fy: this.state.financialYear });
            if (res && res.success) this.state.f24qData = res.data;
        } catch (e) { console.error('F24Q load error:', e); }
    }
    get challanRows() {
        const q = this.state.f24qData.find(x => x.id === this.state.f24qChallanQuarter);
        return q ? q.months.flatMap(m => m.challans) : [];
    }
    async deleteChallan(id) {
        await this.rpc('/kredily/f24q/challan/delete', { challan_id: id });
        await this.loadF24q();
    }

    exportChallan() {
        const quarter = this.state.f24qTab === 'challan'
            ? this.state.f24qChallanQuarter
            : this.state.f24qActiveQuarter;
        const p = new URLSearchParams({ quarter, financial_year: this.state.financialYear });
        window.location.href = `/kredily/challan/export?${p.toString()}`;
    }
    saveF24qSettings() { /* state already bound via t-model */ }
    cancelF24qSettings() {
        this.state.f24qSettings = {
            typeOfEmployer: '', statusOfEmployer: '',
            tanOfEmployer: '', panOfEmployer: '', nameOfEmployer: '',
            branchOfEmployer: '', empFlatNo: '', empPremises: '',
            empRoad: '', empArea: '', empTown: '', empState: '',
            empPin: '', empEmail: '', empStdCode: '', empTelephone: '',
            empAddressChanged: false,
            respName: '', respDesignation: '', respFlatNo: '',
            respPremises: '', respRoad: '', respArea: '', respTown: '',
            respState: '', respPin: '', respEmail: '', respStdCode: '',
            respTelephone: '', respMobile: '', respPan: '',
            respAddressChanged: false,
        };
    }
    openF16AdminEdit() { this.state.f16adminEditMode = true; }
    saveF16Admin() { this.state.f16adminEditMode = false; }
    cancelF16Admin() {
        this.state.f16admin = { name: '', designation: '', fatherName: '', location: '', tdsAddress: '', signingDate: '', generatedDate: '' };
        this.state.f16adminEditMode = false;
    }
    openAddChallan() { this.state.showAddChallan = true; }
    closeAddChallan() { this.state.showAddChallan = false; }
    async saveAddChallan() {
        try {
            const res = await this.rpc('/kredily/f24q/challan/add', { vals: { ...this.state.challan } });
            if (!res || !res.success) { window.alert((res && res.error) || 'Could not save challan.'); return; }
            this.state.showAddChallan = false;
            await this.loadF24q();
        } catch (e) { console.error(e); }
    }

    get wzHeaderDateTime() {
        const now = new Date();
        const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
        let h = now.getHours();
        const ampm = h >= 12 ? 'PM' : 'AM';
        h = h % 12 || 12;
        const m = String(now.getMinutes()).padStart(2, '0');
        return `${now.getDate()} ${months[now.getMonth()]}, ${now.getFullYear()}  ${h}:${m} ${ampm}`;
    }

    get isSetupWizardFullscreen() {
        return this.state.activeApp === 'payroll'
            && this.state.activeMainTab === 'setup'
            && this.state.activeSetupTab === 'ai_wizard';
    }

    get f24qMonthRows() {
        const q = this.state.f24qData.find(x => x.id === this.state.f24qActiveQuarter);
        return q ? q.months : [];
    }
    setForm16Tab(tab) { this.state.form16InnerTab = tab; }
    onFYChange(ev) { this.state.financialYear = ev.target.value; this.loadForm16(); this.loadF24q(); }
    onForm16Search(ev) { this.state.form16Search = ev.target.value; }
    triggerPartA() { this.__owl__.refs.filePartA.click(); }
    triggerPartB() { this.__owl__.refs.filePartB.click(); }
    onUploadPartA(ev) {
        const file = ev.target.files[0];
        if (file) this.state.partAFileName = file.name;
    }
    onUploadPartB(ev) {
        const file = ev.target.files[0];
        if (file) this.state.partBFileName = file.name;
    }

    get filteredForm16Records() {
        const q = (this.state.form16Search || '').toLowerCase();
        const recs = this.state.form16Rows || [];
        if (!q) return recs;
        return recs.filter(r =>
            (r.employeeName || '').toLowerCase().includes(q) ||
            (r.panNo || '').toLowerCase().includes(q)
        );
    }

    auditDownloadUrl(rec) {
        const p = new URLSearchParams({
            request_type: rec.requestType,
            actioned_by: rec.actionedBy,
            schedule_on: rec.scheduleOn,
        });
        return `/kredily/audit/download?${p.toString()}`;
    }

    // Advanced Settings methods
    setAdvTab(tab) {
        this.state.activeAdvTab = tab;
        if (tab === 'component') {
            if (this.state.activeCompTab === 'recurring') this.loadRecurringComponents();
            if (this.state.activeCompTab === 'variable')  this.loadVariableComponents();
        }
        if (tab === 'payout') this.loadPayoutEmployees();
        if (tab === 'bank') this.loadBank();
        if (tab === 'pt') this.loadPtConfig();
    }

    async loadPayoutEmployees() {
        this.state.payoutEmpLoading = true;
        try {
            const res = await this.rpc('/kredily/payout_settings/employees', { search: this.state.payoutEmpSearch });
            this.state.payoutEmpList = res || [];
        } catch(e) { console.error(e); }
        this.state.payoutEmpLoading = false;
    }

    get payoutEmpFiltered() {
        const s = this.state.payoutEmpSearch.toLowerCase();
        return s ? this.state.payoutEmpList.filter(e => e.name.toLowerCase().includes(s)) : this.state.payoutEmpList;
    }

    get payoutEmpPageCount() {
        return Math.max(1, Math.ceil(this.payoutEmpFiltered.length / this.state.payoutEmpPerPage));
    }

    get payoutEmpPageList() {
        const start = (this.state.payoutEmpPage - 1) * this.state.payoutEmpPerPage;
        return this.payoutEmpFiltered.slice(start, start + this.state.payoutEmpPerPage);
    }

    get payoutPageNumbers() {
        const total = this.payoutEmpPageCount;
        return Array.from({ length: total }, (_, i) => i + 1);
    }

    get payoutShowingLabel() {
        const total = this.payoutEmpFiltered.length;
        if (!total) return 'Showing 0–0 of 0';
        const start = (this.state.payoutEmpPage - 1) * this.state.payoutEmpPerPage + 1;
        const end = Math.min(start + this.state.payoutEmpPerPage - 1, total);
        return `Showing ${start}–${end} of ${total}`;
    }

    setPayoutPage(p) {
        if (p >= 1 && p <= this.payoutEmpPageCount) this.state.payoutEmpPage = p;
    }

    exportPayoutBank() {
        const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
        const header = ['Employee', 'Payment Mode', 'Bank', 'City', 'Branch', 'IFSC', 'Account'];
        const lines = [header.map(esc).join(',')];
        for (const e of this.payoutEmpFiltered) {
            lines.push([
                e.name, e.payment_mode, e.bank_name, e.city, e.branch_name, e.ifsc_code, e.account_number,
            ].map(esc).join(','));
        }
        const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'employee_bank_accounts.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(a.href);
    }

    onPayoutSearch(ev) {
        this.state.payoutEmpSearch = ev.target.value;
        this.state.payoutEmpPage = 1;
    }

    togglePayoutEmpCheck(id) {
        const idx = this.state.payoutEmpSelected.indexOf(id);
        if (idx === -1) this.state.payoutEmpSelected.push(id);
        else this.state.payoutEmpSelected.splice(idx, 1);
    }

    togglePayoutAllCheck() {
        this.state.payoutEmpAllChecked = !this.state.payoutEmpAllChecked;
        this.state.payoutEmpSelected = this.state.payoutEmpAllChecked ? this.payoutEmpPageList.map(e => e.id) : [];
    }

    openPayoutEditModal(emp) {
        this.state.payoutEditEmp = emp;
        this.state.payoutEditForm = {
            city: emp.city || '',
            branch_name: emp.branch_name || '',
            ifsc_code: emp.ifsc_code || '',
            account_number: emp.account_number || '',
            payment_mode: emp.payment_mode || 'Bank Transfer',
            bank_name: emp.bank_name || '',
            account_holder: emp.account_holder || emp.name || '',
            effective_date: emp.effective_date || this._todayIso(),
        };
        this.state.showPayoutEditModal = true;
    }

    closePayoutEditModal() { this.state.showPayoutEditModal = false; }

    async savePayoutEdit() {
        if (!this.state.payoutEditEmp) return;
        if (!this.state.payoutEditForm.effective_date) {
            this.state.asPopup = { type: 'error', title: 'Error', message: 'Select an effective date.' };
            return;
        }
        try {
            await this.rpc('/kredily/payout_settings/update', {
                emp_id: this.state.payoutEditEmp.id,
                vals: this.state.payoutEditForm,
            });
            Object.assign(this.state.payoutEditEmp, this.state.payoutEditForm);
        } catch(e) { console.error(e); }
        this.state.showPayoutEditModal = false;
    }
    setPayTab(tab) { this.state.activePayTab = tab; this.state.payDropOpen = null; }
    togglePayDrop(key) {
        this.state.payDropOpen = this.state.payDropOpen === key ? null : key;
        this.state.paySettingsDirty = true;
    }
    setPayDrop(field, val) {
        this.state[field] = val;
        this.state.payDropOpen = null;
        this.state.paySettingsDirty = true;
    }
    togglePayroll() { this.state.payrollEnabled = !this.state.payrollEnabled; }
    async setPFESITab(tab) {
        this.state.activePFESITab = tab;
        if (tab === 'overview') await this.loadPFESIOverview();
    }
    async loadPFESIOverview() {
        try {
            const res = await this.rpc('/kredily/pf_esi_overview/list', {});
            this.state.overviewEmployees = res.rows || [];
        } catch (e) { console.error('PF & ESI overview load error', e); }
    }
    async setPTTab(tab) {
        this.state.activePTTab = tab;
        if (tab === 'overview') await this.loadPTOverview();
    }
    async loadPTOverview() {
        try {
            const res = await this.rpc('/kredily/pt_overview/list', {});
            this.state.ptOverviewEmployees = res.rows || [];
        } catch (e) { console.error('PT overview load error', e); }
    }
    setCompTab(tab) {
        this.state.activeCompTab = tab;
        if (tab === 'recurring') this.loadRecurringComponents();
        if (tab === 'variable')  this.loadVariableComponents();
        if (tab === 'adhoc')     this.loadAdhocComponents();
    }
    onBaseFormulaInput(comp, ev) {
        comp.formula = ev.target.value;
    }
    toggleBaseCardEdit() {
        this._baseComponentsSnapshot = this.state.baseComponents.map(c => ({ id: c.id, formula: c.formula }));
        this.state.baseCardEditMode = true;
    }
    cancelBaseCardEdit() {
        if (this._baseComponentsSnapshot) {
            for (const snap of this._baseComponentsSnapshot) {
                const comp = this.state.baseComponents.find(c => c.id === snap.id);
                if (comp) comp.formula = snap.formula;
            }
        }
        this.state.baseCardEditMode = false;
    }
    async saveBaseCardEdit() {
        const basic = this.state.baseComponents.find(c => c.name === 'Basic');
        const raw = String((basic && basic.formula) || '').toLowerCase().replace(/\s+/g, '').replace('ctc*', '').replace('*ctc', '');
        let pct = parseFloat(raw);
        if (isNaN(pct)) { alert('Enter Basic as a percentage of CTC, for example CTC * 0.45 or 45%.'); return; }
        if (!raw.includes('%') && pct <= 1) pct *= 100;
        try {
            const res = await this.rpc('/kredily/setup/payroll_settings/save', { vals: { basic_pct: pct } });
            if (basic && res && res.basic_pct) basic.formula = 'CTC * ' + (+(res.basic_pct / 100).toFixed(4));
            this.state.baseCardEditMode = false;
        } catch (e) {
            alert((e && e.data && e.data.message) || 'Could not save: Basic must be between 10% and 100% of CTC.');
        }
    }
    cancelPTSettings() { this.state.ptSettingsDirty = false; this.loadPayrollSettings(); }
    async savePTSettings() {
        try {
            await this.rpc('/kredily/setup/payroll_settings/save', {
                vals: {
                    has_pt: this.state.ptEnabled,
                    pt_effective_date: this.state.ptEffDate || false,
                    allow_pt_state_override: this.state.ptStateOverride,
                    pt_all_states: this.state.ptAllStates,
                },
            });
            this.state.setupSettings.hasPT = this.state.ptEnabled;
            this.state.ptSettingsDirty = false;
            await this.loadPTOverview();
        } catch (e) { console.error('PT settings save error:', e); }
    }
    toggleDeclCardEdit() {
        this._declSnapshot = {
            declarationWindowEnabled: this.state.declarationWindowEnabled,
            declMonthlyYearly: this.state.declMonthlyYearly,
            declMonthFrom: this.state.declMonthFrom,
            declMonthTo: this.state.declMonthTo,
            declCutoffMonth: this.state.declCutoffMonth,
            declCutoffDay: this.state.declCutoffDay,
            declYearlyFrom: this.state.declYearlyFrom,
            declYearlyTo: this.state.declYearlyTo,
            declApplyAll: this.state.declApplyAll,
            declSelectedEmpIds: this.state.declSelectedEmpIds.slice(),
            dontConsiderHraDefault: this.state.dontConsiderHraDefault,
            oneTimePaymentTaxable: this.state.oneTimePaymentTaxable,
            mandatoryProofSubmission: this.state.mandatoryProofSubmission,
        };
        this.state.declEditing = true;
    }
    cancelDeclSettings() {
        if (this._declSnapshot) Object.assign(this.state, this._declSnapshot);
        this.state.declEditing = false;
    }
    async saveDeclSettings() {
        try {
            await this.rpc('/kredily/setup/payroll_settings/save', {
                vals: {
                    decl_window_enabled: this.state.declarationWindowEnabled,
                    decl_window_type: this.state.declMonthlyYearly,
                    decl_month_from: this.state.declMonthFrom,
                    decl_month_to: this.state.declMonthTo,
                    decl_cutoff_month: this.state.declCutoffMonth,
                    decl_cutoff_day: this.state.declCutoffDay,
                    decl_yearly_from: this.state.declYearlyFrom,
                    decl_yearly_to: this.state.declYearlyTo,
                    decl_apply_all: this.state.declApplyAll,
                    decl_employee_ids: this.state.declSelectedEmpIds,
                    dont_consider_hra_default: this.state.dontConsiderHraDefault,
                    one_time_payment_taxable: this.state.oneTimePaymentTaxable,
                    mandatory_proof_submission: this.state.mandatoryProofSubmission,
                },
            });
            this.state.declEditing = false;
        } catch (e) {
            console.error('Declaration settings save error:', e);
        }
    }
    // ── Payslip format ──
    async setPayslipDefault() {
        const fmt = String(this.state.payslipActiveFormat);
        try {
            const res = await this.rpc('/kredily/setup/payroll_settings/save', { vals: { payslip_format: fmt } });
            this.state.payslipDefaultFormat = (res && res.payslip_format) || fmt;
        } catch (e) { console.error('Payslip format save error:', e); }
    }

    // ── Professional Tax: states, slabs, per-employee edit ──
    async loadPtConfig() {
        try {
            const r = await this.rpc('/kredily/pt/config', { state: this.state.ptSlabState || '' });
            this.state.ptStateList = r.states || [];
            this.state.ptSlabs = r.slabs || [];
        } catch (e) { console.error('PT config load error:', e); }
    }
    togglePtAllStatesP2() {
        if (this.state.ptCardEditMode) this.state.ptAllStates = !this.state.ptAllStates;
    }
    togglePtStateChip(name) {
        if (!this.state.ptCardEditMode) return;
        const i = this.state.ptStatesSel.indexOf(name);
        if (i === -1) this.state.ptStatesSel.push(name);
        else this.state.ptStatesSel.splice(i, 1);
    }
    async onPtSlabStateChange(ev) {
        this.state.ptSlabState = ev.target.value;
        this.state.ptSlabMsg = '';
        await this.loadPtConfig();
    }
    async savePtSlab(sl) {
        try {
            const r = await this.rpc('/kredily/pt/slab_update', {
                slab_id: sl.id, amount: sl.amount, feb_amount: sl.feb_amount || 0 });
            this.state.ptSlabMsg = r && r.success ? '' : ((r && r.error) || 'Could not save the slab.');
            if (r && r.success) await this.loadPTOverview();
        } catch (e) { this.state.ptSlabMsg = 'Could not save the slab.'; }
    }
    openPtEmpEdit(emp) {
        this.state.ptEmpEdit = {
            id: emp.id, name: emp.name, applicable: emp.ptEmployeeFlag !== false,
            state: emp.ptStateOverride || '', error: '',
        };
    }
    closePtEmpEdit() { this.state.ptEmpEdit = null; }
    async savePtEmpEdit() {
        const e = this.state.ptEmpEdit;
        if (!e) return;
        try {
            const r = await this.rpc('/kredily/pt_overview/update', {
                employee_id: e.id, applicable: e.applicable, state: e.state });
            if (!r || !r.success) { e.error = (r && r.error) || 'Could not save.'; return; }
            this.state.ptEmpEdit = null;
            await this.loadPTOverview();
        } catch (err) { e.error = 'Could not save.'; }
    }

    // ── Bank Integration ──
    async loadBank() {
        try {
            this.state.bank = await this.rpc('/kredily/bank/config', {});
            await this.loadBankStatement();
        } catch (e) { console.error('Bank config load error:', e); }
    }
    async loadBankStatement() {
        try {
            const r = await this.rpc('/kredily/bank/statement', {
                provider: 'kredpay', search: this._bankSearch || '', limit: 50, offset: 0 });
            this.state.bankStmt = { rows: r.rows || [], total: r.total || 0 };
            if (this.state.bank.kredpay) this.state.bank.kredpay.balance = r.balance;
        } catch (e) { console.error('Bank statement load error:', e); }
    }
    setBankTab(tab) {
        this.state.bankActiveTab = tab;
        this.state.bankError = '';
        this.state.bankEditing = '';
    }
    editBank(provider) {
        this.state.bankError = '';
        this.state.bankEditing = provider;
        this.state.bankForm = Object.assign({}, this.state.bank[provider]);
    }
    cancelBankEdit() { this.state.bankEditing = ''; this.state.bankError = ''; }
    _bankApply(res, provider) {
        if (res && res.success) {
            this.state.bank[provider] = res.data;
            this.state.bankError = '';
            return true;
        }
        this.state.bankError = (res && res.error) || 'Request failed.';
        return false;
    }
    async saveBank(provider) {
        const keys = provider === 'kredpay'
            ? ['admin_name', 'admin_email', 'admin_phone']
            : ['corp_id', 'user_id_code', 'account_title', 'account_no', 'ifsc'];
        const vals = {};
        for (const k of keys) vals[k] = this.state.bankForm[k] || '';
        try {
            const res = await this.rpc('/kredily/bank/save', { provider, vals });
            if (this._bankApply(res, provider)) this.state.bankEditing = '';
        } catch (e) { this.state.bankError = 'Could not save.'; }
    }
    async toggleBankEnabled(provider) {
        try {
            const res = await this.rpc('/kredily/bank/enable', {
                provider, enabled: !this.state.bank[provider].enabled });
            this._bankApply(res, provider);
        } catch (e) { this.state.bankError = 'Could not update.'; }
    }
    async refreshBank(provider) {
        try {
            this._bankApply(await this.rpc('/kredily/bank/refresh', { provider }), provider);
            if (provider === 'kredpay') await this.loadBankStatement();
        } catch (e) { this.state.bankError = 'Could not refresh.'; }
    }
    async addBankFunds() {
        try {
            const res = await this.rpc('/kredily/bank/add_funds', { amount: this.state.bankFundsAmount });
            if (this._bankApply(res, 'kredpay')) {
                this.state.bankFundsAmount = '';
                await this.loadBankStatement();
            }
        } catch (e) { this.state.bankError = 'Could not add funds.'; }
    }
    onBankStmtSearch(ev) {
        this._bankSearch = ev.target.value;
        clearTimeout(this._bankSearchTimer);
        this._bankSearchTimer = setTimeout(() => this.loadBankStatement(), 250);
    }
    exportBankStatement() {
        const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const lines = [['Date', 'Description', 'Type', 'Credit', 'Debit'],
            ...this.state.bankStmt.rows.map(r => [r.date, r.description, r.type, r.credit, r.debit])];
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([lines.map(l => l.map(q).join(',')).join('\n')], { type: 'text/csv' }));
        a.download = 'kredpay_statement.csv';
        a.click();
        URL.revokeObjectURL(a.href);
    }

    // ── My Pay > Declarations ──
    async loadMyPayDecl() {
        try {
            const d = await this.rpc('/kredily/my_pay/declaration', {});
            this.state.myPay.decl = d && d.found ? d : null;
            if (this.state.myPay.decl) {
                this.state.myPay.scheme = d.regime === 'old' ? 'Old Tax Scheme' : 'New Tax Scheme';
                this.state.myPay.declForm = {};
                for (const sec of d.sections) this.state.myPay.declForm[sec.key] = sec.amount;
                this.state.myPay.declMsg = '';
            }
        } catch (e) { console.error('Declaration load error:', e); }
    }
    async saveMyPayDecl() {
        const m = this.state.myPay;
        try {
            const res = await this.rpc('/kredily/my_pay/declaration/save', {
                regime: m.scheme === 'Old Tax Scheme' ? 'old' : 'new', items: m.declForm });
            if (res && res.success) {
                m.decl = Object.assign({ found: true }, res.data);
                m.declMsg = 'Declaration submitted.';
            } else {
                m.declMsg = (res && res.error) || 'Could not submit the declaration.';
            }
        } catch (e) { m.declMsg = 'Could not submit the declaration.'; }
    }
    onMyPayDeclInput(key, ev) { this.state.myPay.declForm[key] = ev.target.value; }

    // ── Form 16 ──
    async loadForm16() {
        try {
            this.state.form16Rows = await this.rpc('/kredily/form16/list', { fy: this.state.financialYear, search: '' });
        } catch (e) { console.error('Form 16 list error:', e); }
    }
    async _form16Action(route, doneText) {
        this.state.form16Busy = true;
        this.state.form16Msg = '';
        try {
            const res = await this.rpc(route, { fy: this.state.financialYear });
            this.state.form16Msg = res && res.success ? doneText(res.data) : ((res && res.error) || 'Request failed.');
            await this.loadForm16();
        } catch (e) { this.state.form16Msg = 'Request failed.'; }
        this.state.form16Busy = false;
    }
    generateForm16() { return this._form16Action('/kredily/form16/generate', (d) => `Generated Form 16 for ${d.generated} employee(s).`); }
    releaseForm16() { return this._form16Action('/kredily/form16/release', (d) => `Released ${d.released} Form 16(s) to employees.`); }
    async loadMyForm16() {
        try { this.state.myPay.form16 = await this.rpc('/kredily/my_pay/form16', {}); } catch (e) { console.error(e); }
    }

    // ── Bulk imports (PT / Payout bank details) ──
    pickAndImport(kind) {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.csv,.xlsx';
        input.onchange = async () => {
            const file = input.files && input.files[0];
            if (!file) return;
            const fd = new FormData();
            fd.append('file', file);
            try {
                const res = await fetch(`/kredily/import/${kind}`, { method: 'POST', body: fd, credentials: 'same-origin' });
                const r = await res.json();
                const issues = (r.errors || []);
                alert(`${r.updated || 0} row(s) updated.` + (issues.length ? `\n\n${issues.length} issue(s):\n` + issues.slice(0, 8).join('\n') : ''));
                if (kind === 'pt') await this.loadPTOverview(); else await this.loadPayoutEmployees();
            } catch (e) { alert('Import failed. Use a .csv or .xlsx file with a header row.'); }
        };
        input.click();
    }

    // ── Misc buttons ──
    dismissAiInsight() {
        this.state.aiInsightDismissed = true;
    }

    showPlanNote() { this.state.planNote = 'Your Enterprise plan is active (valid till 26/05/2027).'; }
    showCouponNote() { this.state.couponNote = 'No coupons are available for this account right now.'; }
    openFileManager() {
        this.closeMenuDrawer();
        this.action.doAction({
            type: 'ir.actions.act_window', name: 'File Manager', res_model: 'ir.attachment',
            views: [[false, 'kanban'], [false, 'list'], [false, 'form']], target: 'current',
        });
    }
    reviseSalaryFromDetail() {
        this.closePrEmployeeDetail();
        this.setP2Tab('people');
        this.setPplTab('revisions');
    }
    goReviseSalary() {
        this.setP2Tab('people');
        this.setPplTab('revisions');
    }
    async resendRulesReminder() {
        try {
            const res = await this.rpc('/kredily/attendance/rules/resend_reminder', {});
            alert(res && res.success ? `Reminder sent to ${res.count} employee(s).` : ((res && res.error) || 'Could not send reminders.'));
        } catch (e) { alert('Could not send reminders.'); }
    }
    openAttRegulariseFor(row) {
        this.state.attRequestForm = {
            attendance_date: row.iso || '', requested_in_time: '', requested_out_time: '', reason: '',
        };
        this.state.attRequestModalOpen = true;
    }
    async bulkRegularise() {
        const rows = this.state.attMonthlyLog.rows.filter(r => r.status === 'NA' && r.iso);
        if (!rows.length) { alert('There are no missing days to regularise in this range.'); return; }
        const reason = window.prompt(`Regularise ${rows.length} day(s) without attendance.\nReason:`, 'Missed punch');
        if (reason === null) return;
        let ok = 0;
        for (const r of rows) {
            try {
                const res = await this.rpc('/kredily/attendance/my_requests/add', {
                    vals: { attendance_date: r.iso, requested_in_time: '', requested_out_time: '', reason } });
                if (res && res.success) ok += 1;
            } catch (e) { /* keep going */ }
        }
        this.state.attRequests.loaded = false;
        alert(`${ok} of ${rows.length} regularisation request(s) submitted.`);
    }

    ordinal(n) {
        const s = ['th','st','nd','rd'];
        const v = n % 100;
        return n + (s[(v-20)%10] || s[v] || s[0]);
    }
    cancelPaySettings() {
        this.state.payCycleFrom = this.state.savedPayCycleFrom;
        this.state.leaveCycleFrom = this.state.savedLeaveCycleFrom;
        this.state.payoutDate = this.state.savedPayoutDate;
        this.state.dojCutOff = this.state.savedDojCutOff;
        this.state.decimalPayslip = this.state.savedDecimalPayslip;
        this.state.wageEsiOvertime = this.state.savedWageEsiOvertime;
        this.state.enableDA = this.state.savedEnableDA;
        this.state.advEffDate = this.state.savedAdvEffDate;
        this.state.paySettingsDirty = false;
        this.state.paySettingsError = '';
    }
    togglePayDay(d) {
        const idx = this.state.selectedPayDays.indexOf(d);
        if (idx === -1) this.state.selectedPayDays.push(d);
        else this.state.selectedPayDays.splice(idx, 1);
        this.state.payDaysDirty = true;
    }
    async savePaySettings() {
        if (!this.state.advEffDate) {
            this.state.paySettingsError = 'Select an effective date.';
            return;
        }
        try {
            await this.rpc('/kredily/setup/payroll_settings/save', {
                vals: {
                    payroll_effective_date: this.state.advEffDate || false,
                    pay_cycle_from: this.state.payCycleFrom,
                    leave_cycle_from: this.state.leaveCycleFrom,
                    payout_date: this.state.payoutDate,
                    doj_cutoff: this.state.dojCutOff,
                    decimal_payslip: this.state.decimalPayslip,
                    wage_esi_overtime: this.state.wageEsiOvertime,
                    enable_da: this.state.enableDA,
                },
            });
            this.state.savedAdvEffDate = this.state.advEffDate;
            this.state.savedPayCycleFrom = this.state.payCycleFrom;
            this.state.savedLeaveCycleFrom = this.state.leaveCycleFrom;
            this.state.savedPayoutDate = this.state.payoutDate;
            this.state.savedDojCutOff = this.state.dojCutOff;
            this.state.savedDecimalPayslip = this.state.decimalPayslip;
            this.state.savedWageEsiOvertime = this.state.wageEsiOvertime;
            this.state.savedEnableDA = this.state.enableDA;
            this.state.paySettingsError = '';
        } catch (e) {
            console.error('Error saving pay settings:', e);
            this.state.paySettingsError = 'Failed to save. Please try again.';
            return;
        }
        this.state.paySettingsDirty = false;
        this.state.showSuccessModal = true;
    }
    closeSuccessModal() { this.state.showSuccessModal = false; }
    cancelPayDays() {
        this.state.includeWeeklyOffs = this.state.savedIncludeWeeklyOffs;
        this.state.includeHolidays = this.state.savedIncludeHolidays;
        this.state.fixedPaydays = this.state.savedFixedPaydays;
        this.state.fixedPaydayVal = this.state.savedFixedPaydayVal;
        this.state.payDaysEffDate = this.state.savedPayDaysEffDate;
        this.state.payDaysDirty = false;
    }
    async savePayDays() {
        if (!this.state.payDaysEffDate) {
            this.state.payDaysError = 'Select an effective date.';
            return;
        }
        try {
            await this.rpc('/kredily/setup/payroll_settings/save', {
                vals: {
                    pay_days_effective_date: this.state.payDaysEffDate || false,
                    include_weekly_offs: this.state.includeWeeklyOffs,
                    include_holidays: this.state.includeHolidays,
                    fixed_paydays: this.state.fixedPaydays,
                    fixed_payday_val: this.state.fixedPaydayVal,
                },
            });
            this.state.savedPayDaysEffDate = this.state.payDaysEffDate;
            this.state.savedIncludeWeeklyOffs = this.state.includeWeeklyOffs;
            this.state.savedIncludeHolidays = this.state.includeHolidays;
            this.state.savedFixedPaydays = this.state.fixedPaydays;
            this.state.savedFixedPaydayVal = this.state.fixedPaydayVal;
            this.state.payDaysError = '';
        } catch (e) {
            console.error('Error saving pay days settings:', e);
            this.state.payDaysError = 'Failed to save. Please try again.';
            return;
        }
        this.state.payDaysDirty = false;
    }
    cancelAccessControl() {
        this.state.showTaxProjection = this.state.savedShowTaxProjection;
        this.state.showTaxComputation = this.state.savedShowTaxComputation;
        this.state.accessControlEffDate = this.state.savedAccessControlEffDate;
        this.state.accessControlDirty = false;
    }
    async saveAccessControl() {
        if (!this.state.accessControlEffDate) {
            this.state.accessControlError = 'Select an effective date.';
            return;
        }
        try {
            await this.rpc('/kredily/setup/payroll_settings/save', {
                vals: {
                    access_control_effective_date: this.state.accessControlEffDate || false,
                    show_tax_projection: this.state.showTaxProjection,
                    show_tax_computation: this.state.showTaxComputation,
                },
            });
            this.state.savedAccessControlEffDate = this.state.accessControlEffDate;
            this.state.savedShowTaxProjection = this.state.showTaxProjection;
            this.state.savedShowTaxComputation = this.state.showTaxComputation;
            this.state.accessControlError = '';
        } catch (e) {
            console.error('Error saving access control settings:', e);
            this.state.accessControlError = 'Failed to save. Please try again.';
            return;
        }
        this.state.accessControlDirty = false;
    }
    cancelPFSettings() {
        this.state.pfEnabled = true;
        this.state.pfEffDate = this.state.savedPfEffDate;
        this.state.pfEmployeeContrib = 'Basic * 12%';
        this.state.pfFixedAmount = '';
        this.state.enableStatMinCeiling = true;
        this.state.lopDependant = false;
        this.state.pfInCTC = true;
        this.state.edliInCTC = false;
        this.state.pfSettingsDirty = false;
    }
    async savePFSettings() {
        if (!this.state.pfEffDate) {
            this.state.asPopup = { type: 'error', title: 'Error', message: 'Select an effective date.' };
            return;
        }
        try {
            await this.rpc('/kredily/setup/payroll_settings/save', {
                vals: { pf_effective_date: this.state.pfEffDate || false },
            });
            this.state.savedPfEffDate = this.state.pfEffDate;
        } catch (e) {
            console.error('Error saving PF effective date:', e);
        }
        this.state.pfSettingsDirty = false;
    }
    cancelESISettings() {
        this.state.esiEnabled = true;
        this.state.esiEffDate = this.state.savedEsiEffDate;
        this.state.includeEsiInCTC = true;
        this.state.allowIndividualOverride = true;
        this.state.enableWageBasedESI = false;
        this.state.esiSettingsDirty = false;
    }
    async saveESISettings() {
        if (!this.state.esiEffDate) {
            this.state.asPopup = { type: 'error', title: 'Error', message: 'Select an effective date.' };
            return;
        }
        try {
            await this.rpc('/kredily/setup/payroll_settings/save', {
                vals: {
                    esi_effective_date: this.state.esiEffDate || false,
                    allow_individual_pf_esi_override: this.state.allowIndividualOverride,
                },
            });
            this.state.savedEsiEffDate = this.state.esiEffDate;
        } catch (e) {
            console.error('Error saving ESI effective date:', e);
        }
        this.state.esiSettingsDirty = false;
    }

    // PF Overview helpers
    get overviewFiltered() {
        const q = this.state.overviewSearch.toLowerCase();
        return this.state.overviewEmployees.filter(e =>
            e.name.toLowerCase().includes(q) || String(e.id).includes(q)
        );
    }
    get overviewTotalPages() {
        return Math.ceil(this.overviewFiltered.length / this.state.overviewPageSize);
    }
    get overviewPageRows() {
        const start = (this.state.overviewPage - 1) * this.state.overviewPageSize;
        return this.overviewFiltered.slice(start, start + this.state.overviewPageSize);
    }
    get overviewPageNumbers() {
        const total = this.overviewTotalPages;
        return Array.from({length: total}, (_, i) => i + 1);
    }
    overviewToggleAll() {
        this.state.overviewSelectAll = !this.state.overviewSelectAll;
        if (this.state.overviewSelectAll) {
            this.state.overviewSelected = this.overviewPageRows.map(e => e.id);
        } else {
            this.state.overviewSelected = [];
        }
    }
    overviewToggleRow(id) {
        const idx = this.state.overviewSelected.indexOf(id);
        if (idx === -1) this.state.overviewSelected.push(id);
        else this.state.overviewSelected.splice(idx, 1);
    }
    overviewIsSelected(id) {
        return this.state.overviewSelected.includes(id);
    }
    onOverviewPageSizeChange(ev) {
        this.state.overviewPageSize = parseInt(ev.target.value);
        this.state.overviewPage = 1;
    }

    // PT Overview helpers
    get ptOverviewFiltered() {
        const q = this.state.ptOverviewSearch.toLowerCase();
        return this.state.ptOverviewEmployees.filter(e =>
            e.name.toLowerCase().includes(q) || String(e.id).includes(q)
        );
    }
    get ptOverviewTotalPages() {
        return Math.ceil(this.ptOverviewFiltered.length / this.state.ptOverviewPageSize);
    }
    get ptOverviewPageRows() {
        const start = (this.state.ptOverviewPage - 1) * this.state.ptOverviewPageSize;
        return this.ptOverviewFiltered.slice(start, start + this.state.ptOverviewPageSize);
    }
    get ptOverviewPageNumbers() {
        return Array.from({length: this.ptOverviewTotalPages}, (_, i) => i + 1);
    }
    ptOverviewToggleAll() {
        this.state.ptOverviewSelectAll = !this.state.ptOverviewSelectAll;
        this.state.ptOverviewSelected = this.state.ptOverviewSelectAll
            ? this.ptOverviewPageRows.map(e => e.id) : [];
    }
    ptOverviewToggleRow(id) {
        const idx = this.state.ptOverviewSelected.indexOf(id);
        if (idx === -1) this.state.ptOverviewSelected.push(id);
        else this.state.ptOverviewSelected.splice(idx, 1);
    }
    ptOverviewIsSelected(id) {
        return this.state.ptOverviewSelected.includes(id);
    }

    get ptOverviewShowingLabel() {
        const total = this.ptOverviewFiltered.length;
        if (!total) return 'Showing 0–0 of 0';
        const start = (this.state.ptOverviewPage - 1) * this.state.ptOverviewPageSize + 1;
        const end = Math.min(start + this.state.ptOverviewPageSize - 1, total);
        return `Showing ${start}–${end} of ${total}`;
    }

    setPtOverviewPage(p) {
        if (p >= 1 && p <= this.ptOverviewTotalPages) this.state.ptOverviewPage = p;
    }

    exportPtOverview() {
        const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
        const header = ['ID', 'Employee', 'Work Location', 'PT Applicable', 'PT State', 'PT Amount'];
        const lines = [header.map(esc).join(',')];
        for (const e of this.ptOverviewFiltered) {
            lines.push([
                e.emp_code || e.id, e.name, e.workLocation,
                e.ptApplicable ? 'Yes' : 'No', e.ptState, e.ptAmount || 0,
            ].map(esc).join(','));
        }
        const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'professional_tax_overview.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(a.href);
    }

    togglePtCardEdit() {
        this._ptSnapshotHasPT = this.state.setupSettings.hasPT;
        this._ptSnapshotStates = { all: this.state.ptAllStates, sel: this.state.ptStatesSel.slice(),
                                   def: this.state.ptDefaultState };
        this.state.ptCardEditMode = true;
    }

    togglePtHasPt() {
        if (this.state.ptCardEditMode) this.state.setupSettings.hasPT = !this.state.setupSettings.hasPT;
    }

    togglePtAllowOverride() {
        if (this.state.ptCardEditMode) this.state.allowPtStateOverride = !this.state.allowPtStateOverride;
    }

    cancelPtCardEdit() {
        this.state.setupSettings.hasPT = this._ptSnapshotHasPT;
        if (this._ptSnapshotStates) {
            this.state.ptAllStates = this._ptSnapshotStates.all;
            this.state.ptStatesSel = this._ptSnapshotStates.sel.slice();
            this.state.ptDefaultState = this._ptSnapshotStates.def;
        }
        this.state.allowPtStateOverride = this.state.savedAllowPtStateOverride;
        this.state.ptEffDate = this.state.savedPtEffDate;
        this.state.ptCardEditMode = false;
        this.state.ptSettingsError = '';
    }

    async savePtCardEdit() {
        if (!this.state.ptEffDate) {
            this.state.ptSettingsError = 'Select an effective date.';
            return;
        }
        try {
            await this.rpc('/kredily/setup/payroll_settings/save', {
                vals: {
                    has_pt: this.state.setupSettings.hasPT,
                    allow_pt_state_override: this.state.allowPtStateOverride,
                    pt_effective_date: this.state.ptEffDate || false,
                    pt_all_states: this.state.ptAllStates,
                    pt_states: this.state.ptStatesSel,
                    pt_default_state: this.state.ptDefaultState,
                },
            });
            this.state.savedAllowPtStateOverride = this.state.allowPtStateOverride;
            this.state.savedPtEffDate = this.state.ptEffDate;
            this.state.ptSettingsError = '';
            await this.loadPTOverview();
        } catch (e) {
            console.error('Error saving PT settings:', e);
            this.state.ptSettingsError = 'Failed to save. Please try again.';
            return;
        }
        this.state.ptCardEditMode = false;
    }

    openIndivModal(emp) {
        Object.assign(this.state, {
            indivModalOpen: true,
            indivModalEmpId: emp.id,
            indivModalEmpName: emp.name,
            indivModalEmpCode: emp.emp_code || emp.id,
            indivPfApplicable: emp.pfApplicable !== undefined ? emp.pfApplicable : true,
            indivPfEffDate: emp.indivPfEffDate || this._todayIso(),
            indivPfNumber: emp.pfNumber || '',
            indivPfDateJoined: emp.pfDateJoined || '',
            indivUan: emp.uan || '',
            indivEpsNumber: emp.epsNum || '',
            indivVpf: emp.vpf !== undefined ? emp.vpf : 0,
            indivPfOverride: emp.indivPfOverride || false,
            indivPfEmployee: emp.indivPfEmployee || '',
            indivPfEmployer: emp.indivPfEmployer || '',
            indivExcludePfFromCTC: emp.indivExcludePfFromCTC || false,
            indivStatutoryMinimum: emp.indivStatutoryMinimum || false,
            indivEdliAdminCharges: emp.indivEdliAdminCharges || false,
            indivEsiApplicable: emp.esiApplicable !== undefined ? emp.esiApplicable : true,
            indivEsiEffDate: emp.indivEsiEffDate || this._todayIso(),
            indivEsiNumber: emp.esiNumber || '',
            indivEsiOverride: emp.indivEsiOverride || false,
            indivEsiEmployee: emp.indivEsiEmployee || '.0075 * Gross',
            indivEsiEmployer: emp.indivEsiEmployer || '.0325 * Gross',
        });
    }
    closeIndivModal() { this.state.indivModalOpen = false; }
    async saveIndivModal() {
        if ((this.state.indivPfOverride && !this.state.indivPfEffDate) ||
            (this.state.indivEsiOverride && !this.state.indivEsiEffDate)) {
            this.state.asPopup = { type: 'error', title: 'Error', message: 'Select an effective date.' };
            return;
        }
        const empId = this.state.indivModalEmpId;
        const vals = {
            pfApplicable: this.state.indivPfApplicable,
            pfNumber: this.state.indivPfNumber,
            pfDateJoined: this.state.indivPfDateJoined,
            uan: this.state.indivUan,
            epsNum: this.state.indivEpsNumber,
            vpf: this.state.indivVpf,
            pfEffDate: this.state.indivPfEffDate,
            pfOverride: this.state.indivPfOverride,
            pfEmployeeNote: this.state.indivPfEmployee,
            pfEmployerNote: this.state.indivPfEmployer,
            excludePfFromCTC: this.state.indivExcludePfFromCTC,
            statutoryMinimum: this.state.indivStatutoryMinimum,
            edliAdminCharges: this.state.indivEdliAdminCharges,
            esiApplicable: this.state.indivEsiApplicable,
            esiNumber: this.state.indivEsiNumber,
            esiEffDate: this.state.indivEsiEffDate,
            esiOverride: this.state.indivEsiOverride,
            esiEmployeeNote: this.state.indivEsiEmployee,
            esiEmployerNote: this.state.indivEsiEmployer,
        };
        try {
            const updatedRow = await this.rpc('/kredily/pf_esi_overview/update_individual', { employee_id: empId, vals });
            const idx = this.state.overviewEmployees.findIndex(e => e.id === empId);
            if (idx !== -1 && updatedRow) this.state.overviewEmployees[idx] = updatedRow;
        } catch (e) { console.error('Individual PF & ESI save error', e); }
        this.state.indivModalOpen = false;
    }

    startAdvEffDateEdit() { this.state.advEditingEffDate = true; }
    onAdvEffDateChange(ev) { this.state.advEffDate = ev.target.value; }
    saveAdvEffDate() {
        if (this.state.advEffDate) {
            const d = new Date(this.state.advEffDate);
            const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
            this.state.advEffDateDisplay = `${months[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
        }
        this.state.advEditingEffDate = false;
    }

    // ── Setup Payroll ─────────────────────────────────────────

    get payCycleDays() {
        return Array.from({ length: 31 }, (_, i) => i + 1);
    }

    async setSetupTab(tab) {
        this.state.activeSetupTab = tab;
        if (tab === 'assign_structure') {
            this.state.asPerPage = 100000;
            await this._loadAssignStructure(1);
        }
        if (tab === 'create_structure') await this.loadSalaryStructures();
    }

    togglePayCycleDropdown() { this.state.setupPayCycleDropdown = !this.state.setupPayCycleDropdown; }

    selectPayCycleFrom(day) {
        this.state.setupSettings.payCycleFrom = day;
        this.state.setupSettings.payCycleTo = day === 1 ? 31 : day - 1;
        this.state.setupPayCycleDropdown = false;
        this.state.psHasChanges = true;
    }

    togglePF() { this.state.setupSettings.hasPF = !this.state.setupSettings.hasPF; this.state.psHasChanges = true; }
    togglePFCeiling() { this.state.setupSettings.pfCeiling = !this.state.setupSettings.pfCeiling; this.state.psHasChanges = true; }
    toggleESI() { this.state.setupSettings.hasESI = !this.state.setupSettings.hasESI; this.state.psHasChanges = true; }
    togglePT() { this.state.setupSettings.hasPT = !this.state.setupSettings.hasPT; this.state.psHasChanges = true; }

    async toggleDirVisibility(field) {
        this.state.setupSettings[field] = !this.state.setupSettings[field];
        const fieldMap = {
            dirShowDepartment: 'dir_show_department',
            dirShowDesignation: 'dir_show_designation',
            dirShowEmail: 'dir_show_email',
            dirShowPhone: 'dir_show_phone',
            dirShowLocation: 'dir_show_location',
        };
        try {
            await this.rpc('/kredily/setup/payroll_settings/save', {
                vals: { [fieldMap[field]]: this.state.setupSettings[field] },
            });
        } catch (e) {
            console.error('Error saving directory visibility setting:', e);
            this.state.setupSettings[field] = !this.state.setupSettings[field];
        }
    }

    async loadPayrollSettings() {
        try {
            const res = await this.rpc('/kredily/setup/payroll_settings/get', {});
            this.state.setupSettings.payCycleFrom = res.pay_cycle_from;
            this.state.setupSettings.payCycleTo = res.pay_cycle_to;
            this.state.setupSettings.hasPF = res.has_pf;
            this.state.setupSettings.employeeContribution = res.employee_contribution;
            this.state.setupSettings.pfCeiling = res.pf_ceiling;
            this.state.setupSettings.hasESI = res.has_esi;
            this.state.setupSettings.hasPT = res.has_pt;
            this.state.setupSettings.dirShowDepartment = res.dir_show_department;
            this.state.setupSettings.dirShowDesignation = res.dir_show_designation;
            this.state.setupSettings.dirShowEmail = res.dir_show_email;
            this.state.setupSettings.dirShowPhone = res.dir_show_phone;
            this.state.setupSettings.dirShowLocation = res.dir_show_location;
            this.state.allowIndividualOverride = res.allow_individual_pf_esi_override;
            this.state.setupSettingsLoaded = true;
            // All Effective Date fields across Payroll Settings (Pay Settings,
            // Pay Days Calculation, Access Control) and PF & ESI Settings (PF
            // Settings, ESI Settings) auto-populate with today's date when
            // nothing has been configured yet, so the field is never blank
            // and needs no manual selection.
            this.state.advEffDate = res.payroll_effective_date || this._todayIso();
            this.state.pfEffDate = res.pf_effective_date || this._todayIso();
            this.state.esiEffDate = res.esi_effective_date || this._todayIso();
            this.state.payDaysEffDate = res.pay_days_effective_date || this._todayIso();
            this.state.accessControlEffDate = res.access_control_effective_date || this._todayIso();
            this.state.savedAdvEffDate = this.state.advEffDate;
            this.state.savedPfEffDate = this.state.pfEffDate;
            this.state.savedEsiEffDate = this.state.esiEffDate;
            this.state.savedPayDaysEffDate = this.state.payDaysEffDate;
            this.state.savedAccessControlEffDate = this.state.accessControlEffDate;
            this.state.includeWeeklyOffs = res.include_weekly_offs;
            this.state.includeHolidays = res.include_holidays;
            this.state.fixedPaydays = res.fixed_paydays;
            this.state.fixedPaydayVal = res.fixed_payday_val || 30;
            this.state.showTaxProjection = res.show_tax_projection;
            this.state.showTaxComputation = res.show_tax_computation;
            this.state.savedIncludeWeeklyOffs = this.state.includeWeeklyOffs;
            this.state.savedIncludeHolidays = this.state.includeHolidays;
            this.state.savedFixedPaydays = this.state.fixedPaydays;
            this.state.savedFixedPaydayVal = this.state.fixedPaydayVal;
            this.state.savedShowTaxProjection = this.state.showTaxProjection;
            this.state.savedShowTaxComputation = this.state.showTaxComputation;
            this.state.payCycleFrom = res.pay_cycle_from || 1;
            this.state.leaveCycleFrom = res.leave_cycle_from || 1;
            this.state.payoutDate = res.payout_date || 7;
            this.state.dojCutOff = res.doj_cutoff || 15;
            this.state.decimalPayslip = res.decimal_payslip;
            this.state.wageEsiOvertime = res.wage_esi_overtime;
            this.state.enableDA = res.enable_da;
            this.state.savedPayCycleFrom = this.state.payCycleFrom;
            this.state.savedLeaveCycleFrom = this.state.leaveCycleFrom;
            this.state.savedPayoutDate = this.state.payoutDate;
            this.state.savedDojCutOff = this.state.dojCutOff;
            this.state.savedDecimalPayslip = this.state.decimalPayslip;
            this.state.savedWageEsiOvertime = this.state.wageEsiOvertime;
            this.state.savedEnableDA = this.state.enableDA;
            this.state.setupSettings.hasPT = res.has_pt;
            this.state.allowPtStateOverride = res.allow_pt_state_override;
            this.state.ptEffDate = res.pt_effective_date || this._todayIso();
            this.state.ptEnabled = !!res.has_pt;
            this.state.ptStateOverride = !!res.allow_pt_state_override;
            this.state.ptAllStates = res.pt_all_states !== false;
            this.state.ptStatesSel = (res.pt_states || []).slice();
            this.state.ptDefaultState = res.pt_default_state || '';
            const basic = this.state.baseComponents.find(c => c.name === 'Basic');
            if (basic) basic.formula = 'CTC * ' + (+(res.basic_pct / 100).toFixed(4));
            this.state.payslipDefaultFormat = res.payslip_format || '1';
            this.state.payslipActiveFormat = /^[0-9]+$/.test(res.payslip_format || '')
                ? parseInt(res.payslip_format, 10) : (res.payslip_format === 'Custom' ? 'Custom' : 1);
            this.state.savedAllowPtStateOverride = this.state.allowPtStateOverride;
            this.state.savedPtEffDate = this.state.ptEffDate;
            this.state.declarationWindowEnabled = res.decl_window_enabled;
            this.state.declMonthlyYearly = res.decl_window_type || 'monthly';
            this.state.declMonthFrom = res.decl_month_from || '01';
            this.state.declMonthTo = res.decl_month_to || '01';
            this.state.declCutoffMonth = res.decl_cutoff_month || 'January';
            this.state.declCutoffDay = res.decl_cutoff_day || '01';
            this.state.declYearlyFrom = res.decl_yearly_from || '';
            this.state.declYearlyTo = res.decl_yearly_to || '';
            this.state.declApplyAll = res.decl_apply_all;
            this.state.declSelectedEmpIds = (res.decl_employee_ids || []).slice();
            this.state.dontConsiderHraDefault = res.dont_consider_hra_default;
            this.state.oneTimePaymentTaxable = res.one_time_payment_taxable;
            this.state.mandatoryProofSubmission = res.mandatory_proof_submission;
            if (res.decl_employees && res.decl_employees.length) {
                this.state.declAllEmployees = res.decl_employees;
            }
        } catch (e) {
            console.error('Error loading payroll settings:', e);
        }
    }

    async savePayrollSettings() {
        this.state.psSaving = true;
        try {
            await this.rpc('/kredily/setup/payroll_settings/save', {
                vals: {
                    pay_cycle_from: this.state.setupSettings.payCycleFrom,
                    has_pf: this.state.setupSettings.hasPF,
                    employee_contribution: this.state.setupSettings.employeeContribution,
                    pf_ceiling: this.state.setupSettings.pfCeiling,
                    has_esi: this.state.setupSettings.hasESI,
                    has_pt: this.state.setupSettings.hasPT,
                },
            });
            this.state.psHasChanges = false;
        } catch (e) {
            console.error('Error saving payroll settings:', e);
        } finally {
            this.state.psSaving = false;
        }
    }

    onContributionChange(ev) {
        this.state.setupSettings.employeeContribution = ev.target.value;
        this.state.psHasChanges = true;
    }

    // ── AI Wizard ─────────────────────────────────────────────

    _wzSetFile(file) {
        if (!file) return;
        const allowed = ['xlsx', 'xls', 'csv'];
        const ext = file.name.split('.').pop().toLowerCase();
        if (!allowed.includes(ext)) {
            alert('Please upload an Excel (.xlsx, .xls) or CSV file.');
            return;
        }
        this.state.wzFileName = file.name;
        this._wzFile = file;
    }

    onWzDragOver(ev) {
        ev.preventDefault();
        ev.currentTarget.classList.add('kd-wz-drag-over');
    }
    onWzDragLeave(ev) {
        ev.currentTarget.classList.remove('kd-wz-drag-over');
    }
    onWzDrop(ev) {
        ev.preventDefault();
        ev.currentTarget.classList.remove('kd-wz-drag-over');
        const file = ev.dataTransfer.files && ev.dataTransfer.files[0];
        this._wzSetFile(file);
    }
    onWzDropzoneClick() {
        let input = document.getElementById('kd-wz-file-input');
        if (!input) {
            input = document.createElement('input');
            input.type = 'file';
            input.id = 'kd-wz-file-input';
            input.accept = '.xlsx,.xls,.csv';
            input.style.display = 'none';
            document.body.appendChild(input);
            input.addEventListener('change', () => { this._wzSetFile(input.files[0]); input.value = ''; });
        }
        input.click();
    }
    onWzBrowseClick(ev) {
        ev.preventDefault();
        this.onWzDropzoneClick();
    }
    onWzManualSetup(ev) {
        ev.preventDefault();
        this.state.activeSetupTab = 'payroll_settings';
    }
    openRulesPanel(row) {
        this.state.raEmpName = row.name || '';
        this.state.raRules = row.rules_applied && row.rules_applied.length
            ? row.rules_applied
            : ['Kredily', 'Kredily', 'Kredily', 'Kredily', 'Kredily'];
        this.state.raOpen = true;
    }
    closeRulesPanel() {
        this.state.raOpen = false;
    }
    onWzCancel() {
        this.state.wzFileName = '';
        this._wzFile = null;
        this.state.activeMainTab = 'run';
    }
    onWzSave() {
        if (!this._wzFile) {
            alert('Please upload a file before continuing.');
            return;
        }
        alert('File "' + this._wzFile.name + '" uploaded successfully!\nPayroll setup will continue.');
        this.state.wzFileName = '';
        this._wzFile = null;
    }

    // ─────────────────────────────────────────────────────────

    async setRunSubTab(sub) {
        this.state.activeRunSubTab = sub;
        if (sub === 'register') await this._loadPayRegister();
        if (sub === 'payout') await this._loadPayout();
        if (sub === 'jv') await this._loadJvOutput();
    }

    // ── JV Output ──────────────────────────────────────────────

    async _loadJvOutput() {
        if (!this.state.payrollId) return;
        try {
            const r = await this.rpc('/kredily/jv_output/list', { payroll_id: this.state.payrollId });
            this.state.jvRows = r.rows || [];
            this.state.jvTotalDebit = r.total_debit || 0;
            this.state.jvTotalCredit = r.total_credit || 0;
        } catch (e) { console.error('JV output load error', e); }
    }

    jvExport() {
        this.state.jvShowExportModal = true;
    }
    closeJvExportModal() {
        this.state.jvShowExportModal = false;
    }
    setMode(mode) {
        this.state.activeMode = mode;
        if (mode === 'basic' && !['run', 'setup'].includes(this.state.activeMainTab)) {
            this.state.activeMainTab = 'run';
        }
    }

    async setStep(step) {
        this.state.activeStep = step;
        if (step === 'variable_adhoc') {
            await this.loadAdhocData();
        } else if (step === 'attendance') {
            await this.loadAttendanceData();
        } else if (step === 'arrears') {
            await this._loadArrears();
        } else if (step === 'salary_revision') {
            await Promise.all([this._loadSalaryRevision(), this._loadSrAll()]);
        } else if (step === 'salary_hold') {
            // The Reimagined page offers 25 / 50 / 100 rows per page.
            if (this.state.p2Tab === 'run' && ![10, 25, 50, 100].includes(this.state.shPerPage)) {
                this.state.shPerPage = 25;
            }
            await this._loadSalaryHold(1);
        } else if (step === 'tax_override') {
            await this._loadTaxOverride();
        } else if (step === 'wage_inputs') {
            // The Reimagined page offers 25 / 50 / 100 rows per page.
            if (this.state.p2Tab === 'run' && ![10, 25, 50, 100].includes(this.state.wgPerPage)) {
                this.state.wgPerPage = 25;
            }
            this.state.wgImportMsg = '';
            await this._loadWageInputs(1);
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
                payroll_id: this.state.payrollId, page: p, per_page: this.state.attPerPage, search: this.state.attSearch,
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
                payroll_id: this.state.payrollId, page: p, per_page: this.state.attPerPage, search: this.state.attSearch,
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
                payroll_id: this.state.payrollId, page: p, per_page: this.state.attPerPage, search: this.state.attSearch,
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

    get attPaginationLabel() {
        const { attTotal, attPage, attList } = this.state;
        if (!attTotal) return '0 to 0 of 0';
        const start = (attPage - 1) * this.state.attPerPage + 1;
        const end = start + attList.length - 1;
        return `${start} to ${end} of ${attTotal}`;
    }
    get leavePaginationLabel() {
        const { leaveTotal, leavePage, leaveList } = this.state;
        if (!leaveTotal) return '0 to 0 of 0';
        const start = (leavePage - 1) * this.state.attPerPage + 1;
        const end = start + leaveList.length - 1;
        return `${start} to ${end} of ${leaveTotal}`;
    }
    get otPaginationLabel() {
        const { otTotal, otPage, otList } = this.state;
        if (!otTotal) return '0 to 0 of 0';
        const start = (otPage - 1) * this.state.attPerPage + 1;
        const end = start + otList.length - 1;
        return `${start} to ${end} of ${otTotal}`;
    }

    // Shared pager for Run Payroll > Attendance & Leave > Attendance / Leave / Overtime
    get attPager() {
        const st = this.state;
        const tab = st.activeAttTab;
        const total = (tab === 'leave' ? st.leaveTotal : tab === 'overtime' ? st.otTotal : st.attTotal) || 0;
        const pages = Math.max(1, (tab === 'leave' ? st.leavePages : tab === 'overtime' ? st.otPages : st.attPages) || 1);
        const page = Math.min(pages, Math.max(1, (tab === 'leave' ? st.leavePage : tab === 'overtime' ? st.otPage : st.attPage) || 1));
        const per = st.attPerPage;
        const from = total ? (page - 1) * per + 1 : 0;
        const to = Math.min(page * per, total);
        const numbers = [];
        const add = (n) => numbers.push(n);
        if (pages <= 7) {
            for (let i = 1; i <= pages; i++) add(i);
        } else {
            add(1);
            if (page > 4) add('...');
            for (let i = Math.max(2, page - 2); i <= Math.min(pages - 1, page + 2); i++) add(i);
            if (page < pages - 3) add('...');
            add(pages);
        }
        return { page, pages, total, from, to, numbers };
    }

    async attPagerGo(p) {
        const { pages } = this.attPager;
        if (typeof p !== 'number' || p < 1 || p > pages) return;
        const tab = this.state.activeAttTab;
        if (tab === 'leave') await this._loadLeave(p);
        else if (tab === 'overtime') await this._loadOt(p);
        else await this._loadAtt(p);
    }

    async onAttPerPageChange(ev) {
        const n = parseInt(ev.target.value, 10) || 25;
        this.state.attPerPage = n;
        this.state.attPage = 1;
        this.state.leavePage = 1;
        this.state.otPage = 1;
        const tab = this.state.activeAttTab;
        if (tab === 'leave') await this._loadLeave(1);
        else if (tab === 'overtime') await this._loadOt(1);
        else await this._loadAtt(1);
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

    // Attendance - Add Employee dialog
    openAddAttDialog() {
        this.state.attAddShowDialog = true;
        this.state.attAddEmpName = '';
        this.state.attAddEmpId = null;
        this.state.attAddLop = '';
        this.state.attAddError = '';
        this.state.attAddSuggestions = [];
        this.state.attAddShowSuggestions = false;
        this.state.attAddHighlightIdx = -1;
    }

    closeAddAttDialog() {
        this.state.attAddShowDialog = false;
        this.state.attAddShowSuggestions = false;
    }

    onAttAddEmpInput(ev) {
        const q = ev.target.value;
        this.state.attAddEmpName = q;
        this.state.attAddEmpId = null;
        if (!q.trim()) {
            this.state.attAddSuggestions = [];
            this.state.attAddShowSuggestions = false;
            return;
        }
        const needle = q.trim().toLowerCase();
        this.state.attAddSuggestions = this.state.attList.filter(
            row => row.employee_name && row.employee_name.toLowerCase().includes(needle)
        ).slice(0, 15);
        this.state.attAddHighlightIdx = -1;
        this.state.attAddShowSuggestions = this.state.attAddSuggestions.length > 0;
    }

    onAttAddEmpFocus() {
        if (this.state.attAddSuggestions.length > 0) this.state.attAddShowSuggestions = true;
    }

    onAttAddEmpKeydown(ev) {
        const list = this.state.attAddSuggestions;
        if (!this.state.attAddShowSuggestions || !list.length) return;
        if (ev.key === 'ArrowDown') {
            ev.preventDefault();
            this.state.attAddHighlightIdx = Math.min(this.state.attAddHighlightIdx + 1, list.length - 1);
        } else if (ev.key === 'ArrowUp') {
            ev.preventDefault();
            this.state.attAddHighlightIdx = Math.max(this.state.attAddHighlightIdx - 1, 0);
        } else if (ev.key === 'Enter' && this.state.attAddHighlightIdx >= 0) {
            ev.preventDefault();
            this.selectAttAddEmp(list[this.state.attAddHighlightIdx]);
        } else if (ev.key === 'Escape') {
            this.state.attAddShowSuggestions = false;
        }
    }

    selectAttAddEmp(row) {
        this.state.attAddEmpName = row.employee_name;
        this.state.attAddEmpId = row.id;
        this.state.attAddLop = String(row.total_lop || 0);
        this.state.attAddShowSuggestions = false;
        this.state.attAddSuggestions = [];
        this.state.attAddHighlightIdx = -1;
    }

    onAttAddLopInput(ev) { this.state.attAddLop = ev.target.value; }

    async saveAttAddDialog() {
        if (!this.state.attAddEmpId) {
            this.state.attAddError = 'Please select an employee.';
            return;
        }
        try {
            const updated = await this.rpc('/kredily/attendance/update', {
                record_id: this.state.attAddEmpId,
                total_lop: parseInt(this.state.attAddLop) || 0,
            });
            if (updated) {
                const idx = this.state.attList.findIndex(r => r.id === this.state.attAddEmpId);
                if (idx !== -1) this.state.attList[idx] = updated;
            }
            this.state.attAddShowDialog = false;
        } catch (e) {
            this.state.attAddError = 'Failed to save. Please try again.';
            console.error('Att add dialog save error', e);
        }
    }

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

    // Reimagined > Run Payroll > Salary Revisions: load once, then search / sort / page on the client
    async _loadSrAll() {
        if (!this.state.payrollId) return;
        try {
            const r = await this.rpc('/kredily/salary_revision/list', {
                payroll_id: this.state.payrollId, page: 1, per_page: 100000, search: '',
            });
            this.state.srAll = r.rows || [];
        } catch (e) { console.error('SR load-all error:', e); }
    }

    // ── Reimagined > Run Payroll > Arrears ─────────────────────
    async _loadArrears() {
        if (!this.state.payrollId) return;
        try {
            const [lop, rev] = await Promise.all([
                this.rpc('/kredily/arrear/list', { payroll_id: this.state.payrollId, arrear_type: 'lop_reversal' }),
                this.rpc('/kredily/arrear/list', { payroll_id: this.state.payrollId, arrear_type: 'salary_revision' }),
            ]);
            this.state.arRows = { lop_reversal: lop.rows || [], salary_revision: rev.rows || [] };
        } catch (e) { console.error('Arrears load error:', e); }
    }

    setArTab(tab) {
        this.state.arTab = tab;
        this.state.arQuery = '';
        this.state.arPage = 1;
        this.state.p2Sort.ar = { key: '', dir: '' };
    }

    onArQueryInput(ev) {
        this.state.arQuery = ev.target.value;
        this.state.arPage = 1;
    }

    get arFilteredList() {
        const q = (this.state.arQuery || '').toLowerCase().trim();
        const rows = this.state.arRows[this.state.arTab] || [];
        if (!q) return rows;
        return rows.filter((r) =>
            String(r.emp_code || '').toLowerCase().includes(q) ||
            String(r.employee_name || '').toLowerCase().includes(q));
    }
    get arSortedList() { return this._sortRows(this.arFilteredList, 'ar'); }
    get arPager() { return this._buildPager(this.arSortedList.length, this.state.arPage, this.state.arPerPage); }
    get arPagedList() {
        const { page } = this.arPager;
        const per = this.state.arPerPage;
        return this.arSortedList.slice((page - 1) * per, page * per);
    }
    arPagerGo(p) {
        if (typeof p === 'number' && p >= 1 && p <= this.arPager.pages) this.state.arPage = p;
    }
    onArRowsChange(ev) {
        this.state.arPerPage = parseInt(ev.target.value, 10) || 10;
        this.state.arPage = 1;
    }

    openArDialog() {
        this.state.arDialog = {
            type: this.state.arTab, empName: '', empId: null, suggestions: [], showSuggestions: false,
            lopMonth: '', days: '', effectiveFrom: '', oldCtc: '', newCtc: '', months: '',
            error: '', saving: false,
        };
    }
    closeArDialog() { this.state.arDialog = null; }

    async onArEmpInput(ev) {
        const d = this.state.arDialog;
        if (!d) return;
        d.empName = ev.target.value;
        d.empId = null;
        if (!d.empName.trim()) { d.suggestions = []; d.showSuggestions = false; return; }
        try {
            const res = await this.rpc('/kredily/employees/search', { query: d.empName, limit: 15 });
            d.suggestions = res || [];
            d.showSuggestions = d.suggestions.length > 0;
        } catch (e) { console.error('arrear emp search error', e); }
    }
    onArEmpFocus() {
        const d = this.state.arDialog;
        if (d && d.suggestions.length) d.showSuggestions = true;
    }
    selectArEmp(emp) {
        const d = this.state.arDialog;
        d.empName = emp.name;
        d.empId = emp.id;
        d.suggestions = [];
        d.showSuggestions = false;
    }

    get arDialogEstimate() {
        const d = this.state.arDialog;
        if (!d || d.type !== 'salary_revision') return null;
        const o = parseFloat(d.oldCtc), n = parseFloat(d.newCtc), m = parseInt(d.months, 10);
        if (!(n > o) || !(m > 0)) return null;
        return Math.round(((n - o) / 12 * m) * 100) / 100;
    }

    async saveArDialog() {
        const d = this.state.arDialog;
        if (!d || d.saving) return;
        if (!d.empId) { d.error = 'Select an employee from the list.'; return; }
        const vals = { arrear_type: d.type, employee_id: d.empId };
        if (d.type === 'lop_reversal') {
            if (!d.lopMonth) { d.error = 'Choose the LOP month.'; return; }
            if (!(parseFloat(d.days) > 0)) { d.error = 'Days reversed must be greater than zero.'; return; }
            Object.assign(vals, { lop_month: d.lopMonth, days_reversed: parseFloat(d.days) });
        } else {
            if (!d.effectiveFrom) { d.error = 'Choose the month the revision is effective from.'; return; }
            if (!(parseFloat(d.newCtc) > parseFloat(d.oldCtc || 0))) { d.error = 'New CTC must be higher than old CTC.'; return; }
            if (!(parseInt(d.months, 10) > 0)) { d.error = 'Number of months must be greater than zero.'; return; }
            Object.assign(vals, {
                effective_from: d.effectiveFrom, old_ctc: parseFloat(d.oldCtc || 0),
                new_ctc: parseFloat(d.newCtc), months: parseInt(d.months, 10),
            });
        }
        d.error = '';
        d.saving = true;
        try {
            const res = await this.rpc('/kredily/arrear/create', { payroll_id: this.state.payrollId, vals });
            if (res && res.row) {
                const list = this.state.arRows[d.type] || [];
                this.state.arRows[d.type] = [...list, res.row];
                this.state.arDialog = null;
            } else {
                d.error = (res && res.error) || 'Could not save the arrear.';
                d.saving = false;
            }
        } catch (e) {
            console.error('Arrear save error:', e);
            d.error = 'Save failed. Please try again.';
            d.saving = false;
        }
    }

    async deleteArrear(id) {
        if (!confirm('Delete this arrear?')) return;
        try {
            await this.rpc('/kredily/arrear/delete', { record_id: id });
            const tab = this.state.arTab;
            this.state.arRows[tab] = (this.state.arRows[tab] || []).filter((r) => r.id !== id);
        } catch (e) { console.error('Arrear delete error:', e); }
    }

    arExportCsv() {
        const tab = this.state.arTab;
        const rows = this.arSortedList;
        const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const head = tab === 'lop_reversal'
            ? ['ID', 'Employee', 'LOP Month', 'Days Reversed', 'Arrear Amount']
            : ['ID', 'Employee', 'Effective From', 'Old CTC', 'New CTC', 'Months', 'Arrear Amount'];
        const lines = [head.map(esc).join(',')];
        rows.forEach((r) => lines.push((tab === 'lop_reversal'
            ? [r.emp_code, r.employee_name, r.lop_month, r.days_reversed, r.amount]
            : [r.emp_code, r.employee_name, r.effective_from, r.old_ctc, r.new_ctc, r.months, r.amount]).map(esc).join(',')));
        const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'arrears_' + tab + '.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }

    onSrQueryInput(ev) {
        this.state.srQuery = ev.target.value;
        this.state.srP2Page = 1;
    }

    get srFilteredList() {
        const q = (this.state.srQuery || '').toLowerCase().trim();
        const rows = this.state.srAll || [];
        if (!q) return rows;
        return rows.filter((r) =>
            String(r.emp_code || '').toLowerCase().includes(q) ||
            String(r.employee_name || '').toLowerCase().includes(q));
    }

    get srSortedList() { return this._sortRows(this.srFilteredList, 'sr'); }

    get srPager() {
        return this._buildPager(this.srSortedList.length, this.state.srP2Page, this.state.srP2PerPage);
    }

    get srPagedList() {
        const { page } = this.srPager;
        const per = this.state.srP2PerPage;
        return this.srSortedList.slice((page - 1) * per, page * per);
    }

    srPagerGo(p) {
        if (typeof p === 'number' && p >= 1 && p <= this.srPager.pages) this.state.srP2Page = p;
    }

    onSrRowsChange(ev) {
        this.state.srP2PerPage = parseInt(ev.target.value, 10) || 10;
        this.state.srP2Page = 1;
    }

    srExportCsv() {
        const rows = this.srSortedList;
        const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const lines = [['ID', 'Employee', 'Old CTC', 'New CTC', 'Changes %', 'Effective Date'].map(esc).join(',')];
        rows.forEach((r) => lines.push([r.emp_code, r.employee_name, r.old_ctc, r.new_ctc, (r.changes_pct || 0).toFixed(1), r.effective_date].map(esc).join(',')));
        const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'salary_revisions.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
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

    get shRows() {
        const col = this.state.shSortCol;
        const rows = [...this.state.shList];
        if (!col) return rows;
        const dir = this.state.shSortDir === 'asc' ? 1 : -1;
        return rows.sort((a, b) =>
            String(a[col] ?? '').localeCompare(String(b[col] ?? ''), undefined, { numeric: true }) * dir);
    }

    get shPageNumbers() {
        const { shPage, shPages } = this.state;
        const first = Math.max(1, Math.min(shPage - 2, shPages - 4));
        const out = [];
        for (let i = first; i <= Math.min(shPages, first + 4); i++) out.push(i);
        return out;
    }

    shSort(col) {
        if (this.state.shSortCol === col) {
            this.state.shSortDir = this.state.shSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            this.state.shSortCol = col;
            this.state.shSortDir = 'asc';
        }
    }

    async toggleShPayAction(row) {
        const next = row.pay_action === 'on_hold' ? 'pay' : 'on_hold';
        try {
            await this.rpc('/kredily/salary_hold/update', { record_id: row.id, pay_action: next });
            await this._loadSalaryHold();
        } catch (e) { console.error('SH update error:', e); }
    }

    async shExport() {
        let rows = this.state.shList;
        try {
            const r = await this.rpc('/kredily/salary_hold/list', {
                payroll_id: this.state.payrollId, page: 1, per_page: 100000, search: this.state.shSearch,
            });
            rows = r.rows || rows;
        } catch (e) { console.error('SH export fetch error:', e); }
        if (!rows.length) return;
        const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const csv = [['ID', 'Employee', 'Pay Action', 'Start Period'],
            ...rows.map(r => [r.entry_id, r.employee_name, r.pay_action_label, r.start_period])]
            .map(row => row.map(q).join(',')).join('\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        a.download = 'salary_on_hold.csv';
        a.click();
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
            const res = await this.rpc('/kredily/salary_hold/employees/search', {
                payroll_id: this.state.payrollId, query: q, limit: 15
            });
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
            const created = await this.rpc('/kredily/salary_hold/create', {
                payroll_id:    this.state.payrollId,
                employee_id:   this.state.shDialogEmpId,
                employee_name: this.state.shDialogEmpName,
                pay_action:    this.state.shDialogPayAction,
            });
            if (!created) {
                this.state.shDialogError = 'This employee is no longer active and cannot be added.';
                return;
            }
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
                payroll_id: this.state.payrollId, page: p, per_page: this._prPageSize(),
                search: this.state.prSearch,
                ...this._prFilterParams(),
            });
            this.state.prDepartments = r.departments || [];
            this.state.prChangedIds = r.changed_ids || [];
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

    // Status / Department filters only apply on the Reimagined Pay Register tab.
    _prFilterParams() {
        if (this.state.p2Tab !== 'register') return {};
        return { status_filter: this.state.prStatusFilter, department: this.state.prDeptFilter };
    }

    get prFilterCount() {
        return (this.state.prStatusFilter ? 1 : 0) + (this.state.prDeptFilter ? 1 : 0);
    }

    onPrStatusFilter(ev) { this.state.prStatusFilter = ev.target.value; this._loadPayRegister(1); }
    onPrDeptFilter(ev) { this.state.prDeptFilter = ev.target.value; this._loadPayRegister(1); }
    clearPrFilters() {
        this.state.prStatusFilter = '';
        this.state.prDeptFilter = '';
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
        const start = (prPage - 1) * this._prPageSize() + 1;
        const end = start + prList.length - 1;
        return `${start} to ${end} of ${prTotal}`;
    }

    // The Reimagined tab pages by the "Rows" selector; the legacy screen keeps its fixed 100.
    _prPageSize() {
        return this.state.p2Tab === 'register' ? this.state.prPerPage : 100;
    }

    get prPager() {
        const { prTotal, prPage, prPages } = this.state;
        const per = this._prPageSize();
        const pages = Math.max(1, prPages || 1);
        const page = Math.min(pages, Math.max(1, prPage || 1));
        const from = prTotal ? (page - 1) * per + 1 : 0;
        const to = Math.min(page * per, prTotal);
        const numbers = [];
        if (pages <= 7) {
            for (let i = 1; i <= pages; i++) numbers.push(i);
        } else {
            numbers.push(1);
            if (page > 4) numbers.push('...');
            for (let i = Math.max(2, page - 2); i <= Math.min(pages - 1, page + 2); i++) numbers.push(i);
            if (page < pages - 3) numbers.push('...');
            numbers.push(pages);
        }
        return { page, pages, total: prTotal, from, to, numbers };
    }

    async onPrRowsChange(ev) {
        this.state.prPerPage = parseInt(ev.target.value, 10) || 25;
        await this._loadPayRegister(1);
    }

    async prGoPage(p) {
        if (typeof p !== 'number' || p < 1 || p > this.state.prPages) return;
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

    startPrLop(row) { this.state.prLopEditId = row.id; this.state.prLopEditVal = String(row.lop_days || 0); }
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
    /* "Changes in Employee Data" warning: recalculate only the affected employees. */
    async prRecalcChanged() {
        const ids = this.state.prChangedIds || [];
        if (!ids.length || !this.state.payrollId) return;
        try {
            await this.rpc('/kredily/pay_register/run', { payroll_id: this.state.payrollId, record_ids: ids });
        } catch (e) {
            console.error('Recalculate changed error', e);
            alert('Could not recalculate the changed employees.');
            return;
        }
        await this._loadPayRegister(this.state.prPage);
    }

    async prConfirmRunPayroll() {
        if (!this.state.prVerifiedCheck || !this.state.payrollId) return;
        this.state.prShowConfirmModal = false;
        this.state.prVerifiedCheck = false;
        await this.rpc('/kredily/pay_register/run', {
            payroll_id: this.state.payrollId,
            record_ids: this.state.prSelectedIds,
        });
        await this._loadPayRegister();
        this.state.prSelectedIds = [];
        this.state.prSelectedNetPay = 0;
        document.querySelectorAll('.kd-pr-wrapper input[type=checkbox]:checked').forEach((cb) => { cb.checked = false; });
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

    prPreviewPayslips() {
        const rows = this.payslipEligibleRows;
        if (!rows.length) {
            alert('No payslips available yet. Run payroll for at least one employee first.');
            return;
        }
        this.openPayslipModal(rows[0]);
    }

    prGeneratePayslip() {
        if (this.state.prSelectedIds.length !== 1) {
            alert('Please select exactly one employee to generate their payslip.');
            return;
        }
        const row = this.state.prList.find(r => r.id === this.state.prSelectedIds[0]);
        if (!row || row.payroll_status !== 'completed') {
            alert('Run payroll for this employee before generating their payslip.');
            return;
        }
        window.location.href = `/kredily/pay_register/payslip_pdf?record_id=${row.id}`;
    }

    prBulkDownload() {
        const ids = this.state.prSelectedIds.length
            ? this.state.prSelectedIds
            : this.state.prList.filter(r => r.payroll_status === 'completed').map(r => r.id);
        if (!ids.length) {
            alert('Run payroll for at least one employee before downloading payslips.');
            return;
        }
        window.location.href = `/kredily/pay_register/payslip_bulk_pdf?payroll_id=${this.state.payrollId}&record_ids=${ids.join(',')}`;
    }

    prLopImport() { /* import logic */ }

    get payslipEligibleRows() {
        return this.state.prList.filter(r => r.payroll_status === 'completed');
    }
    get payslipRow() {
        return this.payslipEligibleRows[this.state.prPayslipIndex] || null;
    }
    get payslipTotalEarnings() {
        const r = this.payslipRow;
        if (!r) return 0;
        return (r.comp_total || 0) + (r.basic || 0) + (r.hra || 0) + (r.da || 0) + (r.overtime || 0) + (r.petrol || 0) +
            (r.hotel_allowance || 0) + (r.medical_allowance || 0) +
            (r.petrol_allowance_1 || 0) + (r.special_allowance || 0);
    }
    get payslipTotalDeductions() {
        const r = this.payslipRow;
        if (!r) return 0;
        return (r.pf_employee || 0) + (r.esi_employee || 0) + (r.pt || 0) + (r.income_tax || 0);
    }
    get empPaySlipTotalEarnings() {
        const r = this.state.prEmpDetail.paySlip.data;
        if (!r) return 0;
        return (r.comp_total || 0) + (r.basic || 0) + (r.hra || 0) + (r.da || 0) + (r.overtime || 0) + (r.petrol || 0) +
            (r.hotel_allowance || 0) + (r.medical_allowance || 0) +
            (r.petrol_allowance_1 || 0) + (r.special_allowance || 0);
    }
    get empPaySlipTotalDeductions() {
        const r = this.state.prEmpDetail.paySlip.data;
        if (!r) return 0;
        return (r.pf_employee || 0) + (r.esi_employee || 0) + (r.pt || 0) + (r.income_tax || 0);
    }
    get empPaySlipMonthName() {
        const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        return names[(this.state.prEmpDetail.paySlip.month || 1) - 1] || '';
    }
    openPayslipModal(row) {
        const idx = this.payslipEligibleRows.findIndex(r => r.id === row.id);
        this.state.prPayslipIndex = idx === -1 ? 0 : idx;
        this.state.prShowPayslipModal = true;
    }
    closePayslipModal() {
        this.state.prShowPayslipModal = false;
        this.state.prPayslipIndex = -1;
    }
    payslipPrev() {
        if (this.state.prPayslipIndex > 0) this.state.prPayslipIndex--;
    }
    payslipNext() {
        if (this.state.prPayslipIndex < this.payslipEligibleRows.length - 1) this.state.prPayslipIndex++;
    }
    numberToWordsIndian(num) {
        const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
            'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
        const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
        const threeDigits = (n) => {
            let s = '';
            if (n >= 100) { s += ones[Math.floor(n / 100)] + ' Hundred'; n %= 100; if (n) s += ' And '; }
            if (n >= 20) { s += tens[Math.floor(n / 10)]; if (n % 10) s += '-' + ones[n % 10]; }
            else if (n > 0) { s += ones[n]; }
            return s;
        };
        const integerToWords = (n) => {
            if (n === 0) return 'Zero';
            const parts = [];
            const crore = Math.floor(n / 10000000); n %= 10000000;
            const lakh = Math.floor(n / 100000); n %= 100000;
            const thousand = Math.floor(n / 1000); n %= 1000;
            const hundred = n;
            if (crore) parts.push(threeDigits(crore) + ' Crore');
            if (lakh) parts.push(threeDigits(lakh) + ' Lakh');
            if (thousand) parts.push(threeDigits(thousand) + ' Thousand');
            if (hundred) parts.push(threeDigits(hundred));
            return parts.join(', ');
        };
        const val = Math.abs(Number(num) || 0);
        const intPart = Math.floor(val);
        const decPart = Math.round((val - intPart) * 100);
        let words = integerToWords(intPart);
        if (decPart > 0) {
            const decDigits = String(decPart).padStart(2, '0').split('').map(d => ones[parseInt(d, 10)] || 'Zero');
            words += ' Point ' + decDigits.join(' ');
        }
        return words + ' Only';
    }

    // ── Statutory & Reports ────────────────────────────────────

    toggleSrStat(key) {
        this.state.statOpen[key] = !this.state.statOpen[key];
    }

    srDownload(key, format) {
        /* In production this would POST to a report endpoint.
           For now we just log the intent. */
        console.log(`[Statutory] download ${key} as ${format.toUpperCase()}`);
    }
    async prExport() {
        let rows = this.state.prList;
        try {
            const r = await this.rpc('/kredily/pay_register/list', {
                payroll_id: this.state.payrollId, page: 1, per_page: 100000,
                search: this.state.prSearch, ...this._prFilterParams(),
            });
            rows = r.rows || rows;
        } catch (e) { console.error('PR export fetch error', e); }
        if (!rows.length) return;
        const header = ['ID', 'Employee Name', 'Department', 'Designation', 'Location', 'Gross', 'Basic', 'HRA', 'DA',
                        'Overtime', 'Special Allowances', 'PF Employer', 'PF Employee', 'ESI Employer',
                        'ESI Employee', 'PT', 'Income Tax', 'LOP', 'Net Pay', 'Status'];
        const body = rows.map(r => [r.emp_code || r.entry_id, r.employee_name, r.department, r.designation, r.location,
            r.gross, r.basic, r.hra, r.da, r.overtime, r.special_allowance, r.pf_employer, r.pf_employee,
            r.esi_employer, r.esi_employee, r.pt, r.income_tax, r.lop, r.net_pay, r.status_label]);
        const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const csv = [header, ...body].map(row => row.map(q).join(',')).join('\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        a.download = 'pay_register.csv';
        a.click();
    }

    // ── LOP Import ────────────────────────────────────────────

    openPrLopImport() {
        this.state.prLopOpen = true;
        this.state.prLopRows = [];
        this.state.prLopFileName = '';
        this.state.prLopMsg = '';
    }

    closePrLopImport() { this.state.prLopOpen = false; }

    prLopTemplate() {
        const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const csv = [['ID', 'Employee', 'LOP Days'], ...this.state.prList.map(r => [r.entry_id, r.employee_name, ''])]
            .map(row => row.map(q).join(',')).join('\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        a.download = 'lop_import_template.csv';
        a.click();
    }

    prLopChooseFile() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.csv';
        input.onchange = async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const rows = this._csvRows(await file.text()).slice(1)
                .map(r => ({ id: r[0], employee: r[1], lop: r[2] }))
                .filter(r => (r.id || r.employee));
            this.state.prLopRows = rows;
            this.state.prLopFileName = file.name;
            this.state.prLopOk = rows.length > 0;
            this.state.prLopMsg = rows.length ? '' : 'No data rows found. Use the template.';
        };
        input.click();
    }

    async prLopApply() {
        if (!this.state.prLopRows.length) return;
        try {
            const res = await this.rpc('/kredily/pay_register/import_lop', {
                payroll_id: this.state.payrollId, rows: this.state.prLopRows,
            });
            const skipped = res.skipped || [];
            this.state.prLopOk = res.updated > 0;
            this.state.prLopMsg = `Updated LOP for ${res.updated} employee(s).`
                + (skipped.length ? ` Skipped ${skipped.length}: ${skipped.slice(0, 3).join('; ')}${skipped.length > 3 ? '\u2026' : ''}` : '');
            this.state.prLopRows = [];
            this.state.prLopFileName = '';
            await this._loadPayRegister(this.state.prPage);
        } catch (e) {
            console.error('LOP import error', e);
            this.state.prLopOk = false;
            this.state.prLopMsg = 'Import failed. Please check the file and try again.';
        }
    }

    // Minimal CSV reader (quoted fields, "" escapes) -> array of string arrays.
    _csvRows(text) {
        const rows = [];
        let row = [], cell = '', inQ = false;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (inQ) {
                if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
                else if (ch === '"') inQ = false;
                else cell += ch;
            } else if (ch === '"') inQ = true;
            else if (ch === ',') { row.push(cell); cell = ''; }
            else if (ch === '\n' || ch === '\r') {
                if (ch === '\r' && text[i + 1] === '\n') i++;
                row.push(cell); cell = '';
                if (row.some(c => c.trim())) rows.push(row);
                row = [];
            } else cell += ch;
        }
        row.push(cell);
        if (row.some(c => c.trim())) rows.push(row);
        return rows;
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
                payment_mode: this.state.poModeFilter,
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

    get poPageNumbers() {
        const max = Math.min(this.state.poPages, 3);
        const nums = [];
        for (let i = 1; i <= max; i++) nums.push(i);
        return nums;
    }

    async poGoPage(p) {
        if (p < 1 || p > this.state.poPages) return;
        await this._loadPayout(p);
    }

    get poPaymentModes() {
        return ['Bank Transfer', 'Cheque', 'Cash'];
    }

    get filteredPoList() {
        return this.state.poList;
    }

    // ---- Reimagined Payout grid: sorting, column filters, status chips ----

    get poColumns() {
        return [
            { key: 'id', label: 'ID', sort: true, filter: true },
            { key: 'department', label: 'Department', sort: true, filter: true },
            { key: 'designation', label: 'Designation', sort: true, filter: true },
            { key: 'location', label: 'Location', sort: true, filter: true },
            { key: 'payment_mode', label: 'Payment Mode', sort: true, filter: true },
            { key: 'bank', label: 'Bank', sort: true, filter: true },
            { key: 'ifsc', label: 'IFSC', sort: false, filter: true },
            { key: 'account', label: 'Account No.', sort: false, filter: true },
            { key: 'payout_date', label: 'Payout Date', sort: true, filter: true },
            { key: 'utr', label: 'UTR No.', sort: false, filter: true },
            { key: 'txn', label: 'Txn Details', sort: false, filter: true },
            { key: 'net_pay', label: 'Net Pay', sort: false, filter: false },
        ];
    }

    poCellValue(row, key) {
        switch (key) {
            case 'id': return row.emp_code || row.entry_id || '';
            case 'bank': return row.bank_name || row.bank_branch_name || '';
            case 'ifsc': return row.ifsc_code || '';
            case 'account': return row.bank_account || '';
            case 'utr': return row.utr_no || '';
            case 'txn': return row.payout_transaction_ref || '';
            case 'status': return row.status_label || '';
            default: return row[key] ?? '';
        }
    }

    get poRows() {
        let rows = this.filteredPoList;
        const filters = this.state.poColFilters;
        for (const key of Object.keys(filters)) {
            const q = (filters[key] || '').trim().toLowerCase();
            if (q) rows = rows.filter(r => String(this.poCellValue(r, key)).toLowerCase().includes(q));
        }
        const col = this.state.poSortCol;
        if (col) {
            const dir = this.state.poSortDir === 'asc' ? 1 : -1;
            rows = [...rows].sort((a, b) =>
                String(this.poCellValue(a, col)).localeCompare(String(this.poCellValue(b, col)), undefined, { numeric: true }) * dir);
        }
        return rows;
    }

    poSort(col) {
        if (this.state.poSortCol === col) {
            this.state.poSortDir = this.state.poSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            this.state.poSortCol = col;
            this.state.poSortDir = 'asc';
        }
    }

    poToggleColFilter(key) {
        this.state.poFilterOpen = this.state.poFilterOpen === key ? '' : key;
    }

    poSetColFilter(key, val) {
        this.state.poColFilters = { ...this.state.poColFilters, [key]: val };
    }

    poChipClass(status) {
        return { paid: 'cg', failed: 'cr', initiated: 'cw', pending: 'cw',
                 uncertain: 'cw', approval_pending: 'cw' }[status] || 'ci';
    }

    toggleAllPoUnpaid(ev) {
        this.state.poSelectedIds = ev.target.checked
            ? this.poRows.filter(r => r.payout_pay_status === 'unpaid').map(r => r.id) : [];
        this._recalcPoNetPay();
    }

    togglePoModeDrop(ev) {
        ev.stopPropagation();
        this.state.poShowModeDrop = !this.state.poShowModeDrop;
    }

    setPoModeFilter(mode) {
        this.state.poModeFilter = mode;
        this.state.poShowModeDrop = false;
        this.state.poSelectedIds = [];
        this._loadPayout(1);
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

    openPoStatusModal(row) {
        this.state.poBulkMode = false;
        this.state.poStatusEditRow = row;
        this.state.poStatusNewValue = '';
        this.state.poStatusTransactionRef = row.payout_transaction_ref || '';
        this.state.poStatusReason = '';
        this.state.poShowStatusModal = true;
    }
    openPoBulkStatusModal() {
        if (!this.state.poSelectedIds.length) return;
        this.state.poBulkMode = true;
        this.state.poStatusEditRow = null;
        this.state.poStatusNewValue = '';
        this.state.poStatusTransactionRef = '';
        this.state.poStatusReason = '';
        this.state.poShowStatusModal = true;
    }
    closePoStatusModal() {
        this.state.poShowStatusModal = false;
        this.state.poStatusEditRow = null;
        this.state.poBulkMode = false;
    }
    onPoStatusNewValueChange(ev) { this.state.poStatusNewValue = ev.target.value; }
    onPoStatusTransactionInput(ev) { this.state.poStatusTransactionRef = ev.target.value; }
    onPoStatusReasonInput(ev) { this.state.poStatusReason = ev.target.value; }
    async savePoStatus() {
        if (!this.state.poStatusNewValue) return;
        if (this.state.poBulkMode) {
            const ids = this.state.poSelectedIds;
            for (const id of ids) {
                try {
                    const updated = await this.rpc('/kredily/payout/update_status', {
                        record_id: id,
                        new_status: this.state.poStatusNewValue,
                        transaction_ref: this.state.poStatusTransactionRef,
                        reason: this.state.poStatusReason,
                    });
                    if (updated) {
                        const idx = this.state.poList.findIndex(r => r.id === id);
                        if (idx !== -1) this.state.poList[idx] = updated;
                    }
                } catch (e) { console.error('Payout bulk status update error', e); }
            }
            this.closePoStatusModal();
            return;
        }
        const row = this.state.poStatusEditRow;
        if (!row) return;
        try {
            const updated = await this.rpc('/kredily/payout/update_status', {
                record_id: row.id,
                new_status: this.state.poStatusNewValue,
                transaction_ref: this.state.poStatusTransactionRef,
                reason: this.state.poStatusReason,
            });
            if (updated) {
                const idx = this.state.poList.findIndex(r => r.id === row.id);
                if (idx !== -1) this.state.poList[idx] = updated;
            }
        } catch (e) { console.error('Payout status update error', e); }
        this.closePoStatusModal();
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

    get isFutureMonth() {
        const now = new Date();
        const nowKey = now.getFullYear() * 12 + now.getMonth();
        const selectedKey = this.state.currentYear * 12 + (this.state.currentMonth - 1);
        return selectedKey > nowKey;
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

    onVariableSearch(ev) { this.state.variableSearch = ev.target.value; this.state.variablePage = 1; }

    // Client-side paging for the Variable / Adhoc tabs
    _buildPager(total, page, per) {
        const pages = Math.max(1, Math.ceil(total / per));
        page = Math.min(pages, Math.max(1, page || 1));
        const from = total ? (page - 1) * per + 1 : 0;
        const to = Math.min(page * per, total);
        const numbers = [];
        if (pages <= 7) {
            for (let i = 1; i <= pages; i++) numbers.push(i);
        } else {
            numbers.push(1);
            if (page > 4) numbers.push('...');
            for (let i = Math.max(2, page - 2); i <= Math.min(pages - 1, page + 2); i++) numbers.push(i);
            if (page < pages - 3) numbers.push('...');
            numbers.push(pages);
        }
        return { page, pages, total, from, to, numbers };
    }

    get variablePager() {
        return this._buildPager(this.filteredVariableList.length, this.state.variablePage, this.state.variablePerPage);
    }
    get adhocPager() {
        return this._buildPager(this.filteredAdhocList.length, this.state.adhocPage, this.state.adhocPerPage);
    }
    get pagedVariableList() {
        const { page } = this.variablePager;
        const per = this.state.variablePerPage;
        return this.filteredVariableList.slice((page - 1) * per, page * per);
    }
    get pagedAdhocList() {
        const { page } = this.adhocPager;
        const per = this.state.adhocPerPage;
        return this.filteredAdhocList.slice((page - 1) * per, page * per);
    }
    variablePagerGo(p) {
        if (typeof p === 'number' && p >= 1 && p <= this.variablePager.pages) this.state.variablePage = p;
    }
    adhocPagerGo(p) {
        if (typeof p === 'number' && p >= 1 && p <= this.adhocPager.pages) this.state.adhocPage = p;
    }
    onVariablePerPageChange(ev) {
        this.state.variablePerPage = parseInt(ev.target.value, 10) || 25;
        this.state.variablePage = 1;
    }
    onAdhocPerPageChange(ev) {
        this.state.adhocPerPage = parseInt(ev.target.value, 10) || 25;
        this.state.adhocPage = 1;
    }

    // Add / Edit Adhoc Entry modal (new UI)
    onAdhocComponentChange(ev) {
        const v = ev.target.value;
        this.state.dialogForm.component_name = v;
        // salary advances are recovered from pay; everything else here is an earning
        this.state.dialogForm.component_type = /advance/.test(v) ? 'deduction' : 'earning';
    }

    get adhocDialogValid() {
        const f = this.state.dialogForm || {};
        if (!(f.employee_name || '').trim() || !f.component_name) return false;
        const amt = safeEval(f.amount);
        return !!amt || amt === 0 ? String(f.amount || '').trim() !== '' : false;
    }

    // ── Adhoc tab ─────────────────────────────────────────────

    get filteredAdhocList() {
        const q = (this.state.adhocSearch || '').toLowerCase();
        if (!q) return this.state.adhocList;
        return this.state.adhocList.filter(r =>
            (r.employee_name || '').toLowerCase().includes(q)
        );
    }

    onAdhocSearch(ev) { this.state.adhocSearch = ev.target.value; this.state.adhocPage = 1; }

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
            component_name: this.state.uiVersion === 'legacy' ? 'incentive' : '',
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
        if (String(form.amount == null ? '' : form.amount).trim() === '' || (!amount && amount !== 0)) {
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

    // ── Reimagined Wage based inputs ──────────────────────────

    get wgRows() {
        const col = this.state.wgSortCol;
        const rows = [...this.state.wgList];
        if (!col) return rows;
        const dir = this.state.wgSortDir === 'asc' ? 1 : -1;
        return rows.sort((a, b) =>
            String(a[col] ?? '').localeCompare(String(b[col] ?? ''), undefined, { numeric: true }) * dir);
    }

    wgSort(col) {
        if (this.state.wgSortCol === col) {
            this.state.wgSortDir = this.state.wgSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            this.state.wgSortCol = col;
            this.state.wgSortDir = 'asc';
        }
    }

    get wgP2WageLabel() {
        return { hourly_wage: 'Hourly Wage', daily_wage: 'Daily Wage', job_based_wage: 'Job Rate' }[this.state.wgTab] || 'Wage';
    }

    get wgP2UnitsLabel() {
        return {
            hourly_wage: 'No. of Hours Worked',
            daily_wage: 'No. of Days Worked',
            job_based_wage: 'No. of Jobs Worked',
        }[this.state.wgTab] || 'Units Worked';
    }

    get wgEmptyText() {
        return {
            hourly_wage: 'No hourly wage employees for this cycle',
            daily_wage: 'No daily wage employees for this cycle',
            job_based_wage: 'No job wage employees for this cycle',
        }[this.state.wgTab] || 'No employees for this cycle';
    }

    get wgEmptyIcon() {
        return { hourly_wage: '\u23F1', daily_wage: '\u{1F4C5}', job_based_wage: '\u2699' }[this.state.wgTab] || '\u2699';
    }

    async wgResetRow(row) {
        try {
            const updated = await this.rpc('/kredily/wage_input/update', {
                record_id: row.id, wage_amount: 0, hours_or_days: 0, overtime_amount: 0, overtime_hours: 0,
            });
            if (updated) {
                const idx = this.state.wgList.findIndex(r => r.id === row.id);
                if (idx !== -1) this.state.wgList[idx] = updated;
            }
        } catch (e) { console.error('WG reset error', e); }
    }

    _wgCsvHeader() {
        return ['ID', 'Employee', this.wgP2WageLabel, this.wgP2UnitsLabel, 'Overtime Amount', 'Overtime Hours'];
    }

    async wgExportCsv() {
        let rows = this.state.wgList;
        try {
            const r = await this.rpc('/kredily/wage_input/list', {
                payroll_id: this.state.payrollId, tab: this.state.wgTab,
                page: 1, per_page: 100000, search: this.state.wgSearch,
            });
            rows = r.rows || rows;
        } catch (e) { console.error('WG export fetch error', e); }
        // Header-only file when empty, so it doubles as the import template.
        const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const csv = [this._wgCsvHeader(),
            ...rows.map(r => [r.entry_id, r.employee_name, r.wage_amount, r.hours_or_days,
                              r.overtime_amount, r.overtime_hours])]
            .map(row => row.map(q).join(',')).join('\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        a.download = `${this.state.wgTab}_inputs.csv`;
        a.click();
    }

    wgImportOpen() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.csv';
        input.onchange = async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            try {
                const rows = this._wgParseCsv(await file.text());
                if (!rows.length) throw new Error('empty');
                const res = await this.rpc('/kredily/wage_input/import', {
                    payroll_id: this.state.payrollId, tab: this.state.wgTab, rows,
                });
                const skipped = (res.skipped || []).length;
                this.state.wgImportOk = true;
                this.state.wgImportMsg = `Imported ${res.updated} row(s)` + (skipped ? `, skipped ${skipped} not matching an employee on this tab.` : '.');
                await this._loadWageInputs(1);
            } catch (err) {
                console.error('WG import error', err);
                this.state.wgImportOk = false;
                this.state.wgImportMsg = 'Could not import that file. Use the exported CSV as the template.';
            }
        };
        input.click();
    }

    // Minimal CSV reader (quoted fields, "" escapes). Skips the header row.
    _wgParseCsv(text) {
        const rows = [];
        let row = [], cell = '', inQ = false;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (inQ) {
                if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
                else if (ch === '"') inQ = false;
                else cell += ch;
            } else if (ch === '"') inQ = true;
            else if (ch === ',') { row.push(cell); cell = ''; }
            else if (ch === '\n' || ch === '\r') {
                if (ch === '\r' && text[i + 1] === '\n') i++;
                row.push(cell); cell = '';
                if (row.some(c => c.trim())) rows.push(row);
                row = [];
            } else cell += ch;
        }
        row.push(cell);
        if (row.some(c => c.trim())) rows.push(row);
        return rows.slice(1).map(r => ({
            id: r[0], employee: r[1], wage_amount: r[2], hours_or_days: r[3],
            overtime_amount: r[4], overtime_hours: r[5],
        }));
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
    }
    onTxEditAmount(ev) { this.state.txEditAmount = ev.target.value; }
    cancelTxEdit() { this.state.txEditId = null; }
    onTxEditKeydown(ev) {
        if (ev.key === 'Enter') this.saveTxEdit(this.state.txEditId);
        if (ev.key === 'Escape') this.cancelTxEdit();
    }

    async saveTxEdit(id) {
        const raw = String(this.state.txEditAmount).trim();
        try {
            const updated = await this.rpc('/kredily/tax_override/save', {
                payroll_id: this.state.payrollId,
                employee_id: id,
                tab: this.state.txTab,
                amount: raw === '' ? null : parseFloat(raw) || 0,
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

    toggleDeclFinYear() { this.state.declFinYearOpen = !this.state.declFinYearOpen; }
    selectDeclFinYear(yr) { this.state.declFinYear = yr; this.state.declFinYearOpen = false; }
    toggleDeclExportPopup() { this.state.declShowExportPopup = !this.state.declShowExportPopup; }
    closeDeclExportPopup() { this.state.declShowExportPopup = false; }
    doDeclExport() { this.state.declShowExportPopup = false; }
    openDeclDownloadModal() { this.state.declShowDownloadModal = true; }
    closeDeclDownloadModal() { this.state.declShowDownloadModal = false; }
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

    // ── Tax Override: Add Employee dialog (Income Tax & PT) ────

    openTxAddDialog() {
        this.state.txAddEmpName = '';
        this.state.txAddEmpId = null;
        this.state.txAddAmount = '';
        this.state.txAddError = '';
        this.state.txAddSuggestions = [];
        this.state.txAddShowSuggestions = false;
        this.state.txAddHighlightIdx = -1;
        this.state.txAddShowDialog = true;
    }

    closeTxAddDialog() {
        this.state.txAddShowDialog = false;
        this.state.txAddShowSuggestions = false;
    }

    async onTxAddEmpInput(ev) {
        const q = ev.target.value;
        this.state.txAddEmpName = q;
        this.state.txAddEmpId = null;
        if (!q.trim()) {
            this.state.txAddSuggestions = [];
            this.state.txAddShowSuggestions = false;
            return;
        }
        try {
            const res = await this.rpc('/kredily/tax_override/employees/search', { query: q, limit: 15 });
            this.state.txAddSuggestions = res || [];
            this.state.txAddHighlightIdx = -1;
            this.state.txAddShowSuggestions = this.state.txAddSuggestions.length > 0;
        } catch (e) { console.error('TX employee search error', e); }
    }

    onTxAddEmpFocus() {
        if (this.state.txAddSuggestions.length > 0) this.state.txAddShowSuggestions = true;
    }

    onTxAddEmpKeydown(ev) {
        const list = this.state.txAddSuggestions;
        if (!this.state.txAddShowSuggestions || !list.length) return;
        if (ev.key === 'ArrowDown') {
            ev.preventDefault();
            this.state.txAddHighlightIdx = Math.min(this.state.txAddHighlightIdx + 1, list.length - 1);
        } else if (ev.key === 'ArrowUp') {
            ev.preventDefault();
            this.state.txAddHighlightIdx = Math.max(this.state.txAddHighlightIdx - 1, 0);
        } else if (ev.key === 'Enter' && this.state.txAddHighlightIdx >= 0) {
            ev.preventDefault();
            this.selectTxAddEmp(list[this.state.txAddHighlightIdx]);
        } else if (ev.key === 'Escape') {
            this.state.txAddShowSuggestions = false;
        }
    }

    selectTxAddEmp(row) {
        this.state.txAddEmpName = row.name;
        this.state.txAddEmpId = row.id;
        this.state.txAddShowSuggestions = false;
        this.state.txAddSuggestions = [];
        this.state.txAddHighlightIdx = -1;
    }

    onTxAddAmountInput(ev) { this.state.txAddAmount = ev.target.value; }

    async saveTxAddDialog() {
        if (!this.state.txAddEmpId) {
            this.state.txAddError = 'Please select an employee.';
            return;
        }
        this.state.txAddError = '';
        try {
            const created = await this.rpc('/kredily/tax_override/create', {
                payroll_id: this.state.payrollId,
                employee_id: this.state.txAddEmpId,
                tab: this.state.txTab,
                amount: parseFloat(this.state.txAddAmount) || 0,
                amount_ytd: 0,
            });
            if (!created) {
                this.state.txAddError = 'This employee is no longer active and cannot be added.';
                return;
            }
            const idx = this.state.txList.findIndex(r => r.id === created.id);
            if (idx === -1) {
                this.state.txList = [...this.state.txList, created];
                this.state.txTotal += 1;
            } else {
                this.state.txList[idx] = created;
            }
            this.state.txAddShowDialog = false;
        } catch (e) {
            console.error('TX add employee error', e);
            this.state.txAddError = 'Failed to save. Please try again.';
        }
    }

    // ── Assign Structure ──────────────────────────────────────

    async _loadAssignStructure(page) {
        const p = page || this.state.asPage;
        this.state.asLoading = true;
        try {
            const r = await this.rpc('/kredily/assign_structure/list', {
                page: p,
                per_page: this.state.asPerPage,
                search: this.state.asSearch,
                annual: this.state.asAnnual,
                department_id: this.state.asDeptId || null,
                structure_id: this.state.asFilterStructId || null,
            });
            this.state.asComponents  = r.components  || [];
            this.state.asDepartments = r.departments || [];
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

    setDeclPageTab(tab) {
        this.state.declPageTab = tab;
        this.state.declSearch = '';
        this.state.declPage = 1;
        this.state.declSelectedIds = [];
        if (tab === 'deduction') this.state.dedInnerTab = 'sec80c';
        if (tab === 'tax_scheme') this._loadDeclarations();
        if (tab === 'forms') { this.loadForm12bb(); this.loadForm16Admin(); }
    }

    async loadForm12bb() {
        try {
            this.state.form12bbRows = await this.rpc('/kredily/declaration/form12bb', {
                financial_year: this.state.declFinYear, search: '' });
        } catch (e) { console.error('Form 12BB load error:', e); }
    }
    async loadForm16Admin() {
        try {
            this.state.form16Rows = await this.rpc('/kredily/form16/list', {
                fy: this.state.declFinYear.replace(/\s/g, ''), search: '' });
        } catch (e) { console.error('Form 16 load error:', e); }
    }

    async _loadDeclarations() {
        try {
            const r = await this.rpc('/kredily/declaration/list', {
                financial_year: this.state.declFinYear,
                page: this.state.declPage,
                per_page: this.state.declPerPage,
                search: this.state.declSearch,
            });
            this.state.declTaxSchemeRows = r.rows || [];
        } catch (e) { console.error('Declaration load error:', e); }
    }

    async declSetStatus(row, status) {
        try {
            const r = await this.rpc('/kredily/declaration/set_status', { decl_id: row.id, status });
            if (r && r.success) {
                row.status = r.status;
                const labels = { pending: 'Pending', submitted: 'Submitted', approved: 'Approved', rejected: 'Rejected' };
                row.status_label = labels[r.status] || r.status;
            }
        } catch (e) { console.error('Declaration status update error:', e); }
    }

    setDedInnerTab(tab) {
        this.state.dedInnerTab = tab;
        this.state.declRows = [];
        this.state.declSelectedIds = [];
        this.state.declPage = 1;
    }

    declToggleAll(ev) {
        const rows = this.state.declPageTab === 'tax_scheme' ? this.state.declTaxSchemeRows : this.state.declRows;
        if (ev.target.checked) {
            this.state.declSelectedIds = rows.map(r => r.id);
        } else {
            this.state.declSelectedIds = [];
        }
    }

    declToggleRow(id) {
        const idx = this.state.declSelectedIds.indexOf(id);
        if (idx === -1) this.state.declSelectedIds.push(id);
        else this.state.declSelectedIds.splice(idx, 1);
    }

    onDeclSearch(ev) {
        this.state.declSearch = ev.target.value;
        if (this.state.declPageTab === 'tax_scheme') this._loadDeclarations();
    }

    async declBulkApprove() {
        const rows = this.state.declTaxSchemeRows.filter(r => this.state.declSelectedIds.includes(r.id));
        for (const row of rows) {
            await this.declSetStatus(row, 'approved');
        }
    }

    getDeclTabLabel() {
        const map = {
            tax_scheme: 'Tax Scheme', hra: 'HRA', deduction: 'Deduction',
            house_property: 'Income/Loss from House Property', lta: 'LTA',
            prev_employer: 'Income from Previous Employer',
            reimbursements: 'Reimbursements', forms: 'Forms',
        };
        return map[this.state.declPageTab] || 'Tax Scheme';
    }

    declSort(col) {
        if (this.state.declSortCol === col) {
            this.state.declSortDir = this.state.declSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            this.state.declSortCol = col;
            this.state.declSortDir = 'asc';
        }
        this.state.declRows = [...this.state.declRows].sort((a, b) => {
            const av = a[col] || '';
            const bv = b[col] || '';
            const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
            return this.state.declSortDir === 'asc' ? cmp : -cmp;
        });
    }

    asOpenExportModal() {
        this.state.asExportModalOpen = true;
    }

    asCloseExportModal() {
        this.state.asExportModalOpen = false;
    }

    openAsDeleteConfirm(row) {
        this.state.asDeleteRowId = row.id;
        this.state.asDeleteRowName = row.name;
        this.state.asDeleteConfirmOpen = true;
    }

    closeAsDeleteConfirm() {
        this.state.asDeleteConfirmOpen = false;
        this.state.asDeleteRowId = null;
        this.state.asDeleteRowName = '';
    }

    async confirmAsDelete() {
        try {
            await this.rpc('/kredily/assign_structure/unassign', { employee_id: this.state.asDeleteRowId });
        } catch(e) {}
        this.closeAsDeleteConfirm();
        await this._loadAssignStructure(this.state.asPage);
    }

    asToggleImportModal() {
        this.state.asImportModalOpen = !this.state.asImportModalOpen;
        this.state.asImportMsg = '';
    }

    asSelectFile() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.xlsx,.csv,.xls';
        input.onchange = (e) => {
            const file = e.target.files[0];
            if (file) {
                this.state.asImportMsg = 'File selected: ' + file.name;
                this.state.asImportMsgType = 'kd-as-import-msg-info';
            }
        };
        input.click();
    }

    asDownloadFormat() {
        this.state.asImportMsg = 'Download started.';
        this.state.asImportMsgType = 'kd-as-import-msg-info';
    }

    // Every row matching the current search / department / structure filters (all pages).
    async _fetchAllAsRows() {
        const r = await this.rpc('/kredily/assign_structure/list', {
            page: 1,
            per_page: 100000,
            search: this.state.asSearch,
            annual: this.state.asAnnual,
            department_id: this.state.asDeptId || null,
            structure_id: this.state.asFilterStructId || null,
        });
        return r || { rows: [], components: [] };
    }

    async asExport() {
        let rows = this.state.asRows;
        let comps = this.state.asComponents;
        try {
            const all = await this._fetchAllAsRows();
            rows = all.rows || rows;
            comps = all.components || comps;
        } catch (e) {
            console.error('AS export fetch error:', e);
        }
        if (!rows.length) return;
        const header = ['ID', 'Employee Name', 'Structure', 'CTC / Wage', ...comps];
        const body = rows.map(r => [
            r.entry_id || r.emp_code, r.name, (r.rules_applied || []).join('; '), r.ctc,
            ...comps.map(c => (r.comps && r.comps[c]) || 0),
        ]);
        const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const csv = [header, ...body].map(row => row.map(q).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'salary_view.csv';
        a.click();
    }

    onAsSearch(ev) {
        this.state.asSearch = ev.target.value;
        clearTimeout(this._asSearchTimer);
        this._asSearchTimer = setTimeout(() => this._loadAssignStructure(1), 350);
    }

    get asShowingLabel() {
        const { asTotal, asPage, asRows, asPerPage } = this.state;
        if (!asTotal || !asRows.length) return 'Showing 0–0 of 0';
        const start = (asPage - 1) * asPerPage + 1;
        return `Showing ${start}–${start + asRows.length - 1} of ${asTotal}`;
    }

    // Three-page window around the current page, followed by "…" (jump to last) when more remain.
    get asPageNumbers() {
        const { asPage, asPages } = this.state;
        const first = Math.max(1, Math.min(asPage - 1, asPages - 2));
        const out = [];
        for (let i = first; i <= Math.min(asPages, first + 2); i++) out.push(i);
        return out;
    }

    get asHasMorePages() {
        const nums = this.asPageNumbers;
        return nums.length > 0 && nums[nums.length - 1] < this.state.asPages;
    }

    onAsPerPage(ev) {
        this.state.asPerPage = parseInt(ev.target.value, 10) || 25;
        this._loadAssignStructure(1);
    }

    onAsDeptChange(ev) {
        this.state.asDeptId = ev.target.value;
        this._loadAssignStructure(1);
    }

    onAsStructFilterChange(ev) {
        this.state.asFilterStructId = ev.target.value;
        this._loadAssignStructure(1);
    }

    async _loadAsFilterStructures() {
        try {
            this.state.asFilterStructures = await this.rpc('/kredily/assign_structure/structures', {}) || [];
        } catch (e) {
            this.state.asFilterStructures = [];
        }
    }

    // People & Salaries has no checkbox column: click rows to pick employees,
    // otherwise "Assign Structure" applies to everyone in the current view.
    async asOpenAssign() {
        if (!this.state.asSelectedIds.length) {
            try {
                const all = await this._fetchAllAsRows();
                this.state.asSelectedIds = (all.rows || []).map(r => r.id);
            } catch (e) {
                this.state.asSelectedIds = this.state.asRows.map(r => r.id);
            }
        }
        return this.openAssignStructureDialog();
    }

    asFormatMoney(val) {
        if (val === null || val === undefined || val === 0) return '—';
        return '₹' + this.formatNumber(val);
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

    get asColumnDefs() {
        return [
            { key: 'ctc', label: 'CTC / Wage' },
            { key: 'overtime', label: 'Overtime' },
            { key: 'basic', label: 'Basic' },
            { key: 'hra', label: 'HRA' },
            { key: 'employee_pf', label: 'Employee PF' },
            { key: 'employee_esi', label: 'Employee ESI' },
            { key: 'esi_employer', label: 'ESI Employer' },
            { key: 'pf_employer', label: 'PF Employer' },
            { key: 'special', label: 'Special Allowances' },
            { key: 'medical_allowance', label: 'Medical Allowance' },
            { key: 'hostel_allowance', label: 'Hostel Allowance' },
            { key: 'petrol_allowance', label: 'Petrol Allowance' },
        ];
    }

    toggleAsColumnsDropdown() { this.state.asColumnsDropdownOpen = !this.state.asColumnsDropdownOpen; }

    toggleAsColumn(key) { this.state.asVisibleColumns[key] = !this.state.asVisibleColumns[key]; }

    get asPaginationLabel() {
        const { asTotal, asPage, asRows } = this.state;
        if (!asTotal) return '0 to 0 of 0';
        const start = (asPage - 1) * this.state.asPerPage + 1;
        const end   = start + asRows.length - 1;
        return `${start} to ${end} of ${asTotal}`;
    }

    asGoPage(p) {
        if (p < 1 || p > this.state.asPages) return;
        this._loadAssignStructure(p);
    }

    asFormatVal(val) {
        if (val === null || val === undefined || val === 0) return '—';
        return this.formatNumber(val);
    }

    // ── Assign Structure – Inline cell edit ───────────────────
    startAsCellEdit(rowId, field, val) {
        this.state.asCellEdit = { rowId, field, val: val !== null && val !== undefined ? String(val) : '' };
    }
    saveAsCellEdit() {
        const { rowId, field, val } = this.state.asCellEdit;
        if (!rowId || !field) return;
        const row = this.state.asRows.find(r => r.id === rowId);
        if (row) {
            const numFields = ['ctc','overtime','basic','hra','travel','medical','esi_employer','pf_employer','special','employee_pf','employee_esi','medical_allowance','hostel_allowance','petrol_allowance'];
            row[field] = numFields.includes(field) ? (parseFloat(val) || 0) : val;
        }
        this.state.asCellEdit = { rowId: null, field: null, val: '' };
    }
    onCellKeydown(ev) {
        if (ev.key === 'Enter') this.saveAsCellEdit();
        if (ev.key === 'Escape') this.cancelAsCellEdit();
    }
    cancelAsCellEdit() {
        this.state.asCellEdit = { rowId: null, field: null, val: '' };
    }

    // ── Assign Structure – Edit modal ─────────────────────────

    openAsEditModal(row) {
        this.state.asCellEdit = { rowId: null, field: null, val: '' };
        this.state.asEditEmpId          = row.id;
        this.state.asEditEmpName        = row.name;
        this.state.asEditEffectiveDate  = row.effective_date || '';
        this.state.asEditCtc            = row.ctc      !== null ? String(row.ctc)      : '';
        this.state.asEditOvertime       = row.overtime !== null ? String(row.overtime) : '';
        this.state.asEditBasic          = String(Math.round((row.ctc || 0) * 0.45));
        this.state.asEditHra            = row.hra      !== null ? String(row.hra)      : '';
        this.state.asShowEditModal      = true;
    }

    closeAsEditModal() { this.state.asShowEditModal = false; }

    async saveAsEdit() {
        const annualCtc = parseFloat(this.state.asEditCtc) || 0;
        const monthlyWage = this.state.asAnnual ? annualCtc / 12 : annualCtc;
        try {
            const res = await this.rpc('/kredily/assign_structure/update', {
                employee_id:    this.state.asEditEmpId,
                wage:           monthlyWage,
                effective_date: this.state.asEditEffectiveDate || null,
            });
            if (res && res.success === false) {
                throw new Error(res.error || 'Update failed');
            }
            await this._loadAssignStructure(this.state.asPage);
        } catch (e) {
            console.error('AS update error:', e);
            // Optimistic local update on failure
            const idx = this.state.asRows.findIndex(r => r.id === this.state.asEditEmpId);
            if (idx !== -1) {
                const row = this.state.asRows[idx];
                if (this.state.asEditCtc      !== '') row.ctc      = annualCtc;
                if (this.state.asEditOvertime !== '') row.overtime  = parseFloat(this.state.asEditOvertime) || 0;
                row.basic = Math.round(annualCtc * 0.45);
                if (this.state.asEditHra      !== '') row.hra       = parseFloat(this.state.asEditHra)      || 0;
            }
        }
        this.state.asShowEditModal = false;
    }

    // ── Assign Structure – Assign dialog ──────────────────────

    async openAssignStructureDialog() {
        if (!this.state.asSelectedIds.length) {
            this.state.asPopup = { type: 'info', title: 'Info', message: 'Select at least One Employee' };
            return;
        }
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

    closeAsPopup() { this.state.asPopup = null; }

    onChangeAssignStructureSelect(ev) {
        this.state.asAssignStructureId = parseInt(ev.target.value) || null;
        this.state.asAssignError = '';
    }

    async saveAssignStructure() {
        if (!this.state.asAssignStructureId) {
            this.state.asAssignError = 'Please select a salary structure.';
            return;
        }
        if (!this.state.asAssignEffectiveDate) {
            this.state.asPopup = { type: 'error', title: 'Error', message: 'Select an effective date.' };
            return;
        }
        if (!confirm('Are you sure you want to assign this structure?')) return;
        try {
            const r = await this.rpc('/kredily/assign_structure/assign', {
                employee_ids:   this.state.asSelectedIds,
                structure_id:   this.state.asAssignStructureId,
                effective_date: this.state.asAssignEffectiveDate || null,
            });
            this.state.asShowAssignDialog = false;
            this.state.asAssignResult = { passed: r.passed || [], failed: r.failed || [] };
            await this._loadAssignStructure(this.state.asPage);
        } catch (e) {
            this.state.asAssignError = 'Failed to assign structure. Please try again.';
            console.error('AS assign error:', e);
        }
    }

    closeAsAssignResult() { this.state.asAssignResult = null; }

    // ── Create Structure ──────────────────────────────────────

    get csSelectedStructure() {
        if (!this.state.csSelectedId) return null;
        return this.state.csStructures.find(s => s.id === this.state.csSelectedId) || null;
    }

    get csPreviewCtcDisplay() {
        return this.formatNumber(this.state.csPreviewCtc);
    }

    onCsPreviewCtcInput(ev) {
        const digits = ev.target.value.replace(/[^0-9]/g, '');
        this.state.csPreviewCtc = digits ? parseInt(digits, 10) : 0;
    }

    // Sample breakup: only the earning(s) whose calculation is "Balancing
    // Amount of CTC" are shown, each at a flat 100% of the entered CTC.
    get csPreviewBreakup() {
        const s = this.csSelectedStructure;
        if (!s) return [];
        const earnings = s.earnings || [];
        const monthlyCtc = Math.round((this.state.csPreviewCtc || 0) / 12);
        return earnings
            .filter(e => /balancing amount of ctc/i.test((e.calc || '').trim()))
            .map(e => ({ name: e.name, pct: 100, amount: monthlyCtc }));
    }

    async openCsAssign() {
        this.state.asSearch = '';
        this.state.asDeptId = '';
        this.state.asSelectedIds = [];
        this.state.asAssignStructureId = null;
        this.state.asAssignEffectiveDate = this._todayIso();
        this.state.asAssignError = '';
        this.state.asBigAssignOpen = true;
        await this._loadAssignStructure(1);
        try {
            this.state.asStructureList = await this.rpc('/kredily/assign_structure/structures', {}) || [];
        } catch (e) {
            this.state.asStructureList = [];
        }
    }

    closeBigAssignModal() { this.state.asBigAssignOpen = false; }

    selectAllAsRows() { this.state.asSelectedIds = this.state.asRows.map(r => r.id); }

    clearAsSelection() { this.state.asSelectedIds = []; }

    async saveBigAssignStructure() {
        if (!this.state.asAssignStructureId) {
            this.state.asAssignError = 'Please select a salary structure.';
            return;
        }
        if (!this.state.asAssignEffectiveDate) {
            this.state.asAssignError = 'Select an effective date.';
            return;
        }
        if (!this.state.asSelectedIds.length) {
            this.state.asAssignError = 'Select at least one employee.';
            return;
        }
        try {
            const r = await this.rpc('/kredily/assign_structure/assign', {
                employee_ids: this.state.asSelectedIds,
                structure_id: this.state.asAssignStructureId,
                effective_date: this.state.asAssignEffectiveDate || null,
            });
            this.state.asBigAssignOpen = false;
            const passed = (r.passed || []).length;
            const failed = r.failed || [];
            alert(`Assigned to ${passed} employee(s).` + (failed.length ? ` Failed: ${failed.join(', ')}` : ''));
            await this.loadSalaryStructures();
        } catch (e) {
            this.state.asAssignError = 'Failed to assign structure. Please try again.';
            console.error('Big assign error:', e);
        }
    }

    selectCsStructure(id) {
        this.state.csSelectedId = id;
        this.state.csShowCreateTypes = false;
        this.state.csEditingName = false;
    }

    toggleCsCreateTypes() {
        this.state.csShowCreateTypes = !this.state.csShowCreateTypes;
        if (this.state.csShowCreateTypes) {
            this.state.csNewStructureName = '';
            this.state.csCreateType = 'regular';
            this.state.csCreateError = '';
        }
    }

    onCsNewStructureNameInput(ev) {
        this.state.csNewStructureName = ev.target.value;
        this.state.csCreateError = '';
    }

    async deleteCsStructure(id) {
        if (!confirm('Delete this salary structure?')) return;
        try {
            const res = await this.rpc('/kredily/salary_structure/delete', { structure_id: id });
            if (res && res.success) {
                await this.loadSalaryStructures();
            } else {
                alert((res && res.error) || 'Failed to delete structure.');
            }
        } catch(e) {
            console.error('Delete structure error:', e);
            alert('Server error: ' + (e.message || e));
        }
    }

    async createCsStructure() {
        const label = this.state.csNewStructureName.trim();
        if (!label) {
            this.state.csCreateError = 'Enter a structure name.';
            return;
        }
        try {
            const res = await this.rpc('/kredily/salary_structure/create', { name: label, type: this.state.csCreateType });
            if (res && res.success) {
                this.state.csShowCreateTypes = false;
                await this.loadSalaryStructures();
                this.state.csSelectedId = res.id;
            } else {
                alert((res && res.error) || 'Failed to create structure.');
            }
        } catch(e) {
            console.error('Create structure error:', e);
            alert('Server error: ' + (e.message || e));
        }
    }

    async setCsDefault(id) {
        try {
            const res = await this.rpc('/kredily/salary_structure/set_default', { structure_id: id });
            if (res && res.success) {
                this.state.csStructures.forEach(s => { s.isDefault = (s.id === id); });
            }
        } catch(e) {
            console.error('Set default structure error:', e);
        }
    }

    async removeCsStructure(id) {
        await this.deleteCsStructure(id);
    }

    startCsEditName() {
        const s = this.csSelectedStructure;
        if (!s) return;
        this.state.csNameInput = s.name;
        this.state.csDescriptionInput = s.description || '';
        this.state.csEarningsInput = JSON.parse(JSON.stringify(s.earnings || []));
        this.state.csDeductionsInput = JSON.parse(JSON.stringify(s.deductions || []));
        this.state.csEditingName = true;
    }

    cancelCsEdit() {
        this.state.csEditingName = false;
    }

    async saveCsAll() {
        const s = this.csSelectedStructure;
        if (!s || !this.state.csNameInput.trim()) {
            this.state.csEditingName = false;
            return;
        }
        if (this.csHasFormulaErrors) {
            alert('Please fix the invalid formula(s) before saving.');
            return;
        }
        const name = this.state.csNameInput.trim();
        const description = this.state.csDescriptionInput;
        const earnings = this.state.csEarningsInput;
        const deductions = this.state.csDeductionsInput;
        try {
            const res = await this.rpc('/kredily/salary_structure/save', {
                structure_id: s.id,
                name: name,
                description: description,
                earnings: earnings,
                deductions: deductions
            });
            if (res && res.success) {
                s.name = name;
                s.description = description;
                s.earnings = earnings;
                s.deductions = deductions;
                this.state.csEditingName = false;
                await this.loadSalaryStructures();
            } else {
                alert((res && res.error) || 'Failed to save structure.');
            }
        } catch(e) {
            console.error('Save structure error:', e);
            alert('Server error: ' + (e.message || e));
        }
    }

    removeCsEarningInputRow(idx) {
        this.state.csEarningsInput.splice(idx, 1);
    }

    removeCsDeductionInputRow(idx) {
        this.state.csDeductionsInput.splice(idx, 1);
    }

    get csEarningComponentOptions() {
        return [
            'Basic', 'HRA', 'Special Allowances', 'Overtime', 'LTA',
            'Medical Allowance', 'Conveyance Allowance', 'Travel Allowance',
            'Food Allowance', 'Performance Bonus', 'Mobile Reimbursement'
        ];
    }

    get csDeductionComponentOptions() {
        return [
            'PF Employer', 'ESI Employer', 'Professional Tax', 'Income Tax',
            'Salary Advance', 'PF Employee', 'ESI Employee'
        ];
    }

    toggleCsAddEarningMenu() {
        this.state.csAddEarningMenuOpen = !this.state.csAddEarningMenuOpen;
        this.state.csAddDeductionMenuOpen = false;
    }

    toggleCsAddDeductionMenu() {
        this.state.csAddDeductionMenuOpen = !this.state.csAddDeductionMenuOpen;
        this.state.csAddEarningMenuOpen = false;
    }

    closeCsAddMenus() {
        this.state.csAddEarningMenuOpen = false;
        this.state.csAddDeductionMenuOpen = false;
    }

    addCsEarningComponent(name) {
        if (!name) return;
        this.state.csEarningsInput.push({ name: name, calc: '0' });
        this.state.csAddEarningMenuOpen = false;
    }

    addCsDeductionComponent(name) {
        if (!name) return;
        this.state.csDeductionsInput.push({ name: name, calc: 'System Calculated' });
        this.state.csAddDeductionMenuOpen = false;
    }

    // ── Component formula live validation ────────────────────
    // Formulas are free-typed strings like "45% OF CTC" — flags any word
    // token that isn't a known variable/component name, mirroring the
    // "OF" is not a valid variable" error shown in production.
    _csFormulaValidWords() {
        if (this._csValidWordsCache) return this._csValidWordsCache;
        const names = [
            'CTC', 'GROSS', 'NET', 'DA', 'TOTAL', 'SALARY', 'WAGE',
            'Basic', 'HRA', 'Special Allowances', 'Overtime', 'LTA',
            'Medical Allowance', 'Conveyance Allowance', 'Travel Allowance',
            'Food Allowance', 'Performance Bonus', 'Mobile Reimbursement',
            'PF Employer', 'ESI Employer', 'Professional Tax', 'Income Tax',
            'Salary Advance', 'PF Employee', 'ESI Employee'
        ];
        const words = new Set();
        names.forEach(n => n.toUpperCase().split(/\s+/).forEach(w => words.add(w)));
        this._csValidWordsCache = words;
        return words;
    }

    csValidateFormula(calc) {
        if (!calc) return null;
        const trimmed = ('' + calc).trim();
        if (!trimmed) return null;
        if (/^system calculated$/i.test(trimmed)) return null;
        if (/^balancing amount/i.test(trimmed)) return null;
        if (/^-?\d+(\.\d+)?%?$/.test(trimmed)) return null;
        if (/^\d+(\.\d+)?\s*%\s*of\s*ctc$/i.test(trimmed)) return null;
        const validWords = this._csFormulaValidWords();
        const tokens = trimmed.toUpperCase().split(/[^A-Z]+/).filter(t => t.length > 0);
        for (const tok of tokens) {
            if (!validWords.has(tok)) {
                return '"' + tok + '" is not a valid variable';
            }
        }
        return null;
    }

    get csHasFormulaErrors() {
        const rows = [...(this.state.csEarningsInput || []), ...(this.state.csDeductionsInput || [])];
        return rows.some(r => this.csValidateFormula(r.calc));
    }

    // ── Adhoc Component Methods ───────────────────────────────

    async loadAdhocComponents() {
        this.state.adhocCompLoading = true;
        try {
            const res = await this.rpc('/kredily/adhoc_comp/list', {});
            this.state.adhocEarnings   = (res && res.earnings)   || [];
            this.state.adhocDeductions = (res && res.deductions) || [];
        } catch (e) { console.error('adhoc comp list error', e); }
        this.state.adhocCompLoading = false;
    }

    openCreateAdhocModal(type) {
        this.state.adhocCompModalMode = 'add';
        this.state.adhocCompEditId = null;
        this.state.adhocCompForm = { name: '', adhoc_type: type || 'earning', taxable: false, included_in_ctc: false };
        this.state.adhocCompFormError = '';
        this.state.showAdhocCompModal = true;
    }

    openEditAdhocModal(item) {
        this.state.adhocCompModalMode = 'edit';
        this.state.adhocCompEditId = item.id;
        this.state.adhocCompForm = {
            name: item.name,
            adhoc_type: item.adhoc_type || 'earning',
            taxable: !!item.taxable,
            included_in_ctc: !!item.included_in_ctc,
        };
        this.state.adhocCompFormError = '';
        this.state.showAdhocCompModal = true;
    }

    closeAdhocCompModal() {
        this.state.showAdhocCompModal = false;
        this.state.adhocCompFormError = '';
    }

    async saveAdhocComp() {
        if (!this.state.adhocCompForm.name.trim()) {
            this.state.adhocCompFormError = 'Component name is required.';
            return;
        }
        try {
            if (this.state.adhocCompModalMode === 'add') {
                const res = await this.rpc('/kredily/adhoc_comp/create', { vals: this.state.adhocCompForm });
                if (res && res.success) { this.state.showAdhocCompModal = false; await this.loadAdhocComponents(); }
                else this.state.adhocCompFormError = (res && res.error) || 'Failed to create.';
            } else {
                const res = await this.rpc('/kredily/adhoc_comp/update', { rule_id: this.state.adhocCompEditId, vals: this.state.adhocCompForm });
                if (res && res.success) { this.state.showAdhocCompModal = false; await this.loadAdhocComponents(); }
                else this.state.adhocCompFormError = (res && res.error) || 'Failed to update.';
            }
        } catch (e) { this.state.adhocCompFormError = 'Server error: ' + (e.message || e); }
    }

    async deleteAdhocComp(id) {
        if (!confirm('Delete this component?')) return;
        try {
            const res = await this.rpc('/kredily/adhoc_comp/delete', { rule_id: id });
            if (res && res.success) await this.loadAdhocComponents();
        } catch (e) { console.error('delete adhoc error', e); }
    }

    // ── Variable Component Methods ────────────────────────────

    async loadVariableComponents() {
        this.state.variableCompLoading = true;
        try {
            const res = await this.rpc('/kredily/variable_comp/list', { search: this.state.variableCompSearch });
            this.state.variableCompList = res || [];
        } catch (e) { console.error('variable comp list error', e); }
        this.state.variableCompLoading = false;
    }

    async toggleVariableComp(comp) {
        try {
            const res = await this.rpc('/kredily/variable_comp/toggle', { rule_id: comp.id });
            if (res && res.success) comp.active = res.active;
        } catch (e) { console.error('toggle error', e); }
    }

    async deleteVariableComp(compId) {
        if (!confirm('Delete this component?')) return;
        try {
            const res = await this.rpc('/kredily/variable_comp/delete', { rule_id: compId });
            if (res && res.success) await this.loadVariableComponents();
        } catch (e) { console.error('delete error', e); }
    }

    openCreateVarCompModal() {
        this.state.varCompModalMode = 'add';
        this.state.varCompEditId = null;
        this.state.varCompForm = {
            name: '', frequency: 'monthly', taxable: false,
            annual_limit: '', individual_override: false,
            esi_applicable: false, prorate: false, included_in_ctc: false,
        };
        this.state.varCompFormError = '';
        this.state.showVarFormulaHelp = false;
        this.state.showVarCompModal = true;
    }

    openEditVarCompModal(comp) {
        this.state.varCompModalMode = 'edit';
        this.state.varCompEditId = comp.id;
        this.state.varCompForm = {
            name: comp.name,
            frequency: comp.frequency || 'monthly',
            taxable: !!comp.taxable,
            annual_limit: comp.annual_limit || '',
            individual_override: !!comp.individual_override,
            esi_applicable: !!comp.esi_applicable,
            prorate: !!comp.prorate,
            included_in_ctc: !!comp.included_in_ctc,
        };
        this.state.varCompFormError = '';
        this.state.showVarFormulaHelp = false;
        this.state.showVarCompModal = true;
    }

    closeVarCompModal() {
        this.state.showVarCompModal = false;
        this.state.varCompFormError = '';
        this.state.showVarFormulaHelp = false;
    }

    async saveVarComp() {
        if (!this.state.varCompForm.name.trim()) {
            this.state.varCompFormError = 'Variable name is required.';
            return;
        }
        try {
            if (this.state.varCompModalMode === 'add') {
                const res = await this.rpc('/kredily/variable_comp/create', { vals: this.state.varCompForm });
                if (res && res.success) {
                    this.state.showVarCompModal = false;
                    await this.loadVariableComponents();
                } else {
                    this.state.varCompFormError = (res && res.error) || 'Failed to create.';
                }
            } else {
                const res = await this.rpc('/kredily/variable_comp/update', {
                    rule_id: this.state.varCompEditId, vals: this.state.varCompForm,
                });
                if (res && res.success) {
                    this.state.showVarCompModal = false;
                    await this.loadVariableComponents();
                } else {
                    this.state.varCompFormError = (res && res.error) || 'Failed to update.';
                }
            }
        } catch (e) { this.state.varCompFormError = 'Server error: ' + (e.message || e); }
    }

    // ── Component Settings Methods ────────────────────────────

    async loadRecurringComponents() {
        this.state.recurringLoading = true;
        try {
            const res = await this.rpc('/kredily/component/list', { search: this.state.recurringSearch });
            this.state.recurringComponents = res || [];
        } catch (e) {
            console.error('component list error', e);
        }
        this.state.recurringLoading = false;
    }

    async onRecurringSearch(ev) {
        this.state.recurringSearch = ev.target.value;
        await this.loadRecurringComponents();
    }

    async toggleComponentActive(comp) {
        try {
            const res = await this.rpc('/kredily/component/toggle', { rule_id: comp.id });
            if (res && res.success) {
                comp.active = res.active;
            }
        } catch (e) { console.error('toggle error', e); }
    }

    async deleteComponent(compId) {
        if (!confirm('Delete this component?')) return;
        try {
            const res = await this.rpc('/kredily/component/delete', { rule_id: compId });
            if (res && res.success) {
                await this.loadRecurringComponents();
            }
        } catch (e) { console.error('delete error', e); }
    }

    openCreateCompModal() {
        this.state.compModalMode = 'add';
        this.state.compEditId = null;
        this.state.compForm = {
            name: '',
            kredily_type: 'allowance',
            taxable: false,
            annual_limit: '',
            individual_override: false,
            proof_required: false,
            esi_applicable: false,
            included_in_ctc: false,
            lop_dependant: false,
            calc_type: 'flat',
            structure_ids: [],
        };
        this.state.compFormError = '';
        this.state.showCreateCompModal = true;
        this.loadCompStructures();
    }

    openEditCompModal(comp) {
        this.state.compModalMode = 'edit';
        this.state.compEditId = comp.id;
        this.state.compForm = {
            name: comp.name,
            kredily_type: comp.kredily_type || 'allowance',
            taxable: !!comp.taxable,
            annual_limit: comp.annual_limit || '',
            individual_override: !!comp.individual_override,
            proof_required: !!comp.proof_required,
            esi_applicable: !!comp.esi_applicable,
            included_in_ctc: !!comp.included_in_ctc,
            lop_dependant: !!comp.lop_dependant,
            calc_type: comp.calc_type || 'flat',
            structure_ids: (comp.structure_ids || []).slice(),
        };
        this.state.compFormError = '';
        this.state.showCreateCompModal = true;
        this.loadCompStructures();
    }

    async loadCompStructures() {
        try {
            this.state.compStructureList = (await this.rpc('/kredily/assign_structure/structures', {})) || [];
        } catch (e) { console.error('Structure list load error:', e); }
    }

    toggleCompStructure(id) {
        const ids = this.state.compForm.structure_ids;
        const i = ids.indexOf(id);
        if (i === -1) ids.push(id); else ids.splice(i, 1);
    }


    closeCreateCompModal() {
        this.state.showCreateCompModal = false;
        this.state.compFormError = '';
        this.state.showFormulaHelp = false;
    }

    async saveComponent() {
        if (!this.state.compForm.name.trim()) {
            this.state.compFormError = 'Component name is required.';
            return;
        }
        try {
            if (this.state.compModalMode === 'add') {
                const res = await this.rpc('/kredily/component/create', { vals: this.state.compForm });
                if (res && res.success) {
                    this.state.showCreateCompModal = false;
                    await this.loadRecurringComponents();
                } else {
                    this.state.compFormError = (res && res.error) || 'Failed to create component.';
                }
            } else {
                const res = await this.rpc('/kredily/component/update', {
                    rule_id: this.state.compEditId,
                    vals: this.state.compForm,
                });
                if (res && res.success) {
                    this.state.showCreateCompModal = false;
                    await this.loadRecurringComponents();
                } else {
                    this.state.compFormError = (res && res.error) || 'Failed to update component.';
                }
            }
        } catch (e) {
            this.state.compFormError = 'Server error: ' + (e.message || e);
        }
    }

    // ── Utilities ─────────────────────────────────────────────

    _formatRange(start, end) {
        if (!start || !end) return '';
        const s = new Date(start), e = new Date(end);
        return `${s.getDate()} ${MONTHS[s.getMonth()].slice(0,3)} - ${e.getDate()} ${MONTHS[e.getMonth()].slice(0,3)}, ${e.getFullYear()}`;
    }

    // ── Onboarding > AI Setup > Add Individually (quick multi-add) ──

    async loadMyLeaveBalance() {
        try {
            const res = await this.rpc('/kredily/leave/my_balance', {});
            this.state.myLeaveBalance = res.rows || [];
        } catch (e) {
            console.error('My leave balance load error:', e);
        }
    }

    fmtLeaveDays(n) {
        const v = Math.round((Number(n) || 0) * 100) / 100;
        return String(v);
    }

    leaveBalancePct(row) {
        return row.total > 0 ? Math.max(0, Math.min(100, Math.round((row.used / row.total) * 100))) : 0;
    }

    openOnbFilePicker(ev) {
        if (ev.target && ev.target.classList && ev.target.classList.contains('onb-file-input')) return;
        const zone = ev.currentTarget;
        const input = zone && zone.querySelector('.onb-file-input');
        if (input) input.click();
    }

    openQuickAdd() {
        this.state.onbQuickAdd = { first: '', last: '', contact: '', rows: [], error: '', saving: false };
    }

    closeQuickAdd() {
        this.state.onbQuickAdd = null;
    }

    clearQuickAddError() {
        if (this.state.onbQuickAdd) this.state.onbQuickAdd.error = '';
    }

    onQuickAddKeydown(ev) {
        if (ev.key === 'Enter') {
            ev.preventDefault();
            this.addQuickAddRow();
        }
    }

    _parseQuickContact(raw) {
        const v = (raw || '').trim();
        if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return { email: v.toLowerCase() };
        const digits = v.replace(/[\s\-()]/g, '').replace(/^(\+91|91|0)(?=\d{10}$)/, '');
        if (/^\d{10}$/.test(digits)) return { phone: digits };
        return null;
    }

    addQuickAddRow() {
        const q = this.state.onbQuickAdd;
        if (!q) return false;
        const first = q.first.trim();
        const last = q.last.trim();
        const contact = q.contact.trim();
        if (!first || !last || !contact) {
            q.error = 'First name, last name and phone number / email are all required.';
            return false;
        }
        const parsed = this._parseQuickContact(contact);
        if (!parsed) {
            q.error = 'Enter a valid 10-digit phone number or email address.';
            return false;
        }
        const key = parsed.email || parsed.phone;
        if (q.rows.some((r) => (r.email || r.phone) === key)) {
            q.error = 'This phone number / email is already in the list.';
            return false;
        }
        q.rows.push({ name: `${first} ${last}`, contact, ...parsed });
        q.first = '';
        q.last = '';
        q.contact = '';
        q.error = '';
        return true;
    }

    removeQuickAddRow(idx) {
        if (this.state.onbQuickAdd) this.state.onbQuickAdd.rows.splice(idx, 1);
    }

    async saveQuickAdd() {
        const q = this.state.onbQuickAdd;
        if (!q || q.saving) return;
        if ((q.first + q.last + q.contact).trim() && !this.addQuickAddRow()) return;
        if (!q.rows.length) {
            this.state.onbQuickAdd = null;
            return;
        }
        q.saving = true;
        q.error = '';
        const failed = [];
        const createdIds = [];
        let firstFailMsg = '';
        for (const row of q.rows) {
            try {
                const vals = { name: row.name };
                if (row.email) vals.work_email = row.email;
                if (row.phone) vals.mobile_phone = row.phone;
                const [empId] = await this.orm.create('hr.employee', [vals]);
                try {
                    await this.orm.call('hr.employee', 'action_approve', [[empId]]);
                } catch (e) {
                    console.error('Auto-approve failed; employee stays pending:', e);
                }
                createdIds.push(empId);
            } catch (e) {
                console.error('Quick add employee failed:', e);
                if (!firstFailMsg) firstFailMsg = this._ormErrorMessage(e, '');
                failed.push(row);
            }
        }
        if (createdIds.length) {
            this.state.onbNewIds = [...this.state.onbNewIds, ...createdIds];
            if (this.state.data && typeof this.state.data.total_employees === 'number') {
                this.state.data.total_employees += createdIds.length;
            }
            const ov = this.state.peopleOverview;
            if (ov && typeof ov.total_employees === 'number') ov.total_employees += createdIds.length;
            await Promise.all([this.loadPeopleDiscover(), this.loadPeopleOverview()]);
        }
        if (failed.length) {
            q.rows = failed;
            q.saving = false;
            q.error = `${createdIds.length} added, ${failed.length} failed`
                + (firstFailMsg ? `: ${firstFailMsg}` : ' \u2014 please review the list below and try again.');
            return;
        }
        this.state.onbQuickAdd = null;
    }

    onAddEmployee() {
        this.action.doAction('kredily.action_kredily_directory', {
            additionalContext: { open_onboard: true },
        });
    }

    openOnboardEmployeeModal() {
        this.state.onboardEmpStep = 1;
        this.state.onboardEmpError = '';
        this.state.onboardBranchLookupMsg = '';
        const today = new Date();
        const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
        this.state.onboardEmpForm = {
            firstName: '', middleName: '', lastName: '',
            email: '', phone: '', doj: todayIso, preOnboarding: false,
            jobTitle: '', dob: '', gender: '',
            employeeCode: '', departmentId: '', subDepartment: '', designationId: '',
            managerId: '', locationId: '', employeeType: '', probationPeriod: '',
            doj2: '', billingStatus: 'non_billable',
            ctc: '', accountHolderName: '', bankName: '', city: '', branchName: '',
            ifscCode: '', accountNumber: '', notes: '',
        };
        this.state.showOnboardEmpModal = true;
        document.body.style.overflow = 'hidden';
        if (!this.state.onboardOptionsLoaded) this.loadOnboardOptions();
    }

    closeOnboardEmployeeModal() {
        this.state.showOnboardEmpModal = false;
        document.body.style.overflow = '';
    }

    onOnboardPhoneInput(ev) {
        const digits = ev.target.value.replace(/\D/g, '').slice(0, 10);
        this.state.onboardEmpForm.phone = digits;
        ev.target.value = digits;
    }

    toggleOnboardPreOnboarding() {
        this.state.onboardEmpForm.preOnboarding = !this.state.onboardEmpForm.preOnboarding;
    }

    async loadOnboardOptions() {
        try {
            const [departments, designations, locations, managers] = await Promise.all([
                this.orm.searchRead('hr.department', [], ['id', 'name'], { order: 'name asc' }),
                this.orm.searchRead('hr.job', [], ['id', 'name'], { order: 'name asc' }),
                this.orm.searchRead('hr.work.location', [], ['id', 'name'], { order: 'name asc' }),
                this.orm.searchRead('hr.employee', [['active', '=', true]], ['id', 'name'], { order: 'name asc' }),
            ]);
            this.state.onboardOptions = { departments, designations, locations, managers };
            this.state.onboardOptionsLoaded = true;
        } catch (e) {
            console.error('Onboard options load error:', e);
        }
    }

    async onboardEmpGoStep(step) {
        if (step === 2) {
            if (!this._onboardEmpValidateStep1()) return;
            if (!(await this._onboardEmpCheckDuplicateName())) return;
        }
        this.state.onboardEmpStep = step;
    }

    // Same first + last name as an existing employee is not allowed (server-checked, so it
    // also sees employees that are pending approval). Fails open only if the check itself errors.
    async _onboardEmpCheckDuplicateName() {
        const f = this.state.onboardEmpForm;
        try {
            const dupe = await this.orm.call('hr.employee', 'kredily_find_duplicate_name', [f.firstName, f.lastName]);
            if (dupe) {
                const code = dupe.code ? ` (ID ${dupe.code})` : '';
                this.state.onboardEmpError = `An employee named "${dupe.name}"${code} already exists. `
                    + 'Two employees cannot have the same first name and last name.';
                this.state.onboardEmpStep = 1;
                return false;
            }
        } catch (e) {
            console.error('Duplicate name check failed:', e);
        }
        this.state.onboardEmpError = '';
        return true;
    }

    _onboardEmpValidateStep1() {
        const f = this.state.onboardEmpForm;
        if (!f.firstName.trim() || !f.lastName.trim() || !f.phone.trim() || !f.doj) {
            this.state.onboardEmpError = 'Please fill in all mandatory fields.';
            return false;
        }
        if (!/^\d{10}$/.test(f.phone.trim().replace(/\D/g, ''))) {
            this.state.onboardEmpError = 'Phone number must be exactly 10 digits.';
            return false;
        }
        if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) {
            this.state.onboardEmpError = 'Please enter a valid email address.';
            return false;
        }
        this.state.onboardEmpError = '';
        return true;
    }

    _onboardEmpValidateStep2() {
        const f = this.state.onboardEmpForm;
        const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
        const ACCOUNT_NUMBER_RE = /^\d{9,18}$/;

        if (f.ctc.toString().trim() && (isNaN(Number(f.ctc)) || Number(f.ctc) <= 0)) {
            this.state.onboardEmpError = 'CTC must be a positive number.';
            return false;
        }

        const anyBankField = f.accountHolderName.trim() || f.bankName.trim() || f.city.trim()
            || f.branchName.trim() || f.ifscCode.trim() || f.accountNumber.trim();
        if (anyBankField) {
            if (!f.accountHolderName.trim() || !f.bankName.trim() || !f.accountNumber.trim() || !f.ifscCode.trim()) {
                this.state.onboardEmpError = 'Please complete all bank details (Account Holder, Bank Name, Account Number, IFSC) or leave them all blank.';
                return false;
            }
            if (!IFSC_RE.test(f.ifscCode.trim().toUpperCase())) {
                this.state.onboardEmpError = 'Please enter a valid IFSC code (e.g. HDFC0001234).';
                return false;
            }
            if (!ACCOUNT_NUMBER_RE.test(f.accountNumber.trim())) {
                this.state.onboardEmpError = 'Account number must be 9-18 digits.';
                return false;
            }
        }
        this.state.onboardEmpError = '';
        return true;
    }

    async onboardEmpNext() {
        if (!this._onboardEmpValidateStep1()) return;
        if (!(await this._onboardEmpCheckDuplicateName())) return;
        this.state.onboardEmpStep = 2;
    }

    onboardFindBranch() {
        const ifsc = this.state.onboardEmpForm.ifscCode.trim().toUpperCase();
        if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
            this.state.onboardBranchLookupMsg = 'Enter a valid IFSC code above to look up the branch.';
            return;
        }
        this.state.onboardBranchLookupMsg = 'Branch lookup service is not connected yet — please fill in Bank Name, City and Branch Name manually.';
    }

    // Odoo's ORM service throws with the server's actual message (e.g. a
    // ValidationError from a model constraint, like the duplicate email/phone
    // check) under e.data.message; e.message itself is usually just the
    // generic "Odoo Server Error" label, so it's not useful to show as-is.
    _ormErrorMessage(e, fallback) {
        const msg = (e && e.data && e.data.message) || '';
        return msg.trim() ? msg : fallback;
    }

    async onboardEmpSubmit() {
        if (this.state.onboardEmpSaving) return;
        if (!this._onboardEmpValidateStep1()) { this.state.onboardEmpStep = 1; return; }
        if (!this._onboardEmpValidateStep2()) return;
        if (!(await this._onboardEmpCheckDuplicateName())) return;
        const f = this.state.onboardEmpForm;
        this.state.onboardEmpSaving = true;
        this.state.onboardEmpError = '';
        try {
            const name = [f.firstName, f.middleName, f.lastName].filter((s) => s.trim()).join(' ');
            const vals = { name, mobile_phone: f.phone };
            if (f.email.trim()) vals.work_email = f.email.trim();
            if (f.gender) vals.gender = f.gender;
            if (f.dob) vals.birthday = f.dob;
            if (f.jobTitle.trim()) vals.job_title = f.jobTitle.trim();

            if (f.employeeCode.trim()) vals.kredily_employee_code = f.employeeCode.trim();
            if (f.departmentId) vals.department_id = parseInt(f.departmentId, 10);
            if (f.subDepartment.trim()) vals.kredily_sub_department = f.subDepartment.trim();
            if (f.designationId) vals.job_id = parseInt(f.designationId, 10);
            if (f.managerId) vals.parent_id = parseInt(f.managerId, 10);
            if (f.locationId) vals.work_location_id = parseInt(f.locationId, 10);
            if (f.employeeType) vals.kredily_employee_type = f.employeeType;
            if (f.probationPeriod.trim()) vals.kredily_probation_period = f.probationPeriod.trim();
            const doj = f.doj2 || f.doj;
            if (doj) vals.kredily_date_of_joining = doj;
            if (f.billingStatus) vals.kredily_billing_status = f.billingStatus;

            if (f.accountHolderName.trim()) vals.kredily_bank_account_holder_name = f.accountHolderName.trim();
            if (f.bankName.trim()) vals.kredily_bank_name = f.bankName.trim();
            if (f.city.trim()) vals.kredily_city = f.city.trim();
            if (f.branchName.trim()) vals.kredily_branch_name = f.branchName.trim();
            if (f.ifscCode.trim()) vals.kredily_ifsc_code = f.ifscCode.trim().toUpperCase();
            if (f.accountNumber.trim()) vals.kredily_account_number = f.accountNumber.trim();

            const [empId] = await this.orm.create('hr.employee', [vals]);

            if (f.ctc.toString().trim()) {
                const calendar = await this.orm.searchRead('resource.calendar', [], ['id'], { limit: 1 });
                await this.orm.create('hr.contract', [{
                    name: `Contract - ${name}`,
                    employee_id: empId,
                    wage: Math.round(Number(f.ctc) / 12),
                    state: 'open',
                    date_start: doj || this._todayIso(),
                    resource_calendar_id: calendar.length ? calendar[0].id : false,
                }]);
            }

            // hr_employee_approval creates every employee inactive (pending approval), which hides
            // them from the People list. Adding a person from this screen is the approval, so activate now.
            try {
                await this.orm.call('hr.employee', 'action_approve', [[empId]]);
            } catch (e) {
                console.error('Auto-approve failed; employee stays pending:', e);
            }

            this.state.showOnboardEmpModal = false;
            document.body.style.overflow = '';
            this.state.onbNewIds = [...this.state.onbNewIds, empId];
            // Show the new person right away: bump every headcount, land on the People tab,
            // then reload from the server so the card and counts reflect real data.
            const ov = this.state.peopleOverview;
            if (ov && typeof ov.total_employees === 'number') ov.total_employees += 1;
            if (this.state.data && typeof this.state.data.total_employees === 'number') this.state.data.total_employees += 1;
            if (this.state.activeApp === 'people_discover') this.state.peopleV2Tab = 'people';
            await Promise.all([this.loadPeopleDiscover(), this.loadPeopleOverview()]);
            const rows = this.state.peopleDiscover.rows;
            const idx = rows.findIndex((r) => r.id === empId);
            if (idx > 0) rows.unshift(...rows.splice(idx, 1));
        } catch (e) {
            console.error('Onboard employee error:', e);
            this.state.onboardEmpError = this._ormErrorMessage(e, 'Could not create employee. Please try again.');
        }
        this.state.onboardEmpSaving = false;
    }

    onDashboardSearchInput(ev) {
        this.state.dashboardSearchTerm = ev.target.value;
        this.updateDashboardSearchDropdown();
    }

    onDashboardSearchKeydown(ev) {
        if (ev.key === 'Enter') this.searchEmployees();
    }

    onDashboardSearchFocus() {
        if (this.state.dashboardSearchDropdownResults.length > 0) {
            this.state.dashboardSearchDropdownOpen = true;
        }
    }

    onDashboardSearchBlur() {
        this.state.dashboardSearchDropdownOpen = false;
    }

    async updateDashboardSearchDropdown() {
        const term = this.state.dashboardSearchTerm.trim();
        if (!term) {
            this.state.dashboardSearchDropdownResults = [];
            this.state.dashboardSearchDropdownOpen = false;
            return;
        }
        try {
            const res = await this.rpc('/kredily/directory/data', {
                search: term,
                filters: {},
                page: 1,
                per_page: 8,
                sort_by: 'name',
                sort_dir: 'asc',
            });
            this.state.dashboardSearchDropdownResults = res.rows || [];
            this.state.dashboardSearchDropdownOpen = this.state.dashboardSearchDropdownResults.length > 0;
        } catch (e) {
            console.error('Error searching employees:', e);
        }
    }

    openPersonPanel(ev, person) {
        if (ev) ev.stopPropagation();
        this.state.personPanel = person;
    }

    closePersonPanel() {
        this.state.personPanel = null;
    }

    openPersonFullProfile() {
        const p = this.state.personPanel;
        if (!p) return;
        this.state.personPanel = null;
        this.openEmployeeProfileV2(p.id);
    }

    onDashboardSearchResultClick(empId) {
        this.state.dashboardSearchTerm = '';
        this.state.dashboardSearchDropdownResults = [];
        this.state.dashboardSearchDropdownOpen = false;
        this.state.cmdPaletteOpen = false;
        this.openEmployeeProfileV2(empId);
    }

    searchEmployees() {
        const term = this.state.dashboardSearchTerm.trim();
        this.state.dashboardSearchDropdownOpen = false;
        this.state.cmdPaletteOpen = false;
        this.action.doAction('kredily.action_kredily_directory', {
            additionalContext: { search: term },
        });
    }

    // ── Command Palette ("Ask anything" search modal) ────────
    get qaShortcutOptions() {
        return [
            { key: 'attendance', label: 'Attendance', icon: '\u{1F4CA}', rgb: '91,91,255' },
            { key: 'leave', label: 'Leave', icon: '\u{1F3D6}', rgb: '16,185,129' },
            { key: 'payroll', label: 'Payroll', icon: '\u{1F4B0}', rgb: '234,179,8' },
            { key: 'directory', label: 'Directory', icon: '\u{1F465}', rgb: '59,130,246' },
            { key: 'performance', label: 'Performance', icon: '\u{1F3C6}', rgb: '239,68,68' },
            { key: 'id_card', label: 'ID Card', icon: '\u{1F575}', rgb: '107,114,128' },
            { key: 'insurance', label: 'Insurance', icon: '\u{1F6E1}', rgb: '14,165,233' },
            { key: 'expense', label: 'Expense', icon: '\u{1F9FE}', rgb: '249,115,22' },
            { key: 'konnect', label: 'Konnect', icon: '\u{1F4AC}', rgb: '139,92,246' },
            { key: 'timesheet', label: 'Timesheet', icon: '\u{23F1}', rgb: '20,184,166' },
            { key: 'bazaar', label: 'Bazaar', icon: '\u{1F6CD}', rgb: '236,72,153' },
        ];
    }

    openQaShortcuts() {
        this.state.qaShortcutsOpen = true;
    }

    closeQaShortcuts() {
        this.state.qaShortcutsOpen = false;
    }

    isQaPinned(key) {
        return this.state.qaPinned.includes(key);
    }

    toggleQaPinned(key) {
        const list = this.state.qaPinned.slice();
        const i = list.indexOf(key);
        if (i >= 0) list.splice(i, 1); else list.push(key);
        this.state.qaPinned = list;
        try { localStorage.setItem('kd_qa_pinned', JSON.stringify(list)); } catch (e) { /* ignore */ }
    }

    openCommandPalette() {
        this.state.cmdPaletteOpen = true;
        this.state.dashboardSearchTerm = '';
        this.state.dashboardSearchDropdownResults = [];
    }

    closeCommandPalette() {
        this.state.cmdPaletteOpen = false;
    }

    onCmdPaletteKeydown(ev) {
        if (ev.key === 'Escape') { this.closeCommandPalette(); return; }
        if (ev.key === 'Enter') this.searchEmployees();
    }

    get cmdPaletteSuggestions() {
        return [
            { id: 'leave_approvals', icon: '\u{1F3D6}', label: 'Pending leave approvals', meta: 'Leave' },
            { id: 'expense_claims', icon: '\u{1F4B3}', label: 'Expense claims to review', meta: 'Expense' },
            { id: 'leave_today', icon: '\u{1F551}', label: "Who's on leave today", meta: 'Attendance' },
            { id: 'latest_payslip', icon: '\u{1F4B0}', label: 'My latest payslip', meta: 'Payroll' },
            { id: 'add_employee', icon: '\u{1F465}', label: 'Add a new employee', meta: 'People' },
            { id: 'attrition_risk', icon: '⚠️', label: 'Employees at attrition risk', meta: 'Insights' },
        ];
    }

    async runCmdPaletteSuggestion(id) {
        this.state.cmdPaletteOpen = false;
        if (id === 'leave_approvals') {
            this.openLeaveV2();
            this.setLeaveV2Tab('approvals');
        } else if (id === 'expense_claims') {
            await this.openMyProfileV2();
            this.setMyProfileV2Tab('expense');
            this.setMyProfileExpenseTab('claims');
        } else if (id === 'leave_today') {
            this.openAttendanceV2();
            this.setAttV2Tab('hub');
        } else if (id === 'latest_payslip') {
            this.openPayrollV2();
            await this.setP2Tab('register');
        } else if (id === 'add_employee') {
            this.openOnboardEmployeeModal();
        } else if (id === 'attrition_risk') {
            this.openPayrollV2();
            await this.setP2Tab('insights');
        }
    }

    openSidebarModule(module) {
        if (module === 'timesheet') {
            this._applyActiveApp('timesheet_v2');
            this._syncAppHash('timesheet_v2');
            return;
        }
        if (module === 'learn') {
            this._applyActiveApp('learn_v2');
            this._syncAppHash('learn_v2');
            return;
        }
        if (module === 'hiring') {
            this._applyActiveApp('hiring_v2');
            this._syncAppHash('hiring_v2');
            return;
        }
        if (module === 'insurance') {
            this._applyActiveApp('insurance_v2');
            this._syncAppHash('insurance_v2');
            return;
        }
        if (module === 'performance') {
            this._applyActiveApp('performance_v2');
            this._syncAppHash('performance_v2');
            return;
        }
        if (module === 'peoplexp') {
            this._applyActiveApp('peoplexp_v2');
            this._syncAppHash('peoplexp_v2');
            return;
        }
        if (module === 'assets') {
            // Assets renders inside the dashboard shell, so the sidebar and topbar stay the same.
            this._applyActiveApp('assets_v2');
            this._syncAppHash('assets_v2');
            return;
        }
        if (module === 'loans') {
            this.action.doAction('kredily.action_kredily_loans');
            return;
        }
        if (module === 'attendance' || module === 'payroll' || module === 'launcher' || module === 'leave' || module === 'company') {
            this._applyActiveApp(module);
            this._syncAppHash(module);
            return;
        }
        if (module === 'id_card') {
            this._applyActiveApp('idstudio');
            this._syncAppHash('idstudio');
            this.openIdStudio();
            return;
        }
        if (module === 'directory') {
            this.action.doAction('kredily.action_kredily_directory');
            return;
        }
        if (module === 'holiday') {
            this.openHolidayV2();
            return;
        }
        if (module === 'expense' && this.state.dashRole === 'ceo') {
            this._applyActiveApp('expense_v2');
            this._syncAppHash('expense_v2');
            return;
        }
        if (module === 'expense') {
            this.openMyProfileV2().then(() => this.setMyProfileV2Tab('expense'));
            return;
        }
        if (module === 'letter_ai') {
            this.action.doAction('kredily.action_kredily_letter');
            return;
        }
        if (module === 'profile') {
            this.action.doAction('kredily.action_kredily_directory', {
                additionalContext: { open_profile: true },
            });
            return;
        }
        const routes = {
            rewards:    '/odoo/members',
        };
        if (routes[module]) {
            window.location.href = routes[module];
        }
    }

    // ── ID Studio ───────────────────────────────────────────────

    get idStudioTemplates() {
        return this.state.idStudio.cardType === 'id' ? ID_STUDIO_TEMPLATES : VISITING_STUDIO_TEMPLATES;
    }
    get idStudioSelectedTemplate() {
        return this.state.idStudio.cardType === 'id' ? this.state.idStudio.idTemplate : this.state.idStudio.visitingTemplate;
    }
    get idStudioSelectedTemplateName() {
        const t = this.idStudioTemplates.find((x) => x.id === this.idStudioSelectedTemplate);
        return t ? t.name : '';
    }
    get idStudioPalettes() {
        return [
            { name: 'Kredily Indigo', c1: '#5B5BFF', c2: '#4a4ae8' },
            { name: 'Ocean Blue', c1: '#0EA5E9', c2: '#2563EB' },
            { name: 'Teal Deep', c1: '#14B8A6', c2: '#0E7490' },
            { name: 'Emerald', c1: '#10B981', c2: '#047857' },
            { name: 'Sunset', c1: '#F97316', c2: '#EF4444' },
            { name: 'Rose Violet', c1: '#EC4899', c2: '#8B5CF6' },
            { name: 'Graphite', c1: '#475569', c2: '#0F172A' },
            { name: 'Kredily Coral', c1: '#FF5247', c2: '#FF8A3D' },
        ];
    }
    get idStudioFieldDefs() {
        const base = [
            { key: 'employee_id', label: 'Employee ID' },
            { key: 'department', label: 'Department' },
            { key: 'grade', label: 'Grade' },
            { key: 'blood_group', label: 'Blood Group' },
            { key: 'joining_date', label: 'Joining Date' },
            { key: 'valid_until', label: 'Valid Until' },
            { key: 'emergency_contact', label: 'Emergency Contact' },
            { key: 'office_address', label: 'Office Address' },
            { key: 'custom_access', label: 'Custom · Access' },
        ];
        const extra = this.state.idStudio.customFields.map((f) => ({ key: f.key, label: f.label, custom: true }));
        return [...base, ...extra];
    }
    openIdStudioAddField() {
        this.state.idStudio.newField = { label: '', value: '', slot: 'info' };
        this.state.idStudio.addFieldOpen = true;
    }
    closeIdStudioAddField() {
        this.state.idStudio.addFieldOpen = false;
    }
    addIdStudioCustomField() {
        const nf = this.state.idStudio.newField;
        const label = (nf.label || '').trim();
        if (!label) {
            this.notification.add("Enter a field name.", { type: "warning" });
            return;
        }
        const key = 'cf_' + Date.now().toString(36);
        const list = [...this.state.idStudio.customFields, { key, label, value: (nf.value || '').trim(), slot: nf.slot || 'info' }];
        this.state.idStudio.customFields = list;
        this.state.idStudio.fieldSlots[key] = nf.slot || 'info';
        _saveIdCustomFields(list);
        this.state.idStudio.addFieldOpen = false;
        this.state.idStudio.newField = { label: '', value: '', slot: 'info' };
    }
    removeIdStudioCustomField(key) {
        const ids = this.state.idStudio;
        ids.customFields = ids.customFields.filter((f) => f.key !== key);
        delete ids.fieldSlots[key];
        _saveIdCustomFields(ids.customFields);
    }
    onIdStudioNewField(field, ev) {
        this.state.idStudio.newField[field] = ev.target.value;
    }
    _idStudioFieldValue(key, emp) {
        const custom = this.state.idStudio.customFields.find((f) => f.key === key);
        if (custom) return { value: custom.value };
        switch (key) {
            case 'employee_id': return { value: emp.code, mono: true };
            case 'department': return { value: emp.department };
            case 'grade': return { value: emp.grade };
            case 'blood_group': return { value: emp.blood_group };
            case 'joining_date': return { value: emp.date_of_joining };
            case 'valid_until': return { value: this.state.idStudio.optValid ? emp.valid_until : '' };
            case 'emergency_contact': return { value: emp.emergency_contact };
            case 'office_address': return { value: (emp.office_address_lines || []).join(', ') };
            default: return { value: '' };
        }
    }
    get idStudioFrontFields() {
        const emp = this.state.idStudio.employeeDetail;
        if (!emp || this.state.idStudio.cardType !== 'id') return [];
        return this.idStudioFieldDefs
            .filter((fd) => fd.key !== 'custom_access' && this.state.idStudio.fieldSlots[fd.key] !== 'hidden' && this.state.idStudio.fieldSlots[fd.key] !== 'back')
            .map((fd) => ({ key: fd.key, label: fd.label, ...this._idStudioFieldValue(fd.key, emp) }))
            .filter((f) => f.value);
    }
    get idStudioBackFields() {
        const emp = this.state.idStudio.employeeDetail;
        if (!emp || this.state.idStudio.cardType !== 'id') return [];
        return this.idStudioFieldDefs
            .filter((fd) => fd.key !== 'custom_access' && this.state.idStudio.fieldSlots[fd.key] === 'back')
            .map((fd) => ({ key: fd.key, label: fd.label, ...this._idStudioFieldValue(fd.key, emp) }))
            .filter((f) => f.value);
    }
    get idStudioValidation() {
        const emp = this.state.idStudio.employeeDetail;
        const idChecks = [
            { label: 'Full Name', ok: !!(emp && emp.name) },
            { label: 'Employee ID', ok: !!(emp && emp.code) },
            { label: 'Designation', ok: !!(emp && emp.designation) },
            { label: 'Profile Photo', ok: !!(emp && emp.has_photo) },
            { label: 'Blood Group', ok: !!(emp && emp.blood_group) },
            { label: 'Emergency Contact', ok: !!(emp && emp.emergency_contact) },
            { label: 'Office Address', ok: !!(emp && emp.office_address_lines && emp.office_address_lines.length) },
        ];
        const visitingChecks = [
            { label: 'Full Name', ok: !!(emp && emp.name) },
            { label: 'Designation', ok: !!(emp && emp.designation) },
            { label: 'Contact Number', ok: !!(emp && emp.emergency_contact) },
            { label: 'Office Address', ok: !!(emp && emp.office_address_lines && emp.office_address_lines.length) },
        ];
        return {
            id: idChecks,
            visiting: visitingChecks,
            idReady: !!emp && idChecks.every((c) => c.ok),
            visitingReady: !!emp && visitingChecks.every((c) => c.ok),
        };
    }

    async openIdStudio() {
        const ids = this.state.idStudio;
        if (!ids.settingsLoaded) {
            try {
                const res = await this.rpc('/kredily/id_studio/settings/get', {});
                ids.cardType = res.card_type || 'id';
                ids.idTemplate = res.id_template || 'minimal_pro';
                ids.visitingTemplate = res.visiting_template || 'minimal_white';
                ids.primaryColor = res.primary_color || '#5b5bff';
                ids.secondaryColor = res.secondary_color || '#EF4444';
                ids.dualColor = res.dual_color !== false;
                ids.optLogo = res.opt_logo !== false;
                ids.optQr = res.opt_qr !== false;
                ids.optValid = res.opt_valid !== false;
                ids.optNfc = res.opt_nfc !== false;
                ids.settingsLoaded = true;
            } catch (e) { console.error('ID Studio settings load error:', e); }
        }
        if (!ids.employeesLoaded) {
            try {
                const res = await this.rpc('/kredily/id_studio/employees', {});
                ids.employees = res || [];
                ids.employeesLoaded = true;
                if (ids.employees.length && !ids.selectedEmployeeId) {
                    this.selectIdStudioEmployee(ids.employees[0].id);
                }
            } catch (e) { console.error('ID Studio employees load error:', e); }
        }
    }
    setIdStudioLevel(level) { this.state.idStudio.level = level; }
    setIdStudioCardType(type) { this.state.idStudio.cardType = type; }
    setIdStudioSide(side) { this.state.idStudio.side = side; }
    flipIdStudioCard() { this.state.idStudio.side = this.state.idStudio.side === 'front' ? 'back' : 'front'; }
    selectIdStudioTemplate(id) {
        if (this.state.idStudio.cardType === 'id') this.state.idStudio.idTemplate = id;
        else this.state.idStudio.visitingTemplate = id;
    }
    setIdStudioPalette(pal) {
        this.state.idStudio.primaryColor = pal.c1;
        this.state.idStudio.secondaryColor = pal.c2;
        this.state.idStudio.dualColor = true;
    }
    onIdStudioPrimaryColorChange(ev) { this.state.idStudio.primaryColor = ev.target.value; }
    onIdStudioSecondaryColorChange(ev) { this.state.idStudio.secondaryColor = ev.target.value; }
    toggleIdStudioDualColor() { this.state.idStudio.dualColor = !this.state.idStudio.dualColor; }
    toggleIdStudioOption(key) { this.state.idStudio[key] = !this.state.idStudio[key]; }
    setIdStudioFieldSlot(key, ev) { this.state.idStudio.fieldSlots[key] = ev.target.value; }
    resetIdStudioFieldSlots() {
        this.state.idStudio.fieldSlots = {
            employee_id: 'header', department: 'info', grade: 'info',
            blood_group: 'undername', joining_date: 'hidden', valid_until: 'footer',
            emergency_contact: 'back', office_address: 'back', custom_access: 'hidden',
            ...Object.fromEntries(this.state.idStudio.customFields.map((f) => [f.key, 'info'])),
        };
    }
    async onIdStudioEmployeeChange(ev) {
        const id = ev.target.value ? parseInt(ev.target.value, 10) : null;
        if (id) await this.selectIdStudioEmployee(id);
    }
    async selectIdStudioEmployee(id) {
        const ids = this.state.idStudio;
        ids.selectedEmployeeId = id;
        ids.loadingEmployee = true;
        try {
            const res = await this.rpc('/kredily/id_studio/employee_detail', { employee_id: id });
            ids.employeeDetail = res && res.id ? res : null;
        } catch (e) {
            console.error('ID Studio employee detail load error:', e);
            ids.employeeDetail = null;
        } finally {
            ids.loadingEmployee = false;
        }
    }
    _idStudioSettingsPayload() {
        const ids = this.state.idStudio;
        return {
            card_type: ids.cardType,
            id_template: ids.idTemplate,
            visiting_template: ids.visitingTemplate,
            primary_color: ids.primaryColor,
            secondary_color: ids.secondaryColor,
            dual_color: ids.dualColor,
            opt_logo: ids.optLogo,
            opt_qr: ids.optQr,
            opt_valid: ids.optValid,
            opt_nfc: ids.optNfc,
        };
    }
    async saveIdStudioDefault() {
        this.state.idStudio.saving = true;
        try {
            await this.rpc('/kredily/id_studio/settings/save', { vals: this._idStudioSettingsPayload() });
        } catch (e) {
            console.error('ID Studio save default error:', e);
        } finally {
            this.state.idStudio.saving = false;
        }
    }
    async rolloutIdStudio() {
        if (!window.confirm('Apply the current template and colors to all active employees\' ID cards?')) return;
        this.state.idStudio.saving = true;
        try {
            const res = await this.rpc('/kredily/id_studio/rollout', { vals: this._idStudioSettingsPayload() });
            alert('Rolled out to ' + (res.count || 0) + ' employees.');
        } catch (e) {
            console.error('ID Studio rollout error:', e);
        } finally {
            this.state.idStudio.saving = false;
        }
    }
    get idStudioQrCells() {
        const emp = this.state.idStudio.employeeDetail;
        const seed = emp ? String(emp.code) + String(emp.id) : '0';
        let h = 0;
        for (let i = 0; i < seed.length; i++) { h = (h * 31 + seed.charCodeAt(i)) >>> 0; }
        const n = 9;
        const cells = [];
        for (let y = 0; y < n; y++) {
            for (let x = 0; x < n; x++) {
                h = (h * 1103515245 + 12345) >>> 0;
                const onEdge = x === 0 || y === 0 || x === n - 1 || y === n - 1;
                if (onEdge || (h & 1)) cells.push({ x, y });
            }
        }
        return cells;
    }
    exportIdStudioCard() { window.print(); }
    bulkExportIdStudio() {
        alert('Opening print view for all ' + this.state.idStudio.employees.length + ' employees. Use your browser\'s "Save as PDF" to export.');
        window.print();
    }

    openMyProfileTab(tab) {
        this.action.doAction('kredily.action_kredily_directory', {
            additionalContext: { open_profile: true, open_profile_tab: tab },
        });
    }

    setCompanyProfileTab(tab) {
        this.state.companyProfileTab = tab;
        if (tab === 'address') {
            this.loadCompanyAddresses();
        }
        if (tab === 'department') {
            this.loadCompanyDepartments();
        }
        if (tab === 'custom_fields') {
            this.loadCompanyCustomFields();
        }
        if (tab === 'announcements') {
            this.loadAnnouncements();
        }
        if (tab === 'admin') {
            this.loadCeos();
            this.loadAdmins();
            this.loadFinanceAdmins();
            this.loadHrExecutives();
            this.loadCompanyDepartments();
        }
        if (tab === 'designation') {
            this.loadCompanyList('designation');
            this.loadCompanyList('grade');
        }
        if (tab === 'policies') {
            this.loadCompanyPolicies();
        }
        if (tab === 'statutory') {
            this.loadStatutoryCompanyId();
            this.loadCompanyPersons();
            this.loadCompanyBankAccounts();
            this.loadPersonsCounts();
        }
    }

    get myPlanRows() {
        return PLAN_FEATURE_ROWS;
    }

    async saveMyPlanDetails() {
        const p = this.state.myPlan;
        const seats = parseInt(p.seatsTotal, 10);
        if (!seats || seats < 1) {
            alert('Seats purchased must be at least 1.');
            return;
        }
        try {
            const res = await this.rpc('/kredily/company/plan/update', {
                vals: {
                    plan: p.selectedPlan,
                    seats_total: seats,
                    valid_till: p.validTill || false,
                    active_since: p.activeSince || false,
                },
            });
            if (res && res.success === false) {
                alert(res.error || 'Could not save the plan.');
                return;
            }
            alert('Plan details saved.');
        } catch (e) {
            console.error('Error saving plan details:', e);
            alert('Could not save the plan.');
        }
    }

    selectMyPlan(planKey) {
        this.state.myPlan.selectedPlan = planKey;
        if (this.state.myPlan.canEdit) {
            this.rpc('/kredily/company/plan/update', { vals: { plan: planKey } }).catch((e) => {
                console.error('Error saving plan:', e);
            });
        }
    }

    onMyPlanDurationChange(ev) {
        this.state.myPlan.duration = ev.target.value;
    }

    onMyPlanEmployeesChange(ev) {
        const val = parseInt(ev.target.value, 10);
        this.state.myPlan.employees = isNaN(val) ? 0 : val;
    }

    get myPlanSeatPct() {
        const { seatsUsed, seatsTotal } = this.state.myPlan;
        return seatsTotal ? Math.min(100, Math.round((seatsUsed / seatsTotal) * 100)) : 0;
    }

    get myPlanConfig() {
        return PLAN_CONFIG[this.state.myPlan.selectedPlan] || PLAN_CONFIG.enterprise;
    }

    get myPlanDurationMonths() {
        const map = { '1 Month': 1, '3 Months': 3, '6 Months': 6, '1 Year': 12 };
        return map[this.state.myPlan.duration] || 12;
    }

    get myPlanAdditionalEmpCount() {
        return Math.max(0, (this.state.myPlan.employees || 0) - 25);
    }

    get myPlanAdditionalEmpPrice() {
        return this.myPlanAdditionalEmpCount * this.myPlanConfig.perAdditionalEmp;
    }

    get myPlanMonthlyTotal() {
        return this.myPlanConfig.monthlyBase + this.myPlanAdditionalEmpPrice;
    }

    get myPlanItemTotal() {
        return this.myPlanMonthlyTotal * this.myPlanDurationMonths;
    }

    get myPlanGst() {
        return Math.round(this.myPlanItemTotal * 0.18);
    }

    get myPlanGrandTotal() {
        return this.myPlanItemTotal + this.myPlanGst;
    }

    formatINR(val) {
        return '₹' + Number(val || 0).toLocaleString('en-IN');
    }

    async loadAdmins() {
        this.state.adminsLoading = true;
        try {
            const res = await this.rpc('/kredily/company/admin/list', {});
            this.state.admins = res.rows;
        } catch (e) {
            console.error('Error loading admins:', e);
        } finally {
            this.state.adminsLoading = false;
        }
    }

    async loadCeos() {
        this.state.ceosLoading = true;
        try {
            const res = await this.rpc('/kredily/company/ceo/list', {});
            this.state.ceos = res.rows;
        } catch (e) {
            console.error('Error loading CEO:', e);
        } finally {
            this.state.ceosLoading = false;
        }
    }

    async loadFinanceAdmins() {
        this.state.financeAdminsLoading = true;
        try {
            const res = await this.rpc('/kredily/company/finance_admin/list', {});
            this.state.financeAdmins = res.rows;
        } catch (e) {
            console.error('Error loading finance admins:', e);
        } finally {
            this.state.financeAdminsLoading = false;
        }
    }

    async loadHrExecutives() {
        this.state.hrExecutivesLoading = true;
        try {
            const res = await this.rpc('/kredily/company/hr_executive/list', {});
            this.state.hrExecutives = res.rows;
        } catch (e) {
            console.error('Error loading HR executives:', e);
        } finally {
            this.state.hrExecutivesLoading = false;
        }
    }

    openAdminPicker(role) {
        this.state.showAdminPicker = true;
        this.state.adminPickerRole = role;
        this.state.adminPickerSearch = '';
        this.state.selectedAdminEmployeeId = null;
    }

    get adminPickerTitle() {
        const role = ADMIN_ROLE_CARDS_BASE.find((r) => r.key === this.state.adminPickerRole);
        return 'Assign ' + (role ? role.name : 'Admin');
    }

    initialsOf(name) {
        const parts = String(name || '').trim().split(/\s+/).filter((x) => x);
        return ((parts[0] ? parts[0][0] : '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
    }

    closeAdminPicker() {
        this.state.showAdminPicker = false;
        this.state.adminPickerRole = null;
        this.state.adminPickerSearch = '';
        this.state.selectedAdminEmployeeId = null;
    }

    onAdminPickerSearchInput(ev) {
        this.state.adminPickerSearch = ev.target.value;
        this.state.selectedAdminEmployeeId = null;
    }

    selectAdminEmployee(employeeId) {
        this.state.selectedAdminEmployeeId = employeeId;
    }

    get filteredAdminEmployees() {
        const config = ADMIN_ROLE_CONFIG[this.state.adminPickerRole];
        if (!config) {
            return [];
        }
        const query = this.state.adminPickerSearch.trim().toLowerCase();
        const existingIds = new Set(this.state[config.listKey].map(a => a.id));
        const candidates = this.state.companyEmployeesList.filter(e => !existingIds.has(e.id));
        if (!query) {
            return candidates;
        }
        return candidates.filter(e => e.name.toLowerCase().includes(query));
    }

    async confirmAddAdmin() {
        const config = ADMIN_ROLE_CONFIG[this.state.adminPickerRole];
        if (!this.state.selectedAdminEmployeeId || !config) {
            return;
        }
        try {
            const res = await this.rpc(config.addUrl, { employee_id: this.state.selectedAdminEmployeeId });
            if (config.singleSelect) {
                this.state[config.listKey] = [res.record];
            } else if (!this.state[config.listKey].some(a => a.id === res.record.id)) {
                this.state[config.listKey].push(res.record);
            }
            this.closeAdminPicker();
        } catch (e) {
            console.error('Error adding admin:', e);
        }
    }

    get adminRoleCards() {
        return ADMIN_ROLE_CARDS_BASE.map(role => ({ ...role, assigned: this.state[role.listKey] || [] }));
    }

    get permissionMatrixRows() {
        return ADMIN_PERMISSION_MATRIX;
    }

    get adminStats() {
        const ids = new Set();
        ['ceos', 'admins', 'financeAdmins', 'hrExecutives'].forEach(k => (this.state[k] || []).forEach(a => ids.add(a.id)));
        return {
            assigned: ids.size,
            roles: ADMIN_ROLE_CARDS_BASE.length,
            employeesGoverned: this.state.onboardedCount || 0,
            capabilities: ADMIN_PERMISSION_MATRIX.length,
        };
    }

    async removeAdminByRole(role, employeeId) {
        const config = ADMIN_ROLE_CONFIG[role];
        try {
            await this.rpc(config.removeUrl, { employee_id: employeeId });
            this.state[config.listKey] = this.state[config.listKey].filter(a => a.id !== employeeId);
        } catch (e) {
            console.error('Error removing admin:', e);
        }
    }

    async loadAnnouncements() {
        this.state.announcementsLoading = true;
        try {
            const res = await this.rpc('/kredily/company/announcement/list', {});
            this.state.announcements = res.rows;
        } catch (e) {
            console.error('Error loading announcements:', e);
        } finally {
            this.state.announcementsLoading = false;
        }
    }

    onNewAnnouncementInput(ev) {
        this.state.newAnnouncementMessage = ev.target.value;
    }

    toggleAnnouncementComposer() {
        this.state.showAnnouncementComposer = !this.state.showAnnouncementComposer;
        this.state.newAnnouncementMessage = '';
    }

    async postAnnouncement() {
        const message = this.state.newAnnouncementMessage.trim();
        if (!message) {
            return;
        }
        this.state.postingAnnouncement = true;
        try {
            const res = await this.rpc('/kredily/company/announcement/add', { message });
            this.state.announcements.unshift(res.record);
            this.state.newAnnouncementMessage = '';
            this.state.showAnnouncementComposer = false;
        } catch (e) {
            console.error('Error posting announcement:', e);
            alert('Failed to post announcement.');
        } finally {
            this.state.postingAnnouncement = false;
        }
    }

    announcementAgo(ann) {
        const t = ann && ann.created_iso ? new Date(ann.created_iso).getTime() : NaN;
        if (isNaN(t)) return '';
        const mins = Math.max(0, Math.floor((Date.now() - t) / 60000));
        if (mins < 1) return 'just now';
        if (mins < 60) return mins + 'm ago';
        const hrs = Math.floor(mins / 60);
        if (hrs < 24) return hrs + 'h ago';
        return Math.floor(hrs / 24) + 'd ago';
    }

    sideAnnStart(ann) {
        this.state.sideAnn.composing = !ann;
        this.state.sideAnn.editingId = ann ? ann.id : null;
        this.state.sideAnn.text = ann ? ann.message : '';
    }

    sideAnnCancel() {
        this.state.sideAnn.composing = false;
        this.state.sideAnn.editingId = null;
        this.state.sideAnn.text = '';
    }

    async sideAnnSave() {
        const sa = this.state.sideAnn;
        const message = (sa.text || '').trim();
        if (!message || sa.saving) return;
        sa.saving = true;
        try {
            if (sa.editingId) {
                const res = await this.rpc('/kredily/company/announcement/edit', { record_id: sa.editingId, message });
                const idx = this.state.announcements.findIndex(a => a.id === sa.editingId);
                if (idx >= 0 && res.record && res.record.id) this.state.announcements[idx] = res.record;
            } else {
                const res = await this.rpc('/kredily/company/announcement/add', { message });
                this.state.announcements.unshift(res.record);
            }
            this.sideAnnCancel();
        } catch (e) {
            console.error('Error saving announcement:', e);
            alert('Failed to save announcement.');
        } finally {
            sa.saving = false;
        }
    }

    async deleteAnnouncement(recordId) {
        try {
            await this.rpc('/kredily/company/announcement/delete', { record_id: recordId });
            this.state.announcements = this.state.announcements.filter(a => a.id !== recordId);
        } catch (e) {
            console.error('Error deleting announcement:', e);
        }
    }

    async loadCompanyDepartments() {
        try {
            const res = await this.rpc('/kredily/company/department/list', {});
            this.state.companyDepartments = res.rows;
            this.state.companyEmployeesList = res.employees;
        } catch (e) {
            console.error('Error loading departments:', e);
        }
    }

    startEditDepartment(dept) {
        this.state.editingDepartmentId = dept.id;
        this.state.editDepartmentForm = {
            name: dept.name,
            head_id: dept.head_id || '',
            head_search: dept.head || '',
            headDropdownOpen: false,
            sub_departments: dept.sub_departments.map(s => s.name),
            subDeptInput: '',
            subDeptDropdownOpen: false,
        };
    }

    cancelEditDepartment() {
        this.state.editingDepartmentId = null;
        this.state.editDepartmentForm = {};
    }

    async saveEditDepartment(recordId) {
        try {
            const form = this.state.editDepartmentForm;
            await this.rpc('/kredily/company/department/update', {
                record_id: recordId,
                vals: {
                    name: form.name,
                    head_id: form.head_id || null,
                    sub_departments: form.sub_departments,
                },
            });
            await this.loadCompanyDepartments();
            this.cancelEditDepartment();
        } catch (e) {
            console.error('Error saving department:', e);
            alert('Failed to save department.');
        }
    }

    onDeptHeadSearchInput(formKey, ev) {
        const form = this.state[formKey];
        form.head_search = ev.target.value;
        form.head_id = '';
        form.head_filtering = true;
        form.head_active = 0;
        form.headDropdownOpen = true;
    }

    onDeptHeadFocus(formKey, ev) {
        this.openDeptHeadDropdown(formKey);
        // Select the current name so typing replaces it, and the full list shows.
        if (ev && ev.target && ev.target.select) ev.target.select();
    }

    onDeptHeadKeydown(formKey, ev) {
        const form = this.state[formKey];
        if (ev.key === 'Escape') {
            ev.stopPropagation();
            form.headDropdownOpen = false;
        } else if (ev.key === 'Enter') {
            ev.preventDefault();
            const list = this.deptHeadCandidates(formKey);
            const pick = list[form.head_active || 0] || list[0];
            if (pick) this.selectDeptHead(formKey, pick);
        } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
            ev.preventDefault();
            form.headDropdownOpen = true;
            const n = this.deptHeadCandidates(formKey).length;
            if (n) {
                const step = ev.key === 'ArrowDown' ? 1 : -1;
                form.head_active = ((form.head_active || 0) + step + n) % n;
                this._scrollDeptHeadIntoView();
            }
        }
    }

    setDeptHeadActive(formKey, index) {
        this.state[formKey].head_active = index;
    }

    // Keep the open list fully visible inside the scrolling modal, and the active row visible in the list.
    _scrollDeptHeadIntoView(openedNow = false) {
        setTimeout(() => {
            const dd = document.querySelector('.knd2-mp-modal .knd2-emp-search-dropdown');
            if (!dd) return;
            if (openedNow) dd.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            const row = dd.querySelector('.knd2-head-row.active') || dd.querySelector('.knd2-head-row.selected');
            if (row) row.scrollIntoView({ block: 'nearest' });
        }, 30);
    }

    openDeptHeadDropdown(formKey) {
        const form = this.state[formKey];
        if (!form.headDropdownOpen) {
            form.headDropdownOpen = true;
            form.head_active = 0;
            this._scrollDeptHeadIntoView(true);
        }
    }

    toggleDeptHeadDropdown(formKey) {
        const form = this.state[formKey];
        form.headDropdownOpen = !form.headDropdownOpen;
        if (form.headDropdownOpen) {
            form.head_filtering = false;
            form.head_active = 0;
            this._scrollDeptHeadIntoView(true);
        }
    }

    closeDeptHeadDropdown(formKey) {
        this.state[formKey].headDropdownOpen = false;
    }

    clearDeptHead(formKey) {
        const form = this.state[formKey];
        form.head_id = '';
        form.head_search = '';
        form.head_filtering = false;
        form.headDropdownOpen = false;
    }

    selectDeptHead(formKey, emp) {
        const form = this.state[formKey];
        form.head_id = emp.id;
        form.head_search = emp.name;
        form.head_filtering = false;
        form.headDropdownOpen = false;
    }

    deptHeadCandidates(formKey) {
        const form = this.state[formKey];
        const list = this.state.companyEmployeesList || [];
        // Show everyone until the user actually types; then filter by what they typed.
        const q = form.head_filtering ? (form.head_search || '').trim().toLowerCase() : '';
        if (!q) return list;
        return list.filter((e) => (e.name || '').toLowerCase().includes(q));
    }

    onSubDeptInputChange(formKey, ev) {
        this.state[formKey].subDeptInput = ev.target.value;
    }

    onSubDeptInputKeydown(formKey, ev) {
        const form = this.state[formKey];
        if (ev.key === 'Enter') {
            ev.preventDefault();
            this.addSubDeptTag(formKey, form.subDeptInput);
        } else if (ev.key === 'Backspace' && !form.subDeptInput && form.sub_departments.length) {
            form.sub_departments = form.sub_departments.slice(0, -1);
        }
    }

    addSubDeptTag(formKey, name) {
        const form = this.state[formKey];
        const trimmed = (name || '').trim();
        if (!trimmed) return;
        if (!form.sub_departments.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
            form.sub_departments = [...form.sub_departments, trimmed];
        }
        form.subDeptInput = '';
        form.subDeptDropdownOpen = false;
    }

    removeSubDeptTag(formKey, index) {
        const form = this.state[formKey];
        form.sub_departments = form.sub_departments.filter((_, i) => i !== index);
    }

    openSubDeptDropdown(formKey) {
        this.state[formKey].subDeptDropdownOpen = true;
    }

    toggleSubDeptDropdown(formKey) {
        const form = this.state[formKey];
        form.subDeptDropdownOpen = !form.subDeptDropdownOpen;
    }

    closeSubDeptDropdown(formKey) {
        this.state[formKey].subDeptDropdownOpen = false;
    }

    subDeptSuggestions(formKey) {
        const form = this.state[formKey];
        const used = new Set((form.sub_departments || []).map((s) => s.toLowerCase()));
        const all = new Set();
        (this.state.companyDepartments || []).forEach((d) => (d.sub_departments || []).forEach((s) => all.add(s.name)));
        return Array.from(all).filter((n) => !used.has(n.toLowerCase()));
    }

    async deleteCompanyDepartment(recordId) {
        if (!confirm('Delete this department?')) {
            return;
        }
        try {
            const res = await this.rpc('/kredily/company/department/delete', { record_id: recordId });
            if (!res.success) {
                alert(res.error || 'Failed to delete department.');
                return;
            }
            this.state.companyDepartments = this.state.companyDepartments.filter(d => d.id !== recordId);
        } catch (e) {
            console.error('Error deleting department:', e);
        }
    }

    openSubDeptModal(dept) {
        this.state.subDeptModal = { deptId: dept.id, deptName: dept.name, name: '', saving: false };
    }

    closeSubDeptModal() {
        this.state.subDeptModal = null;
    }

    onSubDeptKeydown(ev) {
        if (ev.key === 'Enter') {
            this.saveSubDeptModal();
        } else if (ev.key === 'Escape') {
            this.closeSubDeptModal();
        }
    }

    openOnbAddModal(kind) {
        this.state.onbAddModal = { kind, name: '', saving: false };
    }

    closeOnbAddModal() {
        this.state.onbAddModal = null;
    }

    onOnbAddKeydown(ev) {
        if (ev.key === 'Enter') {
            this.saveOnbAddModal();
        } else if (ev.key === 'Escape') {
            this.closeOnbAddModal();
        }
    }

    async saveOnbAddModal() {
        const m = this.state.onbAddModal;
        if (!m || m.saving) return;
        const name = (m.name || '').trim();
        if (!name) return;
        m.saving = true;
        try {
            if (m.kind === 'department') {
                await this.rpc('/kredily/company/department/add', { vals: { name, head_id: null, sub_departments: [] } });
                await this.loadCompanyDepartments();
            } else {
                await this.rpc('/kredily/company/designation/add', { vals: { name } });
                const rows = await this.orm.searchRead('hr.job', [], ['id', 'name']);
                this.state.onbDesignations = rows;
                this.state.onbCounts.designations = rows.length;
            }
            this.state.onbAddModal = null;
        } catch (e) {
            console.error('Error adding ' + m.kind + ':', e);
            m.saving = false;
            alert('Failed to add ' + m.kind + '.');
        }
    }

    async saveSubDeptModal() {
        const m = this.state.subDeptModal;
        if (!m || m.saving) return;
        const name = (m.name || '').trim();
        if (!name) return;
        m.saving = true;
        try {
            await this.rpc('/kredily/company/sub_department/add', { department_id: m.deptId, name });
            await this.loadCompanyDepartments();
            this.state.subDeptModal = null;
        } catch (e) {
            console.error('Error adding sub-department:', e);
            m.saving = false;
            alert('Failed to add sub-department.');
        }
    }

    startAddCompanyDepartment() {
        this.state.addingDepartment = true;
        this.state.newDepartmentForm = {
            name: '', head_id: '', head_search: '', headDropdownOpen: false,
            sub_departments: [], subDeptInput: '', subDeptDropdownOpen: false,
        };
    }

    cancelAddCompanyDepartment() {
        this.state.addingDepartment = false;
        this.state.newDepartmentForm = {};
    }

    async saveNewCompanyDepartment() {
        if (!this.state.newDepartmentForm.name) {
            alert('Please enter a department name.');
            return;
        }
        try {
            const form = this.state.newDepartmentForm;
            await this.rpc('/kredily/company/department/add', {
                vals: {
                    name: form.name,
                    head_id: form.head_id || null,
                    sub_departments: form.sub_departments,
                },
            });
            await this.loadCompanyDepartments();
            this.cancelAddCompanyDepartment();
        } catch (e) {
            console.error('Error adding department:', e);
            alert('Failed to add department.');
        }
    }

    async loadCompanyCustomFields() {
        try {
            const res = await this.rpc('/kredily/company/custom_field/list', {});
            this.state.companyCustomFields = res.rows;
        } catch (e) {
            console.error('Error loading custom fields:', e);
        }
    }

    startAddCompanyCustomField() {
        this.state.addingCustomField = true;
        this.state.newCustomFieldForm = { name: '', field_type: 'text', is_required: false };
    }

    cancelAddCompanyCustomField() {
        this.state.addingCustomField = false;
        this.state.newCustomFieldForm = {};
    }

    async saveNewCompanyCustomField() {
        if (!this.state.newCustomFieldForm.name) {
            alert('Please enter a field name.');
            return;
        }
        try {
            const form = this.state.newCustomFieldForm;
            await this.rpc('/kredily/company/custom_field/add', {
                vals: { name: form.name, field_type: form.field_type, is_required: form.is_required },
            });
            await this.loadCompanyCustomFields();
            this.cancelAddCompanyCustomField();
        } catch (e) {
            console.error('Error adding custom field:', e);
            alert('Failed to add custom field.');
        }
    }

    startEditCompanyCustomField(field) {
        this.state.editingCustomFieldId = field.id;
        this.state.editCustomFieldForm = { name: field.name, field_type: field.field_type, is_required: field.is_required };
    }

    cancelEditCompanyCustomField() {
        this.state.editingCustomFieldId = null;
        this.state.editCustomFieldForm = {};
    }

    async saveEditCompanyCustomField(recordId) {
        try {
            const form = this.state.editCustomFieldForm;
            await this.rpc('/kredily/company/custom_field/update', {
                record_id: recordId,
                vals: { name: form.name, field_type: form.field_type, is_required: form.is_required },
            });
            await this.loadCompanyCustomFields();
            this.cancelEditCompanyCustomField();
        } catch (e) {
            console.error('Error saving custom field:', e);
            alert('Failed to save custom field.');
        }
    }

    async deleteCompanyCustomField(recordId) {
        if (!confirm('Delete this custom field?')) {
            return;
        }
        try {
            await this.rpc('/kredily/company/custom_field/delete', { record_id: recordId });
            this.state.companyCustomFields = this.state.companyCustomFields.filter(f => f.id !== recordId);
        } catch (e) {
            console.error('Error deleting custom field:', e);
        }
    }

    setDesignationSubTab(tab) {
        this.state.designationSubTab = tab;
        if (tab === 'grades' && !this.state.companyGrades.length) {
            this.loadCompanyList('grade');
        }
    }

    async loadCompanyList(kind) {
        const cfg = COMPANY_LIST_CONFIG[kind];
        try {
            const res = await this.rpc(cfg.listUrl, {});
            this.state[cfg.stateKey] = res.rows;
        } catch (e) {
            console.error(`Error loading ${kind}s:`, e);
        }
    }

    startEditCompanyListItem(kind, row) {
        const cfg = COMPANY_LIST_CONFIG[kind];
        this.state[cfg.editingKey] = row.id;
        this.state[cfg.editFormKey] = { name: row.name };
    }

    cancelEditCompanyListItem(kind) {
        const cfg = COMPANY_LIST_CONFIG[kind];
        this.state[cfg.editingKey] = null;
        this.state[cfg.editFormKey] = {};
    }

    async saveEditCompanyListItem(kind, recordId) {
        const cfg = COMPANY_LIST_CONFIG[kind];
        try {
            const form = this.state[cfg.editFormKey];
            await this.rpc(cfg.updateUrl, { record_id: recordId, vals: { name: form.name } });
            await this.loadCompanyList(kind);
            this.cancelEditCompanyListItem(kind);
        } catch (e) {
            console.error(`Error saving ${kind}:`, e);
            alert(`Failed to save ${kind}.`);
        }
    }

    async deleteCompanyListItem(kind, recordId) {
        const cfg = COMPANY_LIST_CONFIG[kind];
        if (!confirm(cfg.deleteConfirm)) {
            return;
        }
        try {
            const res = await this.rpc(cfg.deleteUrl, { record_id: recordId });
            if (!res.success) {
                alert(res.error || cfg.deleteFailMsg);
                return;
            }
            this.state[cfg.stateKey] = this.state[cfg.stateKey].filter(r => r.id !== recordId);
        } catch (e) {
            console.error(`Error deleting ${kind}:`, e);
        }
    }

    startAddCompanyListItem(kind) {
        const cfg = COMPANY_LIST_CONFIG[kind];
        this.state[cfg.addingKey] = true;
        this.state[cfg.newFormKey] = { name: '' };
    }

    cancelAddCompanyListItem(kind) {
        const cfg = COMPANY_LIST_CONFIG[kind];
        this.state[cfg.addingKey] = false;
        this.state[cfg.newFormKey] = {};
    }

    async saveNewCompanyListItem(kind) {
        const cfg = COMPANY_LIST_CONFIG[kind];
        const form = this.state[cfg.newFormKey];
        if (!form.name) {
            alert(`Please enter a ${kind} name.`);
            return;
        }
        try {
            await this.rpc(cfg.addUrl, { vals: { name: form.name } });
            await this.loadCompanyList(kind);
            this.cancelAddCompanyListItem(kind);
        } catch (e) {
            console.error(`Error adding ${kind}:`, e);
            alert(`Failed to add ${kind}.`);
        }
    }

    setPoliciesSubTab(tab) {
        this.state.policiesSubTab = tab;
        if (tab === 'esign') this.loadEsignSummary();
    }

    async loadEsignSummary() {
        this.state.esign.loading = true;
        try {
            const res = await this.rpc('/kredily/company/esign/list', {});
            this.state.esign.rows = res.rows || [];
            this.state.esign.error = res.error || '';
        } catch (e) {
            console.error('eSign summary load error:', e);
            this.state.esign.error = 'Could not load acknowledgements.';
        } finally {
            this.state.esign.loading = false;
        }
    }

    async selectEsignPolicy(policyId) {
        this.state.esign.selectedId = policyId;
        this.state.esign.detail = null;
        try {
            const res = await this.rpc('/kredily/company/esign/detail', { policy_id: policyId });
            this.state.esign.detail = res;
        } catch (e) {
            console.error('eSign detail load error:', e);
        }
    }

    closeEsignDetail() {
        this.state.esign.selectedId = null;
        this.state.esign.detail = null;
    }

    async loadCompanyPolicies() {
        try {
            const res = await this.rpc('/kredily/company/policy/list', {});
            this.state.companyPolicies = res.rows;
        } catch (e) {
            console.error('Error loading policies:', e);
        }
    }

    togglePolicyExpand(policyId) {
        this.state.expandedPolicyId = this.state.expandedPolicyId === policyId ? null : policyId;
    }

    togglePolicyRowCollapse(policyId) {
        this.state.policyRowsCollapsed[policyId] = !this.state.policyRowsCollapsed[policyId];
    }

    openAddPolicyModal() {
        this.state.policyModalMode = 'add';
        this.state.policyForm = { id: null, name: '', description: '', attachment: '', attachment_filename: '' };
        this.state.policyModalOpen = true;
    }

    openEditPolicyModal(policy) {
        this.state.policyModalMode = 'edit';
        this.state.policyForm = {
            id: policy.id,
            name: policy.name,
            description: policy.description,
            attachment: '',
            attachment_filename: policy.attachment_filename || '',
        };
        this.state.policyModalOpen = true;
    }

    closePolicyModal() {
        this.state.policyModalOpen = false;
        this.state.policyForm = {};
    }

    closePolicyErrorModal() {
        this.state.policyErrorMessage = '';
    }

    onPolicyFileChange(ev) {
        const file = ev.target.files[0];
        if (!file) {
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            this.state.policyForm.attachment = reader.result.split(',')[1];
            this.state.policyForm.attachment_filename = file.name;
        };
        reader.readAsDataURL(file);
    }

    async savePolicy() {
        const form = this.state.policyForm;
        if (!form.name || !form.name.trim()) {
            this.state.policyErrorMessage = 'Policy title cannot be empty.';
            return;
        }
        if (!form.description || !form.description.trim()) {
            this.state.policyErrorMessage = 'Description cannot be empty.';
            return;
        }
        if (!form.attachment_filename) {
            this.state.policyErrorMessage = 'Please select a file.';
            return;
        }
        try {
            if (this.state.policyModalMode === 'edit') {
                const res = await this.rpc('/kredily/company/policy/update', {
                    record_id: this.state.policyForm.id,
                    vals: this.state.policyForm,
                });
                const idx = this.state.companyPolicies.findIndex(p => p.id === res.record.id);
                if (idx !== -1) {
                    this.state.companyPolicies[idx] = res.record;
                }
            } else {
                const res = await this.rpc('/kredily/company/policy/add', { vals: this.state.policyForm });
                this.state.companyPolicies.unshift(res.record);
            }
            this.closePolicyModal();
        } catch (e) {
            console.error('Error saving policy:', e);
            this.state.policyErrorMessage = 'Failed to save policy.';
        }
    }

    async deleteCompanyPolicy(recordId) {
        if (!confirm('Delete this policy?')) {
            return;
        }
        try {
            await this.rpc('/kredily/company/policy/delete', { record_id: recordId });
            this.state.companyPolicies = this.state.companyPolicies.filter(p => p.id !== recordId);
        } catch (e) {
            console.error('Error deleting policy:', e);
        }
    }

    async loadPersonsCounts() {
        try {
            this.state.personsCounts = await this.rpc('/kredily/company/person/counts', {});
        } catch (e) {
            console.error('Error loading persons counts:', e);
        }
    }

    get statutoryStats() {
        const s = this.state.statutoryCompanyId || {};
        const fields = ['entity_type', 'cin', 'date_of_incorporation', 'company_pan', 'company_tan', 'gst'];
        const filledCount = fields.filter((f) => s[f]).length;
        return {
            filledCount,
            total: fields.length,
            percent: Math.round((filledCount / fields.length) * 100),
        };
    }

    async loadStatutoryCompanyId() {
        try {
            this.state.statutoryCompanyId = await this.rpc('/kredily/company/statutory', {});
        } catch (e) {
            console.error('Error loading statutory company ID:', e);
        }
    }

    startEditStatutoryCompanyId() {
        this.state.statutoryForm = { ...this.state.statutoryCompanyId };
        this.state.statutoryEditing = true;
    }

    cancelEditStatutoryCompanyId() {
        this.state.statutoryEditing = false;
        this.state.statutoryForm = {};
    }

    async saveStatutoryCompanyId() {
        try {
            await this.rpc('/kredily/company/statutory/update', { vals: this.state.statutoryForm });
            await this.loadStatutoryCompanyId();
            this.state.statutoryEditing = false;
            this.state.statutoryForm = {};
        } catch (e) {
            console.error('Error saving statutory company ID:', e);
            alert('Failed to save.');
        }
    }

    setPersonsSubTab(role) {
        this.state.personsSubTab = role;
        this.loadCompanyPersons();
    }

    async loadCompanyPersons() {
        try {
            const res = await this.rpc('/kredily/company/person/list', { role: this.state.personsSubTab });
            this.state.companyPersons = res.rows;
        } catch (e) {
            console.error('Error loading persons:', e);
        }
    }

    startAddPerson() {
        this.state.addingPerson = true;
        this.state.newPersonForm = { name: '', email: '', id_number: '', phone: '' };
    }

    cancelAddPerson() {
        this.state.addingPerson = false;
        this.state.newPersonForm = {};
    }

    async saveNewPerson() {
        if (!this.state.newPersonForm.name) {
            alert('Please enter a name.');
            return;
        }
        try {
            const res = await this.rpc('/kredily/company/person/add', {
                role: this.state.personsSubTab,
                vals: this.state.newPersonForm,
            });
            this.state.companyPersons.unshift(res.record);
            this.cancelAddPerson();
            this.loadPersonsCounts();
        } catch (e) {
            console.error('Error adding person:', e);
            alert('Failed to add entry.');
        }
    }

    startEditPerson(person) {
        this.state.editingPersonId = person.id;
        this.state.editPersonForm = { ...person };
    }

    cancelEditPerson() {
        this.state.editingPersonId = null;
        this.state.editPersonForm = {};
    }

    async saveEditPerson(recordId) {
        try {
            const res = await this.rpc('/kredily/company/person/update', {
                record_id: recordId,
                vals: this.state.editPersonForm,
            });
            const idx = this.state.companyPersons.findIndex(p => p.id === recordId);
            if (idx !== -1) {
                this.state.companyPersons[idx] = res.record;
            }
            this.cancelEditPerson();
        } catch (e) {
            console.error('Error saving person:', e);
            alert('Failed to save entry.');
        }
    }

    async deleteCompanyPerson(recordId) {
        if (!confirm('Delete this entry?')) {
            return;
        }
        try {
            await this.rpc('/kredily/company/person/delete', { record_id: recordId });
            this.state.companyPersons = this.state.companyPersons.filter(p => p.id !== recordId);
            this.loadPersonsCounts();
        } catch (e) {
            console.error('Error deleting person:', e);
        }
    }

    async loadCompanyBankAccounts() {
        try {
            const res = await this.rpc('/kredily/company/bank/list', {});
            this.state.companyBankAccounts = res.rows;
        } catch (e) {
            console.error('Error loading bank accounts:', e);
        }
    }

    startAddBankAccount() {
        this.state.addingBank = true;
        this.state.newBankForm = { account_title: '', bank_name: '', account_number: '', branch_name: '', city: '', ifsc_code: '', account_type: 'current', corporate_id: '' };
    }

    cancelAddBankAccount() {
        this.state.addingBank = false;
        this.state.newBankForm = {};
    }

    async saveNewBankAccount() {
        if (!this.state.newBankForm.account_title) {
            alert('Please enter an account title.');
            return;
        }
        try {
            const res = await this.rpc('/kredily/company/bank/add', { vals: this.state.newBankForm });
            this.state.companyBankAccounts.unshift(res.record);
            this.cancelAddBankAccount();
        } catch (e) {
            console.error('Error adding bank account:', e);
            alert('Failed to add bank account.');
        }
    }

    startEditBankAccount(account) {
        this.state.editingBankId = account.id;
        this.state.editBankForm = { ...account };
    }

    cancelEditBankAccount() {
        this.state.editingBankId = null;
        this.state.editBankForm = {};
    }

    async saveEditBankAccount(recordId) {
        try {
            const res = await this.rpc('/kredily/company/bank/update', {
                record_id: recordId,
                vals: this.state.editBankForm,
            });
            const idx = this.state.companyBankAccounts.findIndex(a => a.id === recordId);
            if (idx !== -1) {
                this.state.companyBankAccounts[idx] = res.record;
            }
            this.cancelEditBankAccount();
        } catch (e) {
            console.error('Error saving bank account:', e);
            alert('Failed to save bank account.');
        }
    }

    async deleteCompanyBankAccount(recordId) {
        if (!confirm('Delete this bank account?')) {
            return;
        }
        try {
            await this.rpc('/kredily/company/bank/delete', { record_id: recordId });
            this.state.companyBankAccounts = this.state.companyBankAccounts.filter(a => a.id !== recordId);
        } catch (e) {
            console.error('Error deleting bank account:', e);
        }
    }

    async loadCompanyAddresses() {
        try {
            const res = await this.rpc('/kredily/company/address/list', {});
            this.state.companyAddresses = res.rows;
        } catch (e) {
            console.error('Error loading company addresses:', e);
        }
    }

    startEditAddress(addr) {
        this.state.editingAddressId = addr.id;
        this.state.editAddressForm = {
            title: addr.title,
            address_line1: addr.address_line1,
            address_line2: addr.address_line2,
            city: addr.city,
            state: addr.state,
            country: addr.country,
            pincode: addr.pincode,
        };
    }

    cancelEditAddress() {
        this.state.editingAddressId = null;
        this.state.editAddressForm = {};
    }

    async saveEditAddress(recordId) {
        try {
            const res = await this.rpc('/kredily/company/address/update', {
                record_id: recordId,
                vals: this.state.editAddressForm,
            });
            const idx = this.state.companyAddresses.findIndex(a => a.id === recordId);
            if (idx !== -1) {
                this.state.companyAddresses[idx] = res.record;
            }
            this.cancelEditAddress();
        } catch (e) {
            console.error('Error saving address:', e);
            alert('Failed to save address.');
        }
    }

    async deleteCompanyAddress(recordId) {
        if (!confirm('Delete this address?')) {
            return;
        }
        try {
            await this.rpc('/kredily/company/address/delete', { record_id: recordId });
            this.state.companyAddresses = this.state.companyAddresses.filter(a => a.id !== recordId);
        } catch (e) {
            console.error('Error deleting address:', e);
        }
    }

    startAddCompanyAddress() {
        this.state.addingAddress = true;
        this.state.newAddressForm = { title: '', address_line1: '', address_line2: '', city: '', state: '', country: '', pincode: '' };
    }

    cancelAddCompanyAddress() {
        this.state.addingAddress = false;
        this.state.newAddressForm = {};
    }

    async saveNewCompanyAddress() {
        if (!this.state.newAddressForm.title) {
            alert('Please enter an address title.');
            return;
        }
        try {
            const res = await this.rpc('/kredily/company/address/add', { vals: this.state.newAddressForm });
            this.state.companyAddresses.push(res.record);
            this.cancelAddCompanyAddress();
        } catch (e) {
            console.error('Error adding address:', e);
            alert('Failed to add address.');
        }
    }

    /* Kredily shows non-admins only Overview, Address and Policies. */
    companyTabVisible(tab) {
        const canEdit = !this.state.companyProfile || this.state.companyProfile.can_edit !== false;
        return canEdit || ['policies'].includes(tab);
    }

    /* Sidebar "Current Plan" card (same plan record as Company Profile > My Plan). */
    async loadPlanForSidebar() {
        try {
            const plan = await this.rpc('/kredily/company/plan', {});
            this.state.myPlan.selectedPlan = plan.plan;
            this.state.myPlan.seatsTotal = plan.seats_total;
            this.state.myPlan.seatsUsed = plan.seats_used;
            this.state.myPlan.validTill = plan.valid_till;
            this.state.myPlan.activeSince = plan.active_since;
            this.state.myPlan.canEdit = plan.can_edit;
        } catch (e) {
            console.error('Sidebar plan load error:', e);
        }
    }

    get sidebarPlanLabel() {
        const cfg = PLAN_CONFIG[this.state.myPlan.selectedPlan];
        return cfg ? cfg.label : 'Plan';
    }

    async loadCompanyProfile() {
        try {
            const res = await this.rpc('/kredily/company/profile', {});
            this.state.companyProfile = res;
            if (res.can_edit === false && !['overview', 'address', 'policies'].includes(this.state.companyProfileTab)) {
                this.state.companyProfileTab = 'overview';
            }
            // Overview stat cards need departments and designations even before those tabs are opened.
            this.loadCompanyDepartments();
            this.loadCompanyList('designation');
        } catch (e) {
            console.error('Error loading company profile:', e);
        }
        try {
            const plan = await this.rpc('/kredily/company/plan', {});
            this.state.myPlan.selectedPlan = plan.plan;
            this.state.myPlan.seatsTotal = plan.seats_total;
            this.state.myPlan.seatsUsed = plan.seats_used;
            this.state.myPlan.validTill = plan.valid_till;
            this.state.myPlan.activeSince = plan.active_since;
            this.state.myPlan.canEdit = plan.can_edit;
        } catch (e) {
            console.error('Error loading company plan:', e);
        }
    }

    startEditCompanyProfile() {
        this.state.companyProfileForm = { ...this.state.companyProfile };
        this.state.companyProfileEditing = true;
    }

    onCompanyLogoChange(ev) {
        const file = ev.target.files[0];
        if (!file) return;
        if (!file.type.startsWith('image/')) {
            alert('Please choose an image file.');
            return;
        }
        const reader = new FileReader();
        reader.onload = async () => {
            const base64 = reader.result.split(',')[1];
            try {
                await this.rpc('/kredily/company/profile/logo', { image_base64: base64 });
                this.state.companyProfile.logo_url = `/web/image/res.company/${this.state.companyProfile.id}/logo?v=${Date.now()}`;
            } catch (e) {
                console.error('Error updating company logo:', e);
                alert('Failed to update logo.');
            }
        };
        reader.readAsDataURL(file);
    }

    focusDomainNameInput(ev) {
        const input = ev.target.previousElementSibling;
        if (input) input.focus();
    }

    cancelEditCompanyProfile() {
        this.state.companyProfileEditing = false;
        this.state.companyProfileForm = {};
    }

    async saveCompanyProfile() {
        try {
            await this.rpc('/kredily/company/profile/update', { vals: this.state.companyProfileForm });
            await this.loadCompanyProfile();
            this.state.companyProfileEditing = false;
            this.state.companyProfileForm = {};
        } catch (e) {
            console.error('Error saving company profile:', e);
            alert('Failed to save company profile.');
        }
    }

    setLeaveSubTab(tab) {
        this.state.activeLeaveSubTab = tab;
        if (tab === 'rules' && !this.state.leaveRules.customTypesLoaded) {
            this.loadCustomLeaveRuleTypes();
        }
        if (tab === 'balance' && !this.state.leaveBalance.loaded) {
            this.loadLeaveBalance();
        }
    }

    async loadLeaveBalance() {
        this.state.leaveBalance.loading = true;
        try {
            const [dirRes, balRes] = await Promise.all([
                this.rpc('/kredily/directory/data', {
                    search: '', filters: {}, page: 1, per_page: 1000, sort_by: 'name', sort_dir: 'asc',
                }),
                this.rpc('/kredily/leave/balance_bulk', {}),
            ]);
            this.state.leaveBalTypes = balRes.leave_types;
            const balByEmp = {};
            balRes.rows.forEach(r => { balByEmp[r.employee_id] = r; });
            this.state.leaveBalance.rows = dirRes.rows.map(emp => {
                const bal = balByEmp[emp.id] || { balances: {}, used_pct: 0, risk: 'no_policy' };
                return {
                    id: emp.emp_code || emp.id,
                    recId: emp.id,
                    name: emp.name,
                    avatar: emp.avatar,
                    avatarColor: emp.avatar_color,
                    department: emp.department,
                    location: emp.location,
                    balances: bal.balances,
                    usedPct: bal.used_pct,
                    risk: bal.risk,
                };
            });
            this.state.leaveBalance.loaded = true;
        } catch (e) {
            console.error('Error loading leave balance:', e);
        } finally {
            this.state.leaveBalance.loading = false;
        }
    }

    leaveBalCellValue(brow, leaveTypeId) {
        const b = brow.balances && brow.balances[leaveTypeId];
        return b ? b.remaining : 0;
    }

    leaveBalRiskLabel(risk) {
        return this.leaveBalRiskLabels[risk] || risk;
    }

    _applyLeaveRuleDetails(id, r) {
        this.state.leaveRules.details[id] = {
            name: r.name,
            effectiveDate: r.effectiveDate,
            description: r.description,
            shortName: r.shortName,
            leavesAllowed: r.leavesAllowed,
            weekendsCountAsLeave: r.weekendsCountAsLeave,
            holidaysBetweenLeave: r.holidaysBetweenLeave,
            accrualBasis: r.accrualBasis,
            presentDayBasis: r.presentDayBasis,
            accrualFrequency: r.accrualFrequency,
            accrualPeriod: r.accrualPeriod,
            allowedUnderProbation: r.allowedUnderProbation,
            allowedUnderNotice: r.allowedUnderNotice,
            leaveEncashEnabled: r.leaveEncashEnabled,
            maxLeavesEncashable: r.maxLeavesEncashable,
            carryForwardEnabled: r.carryForwardEnabled,
            allRemainingLeaves: r.allRemainingLeaves,
            maxLeavesCarryForward: r.maxLeavesCarryForward,
            maxLeavesAllowedInMonth: r.maxLeavesAllowedInMonth,
            continuousLeavesAllowed: r.continuousLeavesAllowed,
            negativeLeavesAllowed: r.negativeLeavesAllowed,
            negativeLeavesCount: r.negativeLeavesCount,
            futureDatedLeavesAllowed: r.futureDatedLeavesAllowed,
            futureDatedLeavesAllowedAfter: r.futureDatedLeavesAllowedAfter,
            backdatedLeavesAllowed: r.backdatedLeavesAllowed,
            backdatedLeavesAllowedUpTo: r.backdatedLeavesAllowedUpTo,
            applyLeavesForNextYearTill: r.applyLeavesForNextYearTill,
        };
    }

    async loadCustomLeaveRuleTypes() {
        try {
            const res = await this.rpc('/kredily/leave/rules/list', {});
            for (const r of res.rules) {
                const id = `db_${r.id}`;
                if (!this.state.leaveRules.types.find(t => t.id === id)) {
                    this.state.leaveRules.types.push({
                        id, name: r.name, employees: r.employees, disabled: r.disabled,
                    });
                }
                this._applyLeaveRuleDetails(id, r);
            }
            this.state.leaveRules.customTypesLoaded = true;
        } catch (e) {
            console.error('Error loading leave rule types:', e);
        }
    }

    async onCreateLeaveRule() {
        const res = await this.rpc('/kredily/leave/rules/create', {});
        if (res.success) {
            const id = `db_${res.rule.id}`;
            this.state.leaveRules.types.push({
                id, name: res.rule.name, employees: res.rule.employees, disabled: res.rule.disabled,
            });
            this._applyLeaveRuleDetails(id, res.rule);
            this.selectLeaveRule(id);
        }
    }

    setLeaveRulesTab(tab) {
        this.state.leaveRules.activeTab = tab;
        if (tab === 'assign' && this.state.leaveRules.assign.rows.length === 0) {
            this.loadLeaveAssignRows();
        }
    }

    setLeaveRuleDetailTab(tab) {
        this.state.leaveRules.detailTab = tab;
    }

    toggleLeaveRuleEdit() {
        this.state.leaveRules.editingGeneral = !this.state.leaveRules.editingGeneral;
    }

    cancelLeaveRuleEdit() {
        this.state.leaveRules.editingGeneral = false;
    }

    async saveLeaveRuleEdit() {
        const id = this.state.leaveRules.selectedId;
        const type = this.state.leaveRules.types.find(t => t.id === id);
        const details = this.state.leaveRules.details[id];
        if (type && details) {
            type.name = details.name;
        }
        if (typeof id === 'string' && id.startsWith('db_') && details) {
            await this.rpc('/kredily/leave/rules/update', {
                rule_id: id.slice(3),
                vals: {
                    name: details.name,
                    description: details.description,
                    short_name: details.shortName,
                    leaves_allowed: details.leavesAllowed,
                    weekends_count_as_leave: details.weekendsCountAsLeave,
                    holidays_between_leave: details.holidaysBetweenLeave,
                    accrual_basis: details.accrualBasis,
                    present_day_basis: details.presentDayBasis,
                    accrual_frequency: details.accrualFrequency,
                    accrual_period: details.accrualPeriod,
                    allowed_under_probation: details.allowedUnderProbation,
                    allowed_under_notice: details.allowedUnderNotice,
                    leave_encash_enabled: details.leaveEncashEnabled,
                    max_leaves_encashable: details.maxLeavesEncashable,
                    carry_forward_enabled: details.carryForwardEnabled,
                    all_remaining_leaves: details.allRemainingLeaves,
                    max_leaves_carry_forward: details.maxLeavesCarryForward,
                },
            });
        }
        this.state.leaveRules.editingGeneral = false;
    }

    toggleLeaveRuleAdvancedEdit() {
        this.state.leaveRules.editingAdvanced = !this.state.leaveRules.editingAdvanced;
    }

    cancelLeaveRuleAdvancedEdit() {
        this.state.leaveRules.editingAdvanced = false;
    }

    async saveLeaveRuleAdvancedEdit() {
        const id = this.state.leaveRules.selectedId;
        const details = this.state.leaveRules.details[id];
        if (typeof id === 'string' && id.startsWith('db_') && details) {
            await this.rpc('/kredily/leave/rules/update', {
                rule_id: id.slice(3),
                vals: {
                    max_leaves_allowed_in_month: details.maxLeavesAllowedInMonth,
                    continuous_leaves_allowed: details.continuousLeavesAllowed,
                    negative_leaves_allowed: details.negativeLeavesAllowed,
                    negative_leaves_count: details.negativeLeavesCount,
                    future_dated_leaves_allowed: details.futureDatedLeavesAllowed,
                    future_dated_leaves_allowed_after: details.futureDatedLeavesAllowedAfter,
                    backdated_leaves_allowed: details.backdatedLeavesAllowed,
                    backdated_leaves_allowed_up_to: details.backdatedLeavesAllowedUpTo,
                    apply_leaves_for_next_year_till: details.applyLeavesForNextYearTill,
                },
            });
        }
        this.state.leaveRules.editingAdvanced = false;
    }

    // Employees for "Assign Leave Rules" are loaded from /kredily/directory/data
    // (the same endpoint the Directory module itself uses), so only employees
    // that exist in Directory ever show up here. Search and pagination happen
    // server-side, mirroring Attendance's loadAssignRules().
    async loadLeaveAssignRows() {
        this.state.leaveRules.assign.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/data', {
                search: this.state.leaveRules.assign.search,
                filters: {},
                page: this.state.leaveRules.assign.page,
                per_page: this.state.leaveRules.assign.perPage,
                sort_by: 'name',
                sort_dir: 'asc',
            });
            this.state.leaveRules.assign.rows = res.rows.map(r => ({
                id: r.id,
                // Displayed "ID" column must match Directory's own ID column
                // exactly, which shows emp_code (not the internal record id).
                empCode: r.emp_code || String(r.id),
                name: r.name,
                avatar: r.avatar,
                avatarColor: r.avatar_color,
                department: r.department,
                manager: r.manager === 'No Manager' ? '' : r.manager,
                type: r.employee_type || '',
                rulesApplied: [],
                subDepartment: r.sub_department || '',
                designation: r.designation || '',
                location: r.location || '',
                dateOfJoining: r.date_of_joining || '',
            }));
            this.state.leaveRules.assign.total = res.total;
            this.state.leaveRules.assign.pages = res.pages;
            this.state.leaveRules.assign.page = res.page;
        } catch (e) {
            console.error('Error loading leave assign rules data:', e);
        } finally {
            this.state.leaveRules.assign.loading = false;
        }
    }

    get leaveAssignTotalPages() {
        return this.state.leaveRules.assign.pages;
    }

    get leaveAssignPageRows() {
        return this.state.leaveRules.assign.rows;
    }

    get leaveAssignPageNumbers() {
        const total = this.leaveAssignTotalPages;
        const nums = [];
        for (let i = 1; i <= total; i++) nums.push(i);
        return nums;
    }

    get leaveAssignSelectAll() {
        const rows = this.leaveAssignPageRows;
        return rows.length > 0 && rows.every(r => this.state.leaveRules.assign.selectedIds.includes(r.id));
    }

    onLeaveAssignSearch(ev) {
        this.state.leaveRules.assign.search = ev.target.value;
        this.state.leaveRules.assign.page = 1;
        this.loadLeaveAssignRows();
    }

    confirmRemoveRuleApplied(rowId, rule) {
        this.state.leaveRules.removeRuleConfirm = { rowId, rule };
    }

    cancelRemoveRuleApplied() {
        this.state.leaveRules.removeRuleConfirm = null;
    }

    confirmRemoveRuleAppliedYes() {
        const { rowId, rule } = this.state.leaveRules.removeRuleConfirm;
        const row = this.state.leaveRules.assign.rows.find(r => r.id === rowId);
        if (row) {
            row.rulesApplied = row.rulesApplied.filter(r => r !== rule);
        }
        this.state.leaveRules.removeRuleConfirm = null;
    }

    toggleSelectLeaveAssign(id) {
        const ids = this.state.leaveRules.assign.selectedIds;
        const idx = ids.indexOf(id);
        if (idx >= 0) ids.splice(idx, 1);
        else ids.push(id);
    }

    toggleSelectAllLeaveAssign() {
        const ids = this.state.leaveRules.assign.selectedIds;
        const pageIds = this.leaveAssignPageRows.map(r => r.id);
        if (this.leaveAssignSelectAll) {
            this.state.leaveRules.assign.selectedIds = ids.filter(id => !pageIds.includes(id));
        } else {
            pageIds.forEach(id => { if (!ids.includes(id)) ids.push(id); });
        }
    }

    setLeaveAssignPage(page) {
        const total = this.leaveAssignTotalPages;
        if (page < 1 || page > total) return;
        this.state.leaveRules.assign.page = page;
        this.loadLeaveAssignRows();
    }

    onLeaveAssignRulesClick() {
        if (this.state.leaveRules.assign.selectedIds.length === 0) {
            this.state.showLeaveAssignInfoModal = true;
            return;
        }
        this.state.leaveRules.assign.showAssignRuleModal = true;
        this.state.leaveRules.assign.assignRuleSelectedIds = [];
        this.state.leaveRules.assign.assignEffectiveDate = '';
    }

    closeLeaveAssignInfoModal() {
        this.state.showLeaveAssignInfoModal = false;
    }

    get assignableLeaveRuleTypes() {
        return this.state.leaveRules.types.filter(t => t.id !== 'earned');
    }

    toggleAssignRuleType(id) {
        const ids = this.state.leaveRules.assign.assignRuleSelectedIds;
        const idx = ids.indexOf(id);
        if (idx >= 0) ids.splice(idx, 1);
        else ids.push(id);
    }

    closeAssignRuleModal() {
        this.state.leaveRules.assign.showAssignRuleModal = false;
    }

    applyAssignRule() {
        const assign = this.state.leaveRules.assign;
        const ruleNames = this.state.leaveRules.types
            .filter(t => assign.assignRuleSelectedIds.includes(t.id))
            .map(t => t.name);
        if (ruleNames.length > 0) {
            assign.rows.forEach(row => {
                if (assign.selectedIds.includes(row.id)) {
                    row.rulesApplied = ruleNames;
                }
            });
        }
        assign.showAssignRuleModal = false;
        assign.selectedIds = [];
        assign.assignRuleSelectedIds = [];
        assign.assignEffectiveDate = '';
    }

    get filteredLeaveBalanceRows() {
        const search = (this.state.leaveBalance.search || '').toLowerCase();
        const rows = this.state.leaveBalance.rows;
        if (!search) return rows;
        return rows.filter(r => r.name.toLowerCase().includes(search));
    }

    get leaveBalanceTotalPages() {
        return Math.max(1, Math.ceil(this.filteredLeaveBalanceRows.length / this.state.leaveBalance.perPage));
    }

    get leaveBalancePageRows() {
        const page = this.state.leaveBalance.page;
        const perPage = this.state.leaveBalance.perPage;
        const start = (page - 1) * perPage;
        return this.filteredLeaveBalanceRows.slice(start, start + perPage);
    }

    get leaveBalSelectAll() {
        const rows = this.leaveBalancePageRows;
        return rows.length > 0 && rows.every(r => this.state.leaveBalance.selectedIds.includes(r.recId));
    }

    toggleSelectLeaveBal(id) {
        const ids = this.state.leaveBalance.selectedIds;
        const idx = ids.indexOf(id);
        if (idx >= 0) ids.splice(idx, 1);
        else ids.push(id);
    }

    toggleSelectAllLeaveBal() {
        const ids = this.state.leaveBalance.selectedIds;
        const pageIds = this.leaveBalancePageRows.map(r => r.recId);
        if (this.leaveBalSelectAll) {
            this.state.leaveBalance.selectedIds = ids.filter(id => !pageIds.includes(id));
        } else {
            pageIds.forEach(id => { if (!ids.includes(id)) ids.push(id); });
        }
    }

    get leaveBalancePageNumbers() {
        const total = this.leaveBalanceTotalPages;
        const nums = [];
        for (let i = 1; i <= total; i++) nums.push(i);
        return nums;
    }

    onLeaveBalanceSearch(ev) {
        this.state.leaveBalance.search = ev.target.value;
        this.state.leaveBalance.page = 1;
    }

    setLeaveBalancePage(page) {
        const total = this.leaveBalanceTotalPages;
        if (page < 1 || page > total) return;
        this.state.leaveBalance.page = page;
    }

    confirmDeleteLeaveRule(id) {
        this.state.leaveRules.deleteConfirmId = id;
    }

    cancelDeleteLeaveRule() {
        this.state.leaveRules.deleteConfirmId = null;
    }

    async confirmDeleteLeaveRuleYes() {
        const id = this.state.leaveRules.deleteConfirmId;
        if (typeof id === 'string' && id.startsWith('db_')) {
            await this.rpc('/kredily/leave/rules/delete', { rule_id: id.slice(3) });
        }
        this.state.leaveRules.types = this.state.leaveRules.types.filter(t => t.id !== id);
        delete this.state.leaveRules.details[id];
        if (this.state.leaveRules.selectedId === id) {
            const next = this.state.leaveRules.types[0];
            if (next) this.selectLeaveRule(next.id);
        }
        this.state.leaveRules.deleteConfirmId = null;
    }

    selectLeaveRule(id) {
        this.state.leaveRules.selectedId = id;
        this.state.leaveRules.detailTab = 'general';
        this.state.leaveRules.editingGeneral = false;
        this.state.leaveRules.editingAdvanced = false;
        if (!this.state.leaveRules.details[id]) {
            const type = this.state.leaveRules.types.find(t => t.id === id);
            this.state.leaveRules.details[id] = {
                name: type ? type.name : '',
                description: 'This is a default description for the Leave Type. You can customise this.',
                shortName: '',
                leavesAllowed: '0.0',
                weekendsCountAsLeave: false,
                holidaysBetweenLeave: false,
                accrualBasis: false,
                presentDayBasis: false,
                accrualFrequency: 'Monthly',
                accrualPeriod: 'End',
                allowedUnderProbation: false,
                allowedUnderNotice: false,
                leaveEncashEnabled: false,
                carryForwardEnabled: false,
                allRemainingLeaves: false,
            };
        }
    }

    get selectedLeaveRule() {
        return this.state.leaveRules.details[this.state.leaveRules.selectedId];
    }

    get leaveRuleDayOptions() {
        const opts = [];
        for (let i = 0; i <= 31; i++) {
            opts.push({ value: String(i), label: i < 10 ? '0' + i : String(i) });
        }
        return opts;
    }

    get leaveRuleIntegerOptions() {
        const opts = [];
        for (let i = 0; i <= 31; i++) {
            opts.push({ value: String(i), label: String(i) });
        }
        return opts;
    }

    get leaveRuleHalfStepOptions() {
        const opts = [];
        for (let i = 0; i <= 62; i++) {
            const val = i / 2;
            const str = val % 1 === 0 ? String(val) : val.toFixed(1);
            opts.push({ value: str, label: str });
        }
        return opts;
    }

    get leaveRuleLargeDayOptions() {
        const opts = [];
        for (let i = 0; i <= 365; i++) {
            opts.push({ value: String(i), label: i < 10 ? '0' + i : String(i) });
        }
        return opts;
    }

    goOdooHome() {
        // Open Odoo's apps menu (home screen) in place, the same way the navbar
        // icon does in other apps — no page reload. Kredily hides the navbar, so
        // un-hide it while the menu is open and hide it again if the menu closes
        // without leaving Kredily.
        const body = document.body;
        const toggle = document.querySelector(
            '.o_navbar_apps_menu > .dropdown-toggle, .o_navbar_apps_menu > button'
        );
        if (!toggle) {
            window.location.href = '/web';
            return;
        }
        body.classList.add('kredily-show-home');
        // Wait until this click has finished bubbling, otherwise the dropdown
        // sees it as an outside click and closes straight away.
        setTimeout(() => {
            toggle.click();
            const menu = toggle.closest('.o_navbar_apps_menu');
            if (!menu) return;
            const observer = new MutationObserver(() => {
                if (!menu.classList.contains('show') || !menu.isConnected) {
                    observer.disconnect();
                    body.classList.remove('kredily-show-home');
                }
            });
            observer.observe(menu, { attributes: true, attributeFilter: ['class'] });
        }, 0);
    }

    openAppLauncher() {
        this._applyActiveApp('launcher');
        this._syncAppHash('launcher');
        this.loadLauncherExtras();
    }

    loadLauncherExtras() {
        if (this.state.dashExtrasLoaded) return;
        this.state.dashExtrasLoaded = true;
        this.loadAnnouncements();
        if (!this.state.setupSettingsLoaded) this.loadPayrollSettings();
        this.loadP2Activity();
        this.loadHolidays();
        this.loadUpcomingBirthdays();
        this.loadUpcomingAnniversaries();
        if (!this.state.headcountTrend.length) this.loadDashboardTrends();
        this.loadAttendanceSnapshot();
        this.loadCompliance();
        this.loadLastCycle();
    }

    async loadAttendanceSnapshot() {
        this.state.attSnapLoading = true;
        try {
            const res = await this.rpc('/kredily/dashboard/attendance_snapshot', {});
            this.state.attSnap = res;
        } catch (e) {
            console.error('Attendance snapshot load error:', e);
        }
        this.state.attSnapLoading = false;
    }

    // ── Dashboard charts (Headcount Trend / Payroll Spend, last 6 months) ──
    async loadDashboardTrends() {
        this.state.trendsLoading = true;
        try {
            const res = await this.rpc('/kredily/dashboard/trends', {});
            this.state.headcountTrend = res.headcount || [];
            this.state.payrollTrend = res.payroll_spend || [];
        } catch (e) {
            console.error('Dashboard trends load error:', e);
        }
        this.state.trendsLoading = false;
    }

    async loadLastCycle() {
        try {
            const res = await this.rpc('/kredily/dashboard/last_cycle', {});
            this.state.lastCycle = (res && res.label) ? res : null;
        } catch (e) {
            console.error('Last cycle load error:', e);
        }
    }

    async loadCompliance() {
        try {
            this.state.compliance = await this.rpc('/kredily/dashboard/compliance', {});
        } catch (e) {
            console.error('Compliance load error:', e);
        }
    }

    get headcountTrendMax() {
        return Math.max(1, ...this.state.headcountTrend.map((m) => m.value));
    }

    get payrollTrendMax() {
        return Math.max(1, ...this.state.payrollTrend.map((m) => m.value));
    }

    get payrollTrendHasData() {
        return this.state.payrollTrend.some((m) => m.value > 0);
    }

    async loadMyPay() {
        this.state.myPay.loading = true;
        try {
            this.state.myPay.data = await this.rpc('/kredily/my_pay/hub', {});
            this.state.myPay.loaded = true;
        } catch (e) {
            console.error('My Pay load error:', e);
        }
        this.state.myPay.loading = false;
    }

    get myPayFyOptions() {
        const list = (this.state.myPay.data && this.state.myPay.data.payslips) || [];
        return [...new Set(list.map((p) => p.fy))];
    }

    get myPayPayslips() {
        const list = (this.state.myPay.data && this.state.myPay.data.payslips) || [];
        const q = (this.state.myPay.search || '').toLowerCase().trim();
        const fy = this.state.myPay.fy || (list[0] && list[0].fy);
        return list.filter((p) => p.fy === fy && (!q || p.title.toLowerCase().includes(q)));
    }

    onMyPaySearch(ev) {
        this.state.myPay.search = ev.target.value;
    }

    onMyPayFy(ev) {
        this.state.myPay.fy = ev.target.value;
    }

    downloadMyPayslip(id) {
        window.location.href = `/kredily/pay_register/payslip_pdf?record_id=${id}`;
    }

    viewMyPayslip(ps) {
        // Opens the PDF in the in-page viewer (same as Kredily's "View")
        this.state.myPay.viewer = {
            id: ps.id,
            title: ps.title.replace(' · ', '-').replace(/ /g, '-') + (ps.status === 'completed' ? '' : ' (Preview)') + '.pdf',
            url: `/kredily/pay_register/payslip_pdf?record_id=${ps.id}&inline=1`,
        };
    }

    closeMyPayViewer() {
        this.state.myPay.viewer = null;
    }

    downloadAllMyPayslips() {
        const rows = this.myPayPayslips;
        if (!rows.length) return;
        const d = this.state.myPay.data;
        window.location.href = `/kredily/pay_register/payslip_bulk_pdf?payroll_id=${d.payroll_id}&record_ids=${rows.map((r) => r.id).join(',')}`;
    }

    async loadMyPayTax() {
        try {
            this.state.myPay.tax = await this.rpc('/kredily/my_pay/tax', {});
            const t = this.state.myPay.tax;
            if (t && t.found) {
                const tab = this.state.myPay.taxTab;
                if (tab === 'summary' && !t.show_projection) this.state.myPay.taxTab = t.show_computation ? 'computation' : 'declarations';
                if (tab === 'computation' && !t.show_computation) this.state.myPay.taxTab = t.show_projection ? 'summary' : 'declarations';
            }
        } catch (e) {
            console.error('My Pay tax load error:', e);
        }
    }

    async loadMyPayStructure() {
        try {
            this.state.myPay.structure = await this.rpc('/kredily/my_pay/structure', {});
        } catch (e) {
            console.error('My Pay structure load error:', e);
        }
    }

    async loadMyPayBank() {
        try {
            this.state.myPay.bank = await this.rpc('/kredily/my_pay/bank', {});
        } catch (e) {
            console.error('My Pay bank load error:', e);
        }
    }

    openBankModal() {
        const b = (this.state.myPay.bank && this.state.myPay.bank.bank) || {};
        const today = new Date();
        const iso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
        this.state.myPay.bankModal = { open: true, holder: b.holder || '', account: '', ifsc: b.ifsc || '', date: iso, saving: false, error: '', errors: {} };
    }

    closeBankModal() {
        this.state.myPay.bankModal.open = false;
    }

    _bankFieldError(field) {
        const m = this.state.myPay.bankModal;
        if (field === 'holder') {
            const v = (m.holder || '').trim();
            if (!v) return 'Account holder name is required.';
            if (v.length < 3) return 'Enter the full name as per bank records.';
            if (!/^[A-Za-z][A-Za-z .'-]*$/.test(v)) return 'Use letters, spaces and . \' - only.';
        } else if (field === 'account') {
            if (!m.account) return 'Account number is required.';
            if (m.account.length < 9 || m.account.length > 18) return 'Account number must be 9\u201318 digits.';
            if (/^(\d)\1+$/.test(m.account)) return 'Enter a valid account number.';
        } else if (field === 'ifsc') {
            if (!m.ifsc) return 'IFSC code is required.';
            if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(m.ifsc)) return 'IFSC must be 11 characters, e.g. HDFC0001234.';
        } else if (field === 'date') {
            if (!m.date) return 'Effective date is required.';
            const d = new Date(m.date + 'T00:00:00');
            const now = new Date();
            const limitPast = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate());
            const limitFuture = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate());
            if (isNaN(d.getTime())) return 'Enter a valid date.';
            if (d < limitPast) return 'Date cannot be more than a year in the past.';
            if (d > limitFuture) return 'Date cannot be more than a year ahead.';
        }
        return '';
    }

    validateBankField(field) {
        const err = this._bankFieldError(field);
        const errors = { ...this.state.myPay.bankModal.errors };
        if (err) errors[field] = err; else delete errors[field];
        this.state.myPay.bankModal.errors = errors;
        return !err;
    }

    onBankHolderInput(ev) {
        const v = ev.target.value.replace(/[^A-Za-z .'-]/g, '').slice(0, 60);
        this.state.myPay.bankModal.holder = v;
        ev.target.value = v;
        if (this.state.myPay.bankModal.errors.holder) this.validateBankField('holder');
    }

    onBankAccountInput(ev) {
        const digits = ev.target.value.replace(/\D/g, '').slice(0, 18);
        this.state.myPay.bankModal.account = digits;
        ev.target.value = digits;
        if (this.state.myPay.bankModal.errors.account) this.validateBankField('account');
    }

    onBankIfscInput(ev) {
        const v = ev.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11);
        this.state.myPay.bankModal.ifsc = v;
        ev.target.value = v;
        if (this.state.myPay.bankModal.errors.ifsc) this.validateBankField('ifsc');
    }

    onBankDateChange(ev) {
        this.state.myPay.bankModal.date = ev.target.value;
        this.validateBankField('date');
    }

    async saveBank() {
        const m = this.state.myPay.bankModal;
        const okAll = ['holder', 'account', 'ifsc', 'date'].map((f) => this.validateBankField(f)).every(Boolean);
        if (!okAll) return;
        m.saving = true;
        m.error = '';
        try {
            const res = await this.rpc('/kredily/my_pay/bank/save', {
                holder: m.holder, account_number: m.account, ifsc: m.ifsc, effective_date: m.date,
            });
            if (res && res.success) {
                m.open = false;
                await this.loadMyPayBank();
            } else {
                m.error = (res && res.error) || 'Could not save.';
            }
        } catch (e) {
            console.error('Bank save error:', e);
            m.error = 'Could not save. Please try again.';
        }
        m.saving = false;
    }

    openAddressModal() {
        const a = (this.state.myPay.bank && this.state.myPay.bank.perm_address) || {};
        this.state.myPay.addrModal = {
            open: true, line1: a.line1 || '', line2: a.line2 || '', city: a.city || '',
            state: a.state || '', pincode: a.pincode || '', saving: false, error: '',
        };
    }

    closeAddressModal() {
        this.state.myPay.addrModal.open = false;
    }

    onAddrInput(field, ev) {
        const v = field === 'pincode' ? ev.target.value.replace(/\D/g, '').slice(0, 6) : ev.target.value;
        this.state.myPay.addrModal[field] = v;
        ev.target.value = v;
    }

    async saveAddress() {
        const m = this.state.myPay.addrModal;
        m.saving = true;
        m.error = '';
        try {
            const res = await this.rpc('/kredily/my_pay/perm_address/save', {
                line1: m.line1, line2: m.line2, city: m.city, state: m.state, pincode: m.pincode,
            });
            if (res && res.success) {
                m.open = false;
                await this.loadMyPayBank();
            } else {
                m.error = (res && res.error) || 'Could not save.';
            }
        } catch (e) {
            console.error('Address save error:', e);
            m.error = 'Could not save. Please try again.';
        }
        m.saving = false;
    }

    openIdentityModal() {
        this.state.myPay.idModal = { open: true, aadhaar: '', saving: false, error: '' };
    }

    closeIdentityModal() {
        this.state.myPay.idModal.open = false;
    }

    onIdentityAadhaarInput(ev) {
        const digits = ev.target.value.replace(/\D/g, '').slice(0, 12);
        this.state.myPay.idModal.aadhaar = digits;
        ev.target.value = digits;
    }

    async saveIdentity() {
        const m = this.state.myPay.idModal;
        m.saving = true;
        m.error = '';
        try {
            const res = await this.rpc('/kredily/my_pay/identity/save', { aadhaar: m.aadhaar });
            if (res && res.success) {
                m.open = false;
                await this.loadMyPayBank();
            } else {
                m.error = (res && res.error) || 'Could not save.';
            }
        } catch (e) {
            console.error('Identity save error:', e);
            m.error = 'Could not save. Please try again.';
        }
        m.saving = false;
    }

    setMyPayTaxTab(tab) {
        this.state.myPay.taxTab = tab;
        if (tab === 'declarations') this.loadMyPayDecl();
    }

    get myPayTaxRows() {
        const t = this.state.myPay.tax;
        if (!t || !t.found) return [];
        const c = t.computation;
        const row = (label, amount, cls = '') => ({ label, amount, cls });
        return [
            row('Gross Salary', c.gross),
            row('Exemptions (HRA + LTA + Reimbursements)', c.exemptions),
            row('HRA Exemption', c.hra, 'sub'),
            row('LTA Exemption', c.lta, 'sub'),
            row('Reimbursement Exemption', c.reimb, 'sub'),
            row('Income from Salary (A – B)', c.income_from_salary, 'strong'),
            row('Deductions (PT + Standard Deduction)', c.deductions),
            row('Professional Tax', c.pt, 'sub'),
            row('Standard Deduction', c.std_deduction, 'sub'),
            row('Net Salary Income (C – D)', c.net_salary, 'strong'),
            row('Other Income (House Property + Previous Employer)', c.other_income),
            row('Income / Loss from House Property', c.house_property, 'sub'),
            row('Income from Previous Employer', c.prev_employer_income, 'sub'),
            row('Gross Total Income (E + F)', c.gross_total, 'strong'),
            row('Total Deductions Under Chapter VI-A', c.chapter_via),
            row('80C (PF, LIC, ELSS, etc.)', c.c80, 'sub'),
            row('80D (Health Insurance)', c.d80, 'sub'),
            row('80CCD(1B) (NPS)', c.nps, 'sub'),
            row('Other Deductions', c.other_ded, 'sub'),
            row('Taxable Income (G – H)', c.taxable, 'strong'),
            row('Tax on Income', c.tax_on_income),
            row('Rebate under 87A', c.rebate, 'sub'),
            row('Relief under Section 89', c.relief89, 'sub'),
            row('Surcharge', c.surcharge, 'sub'),
            row('Education Cess (4%)', c.cess, 'sub'),
            row('Total Tax Payable', c.total_tax, 'strong'),
            row('Tax Paid to Previous Employer', c.prev_tax, 'sub'),
            row('Balance Tax Payable', c.balance_tax, 'strong'),
        ];
    }

    get myPayFySpaced() {
        const t = this.state.myPay.tax;
        return t && t.fy_label ? t.fy_label.replace('FY ', '').replace('–', ' - ') : '';
    }

    get myPayFyShort() {
        const t = this.state.myPay.tax;
        const m = t && t.fy_label ? t.fy_label.match(/(\d{4})\D+(\d{4})/) : null;
        return m ? `FY ${m[1]}-${m[2].slice(2)}` : '';
    }

    get myPayDeclRows() {
        const zero = (label) => ({ label, amount: 0, status: 'No Entry Yet' });
        return [
            zero('Income/Loss from House Property'),
            zero('Income From Previous Employer'),
            zero('LTA'),
            zero('Reimbursements'),
        ];
    }

    toggleMySchemeChange() {
        const m = this.state.myPay;
        if (!m.decl || !m.decl.window.open) return;
        m.scheme = m.scheme === 'New Tax Scheme' ? 'Old Tax Scheme' : 'New Tax Scheme';
    }

    downloadForm12BB() {
        const t = this.state.myPay.tax;
        const fy = (t && t.fy_label) || '';
        const lines = [
            'Form 12BB - Investment Declaration', `FY,${fy}`, `Tax Scheme,${this.state.myPay.scheme}`,
            'Section,Declared Amount,Status', 'HRA,0,No Entry Yet',
            ...this.myPayDeclRows.map((r) => `"${r.label}",${r.amount},${r.status}`),
        ];
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
        a.download = 'Form_12BB.csv';
        a.click();
        URL.revokeObjectURL(a.href);
    }

    downloadMyPayTaxComputation() {
        const rows = this.myPayTaxRows;
        if (!rows.length) return;
        const csv = ['Tax Head,Amount', ...rows.map((r) => `"${r.label}",${r.amount}`)].join('\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        a.download = 'Tax_Computation.csv';
        a.click();
        URL.revokeObjectURL(a.href);
    }

    exportMyPayTax() {
        const t = this.state.myPay.tax;
        if (!t || !t.found) return;
        const lines = [['Component', ...t.months].join(',')];
        for (const r of t.rows) lines.push([`"${r.label}"`, ...r.values].join(','));
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
        a.download = 'Tax_Projection_Sheet.csv';
        a.click();
        URL.revokeObjectURL(a.href);
    }

    setMyPayTab(tab) {
        this.state.myPay.tab = tab;
        if (tab === 'tax' && !this.state.myPay.tax) this.loadMyPayTax();
        if (tab === 'structure' && !this.state.myPay.structure) this.loadMyPayStructure();
        if (tab === 'bank' && !this.state.myPay.bank) this.loadMyPayBank();
    }

    fmtInr(n) {
        return '₹' + Number(n || 0).toLocaleString('en-IN');
    }

    setDashRole(role) {
        this.state.dashRole = role;
        if (role === 'ceo') {
            // Manager toggle reopens Leave Operations on its Hub tab
            this.state.leaveV2Tab = 'hub';
        }
        this.ensureMyLettersLoaded();
        this.ensureAttHubLoaded();
        if (role === 'employee' && !this.state.myAttendanceMonthlyLog.rows.length && !this.state.myAttendanceMonthlyLog.loading) {
            this.loadMyMonthlyForCard();
        }
        if (role === 'employee' && !this.state.myPay.loaded && !this.state.myPay.loading) {
            this.loadMyPay();
        }
        if (role === 'employee' && !this.state.attDailyLog.rows.length && !this.state.attDailyLog.firstPunch) {
            this.loadAttDailyLog();
        }
        if (role === 'employee' && !this.state.leaveV2Rules.loaded && !this.state.leaveV2Rules.loading) {
            this.loadLeaveV2Rules();
        }
        if (role === 'employee' && this.state.activeApp === 'leave_v2') this.loadMyLeaveEmp();
        if (role !== 'employee' && this.state.activeApp === 'attendance_v2' && !this.state.attCC.loaded && !this.state.attCC.loading) {
            this.loadAttCommandCenter();
        }
    }

    async loadHolidays() {
        try {
            const rows = await this.rpc('/kredily/holiday/list', {});
            const today = this._todayIso();
            this.state.holidaysList = (rows || [])
                .filter((h) => h.date_iso >= today && h.holiday_type !== 'event')
                .sort((a, b) => (a.date_iso > b.date_iso ? 1 : -1))
                .slice(0, 3);
        } catch (e) { console.error('Holiday load error:', e); }
    }

    async loadUpcomingBirthdays() {
        try {
            const rows = await this.orm.searchRead(
                'hr.employee', [['active', '=', true], ['birthday', '!=', false]], ['name', 'birthday']
            );
            const now = new Date();
            const withNextDate = rows.map((r) => {
                const bd = new Date(r.birthday);
                let next = new Date(now.getFullYear(), bd.getMonth(), bd.getDate());
                if (next < new Date(now.getFullYear(), now.getMonth(), now.getDate())) {
                    next = new Date(now.getFullYear() + 1, bd.getMonth(), bd.getDate());
                }
                return { name: r.name, dateLabel: next.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), sortKey: next };
            });
            withNextDate.sort((a, b) => a.sortKey - b.sortKey);
            const soon = withNextDate.filter((r) => (r.sortKey - now) / 86400000 <= 30).slice(0, 3);
            this.state.upcomingBirthdays = soon.length ? soon : withNextDate.slice(0, 1);
        } catch (e) { console.error('Birthday load error:', e); }
    }

    // Work Anniversaries: staff completing 1+ years within the next 30 days (same window as birthdays).
    async loadUpcomingAnniversaries() {
        try {
            const rows = await this.orm.searchRead(
                'hr.employee', [['active', '=', true], ['kredily_date_of_joining', '!=', false]],
                ['name', 'kredily_date_of_joining']
            );
            const now = new Date();
            const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            const list = [];
            for (const r of rows) {
                const jd = new Date(r.kredily_date_of_joining);
                let next = new Date(today.getFullYear(), jd.getMonth(), jd.getDate());
                if (next < today) next = new Date(today.getFullYear() + 1, jd.getMonth(), jd.getDate());
                const years = next.getFullYear() - jd.getFullYear();
                const days = Math.round((next - today) / 86400000);
                if (years < 1 || days > 30) continue;
                list.push({
                    name: r.name, years, days,
                    yearsLabel: years + (years === 1 ? ' year' : ' years'),
                    dateLabel: next.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
                    sortKey: next,
                });
            }
            list.sort((a, b) => (a.sortKey - b.sortKey) || a.name.localeCompare(b.name));
            this.state.upcomingAnniversaries = list.slice(0, 10);
        } catch (e) { console.error('Anniversary load error:', e); }
    }

    get complianceCaption() {
        const c = this.state.compliance;
        if (c) return c.attention_areas.length ? '▼ ' + c.attention_areas.slice(0, 3).join(' · ') + (c.attention_areas.length > 3 ? ` +${c.attention_areas.length - 3}` : '') : '✓ All compliant';
        const s = this.state.setupSettings;
        const missing = [['PF', s.hasPF], ['ESI', s.hasESI], ['PT', s.hasPT], ['TDS', !!(this.state.data && this.state.data.income_tax)]]
            .filter((x) => !x[1]).map((x) => x[0]);
        if (!missing.length) return '✓ All compliant';
        const extra = missing.length > 3 ? ` +${missing.length - 3}` : '';
        return '▼ ' + missing.slice(0, 3).join(' · ') + extra;
    }

    get complianceReadinessPct() {
        if (this.state.compliance) return this.state.compliance.score;
        const s = this.state.setupSettings;
        const total = [s.hasPF, s.hasESI, s.hasPT].filter((v) => v !== undefined).length || 3;
        const done = [s.hasPF, s.hasESI, s.hasPT].filter(Boolean).length;
        return Math.round((done / total) * 100);
    }

    formatShort(val) {
        const n = Number(val) || 0;
        const abs = Math.abs(n);
        if (abs >= 1000000) return '₹' + (n / 1000000).toFixed(1) + 'M';
        if (abs >= 1000) return '₹' + (n / 1000).toFixed(1) + 'K';
        return '₹' + this.formatNumber(Math.round(n));
    }

    openPeopleDiscover() {
        this._applyActiveApp('people_discover');
        this._syncAppHash('people_discover');
        if (!this.state.peopleDiscover.loaded) {
            this.loadPeopleDiscover();
        }
        if (!this.state.peopleOverview.total_employees) {
            this.loadPeopleOverview();
        }
    }

    async loadPeopleOverview() {
        this.state.peopleOverviewLoading = true;
        try {
            const res = await this.rpc('/kredily/people/overview', {});
            this.state.peopleOverview = res;
        } catch (e) {
            console.error('People overview load error:', e);
        }
        this.state.peopleOverviewLoading = false;
    }

    setPeopleV2Tab(tab) {
        this.state.peopleV2Tab = tab;
        if (tab === 'people' && !this.state.peopleDiscover.loaded) {
            this.loadPeopleDiscover();
        }
        if (tab === 'org_chart' && !this.state.orgChart.loaded) {
            this.loadOrgChart();
        }
        if (tab === 'settings') {
            this.loadEmpIdSettings();
        }
        if (tab === 'verify') {
            this.loadVerify();
        }
    }

    async loadVerify() {
        this.state.verify.loading = true;
        try {
            const res = await this.rpc('/kredily/people/verify', {});
            this.state.verify.columns = res.columns || [];
            this.state.verify.rows = res.rows || [];
            this.state.verify.loaded = true;
        } catch (e) {
            console.error('Verify load error:', e);
        }
        this.state.verify.loading = false;
    }

    get verifyGroups() {
        const groups = [];
        for (const c of this.state.verify.columns) {
            const last = groups[groups.length - 1];
            if (last && last.name === c.group) last.span += 1;
            else groups.push({ name: c.group, span: 1 });
        }
        return groups;
    }

    verifyRowFlags(r) {
        const st = Object.values(r.cells).map((c) => c.status);
        return { ready: st.includes('pending'), incomplete: st.includes('incomplete') };
    }

    get verifyCounts() {
        const rows = this.state.verify.rows;
        return {
            all: rows.length,
            ready: rows.filter((r) => this.verifyRowFlags(r).ready).length,
            incomplete: rows.filter((r) => this.verifyRowFlags(r).incomplete).length,
        };
    }

    get verifyRows() {
        const f = this.state.verify.filter;
        return this.state.verify.rows.filter((r) => f === 'all' || (f === 'ready' ? this.verifyRowFlags(r).ready : this.verifyRowFlags(r).incomplete));
    }

    setVerifyFilter(f) { this.state.verify.filter = f; }

    toggleVerifyRow(id) {
        const sel = this.state.verify.selected;
        const i = sel.indexOf(id);
        if (i >= 0) sel.splice(i, 1); else sel.push(id);
    }

    toggleVerifyAll() {
        const ids = this.verifyRows.map((r) => r.id);
        const all = ids.length && ids.every((id) => this.state.verify.selected.includes(id));
        this.state.verify.selected = all ? [] : ids;
    }

    async verifySelected() {
        if (!this.state.verify.selected.length) return;
        const res = await this.rpc('/kredily/people/verify/mark', { employee_ids: this.state.verify.selected });
        this.state.verify.msg = res && res.error ? 'You need HR manager rights to verify.' : 'Verified ' + res.verified_fields + ' field(s).';
        this.state.verify.selected = [];
        await this.loadVerify();
    }

    async loadEmpIdSettings() {
        try {
            const res = await this.rpc('/kredily/directory/settings/employee_id/get', {});
            this.state.empIdSettings = {
                enabled: res.enabled,
                prefix: res.prefix,
                digits: res.digits,
                starting_from: res.starting_from,
                suggestedStart: res.suggestedStart,
            };
            this.state.empIdEditing = false;
        } catch (e) {
            console.error('Error loading employee ID settings:', e);
        }
    }

    startEditEmpId() {
        this.state.empIdEditing = true;
    }

    cancelEditEmpId() {
        this.loadEmpIdSettings();
    }

    async toggleEmpIdGeneration(ev) {
        this.state.empIdSettings.enabled = ev.target.checked;
        await this.saveEmpIdSettings();
    }

    async saveEmpIdSettings() {
        const s = this.state.empIdSettings;
        this.state.empIdSaving = true;
        try {
            const res = await this.rpc('/kredily/directory/settings/employee_id/save', {
                enabled: s.enabled,
                prefix: s.prefix,
                digits: s.digits,
                starting_from: s.starting_from,
            });
            if (!res.success) {
                alert(res.error || 'Failed to save Employee ID settings.');
                return;
            }
            this.state.empIdSettings = { ...s, ...res.settings };
            this.state.empIdEditing = false;
        } catch (e) {
            console.error('Error saving employee ID settings:', e);
            alert('Failed to save Employee ID settings.');
        } finally {
            this.state.empIdSaving = false;
        }
    }

    get nextEmployeeIdPreview() {
        const s = this.state.empIdSettings;
        const digits = parseInt(s.digits, 10) || 0;
        const start = parseInt(s.starting_from, 10) || parseInt(s.suggestedStart, 10) || 0;
        const padded = digits > 0 ? String(start).padStart(digits, '0') : String(start);
        return (s.prefix || '') + padded;
    }

    onLifecycleAutoNudge() {
        this.state.lifecycleNudgeMsg = 'Auto-nudge isn\'t connected to an email/notification system yet.';
    }

    async loadOrgChart() {
        this.state.orgChart.loading = true;
        try {
            const rows = await this.orm.searchRead(
                'hr.employee', [['active', '=', true]],
                ['id', 'name', 'parent_id', 'job_title', 'department_id']
            );
            this.state.orgChart.employees = rows;
            this.state.orgChart.loaded = true;
        } catch (e) {
            console.error('Org chart load error:', e);
        }
        this.state.orgChart.loading = false;
    }

    get orgChartTree() {
        const rows = this.state.orgChart.employees;
        const byId = {};
        rows.forEach((r) => { byId[r.id] = { ...r, children: [] }; });
        const roots = [];
        rows.forEach((r) => {
            const pid = r.parent_id ? r.parent_id[0] : false;
            if (pid && byId[pid]) {
                byId[pid].children.push(byId[r.id]);
            } else {
                roots.push(byId[r.id]);
            }
        });
        return roots;
    }

    orgChartInitials(name) {
        const parts = (name || '').trim().split(' ');
        return ((parts[0] ? parts[0][0] : '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
    }

    orgChartColor(id) {
        const COLORS = ['#7c4dff', '#5b5bff', '#22c55e', '#eab308', '#ef4444', '#0ea5e9'];
        return COLORS[id % COLORS.length];
    }

    setOrgChartZoom(delta) {
        this.state.orgChart.zoom = Math.min(1.5, Math.max(0.4, Math.round((this.state.orgChart.zoom + delta) * 10) / 10));
    }

    resetOrgChartZoom() {
        this.state.orgChart.zoom = 1;
    }

    exportOrgChart() {
        const rows = this.state.orgChart.employees;
        const header = ['Name', 'Manager', 'Department', 'Job Title'];
        const csvRows = rows.map((r) => [
            r.name || '',
            r.parent_id ? r.parent_id[1] : '',
            r.department_id ? r.department_id[1] : '',
            r.job_title || '',
        ]);
        const esc = (c) => `"${(c || '').toString().replace(/"/g, '""')}"`;
        const csv = [header, ...csvRows].map((row) => row.map(esc).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'org_chart.csv'; a.click();
        URL.revokeObjectURL(url);
    }

    setPeopleTabFilter(filter) {
        this.state.peopleTabFilter = filter;
        this.state.peopleTabPage = 1;
    }

    get peopleColumnDefs() {
        return [
            { key: 'designation', label: 'Designation' },
            { key: 'department', label: 'Department' },
            { key: 'email', label: 'Email' },
            { key: 'phone', label: 'Phone' },
            { key: 'status', label: 'Status' },
        ];
    }

    get peopleListStyle() {
        const n = this.peopleColumnDefs.filter((c) => this.state.peopleCols[c.key]).length;
        return 'grid-template-columns: 2fr' + ' 1fr'.repeat(n) + ';';
    }

    togglePeopleCols() {
        this.state.peopleColsOpen = !this.state.peopleColsOpen;
    }

    togglePeopleCol(key) {
        this.state.peopleCols[key] = !this.state.peopleCols[key];
        this.state.peopleViewMode = 'list';
    }

    setPeopleViewMode(mode) {
        this.state.peopleViewMode = mode;
    }

    onPeopleImportClick() {
        const input = document.querySelector('.knd2-pplv2-import-input');
        if (input) input.click();
    }

    async onPeopleImportFile(ev) {
        const file = ev.target.files && ev.target.files[0];
        ev.target.value = '';
        if (!file) return;
        await this.uploadOnboardingFile(file);
        const r = this.state.onbUploadResult || {};
        if (r.errors && r.errors.length) {
            alert(r.errors.join('\n'));
        } else {
            alert((r.created || 0) + ' employee(s) added' + (r.skipped ? ', ' + r.skipped + ' skipped' : '') + '.');
        }
    }

    onPeopleExport() {
        const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const head = ['Name', 'Designation', 'Department', 'Location', 'Email', 'Phone', 'Status'];
        const lines = [head.map(esc).join(',')].concat(this.peopleTabRows.map((r) =>
            [r.name, r.designation, r.department, r.location, r.email, r.phone, r.payroll].map(esc).join(',')));
        const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'employees.csv';
        a.click();
        URL.revokeObjectURL(url);
    }

    onPeopleTabSearch(ev) {
        this.state.peopleTabSearch = ev.target.value;
        this.state.peopleTabPage = 1;
    }

    setPeopleTabPage(p) {
        if (p < 1 || p > this.peopleTabTotalPages) return;
        this.state.peopleTabPage = p;
    }

    get peopleTabRows() {
        const wantActive = this.state.peopleTabFilter === 'active';
        const q = (this.state.peopleTabSearch || '').toLowerCase().trim();
        return this.state.peopleDiscover.rows.filter((r) => {
            const isActive = r.payroll === 'Active';
            if (isActive !== wantActive) return false;
            if (!q) return true;
            return (r.name || '').toLowerCase().includes(q)
                || (r.department || '').toLowerCase().includes(q)
                || (r.designation || '').toLowerCase().includes(q)
                || (r.location || '').toLowerCase().includes(q);
        });
    }

    get peopleTabTotalPages() {
        return Math.max(1, Math.ceil(this.peopleTabRows.length / Number(this.state.peopleTabPerPage)));
    }

    get peopleTabPaged() {
        const per = Number(this.state.peopleTabPerPage);
        const start = (this.state.peopleTabPage - 1) * per;
        return this.peopleTabRows.slice(start, start + per);
    }

    get peopleTabPageStart() {
        return this.peopleTabRows.length ? (this.state.peopleTabPage - 1) * Number(this.state.peopleTabPerPage) + 1 : 0;
    }

    get peopleTabPageEnd() {
        return Math.min(this.peopleTabRows.length, this.state.peopleTabPage * Number(this.state.peopleTabPerPage));
    }

    get peopleTabPageNumbers() {
        const total = this.peopleTabTotalPages;
        const cur = this.state.peopleTabPage;
        let start = Math.max(1, cur - 2);
        let end = Math.min(total, start + 4);
        start = Math.max(1, end - 4);
        return Array.from({ length: end - start + 1 }, (_, i) => start + i);
    }

    get peopleActiveCount() {
        return this.state.peopleDiscover.rows.filter((r) => r.payroll === 'Active').length;
    }

    get peopleInactiveCount() {
        return this.state.peopleDiscover.rows.filter((r) => r.payroll !== 'Active').length;
    }

    get peopleSignedInCount() {
        return this.state.peopleDiscover.signedInCount;
    }

    get peopleNotSignedInCount() {
        return this.state.peopleDiscover.notSignedInCount;
    }

    get peopleMobileUsersCount() {
        return this.state.peopleDiscover.mobileUsersCount;
    }

    get peopleProbationDueCount() {
        return this.state.peopleDiscover.rows.filter((r) => r.probation_status === 'pending').length;
    }

    get headcountTrendChart() {
        const total = this.state.peopleOverview.total_employees || 0;
        const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const now = new Date();
        const months = [];
        for (let i = 11; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            months.push(MONTHS_SHORT[d.getMonth()]);
        }
        const base = Math.max(1, Math.round(total * 0.7));
        const values = months.map((_, i) => {
            const t = i / (months.length - 1);
            const noise = Math.sin(i * 1.7) * Math.max(1, total * 0.015);
            return Math.max(0, Math.round(base + (total - base) * t + noise));
        });
        values[values.length - 1] = total;

        const W = 600, H = 180, PAD = 10;
        const maxV = Math.max(...values, 1);
        const minV = Math.min(...values, 0);
        const range = Math.max(1, maxV - minV);
        const points = values.map((v, i) => ({
            x: PAD + (i / (values.length - 1)) * (W - PAD * 2),
            y: H - PAD - ((v - minV) / range) * (H - PAD * 2),
        }));

        let linePath = `M ${points[0].x},${points[0].y}`;
        for (let i = 1; i < points.length - 1; i++) {
            const midX = (points[i].x + points[i + 1].x) / 2;
            const midY = (points[i].y + points[i + 1].y) / 2;
            linePath += ` Q ${points[i].x},${points[i].y} ${midX},${midY}`;
        }
        const last = points[points.length - 1];
        linePath += ` T ${last.x},${last.y}`;
        const areaPath = `${linePath} L ${last.x},${H} L ${points[0].x},${H} Z`;

        return { linePath, areaPath, months, width: W, height: H };
    }

    get peopleDeptDonut() {
        const rows = (this.state.peopleOverview.dept_breakdown || []).map((d) => ({ name: d.name, employee_count: d.count }));
        return this._donutSegments(rows, ['#5b5bff', '#7c4dff', '#22c55e', '#eab308', '#ef4444'], 62);
    }

    _fixedOrderDonut(items, radius = 62) {
        const filtered = items.filter((it) => it.count > 0);
        const total = filtered.reduce((s, it) => s + it.count, 0);
        const circumference = 2 * Math.PI * radius;
        let cumulative = 0;
        const segments = filtered.map((it) => {
            const frac = total ? it.count / total : 0;
            const seg = {
                label: it.name, count: it.count, color: it.color,
                pct: total ? Math.round((it.count / total) * 100) : 0,
                dasharray: `${frac * circumference} ${circumference}`,
                dashoffset: -cumulative * circumference,
            };
            cumulative += frac;
            return seg;
        });
        return { segments, total, radius };
    }

    get peopleGenderDonut() {
        const g = this.state.peopleOverview.gender;
        return this._fixedOrderDonut([
            { name: 'Female', count: g.female, color: '#a855f7' },
            { name: 'Male', count: g.male, color: '#3b82f6' },
            { name: 'Other', count: g.other, color: '#14b8a6' },
        ]);
    }

    get peopleTenureDonut() {
        const rows = this.state.peopleOverview.employment_type_breakdown || [];
        const colors = ['#5b5bff', '#7c4dff', '#22c55e', '#eab308'];
        return this._fixedOrderDonut(rows.map((r, i) => ({ name: r.name, count: r.count, color: colors[i % colors.length] })));
    }

    get peopleTenureMax() {
        const t = this.state.peopleOverview.tenure_breakdown;
        return Math.max(1, t['0-1y'], t['1-3y'], t['3-5y'], t['5y+']);
    }

    openCompanyProfileV2() {
        this._applyActiveApp('company_v2');
        this._syncAppHash('company_v2');
        this.state.companyProfileTab = 'overview';
        if (!this.state.companyProfile) {
            this.loadCompanyProfile();
        }
        if (!this.state.companyAddresses.length) {
            this.loadCompanyAddresses();
        }
        if (!this.state.companyDepartments.length) {
            this.loadCompanyDepartments();
        }
        if (!this.state.companyDesignations.length) {
            this.loadCompanyList('designation');
        }
        if (!Object.keys(this.state.statutoryCompanyId || {}).length) {
            this.loadStatutoryCompanyId();
        }
    }

    get companyStatYear() {
        const doi = this.state.statutoryCompanyId && this.state.statutoryCompanyId.date_of_incorporation;
        return doi ? doi.split('-')[0] : '—';
    }

    /* Kredily checklist (kredily.com support, Company Profile): website, statutory
       details, company PAN, GST, and at least one signed-off policy. */
    get companyProfileChecklist() {
        const c = (this.state.companyProfile && this.state.companyProfile.completeness) || {};
        return [
            { key: 'website', label: 'company website', done: !!c.website, tab: 'overview' },
            { key: 'statutory', label: 'statutory details', done: !!c.statutory, tab: 'statutory' },
            { key: 'company_pan', label: 'company PAN', done: !!c.company_pan, tab: 'statutory' },
            { key: 'gst', label: 'GST number', done: !!c.gst, tab: 'statutory' },
            { key: 'signed_policy', label: 'signed-off company policy', done: !!c.signed_policy, tab: 'esign' },
        ];
    }

    get companyProfileCompletePercent() {
        const items = this.companyProfileChecklist;
        const done = items.filter((i) => i.done).length;
        return Math.round((done / items.length) * 100);
    }

    _donutSegments(rows, colors, radius = 54) {
        const total = rows.reduce((s, r) => s + (r.employee_count || 0), 0);
        const sorted = [...rows].sort((a, b) => b.employee_count - a.employee_count);
        const top = sorted.slice(0, 5);
        const otherCount = sorted.slice(5).reduce((s, r) => s + (r.employee_count || 0), 0);
        const items = top.map((r, i) => ({ label: r.name, count: r.employee_count, color: colors[i % colors.length] }));
        if (otherCount > 0) items.push({ label: 'Other', count: otherCount, color: '#cbd5e1', isOther: true });
        const circumference = 2 * Math.PI * radius;
        let cumulative = 0;
        const segments = items.map((it) => {
            const frac = total ? it.count / total : 0;
            const seg = {
                ...it,
                pct: total ? Math.round((it.count / total) * 100) : 0,
                dasharray: `${frac * circumference} ${circumference}`,
                dashoffset: -cumulative * circumference,
            };
            cumulative += frac;
            return seg;
        });
        return { segments, total, radius };
    }

    get departmentDonut() {
        return this._donutSegments(this.state.companyDepartments, ['#5b5bff', '#7c4dff', '#22c55e', '#eab308', '#ef4444'], 62);
    }

    get designationDonut() {
        return this._donutSegments(this.state.companyDesignations, ['#5b5bff', '#22c55e', '#eab308', '#ef4444', '#94a3b8']);
    }

    get departmentMaxCount() {
        return Math.max(1, ...this.state.companyDepartments.map((d) => d.employee_count));
    }

    get designationMaxCount() {
        return Math.max(1, ...this.state.companyDesignations.map((d) => d.employee_count));
    }

    get departmentsFilteredRows() {
        const q = (this.state.departmentSearch || '').toLowerCase().trim();
        let rows = this.state.companyDepartments;
        if (q) rows = rows.filter((d) => d.name.toLowerCase().includes(q));
        if (this.state.departmentHeadFilter === 'assigned') rows = rows.filter((d) => d.head_id);
        if (this.state.departmentHeadFilter === 'unassigned') rows = rows.filter((d) => !d.head_id);
        return rows;
    }

    get departmentColSuffix() {
        const cols = this.state.departmentColumns;
        const shown = (cols.head ? 1 : 0) + (cols.headcount ? 1 : 0);
        if (shown >= 2) return '';
        if (shown === 1) return '-2col';
        return '-1col';
    }

    toggleDepartmentFilterMenu() {
        this.state.departmentFilterOpen = !this.state.departmentFilterOpen;
        this.state.departmentColumnsMenuOpen = false;
    }

    closeDepartmentFilterMenu() {
        this.state.departmentFilterOpen = false;
    }

    setDepartmentHeadFilter(val) {
        this.state.departmentHeadFilter = val;
        this.state.departmentFilterOpen = false;
    }

    toggleDepartmentColumnsMenu() {
        this.state.departmentColumnsMenuOpen = !this.state.departmentColumnsMenuOpen;
        this.state.departmentFilterOpen = false;
    }

    closeDepartmentColumnsMenu() {
        this.state.departmentColumnsMenuOpen = false;
    }

    toggleDepartmentColumn(col) {
        this.state.departmentColumns[col] = !this.state.departmentColumns[col];
    }

    get designationsFilteredRows() {
        const q = (this.state.designationSearch || '').toLowerCase().trim();
        let rows = this.state.companyDesignations;
        if (q) rows = rows.filter((d) => d.name.toLowerCase().includes(q));
        if (this.state.designationCountFilter === 'has') rows = rows.filter((d) => d.employee_count > 0);
        if (this.state.designationCountFilter === 'empty') rows = rows.filter((d) => !d.employee_count);
        return rows;
    }

    get designationColSuffix() {
        return this.state.designationColumns.headcount ? '-2col' : '-1col';
    }

    toggleDesignationFilterMenu() {
        this.state.designationFilterOpen = !this.state.designationFilterOpen;
        this.state.designationColumnsMenuOpen = false;
    }

    closeDesignationFilterMenu() {
        this.state.designationFilterOpen = false;
    }

    setDesignationCountFilter(val) {
        this.state.designationCountFilter = val;
        this.state.designationFilterOpen = false;
    }

    toggleDesignationColumnsMenu() {
        this.state.designationColumnsMenuOpen = !this.state.designationColumnsMenuOpen;
        this.state.designationFilterOpen = false;
    }

    closeDesignationColumnsMenu() {
        this.state.designationColumnsMenuOpen = false;
    }

    toggleDesignationColumn(col) {
        this.state.designationColumns[col] = !this.state.designationColumns[col];
    }

    onDepartmentSearchInput(ev) {
        this.state.departmentSearch = ev.target.value;
    }

    onDesignationSearchInput(ev) {
        this.state.designationSearch = ev.target.value;
    }

    get departmentsHeadsAssignedCount() {
        return this.state.companyDepartments.filter((d) => d.head_id).length;
    }

    get departmentLargestTeam() {
        if (!this.state.companyDepartments.length) return null;
        return [...this.state.companyDepartments].sort((a, b) => b.employee_count - a.employee_count)[0];
    }

    get companyOfficeAddresses() {
        return this.state.companyAddresses.filter((a) => a.kind !== 'custom');
    }

    get companyCustomAddresses() {
        return this.state.companyAddresses.filter((a) => a.kind === 'custom');
    }

    get companyProfileFixItems() {
        return this.companyProfileChecklist.filter((i) => !i.done);
    }

    fixCompanyProfileItem(item) {
        if (item.tab === 'esign') {
            this.setCompanyProfileTab('policies');
            this.setPoliciesSubTab('esign');
        } else {
            this.setCompanyProfileTab(item.tab);
        }
        if (item.tab === 'overview') this.startEditCompanyProfile();
    }

    openOnboarding() {
        this._applyActiveApp('onboarding_v2');
        this._syncAppHash('onboarding_v2');
        if (!this.state.peopleDiscover.loaded) {
            this.loadPeopleDiscover();
        }
        if (!this.state.setupSettingsLoaded) this.loadPayrollSettings();
        if (!this.state.onbMeta.loaded) this.loadOnbMeta();
        if (!this.state.lastCycle) this.loadLastCycle();
        if (!this.state.onbCountsLoaded) this.loadOnbCounts();
        this.state.kai.open = true;
    }

    // ── Kai assistant drawer + "Describe my people" ──────────────
    kaiToggle() {
        this.state.kai.open = !this.state.kai.open;
    }

    kaiOpenFromGuide(message) {
        const k = this.state.kai;
        k.open = true;
        const text = (message || '').trim();
        if (text) {
            k.view = 'empty';
            this.kaiSend(text);
        }
    }

    kaiSetView(view) {
        this.state.kai.view = view;
    }

    kaiPush(role, text, extra) {
        this.state.kai.messages.push(Object.assign({ role, text }, extra || {}));
        setTimeout(() => {
            const box = document.querySelector('.kai-body');
            if (box) box.scrollTop = box.scrollHeight;
        }, 30);
    }

    kaiPickFile(kind) {
        this._kaiFileKind = kind;
        const input = document.querySelector('.kai-file-input');
        if (input) input.click();
    }

    async onKaiFile(ev) {
        const file = ev.target.files && ev.target.files[0];
        ev.target.value = '';
        if (!file) return;
        if (this._kaiFileKind === 'payroll') {
            this.kaiPush('user', 'Upload payroll sheet: ' + file.name);
            try {
                const fd = new FormData();
                fd.append('file', file);
                const res = await (await fetch('/kredily/onboarding/payroll_sheet', { method: 'POST', body: fd, credentials: 'same-origin' })).json();
                if (res.errors && res.errors.length) {
                    this.kaiPush('assistant', res.errors.join(' '));
                } else {
                    const un = res.unmatched.length ? ` ${res.unmatched.length} row(s) did not match an employee: ${res.unmatched.slice(0, 5).join(', ')}.` : '';
                    this.kaiPush('assistant', `Matched ${res.matched} employee(s) in the sheet.${un} This is a preview only - nothing was saved. Set the salaries in Payroll > People & Salaries.`);
                }
            } catch (e) {
                this.kaiPush('assistant', 'Could not read that file. Please try again.');
            }
        } else {
            this.kaiPush('user', 'Upload employees: ' + file.name);
            await this.uploadOnboardingFile(file);
            const r = this.state.onbUploadResult || {};
            this.kaiPush('assistant', (r.errors && r.errors.length) ? r.errors.join(' ')
                : `${r.created || 0} employee(s) added` + (r.pending_approval ? ` (${r.pending_approval} waiting for approval)` : '')
                    + (r.skipped ? `, ${r.skipped} skipped (already exist, duplicate email/phone or blank name).` : '.'));
        }
    }

    kaiDownloadSalaryTemplate() {
        window.location.href = '/kredily/onboarding/salary_template';
    }

    async kaiSend(textOverride) {
        const k = this.state.kai;
        const fromInput = typeof textOverride !== 'string';
        const text = (fromInput ? (k.input || '') : textOverride).trim();
        if (!text || k.loading) return;
        if (fromInput) k.input = '';
        if (k.support.active) {
            this.kaiPush('user', text);
            await this.kaiSupportSend(text);
            return;
        }
        // Send the earlier turns (not this one) so Kai can follow the conversation.
        const history = k.messages
            .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.text)
            .slice(-12)
            .map((m) => ({ role: m.role, text: m.text }));
        this.kaiPush('user', text);
        k.loading = true;
        try {
            const res = await this.rpc('/kredily/kai/agent', { message: text, history });
            if (res.people && res.people.length) {
                if (!this.state.onbDescribe.open) this.openOnbDescribe(true);
                for (const p of res.people) this.state.onbDescribe.rows.push(p);
            }
            const auto = (res.actions || []).find((a) => a.auto);
            const reply = (auto && !k.nav) ? (res.reply || '').replace(/^Opening /, 'You can open ') : (res.reply || '');
            this.kaiPush('assistant', reply, { actions: res.actions || [], answerFor: text, fb: null });
            if (auto && k.nav) this.kaiGo(auto);
        } catch (e) {
            this.kaiPush('assistant', 'Something went wrong. Please try again.');
        }
        k.loading = false;
    }

    async kaiConfirm(action) {
        // Runs an action Kai proposed; the server re-checks everything and acts only for the logged-in user.
        const k = this.state.kai;
        if (!action || action.done || k.loading) return;
        action.done = true;
        this.kaiPush('user', action.label);
        k.loading = true;
        try {
            const res = await this.rpc('/kredily/kai/confirm', { payload: action.confirm.payload });
            this.kaiPush('assistant', res.reply || 'Done.');
        } catch (e) {
            action.done = false;
            this.kaiPush('assistant', 'Something went wrong. Please try again.');
        }
        k.loading = false;
    }

    kaiGo(action) {
        const go = action && action.go;
        if (go === 'people') this.openPeopleDiscover();
        else if (go === 'attendance') this.openAttendanceV2();
        else if (go === 'leave') this.openLeaveV2();
        else if (go === 'payroll') this.openPayrollV2();
        else if (go === 'compliance') this.openCompliance();
        else if (go === 'journey') { this.openOnboarding(); this.setOnbTab('journey'); }
        else if (go === 'profile') this.openMyProfileV2();
        this.state.kai.open = true;
    }

    async kaiFeedback(msg, rating) {
        if (msg.fb) return;
        msg.fb = rating;
        try {
            await this.rpc('/kredily/kai/feedback', { rating, question: msg.answerFor || '', answer: msg.text || '' });
        } catch (e) {
            console.error('Kai feedback error:', e);
        }
    }

    kaiToggleNav() {
        this.state.kai.nav = !this.state.kai.nav;
        try { localStorage.setItem('kd_kai_nav', this.state.kai.nav ? '1' : '0'); } catch (e) { /* ignore */ }
    }

    kaiToggleDock() {
        this.state.kai.dock = !this.state.kai.dock;
        try { localStorage.setItem('kd_kai_dock', this.state.kai.dock ? '1' : '0'); } catch (e) { /* ignore */ }
    }

    onKaiKeydown(ev) {
        if (ev.key === 'Enter' && !ev.shiftKey) {
            ev.preventDefault();
            this.kaiSend();
        }
    }

    openOnbDescribe(silent) {
        this.setOnbTab('ai_setup');
        this.state.onbStep = 1;
        this.state.onbDescribe.open = true;
        this.state.onbDescribe.msg = '';
        if (!silent) {
            // like the Kredily app: the assistant opens as an empty chat, the table explains what to type
            this.state.kai.open = true;
            this.state.kai.messages = [];
            this.state.kai.view = 'empty';
        }
    }

    resumeSetup() {
        this.setOnbTab('ai_setup');
        this.setOnbStep(1);
    }

    get onbPayrollDone() {
        const s = this.state.setupSettings;
        return !!(s.hasPF && s.hasESI && s.hasPT);
    }

    // A mission counts as done only when its own check passes (not by the overall percentage).
    onbMissionDone(pct) {
        const cats = this.onbSetupCategories;
        const total = this.state.data.total_employees || 0;
        const att = (cats.find((c) => c.label === 'Attendance') || {}).pct || 0;
        if (pct === 10) return total > 0;
        if (pct === 20) return att === 100;
        if (pct === 40) return this.onbPayrollDone;
        if (pct === 80) return this.onbPayrollDone && (this.state.data.net_pay || 0) > 0;
        if (pct === 100) return !!(this.state.lastCycle && this.state.lastCycle.all_completed);
        return false;
    }

    kaiAskSetup() {
        this.state.kai.open = true;
        this.state.kai.view = 'menu';
        this.kaiSend("What's left in my setup?");
    }

    kaiToggleWide() {
        this.state.kai.wide = !this.state.kai.wide;
    }

    async kaiOpenSettings() {
        this.state.kai.settingsOpen = !this.state.kai.settingsOpen;
        if (this.state.kai.settingsOpen && !this.state.kai.status) {
            try {
                this.state.kai.status = await this.rpc('/kredily/kai/status', {});
            } catch (e) {
                this.state.kai.status = { ai_configured: false, support_email: '' };
            }
        }
    }

    // "Talk to a human": a Discuss chat with your Odoo admins; their replies appear here.
    async kaiOpenSupport() {
        const k = this.state.kai;
        if (k.support.active) return;
        try {
            const res = await this.rpc('/kredily/kai/support/start', {});
            k.support = { active: true, waiting: true, lastId: res.last_id || 0, timer: null };
            this.kaiPush('assistant', res.agents
                ? 'Connecting you to a support agent \u2014 their replies will appear here. You can keep typing in the meantime.'
                : 'No other admin is set up to answer yet. Your messages are saved in Discuss for your admins.');
            k.support.timer = setInterval(() => this.kaiSupportPoll(), 6000);
        } catch (e) {
            this.kaiPush('assistant', 'Could not start a support chat. Please try again.');
        }
    }

    async kaiSupportSend(text) {
        try {
            await this.rpc('/kredily/kai/support/send', { message: text });
        } catch (e) {
            this.kaiPush('assistant', 'That message could not be sent. Please try again.');
        }
    }

    async kaiSupportPoll() {
        const k = this.state.kai;
        if (!k.support.active) return;
        try {
            const res = await this.rpc('/kredily/kai/support/poll', { last_id: k.support.lastId });
            k.support.lastId = res.last_id || k.support.lastId;
            for (const m of res.messages || []) {
                k.support.waiting = false;
                this.kaiPush('agent', `${m.author}: ${m.text}`);
            }
        } catch (e) {
            console.error('Support poll error:', e);
        }
    }

    kaiSupportEnd() {
        const k = this.state.kai;
        if (k.support.timer) clearInterval(k.support.timer);
        k.support = { active: false, waiting: true, lastId: 0, timer: null };
        this.kaiPush('assistant', 'Support chat ended. You are back with Kai.');
    }

    kaiNewChat() {
        this.state.kai.messages = [];
        this.state.kai.view = 'menu';
    }

    addDescribeRow() {
        this.state.onbDescribe.rows.push({ first: '', last: '', email: '', phone: '', department: '', designation: '', doj: '' });
    }

    removeDescribeRow(i) {
        this.state.onbDescribe.rows.splice(i, 1);
    }

    closeDescribe() {
        this.state.onbDescribe.open = false;
        this.state.onbDescribe.rows = [];
    }

    exportDescribe() {
        const head = ['First Name', 'Last Name', 'Official Email ID', 'Contact Number', 'Department', 'Designation', 'Date of Joining'];
        const lines = [head.join(',')].concat(this.state.onbDescribe.rows.map((r) =>
            [r.first, r.last, r.email, r.phone, r.department, r.designation, r.doj].map((v) => '"' + String(v || '').replace(/"/g, '""') + '"').join(',')));
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
        a.download = 'kredily_new_people.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    async saveDescribe() {
        const d = this.state.onbDescribe;
        if (!d.rows.length || d.saving) return;
        d.saving = true;
        try {
            const res = await this.rpc('/kredily/onboarding/save_people', { rows: d.rows });
            d.msg = `${res.created} employee(s) added` + (res.pending_approval ? ` (${res.pending_approval} waiting for approval)` : '')
                + (res.skipped ? `, ${res.skipped} skipped (already exist or blank name).` : '.');
            if (res.created) {
                d.rows = [];
                await this.loadData();
                this.loadPeopleDiscover();
            }
        } catch (e) {
            d.msg = 'Could not save. Please try again.';
        }
        d.saving = false;
    }

    async loadOnbMeta() {
        try {
            const res = await this.rpc('/kredily/onboarding/meta', {});
            this.state.onbMeta = { loaded: true, isNewSignup: !!(res && res.is_new_signup) };
        } catch (e) {
            console.error('Onboarding meta load error:', e);
        }
    }

    get onbPrizeMonths() {
        if (!this.state.onbMeta.isNewSignup) return 0;
        const p = this.onbActivationPct;
        return p >= 100 ? 12 : (p >= 80 ? 3 : 0);
    }

    get describeRows() {
        const q = (this.state.onbDescribe.search || '').trim().toLowerCase();
        return this.state.onbDescribe.rows.map((r, i) => ({ r, i }))
            .filter((x) => !q || JSON.stringify(x.r).toLowerCase().includes(q));
    }

    get onbRecentRows() {
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - 30);
        const cutoffIso = cutoff.toISOString().slice(0, 10);
        return this.state.peopleDiscover.rows
            .filter((r) => this.state.onbNewIds.includes(r.id)
                || (r.date_of_joining_raw && r.date_of_joining_raw >= cutoffIso))
            .sort((a, b) => (b.date_of_joining_raw || '').localeCompare(a.date_of_joining_raw || '') || b.id - a.id);
    }

    get pendingOnboardingRows() {
        return this.state.peopleDiscover.rows.filter((r) => r.signed_in === 'No');
    }

    setOnbTab(tab) {
        this.state.onbTab = tab;
        if (tab === 'company' && !this.state.companyDepartments.length) {
            this.loadCompanyDepartments();
        }
        if ((tab === 'journey' || tab === 'hub' || tab === 'company') && !this.state.onbCountsLoaded) {
            this.loadOnbCounts();
        }
    }

    async loadOnbCounts() {
        this.state.onbCountsLoaded = true;
        try {
            const [designationRows, locationRows, attendanceRules, leaveTypes, holidaysTotal, biometric, mailServers] = await Promise.all([
                this.orm.searchRead('hr.job', [], ['id', 'name']).catch(() => []),
                this.orm.searchRead('hr.work.location', [], ['id', 'name']).catch(() => []),
                this.orm.searchCount('kredily.attendance.rule', []).catch(() => 0),
                this.orm.searchCount('kredily.leave.rule.type', []).catch(() => 0),
                this.orm.searchCount('kredily.holiday', []).catch(() => 0),
                this.orm.searchCount('zk.device', []).catch(() => 0),
                this.orm.searchCount('ir.mail_server', []).catch(() => 0),
            ]);
            this.state.onbDesignations = designationRows;
            this.state.onbLocations = locationRows;
            this.state.onbCounts = {
                designations: designationRows.length,
                locations: locationRows.length,
                attendanceRules, leaveTypes, holidaysTotal, biometric, mailServers,
            };
        } catch (e) {
            console.error('Onboarding journey counts load error:', e);
        }
        if (!this.state.companyDepartments.length) {
            this.loadCompanyDepartments();
        }
    }

    setOnbStep(step) {
        this.state.onbStep = step;
    }

    async onMissionClick(pct) {
        if (pct === 10) {
            const input = document.querySelector('.onb-hub-file-input');
            if (input) input.click();
        } else if (pct === 20) {
            this.openAttendanceV2();
        } else if (pct === 40) {
            this.openPayrollV2();
        } else if (pct === 80 || pct === 100) {
            this.openPayrollV2();
            await this.setP2Tab('register');
        }
    }

    openOnbImport() {
        this.setOnbTab('ai_setup');
        this.setOnbStep(1);
    }

    downloadOnboardingTemplate() {
        const csvContent = 'Name,Email,Phone\nJohn Doe,john.doe@example.com,9876543210\n';
        const blob = new Blob([csvContent], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'kredily_employee_template.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    }

    onOnbDragOver(ev) {
        ev.preventDefault();
        this.state.onbDragging = true;
    }

    onOnbDragLeave(ev) {
        ev.preventDefault();
        this.state.onbDragging = false;
    }

    onOnbDrop(ev) {
        ev.preventDefault();
        this.state.onbDragging = false;
        const file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
        if (file) this.uploadOnboardingFile(file);
    }

    onOnbFileInput(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (file) this.uploadOnboardingFile(file);
        ev.target.value = '';
    }

    async uploadOnboardingFile(file) {
        this.state.onbUploading = true;
        this.state.onbUploadResult = null;
        try {
            const formData = new FormData();
            formData.append('file', file);
            const res = await fetch('/kredily/onboarding/import_employees', {
                method: 'POST',
                body: formData,
                credentials: 'same-origin',
            });
            const data = await res.json();
            this.state.onbUploadResult = data;
            if (data.created) {
                await this.loadData();
                this.loadPeopleDiscover();
            }
        } catch (e) {
            console.error('Onboarding file upload error:', e);
            this.state.onbUploadResult = { created: 0, skipped: 0, errors: ['Upload failed. Please try again.'] };
        }
        this.state.onbUploading = false;
    }

    // Real, composite setup-progress score built only from signals already
    // loaded elsewhere in the app (no fabricated numbers).
    get onbSetupCategories() {
        const s = this.state.setupSettings;
        const c = this.state.onbCounts;
        const total = this.state.data.total_employees || 0;
        const empPct = total > 0 ? Math.round(((total - (this.state.notActivatedCount || 0)) / total) * 100) : 0;
        const payrollPct = Math.round((([s.hasPF, s.hasESI, s.hasPT].filter(Boolean).length) / 3) * 100);
        const companyChecks = [!!this.companyName, this.state.companyDepartments.length > 0, c.designations > 0, c.locations > 0];
        const companyPct = Math.round(100 * companyChecks.filter(Boolean).length / companyChecks.length);
        const attChecks = [c.attendanceRules > 0, c.holidaysTotal > 0, c.leaveTypes > 0];
        const attPct = Math.round(100 * attChecks.filter(Boolean).length / attChecks.length);
        const missingBank = this.state.data.missing_bank_count || 0;
        const intChecks = [c.biometric > 0, c.mailServers > 0, total > 0 && missingBank === 0];
        const intPct = Math.round(100 * intChecks.filter(Boolean).length / intChecks.length);
        return [
            { icon: '\u{1F3E2}', label: 'Company setup', pct: companyPct },
            { icon: '\u{1F465}', label: 'Employee data', pct: Math.max(0, Math.min(100, empPct)) },
            { icon: '\u{1F550}', label: 'Attendance', pct: attPct },
            { icon: '\u{1F4B8}', label: 'Payroll', pct: payrollPct },
            { icon: '\u{1F517}', label: 'Integrations', pct: intPct },
        ];
    }

    get onbActivationPct() {
        const cats = this.onbSetupCategories;
        return Math.round(cats.reduce((s, c) => s + c.pct, 0) / cats.length);
    }

    get onbJourneyTasks() {
        const total = this.state.data.total_employees || 0;
        const missingBank = this.state.data.missing_bank_count || 0;
        const s = this.state.setupSettings;
        const c = this.state.onbCounts;
        const deptCount = this.state.companyDepartments.length;
        return [
            { status: 'todo', icon: '\u{1F590}\u{FE0F}', title: 'Connect biometric devices', meta: 'KredSync off', category: 'ATTENDANCE' },
            { status: missingBank === 0 ? 'done' : (missingBank < total ? 'in_progress' : 'todo'), icon: '\u{1FAAA}', title: 'Add missing bank details', meta: `${missingBank} pending`, category: 'EMPLOYEES' },
            { status: this.companyName ? 'done' : 'todo', icon: '\u{1F3E2}', title: 'Company profile & branding', meta: this.companyName || 'Not set', category: 'COMPANY' },
            { status: (deptCount > 0 && c.designations > 0) ? 'done' : 'todo', icon: '\u{1F5C2}\u{FE0F}', title: 'Departments & designations', meta: `${deptCount} depts · ${c.designations} roles`, category: 'COMPANY' },
            { status: c.locations > 0 ? 'done' : 'todo', icon: '\u{1F4CD}', title: 'Work locations & branches', meta: `${c.locations} sites`, category: 'COMPANY' },
            { status: total > 0 ? 'done' : 'todo', icon: '\u{1F4E5}', title: 'Import employee master', meta: total > 0 ? `${total} imported` : 'Not started', category: 'EMPLOYEES' },
            { status: c.attendanceRules > 0 ? 'done' : 'todo', icon: '\u{1F550}', title: 'Attendance rules & shifts', meta: `${c.attendanceRules} rules`, category: 'ATTENDANCE' },
            { status: c.holidaysTotal > 0 ? 'done' : 'todo', icon: '\u{1F4C5}', title: 'Holiday calendar', meta: `${c.holidaysTotal} holidays`, category: 'ATTENDANCE' },
            { status: c.leaveTypes > 0 ? 'done' : 'todo', icon: '\u{1F334}', title: 'Leave types & quotas', meta: `${c.leaveTypes} types`, category: 'LEAVE' },
            { status: (s.hasPF && s.hasESI && s.hasPT) ? 'done' : 'in_progress', icon: '\u{1F4B8}', title: 'Salary structures', meta: (s.hasPF && s.hasESI && s.hasPT) ? 'Configured' : `${[s.hasPF, s.hasESI, s.hasPT].filter(Boolean).length} of 3 configured`, category: 'PAYROLL' },
        ];
    }

    get onbTasksDone() {
        return this.onbJourneyTasks.filter((t) => t.status === 'done').length;
    }

    openAttendanceV2() {
        this._applyActiveApp('attendance_v2');
        this._syncAppHash('attendance_v2');
        if (this.state.dashRole === 'employee') {
            this.loadClockStatus();
            if (!this.state.attHub.loaded && !this.state.attHub.loading) this.loadAttHubSummary();
            if (!this.state.myLeaveBalance.length) this.loadMyLeaveBalance();
        } else if (!this.state.attCC.loaded && !this.state.attCC.loading) {
            this.loadAttCommandCenter();
        }
    }

    // ── My Leave (employee view of Leave 2.0) ─────────────────
    setMyLeaveTab(tab) {
        this.state.myLeaveTab = tab;
        if (tab === 'calendar') this.loadMyLeaveTeam();
    }

    _isoOf(d) {
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }

    async loadMyLeaveEmp() {
        const st = this.state.myLeaveEmp;
        if (st.loading) return;
        st.loading = true;
        try {
            if (!this.state.myLeaveBalance.length) await this.loadMyLeaveBalance();
            const empId = await this._resolveMyEmployeeId();
            const [apps, hol] = await Promise.all([
                empId ? this.rpc('/kredily/leave/my_applications', { employee_id: empId }) : Promise.resolve({ rows: [] }),
                this.rpc('/kredily/holiday/list', {}),
            ]);
            st.apps = (apps && apps.rows) || [];
            st.holidays = Array.isArray(hol) ? hol : ((hol && hol.rows) || []);
            st.loaded = true;
        } catch (e) {
            console.error('My leave load error:', e);
        }
        st.loading = false;
        this.loadMyLeaveTeam();
        const f = this.state.myLeaveApply;
        if (!f.startDate) {
            f.startDate = this._isoOf(new Date());
            f.endDate = f.startDate;
        }
    }

    async loadMyLeaveTeam() {
        const st = this.state.myLeaveEmp;
        try {
            const res = await this.rpc('/kredily/leave/team_calendar', { year: st.calY, month: st.calM + 1 });
            st.team = (res && res.rows) || [];
        } catch (e) {
            console.error('Team leave load error:', e);
        }
    }

    shiftMyLeaveMonth(delta) {
        const st = this.state.myLeaveEmp;
        const d = new Date(st.calY, st.calM + delta, 1);
        st.calY = d.getFullYear();
        st.calM = d.getMonth();
        this.loadMyLeaveTeam();
    }

    cycleMyLeaveScope() {
        const st = this.state.myLeaveEmp;
        st.scope = st.scope === 'both' ? 'mine' : st.scope === 'mine' ? 'team' : 'both';
    }

    get myLeaveScopeLabel() {
        const s = this.state.myLeaveEmp.scope;
        return s === 'both' ? 'Mine + Team' : s === 'mine' ? 'Mine only' : 'Team only';
    }

    get myLeaveCycleLabel() {
        const n = new Date();
        const y = n.getMonth() >= 3 ? n.getFullYear() : n.getFullYear() - 1;
        return y + '-' + String((y + 1) % 100).padStart(2, '0');
    }

    get myLeaveCalLabel() {
        const st = this.state.myLeaveEmp;
        const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        return names[st.calM] + ' ' + st.calY;
    }

    _leaveCode(name) {
        const parts = String(name || '').trim().split(/\s+/).filter((x) => x);
        return (parts.length > 1 ? parts.map((p) => p[0]).join('').slice(0, 3) : String(name || '').slice(0, 2)).toUpperCase();
    }

    get myLeaveRing() {
        const rows = this.state.myLeaveBalance || [];
        const total = rows.reduce((a, r) => a + (Number(r.total) || 0), 0);
        const rem = rows.reduce((a, r) => a + (Number(r.remaining) || 0), 0);
        const C = 2 * Math.PI * 80;
        const pct = total > 0 ? Math.max(0, Math.min(1, rem / total)) : 0;
        return { total, rem, C, offset: C * (1 - pct) };
    }

    get myLeaveTypeCards() {
        return (this.state.myLeaveBalance || []).map((r, i) => ({
            id: r.id, name: r.name, code: this._leaveCode(r.name), left: r.remaining, total: r.total,
            pct: r.total > 0 ? Math.max(0, Math.min(100, Math.round((r.remaining / r.total) * 100))) : 0, tone: i % 4,
        }));
    }

    get myLeaveApproved() {
        return (this.state.myLeaveEmp.apps || []).filter((a) => a.status_raw === 'approved');
    }

    get myLeaveHealth() {
        const year = new Date().getFullYear();
        const taken = this.myLeaveApproved
            .filter((a) => (a.start_iso || '').slice(0, 4) === String(year))
            .reduce((s, a) => s + (Number(a.total_days) || 0), 0);
        const todayIso = this._isoOf(new Date());
        const past = this.myLeaveApproved.filter((a) => a.end_iso && a.end_iso <= todayIso).sort((a, b) => (b.end_iso > a.end_iso ? 1 : -1));
        const last = past[0] || null;
        let recent = false;
        if (last) {
            const diff = (new Date(todayIso) - new Date(last.end_iso)) / 86400000;
            recent = diff <= 56;
        }
        const score = taken === 0 ? 60 : Math.max(20, Math.min(100, 50 + Math.min(30, taken * 3) + (recent ? 20 : 0)));
        const label = score >= 80 ? 'Good' : score >= 55 ? 'Fair' : 'Low';
        return { taken, score, label, last: last ? last.end_date : 'None yet', pct: score / 100, C: 2 * Math.PI * 40 };
    }

    get myLeaveUpcoming() {
        const todayIso = this._isoOf(new Date());
        return (this.state.myLeaveEmp.apps || [])
            .filter((a) => (a.status_raw === 'approved' || a.status_raw === 'pending') && (a.end_iso || '') >= todayIso)
            .sort((a, b) => (a.start_iso > b.start_iso ? 1 : -1))
            .slice(0, 4);
    }

    get myLeaveHolidaysUpcoming() {
        const todayIso = this._isoOf(new Date());
        return (this.state.myLeaveEmp.holidays || [])
            .filter((h) => (h.date_iso || '') >= todayIso)
            .sort((a, b) => (a.date_iso > b.date_iso ? 1 : -1))
            .slice(0, 4);
    }

    get myLeaveAi() {
        const st = this.state.myLeaveEmp;
        if (!st.loaded) return null;
        const hol = new Set((st.holidays || []).map((h) => h.date_iso));
        const off = (d) => d.getDay() === 0 || d.getDay() === 6 || hol.has(this._isoOf(d));
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const booked = new Set();
        (st.apps || []).filter((a) => a.status_raw !== 'rejected').forEach((a) => {
            const s = new Date(a.start_iso + 'T00:00:00');
            const e = new Date(a.end_iso + 'T00:00:00');
            for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) booked.add(this._isoOf(d));
        });
        const type = (this.state.myLeaveBalance || []).find((r) => Number(r.remaining) > 0);
        const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        for (let i = 1; i <= 60; i++) {
            const d = new Date(today);
            d.setDate(d.getDate() + i);
            if (off(d) || booked.has(this._isoOf(d))) continue;
            let a = 0, b = 0;
            for (let e = new Date(d); ; ) { e.setDate(e.getDate() - 1); if (off(e)) a++; else break; }
            for (let e = new Date(d); ; ) { e.setDate(e.getDate() + 1); if (off(e)) b++; else break; }
            const total = 1 + a + b;
            if (total >= 4 && a > 0 && b > 0 || total >= 5) {
                const label = wd[d.getDay()] + ' ' + d.getDate() + ' ' + mon[d.getMonth()];
                return {
                    found: true, iso: this._isoOf(d), short: d.getDate() + ' ' + mon[d.getMonth()], label, total,
                    type: type ? type.name : '', typeCode: type ? this._leaveCode(type.name) : '',
                };
            }
        }
        return { found: false };
    }

    get myLeaveDaysSelected() {
        const f = this.state.myLeaveApply;
        if (!f.startDate || !f.endDate) return 0;
        const d = (new Date(f.endDate) - new Date(f.startDate)) / 86400000 + 1;
        return d > 0 ? d : 0;
    }

    get myLeaveSelectedType() {
        return (this.state.myLeaveBalance || []).find((r) => r.name === this.state.myLeaveApply.leaveType) || null;
    }

    onMyLeaveFormField(field, ev) {
        const f = this.state.myLeaveApply;
        f[field] = ev.target.value;
        f.submitted = false;
        f.error = '';
        if (field === 'startDate' && f.endDate && f.endDate < f.startDate) f.endDate = f.startDate;
    }

    focusMyLeaveForm() {
        this.setMyLeaveTab('hub');
        setTimeout(() => {
            const el = document.querySelector('.mlv-apply');
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
    }

    applyMyLeaveSuggestion() {
        const s = this.myLeaveAi;
        if (!s || !s.found) return;
        const f = this.state.myLeaveApply;
        f.startDate = s.iso;
        f.endDate = s.iso;
        if (s.type) f.leaveType = s.type;
        f.error = '';
        this.focusMyLeaveForm();
    }

    async submitMyLeave2() {
        const f = this.state.myLeaveApply;
        f.submitted = false;
        if (!f.leaveType) { f.error = 'Please select a leave type.'; return; }
        if (!f.startDate || !f.endDate) { f.error = 'Please choose both dates.'; return; }
        if (f.endDate < f.startDate) { f.error = 'End date cannot be before the start date.'; return; }
        if (!f.reason || f.reason.trim().length < 3) { f.error = 'Please write a short reason (at least 3 characters).'; return; }
        const clash = (this.state.myLeaveEmp.apps || []).find((a) =>
            a.status_raw !== 'rejected' && a.start_iso <= f.endDate && a.end_iso >= f.startDate);
        if (clash) { f.error = 'You already have a ' + clash.status.toLowerCase() + ' request (' + clash.start_date + ' – ' + clash.end_date + ') overlapping these dates.'; return; }
        const t = this.myLeaveSelectedType;
        if (t && t.total > 0 && this.myLeaveDaysSelected > Number(t.remaining)) {
            f.error = 'Only ' + this.fmtLeaveDays(t.remaining) + ' day(s) of ' + t.name + ' remaining; you selected ' + this.myLeaveDaysSelected + '.';
            return;
        }
        f.error = '';
        f.submitting = true;
        try {
            const employeeId = await this._resolveMyEmployeeId();
            if (!employeeId) { f.error = 'Could not find your employee record.'; return; }
            const res = await this.rpc('/kredily/leave/apply', {
                vals: { employee_id: employeeId, leave_type: f.leaveType, start_date: f.startDate, end_date: f.endDate, reason: f.reason.trim() },
            });
            if (res && res.success) {
                f.leaveType = '';
                f.reason = '';
                f.submitted = true;
                await this.loadMyLeaveEmp();
            } else {
                f.error = (res && res.error) || 'Failed to submit leave request.';
            }
        } catch (e) {
            f.error = 'Failed to submit leave request.';
            console.error('Leave apply error:', e);
        } finally {
            f.submitting = false;
        }
    }

    get myLeaveCalCells() {
        const st = this.state.myLeaveEmp;
        const y = st.calY, m = st.calM;
        const first = new Date(y, m, 1);
        const offset = (first.getDay() + 6) % 7;
        const dim = new Date(y, m + 1, 0).getDate();
        const todayIso = this._isoOf(new Date());
        const cells = [];
        for (let i = 0; i < offset; i++) cells.push({ empty: true, key: 'e' + i });
        const myId = this.state.myEmployeeId;
        for (let d = 1; d <= dim; d++) {
            const date = new Date(y, m, d);
            const iso = this._isoOf(date);
            const dow = (date.getDay() + 6) % 7;
            const chips = [];
            (st.holidays || []).filter((h) => h.date_iso === iso).forEach((h) => chips.push({ kind: 'holiday', label: h.name }));
            if (st.scope !== 'team') {
                (st.apps || []).filter((a) => a.status_raw !== 'rejected' && a.start_iso <= iso && a.end_iso >= iso)
                    .forEach((a) => chips.push({ kind: 'mine', label: a.leave_type + (a.status_raw === 'pending' ? ' (pending)' : '') }));
            }
            if (st.scope !== 'mine') {
                (st.team || []).filter((t) => t.employee_id !== myId && t.start_iso <= iso && t.end_iso >= iso)
                    .forEach((t) => chips.push({ kind: 'team', label: t.employee_name }));
            }
            cells.push({ key: iso, day: d, iso, weekend: dow >= 5, today: iso === todayIso, chips: chips.slice(0, 3), more: Math.max(0, chips.length - 3) });
        }
        return cells;
    }

    get myLeaveReqRows() {
        const st = this.state.myLeaveEmp;
        const q = (st.search || '').toLowerCase().trim();
        let rows = (st.apps || []).filter((a) => {
            if (st.statusFilter && a.status !== st.statusFilter) return false;
            if (st.typeFilter && a.leave_type !== st.typeFilter) return false;
            if (st.pendingOnly && a.status_raw !== 'pending') return false;
            if (!q) return true;
            return [a.leave_type, a.reason, a.status, a.start_date, a.end_date].join(' ').toLowerCase().includes(q);
        });
        const key = st.sortBy;
        const val = (a) => key === 'leave_type' ? a.leave_type : key === 'start_date' ? a.start_iso : key === 'end_date' ? a.end_iso
            : key === 'total_days' ? Number(a.total_days) : key === 'status' ? a.status : a.start_iso;
        rows = rows.slice().sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * (st.sortDir === 'asc' ? 1 : -1));
        return rows;
    }

    get myLeaveReqPageRows() {
        const st = this.state.myLeaveEmp;
        const rows = this.myLeaveReqRows;
        return rows.slice((st.page - 1) * st.perPage, st.page * st.perPage);
    }

    get myLeaveReqPages() {
        const st = this.state.myLeaveEmp;
        return Math.max(1, Math.ceil(this.myLeaveReqRows.length / st.perPage));
    }

    get myLeaveReqPageNumbers() {
        const total = this.myLeaveReqPages;
        const cur = this.state.myLeaveEmp.page;
        const start = Math.max(1, Math.min(cur - 2, total - 4));
        const end = Math.min(total, start + 4);
        return Array.from({ length: end - start + 1 }, (_, i) => start + i);
    }

    setMyLeaveReqPage(p) {
        const st = this.state.myLeaveEmp;
        st.page = Math.max(1, Math.min(this.myLeaveReqPages, p));
    }

    onMyLeaveReqPerPage(ev) {
        const st = this.state.myLeaveEmp;
        st.perPage = parseInt(ev.target.value, 10);
        st.page = 1;
    }

    onMyLeaveReqSearch(ev) {
        const st = this.state.myLeaveEmp;
        st.search = ev.target.value;
        st.page = 1;
    }

    sortMyLeaveReq(key) {
        const st = this.state.myLeaveEmp;
        if (st.sortBy === key) st.sortDir = st.sortDir === 'asc' ? 'desc' : 'asc';
        else { st.sortBy = key; st.sortDir = 'asc'; }
        st.page = 1;
    }

    myLeaveSortIcon(key) {
        const st = this.state.myLeaveEmp;
        return st.sortBy !== key ? '⇅' : (st.sortDir === 'asc' ? '↑' : '↓');
    }

    toggleMyLeaveFilter() {
        this.state.myLeaveEmp.filterOpen = !this.state.myLeaveEmp.filterOpen;
    }

    onMyLeaveFilterField(field, ev) {
        const st = this.state.myLeaveEmp;
        st[field] = ev.target.value;
        st.page = 1;
    }

    clearMyLeaveFilters() {
        const st = this.state.myLeaveEmp;
        st.statusFilter = '';
        st.typeFilter = '';
        st.pendingOnly = false;
        st.search = '';
        st.page = 1;
        st.filterOpen = false;
    }

    toggleMyLeavePendingOnly() {
        const st = this.state.myLeaveEmp;
        st.pendingOnly = !st.pendingOnly;
        st.page = 1;
    }

    get myLeaveFilterCount() {
        const st = this.state.myLeaveEmp;
        return (st.statusFilter ? 1 : 0) + (st.typeFilter ? 1 : 0);
    }

    get myLeaveReqTypes() {
        return [...new Set((this.state.myLeaveEmp.apps || []).map((a) => a.leave_type))];
    }

    exportMyLeaveReq() {
        const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const head = ['Type', 'Start Date', 'End Date', 'Days', 'Reason', 'Status', 'Applied On'];
        const lines = [head.map(esc).join(',')].concat(this.myLeaveReqRows.map((a) =>
            [a.leave_type, a.start_date, a.end_date, a.total_days, a.reason, a.status, a.applied_on].map(esc).join(',')));
        const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'my_leave_requests.csv';
        a.click();
        URL.revokeObjectURL(url);
    }

    get myLeaveInsights() {
        const apps = (this.state.myLeaveEmp.apps || []).filter((a) => a.status_raw !== 'rejected');
        const year = new Date().getFullYear();
        const months = Array.from({ length: 12 }, () => 0);
        const byType = {};
        let taken = 0;
        this.myLeaveApproved.forEach((a) => {
            if ((a.start_iso || '').slice(0, 4) !== String(year)) return;
            const m = parseInt(a.start_iso.slice(5, 7), 10) - 1;
            months[m] += Number(a.total_days) || 0;
            byType[a.leave_type] = (byType[a.leave_type] || 0) + (Number(a.total_days) || 0);
            taken += Number(a.total_days) || 0;
        });
        const max = Math.max(1, ...months);
        const typeRows = Object.keys(byType).map((k) => ({ name: k, days: byType[k] })).sort((a, b) => b.days - a.days);
        const tmax = Math.max(1, ...typeRows.map((r) => r.days));
        const names = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
        return {
            taken, requests: (this.state.myLeaveEmp.apps || []).length,
            approved: this.myLeaveApproved.length,
            pending: apps.filter((a) => a.status_raw === 'pending').length,
            months: months.map((v, i) => ({ label: names[i], v, h: Math.round((v / max) * 100) })),
            types: typeRows.map((r) => ({ ...r, w: Math.round((r.days / tmax) * 100) })),
        };
    }

    myLeaveSmartAction(id) {
        if (id === 'apply') this.focusMyLeaveForm();
        else if (id === 'team') this.setMyLeaveTab('calendar');
        else if (id === 'break') {
            const s = this.myLeaveAi;
            if (s && s.found) this.applyMyLeaveSuggestion();
            else this.setMyLeaveTab('calendar');
        }
    }

    get myLeaveYear() {
        return new Date().getFullYear();
    }

    myLeaveAccrualRow(lb) {
        const y = new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1;
        const order = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];
        const totals = {};
        this.myLeaveApproved.filter((a) => a.leave_type === lb.name).forEach((a) => {
            const m = parseInt((a.start_iso || '0000-00').slice(5, 7), 10);
            const yy = parseInt((a.start_iso || '0').slice(0, 4), 10);
            const fy = m >= 4 ? yy : yy - 1;
            if (fy === y) totals[m] = (totals[m] || 0) + (Number(a.total_days) || 0);
        });
        return order.map((m) => (totals[m] ? this.fmtLeaveDays(totals[m]) : '\u2014'));
    }

    // ── Leave 2.0 ──────────────────────────────────────────────

    openLeaveV2() {
        this._applyActiveApp('leave_v2');
        this._syncAppHash('leave_v2');
        if (this.state.dashRole === 'employee') this.loadMyLeaveEmp();
        if (!this.state.leaveHub.loaded && !this.state.leaveHub.loading) {
            this.loadLeaveV2Hub();
        }
    }

    async loadLeaveV2Hub() {
        this.state.leaveHub.loading = true;
        try {
            const res = await this.rpc('/kredily/leave_v2/hub', {});
            this.state.leaveHub.data = res || {};
            this.state.leaveHub.loaded = true;
        } catch (e) {
            console.error('Leave 2.0 hub load error:', e);
        } finally {
            this.state.leaveHub.loading = false;
        }
    }

    async loadLeaveTeamCal() {
        const st = this.state.leaveTeamCal;
        const token = ++st.token;
        try {
            const res = await this.rpc('/kredily/leave/team_calendar', { year: st.year, month: st.month });
            if (token !== st.token) return; // a newer month was requested meanwhile
            st.rows = (res && res.rows) || [];
            st.loaded = true;
        } catch (e) {
            console.error('Team calendar load error:', e);
        }
    }

    shiftLeaveTeamCal(delta) {
        const st = this.state.leaveTeamCal;
        const d = new Date(st.year, st.month - 1 + delta, 1);
        st.year = d.getFullYear();
        st.month = d.getMonth() + 1;
        this.loadLeaveTeamCal();
    }

    leaveTeamCalToday() {
        const now = new Date();
        this.state.leaveTeamCal.year = now.getFullYear();
        this.state.leaveTeamCal.month = now.getMonth() + 1;
        this.loadLeaveTeamCal();
    }

    get ltcMonthLabel() {
        const st = this.state.leaveTeamCal;
        return `${this.holMonthNames[st.month - 1].toUpperCase()} ${st.year}`;
    }

    get ltcDepartments() {
        const names = this.state.leaveTeamCal.rows.map((r) => r.department).filter(Boolean);
        return [...new Set(names)].sort();
    }

    get ltcWeeks() {
        const st = this.state.leaveTeamCal;
        const RISK_AT = 3; // this many people out on the same day => coverage risk
        return this._holWeeksFor(st.year, st.month).map((week) => week.map((cell) => {
            const leaves = cell.inMonth
                ? st.rows.filter((r) => r.start_iso <= cell.iso && r.end_iso >= cell.iso
                    && (!st.filter || r.department === st.filter))
                : [];
            const dow = new Date(cell.year, cell.month - 1, cell.day).getDay();
            return {
                iso: cell.iso, day: cell.day, inMonth: cell.inMonth, isToday: cell.isToday,
                isWeekend: dow === 0 || dow === 6,
                holidays: cell.holidays || [],
                leaves, coverageRisk: leaves.length >= RISK_AT,
            };
        }));
    }

    setLeaveV2Tab(tab) {
        this.state.leaveV2Tab = tab;
        if (tab === 'team_calendar') {
            this.loadLeaveTeamCal();
        }
        if (tab === 'approvals' && !this.state.leaveApprovals.loaded && !this.state.leaveApprovals.loading) {
            this.loadLeaveV2Approvals();
        }
        if (tab === 'approvals') {
            this.loadLeaveEncashments();
        }
        if (tab === 'leave_rules' && !this.state.leaveV2Rules.loaded && !this.state.leaveV2Rules.loading) {
            this.loadLeaveV2Rules();
        }
        if (tab === 'balances' && !this.state.leaveBalance.loaded) {
            this.loadLeaveBalance();
        }
        if (tab === 'settings' && !this.state.leaveSettingsV2.loaded && !this.state.leaveSettingsV2.loading) {
            this.loadLeaveSettingsV2();
        }
    }

    async loadLeaveSettingsV2() {
        const s = this.state.leaveSettingsV2;
        s.loading = true;
        try {
            const res = await this.rpc('/kredily/leave/settings/get', {});
            s.yearStartMonth = res.year_start_month;
            s.carryForwardExpiry = res.carry_forward_expiry;
            s.skipLevelApproval = res.skip_level_approval;
            s.peerToPeerDonation = res.peer_to_peer_donation;
            s.loaded = true;
        } catch (e) {
            console.error('Error loading leave settings:', e);
        } finally {
            s.loading = false;
        }
    }

    onLeaveCycleYearStartChange(ev) {
        this.state.leaveSettingsV2.yearStartMonth = parseInt(ev.target.value, 10);
    }

    onLeaveCycleCarryForwardChange(ev) {
        this.state.leaveSettingsV2.carryForwardExpiry = ev.target.value;
    }

    async saveLeaveCycle() {
        const s = this.state.leaveSettingsV2;
        s.savingCycle = true;
        s.cycleSaved = false;
        try {
            await this.rpc('/kredily/leave/settings/save', {
                vals: { year_start_month: s.yearStartMonth, carry_forward_expiry: s.carryForwardExpiry },
            });
            s.cycleSaved = true;
        } finally {
            s.savingCycle = false;
        }
    }

    toggleLeaveV2SkipLevelApproval() {
        this.state.leaveSettingsV2.skipLevelApproval = !this.state.leaveSettingsV2.skipLevelApproval;
    }

    async saveLeaveApprovalWorkflow() {
        const s = this.state.leaveSettingsV2;
        s.savingApproval = true;
        s.approvalSaved = false;
        try {
            await this.rpc('/kredily/leave/settings/save', {
                vals: { skip_level_approval: s.skipLevelApproval },
            });
            s.approvalSaved = true;
        } finally {
            s.savingApproval = false;
        }
    }

    async toggleLeaveV2PeerToPeerDonation() {
        const s = this.state.leaveSettingsV2;
        s.peerToPeerDonation = !s.peerToPeerDonation;
        await this.rpc('/kredily/leave/settings/save', {
            vals: { peer_to_peer_donation: s.peerToPeerDonation },
        });
    }

    async loadLeaveEncashments() {
        const e = this.state.leaveEncashments;
        e.loading = true;
        try {
            const res = await this.rpc('/kredily/leave_v2/encashments', { status: 'pending' });
            e.rows = res.rows || [];
        } catch (err) {
            console.error('Encashment load error:', err);
        } finally {
            e.loading = false;
        }
    }

    async decideLeaveEncashment(id, decision) {
        try {
            const res = await this.rpc('/kredily/leave_v2/encash_decide', { encashment_id: id, decision });
            if (res && !res.success) alert(res.error || 'Could not update this request.');
            await this.loadLeaveEncashments();
            await this.loadLeaveV2Approvals();
        } catch (err) {
            console.error('Encashment decision error:', err);
        }
    }

    async onEncashLeave(lb) {
        const days = prompt(`How many days of ${lb.name} do you want to encash? (${lb.remaining} available)`, '1');
        if (days === null) return;
        const reason = prompt('Reason (optional):', '') || '';
        try {
            const res = await this.rpc('/kredily/leave/encash/apply', { rule_id: lb.id, days: parseFloat(days), reason });
            if (!res.success) {
                alert(res.error || 'Could not send the encashment request.');
                return;
            }
            alert('Encashment request sent for approval.');
            await this.loadMyLeaveBalance();
        } catch (err) {
            console.error('Encashment request error:', err);
            alert('Could not send the encashment request.');
        }
    }

    async loadLeaveV2Approvals(page) {
        const a = this.state.leaveApprovals;
        a.loading = true;
        try {
            const res = await this.rpc('/kredily/leave_v2/approvals', {
                search: a.search,
                status_filter: a.statusFilter,
                sort_by: a.sortBy,
                sort_dir: a.sortDir,
                page: page || a.page,
                per_page: a.perPage,
            });
            a.rows = res.rows || [];
            a.total = res.total || 0;
            a.page = res.page || 1;
            a.pages = res.pages || 1;
            a.loaded = true;
        } catch (e) {
            console.error('Leave 2.0 approvals load error:', e);
        } finally {
            a.loading = false;
        }
    }

    onLeaveApprovalsSearch(ev) {
        this.state.leaveApprovals.search = ev.target.value;
        this.loadLeaveV2Approvals(1);
    }

    setLeaveApprovalsStatusFilter(status) {
        this.state.leaveApprovals.statusFilter = status;
        this.state.leaveApprovals.showFilterMenu = false;
        this.loadLeaveV2Approvals(1);
    }

    toggleLeaveApprovalsFilterMenu(ev) {
        ev.stopPropagation();
        this.state.leaveApprovals.showFilterMenu = !this.state.leaveApprovals.showFilterMenu;
        this.state.leaveApprovals.showPerPageMenu = false;
    }

    toggleLeaveApprovalsPerPageMenu(ev) {
        ev.stopPropagation();
        this.state.leaveApprovals.showPerPageMenu = !this.state.leaveApprovals.showPerPageMenu;
        this.state.leaveApprovals.showFilterMenu = false;
    }

    setLeaveApprovalsPerPage(n) {
        this.state.leaveApprovals.perPage = n;
        this.state.leaveApprovals.showPerPageMenu = false;
        this.loadLeaveV2Approvals(1);
    }

    setLeaveApprovalsSort(field) {
        const a = this.state.leaveApprovals;
        if (a.sortBy === field) {
            a.sortDir = a.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
            a.sortBy = field;
            a.sortDir = 'asc';
        }
        this.loadLeaveV2Approvals(1);
    }

    leaveApprovalsGoPage(p) {
        if (p < 1 || p > this.state.leaveApprovals.pages) return;
        this.loadLeaveV2Approvals(p);
    }

    get leaveApprovalsPageNumbers() {
        const total = this.state.leaveApprovals.pages;
        const cur = this.state.leaveApprovals.page;
        const start = Math.max(1, Math.min(cur - 2, total - 4));
        const end = Math.min(total, start + 4);
        return Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => start + i);
    }

    toggleAllLeaveApprovals(ev) {
        this.state.leaveApprovals.selectedIds = ev.target.checked
            ? this.state.leaveApprovals.rows.map((r) => r.id) : [];
    }

    toggleLeaveApprovalRow(id) {
        const ids = this.state.leaveApprovals.selectedIds;
        const idx = ids.indexOf(id);
        if (idx === -1) ids.push(id); else ids.splice(idx, 1);
    }

    isLeaveApprovalSelected(id) {
        return this.state.leaveApprovals.selectedIds.includes(id);
    }

    async approveAllLeaveApplications() {
        try {
            const res = await this.rpc('/kredily/leave_v2/approve_all', {});
            if (res && res.failed && res.failed.length) {
                alert(`${res.count} request(s) approved. ${res.failed.length} could not be approved:\n\n`
                    + res.failed.slice(0, 6).map((f) => `${f.employee}: ${f.error}`).join('\n'));
            }
            await this.loadLeaveV2Approvals(1);
            await this.loadLeaveV2Hub();
        } catch (e) {
            console.error('Leave 2.0 approve-all error:', e);
        }
    }

    exportLeaveApprovals() {
        const rows = this.state.leaveApprovals.rows;
        if (!rows.length) return;
        const header = ['ID', 'Employee', 'Department', 'Leave Type', 'From', 'To', 'Days', 'Reason', 'Status', 'Actioned By'];
        const csvRows = rows.map((r) => [
            r.code, r.employee_name, r.department, r.leave_type, r.start_date, r.end_date,
            r.total_days, r.reason, r.status_label, r.actioned_by,
        ]);
        const esc = (c) => `"${String(c ?? '').replace(/"/g, '""')}"`;
        const csv = [header, ...csvRows].map((row) => row.map(esc).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'leave_approvals.csv'; a.click();
        URL.revokeObjectURL(url);
    }

    async decideLeaveApplication(id, decision) {
        try {
            const res = await this.rpc('/kredily/leave_v2/decide', { application_id: id, decision });
            if (res && !res.success) alert(res.error || 'Could not update this request.');
            await this.loadLeaveV2Approvals();
            await this.loadLeaveV2Hub();
        } catch (e) {
            console.error('Leave 2.0 decision error:', e);
        }
    }

    openLeaveRulesManager() {
        this.openSidebarModule('leave');
        this.setLeaveSubTab('rules');
    }

    // ── Leave 2.0 · Leave Rules ──────────────────────────────────

    async loadLeaveV2Rules() {
        const s = this.state.leaveV2Rules;
        s.loading = true;
        try {
            const res = await this.rpc('/kredily/leave/rules/list', {});
            s.list = res.rules || [];
            s.loaded = true;
        } catch (e) {
            console.error('Leave 2.0 rules load error:', e);
        } finally {
            s.loading = false;
        }
    }

    setLeaveV2RulesSubTab(tab) {
        this.state.leaveV2Rules.activeSubTab = tab;
        if (tab === 'assignments' && !this.state.leaveV2Assignments.loaded && !this.state.leaveV2Assignments.loading) {
            this.loadLeaveV2Assignments();
        }
    }

    // ── Leave 2.0 · Assignments (employee-centric view) ──────────

    async loadLeaveV2Assignments(page) {
        const s = this.state.leaveV2Assignments;
        s.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/data', {
                search: s.search, filters: {}, page: page || s.page, per_page: s.perPage,
                sort_by: 'name', sort_dir: 'asc',
            });
            s.rows = res.rows || [];
            s.total = res.total || 0;
            s.page = res.page || 1;
            s.pages = Math.max(1, Math.ceil(s.total / s.perPage));
            s.loaded = true;
            await this._loadLeaveV2AssignmentChips();
        } catch (e) {
            console.error('Leave 2.0 assignments load error:', e);
        } finally {
            s.loading = false;
        }
    }

    async _loadLeaveV2AssignmentChips() {
        const s = this.state.leaveV2Assignments;
        const ids = s.rows.map((r) => r.id);
        if (!ids.length) return;
        try {
            const chips = await this.rpc('/kredily/leave/rules/employee_rule_names', { employee_ids: ids });
            s.ruleChips = { ...s.ruleChips, ...chips };
        } catch (e) {
            console.error('Leave 2.0 assignment chips error:', e);
        }
    }

    onLeaveV2AssignmentsSearch(ev) {
        this.state.leaveV2Assignments.search = ev.target.value;
        this.loadLeaveV2Assignments(1);
    }

    leaveV2AssignmentsGoPage(p) {
        if (p < 1 || p > this.state.leaveV2Assignments.pages) return;
        this.loadLeaveV2Assignments(p);
    }

    get leaveV2AssignmentsPageNumbers() {
        const total = this.state.leaveV2Assignments.pages;
        const cur = this.state.leaveV2Assignments.page;
        const start = Math.max(1, Math.min(cur - 2, total - 4));
        const end = Math.min(total, start + 4);
        return Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => start + i);
    }

    setLeaveV2AssignmentsPerPage(n) {
        this.state.leaveV2Assignments.perPage = n;
        this.state.leaveV2Assignments.showPerPageMenu = false;
        this.loadLeaveV2Assignments(1);
    }

    toggleLeaveV2AssignmentsPerPageMenu(ev) {
        ev.stopPropagation();
        this.state.leaveV2Assignments.showPerPageMenu = !this.state.leaveV2Assignments.showPerPageMenu;
    }

    toggleAllLeaveV2AssignmentsPage(ev) {
        const s = this.state.leaveV2Assignments;
        const pageIds = s.rows.map((r) => r.id);
        if (ev.target.checked) {
            s.selectedIds = [...new Set([...s.selectedIds, ...pageIds])];
        } else {
            s.selectedIds = s.selectedIds.filter((id) => !pageIds.includes(id));
        }
    }

    get leaveV2AssignmentsPageAllSelected() {
        const s = this.state.leaveV2Assignments;
        return s.rows.length > 0 && s.rows.every((r) => s.selectedIds.includes(r.id));
    }

    toggleLeaveV2AssignmentRow(id) {
        const ids = this.state.leaveV2Assignments.selectedIds;
        const idx = ids.indexOf(id);
        if (idx === -1) ids.push(id); else ids.splice(idx, 1);
    }

    isLeaveV2AssignmentSelected(id) {
        return this.state.leaveV2Assignments.selectedIds.includes(id);
    }

    async openLeaveV2AssignRulesPopup() {
        const s = this.state.leaveV2Assignments;
        if (!s.selectedIds.length) return;
        if (!this.state.leaveV2Rules.loaded) {
            await this.loadLeaveV2Rules();
        }
        s.assignPopupRuleId = this.state.leaveV2Rules.list[0] ? this.state.leaveV2Rules.list[0].id : '';
        s.assignPopupEffectiveDate = new Date().toISOString().slice(0, 10);
        s.showAssignPopup = true;
    }

    closeLeaveV2AssignRulesPopup() {
        this.state.leaveV2Assignments.showAssignPopup = false;
    }

    onLeaveV2AssignPopupField(field, value) {
        this.state.leaveV2Assignments[field] = value;
    }

    async confirmLeaveV2AssignRulesPopup() {
        const s = this.state.leaveV2Assignments;
        if (!s.assignPopupRuleId) return;
        s.assignPopupSaving = true;
        try {
            await this.rpc('/kredily/leave/rules/bulk_add_employees', {
                rule_id: s.assignPopupRuleId,
                employee_ids: s.selectedIds,
                effective_date: s.assignPopupEffectiveDate,
            });
            await this._loadLeaveV2AssignmentChips();
            s.selectedIds = [];
            s.showAssignPopup = false;
        } catch (e) {
            console.error('Leave 2.0 bulk assign error:', e);
        } finally {
            s.assignPopupSaving = false;
        }
    }

    async removeLeaveV2AssignmentChip(empId, ruleId) {
        try {
            await this.rpc('/kredily/leave/rules/remove_employee_rule', { rule_id: ruleId, employee_id: empId });
            const s = this.state.leaveV2Assignments;
            s.ruleChips[empId] = (s.ruleChips[empId] || []).filter((c) => c.rule_id !== ruleId);
        } catch (e) {
            console.error('Leave 2.0 remove chip error:', e);
        }
    }

    openLeaveV2BulkDeleteConfirm() {
        if (!this.state.leaveV2Assignments.selectedIds.length) return;
        this.state.leaveV2Assignments.showBulkDeleteConfirm = true;
    }

    closeLeaveV2BulkDeleteConfirm() {
        this.state.leaveV2Assignments.showBulkDeleteConfirm = false;
    }

    async confirmLeaveV2BulkDelete() {
        const s = this.state.leaveV2Assignments;
        s.bulkDeleting = true;
        try {
            await this.rpc('/kredily/leave/rules/bulk_delete_employee_rules', { employee_ids: s.selectedIds });
            await this._loadLeaveV2AssignmentChips();
            s.selectedIds = [];
            s.showBulkDeleteConfirm = false;
        } catch (e) {
            console.error('Leave 2.0 bulk delete error:', e);
        } finally {
            s.bulkDeleting = false;
        }
    }

    downloadLeaveV2AssignmentsTemplate() {
        const header = ['Employee ID', 'Employee Name', 'Rules (semicolon-separated)'];
        const example = ['101', 'John Doe', 'Casual Leave;Sick Leave'];
        const csv = [header, example].map((row) => row.map((c) => `"${c}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'leave_rule_assignment_template.csv'; a.click();
        URL.revokeObjectURL(url);
    }

    exportLeaveV2Assignments() {
        const s = this.state.leaveV2Assignments;
        if (!s.rows.length) return;
        const header = ['ID', 'Employee Name', 'Department', 'Manager', 'Rules Applied'];
        const rows = s.rows.map((r) => [
            r.emp_code || r.id, r.name, r.department, r.manager,
            (s.ruleChips[r.id] || []).map((c) => c.name).join(';'),
        ]);
        const esc = (c) => `"${String(c ?? '').replace(/"/g, '""')}"`;
        const csv = [header, ...rows].map((row) => row.map(esc).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'leave_rule_assignments.csv'; a.click();
        URL.revokeObjectURL(url);
    }

    triggerLeaveV2Import() {
        const input = document.getElementById('kdlv-assignments-import-input');
        if (input) input.click();
    }

    async onLeaveV2ImportFile(ev) {
        const file = ev.target.files[0];
        ev.target.value = '';
        if (!file) return;
        const s = this.state.leaveV2Assignments;
        s.importing = true;
        try {
            const text = await file.text();
            const lines = text.split(/\r?\n/).filter((l) => l.trim());
            lines.shift(); // header
            const byRule = {}; // ruleName -> Set(employeeId)
            for (const line of lines) {
                const cols = line.match(/(".*?"|[^,]+)(?=,|$)/g) || [];
                const clean = cols.map((c) => c.replace(/^"|"$/g, '').trim());
                const empId = parseInt(clean[0], 10);
                const ruleNames = (clean[2] || '').split(';').map((r) => r.trim()).filter(Boolean);
                if (!empId || !ruleNames.length) continue;
                for (const rn of ruleNames) {
                    if (!byRule[rn]) byRule[rn] = [];
                    byRule[rn].push(empId);
                }
            }
            if (!this.state.leaveV2Rules.loaded) {
                await this.loadLeaveV2Rules();
            }
            for (const ruleName of Object.keys(byRule)) {
                let rule = this.state.leaveV2Rules.list.find(
                    (r) => r.name.toLowerCase() === ruleName.toLowerCase());
                if (!rule) {
                    const createRes = await this.rpc('/kredily/leave/rules/create', {});
                    const updateRes = await this.rpc('/kredily/leave/rules/update', {
                        rule_id: createRes.rule.id, vals: { name: ruleName },
                    });
                    rule = updateRes.rule;
                    this.state.leaveV2Rules.list.push(rule);
                }
                await this.rpc('/kredily/leave/rules/bulk_add_employees', {
                    rule_id: rule.id, employee_ids: byRule[ruleName],
                });
            }
            await this._loadLeaveV2AssignmentChips();
        } catch (e) {
            console.error('Leave 2.0 import error:', e);
        } finally {
            s.importing = false;
        }
    }

    leaveV2RuleIcon(name) {
        const n = (name || '').toLowerCase();
        const MAP = [
            [['casual'], { icon: '●', bg: '#f3e8ff', color: '#a855f7' }],
            [['comp off', 'comp-off'], { icon: '⚡', bg: '#fff7ed', color: '#f97316' }],
            [['earned'], { icon: '🌿', bg: '#dcfce7', color: '#16a34a' }],
            [['event'], { icon: '🎉', bg: '#fce7f3', color: '#db2777' }],
            [['office staff'], { icon: '📅', bg: '#ede9fd', color: '#5b5bff' }],
            [['loss of pay', 'lop'], { icon: '➖', bg: '#f1f5f9', color: '#64748b' }],
            [['maternity'], { icon: '🤰', bg: '#fce7f3', color: '#db2777' }],
            [['on duty', 'duty'], { icon: '💼', bg: '#dbeafe', color: '#2563eb' }],
            [['paternity'], { icon: '🧍', bg: '#ede9fd', color: '#5b5bff' }],
            [['sick'], { icon: '🩺', bg: '#dbeafe', color: '#2563eb' }],
            [['work from home', 'wfh'], { icon: '🏠', bg: '#fff7ed', color: '#f97316' }],
        ];
        for (const [keys, val] of MAP) {
            if (keys.some((k) => n.includes(k))) return val;
        }
        return { icon: '📅', bg: '#ede9fd', color: '#5b5bff' };
    }

    get leaveV2TypePresets() {
        return [
            'Casual Leave', 'Sick Leave', 'Earned Leave', 'Maternity Leave', 'Paternity Leave',
            'Comp Off', 'Loss Of Pay', 'Work From Home', 'ON Duty Leave', 'Event Leave',
            'Office Staff Leave', 'Custom type...',
        ];
    }

    _blankLeaveV2RuleForm() {
        return {
            name: '', leaveTypePreset: '', customTypeName: '',
            shortName: '', description: '',
            leavesAllowed: '0', weekendsCountAsLeave: false, holidaysBetweenLeave: false,
            accrualBasis: true, presentDayBasis: false, accrualFrequency: 'Monthly', accrualPeriod: 'Start',
            carryForwardEnabled: false, leaveEncashEnabled: false,
            allRemainingLeaves: false, maxLeavesCarryForward: '0', maxLeavesEncashable: '0',
            allowedUnderProbation: false, allowedUnderNotice: false,
            maxLeavesAllowedInMonth: '0', continuousLeavesAllowed: '0',
            negativeLeavesAllowed: false,
            futureDatedLeavesAllowed: false, futureDatedLeavesAllowedAfter: '0',
            backdatedLeavesAllowed: false, backdatedLeavesAllowedUpTo: '0',
            applyLeavesForNextYearTill: '',
        };
    }

    openLeaveV2NewRule() {
        const s = this.state.leaveV2Rules;
        s.editMode = 'create';
        s.editRuleId = null;
        s.editForm = this._blankLeaveV2RuleForm();
        s.editError = '';
        s.showEditModal = true;
    }

    openLeaveV2EditRule(rule) {
        const s = this.state.leaveV2Rules;
        s.editMode = 'edit';
        s.editRuleId = rule.id;
        const isPreset = this.leaveV2TypePresets.slice(0, -1).includes(rule.name);
        s.editForm = {
            name: rule.name,
            leaveTypePreset: isPreset ? rule.name : (rule.name ? 'Custom type...' : ''),
            customTypeName: isPreset ? '' : rule.name,
            shortName: rule.shortName,
            description: rule.description,
            leavesAllowed: rule.leavesAllowed,
            weekendsCountAsLeave: rule.weekendsCountAsLeave,
            holidaysBetweenLeave: rule.holidaysBetweenLeave,
            accrualBasis: rule.accrualBasis,
            presentDayBasis: rule.presentDayBasis,
            accrualFrequency: rule.accrualFrequency,
            accrualPeriod: rule.accrualPeriod,
            carryForwardEnabled: rule.carryForwardEnabled,
            leaveEncashEnabled: rule.leaveEncashEnabled,
            allRemainingLeaves: rule.allRemainingLeaves,
            maxLeavesCarryForward: rule.maxLeavesCarryForward || '0',
            maxLeavesEncashable: rule.maxLeavesEncashable || '0',
            allowedUnderProbation: rule.allowedUnderProbation,
            allowedUnderNotice: rule.allowedUnderNotice,
            maxLeavesAllowedInMonth: rule.maxLeavesAllowedInMonth,
            continuousLeavesAllowed: rule.continuousLeavesAllowed,
            negativeLeavesAllowed: rule.negativeLeavesAllowed,
            futureDatedLeavesAllowed: rule.futureDatedLeavesAllowed,
            futureDatedLeavesAllowedAfter: rule.futureDatedLeavesAllowedAfter,
            backdatedLeavesAllowed: rule.backdatedLeavesAllowed,
            backdatedLeavesAllowedUpTo: rule.backdatedLeavesAllowedUpTo,
            applyLeavesForNextYearTill: rule.applyLeavesForNextYearTill,
        };
        s.editError = '';
        s.showEditModal = true;
    }

    closeLeaveV2EditModal() {
        this.state.leaveV2Rules.showEditModal = false;
    }

    onLeaveV2EditField(field, value) {
        this.state.leaveV2Rules.editForm[field] = value;
    }

    toggleLeaveV2EditBool(field) {
        const f = this.state.leaveV2Rules.editForm;
        f[field] = !f[field];
    }

    onLeaveV2LeaveTypeSelect(value) {
        const f = this.state.leaveV2Rules.editForm;
        f.leaveTypePreset = value;
        if (value === 'Custom type...') {
            f.customTypeName = '';
        } else {
            f.name = value;
            f.customTypeName = '';
        }
    }

    onLeaveV2CustomTypeName(value) {
        const f = this.state.leaveV2Rules.editForm;
        f.customTypeName = value;
        f.name = value;
    }

    async saveLeaveV2EditRule() {
        const s = this.state.leaveV2Rules;
        const f = s.editForm;
        if (!f.name || !f.name.trim()) {
            s.editError = 'Please enter a leave name.';
            return;
        }
        s.editSaving = true;
        const vals = {
            name: f.name,
            short_name: f.shortName,
            description: f.description,
            leaves_allowed: f.leavesAllowed,
            weekends_count_as_leave: f.weekendsCountAsLeave,
            holidays_between_leave: f.holidaysBetweenLeave,
            accrual_basis: f.accrualBasis,
            present_day_basis: f.presentDayBasis,
            accrual_frequency: f.accrualFrequency,
            accrual_period: f.accrualPeriod,
            carry_forward_enabled: f.carryForwardEnabled,
            leave_encash_enabled: f.leaveEncashEnabled,
            all_remaining_leaves: f.allRemainingLeaves,
            max_leaves_carry_forward: f.maxLeavesCarryForward,
            max_leaves_encashable: f.maxLeavesEncashable,
            allowed_under_probation: f.allowedUnderProbation,
            allowed_under_notice: f.allowedUnderNotice,
            max_leaves_allowed_in_month: f.maxLeavesAllowedInMonth,
            continuous_leaves_allowed: f.continuousLeavesAllowed,
            negative_leaves_allowed: f.negativeLeavesAllowed,
            future_dated_leaves_allowed: f.futureDatedLeavesAllowed,
            future_dated_leaves_allowed_after: f.futureDatedLeavesAllowedAfter,
            backdated_leaves_allowed: f.backdatedLeavesAllowed,
            backdated_leaves_allowed_up_to: f.backdatedLeavesAllowedUpTo,
            apply_leaves_for_next_year_till: f.applyLeavesForNextYearTill || false,
        };
        try {
            let ruleId = s.editRuleId;
            if (s.editMode === 'create') {
                const createRes = await this.rpc('/kredily/leave/rules/create', {});
                if (!createRes.success) {
                    s.editError = 'Failed to create rule.';
                    s.editSaving = false;
                    return;
                }
                ruleId = createRes.rule.id;
            }
            const res = await this.rpc('/kredily/leave/rules/update', { rule_id: ruleId, vals });
            if (res.success) {
                if (s.editMode === 'create') {
                    s.list.push(res.rule);
                } else {
                    const idx = s.list.findIndex((r) => r.id === ruleId);
                    if (idx !== -1) s.list[idx] = res.rule;
                }
                s.showEditModal = false;
            } else {
                s.editError = res.error || 'Failed to save.';
            }
        } catch (e) {
            s.editError = 'Failed to save.';
            console.error('Leave 2.0 update rule error:', e);
        } finally {
            s.editSaving = false;
        }
    }

    onLeaveV2AssignEffectiveDate(value) {
        this.state.leaveV2Rules.assignEffectiveDate = value;
    }

    async openLeaveV2AssignModal(rule) {
        const s = this.state.leaveV2Rules;
        s.assignRuleId = rule.id;
        s.assignRuleName = rule.name;
        s.assignEffectiveDate = new Date().toISOString().slice(0, 10);
        s.assignSearch = '';
        s.assignSortBy = 'id';
        s.assignSortDir = 'asc';
        s.assignPage = 1;
        s.assignPerPage = 50;
        s.assignTotal = 0;
        s.assignPages = 1;
        s.assignSelectedIds = [...(rule.assignedEmployeeIds || [])];
        s.assignRuleCounts = {};
        s.assignFilters = { department: [], location: [], grade: [] };
        s.showAssignFilterMenu = null;
        s.showAssignModal = true;
        if (!s.assignFiltersLoaded) {
            this.loadLeaveV2AssignFilterOptions();
        }
        await this.loadLeaveV2AssignRows();
    }

    closeLeaveV2AssignModal() {
        this.state.leaveV2Rules.showAssignModal = false;
    }

    async loadLeaveV2AssignFilterOptions() {
        const s = this.state.leaveV2Rules;
        try {
            const res = await this.rpc('/kredily/directory/filters', {});
            s.assignFilterOptions = {
                departments: res.departments || [],
                locations: res.locations || [],
                grades: res.grades || [],
            };
            s.assignFiltersLoaded = true;
        } catch (e) {
            console.error('Leave 2.0 assign filter options error:', e);
        }
    }

    async loadLeaveV2AssignRows(page) {
        const s = this.state.leaveV2Rules;
        s.assignLoading = true;
        try {
            const sortMap = { id: 'id', name: 'name', department: 'department' };
            const res = await this.rpc('/kredily/directory/data', {
                search: s.assignSearch,
                filters: {
                    department: s.assignFilters.department,
                    location: s.assignFilters.location,
                    grade: s.assignFilters.grade,
                },
                page: page || s.assignPage,
                per_page: s.assignPerPage,
                sort_by: sortMap[s.assignSortBy] || 'name',
                sort_dir: s.assignSortDir,
            });
            s.assignRows = res.rows || [];
            s.assignTotal = res.total || 0;
            s.assignPage = res.page || 1;
            s.assignPages = Math.max(1, Math.ceil(s.assignTotal / s.assignPerPage));
            if (['grade', 'location', 'rulesApplied'].includes(s.assignSortBy)) {
                this._sortLeaveV2AssignRowsClientSide();
            }
            await this._loadLeaveV2AssignRuleCounts();
        } catch (e) {
            console.error('Leave 2.0 assign rows load error:', e);
        } finally {
            s.assignLoading = false;
        }
    }

    async _loadLeaveV2AssignRuleCounts() {
        const s = this.state.leaveV2Rules;
        const ids = s.assignRows.map((r) => r.id);
        if (!ids.length) return;
        try {
            const counts = await this.rpc('/kredily/leave/rules/employee_counts', { employee_ids: ids });
            s.assignRuleCounts = { ...s.assignRuleCounts, ...counts };
        } catch (e) {
            console.error('Leave 2.0 assign rule counts error:', e);
        }
    }

    _sortLeaveV2AssignRowsClientSide() {
        const s = this.state.leaveV2Rules;
        const field = s.assignSortBy;
        const dir = s.assignSortDir === 'desc' ? -1 : 1;
        const val = (r) => (field === 'rulesApplied' ? (s.assignRuleCounts[r.id] || 0) : (r[field] || ''));
        s.assignRows = [...s.assignRows].sort((a, b) => {
            const va = val(a), vb = val(b);
            return va < vb ? -1 * dir : va > vb ? 1 * dir : 0;
        });
    }

    onLeaveV2AssignSearch(ev) {
        this.state.leaveV2Rules.assignSearch = ev.target.value;
        this.loadLeaveV2AssignRows(1);
    }

    setLeaveV2AssignSort(field) {
        const s = this.state.leaveV2Rules;
        if (s.assignSortBy === field) {
            s.assignSortDir = s.assignSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            s.assignSortBy = field;
            s.assignSortDir = 'asc';
        }
        if (['grade', 'location', 'rulesApplied'].includes(field)) {
            this._sortLeaveV2AssignRowsClientSide();
        } else {
            this.loadLeaveV2AssignRows(1);
        }
    }

    leaveV2AssignGoPage(p) {
        if (p < 1 || p > this.state.leaveV2Rules.assignPages) return;
        this.loadLeaveV2AssignRows(p);
    }

    get leaveV2AssignPageNumbers() {
        const total = this.state.leaveV2Rules.assignPages;
        const cur = this.state.leaveV2Rules.assignPage;
        const start = Math.max(1, Math.min(cur - 2, total - 4));
        const end = Math.min(total, start + 4);
        return Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => start + i);
    }

    setLeaveV2AssignPerPage(n) {
        this.state.leaveV2Rules.assignPerPage = n;
        this.state.leaveV2Rules.showPerPageMenuAssign = false;
        this.loadLeaveV2AssignRows(1);
    }

    toggleLeaveV2AssignPerPageMenu(ev) {
        ev.stopPropagation();
        const s = this.state.leaveV2Rules;
        s.showPerPageMenuAssign = !s.showPerPageMenuAssign;
        s.showAssignFilterMenu = null;
    }

    toggleLeaveV2AssignFilterMenu(col, ev) {
        ev.stopPropagation();
        const s = this.state.leaveV2Rules;
        s.showAssignFilterMenu = s.showAssignFilterMenu === col ? null : col;
        s.showPerPageMenuAssign = false;
    }

    setLeaveV2AssignFilterTab(col) {
        this.state.leaveV2Rules.showAssignFilterMenu = col;
    }

    toggleLeaveV2AssignFilterValue(col, id) {
        const s = this.state.leaveV2Rules;
        const arr = s.assignFilters[col];
        const idx = arr.indexOf(id);
        if (idx === -1) arr.push(id); else arr.splice(idx, 1);
        this.loadLeaveV2AssignRows(1);
    }

    isLeaveV2AssignFilterActive(col, id) {
        return this.state.leaveV2Rules.assignFilters[col].includes(id);
    }

    toggleLeaveV2AssignEmployee(id) {
        const ids = this.state.leaveV2Rules.assignSelectedIds;
        const idx = ids.indexOf(id);
        if (idx === -1) ids.push(id); else ids.splice(idx, 1);
    }

    isLeaveV2AssignSelected(id) {
        return this.state.leaveV2Rules.assignSelectedIds.includes(id);
    }

    toggleAllLeaveV2AssignPage(ev) {
        const s = this.state.leaveV2Rules;
        const pageIds = s.assignRows.map((r) => r.id);
        if (ev.target.checked) {
            s.assignSelectedIds = [...new Set([...s.assignSelectedIds, ...pageIds])];
        } else {
            s.assignSelectedIds = s.assignSelectedIds.filter((id) => !pageIds.includes(id));
        }
    }

    get leaveV2AssignPageAllSelected() {
        const s = this.state.leaveV2Rules;
        return s.assignRows.length > 0 && s.assignRows.every((r) => s.assignSelectedIds.includes(r.id));
    }

    async selectAllLeaveV2Assign() {
        const s = this.state.leaveV2Rules;
        try {
            const res = await this.rpc('/kredily/directory/data', {
                search: s.assignSearch,
                filters: {
                    department: s.assignFilters.department,
                    location: s.assignFilters.location,
                    grade: s.assignFilters.grade,
                },
                page: 1, per_page: Math.max(1, s.assignTotal), sort_by: 'name', sort_dir: 'asc',
            });
            s.assignSelectedIds = (res.rows || []).map((r) => r.id);
        } catch (e) {
            console.error('Leave 2.0 select-all error:', e);
        }
    }

    clearLeaveV2AssignSelection() {
        this.state.leaveV2Rules.assignSelectedIds = [];
    }

    exportLeaveV2AssignRows() {
        const s = this.state.leaveV2Rules;
        if (!s.assignRows.length) return;
        const header = ['ID', 'Employee', 'Department', 'Grade', 'Location', 'Rules Applied'];
        const rows = s.assignRows.map((r) => [
            r.emp_code || r.id, r.name, r.department, r.grade, r.location, s.assignRuleCounts[r.id] || 0,
        ]);
        const esc = (c) => `"${String(c ?? '').replace(/"/g, '""')}"`;
        const csv = [header, ...rows].map((row) => row.map(esc).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'leave_rule_assignment.csv'; a.click();
        URL.revokeObjectURL(url);
    }

    async saveLeaveV2Assign() {
        const s = this.state.leaveV2Rules;
        if (!s.assignSelectedIds.length) return;
        s.assignSaving = true;
        try {
            const res = await this.rpc('/kredily/leave/rules/assign', {
                rule_id: s.assignRuleId,
                employee_ids: s.assignSelectedIds,
                effective_date: s.assignEffectiveDate,
            });
            if (res.success) {
                const idx = s.list.findIndex((r) => r.id === s.assignRuleId);
                if (idx !== -1) s.list[idx] = res.rule;
                s.showAssignModal = false;
            }
        } catch (e) {
            console.error('Leave 2.0 assign save error:', e);
        } finally {
            s.assignSaving = false;
        }
    }

    get leaveTypeDonut() {
        const rows = this.state.leaveHub.data.leave_type_distribution || [];
        const colors = ['#5b5bff', '#7c4dff', '#22c55e', '#eab308', '#ef4444', '#0ea5e9'];
        return this._fixedOrderDonut(rows.map((r, i) => ({ name: r.name, count: r.count, color: colors[i % colors.length] })));
    }

    get leaveMonthlyVolumeMax() {
        const rows = this.state.leaveHub.data.monthly_volume || [];
        return Math.max(1, ...rows.map((r) => r.count || 0));
    }

    get leaveDeptMax() {
        const rows = this.state.leaveHub.data.dept_breakdown || [];
        return Math.max(1, ...rows.map((r) => r.count || 0));
    }

    attCCAvatarGradient(index) {
        const pairs = [
            ['#5b5bff', '#4a4ae8'], ['#22c55e', '#16a34a'], ['#3b82f6', '#2563eb'],
            ['#f97316', '#ea580c'], ['#ec4899', '#db2777'], ['#14b8a6', '#0d9488'],
            ['#8b5cf6', '#7c3aed'],
        ];
        const [a, b] = pairs[index % pairs.length];
        return `linear-gradient(135deg, ${a}, ${b})`;
    }

    attCCStatusDotColor(status) {
        return { Present: '#22c55e', Late: '#f59e0b', Absent: '#ef4444', 'On Leave': '#4a4ae8', WFH: '#3b82f6' }[status] || '#ef4444';
    }

    get attCCUpdatedLabel() {
        void this.state.attCC.tick;
        if (!this.state.attCC.loadedAt) return 'JUST NOW';
        const secs = Math.max(0, Math.floor((Date.now() - this.state.attCC.loadedAt) / 1000));
        if (secs < 10) return 'JUST NOW';
        if (secs < 60) return `${secs}S AGO`;
        const mins = Math.floor(secs / 60);
        if (mins < 60) return `${mins}M AGO`;
        const hours = Math.floor(mins / 60);
        return `${hours}H AGO`;
    }

    toggleAttQuickMenu() {
        this.state.attQuickMenuOpen = !this.state.attQuickMenuOpen;
    }

    attQuickGo(tab) {
        this.state.attQuickMenuOpen = false;
        this.setAttCCTab(tab);
    }

    _attQuickToast(msg) {
        this.state.attQuickToast = msg;
        clearTimeout(this._attQuickToastTimer);
        this._attQuickToastTimer = setTimeout(() => { this.state.attQuickToast = ''; }, 3500);
    }

    async exportAttTodayReport() {
        this.state.attQuickMenuOpen = false;
        try {
            const res = await this.rpc('/kredily/attendance/logs_daily', { page: 1, per_page: 100000 });
            const rows = (res && res.rows) || [];
            const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
            const lines = [['Code', 'Name', 'Department', 'In Time', 'Out Time', 'Work Hours', 'Status'].map(esc).join(',')];
            rows.forEach((r) => lines.push([r.code, r.name, r.department, r.in_time, r.out_time, r.work_hours, r.status].map(esc).join(',')));
            const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'attendance_' + ((res && res.date_label) || 'today') + '.csv';
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            this._attQuickToast('Report exported (' + rows.length + ' employees)');
        } catch (e) {
            console.error('Attendance export error:', e);
            this._attQuickToast('Export failed');
        }
    }

    async sendAttReminder() {
        if (this.state.attReminderSending) return;
        this.state.attReminderSending = true;
        try {
            const res = await this.rpc('/kredily/attendance/send_reminder', {});
            this.state.attQuickMenuOpen = false;
            this._attQuickToast(res && res.count ? 'Reminder sent to ' + res.count + ' employee(s)' : 'Everyone has already checked in');
        } catch (e) {
            console.error('Attendance reminder error:', e);
            this._attQuickToast('Could not send reminder');
        } finally {
            this.state.attReminderSending = false;
        }
    }

    // Click-to-sort for the Run Payroll > Attendance / Leave / Overtime tables: none -> asc -> desc -> none.
    sortP2(table, key) {
        const cur = this.state.p2Sort[table];
        if (cur.key !== key) {
            cur.key = key;
            cur.dir = 'asc';
        } else if (cur.dir === 'asc') {
            cur.dir = 'desc';
        } else {
            cur.key = '';
            cur.dir = '';
        }
    }

    sortIcon(table, key) {
        const cur = this.state.p2Sort[table];
        if (cur.key !== key) return '\u21C5';
        return cur.dir === 'asc' ? '\u25B2' : '\u25BC';
    }

    _sortRows(rows, table) {
        const { key, dir } = this.state.p2Sort[table];
        if (!key || !dir) return rows;
        const num = (v) => (typeof v === 'number' ? v : (/^-?\d+(\.\d+)?$/.test(String(v).trim()) ? parseFloat(v) : NaN));
        const factor = dir === 'asc' ? 1 : -1;
        return [...rows].sort((x, y) => {
            const a = x[key] == null ? '' : x[key];
            const b = y[key] == null ? '' : y[key];
            const na = num(a), nb = num(b);
            if (!isNaN(na) && !isNaN(nb)) return (na - nb) * factor;
            return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' }) * factor;
        });
    }

    get attSortedList() { return this._sortRows(this.state.attList, 'att'); }
    get leaveSortedList() { return this._sortRows(this.state.leaveList, 'leave'); }
    get otSortedList() { return this._sortRows(this.state.otList, 'ot'); }

    async loadAttCommandCenter() {
        this.state.attCC.loading = true;
        try {
            const res = await this.rpc('/kredily/attendance/command_center', {
                search: this.state.attCC.search, status_filter: this.state.attCC.statusFilter,
            });
            if (res && !res.error) this.state.attCC.data = res;
            this.state.attCC.loaded = true;
            this.state.attCC.loadedAt = Date.now();
        } catch (e) {
            console.error('Command center load error:', e);
        } finally {
            this.state.attCC.loading = false;
        }
    }

    onAttCCSearch(ev) {
        this.state.attCC.search = ev.target.value;
        this.loadAttCommandCenter();
    }

    onAttCCStatusFilter(ev) {
        this.state.attCC.statusFilter = ev.target.value;
        this.loadAttCommandCenter();
    }

    setAttCCTab(tab) {
        this.state.attCCTab = tab;
        if (tab === 'logs' && !this.state.attCCLogs.loaded && !this.state.attCCLogs.loading) {
            this.loadAttCCLogsDaily();
        }
        if (tab === 'approvals' && !this.state.attCCApprovals.loaded && !this.state.attCCApprovals.loading) {
            this.loadAttCCApprovals();
        }
        if (tab === 'rules' && this.state.attRules.groups.length === 0 && !this.state.attRules.rulesLoading) {
            this.loadAttendanceRules();
        }
        if (tab === 'analytics' && !this.state.attCCAnalytics.loaded && !this.state.attCCAnalytics.loading) {
            this.loadAttCCAnalytics();
        }
        if (tab === 'devices' && !this.state.attCCDevices.loaded && !this.state.attCCDevices.loading) {
            this.loadAttCCDevices();
        }
        if (tab === 'settings') {
            this.loadAttSettings();
        }
    }

    async loadAttCCAnalytics() {
        this.state.attCCAnalytics.loading = true;
        try {
            this.state.attCCAnalytics.data = await this.rpc('/kredily/attendance/analytics', {});
            this.state.attCCAnalytics.loaded = true;
        } catch (e) {
            console.error('Analytics load error:', e);
        } finally {
            this.state.attCCAnalytics.loading = false;
        }
    }

    get attCCPresenceTrendPath() {
        const data = (this.state.attCCAnalytics.data && this.state.attCCAnalytics.data.presence_trend) || [];
        if (!data.length) return '';
        const stepX = data.length > 1 ? 320 / (data.length - 1) : 0;
        const maxPct = Math.max(...data.map((d) => d.pct), 1);
        return data.map((d, i) => {
            const x = i * stepX;
            const y = 120 - (d.pct / maxPct) * 100;
            return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
        }).join(' ');
    }

    get attCCPresenceTrendAreaPath() {
        const line = this.attCCPresenceTrendPath;
        return line ? `${line} L320,130 L0,130 Z` : '';
    }

    get attCCPresenceTrendLabels() {
        const data = (this.state.attCCAnalytics.data && this.state.attCCAnalytics.data.presence_trend) || [];
        if (!data.length) return [];
        const first = data[0], mid = data[Math.floor(data.length / 2)], last = data[data.length - 1];
        return [first.date, mid.date, last.date];
    }

    attCCDeptGradient(index) {
        const stops = [
            ['rgb(34, 197, 94)', 'rgb(22, 163, 74)'],
            ['rgb(34, 197, 94)', 'rgb(13, 148, 136)'],
            ['rgb(91, 91, 255)', 'rgb(34, 197, 94)'],
            ['rgb(91, 91, 255)', 'rgb(138, 77, 255)'],
            ['rgb(138, 77, 255)', 'rgb(91, 91, 255)'],
            ['rgb(245, 158, 11)', 'rgb(138, 77, 255)'],
            ['rgb(249, 115, 22)', 'rgb(245, 158, 11)'],
        ];
        const [from, to] = stops[index % stops.length];
        return `linear-gradient(90deg, ${from}, ${to})`;
    }

    attCCDeptColor(index) {
        const colors = ['#22c55e', '#0ea5a5', '#3b82f6', '#5b5bff', '#4a4ae8', '#f59e0b', '#f97316'];
        return colors[index % colors.length];
    }

    setAttCCDevicesSubTab(tab) {
        this.state.attCCDevices.subTab = tab;
        if (tab === 'logs' && !this.state.attCCDevices.logsRows.length && !this.state.attCCDevices.logsLoading) {
            this.loadAttCCBiometricLogs();
        }
    }

    async loadAttCCDevices() {
        this.state.attCCDevices.loading = true;
        try {
            const res = await this.rpc('/kredily/attendance/devices/list', {});
            this.state.attCCDevices.devices = res.devices || [];
            this.state.attCCDevices.loaded = true;
        } catch (e) {
            console.error('Devices load error:', e);
        } finally {
            this.state.attCCDevices.loading = false;
        }
    }

    async onAddDevice() {
        const name = prompt('Device name:');
        if (!name) return;
        const serial = prompt('Serial number:');
        if (!serial) return;
        const res = await this.rpc('/kredily/attendance/devices/add', { name, serial_number: serial });
        if (res.success) {
            this.state.attCCDevices.devices.push(res.device);
        } else {
            alert(res.error || 'Failed to add device.');
        }
    }

    openAttCCDevice(id) {
        // Opens the full device form (configuration, employee sync, commands) as a popup over the dashboard.
        this.action.doAction({
            type: 'ir.actions.act_window', name: 'Biometric Device', res_model: 'zk.device', res_id: id,
            views: [[false, 'form']], target: 'new',
            context: { dialog_size: 'extra-large' },
        }, { onClose: () => { this.state.attCCDevices.loaded = false; this.loadAttCCDevices(); } });
    }

    async deleteAttCCDevice(id) {
        if (!confirm('Delete this device?')) return;
        await this.rpc('/kredily/attendance/devices/delete', { device_id: id });
        this.state.attCCDevices.devices = this.state.attCCDevices.devices.filter((d) => d.id !== id);
    }

    async loadAttCCBiometricLogs() {
        this.state.attCCDevices.logsLoading = true;
        try {
            const res = await this.rpc('/kredily/attendance/biometric_logs', { date: this.state.attCCDevices.logsDate });
            this.state.attCCDevices.logsRows = res.rows || [];
            this.state.attCCDevices.logsDateLabel = res.date_label || '';
            this.state.attCCDevices.logsPage = 1;
        } catch (e) {
            console.error('Biometric logs load error:', e);
        } finally {
            this.state.attCCDevices.logsLoading = false;
        }
    }

    get devLogsFiltered() {
        const d = this.state.attCCDevices;
        const f = d.logsFilters;
        const serial = f.serial.trim().toLowerCase();
        const date = f.date.trim().toLowerCase();
        const rows = d.logsRows.filter((r) => (
            (!serial || (r.serial_number || '').toLowerCase().includes(serial))
            && (!date || (r.log_date || '').toLowerCase().includes(date))
            && (!f.status || r.raw_status === f.status)
        ));
        if (d.logsSortBy) {
            const dir = d.logsSortDir === 'desc' ? -1 : 1;
            const key = (r) => (d.logsSortBy === 'punches' ? r.total_punches : `${r.log_date_iso} ${r.attempt_iso}`);
            rows.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0) * dir);
        }
        return rows;
    }

    get devLogsTotalPages() {
        const d = this.state.attCCDevices;
        return Math.max(1, Math.ceil(this.devLogsFiltered.length / d.logsPerPage));
    }

    get devLogsPageRows() {
        const d = this.state.attCCDevices;
        const start = (d.logsPage - 1) * d.logsPerPage;
        return this.devLogsFiltered.slice(start, start + d.logsPerPage);
    }

    get devLogsPageNumbers() {
        const pages = [];
        for (let i = 1; i <= this.devLogsTotalPages; i++) pages.push(i);
        return pages;
    }

    setDevLogsPage(p) {
        if (p >= 1 && p <= this.devLogsTotalPages) this.state.attCCDevices.logsPage = p;
    }

    onDevLogsPerPage(ev) {
        const d = this.state.attCCDevices;
        d.logsPerPage = parseInt(ev.target.value, 10) || 10;
        d.logsPage = 1;
    }

    setDevLogsSort(field) {
        const d = this.state.attCCDevices;
        if (d.logsSortBy === field) {
            d.logsSortDir = d.logsSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            d.logsSortBy = field;
            d.logsSortDir = 'asc';
        }
    }

    toggleDevLogsFilter(col) {
        const d = this.state.attCCDevices;
        d.logsFilterOpen = d.logsFilterOpen === col ? '' : col;
    }

    closeDevLogsFilter() {
        this.state.attCCDevices.logsFilterOpen = '';
    }

    onDevLogsFilterInput(ev) {
        const d = this.state.attCCDevices;
        d.logsFilters[ev.target.dataset.field] = ev.target.value;
        d.logsPage = 1;
    }

    clearDevLogsFilter(col) {
        const d = this.state.attCCDevices;
        d.logsFilters[col] = '';
        d.logsFilterOpen = '';
        d.logsPage = 1;
    }

    onAttCCDevicesLogsDateChange(ev) {
        this.state.attCCDevices.logsDate = ev.target.value;
        this.loadAttCCBiometricLogs();
    }

    shiftAttCCDevicesLogsDate(delta) {
        const d = new Date(`${this.state.attCCDevices.logsDate}T00:00:00`);
        d.setDate(d.getDate() + delta);
        this.state.attCCDevices.logsDate = d.toISOString().slice(0, 10);
        this.loadAttCCBiometricLogs();
    }

    setAttCCRulesTab(tab) {
        this.state.attRules.ccTab = tab;
        if (tab === 'assigned') this.loadRuleAssigned();
    }

    async loadRuleAssigned() {
        const id = this.state.attRules.selectedGroupId;
        if (!id) return;
        this.state.attRules.assignedLoading = true;
        try {
            const res = await this.rpc('/kredily/attendance/rules/assigned', { rule_id: id });
            this.state.attRules.assigned = res.employees || [];
        } catch (e) {
            console.error('Assigned employees load error:', e);
        }
        this.state.attRules.assignedLoading = false;
    }

    async unassignRuleEmployee(empId) {
        try {
            await this.rpc('/kredily/attendance/rules/unassign', { employee_id: empId });
            await this.loadAttendanceRules();
            await this.loadRuleAssigned();
        } catch (e) {
            console.error('Unassign error:', e);
        }
    }

    get ruleFooterCanSave() {
        return ['verification', 'behavior', 'penalties'].includes(this.state.attRules.ccTab);
    }

    get attCCRulesFiltered() {
        const q = (this.state.attRules.ccSearch || '').toLowerCase().trim();
        if (!q) return this.state.attRules.groups;
        return this.state.attRules.groups.filter((g) => (g.name || '').toLowerCase().includes(q));
    }

    get ruleSelectedEmployeeCount() {
        const grp = this.state.attRules.groups.find((g) => g.id === this.state.attRules.selectedGroupId);
        return grp ? (grp.employeeCount || 0) : 0;
    }

    get ruleFullDayMinutes() {
        return this._hoursStrToMinutes(this.state.attRules.fullDayHours);
    }

    get ruleHalfDayMinutes() {
        return this._hoursStrToMinutes(this.state.attRules.halfDayHours);
    }

    _hoursStrToMinutes(str) {
        const m = /^(\d{1,3}):(\d{2})$/.exec((str || '').trim());
        if (!m) return 0;
        return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    }

    _minutesToHoursStr(mins) {
        const total = Math.max(0, parseInt(mins, 10) || 0);
        const h = Math.floor(total / 60);
        const m = total % 60;
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }

    // <input type="time"> works in 24h "HH:MM"; the rule stores "hh:mm AM/PM".
    _clockTo24(value) {
        const m = /^(\d{1,2}):(\d{2})\s*([AP]M)?$/i.exec((value || '').trim());
        if (!m) return '';
        let h = parseInt(m[1], 10) % 12;
        if (m[3] && m[3].toUpperCase() === 'PM') h += 12;
        if (!m[3]) h = parseInt(m[1], 10);
        return `${String(h).padStart(2, '0')}:${m[2]}`;
    }

    _clock24ToRuleTime(value) {
        const m = /^(\d{1,2}):(\d{2})$/.exec((value || '').trim());
        if (!m) return null;
        const h = parseInt(m[1], 10);
        const meridiem = h >= 12 ? 'PM' : 'AM';
        const h12 = h % 12 || 12;
        return `${String(h12).padStart(2, '0')}:${m[2]} ${meridiem}`;
    }

    get ruleInTime24() {
        return this._clockTo24(this.state.attRules.inTime);
    }

    get ruleOutTime24() {
        return this._clockTo24(this.state.attRules.outTime);
    }

    onRuleClockChange(ev) {
        const value = this._clock24ToRuleTime(ev.target.value);
        if (value) this.updateGeneralField(ev.target.dataset.field, value);
    }

    ruleFieldMinutes(field) {
        return this._hoursStrToMinutes(this.state.attRules[field]);
    }

    onRuleMinutesChange(ev) {
        this.updateGeneralField(ev.target.dataset.field, this._minutesToHoursStr(ev.target.value));
    }

    onFullDayMinutesChange(ev) {
        this.updateGeneralField('fullDayHours', this._minutesToHoursStr(ev.target.value));
    }

    onHalfDayMinutesChange(ev) {
        this.updateGeneralField('halfDayHours', this._minutesToHoursStr(ev.target.value));
    }

    async duplicateAttRule() {
        if (!this.state.attRules.selectedGroupId) return;
        const res = await this.rpc('/kredily/attendance/rules/duplicate', { rule_id: this.state.attRules.selectedGroupId });
        if (res.success) {
            this.state.attRules.groups.push({
                id: res.rule.id, name: res.rule.name, employeeCount: res.rule.employee_count, isDefault: res.rule.is_default,
            });
            await this.selectRuleGroup(res.rule.id);
        } else {
            alert(res.error || 'Failed to duplicate rule.');
        }
    }

    async openRuleAssignModal() {
        if (!this.state.attRules.selectedGroupId) return;
        const m = this.state.attRules.assignModal;
        m.open = true;
        m.search = '';
        m.department = '';
        m.grade = '';
        m.location = '';
        m.sortBy = 'id';
        m.sortDir = 'asc';
        m.page = 1;
        m.selectedIds = [];
        m.effectiveDate = new Date().toISOString().slice(0, 10);
        m.loading = true;
        try {
            const [data, filters] = await Promise.all([
                this.rpc('/kredily/directory/data', {
                    search: '', filters: {}, page: 1, per_page: 5000, sort_by: 'name', sort_dir: 'asc',
                }),
                this.rpc('/kredily/directory/filters', {}),
            ]);
            m.rows = (data && data.rows) || [];
            m.departments = (filters.departments || []).map((d) => d.name);
            m.grades = (filters.grades || []).map((g) => g.name);
            m.locations = (filters.locations || []).map((l) => l.name);
        } catch (e) {
            console.error('Assign rule employee load error:', e);
            m.rows = [];
        } finally {
            m.loading = false;
        }
    }

    closeRuleAssignModal() {
        this.state.attRules.assignModal.open = false;
    }

    onRuleAssignSearch(ev) {
        this.state.attRules.assignModal.search = ev.target.value;
        this.state.attRules.assignModal.page = 1;
    }

    onRuleAssignFilter(ev) {
        this.state.attRules.assignModal[ev.target.dataset.field] = ev.target.value;
        this.state.attRules.assignModal.page = 1;
    }

    get ruleAssignTotalPages() {
        const m = this.state.attRules.assignModal;
        return Math.max(1, Math.ceil(this.ruleAssignRows.length / m.perPage));
    }

    get ruleAssignPageRows() {
        const m = this.state.attRules.assignModal;
        const start = (m.page - 1) * m.perPage;
        return this.ruleAssignRows.slice(start, start + m.perPage);
    }

    get ruleAssignPageNumbers() {
        const total = this.ruleAssignTotalPages;
        const pages = [];
        for (let i = 1; i <= total; i++) pages.push(i);
        return pages;
    }

    setRuleAssignPage(p) {
        if (p >= 1 && p <= this.ruleAssignTotalPages) this.state.attRules.assignModal.page = p;
    }

    onRuleAssignPerPage(ev) {
        const m = this.state.attRules.assignModal;
        m.perPage = parseInt(ev.target.value, 10) || 50;
        m.page = 1;
    }

    setRuleAssignSort(field) {
        const m = this.state.attRules.assignModal;
        if (m.sortBy === field) {
            m.sortDir = m.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
            m.sortBy = field;
            m.sortDir = 'asc';
        }
    }

    get ruleAssignRows() {
        const m = this.state.attRules.assignModal;
        const q = (m.search || '').trim().toLowerCase();
        const key = { id: 'emp_code', name: 'name', department: 'department', grade: 'grade' }[m.sortBy] || 'name';
        const val = (r) => String((key === 'emp_code' ? (r.emp_code || r.id) : r[key]) || '').toLowerCase();
        const rows = m.rows.filter((r) => (
            (!q || (r.name || '').toLowerCase().includes(q) || String(r.emp_code || r.id).toLowerCase().includes(q))
            && (!m.department || r.department === m.department)
            && (!m.grade || r.grade === m.grade)
            && (!m.location || r.location === m.location)
        ));
        rows.sort((a, b) => {
            const x = val(a);
            const y = val(b);
            return (x < y ? -1 : x > y ? 1 : 0) * (m.sortDir === 'desc' ? -1 : 1);
        });
        return rows;
    }

    get ruleAssignAllSelected() {
        const rows = this.ruleAssignPageRows;
        const sel = this.state.attRules.assignModal.selectedIds;
        return rows.length > 0 && rows.every((r) => sel.includes(r.id));
    }

    toggleRuleAssignSelect(id) {
        const m = this.state.attRules.assignModal;
        const idx = m.selectedIds.indexOf(id);
        if (idx === -1) m.selectedIds.push(id); else m.selectedIds.splice(idx, 1);
    }

    selectAllRuleAssignFiltered() {
        const m = this.state.attRules.assignModal;
        m.selectedIds = [...new Set([...m.selectedIds, ...this.ruleAssignRows.map((r) => r.id)])];
    }

    toggleAllRuleAssign(ev) {
        const m = this.state.attRules.assignModal;
        const ids = this.ruleAssignPageRows.map((r) => r.id);
        m.selectedIds = ev.target.checked
            ? [...new Set([...m.selectedIds, ...ids])]
            : m.selectedIds.filter((id) => !ids.includes(id));
    }

    clearRuleAssignSelection() {
        this.state.attRules.assignModal.selectedIds = [];
    }

    onRuleAssignDateChange(ev) {
        this.state.attRules.assignModal.effectiveDate = ev.target.value;
    }

    async confirmRuleAssign() {
        const m = this.state.attRules.assignModal;
        if (!m.selectedIds.length) {
            alert('Please select at least one employee.');
            return;
        }
        const res = await this.rpc('/kredily/attendance/rules/assign', {
            employee_ids: m.selectedIds, rule_id: this.state.attRules.selectedGroupId, effective_date: m.effectiveDate,
        });
        if (res.success) {
            const grp = this.state.attRules.groups.find((g) => g.id === this.state.attRules.selectedGroupId);
            if (grp) grp.employeeCount = (grp.employeeCount || 0) + res.count;
            m.open = false;
        } else {
            alert(res.error || 'Failed to assign rule.');
        }
    }

    get attCCApprovalsMonthLabel() {
        const d = new Date(this.state.attCCApprovals.year, this.state.attCCApprovals.month - 1, 1);
        return d.toLocaleString('default', { month: 'long', year: 'numeric' });
    }

    async loadAttCCApprovals() {
        this.state.attCCApprovals.loading = true;
        try {
            const res = await this.rpc('/kredily/attendance/regularisation_queue', {
                search: this.state.attCCApprovals.search,
                status: this.state.attCCApprovals.statusTab,
                month: this.state.attCCApprovals.month,
                year: this.state.attCCApprovals.year,
            });
            this.state.attCCApprovals.rows = (res && res.rows) || [];
            this.state.attCCApprovals.total = (res && res.total) || 0;
            this.state.attCCApprovals.selectedIds = [];
            this.state.attCCApprovals.loaded = true;
        } catch (e) {
            console.error('Regularisation queue load error:', e);
        } finally {
            this.state.attCCApprovals.loading = false;
        }
    }

    onAttCCApprovalsSearch(ev) {
        this.state.attCCApprovals.search = ev.target.value;
        this.loadAttCCApprovals();
    }

    setAttCCApprovalsStatusTab(tab) {
        this.state.attCCApprovals.statusTab = tab;
        this.loadAttCCApprovals();
    }

    prevAttCCApprovalsMonth() {
        let { month, year } = this.state.attCCApprovals;
        month -= 1;
        if (month < 1) { month = 12; year -= 1; }
        this.state.attCCApprovals.month = month;
        this.state.attCCApprovals.year = year;
        this.loadAttCCApprovals();
    }

    nextAttCCApprovalsMonth() {
        let { month, year } = this.state.attCCApprovals;
        month += 1;
        if (month > 12) { month = 1; year += 1; }
        this.state.attCCApprovals.month = month;
        this.state.attCCApprovals.year = year;
        this.loadAttCCApprovals();
    }

    resetAttCCApprovalsFilters() {
        const now = new Date();
        Object.assign(this.state.attCCApprovals, {
            search: '', statusTab: 'open', month: now.getMonth() + 1, year: now.getFullYear(), selectedIds: [],
        });
        this.loadAttCCApprovals();
    }

    toggleAttCCApprovalSelect(id) {
        const sel = this.state.attCCApprovals.selectedIds;
        const idx = sel.indexOf(id);
        if (idx === -1) sel.push(id); else sel.splice(idx, 1);
    }

    toggleAttCCApprovalSelectAll(ev) {
        this.state.attCCApprovals.selectedIds = ev.target.checked ? this.state.attCCApprovals.rows.map((r) => r.id) : [];
    }

    async bulkApproveAttCCApprovals() {
        if (!this.state.attCCApprovals.selectedIds.length) return;
        try {
            await this.rpc('/kredily/attendance/regularisation_queue/bulk_approve', {
                ids: this.state.attCCApprovals.selectedIds,
            });
            await this.loadAttCCApprovals();
        } catch (e) {
            console.error('Bulk approve error:', e);
        }
    }

    async approveAttCCApproval(id) {
        try {
            await this.rpc('/kredily/attendance/regularisation_queue/action', { id, action: 'approve' });
            await this.loadAttCCApprovals();
        } catch (e) {
            console.error('Approve error:', e);
        }
    }

    async rejectAttCCApproval(id) {
        try {
            await this.rpc('/kredily/attendance/regularisation_queue/action', { id, action: 'reject' });
            await this.loadAttCCApprovals();
        } catch (e) {
            console.error('Reject error:', e);
        }
    }

    get attLogsFilterCount() {
        const L = this.state.attCCLogs;
        return (L.statusFilter ? 1 : 0) + (L.deptFilter ? 1 : 0) + (L.designationFilter ? 1 : 0) + (L.nameFilter ? 1 : 0);
    }

    get attLogsFilterFields() {
        return [
            { key: 'department', label: 'Department' },
            { key: 'status', label: 'Status' },
            { key: 'designation', label: 'Designation' },
            { key: 'employee', label: 'Employee' },
        ];
    }

    attLogsFilterOptions(field) {
        const L = this.state.attCCLogs;
        if (field === 'department') return L.departments;
        if (field === 'designation') return L.designations;
        if (field === 'status') return ['Present', 'Late', 'Absent', 'Leave'];
        return [];
    }

    _attLogsDraftFromApplied() {
        const L = this.state.attCCLogs;
        const rows = [];
        if (L.deptFilter) rows.push({ field: 'department', value: L.deptFilter });
        if (L.statusFilter) rows.push({ field: 'status', value: L.statusFilter });
        if (L.designationFilter) rows.push({ field: 'designation', value: L.designationFilter });
        if (L.nameFilter) rows.push({ field: 'employee', value: L.nameFilter });
        return rows.length ? rows : [{ field: 'department', value: '' }];
    }

    toggleAttLogsFilter() {
        const L = this.state.attCCLogs;
        L.filterOpen = !L.filterOpen;
        if (L.filterOpen) L.filterDraft = this._attLogsDraftFromApplied();
    }

    addAttLogsFilterRow() {
        const L = this.state.attCCLogs;
        const used = L.filterDraft.map((r) => r.field);
        const next = this.attLogsFilterFields.find((f) => !used.includes(f.key));
        if (!next) return;
        L.filterDraft = [...L.filterDraft, { field: next.key, value: '' }];
    }

    removeAttLogsFilterRow(i) {
        const L = this.state.attCCLogs;
        const rows = L.filterDraft.filter((_, idx) => idx !== i);
        L.filterDraft = rows.length ? rows : [{ field: 'department', value: '' }];
    }

    onAttLogsFilterField(i, ev) {
        const row = this.state.attCCLogs.filterDraft[i];
        row.field = ev.target.value;
        row.value = '';
    }

    onAttLogsFilterValue(i, ev) {
        this.state.attCCLogs.filterDraft[i].value = ev.target.value;
    }

    attLogsFieldAvailable(i, key) {
        const rows = this.state.attCCLogs.filterDraft;
        return rows[i].field === key || !rows.some((r, idx) => idx !== i && r.field === key);
    }

    applyAttLogsFilters() {
        const L = this.state.attCCLogs;
        const val = (f) => {
            const r = L.filterDraft.find((x) => x.field === f && String(x.value || '').trim());
            return r ? String(r.value).trim() : '';
        };
        L.deptFilter = val('department');
        L.statusFilter = val('status');
        L.designationFilter = val('designation');
        L.nameFilter = val('employee');
        L.page = 1;
        L.filterOpen = false;
        this.loadAttCCLogsDaily();
    }

    clearAttLogsFilters() {
        const L = this.state.attCCLogs;
        L.deptFilter = '';
        L.statusFilter = '';
        L.designationFilter = '';
        L.nameFilter = '';
        L.filterDraft = [{ field: 'department', value: '' }];
        L.page = 1;
        this.loadAttCCLogsDaily();
    }

    sortAttLogs(key) {
        const L = this.state.attCCLogs;
        if (L.sortBy === key) {
            L.sortDir = L.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
            L.sortBy = key;
            L.sortDir = 'asc';
        }
        L.page = 1;
        this.loadAttCCLogsDaily();
    }

    attLogsSortIcon(key) {
        const L = this.state.attCCLogs;
        if (L.sortBy !== key) return '\u21C5';
        return L.sortDir === 'asc' ? '\u2191' : '\u2193';
    }

    async exportAttLogs() {
        const L = this.state.attCCLogs;
        try {
            const res = await this.rpc('/kredily/attendance/logs_daily', {
                date: L.date, search: L.search, page: 1, per_page: 100000,
                status_filter: L.statusFilter, department: L.deptFilter, designation: L.designationFilter, name_filter: L.nameFilter,
                sort_by: L.sortBy, sort_dir: L.sortDir,
            });
            const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
            const head = ['ID', 'Employee', 'Department', 'In Time', 'Out Time', 'Work Hours', 'Status'];
            const lines = [head.map(esc).join(',')].concat((res.rows || []).map((r) =>
                [r.code, r.name, r.department, r.in_time, r.out_time, r.work_hours, r.status].map(esc).join(',')));
            const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'attendance_' + (L.date || 'logs') + '.csv';
            a.click();
            URL.revokeObjectURL(url);
        } catch (e) {
            console.error('Attendance export error:', e);
        }
    }

    async loadAttCCLogsDaily() {
        this.state.attCCLogs.loading = true;
        try {
            const res = await this.rpc('/kredily/attendance/logs_daily', {
                date: this.state.attCCLogs.date,
                search: this.state.attCCLogs.search,
                page: this.state.attCCLogs.page,
                per_page: this.state.attCCLogs.perPage,
                status_filter: this.state.attCCLogs.statusFilter,
                department: this.state.attCCLogs.deptFilter,
                designation: this.state.attCCLogs.designationFilter,
                name_filter: this.state.attCCLogs.nameFilter,
                sort_by: this.state.attCCLogs.sortBy,
                sort_dir: this.state.attCCLogs.sortDir,
            });
            this.state.attCCLogs.departments = res.departments || [];
            this.state.attCCLogs.designations = res.designations || [];
            this.state.attCCLogs.rows = res.rows || [];
            this.state.attCCLogs.total = res.total || 0;
            this.state.attCCLogs.dateLabel = res.date_label || '';
            this.state.attCCLogs.loaded = true;
        } catch (e) {
            console.error('Daily logs load error:', e);
        } finally {
            this.state.attCCLogs.loading = false;
        }
    }

    onAttCCLogsSearch(ev) {
        this.state.attCCLogs.search = ev.target.value;
        this.state.attCCLogs.page = 1;
        if (this.state.attCCLogs.view === 'calendar') {
            this.loadAttCCLogsMonthly();
        } else {
            this.loadAttCCLogsDaily();
        }
    }

    onAttCCLogsDateChange(ev) {
        this.state.attCCLogs.date = ev.target.value;
        this.loadAttCCLogsDaily();
    }

    attCCLogsShiftDay(delta) {
        const d = new Date(this.state.attCCLogs.date);
        d.setDate(d.getDate() + delta);
        this.state.attCCLogs.date = d.toISOString().slice(0, 10);
        this.loadAttCCLogsDaily();
    }

    attCCLogsToday() {
        this.state.attCCLogs.date = new Date().toISOString().slice(0, 10);
        this.loadAttCCLogsDaily();
    }

    setAttCCLogsView(view) {
        this.state.attCCLogs.view = view;
        if (view === 'calendar' && !this.state.attCCLogs.monthLoaded && !this.state.attCCLogs.monthLoading) {
            this.loadAttCCLogsMonthly();
        }
    }

    async loadAttCCLogsMonthly() {
        this.state.attCCLogs.monthLoading = true;
        try {
            const d = new Date(`${this.state.attCCLogs.date}T00:00:00`);
            const res = await this.rpc('/kredily/attendance/logs_monthly', {
                month: d.getMonth() + 1, year: d.getFullYear(), search: this.state.attCCLogs.search,
            });
            this.state.attCCLogs.monthRows = res.rows || [];
            this.state.attCCLogs.monthDays = res.days || [];
            this.state.attCCLogs.monthLabel = res.month_label || '';
            this.state.attCCLogs.monthLoaded = true;
        } catch (e) {
            console.error('Monthly logs load error:', e);
        } finally {
            this.state.attCCLogs.monthLoading = false;
        }
    }

    attCCLogsShiftMonth(delta) {
        const d = new Date(`${this.state.attCCLogs.date}T00:00:00`);
        d.setMonth(d.getMonth() + delta, 1);
        this.state.attCCLogs.date = d.toISOString().slice(0, 10);
        this.loadAttCCLogsMonthly();
    }

    setAttCCLogsPage(p) {
        this.state.attCCLogs.page = p;
        this.loadAttCCLogsDaily();
    }

    onAttCCLogsPerPage(ev) {
        this.state.attCCLogs.perPage = parseInt(ev.target.value, 10);
        this.state.attCCLogs.page = 1;
        this.loadAttCCLogsDaily();
    }

    get attCCLogsPageCount() {
        return Math.max(1, Math.ceil(this.state.attCCLogs.total / this.state.attCCLogs.perPage));
    }

    get attCCLogsPageNumbers() {
        const total = this.attCCLogsPageCount;
        const cur = this.state.attCCLogs.page;
        const start = Math.max(1, Math.min(cur - 2, total - 4));
        const end = Math.min(total, start + 4);
        return Array.from({ length: end - start + 1 }, (_, i) => start + i);
    }

    openPayrollV2() {
        this._applyActiveApp('payroll_v2');
        this._syncAppHash('payroll_v2');
        this.loadData(true);
        if (this.state.dashRole === 'employee' && !this.state.myPay.loaded && !this.state.myPay.loading) {
            this.loadMyPay();
        }
        this.loadP2Activity();
    }

    // ── Holiday Calendar (in-shell page) ────────────────────────

    openHolidayV2() {
        this._applyActiveApp('holiday_v2');
        this._syncAppHash('holiday_v2');
        if (!this.state.hol.loaded) {
            this.loadHolV2();
        }
    }

    async loadHolV2() {
        const h = this.state.hol;
        h.loading = true;
        try {
            h.items = (await this.rpc('/kredily/holiday/list', {})) || [];
            try {
                h.myLocation = (await this.rpc('/kredily/holiday/my_location', {})) || '';
            } catch (e) {
                h.myLocation = '';
            }
            try {
                const res = await this.rpc('/kredily/company/address/list', {});
                h.locs = [...new Set((res.rows || []).map((a) => (a.title || '').trim()).filter(Boolean))];
            } catch (e) {
                console.error('Error loading locations:', e);
            }
            h.loaded = true;
        } catch (e) {
            console.error('Error loading holidays:', e);
        } finally {
            h.loading = false;
        }
    }

    get holMonthNames() {
        return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    }

    get holWeekdays() {
        return ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
    }

    get holYears() {
        const y = new Date().getFullYear();
        return [y - 1, y, y + 1, y + 2];
    }

    get holLocations() {
        const set = new Set();
        this.state.hol.items.forEach((x) => { if (x.location) set.add(x.location); });
        return [...set].sort();
    }

    // Holidays visible under the current location filter (blank location = all offices).
    // Like Kredily: a holiday applies to the employee only if it is for all offices or for their work location.
    // With no work location set on the profile, no holidays are shown.
    get holScopedAll() {
        const loc = this.state.hol.location;
        const mine = this.state.hol.myLocation || '';
        const allOffices = (x) => !x.location || /^all\b/i.test(x.location.trim());
        return this.state.hol.items.filter((x) => {
            if (!mine) return false;
            if (!allOffices(x) && x.location !== mine) return false;
            return !loc || allOffices(x) || x.location === loc;
        });
    }

    get holScoped() {
        return this.holScopedAll.filter((x) => x.holiday_type !== 'event');
    }

    _holIsLongWeekend(x) {
        if (!x.date_iso) return false;
        const [y, m, d] = x.date_iso.split('-').map(Number);
        const wd = new Date(y, m - 1, d).getDay();
        return wd === 1 || wd === 5;
    }

    get holStats() {
        const h = this.state.hol;
        const inYear = this.holScoped.filter((x) => (x.date_iso || '').startsWith(String(h.year)));
        const pad = (n) => String(n).padStart(2, '0');
        const monthPrefix = `${h.year}-${pad(h.month)}`;
        const allLocs = this.holLocations.length;
        const covered = new Set(inYear.map((x) => x.location).filter(Boolean)).size;
        return {
            total: inYear.length,
            mandatory: inYear.filter((x) => x.holiday_type === 'mandatory').length,
            optional: inYear.filter((x) => x.holiday_type === 'optional').length,
            thisMonth: inYear.filter((x) => (x.date_iso || '').startsWith(monthPrefix)).length,
            weekendClash: inYear.filter((x) => {
                const d = new Date(`${x.date_iso}T00:00:00`);
                return !isNaN(d) && (d.getDay() === 0 || d.getDay() === 6);
            }).length,
            monthName: this.holMonthNames[h.month - 1],
            longWeekends: inYear.filter((x) => this._holIsLongWeekend(x)).length,
            covered,
            allLocs,
        };
    }

    setHolTab(tab) {
        this.state.hol.tab = tab;
    }

    // Coverage tab figures, computed from the holiday list for the selected year.
    get holCoverage() {
        const h = this.state.hol;
        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
        const upcoming = this.holScoped
            .filter((x) => (x.date_iso || '').startsWith(String(h.year)) && x.date_iso >= todayIso)
            .sort((a, b) => (a.date_iso < b.date_iso ? -1 : a.date_iso > b.date_iso ? 1 : 0));
        // Bridge days: working days next to a weekday holiday that would have to be taken off to join it to a weekend.
        const bridge = upcoming.reduce((s, x) => {
            const wd = new Date(`${x.date_iso}T00:00:00`).getDay();
            return wd >= 1 && wd <= 5 ? s + Math.min(wd - 1, 5 - wd) : s;
        }, 0);
        const next = upcoming[0] || null;
        return {
            teamSize: (this.state.myNetwork && this.state.myNetwork.directReports || []).length,
            next,
            nextLabel: next ? new Date(`${next.date_iso}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '—',
            bridge,
            left: upcoming.length,
            upcoming,
        };
    }

    holGoToday() {
        const t = new Date();
        this.state.hol.year = t.getFullYear();
        this.state.hol.month = t.getMonth() + 1;
        this.state.hol.selected = this._todayIso();
    }

    holShift(delta) {
        const h = this.state.hol;
        if (h.view === 'year') {
            h.year += delta;
            return;
        }
        let m = h.month + delta;
        let y = h.year;
        if (m < 1) { m = 12; y -= 1; }
        if (m > 12) { m = 1; y += 1; }
        h.month = m;
        h.year = y;
    }

    get holMonthLabel() {
        const h = this.state.hol;
        return h.view === 'year' ? String(h.year) : `${this.holMonthNames[h.month - 1].toUpperCase()} ${h.year}`;
    }

    _holCell(y, m, d, inMonth) {
        const pad = (n) => String(n).padStart(2, '0');
        const iso = `${y}-${pad(m)}-${pad(d)}`;
        return {
            iso, day: d, year: y, month: m, inMonth,
            isToday: iso === this._todayIso(),
            isSelected: iso === this.state.hol.selected,
            holidays: this.holScopedAll.filter((x) => x.date_iso === iso),
            tags: this._holUniqueTags(this.holScopedAll.filter((x) => x.date_iso === iso)),
        };
    }

    _holUniqueTags(list) {
        const seen = new Set();
        return list.filter((x) => {
            const k = `${x.name}|${x.holiday_type}`;
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
        });
    }

    _holWeeksFor(year, month) {
        const first = (new Date(year, month - 1, 1).getDay() + 6) % 7;
        const dim = new Date(year, month, 0).getDate();
        const prev = new Date(year, month - 2, 1);
        const dimPrev = new Date(year, month - 1, 0).getDate();
        const next = new Date(year, month, 1);
        const cells = [];
        for (let i = 0; i < first; i++) {
            cells.push(this._holCell(prev.getFullYear(), prev.getMonth() + 1, dimPrev - first + 1 + i, false));
        }
        for (let d = 1; d <= dim; d++) cells.push(this._holCell(year, month, d, true));
        let nd = 1;
        while (cells.length % 7 !== 0) cells.push(this._holCell(next.getFullYear(), next.getMonth() + 1, nd++, false));
        const weeks = [];
        for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
        return weeks;
    }

    get holWeeks() {
        return this._holWeeksFor(this.state.hol.year, this.state.hol.month);
    }

    get holYearMonths() {
        const y = this.state.hol.year;
        return this.holMonthNames.map((name, i) => ({
            name, month: i + 1,
            weeks: this._holWeeksFor(y, i + 1),
        }));
    }

    holSelectDay(cell) {
        const h = this.state.hol;
        h.selected = cell.iso;
        if (!cell.inMonth) {
            h.year = cell.year;
            h.month = cell.month;
        }
    }

    get holSelectedInfo() {
        const iso = this.state.hol.selected;
        if (!iso) return null;
        const [y, m, d] = iso.split('-').map(Number);
        const wd = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(y, m - 1, d).getDay()];
        return {
            label: `${d} ${this.holMonthNames[m - 1].slice(0, 3)} ${y}, ${wd}`,
            holidays: this.holScopedAll.filter((x) => x.date_iso === iso),
        };
    }

    get holListRows() {
        const h = this.state.hol;
        const q = (h.search || '').trim().toLowerCase();
        const rows = this.holScoped.filter((x) => {
            if (!(x.date_iso || '').startsWith(String(h.year))) return false;
            if (h.typeFilter && x.holiday_type !== h.typeFilter) return false;
            if (!q) return true;
            return (x.name || '').toLowerCase().includes(q) || (x.location || '').toLowerCase().includes(q);
        });
        const key = h.sortBy;
        const val = (x) => (key === 'date' ? x.date_iso : key === 'type' ? x.holiday_type : (x.name || '').toLowerCase());
        return rows.sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * h.sortDir);
    }

    holPrint() {
        window.print();
    }

    holExportCsv() {
        const rows = this.holListRows;
        if (!rows.length) return;
        const cell = (s) => `"${String(s == null ? '' : s).replace(/"/g, '""')}"`;
        const lines = [['Holiday', 'Date', 'Day', 'Type', 'Location'].map(cell).join(',')];
        rows.forEach((x) => {
            lines.push([x.name, x.date_iso, this.holWeekday(x.date_iso), x.holiday_type === 'optional' ? 'Optional' : 'Mandatory', x.location || 'All locations'].map(cell).join(','));
        });
        const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `holidays-${this.state.hol.year}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    holAddToCalendar() {
        // Export the holidays currently shown in the list as an .ics file (opens in Google/Outlook/Apple Calendar).
        const rows = this.holListRows;
        if (!rows.length) {
            window.alert('No holidays to add for this year.');
            return;
        }
        const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
        const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
        const ymd = (iso) => (iso || '').replace(/-/g, '');
        const nextDay = (iso) => {
            const d = new Date(`${iso}T00:00:00`);
            d.setDate(d.getDate() + 1);
            return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
        };
        const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kredily//Holiday Calendar//EN', 'CALSCALE:GREGORIAN'];
        rows.forEach((x) => {
            if (!x.date_iso) return;
            const label = x.holiday_type === 'optional' ? 'Optional holiday' : 'Holiday';
            lines.push(
                'BEGIN:VEVENT',
                `UID:kredily-holiday-${x.id}@kredily`,
                `DTSTAMP:${stamp}`,
                `DTSTART;VALUE=DATE:${ymd(x.date_iso)}`,
                `DTEND;VALUE=DATE:${nextDay(x.date_iso)}`,
                `SUMMARY:${esc(x.name)}`,
                `DESCRIPTION:${esc(label + ' · ' + (x.location || 'All locations'))}`,
                'TRANSP:TRANSPARENT',
                'END:VEVENT'
            );
        });
        lines.push('END:VCALENDAR');
        const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `holidays-${this.state.hol.year}.ics`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    holSort(key) {
        const h = this.state.hol;
        if (h.sortBy === key) {
            h.sortDir = -h.sortDir;
        } else {
            h.sortBy = key;
            h.sortDir = 1;
        }
    }

    holSortIcon(key) {
        const h = this.state.hol;
        return h.sortBy === key ? (h.sortDir === 1 ? '↑' : '↓') : '⇅';
    }

    holWeekday(iso) {
        if (!iso) return '';
        const [y, m, d] = iso.split('-').map(Number);
        return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(y, m - 1, d).getDay()];
    }

    _holBlankPicks(on, type) {
        const picks = {};
        this.state.hol.locs.forEach((l) => { picks[l] = { on: !!on, type: type || 'mandatory' }; });
        return picks;
    }

    holOpenAdd(iso, kind) {
        const h = this.state.hol;
        h.mode = 'add';
        h.form = { id: null, kind: kind || 'holiday', name: '', date: iso || h.selected, picks: this._holBlankPicks(false) };
        h.modal = true;
    }

    holOpenEdit(x) {
        const h = this.state.hol;
        h.mode = 'edit';
        const picks = this._holBlankPicks(false);
        if (x.location && !picks[x.location]) picks[x.location] = { on: false, type: 'mandatory' };
        if (x.location) picks[x.location] = { on: true, type: x.holiday_type === 'optional' ? 'optional' : 'mandatory' };
        h.form = { id: x.id, kind: x.holiday_type === 'event' ? 'event' : 'holiday', name: x.name, date: x.date_iso, picks, origLocation: x.location || '', origType: x.holiday_type };
        h.modal = true;
    }

    get holPickKeys() {
        return Object.keys(this.state.hol.form.picks);
    }

    get holPickedCount() {
        return this.holPickKeys.filter((k) => this.state.hol.form.picks[k].on).length;
    }

    holPickAll() {
        this.holPickKeys.forEach((k) => { this.state.hol.form.picks[k].on = true; });
    }

    holPickClear() {
        this.holPickKeys.forEach((k) => { this.state.hol.form.picks[k].on = false; });
    }

    holPickType(type) {
        this.holPickKeys.forEach((k) => {
            const p = this.state.hol.form.picks[k];
            p.on = true;
            p.type = type;
        });
    }

    holPickToggle(k) {
        const p = this.state.hol.form.picks[k];
        p.on = !p.on;
    }

    holPickSetType(k, type) {
        const p = this.state.hol.form.picks[k];
        p.type = type;
        p.on = true;
    }

    holCloseModal() {
        this.state.hol.modal = false;
    }

    async holSave() {
        const h = this.state.hol;
        const f = h.form;
        if (!(f.name || '').trim() || !f.date) {
            alert('Please enter a name and date.');
            return;
        }
        const chosen = this.holPickKeys.filter((k) => f.picks[k].on);
        const hasLocs = this.holPickKeys.length > 0;
        if (hasLocs && !chosen.length && !(h.mode === 'edit' && f.origLocation === '')) {
            alert('Select at least one location.');
            return;
        }
        const typeFor = (k) => (f.kind === 'event' ? 'event' : f.picks[k].type);
        const entries = chosen.length
            ? chosen.map((k) => ({ location: k, holiday_type: typeFor(k) }))
            : [{ location: '', holiday_type: f.kind === 'event' ? 'event' : (f.origType || 'mandatory') }];
        h.saving = true;
        try {
            const base = { name: f.name.trim(), date: f.date };
            let rest = entries;
            if (h.mode === 'edit') {
                const first = entries[0];
                const rec = await this.rpc('/kredily/holiday/update', { record_id: f.id, vals: { ...base, ...first } });
                const i = h.items.findIndex((x) => x.id === f.id);
                if (i !== -1 && rec) h.items[i] = rec;
                rest = entries.slice(1);
            }
            for (const e of rest) {
                const rec = await this.rpc('/kredily/holiday/create', { vals: { ...base, ...e } });
                h.items.push(rec);
            }
            h.modal = false;
            this.loadHolidays();
        } catch (e) {
            console.error('Error saving holiday:', e);
            alert('Failed to save.');
        } finally {
            h.saving = false;
        }
    }

    holAskDelete(id) {
        this.state.hol.deleteId = id;
    }

    async holConfirmDelete() {
        const h = this.state.hol;
        const id = h.deleteId;
        if (!id) return;
        try {
            await this.rpc('/kredily/holiday/delete', { record_id: id });
            h.items = h.items.filter((x) => x.id !== id);
            this.loadHolidays();
        } catch (e) {
            console.error('Error deleting holiday:', e);
            alert('Failed to delete holiday.');
        } finally {
            h.deleteId = null;
        }
    }

    holExport() {
        const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
        const lines = [['Name', 'Date', 'Day', 'Type', 'Location'].map(esc).join(',')];
        this.holListRows.forEach((x) => lines.push([x.name, x.date_iso, this.holWeekday(x.date_iso), x.holiday_type, x.location].map(esc).join(',')));
        const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `holidays_${this.state.hol.year}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
    }

    // CSV columns: name, date (YYYY-MM-DD or DD/MM/YYYY), location, type (mandatory|optional)
    async holImport(ev) {
        const file = ev.target.files && ev.target.files[0];
        ev.target.value = '';
        if (!file) return;
        const text = await file.text();
        const parseLine = (line) => {
            const out = [];
            let cur = '';
            let q = false;
            for (let i = 0; i < line.length; i++) {
                const c = line[i];
                if (c === '"') {
                    if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q;
                } else if (c === ',' && !q) { out.push(cur.trim()); cur = ''; } else cur += c;
            }
            out.push(cur.trim());
            return out;
        };
        const rows = text.split(/\r?\n/).filter((l) => l.trim()).map(parseLine);
        let added = 0;
        for (const r of rows) {
            let [name, date, location, type] = r;
            if (!name || !date || /^name$/i.test(name)) continue;
            const m = date.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
            if (m) date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
            const holiday_type = /opt/i.test(type || '') ? 'optional' : 'mandatory';
            try {
                const rec = await this.rpc('/kredily/holiday/create', { vals: { name, date, location: location || '', holiday_type } });
                this.state.hol.items.push(rec);
                added++;
            } catch (e) {
                console.error('Import row failed:', r, e);
            }
        }
        this.loadHolidays();
        alert(`Imported ${added} holiday(s).`);
    }

    get letterShowSelfService() {
        if (this.state.activeApp !== 'letter_v2') return false;
        return this.state.dashRole !== 'ceo' || !this.state.letterStudioOpen;
    }

    openLetterStudio() {
        this.state.letterStudioOpen = true;
    }

    closeLetterStudio() {
        this.state.letterStudioOpen = false;
    }

    ensureMyLettersLoaded() {
        if (this.state.activeApp === 'letter_v2' && !this.state.myLetters.loaded && !this.state.myLetters.loading) {
            this.loadMyLetters();
        }
    }

    async loadMyLetters() {
        const m = this.state.myLetters;
        m.loading = true;
        try {
            const res = await this.rpc('/kredily/letter/my_requests', {});
            m.rows = (res && res.rows) || [];
            m.types = (res && res.types) || [];
            const choices = this.myLetterTypeChoices;
            if (!choices.some((t) => t.id === m.letterType) && choices.length) m.letterType = choices[0].id;
            m.loaded = true;
        } catch (e) {
            console.error('My letters load error:', e);
        } finally {
            m.loading = false;
        }
    }

    selectLetterType(id) {
        this.state.myLetters.letterType = id;
    }

    onLetterReasonInput(ev) {
        this.state.myLetters.reason = ev.target.value;
    }

    async sendMyLetterRequest() {
        const m = this.state.myLetters;
        const choices = this.myLetterTypeChoices;
        if (!choices.some((t) => t.id === m.letterType) && choices.length) m.letterType = choices[0].id;
        if (!m.letterType) return;
        m.sending = true;
        m.msg = '';
        try {
            const res = await this.rpc('/kredily/letter/my_requests/create', {
                letter_type: m.letterType, reason: m.reason,
            });
            if (res && res.error) {
                m.msg = res.error;
            } else if (res && res.row) {
                m.rows = [res.row, ...m.rows];
                m.reason = '';
                m.msg = 'Request sent to HR.';
            }
        } catch (e) {
            console.error('Letter request error:', e);
            m.msg = 'Could not send the request. Please try again.';
        } finally {
            m.sending = false;
        }
    }

    async releaseTeamLetter(row) {
        try {
            const res = await this.rpc('/kredily/letter/requests/release', { record_id: row.id });
            if (res) {
                Object.assign(row, res, { status: 'Released' });
            }
        } catch (e) {
            console.error('Release letter error:', e);
        }
    }

    get myLetterTypeChoices() {
        const all = this.state.myLetters.types || [];
        if (this.state.dashRole === 'ceo') return all;
        const allowed = ['address_proof', 'employment', 'leave_approval'];
        return all.filter((t) => allowed.includes(t.id));
    }

    onLetterTypeChange(ev) {
        this.state.myLetters.letterType = ev.target.value;
    }

    trackLetter(row) {
        this.state.myLetters.msg = row.released
            ? 'Your ' + row.letter_type_label + ' is released. You can download it from the list.'
            : 'Your request is with HR for approval. Current status: ' + row.status + '.';
    }

    initialsOf(name) {
        const parts = (name || '').trim().split(/\s+/).filter((p) => p);
        if (!parts.length) return '?';
        const first = parts[0][0] || '';
        const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
        return (first + last).toUpperCase();
    }

    openTeamRequestHint() {
        this.state.myLetters.msg = 'Choosing a team member to request for is not set up yet. Requests for your team will show here.';
    }

    async openTeamRequestForm() {
        const m = this.state.myLetters;
        const f = m.teamForm;
        f.open = !f.open;
        m.msg = '';
        if (!f.open) return;
        const choices = this.myLetterTypeChoices;
        if (!choices.some((t) => t.id === f.letterType) && choices.length) f.letterType = choices[0].id;
        if (!f.loaded) {
            try {
                const res = await this.rpc('/kredily/letter/team_members', {});
                f.members = (res && res.rows) || [];
                if (f.members.length && !f.memberId) f.memberId = f.members[0].id;
                f.loaded = true;
            } catch (e) {
                console.error('Team members load error:', e);
            }
        }
    }

    onTeamMemberChange(ev) {
        this.state.myLetters.teamForm.memberId = Number(ev.target.value);
    }

    onTeamLetterTypeChange(ev) {
        this.state.myLetters.teamForm.letterType = ev.target.value;
    }

    async sendTeamRequest() {
        const m = this.state.myLetters;
        const f = m.teamForm;
        if (!f.memberId) {
            m.msg = 'Please choose a team member.';
            return;
        }
        try {
            const res = await this.rpc('/kredily/letter/team_request/create', {
                member_id: f.memberId, letter_type: f.letterType, reason: f.reason,
            });
            if (res && res.error) {
                m.msg = res.error;
            } else if (res && res.row) {
                m.team = [res.row, ...m.team];
                f.reason = '';
                f.open = false;
                m.msg = 'Request sent to HR for ' + res.row.employee_name + '.';
            }
        } catch (e) {
            console.error('Team request error:', e);
            m.msg = 'Could not send the request. Please try again.';
        }
    }

    setMyLettersTab(tab) {
        this.state.myLetters.tab = tab;
        if (tab === 'team' && !this.state.myLetters.teamLoaded && !this.state.myLetters.teamLoading) {
            this.loadTeamLetters();
        }
    }

    async loadTeamLetters() {
        const m = this.state.myLetters;
        m.teamLoading = true;
        try {
            const res = await this.rpc('/kredily/letter/team_requests', {});
            m.team = (res && res.rows) || [];
            m.teamLoaded = true;
        } catch (e) {
            console.error('Team letters load error:', e);
        } finally {
            m.teamLoading = false;
        }
    }

    openLetterV2() {
        this._applyActiveApp('letter_v2');
        this._syncAppHash('letter_v2');
        this.state.letterStudioOpen = false;
        this.ensureMyLettersLoaded();
        if (!this.state.letterDataLoaded) {
            this.loadLetterData();
        }
    }

    setLetterTab(tab) {
        if (tab === 'requests' || tab === 'settings') {
            this.action.doAction('kredily.action_kredily_letter', {
                additionalContext: { open_tab: tab },
            });
            return;
        }
        this.state.letterTab = tab;
    }

    setLetterGenMode(mode) {
        this.state.letterGenMode = mode;
    }

    async onLetterGenTypeChange(ev) {
        const letterType = ev.target.value;
        this.state.letterGenType = letterType;
        this.state.letterGenTemplateId = '';
        this.state.letterGenTemplatesForType = [];
        if (!letterType) return;
        try {
            const res = await this.rpc('/kredily/letter/templates/list', { letter_type: letterType });
            this.state.letterGenTemplatesForType = res || [];
        } catch (e) {
            console.error('Error loading templates for type:', e);
        }
    }

    onLetterGenTemplateChange(ev) {
        this.state.letterGenTemplateId = ev.target.value;
    }

    letterGoToEmployeeSelect() {
        this.action.doAction('kredily.action_kredily_letter', {
            additionalContext: {
                open_tab: 'generate',
                prefill_letter_type: this.state.letterGenType,
                prefill_template_id: this.state.letterGenTemplateId,
            },
        });
    }

    async loadLetterData() {
        this.state.letterDataLoaded = true;
        try {
            const [requests, templates, types] = await Promise.all([
                this.rpc('/kredily/letter/requests/list', {}),
                this.rpc('/kredily/letter/templates/list', {}),
                this.rpc('/kredily/letter/types', {}),
            ]);
            this.state.letterRequests = requests || [];
            this.state.letterTemplates = templates || [];
            this.state.letterTypes = types || [];
        } catch (e) {
            console.error('Letter data load error:', e);
        }
    }

    async releaseLetterRequest(id) {
        try {
            const res = await this.rpc('/kredily/letter/requests/release', { record_id: id });
            if (!res) return;
            const rec = this.state.letterRequests.find((r) => r.id === id);
            if (rec) {
                rec.released = res.released;
                rec.release_date_display = res.release_date_display;
            }
        } catch (e) {
            console.error('Error releasing letter:', e);
        }
    }

    _letterParseDMY(str) {
        if (!str) return null;
        const parts = str.split('/').map(Number);
        if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
        return new Date(parts[2], parts[1] - 1, parts[0]);
    }

    get letterPendingRequests() {
        return this.state.letterRequests.filter((r) => !r.released);
    }

    get letterOldestPendingDays() {
        const now = Date.now();
        let max = 0;
        this.letterPendingRequests.forEach((r) => {
            const then = this._letterParseDMY(r.generated_date_display);
            if (!then) return;
            const days = Math.floor((now - then.getTime()) / 86400000);
            if (days > max) max = days;
        });
        return max;
    }

    get letterInsightStats() {
        const rows = this.state.letterRequests || [];
        const total = rows.length;
        const released = rows.filter((r) => r.released).length;
        const pending = total - released;
        const rate = total ? Math.round((released / total) * 100) : 0;
        return { total, released, pending, overWeek: this.letterPendingOverWeek, rate };
    }

    get letterInsightByType() {
        const map = {};
        (this.state.letterRequests || []).forEach((r) => {
            const k = r.letter_type_label || 'Other';
            map[k] = (map[k] || 0) + 1;
        });
        const entries = Object.entries(map).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
        const max = Math.max(1, ...entries.map((e) => e.count));
        return entries.map((e) => ({ ...e, pct: Math.max(4, (e.count / max) * 100) }));
    }

    get letterInsightByMonth() {
        const map = {};
        (this.state.letterRequests || []).forEach((r) => {
            const d = this._letterParseDMY(r.generated_date_display);
            if (!d) return;
            const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
            if (!map[key]) map[key] = { key, label: d.toLocaleString('en-US', { month: 'short', year: '2-digit' }), count: 0 };
            map[key].count += 1;
        });
        const entries = Object.values(map).sort((a, b) => a.key.localeCompare(b.key));
        const max = Math.max(1, ...entries.map((e) => e.count));
        return entries.map((e) => ({ ...e, pct: Math.max(4, (e.count / max) * 100) }));
    }

    get letterReleasedCount() {
        return this.state.letterRequests.filter((r) => r.released).length;
    }

    get letterPendingOverWeek() {
        const now = Date.now();
        return this.letterPendingRequests.filter((r) => {
            const then = this._letterParseDMY(r.generated_date_display);
            if (!then) return false;
            return Math.floor((now - then.getTime()) / 86400000) > 7;
        }).length;
    }

    get letterNeedsAttention() {
        const now = Date.now();
        return this.letterPendingRequests
            .map((r) => {
                const then = this._letterParseDMY(r.generated_date_display);
                const days = then ? Math.floor((now - then.getTime()) / 86400000) : 0;
                return { ...r, daysPending: days };
            })
            .sort((a, b) => b.daysPending - a.daysPending)
            .slice(0, 5);
    }

    get letterRecent() {
        return this.state.letterRequests.slice(0, 5);
    }

    async setP2Tab(tab) {
        this.state.p2Tab = tab;
        this.state.p2CfgSection = '';
        if (tab === 'register') await this._loadPayRegister();
        if (tab === 'payout') await this._loadPayout();
        if (tab === 'people') await this.setPplTab(this.state.pplTab);
        if (tab === 'declarations' && this.state.declPageTab === 'tax_scheme') await this._loadDeclarations();
        if (tab === 'compliance') this.setComplianceTab(this.state.complianceTab);
        if (tab === 'insights') await this.loadPayrollInsights();
    }

    async loadPayrollInsights() {
        const ins = this.state.insights;
        ins.loading = true;
        try { ins.data = await this.rpc('/kredily/payroll/insights', { months: 6 }); ins.loaded = true; }
        catch (e) { console.error('Insights error:', e); }
        ins.loading = false;
    }
    insBarPct(v) { const m = (this.state.insights.data || {}).max_net || 0; return m ? Math.max(Math.round(v / m * 100), 2) : 0; }

    async setPplTab(tab) {
        this.state.pplTab = tab;
        if (tab === 'structures') await this.loadSalaryStructures();
        if (tab === 'view') {
            if (this.state.asPerPage === 100000) this.state.asPerPage = 25;
            this._loadAsFilterStructures();
            await this._loadAssignStructure(1);
        }
        if (tab === 'revisions') await this._loadSalaryRevision();
    }

    openPayrollSetting(key) {
        this.openSidebarModule('payroll');
        if (key === 'pfesi') {
            this.setMainTab('setup');
            this.setSetupTab('payroll_settings');
        } else if (key === 'pay') {
            this.setMainTab('advanced');
            this.state.activeAdvTab = 'payroll_settings';
            this.state.activePayTab = 'pay_settings';
        } else {
            this.setMainTab('advanced');
        }
    }

    get p2PfFormulas() {
        return [
            { value: 'basic_12', label: '(Basic) * 12%' },
            { value: 'basic_sa_12', label: '(Basic + Special Allowance) * 12%' },
            { value: 'basic_da_12', label: '(Basic + DA) * 12%' },
        ];
    }

    p2PfFormulaLabel(value) {
        const f = this.p2PfFormulas.find((x) => x.value === value);
        return f ? f.label : '(Basic) * 12%';
    }

    async openP2CfgSection(key) {
        if (key === 'pfesi') {
            this.state.p2CfgSection = 'pfesi';
            await this.loadP2Pfesi();
            return;
        }
        if (key === 'pay') {
            this.state.p2CfgSection = 'pay';
            if (!this.state.setupSettingsLoaded) await this.loadPayrollSettings();
            return;
        }
        if (key === 'components') {
            this.state.p2CfgSection = 'components';
            this.setCompTab(this.state.activeCompTab || 'base');
            return;
        }
        if (key === 'payout') {
            this.state.p2CfgSection = 'payout';
            this.state.payoutEmpPerPage = 25;
            this.state.payoutEmpPage = 1;
            await this.loadPayoutEmployees();
            return;
        }
        if (key === 'pt') {
            this.state.p2CfgSection = 'pt';
            this.state.ptOverviewPageSize = 25;
            this.state.ptOverviewPage = 1;
            if (!this.state.setupSettingsLoaded) await this.loadPayrollSettings();
            await Promise.all([this.loadPTOverview(), this.loadPtConfig()]);
            return;
        }
        if (key === 'payslip') {
            this.state.p2CfgSection = 'payslip';
            return;
        }
        if (key === 'decl') {
            this.state.p2CfgSection = 'decl';
            if (!this.state.setupSettingsLoaded) await this.loadPayrollSettings();
            return;
        }
        if (key === 'bank') {
            this.state.p2CfgSection = 'bank';
            await this.loadBank();
            return;
        }
        this.openPayrollSetting(key);
    }

    closeP2CfgSection() {
        this.state.p2CfgSection = '';
    }

    async loadP2Pfesi() {
        const p = this.state.p2Pfesi;
        p.loading = true;
        p.editPf = false;
        p.editEsi = false;
        p.importMsg = '';
        try {
            const res = await this.rpc('/kredily/setup/payroll_settings/get', {});
            const today = this._todayIso();
            p.pf = {
                enabled: !!res.has_pf,
                effDate: res.pf_effective_date || today,
                formula: res.employee_contribution || 'basic_12',
                ceiling: !!res.pf_ceiling,
                inCtc: !!res.pf_in_ctc,
                edli: !!res.pf_edli_in_ctc,
            };
            p.esi = {
                enabled: !!res.has_esi,
                effDate: res.esi_effective_date || today,
                inCtc: !!res.esi_in_ctc,
                override: !!res.allow_individual_pf_esi_override,
                wageBased: !!res.esi_wage_based,
            };
            await this.loadPFESIOverview();
        } catch (e) {
            console.error('PF & ESI settings load error:', e);
        } finally {
            p.loading = false;
        }
    }

    startEditP2Pfesi(section) {
        const p = this.state.p2Pfesi;
        if (section === 'pf') { p.draftPf = { ...p.pf }; p.editPf = true; }
        else { p.draftEsi = { ...p.esi }; p.editEsi = true; }
    }

    cancelEditP2Pfesi(section) {
        const p = this.state.p2Pfesi;
        if (section === 'pf') p.editPf = false; else p.editEsi = false;
    }

    toggleP2Pfesi(section, key) {
        const p = this.state.p2Pfesi;
        if (section === 'pf' ? !p.editPf : !p.editEsi) return;
        const d = section === 'pf' ? p.draftPf : p.draftEsi;
        d[key] = !d[key];
    }

    onP2PfesiField(ev) {
        const p = this.state.p2Pfesi;
        const d = ev.target.dataset.section === 'pf' ? p.draftPf : p.draftEsi;
        d[ev.target.dataset.key] = ev.target.value;
    }

    async saveP2Pfesi(section) {
        const p = this.state.p2Pfesi;
        const d = section === 'pf' ? p.draftPf : p.draftEsi;
        if (!d.effDate) {
            this.state.asPopup = { type: 'error', title: 'Error', message: 'Select an effective date.' };
            return;
        }
        const vals = section === 'pf'
            ? {
                has_pf: d.enabled, pf_effective_date: d.effDate, employee_contribution: d.formula,
                pf_ceiling: d.ceiling, pf_in_ctc: d.inCtc, pf_edli_in_ctc: d.edli,
            }
            : {
                has_esi: d.enabled, esi_effective_date: d.effDate, esi_in_ctc: d.inCtc,
                allow_individual_pf_esi_override: d.override, esi_wage_based: d.wageBased,
            };
        try {
            await this.rpc('/kredily/setup/payroll_settings/save', { vals });
        } catch (e) {
            console.error('PF & ESI settings save error:', e);
            this.state.asPopup = { type: 'error', title: 'Error', message: 'Could not save settings.' };
            return;
        }
        if (section === 'pf') {
            p.pf = { ...d };
            p.editPf = false;
        } else {
            p.esi = { ...d };
            p.editEsi = false;
            this.state.allowIndividualOverride = d.override;
        }
    }

    openP2IndivEdit(row) {
        if (!this.state.p2Pfesi.esi.override) return;
        this.openIndivModal(row);
    }

    onP2PfesiSearch(ev) {
        this.state.p2Pfesi.search = ev.target.value;
    }

    get p2PfesiRows() {
        const q = (this.state.p2Pfesi.search || '').trim().toLowerCase();
        const rows = this.state.overviewEmployees || [];
        if (!q) return rows;
        return rows.filter((r) => (r.name || '').toLowerCase().includes(q)
            || String(r.emp_code || r.id).toLowerCase().includes(q));
    }

    exportP2Pfesi() {
        const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
        const header = ['ID', 'Employee', 'PF', 'PF Number', 'UAN', 'ESI', 'ESI Number'];
        const lines = [header.map(esc).join(',')];
        for (const r of this.p2PfesiRows) {
            lines.push([
                r.emp_code || r.id, r.name, r.pfApplicable ? 'Yes' : 'No', r.pfNumber, r.uan,
                r.esiApplicable ? 'Yes' : 'No', r.esiNumber,
            ].map(esc).join(','));
        }
        const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'pf_esi_employee_overrides.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(a.href);
    }

    _parseCsv(text) {
        const rows = [];
        let row = [];
        let cell = '';
        let quoted = false;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (quoted) {
                if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
                else if (ch === '"') quoted = false;
                else cell += ch;
            } else if (ch === '"') {
                quoted = true;
            } else if (ch === ',') {
                row.push(cell); cell = '';
            } else if (ch === '\n' || ch === '\r') {
                if (ch === '\r' && text[i + 1] === '\n') i++;
                row.push(cell); cell = '';
                if (row.some((c) => c !== '')) rows.push(row);
                row = [];
            } else {
                cell += ch;
            }
        }
        row.push(cell);
        if (row.some((c) => c !== '')) rows.push(row);
        return rows;
    }

    async importP2Pfesi(ev) {
        const file = ev.target.files && ev.target.files[0];
        ev.target.value = '';
        if (!file) return;
        const p = this.state.p2Pfesi;
        if (!p.esi.override) {
            p.importMsg = 'Import blocked: individual override is off, so company defaults apply to all employees.';
            return;
        }
        const table = this._parseCsv(await file.text());
        if (table.length < 2) {
            p.importMsg = 'Import failed: the file has no data rows.';
            return;
        }
        const head = table[0].map((h) => h.trim().toLowerCase());
        const col = (name) => head.indexOf(name);
        const idCol = col('id');
        if (idCol === -1) {
            p.importMsg = 'Import failed: an "ID" column is required (use the Export file as a template).';
            return;
        }
        const pfCol = col('pf number');
        const uanCol = col('uan');
        const esiCol = col('esi number');
        const byCode = new Map(this.state.overviewEmployees.map((r) => [String(r.emp_code || r.id), r]));
        let updated = 0;
        let skipped = 0;
        for (const cells of table.slice(1)) {
            const emp = byCode.get(String(cells[idCol] || '').trim());
            if (!emp) { skipped++; continue; }
            const vals = {};
            if (pfCol !== -1) vals.pfNumber = (cells[pfCol] || '').trim();
            if (uanCol !== -1) vals.uan = (cells[uanCol] || '').trim();
            if (esiCol !== -1) vals.esiNumber = (cells[esiCol] || '').trim();
            if (!Object.keys(vals).length) { skipped++; continue; }
            try {
                const row = await this.rpc('/kredily/pf_esi_overview/update_individual', { employee_id: emp.id, vals });
                const idx = this.state.overviewEmployees.findIndex((e) => e.id === emp.id);
                if (idx !== -1 && row) this.state.overviewEmployees[idx] = row;
                updated++;
            } catch (e) {
                console.error('PF & ESI import row error:', e);
                skipped++;
            }
        }
        p.importMsg = `Import complete: ${updated} updated, ${skipped} skipped.`;
    }

    setComplianceTab(tab) {
        this.state.complianceTab = tab;
        if (tab === 'filings') this._loadComplianceAuditLog();
        if (tab === 'jv') this._loadJvOutput();
    }

    async _loadComplianceAuditLog() {
        try {
            const r = await this.rpc('/kredily/compliance/audit_log/list', { page: 1, per_page: 25 });
            this.state.complianceAuditRows = r.rows || [];
            this.state.complianceAuditTotal = r.total || 0;
        } catch (e) { console.error('Compliance audit log load error:', e); }
    }

    async complianceDownload(kind) {
        if (!this.state.payrollId) {
            alert('Select a payroll month first.');
            return;
        }
        try {
            const res = await this.rpc('/kredily/compliance/queue_export', {
                kind, payroll_id: this.state.payrollId,
            });
            if (!res || !res.success) {
                alert((res && res.error) || 'Could not generate the file.');
                return;
            }
            this.state.myProfileV2.fileManager.loaded = false;
            this.state.complianceExportQueued = true;
            await this._loadComplianceAuditLog();
        } catch (e) {
            console.error('Compliance download error:', e);
            alert('Download failed. Please try again.');
        }
    }

    closeComplianceExportQueued() {
        this.state.complianceExportQueued = false;
    }

    async openFileManagerTab() {
        this.state.complianceExportQueued = false;
        await this.openMyProfileV2();
        this.setMyProfileV2Tab('file_manager');
    }

    toggleP2MonthPicker() {
        this.state.p2MonthPickerOpen = !this.state.p2MonthPickerOpen;
    }

    async goToP2Month(y, m) {
        this.state.p2MonthPickerOpen = false;
        this.state.currentMonth = m;
        this.state.currentYear = y;
        await this.loadData();
    }

    async loadP2Activity() {
        this.state.p2ActivityLoading = !this.state.p2Activity.length;
        try {
            const rows = await this.orm.searchRead(
                'payroll.audit.history',
                [],
                ['request_type', 'status', 'outcome_pass', 'outcome_fail', 'actioned_by', 'schedule_on'],
                { order: 'schedule_on desc', limit: 5 }
            );
            this.state.p2Activity = rows;
        } catch (e) {
            console.error('Payroll activity load error:', e);
        }
        this.state.p2ActivityLoading = false;
    }

    get p2ActivityFormatted() {
        const seen = new Set();
        const uniq = (this.state.p2Activity || []).filter((r) => {
            if (seen.has(r.request_type)) return false;
            seen.add(r.request_type);
            return true;
        }).slice(0, 3);
        return uniq.map((r) => {
            const pass = r.outcome_pass || 0;
            const fail = r.outcome_fail || 0;
            let meta = `by ${r.actioned_by || 'System'} · ${pass} employee${pass === 1 ? '' : 's'}`;
            if (fail) meta += ` · ${fail} failed`;
            return { title: r.request_type, meta, ago: this._p2TimeAgo(r.schedule_on) };
        });
    }

    _p2TimeAgo(dt) {
        if (!dt) return '';
        const then = new Date(String(dt).replace(' ', 'T') + 'Z');
        const mins = Math.max(0, Math.floor((Date.now() - then.getTime()) / 60000));
        if (mins < 1) return 'just now';
        if (mins < 60) return `${mins}m ago`;
        if (mins < 1440) return `${Math.floor(mins / 60)}h ago`;
        const days = Math.floor(mins / 1440);
        if (days <= 0) return 'today';
        if (days === 1) return '1d ago';
        return `${days}d ago`;
    }

    formatLakh(val) {
        const n = Number(val) || 0;
        const abs = Math.abs(n);
        if (abs >= 10000000) return '₹' + (n / 10000000).toFixed(2) + ' Cr';
        if (abs >= 100000) return '₹' + (n / 100000).toFixed(2) + ' L';
        return '₹' + this.formatNumber(Math.round(n));
    }

    get p2Deductions() {
        return (this.state.data.gross_pay || 0) - (this.state.data.net_pay || 0);
    }

    get p2CycleStatusLabel() {
        if (this.state.data.state === 'done') return 'Completed';
        if (this.state.data.pending_count > 0) return 'In Progress';
        return 'Ready';
    }

    get p2CalculateSubtitle() {
        if (this.state.data.state === 'done') return 'Completed';
        const pending = this.state.data.pending_count || 0;
        if (!pending) return 'All employees calculated';
        return `In progress · ${pending} need attention`;
    }

    get p2RunStages() {
        const d = this.state.data || {};
        const done = d.state === 'done';
        return [
            { n: 1, title: 'Pre-checks', sub: 'Attendance synced', state: 'done' },
            { n: 2, title: 'Inputs & Variables', sub: '', state: 'done' },
            { n: 3, title: 'Calculate', sub: this.p2CalculateSubtitle, state: done ? 'done' : 'active' },
            { n: 4, title: 'Disburse & Payslips', sub: 'Bank advice · payslips', state: done ? 'active' : '' },
        ];
    }

    get p2HeroStageIndex() {
        return this.state.data.state === 'done' ? 5 : 3;
    }

    get p2HeroStageName() {
        return this.p2HeroStageIndex === 5 ? 'Disburse' : 'Calculate';
    }

    get p2HeroSteps() {
        const idx = this.p2HeroStageIndex;
        const labels = ['Pre-check', 'Inputs', 'Calculate', 'Approve', 'Disburse'];
        return labels.map((label, i) => ({
            label,
            state: (i + 1) < idx ? 'done' : (i + 1) === idx ? 'active' : '',
        }));
    }

    get p2NeedsAttentionCount() {
        return this.state.data.missing_pan_count ? 1 : 0;
    }

    setAttV2Tab(tab) {
        this.state.attV2Tab = tab;
        if (tab === 'logs' && !this.state.attDailyLog.rows.length && !this.state.attDailyLog.firstPunch) {
            this.loadAttDailyLog();
        }
        if (tab === 'my_rule' && !this.state.attRule.data) {
            this.loadAttRule();
        }
        if (tab === 'hub' && !this.state.attHub.loaded && !this.state.attHub.loading) {
            this.loadAttHubSummary();
        }
        if (tab === 'hub' && !this.state.myLeaveBalance.length) {
            this.loadMyLeaveBalance();
        }
        if (tab === 'my_requests' && !this.state.attRequests.loaded) {
            this.loadAttMyRequests();
        }
        if (tab === 'my_insights' && !this.state.attInsights.loaded && !this.state.attInsights.loading) {
            this.loadAttMyInsights();
        }
    }

    async loadAttHubSummary() {
        this.state.attHub.loading = true;
        try {
            const res = await this.rpc('/kredily/attendance/my_hub_summary', {});
            if (res && !res.error) this.state.attHub.data = res;
            this.state.attHub.loaded = true;
        } catch (e) {
            console.error('Attendance hub summary load error:', e);
        } finally {
            this.state.attHub.loading = false;
        }
    }

    // The Hub summary is only loaded by openAttendanceV2() (sidebar click).
    // Load it here too when the Attendance screen is already active on page load
    // or when switching to the Employee view.
    ensureAttHubLoaded() {
        if (this.state.activeApp === 'attendance_v2' && this.state.dashRole === 'employee'
            && !this.state.attHub.loaded && !this.state.attHub.loading) {
            this.loadAttHubSummary();
        }
    }

    async loadAttMyRequests() {
        this.state.attRequests.loading = true;
        try {
            const res = await this.rpc('/kredily/attendance/my_requests', {});
            this.state.attRequests.rows = res.rows || [];
            this.state.attRequests.loaded = true;
        } catch (e) {
            console.error('Attendance requests load error:', e);
        } finally {
            this.state.attRequests.loading = false;
        }
    }

    openAttRequestModal() {
        this.state.attRequestForm = { attendance_date: '', requested_in_time: '', requested_out_time: '', reason: '' };
        this.state.attRequestModalOpen = true;
    }

    closeAttRequestModal() {
        this.state.attRequestModalOpen = false;
    }

    async saveAttRequest() {
        if (!this.state.attRequestForm.attendance_date) {
            alert('Please select the attendance date.');
            return;
        }
        try {
            const res = await this.rpc('/kredily/attendance/my_requests/add', { vals: this.state.attRequestForm });
            if (!res.success) {
                alert(res.error || 'Failed to submit request.');
                return;
            }
            this.state.attRequestModalOpen = false;
            this.state.attRequests.loaded = false;
            await this.loadAttMyRequests();
        } catch (e) {
            console.error('Error saving regularisation request:', e);
            alert('Failed to submit request.');
        }
    }

    async loadAttMyInsights() {
        this.state.attInsights.loading = true;
        try {
            const res = await this.rpc('/kredily/attendance/my_insights', {});
            if (res && !res.error) this.state.attInsights.data = res;
            this.state.attInsights.loaded = true;
        } catch (e) {
            console.error('Attendance insights load error:', e);
        } finally {
            this.state.attInsights.loading = false;
        }
    }

    setAttRuleSubTab(tab) {
        this.state.attRule.subTab = tab;
    }

    async loadAttRule() {
        this.state.attRule.loading = true;
        try {
            const res = await this.rpc('/kredily/attendance/my_rule', {});
            if (res && !res.error) {
                this.state.attRule.data = res.rule;
            }
        } catch (e) {
            console.error('Error loading attendance rule:', e);
        }
        this.state.attRule.loading = false;
    }

    attCalPrevMonth() {
        let m = this.state.attCalMonth - 1, y = this.state.attCalYear;
        if (m < 0) { m = 11; y -= 1; }
        this.state.attCalMonth = m;
        this.state.attCalYear = y;
    }

    attCalNextMonth() {
        let m = this.state.attCalMonth + 1, y = this.state.attCalYear;
        if (m > 11) { m = 0; y += 1; }
        this.state.attCalMonth = m;
        this.state.attCalYear = y;
    }

    get attCalMonthLabel() {
        return `${MONTHS[this.state.attCalMonth]} ${this.state.attCalYear}`;
    }

    get attCurrentMonthName() {
        return MONTHS[new Date().getMonth()];
    }

    get attCalGrid() {
        const year = this.state.attCalYear;
        const month = this.state.attCalMonth;
        const firstDow = new Date(year, month, 1).getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const today = new Date();
        const isCurrentMonth = today.getFullYear() === year && today.getMonth() === month;
        const cells = [];
        for (let i = 0; i < firstDow; i++) cells.push(null);
        for (let d = 1; d <= daysInMonth; d++) {
            const dow = new Date(year, month, d).getDay();
            cells.push({
                day: d,
                isToday: isCurrentMonth && d === today.getDate(),
                isWeekend: dow === 0 || dow === 6,
            });
        }
        while (cells.length % 7 !== 0) cells.push(null);
        const weeks = [];
        for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
        return weeks;
    }

    // Seconds left before Clock Out unlocks (0 when free). Re-evaluated every second because the
    // dashboard timer updates attElapsedSeconds while clocked in.
    get clockLockLeft() {
        void this.state.attElapsedSeconds;
        if (!this.state.clockedIn || !this.state.clockLockUntil) return 0;
        return Math.max(0, Math.ceil((this.state.clockLockUntil - Date.now()) / 1000));
    }

    get clockLockLabel() {
        const s = this.clockLockLeft;
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }

    get attElapsedLabel() {
        const s = this.state.attElapsedSeconds;
        const hh = String(Math.floor(s / 3600)).padStart(2, '0');
        const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
        const ss = String(s % 60).padStart(2, '0');
        return `${hh}:${mm}:${ss}`;
    }

    get clockInTimeLabel() {
        if (!this.state.attClockInIso) return '—';
        return new Date(this.state.attClockInIso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    }

    get sidebarWorkedLabel() {
        const s = (this.state.attClosedTodaySeconds || 0) + (this.state.clockedIn ? this.state.attElapsedSeconds : 0);
        const hh = String(Math.floor(s / 3600)).padStart(2, '0');
        const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
        const ss = String(s % 60).padStart(2, '0');
        return `${hh}:${mm}:${ss}`;
    }

    get attWorkedLabel() {
        const s = this.state.attElapsedSeconds;
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        return `${h}h ${String(m).padStart(2, '0')}m`;
    }

    setAttLogsSubTab(tab) {
        this.state.attLogsSubTab = tab;
        if (tab === 'daily' && !this.state.attDailyLog.rows.length && !this.state.attDailyLog.firstPunch) {
            this.loadAttDailyLog();
        }
        if (tab === 'monthly' && !this.state.attMonthlyLog.rows.length) {
            this.loadAttMonthlyLog();
        }
    }

    get attDailyDateLabel() {
        const d = new Date(this.state.attDailyLog.date + 'T00:00:00');
        return `${String(d.getDate()).padStart(2, '0')}-${MONTHS[d.getMonth()].slice(0, 3)}-${d.getFullYear()}`;
    }

    async loadAttDailyLog() {
        this.state.attDailyLog.loading = true;
        try {
            const res = await this.rpc('/kredily/attendance/my_daily_log', { date: this.state.attDailyLog.date });
            if (res && !res.error) {
                this.state.attDailyLog.rows = res.rows;
                this.state.attDailyLog.firstPunch = res.first_punch;
                this.state.attDailyLog.lastPunch = res.last_punch;
                this.state.attDailyLog.workDuration = res.work_duration;
                this.state.attDailyLog.anomalies = res.anomalies;
            }
        } catch (e) {
            console.error('Error loading daily attendance log:', e);
        }
        this.state.attDailyLog.loading = false;
    }

    attDailyLogShift(days) {
        const d = new Date(this.state.attDailyLog.date + 'T00:00:00');
        d.setDate(d.getDate() + days);
        this.state.attDailyLog.date = d.toISOString().slice(0, 10);
        this.loadAttDailyLog();
    }

    onAttDailyDateInput(ev) {
        this.state.attDailyLog.date = ev.target.value;
        this.loadAttDailyLog();
    }

    async loadAttMonthlyLog() {
        this.state.attMonthlyLog.loading = true;
        try {
            const res = await this.rpc('/kredily/attendance/my_monthly_log', {
                date_from: this.state.attMonthlyLog.dateFrom,
                date_to: this.state.attMonthlyLog.dateTo,
            });
            if (res && !res.error) {
                this.state.attMonthlyLog.rows = res.rows;
                this.state.attMonthlyLog.summary = {
                    present: res.summary.present,
                    anomalies: res.summary.anomalies,
                    avgWork: res.summary.avg_work,
                    leaveOff: res.summary.leave_off,
                };
                this.state.attMonthlyLog.page = 1;
            }
        } catch (e) {
            console.error('Error loading monthly attendance log:', e);
        }
        this.state.attMonthlyLog.loading = false;
    }

    onAttMonthlyFromInput(ev) {
        this.state.attMonthlyLog.dateFrom = ev.target.value;
        this.loadAttMonthlyLog();
    }

    onAttMonthlyToInput(ev) {
        this.state.attMonthlyLog.dateTo = ev.target.value;
        this.loadAttMonthlyLog();
    }

    get attMonthlyPageRows() {
        const { rows, page, perPage } = this.state.attMonthlyLog;
        return rows.slice((page - 1) * perPage, page * perPage);
    }

    get attMonthlyPageCount() {
        return Math.max(1, Math.ceil(this.state.attMonthlyLog.rows.length / this.state.attMonthlyLog.perPage));
    }

    attMonthlyPrevPage() {
        if (this.state.attMonthlyLog.page > 1) this.state.attMonthlyLog.page -= 1;
    }

    attMonthlyNextPage() {
        if (this.state.attMonthlyLog.page < this.attMonthlyPageCount) this.state.attMonthlyLog.page += 1;
    }

    async sendInvite(id) {
        this.state.onboardingInviting = { ...this.state.onboardingInviting, [id]: true };
        try {
            const res = await this.rpc('/kredily/directory/reinvite', { employee_id: id });
            if (!res.success) {
                alert(res.error || 'Failed to send invite.');
                return;
            }
            const row = this.state.peopleDiscover.rows.find((r) => r.id === id);
            if (row) row.invite_count = res.invite_count;
        } catch (e) {
            console.error('Error sending invite:', e);
            alert('Failed to send invite.');
        } finally {
            const next = { ...this.state.onboardingInviting };
            delete next[id];
            this.state.onboardingInviting = next;
        }
    }

    async inviteAllPending() {
        if (!confirm(`Send activation invites to ${this.pendingOnboardingRows.length} employee(s)?`)) return;
        this.state.onboardingBulkInviting = true;
        try {
            const res = await this.rpc('/kredily/directory/rollout_kredily', {});
            alert(`Invited ${res.invited_count}, already active ${res.already_active_count}, failed ${res.failed.length}.`);
            await this.loadPeopleDiscover();
        } catch (e) {
            console.error('Error inviting all:', e);
            alert('Failed to send invites.');
        } finally {
            this.state.onboardingBulkInviting = false;
        }
    }

    openReportsHub() {
        this._applyActiveApp('reports_v2');
        this._syncAppHash('reports_v2');
    }

    get reportsCatalog() {
        return [
            { id: 'attendance', name: 'Attendance Report', category: 'Time & Attendance', description: 'Daily attendance logs and summaries', icon: '📊', color: '91,91,255' },
            { id: 'payroll', name: 'Payroll Report', category: 'Payroll & Expenses', description: 'Payslips, pay register and payout data', icon: '💰', color: '234,179,8' },
            { id: 'leave', name: 'Leave Report', category: 'Time & Attendance', description: 'Leave applications and balances', icon: '🏖', color: '16,185,129' },
            { id: 'directory', name: 'Employee Directory Report', category: 'Core HR', description: 'Full employee directory and profiles', icon: '👥', color: '59,130,246' },
        ];
    }

    openReport(id) {
        if (id === 'directory') {
            this.openPeopleDiscover();
            this.setPeopleTab('directory');
            return;
        }
        this.openSidebarModule(id);
    }

    toggleReportsColumnsMenu() {
        this.state.reports.columnsMenuOpen = !this.state.reports.columnsMenuOpen;
    }

    closeReportsColumnsMenu() {
        this.state.reports.columnsMenuOpen = false;
    }

    toggleReportsColumn(col) {
        this.state.reports.columns[col] = !this.state.reports.columns[col];
    }

    isReportFavorite(id) {
        return this.state.reports.favorites.includes(id);
    }

    toggleReportFavorite(id) {
        const favs = this.state.reports.favorites;
        const idx = favs.indexOf(id);
        if (idx >= 0) {
            favs.splice(idx, 1);
        } else {
            favs.push(id);
        }
        localStorage.setItem('kd_reports_favorites', JSON.stringify(favs));
    }

    toggleReportsFavoritesOnly() {
        this.state.reports.favoritesOnly = !this.state.reports.favoritesOnly;
    }

    get reportsFilteredRows() {
        const { favoritesOnly, favorites } = this.state.reports;
        return this.reportsCatalog.filter((r) => !favoritesOnly || favorites.includes(r.id));
    }

    openCompliance() {
        this._applyActiveApp('compliance_v2');
        this._syncAppHash('compliance_v2');
        if (!this.state.statutoryCompanyId || !Object.keys(this.state.statutoryCompanyId).length) {
            this.loadStatutoryCompanyId();
        }
    }

    async _resolveMyEmployeeId() {
        if (!this.state.myEmployeeId) {
            const res = await this.rpc('/kredily/my_employee_id', {});
            this.state.myEmployeeId = (res && res.employee_id) || null;
            this.state.myEmployeeName = (res && res.name) || '';
        }
        return this.state.myEmployeeId;
    }

    toggleAccountMenu(ev) {
        if (ev) ev.stopPropagation();
        this.state.accountMenuOpen = !this.state.accountMenuOpen;
    }

    openMyProfileFromAccount() {
        this.state.accountMenuOpen = false;
        return this.openMyProfileV2();
    }

    async openMyProfileV2() {
        this._applyActiveApp('my_profile_v2');
        this._syncAppHash('my_profile_v2');
        this.state.myProfileV2.tab = 'personal';
        try { sessionStorage.removeItem('kd_profile_view_emp'); } catch (e) { /* ignore */ }
        const myId = await this._resolveMyEmployeeId();
        if (this.state.myProfileV2.viewingOther || this.state.myProfileV2.empId !== myId) {
            this.state.myProfileV2.data = null;
        }
        this.state.myProfileV2.viewingOther = false;
        this.state.myProfileV2.empId = myId;
        if (myId && !this.state.myProfileV2.data) {
            this.loadMyProfileV2();
        }
    }

    // Admin view: open any employee's full profile in the profile page.
    async openEmployeeProfileV2(empId) {
        const id = parseInt(empId, 10);
        if (!id) return;
        const myId = await this._resolveMyEmployeeId();
        this._applyActiveApp('my_profile_v2');
        this._syncAppHash('my_profile_v2');
        this.state.myProfileV2.tab = 'personal';
        this.state.myProfileV2.data = null;
        this.state.myProfileV2.empId = id;
        this.state.myProfileV2.viewingOther = id !== myId;
        try {
            if (id !== myId) sessionStorage.setItem('kd_profile_view_emp', String(id));
            else sessionStorage.removeItem('kd_profile_view_emp');
        } catch (e) { /* ignore */ }
        this.loadMyProfileV2();
    }

    // Used on a page refresh straight onto the profile app: restore whose profile was open.
    async _initProfileV2() {
        let viewId = null;
        try { viewId = parseInt(sessionStorage.getItem('kd_profile_view_emp') || '', 10) || null; } catch (e) { /* ignore */ }
        const myId = await this._resolveMyEmployeeId();
        this.state.myProfileV2.empId = viewId || myId;
        this.state.myProfileV2.viewingOther = !!viewId && viewId !== myId;
        if (this.state.myProfileV2.empId) this.loadMyProfileV2();
    }

    backToDirectoryFromProfile() {
        this.state.myProfileV2.data = null;
        this.state.myProfileV2.viewingOther = false;
        try { sessionStorage.removeItem('kd_profile_view_emp'); } catch (e) { /* ignore */ }
        this.openPeopleDiscover();
    }

    async loadMyProfileV2() {
        this.state.myProfileV2.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/employee_profile', { employee_id: this.state.myProfileV2.empId });
            this.state.myProfileV2.data = res;
        } catch (e) {
            console.error('Error loading my profile:', e);
        } finally {
            this.state.myProfileV2.loading = false;
        }
    }

    setMyProfileV2Tab(tab) {
        this.state.myProfileV2.tab = tab;
        this.state.myProfileV2.editSection = null;
        if (tab === 'stationery' && !this.state.myProfileV2.letterheads.length) this.loadMyLetterheads();
        if (tab === 'documents' && !this.state.myProfileV2.policies.length) this.loadMyPolicies();
        if (tab === 'attendance' && !['calendar', 'logs', 'my_rule', 'my_requests'].includes(this.state.attV2Tab)) {
            this.setAttV2Tab('logs');
        }
        if (tab === 'leave' && !this.state.myLeaveBalance.length) this.loadMyLeaveBalance();
        if (tab === 'payroll' && !this.state.myPay.loaded && !this.state.myPay.loading) this.loadMyPay();
        if (tab === 'expense' && !this.state.myProfileV2.expenseHub.loaded && !this.state.myProfileV2.expenseHub.loading) this.loadMyExpenseHub();
        if (tab === 'pms' && !this.state.myProfileV2.pms.loaded && !this.state.myProfileV2.pms.loading) this.loadMyPmsAppraisal();
        if (tab === 'file_manager' && !this.state.myProfileV2.fileManager.loaded && !this.state.myProfileV2.fileManager.loading) this.loadFileManager();
    }

    setMyProfileLeaveTab(tab) {
        this.state.myProfileV2.leaveTab = tab;
        if (tab === 'requests' && !this.state.myProfileV2.leaveRequests.loaded) this.loadMyProfileLeaveRequests();
    }

    async loadMyProfileLeaveRequests() {
        this.state.myProfileV2.leaveRequests.loading = true;
        try {
            const res = await this.rpc('/kredily/leave/my_applications', { employee_id: this.state.myProfileV2.empId });
            this.state.myProfileV2.leaveRequests.rows = res.rows || [];
            this.state.myProfileV2.leaveRequests.loaded = true;
        } catch (e) {
            console.error('My leave requests load error:', e);
        } finally {
            this.state.myProfileV2.leaveRequests.loading = false;
        }
    }

    get stationeryTemplates() {
        return ID_STUDIO_TEMPLATES;
    }

    flipIdCard() {
        this.state.myProfileV2.stnFlipId = !this.state.myProfileV2.stnFlipId;
    }

    async downloadCard(kind) {
        const d = this.state.myProfileV2.data || {};
        const empId = this.state.myProfileV2.empId;
        const load = (src) => new Promise((resolve) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = src;
        });
        const logo = await load('/web/image/res.company/1/logo');
        const photo = d.has_photo ? await load(`/web/image/hr.employee/${empId}/image_1920`) : null;
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        const font = 'Inter, -apple-system, "Segoe UI", sans-serif';
        const rr = (x, y, w, h, r) => {
            ctx.beginPath();
            ctx.moveTo(x + r, y);
            ctx.arcTo(x + w, y, x + w, y + h, r);
            ctx.arcTo(x + w, y + h, x, y + h, r);
            ctx.arcTo(x, y + h, x, y, r);
            ctx.arcTo(x, y, x + w, y, r);
            ctx.closePath();
        };
        const address = d.current_address || d.permanent_address || '';
        const wrap = (text, max) => {
            const words = (text || '').split(' ');
            const lines = [];
            let line = '';
            words.forEach((w) => {
                if ((line + ' ' + w).trim().length > max) { lines.push(line.trim()); line = w; } else { line += ' ' + w; }
            });
            if (line.trim()) lines.push(line.trim());
            return lines;
        };
        const drawLogo = (x, y, s) => {
            ctx.fillStyle = '#ffffff';
            rr(x, y, s, s, s * 0.18);
            ctx.fill();
            if (logo) ctx.drawImage(logo, x + s * 0.12, y + s * 0.12, s * 0.76, s * 0.76);
        };
        const name = (d.name || '').toUpperCase();
        const role = d.designation || d.job_title || '';
        if (kind === 'id') {
            canvas.width = 584; canvas.height = 880;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, 584, 880);
            ctx.save();
            rr(0, 0, 584, 880, 32);
            ctx.clip();
            ctx.fillStyle = '#5b5bff';
            ctx.fillRect(0, 0, 584, 350);
            ctx.fillStyle = '#f5f6fb';
            ctx.fillRect(0, 350, 584, 530);
            ctx.restore();
            drawLogo(440, 28, 116);
            ctx.save();
            ctx.beginPath();
            ctx.arc(292, 350, 120, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
            ctx.beginPath();
            ctx.arc(292, 350, 110, 0, Math.PI * 2);
            ctx.clip();
            if (photo) {
                ctx.drawImage(photo, 182, 240, 220, 220);
            } else {
                ctx.fillStyle = '#3b4cc0';
                ctx.fillRect(182, 240, 220, 220);
                ctx.fillStyle = '#ffffff';
                ctx.font = `800 96px ${font}`;
                ctx.textAlign = 'center';
                ctx.fillText((d.name || '?').charAt(0).toUpperCase(), 292, 390);
            }
            ctx.restore();
            ctx.textAlign = 'center';
            ctx.fillStyle = '#0e1116';
            ctx.font = `800 40px ${font}`;
            ctx.fillText(name, 292, 540);
            ctx.fillStyle = '#5b5bff';
            ctx.font = `700 26px ${font}`;
            ctx.fillText(role, 292, 592);
            ctx.fillStyle = '#ffffff';
            ctx.save();
            ctx.shadowColor = 'rgba(15,18,30,.12)';
            ctx.shadowBlur = 12;
            rr(32, 630, 520, 180, 24);
            ctx.fill();
            ctx.restore();
            ctx.textAlign = 'left';
            ctx.fillStyle = '#6b7080';
            ctx.font = `700 20px ${font}`;
            ctx.fillText('EMP ID', 64, 684);
            ctx.fillText('BLOOD GROUP', 64, 764);
            ctx.textAlign = 'right';
            ctx.fillStyle = '#0e1116';
            ctx.font = `800 30px ${font}`;
            ctx.fillText(String(d.employee_code || '-'), 520, 690);
            ctx.fillText(d.blood_group || '-', 520, 770);
            ctx.fillStyle = '#ececf3';
            ctx.fillRect(64, 718, 456, 2);
        } else {
            canvas.width = 760; canvas.height = 446;
            ctx.fillStyle = '#111329';
            rr(0, 0, 760, 446, 32);
            ctx.fill();
            ctx.fillStyle = '#5b5bff';
            ctx.fillRect(40, 0, 680, 8);
            ctx.fillStyle = '#ffffff';
            ctx.font = `800 46px ${font}`;
            ctx.textAlign = 'left';
            ctx.fillText(name, 44, 110);
            ctx.fillStyle = '#a5a8ff';
            ctx.font = `700 26px ${font}`;
            ctx.fillText(role, 44, 152);
            drawLogo(602, 40, 110);
            ctx.fillStyle = 'rgba(255,255,255,.15)';
            ctx.fillRect(44, 290, 672, 2);
            ctx.fillStyle = 'rgba(255,255,255,.9)';
            ctx.font = `600 24px ${font}`;
            let y = 340;
            if (d.mobile_phone) { ctx.fillText('☎ ' + d.mobile_phone, 44, y); y += 38; }
            wrap(address, 60).forEach((l) => { ctx.fillText(l, 44, y); y += 34; });
        }
        canvas.toBlob((blob) => {
            if (!blob) return;
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `${kind === 'id' ? 'ID-Card' : 'Visiting-Card'}-${(d.name || 'employee').replace(/\s+/g, '-')}.png`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }, 'image/png');
    }

    flipVisitingCard() {
        this.state.myProfileV2.stnFlipVc = !this.state.myProfileV2.stnFlipVc;
    }

    get currentCardTemplateName() {
        const id = this.state.myProfileV2.data && this.state.myProfileV2.data.card_template;
        const tpl = ID_STUDIO_TEMPLATES.find((t) => t.id === id);
        return tpl ? tpl.name : (id || 'Default');
    }

    async saveMyCardTemplate(templateId) {
        const data = this.state.myProfileV2.data;
        if (!data || data.card_template === templateId) return;
        try {
            await this.rpc('/kredily/directory/stationery/save_employee', {
                employee_id: this.state.myProfileV2.empId,
                template: templateId,
                color: data.card_color || '',
            });
            data.card_template = templateId;
        } catch (e) {
            console.error('Error saving ID card template:', e);
            alert('Failed to save the ID card template.');
        }
    }

    async loadMyLetterheads() {
        try {
            const rows = await this.rpc('/kredily/letter/templates/list', {});
            this.state.myProfileV2.letterheads = rows || [];
        } catch (e) {
            console.error('Letter templates load error:', e);
        }
    }

    setMyProfileExpenseTab(tab) {
        this.state.myProfileV2.expenseTab = tab;
        if (tab === 'claims' && !this.state.myProfileV2.expenseClaims.loaded) this.loadMyExpenseClaims();
    }

    async loadMyExpenseHub() {
        this.state.myProfileV2.expenseHub.loading = true;
        try {
            const res = await this.rpc('/kredily/expense/my_hub', { employee_id: this.state.myProfileV2.empId });
            this.state.myProfileV2.expenseHub.data = res;
            this.state.myProfileV2.expenseHub.loaded = true;
        } catch (e) {
            console.error('Expense hub load error:', e);
        } finally {
            this.state.myProfileV2.expenseHub.loading = false;
        }
    }

    async loadMyExpenseClaims() {
        this.state.myProfileV2.expenseClaims.loading = true;
        try {
            const res = await this.rpc('/kredily/expense/my_claims', {
                employee_id: this.state.myProfileV2.empId,
                search: this.state.myProfileV2.expenseClaims.search,
            });
            this.state.myProfileV2.expenseClaims.rows = res.rows || [];
            this.state.myProfileV2.expenseClaims.loaded = true;
        } catch (e) {
            console.error('Expense claims load error:', e);
        } finally {
            this.state.myProfileV2.expenseClaims.loading = false;
        }
    }

    onExpenseClaimsSearch(ev) {
        this.state.myProfileV2.expenseClaims.search = ev.target.value;
        this.loadMyExpenseClaims();
    }

    openAddExpenseClaimModal() {
        this.state.myProfileV2.expenseForm = {
            category: 'other', merchant: '', amount: '', claim_date: '', notes: '',
        };
        this.state.myProfileV2.expenseModalOpen = true;
    }

    closeExpenseClaimModal() {
        this.state.myProfileV2.expenseModalOpen = false;
    }

    async saveExpenseClaim() {
        const f = this.state.myProfileV2.expenseForm;
        if (!f.amount || Number(f.amount) <= 0) {
            alert('Please enter a valid amount.');
            return;
        }
        try {
            const res = await this.rpc('/kredily/expense/claim/add', {
                employee_id: this.state.myProfileV2.empId,
                vals: f,
            });
            if (!res.success) {
                alert(res.error || 'Failed to save claim.');
                return;
            }
            this.state.myProfileV2.expenseModalOpen = false;
            this.state.myProfileV2.expenseHub.loaded = false;
            this.state.myProfileV2.expenseClaims.loaded = false;
            await this.loadMyExpenseHub();
            if (this.state.myProfileV2.expenseTab === 'claims') await this.loadMyExpenseClaims();
        } catch (e) {
            console.error('Error saving expense claim:', e);
            alert('Failed to save claim.');
        }
    }

    async loadMyPmsAppraisal() {
        this.state.myProfileV2.pms.loading = true;
        try {
            const res = await this.rpc('/kredily/pms/my_appraisal', { employee_id: this.state.myProfileV2.empId });
            this.state.myProfileV2.pms.data = res;
            this.state.myProfileV2.pms.loaded = true;
        } catch (e) {
            console.error('PMS appraisal load error:', e);
        } finally {
            this.state.myProfileV2.pms.loading = false;
        }
    }

    async loadFileManager() {
        this.state.myProfileV2.fileManager.loading = true;
        try {
            const res = await this.rpc('/kredily/filemanager/list', { search: this.state.myProfileV2.fileManager.search });
            this.state.myProfileV2.fileManager.rows = res.rows || [];
            this.state.myProfileV2.fileManager.loaded = true;
        } catch (e) {
            console.error('File manager load error:', e);
        } finally {
            this.state.myProfileV2.fileManager.loading = false;
        }
    }

    onFileManagerSearch(ev) {
        this.state.myProfileV2.fileManager.search = ev.target.value;
        this.loadFileManager();
    }

    openApplyResignationModal() {
        this.state.myProfileV2.resignationForm = { date: '' };
        this.state.myProfileV2.resignationModalOpen = true;
    }

    closeApplyResignationModal() {
        this.state.myProfileV2.resignationModalOpen = false;
    }

    async applyResignation() {
        const date = this.state.myProfileV2.resignationForm.date;
        if (!date) {
            alert('Please select a resignation date.');
            return;
        }
        this.state.myProfileV2.resignationApplying = true;
        try {
            const res = await this.rpc('/kredily/exit/apply_resignation', {
                employee_id: this.state.myProfileV2.empId,
                resignation_date: date,
            });
            if (!res.success) {
                alert(res.error || 'Failed to submit resignation.');
                return;
            }
            this.state.myProfileV2.resignationModalOpen = false;
            await this.loadMyProfileV2();
        } catch (e) {
            console.error('Error applying for resignation:', e);
            alert('Failed to submit resignation.');
        } finally {
            this.state.myProfileV2.resignationApplying = false;
        }
    }

    openAddEducationModal() {
        this.state.myProfileV2.eduEditId = null;
        this.state.myProfileV2.eduForm = {
            qualification_type: 'graduate', course_name: '', course_type: 'full_time',
            stream: '', course_start_date: '', course_end_date: '', college_name: '', university_name: '',
        };
        this.state.myProfileV2.eduModalOpen = true;
    }

    openEditEducationModal(edu) {
        this.state.myProfileV2.eduEditId = edu.id;
        this.state.myProfileV2.eduForm = Object.assign({}, edu.raw);
        this.state.myProfileV2.eduModalOpen = true;
    }

    closeEducationModal() {
        this.state.myProfileV2.eduModalOpen = false;
        this.state.myProfileV2.eduEditId = null;
    }

    async saveEducation() {
        const editId = this.state.myProfileV2.eduEditId;
        try {
            if (editId) {
                await this.rpc('/kredily/directory/education/update', {
                    record_id: editId,
                    vals: this.state.myProfileV2.eduForm,
                });
                await this.loadMyProfileV2();
                this.closeEducationModal();
                return;
            }
            const res = await this.rpc('/kredily/directory/education/add', {
                employee_id: this.state.myProfileV2.empId,
                vals: this.state.myProfileV2.eduForm,
            });
            this.state.myProfileV2.data.education.push(res.record);
            this.closeEducationModal();
        } catch (e) {
            console.error('Error saving education:', e);
            alert('Failed to save qualification.');
        }
    }

    async deleteEducation(id) {
        if (!confirm('Remove this qualification?')) return;
        try {
            await this.rpc('/kredily/directory/education/delete', { record_id: id });
            this.state.myProfileV2.data.education = this.state.myProfileV2.data.education.filter((r) => r.id !== id);
        } catch (e) {
            console.error('Error deleting education:', e);
        }
    }

    openAddFamilyModal(kind) {
        this.state.myProfileV2.famKind = kind;
        this.state.myProfileV2.famEditId = null;
        this.state.myProfileV2.famForm = { name: '', relationship: 'father', date_of_birth: '', dependant: false, phone_number: '' };
        this.state.myProfileV2.famModalOpen = true;
    }

    openEditFamilyModal(member, kind) {
        this.state.myProfileV2.famKind = kind;
        this.state.myProfileV2.famEditId = member.id;
        this.state.myProfileV2.famForm = Object.assign({}, member.raw);
        this.state.myProfileV2.famModalOpen = true;
    }

    closeFamilyModal() {
        this.state.myProfileV2.famModalOpen = false;
        this.state.myProfileV2.famEditId = null;
    }

    async saveFamilyMember() {
        if (!this.state.myProfileV2.famForm.name) {
            alert('Please enter a name.');
            return;
        }
        const editId = this.state.myProfileV2.famEditId;
        if (editId) {
            try {
                await this.rpc('/kredily/directory/family/update', {
                    record_id: editId,
                    vals: this.state.myProfileV2.famForm,
                });
                await this.loadMyProfileV2();
                this.closeFamilyModal();
            } catch (e) {
                console.error('Error updating family member:', e);
                alert('Failed to save.');
            }
            return;
        }
        try {
            const res = await this.rpc('/kredily/directory/family/add', {
                employee_id: this.state.myProfileV2.empId,
                kind: this.state.myProfileV2.famKind,
                vals: this.state.myProfileV2.famForm,
            });
            const key = this.state.myProfileV2.famKind === 'emergency' ? 'emergency_contacts' : 'family_members';
            this.state.myProfileV2.data[key].push(res.record);
            this.closeFamilyModal();
        } catch (e) {
            console.error('Error saving family member:', e);
            alert('Failed to save.');
        }
    }

    async deleteFamilyMember(id, kind) {
        if (!confirm('Remove this entry?')) return;
        try {
            await this.rpc('/kredily/directory/family/delete', { record_id: id });
            const key = kind === 'emergency' ? 'emergency_contacts' : 'family_members';
            this.state.myProfileV2.data[key] = this.state.myProfileV2.data[key].filter((r) => r.id !== id);
        } catch (e) {
            console.error('Error deleting family member:', e);
        }
    }

    openAddDocumentModal(category = 'id_proof') {
        this.state.myProfileV2.docForm = {
            category, doc_type: '', doc_id_number: '', description: '',
            use_for_photo_id: false, use_for_dob: false,
            use_for_current_address: false, use_for_permanent_address: false,
        };
        this.state.myProfileV2.docModalOpen = true;
    }

    async loadMyPolicies() {
        try {
            const res = await this.rpc('/kredily/my_profile/policies', {});
            this.state.myProfileV2.policies = res.rows || [];
        } catch (e) {
            console.error('Policies load error:', e);
        }
    }

    /* Accept flow (Kredily eSign): Accept -> Send OTP by email -> enter code -> accepted. */
    async acceptMyPolicy(id) {
        this.state.myProfileV2.otp = { policyId: id, sent: false, code: '', masked: '', error: '', busy: true };
        try {
            const res = await this.rpc('/kredily/my_profile/policy/send_otp', { policy_id: id });
            if (res.success) {
                this.state.myProfileV2.otp.sent = true;
                this.state.myProfileV2.otp.masked = res.masked;
            } else {
                this.state.myProfileV2.otp.error = res.error || 'Could not send the code.';
            }
        } catch (e) {
            console.error('Send OTP error:', e);
            this.state.myProfileV2.otp.error = 'Could not send the code.';
        } finally {
            this.state.myProfileV2.otp.busy = false;
        }
    }

    cancelMyPolicyOtp() {
        this.state.myProfileV2.otp = { policyId: null, sent: false, code: '', masked: '', error: '', busy: false };
    }

    async verifyMyPolicyOtp() {
        const otp = this.state.myProfileV2.otp;
        otp.busy = true;
        otp.error = '';
        try {
            const res = await this.rpc('/kredily/my_profile/policy/verify_otp', { policy_id: otp.policyId, code: otp.code });
            if (res.success) {
                this.cancelMyPolicyOtp();
                await this.loadMyPolicies();
            } else {
                otp.error = res.error || 'Wrong code.';
            }
        } catch (e) {
            console.error('Verify OTP error:', e);
            otp.error = 'Could not verify the code.';
        } finally {
            otp.busy = false;
        }
    }

    myDocsByCategory(cat) {
        return this.state.myProfileV2.data.documents.filter((d) => d.category === cat);
    }

    myProofLinked(flag) {
        return this.state.myProfileV2.data.documents.some((d) => d[flag]);
    }

    closeDocumentModal() {
        this.state.myProfileV2.docModalOpen = false;
    }

    async saveDocument() {
        if (!this.state.myProfileV2.docForm.doc_type) {
            alert('Please enter a document type.');
            return;
        }
        try {
            const res = await this.rpc('/kredily/directory/document/add', {
                employee_id: this.state.myProfileV2.empId,
                vals: this.state.myProfileV2.docForm,
            });
            this.state.myProfileV2.data.documents.push(res.record);
            this.closeDocumentModal();
        } catch (e) {
            console.error('Error saving document:', e);
            alert('Failed to save document.');
        }
    }

    async deleteDocument(id) {
        if (!confirm('Remove this document?')) return;
        try {
            await this.rpc('/kredily/directory/document/delete', { record_id: id });
            this.state.myProfileV2.data.documents = this.state.myProfileV2.data.documents.filter((r) => r.id !== id);
        } catch (e) {
            console.error('Error deleting document:', e);
        }
    }

    startEditBasicInfo() {
        const d = this.state.myProfileV2.data;
        if (!this.state.onboardOptionsLoaded) this.loadOnboardOptions();
        this.state.myProfileV2.basicForm = {
            employee_code: d.raw_employee_code || '',
            employee_type: d.raw_employee_type || '',
            date_of_joining: d.raw_date_of_joining || '',
            work_location: d.raw_work_location || '',
            work_experience_years: d.work_experience_years || 0,
            work_experience_months: d.work_experience_months || 0,
            probation_period: d.probation_period || '',
            probation_status: d.raw_probation_status || '',
            billing_status: d.raw_billing_status || 'non_billable',
        };
        this.state.myProfileV2.editSection = 'basic_info';
    }

    cancelEditBasicInfo() {
        this.state.myProfileV2.editSection = null;
        this.state.myProfileV2.basicForm = {};
    }

    async saveBasicInfo() {
        this.state.myProfileV2.saving = true;
        try {
            const res = await this.rpc('/kredily/directory/update_profile', {
                employee_id: this.state.myProfileV2.empId,
                section: 'basic_info',
                vals: { ...this.state.myProfileV2.basicForm },
            });
            if (!res.success) {
                alert(res.error || 'Failed to save basic info.');
                return;
            }
            await this.loadMyProfileV2();
            this.cancelEditBasicInfo();
        } catch (e) {
            console.error('Error saving basic info:', e);
            alert('Failed to save basic info.');
        } finally {
            this.state.myProfileV2.saving = false;
        }
    }

    startEditWorkInfo() {
        const d = this.state.myProfileV2.data;
        if (!this.state.onboardOptionsLoaded) this.loadOnboardOptions();
        this.state.myProfileV2.workForm = {
            designation: d.raw_designation_id || '',
            job_title: d.job_title || '',
            department: d.raw_department_id || '',
            sub_department: d.sub_department || '',
        };
        this.state.myProfileV2.editSection = 'work_info';
    }

    cancelEditWorkInfo() {
        this.state.myProfileV2.editSection = null;
        this.state.myProfileV2.workForm = {};
    }

    async saveWorkInfo() {
        await this._saveMyProfileSection('work_info', this.state.myProfileV2.workForm, () => this.cancelEditWorkInfo());
    }

    startEditResignation() {
        const d = this.state.myProfileV2.data;
        this.state.myProfileV2.resignForm = {
            employee_status: d.employee_status === 'Inactive' ? 'inactive' : 'active',
            resignation_date: d.raw_resignation_date || '',
            resignation_status: d.raw_resignation_status || 'none',
            notice_period: d.notice_period || '',
            last_working_day: d.raw_last_working_day || '',
        };
        this.state.myProfileV2.editSection = 'resignation';
    }

    cancelEditResignation() {
        this.state.myProfileV2.editSection = null;
        this.state.myProfileV2.resignForm = {};
    }

    async saveResignation() {
        const f = this.state.myProfileV2.resignForm;
        if (f.employee_status === 'inactive' && !f.last_working_day) {
            alert('Please enter the Last Working Day to make the employee inactive.');
            return;
        }
        await this._saveMyProfileSection('resignation', f, () => this.cancelEditResignation());
    }

    async _saveMyProfileSection(section, vals, onDone) {
        this.state.myProfileV2.saving = true;
        try {
            const res = await this.rpc('/kredily/directory/update_profile', {
                employee_id: this.state.myProfileV2.empId,
                section,
                vals: { ...vals },
            });
            if (!res.success) {
                alert(res.error || 'Failed to save.');
                return;
            }
            await this.loadMyProfileV2();
            onDone();
        } catch (e) {
            console.error('Error saving ' + section + ':', e);
            alert('Failed to save.');
        } finally {
            this.state.myProfileV2.saving = false;
        }
    }

    startEditProfileSection(section) {
        this.openUpdateInfoModal();
        this.state.myProfileV2.updateModalOpen = false;
        this.state.myProfileV2.editSection = section;
    }

    openUpdateInfoModal() {
        const d = this.state.myProfileV2.data;
        this.state.myProfileV2.updateForm = {
            first_name: d.first_name || '',
            middle_name: d.middle_name || '',
            last_name: d.last_name || '',
            dob: d.raw_dob || '',
            gender: d.raw_gender || '',
            blood_group: d.raw_blood_group || '',
            marital: d.raw_marital || '',
            disabled: d.disabled ? 'yes' : 'no',
            work_email: d.work_email || '',
            private_email: d.private_email || '',
            work_phone: d.work_phone || '',
            mobile_phone: d.mobile_phone || '',
            curr_address_line1: d.curr_address_line1 || '',
            curr_address_line2: d.curr_address_line2 || '',
            curr_city: d.curr_city || '',
            curr_state: d.curr_state || '',
            curr_country: d.curr_country || '',
            curr_pincode: d.curr_pincode || '',
            same_as_current: !!d.same_as_current,
            perm_address_line1: d.perm_address_line1 || '',
            perm_address_line2: d.perm_address_line2 || '',
            perm_city: d.perm_city || '',
            perm_state: d.perm_state || '',
            perm_country: d.perm_country || '',
            perm_pincode: d.perm_pincode || '',
            customFieldValues: Object.fromEntries((d.custom_fields || []).map((f) => [f.id, f.value || ''])),
        };
        this.state.myProfileV2.updateModalOpen = true;
    }

    openUpdateInfoInline() {
        // Real Kredily: Update info opens the Personal tab's editable form in place (no popup).
        this.setMyProfileV2Tab('personal');
        this.startEditProfileSection('personal');
    }

    onCustomFieldValueChange(fieldId, ev) {
        this.state.myProfileV2.updateForm.customFieldValues[fieldId] = ev.target.value;
    }

    closeUpdateInfoModal() {
        this.state.myProfileV2.updateModalOpen = false;
        this.state.myProfileV2.editSection = null;
    }

    onUpdateFormDisabledChange(ev) {
        this.state.myProfileV2.updateForm.disabled = ev.target.checked ? 'yes' : 'no';
    }

    onUpdateFormSameAsCurrentChange(ev) {
        this.state.myProfileV2.updateForm.same_as_current = ev.target.checked;
    }

    async saveUpdateInfo() {
        const f = this.state.myProfileV2.updateForm;
        const d = this.state.myProfileV2.data;
        const section = this.state.myProfileV2.editSection;
        // Only send what is actually being edited / changed, so an unrelated field
        // (e.g. an email that already exists elsewhere) can't block the save.
        const contactChanged = ['work_email', 'private_email', 'work_phone', 'mobile_phone']
            .some((k) => (f[k] || '') !== (d[k] || ''));
        const savePersonal = section === 'personal' || !section;
        const saveContact = section === 'contact' || (!section && contactChanged);
        const saveAddress = section === 'address';
        this.state.myProfileV2.saving = true;
        try {
            if (savePersonal) {
                const personalRes = await this.rpc('/kredily/directory/update_profile', {
                    employee_id: this.state.myProfileV2.empId,
                    section: 'personal',
                    vals: {
                        first_name: f.first_name, middle_name: f.middle_name, last_name: f.last_name,
                        dob: f.dob, gender: f.gender, blood_group: f.blood_group, marital: f.marital,
                        disabled: f.disabled,
                    },
                });
                if (!personalRes.success) {
                    alert(personalRes.error || 'Failed to save personal info.');
                    return;
                }
            }
            if (saveContact) {
                const contactRes = await this.rpc('/kredily/directory/update_profile', {
                    employee_id: this.state.myProfileV2.empId,
                    section: 'contact',
                    vals: {
                        work_email: f.work_email, private_email: f.private_email,
                        work_phone: f.work_phone, mobile_phone: f.mobile_phone,
                    },
                });
                if (!contactRes.success) {
                    alert(contactRes.error || 'Failed to save contact info.');
                    return;
                }
            }
            if (saveAddress) {
                const addressRes = await this.rpc('/kredily/directory/update_profile', {
                    employee_id: this.state.myProfileV2.empId,
                    section: 'address',
                    vals: {
                        curr_address_line1: f.curr_address_line1,
                        curr_address_line2: f.curr_address_line2,
                        curr_city: f.curr_city,
                        curr_state: f.curr_state,
                        curr_country: f.curr_country,
                        curr_pincode: f.curr_pincode,
                        same_as_current: f.same_as_current,
                        perm_address_line1: f.perm_address_line1,
                        perm_address_line2: f.perm_address_line2,
                        perm_city: f.perm_city,
                        perm_state: f.perm_state,
                        perm_country: f.perm_country,
                        perm_pincode: f.perm_pincode,
                    },
                });
                if (!addressRes.success) {
                    alert(addressRes.error || 'Failed to save address.');
                    return;
                }
            }
            if (section === 'custom_fields') {
                for (const [fieldId, value] of Object.entries(f.customFieldValues || {})) {
                    const cfRes = await this.rpc('/kredily/directory/employee_custom_field/update', {
                        employee_id: this.state.myProfileV2.empId,
                        field_id: fieldId,
                        value,
                    });
                    if (!cfRes.success) {
                        alert(cfRes.error || 'Failed to save custom fields.');
                        return;
                    }
                }
            }
            await this.loadMyProfileV2();
            this.closeUpdateInfoModal();
        } catch (e) {
            console.error('Error updating profile:', e);
            alert('Failed to update profile.');
        } finally {
            this.state.myProfileV2.saving = false;
        }
    }

    get myProfileV2TenureMonths() {
        const d = this.state.myProfileV2.data;
        if (!d || !d.raw_date_of_joining) return 0;
        const joined = new Date(d.raw_date_of_joining);
        const now = new Date();
        let months = (now.getFullYear() - joined.getFullYear()) * 12 + (now.getMonth() - joined.getMonth());
        if (now.getDate() < joined.getDate()) months -= 1;
        return Math.max(0, months);
    }

    get myProfileV2TenureLabel() {
        const months = this.myProfileV2TenureMonths;
        return `${Math.floor(months / 12)} YR ${months % 12} MO`;
    }

    get myProfileV2TenurePercent() {
        return Math.min(100, Math.round((this.myProfileV2TenureMonths / 12) * 100));
    }

    get attTrendSvgPoints() {
        const trend = (this.state.attInsights.data && this.state.attInsights.data.trend) || [];
        if (!trend.length) return '';
        const maxHours = Math.max(8, ...trend.map((t) => t.hours || 0));
        const stepX = trend.length > 1 ? 300 / (trend.length - 1) : 0;
        return trend.map((t, i) => {
            const x = i * stepX;
            const y = 90 - ((t.hours || 0) / maxHours) * 80;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
        }).join(' ');
    }

    get attTrendFirstLastDates() {
        const trend = (this.state.attInsights.data && this.state.attInsights.data.trend) || [];
        if (!trend.length) return { first: '', mid: '', last: '' };
        return {
            first: trend[0].date,
            mid: trend[Math.floor(trend.length / 2)].date,
            last: trend[trend.length - 1].date,
        };
    }

    get myProfileV2CompletePercent() {
        const d = this.state.myProfileV2.data;
        if (!d) return 0;
        const fields = [
            d.raw_dob, d.raw_gender, d.raw_blood_group, d.raw_marital,
            d.work_email, d.private_email, d.work_phone, d.mobile_phone,
            d.current_address, d.employee_type, d.work_location,
            d.probation_status, d.work_experience, d.billing_status,
        ];
        const filled = fields.filter((v) => v).length;
        return Math.round((filled / fields.length) * 100);
    }

    async loadPeopleDiscover() {
        this.state.peopleDiscover.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/data', {
                search: '', filters: { include_inactive: true }, page: 1, per_page: 200, sort_by: 'name', sort_dir: 'asc',
            });
            this.state.peopleDiscover.rows = res.rows || [];
            this.state.peopleDiscover.mobileUsersCount = res.mobile_users_count || 0;
            this.state.peopleDiscover.signedInCount = res.signed_in_count || 0;
            this.state.peopleDiscover.notSignedInCount = res.not_signed_in_count || 0;
            this.state.peopleDiscover.loaded = true;
        } catch (e) {
            console.error('Error loading people directory:', e);
        } finally {
            this.state.peopleDiscover.loading = false;
        }
    }

    setPeopleTab(tab) {
        this.state.peopleDiscover.tab = tab;
        if (tab === 'network' && !this.state.myNetwork.loaded) {
            this.loadMyNetwork();
        }
    }

    setPeopleFilter(loc) {
        this.state.peopleDiscover.filter = loc;
    }

    onPeopleSearchInput(ev) {
        this.state.peopleDiscover.search = ev.target.value;
    }

    onDirSearchInput(ev) {
        this.state.peopleDiscover.dirSearch = ev.target.value;
    }

    openFullDirectory() {
        this.action.doAction('kredily.action_kredily_directory');
    }

    toggleDirSort() {
        this.state.peopleDiscover.dirSortDir = this.state.peopleDiscover.dirSortDir === 'asc' ? 'desc' : 'asc';
    }

    toggleDirFilterMenu() {
        this.state.peopleDiscover.dirFilterOpen = !this.state.peopleDiscover.dirFilterOpen;
    }

    closeDirFilterMenu() {
        this.state.peopleDiscover.dirFilterOpen = false;
    }

    setDirStatusFilter(val) {
        this.state.peopleDiscover.dirStatusFilter = val;
    }

    setDirDeptFilter(val) {
        this.state.peopleDiscover.dirDeptFilter = val;
    }

    get dirColumnDefs() {
        return [
            ['department', 'Department'],
            ['designation', 'Designation'],
            ['grade', 'Grade'],
            ['manager', 'Employee Manager'],
            ['email', 'Email'],
            ['phone', 'Phone'],
        ];
    }

    toggleDirColumnsMenu() {
        this.state.peopleDiscover.dirColumnsMenuOpen = !this.state.peopleDiscover.dirColumnsMenuOpen;
    }

    closeDirColumnsMenu() {
        this.state.peopleDiscover.dirColumnsMenuOpen = false;
    }

    toggleDirColumn(col) {
        this.state.peopleDiscover.dirColumns[col] = !this.state.peopleDiscover.dirColumns[col];
    }

    setDirViewMode(mode) {
        this.state.peopleDiscover.dirViewMode = mode;
    }

    isFavoriteEmployee(id) {
        return this.state.peopleDiscover.favorites.includes(id);
    }

    toggleFavoriteEmployee(id) {
        const favs = this.state.peopleDiscover.favorites;
        const idx = favs.indexOf(id);
        if (idx >= 0) {
            favs.splice(idx, 1);
        } else {
            favs.push(id);
        }
        localStorage.setItem('kd_directory_favorites', JSON.stringify(favs));
    }

    toggleDirFavoritesOnly() {
        this.state.peopleDiscover.dirFavoritesOnly = !this.state.peopleDiscover.dirFavoritesOnly;
    }

    get directoryDeptOptions() {
        const set = new Set();
        for (const r of this.state.peopleDiscover.rows) {
            if (r.department) set.add(r.department);
        }
        return Array.from(set);
    }

    get directoryActiveFilterCount() {
        const { dirStatusFilter, dirDeptFilter } = this.state.peopleDiscover;
        let n = 0;
        if (dirStatusFilter !== 'all') n++;
        if (dirDeptFilter !== 'all') n++;
        return n;
    }

    async loadMyNetwork() {
        this.state.myNetwork.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/my_network', {});
            this.state.myNetwork.manager = res.manager || null;
            this.state.myNetwork.skipLevel = res.skip_level || null;
            this.state.myNetwork.directReports = res.direct_reports || [];
            this.state.myNetwork.loaded = true;
        } catch (e) {
            console.error('Error loading my network:', e);
        } finally {
            this.state.myNetwork.loading = false;
        }
    }

    _parseDMY(s) {
        if (!s) return null;
        const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
        const parts = s.split(' ');
        if (parts.length !== 3) return null;
        const day = parseInt(parts[0], 10);
        const month = MONTHS[parts[1]];
        const year = parseInt(parts[2], 10);
        if (month === undefined || isNaN(day) || isNaN(year)) return null;
        return { day, month, year };
    }

    get directoryFilteredRows() {
        const { dirSearch, dirStatusFilter, dirDeptFilter, dirSortDir, dirFavoritesOnly, favorites } = this.state.peopleDiscover;
        const q = (dirSearch || '').toLowerCase().trim();
        let rows = this.state.peopleDiscover.rows.filter((r) => {
            if (dirFavoritesOnly && !favorites.includes(r.id)) return false;
            if (dirStatusFilter !== 'all' && r.status !== dirStatusFilter) return false;
            if (dirDeptFilter !== 'all' && r.department !== dirDeptFilter) return false;
            if (!q) return true;
            return (r.name || '').toLowerCase().includes(q)
                || (r.emp_code || '').toLowerCase().includes(q)
                || (r.department || '').toLowerCase().includes(q)
                || (r.location || '').toLowerCase().includes(q);
        });
        rows = [...rows].sort((a, b) => {
            const cmp = (a.name || '').localeCompare(b.name || '');
            return dirSortDir === 'asc' ? cmp : -cmp;
        });
        return rows;
    }

    get newJoinersList() {
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - 30);
        return this.state.peopleDiscover.rows.filter((r) => {
            const d = this._parseDMY(r.date_of_joining);
            if (!d) return false;
            return new Date(d.year, d.month, d.day) >= cutoff;
        });
    }

    get weeklyCelebrationsList() {
        const now = new Date();
        const startOfWeek = new Date(now);
        startOfWeek.setDate(now.getDate() - now.getDay());
        startOfWeek.setHours(0, 0, 0, 0);
        const endOfWeek = new Date(startOfWeek);
        endOfWeek.setDate(startOfWeek.getDate() + 7);
        const results = [];
        for (const r of this.state.peopleDiscover.rows) {
            const b = this._parseDMY(r.dob);
            if (!b) continue;
            const thisYearBday = new Date(now.getFullYear(), b.month, b.day);
            if (thisYearBday >= startOfWeek && thisYearBday < endOfWeek) {
                results.push(r);
            }
        }
        return results;
    }

    get peopleLocationFilters() {
        const set = new Set();
        for (const r of this.state.peopleDiscover.rows) {
            if (r.location) set.add(r.location);
        }
        return Array.from(set);
    }

    personTenureLabel(row) {
        if (!row || !row.date_of_joining_raw) return '';
        const joined = new Date(row.date_of_joining_raw);
        if (isNaN(joined.getTime())) return '';
        const years = (Date.now() - joined.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
        return `${Math.max(0, years).toFixed(1)}y`;
    }

    get peopleFilteredRows() {
        const { rows, search, filter } = this.state.peopleDiscover;
        const q = (search || '').toLowerCase().trim();
        return rows.filter((r) => {
            if (filter !== 'all' && r.location !== filter) return false;
            if (!q) return true;
            return (r.name || '').toLowerCase().includes(q)
                || (r.department || '').toLowerCase().includes(q)
                || (r.location || '').toLowerCase().includes(q)
                || (r.designation || '').toLowerCase().includes(q);
        });
    }

    // Applies an activeApp switch (state + any per-module data loads),
    // without touching browser history. Shared by user-triggered
    // navigation and by the popstate handler restoring a prior state.
    _applyActiveApp(module) {
        this.state.activeApp = module;
        if (module === 'attendance') {
            this.loadAttLogs();
        }
        if (module === 'company') {
            this.loadCompanyProfile();
        }
    }

    // Reflects the active module in the URL hash (kd_app=...) so the
    // browser back/forward buttons can move between them. The first
    // sync replaces the current history entry (no extra back-stop for
    // the initial view); later switches push a new entry.
    _syncAppHash(module) {
        if (this._hashInitialized) {
            this.router.pushState({ kd_app: module });
        } else {
            this.router.replaceState({ kd_app: module });
            this._hashInitialized = true;
        }
    }

    _hideOdooChrome() {
        if (!document.getElementById('kd-chrome-hide-style')) {
            const style = document.createElement('style');
            style.id = 'kd-chrome-hide-style';
            style.textContent = `
                .o_main_navbar, nav.o_main_navbar,
                .o_control_panel, .o_cp_top, .o_cp_bottom {
                    visibility: hidden !important;
                    pointer-events: none !important;
                    height: 0 !important;
                    overflow: hidden !important;
                }
                .o_web_client { padding-top: 0 !important; }
                .o_action_manager, .o_action { height: 100vh !important; }
            `;
            document.head.appendChild(style);
        }
    }

    _showOdooChrome() {
        const style = document.getElementById('kd-chrome-hide-style');
        if (style) style.remove();
    }

    toggleMenuDrawer() {
        this.state.showMenuDrawer = !this.state.showMenuDrawer;
    }

    toggleSidebarCollapse() {
        this.state.sidebarCollapsed = !this.state.sidebarCollapsed;
        localStorage.setItem('kd_sidebar_collapsed', this.state.sidebarCollapsed ? '1' : '0');
    }

    toggleSceneMenu() {
        this.state.sceneMenuOpen = !this.state.sceneMenuOpen;
    }

    closeSceneMenu() {
        this.state.sceneMenuOpen = false;
    }

    setLearnTab(tab) {
        this.state.learnTab = tab;
    }

    setLearnEmpTab(tab) {
        this.state.learnEmpTab = tab;
    }

    setLearnFilter(f) {
        this.state.learnFilter = f;
    }

    setLearnCat(cat) {
        this.state.learnExploreCat = cat;
    }

    onLearnSearch(ev) {
        this.state.learnExploreQuery = ev.target.value;
    }

    onLearnSearchKey(ev) {
        if (ev.key === 'Enter') this.submitLearnSearch();
    }

    submitLearnSearch() {
        this.state.learnExploreQuery = (this.state.learnExploreQuery || '').trim();
    }

    toggleLearnEnroll(id) {
        const item = this.state.learnCatalog.find((c) => c.id === id);
        if (!item) return;
        item.enrolled = !item.enrolled;
    }

    continueLearn(id) {
        const item = this.state.learnCatalog.find((c) => c.id === id);
        if (!item || item.progress >= 100) return;
        item.progress = Math.min(100, item.progress + 10);
    }

    get learnCategories() {
        return ['All', 'Onboarding', 'Compliance', 'Sales', 'Tools', 'Soft Skills', 'Management', 'Product', 'Support'];
    }

    get learnHasEnrolled() {
        return this.state.learnCatalog.some((c) => c.enrolled);
    }

    get learnExploreJourneys() {
        return this.learnExploreItems.filter((c) => c.type === 'Journey');
    }

    get learnExploreCourses() {
        return this.learnExploreItems.filter((c) => c.type === 'Course');
    }

    get learnCalendarTitle() {
        const now = new Date();
        return now.toLocaleString('en-US', { month: 'long', year: 'numeric' });
    }

    get learnCalendarDays() {
        const now = new Date();
        const first = new Date(now.getFullYear(), now.getMonth(), 1);
        const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
        const cells = [];
        for (let i = 0; i < first.getDay(); i++) cells.push({ key: 'b' + i, d: '', today: false });
        for (let d = 1; d <= daysInMonth; d++) {
            cells.push({ key: 'd' + d, d: d, today: d === now.getDate() });
        }
        return cells;
    }

    get learnMyItems() {
        const mine = this.state.learnCatalog.filter((c) => c.enrolled);
        const f = this.state.learnFilter;
        if (f === 'progress') return mine.filter((c) => c.progress > 0 && c.progress < 100);
        if (f === 'done') return mine.filter((c) => c.progress >= 100);
        if (f === 'notstarted') return mine.filter((c) => c.progress === 0);
        return mine;
    }

    get learnExploreItems() {
        const q = (this.state.learnExploreQuery || '').trim().toLowerCase();
        const cat = this.state.learnExploreCat;
        return this.state.learnCatalog.filter((c) =>
            (cat === 'All' || c.cat === cat) && (!q || c.title.toLowerCase().includes(q)));
    }

    get learnDoneCount() {
        return this.state.learnCatalog.filter((c) => c.progress >= 100).length;
    }

    get learnWeeklyPct() {
        return 0;
    }

    get learnBadgeCount() {
        return this.state.learnBadges.filter((b) => b.earned).length;
    }

    get learnMonthLabel() {
        return new Date().toLocaleString('en-US', { month: 'long' });
    }

    setScene(scene) {
        // Night is the dark theme in the real Kredily; other scenes use the light theme.
        if (scene === 'night') {
            this.state.darkMode = true;
        } else if (this.state.scene === 'night') {
            this.state.darkMode = false;
        }
        this.state.scene = scene;
        localStorage.setItem('kd_scene', scene);
        localStorage.setItem('kd_dark_mode', this.state.darkMode ? '1' : '0');
    }

    setWeather(weather) {
        this.state.weather = weather;
        localStorage.setItem('kd_weather', weather);
    }

    toggleDarkMode() {
        this.state.darkMode = !this.state.darkMode;
        localStorage.setItem('kd_dark_mode', this.state.darkMode ? '1' : '0');
    }

    get sceneIcon() {
        const icons = { dawn: '🌅', morning: '☀️', midday: '🔆', afternoon: '🌤', dusk: '🌇', night: '🌙' };
        return icons[this.state.scene] || '☀️';
    }

    get weatherRainDrops() {
        const w = this.state.weather;
        if (w === 'storm') return WEATHER_RAIN_DROPS;
        if (w === 'rain') return WEATHER_RAIN_DROPS.slice(0, 45);
        return [];
    }
    get weatherSnowFlakes() {
        return this.state.weather === 'snow' ? WEATHER_SNOW_FLAKES : [];
    }
    get weatherCloudPuffs() {
        return this.state.weather === 'cloudy' ? WEATHER_CLOUD_PUFFS : [];
    }

    dismissNewDashboardBanner() {
        this.state.showNewDashboardBanner = false;
    }

    switchToNewDashboard() {
        this.state.uiVersion = 'new';
        localStorage.setItem('kd_ui_version', 'new');
        this.dismissNewDashboardBanner();
    }

    switchToClassicDashboard() {
        this.state.uiVersion = 'legacy';
        localStorage.setItem('kd_ui_version', 'legacy');
        this.state.showNewDashboardBanner = true;
    }

    closeMenuDrawer() {
        this.state.showMenuDrawer = false;
    }

    toggleMenuGroup(key) {
        this.state.menuDrawerOpenGroups[key] = !this.state.menuDrawerOpenGroups[key];
    }

    formatNumber(val) {
        if (val === undefined || val === null) return '0';
        return Number(val).toLocaleString('en-IN');
    }

    formatDDMMYYYY(isoDate) {
        if (!isoDate) return '';
        const parts = String(isoDate).split('-');
        if (parts.length !== 3) return isoDate;
        const [y, m, d] = parts;
        return `${d}/${m}/${y}`;
    }

    _todayIso() {
        const d = new Date();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        return `${d.getFullYear()}-${mm}-${dd}`;
    }

    // ── Safe named handlers for native <input>/<select> t-on-change ──
    // (inline arrow functions on these elements crash with "vNNN is not a
    // function" in this OWL build; bare method references are the fix)
    onAsAssignEffectiveDateChange(ev) { this.state.asAssignEffectiveDate = ev.target.value; }
    onAsEditEffectiveDateChange(ev) { this.state.asEditEffectiveDate = ev.target.value; }
    // The top-right "Effective Date" field is shared UI shown above all three
    // Payroll Settings sub-tabs, but each sub-tab (Pay Settings, Pay Days
    // Calculation, Access Control) has its own backend-configured date.
    // This getter/handler pair routes the shared input to whichever date
    // belongs to the currently active sub-tab, so switching tabs instantly
    // shows that tab's own date with no cross-tab state conflicts.
    get activeAdvEffDate() {
        if (this.state.activePayTab === 'pay_days') return this.state.payDaysEffDate;
        if (this.state.activePayTab === 'access_control') return this.state.accessControlEffDate;
        return this.state.advEffDate;
    }
    onAdvEffDateInputChange(ev) {
        const val = ev.target.value;
        if (this.state.activePayTab === 'pay_days') {
            this.state.payDaysEffDate = val;
            this.state.payDaysDirty = true;
        } else if (this.state.activePayTab === 'access_control') {
            this.state.accessControlEffDate = val;
            this.state.accessControlDirty = true;
        } else {
            this.state.advEffDate = val;
            this.state.paySettingsDirty = true;
            this.onAdvEffDateChange(ev);
        }
    }
    onPfEffDateChange(ev) { this.state.pfEffDate = ev.target.value; this.state.pfSettingsDirty = true; }
    onPfEmployeeContribChange(ev) { this.state.pfEmployeeContrib = ev.target.value; this.state.pfSettingsDirty = true; }
    onPfFixedAmountChange(ev) { this.state.pfFixedAmount = ev.target.value; this.state.pfSettingsDirty = true; }
    onEsiEffDateChange(ev) { this.state.esiEffDate = ev.target.value; this.state.esiSettingsDirty = true; }
    onPtEffDateChange(ev) { this.state.ptEffDate = ev.target.value; this.state.ptSettingsDirty = true; }
    onPtOverviewPageSizeChange(ev) {
        this.state.ptOverviewPageSize = parseInt(ev.target.value);
        this.state.ptOverviewPage = 1;
    }
    onDeclMonthFromChange(ev) { this.state.declMonthFrom = ev.target.value; }
    onDeclMonthToChange(ev) { this.state.declMonthTo = ev.target.value; }
    onDeclCutoffMonthChange(ev) { this.state.declCutoffMonth = ev.target.value; }
    onDeclCutoffDayChange(ev) { this.state.declCutoffDay = ev.target.value; }
    onDeclYearlyFromChange(ev) { this.state.declYearlyFrom = ev.target.value; }
    onDeclYearlyToChange(ev) { this.state.declYearlyTo = ev.target.value; }
    onDeclWindowTypeChange(ev) { this.state.declMonthlyYearly = ev.target.value; }
    async onDeclAppliesToChange(ev) {
        this.state.declApplyAll = ev.target.value === 'all';
        if (!this.state.declApplyAll && this.state.declAllEmployees.length === 0) {
            await this.loadDeclApplyEmployees();
        }
    }
    async loadDeclApplyEmployees() {
        this.state.declEmpListLoading = true;
        try {
            const res = await this.rpc('/kredily/payout_settings/employees', { search: this.state.declEmpSearch });
            this.state.declAllEmployees = res || [];
        } catch (e) {
            console.error('Declaration applies-to employee list load error:', e);
        } finally {
            this.state.declEmpListLoading = false;
        }
    }
    onDeclEmpSearchInput(ev) { this.state.declEmpSearch = ev.target.value; this.loadDeclApplyEmployees(); }
    toggleDeclEmpSelected(id) {
        const idx = this.state.declSelectedEmpIds.indexOf(id);
        if (idx === -1) this.state.declSelectedEmpIds.push(id);
        else this.state.declSelectedEmpIds.splice(idx, 1);
    }
    toggleDontConsiderHraDefault() { this.state.dontConsiderHraDefault = !this.state.dontConsiderHraDefault; }
    toggleOneTimePaymentTaxable() { this.state.oneTimePaymentTaxable = !this.state.oneTimePaymentTaxable; }
    onPayoutEmpPerPageChange(ev) {
        this.state.payoutEmpPerPage = parseInt(ev.target.value);
        this.state.payoutEmpPage = 1;
    }
    onPayoutEditEffectiveDateChange(ev) { this.state.payoutEditForm.effective_date = ev.target.value; }
    onPayoutEditPaymentModeChange(ev) { this.state.payoutEditForm.payment_mode = ev.target.value; }
    onDialogComponentTypeChange(ev) { this.onDialogFieldChange('component_type', ev); }
    onDialogComponentNameChange(ev) { this.onDialogFieldChange('component_name', ev); }
    onDialogTillMonthChange(ev) { this.onDialogFieldChange('till_month', ev); }
    onIndivPfDateJoinedChange(ev) { this.state.indivPfDateJoined = ev.target.value; }
    onIndivPfEffDateChange(ev) { this.state.indivPfEffDate = ev.target.value; }
    onIndivEsiEffDateChange(ev) { this.state.indivEsiEffDate = ev.target.value; }
    onAdhocCompAdhocTypeChange(ev) { this.state.adhocCompForm.adhoc_type = ev.target.value; }
    onVarCompFrequencyChange(ev) { this.state.varCompForm.frequency = ev.target.value; }
    onCompKredilyTypeChange(ev) { this.state.compForm.kredily_type = ev.target.value; }
    onCompCalcTypeChange(ev) { this.state.compForm.calc_type = ev.target.value; }

    // Generic dispatcher for checkbox/radio t-on-change: calls this[method](arg),
    // where method/arg travel via data-* attributes instead of an inline closure
    // (same "vNNN is not a function" issue applies to checkboxes/radios too).
    onToggleChange(ev) {
        const method = ev.currentTarget.dataset.method;
        const argRaw = ev.currentTarget.dataset.arg;
        if (argRaw === undefined) { this[method](); return; }
        const arg = /^-?\d+$/.test(argRaw) ? parseInt(argRaw, 10) : argRaw;
        this[method](arg);
    }
    onToggleSelectRosterAssign(ev) {
        const id = parseInt(ev.currentTarget.dataset.id, 10);
        const row = this.state.attRules.rosterAssign.rows.find((r) => r.id === id);
        if (row) this.toggleSelectRosterAssign(row);
    }
    toggleAsImportCb1() { this.state.asImportCb1 = !this.state.asImportCb1; }
    toggleAsImportCb2() { this.state.asImportCb2 = !this.state.asImportCb2; }
    toggleAsImportCb3() { this.state.asImportCb3 = !this.state.asImportCb3; }
    togglePtAllStates() { this.state.ptAllStates = !this.state.ptAllStates; this.state.ptSettingsDirty = true; }
    toggleDeclApplyAll() { this.state.declApplyAll = !this.state.declApplyAll; }
    toggleDeclExportApproved() { this.state.declExportApproved = !this.state.declExportApproved; }
    toggleDeclExportSubmitted() { this.state.declExportSubmitted = !this.state.declExportSubmitted; }
    setCsCreateTypeRegular() { this.state.csCreateType = 'regular'; }
    setCsCreateTypeContractor() { this.state.csCreateType = 'contractor'; }

    // Same fix, for t-on-input on native <input> elements
    onWgEditWageInput(ev) { this.state.wgEditWage = ev.target.value; }
    onWgEditUnitsInput(ev) { this.state.wgEditUnits = ev.target.value; }
    onWgEditOtInput(ev) { this.state.wgEditOt = ev.target.value; }
    onWgEditOtHrsInput(ev) { this.state.wgEditOtHrs = ev.target.value; }
    // Basic is company policy: always 45% of CTC. Recomputed live as CTC changes.
    onAsEditCtcInput(ev) {
        this.state.asEditCtc = ev.target.value;
        this.state.asEditBasic = String(Math.round((parseFloat(ev.target.value) || 0) * 0.45));
    }
    onAsEditOvertimeInput(ev) { this.state.asEditOvertime = ev.target.value; }
    onAsEditHraInput(ev) { this.state.asEditHra = ev.target.value; }
    onOverviewSearchInput(ev) { this.state.overviewSearch = ev.target.value; this.state.overviewPage = 1; }
    onPtStateValueInput(ev) { this.state.ptStateValue = ev.target.value; this.state.ptSettingsDirty = true; }
    onPtOverviewSearchInput(ev) { this.state.ptOverviewSearch = ev.target.value; this.state.ptOverviewPage = 1; }
    onDeclSelectEmployeeInput(ev) { this.state.declSelectEmployee = ev.target.value; }
    onPayoutEditAccountHolderInput(ev) { this.state.payoutEditForm.account_holder = ev.target.value; }
    onPayoutEditBankNameInput(ev) { this.state.payoutEditForm.bank_name = ev.target.value; }
    onPayoutEditCityInput(ev) { this.state.payoutEditForm.city = ev.target.value; }
    onPayoutEditBranchNameInput(ev) { this.state.payoutEditForm.branch_name = ev.target.value; }
    onPayoutEditIfscCodeInput(ev) { this.state.payoutEditForm.ifsc_code = ev.target.value; }
    onPayoutEditAccountNumberInput(ev) { this.state.payoutEditForm.account_number = ev.target.value; }
    onDialogAmountInput(ev) { this.onDialogFieldChange('amount', ev); }
    onIndivPfNumberInput(ev) { this.state.indivPfNumber = ev.target.value; }
    onIndivUanInput(ev) { this.state.indivUan = ev.target.value; }
    onIndivEpsNumberInput(ev) { this.state.indivEpsNumber = ev.target.value; }
    onIndivVpfInput(ev) { this.state.indivVpf = ev.target.value; }
    onIndivPfEmployeeInput(ev) { this.state.indivPfEmployee = ev.target.value; }
    onIndivPfEmployerInput(ev) { this.state.indivPfEmployer = ev.target.value; }
    onIndivEsiNumberInput(ev) { this.state.indivEsiNumber = ev.target.value; }
    onIndivEsiEmployeeInput(ev) { this.state.indivEsiEmployee = ev.target.value; }
    onIndivEsiEmployerInput(ev) { this.state.indivEsiEmployer = ev.target.value; }
    onAdhocCompNameInput(ev) { this.state.adhocCompForm.name = ev.target.value; }
    onVarCompNameInput(ev) { this.state.varCompForm.name = ev.target.value; }
    onVarCompAnnualLimitInput(ev) { this.state.varCompForm.annual_limit = ev.target.value; }
    onCompNameInput(ev) { this.state.compForm.name = ev.target.value; }
    onCompAnnualLimitInput(ev) { this.state.compForm.annual_limit = ev.target.value; }
}

registry.category("actions").add("kredily_dashboard", KredilyDashboard);
