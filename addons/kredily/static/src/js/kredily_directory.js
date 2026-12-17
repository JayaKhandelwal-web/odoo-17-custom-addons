/** @odoo-module **/

import { registry } from "@web/core/registry";
import { KredilyTopbarIcons } from "./kredily_topbar_icons";
import { Component, useState, useRef, onWillStart, onMounted, onWillUnmount } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";
import { session } from "@web/session";

// The Kredily wordmark uses Open Sans, which Odoo only bundles for its
// print/report assets, not the backend UI this app runs in - load it
// ourselves so the inline SVG logo can actually render in it.
function _ensureKredilyFont() {
    if (!document.getElementById('kd-font-open-sans')) {
        const link = document.createElement('link');
        link.id = 'kd-font-open-sans';
        link.rel = 'stylesheet';
        link.href = 'https://fonts.googleapis.com/css2?family=Open+Sans:wght@400;600;700;800&display=swap';
        document.head.appendChild(link);
    }
}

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
        _ensureKredilyFont();
        this.rpc = useService("rpc");
        this.action = useService("action");
        this.verifyColumns = VERIFY_COLUMNS;
        const uid = session.uid;
        this.avatarUrl = `/web/image/res.users/${uid}/image_128`;
        
        const currentCompany = session.user_companies &&
            session.user_companies.allowed_companies[session.user_companies.current_company];
        this.companyName = (currentCompany && currentCompany.name.trim()) || 'Company';

        this.profileTabsRef = useRef('profileTabs');
        this.cardPreviewRef = useRef('cardPreview');

        this.state = useState({
            view: 'list',
            notifCount: 5, // placeholder count until a real notifications feed exists
            showMenuDrawer: false,
            menuDrawerOpenGroups: {},
            profileEmployee: null,
            profileTab: 'personal',
            documentsSubTab: 'ids',
            leaveSubTab: 'apply',
            leaveLogs: { rows: [], loading: false },
            payrollSubTab: 'payslip',
            paySlip: {
                year: new Date().getFullYear(),
                month: new Date().getMonth() + 1,
                loading: false,
                found: false,
                data: null,
            },
            salaryStructure: { loading: false, found: false, data: null },
            salaryStructureEffDateEdit: '',
            reviseSalaryOpen: false,
            reviseSalaryForm: { wage: '', effective_date: '' },
            reviseSalarySaving: false,
            incomeTax: { loading: false, found: false, data: null, year: null, viewMode: 'projection' },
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
            documentErrorMessage: null,
            onboardErrorMessage: null,
            onboardSuccessMessage: null,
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
                template: 'glass_hero',
                color: '#4f46e5',
                saved: false,
            },
            confirmDialog: null,
            deletionRequests: [],
            deletionRequestsLoading: false,
            isCeo: false,
            settingsTab: 'employee_id',
            empIdSettings: {
                enabled: false,
                prefix: '',
                digits: '',
                starting_from: '',
                suggestedStart: '',
            },
            empIdSettingsLoading: false,
            deletionSearch: '',
            deletionPage: 1,
            deletionPerPage: 10,
            deletionSelectedIds: [],
            deletionSelectAll: false,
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
            onboardErrors: {},
            search: (this.props.action && this.props.action.context && this.props.action.context.search) || '',
            topSearch: '',
            searchDropdownResults: [],
            searchDropdownOpen: false,
            filters: {
                payroll: 'All',
                manager: [],
                gender: 'All',
                department: [],
                location: [],
                grade: [],
                signed_in: []
            },
            departmentFilterOpen: false,
            pendingDepartments: [],
            signedInFilterOpen: false,
            pendingSignedIn: [],
            managerFilterOpen: false,
            pendingManagers: [],
            locationFilterOpen: false,
            pendingLocations: [],
            gradeFilterOpen: false,
            pendingGrades: [],
            managerSearchQuery: '',
            managerDropdownOpen: false,
            managerOptions: [],
            columnPanelOpen: false,
            visibleColumns: this.loadVisibleColumns({
                department: true,
                designation: true,
                grade: true,
                manager: true,
                email: true,
                phone: true,
                signed_in: true,
                dob: true,
                location: true,
                employee_type: false,
                sub_department: false,
                date_of_joining: false,
                status: false,
                probation_status: false,
                billable: false,
                contract_valid_upto: false,
            }),
            filterOptions: {
                departments: [],
                locations: [],
                managers: [],
                designations: [],
                grades: []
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
            peopleSummary: { loading: false, data: null },
            verifyEditingKey: null,
            verifyEditValue: '',
        });

        onWillStart(async () => {
            await this.loadFilters();
            await this.loadData();
            const ctx = this.props.action && this.props.action.context;
            if (ctx && ctx.open_profile) {
                await this.openMyProfile(ctx.open_profile_tab);
            } else if (ctx && ctx.employee_id) {
                await this.onEditEmployee(ctx.employee_id);
            } else if (ctx && ctx.open_onboard) {
                this.onAddEmployee();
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

    onTopSearch(ev) {
        this.state.topSearch = ev.target.value;
        this.updateSearchDropdown();
    }

    async updateSearchDropdown() {
        const term = (this.state.topSearch || '').trim();
        if (!term) {
            this.state.searchDropdownResults = [];
            this.state.searchDropdownOpen = false;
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
            this.state.searchDropdownResults = res.rows || [];
            this.state.searchDropdownOpen = this.state.searchDropdownResults.length > 0;
        } catch (e) {
            console.error('Error searching employees:', e);
        }
    }

    onSearchFocus() {
        if (this.state.searchDropdownResults.length > 0) {
            this.state.searchDropdownOpen = true;
        }
    }

    onSearchBlur() {
        this.state.searchDropdownOpen = false;
    }

    onSearchResultClick(empId) {
        this.state.topSearch = '';
        this.state.searchDropdownResults = [];
        this.state.searchDropdownOpen = false;
        this.onEditEmployee(empId);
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

    toggleColumnPanel() {
        this.state.columnPanelOpen = !this.state.columnPanelOpen;
    }

    loadVisibleColumns(defaults) {
        try {
            const stored = localStorage.getItem('kredily_directory_visible_columns');
            if (stored) {
                return { ...defaults, ...JSON.parse(stored) };
            }
        } catch (e) {
            console.error('Error loading saved column preferences:', e);
        }
        return defaults;
    }

    saveVisibleColumns() {
        try {
            localStorage.setItem('kredily_directory_visible_columns', JSON.stringify(this.state.visibleColumns));
        } catch (e) {
            console.error('Error saving column preferences:', e);
        }
    }

    toggleColumn(key) {
        this.state.visibleColumns[key] = !this.state.visibleColumns[key];
        this.saveVisibleColumns();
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

    get userInitials() {
        const name = (session.name || '').trim();
        if (!name) return '?';
        const parts = name.split(/\s+/).filter(Boolean);
        const initials = parts.length > 1
            ? parts[0][0] + parts[parts.length - 1][0]
            : parts[0].slice(0, 2);
        return initials.toUpperCase();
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

    onDownloadTaxComputation() {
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
            this.state.salaryStructureEffDateEdit = res.effective_date_iso || '';
        } catch (e) {
            console.error('Error loading salary structure:', e);
        } finally {
            this.state.salaryStructure.loading = false;
        }
    }

    startReviseSalary() {
        this.state.reviseSalaryForm = { effective_date: '', ctc_amount: '', ctc_percent: '' };
        this.state.reviseSalaryOpen = true;
    }

    cancelReviseSalary() {
        this.state.reviseSalaryOpen = false;
    }

    formatDDMMYYYY(isoDate) {
        if (!isoDate) return '';
        const [y, m, d] = isoDate.split('-');
        return `${d}/${m}/${y}`;
    }

    onReviseCtcAmountChange(ev) {
        const current = this.state.salaryStructure.data ? this.state.salaryStructure.data.ctc : 0;
        const val = ev.target.value;
        this.state.reviseSalaryForm.ctc_amount = val;
        if (val === '' || !current) {
            this.state.reviseSalaryForm.ctc_percent = '';
        } else {
            this.state.reviseSalaryForm.ctc_percent = (((Number(val) - current) / current) * 100).toFixed(2);
        }
    }

    onReviseCtcPercentChange(ev) {
        const current = this.state.salaryStructure.data ? this.state.salaryStructure.data.ctc : 0;
        const val = ev.target.value;
        this.state.reviseSalaryForm.ctc_percent = val;
        if (val === '' || !current) {
            this.state.reviseSalaryForm.ctc_amount = '';
        } else {
            this.state.reviseSalaryForm.ctc_amount = Math.round(current * (1 + Number(val) / 100));
        }
    }

    get reviseSalaryPreviewRows() {
        const d = this.state.salaryStructure.data || {};
        const amount = this.state.reviseSalaryForm.ctc_amount;
        const newCtc = amount !== '' && amount !== null && !isNaN(amount) ? Number(amount) : null;
        const newMonthly = newCtc !== null ? newCtc / 12 : null;
        const pct = (current, revised) => {
            if (revised === null || revised === undefined || !current) return '0.00';
            return (((revised - current) / current) * 100).toFixed(2);
        };
        const newBasic = newCtc !== null ? Math.round(newCtc * 0.45) : null;
        const newPfEmployer = newMonthly !== null ? Math.round(Math.min(newMonthly * 0.45, 15000) * 0.12 * 12) : null;
        const newEsiEmployer = newMonthly !== null
            ? (newMonthly <= 21000 ? Math.round(newMonthly * 0.0325 * 12) : null)
            : null;
        const newSpecial = newCtc !== null
            ? Math.round(newCtc - (newBasic + newPfEmployer + (newEsiEmployer || 0)))
            : null;
        const rows = [
            { label: 'Basic', current: d.basic, revised: newBasic },
            { label: 'HRA', current: d.hra, revised: newCtc !== null ? d.hra : null },
            { label: 'PF Employer', current: d.pf_employer, revised: newPfEmployer },
            { label: 'Overtime', current: d.overtime, revised: newCtc !== null ? d.overtime : null },
            { label: 'Petrol Allowance 1', current: d.petrol_allowance_1, revised: newCtc !== null ? d.petrol_allowance_1 : null },
            { label: 'PETROL', current: d.petrol, revised: newCtc !== null ? d.petrol : null },
            { label: 'Hotel Allowance', current: d.hotel_allowance, revised: newCtc !== null ? d.hotel_allowance : null },
            { label: 'Medical Allowance', current: d.medical_allowance, revised: newCtc !== null ? d.medical_allowance : null },
            { label: 'ESI Employer', current: d.esi_employer, revised: newEsiEmployer },
            { label: 'Special Allowances', current: d.special, revised: newSpecial },
        ];
        return rows.map((r) => ({
            label: r.label,
            current: r.current,
            revised_display: r.revised !== null && r.revised !== undefined ? r.revised : 0,
            percent: pct(r.current, r.revised),
        }));
    }

    async saveReviseSalary() {
        this.state.reviseSalarySaving = true;
        try {
            const vals = { employee_id: this.state.profileEmployee.id };
            if (this.state.reviseSalaryForm.effective_date) {
                vals.effective_date = this.state.reviseSalaryForm.effective_date;
            }
            if (this.state.reviseSalaryForm.ctc_amount !== '') {
                vals.wage = Number(this.state.reviseSalaryForm.ctc_amount) / 12;
            }
            const res = await this.rpc('/kredily/assign_structure/update', vals);
            if (!res || !res.success) {
                console.error('Error revising salary:', res && res.error);
                alert('Failed to revise salary: ' + ((res && res.error) || 'Unknown error'));
                return;
            }
            this.state.reviseSalaryOpen = false;
            await this.loadSalaryStructure();
        } catch (e) {
            console.error('Error revising salary:', e);
            alert('Failed to revise salary.');
        } finally {
            this.state.reviseSalarySaving = false;
        }
    }

    async loadIncomeTax() {
        this.state.incomeTax.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/employee_income_tax', {
                employee_id: this.state.profileEmployee.id,
                year: this.state.incomeTax.year,
            });
            this.state.incomeTax.found = res.found;
            this.state.incomeTax.data = res;
            if (res.found && !this.state.incomeTax.year) {
                this.state.incomeTax.year = res.fy_start_year;
            }
        } catch (e) {
            console.error('Error loading income tax:', e);
        } finally {
            this.state.incomeTax.loading = false;
        }
    }

    onIncomeTaxYearChange(ev) {
        this.state.incomeTax.year = parseInt(ev.target.value, 10);
        this.loadIncomeTax();
    }

    setIncomeTaxViewMode(mode) {
        this.state.incomeTax.viewMode = mode;
    }

    get todayIsoDate() {
        return new Date().toISOString().slice(0, 10);
    }

    // Formats an ISO (yyyy-mm-dd) date as dd/mm/yyyy for display, since Chrome's
    // native <input type="date"> ignores the lang="en-GB" attribute and always
    // renders using the browser's own language setting (mm/dd/yyyy on this machine).
    formatDMY(isoDate) {
        if (!isoDate) return '';
        const parts = isoDate.split('-');
        if (parts.length !== 3) return '';
        const [y, m, d] = parts;
        return `${d}/${m}/${y}`;
    }

    formatDateMaskInput(rawValue) {
        const digits = rawValue.replace(/\D/g, '').slice(0, 8);
        let out = digits.slice(0, 2);
        if (digits.length > 2) out += '/' + digits.slice(2, 4);
        if (digits.length > 4) out += '/' + digits.slice(4, 8);
        return out;
    }

    parseDMYToIso(text) {
        const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
        if (!m) return '';
        const day = parseInt(m[1], 10);
        const month = parseInt(m[2], 10);
        const year = parseInt(m[3], 10);
        if (month < 1 || month > 12 || year < 1900 || year > 2100) return '';
        const daysInMonth = new Date(year, month, 0).getDate();
        if (day < 1 || day > daysInMonth) return '';
        const pad = (n) => String(n).padStart(2, '0');
        return `${year}-${pad(month)}-${pad(day)}`;
    }

    onOnboardDateTextInput(ev, field) {
        const masked = this.formatDateMaskInput(ev.target.value);
        ev.target.value = masked;
        this.state.onboardForm[field + '_text'] = masked;
        this.state.onboardForm[field] = this.parseDMYToIso(masked);
    }

    onOnboardDatePickerChange(ev, field) {
        const iso = ev.target.value;
        this.state.onboardForm[field] = iso;
        this.state.onboardForm[field + '_text'] = this.formatDMY(iso);
    }

    get incomeTaxYearOptions() {
        const current = this.state.incomeTax.year || new Date().getFullYear();
        const years = [];
        for (let y = current - 2; y <= current + 2; y++) years.push(y);
        return years;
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
        this.state.stationeryDesign.template = emp.card_template || 'glass_hero';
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
        this.state.managerSearchQuery = '';
        this.state.managerDropdownOpen = false;
        this.state.managerOptions = [];
        this.state.editingSection = 'reporting_manager_add';
    }

    get filteredManagerOptions() {
        return this.state.managerOptions || [];
    }

    openManagerDropdown() {
        this.state.managerDropdownOpen = true;
    }

    onManagerSearchInput(ev) {
        const query = ev.target.value;
        this.state.managerSearchQuery = query;
        this.state.managerDropdownOpen = true;
        this.state.editForm.manager_employee_id = '';

        clearTimeout(this._managerSearchTimeout);
        if (!query) {
            this.state.managerOptions = [];
            return;
        }
        this._managerSearchTimeout = setTimeout(async () => {
            try {
                const res = await this.rpc('/kredily/directory/employees/search', { query });
                this.state.managerOptions = res;
            } catch (e) {
                console.error('Error searching employees:', e);
                this.state.managerOptions = [];
            }
        }, 250);
    }

    closeManagerDropdownDelayed() {
        setTimeout(() => {
            this.state.managerDropdownOpen = false;
        }, 150);
    }

    selectManagerOption(opt) {
        this.state.editForm.manager_employee_id = opt.id;
        this.state.managerSearchQuery = opt.name;
        this.state.managerDropdownOpen = false;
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

    closeDocumentErrorModal() {
        this.state.documentErrorMessage = null;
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
        if (this.state.documentForm.category === 'id_proof' && this.state.documentForm.doc_type === 'Rental Agreement') {
            if (!this.state.documentForm.attachment) {
                alert('Please select a file.');
                return;
            }
            if (!this.state.documentForm.use_for_current_address) {
                this.state.documentErrorMessage = 'No Selections have been made against the Document!';
                return;
            }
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

    async approveDocument(recordId) {
        try {
            const res = await this.rpc('/kredily/directory/document/approve', { record_id: recordId });
            const doc = this.state.profileEmployee.documents.find(d => d.id === recordId);
            if (doc) {
                doc.verification = res.verification;
            }
        } catch (e) {
            console.error('Error approving document:', e);
            alert('Failed to approve document.');
        }
    }

    async rejectDocument(recordId) {
        try {
            const res = await this.rpc('/kredily/directory/document/reject', { record_id: recordId });
            const doc = this.state.profileEmployee.documents.find(d => d.id === recordId);
            if (doc) {
                doc.verification = res.verification;
            }
        } catch (e) {
            console.error('Error rejecting document:', e);
            alert('Failed to reject document.');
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

    onContactPhoneInput(ev) {
        const digitsOnly = ev.target.value.replace(/\D/g, '').slice(0, 10);
        this.state.editForm.work_phone = digitsOnly;
        ev.target.value = digitsOnly;
    }

    onContactAltPhoneInput(ev) {
        const digitsOnly = ev.target.value.replace(/\D/g, '').slice(0, 10);
        this.state.editForm.mobile_phone = digitsOnly;
        ev.target.value = digitsOnly;
    }

    async saveEdit() {
        const section = this.state.editingSection;
        try {
            const saveRes = await this.rpc('/kredily/directory/update_profile', {
                employee_id: this.state.profileEmployee.id,
                section: section,
                vals: this.state.editForm,
            });
            if (!saveRes || !saveRes.success) {
                this.state.onboardErrorMessage = (saveRes && saveRes.error) || 'Failed to save changes.';
                return;
            }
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
            date_of_joining_text: '',
            dob: '',
            dob_text: '',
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
            payment_mode: '',
            account_holder_name: '',
            bank_name: '',
            city: '',
            branch_name: '',
            ifsc_code: '',
            account_number: '',
        };
        this.state.preOnboarding = false;
        this.state.onboardTab = 'mandatory';
        this.state.onboardErrors = {};
        this.state.view = 'onboard';
    }

    onCancelOnboard() {
        this.state.view = 'list';
    }

    setOnboardTab(tab) {
        if (tab === 'optional' && this.state.onboardTab === 'mandatory') {
            if (!this.validateMandatoryOnboardFields()) {
                return;
            }
        }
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

    onOnboardIfscInput(ev) {
        const cleaned = ev.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11);
        this.state.onboardForm.ifsc_code = cleaned;
        ev.target.value = cleaned;
        this.clearOnboardFieldError('ifsc_code');
    }

    onOnboardAccountNumberInput(ev) {
        const digitsOnly = ev.target.value.replace(/\D/g, '').slice(0, 18);
        this.state.onboardForm.account_number = digitsOnly;
        ev.target.value = digitsOnly;
        this.clearOnboardFieldError('account_number');
    }

    togglePreOnboarding(ev) {
        this.state.preOnboarding = ev.target.checked;
    }

    validateMandatoryOnboardFields() {
        const f = this.state.onboardForm;
        const errors = {};
        if (!f.first_name || !f.first_name.trim()) errors.first_name = 'First Name is required.';
        if (!f.last_name || !f.last_name.trim()) errors.last_name = 'Last Name is required.';
        if (f.email && f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) {
            errors.email = 'Enter a valid email address.';
        }
        if (!f.phone || !f.phone.trim()) {
            errors.phone = 'Phone Number is required.';
        } else if (!/^\d{10}$/.test(f.phone.trim())) {
            errors.phone = 'Please Enter a valid Indian Number.';
        }
        this.state.onboardErrors = errors;
        return Object.keys(errors).length === 0;
    }

    validateOptionalOnboardFields() {
        const f = this.state.onboardForm;
        const errors = {};
        const ifsc = (f.ifsc_code || '').trim().toUpperCase();
        const accountNumber = (f.account_number || '').trim();
        const isBankTransfer = f.payment_mode === 'Bank Transfer';

        if (isBankTransfer && !ifsc) {
            errors.ifsc_code = 'IFSC Code is required when Payment Mode is Bank Transfer.';
        } else if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
            errors.ifsc_code = 'Enter a valid 11-character IFSC Code (e.g. SBIN0001234).';
        }

        if (isBankTransfer && !accountNumber) {
            errors.account_number = 'Account Number is required when Payment Mode is Bank Transfer.';
        } else if (accountNumber && !/^\d{9,18}$/.test(accountNumber)) {
            errors.account_number = 'Account Number must contain only digits and be 9 to 18 digits long.';
        }

        this.state.onboardErrors = errors;
        return Object.keys(errors).length === 0;
    }

    clearOnboardFieldError(field) {
        if (this.state.onboardErrors[field]) {
            delete this.state.onboardErrors[field];
        }
    }

    async onOnboardNext() {
        if (this.state.onboardTab === 'mandatory') {
            if (!this.validateMandatoryOnboardFields()) {
                return;
            }
            const f = this.state.onboardForm;
            const dupRes = await this.rpc('/kredily/directory/check_employee_duplicate', {
                phone: f.phone,
                email: f.email,
            });
            if (dupRes && dupRes.duplicate) {
                this.state.onboardErrorMessage = dupRes.error;
                return;
            }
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
        if (!this.validateOptionalOnboardFields()) {
            return;
        }
        const ifscClean = (f.ifsc_code || '').trim().toUpperCase();
        const accountNumberClean = (f.account_number || '').trim();
        if (ifscClean && accountNumberClean) {
            const bankDupRes = await this.rpc('/kredily/directory/check_bank_duplicate', {
                ifsc_code: ifscClean,
                account_number: accountNumberClean,
            });
            if (bankDupRes && bankDupRes.duplicate) {
                this.state.onboardErrorMessage = bankDupRes.error;
                return;
            }
        }
        const res = await this.rpc('/kredily/directory/add_employee', {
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
            billing_status: f.billing_status,
            ctc: f.ctc,
            payment_mode: f.payment_mode,
            account_holder_name: f.account_holder_name,
            bank_name: f.bank_name,
            city: f.city,
            branch_name: f.branch_name,
            ifsc_code: ifscClean,
            account_number: accountNumberClean,
        });
        if (!res || !res.success) {
            this.state.onboardErrorMessage = (res && res.error) || 'Failed to add employee.';
            return;
        }
        this.state.view = 'list';
        this.state.page = 1;
        await this.loadData();
        this.state.onboardSuccessMessage = 'Employee added successfully.';
    }

    closeOnboardErrorModal() {
        this.state.onboardErrorMessage = null;
    }

    closeOnboardSuccessModal() {
        this.state.onboardSuccessMessage = null;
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
            ? "Submit a deletion request for this employee? The CEO must approve it before they are removed."
            : `Submit a deletion request for these ${count} employees? The CEO must approve it before they are removed.`;
        this.state.confirmDialog = { message: msg, onConfirm: () => this._performDeleteEmployees() };
    }

    async _performDeleteEmployees() {
        this.state.confirmDialog = null;
        try {
            const res = await this.rpc('/kredily/directory/delete_employees', {
                employee_ids: this.state.selectedIds,
            });
            if (!res.success) {
                alert('Could not submit deletion request: ' + (res.error || 'unknown error'));
                return;
            }
            this.state.selectedIds = [];
            this.state.selectAll = false;
            alert('Request sent to CEO. The employee(s) will stay active until the CEO approves the deletion.');
        } catch (e) {
            console.error('Error requesting deletion:', e);
            alert('Failed to submit deletion request.');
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

    toggleSignedInFilter() {
        if (!this.state.signedInFilterOpen) {
            this.state.pendingSignedIn = [...this.state.filters.signed_in];
        }
        this.state.signedInFilterOpen = !this.state.signedInFilterOpen;
    }

    toggleSignedInOption(value) {
        const idx = this.state.pendingSignedIn.indexOf(value);
        if (idx === -1) this.state.pendingSignedIn.push(value);
        else this.state.pendingSignedIn.splice(idx, 1);
    }

    resetSignedInFilter() {
        this.state.pendingSignedIn = [];
        this.state.filters.signed_in = [];
        this.state.signedInFilterOpen = false;
        this.state.page = 1;
        this.loadData();
    }

    applySignedInFilter() {
        this.state.filters.signed_in = [...this.state.pendingSignedIn];
        this.state.signedInFilterOpen = false;
        this.state.page = 1;
        this.loadData();
    }

    toggleManagerFilter() {
        if (!this.state.managerFilterOpen) {
            this.state.pendingManagers = [...this.state.filters.manager];
        }
        this.state.managerFilterOpen = !this.state.managerFilterOpen;
    }

    toggleManagerOption(id) {
        const idx = this.state.pendingManagers.indexOf(id);
        if (idx === -1) this.state.pendingManagers.push(id);
        else this.state.pendingManagers.splice(idx, 1);
    }

    resetManagerFilter() {
        this.state.pendingManagers = [];
        this.state.filters.manager = [];
        this.state.managerFilterOpen = false;
        this.state.page = 1;
        this.loadData();
    }

    applyManagerFilter() {
        this.state.filters.manager = [...this.state.pendingManagers];
        this.state.managerFilterOpen = false;
        this.state.page = 1;
        this.loadData();
    }

    toggleLocationFilter() {
        if (!this.state.locationFilterOpen) {
            this.state.pendingLocations = [...this.state.filters.location];
        }
        this.state.locationFilterOpen = !this.state.locationFilterOpen;
    }

    toggleLocationOption(id) {
        const idx = this.state.pendingLocations.indexOf(id);
        if (idx === -1) this.state.pendingLocations.push(id);
        else this.state.pendingLocations.splice(idx, 1);
    }

    resetLocationFilter() {
        this.state.pendingLocations = [];
        this.state.filters.location = [];
        this.state.locationFilterOpen = false;
        this.state.page = 1;
        this.loadData();
    }

    applyLocationFilter() {
        this.state.filters.location = [...this.state.pendingLocations];
        this.state.locationFilterOpen = false;
        this.state.page = 1;
        this.loadData();
    }

    toggleGradeFilter() {
        if (!this.state.gradeFilterOpen) {
            this.state.pendingGrades = [...this.state.filters.grade];
        }
        this.state.gradeFilterOpen = !this.state.gradeFilterOpen;
    }

    toggleGradeOption(id) {
        const idx = this.state.pendingGrades.indexOf(id);
        if (idx === -1) this.state.pendingGrades.push(id);
        else this.state.pendingGrades.splice(idx, 1);
    }

    resetGradeFilter() {
        this.state.pendingGrades = [];
        this.state.filters.grade = [];
        this.state.gradeFilterOpen = false;
        this.state.page = 1;
        this.loadData();
    }

    applyGradeFilter() {
        this.state.filters.grade = [...this.state.pendingGrades];
        this.state.gradeFilterOpen = false;
        this.state.page = 1;
        this.loadData();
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

    async onRolloutKredily() {
        if (!confirm('Send Kredily activation links to every employee who has not signed in yet?')) {
            return;
        }
        const res = await this.rpc('/kredily/directory/rollout_kredily', {});
        if (!res.success) {
            alert('Failed to roll out Kredily activation links.');
            return;
        }
        let msg = `Activation links sent to ${res.invited_count} employee(s). ${res.already_active_count} already active.`;
        if (res.failed && res.failed.length) {
            msg += `\n\nFailed for ${res.failed.length}:\n` + res.failed.map(f => `- ${f.name}: ${f.error}`).join('\n');
        }
        alert(msg);
        await this.loadData();
    }

    // ── Verify tab ────────────────────────────────────────────
    openDirectoryTab() {
        this.state.view = 'list';
    }

    // ── People sub-tabs (Kredily People tab) ──────────────────
    async loadPeopleSummary() {
        this.state.peopleSummary.loading = true;
        try {
            const res = await this.rpc('/kredily/directory/people_summary', {});
            this.state.peopleSummary.data = res;
            this.state.verifyPendingCount = res.pending_count;
        } finally {
            this.state.peopleSummary.loading = false;
        }
    }

    async openPeopleSubTab(view) {
        this.state.view = view;
        if (view !== 'list' && view !== 'settings' && view !== 'verify') {
            await this.loadPeopleSummary();
        }
    }

    openOverviewTab() { return this.openPeopleSubTab('overview'); }
    openOrgChartTab() { return this.openPeopleSubTab('orgchart'); }
    openLifecycleTab() { return this.openPeopleSubTab('lifecycle'); }
    openInsightsTab() { return this.openPeopleSubTab('insights'); }

    async openVerifyTab() {
        this.state.view = 'verify';
        await this.loadVerifyData();
    }

    async openSettingsTab() {
        this.state.view = 'settings';
        await this.setSettingsTab(this.state.settingsTab || 'employee_id');
    }

    async setSettingsTab(tab) {
        this.state.settingsTab = tab;
        if (tab === 'employee_id') {
            await this.loadEmpIdSettings();
        } else if (tab === 'deletion') {
            await this.loadDeletionRequests();
        }
    }

    // ── Employee ID settings ────────────────────────────────────
    async loadEmpIdSettings() {
        this.state.empIdSettingsLoading = true;
        try {
            const res = await this.rpc('/kredily/directory/settings/employee_id/get', {});
            this.state.empIdSettings = {
                enabled: res.enabled,
                prefix: res.prefix,
                digits: res.digits,
                starting_from: res.starting_from,
                suggestedStart: res.suggestedStart,
            };
        } catch (e) {
            console.error('Error loading employee ID settings:', e);
        } finally {
            this.state.empIdSettingsLoading = false;
        }
    }

    startEditEmpIdSettings() {
        this.loadEmpIdSettings();
    }

    toggleEmpIdGeneration(ev) {
        this.state.empIdSettings.enabled = ev.target.checked;
    }

    cancelEmpIdSettings() {
        this.loadEmpIdSettings();
    }

    async saveEmpIdSettings() {
        const s = this.state.empIdSettings;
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
            this.state.empIdSettings = { ...this.state.empIdSettings, ...res.settings };
        } catch (e) {
            console.error('Error saving employee ID settings:', e);
            alert('Failed to save Employee ID settings.');
        }
    }

    get nextEmployeeIdPreview() {
        const s = this.state.empIdSettings;
        const digits = parseInt(s.digits, 10) || 0;
        const start = parseInt(s.starting_from, 10) || parseInt(s.suggestedStart, 10) || 0;
        const padded = digits > 0 ? String(start).padStart(digits, '0') : String(start);
        return (s.prefix || '') + padded;
    }

    // ── Deletion requests (flattened per-employee rows) ─────────
    static AVATAR_COLORS = ['#1890ff', '#f5222d', '#722ed1', '#13c2c2', '#fa8c16', '#52c41a', '#eb2f96'];

    _colorForName(name) {
        let hash = 0;
        for (let i = 0; i < name.length; i++) {
            hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
        }
        return KredilyDirectory.AVATAR_COLORS[hash % KredilyDirectory.AVATAR_COLORS.length];
    }

    get allDeletionRows() {
        const rows = [];
        for (const req of this.state.deletionRequests) {
            const names = (req.employee_names || '').split(',').map((n) => n.trim()).filter(Boolean);
            names.forEach((name, idx) => {
                rows.push({
                    key: `${req.id}-${idx}`,
                    request_id: req.id,
                    name,
                    avatar: (name[0] || 'U').toUpperCase(),
                    avatar_color: this._colorForName(name),
                    requested_by: req.requested_by,
                    request_date: req.request_date,
                    state: req.state,
                });
            });
        }
        const search = (this.state.deletionSearch || '').toLowerCase();
        return search ? rows.filter((r) => r.name.toLowerCase().includes(search)) : rows;
    }

    get deletionRows() {
        const start = (this.state.deletionPage - 1) * this.state.deletionPerPage;
        return this.allDeletionRows.slice(start, start + this.state.deletionPerPage);
    }

    onDeletionSearch(ev) {
        this.state.deletionSearch = ev.target.value;
        this.state.deletionPage = 1;
    }

    changeDeletionPerPage(ev) {
        this.state.deletionPerPage = parseInt(ev.target.value, 10);
        this.state.deletionPage = 1;
    }

    toggleDeletionSelect(key) {
        const idx = this.state.deletionSelectedIds.indexOf(key);
        if (idx === -1) {
            this.state.deletionSelectedIds.push(key);
        } else {
            this.state.deletionSelectedIds.splice(idx, 1);
        }
    }

    toggleDeletionSelectAll(ev) {
        if (ev.target.checked) {
            this.state.deletionSelectedIds = this.deletionRows.filter((r) => r.state === 'pending').map((r) => r.key);
        } else {
            this.state.deletionSelectedIds = [];
        }
    }

    async bulkApproveDeletion() {
        if (!this.state.deletionSelectedIds.length) {
            return;
        }
        const requestIds = [...new Set(this.state.deletionSelectedIds.map((key) => parseInt(key.split('-')[0], 10)))];
        try {
            const res = await this.rpc('/kredily/directory/deletion_requests/bulk_approve', {
                request_ids: requestIds,
            });
            if (!res.success) {
                alert(res.error || 'Could not bulk-approve the selected requests.');
                return;
            }
            if (res.errors && res.errors.length) {
                alert(`${res.approved_ids.length} approved. ${res.errors.length} failed (already decided or not found).`);
            }
            this.state.deletionSelectedIds = [];
            await this.loadDeletionRequests();
            await this.loadData();
        } catch (e) {
            console.error('Error bulk-approving deletion requests:', e);
            alert('Failed to bulk-approve the selected requests.');
        }
    }

    async loadDeletionRequests() {
        this.state.deletionRequestsLoading = true;
        try {
            const res = await this.rpc('/kredily/directory/deletion_requests', {});
            this.state.deletionRequests = res.requests;
            this.state.isCeo = res.is_ceo;
        } catch (e) {
            console.error('Error loading deletion requests:', e);
        } finally {
            this.state.deletionRequestsLoading = false;
        }
    }

    async decideDeletionRequest(requestId, approve) {
        try {
            const res = await this.rpc('/kredily/directory/deletion_request_decide', {
                request_id: requestId,
                approve: approve,
            });
            if (!res.success) {
                alert(res.error || 'Could not process this request.');
                return;
            }
            await this.loadDeletionRequests();
            if (approve) {
                await this.loadData();
            }
        } catch (e) {
            console.error('Error deciding deletion request:', e);
            alert('Failed to process this request.');
        }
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

    openCompanyProfileTab(tab) {
        this.action.doAction('kredily.action_kredily_dashboard', {
            additionalContext: { open_module: 'company', open_company_tab: tab },
        });
    }

    openAttendanceSubTab(tab) {
        this.action.doAction('kredily.action_kredily_dashboard', {
            additionalContext: { open_module: 'attendance', open_att_subtab: tab },
        });
    }

    openLeaveSubTab(tab) {
        this.action.doAction('kredily.action_kredily_dashboard', {
            additionalContext: { open_module: 'leave', open_leave_subtab: tab },
        });
    }

    openPayrollTab(tab) {
        this.action.doAction('kredily.action_kredily_dashboard', {
            additionalContext: { open_module: 'payroll', open_payroll_tab: tab },
        });
    }

    openSidebarModule(module) {
        if (module === 'profile') {
            this.openMyProfile();
            return;
        }
        if (module === 'holiday') {
            this.action.doAction('kredily.action_kredily_holiday');
            return;
        }
        if (module !== 'directory') {
            this.action.doAction('kredily.action_kredily_dashboard', {
                additionalContext: { open_module: module },
            });
        }
    }

    openAppLauncher() {
        this.action.doAction('kredily.action_kredily_dashboard', {
            additionalContext: { open_module: 'launcher' },
        });
    }

    toggleMenuDrawer() {
        this.state.showMenuDrawer = !this.state.showMenuDrawer;
    }

    closeMenuDrawer() {
        this.state.showMenuDrawer = false;
    }

    toggleMenuGroup(key) {
        this.state.menuDrawerOpenGroups[key] = !this.state.menuDrawerOpenGroups[key];
    }

    async openMyProfile(tab) {
        try {
            const res = await this.rpc('/kredily/my_employee_id', {});
            if (res.employee_id) {
                await this.onEditEmployee(res.employee_id);
                if (tab) this.state.profileTab = tab;
            } else {
                alert('No employee record is linked to your user account.');
            }
        } catch (e) {
            console.error('Error opening my profile:', e);
        }
    }
}

KredilyDirectory.template = "kredily.DirectoryDashboard";
KredilyDirectory.components = { ...(KredilyDirectory.components || {}), KredilyTopbarIcons };

registry.category("actions").add("kredily_directory", KredilyDirectory);
