/** @odoo-module **/

import { Component, useState, onWillStart, onMounted, onWillUnmount } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";
import { session } from "@web/session";
import { registry } from "@web/core/registry";
import { KredilyTopbarIcons } from "./kredily_topbar_icons";

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAY_HEADERS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function pad2(n) {
    return String(n).padStart(2, '0');
}

function toIso(year, month, day) {
    return `${year}-${pad2(month)}-${pad2(day)}`;
}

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

export class KredilyHoliday extends Component {
    setup() {
        _ensureKredilyFont();
        this.rpc = useService("rpc");
        this.action = useService("action");

        const today = new Date();

        this.state = useState({
            showMenuDrawer: false,
            menuDrawerOpenGroups: {},
            tab: 'calendar',
            calView: 'month',
            calYear: today.getFullYear(),
            calMonth: today.getMonth() + 1,
            selectedDate: toIso(today.getFullYear(), today.getMonth() + 1, today.getDate()),
            holidays: [],
            loading: false,
            modalOpen: false,
            modalMode: 'add',
            modalForm: { id: null, name: '', date: '', location: '', holiday_type: 'mandatory' },
            saving: false,
            deleteConfirmId: null,
        });

        onWillStart(async () => {
            await this.loadHolidays();
        });

        onMounted(() => {
            document.body.classList.add('kredily-force-fullscreen');
        });

        onWillUnmount(() => {
            document.body.classList.remove('kredily-force-fullscreen');
        });
    }

    get employeeName() {
        return (session.name || 'EMPLOYEE').toUpperCase();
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

    toggleMenuDrawer() {
        this.state.showMenuDrawer = !this.state.showMenuDrawer;
    }

    closeMenuDrawer() {
        this.state.showMenuDrawer = false;
    }

    toggleMenuGroup(key) {
        this.state.menuDrawerOpenGroups[key] = !this.state.menuDrawerOpenGroups[key];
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

    openMyProfileTab(tab) {
        this.action.doAction('kredily.action_kredily_directory', {
            additionalContext: { open_profile: true, open_profile_tab: tab },
        });
    }

    openSidebarModule(module) {
        if (module === 'holiday') {
            return;
        }
        if (module === 'directory') {
            this.action.doAction('kredily.action_kredily_directory');
            return;
        }
        this.action.doAction('kredily.action_kredily_dashboard', {
            additionalContext: { open_module: module },
        });
    }

    openAppLauncher() {
        this.action.doAction('kredily.action_kredily_dashboard', {
            additionalContext: { open_module: 'launcher' },
        });
    }

    async loadHolidays() {
        this.state.loading = true;
        try {
            const res = await this.rpc('/kredily/holiday/list', {});
            this.state.holidays = res || [];
        } catch (e) {
            console.error('Error loading holidays:', e);
        } finally {
            this.state.loading = false;
        }
    }

    setTab(tab) {
        this.state.tab = tab;
    }

    setCalView(view) {
        this.state.calView = view;
    }

    get monthLabel() {
        return `${MONTH_NAMES[this.state.calMonth - 1]} ${this.state.calYear}`;
    }

    goToday() {
        const today = new Date();
        this.state.calYear = today.getFullYear();
        this.state.calMonth = today.getMonth() + 1;
        this.state.selectedDate = toIso(today.getFullYear(), today.getMonth() + 1, today.getDate());
    }

    prevMonth() {
        let month = this.state.calMonth - 1;
        let year = this.state.calYear;
        if (month < 1) { month = 12; year -= 1; }
        this.state.calMonth = month;
        this.state.calYear = year;
    }

    nextMonth() {
        let month = this.state.calMonth + 1;
        let year = this.state.calYear;
        if (month > 12) { month = 1; year += 1; }
        this.state.calMonth = month;
        this.state.calYear = year;
    }

    holidayForIso(iso) {
        return this.state.holidays.find((h) => h.date_iso === iso) || null;
    }

    selectDay(cell) {
        this.state.selectedDate = cell.iso;
        if (!cell.inMonth) {
            this.state.calYear = cell.year;
            this.state.calMonth = cell.month;
        }
    }

    get weekdayHeaders() {
        return WEEKDAY_HEADERS;
    }

    get calendarWeeks() {
        const { calYear, calMonth } = this.state;
        const firstOfMonth = new Date(calYear, calMonth - 1, 1);
        // JS getDay(): 0=Sun..6=Sat. Convert to Monday-first index (0=Mon..6=Sun).
        const firstWeekdayMon = (firstOfMonth.getDay() + 6) % 7;
        const daysInMonth = new Date(calYear, calMonth, 0).getDate();

        const prevMonthDate = new Date(calYear, calMonth - 2, 1);
        const daysInPrevMonth = new Date(calYear, calMonth - 1, 0).getDate();
        const prevYear = prevMonthDate.getFullYear();
        const prevMonth = prevMonthDate.getMonth() + 1;

        const nextMonthDate = new Date(calYear, calMonth, 1);
        const nextYear = nextMonthDate.getFullYear();
        const nextMonth = nextMonthDate.getMonth() + 1;

        const cells = [];

        for (let i = 0; i < firstWeekdayMon; i++) {
            const day = daysInPrevMonth - firstWeekdayMon + 1 + i;
            cells.push(this._buildCell(prevYear, prevMonth, day, false));
        }
        for (let d = 1; d <= daysInMonth; d++) {
            cells.push(this._buildCell(calYear, calMonth, d, true));
        }
        let nextDay = 1;
        while (cells.length % 7 !== 0) {
            cells.push(this._buildCell(nextYear, nextMonth, nextDay, false));
            nextDay++;
        }

        const weeks = [];
        for (let i = 0; i < cells.length; i += 7) {
            weeks.push(cells.slice(i, i + 7));
        }
        return weeks;
    }

    _buildCell(year, month, day, inMonth) {
        const iso = toIso(year, month, day);
        const holiday = this.holidayForIso(iso);
        const todayIso = toIso(new Date().getFullYear(), new Date().getMonth() + 1, new Date().getDate());
        return {
            year, month, day, iso, inMonth,
            isToday: iso === todayIso,
            isSelected: iso === this.state.selectedDate,
            holiday,
        };
    }

    get selectedDateInfo() {
        const iso = this.state.selectedDate;
        if (!iso) return null;
        const [y, m, d] = iso.split('-').map((n) => parseInt(n, 10));
        const date = new Date(y, m - 1, d);
        const weekday = WEEKDAY_NAMES[date.getDay()];
        const label = `${d} ${MONTH_NAMES[m - 1].slice(0, 3)} ${y}, ${weekday}`;
        return { iso, label, holiday: this.holidayForIso(iso) };
    }

    get sortedHolidays() {
        return [...this.state.holidays].sort((a, b) => (a.date_iso || '').localeCompare(b.date_iso || ''));
    }

    openAddHolidayModal() {
        this.state.modalMode = 'add';
        this.state.modalForm = {
            id: null,
            name: '',
            date: this.state.selectedDate,
            location: '',
            holiday_type: 'mandatory',
        };
        this.state.modalOpen = true;
    }

    openEditHolidayModal(holiday) {
        this.state.modalMode = 'edit';
        this.state.modalForm = {
            id: holiday.id,
            name: holiday.name,
            date: holiday.date_iso,
            location: holiday.location,
            holiday_type: holiday.holiday_type,
        };
        this.state.modalOpen = true;
    }

    closeModal() {
        this.state.modalOpen = false;
    }

    onImportClick() {
        alert('Import is not available yet.');
    }

    async saveHolidayModal() {
        const form = this.state.modalForm;
        if (!form.name || !form.date) {
            alert('Please enter a holiday name and date.');
            return;
        }
        this.state.saving = true;
        try {
            const vals = {
                name: form.name,
                date: form.date,
                location: form.location,
                holiday_type: form.holiday_type,
            };
            if (this.state.modalMode === 'add') {
                const rec = await this.rpc('/kredily/holiday/create', { vals });
                this.state.holidays.push(rec);
            } else {
                const rec = await this.rpc('/kredily/holiday/update', { record_id: form.id, vals });
                const idx = this.state.holidays.findIndex((h) => h.id === form.id);
                if (idx !== -1) this.state.holidays[idx] = rec;
            }
            this.state.modalOpen = false;
        } catch (e) {
            console.error('Error saving holiday:', e);
            alert('Failed to save holiday.');
        } finally {
            this.state.saving = false;
        }
    }

    askDeleteHoliday(recordId) {
        this.state.deleteConfirmId = recordId;
    }

    cancelDeleteHoliday() {
        this.state.deleteConfirmId = null;
    }

    async confirmDeleteHoliday() {
        const recordId = this.state.deleteConfirmId;
        if (!recordId) return;
        try {
            await this.rpc('/kredily/holiday/delete', { record_id: recordId });
            this.state.holidays = this.state.holidays.filter((h) => h.id !== recordId);
        } catch (e) {
            console.error('Error deleting holiday:', e);
            alert('Failed to delete holiday.');
        } finally {
            this.state.deleteConfirmId = null;
        }
    }
}

KredilyHoliday.template = "kredily.HolidayDashboard";
KredilyHoliday.components = { ...(KredilyHoliday.components || {}), KredilyTopbarIcons };

registry.category("actions").add("kredily_holiday_dashboard", KredilyHoliday);
