/** @odoo-module **/

import { registry } from "@web/core/registry";
import { Component, useState, useRef, onWillStart, onMounted, onWillUnmount } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";
import { session } from "@web/session";

export const VERIFY_COLUMNS = [
    { field: 'email', label: 'Official Email', type: 'text', width: 180 },
    { field: 'phone', label: 'Phone Number', type: 'text', width: 140 },
    { field: 'dob', label: 'Date of Birth', type: 'date', width: 130 },
    { field: 'pan', label: 'PAN Number', type: 'text', width: 130 },
    { field: 'permanent_address', label: 'Permanent Address', type: 'text', width: 200 },
    { field: 'current_address', label: 'Current Address', type: 'text', width: 200 },
    { field: 'personal_email', label: 'Personal Email', type: 'text', width: 180 },
    { field: 'alternate_phone', label: 'Alternate Phone Number', type: 'text', width: 170 },
    { field: 'gender', label: 'Gender', type: 'select', width: 110, options: [['male', 'Male'], ['female', 'Female'], ['other', 'Other']] },
    { field: 'blood_group', label: 'Blood Group', type: 'select', width: 120, options: [['a+', 'A+'], ['a-', 'A-'], ['b+', 'B+'], ['b-', 'B-'], ['ab+', 'AB+'], ['ab-', 'AB-'], ['o+', 'O+'], ['o-', 'O-']] },
    { field: 'marital_status', label: 'Marital Status', type: 'select', width: 140, options: [['single', 'Single'], ['married', 'Married'], ['cohabitant', 'Legal Cohabitant'], ['widower', 'Widower'], ['divorced', 'Divorced']] },
    { field: 'education', label: 'Education', type: 'compound', width: 190 },
    { field: 'family_details', label: 'Family Details', type: 'compound', width: 190 },
    { field: 'emergency_contact', label: 'Emergency Contact', type: 'compound', width: 190 },
];

export class KredilyDirectory extends Component {
    setup() {
        this.rpc = useService("rpc");
        this.action = useService("action");
        this.verifyColumns = VERIFY_COLUMNS;
        const uid = session.uid;
        this.avatarUrl = `/web/image/res.users/${uid}/image_128`;
        
        this.companyName = session.company_name || 'Company';

        this.profileTabsRef = useRef('profileTabs');
        this.cardPreviewRef = useRef('cardPreview');

        this.state = useState({
            view: 'list',
            profileEmployee: null,
            profileTab: 'personal',
            documentsSubTab: 'ids',
            leaveSubTab: 'apply',
            leaveLogs: { rows: [], loading: false },
            leaveRuleTypes: ['Earned Leave', 'Casual Leave', 'Sick Leave', 'Maternity Leave', 'Paternity Leave', 'ON Duty Leave', 'Event Leave', 'Office Staff Leave'],
            payrollSubTab: 'payslip',
            paySlip: {
                year: new Date().getFullYear(),
                month: new Date().getMonth() + 1,
                loading: false,
                found: false,
                data: null,
            },
            salaryStructure: { loading: false, found: false, data: null },
            incomeTax: { loading: false, found: false, data: null },
            bankAccountForm: {},
            bankAccountSaving: false,
            bankAccountEditing: false,
            taxDeclaration: {
                fy: '2026-2027',
                selectedScheme: 'new',
            },
            editingSection: null,
            editForm: {},
            documentModalOpen: false,
            documentForm: {},
            addingFile: false,
            fileForm: {},
            tabsScrolledRight: false,
            editingDocumentId: null,
            editDocumentForm: {},
            attendanceLog: {
                date: new Date().toISOString().slice(0, 10),
                rows: [],
                sessions: [],
                hasAnomaly: false,
                summary: { work_duration: '-', break_duration: '-', overtime_duration: '-' },
                loading: false,
            },
            attendanceLogTab: 'daily',
            attendanceMonthlyLog: {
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
            stationeryDesign: {
                cardType: 'id',
                side: 'front',
                template: 'split_pro',
                color: '#4f46e5',
                saved: false,
            },
            confirmDialog: null,
            onboardTab: 'mandatory',
            preOnboarding: false,
            onboardForm: {
                first_name: '',
                middle_name: '',
                last_name: '',
                email: '',
                phone: '',
                date_of_joining: ''
            },
            search: (this.props.action && this.props.action.context && this.props.action.context.search) || '',
            filters: {
                payroll: 'All',
                manager: '',
                gender: 'All',
                department: [],
                location: ''
            },
            departmentFilterOpen: false,
            pendingDepartments: [],
            filterOptions: {
                departments: [],
                locations: [],
                managers: [],
                designations: []
            },
            employees: [],
            total: 0,
            invalidEmailCount: 0,
            mobileUsersCount: 0,
            signedInCount: 0,
            notSignedInCount: 0,
            page: 1,
            pages: 1,
            perPage: 10,
            selectedIds: [],
            selectAll: false,
            excludeInactive: false,
            loading: false,
            sortDropdownOpen: false,
            sortBy: 'id',
            sortDir: 'asc',
            pendingSortBy: 'id',
            pendingSortDir: 'asc',

            verifyRows: [],
            verifyTotal: 0,
            verifyPage: 1,
            verifyPages: 1,
            verifyPerPage: 20,
            verifySearch: '',
            verifySelectedIds: [],
            verifySelectAll: false,
            verifyPendingCount: 0,
            verifyLoading: false,
            verifyEditingKey: null,
            verifyEditValue: '',
        });

        onWillStart(async () => {
            await this.loadFilters();
            await this.loadData();
            const ctx = this.props.action && this.props.action.context;
            if (ctx && ctx.open_profile) {
                await this.openMyProfile();
            }
        });

        onMounted(() => {
            document.body.classList.add('kredily-force-fullscreen');
        });

        onWillUnmount(() => {
            document.body.classList.remove('kredily-force-fullscreen');
        });
    }

    async loadFilters() {
        try {
            const res = await this.rpc('/kredily/directory/filters', {});
            this.state.filterOptions = res;
        } catch (e) {
            console.error('Error loading filters:', e);
        }
    }

    async loadData() {
        this.state.loading = true;
        try {
            const filters = { ...this.state.filters };
            if (this.state.excludeInactive) {
                filters.payroll = 'Active';
            }
            
            const res = await this.rpc('/kredily/directory/data', {
                search: this.state.search,
                filters: filters,
                page: this.state.page,
                per_page: this.state.perPage,
                sort_by: this.state.sortBy,
                sort_dir: this.state.sortDir
            });
            this.state.employees = res.rows;
            this.state.total = res.total;
            this.state.page = res.page;
            this.state.pages = res.pages;
            this.state.invalidEmailCount = res.invalid_email_count || 0;
            this.state.mobileUsersCount = res.mobile_users_count || 0;
            this.state.signedInCount = res.signed_in_count || 0;
            this.state.notSignedInCount = res.not_signed_in_count || 0;
            
            // Re-evaluate selectAll based on current page selections
            this._updateSelectAllState();
        } catch (e) {
            console.error('Error loading directory data:', e);
        } finally {
            this.state.loading = false;
        }
    }

    onSearch(ev) {
        this.state.search = ev.target.value;
        this.state.page = 1;
        this.loadData();
    }

    onFilterChange(field, ev) {
        this.state.filters[field] = ev.target.value;
        this.state.page = 1;
        this.loadData();
    }

    toggleDepartmentFilter() {
        if (!this.state.departmentFilterOpen) {
            this.state.pendingDepartments = [...this.state.filters.department];
        }
        this.state.departmentFilterOpen = !this.state.departmentFilterOpen;
    }

    toggleDepartmentOption(id) {
        const idx = this.state.pendingDepartments.indexOf(id);
        if (idx === -1) this.state.pendingDepartments.push(id);
        else this.state.pendingDepartments.splice(idx, 1);
    }

    resetDepartmentFilter() {
        this.state.pendingDepartments = [];
        this.state.filters.department = [];
        this.state.departmentFilterOpen = false;
        this.state.page = 1;
        this.loadData();
    }

    applyDepartmentFilter() {
        this.state.filters.department = [...this.state.pendingDepartments];
        this.state.departmentFilterOpen = false;
        this.state.page = 1;
        this.loadData();
    }

    toggleExcludeInactive(ev) {
        this.state.excludeInactive = ev.target.checked;
        this.state.page = 1;
        this.loadData();
    }

    // Pagination
    setPage(p) {
        if (p >= 1 && p <= this.state.pages) {
            this.state.page = p;
            this.loadData();
        }
    }

    get pageNumbers() {
        return Array.from({length: this.state.pages}, (_, i) => i + 1);
    }

    changePerPage(ev) {
        this.state.perPage = parseInt(ev.target.value, 10);
        this.state.page = 1;
        this.loadData();
    }

    // Selection
    toggleSelectAll(ev) {
        this.state.selectAll = ev.target.checked;
        if (this.state.selectAll) {
            const currentIds = this.state.employees.map(e => e.id);
            this.state.selectedIds = [...new Set([...this.state.selectedIds, ...currentIds])];
        } else {
            const currentIds = this.state.employees.map(e => e.id);
            this.state.selectedIds = this.state.selectedIds.filter(id => !currentIds.includes(id));
        }
    }

    toggleSelect(id) {
        const idx = this.state.selectedIds.indexOf(id);
        if (idx === -1) {
            this.state.selectedIds.push(id);
        } else {
            this.state.selectedIds.splice(idx, 1);
        }
        this._updateSelectAllState();
    }

    isSelected(id) {
        return this.state.selectedIds.includes(id);
    }

    _updateSelectAllState() {
        if (this.state.employees.length === 0) {
            this.state.selectAll = false;
            return;
        }
        this.state.selectAll = this.state.employees.every(e => this.state.selectedIds.includes(e.id));
    }

    async onEditEmployee(empId) {
        this.state.profileEmployee = null;
        this.state.profileTab = 'personal';
        this.state.documentsSubTab = 'ids';
        this.state.leaveSubTab = 'apply';
        this.state.leaveLogs = { rows: [], loading: false };
        this.state.payrollSubTab = 'payslip';
        this.state.paySlip = {
            year: new Date().getFullYear(),
            month: new Date().getMonth() + 1,
            loading: false,
            found: false,
            data: null,
        };
        this.state.salaryStructure = { loading: false, found: false, data: null };
        this.state.incomeTax = { loading: false, found: false, data: null };
        this.state.bankAccountForm = {};
        this.state.tabsScrolledRight = false;
        this.state.view = 'profile';
        try {
            const res = await this.rpc('/kredily/directory/employee_profile', { employee_id: empId });
            this.state.profileEmployee = res;
        } catch (e) {
            console.error('Error loading employee profile:', e);
        }
        setTimeout(() => this.onProfileTabsScroll(), 0);
    }

    setProfileTab(tab) {
        this.state.profileTab = tab;
        if (tab === 'attendance') {
            this.loadAttendanceLog();
        }
        if (tab === 'stationery') {
            this.initStationeryDesign();
        }
        if (tab === 'leave') {
            this.state.leaveSubTab = 'apply';
        }
        if (tab === 'payroll') {
            this.state.payrollSubTab = 'payslip';
            this.loadPaySlip();
        }
    }

    profileTabLabel(tab) {
        const labels = {
            e_exit: 'E-Exit',
            file_manager: 'File Manager',
            work_week: 'Work Week',
        };
        return labels[tab] || (tab.charAt(0).toUpperCase() + tab.slice(1));
    }

    onProfileTabsScroll() {
        const el = this.profileTabsRef.el;
        if (!el) {
            return;
        }
        this.state.tabsScrolledRight = el.scrollLeft > 2;
    }

    startAddFile() {
        this.state.fileForm = { name: '', attachment: '', attachment_filename: '' };
        this.state.addingFile = true;
    }

    cancelAddFile() {
        this.state.addingFile = false;
        this.state.fileForm = {};
    }

    onFileChange(ev) {
        const file = ev.target.files[0];
        if (!file) {
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            this.state.fileForm.attachment = reader.result.split(',')[1];
            this.state.fileForm.attachment_filename = file.name;
            if (!this.state.fileForm.name) {
                this.state.fileForm.name = file.name;
            }
        };
        reader.readAsDataURL(file);
    }

    async saveFile() {
        if (!this.state.fileForm.attachment) {
            alert('Please choose a file to upload.');
            return;
        }
        try {
            const res = await this.rpc('/kredily/directory/file/add', {
                employee_id: this.state.profileEmployee.id,
                vals: this.state.fileForm,
            });
            this.state.profileEmployee.files = [res.record, ...(this.state.profileEmployee.files || [])];
            this.cancelAddFile();
        } catch (e) {
            console.error('Error saving file:', e);
            alert('Failed to save file.');
        }
    }

    onProfilePhotoChange(ev) {
        const file = ev.target.files[0];
        if (!file) {
            return;
        }
        if (!file.type.startsWith('image/')) {
            alert('Please choose an image file.');
            return;
        }
        const reader = new FileReader();
        reader.onload = async () => {
            const base64 = reader.result.split(',')[1];
            try {
                await this.rpc('/kredily/directory/employee_photo/update', {
                    employee_id: this.state.profileEmployee.id,
                    image_base64: base64,
                });
                this.state.profileEmployee.has_photo = true;
                this.state.profilePhotoVersion = (this.state.profilePhotoVersion || 0) + 1;
            } catch (e) {
                console.error('Error updating employee photo:', e);
                alert('Failed to update photo.');
            }
        };
        reader.readAsDataURL(file);
    }

    async deleteFile(recordId) {
        try {
            await this.rpc('/kredily/directory/file/delete', { record_id: recordId });
            this.state.profileEmployee.files = (this.state.profileEmployee.files || []).filter(f => f.id !== recordId);
        } catch (e) {
            console.error('Error deleting file:', e);
        }
    }

    setLeaveSubTab(tab) {
        this.state.leaveSubTab = tab;
        if (tab === 'logs') {
            this.loadLeaveLogs();
        }
    }

    setPayrollSubTab(tab) {
        this.state.payrollSubTab = tab;
        if (tab === 'payslip') {
            this.loadPaySlip();
        } else if (tab === 'salary_structure') {
            this.loadSalaryStructure();
        } else if (tab === 'income_tax') {
            this.loadIncomeTax();
        } else if (tab === 'bank_account') {
            this.state.bankAccountEditing = false;
            this._loadBankAccountForm();
        }
    }

    _loadBankAccountForm() {
        const emp = this.state.profileEmployee || {};
        this.state.bankAccountForm = {
            payment_mode: emp.kredily_payment_mode || '',
            account_holder_name: emp.kredily_bank_account_holder_name || emp.name || '',
            effective_date: emp.kredily_bank_effective_date || '',
            bank_name: emp.kredily_bank_name || '',
            city: emp.kredily_city || '',
            branch_name: emp.kredily_branch_name || '',
            ifsc_code: emp.kredily_ifsc_code || '',
            account_number: emp.kredily_account_number || '',
        };
    }

    startEditBankAccount() {
        this.state.bankAccountEditing = true;
    }

    cancelEditBankAccount() {
        this._loadBankAccountForm();
        this.state.bankAccountEditing = false;
    }

    onFindMyBankBranch() {
        alert('IFSC branch lookup is not available yet.');
    }

    selectTaxScheme() {
        alert('Please connect your HR to change your tax scheme.');
    }

    onCopyFromPreviousYear() {
        alert('Copy from previous year is not available yet.');
    }

    async loadPaySlip() {
        this.state.paySlip.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/employee_payslip', {
                employee_id: this.state.profileEmployee.id,
                year: this.state.paySlip.year,
                month: this.state.paySlip.month,
            });
            this.state.paySlip.found = res.found;
            this.state.paySlip.data = res;
        } catch (e) {
            console.error('Error loading pay slip:', e);
        } finally {
            this.state.paySlip.loading = false;
        }
    }

    shiftPaySlipMonth(delta) {
        let month = this.state.paySlip.month + delta;
        let year = this.state.paySlip.year;
        if (month > 12) {
            month = 1;
            year += 1;
        } else if (month < 1) {
            month = 12;
            year -= 1;
        }
        this.state.paySlip.month = month;
        this.state.paySlip.year = year;
        this.loadPaySlip();
    }

    onPaySlipYearChange(ev) {
        this.state.paySlip.year = parseInt(ev.target.value, 10);
        this.loadPaySlip();
    }

    onPaySlipMonthChange(ev) {
        this.state.paySlip.month = parseInt(ev.target.value, 10);
        this.loadPaySlip();
    }

    onDownloadPaySlip() {
        alert('PDF download is not available yet.');
    }

    async loadSalaryStructure() {
        this.state.salaryStructure.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/employee_salary_structure', {
                employee_id: this.state.profileEmployee.id,
            });
            this.state.salaryStructure.found = res.found;
            this.state.salaryStructure.data = res;
        } catch (e) {
            console.error('Error loading salary structure:', e);
        } finally {
            this.state.salaryStructure.loading = false;
        }
    }

    async loadIncomeTax() {
        this.state.incomeTax.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/employee_income_tax', {
                employee_id: this.state.profileEmployee.id,
            });
            this.state.incomeTax.found = res.found;
            this.state.incomeTax.data = res;
        } catch (e) {
            console.error('Error loading income tax:', e);
        } finally {
            this.state.incomeTax.loading = false;
        }
    }

    async saveBankAccount() {
        this.state.bankAccountSaving = true;
        try {
            await this.rpc('/kredily/payout_settings/update', {
                emp_id: this.state.profileEmployee.id,
                vals: this.state.bankAccountForm,
            });
            Object.assign(this.state.profileEmployee, {
                kredily_payment_mode: this.state.bankAccountForm.payment_mode,
                kredily_bank_account_holder_name: this.state.bankAccountForm.account_holder_name,
                kredily_bank_effective_date: this.state.bankAccountForm.effective_date,
                kredily_bank_name: this.state.bankAccountForm.bank_name,
                kredily_city: this.state.bankAccountForm.city,
                kredily_branch_name: this.state.bankAccountForm.branch_name,
                kredily_ifsc_code: this.state.bankAccountForm.ifsc_code,
                kredily_account_number: this.state.bankAccountForm.account_number,
            });
            this.state.bankAccountEditing = false;
        } catch (e) {
            console.error('Error saving bank account:', e);
            alert('Failed to save bank account details.');
        } finally {
            this.state.bankAccountSaving = false;
        }
    }

    async loadLeaveLogs() {
        this.state.leaveLogs.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/employee_leave_logs', {
                employee_id: this.state.profileEmployee.id,
            });
            this.state.leaveLogs.rows = res.rows;
        } catch (e) {
            console.error('Error loading leave logs:', e);
        } finally {
            this.state.leaveLogs.loading = false;
        }
    }

    initStationeryDesign() {
        const emp = this.state.profileEmployee;
        if (!emp) {
            return;
        }
        this.state.stationeryDesign.cardType = 'id';
        this.state.stationeryDesign.side = 'front';
        this.state.stationeryDesign.template = emp.card_template || 'split_pro';
        this.state.stationeryDesign.color = emp.card_color || '#4f46e5';
        this.state.stationeryDesign.saved = false;
    }

    selectCardTemplate(templateKey) {
        this.state.stationeryDesign.template = templateKey;
    }

    selectCardColor(color) {
        this.state.stationeryDesign.color = color;
    }

    setCardType(cardType) {
        this.state.stationeryDesign.cardType = cardType;
    }

    setCardSide(side) {
        this.state.stationeryDesign.side = side;
    }

    async saveCardAsCompanyDefault() {
        try {
            await this.rpc('/kredily/directory/stationery/save_default', {
                template: this.state.stationeryDesign.template,
                color: this.state.stationeryDesign.color,
            });
            await this.rpc('/kredily/directory/stationery/save_employee', {
                employee_id: this.state.profileEmployee.id,
                template: this.state.stationeryDesign.template,
                color: this.state.stationeryDesign.color,
            });
            this.state.stationeryDesign.saved = true;
        } catch (e) {
            console.error('Error saving stationery default:', e);
            alert('Failed to save as company default.');
        }
    }

    async rolloutCardToAllEmployees() {
        if (!confirm('Roll out this template and color to ALL employees? This will overwrite their existing card settings.')) {
            return;
        }
        try {
            const res = await this.rpc('/kredily/directory/stationery/rollout', {
                template: this.state.stationeryDesign.template,
                color: this.state.stationeryDesign.color,
            });
            alert(`Rolled out to ${res.count} employees.`);
        } catch (e) {
            console.error('Error rolling out stationery template:', e);
            alert('Failed to roll out to all employees.');
        }
    }

    exportCardPdfPreview() {
        const cardEl = this.cardPreviewRef && this.cardPreviewRef.el;
        if (!cardEl) {
            return;
        }
        const cssLinks = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
            .map(l => `<link rel="stylesheet" href="${l.href}"/>`).join('');
        const win = window.open('', '_blank');
        win.document.write(`<html><head><title>Card Preview</title>${cssLinks}<style>body{margin:0;display:flex;justify-content:center;align-items:center;min-height:100vh;background:#f4f6f8;padding:40px;box-sizing:border-box;} @page{margin:0;}</style></head><body>${cardEl.outerHTML}</body></html>`);
        win.document.close();
        win.onload = () => { win.focus(); win.print(); };
    }

    employeeAvatarInitials(name) {
        const parts = (name || '').trim().split(/\s+/);
        return parts.length ? (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() : 'U';
    }

    employeeAvatarColor(empId) {
        const colors = ['#e53935', '#8e24aa', '#1565c0', '#00897b', '#2e7d32', '#f4511e', '#6d4c41', '#546e7a', '#d81b60', '#039be5'];
        return colors[(empId || 0) % colors.length];
    }

    stationeryValidation() {
        const emp = this.state.profileEmployee;
        if (!emp) {
            return { id: [], visiting: [] };
        }
        const hasEmergencyContact = (emp.emergency_contacts || []).length > 0;
        return {
            id: [
                { label: 'Full Name', ok: !!emp.name },
                { label: 'Employee ID', ok: !!emp.employee_code },
                { label: 'Designation', ok: !!emp.designation },
                { label: 'Profile Photo', ok: !!emp.has_photo },
                { label: 'Blood Group', ok: !!emp.blood_group },
                { label: 'Emergency Contact', ok: hasEmergencyContact },
            ],
            visiting: [
                { label: 'Full Name', ok: !!emp.name },
                { label: 'Designation', ok: !!emp.designation },
                { label: 'Contact Number', ok: !!(emp.work_phone || emp.mobile_phone) },
                { label: 'Office Address', ok: !!emp.current_address },
            ],
        };
    }

    async loadAttendanceLog() {
        this.state.attendanceLog.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/attendance/daily_log', {
                employee_id: this.state.profileEmployee.id,
                date: this.state.attendanceLog.date,
            });
            this.state.attendanceLog.rows = res.rows;
            this.state.attendanceLog.sessions = res.sessions;
            this.state.attendanceLog.hasAnomaly = res.has_anomaly;
            this.state.attendanceLog.summary = res.summary;
        } catch (e) {
            console.error('Error loading attendance log:', e);
        } finally {
            this.state.attendanceLog.loading = false;
        }
    }

    onAttendanceLogDateChange(ev) {
        this.state.attendanceLog.date = ev.target.value;
        this.loadAttendanceLog();
    }

    shiftAttendanceLogDate(days) {
        const d = new Date(this.state.attendanceLog.date);
        d.setDate(d.getDate() + days);
        this.state.attendanceLog.date = d.toISOString().slice(0, 10);
        this.loadAttendanceLog();
    }

    setAttendanceLogTab(tab) {
        this.state.attendanceLogTab = tab;
        if (tab === 'monthly' && !this.state.attendanceMonthlyLog.rows.length) {
            this.loadAttendanceMonthlyLog();
        }
    }

    async loadAttendanceMonthlyLog() {
        const m = this.state.attendanceMonthlyLog;
        m.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/attendance/monthly_log', {
                employee_id: this.state.profileEmployee.id,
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
            console.error('Error loading monthly attendance log:', e);
        } finally {
            m.loading = false;
        }
    }

    onMonthlyDateFromChange(ev) {
        this.state.attendanceMonthlyLog.dateFrom = ev.target.value;
        this.state.attendanceMonthlyLog.page = 1;
        this.loadAttendanceMonthlyLog();
    }

    onMonthlyDateToChange(ev) {
        this.state.attendanceMonthlyLog.dateTo = ev.target.value;
        this.state.attendanceMonthlyLog.page = 1;
        this.loadAttendanceMonthlyLog();
    }

    setMonthlyLogPage(p) {
        const m = this.state.attendanceMonthlyLog;
        if (p >= 1 && p <= m.pages) {
            m.page = p;
            this.loadAttendanceMonthlyLog();
        }
    }

    onMonthlyLogPerPageChange(ev) {
        this.state.attendanceMonthlyLog.perPage = parseInt(ev.target.value, 10);
        this.state.attendanceMonthlyLog.page = 1;
        this.loadAttendanceMonthlyLog();
    }

    resetMonthlyLogFilter() {
        const m = this.state.attendanceMonthlyLog;
        m.dateFrom = '';
        m.dateTo = '';
        m.page = 1;
        this.loadAttendanceMonthlyLog();
    }

    toggleSelectMonthlyRow(idx) {
        const ids = this.state.attendanceMonthlyLog.selectedIds;
        const i = ids.indexOf(idx);
        if (i === -1) ids.push(idx);
        else ids.splice(i, 1);
    }

    toggleSelectAllMonthly(ev) {
        const m = this.state.attendanceMonthlyLog;
        if (ev.target.checked) {
            m.selectedIds = m.rows.map((r, idx) => idx);
        } else {
            m.selectedIds = [];
        }
    }

    onMonthlyExport() {
        alert('Export is not available yet.');
    }

    onMonthlyBulkApproval() {
        alert('Bulk approval is not available yet.');
    }

    scrollProfileTabs(dir) {
        if (this.profileTabsRef.el) {
            this.profileTabsRef.el.scrollBy({ left: dir * 150, behavior: 'smooth' });
        }
    }

    onBackFromProfile() {
        this.state.view = 'list';
        this.state.profileEmployee = null;
        this.loadData();
    }

    startEditPersonal() {
        const p = this.state.profileEmployee;
        this.state.editForm = {
            first_name: p.first_name,
            middle_name: p.middle_name,
            last_name: p.last_name,
            dob: p.raw_dob,
            gender: p.raw_gender,
            blood_group: p.raw_blood_group,
            marital: p.raw_marital,
            disabled: p.disabled ? 'yes' : 'no',
        };
        this.state.editingSection = 'personal';
    }

    startEditContact() {
        const p = this.state.profileEmployee;
        this.state.editForm = {
            work_email: p.work_email,
            private_email: p.private_email,
            work_phone: p.work_phone,
            mobile_phone: p.mobile_phone,
        };
        this.state.editingSection = 'contact';
    }

    startEditAddress() {
        const p = this.state.profileEmployee;
        this.state.editForm = {
            curr_address_line1: p.curr_address_line1,
            curr_address_line2: p.curr_address_line2,
            curr_country: p.curr_country,
            curr_state: p.curr_state,
            curr_city: p.curr_city,
            curr_pincode: p.curr_pincode,
            house_type: p.raw_house_type,
            staying_since: p.staying_since,
            living_since: p.living_since,
            perm_address_line1: p.perm_address_line1,
            perm_address_line2: p.perm_address_line2,
            perm_country: p.perm_country,
            perm_state: p.perm_state,
            perm_city: p.perm_city,
            perm_pincode: p.perm_pincode,
            same_as_current: p.same_as_current,
        };
        this.state.editingSection = 'address';
    }

    startEditBasicInfo() {
        const p = this.state.profileEmployee;
        this.state.editForm = {
            employee_code: p.raw_employee_code,
            employee_type: p.raw_employee_type,
            date_of_joining: p.raw_date_of_joining,
            work_location: p.raw_work_location,
            work_experience_years: p.work_experience_years,
            work_experience_months: p.work_experience_months,
            probation_period: p.probation_period,
            probation_status: p.raw_probation_status,
            billing_status: p.raw_billing_status,
        };
        this.state.editingSection = 'basic_info';
    }

    startEditWorkInfo() {
        const p = this.state.profileEmployee;
        this.state.editForm = {
            designation: p.raw_designation_id,
            job_title: p.job_title,
            department: p.raw_department_id,
            sub_department: p.sub_department,
        };
        this.state.editingSection = 'work_info';
    }

    startEditResignation() {
        const p = this.state.profileEmployee;
        this.state.editForm = {
            resignation_date: p.raw_resignation_date,
            resignation_status: p.raw_resignation_status,
            notice_period: p.notice_period,
            last_working_day: p.raw_last_working_day,
        };
        this.state.editingSection = 'resignation';
    }

    setEditGender(gender) {
        this.state.editForm.gender = gender;
    }

    toggleSameAsCurrent(ev) {
        this.state.editForm.same_as_current = ev.target.checked;
    }

    cancelEdit() {
        this.state.editingSection = null;
        this.state.editForm = {};
    }

    startAddEducation() {
        this.state.editForm = {
            qualification_type: '',
            course_name: '',
            course_type: '',
            stream: '',
            course_start_date: '',
            course_end_date: '',
            college_name: '',
            university_name: '',
        };
        this.state.editingSection = 'education_add';
    }

    async saveEducation() {
        try {
            const res = await this.rpc('/kredily/directory/education/add', {
                employee_id: this.state.profileEmployee.id,
                vals: this.state.editForm,
            });
            this.state.profileEmployee.education.push(res.record);
            this.state.editingSection = null;
            this.state.editForm = {};
        } catch (e) {
            console.error('Error saving education:', e);
            alert('Failed to save education record.');
        }
    }

    async deleteEducation(recordId) {
        try {
            await this.rpc('/kredily/directory/education/delete', { record_id: recordId });
            this.state.profileEmployee.education = this.state.profileEmployee.education.filter(r => r.id !== recordId);
        } catch (e) {
            console.error('Error deleting education:', e);
        }
    }

    startAddReportingManager() {
        this.state.editForm = { manager_type: 'primary', manager_employee_id: '' };
        this.state.editingSection = 'reporting_manager_add';
    }

    async saveReportingManager() {
        if (!this.state.editForm.manager_employee_id) {
            return;
        }
        try {
            const res = await this.rpc('/kredily/directory/manager/set', {
                employee_id: this.state.profileEmployee.id,
                manager_type: this.state.editForm.manager_type,
                manager_employee_id: this.state.editForm.manager_employee_id,
            });
            this.state.profileEmployee.reporting_managers = this.state.profileEmployee.reporting_managers
                .filter((m) => m.type !== res.record.type);
            this.state.profileEmployee.reporting_managers.push(res.record);
            this.state.editingSection = null;
            this.state.editForm = {};
        } catch (e) {
            console.error('Error saving reporting manager:', e);
            alert('Failed to save reporting manager.');
        }
    }

    async removeReportingManager(managerType) {
        try {
            await this.rpc('/kredily/directory/manager/remove', {
                employee_id: this.state.profileEmployee.id,
                manager_type: managerType,
            });
            this.state.profileEmployee.reporting_managers = this.state.profileEmployee.reporting_managers
                .filter((m) => m.type.toLowerCase() !== managerType);
        } catch (e) {
            console.error('Error removing reporting manager:', e);
        }
    }

    startAddFamilyMember() {
        this.state.editForm = { name: '', relationship: '', date_of_birth: '', dependant: false };
        this.state.editingSection = 'family_member_add';
    }

    startAddEmergencyContact() {
        this.state.editForm = { name: '', relationship: '', phone_number: '' };
        this.state.editingSection = 'emergency_contact_add';
    }

    toggleEditFormDependant(ev) {
        this.state.editForm.dependant = ev.target.checked;
    }

    async saveFamilyMember() {
        try {
            const res = await this.rpc('/kredily/directory/family/add', {
                employee_id: this.state.profileEmployee.id,
                kind: 'member',
                vals: this.state.editForm,
            });
            this.state.profileEmployee.family_members.push(res.record);
            this.state.editingSection = null;
            this.state.editForm = {};
        } catch (e) {
            console.error('Error saving family member:', e);
            alert('Failed to save family member.');
        }
    }

    async saveEmergencyContact() {
        try {
            const res = await this.rpc('/kredily/directory/family/add', {
                employee_id: this.state.profileEmployee.id,
                kind: 'emergency',
                vals: this.state.editForm,
            });
            this.state.profileEmployee.emergency_contacts.push(res.record);
            this.state.editingSection = null;
            this.state.editForm = {};
        } catch (e) {
            console.error('Error saving emergency contact:', e);
            alert('Failed to save emergency contact.');
        }
    }

    async deleteFamilyMember(recordId) {
        try {
            await this.rpc('/kredily/directory/family/delete', { record_id: recordId });
            this.state.profileEmployee.family_members = this.state.profileEmployee.family_members.filter(r => r.id !== recordId);
        } catch (e) {
            console.error('Error deleting family member:', e);
        }
    }

    async deleteEmergencyContact(recordId) {
        try {
            await this.rpc('/kredily/directory/family/delete', { record_id: recordId });
            this.state.profileEmployee.emergency_contacts = this.state.profileEmployee.emergency_contacts.filter(r => r.id !== recordId);
        } catch (e) {
            console.error('Error deleting emergency contact:', e);
        }
    }

    setDocumentsSubTab(tab) {
        this.state.documentsSubTab = tab;
    }

    startAddDocument(category) {
        this.state.documentForm = {
            category: category || 'id_proof',
            doc_type: '',
            doc_id_number: '',
            description: '',
            use_for_photo_id: false,
            use_for_dob: false,
            use_for_current_address: false,
            use_for_permanent_address: false,
            attachment: '',
            attachment_filename: '',
        };
        this.state.documentModalOpen = true;
    }

    closeDocumentModal() {
        this.state.documentModalOpen = false;
        this.state.documentForm = {};
    }

    toggleDocumentProof(field) {
        this.state.documentForm[field] = !this.state.documentForm[field];
    }

    onDocumentFileChange(ev) {
        const file = ev.target.files[0];
        if (!file) {
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            this.state.documentForm.attachment = reader.result.split(',')[1];
            this.state.documentForm.attachment_filename = file.name;
        };
        reader.readAsDataURL(file);
    }

    async saveDocument() {
        if (!this.state.documentForm.doc_type) {
            const category = this.state.documentForm.category;
            let message = 'Please select an ID type.';
            if (category === 'certification') {
                message = 'Please select a course type.';
            } else if (category === 'work' || category === 'policy') {
                message = 'Please enter a document title.';
            }
            alert(message);
            return;
        }
        try {
            const res = await this.rpc('/kredily/directory/document/add', {
                employee_id: this.state.profileEmployee.id,
                vals: this.state.documentForm,
            });
            this.state.profileEmployee.documents.push(res.record);
            this.closeDocumentModal();
        } catch (e) {
            console.error('Error saving document:', e);
            alert('Failed to save document.');
        }
    }

    startEditDocument(doc) {
        this.state.editingDocumentId = doc.id;
        this.state.editDocumentForm = {
            doc_type: doc.doc_type || '',
            doc_id_number: doc.doc_id_number || '',
            description: doc.description || '',
            use_for_photo_id: doc.use_for_photo_id,
            use_for_dob: doc.use_for_dob,
            use_for_current_address: doc.use_for_current_address,
            use_for_permanent_address: doc.use_for_permanent_address,
            attachment: '',
            attachment_filename: doc.attachment_filename || '',
        };
    }

    cancelEditDocument() {
        this.state.editingDocumentId = null;
        this.state.editDocumentForm = {};
    }

    onEditDocumentFileChange(ev) {
        const file = ev.target.files[0];
        if (!file) {
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            this.state.editDocumentForm.attachment = reader.result.split(',')[1];
            this.state.editDocumentForm.attachment_filename = file.name;
        };
        reader.readAsDataURL(file);
    }

    async saveEditDocument(recordId) {
        try {
            const res = await this.rpc('/kredily/directory/document/update', {
                record_id: recordId,
                vals: this.state.editDocumentForm,
            });
            const idx = this.state.profileEmployee.documents.findIndex(d => d.id === recordId);
            if (idx !== -1) {
                this.state.profileEmployee.documents[idx] = res.record;
            }
            this.cancelEditDocument();
        } catch (e) {
            console.error('Error updating document:', e);
            alert('Failed to update document.');
        }
    }

    async resetDocument(recordId) {
        try {
            const res = await this.rpc('/kredily/directory/document/reset', { record_id: recordId });
            const doc = this.state.profileEmployee.documents.find(d => d.id === recordId);
            if (doc) {
                doc.verification = res.verification;
            }
        } catch (e) {
            console.error('Error resetting document:', e);
            alert('Failed to reset document.');
        }
    }

    async deleteDocument(recordId) {
        try {
            await this.rpc('/kredily/directory/document/delete', { record_id: recordId });
            this.state.profileEmployee.documents = this.state.profileEmployee.documents.filter(r => r.id !== recordId);
        } catch (e) {
            console.error('Error deleting document:', e);
        }
    }

    async saveEdit() {
        const section = this.state.editingSection;
        try {
            await this.rpc('/kredily/directory/update_profile', {
                employee_id: this.state.profileEmployee.id,
                section: section,
                vals: this.state.editForm,
            });
            const res = await this.rpc('/kredily/directory/employee_profile', { employee_id: this.state.profileEmployee.id });
            this.state.profileEmployee = res;
            this.state.editingSection = null;
            this.state.editForm = {};
        } catch (e) {
            console.error('Error saving profile section:', e);
            alert('Failed to save changes.');
        }
    }

    // Actions
    onAddEmployee() {
        this.state.onboardForm = {
            first_name: '',
            middle_name: '',
            last_name: '',
            email: '',
            phone: '',
            date_of_joining: '',
            dob: '',
            gender: '',
            employee_id: '',
            department: '',
            designation: '',
            reporting_manager: '',
            work_location: '',
            employee_type: '',
            probation_period: '',
            billing_status: '',
            ctc: '',
            account_holder_name: '',
            bank_name: '',
            city: '',
            branch_name: '',
            ifsc_code: '',
            account_number: '',
        };
        this.state.preOnboarding = false;
        this.state.onboardTab = 'mandatory';
        this.state.view = 'onboard';
    }

    onCancelOnboard() {
        this.state.view = 'list';
    }

    setOnboardTab(tab) {
        this.state.onboardTab = tab;
    }

    setOnboardGender(gender) {
        this.state.onboardForm.gender = gender;
    }

    onFindMyBranch() {
        if (!this.state.onboardForm.ifsc_code) {
            alert('Please enter an IFSC Code first.');
            return;
        }
        alert('Branch lookup is not available yet. Please fill in Bank Name, City and Branch Name manually.');
    }

    togglePreOnboarding(ev) {
        this.state.preOnboarding = ev.target.checked;
    }

    async onOnboardNext() {
        if (this.state.onboardTab === 'mandatory') {
            this.state.onboardTab = 'optional';
            return;
        }
        const f = this.state.onboardForm;
        const name = [f.first_name, f.middle_name, f.last_name].filter(Boolean).join(' ');
        if (!name) {
            alert('Please enter the employee name.');
            this.state.onboardTab = 'mandatory';
            return;
        }
        await this.rpc('/kredily/directory/add_employee', {
            name: name,
            email: f.email,
            phone: f.phone,
            pre_onboarding: this.state.preOnboarding,
            dob: f.dob,
            gender: f.gender,
            department: f.department,
            designation: f.designation,
            reporting_manager: f.reporting_manager,
            work_location: f.work_location,
        });
        this.state.view = 'list';
        this.state.page = 1;
        await this.loadData();
    }

    onBulkAction(actionType) {
        if (this.state.selectedIds.length === 0) {
            alert("Please select at least one employee.");
            return;
        }
        
        switch(actionType) {
            case 'invite':
                alert(`Sending invites to ${this.state.selectedIds.length} employees...`);
                break;
            case 'download':
                alert(`Downloading data for ${this.state.selectedIds.length} employees...`);
                break;
            case 'resend':
                alert(`Resending activation to ${this.state.selectedIds.length} employees...`);
                break;
        }
    }

    onDeleteEmployees() {
        if (this.state.selectedIds.length === 0) {
            alert("Please select at least one employee.");
            return;
        }
        const count = this.state.selectedIds.length;
        const msg = count === 1
            ? "Do you want to delete this employee?"
            : `Do you want to delete these ${count} employees?`;
        this.state.confirmDialog = { message: msg, onConfirm: () => this._performDeleteEmployees() };
    }

    async _performDeleteEmployees() {
        this.state.confirmDialog = null;
        try {
            const res = await this.rpc('/kredily/directory/delete_employees', {
                employee_ids: this.state.selectedIds,
            });
            if (!res.success) {
                alert('Could not delete: ' + (res.error || 'unknown error'));
                return;
            }
            this.state.selectedIds = [];
            this.state.selectAll = false;
            await this.loadData();
        } catch (e) {
            console.error('Error deleting employees:', e);
            alert('Failed to delete employee(s).');
        }
    }

    confirmDialogYes() {
        const dlg = this.state.confirmDialog;
        if (dlg && dlg.onConfirm) {
            dlg.onConfirm();
        }
    }

    confirmDialogNo() {
        this.state.confirmDialog = null;
    }

    toggleSortDropdown() {
        if (!this.state.sortDropdownOpen) {
            this.state.pendingSortBy = this.state.sortBy;
            this.state.pendingSortDir = this.state.sortDir;
        }
        this.state.sortDropdownOpen = !this.state.sortDropdownOpen;
    }

    setPendingSortDir(dir) {
        this.state.pendingSortDir = dir;
    }

    setPendingSortBy(field) {
        this.state.pendingSortBy = field;
    }

    resetSorting() {
        this.state.pendingSortBy = 'name';
        this.state.pendingSortDir = 'asc';
    }

    applySorting() {
        this.state.sortBy = this.state.pendingSortBy;
        this.state.sortDir = this.state.pendingSortDir;
        this.state.sortDropdownOpen = false;
        this.state.page = 1;
        this.loadData();
    }

    async onReinvite(emp) {
        const res = await this.rpc('/kredily/directory/reinvite', { employee_id: emp.id });
        if (!res.success) {
            alert(res.error || 'Failed to send the activation invite.');
            return;
        }
        emp.invite_count = res.invite_count;
        alert(`Activation email sent to ${emp.name} (${res.email}).`);
    }

    // ── Verify tab ────────────────────────────────────────────
    openDirectoryTab() {
        this.state.view = 'list';
    }

    async openVerifyTab() {
        this.state.view = 'verify';
        await this.loadVerifyData();
    }

    async loadVerifyData() {
        this.state.verifyLoading = true;
        try {
            const res = await this.rpc('/kredily/directory/verify/list', {
                search: this.state.verifySearch,
                page: this.state.verifyPage,
                per_page: this.state.verifyPerPage,
            });
            this.state.verifyRows = res.rows;
            this.state.verifyTotal = res.total;
            this.state.verifyPage = res.page;
            this.state.verifyPages = res.pages;
            this.state.verifyPendingCount = res.pending_count;
            this.state.verifySelectedIds = this.state.verifySelectedIds.filter(
                id => res.rows.some(r => r.id === id)
            );
            this.state.verifySelectAll = res.rows.length > 0 &&
                res.rows.every(r => this.state.verifySelectedIds.includes(r.id));
        } catch (e) {
            console.error('Error loading verify data:', e);
        } finally {
            this.state.verifyLoading = false;
        }
    }

    onVerifySearch(ev) {
        this.state.verifySearch = ev.target.value;
        this.state.verifyPage = 1;
        this.loadVerifyData();
    }

    changeVerifyPerPage(ev) {
        this.state.verifyPerPage = parseInt(ev.target.value, 10);
        this.state.verifyPage = 1;
        this.loadVerifyData();
    }

    setVerifyPage(n) {
        if (n < 1 || n > this.state.verifyPages) return;
        this.state.verifyPage = n;
        this.loadVerifyData();
    }

    isVerifySelected(id) {
        return this.state.verifySelectedIds.includes(id);
    }

    toggleVerifySelect(id) {
        const idx = this.state.verifySelectedIds.indexOf(id);
        if (idx === -1) {
            this.state.verifySelectedIds.push(id);
        } else {
            this.state.verifySelectedIds.splice(idx, 1);
        }
        this.state.verifySelectAll = this.state.verifyRows.length > 0 &&
            this.state.verifyRows.every(r => this.state.verifySelectedIds.includes(r.id));
    }

    toggleVerifySelectAll(ev) {
        const checked = ev.target.checked;
        this.state.verifySelectAll = checked;
        if (checked) {
            const ids = new Set(this.state.verifySelectedIds);
            this.state.verifyRows.forEach(r => ids.add(r.id));
            this.state.verifySelectedIds = Array.from(ids);
        } else {
            const rowIds = new Set(this.state.verifyRows.map(r => r.id));
            this.state.verifySelectedIds = this.state.verifySelectedIds.filter(id => !rowIds.has(id));
        }
    }

    startEditVerifyField(emp, field) {
        const col = this.verifyColumns.find(c => c.field === field);
        if (!col || col.type === 'compound') return;
        this.state.verifyEditingKey = `${emp.id}:${field}`;
        this.state.verifyEditValue = emp.fields[field].raw_value || '';
    }

    cancelEditVerifyField() {
        this.state.verifyEditingKey = null;
        this.state.verifyEditValue = '';
    }

    async saveVerifyField(emp, field) {
        const res = await this.rpc('/kredily/directory/verify/update_field', {
            employee_id: emp.id,
            field: field,
            value: this.state.verifyEditValue,
        });
        if (!res.success) {
            alert(res.error || 'Failed to save.');
            return;
        }
        emp.fields[field] = { value: res.value, raw_value: res.raw_value, completed: res.completed, verified: res.verified };
        this.cancelEditVerifyField();
    }

    async toggleVerifyField(emp, field) {
        const next = !emp.fields[field].verified;
        const res = await this.rpc('/kredily/directory/verify/toggle', {
            employee_id: emp.id,
            field: field,
            verified: next,
        });
        if (!res.success) {
            alert(res.error || 'Failed to update verification.');
            return;
        }
        emp.fields[field].verified = res.verified;
    }

    async onVerifyBulkVerify() {
        if (this.state.verifySelectedIds.length === 0) {
            alert('Select at least one employee first.');
            return;
        }
        const res = await this.rpc('/kredily/directory/verify/bulk_verify', {
            employee_ids: this.state.verifySelectedIds,
        });
        alert(`Verified completed fields for ${res.count} employee(s).`);
        await this.loadVerifyData();
    }

    async onVerifyNotify() {
        if (this.state.verifySelectedIds.length === 0) {
            alert('Select at least one employee first.');
            return;
        }
        const res = await this.rpc('/kredily/directory/verify/notify', {
            employee_ids: this.state.verifySelectedIds,
        });
        alert(`Notified ${res.notified} employee(s) about incomplete fields. ${res.skipped} skipped (no email or nothing missing).`);
    }

    openSidebarModule(module) {
        if (module === 'profile') {
            this.openMyProfile();
            return;
        }
        if (module !== 'directory') {
            this.action.doAction('kredily.action_kredily_dashboard', {
                additionalContext: { open_module: module },
            });
        }
    }

    async openMyProfile() {
        try {
            const res = await this.rpc('/kredily/my_employee_id', {});
            if (res.employee_id) {
                await this.onEditEmployee(res.employee_id);
            } else {
                alert('No employee record is linked to your user account.');
            }
        } catch (e) {
            console.error('Error opening my profile:', e);
        }
    }
}

KredilyDirectory.template = "kredily.DirectoryDashboard";

registry.category("actions").add("kredily_directory", KredilyDirectory);
