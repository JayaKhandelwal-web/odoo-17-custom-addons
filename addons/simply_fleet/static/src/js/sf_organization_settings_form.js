/** @odoo-module **/

import { Component, useState, useRef, useExternalListener, onWillStart, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const DISTANCE_OPTIONS = [
    { value: "hours", label: "Hours" },
    { value: "km", label: "Kilometers" },
    { value: "miles", label: "Miles" },
];
const VOLUME_OPTIONS = [
    { value: "gallons_uk", label: "Gallons (UK)" },
    { value: "gallons_us", label: "Gallons (US)" },
    { value: "liters", label: "Liters" },
];
const CONSUMPTION_OPTIONS = [
    { value: "km_g_uk", label: "km/g (UK)" },
    { value: "km_g_us", label: "km/g (US)" },
    { value: "km_l", label: "km/L" },
    { value: "l_100km", label: "L/100km" },
    { value: "mi_l", label: "mi/L" },
    { value: "mpg_uk", label: "mpg (UK)" },
    { value: "mpg_us", label: "mpg (US)" },
];
const HOURLY_CONSUMPTION_OPTIONS = [
    { value: "gal_uk_hr", label: "G (UK)/Hr" },
    { value: "gal_us_hr", label: "G (US)/Hr" },
    { value: "l_hr", label: "L/Hr" },
];

/* Curated currency picker list — matches res.currency records by ISO code
   (the "name" field) so it works regardless of whether those currencies
   are active/archived in this database, but always shows this exact
   "Full Name (CODE)" label rather than res.currency's own full_name. */
const CURRENCY_LIST = [
    { code: "AFN", label: "Afghan Afghani (AFN)" },
    { code: "ALL", label: "Albanian Lek (ALL)" },
    { code: "DZD", label: "Algerian Dinar (DZD)" },
    { code: "AOA", label: "Angolan Kwanza (AOA)" },
    { code: "ARS", label: "Argentine Peso (ARS)" },
    { code: "AMD", label: "Armenian Dram (AMD)" },
    { code: "AUD", label: "Australian Dollar (AUD)" },
    { code: "AZN", label: "Azerbaijan Manat (AZN)" },
    { code: "BSD", label: "Bahamian Dollar (BSD)" },
    { code: "BHD", label: "Bahraini Dinar (BHD)" },
    { code: "BDT", label: "Bangladeshi Taka (BDT)" },
    { code: "BBD", label: "Barbadian Dollar (BBD)" },
    { code: "BYN", label: "Belarusian Ruble (BYN)" },
    { code: "BZD", label: "Belize Dollar (BZD)" },
    { code: "BMD", label: "Bermudian Dollar (BMD)" },
    { code: "BTN", label: "Bhutanese Ngultrum (BTN)" },
    { code: "BOB", label: "Bolivian Boliviano (BOB)" },
    { code: "BAM", label: "Bosnia and Herzegovina Convertible Mark (BAM)" },
    { code: "BWP", label: "Botswana Pula (BWP)" },
    { code: "BRL", label: "Brazilian Real (BRL)" },
    { code: "BND", label: "Brunei Dollar (BND)" },
    { code: "BGN", label: "Bulgarian Lev (BGN)" },
    { code: "BIF", label: "Burundian Franc (BIF)" },
    { code: "CVE", label: "Cabo Verdean Escudo (CVE)" },
    { code: "KHR", label: "Cambodian Riel (KHR)" },
    { code: "CAD", label: "Canadian Dollar (CAD)" },
    { code: "KYD", label: "Cayman Islands Dollar (KYD)" },
    { code: "XAF", label: "Central African CFA Franc (XAF)" },
    { code: "XPF", label: "CFP Franc (XPF)" },
    { code: "CLP", label: "Chilean Peso (CLP)" },
    { code: "CNY", label: "Chinese Yuan (CNY)" },
    { code: "COP", label: "Colombian Peso (COP)" },
    { code: "KMF", label: "Comorian Franc (KMF)" },
    { code: "CDF", label: "Congolese Franc (CDF)" },
    { code: "CRC", label: "Costa Rican Colón (CRC)" },
    { code: "CUP", label: "Cuban Peso (CUP)" },
    { code: "CZK", label: "Czech Koruna (CZK)" },
    { code: "DKK", label: "Danish Krone (DKK)" },
    { code: "DJF", label: "Djiboutian Franc (DJF)" },
    { code: "DOP", label: "Dominican Peso (DOP)" },
    { code: "XCD", label: "East Caribbean Dollar (XCD)" },
    { code: "EGP", label: "Egyptian Pound (EGP)" },
    { code: "ERN", label: "Eritrean Nakfa (ERN)" },
    { code: "ETB", label: "Ethiopian Birr (ETB)" },
    { code: "EUR", label: "Euro (EUR)" },
    { code: "FJD", label: "Fijian Dollar (FJD)" },
    { code: "GMD", label: "Gambian Dalasi (GMD)" },
    { code: "GEL", label: "Georgian Lari (GEL)" },
    { code: "GHS", label: "Ghanaian Cedi (GHS)" },
    { code: "GIP", label: "Gibraltar Pound (GIP)" },
    { code: "GTQ", label: "Guatemalan Quetzal (GTQ)" },
    { code: "GNF", label: "Guinean Franc (GNF)" },
    { code: "GYD", label: "Guyanese Dollar (GYD)" },
    { code: "HTG", label: "Haitian Gourde (HTG)" },
    { code: "HNL", label: "Honduran Lempira (HNL)" },
    { code: "HKD", label: "Hong Kong Dollar (HKD)" },
    { code: "HUF", label: "Hungarian Forint (HUF)" },
    { code: "ISK", label: "Icelandic Króna (ISK)" },
    { code: "INR", label: "Indian Rupee (INR)" },
    { code: "IDR", label: "Indonesian Rupiah (IDR)" },
    { code: "IRR", label: "Iranian Rial (IRR)" },
    { code: "IQD", label: "Iraqi Dinar (IQD)" },
    { code: "JMD", label: "Jamaican Dollar (JMD)" },
    { code: "JPY", label: "Japanese Yen (JPY)" },
    { code: "JOD", label: "Jordanian Dinar (JOD)" },
    { code: "KZT", label: "Kazakhstani Tenge (KZT)" },
    { code: "KES", label: "Kenyan Shilling (KES)" },
    { code: "KWD", label: "Kuwaiti Dinar (KWD)" },
    { code: "KGS", label: "Kyrgyzstani Som (KGS)" },
    { code: "LAK", label: "Lao Kip (LAK)" },
    { code: "LBP", label: "Lebanese Pound (LBP)" },
    { code: "LSL", label: "Lesotho Loti (LSL)" },
    { code: "LRD", label: "Liberian Dollar (LRD)" },
    { code: "LYD", label: "Libyan Dinar (LYD)" },
    { code: "MOP", label: "Macanese Pataca (MOP)" },
    { code: "MGA", label: "Malagasy Ariary (MGA)" },
    { code: "MWK", label: "Malawian Kwacha (MWK)" },
    { code: "MYR", label: "Malaysian Ringgit (MYR)" },
    { code: "MVR", label: "Maldivian Rufiyaa (MVR)" },
    { code: "MRU", label: "Mauritanian Ouguiya (MRU)" },
    { code: "MUR", label: "Mauritian Rupee (MUR)" },
    { code: "MXN", label: "Mexican Peso (MXN)" },
    { code: "MDL", label: "Moldovan Leu (MDL)" },
    { code: "MNT", label: "Mongolian Tughrik (MNT)" },
    { code: "MAD", label: "Moroccan Dirham (MAD)" },
    { code: "MZN", label: "Mozambican Metical (MZN)" },
    { code: "MMK", label: "Myanmar Kyat (MMK)" },
    { code: "NAD", label: "Namibian Dollar (NAD)" },
    { code: "NPR", label: "Nepalese Rupee (NPR)" },
    { code: "ANG", label: "Netherlands Antillean Guilder (ANG)" },
    { code: "TWD", label: "New Taiwan Dollar (TWD)" },
    { code: "NZD", label: "New Zealand Dollar (NZD)" },
    { code: "NIO", label: "Nicaraguan Córdoba (NIO)" },
    { code: "NGN", label: "Nigerian Naira (NGN)" },
    { code: "KPW", label: "North Korean Won (KPW)" },
    { code: "NOK", label: "Norwegian Krone (NOK)" },
    { code: "OMR", label: "Omani Rial (OMR)" },
    { code: "PKR", label: "Pakistani Rupee (PKR)" },
    { code: "PAB", label: "Panamanian Balboa (PAB)" },
    { code: "PGK", label: "Papua New Guinean Kina (PGK)" },
    { code: "PYG", label: "Paraguayan Guaraní (PYG)" },
    { code: "PHP", label: "Philippine Peso (PHP)" },
    { code: "PLN", label: "Polish Złoty (PLN)" },
    { code: "QAR", label: "Qatari Riyal (QAR)" },
    { code: "RON", label: "Romanian Leu (RON)" },
    { code: "RUB", label: "Russian Ruble (RUB)" },
    { code: "RWF", label: "Rwandan Franc (RWF)" },
    { code: "SHP", label: "Saint Helena Pound (SHP)" },
    { code: "WST", label: "Samoan Tālā (WST)" },
    { code: "STN", label: "São Tomé and Príncipe Dobra (STN)" },
    { code: "SAR", label: "Saudi Riyal (SAR)" },
    { code: "RSD", label: "Serbian Dinar (RSD)" },
    { code: "SCR", label: "Seychellois Rupee (SCR)" },
    { code: "SLE", label: "Sierra Leonean Leone (SLE)" },
    { code: "SGD", label: "Singapore Dollar (SGD)" },
    { code: "SBD", label: "Solomon Islands Dollar (SBD)" },
    { code: "SOS", label: "Somali Shilling (SOS)" },
    { code: "ZAR", label: "South African Rand (ZAR)" },
    { code: "KRW", label: "South Korean Won (KRW)" },
    { code: "SSP", label: "South Sudanese Pound (SSP)" },
    { code: "LKR", label: "Sri Lankan Rupee (LKR)" },
    { code: "SDG", label: "Sudanese Pound (SDG)" },
    { code: "SRD", label: "Surinamese Dollar (SRD)" },
    { code: "SEK", label: "Swedish Krona (SEK)" },
    { code: "CHF", label: "Swiss Franc (CHF)" },
    { code: "SYP", label: "Syrian Pound (SYP)" },
    { code: "TJS", label: "Tajikistani Somoni (TJS)" },
    { code: "TZS", label: "Tanzanian Shilling (TZS)" },
    { code: "THB", label: "Thai Baht (THB)" },
    { code: "TOP", label: "Tongan Paʻanga (TOP)" },
    { code: "TTD", label: "Trinidad and Tobago Dollar (TTD)" },
    { code: "TND", label: "Tunisian Dinar (TND)" },
    { code: "TRY", label: "Turkish Lira (TRY)" },
    { code: "TMT", label: "Turkmenistan Manat (TMT)" },
    { code: "UGX", label: "Ugandan Shilling (UGX)" },
    { code: "UAH", label: "Ukrainian Hryvnia (UAH)" },
    { code: "AED", label: "United Arab Emirates Dirham (AED)" },
    { code: "GBP", label: "United Kingdom Pound Sterling (GBP)" },
    { code: "USD", label: "United States Dollar (USD)" },
    { code: "UYU", label: "Uruguayan Peso (UYU)" },
    { code: "UZS", label: "Uzbekistani Som (UZS)" },
    { code: "VUV", label: "Vanuatu Vatu (VUV)" },
    { code: "VES", label: "Venezuelan Bolívar Soberano (VES)" },
    { code: "VND", label: "Vietnamese Đồng (VND)" },
    { code: "XOF", label: "West African CFA Franc (XOF)" },
    { code: "YER", label: "Yemeni Rial (YER)" },
    { code: "ZMW", label: "Zambian Kwacha (ZMW)" },
    { code: "ZWG", label: "Zimbabwe Gold (ZiG)" },
];

/* Setup > Organization Settings — identity fields (name, address, country,
   phone, currency, logo) read/write the real res.company record (this is
   actual company data, not a duplicate), while the distance/volume/
   consumption unit preferences live on their own singleton settings record
   (simply.fleet.organization.settings), same get_settings_id() pattern as
   sf_operator_settings_form.js / sf_notification_settings_form.js. */

class SfOrganizationSettingsFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_organization_settings_form_root">
    <div class="sf-hdr">
        <button type="button" class="sf-mob-back-btn sf-mob-only" t-on-click="onBack" aria-label="Back">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <div class="sf-title-wrap">
            <span class="sf-title">Organization Settings</span>
        </div>
        <div class="sf-hdr-right">
            <button class="sf-save-btn" t-on-click="onSave">Save</button>
        </div>
    </div>

    <t t-if="state.loading">
        <div class="sf-card sf-form-card">
            <div class="sf-loading">Loading&#8230;</div>
        </div>
    </t>
    <t t-else="">
        <!-- ═══════════════ MOBILE: matches the reference app's
             Organization Settings screen exactly (full-width logo box
             with corner pencil overlay, Address 1/Address 2 split,
             Distance+Volume and Consumption+Currency paired 2-up after
             the divider). ═══════════════ -->
        <div class="sf-mob-only sf-orgset-mob-scroll">
            <div class="sf-orgset-mob-logo-box" t-on-click="onClickLogoZone">
                <t t-if="state.form.logoPreview">
                    <img t-att-src="state.form.logoPreview" class="sf-orgset-mob-logo-img"/>
                    <span class="sf-orgset-mob-logo-pencil">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#112b3c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                    </span>
                </t>
                <t t-else="">
                    <span class="sf-add-part-mob-image-plus">+</span><span>Add Logo</span>
                </t>
            </div>

            <div t-attf-class="sf-form-field{{ state.attemptedSave and !state.form.name ? ' sf-input-invalid' : '' }}">
                <label class="sf-form-label">Organization Name</label>
                <input class="sf-form-input" type="text" placeholder="Organization Name" t-att-value="state.form.name" t-on-input="(ev) => this.onField('name', ev.target.value)"/>
                <t t-if="state.attemptedSave and !state.form.name">
                    <div class="sf-required-msg">This is required</div>
                </t>
            </div>
            <div t-attf-class="sf-form-field{{ state.attemptedSave and !state.form.street ? ' sf-input-invalid' : '' }}">
                <label class="sf-form-label">Address 1</label>
                <input class="sf-form-input" type="text" placeholder="Address 1" t-att-value="state.form.street" t-on-input="(ev) => this.onField('street', ev.target.value)"/>
                <t t-if="state.attemptedSave and !state.form.street">
                    <div class="sf-required-msg">This is required</div>
                </t>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Address 2</label>
                <input class="sf-form-input" type="text" placeholder="Address 2" t-att-value="state.form.street2" t-on-input="(ev) => this.onField('street2', ev.target.value)"/>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Country</label>
                <div class="sf-dd-wrap" style="width:100%;">
                    <input type="text" class="sf-form-select sf-dd-toggle" style="width:100%;cursor:text;"
                           t-att-value="state.openDd === 'country' ? (state.ddSearchText || selectedCountryLabel) : selectedCountryLabel"
                           placeholder="Select Country"
                           t-on-focus="(ev) => this.onDdInputFocus(ev, 'country')"
                           t-on-input="onDdSearchInput"
                           t-on-click.stop="() => {}"/>
                    <t t-if="state.openDd === 'country'">
                        <div class="sf-dd-panel" style="width:100%;" t-on-click.stop="() => {}">
                            <div class="sf-dd-list">
                                <t t-foreach="filteredCountries" t-as="c" t-key="c.id">
                                    <div class="sf-dd-item" t-att-class="this.isSel(c.id, state.form.country_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectCountry(c.id)"><t t-esc="c.name"/></div>
                                </t>
                            </div>
                        </div>
                    </t>
                </div>
            </div>
            <div class="sf-form-field">
                <label class="sf-form-label">Phone</label>
                <input class="sf-form-input" type="text" inputmode="numeric" placeholder="Phone" t-att-value="state.form.phone" t-on-input="onPhoneInput"/>
            </div>

            <hr class="sf-orgset-mob-divider"/>

            <div class="sf-eq-mob-row2">
                <div class="sf-form-field" style="margin:0;flex:1;">
                    <label class="sf-form-label">Distance</label>
                    <div class="sf-dd-wrap" style="width:100%;">
                        <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-on-click="(ev) => this.onToggleDd(ev, 'distance')">
                            <span><t t-esc="selectedDistanceLabel"/></span>
                        </button>
                        <t t-if="state.openDd === 'distance'">
                            <div class="sf-dd-panel" style="width:100%;" t-on-click.stop="() => {}">
                                <div class="sf-dd-list">
                                    <t t-foreach="distanceOptions" t-as="o" t-key="o.value">
                                        <div class="sf-dd-item" t-att-class="o.value === state.form.distance_uom ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectField('distance_uom', o.value)"><t t-esc="o.label"/></div>
                                    </t>
                                </div>
                            </div>
                        </t>
                    </div>
                </div>
                <div class="sf-form-field" style="margin:0;flex:1;">
                    <label class="sf-form-label">Volume</label>
                    <div class="sf-dd-wrap" style="width:100%;">
                        <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-on-click="(ev) => this.onToggleDd(ev, 'volume')">
                            <span><t t-esc="selectedVolumeLabel"/></span>
                        </button>
                        <t t-if="state.openDd === 'volume'">
                            <div class="sf-dd-panel" style="width:100%;" t-on-click.stop="() => {}">
                                <div class="sf-dd-list">
                                    <t t-foreach="volumeOptions" t-as="o" t-key="o.value">
                                        <div class="sf-dd-item" t-att-class="o.value === state.form.volume_uom ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectField('volume_uom', o.value)"><t t-esc="o.label"/></div>
                                    </t>
                                </div>
                            </div>
                        </t>
                    </div>
                </div>
            </div>
            <div class="sf-eq-mob-row2">
                <div class="sf-form-field" style="margin:0;flex:1;">
                    <label class="sf-form-label">Consumption</label>
                    <div class="sf-dd-wrap" style="width:100%;">
                        <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-on-click="(ev) => this.onToggleDd(ev, 'consumption')">
                            <span><t t-esc="selectedConsumptionLabel"/></span>
                        </button>
                        <t t-if="state.openDd === 'consumption'">
                            <div class="sf-dd-panel" style="width:100%;" t-on-click.stop="() => {}">
                                <div class="sf-dd-list">
                                    <t t-foreach="consumptionOptions" t-as="o" t-key="o.value">
                                        <div class="sf-dd-item" t-att-class="o.value === state.form.consumption_uom ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectField('consumption_uom', o.value)"><t t-esc="o.label"/></div>
                                    </t>
                                </div>
                            </div>
                        </t>
                    </div>
                </div>
                <div class="sf-form-field" style="margin:0;flex:1;">
                    <label class="sf-form-label">Currency</label>
                    <div class="sf-dd-wrap" style="width:100%;">
                        <input type="text" class="sf-form-select sf-dd-toggle" style="width:100%;cursor:text;"
                               t-att-value="state.openDd === 'currency' ? (state.ddSearchText || selectedCurrencyLabel) : selectedCurrencyLabel"
                               placeholder="Select Currency"
                               t-on-focus="(ev) => this.onDdInputFocus(ev, 'currency')"
                               t-on-input="onDdSearchInput"
                               t-on-click.stop="() => {}"/>
                        <t t-if="state.openDd === 'currency'">
                            <div class="sf-dd-panel" style="width:100%;" t-on-click.stop="() => {}">
                                <div class="sf-dd-list">
                                    <t t-foreach="filteredCurrencies" t-as="c" t-key="c.id">
                                        <div class="sf-dd-item" t-att-class="this.isSel(c.id, state.form.currency_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectCurrency(c.id)"><t t-esc="c.label"/></div>
                                    </t>
                                </div>
                            </div>
                        </t>
                    </div>
                </div>
            </div>

            <div class="sf-orgset-mob-toggle-row">
                <span>We have vehicles whose consumption will be calculated in Hours</span>
                <label class="sf-toggle-switch">
                    <input type="checkbox" t-att-checked="state.form.hourly_consumption_enabled" t-on-change="(ev) => this.onField('hourly_consumption_enabled', ev.target.checked)"/>
                    <span class="sf-toggle-slider"></span>
                </label>
            </div>

            <t t-if="state.form.hourly_consumption_enabled">
                <div class="sf-form-field">
                    <label class="sf-form-label">Hourly Consumption</label>
                    <div class="sf-dd-wrap" style="width:100%;">
                        <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-on-click="(ev) => this.onToggleDd(ev, 'hourly_consumption')">
                            <span><t t-esc="selectedHourlyConsumptionLabel"/></span>
                        </button>
                        <t t-if="state.openDd === 'hourly_consumption'">
                            <div class="sf-dd-panel" style="width:100%;" t-on-click.stop="() => {}">
                                <div class="sf-dd-list">
                                    <t t-foreach="hourlyConsumptionOptions" t-as="o" t-key="o.value">
                                        <div class="sf-dd-item" t-att-class="o.value === state.form.hourly_consumption_uom ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectField('hourly_consumption_uom', o.value)"><t t-esc="o.label"/></div>
                                    </t>
                                </div>
                            </div>
                        </t>
                    </div>
                </div>
            </t>
        </div>

        <div class="sf-card sf-form-card sf-desktop-only" style="padding:24px;">
            <div class="sf-vehicle-photo-row">
                <div class="sf-photo-block">
                    <t t-if="state.form.logoPreview">
                        <div class="sf-photo-upload-circle">
                            <div class="sf-doc-preview-imgwrap" style="border-radius:50%;">
                                <img t-att-src="state.form.logoPreview"/>
                                <div class="sf-doc-preview-overlay">
                                    <button type="button" class="sf-doc-preview-overlay-btn" title="View" t-on-click.stop="onOpenLogoViewer">
                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>
                                    </button>
                                    <button type="button" class="sf-doc-preview-overlay-btn" title="Remove" t-on-click.stop="onClearLogo">
                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="9" y1="9" x2="15" y2="15"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                                    </button>
                                </div>
                            </div>
                        </div>
                        <button type="button" class="sf-add-outline-btn" style="margin-top:8px;margin-left:23px;" t-on-click="onClickLogoZone">Change</button>
                    </t>
                    <t t-else="">
                        <div class="sf-photo-upload-circle" t-on-click="onClickLogoZone">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                            <span class="sf-photo-upload-label">Upload Logo</span>
                        </div>
                    </t>
                    <input type="file" accept="image/*" class="sf-attach-file-input" t-ref="logoInput" t-on-change="onLogoFileChange" style="display:none;"/>
                </div>

                <div style="flex:1 1 auto;min-width:0;max-width:460px;display:flex;flex-direction:column;gap:14px;margin-left:35px;">
                    <div class="sf-form-field">
                        <label class="sf-form-label">Organization Name</label>
                        <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.name ? 'sf-input-invalid' : ''" type="text" placeholder="Organization Name" t-att-value="state.form.name" t-on-input="(ev) => this.onField('name', ev.target.value)"/>
                        <t t-if="state.attemptedSave and !state.form.name">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Address</label>
                        <input class="sf-form-input" t-att-class="state.attemptedSave and !state.form.street ? 'sf-input-invalid' : ''" type="text" placeholder="Address" t-att-value="state.form.street" t-on-input="(ev) => this.onField('street', ev.target.value)"/>
                        <t t-if="state.attemptedSave and !state.form.street">
                            <div class="sf-required-msg">This is required</div>
                        </t>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Country</label>
                        <div class="sf-dd-wrap" style="width:100%;">
                            <input type="text" class="sf-form-select sf-dd-toggle" style="width:100%;cursor:text;"
                                   t-att-value="state.openDd === 'country' ? (state.ddSearchText || selectedCountryLabel) : selectedCountryLabel"
                                   placeholder="Select Country"
                                   t-on-focus="(ev) => this.onDdInputFocus(ev, 'country')"
                                   t-on-input="onDdSearchInput"
                                   t-on-click.stop="() => {}"/>
                            <t t-if="state.openDd === 'country'">
                                <div class="sf-dd-panel" style="width:100%;" t-on-click.stop="() => {}">
                                    <div class="sf-dd-list">
                                        <t t-foreach="filteredCountries" t-as="c" t-key="c.id">
                                            <div class="sf-dd-item" t-att-class="this.isSel(c.id, state.form.country_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectCountry(c.id)"><t t-esc="c.name"/></div>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Phone</label>
                        <input class="sf-form-input" type="text" inputmode="numeric" placeholder="Phone" t-att-value="state.form.phone" t-on-input="onPhoneInput"/>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Currency</label>
                        <div class="sf-dd-wrap" style="width:100%;">
                            <input type="text" class="sf-form-select sf-dd-toggle" style="width:100%;cursor:text;"
                                   t-att-value="state.openDd === 'currency' ? (state.ddSearchText || selectedCurrencyLabel) : selectedCurrencyLabel"
                                   placeholder="Select Currency"
                                   t-on-focus="(ev) => this.onDdInputFocus(ev, 'currency')"
                                   t-on-input="onDdSearchInput"
                                   t-on-click.stop="() => {}"/>
                            <t t-if="state.openDd === 'currency'">
                                <div class="sf-dd-panel" style="width:100%;" t-on-click.stop="() => {}">
                                    <div class="sf-dd-list">
                                        <t t-foreach="filteredCurrencies" t-as="c" t-key="c.id">
                                            <div class="sf-dd-item" t-att-class="this.isSel(c.id, state.form.currency_id) ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectCurrency(c.id)"><t t-esc="c.label"/></div>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>

                    <hr style="border:none;border-top:1px solid #DFE3EE;margin:4px 0;"/>

                    <div class="sf-form-field">
                        <label class="sf-form-label">Distance</label>
                        <div class="sf-dd-wrap" style="width:100%;">
                            <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-on-click="(ev) => this.onToggleDd(ev, 'distance')">
                                <span><t t-esc="selectedDistanceLabel"/></span>
                            </button>
                            <t t-if="state.openDd === 'distance'">
                                <div class="sf-dd-panel" style="width:100%;" t-on-click.stop="() => {}">
                                    <div class="sf-dd-list">
                                        <t t-foreach="distanceOptions" t-as="o" t-key="o.value">
                                            <div class="sf-dd-item" t-att-class="o.value === state.form.distance_uom ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectField('distance_uom', o.value)"><t t-esc="o.label"/></div>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Volume</label>
                        <div class="sf-dd-wrap" style="width:100%;">
                            <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-on-click="(ev) => this.onToggleDd(ev, 'volume')">
                                <span><t t-esc="selectedVolumeLabel"/></span>
                            </button>
                            <t t-if="state.openDd === 'volume'">
                                <div class="sf-dd-panel" style="width:100%;" t-on-click.stop="() => {}">
                                    <div class="sf-dd-list">
                                        <t t-foreach="volumeOptions" t-as="o" t-key="o.value">
                                            <div class="sf-dd-item" t-att-class="o.value === state.form.volume_uom ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectField('volume_uom', o.value)"><t t-esc="o.label"/></div>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>
                    <div class="sf-form-field">
                        <label class="sf-form-label">Consumption</label>
                        <div class="sf-dd-wrap" style="width:100%;">
                            <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-on-click="(ev) => this.onToggleDd(ev, 'consumption')">
                                <span><t t-esc="selectedConsumptionLabel"/></span>
                            </button>
                            <t t-if="state.openDd === 'consumption'">
                                <div class="sf-dd-panel" style="width:100%;" t-on-click.stop="() => {}">
                                    <div class="sf-dd-list">
                                        <t t-foreach="consumptionOptions" t-as="o" t-key="o.value">
                                            <div class="sf-dd-item" t-att-class="o.value === state.form.consumption_uom ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectField('consumption_uom', o.value)"><t t-esc="o.label"/></div>
                                        </t>
                                    </div>
                                </div>
                            </t>
                        </div>
                    </div>

                    <div class="sf-form-field">
                        <div>
                            <label class="sf-toggle-switch">
                                <input type="checkbox" t-att-checked="state.form.hourly_consumption_enabled" t-on-change="(ev) => this.onField('hourly_consumption_enabled', ev.target.checked)"/>
                                <span class="sf-toggle-slider"></span>
                            </label>
                            <span class="sf-toggle-status-label">We have vehicles whose consumption will be calculated in Hours</span>
                        </div>
                    </div>

                    <t t-if="state.form.hourly_consumption_enabled">
                        <div class="sf-form-field">
                            <label class="sf-form-label">Hourly Consumption</label>
                            <div class="sf-dd-wrap" style="width:100%;">
                                <button type="button" class="sf-form-select sf-dd-toggle" style="width:100%;" t-on-click="(ev) => this.onToggleDd(ev, 'hourly_consumption')">
                                    <span><t t-esc="selectedHourlyConsumptionLabel"/></span>
                                </button>
                                <t t-if="state.openDd === 'hourly_consumption'">
                                    <div class="sf-dd-panel" style="width:100%;" t-on-click.stop="() => {}">
                                        <div class="sf-dd-list">
                                            <t t-foreach="hourlyConsumptionOptions" t-as="o" t-key="o.value">
                                                <div class="sf-dd-item" t-att-class="o.value === state.form.hourly_consumption_uom ? 'sf-dd-item-active' : ''" t-on-click="() => this.onSelectField('hourly_consumption_uom', o.value)"><t t-esc="o.label"/></div>
                                            </t>
                                        </div>
                                    </div>
                                </t>
                            </div>
                        </div>
                    </t>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ LOGO VIEWER ═══════════════ -->
    <t t-if="state.showLogoViewer">
        <div class="sf-imgviewer-overlay" t-on-click="onCloseLogoViewer">
            <div class="sf-imgviewer-dialog" t-on-click.stop="() => {}">
                <div class="sf-imgviewer-toolbar">
                    <span class="sf-imgviewer-page">Organization Logo</span>
                    <button type="button" class="sf-imgviewer-close" t-on-click="onCloseLogoViewer">&#10005;</button>
                </div>
                <div class="sf-imgviewer-body">
                    <img t-att-src="state.form.logoPreview"/>
                </div>
            </div>
        </div>
    </t>

    <!-- ═══════════════ SAVED CONFIRMATION MODAL ═══════════════ -->
    <t t-if="state.showSavedModal">
        <div class="sf-confirm-overlay" t-on-click="onCloseSavedModal">
            <div class="sf-confirm-dialog" t-on-click.stop="() => {}">
                <span class="sf-confirm-close" t-on-click="onCloseSavedModal">&#10005;</span>
                <div style="display:flex;align-items:center;gap:14px;">
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><circle cx="12" cy="12" r="10"/><polyline points="8 12 11 15 16 9"/></svg>
                    <span style="font-size:14px;color:#112b3c;font-weight:500;">Organization settings saved successfully</span>
                </div>
            </div>
        </div>
    </t>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.logoInputRef = useRef("logoInput");
        useExternalListener(window, "click", () => { this.state.openDd = null; });

        this.state = useState({
            loading: true,
            companyId: null,
            settingsId: null,
            showSavedModal: false,
            showLogoViewer: false,
            attemptedSave: false,
            countries: [],
            currencies: [],
            openDd: null,
            ddSearchText: "",
            form: {
                name: "",
                street: "",
                street2: "",
                country_id: "",
                phone: "",
                currency_id: "",
                logoPreview: "",
                logoChanged: false,
                distance_uom: "km",
                volume_uom: "liters",
                consumption_uom: "km_l",
                hourly_consumption_enabled: false,
                hourly_consumption_uom: "l_hr",
            },
        });

        onWillStart(async () => { await this._load(); });
    }

    async _load() {
        this.state.loading = true;
        try {
            const currencyCodes = CURRENCY_LIST.map(c => c.code);
            const [companies, countries, currencyRecords, settingsId] = await Promise.all([
                this.orm.searchRead("res.company", [], ["id", "name", "street", "street2", "phone", "country_id", "currency_id", "logo"], { limit: 1 }),
                this.orm.searchRead("res.country", [], ["id", "name"], { limit: 0, order: "name" }),
                this.orm.searchRead("res.currency", [["name", "in", currencyCodes]], ["id", "name"], { limit: 0, context: { active_test: false } }),
                this.orm.call("simply.fleet.organization.settings", "get_settings_id", []),
            ]);
            const company = companies[0] || {};
            this.state.companyId = company.id || null;
            this.state.countries = countries;
            const currencyIdByCode = {};
            currencyRecords.forEach(c => { currencyIdByCode[c.name] = c.id; });
            this.state.currencies = CURRENCY_LIST
                .map(c => ({ id: currencyIdByCode[c.code], label: c.label }))
                .filter(c => c.id);
            this.state.form.name = company.name || "";
            this.state.form.street = company.street || "";
            this.state.form.street2 = company.street2 || "";
            this.state.form.country_id = Array.isArray(company.country_id) ? company.country_id[0] : "";
            this.state.form.phone = company.phone || "";
            this.state.form.currency_id = Array.isArray(company.currency_id) ? company.currency_id[0] : "";
            this.state.form.logoPreview = company.logo ? ("data:image/png;base64," + company.logo) : "";

            this.state.settingsId = settingsId;
            const [settings] = await this.orm.read(
                "simply.fleet.organization.settings", [settingsId],
                ["distance_uom", "volume_uom", "consumption_uom", "hourly_consumption_enabled", "hourly_consumption_uom"]
            );
            this.state.form.distance_uom = settings.distance_uom || "km";
            this.state.form.volume_uom = settings.volume_uom || "liters";
            this.state.form.consumption_uom = settings.consumption_uom || "km_l";
            this.state.form.hourly_consumption_enabled = settings.hourly_consumption_enabled;
            this.state.form.hourly_consumption_uom = settings.hourly_consumption_uom || "l_hr";
        } catch (e) { console.error("[SF Organization Settings]", e); }
        this.state.loading = false;
    }

    isSel(id, formVal) { return String(id) === String(formVal); }
    onField(key, value) { this.state.form[key] = value; }
    onPhoneInput(ev) {
        const digitsOnly = ev.target.value.replace(/\D/g, "");
        this.state.form.phone = digitsOnly;
        ev.target.value = digitsOnly;
    }

    get selectedCountryLabel() {
        const c = this.state.countries.find(x => this.isSel(x.id, this.state.form.country_id));
        return c ? c.name : "Select Country";
    }
    get selectedCurrencyLabel() {
        const c = this.state.currencies.find(x => this.isSel(x.id, this.state.form.currency_id));
        return c ? c.label : "Select Currency";
    }
    get filteredCountries() {
        const kw = (this.state.ddSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.countries;
        return this.state.countries.filter(c => (c.name || "").toLowerCase().includes(kw));
    }
    get filteredCurrencies() {
        const kw = (this.state.ddSearchText || "").toLowerCase().trim();
        if (!kw) return this.state.currencies;
        return this.state.currencies.filter(c => (c.label || "").toLowerCase().includes(kw));
    }
    onToggleDd(ev, key) {
        if (ev) ev.stopPropagation();
        this.state.ddSearchText = "";
        this.state.openDd = this.state.openDd === key ? null : key;
    }
    onDdInputFocus(ev, key) {
        if (ev) ev.stopPropagation();
        this.state.ddSearchText = "";
        this.state.openDd = key;
        if (ev && ev.target && ev.target.select) ev.target.select();
    }
    onDdSearchInput(ev) { this.state.ddSearchText = ev.target.value; }
    onSelectCountry(id) {
        this.state.form.country_id = id;
        this.state.openDd = null;
    }
    onSelectCurrency(id) {
        this.state.form.currency_id = id;
        this.state.openDd = null;
    }

    get distanceOptions() { return DISTANCE_OPTIONS; }
    get volumeOptions() { return VOLUME_OPTIONS; }
    get consumptionOptions() { return CONSUMPTION_OPTIONS; }
    get selectedDistanceLabel() {
        const o = DISTANCE_OPTIONS.find(x => x.value === this.state.form.distance_uom);
        return o ? o.label : "Select";
    }
    get selectedVolumeLabel() {
        const o = VOLUME_OPTIONS.find(x => x.value === this.state.form.volume_uom);
        return o ? o.label : "Select";
    }
    get selectedConsumptionLabel() {
        const o = CONSUMPTION_OPTIONS.find(x => x.value === this.state.form.consumption_uom);
        return o ? o.label : "Select";
    }
    get hourlyConsumptionOptions() { return HOURLY_CONSUMPTION_OPTIONS; }
    get selectedHourlyConsumptionLabel() {
        const o = HOURLY_CONSUMPTION_OPTIONS.find(x => x.value === this.state.form.hourly_consumption_uom);
        return o ? o.label : "Select";
    }
    onSelectField(key, value) {
        this.state.form[key] = value;
        this.state.openDd = null;
    }

    onClickLogoZone() {
        if (this.logoInputRef.el) this.logoInputRef.el.click();
    }
    onLogoFileChange(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            this.state.form.logoPreview = reader.result;
            this.state.form.logoChanged = true;
        };
        reader.readAsDataURL(file);
        ev.target.value = "";
    }
    onClearLogo() {
        this.state.form.logoPreview = "";
        this.state.form.logoChanged = true;
    }
    onOpenLogoViewer() { this.state.showLogoViewer = true; }
    onCloseLogoViewer() { this.state.showLogoViewer = false; }

    async onSave() {
        this.state.attemptedSave = true;
        const f = this.state.form;
        if (!f.name || !f.street) return;

        const companyVals = {
            name: f.name,
            street: f.street || false,
            street2: f.street2 || false,
            country_id: f.country_id ? parseInt(f.country_id) : false,
            phone: f.phone || false,
            currency_id: f.currency_id ? parseInt(f.currency_id) : false,
        };
        if (f.logoChanged) {
            companyVals.logo = f.logoPreview ? f.logoPreview.split(",")[1] : false;
        }
        await this.orm.write("res.company", [this.state.companyId], companyVals);

        await this.orm.write("simply.fleet.organization.settings", [this.state.settingsId], {
            distance_uom: f.distance_uom,
            volume_uom: f.volume_uom,
            consumption_uom: f.consumption_uom,
            hourly_consumption_enabled: f.hourly_consumption_enabled,
            hourly_consumption_uom: f.hourly_consumption_uom,
        });

        this.state.form.logoChanged = false;
        this.state.showSavedModal = true;
        setTimeout(() => { this.state.showSavedModal = false; }, 2500);
    }
    onCloseSavedModal() { this.state.showSavedModal = false; }
    onBack() { window.history.back(); }
}

registry.category("actions").add("sf_organization_settings_form", SfOrganizationSettingsFormView);
