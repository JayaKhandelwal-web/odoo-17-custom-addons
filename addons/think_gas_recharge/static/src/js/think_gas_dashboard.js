/** @odoo-module **/

import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { Component, useState, onWillStart, onMounted, onPatched, onWillUnmount, useRef } from "@odoo/owl";

class ThinkGasDashboard extends Component {
    static template = "think_gas_recharge.Dashboard";

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");

        this.state = useState({
            loading: true,
            section: 'dashboard',
            today_sale: 0, today_load: 0,
            month_sale: 0, month_load: 0,
            till_now_sale: 0, till_now_load: 0,
            ccms_balance: 0, card_balance: 0,
            pct_txn: '0%', pct_sales: '0%', pct_cards: '0%', pct_load: '0%',
            transactions: [], all_transactions: [], cards_list: [],
            chart_labels: [], chart_txn_count: [], chart_sales_vol: [],
            chart_active_cards: [], chart_monthly_load: [],
            // Report charts
            measure_type: 'count',
            report_chart_type: 'doughnut',
            measure_labels: [], measure_txn_counts: [], measure_amounts: [],
            last_month_weekly: [0,0,0,0], this_month_weekly: [0,0,0,0],
            outlet_sales_labels: [], outlet_sales_values: [],
            total_txn_count: 0,
            fund_cards_filtered: [],
            // Report / Transaction History
            rpt_card: 'all', rpt_type: 'all',
            rpt_start: '', rpt_end: '',
            rpt_transactions: [], rpt_grouped: [],
            rpt_txn_types: [],
            rpt_page: 1, rpt_total: 0, rpt_total_pages: 1,
            rpt_loading: false,
        });

        this.chartRefs = {
            txn:     useRef("chartTxn"),
            sales:   useRef("chartSales"),
            cards:   useRef("chartCards"),
            balance: useRef("chartBalance"),
            measure: useRef("chartMeasure"),
            salesComp: useRef("chartSalesComp"),
            outlet:  useRef("chartOutlet"),
            measureDash: useRef("chartMeasureDash"),
            salesCompDash: useRef("chartSalesCompDash"),
            outletDash: useRef("chartOutletDash"),
        };
        this.charts = {};

        onWillStart(async () => { await this.loadData(); });
        onMounted(() => {
            this._hideOdooChrome();
            document.body.classList.add('tg-dashboard-active');
            this.renderCharts();
            setTimeout(() => this._renderAnalysisCharts('Dash'), 50);
            // Auto-refresh every 5 minutes so new transactions appear without manual reload
            this._autoRefreshTimer = setInterval(() => this.loadData(), 5 * 60 * 1000);
        });
        onPatched(() => {
            this.renderCharts();
            this.renderReportCharts();
        });

        onWillUnmount(() => {
            if (this._autoRefreshTimer) clearInterval(this._autoRefreshTimer);
            document.body.classList.remove('tg-dashboard-active');
            const style = document.getElementById('tg-chrome-hide-style');
            if (style) style.remove();
            ['.o_main_navbar', 'nav.o_main_navbar', '.o_control_panel',
             '.o_cp_top', '.o_cp_bottom', '.mk_apps_sidebar_panel'].forEach(sel => {
                document.querySelectorAll(sel).forEach(el => el.style.removeProperty('display'));
            });
            const webClient = document.querySelector('.o_web_client');
            if (webClient) webClient.style.removeProperty('padding-top');
        });
    }

    async loadData() {
        this.state.loading = true;
        const data = await this.orm.call("think.gas.transaction", "get_dashboard_data", []);
        Object.assign(this.state, data);
        this.state.all_transactions = [...data.transactions];
        this.state.fund_cards_filtered = [...(data.cards_list || [])];
        this.state.loading = false;
    }

    async refresh() {
        await this.loadData();
    }

    setSection(sec) {
        this.state.section = sec;
        if (sec === 'report' && this.state.rpt_transactions.length === 0) {
            this.state.rpt_start = this._getMonthStartStr();
            this.state.rpt_end   = this._getTodayStr();
            this.state.rpt_page  = 1;
            this.searchReport();
        }
    }

    onCardChange(ev) {
        const val = ev.target.value;
        if (val === 'all') {
            this.state.transactions = this.state.all_transactions;
        } else {
            this.state.transactions = this.state.all_transactions.filter(t => t.card_number === val);
        }
    }

    fmt(val) {
        const n = parseFloat(val) || 0;
        return n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    isPctNegative(pct) { return pct && pct.startsWith('-'); }
    isPctPositive(pct) { return pct && pct.startsWith('+'); }

    renderCharts() {
        const Chart = window.Chart;
        if (!Chart || this.state.loading || this.state.section !== 'dashboard') return;

        const make = (refKey, data) => {
            const el = this.chartRefs[refKey].el;
            if (!el) return;
            if (this.charts[refKey]) this.charts[refKey].destroy();
            this.charts[refKey] = new Chart(el, {
                type: "line",
                data: {
                    labels: this.state.chart_labels,
                    datasets: [{
                        data,
                        borderColor: "rgba(255,255,255,0.9)",
                        backgroundColor: "rgba(255,255,255,0.15)",
                        borderWidth: 2,
                        fill: true,
                        tension: 0.4,
                        pointBackgroundColor: "#fff",
                        pointRadius: 4,
                        pointHoverRadius: 6,
                    }],
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: { x: { display: false }, y: { display: false } },
                },
            });
        };

        make("txn",     this.state.chart_txn_count);
        make("sales",   this.state.chart_sales_vol);
        make("cards",   this.state.chart_active_cards);
        make("balance", this.state.chart_monthly_load);

        // Also render the report-style charts on the dashboard
        this._renderAnalysisCharts('Dash');
    }

    openTransactions() {
        this.action.doAction({
            type: "ir.actions.act_window",
            name: "Transactions",
            res_model: "think.gas.transaction",
            view_mode: "list,form",
            views: [[false, "list"], [false, "form"]],
        });
    }

    onMeasureChange(ev) {
        this.state.measure_type = ev.target.value;
        this.renderReportCharts();
    }

    setReportChartType(type) {
        this.state.report_chart_type = type;
        this.renderReportCharts();
    }

    renderReportCharts() {
        const Chart = window.Chart;
        if (!Chart || this.state.loading || this.state.section !== 'report') return;
        this._renderAnalysisCharts('');
    }

    _renderAnalysisCharts(suffix) {
        const Chart = window.Chart;
        if (!Chart || this.state.loading) return;

        const COLORS = [
            '#1f77b4','#ff7f0e','#2ca02c','#d62728','#9467bd',
            '#8c564b','#e377c2','#7f7f7f','#bcbd22','#17becf','#aec7e8',
        ];

        // ── Measure Analysis ──────────────────────────────────────
        const measureKey = 'measure' + suffix;
        const measureRef = this.chartRefs[measureKey];
        if (measureRef && measureRef.el) {
            try {
                if (this.charts[measureKey]) this.charts[measureKey].destroy();
                const isCount = this.state.measure_type === 'count';
                const rawData = isCount ? this.state.measure_txn_counts : this.state.measure_amounts;
                const rawLabels = this.state.measure_labels;
                const data = Array.isArray(rawData) ? rawData.slice() : [];
                const labels = Array.isArray(rawLabels) ? rawLabels.slice() : [];
                const total = data.reduce((a, b) => a + b, 0);
                const chartType = this.state.report_chart_type;

                this.charts[measureKey] = new Chart(measureRef.el, {
                    type: chartType,
                    data: {
                        labels,
                        datasets: [{
                            data,
                            backgroundColor: COLORS,
                            borderWidth: chartType === 'doughnut' ? 2 : 0,
                            borderColor: '#fff',
                        }],
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        cutout: chartType === 'doughnut' ? '60%' : undefined,
                        plugins: {
                            legend: { position: 'bottom', labels: { boxWidth: 14, font: { size: 11 } } },
                            tooltip: {
                                callbacks: {
                                    label: (ctx) => {
                                        const val = ctx.raw;
                                        const pct = total ? ((val / total) * 100).toFixed(1) : 0;
                                        return ' ' + ctx.label + ': ' + (isCount ? val : '₹' + val.toFixed(2)) + ' (' + pct + '%)';
                                    },
                                },
                            },
                        },
                    },
                });
            } catch(e) { console.error('Measure chart error:', e); }
        }

        // ── Sales Comparison ──────────────────────────────────────
        const salesCompKey = 'salesComp' + suffix;
        const salesCompRef = this.chartRefs[salesCompKey];
        if (salesCompRef && salesCompRef.el) {
            try {
                if (this.charts[salesCompKey]) this.charts[salesCompKey].destroy();
                this.charts[salesCompKey] = new Chart(salesCompRef.el, {
                    type: 'line',
                    data: {
                        labels: ['Week1', 'Week2', 'Week3', 'Week4'],
                        datasets: [
                            {
                                label: 'Last Month',
                                data: (this.state.last_month_weekly || []).slice(),
                                borderColor: '#1f77b4',
                                backgroundColor: 'rgba(31,119,180,0.08)',
                                borderWidth: 2,
                                pointBackgroundColor: '#1f77b4',
                                pointRadius: 5,
                                tension: 0.3,
                                fill: false,
                            },
                            {
                                label: 'This Month',
                                data: (this.state.this_month_weekly || []).slice(),
                                borderColor: '#ff7f0e',
                                backgroundColor: 'rgba(255,127,14,0.08)',
                                borderWidth: 2,
                                pointBackgroundColor: '#ff7f0e',
                                pointRadius: 5,
                                tension: 0.3,
                                fill: false,
                            },
                        ],
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: {
                            legend: { position: 'bottom', labels: { boxWidth: 14, font: { size: 12 } } },
                        },
                        scales: {
                            x: { grid: { color: '#f0f0f0' } },
                            y: {
                                grid: { color: '#f0f0f0' },
                                title: { display: true, text: 'Sum Of Transaction Amount', font: { size: 11 } },
                            },
                        },
                    },
                });
            } catch(e) { console.error('Sales comparison chart error:', e); }
        }

        // ── Sales By Outlet ───────────────────────────────────────
        const outletKey = 'outlet' + suffix;
        const outletRef = this.chartRefs[outletKey];
        if (outletRef && outletRef.el) {
            try {
                if (this.charts[outletKey]) this.charts[outletKey].destroy();
                this.charts[outletKey] = new Chart(outletRef.el, {
                    type: 'bar',
                    data: {
                        labels: (this.state.outlet_sales_labels || []).slice(),
                        datasets: [{
                            label: 'Sales Amount',
                            data: (this.state.outlet_sales_values || []).slice(),
                            backgroundColor: '#4472c4',
                            borderWidth: 0,
                            borderRadius: 3,
                        }],
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: { legend: { display: false } },
                        scales: {
                            x: { grid: { display: false } },
                            y: {
                                grid: { color: '#f0f0f0' },
                                title: { display: true, text: 'Sum Of Transaction Amount', font: { size: 11 } },
                            },
                        },
                    },
                });
            } catch(e) { console.error('Outlet chart error:', e); }
        }
    }

    // ── Report section ───────────────────────────────────────────
    _getTodayStr() {
        return new Date().toISOString().split('T')[0];
    }
    _getMonthStartStr() {
        const d = new Date();
        return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().split('T')[0];
    }
    _groupByMonth(txns) {
        const groups = [];
        const seen = {};
        for (const t of txns) {
            if (!seen[t.month_label]) {
                seen[t.month_label] = [];
                groups.push({ month: t.month_label, txns: seen[t.month_label] });
            }
            seen[t.month_label].push(t);
        }
        return groups;
    }
    async searchReport() {
        this.state.rpt_loading = true;
        const data = await this.orm.call('think.gas.transaction', 'get_report_transactions', [], {
            card_number: this.state.rpt_card,
            txn_type: this.state.rpt_type,
            start_date: this.state.rpt_start,
            end_date: this.state.rpt_end,
            page: this.state.rpt_page,
        });
        this.state.rpt_transactions = data.transactions;
        this.state.rpt_grouped = this._groupByMonth(data.transactions);
        this.state.rpt_total = data.total;
        this.state.rpt_total_pages = Math.max(1, Math.ceil(data.total / data.per_page));
        if (data.txn_types && data.txn_types.length) this.state.rpt_txn_types = data.txn_types;
        this.state.rpt_loading = false;
    }
    onRptCardChange(ev)  { this.state.rpt_card  = ev.target.value; }
    onRptTypeChange(ev)  { this.state.rpt_type  = ev.target.value; }
    onRptStartChange(ev) { this.state.rpt_start = ev.target.value; }
    onRptEndChange(ev)   { this.state.rpt_end   = ev.target.value; }
    async rptSearch() {
        this.state.rpt_page = 1;
        await this.searchReport();
    }
    async rptPrevPage() {
        if (this.state.rpt_page > 1) { this.state.rpt_page--; await this.searchReport(); }
    }
    async rptNextPage() {
        if (this.state.rpt_page < this.state.rpt_total_pages) { this.state.rpt_page++; await this.searchReport(); }
    }

    downloadPDF() {
        const params = new URLSearchParams();
        if (this.state.rpt_card  && this.state.rpt_card  !== 'all') params.set('card_number', this.state.rpt_card);
        if (this.state.rpt_type  && this.state.rpt_type  !== 'all') params.set('txn_type',    this.state.rpt_type);
        if (this.state.rpt_start) params.set('start_date', this.state.rpt_start);
        if (this.state.rpt_end)   params.set('end_date',   this.state.rpt_end);
        const url = '/think_gas/report/pdf?' + params.toString();
        window.location.href = url;
    }

    onFundSearch(ev) {
        const q = (ev.target.value || '').toLowerCase();
        this.state.fund_cards_filtered = this.state.cards_list.filter(c => c.toLowerCase().includes(q));
    }

    goHome() {
        // Find the apps button while navbar is still hidden
        const appsBtn = document.querySelector(
            '.o_main_navbar .o_menu_toggle, ' +
            '.o_main_navbar .o_home_menu_toggler, ' +
            '.o_main_navbar .o_nav_entry, ' +
            '.o_main_navbar button[class*="toggle"], ' +
            '.o_main_navbar a[class*="apps"]'
        );

        if (appsBtn) {
            // Click while still hidden — JS .click() works on display:none elements.
            // The all-modules overlay renders on top before we reveal anything.
            document.body.classList.remove('tg-dashboard-active');
            appsBtn.click();

            // Remove hide styles after overlay is already painting — no flash
            setTimeout(() => {
                const style = document.getElementById('tg-chrome-hide-style');
                if (style) style.remove();
                ['.o_main_navbar', 'nav.o_main_navbar', '.o_control_panel',
                 '.o_cp_top', '.o_cp_bottom', '.mk_apps_sidebar_panel'].forEach(sel => {
                    document.querySelectorAll(sel).forEach(el => el.style.removeProperty('display'));
                });
                const webClient = document.querySelector('.o_web_client');
                if (webClient) webClient.style.removeProperty('padding-top');
            }, 80);
        } else {
            // Fallback
            const style = document.getElementById('tg-chrome-hide-style');
            if (style) style.remove();
            document.body.classList.remove('tg-dashboard-active');
            this.action.doAction({ type: 'ir.actions.client', tag: 'home' });
        }
    }

    _hideOdooChrome() {
        if (!document.getElementById('tg-chrome-hide-style')) {
            const style = document.createElement('style');
            style.id = 'tg-chrome-hide-style';
            style.textContent = `
                .o_main_navbar, nav.o_main_navbar,
                .o_control_panel, .o_cp_top, .o_cp_bottom,
                .mk_apps_sidebar_panel {
                    display: none !important;
                }
                .o_web_client { padding-top: 0 !important; }
                .o_action_manager, .o_action { height: 100vh !important; }
            `;
            document.head.appendChild(style);
        }
        ['.o_main_navbar', 'nav.o_main_navbar', '.o_control_panel',
         '.o_cp_top', '.o_cp_bottom', '.mk_apps_sidebar_panel'].forEach(sel => {
            document.querySelectorAll(sel).forEach(el => {
                el.style.setProperty('display', 'none', 'important');
            });
        });
        const webClient = document.querySelector('.o_web_client');
        if (webClient) webClient.style.setProperty('padding-top', '0', 'important');
    }

    openFundLoads() {
        this.action.doAction({
            type: "ir.actions.act_window",
            name: "CCMS Fund Loads",
            res_model: "think.gas.fund.load",
            view_mode: "list,form",
            views: [[false, "list"], [false, "form"]],
        });
    }
}

registry.category("actions").add("think_gas_dashboard_action", ThinkGasDashboard);
