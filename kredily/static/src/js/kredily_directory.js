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

export class KredilyDirectory extends Component {
    setup() {
        this.rpc = useService("rpc");
        this.action = useService("action");
        this.router = useService("router");
        const uid = session.uid;
        this.avatarUrl = `/web/image/res.users/${uid}/image_128`;
        
        this.state = useState({
            search: '',
            filters: {
                payroll: 'All',
                manager: '',
                gender: 'All',
                department: '',
                location: ''
            },
            filterOptions: {
                departments: [],
                locations: [],
                managers: []
            },
            employees: [],
            total: 0,
            page: 1,
            pages: 1,
            perPage: 10,
            selectedIds: [],
            selectAll: false,
            excludeInactive: false,
            loading: false,
            sortDropdownOpen: false,
            sortBy: 'name',
            sortDir: 'asc',
            pendingSortBy: 'name',
            pendingSortDir: 'asc'
        });

        onWillStart(async () => {
            await this.loadFilters();
            await this.loadData();
        });

        onMounted(() => {
            document.body.classList.add('kredily-force-fullscreen');
        });

        onWillUnmount(() => {
            document.body.classList.remove('kredily-force-fullscreen');
        });

        this.router.replaceState({ kd_view: 'directory' });
        this._onKdPopState = () => {
            const target = this.router.current.hash.kd_view;
            if (target && target !== 'directory' && KD_ACTION_BY_VIEW[target]) {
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

    toggleExcludeInactive(ev) {
        this.state.excludeInactive = ev.target.checked;
        this.state.page = 1;
        this.loadData();
    }

    // Pagination
    toggleSortDropdown() {
        if (!this.state.sortDropdownOpen) {
            this.state.pendingSortBy = this.state.sortBy;
            this.state.pendingSortDir = this.state.sortDir;
        }
        this.state.sortDropdownOpen = !this.state.sortDropdownOpen;
    }

    closeSortDropdown() {
        this.state.sortDropdownOpen = false;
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

    // Actions
    onAddEmployee() {
        this.action.doAction({
            type: 'ir.actions.act_window',
            name: 'Employees',
            res_model: 'hr.employee',
            views: [[false, 'form']],
            target: 'current'
        });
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

    async onReinvite(emp) {
        const res = await this.rpc('/kredily/directory/reinvite', { employee_id: emp.id });
        emp.invite_count = res.invite_count;
    }

    openSidebarModule(module) {
        if (module === 'home') {
            this.router.pushState({ kd_view: 'home' });
            this.action.doAction('kredily.action_kredily_home');
        } else if (module === 'leave') {
            this.router.pushState({ kd_view: 'leave' });
            this.action.doAction('kredily.action_kredily_leave');
        } else if (module !== 'directory') {
            this.router.pushState({ kd_view: 'dashboard' });
            this.action.doAction('kredily.action_kredily_dashboard');
        }
    }
}

KredilyDirectory.template = "kredily.DirectoryDashboard";

registry.category("actions").add("kredily_directory", KredilyDirectory);
