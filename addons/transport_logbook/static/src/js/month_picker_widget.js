/** @odoo-module **/

import { registry } from "@web/core/registry";
import { standardFieldProps } from "@web/views/fields/standard_field_props";
import { Component, useState } from "@odoo/owl";
import { DateTime } from "luxon";

const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun',
                      'Jul','Aug','Sep','Oct','Nov','Dec'];
const MONTHS_FULL  = ['January','February','March','April','May','June',
                      'July','August','September','October','November','December'];

export class LogbookMonthPicker extends Component {
    static template = "transport_logbook.MonthPicker";
    static props = { ...standardFieldProps };

    setup() {
        const today = DateTime.now();
        const rawVal = this.props.record.data[this.props.name];

        let initYear  = today.year;
        let initMonth = today.month - 1; // 0-based

        if (rawVal && rawVal.isValid) {
            initYear  = rawVal.year;
            initMonth = rawVal.month - 1;
        }

        this.state = useState({ year: initYear, selMonth: initMonth });
        this._todayYear  = today.year;
        this._todayMonth = today.month - 1; // 0-based
    }

    get months() { return MONTHS_SHORT; }

    prevYear() { this.state.year--; }
    nextYear() { this.state.year++; }

    selectMonth(idx) {
        this.state.selMonth = idx;
        const dt = DateTime.fromObject({ year: this.state.year, month: idx + 1, day: 1 });
        this.props.record.update({ [this.props.name]: dt });
    }

    isSelected(idx) {
        return this.state.selMonth === idx;
    }

    isCurrentMonth(idx) {
        return this.state.year === this._todayYear && idx === this._todayMonth;
    }

    get selectedLabel() {
        return MONTHS_FULL[this.state.selMonth] + ' ' + this.state.year;
    }
}

registry.category("fields").add("logbook_month_picker", LogbookMonthPicker);
