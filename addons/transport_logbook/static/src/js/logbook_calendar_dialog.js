/** @odoo-module **/

import { Component, useState, onWillStart } from "@odoo/owl";
import { Dialog } from "@web/core/dialog/dialog";
import { useService } from "@web/core/utils/hooks";

export class LogbookCalendarDialog extends Component {
    static template = "transport_logbook.LogbookCalendarDialog";
    static components = { Dialog };
    static props = {
        context: { type: Object, optional: true },
        onEntrySaved: { type: Function },
        close: { type: Function },
    };

    setup() {
        const now = new Date();
        this.state = useState({
            year: now.getFullYear(),
            month: now.getMonth(),
            existingDates: new Set(),
            savingDates: new Set(),
        });
        this.orm = useService("orm");
        this.notification = useService("notification");

        onWillStart(() => this.loadExistingEntries());
    }

    get monthLabel() {
        return new Date(this.state.year, this.state.month, 1)
            .toLocaleString("default", { month: "long", year: "numeric" });
    }

    get dayHeaders() {
        return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    }

    pad(n) {
        return String(n).padStart(2, "0");
    }

    dateStr(year, month, day) {
        return `${year}-${this.pad(month + 1)}-${this.pad(day)}`;
    }

    get calendarDays() {
        const { year, month, existingDates, savingDates } = this.state;
        const firstDow = new Date(year, month, 1).getDay(); // 0=Sun
        const offset = firstDow === 0 ? 6 : firstDow - 1;  // Mon-based grid
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const today = new Date();

        const days = [];
        for (let i = 0; i < offset; i++) {
            days.push({ key: `e${i}`, empty: true });
        }
        for (let d = 1; d <= daysInMonth; d++) {
            const ds = this.dateStr(year, month, d);
            const date = new Date(year, month, d);
            const isSunday = date.getDay() === 0;
            const isToday =
                date.getFullYear() === today.getFullYear() &&
                date.getMonth() === today.getMonth() &&
                date.getDate() === today.getDate();
            days.push({
                key: ds,
                date,
                dateStr: ds,
                label: d,
                empty: false,
                isSunday,
                isToday,
                hasEntry: existingDates.has(ds),
                saving: savingDates.has(ds),
            });
        }
        return days;
    }

    async loadExistingEntries() {
        const { year, month } = this.state;
        const first = this.dateStr(year, month, 1);
        const last = this.dateStr(year, month, new Date(year, month + 1, 0).getDate());
        const entries = await this.orm.searchRead(
            "transport.logbook.entry",
            [["date", ">=", first], ["date", "<=", last]],
            ["date"]
        );
        this.state.existingDates = new Set(entries.map((e) => e.date));
    }

    prevMonth() {
        if (this.state.month === 0) { this.state.month = 11; this.state.year -= 1; }
        else { this.state.month -= 1; }
        this.loadExistingEntries();
    }

    nextMonth() {
        if (this.state.month === 11) { this.state.month = 0; this.state.year += 1; }
        else { this.state.month += 1; }
        this.loadExistingEntries();
    }

    async onDayClick(day) {
        if (day.empty || day.hasEntry || day.saving) return;

        // Mark as saving
        this.state.savingDates = new Set([...this.state.savingDates, day.dateStr]);

        try {
            // Fetch last entry for vehicle/company/running_km defaults
            const last = await this.orm.searchRead(
                "transport.logbook.entry",
                [],
                ["vehicle_id", "vehicle_type", "company_id", "running_km"],
                { limit: 1, order: "date desc, id desc" }
            );

            const isSunday = day.date.getDay() === 0;
            const values = { date: day.dateStr };

            if (last.length) {
                const l = last[0];
                if (l.vehicle_id)  values.vehicle_id  = l.vehicle_id[0];
                if (l.vehicle_type) values.vehicle_type = l.vehicle_type;
                if (l.company_id)  values.company_id  = l.company_id[0];
                values.running_km = isSunday ? 0.0 : (l.running_km || 0.0);
            }
            values.trip_number = isSunday ? 0 : 1;

            await this.orm.create("transport.logbook.entry", [values]);

            // Mark date as saved
            this.state.existingDates = new Set([...this.state.existingDates, day.dateStr]);
            await this.props.onEntrySaved();

        } catch {
            this.notification.add("Failed to create entry", { type: "danger" });
        } finally {
            const saving = new Set(this.state.savingDates);
            saving.delete(day.dateStr);
            this.state.savingDates = saving;
        }
    }
}
