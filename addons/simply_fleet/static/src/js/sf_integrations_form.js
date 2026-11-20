/** @odoo-module **/

import { Component, useState, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const IMG_BASE = "/simply_fleet/static/src/img/integrations/";

const TELEMATICS_PROVIDERS = [
    { id: "samsara", name: "Samsara", logo: IMG_BASE + "samsara.jpg" },
    { id: "geotab", name: "Geotab", logo: IMG_BASE + "geotab.svg" },
    { id: "navistream", name: "Navistream", logo: IMG_BASE + "streamline.png" },
    { id: "streamline", name: "Streamline", logo: IMG_BASE + "streamline.png" },
    { id: "safety_track", name: "Safety Track", logo: IMG_BASE + "safety_track.png" },
    { id: "verizon_connect", name: "Verizon Connect", logo: IMG_BASE + "verizon_connect.png" },
    { id: "easy_track", name: "Easy Track", logo: IMG_BASE + "easy_track.png" },
    { id: "bouncie", name: "Bouncie", logo: IMG_BASE + "bouncie.jpg" },
    { id: "motive", name: "Motive", logo: IMG_BASE + "motive.png" },
    { id: "wialon", name: "Wialon", logo: IMG_BASE + "wialon.png" },
    { id: "fleet_complete", name: "Fleet Complete", logo: IMG_BASE + "fleet_complete.jpg" },
    { id: "vestige_view", name: "Vestige View", logo: IMG_BASE + "vestige_view.jpg" },
    { id: "targa", name: "Targa", logo: IMG_BASE + "targa.png" },
    { id: "cartrack", name: "Cartrack", logo: IMG_BASE + "cartrack.svg" },
];

const FUEL_CARD_PROVIDERS = [
    { id: "arco", name: "ARCO", logo: IMG_BASE + "arco.png", enabled: true },
    { id: "wex", name: "WEX", logo: IMG_BASE + "wex.png", enabled: true },
];

class SfIntegrationsFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_integrations_form_root">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Integrations</span>
        </div>
    </div>

    <!-- ═══════════════ MOBILE: matches the reference app's Integrations
         screen exactly — no search bar/tabs, just a Telematics card
         (horizontally-scrolling provider row) and a Fuel Cards card,
         both always visible. ═══════════════ -->
    <div class="sf-mob-only sf-int-mob-scroll">
        <div class="sf-int-mob-card">
            <div class="sf-int-mob-card-title">Telematics</div>
            <div class="sf-int-section-desc">By integrating telematics, you will be able to pull in mileage and fault codes into Simply Fleet</div>
            <div class="sf-int-mob-row">
                <t t-foreach="telematicsList" t-as="p" t-key="p.id">
                    <div class="sf-int-mob-item">
                        <div class="sf-int-logo"><img t-att-src="p.logo" t-att-alt="p.name"/></div>
                        <div class="sf-int-name" t-esc="p.name"/>
                        <button type="button" class="sf-int-connect-btn" t-on-click="() => this.onConnect(p)">Connect</button>
                    </div>
                </t>
            </div>
        </div>
        <div class="sf-int-mob-card">
            <div class="sf-int-mob-card-title">Fuel Cards</div>
            <div class="sf-int-mob-row">
                <t t-foreach="fuelCardList" t-as="p" t-key="p.id">
                    <div class="sf-int-mob-item">
                        <div class="sf-int-logo"><img t-att-src="p.logo" t-att-alt="p.name"/></div>
                        <div class="sf-int-name" t-esc="p.name"/>
                        <t t-if="p.enabled">
                            <button type="button" class="sf-int-connect-btn" t-on-click="() => this.onConnect(p)">Connect</button>
                        </t>
                        <t t-else="">
                            <button type="button" class="sf-int-connect-btn sf-int-connect-btn-disabled" disabled="disabled">Coming Soon</button>
                        </t>
                    </div>
                </t>
            </div>
        </div>
        <div class="sf-int-footer">
            Can't find the integration that you need? Let us know at
            <a href="mailto:support@simply-fleet.com">support@simply-fleet.com</a>
        </div>
    </div>

    <div class="sf-card sf-form-card sf-desktop-only" style="padding:24px;">
        <input class="sf-form-input sf-int-search" type="text" placeholder="Search integrations"
               t-att-value="state.search" t-on-input="onSearchInput"/>

        <div class="sf-int-tabs">
            <button type="button" class="sf-int-tab" t-att-class="state.activeTab === 'all' ? 'sf-int-tab-active' : ''" t-on-click="() => this.onSelectTab('all')">
                All <span class="sf-int-tab-count" t-esc="totalCount"/>
            </button>
            <button type="button" class="sf-int-tab" t-att-class="state.activeTab === 'telematics' ? 'sf-int-tab-active' : ''" t-on-click="() => this.onSelectTab('telematics')">
                Telematics <span class="sf-int-tab-count" t-esc="telematicsList.length"/>
            </button>
            <button type="button" class="sf-int-tab" t-att-class="state.activeTab === 'fuel_cards' ? 'sf-int-tab-active' : ''" t-on-click="() => this.onSelectTab('fuel_cards')">
                Fuel Cards <span class="sf-int-tab-count" t-esc="fuelCardList.length"/>
            </button>
        </div>

        <t t-if="state.activeTab !== 'fuel_cards' and filteredTelematics.length">
            <div class="sf-int-section-title">Telematics</div>
            <div class="sf-int-section-desc">By integrating telematics, you will be able to pull in mileage and fault codes into Simply Fleet</div>
            <div class="sf-int-grid">
                <t t-foreach="visibleTelematics" t-as="p" t-key="p.id">
                    <div class="sf-int-card">
                        <div class="sf-int-logo"><img t-att-src="p.logo" t-att-alt="p.name"/></div>
                        <div class="sf-int-name" t-esc="p.name"/>
                        <button type="button" class="sf-int-connect-btn" t-on-click="() => this.onConnect(p)">Connect</button>
                    </div>
                </t>
            </div>
            <t t-if="state.activeTab === 'all' and !state.search and filteredTelematics.length > 6">
                <t t-if="!state.showAllTelematics">
                    <a href="#" class="sf-int-show-all" t-on-click.prevent="onShowAllTelematics">Show all <t t-esc="filteredTelematics.length"/> telematics ▶</a>
                </t>
                <t t-else="">
                    <a href="#" class="sf-int-show-all" t-on-click.prevent="onShowLessTelematics">Show less ▼</a>
                </t>
            </t>
        </t>

        <t t-if="state.activeTab !== 'telematics' and filteredFuelCards.length">
            <div class="sf-int-section-title" style="margin-top:20px;">Fuel Cards</div>
            <div class="sf-int-grid">
                <t t-foreach="filteredFuelCards" t-as="p" t-key="p.id">
                    <div class="sf-int-card">
                        <div class="sf-int-logo"><img t-att-src="p.logo" t-att-alt="p.name"/></div>
                        <div class="sf-int-name" t-esc="p.name"/>
                        <t t-if="p.enabled">
                            <button type="button" class="sf-int-connect-btn" t-on-click="() => this.onConnect(p)">Connect</button>
                        </t>
                        <t t-else="">
                            <button type="button" class="sf-int-connect-btn sf-int-connect-btn-disabled" disabled="disabled">Coming Soon</button>
                        </t>
                    </div>
                </t>
            </div>
        </t>

        <t t-if="!filteredTelematics.length and !filteredFuelCards.length">
            <div class="sf-loading">No integrations match your search.</div>
        </t>

        <div class="sf-int-footer">
            Can't find the integration that you need? Let us know at
            <a href="mailto:support@simply-fleet.com">support@simply-fleet.com</a>
        </div>
    </div>
</div>`;

    setup() {
        this.notification = useService("notification");
        this.state = useState({
            search: "",
            activeTab: "all",
            showAllTelematics: false,
        });
    }

    get totalCount() {
        return TELEMATICS_PROVIDERS.length + FUEL_CARD_PROVIDERS.length;
    }
    get telematicsList() {
        return TELEMATICS_PROVIDERS;
    }
    get fuelCardList() {
        return FUEL_CARD_PROVIDERS;
    }
    get filteredTelematics() {
        const kw = (this.state.search || "").toLowerCase().trim();
        if (!kw) return TELEMATICS_PROVIDERS;
        return TELEMATICS_PROVIDERS.filter(p => p.name.toLowerCase().includes(kw));
    }
    get filteredFuelCards() {
        const kw = (this.state.search || "").toLowerCase().trim();
        if (!kw) return FUEL_CARD_PROVIDERS;
        return FUEL_CARD_PROVIDERS.filter(p => p.name.toLowerCase().includes(kw));
    }
    get visibleTelematics() {
        if (this.state.activeTab === "telematics" || this.state.showAllTelematics || this.state.search) {
            return this.filteredTelematics;
        }
        return this.filteredTelematics.slice(0, 6);
    }

    onSearchInput(ev) {
        this.state.search = ev.target.value;
    }
    onSelectTab(key) {
        this.state.activeTab = key;
        this.state.showAllTelematics = false;
    }
    onShowAllTelematics() {
        this.state.showAllTelematics = true;
    }
    onShowLessTelematics() {
        this.state.showAllTelematics = false;
    }
    onConnect(provider) {
        this.notification.add(`${provider.name} integration is coming soon.`, { type: "info" });
    }
}

registry.category("actions").add("sf_integrations_form", SfIntegrationsFormView);
