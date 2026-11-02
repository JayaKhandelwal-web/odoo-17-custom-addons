/** @odoo-module **/

import { Component, useState, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const MIN_VEHICLES = 5;
const IMG_BASE = "/simply_fleet/static/src/img/";
const FREE_ICON = IMG_BASE + "plan_free.png";

const PLANS = [
    { key: "essential", name: "Essential", perVehicle: 167, icon: IMG_BASE + "plan_essential.png",
      features: [
          "Preventive Maintenance Scheduling",
          "Manage Fuel, Service & Other Expenses",
          "Digital Inspections",
          "Trip Management",
          "Asset & User Management",
      ] },
    { key: "advanced", name: "Advanced", perVehicle: 334, icon: IMG_BASE + "plan_advanced.png",
      features: [
          "Everything in Essential",
          "Work Order Management",
          "Inventory Management",
          "Telematics Integrations",
          "Priority Support",
      ] },
];

const ADDONS = [
    {
        key: "wex", name: "WEX Fuel Card", initial: "W", badge: "NEW", perUnit: 40, unitLabel: "vehicle",
        features: [
            "Auto-import fuel transactions from WEX",
            "Eliminate manual fuel data entry",
            "Real-time fuel spend visibility across your fleet",
        ],
        qtyMode: "vehicles",
    },
    {
        key: "equipment", name: "Small Equipment Add-on", initial: "S", perUnit: 40, unitLabel: "equipment piece",
        features: [
            "Create Maintenance Reminders for your equipment",
            "Log services and track service history",
            "Report and track issues for each piece of equipment",
        ],
        qtyMode: "manual", defaultQty: 10,
    },
];

/* true/false render as check/cross icons; strings render as-is */
const COMPARE_SECTIONS = [
    { title: "Vehicle & User Management", rows: [
        { label: "Number of vehicles", free: "5", essential: "Unlimited", advanced: "Unlimited" },
        { label: "Number of users", free: "3", essential: "Unlimited", advanced: "Unlimited" },
        { label: "Driver management", free: true, essential: true, advanced: true },
        { label: "Uploading documentation", free: false, essential: true, advanced: true },
        { label: "Technician management", free: false, essential: false, advanced: true },
        { label: "Vehicle grouping", free: false, essential: true, advanced: true },
        { label: "Barcode scanning to identify assets", free: false, essential: false, advanced: true },
    ]},
    { title: "Preventive Maintenance", rows: [
        { label: "Scheduling preventive maintenance reminders", free: true, essential: true, advanced: true },
        { label: "Vehicle specific maintenance recommendations", free: true, essential: true, advanced: true },
        { label: "In app reminder notifications", free: true, essential: true, advanced: true },
        { label: "Service history", free: true, essential: true, advanced: true },
        { label: "Email notifications for reminders", free: false, essential: true, advanced: true },
        { label: "Uploading receipts for services", free: false, essential: true, advanced: true },
    ]},
    { title: "Vehicle Inspections", rows: [
        { label: "Creating customized inspection forms", free: true, essential: true, advanced: true },
        { label: "Inspection history", free: true, essential: true, advanced: true },
        { label: "Inspection schedules", free: true, essential: true, advanced: true },
        { label: "Capturing driver signatures", free: false, essential: true, advanced: true },
        { label: "Clicking pictures during an inspection", free: false, essential: true, advanced: true },
        { label: "Printing out inspections", free: false, essential: true, advanced: true },
    ]},
    { title: "Issues Management", rows: [
        { label: "Creating issues from inspections", free: true, essential: true, advanced: true },
        { label: "Capturing ad-hoc issues by drivers", free: true, essential: true, advanced: true },
        { label: "Attaching images to issues", free: false, essential: true, advanced: true },
    ]},
    { title: "Work Order Management", rows: [
        { label: "Creating and assigning work orders", free: true, essential: false, advanced: true },
        { label: "Attaching invoices and receipts to work orders", free: false, essential: false, advanced: true },
    ]},
    { title: "Fuel Management", rows: [
        { label: "Fuel logging", free: true, essential: true, advanced: true },
        { label: "Automatic fuel efficiency calculation", free: true, essential: true, advanced: true },
        { label: "Automatic detection of fuel station", free: false, essential: true, advanced: true },
        { label: "Uploading of fuel receipts", free: false, essential: true, advanced: true },
    ]},
    { title: "Trip Management", rows: [
        { label: "Trip logging", free: true, essential: true, advanced: true },
        { label: "Automated distance and speed detection", free: true, essential: true, advanced: true },
        { label: "Automated location detection", free: true, essential: true, advanced: true },
    ]},
    { title: "Expense Management", rows: [
        { label: "Expense logging", free: true, essential: true, advanced: true },
        { label: "Creating reminders for recurring expenses", free: true, essential: true, advanced: true },
    ]},
    { title: "Mileage Tracking", rows: [
        { label: "Mileage logging", free: true, essential: true, advanced: true },
        { label: "Daily reminders for mileage logging", free: false, essential: true, advanced: true },
    ]},
    { title: "Inventory", rows: [
        { label: "Number of Parts", free: "3", essential: false, advanced: "Unlimited" },
        { label: "Consume Inventory in Services and Work Orders", free: false, essential: false, advanced: true },
        { label: "Barcode scanning to identify parts", free: false, essential: false, advanced: true },
        { label: "Low stock alerts", free: false, essential: false, advanced: "Coming Soon" },
        { label: "Generate Inventory Reports", free: false, essential: false, advanced: "Coming Soon" },
    ]},
    { title: "AI and Automation", rows: [
        { label: "AI Credits included", free: "10 one time", essential: "2 per vehicle per month", advanced: "5 per vehicle per month" },
        { label: "AI-Powered Reporting (chat to generate reports)", free: "Uses AI credits", essential: "Uses AI credits", advanced: "Uses AI credits" },
        { label: "Receipt & invoice scanning (scan to add fill-ups/services)", free: "Uses AI credits", essential: "Uses AI credits", advanced: "Uses AI credits" },
        { label: "Voice logs (dictate to create entries)", free: "Uses AI credits", essential: "Uses AI credits", advanced: "Uses AI credits" },
        { label: "AI Credit top-ups", free: false, essential: true, advanced: true },
    ], footnote: "*AI Credits are pooled across your organization. 1 action = 1 credit. Purchased credits never expire." },
    { title: "Integrations", rows: [
        { label: "Telematics Integrations", free: false, essential: false, advanced: true },
    ]},
    { title: "Data storage", singleRow: { free: "6 Months", essential: "Unlimited", advanced: "Unlimited" } },
    { title: "Support", rows: [
        { label: "Email support", free: true, essential: true, advanced: true },
        { label: "Chat support", free: false, essential: false, advanced: true },
    ]},
    { title: "Data Setup and Onboarding", rows: [
        { label: "Bulk import", free: false, essential: true, advanced: true },
        { label: "Data migration", free: false, essential: "Add-on", advanced: "Add-on" },
        { label: "Onboarding services", free: false, essential: "Add-on", advanced: "Add-on" },
        { label: "Training", free: false, essential: "Add-on", advanced: "Add-on" },
    ]},
];

class SfBillingFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_billing_form_root">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Billing</span>
        </div>
    </div>

    <div class="sf-card sf-form-card sf-billing-card">
        <div class="sf-billing-vehicle-row">
            <div class="sf-billing-vehicle-box">
                <span>Purchase the subscription for</span>
                <div class="sf-billing-stepper">
                    <button type="button" t-on-click="onDecVehicles">−</button>
                    <input type="text" readonly="readonly" t-att-value="state.vehicleCount"/>
                    <button type="button" t-on-click="onIncVehicles">+</button>
                </div>
                <span>vehicles</span>
            </div>
            <div class="sf-billing-vehicle-hint">Minimum <t t-esc="minVehicles"/> vehicles</div>
        </div>

        <div class="sf-billing-cycle-toggle">
            <button type="button" t-attf-class="sf-billing-cycle-btn {{ state.cycle === 'monthly' ? 'sf-billing-cycle-btn-active' : '' }}" t-on-click="() => this.onSetCycle('monthly')">Monthly</button>
            <button type="button" t-attf-class="sf-billing-cycle-btn {{ state.cycle === 'yearly' ? 'sf-billing-cycle-btn-active' : '' }}" t-on-click="() => this.onSetCycle('yearly')">Yearly</button>
        </div>

        <div class="sf-billing-plans-grid">
            <t t-foreach="planData" t-as="p" t-key="p.key">
                <div class="sf-billing-plan-card">
                    <div class="sf-billing-plan-hdr">
                        <img class="sf-billing-plan-icon" t-att-src="p.icon" t-att-alt="p.name"/>
                        <span class="sf-billing-plan-name"><t t-esc="p.name"/></span>
                        <span class="sf-billing-plan-price"><t t-esc="p.priceLabel"/>/<t t-esc="p.periodLabel"/></span>
                    </div>
                    <div class="sf-billing-plan-sub-row">
                        <span class="sf-billing-plan-sub"><t t-esc="p.subLabel"/></span>
                        <span class="sf-billing-plan-for">for <t t-esc="state.vehicleCount"/> vehicles</span>
                    </div>
                    <ul class="sf-billing-plan-features">
                        <t t-foreach="p.features" t-as="f" t-key="f_index">
                            <li><t t-esc="f"/></li>
                        </t>
                    </ul>
                    <button type="button" class="sf-save-btn sf-billing-subscribe-btn" t-on-click="() => this.onSubscribe(p.name)">Subscribe</button>
                </div>
            </t>
        </div>

        <div class="sf-billing-addons-section">
            <div class="sf-form-section-title" style="margin:0 0 4px 0;padding-top:0;border-top:none;">Add-ons</div>
            <div class="sf-billing-addons-desc">Enhance your plan with additional capabilities. Add-ons require an active Essential or Advanced subscription.</div>
            <div class="sf-billing-addons-grid">
                <t t-foreach="addonData" t-as="a" t-key="a.key">
                    <div class="sf-billing-addon-card">
                        <div class="sf-billing-addon-hdr">
                            <span t-attf-class="sf-billing-addon-icon {{ a.key === 'wex' ? 'sf-billing-addon-icon-wex' : '' }}">
                                <t t-if="a.key === 'wex'">WEX</t>
                                <t t-elif="a.key === 'equipment'">
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg"><path d="m21.128 16.184s2.771-7.356 2.78-7.389c.242-.913.052-1.867-.524-2.616s-1.448-1.179-2.392-1.179h-14.885l-.165-1.167c-.333-2.221-2.203-3.833-4.446-3.833h-.486c-.552 0-.999.448-.999 1s.447 1 .999 1h.486c1.246 0 2.285.896 2.468 2.121l2.328 16.445c.095.667.576 1.208 1.226 1.38.141.038.285.056.426.056.509 0 .999-.234 1.32-.652l3.511-4.569 4.154.68c-.574.693-.934 1.57-.934 2.539 0 2.206 1.792 4 3.996 4s3.996-1.794 3.996-4c0-1.808-1.212-3.322-2.861-3.816zm-.136-9.184c.319 0 .614.145.808.398.185.242.253.546.187.842l-2.848 7.556-10.1-1.654c-1.003-.167-1.768-.958-1.903-1.967-.003-.024-.746-5.175-.746-5.175h14.601zm-12.831 12.506-.528-3.733c.34.154.698.278 1.081.342l1.824.299-2.376 3.092zm11.832 2.494c-1.102 0-1.998-.897-1.998-2s.897-2 1.998-2 1.998.897 1.998 2-.897 2-1.998 2z"/></svg>
                                </t>
                                <t t-else=""><t t-esc="a.initial"/></t>
                            </span>
                            <div>
                                <div class="sf-billing-addon-name-row">
                                    <span class="sf-billing-addon-name"><t t-esc="a.name"/></span>
                                    <t t-if="a.badge"><span class="sf-badge-beta"><t t-esc="a.badge"/></span></t>
                                </div>
                                <div class="sf-billing-addon-rate">INR <t t-esc="this.addonPerUnit(a)"/>.00 per <t t-esc="a.unitLabel"/> per <t t-esc="addonPeriod"/></div>
                            </div>
                        </div>
                        <div class="sf-billing-addon-what">What can you do with <t t-esc="a.name"/>?</div>
                        <ul class="sf-billing-plan-features">
                            <t t-foreach="a.features" t-as="f" t-key="f_index">
                                <li><t t-esc="f"/></li>
                            </t>
                        </ul>
                        <div class="sf-billing-addon-qty-row">
                            <t t-if="a.qtyMode === 'vehicles'">
                                <div class="sf-billing-addon-qty-label"><t t-esc="state.vehicleCount"/> vehicles &#215; INR <t t-esc="this.addonPerUnit(a)"/>.00</div>
                            </t>
                            <t t-else="">
                                <div class="sf-billing-addon-qty-label">Select number of equipment pieces</div>
                                <div class="sf-billing-stepper">
                                    <button type="button" t-on-click="() => this.onDecAddonQty(a.key)">−</button>
                                    <input type="text" readonly="readonly" t-att-value="state.addonQty[a.key]"/>
                                    <button type="button" t-on-click="() => this.onIncAddonQty(a.key)">+</button>
                                </div>
                            </t>
                            <div class="sf-billing-addon-total">
                                INR <t t-esc="this.addonTotal(a)"/>.00/<t t-esc="addonPeriod"/>
                                <div class="sf-billing-addon-total-sub">For <t t-esc="this.addonQtyValue(a)"/> <t t-esc="a.qtyMode === 'vehicles' ? 'vehicles' : 'pieces'"/></div>
                            </div>
                        </div>
                        <button type="button" class="sf-add-outline-btn sf-billing-addon-btn" t-on-click="() => this.onAddToPlan(a.name)">Add to Plan</button>
                        <div class="sf-billing-addon-lock">&#128274; Subscribe to Essential or Advanced to enable this add-on</div>
                    </div>
                </t>
            </div>
        </div>

        <div class="sf-billing-contact-banner">Need onboarding and migration services? <a href="https://simplyfleet.app/book-onboarding" target="_blank" rel="noopener">Get in touch</a></div>

        <div class="sf-billing-compare-title">Compare Plans</div>
        <div class="sf-table-wrapper">
            <table class="sf-tbl sf-billing-compare-tbl">
                <thead>
                    <tr>
                        <th></th>
                        <th><img class="sf-billing-plan-icon sf-billing-plan-icon-sm" t-att-src="freeIcon" alt="Free"/> Free</th>
                        <th><img class="sf-billing-plan-icon sf-billing-plan-icon-sm" t-att-src="planData[0].icon" alt="Essential"/> Essential</th>
                        <th><img class="sf-billing-plan-icon sf-billing-plan-icon-sm" t-att-src="planData[1].icon" alt="Advanced"/> Advanced</th>
                    </tr>
                </thead>
                <tbody>
                    <t t-foreach="compareSections" t-as="sec" t-key="sec_index">
                        <t t-if="sec.singleRow">
                            <tr>
                                <td class="sf-billing-section-td"><t t-esc="sec.title"/></td>
                                <td><t t-esc="sec.singleRow.free"/></td>
                                <td><t t-esc="sec.singleRow.essential"/></td>
                                <td><t t-esc="sec.singleRow.advanced"/></td>
                            </tr>
                        </t>
                        <t t-else="">
                            <tr><td class="sf-billing-section-td" colspan="4"><t t-esc="sec.title"/></td></tr>
                            <t t-foreach="sec.rows" t-as="row" t-key="row_index">
                                <tr>
                                    <td><t t-esc="row.label"/></td>
                                    <td>
                                        <t t-if="isBool(row.free)"><span t-att-class="row.free ? 'sf-billing-yes' : 'sf-billing-no'">&#8226;</span></t>
                                        <t t-else=""><t t-esc="row.free"/></t>
                                    </td>
                                    <td>
                                        <t t-if="isBool(row.essential)"><span t-att-class="row.essential ? 'sf-billing-yes' : 'sf-billing-no'">&#8226;</span></t>
                                        <t t-else=""><t t-esc="row.essential"/></t>
                                        <t t-if="row.essentialSub"><div class="sf-billing-cell-sub"><t t-esc="row.essentialSub"/></div></t>
                                    </td>
                                    <td>
                                        <t t-if="isBool(row.advanced)"><span t-att-class="row.advanced ? 'sf-billing-yes' : 'sf-billing-no'">&#8226;</span></t>
                                        <t t-else=""><t t-esc="row.advanced"/></t>
                                        <t t-if="row.advancedSub"><div class="sf-billing-cell-sub"><t t-esc="row.advancedSub"/></div></t>
                                    </td>
                                </tr>
                            </t>
                        </t>
                        <t t-if="sec.footnote">
                            <tr><td colspan="4" class="sf-billing-footnote"><t t-esc="sec.footnote"/></td></tr>
                        </t>
                    </t>
                </tbody>
            </table>
        </div>

        <div class="sf-billing-contact-banner">Need onboarding and migration services? <a href="https://simplyfleet.app/book-onboarding" target="_blank" rel="noopener">Get in touch</a></div>
    </div>
</div>`;

    setup() {
        this.notification = useService("notification");
        this.state = useState({
            vehicleCount: MIN_VEHICLES,
            cycle: "monthly",
            addonQty: Object.fromEntries(ADDONS.map(a => [a.key, a.defaultQty || 1])),
        });
    }

    get minVehicles() { return MIN_VEHICLES; }
    get compareSections() {
        const isYearly = this.state.cycle === "yearly";
        const period = isYearly ? "year" : "month";
        const essentialRate = (isYearly ? PLANS[0].perVehicle * 10 : PLANS[0].perVehicle).toLocaleString("en-IN");
        const advancedRate = (isYearly ? PLANS[1].perVehicle * 10 : PLANS[1].perVehicle).toLocaleString("en-IN");
        return COMPARE_SECTIONS.map(sec => {
            if (!sec.rows) {
                return sec;
            }
            return { ...sec, rows: sec.rows.map(row => row.label === "Number of vehicles" ? {
                ...row,
                essentialSub: `@INR ${essentialRate} per vehicle per ${period}`,
                advancedSub: `@INR ${advancedRate} per vehicle per ${period}`,
            } : row) };
        });
    }
    get addonData() { return ADDONS; }
    get freeIcon() { return FREE_ICON; }
    isBool(v) { return typeof v === "boolean"; }

    get addonPeriod() { return this.state.cycle === "yearly" ? "year" : "month"; }

    get planData() {
        const isYearly = this.state.cycle === "yearly";
        const periodLabel = isYearly ? "Year" : "Month";
        return PLANS.map(p => {
            const perVehicle = isYearly ? p.perVehicle * 10 : p.perVehicle;
            const total = perVehicle * this.state.vehicleCount;
            return {
                ...p,
                periodLabel,
                priceLabel: "INR " + total.toLocaleString("en-IN"),
                subLabel: "INR " + perVehicle.toLocaleString("en-IN") + " per vehicle per " + periodLabel.toLowerCase(),
            };
        });
    }

    addonQtyValue(a) {
        return a.qtyMode === "vehicles" ? this.state.vehicleCount : this.state.addonQty[a.key];
    }
    addonPerUnit(a) {
        return this.state.cycle === "yearly" ? a.perUnit * 10 : a.perUnit;
    }
    addonTotal(a) {
        return (this.addonPerUnit(a) * this.addonQtyValue(a)).toLocaleString("en-IN");
    }

    onIncVehicles() { this.state.vehicleCount += 1; }
    onDecVehicles() { if (this.state.vehicleCount > MIN_VEHICLES) this.state.vehicleCount -= 1; }
    onIncAddonQty(key) { this.state.addonQty[key] = (this.state.addonQty[key] || 1) + 1; }
    onDecAddonQty(key) { if ((this.state.addonQty[key] || 1) > 1) this.state.addonQty[key] -= 1; }
    onSetCycle(cycle) { this.state.cycle = cycle; }

    onSubscribe(planName) {
        this.notification.add(`Subscribing to ${planName} isn't connected to a payment provider in this environment.`, { type: "info" });
    }
    onAddToPlan(addonName) {
        this.notification.add(`${addonName} requires an active subscription first.`, { type: "warning" });
    }
}

registry.category("actions").add("sf_billing_form", SfBillingFormView);
