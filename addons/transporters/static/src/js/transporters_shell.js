/** @odoo-module */

/* Persistent custom app shell for Transporters — sidebar + topbar replace
   Odoo's native navbar entirely (hidden via body class, see
   transporters_shell.css) and every page (Dashboard/Orders/Customers/
   Drivers/Finance/Transport/Reports/Settings) renders inside this one
   component as internal state, SPA-style, matching the reference
   transporters.io app shell. Create/Edit still reuse Odoo's native form
   views, opened as dialogs on top of the shell, to avoid rebuilding full
   CRUD forms for every model. */

import { Component, onWillStart, onMounted, onWillUnmount, useState, useExternalListener, markup } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const TS_FIELDS = [
    'driver_default_action', 'driver_attach_job_sheet', 'driver_attach_daily_job_sheet', 'driver_require_confirmation',
    'driver_app_gps', 'driver_default_quote_distance', 'driver_max_quote_distance', 'driver_default_quote_category_id',
    'driver_default_get_quote_origin_only', 'daily_jobsheet_footer', 'daily_jobsheet_cutoff',
    'driver_show_photo_in_email', 'driver_show_vehicle_photo_in_email', 'driver_show_price_on_jobsheet',
    'id', 'company_id', 'trading_name', 'language_code', 'company_address', 'company_telephone',
    'company_email', 'company_website', 'sender_name', 'sender_address',
    'currency_code', 'timezone', 'unit_of_distance', 'price_rounding',
    'deposit_due_basis', 'deposit_due_days', 'other_due_basis', 'other_due_days',
    'deposit_percentage', 'deposit_fixed', 'deposit_cutoff_days', 'fixed_route_distance',
    'calendar_uplift_max_range', 'regional_uplift_max_range',
    'status_unopened', 'status_quote', 'status_reserved', 'status_confirmed', 'status_completed', 'status_cancelled',
    'combine_prices', 'disable_order_pdf', 'disable_invoice_pdf', 'assign_supplier_action',
    'booking_details_box', 'booking_details_description', 'flight_details_mode',
    'quote_form_oneway', 'quote_form_return', 'quote_form_charter', 'quote_form_mode', 'quote_form_multi_max',
    'instant_price_to_invoice', 'default_location_searchbox',
    'public_colour_background', 'public_colour_text', 'public_colour_titles', 'public_colour_borders',
    'public_colour_buttons', 'public_custom_css', 'public_custom_css_pdf', 'public_custom_js',
    'safe_sending_domain',
    'email_customer_mode', 'email_customer_name', 'email_customer_address',
    'email_supplier_mode', 'email_supplier_name', 'email_supplier_address',
    'email_invoice_mode', 'email_invoice_name', 'email_invoice_address',
    'email_other_mode', 'email_other_name', 'email_other_address',
    'smtp_enabled', 'mail_provider', 'smtp_host', 'smtp_port', 'smtp_encryption', 'smtp_username', 'smtp_password',
    'sendgrid_key', 'mailgun_domain', 'mailgun_region', 'mailgun_key', 'postmark_token', 'test_recipient',
    'quote_require_confirmation', 'customer_can_cancel_quote', 'quote_confirmation_message',
    'quote_expiry_mode', 'quote_expiry_days', 'quote_expiry_message',
];

// Followup stage rules, with the same options as the real site's stage form.
const FU_MODEL = 'transporters.followup.stage';
const FU_FIELDS = [
    'id', 'name', 'sequence', 'active',
    'status_unopened', 'status_quote', 'status_priced', 'status_reserved', 'status_confirmed', 'status_completed',
    'lead_stages', 'tag_names', 'tag_mode',
    'price_filter', 'price_op', 'price_value', 'balance_filter', 'driver_filter', 'driver_sent_filter',
    'received_op', 'received_value', 'received_value_to',
    'priced_op', 'priced_value', 'priced_value_to',
    'travel_op', 'travel_value', 'travel_value_to',
];
const FU_STATUS = [
    ['status_unopened', 'Unopened'], ['status_quote', 'Quote'], ['status_priced', 'Priced'],
    ['status_reserved', 'Reserved'], ['status_confirmed', 'Confirmed'], ['status_completed', 'Completed'],
];
const FU_LEAD = [
    ['E0', 'E0 No instant price'], ['E1', 'E1 Never quoted'], ['E2', 'E2 Quote not opened'],
    ['E3', 'E3 Opened once, no reply'], ['E4', 'E4 Opened 2+ times, no reply'], ['E5', 'E5 Replied, then silent'],
    ['E6', 'E6 Reserved, no deposit'], ['E7', 'E7 Paid a deposit'], ['E8', 'E8 Cancelled after reservation'],
];
const FU_PRICE = [['any', 'Any'], ['has', 'Has price (> 0)'], ['none', 'No price (0 / empty)']];
const FU_PRICE_OP = [['over', 'Over (>)'], ['under', 'Under (<)']];
const FU_BALANCE = [['any', 'Any'], ['has', 'Has balance (> 0)'], ['none', 'No balance']];
const FU_DRIVER = [['any', 'Any'], ['yes', 'Yes — has allocation'], ['no', 'No driver']];
const FU_SENT = [['any', 'Any'], ['yes', 'Yes — sent'], ['no', 'Not sent']];
const FU_DAY_OPS = [
    ['', 'Any'], ['at_least', 'At least (≥) … days ago'], ['within', 'Within … days'],
    ['between', 'Between … and … days ago'], ['this_week', 'This week (Mon–Sun)'], ['last_week', 'Last week (Mon–Sun)'],
    ['two_weeks', '2 weeks ago (Mon–Sun)'], ['this_month', 'This month'], ['last_month', 'Last month'],
];
const FU_TRAVEL_OPS = [
    ['', 'Any'], ['within', 'Travel within … days'], ['at_least', 'Travel in ≥ … days'],
    ['between', 'Travel between … and … days away'], ['this_week', 'Travelling this week (Mon–Sun)'],
    ['next_week', 'Travelling next week (Mon–Sun)'], ['this_month', 'Travelling this month'],
    ['next_month', 'Travelling next month'],
];
const FU_DAY_LABELS = { at_least: 'at least', within: 'within', between: 'between', this_week: 'this week', last_week: 'last week', two_weeks: '2 weeks ago', this_month: 'this month', last_month: 'last month' };
const FU_TRAVEL_LABELS = { within: 'Travel within', at_least: 'Travel in ≥', between: 'Travel', this_week: 'Travelling this week', next_week: 'Travelling next week', this_month: 'Travelling this month', next_month: 'Travelling next month' };

// Followup stage matching. Odoo dates are converted to local calendar days (midnight) before comparing.
const FU_DAY_MS = 86400000;
const FU_STATUS_KEYS = ['unopened', 'quote', 'priced', 'reserved', 'confirmed', 'completed'];

// Odoo 'YYYY-MM-DD' (date) or 'YYYY-MM-DD HH:MM:SS' (UTC datetime) or a Date → local midnight, or null.
function fuLocalDay(value) {
    if (!value) return null;
    if (value instanceof Date) return new Date(value.getFullYear(), value.getMonth(), value.getDate());
    const s = String(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        const [y, m, d] = s.split('-').map(Number);
        return new Date(y, m - 1, d);
    }
    const dt = new Date(s.replace(' ', 'T') + 'Z');
    if (isNaN(dt)) return null;
    return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

// Calendar ranges (Mon–Sun weeks) for the named options; null for relative options.
function fuCalRange(op, today) {
    const dow = (today.getDay() + 6) % 7;
    const mon = new Date(today.getFullYear(), today.getMonth(), today.getDate() - dow);
    const day = (base, n) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + n);
    const month = (n) => new Date(today.getFullYear(), today.getMonth() + n, 1);
    const ranges = {
        this_week: [mon, day(mon, 6)],
        last_week: [day(mon, -7), day(mon, -1)],
        two_weeks: [day(mon, -14), day(mon, -8)],
        next_week: [day(mon, 7), day(mon, 13)],
        this_month: [month(0), day(month(1), -1)],
        last_month: [month(-1), day(month(0), -1)],
        next_month: [month(1), day(month(2), -1)],
    };
    return ranges[op] || null;
}

// Does date d match a timing rule? ago = true for received/priced (days before today), false for travel (days ahead).
function fuMatchTiming(op, v, v2, d, today, ago) {
    if (!op) return true;
    if (!d) return false;
    const n = ago ? Math.round((today - d) / FU_DAY_MS) : Math.round((d - today) / FU_DAY_MS);
    if (op === 'at_least') return n >= v;
    if (op === 'within') return n >= 0 && n <= v;
    if (op === 'between') return n >= Math.min(v, v2) && n <= Math.max(v, v2);
    const range = fuCalRange(op, today);
    return !!range && d >= range[0] && d <= range[1];
}

// Language options exactly as on the real site (currency and timezone lists are loaded from the server).
const TS_LANGUAGES = [
    ['en_US', 'English'], ['de_DE', 'German'], ['da_DK', 'Danish'], ['nl_NL', 'Dutch'], ['fr_FR', 'French'],
    ['id_ID', 'Indonesian'], ['pt_PT', 'Portuguese'], ['es_ES', 'Spanish'], ['es_MX', 'Spanish (Mexico)'],
    ['he_IL', 'Hebrew (Israel)'], ['ru_RU', 'Russian'], ['th_TH', 'Thai'], ['tr_TR', 'Turkish'], ['vn_VN', 'Vietnamese'],
];

// Dropdown lists copied from the real site's Settings pages (same labels, same order).
// Countries: code|name. Currencies: code|name (shown as "CODE - name"). Timezones: IANA names.
const TS_COUNTRIES = "AF|Afghanistan;AX|Aland Islands;AL|Albania;DZ|Algeria;AS|American Samoa;AD|Andorra;AO|Angola;AI|Anguilla;AQ|Antarctica;AG|Antigua and Barbuda;AR|Argentina;AM|Armenia;AW|Aruba;AU|Australia;AT|Austria;AZ|Azerbaijan;BS|Bahamas;BH|Bahrain;BD|Bangladesh;BB|Barbados;BY|Belarus;BE|Belgium;BZ|Belize;BJ|Benin;BM|Bermuda;BT|Bhutan;BO|Bolivia;BA|Bosnia and Herzegovina;BW|Botswana;BV|Bouvet Island;BR|Brazil;IO|British Indian Ocean Territory;VG|British Virgin Islands;BN|Brunei Darussalam;BG|Bulgaria;BF|Burkina Faso;BI|Burundi;KH|Cambodia;CM|Cameroon;CA|Canada;CV|Cape Verde;KY|Cayman Islands;CF|Central African Republic;TD|Chad;CL|Chile;CN|China;CX|Christmas Island;CC|Cocos (Keeling) Islands;CO|Colombia;KM|Comoros;CG|Congo (Brazzaville);CD|Congo, Democratic Republic of the;CK|Cook Islands;CR|Costa Rica;CI|Côte d'Ivoire;HR|Croatia;CU|Cuba;CY|Cyprus;CZ|Czech Republic;DK|Denmark;DJ|Djibouti;DM|Dominica;DO|Dominican Republic;EC|Ecuador;EG|Egypt;SV|El Salvador;GQ|Equatorial Guinea;ER|Eritrea;EE|Estonia;ET|Ethiopia;FK|Falkland Islands (Malvinas);FO|Faroe Islands;FJ|Fiji;FI|Finland;FR|France;GF|French Guiana;PF|French Polynesia;TF|French Southern Territories;GA|Gabon;GM|Gambia;GE|Georgia;DE|Germany;GH|Ghana;GI|Gibraltar;GR|Greece;GL|Greenland;GD|Grenada;GP|Guadeloupe;GU|Guam;GT|Guatemala;GG|Guernsey;GN|Guinea;GW|Guinea-Bissau;GY|Guyana;HT|Haiti;HM|Heard Island and Mcdonald Islands;VA|Holy See (Vatican City State);HN|Honduras;HK|Hong Kong, Special Administrative Region of China;HU|Hungary;IS|Iceland;IN|India;ID|Indonesia;IR|Iran, Islamic Republic of;IQ|Iraq;IE|Ireland;IM|Isle of Man;IL|Israel;IT|Italy;JM|Jamaica;JP|Japan;JE|Jersey;JO|Jordan;KZ|Kazakhstan;KE|Kenya;KI|Kiribati;KP|Korea, Democratic People's Republic of;KR|Korea, Republic of;KW|Kuwait;KG|Kyrgyzstan;LA|Lao PDR;LV|Latvia;LB|Lebanon;LS|Lesotho;LR|Liberia;LY|Libya;LI|Liechtenstein;LT|Lithuania;LU|Luxembourg;MO|Macao, Special Administrative Region of China;MK|Macedonia, Republic of;MG|Madagascar;MW|Malawi;MY|Malaysia;MV|Maldives;ML|Mali;MT|Malta;MH|Marshall Islands;MQ|Martinique;MR|Mauritania;MU|Mauritius;YT|Mayotte;MX|Mexico;FM|Micronesia, Federated States of;MD|Moldova;MC|Monaco;MN|Mongolia;ME|Montenegro;MS|Montserrat;MA|Morocco;MZ|Mozambique;MM|Myanmar;NA|Namibia;NR|Nauru;NP|Nepal;NL|Netherlands;AN|Netherlands Antilles;NC|New Caledonia;NZ|New Zealand;NI|Nicaragua;NE|Niger;NG|Nigeria;NU|Niue;NF|Norfolk Island;MP|Northern Mariana Islands;NO|Norway;OM|Oman;PK|Pakistan;PW|Palau;PS|Palestinian Territory, Occupied;PA|Panama;PG|Papua New Guinea;PY|Paraguay;PE|Peru;PH|Philippines;PN|Pitcairn;PL|Poland;PT|Portugal;PR|Puerto Rico;QA|Qatar;RE|Réunion;RO|Romania;RU|Russian Federation;RW|Rwanda;SH|Saint Helena;KN|Saint Kitts and Nevis;LC|Saint Lucia;PM|Saint Pierre and Miquelon;VC|Saint Vincent and Grenadines;BL|Saint-Barthélemy;MF|Saint-Martin (French part);WS|Samoa;SM|San Marino;ST|Sao Tome and Principe;SA|Saudi Arabia;SN|Senegal;RS|Serbia;SC|Seychelles;SL|Sierra Leone;SG|Singapore;SK|Slovakia;SI|Slovenia;SB|Solomon Islands;SO|Somalia;ZA|South Africa;GS|South Georgia and the South Sandwich Islands;SS|South Sudan;ES|Spain;LK|Sri Lanka;SD|Sudan;SR|Suriname *;SJ|Svalbard and Jan Mayen Islands;SZ|Swaziland;SE|Sweden;CH|Switzerland;SY|Syrian Arab Republic (Syria);TW|Taiwan, Republic of China;TJ|Tajikistan;TZ|Tanzania *, United Republic of;TH|Thailand;TL|Timor-Leste;TG|Togo;TK|Tokelau;TO|Tonga;TT|Trinidad and Tobago;TN|Tunisia;TR|Turkey;TM|Turkmenistan;TC|Turks and Caicos Islands;TV|Tuvalu;UG|Uganda;UA|Ukraine;AE|United Arab Emirates;GB|United Kingdom;UM|United States Minor Outlying Islands;US|United States of America;UY|Uruguay;UZ|Uzbekistan;VU|Vanuatu;VE|Venezuela (Bolivarian Republic of);VN|Viet Nam;VI|Virgin Islands, US;WF|Wallis and Futuna Islands;EH|Western Sahara;YE|Yemen;ZM|Zambia;ZW|Zimbabwe";

const TS_CURRENCIES = "AED|United Arab Emirates Dirham;AFN|Afghan Afghani;ALL|Albanian Lek;AMD|Armenian Dram;ARS|Argentine Peso;AUD|Australian Dollar;AZN|Azerbaijani Manat;BAM|Bosnia-Herzegovina Convertible Mark;BDT|Bangladeshi Taka;BGN|Bulgarian Lev;BHD|Bahraini Dinar;BIF|Burundian Franc;BND|Brunei Dollar;BOB|Bolivian Boliviano;BRL|Brazilian Real;BWP|Botswanan Pula;BYR|Belarusian Ruble;BZD|Belize Dollar;CAD|Canadian Dollar;CDF|Congolese Franc;CHF|Swiss Franc;CLP|Chilean Peso;CNY|Chinese Yuan;COP|Colombian Peso;CRC|Costa Rican Colón;CVE|Cape Verdean Escudo;CZK|Czech Republic Koruna;DJF|Djiboutian Franc;DKK|Danish Krone;DOP|Dominican Peso;DZD|Algerian Dinar;EEK|Estonian Kroon;EGP|Egyptian Pound;ERN|Eritrean Nakfa;ETB|Ethiopian Birr;EUR|Euro;GBP|British Pound Sterling;GEL|Georgian Lari;GHS|Ghanaian Cedi;GNF|Guinean Franc;GTQ|Guatemalan Quetzal;HKD|Hong Kong Dollar;HNL|Honduran Lempira;HRK|Croatian Kuna;HUF|Hungarian Forint;IDR|Indonesian Rupiah;ILS|Israeli New Sheqel;INR|Indian Rupee;IQD|Iraqi Dinar;IRR|Iranian Rial;ISK|Icelandic Króna;JMD|Jamaican Dollar;JOD|Jordanian Dinar;JPY|Japanese Yen;KES|Kenyan Shilling;KHR|Cambodian Riel;KMF|Comorian Franc;KRW|South Korean Won;KWD|Kuwaiti Dinar;KZT|Kazakhstani Tenge;LBP|Lebanese Pound;LKR|Sri Lankan Rupee;LTL|Lithuanian Litas;LVL|Latvian Lats;LYD|Libyan Dinar;MAD|Moroccan Dirham;MDL|Moldovan Leu;MGA|Malagasy Ariary;MKD|Macedonian Denar;MMK|Myanma Kyat;MOP|Macanese Pataca;MUR|Mauritian Rupee;MXN|Mexican Peso;MYR|Malaysian Ringgit;MZN|Mozambican Metical;NAD|Namibian Dollar;NGN|Nigerian Naira;NIO|Nicaraguan Córdoba;NOK|Norwegian Krone;NPR|Nepalese Rupee;NZD|New Zealand Dollar;OMR|Omani Rial;PAB|Panamanian Balboa;PEN|Peruvian Nuevo Sol;PHP|Philippine Peso;PKR|Pakistani Rupee;PLN|Polish Zloty;PYG|Paraguayan Guarani;QAR|Qatari Rial;RON|Romanian Leu;RSD|Serbian Dinar;RUB|Russian Ruble;RWF|Rwandan Franc;SAR|Saudi Riyal;SDG|Sudanese Pound;SEK|Swedish Krona;SGD|Singapore Dollar;SOS|Somali Shilling;SYP|Syrian Pound;THB|Thai Baht;TND|Tunisian Dinar;TOP|Tongan Paʻanga;TRY|Turkish Lira;TTD|Trinidad and Tobago Dollar;TWD|New Taiwan Dollar;TZS|Tanzanian Shilling;UAH|Ukrainian Hryvnia;UGX|Ugandan Shilling;USD|US Dollar;UYU|Uruguayan Peso;UZS|Uzbekistan Som;VEF|Venezuelan Bolívar;VND|Vietnamese Dong;XAF|CFA Franc BEAC;XOF|CFA Franc BCEAO;YER|Yemeni Rial;ZAR|South African Rand;ZMK|Zambian Kwacha";

const TS_TIMEZONES = "Africa/Abidjan;Africa/Accra;Africa/Addis_Ababa;Africa/Algiers;Africa/Asmara;Africa/Bamako;Africa/Bangui;Africa/Banjul;Africa/Bissau;Africa/Blantyre;Africa/Brazzaville;Africa/Bujumbura;Africa/Cairo;Africa/Casablanca;Africa/Ceuta;Africa/Conakry;Africa/Dakar;Africa/Dar_es_Salaam;Africa/Djibouti;Africa/Douala;Africa/El_Aaiun;Africa/Freetown;Africa/Gaborone;Africa/Harare;Africa/Johannesburg;Africa/Juba;Africa/Kampala;Africa/Khartoum;Africa/Kigali;Africa/Kinshasa;Africa/Lagos;Africa/Libreville;Africa/Lome;Africa/Luanda;Africa/Lubumbashi;Africa/Lusaka;Africa/Malabo;Africa/Maputo;Africa/Maseru;Africa/Mbabane;Africa/Mogadishu;Africa/Monrovia;Africa/Nairobi;Africa/Ndjamena;Africa/Niamey;Africa/Nouakchott;Africa/Ouagadougou;Africa/Porto-Novo;Africa/Sao_Tome;Africa/Tripoli;Africa/Tunis;Africa/Windhoek;America/Adak;America/Anchorage;America/Anguilla;America/Antigua;America/Araguaina;America/Argentina/Buenos_Aires;America/Argentina/Catamarca;America/Argentina/Cordoba;America/Argentina/Jujuy;America/Argentina/La_Rioja;America/Argentina/Mendoza;America/Argentina/Rio_Gallegos;America/Argentina/Salta;America/Argentina/San_Juan;America/Argentina/San_Luis;America/Argentina/Tucuman;America/Argentina/Ushuaia;America/Aruba;America/Asuncion;America/Atikokan;America/Bahia;America/Bahia_Banderas;America/Barbados;America/Belem;America/Belize;America/Blanc-Sablon;America/Boa_Vista;America/Bogota;America/Boise;America/Cambridge_Bay;America/Campo_Grande;America/Cancun;America/Caracas;America/Cayenne;America/Cayman;America/Chicago;America/Chihuahua;America/Ciudad_Juarez;America/Costa_Rica;America/Coyhaique;America/Creston;America/Cuiaba;America/Curacao;America/Danmarkshavn;America/Dawson;America/Dawson_Creek;America/Denver;America/Detroit;America/Dominica;America/Edmonton;America/Eirunepe;America/El_Salvador;America/Fort_Nelson;America/Fortaleza;America/Glace_Bay;America/Goose_Bay;America/Grand_Turk;America/Grenada;America/Guadeloupe;America/Guatemala;America/Guayaquil;America/Guyana;America/Halifax;America/Havana;America/Hermosillo;America/Indiana/Indianapolis;America/Indiana/Knox;America/Indiana/Marengo;America/Indiana/Petersburg;America/Indiana/Tell_City;America/Indiana/Vevay;America/Indiana/Vincennes;America/Indiana/Winamac;America/Inuvik;America/Iqaluit;America/Jamaica;America/Juneau;America/Kentucky/Louisville;America/Kentucky/Monticello;America/Kralendijk;America/La_Paz;America/Lima;America/Los_Angeles;America/Lower_Princes;America/Maceio;America/Managua;America/Manaus;America/Marigot;America/Martinique;America/Matamoros;America/Mazatlan;America/Menominee;America/Merida;America/Metlakatla;America/Mexico_City;America/Miquelon;America/Moncton;America/Monterrey;America/Montevideo;America/Montserrat;America/Nassau;America/New_York;America/Nome;America/Noronha;America/North_Dakota/Beulah;America/North_Dakota/Center;America/North_Dakota/New_Salem;America/Nuuk;America/Ojinaga;America/Panama;America/Paramaribo;America/Phoenix;America/Port-au-Prince;America/Port_of_Spain;America/Porto_Velho;America/Puerto_Rico;America/Punta_Arenas;America/Rankin_Inlet;America/Recife;America/Regina;America/Resolute;America/Rio_Branco;America/Santarem;America/Santiago;America/Santo_Domingo;America/Sao_Paulo;America/Scoresbysund;America/Sitka;America/St_Barthelemy;America/St_Johns;America/St_Kitts;America/St_Lucia;America/St_Thomas;America/St_Vincent;America/Swift_Current;America/Tegucigalpa;America/Thule;America/Tijuana;America/Toronto;America/Tortola;America/Vancouver;America/Whitehorse;America/Winnipeg;America/Yakutat;Antarctica/Casey;Antarctica/Davis;Antarctica/DumontDUrville;Antarctica/Macquarie;Antarctica/Mawson;Antarctica/McMurdo;Antarctica/Palmer;Antarctica/Rothera;Antarctica/Syowa;Antarctica/Troll;Antarctica/Vostok;Arctic/Longyearbyen;Asia/Aden;Asia/Almaty;Asia/Amman;Asia/Anadyr;Asia/Aqtau;Asia/Aqtobe;Asia/Ashgabat;Asia/Atyrau;Asia/Baghdad;Asia/Bahrain;Asia/Baku;Asia/Bangkok;Asia/Barnaul;Asia/Beirut;Asia/Bishkek;Asia/Brunei;Asia/Chita;Asia/Colombo;Asia/Damascus;Asia/Dhaka;Asia/Dili;Asia/Dubai;Asia/Dushanbe;Asia/Famagusta;Asia/Gaza;Asia/Hebron;Asia/Ho_Chi_Minh;Asia/Hong_Kong;Asia/Hovd;Asia/Irkutsk;Asia/Jakarta;Asia/Jayapura;Asia/Jerusalem;Asia/Kabul;Asia/Kamchatka;Asia/Karachi;Asia/Kathmandu;Asia/Khandyga;Asia/Kolkata;Asia/Krasnoyarsk;Asia/Kuala_Lumpur;Asia/Kuching;Asia/Kuwait;Asia/Macau;Asia/Magadan;Asia/Makassar;Asia/Manila;Asia/Muscat;Asia/Nicosia;Asia/Novokuznetsk;Asia/Novosibirsk;Asia/Omsk;Asia/Oral;Asia/Phnom_Penh;Asia/Pontianak;Asia/Pyongyang;Asia/Qatar;Asia/Qostanay;Asia/Qyzylorda;Asia/Riyadh;Asia/Sakhalin;Asia/Samarkand;Asia/Seoul;Asia/Shanghai;Asia/Singapore;Asia/Srednekolymsk;Asia/Taipei;Asia/Tashkent;Asia/Tbilisi;Asia/Tehran;Asia/Thimphu;Asia/Tokyo;Asia/Tomsk;Asia/Ulaanbaatar;Asia/Urumqi;Asia/Ust-Nera;Asia/Vientiane;Asia/Vladivostok;Asia/Yakutsk;Asia/Yangon;Asia/Yekaterinburg;Asia/Yerevan;Atlantic/Azores;Atlantic/Bermuda;Atlantic/Canary;Atlantic/Cape_Verde;Atlantic/Faroe;Atlantic/Madeira;Atlantic/Reykjavik;Atlantic/South_Georgia;Atlantic/St_Helena;Atlantic/Stanley;Australia/Adelaide;Australia/Brisbane;Australia/Broken_Hill;Australia/Darwin;Australia/Eucla;Australia/Hobart;Australia/Lindeman;Australia/Lord_Howe;Australia/Melbourne;Australia/Perth;Australia/Sydney;Europe/Amsterdam;Europe/Andorra;Europe/Astrakhan;Europe/Athens;Europe/Belgrade;Europe/Berlin;Europe/Bratislava;Europe/Brussels;Europe/Bucharest;Europe/Budapest;Europe/Busingen;Europe/Chisinau;Europe/Copenhagen;Europe/Dublin;Europe/Gibraltar;Europe/Guernsey;Europe/Helsinki;Europe/Isle_of_Man;Europe/Istanbul;Europe/Jersey;Europe/Kaliningrad;Europe/Kirov;Europe/Kyiv;Europe/Lisbon;Europe/Ljubljana;Europe/London;Europe/Luxembourg;Europe/Madrid;Europe/Malta;Europe/Mariehamn;Europe/Minsk;Europe/Monaco;Europe/Moscow;Europe/Oslo;Europe/Paris;Europe/Podgorica;Europe/Prague;Europe/Riga;Europe/Rome;Europe/Samara;Europe/San_Marino;Europe/Sarajevo;Europe/Saratov;Europe/Simferopol;Europe/Skopje;Europe/Sofia;Europe/Stockholm;Europe/Tallinn;Europe/Tirane;Europe/Ulyanovsk;Europe/Vaduz;Europe/Vatican;Europe/Vienna;Europe/Vilnius;Europe/Volgograd;Europe/Warsaw;Europe/Zagreb;Europe/Zurich;Indian/Antananarivo;Indian/Chagos;Indian/Christmas;Indian/Cocos;Indian/Comoro;Indian/Kerguelen;Indian/Mahe;Indian/Maldives;Indian/Mauritius;Indian/Mayotte;Indian/Reunion;Pacific/Apia;Pacific/Auckland;Pacific/Bougainville;Pacific/Chatham;Pacific/Chuuk;Pacific/Easter;Pacific/Efate;Pacific/Fakaofo;Pacific/Fiji;Pacific/Funafuti;Pacific/Galapagos;Pacific/Gambier;Pacific/Guadalcanal;Pacific/Guam;Pacific/Honolulu;Pacific/Kanton;Pacific/Kiritimati;Pacific/Kosrae;Pacific/Kwajalein;Pacific/Majuro;Pacific/Marquesas;Pacific/Midway;Pacific/Nauru;Pacific/Niue;Pacific/Norfolk;Pacific/Noumea;Pacific/Pago_Pago;Pacific/Palau;Pacific/Pitcairn;Pacific/Pohnpei;Pacific/Port_Moresby;Pacific/Rarotonga;Pacific/Saipan;Pacific/Tahiti;Pacific/Tarawa;Pacific/Tongatapu;Pacific/Wake;Pacific/Wallis;UTC";

const TS_COUNTRY_LIST = TS_COUNTRIES.split(';').map((s) => s.split('|'));
const TS_CURRENCY_LIST = TS_CURRENCIES.split(';').map((s) => {
    const [code, name] = s.split('|');
    return [code, `${code} - ${name}`];
});
const TS_TIMEZONE_LIST = TS_TIMEZONES.split(';').map((tz) => [tz, tz]);

// Settings sidebar, as on the real site. Items with a built page open it; the rest show "coming soon".
// Stored in ir.config_parameter so the Security policy survives a reload.
const SEC_PARAM = {
    require2fa: 'transporters.security.require_2fa',
    strongPassword: 'transporters.security.strong_passwords',
    minPwd: 'transporters.security.min_password_length',
};

const SETTINGS_ROLES = [
    { name: 'Owner', system: true, perms: 'Full access', full: true, created: 'Tue, 01 Dec 2026 10:06' },
    { name: 'Manager', system: true, perms: '49 / 52 actions', created: 'Tue, 01 Dec 2026 10:06' },
    { name: 'Sales Staff', system: true, perms: '20 / 52 actions', created: 'Tue, 01 Dec 2026 10:06' },
    { name: 'Allocations Staff', system: true, perms: '16 / 52 actions', created: 'Tue, 01 Dec 2026 10:06' },
    { name: 'Finance', system: true, perms: '17 / 52 actions', created: 'Tue, 01 Dec 2026 10:06' },
    { name: 'Administrator', system: false, perms: 'Full access', full: true, created: 'Tue, 01 Dec 2026 10:11' },
];

// Permission scopes and actions shown on the Edit role permissions page (same as the live site).
const ROLE_SCOPES = [
    { name: 'Dashboard', actions: [
        { k: 'dashboard.view', l: 'View dashboard', d: 'See the operator dashboard with stats and recent activity.' },
    ] },
    { name: 'Orders', actions: [
        { k: 'orders.view', l: 'View all orders', d: 'See every order in the system (orders list, individual orders, notes, attachments).' },
        { k: 'orders.view_assigned', l: 'View assigned orders', d: 'See only the orders where this user is the assigned staff. Implied by "View all orders".' },
        { k: 'orders.create', l: 'Create orders', d: 'Create new orders, add transport rows, set up repeats.' },
        { k: 'orders.update', l: 'Update orders', d: 'Edit orders, change status, modify rows, manage tags.' },
        { k: 'orders.delete', l: 'Delete orders', d: 'Remove orders, rows and attachments.' },
        { k: 'orders.export', l: 'Export orders', d: 'Download orders as CSV / PDF.' },
        { k: 'orders.send', l: 'Send order communications', d: 'Send quotes, confirmations and other emails to customers.' },
    ] },
    { name: 'Customers', actions: [
        { k: 'customers.view', l: 'View all customers', d: 'See every customer in the system (customer list, individual customers, contacts and addresses).' },
        { k: 'customers.view_assigned', l: 'View assigned customers', d: 'See only the customers where this user is the assigned staff. Implied by "View all customers".' },
        { k: 'customers.create', l: 'Create customers', d: 'Add new customers, contacts and addresses.' },
        { k: 'customers.update', l: 'Update customers', d: 'Edit customer records, contacts, addresses, credit limits.' },
        { k: 'customers.delete', l: 'Delete customers', d: 'Remove customers, contacts, addresses and categories.' },
        { k: 'customers.export', l: 'Export customers', d: 'Download customers as CSV.' },
        { k: 'customers.send', l: 'Send customer emails', d: 'Send statements and other emails to customers.' },
    ] },
    { name: 'Drivers & Suppliers', actions: [
        { k: 'drivers.view', l: 'View drivers and suppliers', d: 'See suppliers, drivers, job sheets, allocations.' },
        { k: 'drivers.create', l: 'Create drivers and suppliers', d: 'Add suppliers, drivers, contacts and addresses.' },
        { k: 'drivers.update', l: 'Update drivers and suppliers', d: 'Edit suppliers, drivers, allocations, driver details.' },
        { k: 'drivers.delete', l: 'Delete drivers and suppliers', d: 'Remove suppliers, drivers, contacts, addresses, allocations.' },
        { k: 'drivers.export', l: 'Export drivers and suppliers', d: 'Download supplier and driver data.' },
        { k: 'drivers.assign', l: 'Assign drivers', d: 'Allocate drivers to orders, manage assignments.' },
        { k: 'drivers.send', l: 'Send driver communications', d: 'Send job sheets, emails and SMS to drivers.' },
        { k: 'drivers.invoice', l: 'Manage supplier invoices', d: 'Create supplier invoices, mark paid, cancel.' },
    ] },
    { name: 'Finance', actions: [
        { k: 'finance.view', l: 'View finance', d: 'See invoices, payments, aged debtors, uninvoiced orders.' },
        { k: 'finance.create', l: 'Create invoices and payments', d: 'Create invoices, record payments.' },
        { k: 'finance.update', l: 'Update finance records', d: 'Edit invoices, payments, allocations.' },
        { k: 'finance.delete', l: 'Delete finance records', d: 'Void invoices and payments.' },
        { k: 'finance.export', l: 'Export finance', d: 'Download finance reports as CSV.' },
        { k: 'finance.send', l: 'Send finance communications', d: 'Send invoices and payment requests.' },
        { k: 'finance.manage', l: 'Manage finance settings', d: 'Bank accounts, payment methods, tax rates, payment gateways.' },
    ] },
    { name: 'Transport', actions: [
        { k: 'transport.view', l: 'View transport configuration', d: 'See vehicle types, cargo, routes, locations.' },
        { k: 'transport.manage', l: 'Manage transport configuration', d: 'Add or edit vehicles, cargo, routes, locations.' },
    ] },
    { name: 'Products', actions: [
        { k: 'products.view', l: 'View products', d: 'See products and product categories.' },
        { k: 'products.manage', l: 'Manage products', d: 'Create, edit and delete products and account codes.' },
    ] },
    { name: 'Reports', actions: [
        { k: 'reports.view', l: 'View reports', d: 'See all reports, dashboards and analytics.' },
        { k: 'reports.export', l: 'Export reports', d: 'Schedule and download report exports.' },
    ] },
    { name: 'Events & Activity', actions: [
        { k: 'events.view', l: 'View events and activity', d: 'Calendar, notifications, alerts, feedback, sent emails.' },
        { k: 'events.create', l: 'Create events', d: 'Add calendar events, notes and reminders.' },
        { k: 'events.update', l: 'Update events and feedback', d: 'Edit events, mark feedback resolved.' },
        { k: 'events.delete', l: 'Delete events', d: 'Remove calendar events and notifications.' },
    ] },
    { name: 'Integrations', actions: [
        { k: 'integrations.view', l: 'View integrations', d: 'See connected integrations and sync status.' },
        { k: 'integrations.manage', l: 'Manage integrations', d: 'Configure integrations, advertising, affiliates, scheduled emails.' },
    ] },
    { name: 'Settings', actions: [
        { k: 'settings.view', l: 'View settings', d: 'See system settings.' },
        { k: 'settings.manage', l: 'Manage settings', d: 'Change company settings, templates, public display colours.' },
    ] },
    { name: 'Hire A Bus Network', actions: [
        { k: 'network.view', l: 'View network', d: 'See Hire A Bus job requests and won bookings.' },
        { k: 'network.manage', l: 'Manage network', d: 'Connect the Hire A Bus account, send quotes, and turn won bookings into orders.' },
    ] },
    { name: 'Gmail Inbox', actions: [
        { k: 'gmail.view_all_assignments', l: 'Filter by any assignee', d: 'Filter shared inbox lists and boards by the person a conversation is assigned to, not only "Mine".' },
    ] },
    { name: 'Users & Permissions', actions: [
        { k: 'users.view', l: 'View users and roles', d: 'See user list and role definitions.' },
        { k: 'users.create', l: 'Invite users', d: 'Add new users and roles.' },
        { k: 'users.update', l: 'Update users', d: 'Edit user profiles, change details.' },
        { k: 'users.delete', l: 'Delete users', d: 'Remove users and roles.' },
        { k: 'users.manage', l: 'Manage roles and permissions', d: 'Edit roles and assign permissions to roles. THIS IS THE OWNER PERMISSION — anyone with this can grant themselves anything.' },
    ] },
];

const SETTINGS_GROUPS = [
    { name: 'General', icon: 'settings', items: [
        'Company Details', 'Units and measurements', 'Cancelled Reasons', 'Company Profiles',
        'Display options', 'Email Senders', 'Followup Stages', 'Quote Confirmation & Expiry', 'A/B Tests',
    ] },
    { name: 'Users & Roles', icon: 'user', items: ['View Users', 'View Roles', 'Security'] },
    { name: 'Customers', icon: 'users', items: ['Customer Categories'] },
    { name: 'Drivers', icon: 'boxes', items: ['General', 'Driver Categories'] },
    { name: 'Vehicle', icon: 'bus', items: ['Vehicle Types', 'Vehicle Type Groups', 'Vehicle Stay Rules', 'Passengers/Luggage', 'Cargo Manifests', 'Base Locations'] },
    { name: 'Products', icon: 'cart', items: ['Categories', 'Products'] },
    { name: 'Pricing rules', icon: 'wallet', items: ['Calendar Adjustments', 'Regional Adjustments', 'Fixed Routes', 'Journey Types', 'Custom Price Rates'] },
    { name: 'Scheduled Routes', icon: 'map', items: ['Manage Routes', 'Categories', 'Locations'] },
    { name: 'Events', icon: 'calendar', items: ['Event Types'] },
    { name: 'Financial', icon: 'credit-card', items: ['Invoice Setup', 'Tax Rates', 'Bank Accounts', 'Custom Payment Methods', 'Sales Pipeline', 'Online payment providers', 'Coupon Codes'] },
    { name: 'Templates', icon: 'monitor', items: [
        { sub: 'Emails', items: [
            'Unpriced Quote', 'Priced Quote', 'Customer Statement', 'Driver Quotation', 'Driver Quotation (Unconfirmed)',
            'Driver Job Sheet', 'Daily Job Sheet', 'Driver Details', 'Invoice Email', 'Receipt Email', 'Manifest Email', 'Transport',
        ] },
        'Terms & Conditions (Supplier)', 'Terms & Conditions (Customer)', 'Triggered Emails',
        'Quote Form Confirmation', 'Frequent Templates', 'Automatic Quote Notes', 'File Attachments', 'Tags', 'FAQs',
    ] },
    { name: 'Scheduled Emails', icon: 'clock', link: true, items: [] },
    { name: 'Integrations', icon: 'zap', items: [
        'Quote Form', 'AI Power Pack', 'Live chat', 'Hire A Bus', 'Zapier (500+ Apps)', 'Phone and SMS',
        'Google Calendar', 'Newsletters', 'SendGrid', 'Advertising', 'Developers',
    ] },
];

// Vehicle sub-modules of the Settings sidebar (Vehicle group), matched to the live site's list and form pages.
const VEH_SECTIONS = {
    'Vehicle Types': {
        model: 'transporters.vehicle.type', single: 'Vehicle Type', title: 'Vehicle Types', addLabel: 'Add Vehicle Type',
        order: 'sequence, id', cols: ['name', 'cargo_limit', 'group_id'],
        colLabels: ['Vehicle Type', 'Cargo limits', 'Group'],
        fields: [
            { key: 'name', label: 'Name', type: 'text', required: true },
            { key: 'description', label: 'Description', type: 'text' },
            { key: 'group_id', label: 'Group', type: 'm2o', model: 'transporters.vehicle.group', none: 'No group' },
            { key: 'cargo_manifest_id', label: 'Cargo Manifest', type: 'm2o', model: 'transporters.cargo.manifest', none: 'No default' },
            { key: 'vehicle_stay_id', label: 'Vehicle Stay', type: 'm2o', model: 'transporters.vehicle.stay', none: 'No default' },
            { key: 'measurement', label: 'Measurements', type: 'select', options: [['google', 'Google Driving'], ['straight', 'Straight Line']] },
            { key: 'speed', label: 'Speed (km/h)', type: 'number', showIf: { key: 'measurement', value: 'straight' } },
            { key: 'instant_price', label: 'Instant Price', type: 'bool' },
        ],
    },
    'Vehicle Type Groups': {
        model: 'transporters.vehicle.group', single: 'Vehicle Type Group', title: 'Vehicle Type Groups', addLabel: 'Add Vehicle Type Group',
        order: 'sequence, id', cols: ['name'], colLabels: ['Group Name'],
        fields: [{ key: 'name', label: 'Group name', type: 'text', required: true }],
    },
    'Vehicle Stay Rules': {
        model: 'transporters.vehicle.stay', single: 'Vehicle Stay', title: 'List of Vehicle Stays', addLabel: 'Add Vehicle Stay',
        order: 'id', cols: ['name', 'create_date'], colLabels: ['Vehicle Stay Name', 'Created At'],
        fields: [{ key: 'name', label: 'Vehicle stay name', type: 'text', required: true }],
    },
    'Passengers/Luggage': {
        model: 'transporters.cargo.group', single: 'Cargo Group', title: 'Cargo', addLabel: 'Cargo group',
        order: 'sequence, id', cols: ['name', 'min_count', 'max_count'], colLabels: ['Cargo Group', 'Min count', 'Max count'],
        fields: [
            { key: 'name', label: 'Cargo group', type: 'text', required: true },
            { key: 'min_count', label: 'Min count', type: 'number' },
            { key: 'max_count', label: 'Max count', type: 'number' },
            { key: 'public', label: 'Show on public quote form', type: 'bool' },
        ],
    },
    'Cargo Manifests': {
        model: 'transporters.cargo.manifest', single: 'Cargo Manifest', title: 'Cargo Manifests', addLabel: 'Add Cargo Manifest',
        order: 'id', cols: ['name'], colLabels: ['Cargo Manifest'],
        fields: [{ key: 'name', label: 'Cargo manifest', type: 'text', required: true }],
    },
    'Product Categories': {
        model: 'transporters.product.category', single: 'Product Category', title: 'Product Categories', addLabel: 'Add Product Category',
        order: 'id', cols: ['name'], colLabels: ['Product Category'],
        fields: [{ key: 'name', label: 'Product category', type: 'text', required: true }],
    },
    'Products': {
        model: 'transporters.product', single: 'Product', title: 'Products', addLabel: 'Add Product',
        order: 'id', cols: ['name', 'category_id', 'price'], colLabels: ['Product', 'Category', 'Price'],
        fields: [
            { key: 'name', label: 'Name', type: 'text', required: true },
            { key: 'category_id', label: 'Category', type: 'm2o', model: 'transporters.product.category', none: 'No category' },
            { key: 'price', label: 'Price (INR)', type: 'number' },
            { key: 'account_code', label: 'Accounting Account Code', type: 'text' },
            { key: 'item_code', label: 'Accounting Item Code', type: 'text' },
            { key: 'max_quantity', label: 'Max Quantity', type: 'number' },
        ],
    },
    'Base Locations': {
        model: 'transporters.base.location', single: 'Base Location', title: 'Base Locations', addLabel: 'Add New Base',
        order: 'id', cols: ['name', 'address'], colLabels: ['Base name', 'Address'],
        fields: [
            { key: 'name', label: 'Base name', type: 'text', required: true },
            { key: 'address', label: 'Address', type: 'text' },
        ],
    },
};

// Sidebar "group>item" keys that open a section under a different name.
const SECTION_ALIAS = {
    'Products>Categories': 'Product Categories',
    'Products>Products': 'Products',
};

// Lucide-style icon bodies used by the Settings sidebar (same glyphs as the real site).
const SETTINGS_ICON_BODY = {
    settings: '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>',
    boxes: '<path d="M2.97 12.92A2 2 0 0 0 2 14.63v3.24a2 2 0 0 0 .97 1.71l3 1.8a2 2 0 0 0 2.06 0L12 19v-5.5l-5-3-4.03 2.42Z"/><path d="m7 16.5-4.74-2.85"/><path d="m7 16.5 5-3"/><path d="M7 16.5v5.17"/><path d="M12 13.5V19l3.97 2.38a2 2 0 0 0 2.06 0l3-1.8a2 2 0 0 0 .97-1.71v-3.24a2 2 0 0 0-.97-1.71L17 10.5l-5 3Z"/><path d="m17 16.5-5-3"/><path d="m17 16.5 4.74-2.85"/><path d="M17 16.5v5.17"/><path d="M7.97 4.42A2 2 0 0 0 7 6.13v4.37l5 3 5-3V6.13a2 2 0 0 0-.97-1.71l-3-1.8a2 2 0 0 0-2.06 0l-3 1.8Z"/><path d="M12 8 7.26 5.15"/><path d="m12 8 4.74-2.85"/><path d="M12 13.5V8"/>',
    bus: '<path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/>',
    cart: '<path d="m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18"/><path d="M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25"/><circle cx="18" cy="20" r="2"/><circle cx="8" cy="20" r="2"/>',
    wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
    map: '<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z"/><path d="M15 5.764v15"/><path d="M9 3.236v15"/>',
    calendar: '<path d="M8 2v3"/><path d="M16 2v3"/><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M3 10h18"/>',
    'credit-card': '<rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/><path d="M6 14h2"/>',
    monitor: '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
};
function settingsIconSvg(name) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SETTINGS_ICON_BODY[name] || ''}</svg>`;
}
const SETTINGS_BUILT = [
    'Company Details', 'Units and measurements', 'Cancelled Reasons', 'Company Profiles', 'Display options',
    'Email Senders', 'Followup Stages', 'Quote Confirmation & Expiry', 'A/B Tests',
];

const TILE_ORDER = [
    'quotes', 'day_sales', 'weekly_sales', 'month_sales', 'unallocated',
    'unconfirmed', 'jobs_today', 'jobs_tomorrow', 'unpaid', 'part_paid',
];

const TILE_ICONS = {
    quotes: 'cart', day_sales: 'trend', weekly_sales: 'trend', month_sales: 'trend',
    unallocated: 'people', unconfirmed: 'people', jobs_today: 'truck', jobs_tomorrow: 'truck',
    unpaid: 'eye', part_paid: 'eye',
};

/* Sub-items marked `target` navigate to an already-built page (reusing the
   existing orders/customers/drivers/transport/finance page bodies);
   `action` triggers a quick-add dialog; anything else renders a generic
   "coming soon" placeholder — matching every section the reference app
   exposes in its own expanded sidebar, even where we don't have the
   underlying model/business-logic built out yet. */
const SIDEBAR_ITEMS = [
    { key: 'dashboard', label: 'Dashboard', icon: 'grid' },
    {
        key: 'orders', label: 'Orders', icon: 'cart', children: [
            { label: 'View Orders', target: 'orders' },
            { label: 'Add Order', action: 'new_order' },
            { label: 'Repeats', target: 'repeats' },
            { label: 'Followups', target: 'followups' },
        ],
    },
    {
        key: 'customers', label: 'Customers', icon: 'people', children: [
            { label: 'View Customers', target: 'customers' },
            { label: 'Add Customer', action: 'new_customer' },
        ],
    },
    {
        key: 'drivers', label: 'Drivers', icon: 'badge', children: [
            { label: 'View Drivers', target: 'drivers' },
            { label: 'Add Driver', action: 'new_driver' },
            { label: 'Vehicles', target: 'transport' },
            { label: 'Daily Job Sheet', target: 'daily_jobsheet' },
            { label: 'Vehicle Check Forms', target: 'vehicle_checks' },
        ],
    },
    {
        key: 'finance', label: 'Finance', icon: 'doc', children: [
            { label: 'Aged Debtors', target: 'aged_debtors' },
            { label: 'Outstanding Payments', target: 'outstanding_payments' },
            { label: 'Non-Invoiced', target: 'non_invoiced' },
            { label: 'Invoices', target: 'invoices' },
            { label: 'Payments', target: 'payments' },
            { label: 'Drivers Invoices', target: 'driver_invoices' },
            { label: 'Affiliate Referrals', target: 'affiliates' },
            { label: 'Accounting Exports', target: 'accounting_exports' },
        ],
    },
    {
        key: 'transport', label: 'Transport', icon: 'truck', children: [
            { label: 'View On Map', target: 'view_on_map' },
            { label: 'View List', target: 'transport_list' },
            { label: 'Job Calendar View', target: 'job_calendar' },
            { label: 'Scheduler', target: 'scheduler' },
            { label: 'Ops Dashboard', target: 'ops_dashboard' },
        ],
    },
    {
        key: 'reports', label: 'Reports', icon: 'chart', children: [
            { heading: 'Performance & Sales' },
            { label: 'Summary', target: 'report_summary' }, { label: 'Margin & Profitability', target: 'report_margin' }, { label: 'Customer Performance', target: 'report_customers' },
            { label: 'Conversion Rates', target: 'report_conversion' }, { label: 'Volume & Passengers', target: 'report_volume' }, { label: 'Sales Pipeline', target: 'report_pipeline' },
            { label: 'Order Graphs', target: 'report_graphs' }, { label: 'Regional', target: 'report_regional' }, { label: 'Traffic Source', target: 'report_traffic' },
            { heading: 'Operations' },
            { label: 'Driver Scorecard', target: 'report_scorecard' }, { label: 'Driver Coverage', target: 'report_coverage' }, { label: 'Driver Allocation', target: 'report_allocation' },
            { label: 'Change Requests', target: 'report_change_requests' }, { label: 'Audit Log', target: 'report_audit_trail' },{ label: 'Feedback', target: 'report_feedback' }, { label: 'Emails', target: 'report_emails' },
            { label: 'Email Delivery', target: 'report_email_delivery' },
            { heading: 'Finance' },
            { label: 'AR Aging', target: 'aged_debtors' },{ label: 'Driver Invoices Not Received', target: 'report_driver_invoices_not_received' },{ label: 'Invoice Exports', target: 'report_invoice_exports' },
            { heading: 'Exports' },
            { label: 'Order Exports', target: 'report_order_exports' },
            { heading: 'Intelligence' },
            { label: 'Regional Insights', target: 'report_regional_insights' }, { label: 'Lead Source & Website', target: 'report_lead_source' },
        ],
    },
    { key: 'settings', label: 'Settings', icon: 'gear' },
];

const STAGE_DEFS = [
    { key: 'enquiry', label: 'Enquiry', probability: 10 },
    { key: 'quoted', label: 'Quoted', probability: 30 },
    { key: 'negotiating', label: 'Negotiating', probability: 60 },
    { key: 'won', label: 'Won', probability: 100 },
    { key: 'lost', label: 'Lost', probability: 0 },
];

const ORDER_STATUS_TABS = [
    { key: 'all', label: 'All' },
    { key: 'quote', label: 'Quotes' },
    { key: 'unconfirmed', label: 'Unconfirmed' },
    { key: 'confirmed', label: 'Confirmed' },
    { key: 'completed', label: 'Completed' },
    { key: 'cancelled', label: 'Cancelled' },
];

// Order Exports output columns, in the live page's order (value, label). All start ticked.
const IE_ORDER_COLS = [
    ['order_id', 'Order id'], ['cust_id', 'Cust id'], ['user_id', 'User id'], ['order_status', 'Order status'],
    ['sales_status', 'Sales status'], ['enquiry_source', 'Enquiry source'], ['order_confirmed', 'Order confirmed'],
    ['order_value', 'Order value'], ['order_balance', 'Order balance'], ['order_cur_id', 'Order cur id'],
    ['order_due_date', 'Order due date'], ['_order_confirmed_date', 'order confirmed date'],
    ['_order_completed_date', 'order completed date'], ['deleted_at', 'Deleted at'], ['created_at', 'Created at'],
    ['updated_at', 'Updated at'], ['secure_key', 'Secure key'], ['order_row_cur_id', 'Order row cur id'],
    ['onaccount', 'Onaccount'], ['order_confirmed_date', 'Order confirmed date'],
    ['order_completed_date', 'Order completed date'], ['repeat_id', 'Repeat id'], ['repeat_date', 'Repeat date'],
    ['order_lock', 'Order lock'], ['order_name', 'Order name'], ['order_company', 'Order company'],
    ['order_phone', 'Order phone'], ['order_reserved_date', 'Order reserved date'], ['web_page', 'Web page'],
    ['web_referrer', 'Web referrer'], ['web_keyword', 'Web keyword'], ['web_ip_address', 'Web ip address'],
    ['order_cancelled_date', 'Order cancelled date'], ['cancel_id', 'Cancel id'], ['cancel_notes', 'Cancel notes'],
    ['po_number', 'Po number'], ['order_priced_date', 'Order priced date'], ['quoted_at', 'Quoted at'],
    ['quote_viewed_at', 'Quote viewed at'], ['quote_view_count', 'Quote view count'],
    ['probability_override', 'Probability override'], ['probability_source', 'Probability source'],
    ['ai_power_pack_active', 'Ai power pack active'], ['ai_booking_cost', 'Ai booking cost'],
    ['ai_priced_from_token', 'Ai priced from token'], ['negotiating_at', 'Negotiating at'],
    ['instant_priced', 'Instant priced'], ['instant_priced_recipe', 'Instant priced recipe'],
    ['estimated_price', 'Estimated price'], ['coupon_code_id', 'Coupon code id'], ['cancel_source', 'Cancel source'],
    ['last_cancelled_at', 'Last cancelled at'], ['instant_price_type', 'Instant price type'],
    ['stage_tag', 'Stage tag'], ['stage_tag_frozen_at', 'Stage tag frozen at'], ['profile_id', 'Profile id'],
    ['affiliate_id', 'Affiliate id'], ['affiliate_rate', 'Affiliate rate'], ['schedule_route_id', 'Schedule route id'],
    ['schedule_route_date', 'Schedule route date'], ['schedule_route_return_id', 'Schedule route return id'],
    ['schedule_route_return_date', 'Schedule route return date'], ['schedule_route_cargo', 'Schedule route cargo'],
    ['coupon_code', 'Coupon code'], ['coupon_discount_amount', 'Coupon discount amount'],
    ['coupon_original_value', 'Coupon original value'], ['affiliate_commission_base', 'Affiliate commission base'],
    ['affiliate_commission', 'Affiliate commission'], ['transport_leg_id', 'Transport leg id'],
    ['transport_leg_start', 'Transport leg start'], ['transport_leg_start_lat', 'Transport leg start lat'],
    ['transport_leg_start_lng', 'Transport leg start lng'], ['transport_leg_start_time', 'Transport leg start time'],
    ['transport_leg_end', 'Transport leg end'], ['transport_leg_end_lat', 'Transport leg end lat'],
    ['transport_leg_end_lng', 'Transport leg end lng'], ['transport_leg_end_time', 'Transport leg end time'],
    ['transport_leg_drops', 'Transport leg drops'], ['transport_leg_driving_duration', 'Transport leg driving duration'],
    ['transport_leg_driving_distance', 'Transport leg driving distance'],
    ['transport_leg_fixed_end_time', 'Transport leg fixed end time'],
    ['transport_leg_vehicle_stays_after', 'Transport leg vehicle stays after'], ['vehicle_type_id', 'Vehicle type id'],
    ['transport_status', 'Transport status'], ['journey_type_id', 'Journey type id'], ['base_location', 'Base location'],
    ['start_zone_id', 'Start zone id'], ['end_zone_id', 'End zone id'], ['order_row_id', 'Order row id'],
    ['order_row_cancel', 'Order row cancel'], ['order_row_price', 'Order row price'],
    ['order_row_cur_exchange', 'Order row cur exchange'], ['order_row_cur_exchange_date', 'Order row cur exchange date'],
    ['order_row_type', 'Order row type'], ['order_row_pk', 'Order row pk'], ['order_row_object', 'Order row object'],
    ['order_row_vat', 'Order row vat'], ['order_row_vat_rate', 'Order row vat rate'],
    ['order_row_manifests', 'Order row manifests'], ['cargo_manifest_id', 'Cargo manifest id'],
    ['vehicle_stay_status', 'Vehicle stay status'], ['vehicle_stay_target', 'Vehicle stay target'],
    ['booking_details', 'Booking details'], ['order_row_tax_id', 'Order row tax id'], ['payments', 'Payments'],
    ['staff_name', 'Staff name'], ['cust_name', 'Cust name'], ['cust_email', 'Cust email'],
    ['assigned_vehicle', 'Assigned vehicle'], ['DriverName', 'DriverName'], ['DriverPay', 'DriverPay'],
    ['DriverMargin', 'DriverMargin'], ['Profit', 'Profit'], ['cust_phone', 'Cust phone'],
    ['order_received_date', 'Order received date'], ['tags', 'Tags'], ['SuggestedPrice', 'SuggestedPrice'],
];

const IE_MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const IE_MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// Invoice Exports date fields use the live format "11 Dec 2026 00:00".
function ieFmtDate(d, time) {
    const dd = String(d.getDate()).padStart(2, '0');
    return `${dd} ${IE_MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()} ${time}`;
}
function ieParseDate(s) {
    const m = /^(\d{1,2}) ([A-Za-z]{3}) (\d{4})/.exec(s || '');
    if (!m) return null;
    const mi = IE_MONTHS_SHORT.indexOf(m[2]);
    if (mi < 0) return null;
    return { y: +m[3], m: mi, d: +m[1] };
}

export class TransportersShell extends Component {
    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.user = useService("user");

        this.state = useState({
            activePage: 'dashboard',
            cpQuery: '',
            profileAdd: null,
            colourPick: { open: false, h: 28, s: 0.9, v: 0.94 },
            isLoading: true,
            settingsSection: 'Company Details',
            settingsActiveKey: 'General>Company Details',
            settingsItems: SETTINGS_GROUPS,
            settingsOpenGroups: { General: true },
            company: { id: false, name: '', country_id: false, logo: '', dirty: false, saving: false, message: '' },
            countries: [],
            dropdownLists: { currencies: [], timezones: [] },
            settingsEditId: null,
            displayAdvanced: false,
            displayPreviewFull: false,
            pkOpen: null,
            pcColourList: [
                { k: 'background', label: 'Background', group: false },
                { k: 'text', label: 'Text colour', group: false },
                { k: 'titles', label: 'TITLES', group: true },
                { k: 'borders', label: 'BORDERS', group: true },
                { k: 'buttons', label: 'BUTTONS', group: true },
            ],
            dispMapSrc:'https://www.openstreetmap.org/export/embed.html?bbox=-0.16,51.48,-0.04,51.53&layer=mapnik',
            dragKey: null,
            settingsSectionError: '',
            stageDraft: null,
            ts: {},
            cancelReasons: [],
            companyProfiles: [],
            followupStages: [],
            abTests: [],
            abDraft: null,
            settingsUsers: [],
            settingsUsersQuery: '',
            userErrors: [],
            userGroups: [],
            internalGroupId: 0,
            adminGroupId: 0,
            roleDraft: null,
            assignDraft: null,
            roleEdit: null,
            usersPage: 0,
            usersPageSize: 10,
            usersSort: { key: 'name', dir: 1 },
            userDraft: null,
            userMsg: '',
            securityPolicy: { require2fa: 'none', strongPassword: false, minPwd: 12 },
            securityMsg: '',
            securityStats: { totp: {}, logins: {} },
            securityFailed: [],
            custCats: [],
            custCatQuery: '',
            custCatSize: 10,
            custCatPage: 0,
            custCatSort: { key: 'name', dir: 1 },
            custCatDraft: null,
            custCatMsg: '', custCatFieldErr: '',
            driverCats: [],
            driverCatQuery: '',
            driverCatSize: 10,
            driverCatPage: 0,
            driverCatSort: { key: 'name', dir: 1 },
            driverCatDraft: null,
            driverCatMsg: '',
            vehRows: {},
            vehOpts: {},
            vehDraft: null,
            vehMsg: '',
            vehQuery: '',
            vehSize: 10,
            vehPage: 0,
            baseCards: [],
            baseKey: 0,
            expandedGroups: {},
            placeholderLabel: '',
            showUserMenu: false,
            theme: 'light',
            notificationsOn: (typeof Notification !== 'undefined' && Notification.permission === 'granted'),

            // dashboard
            tiles: {},
            currencySymbol: '',
            activeTile: 'quotes',
            activeScope: 'all',
            tableTitle: 'All Quotes',
            tableRows: [],
            dashSearch: '',
            dashPageSize: 10,
            dashPage: 1,

            // orders
            ordersRows: [],
            ordersSearch: '',
            ordersStatus: 'all',
            ordersViewMode: 'list',
            ordersAdvancedSearchOpen: false,
            ordersFavs: [],
            pipeModalOpen: false,
            ordersAdv: {
                quickDate: '', startDate: '', endDate: '', dateType: 'travel_date',
                orderStatus: [], salesStatus: [], paymentStatus: [], driverAssigned: [],
                salesperson: [], tagsMode: 'any', tags: '', customer: '', instantPriced: '',
            },
            ordersPage: 1,
            ordersPageSize: 10,
            ordersSortField: 'id',
            ordersSortDir: 'desc',
            ordersSelected: {},
            ordersBulkAction: '',

            // new order (full-page create flow)
            orderNewDraft: {
                company_name: '', customer_name: '', customer_email: '', customer_phone: '',
                enquiry_source: '', passenger_name: '', passenger_position: '',
                passenger_email: '', passenger_phone: '',
                legs: [], lines: [],
            },
            orderNewLegFormOpen: false,
            orderNewLegDraft: { pickup_location: '', drop_location: '', travel_date: '', travel_time: '', vehicle_id: '', driver_id: '' },
            legTimeField: null,
            orderNewLineFormOpen: false,
            orderNewLineDraft: { name: '', quantity: 1, price_unit: 0 },
            orderNewSaving: false,
            orderNewTried: false,
            legSuggest: { start: [], end: [], via: [] },
            legCoords: { start: null, end: null, via: null },
            legEdit: { start: false, end: false, via: false },
            legMaxed: false,
            legMap: {
                start: 'https://www.openstreetmap.org/export/embed.html?bbox=-0.2%2C51.42%2C0.05%2C51.60&layer=mapnik',
                end: 'https://www.openstreetmap.org/export/embed.html?bbox=-0.2%2C51.42%2C0.05%2C51.60&layer=mapnik',
            },

            // customers
            customersRows: [],
            customersSearch: '',
            customersPage: 1,
            customersPageSize: 10,
            customersSortField: 'id',
            customersSortDir: 'asc',
            customersAdvancedSearchOpen: false,
            customersCategoryFilter: [],
            customersStaffFilter: [],
            customersOrdersBound: 'min',
            customersContact: '',
            customersTagText: '',
            customersTagMode: 'any',
            childNamesMap: {},
            customerDraft: {},
            customerEditId: null,
            customersExportOpen: false,
            customersColsOpen: false,
            customersSaveFav: false,
            customersExportCols: { cust_id: true, company_name: true, customer_name: true, registered_name: true, tax_number: false, category: true, staff_assigned: true, customer_email: true, customer_phone: true, customer_website: false, customer_facebook: false, customer_skype: false, credit_limit: true },
            customerViewId: null,
            customerViewMenu: '',
            customerView: null,
            customersFlash: '',
            customersQuickDate: '',
            customersDateType: 'created',
            customersDateStart: '',
            customersDateEnd: '',
            customersNameEmail: '',
            customersOrdersMin: '',
            customersOrdersMax: '',
            customersOrdersMode: 'all',
            categoryMap: {},
            staffOptionsRows: [],

            // drivers
            driversRows: [],
            driversSearch: '',

            // transport (vehicles)
            vehiclesRows: [],
            vehicleTypeRows: [],
            vehiclesSearch: '',
            vehiclesStatus: 'all',
            vehicleDraft: null,
            vehicleEditId: null,
            vehicleErrors: {},

            // daily job sheet (drivers)
            jobSheetRows: [],
            jobSheetFrom: '',
            jobSheetTo: '',
            jobSheetShow: '10',
            jobSheetSearch: '',
            jobSheetSchedule: false,
            jobSheetSelected: [],
            jobSheetSubject: '',
            jobSheetMessage: '',

            // vehicle check forms (drivers settings)
            vehicleChecksRows: [],
            vehicleCheckDraft: null,
            vehicleCheckEditId: null,

            // finance
            financeTab: 'unpaid',
            financeRows: [],
        });

        onWillStart(async () => {
            const nav = this.readNav();
            if (nav && nav.page && nav.page !== 'dashboard') {
                // Refresh: reopen the page that was open instead of the dashboard.
                if (nav.page === 'settings' && nav.section) {
                    this.state.settingsSection = nav.section;
                    this.state.settingsActiveKey = nav.key || this.state.settingsActiveKey;
                    if (nav.group) this.state.settingsOpenGroups = { ...this.state.settingsOpenGroups, [nav.group]: true };
                }
                await this.fetchDashboard();
                await this.fetchDashboardTable();
                this.state.activePage = 'dashboard';
                await this.setPage(nav.page);
                this.state.isLoading = false;
                return;
            }
            await this.fetchDashboard();
            await this.fetchDashboardTable();
            this.state.isLoading = false;
        });

        onMounted(() => {
            document.body.classList.add('tp_shell_active');
        });
        onWillUnmount(() => {
            document.body.classList.remove('tp_shell_active');
        });

        useExternalListener(window, "click", (ev) => {
            if (this.state.showUserMenu && !ev.target.closest('.tp_user_chip') && !ev.target.closest('.tp_user_menu')) {
                this.state.showUserMenu = false;
            }
        });

        // Only one dropdown / popover open at a time: pressing anywhere outside an open popover
        // (including opening a native <select>) closes it. Capture phase so it runs before the trigger.
        useExternalListener(window, "pointerdown", (ev) => this.closeOtherPopovers(ev), { capture: true });
    }

    closeOtherPopovers(ev) {
        const t = ev.target;
        if (!t || !t.closest) return;
        const inSelect = !!t.closest('select');
        const hit = (scope) => !inSelect && !!t.closest(scope);
        if (this.state.convPicker && (inSelect || !hit('.tp_conv_datefield'))) this.closeConvPicker();
        if (this.state.showUserMenu && !hit('.tp_user_chip, .tp_user_menu')) this.state.showUserMenu = false;
        if (this.state.customerViewMenu && !hit('.tp_cv_dd, .tp_cv_menu, .tp_cv_tagbar')) this.state.customerViewMenu = '';
        if (this.state.volDd && !hit('.tp_vol_dd')) this.state.volDd = null;
        if (this.state.rDd && !hit('.tp_rg_status')) this.state.rDd = null;
    }

    // ── User menu ────────────────────────────────────────────────
    toggleUserMenu(ev) {
        ev.stopPropagation();
        this.state.showUserMenu = !this.state.showUserMenu;
    }

    onProfile() {
        this.state.showUserMenu = false;
        this.action.doAction("base.action_res_users_my");
    }

    onAccount() {
        this.state.showUserMenu = false;
        this.action.doAction("base.action_res_users_my");
    }

    onToggleNotifications() {
        if (typeof Notification === 'undefined') return;
        if (Notification.permission === 'granted') {
            this.state.notificationsOn = true;
            return;
        }
        Notification.requestPermission().then((perm) => {
            this.state.notificationsOn = perm === 'granted';
        });
    }

    setTheme(theme) {
        this.state.theme = theme;
    }

    get appClass() {
        const base = this.state.theme === 'dark' ? 'tp_app tp_theme_dark' : 'tp_app';
        return this.state.activePage === 'settings' ? base + ' tp_app_settings_full' : base;
    }

    // Sidebar tree for the Settings page: groups, their items, and the Emails sub-group.
    get settingsNav() {
        const open = this.state.settingsOpenGroups || {};
        return SETTINGS_GROUPS.map((g) => {
            const leaf = (label) => ({ label, key: `${g.name}>${label}`, built: SETTINGS_BUILT.includes(label), group: g.name });
            return {
                name: g.name,
                icon: markup(settingsIconSvg(g.icon)),
                link: !!g.link,
                linkKey: `${g.name}>${g.name}`,
                open: !!open[g.name],
                entries: g.items.map((it) => {
                    if (typeof it === 'string') return { key: `${g.name}>${it}`, isSub: false, ...leaf(it) };
                    const subKey = `${g.name}>${it.sub}`;
                    return { key: subKey, isSub: true, label: it.sub, open: !!open[subKey], subs: it.items.map(leaf) };
                }),
            };
        });
    }

    toggleSettingsGroup(name) {
        this.state.settingsOpenGroups = { ...this.state.settingsOpenGroups, [name]: !this.state.settingsOpenGroups[name] };
    }

    // Top-level click: a link-style group (Scheduled Emails) opens its page, others expand/collapse.
    clickSettingsGroup(g) {
        if (g.link) { this.setSettingsSection(g.name, g.name); return; }
        // Accordion: opening one group closes the others (as on the live site); clicking the open group closes it.
        const cur = this.state.settingsOpenGroups || {};
        this.state.settingsOpenGroups = cur[g.name] ? { ...cur, [g.name]: false } : { [g.name]: true };
    }

    settingsIcon(name) { return markup(settingsIconSvg(name)); }

    // Country list as on the real site; each entry is linked to the matching Odoo country by ISO code.
    get tsCountries() {
        const idByCode = {};
        (this.state.countries || []).forEach((c) => { idByCode[c.code] = c.id; });
        return TS_COUNTRY_LIST
            .filter(([code]) => idByCode[code])
            .map(([code, name]) => ({ id: idByCode[code], name }));
    }

    get tsLists() {
        return { currencies: TS_CURRENCY_LIST, timezones: TS_TIMEZONE_LIST, languages: TS_LANGUAGES, countries: this.tsCountries };
    }

    get detailsDirty() {
        return this.state.company.dirty || this.state.ts.dirty;
    }

    async saveCompanyDetails() {
        // Settings first: writing res.company makes Odoo reload the page, which would cut off a later write.
        if (this.state.ts.dirty) await this.saveTransporterSettings();
        if (this.state.company.dirty) await this.saveCompany();
    }

    onLogout() {
        window.location.href = "/web/session/logout";
    }

    // ── Navigation ────────────────────────────────────────────────
    get sidebarItems() { return SIDEBAR_ITEMS; }

    get pageLabel() {
        if (this.state.activePage === 'placeholder') return this.state.placeholderLabel;
        if (this.state.activePage === 'vehicle_new' && this.state.vehicleEditId) return 'Edit Vehicle';
        const labels = {
            dashboard: 'Dashboard', orders: 'Orders', order_new: 'New Order', repeats: 'Repeats', vehicle_new: 'Add Vehicle', aged_debtors: 'Aged Debtors', outstanding_payments: 'Outstanding Payments', non_invoiced: 'Non-Invoiced', invoices: 'Invoices', payments: 'Payments', driver_invoices: 'Drivers Invoices', affiliates: 'Affiliate Referrals', accounting_exports: 'Accounting Exports', view_on_map: 'View on map', transport_list: 'View List', job_calendar: 'Job Calendar View', scheduler: 'Scheduler', ops_dashboard: 'Ops Dashboard',
            customers: 'Customers', drivers: 'Drivers', transport: 'Vehicles', finance: 'Finance',
            settings: 'Settings',
        };
        return labels[this.state.activePage] || 'Dashboard';
    }

    get pageParentLabel() {
        const parents = { repeats: 'Orders', vehicle_new: 'Vehicles', view_on_map: 'Transport' };
        return parents[this.state.activePage] || null;
    }

    async setPage(key) {
        if (this.state.activePage === key) return;
        this.state.custHover = null;
        this.state.custWeekHover = null;
        this.state.activePage = key;
        this.saveNav();
        if (key === 'settings') {
            await this.loadCompanySettings();
            return;
        }
        await this.loadPage(key);
    }

    async loadCompanySettings() {
        const [me] = await this.orm.read('res.users', [this.user.userId], ['company_id']);
        const companyId = me.company_id[0];
        const [co] = await this.orm.read('res.company', [companyId], ['name', 'country_id', 'logo']);
        this.state.company = {
            id: companyId,
            name: co.name || '',
            country_id: co.country_id ? co.country_id[0] : false,
            logo: co.logo || '',
            dirty: false,
            saving: false,
            message: '',
        };
        if (!this.state.countries.length) {
            this.state.countries = await this.orm.searchRead('res.country', [], ['id', 'name', 'code'], { order: 'name' });
        }
        await this.loadTransporterSettings();
        this.state.isLoading = false;
    }

    async loadTransporterSettings() {
        const id = await this.orm.call('transporters.settings', 'get_current_id', []);
        const [rec] = await this.orm.read('transporters.settings', [id], TS_FIELDS);
        this.state.ts = { ...rec, dirty: false, saving: false, message: '' };
        this.state.dropdownLists = await this.orm.call('transporters.settings', 'get_dropdown_lists', []);
        await this.loadSettingsLists();
    }

    async loadSettingsLists() {
        const order = { order: 'sequence, id' };
        this.state.cancelReasons = await this.orm.searchRead('transporters.cancel.reason', [], ['name', 'sequence', 'counts_as'], order);
        this.state.companyProfiles = await this.orm.searchRead('transporters.company.profile', [], ['name', 'email', 'phone', 'address', 'colour', 'website_domains', 'logo', 'sender_name', 'sender_address', 'custom_css'], { order: 'id' });
        this.state.followupStages = await this.orm.searchRead(FU_MODEL, [], FU_FIELDS, order);
        this.state.abTests = await this.orm.searchRead('transporters.ab.test', [], ['name', 'description', 'active', 'code', 'tested', 'status', 'start_date', 'end_date', 'arms_json', 'control_index'], { order: 'id' });
        const tGroups = await this.orm.searchRead('res.groups', [['category_id.name', 'ilike', 'Transporters']], ['name'], { order: 'id' });
        const adminRef = await this.orm.searchRead('ir.model.data', [['module', '=', 'base'], ['name', '=', 'group_system']], ['res_id']);
        const adminId = adminRef.length ? adminRef[0].res_id : 0;
        const internalRef = await this.orm.searchRead('ir.model.data', [['module', '=', 'base'], ['name', '=', 'group_user']], ['res_id']);
        this.state.internalGroupId = internalRef.length ? internalRef[0].res_id : 0;
        this.state.adminGroupId = adminId;
        const users =await this.orm.searchRead('res.users', [['share', '=', false]], ['name', 'login', 'login_date', 'create_date', 'groups_id', 'transporters_prefs'], { order: 'name' });
        this.state.userGroups = tGroups;
        // Role label for the Group column, as on the live site: the admin shows as Super Administrator,
        // other users show their first user-type / administration group.
        const roleGroups = await this.orm.searchRead('res.groups', [['category_id.name', 'in', ['Administration', 'User types']]], ['name'], { order: 'id' });
        this.state.settingsUsers = users.map((u) => {
            const isAdmin = u.groups_id.includes(adminId);
            const role = roleGroups.find((g) => u.groups_id.includes(g.id));
            return {
                id: u.id,
                name: u.name,
                login: u.login,
                login_date: u.login_date,
                create_date: u.create_date,
                groupIds: u.groups_id,
                prefs: u.transporters_prefs || '',
                tGroups: tGroups.filter((g) => u.groups_id.includes(g.id)).map((g) => g.name),
                roleLabel: isAdmin ? 'Super Administrator' : (role ? role.name : ''),
                isAdmin,
                groupCount: u.groups_id.length,
            };
        });
        await this.loadSecurityData();
    }

    // Real data behind the Security page: 2FA devices (auth_totp), login log (res.users.log) and the saved policy.
    async loadSecurityData() {
        const since = new Date(Date.now() - 60 * 24 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19);
        const [devices, logs, params, failed, sign_ins] = await Promise.all([
            this.orm.searchRead('auth_totp.device', [], ['user_id']),
            this.orm.searchRead('res.users.log', [['create_date', '>=', since]], ['create_uid']),
            this.orm.searchRead('ir.config_parameter', [['key', 'in', Object.values(SEC_PARAM)]], ['key', 'value']),
            this.orm.searchRead('transporters.failed.login', [], ['login', 'reason', 'ip', 'create_date'], { order: 'create_date desc, id desc', limit: 50 }),
            this.orm.searchRead('transporters.login.log', [], ['user_id', 'ip', 'user_agent', 'create_date'], { order: 'create_date desc, id desc', limit: 500 }),
        ]);
        this.state.securityFailed = failed;
        // Latest successful sign-in per user (newest first, so the first row for a user wins).
        const lastSignIn = {};
        sign_ins.forEach((s) => { if (s.user_id && !lastSignIn[s.user_id[0]]) lastSignIn[s.user_id[0]] = s; });
        this.state.securityLastSignIn = lastSignIn;
        this.state.custCats = await this.orm.searchRead('res.partner.category', [], ['name', 'create_date'], { order: 'name' });
        this.state.driverCats = await this.orm.searchRead('transporters.driver.category', [], ['name', 'create_date'], { order: 'name' });
        const val = (key, fallback) => {
            const row = params.find((p) => p.key === key);
            return row ? row.value : fallback;
        };
        const totp = {};
        devices.forEach((d) => { if (d.user_id) totp[d.user_id[0]] = true; });
        const logins = {};
        logs.forEach((l) => { if (l.create_uid) logins[l.create_uid[0]] = (logins[l.create_uid[0]] || 0) + 1; });
        this.state.securityStats = { totp, logins };
        this.state.securityPolicy = {
            require2fa: val(SEC_PARAM.require2fa, 'none'),
            strongPassword: val(SEC_PARAM.strongPassword, '0') === '1',
            minPwd: Number(val(SEC_PARAM.minPwd, '12')) || 12,
        };
    }

    // Cards sorted by risk, highest first, as on the real Security page. The score is this app's own
    // weighting of the real facts above (no 2FA, super-admin without 2FA); it is not the real site's formula.
    get securityCards() {
        const stats = this.state.securityStats;
        const cards = this.state.settingsUsers.map((u) => {
            const has2fa = !!(stats && stats.totp[u.id]);
            const flags = [];
            let risk = 0;
            if (!has2fa) {
                if (u.isAdmin) { flags.push({ cls: 'critical', label: 'Super-admin without 2FA' }); risk += 100; }
                flags.push({ cls: 'high', label: 'No 2FA enrolled' });
                risk += 40;
            }
            const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
            const failed7 = (this.state.securityFailed || []).filter((f) => f.login === u.login
                && new Date(String(f.create_date).replace(' ', 'T') + 'Z').getTime() >= weekAgo).length;
            const sign = (this.state.securityLastSignIn || {})[u.id];
            return {
                ...u, has2fa, flags, risk, failed7,
                logins: (stats && stats.logins[u.id]) || 0,
                lastIp: sign && sign.ip ? sign.ip : '—',
                lastUa: sign && sign.user_agent ? sign.user_agent.slice(0, 30) + (sign.user_agent.length > 30 ? '...' : '') : '—',
            };
        });
        return cards.sort((a, b) => b.risk - a.risk || a.name.localeCompare(b.name));
    }

    get settingsRoles() {
        return SETTINGS_ROLES;
    }

    get filteredSettingsUsers() {
        const q = (this.state.settingsUsersQuery || '').trim().toLowerCase();
        let rows = this.state.settingsUsers;
        if (q) rows = rows.filter((u) => `${u.name} ${u.login}`.toLowerCase().includes(q));
        const { key, dir } = this.state.usersSort;
        return [...rows].sort((a, b) => {
            const av = key === 'login_date' ? (a.login_date || '') : (a[key] || '').toString().toLowerCase();
            const bv = key === 'login_date' ? (b.login_date || '') : (b[key] || '').toString().toLowerCase();
            return av < bv ? -dir : av > bv ? dir : 0;
        });
    }

    get usersPageCount() {
        return Math.max(1, Math.ceil(this.filteredSettingsUsers.length / this.state.usersPageSize));
    }

    get usersPageRows() {
        const start = this.state.usersPage * this.state.usersPageSize;
        return this.filteredSettingsUsers.slice(start, start + this.state.usersPageSize);
    }

    get usersPageNumbers() {
        return Array.from({ length: this.usersPageCount }, (_, i) => i);
    }

    get usersInfo() {
        const total = this.filteredSettingsUsers.length;
        if (!total) return 'Showing 0 to 0 of 0 entries';
        const start = this.state.usersPage * this.state.usersPageSize + 1;
        const end = Math.min(total, start + this.state.usersPageSize - 1);
        return `Showing ${start} to ${end} of ${total} entries`;
    }

    setUsersQuery(value) {
        this.state.settingsUsersQuery = value;
        this.state.usersPage = 0;
    }

    setUsersPageSize(value) {
        this.state.usersPageSize = parseInt(value, 10) || 10;
        this.state.usersPage = 0;
    }

    setUsersPage(p) {
        this.state.usersPage = Math.min(Math.max(0, p), this.usersPageCount - 1);
    }

    sortUsers(key) {
        const cur = this.state.usersSort;
        this.state.usersSort = { key, dir: cur.key === key ? -cur.dir : 1 };
    }

    openNewUser() {
        this.state.userDraft = { id: null, first: '', last: '', email: '', password: '', password2: '', group: 0 };
        this.state.userMsg = '';
        this.state.userErrors = [];
    }

    editUser(u) {
        const parts = (u.name || '').trim().split(/\s+/);
        const group = this.state.userGroups.find((g) => u.groupIds.includes(g.id));
        const p = this.parseUserPrefs(u.prefs);
        this.state.userDraft = {
            id: u.id,
            first: parts[0] || '',
            last: parts.slice(1).join(' '),
            email: u.login,
            password: '',
            password2: '',
            group: group ? group.id : 0,
            showPwd: false,
            salesperson: p.salesperson,
            phone: p.phone,
            signature: p.signature,
            notif: p.notif,
            daily: p.daily,
        };
        this.state.userErrors = [];
        this.state.userMsg = '';
    }

    parseUserPrefs(raw) {
        const notifKeys = ['new_quote_from_website', 'booking_confirmed', 'payment_received', 'custom_payment_declared',
            'quote_received_from_supplier_quote', 'quote_received_from_supplier_confirmed', 'supplier_accept_job',
            'supplier_rejected_job', 'customer_made_a_change'];
        const dailyItems = ['all_new_quotes', 'my_new_quotes', 'quotes_stats', 'staff_logins', 'today_jobs', 'tomorrow_jobs',
            'sales_stats', 'outstanding_payments', 'my_followups', 'unallocated_jobs', 'cancellations'];
        let p = {};
        try { p = raw ? JSON.parse(raw) : {}; } catch (e) { p = {}; }
        const notif = {};
        notifKeys.forEach((k) => { notif[k] = (p.notif && p.notif[k]) || 'off'; });
        const items = {};
        dailyItems.forEach((k) => { items[k] = !!(p.daily && p.daily.items && p.daily.items[k]); });
        return {
            salesperson: !!p.salesperson,
            phone: p.phone || 'telephone',
            signature: p.signature || '',
            notif,
            daily: {
                time: (p.daily && p.daily.time) || '',
                days: (p.daily && p.daily.days) || [],
                enabled: !!(p.daily && p.daily.enabled),
                items,
            },
        };
    }

    get userNotifRows() {
        return [
            ['new_quote_from_website', 'New quote from website'],
            ['booking_confirmed', 'Booking confirmed'],
            ['payment_received', 'Payment received'],
            ['custom_payment_declared', 'Custom payment declared'],
            ['quote_received_from_supplier_quote', 'Quote received from supplier (Quote)'],
            ['quote_received_from_supplier_confirmed', 'Quote received from supplier (Confirmed)'],
            ['supplier_accept_job', 'Supplier accepted job'],
            ['supplier_rejected_job', 'Supplier rejected job'],
            ['customer_made_a_change', 'Customer made a change'],
        ].map(([k, label]) => ({ k, label }));
    }

    get userDayRows() {
        return ['Everyday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => ({ k: d.toLowerCase(), label: d }));
    }

    get userDailyRows() {
        return [
            ['all_new_quotes', 'All new quotes'],
            ['my_new_quotes', 'My new quotes'],
            ['quotes_stats', 'Quotes stats'],
            ['staff_logins', 'Staff logins'],
            ['today_jobs', 'Today jobs'],
            ['tomorrow_jobs', 'Tomorrow jobs'],
            ['sales_stats', 'Sales stats'],
            ['outstanding_payments', 'Outstanding payments'],
            ['my_followups', 'My followups'],
            ['unallocated_jobs', 'Jobs with no driver allocated'],
            ['cancellations', 'Cancellations'],
        ].map(([k, label]) => ({ k, label }));
    }

    get userPhoneRows() {
        return [['telephone', 'Telephone'], ['skype', 'Skype'], ['call_to', 'Call to'], ['inbuilt', 'Inbuilt']].map(([k, label]) => ({ k, label }));
    }

    get userSignatureWords() {
        const t = (this.state.userDraft && this.state.userDraft.signature || '').trim();
        return t ? t.split(/\s+/).length : 0;
    }

    setUserDraft(field, value) {
        this.state.userDraft = { ...this.state.userDraft, [field]: value };
    }

    setUserPref(group, key, value) {
        const d = this.state.userDraft;
        if (group) {
            this.state.userDraft = { ...d, [group]: { ...d[group], [key]: value } };
        } else {
            this.state.userDraft = { ...d, [key]: value };
        }
    }

    toggleDailyItem(key) {
        const d = this.state.userDraft;
        const items = { ...d.daily.items, [key]: !d.daily.items[key] };
        this.state.userDraft = { ...d, daily: { ...d.daily, items } };
    }

    toggleUserDay(day) {
        const d = this.state.userDraft;
        const days = d.daily.days.includes(day) ? d.daily.days.filter((x) => x !== day) : [...d.daily.days, day];
        this.state.userDraft = { ...d, daily: { ...d.daily, days } };
    }

    // Role Management (opened from the green Grant Access badge). Roles map to real groups:
    // Manager -> Transporters Manager group, Administrator -> base system group. Other roles
    // have no group in this database yet, so their checkboxes stay disabled.
    get roleRows() {
        const mgr = this.state.userGroups.find((g) => g.name === 'Manager');
        return SETTINGS_ROLES.map((r) => ({
            ...r,
            mapped: r.name === 'Manager' ? !!mgr : r.name === 'Administrator' ? !!this.state.adminGroupId : false,
            deny: r.full ? 0 : 52 - parseInt(r.perms, 10),
        }));
    }

    openUserRoles(u) {
        const mgr = this.state.userGroups.find((g) => g.name === 'Manager');
        const checks = {};
        SETTINGS_ROLES.forEach((r) => {
            if (r.name === 'Administrator') checks[r.name] = !!u.isAdmin;
            else if (r.name === 'Manager') checks[r.name] = !!mgr && u.groupIds.includes(mgr.id);
            else checks[r.name] = false;
        });
        this.state.roleDraft = { id: u.id, name: u.name, login: u.login, checks };
        this.state.userMsg = '';
        this.state.userErrors = [];
    }

    // Edit role permissions (orange button on View Roles). Saved per role in transporters.role.permission.
    // Super-administrator grants every action; otherwise only ticked actions are stored.
    get roleScopesView() {
        const e = this.state.roleEdit;
        const q = (e.query || '').trim().toLowerCase();
        const on = (k) => !!e.superAdmin || !!e.actions[k];
        return ROLE_SCOPES.map((s) => {
            const all = s.actions.map((a) => ({ ...a, checked: on(a.k) }));
            const shown = all.filter((a) => !q || `${a.l} ${a.d} ${a.k} ${s.name}`.toLowerCase().includes(q));
            return { name: s.name, total: all.length, count: all.filter((a) => a.checked).length, allOn: all.every((a) => a.checked), actions: shown };
        }).filter((s) => s.actions.length);
    }

    async openRoleEdit(r) {
        let rec = null;
        try {
            [rec] = await this.orm.searchRead('transporters.role.permission', [['role_name', '=', r.name]], ['perms']);
        } catch (err) {
            rec = null;
        }
        let data = {};
        try { data = rec ? JSON.parse(rec.perms || '{}') : {}; } catch (err) { data = {}; }
        this.state.roleEdit = { id: rec ? rec.id : 0, roleName: r.name, superAdmin: !!data.superAdmin, actions: data.actions || {}, query: '' };
        this.state.userMsg = '';
    }

    // + New role (View Roles). Same page as Edit role permissions, with an editable name.
    openRoleCreate() {
        this.state.roleEdit = { id: 0, isNew: true, roleName: '', superAdmin: false, actions: {}, query: '' };
        this.state.userMsg = '';
    }

    setRoleName(v) {
        this.state.roleEdit.roleName = v;
    }

    closeRoleEdit() {
        this.state.roleEdit = null;
        this.state.userMsg = '';
    }

    setRoleQuery(v) {
        this.state.roleEdit.query = v;
    }

    setRoleSuperAdmin(checked) {
        this.state.roleEdit.superAdmin = !!checked;
    }

    setRoleAction(k, checked) {
        this.state.roleEdit.actions[k] = !!checked;
    }

    setRoleScope(name, checked) {
        const scope = ROLE_SCOPES.find((s) => s.name === name);
        if (!scope) return;
        scope.actions.forEach((a) => { this.state.roleEdit.actions[a.k] = !!checked; });
    }

    async saveRoleEdit() {
        const e = this.state.roleEdit;
        const perms = JSON.stringify({ superAdmin: !!e.superAdmin, actions: e.actions });
        if (e.isNew) {
            const name = (e.roleName || '').trim();
            if (!name) {
                this.state.settingsBanner = { type: 'err', text: 'The name field is required.' };
                return;
            }
            const taken = SETTINGS_ROLES.some((r) => r.name.toLowerCase() === name.toLowerCase());
            let dup = null;
            try {
                [dup] = await this.orm.searchRead('transporters.role.permission', [['role_name', '=', name]], ['id']);
            } catch (err) {
                dup = null;
            }
            if (taken || dup) {
                this.state.settingsBanner = { type: 'err', text: 'A role with this name already exists.' };
                return;
            }
            e.roleName = name;
        }
        try {
            if (e.id) {
                await this.orm.write('transporters.role.permission', [e.id], { perms });
            } else {
                await this.orm.create('transporters.role.permission', [{ role_name: e.roleName, perms }]);
            }
            this.state.roleEdit = null;
            this.state.userMsg = '';
            this.setFlash('settingsBanner', { type: 'ok', text: 'Updated!' });
        } catch (err) {
            this.state.userMsg = (e.isNew ? 'Could not create role: ' : 'Could not save permissions: ') + (err.data?.message || err.message || 'unknown error');
        }
    }

    // Assign Users to Role (green button on View Roles). Only Manager and Administrator map to
    // real groups here; other roles show their users but their checkboxes stay disabled.
    userHasRole(u, roleName) {
        if (roleName === 'Administrator') return !!u.isAdmin;
        if (roleName === 'Manager') {
            const mgr = this.state.userGroups.find((g) => g.name === 'Manager');
            return !!mgr && u.groupIds.includes(mgr.id);
        }
        return false;
    }

    openRoleAssign(r) {
        const mapped = r.name === 'Manager' || r.name === 'Administrator';
        this.state.assignDraft = {
            roleName: r.name,
            mapped,
            users: this.state.settingsUsers.map((u) => ({
                id: u.id,
                name: u.name,
                last: u.login_date || '',
                checked: this.userHasRole(u, r.name),
            })),
        };
        this.state.userMsg = '';
    }

    closeRoleAssign() {
        this.state.assignDraft = null;
        this.state.userMsg = '';
    }

    setAssignCheck(id, checked) {
        const row = this.state.assignDraft.users.find((x) => x.id === id);
        if (row) row.checked = !!checked;
    }

    async saveRoleAssign() {
        const d = this.state.assignDraft;
        const groupId = d.roleName === 'Manager'
            ? (this.state.userGroups.find((g) => g.name === 'Manager') || {}).id
            : this.state.adminGroupId;
        if (!groupId) return;
        try {
            for (const row of d.users) {
                const u = this.state.settingsUsers.find((x) => x.id === row.id);
                if (!u || this.userHasRole(u, d.roleName) === row.checked) continue;
                await this.orm.write('res.users', [row.id], { groups_id: [[row.checked ? 4 : 3, groupId]] });
            }
            this.state.assignDraft = null;
            this.state.userMsg = '';
            await this.loadSettingsLists();
            this.setFlash('settingsBanner', { type: 'ok', text: 'Updated!' });
        } catch (err) {
            this.state.userMsg = 'Could not save users: ' + (err.data?.message || err.message || 'unknown error');
        }
    }

    closeRoleDraft() {
        this.state.roleDraft = null;
        this.state.userMsg = '';
    }

    setRoleCheck(name, checked) {
        this.state.roleDraft.checks[name] = !!checked;
    }

    async saveRoleDraft() {
        const d = this.state.roleDraft;
        const ops = [];
        const mgr = this.state.userGroups.find((g) => g.name === 'Manager');
        if (mgr) ops.push([d.checks.Manager ? 4 : 3, mgr.id]);
        if (this.state.adminGroupId) ops.push([d.checks.Administrator ? 4 : 3, this.state.adminGroupId]);
        try {
            await this.orm.write('res.users', [d.id], { groups_id: ops });
            this.state.roleDraft = null;
            this.state.userMsg = '';
            await this.loadSettingsLists();
            this.setFlash('settingsBanner', { type: 'ok', text: 'Updated!' });
        } catch (err) {
            this.state.userMsg = 'Could not save roles: ' + (err.data?.message || err.message || 'unknown error');
        }
    }

    closeUserDraft() {
        this.state.userDraft = null;
        this.state.userMsg = '';
        this.state.userErrors = [];
    }

    dismissUserError(index) {
        this.state.userErrors = this.state.userErrors.filter((_, i) => i !== index);
    }

    async saveUserDraft() {
        const d = this.state.userDraft;
        const email = (d.email || '').trim();
        const errors = [];
        const changingPwd = !d.id || d.showPwd;
        if (!email) {
            errors.push('The email field is required.');
        } else if ((this.state.settingsUsers || []).some((u) => u.id !== d.id && (u.login || '').toLowerCase() === email.toLowerCase())) {
            errors.push('The email has already been taken.');
        }
        if (changingPwd && !d.password) {
            errors.push('The password field is required.');
        } else if (d.password && d.password.length < 12) {
            errors.push('The password must be at least 12 characters.');
        }
        if (d.password && d.password !== d.password2) {
            errors.push('The password confirmation does not match.');
        }
        if (errors.length) {
            this.state.userErrors = errors;
            this.state.userMsg = '';
            return;
        }
        this.state.userErrors = [];
        const name = `${d.first} ${d.last}`.trim() || email;
        const groupOps = this.state.userGroups.map((g) => (g.id === Number(d.group) ? [4, g.id] : [3, g.id]));
        if (this.state.internalGroupId) groupOps.push([4, this.state.internalGroupId]);
        const prefs = JSON.stringify({
            salesperson: !!d.salesperson,
            phone: d.phone,
            signature: d.signature,
            notif: d.notif,
            daily: d.daily,
        });
        try {
            if (d.id) {
                const vals = { name, login: email, email, groups_id: groupOps, transporters_prefs: prefs };
                if (d.password) vals.password = d.password;
                await this.orm.write('res.users', [d.id], vals);
            } else {
                const vals = { name, login: email, email, password: d.password, groups_id: groupOps.filter((op) => op[0] === 4), transporters_prefs: prefs };
                await this.orm.create('res.users', [vals]);
            }
            this.state.userMsg = '';
            if (d.id) {
                // Edit: stay on the edit page and show the green "Updated!" banner.
                d.password = '';
                d.password2 = '';
                d.showPwd = false;
                await this.loadSettingsLists();
                this.setFlash('settingsBanner', { type: 'ok', text: 'Updated!' });
            } else {
                this.state.userDraft = null;
                await this.loadSettingsLists();
            }
        } catch (err) {
            const detail = err.data?.message || err.message || '';
            if (/already exists|unique|taken/i.test(detail)) {
                this.state.userErrors = ['The email has already been taken.'];
            } else {
                this.state.userMsg = 'Could not save the user: ' + (detail || 'unknown error');
            }
        }
    }

    async deleteUser(u) {
        if (!window.confirm(`Delete user ${u.name}? This cannot be undone. If the user is linked to an employee or other records, they will be archived instead.`)) return;
        try {
            await this.orm.unlink('res.users', [u.id]);
            this.state.settingsSectionError = '';
            await this.loadSettingsLists();
        } catch (err) {
            const detail = err.data?.message || err.message || '';
            const linked = /foreign key|violates|still referenced/i.test(JSON.stringify(err.data || {}));
            if (linked) {
                // Linked to an employee or other records: archive instead of deleting.
                try {
                    await this.orm.write('res.users', [u.id], { active: false });
                    this.state.settingsSectionError = `${u.name} is linked to an employee or other records, so the user was archived instead of deleted.`;
                    await this.loadSettingsLists();
                } catch (archiveErr) {
                    this.state.settingsSectionError = `Could not archive ${u.name}: ${archiveErr.data?.message || archiveErr.message || 'unknown error'}`;
                }
            } else {
                this.state.settingsSectionError = `Could not delete ${u.name}: ${detail || 'unknown error'}`;
            }
        }
    }

    openUserEditFromSecurity(u) {
        this.setSettingsSection('View Users', 'Users & Roles');
        this.editUser(u);
    }

    // Enrol 2FA (Security card). Opens the "2FA setup" page for that user.
    openTwoFa(u) {
        this.state.twoFaUser = u;
    }

    closeTwoFa() {
        this.state.twoFaUser = null;
    }

    // Customer Categories: the core partner tags (res.partner.category) that customers are filtered by.
    get custCatFiltered() {
        const q = (this.state.custCatQuery || '').trim().toLowerCase();
        const { key, dir } = this.state.custCatSort;
        const rows = this.state.custCats.filter((c) => !q || c.name.toLowerCase().includes(q));
        return [...rows].sort((a, b) => {
            const av = key === 'create_date' ? (a.create_date || '') : a.name.toLowerCase();
            const bv = key === 'create_date' ? (b.create_date || '') : b.name.toLowerCase();
            return av < bv ? -dir : av > bv ? dir : 0;
        });
    }

    get custCatPageCount() {
        return Math.max(1, Math.ceil(this.custCatFiltered.length / this.state.custCatSize));
    }

    get custCatPageNumbers() {
        return [...Array(this.custCatPageCount).keys()];
    }

    get custCatRows() {
        const start = this.state.custCatPage * this.state.custCatSize;
        return this.custCatFiltered.slice(start, start + this.state.custCatSize);
    }

    get custCatInfo() {
        const n = this.custCatFiltered.length;
        if (!n) return 'Showing 0 to 0 of 0 entries';
        const start = this.state.custCatPage * this.state.custCatSize + 1;
        const end = Math.min(n, start + this.state.custCatSize - 1);
        return `Showing ${start} to ${end} of ${n} entries`;
    }

    setCustCatQuery(v) { this.state.custCatQuery = v; this.state.custCatPage = 0; }

    setCustCatSize(v) { this.state.custCatSize = Number(v) || 10; this.state.custCatPage = 0; }

    setCustCatPage(p) {
        this.state.custCatPage = Math.min(Math.max(0, p), this.custCatPageCount - 1);
    }

    sortCustCats(key) {
        const cur = this.state.custCatSort;
        this.state.custCatSort = cur.key === key ? { key, dir: -cur.dir } : { key, dir: 1 };
    }

    openNewCustCat() { this.state.custCatDraft = { id: 0, name: '' }; this.state.custCatMsg = ''; this.state.custCatFieldErr = ''; }

    editCustCat(c) { this.state.custCatDraft = { id: c.id, name: c.name }; this.state.custCatMsg = ''; this.state.custCatFieldErr = ''; }

    closeCustCatDraft() { this.state.custCatDraft = null; this.state.custCatMsg = ''; this.state.custCatFieldErr = ''; }

    closeCustCatMsg() { this.state.custCatMsg = ''; }

    setCustCatName(v) { this.state.custCatDraft = { ...this.state.custCatDraft, name: v }; }

    async saveCustCatDraft() {
        const d = this.state.custCatDraft;
        const name = (d.name || '').trim();
        if (!name) { this.state.custCatMsg = 'The cat name field is required.'; this.state.custCatFieldErr = 'The cat name field is required.'; return; }
        try {
            if (d.id) await this.orm.write('res.partner.category', [d.id], { name });
            else await this.orm.create('res.partner.category', [{ name }]);
            this.state.custCatDraft = null;
            this.state.custCatMsg = '';
            await this.loadSettingsLists();
        } catch (err) {
            this.state.custCatFieldErr = ''; this.state.custCatMsg = 'Could not save: ' + (err.message || err.data?.message || 'unknown error');
        }
    }

    async deleteCustCat(c) {
        if (!window.confirm(`Delete customer category ${c.name}?`)) return;
        try {
            await this.orm.unlink('res.partner.category', [c.id]);
            await this.loadSettingsLists();
        } catch (err) {
            this.state.settingsSectionError = 'Could not delete the category: ' + (err.message || err.data?.message || 'unknown error');
        }
    }

    // Driver Categories: transporters.driver.category records, listed the same way as Customer Categories.
    get driverCatFiltered() {
        const q = (this.state.driverCatQuery || '').trim().toLowerCase();
        const { key, dir } = this.state.driverCatSort;
        const rows = this.state.driverCats.filter((c) => !q || c.name.toLowerCase().includes(q));
        return [...rows].sort((a, b) => {
            const av = key === 'create_date' ? (a.create_date || '') : a.name.toLowerCase();
            const bv = key === 'create_date' ? (b.create_date || '') : b.name.toLowerCase();
            return av < bv ? -dir : av > bv ? dir : 0;
        });
    }

    get driverCatPageCount() {
        return Math.max(1, Math.ceil(this.driverCatFiltered.length / this.state.driverCatSize));
    }

    get driverCatPageNumbers() {
        return [...Array(this.driverCatPageCount).keys()];
    }

    get driverCatRows() {
        const start = this.state.driverCatPage * this.state.driverCatSize;
        return this.driverCatFiltered.slice(start, start + this.state.driverCatSize);
    }

    get driverCatInfo() {
        const n = this.driverCatFiltered.length;
        if (!n) return 'Showing 0 to 0 of 0 entries';
        const start = this.state.driverCatPage * this.state.driverCatSize + 1;
        const end = Math.min(n, start + this.state.driverCatSize - 1);
        return `Showing ${start} to ${end} of ${n} entries`;
    }

    setDriverCatQuery(v) { this.state.driverCatQuery = v; this.state.driverCatPage = 0; }

    setDriverCatSize(v) { this.state.driverCatSize = Number(v) || 10; this.state.driverCatPage = 0; }

    setDriverCatPage(p) {
        this.state.driverCatPage = Math.min(Math.max(0, p), this.driverCatPageCount - 1);
    }

    sortDriverCats(key) {
        const cur = this.state.driverCatSort;
        this.state.driverCatSort = cur.key === key ? { key, dir: -cur.dir } : { key, dir: 1 };
    }

    openNewDriverCat() { this.state.driverCatDraft = { id: 0, name: '', icon: false }; this.state.driverCatMsg = ''; }

    async editDriverCat(c) {
        const [rec] = await this.orm.read('transporters.driver.category', [c.id], ['name', 'icon']);
        this.state.driverCatDraft = { id: c.id, name: rec.name, icon: rec.icon || false };
        this.state.driverCatMsg = '';
    }

    closeDriverCatDraft() { this.state.driverCatDraft = null; this.state.driverCatMsg = ''; }

    setDriverCatName(v) { this.state.driverCatDraft = { ...this.state.driverCatDraft, name: v }; }

    // Reads the chosen image as base64 so it can be stored on the record.
    onDriverCatIconChange(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        if (file.size > 2 * 1024 * 1024) {
            this.state.driverCatMsg = 'Choose an image under 2 MB.';
            ev.target.value = '';
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            const base64 = String(reader.result).split(',')[1] || false;
            this.state.driverCatDraft = { ...this.state.driverCatDraft, icon: base64 };
            this.state.driverCatMsg = '';
        };
        reader.readAsDataURL(file);
    }

    async saveDriverCatDraft() {
        const d = this.state.driverCatDraft;
        const name = (d.name || '').trim();
        if (!name) { this.state.driverCatMsg = 'Enter a category name.'; return; }
        const vals = { name, icon: d.icon || false };
        try {
            if (d.id) await this.orm.write('transporters.driver.category', [d.id], vals);
            else await this.orm.create('transporters.driver.category', [vals]);
            this.state.driverCatDraft = null;
            this.state.driverCatMsg = '';
            await this.loadSettingsLists();
        } catch (err) {
            this.state.driverCatMsg = 'Could not save: ' + (err.message || err.data?.message || 'unknown error');
        }
    }

    async deleteDriverCat(c) {
        if (!window.confirm(`Delete driver category ${c.name}?`)) return;
        try {
            await this.orm.unlink('transporters.driver.category', [c.id]);
            await this.loadSettingsLists();
        } catch (err) {
            this.state.settingsSectionError = 'Could not delete the category: ' + (err.message || err.data?.message || 'unknown error');
        }
    }

    // Many2one values come back as [id, name]; this returns the id either way.
    tsId(field) {
        const v = this.state.ts[field];
        return Array.isArray(v) ? v[0] : (v || 0);
    }

    failedReason(r) {
        const labels = { bad_password: 'Bad password', unknown_user: 'Unknown login', empty_password: 'No password entered' };
        return labels[r] || r || '';
    }

    secRoles(u) {
        if (u.isAdmin) return 'Administrator';
        return u.roleLabel ? u.roleLabel : 'No role';
    }

    secDate(dt) {
        if (!dt) return '—';
        const d = new Date(dt.replace(' ', 'T') + 'Z');
        return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    }

    setSecurityPolicy(field, value) {
        this.state.securityPolicy = { ...this.state.securityPolicy, [field]: value };
        this.state.securityMsg = '';
    }

    async saveSecurityPolicy() {
        const p = this.state.securityPolicy;
        try {
            await this.orm.call('ir.config_parameter', 'set_param', [SEC_PARAM.require2fa, p.require2fa]);
            await this.orm.call('ir.config_parameter', 'set_param', [SEC_PARAM.strongPassword, p.strongPassword ? '1' : '0']);
            await this.orm.call('ir.config_parameter', 'set_param', [SEC_PARAM.minPwd, String(p.minPwd)]);
            this.state.securityMsg = 'Policy saved.';
        } catch (err) {
            this.state.securityMsg = 'Could not save the policy: ' + (err.message || err.data?.message || 'unknown error');
        }
    }

    formatLastLogin(dt) {
        if (!dt) return 'Never';
        const d = new Date(dt.replace(' ', 'T') + 'Z');
        const date = d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
        const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
        return `${date} ${time}`;
    }

    setSettingsSection(item, group) {
        this.state.twoFaUser = null;
        // Products > Categories shares its label with Scheduled Routes > Categories.
        const section = SECTION_ALIAS[`${group}>${item}`] || item;
        this.state.settingsSection = section;
        this.state.settingsActiveKey = `${group}>${item}`;
        this.state.settingsEditId = null;
        this.state.settingsSectionError = '';
        this.state.stageDraft = null;
        this.state.vehDraft = null;
        this.state.vehMsg = '';
        this.state.vehPage = 0;
        if (section === 'Base Locations') this.fetchBases();
        else if (VEH_SECTIONS[section]) this.fetchVehSection(section);
        this.saveNav();
    }

    // ── Vehicle sub-modules (Settings > Vehicle) ─────────────────
    get isVehSection() { return !!VEH_SECTIONS[this.state.settingsSection]; }

    get vehCfg() { return VEH_SECTIONS[this.state.settingsSection] || { fields: [], cols: [], colLabels: [] }; }

    vehOptions(model) { return this.state.vehOpts[model] || []; }

    vehCell(r, c) {
        const v = r[c];
        if (Array.isArray(v)) return v[1];
        if (c === 'create_date') return this.secDate(v);
        if (v === false || v === undefined || v === null) return '';
        return v;
    }

    async fetchVehSection(name) {
        const cfg = VEH_SECTIONS[name];
        if (!cfg) return;
        const rows = await this.orm.searchRead(cfg.model, [], ['id', ...cfg.cols], { order: cfg.order });
        this.state.vehRows = { ...this.state.vehRows, [name]: rows };
        for (const f of cfg.fields) {
            if (f.type !== 'm2o') continue;
            const opts = await this.orm.searchRead(f.model, [], ['name'], { order: 'id' });
            this.state.vehOpts = { ...this.state.vehOpts, [f.model]: opts };
        }
    }

    get vehFiltered() {
        const rows = this.state.vehRows[this.state.settingsSection] || [];
        const q = (this.state.vehQuery || '').trim().toLowerCase();
        const col = this.vehCfg.cols[0];
        return rows.filter((r) => !q || String(this.vehCell(r, col)).toLowerCase().includes(q));
    }

    get vehPageCount() { return Math.max(1, Math.ceil(this.vehFiltered.length / this.state.vehSize)); }

    get vehPageNumbers() { return [...Array(this.vehPageCount).keys()]; }

    get vehPageRows() {
        const start = this.state.vehPage * this.state.vehSize;
        return this.vehFiltered.slice(start, start + this.state.vehSize);
    }

    get vehInfo() {
        const n = this.vehFiltered.length;
        if (!n) return 'Showing 0 to 0 of 0 entries';
        const start = this.state.vehPage * this.state.vehSize + 1;
        const end = Math.min(n, start + this.state.vehSize - 1);
        return `Showing ${start} to ${end} of ${n} entries`;
    }

    setVehQuery(v) { this.state.vehQuery = v; this.state.vehPage = 0; }

    setVehSize(v) { this.state.vehSize = Number(v) || 10; this.state.vehPage = 0; }

    setVehPage(p) { this.state.vehPage = Math.min(Math.max(0, p), this.vehPageCount - 1); }

    openNewVeh() {
        const values = {};
        for (const f of this.vehCfg.fields) {
            if (f.type === 'bool') values[f.key] = false;
            else if (f.type === 'number') values[f.key] = 0;
            else if (f.type === 'select') values[f.key] = f.options[0][0];
            else if (f.type === 'm2o') values[f.key] = false;
            else values[f.key] = '';
        }
        this.state.vehDraft = { id: 0, values };
        this.state.vehMsg = '';
    }

    async editVeh(r) {
        const cfg = this.vehCfg;
        const [rec] = await this.orm.read(cfg.model, [r.id], cfg.fields.map((f) => f.key));
        const values = {};
        for (const f of cfg.fields) {
            let v = rec[f.key];
            if (f.type === 'm2o') v = Array.isArray(v) ? v[0] : false;
            else if (f.type === 'bool') v = !!v;
            else if (f.type === 'number') v = v || 0;
            else if (f.type === 'select') v = v || f.options[0][0];
            else v = v || '';
            values[f.key] = v;
        }
        this.state.vehDraft = { id: r.id, values };
        this.state.vehMsg = '';
    }

    setVehVal(key, value) { this.state.vehDraft = { ...this.state.vehDraft, values: { ...this.state.vehDraft.values, [key]: value } }; }

    closeVehDraft() { this.state.vehDraft = null; this.state.vehMsg = ''; }

    async saveVehDraft() {
        const d = this.state.vehDraft;
        const cfg = this.vehCfg;
        const vals = {};
        for (const f of cfg.fields) {
            let v = d.values[f.key];
            if (f.type === 'number') v = Number(v) || 0;
            if (f.type === 'm2o') v = v || false;
            if (f.required && !String(v || '').trim()) {
                this.state.vehMsg = `Enter a ${f.label.toLowerCase()}.`;
                return;
            }
            vals[f.key] = v;
        }
        try {
            if (d.id) await this.orm.write(cfg.model, [d.id], vals);
            else await this.orm.create(cfg.model, [vals]);
            await this.fetchVehSection(this.state.settingsSection);
            this.state.vehDraft = null;
            this.state.vehMsg = '';
        } catch (err) {
            this.state.vehMsg = 'Could not save: ' + (err.message || err.data?.message || 'unknown error');
        }
    }

    // ── Base Locations: cards with an address lookup and an OpenStreetMap map (as on the live site) ──
    async fetchBases() {
        const rows = await this.orm.searchRead('transporters.base.location', [], ['name', 'address', 'latitude', 'longitude'], { order: 'id' });
        this.state.baseCards = rows.map((r) => ({
            key: `db-${r.id}`, id: r.id, name: r.name || '', address: r.address || '',
            latitude: r.latitude || 0, longitude: r.longitude || 0, msg: '',
        }));
        // As on the live site: with no bases yet, show one empty "Base name 1" form ready to fill in.
        if (!this.state.baseCards.length) {
            this.state.baseCards = [{ key: 'new-0', id: 0, name: '', address: '', latitude: 0, longitude: 0, msg: '' }];
        }
        this.afterBaseRender();
    }

    addBaseCard() {
        this.state.baseKey = (this.state.baseKey || 0) + 1;
        const card = { key: `new-${this.state.baseKey}`, id: 0, name: '', address: '', latitude: 0, longitude: 0, msg: '' };
        this.state.baseCards = [...this.state.baseCards, card];
        this.afterBaseRender();
    }

    setBaseField(idx, key, value) {
        const cards = this.state.baseCards.slice();
        cards[idx] = { ...cards[idx], [key]: value };
        this.state.baseCards = cards;
    }

    setBaseCoords(key, lat, lng) {
        const idx = this.state.baseCards.findIndex((c) => c.key === key);
        if (idx < 0) return;
        const cards = this.state.baseCards.slice();
        cards[idx] = { ...cards[idx], latitude: lat, longitude: lng, msg: '' };
        this.state.baseCards = cards;
    }

    async saveBase(idx) {
        const c = this.state.baseCards[idx];
        if (!c.name.trim()) { this.setBaseField(idx, 'msg', 'Enter a base name.'); return; }
        const vals = { name: c.name.trim(), address: c.address, latitude: c.latitude || 0, longitude: c.longitude || 0 };
        try {
            if (c.id) await this.orm.write('transporters.base.location', [c.id], vals);
            else await this.orm.create('transporters.base.location', [vals]);
            await this.fetchBases();
        } catch (err) {
            this.setBaseField(idx, 'msg', 'Could not save: ' + (err.message || err.data?.message || 'unknown error'));
        }
    }

    async deleteBase(idx) {
        const c = this.state.baseCards[idx];
        if (!c.id) { this.state.baseCards = this.state.baseCards.filter((_, i) => i !== idx); return; }
        if (!window.confirm(`Delete "${c.name || 'this base'}"?`)) return;
        try {
            await this.orm.unlink('transporters.base.location', [c.id]);
            await this.fetchBases();
        } catch (err) {
            this.setBaseField(idx, 'msg', 'Could not delete: ' + (err.message || err.data?.message || 'unknown error'));
        }
    }

    // Address lookup uses OpenStreetMap's Nominatim search (no API key needed).
    async findBase(idx) {
        const c = this.state.baseCards[idx];
        if (!c.address.trim()) { this.setBaseField(idx, 'msg', 'Enter an address to look up.'); return; }
        try {
            const res = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(c.address));
            const hits = await res.json();
            if (!hits.length) { this.setBaseField(idx, 'msg', 'Address not found. Try adding a city or postcode.'); return; }
            this.setBaseCoords(c.key, parseFloat(hits[0].lat), parseFloat(hits[0].lon));
            this.afterBaseRender();
        } catch (err) {
            this.setBaseField(idx, 'msg', 'Address lookup failed: ' + (err.message || 'network error'));
        }
    }

    loadLeaflet() {
        if (window.L) return Promise.resolve(window.L);
        if (!this._leafletPromise) {
            this._leafletPromise = new Promise((resolve, reject) => {
                const css = document.createElement('link');
                css.rel = 'stylesheet';
                css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
                document.head.appendChild(css);
                const js = document.createElement('script');
                js.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
                js.onload = () => resolve(window.L);
                js.onerror = () => reject(new Error('map library failed to load'));
                document.head.appendChild(js);
            });
        }
        return this._leafletPromise;
    }

    afterBaseRender() {
        // Wait for Owl to draw the cards, then attach a map to each one.
        setTimeout(() => this.syncBaseMaps(), 150);
    }

    async syncBaseMaps() {
        if (this.state.settingsSection !== 'Base Locations') return;
        let L;
        try { L = await this.loadLeaflet(); } catch (err) { return; }
        this._baseMaps = this._baseMaps || {};
        const cards = this.state.baseCards || [];
        const liveKeys = new Set(cards.map((c) => c.key));
        for (const k of Object.keys(this._baseMaps)) {
            if (!liveKeys.has(k)) { this._baseMaps[k].map.remove(); delete this._baseMaps[k]; }
        }
        for (const c of cards) {
            const el = document.getElementById(`tp-base-map-${c.key}`);
            if (!el) continue;
            const hasPoint = !!(c.latitude || c.longitude);
            const lat = hasPoint ? c.latitude : 51.5074;
            const lng = hasPoint ? c.longitude : -0.1278;
            let entry = this._baseMaps[c.key];
            if (!entry || entry.el !== el) {
                if (entry) entry.map.remove();
                const map = L.map(el).setView([lat, lng], hasPoint ? 15 : 10);
                const streets = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
                const satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: 'Tiles &copy; Esri' });
                L.control.layers({ Map: streets, Satellite: satellite }, {}, { position: 'topright' }).addTo(map);
                const marker = L.marker([lat, lng], { draggable: true }).addTo(map);
                const key = c.key;
                map.on('click', (e) => this.setBaseCoords(key, e.latlng.lat, e.latlng.lng));
                marker.on('dragend', (e) => { const p = e.target.getLatLng(); this.setBaseCoords(key, p.lat, p.lng); });
                entry = { el, map, marker, shown: null };
                this._baseMaps[c.key] = entry;
            }
            if (hasPoint && (!entry.shown || entry.shown[0] !== lat || entry.shown[1] !== lng)) {
                entry.marker.setLatLng([lat, lng]);
                entry.map.setView([lat, lng], 15);
                entry.shown = [lat, lng];
            }
            entry.map.invalidateSize();
        }
    }

    async deleteVeh(r) {
        const cfg = this.vehCfg;
        const label = this.vehCell(r, cfg.cols[0]);
        if (!window.confirm(`Delete "${label}"?`)) return;
        try {
            await this.orm.unlink(cfg.model, [r.id]);
            await this.fetchVehSection(this.state.settingsSection);
        } catch (err) {
            this.state.settingsSectionError = 'Could not delete: ' + (err.message || err.data?.message || 'unknown error');
        }
    }

    // Remember the open page and settings section for this browser tab, so a refresh reopens it.
    saveNav() {
        try {
            const key = this.state.settingsActiveKey || '';
            sessionStorage.setItem('tp_shell_nav', JSON.stringify({
                page: this.state.activePage,
                section: this.state.settingsSection,
                key,
                group: key.split('>')[0] || '',
            }));
        } catch (e) { /* storage unavailable: nothing to remember */ }
    }

    readNav() {
        try {
            return JSON.parse(sessionStorage.getItem('tp_shell_nav') || 'null');
        } catch (e) {
            return null;
        }
    }

    dragSettingsStart(model, id, ev) {
        this.state.dragKey = { model, id };
        if (ev && ev.dataTransfer) {
            ev.dataTransfer.effectAllowed = 'move';
            ev.dataTransfer.setData('text/plain', String(id));
        }
    }

    dragSettingsOver(model, ev) {
        if (this.state.dragKey && this.state.dragKey.model === model) {
            ev.preventDefault();
            ev.dataTransfer.dropEffect = 'move';
        }
    }

    async dragSettingsDrop(model, targetId, ev) {
        if (ev) ev.preventDefault();
        const src = this.state.dragKey;
        this.state.dragKey = null;
        if (!src || src.model !== model || src.id === targetId) return;
        const listKey = model === 'transporters.cancel.reason' ? 'cancelReasons' : 'followupStages';
        const list = [...this.state[listKey]];
        const from = list.findIndex((r) => r.id === src.id);
        const to = list.findIndex((r) => r.id === targetId);
        if (from < 0 || to < 0) return;
        const [moved] = list.splice(from, 1);
        list.splice(to, 0, moved);
        const ordered = list.map((r, i) => ({ ...r, sequence: (i + 1) * 10 }));
        this.state[listKey] = ordered;
        try {
            for (const r of ordered) {
                await this.orm.write(model, [r.id], { sequence: r.sequence });
            }
        } catch (err) {
            await this.loadSettingsLists();
            this.state.settingsSectionError = 'Could not save the new order: ' + (err.message || err.data?.message || 'unknown error');
        }
    }

    get fu() {
        return {
            status: FU_STATUS, lead: FU_LEAD, price: FU_PRICE, priceOp: FU_PRICE_OP, balance: FU_BALANCE,
            driver: FU_DRIVER, sent: FU_SENT, dayOps: FU_DAY_OPS, travelOps: FU_TRAVEL_OPS,
        };
    }

    newStageDraft() {
        const next = (this.state.followupStages.reduce((m, s) => Math.max(m, s.sequence || 0), 0) || 0) + 10;
        const draft = {
            id: false, name: '', sequence: next, active: true,
            status_unopened: false, status_quote: false, status_priced: false,
            status_reserved: false, status_confirmed: false, status_completed: false,
            lead_stages: '', tag_names: '', tag_mode: 'any',
            price_filter: 'any', price_op: false, price_value: 0,
            balance_filter: 'any', driver_filter: 'any', driver_sent_filter: 'any',
            received_op: false, received_value: 0, received_value_to: 0,
            priced_op: false, priced_value: 0, priced_value_to: 0,
            travel_op: false, travel_value: 0, travel_value_to: 0,
            message: '',
        };
        return draft;
    }

    openStageEditor(stage) {
        this.state.stageDraft = stage ? { ...stage, message: '' } : this.newStageDraft();
    }

    closeStageEditor() {
        this.state.stageDraft = null;
    }

    setStageDraft(field, value) {
        this.state.stageDraft[field] = value;
        this.state.stageDraft.message = '';
    }

    toggleStageLead(code, checked) {
        const codes = (this.state.stageDraft.lead_stages || '').split(',').map((x) => x.trim()).filter(Boolean);
        const next = checked ? [...new Set([...codes, code])] : codes.filter((c) => c !== code);
        this.setStageDraft('lead_stages', FU_LEAD.map((l) => l[0]).filter((c) => next.includes(c)).join(','));
    }

    needsDayValue(op) {
        return ['at_least', 'within', 'between'].includes(op);
    }

    needsDayValueTo(op) {
        return op === 'between';
    }

    async saveStageDraft() {
        const d = this.state.stageDraft;
        if (!d.name || !d.name.trim()) {
            d.message = 'The name field is required.';
            return;
        }
        const vals = {};
        for (const f of FU_FIELDS) {
            if (f === 'id') continue;
            let v = d[f];
            if (v === '') v = false;
            vals[f] = v;
        }
        vals.name = d.name.trim();
        try {
            if (d.id) {
                await this.orm.write(FU_MODEL, [d.id], vals);
            } else {
                await this.orm.create(FU_MODEL, [vals]);
            }
            this.state.stageDraft = null;
            await this.loadSettingsLists();
            this.setFlash('settingsBanner', { type: 'ok', text: d.id ? 'Followup Stage updated!' : 'Followup Stage created!' });
        } catch (err) {
            d.message = 'Could not save: ' + (err.message || err.data?.message || 'unknown error');
        }
    }

    async deleteStage(s) {
        if (!s || !s.id) return;
        if (!window.confirm('Delete the followup stage "' + s.name + '"?')) return;
        try {
            await this.orm.unlink(FU_MODEL, [s.id]);
            await this.loadSettingsLists();
        } catch (err) {
            this.state.settingsSectionError = 'Could not delete: ' + (err.message || err.data?.message || 'unknown error');
        }
    }

    async deleteStageFromEditor() {
        const d = this.state.stageDraft;
        if (!d || !d.id) return;
        await this.orm.unlink(FU_MODEL, [d.id]);
        this.state.stageDraft = null;
        await this.loadSettingsLists();
    }

    stagePills(s) {
        const pills = [];
        const st = FU_STATUS.filter(([k]) => s[k]).map(([, label]) => label.toLowerCase());
        if (st.length) pills.push('Status: ' + st.join(', '));
        const leads = (s.lead_stages || '').split(',').map((x) => x.trim()).filter(Boolean);
        if (leads.length) pills.push('Lead: ' + leads.join(', '));
        const tags = (s.tag_names || '').split(',').map((x) => x.trim()).filter(Boolean);
        if (tags.length) pills.push((s.tag_mode === 'all' ? 'All tags: ' : 'Tags: ') + tags.join(', '));
        if (s.price_filter === 'has') pills.push('Has price');
        else if (s.price_filter === 'none') pills.push('No price');
        if (s.price_op) pills.push('Price ' + (s.price_op === 'over' ? 'over ' : 'under ') + s.price_value);
        if (s.balance_filter === 'has') pills.push('Has balance');
        else if (s.balance_filter === 'none') pills.push('No balance');
        if (s.driver_filter === 'yes') pills.push('Driver assigned');
        else if (s.driver_filter === 'no') pills.push('No driver');
        if (s.driver_sent_filter === 'yes') pills.push('Driver details sent');
        else if (s.driver_sent_filter === 'no') pills.push('Driver details not sent');
        const timing = (prefix, op, v, v2) => {
            if (!op) return null;
            if (op === 'at_least') return prefix + ' ≥ ' + v + 'd';
            if (op === 'within') return prefix + ' within ' + v + 'd';
            if (op === 'between') return prefix + ' ' + v + '–' + v2 + 'd';
            return prefix + ' ' + (FU_DAY_LABELS[op] || op);
        };
        const t1 = timing('Received', s.received_op, s.received_value, s.received_value_to);
        const t2 = timing('Priced', s.priced_op, s.priced_value, s.priced_value_to);
        const t3 = timing('Travel', s.travel_op, s.travel_value, s.travel_value_to);
        for (const t of [t1, t2, t3]) if (t) pills.push(t);
        return pills;
    }

    toggleSettingsEdit(id) {
        this.state.settingsEditId = this.state.settingsEditId === id ? null : id;
    }

    toNum(value) {
        const n = parseFloat(value);
        return Number.isFinite(n) ? n : 0;
    }

    toInt(value) {
        const n = parseInt(value, 10);
        return Number.isFinite(n) ? n : 0;
    }

    setTs(field, value) {
        this.state.ts[field] = value;
        this.state.ts.dirty = true;
        this.state.ts.message = '';
    }

    fmtTs(field, decimals) {
        const v = this.state.ts[field];
        if (v === null || v === undefined || v === '') return '';
        const n = Number(v) || 0;
        return decimals ? n.toFixed(2) : String(n);
    }

    stepTs(field, delta, decimals) {
        const cur = Number(this.state.ts[field]) || 0;
        const next = Math.max(0, Number((cur + delta).toFixed(decimals ? 2 : 0)));
        this.setTs(field, next);
    }

    toggleTsDd(key) {
        this.state.tsDd = this.state.tsDd === key ? null : key;
        this.state.tsDdQuery = '';
    }

    setTsDdQuery(ev) {
        this.state.tsDdQuery = ev.target.value;
    }

    pickTsDd(field, value) {
        this.setTs(field, value);
        this.state.tsDd = null;
    }

    tsDdFiltered(key) {
        const list = key === 'currency' ? this.tsLists.currencies : this.tsLists.timezones;
        const q = (this.state.tsDdQuery || '').trim().toLowerCase();
        return q ? list.filter((o) => String(o[1]).toLowerCase().includes(q)) : list;
    }

    tsLabel(key) {
        if (key === 'currency') {
            const c = this.tsLists.currencies.find((o) => o[0] === this.state.ts.currency_code);
            return c ? c[1] : this.state.ts.currency_code;
        }
        return this.state.ts.timezone;
    }

    // Transient banners (save notices, flashes) hide themselves after 3 seconds.
    setFlash(key, value) {
        this.state[key] = value;
        this._flashIds = this._flashIds || {};
        const id = (this._flashIds[key] || 0) + 1;
        this._flashIds[key] = id;
        if (!value) return;
        setTimeout(() => {
            if (this._flashIds[key] === id) this.state[key] = key === 'settingsBanner' ? null : '';
        }, 3000);
    }

    dismissSettingsBanner() {
        this.setFlash('settingsBanner', null);
    }

    openCancelAdd() {
        this.state.cancelAdd = { name: '', counts_as: '' };
    }

    closeCancelAdd(ev) {
        if (ev) ev.preventDefault();
        this.state.cancelAdd = null;
    }

    setCancelAddField(field, value) {
        this.state.cancelAdd[field] = value;
    }

    async submitCancelAdd() {
        const a = this.state.cancelAdd;
        if (!a) return;
        const name = (a.name || '').trim();
        if (!name) {
            this.setFlash('settingsBanner', { type: 'err', text: 'Name is required.' });
            return;
        }
        try {
            if (a.id) {
                await this.orm.write('transporters.cancel.reason', [a.id], { name, counts_as: a.counts_as || false });
                await this.loadSettingsLists();
                this.state.cancelAdd = null;
                this.setFlash('settingsBanner', { type: 'ok', text: 'Cancelled Reason Updated!' });
                return;
            }
            await this.addSettingsListItem('transporters.cancel.reason', { name, counts_as: a.counts_as || false });
            this.state.cancelAdd = null;
            this.setFlash('settingsBanner', { type: 'ok', text: 'Cancelled Reason Added!' });
        } catch (err) {
            this.setFlash('settingsBanner', { type: 'err', text: 'Could not add reason: ' + (err.message || 'unknown error') });
        }
    }

    openCancelEdit(id) {
        const r = this.state.cancelReasons.find((x) => x.id === id);
        if (!r) return;
        this.state.cancelAdd = { id, origName: r.name, name: r.name, counts_as: r.counts_as || '' };
    }

    startEditCancelReason(id) {
        this.openCancelEdit(id);
    }

    async finishEditCancelReason(id, value) {
        this.state.cancelEditId = null;
        const name = (value || '').trim();
        if (!name) return;
        await this.updateSettingsListItem('transporters.cancel.reason', id, 'name', name);
    }

    async saveTransporterSettings() {
        const ts = this.state.ts;
        ts.saving = true;
        ts.message = '';
        try {
            const vals = {};
            for (const f of TS_FIELDS) {
                if (f !== 'id' && f !== 'company_id') vals[f] = Array.isArray(ts[f]) ? ts[f][0] : ts[f];
            }
            await this.orm.write('transporters.settings', [ts.id], vals);
            ts.dirty = false;
            ts.message = 'Saved.';
            this.setFlash('settingsBanner', { type: 'ok', text: 'Settings Updated!' });
        } catch (err) {
            ts.message = 'Could not save: ' + (err.message || err.data?.message || 'unknown error');
            this.setFlash('settingsBanner', { type: 'err', text: ts.message });
        } finally {
            ts.saving = false;
        }
    }

    newAbArm() {
        return { code: '', campaign_ids: '', ad_group_ids: '', ad_ids: '', subject: '', html: '' };
    }

    openAbDraft() {
        this.state.abDraft = {
            name: '', code: '', tested: 'copy', status: 'draft', judge_on: 'enquiry_to_booking',
            email_type: '', change_type: '', start_date: '', end_date: '',
            websites: '', pages: '', except_pages: '', expectation: '',
            control_index: 0, message: '',
            arms: [
                { ...this.newAbArm(), code: 'a' },
                { ...this.newAbArm(), code: 'b' },
                this.newAbArm(),
                this.newAbArm(),
            ],
        };
    }

    closeAbDraft() {
        this.state.abDraft = null;
    }

    async openAbEdit(id) {
        const [rec] = await this.orm.read('transporters.ab.test', [id], ['name', 'code', 'tested', 'status', 'judge_on', 'email_type', 'change_type', 'start_date', 'end_date', 'websites', 'pages', 'except_pages', 'expectation', 'control_index', 'arms_json']);
        if (!rec) return;
        let arms = [];
        try { arms = JSON.parse(rec.arms_json || '[]'); } catch (e) { arms = []; }
        arms = arms.map((a) => ({ ...this.newAbArm(), ...a }));
        while (arms.length < 4) arms.push(this.newAbArm());
        this.state.abDraft = {
            id: rec.id, name: rec.name || '', code: rec.code || '',
            tested: rec.tested || 'copy', status: rec.status || 'draft', judge_on: rec.judge_on || 'enquiry_to_booking',
            email_type: rec.email_type || '', change_type: rec.change_type || '',
            start_date: rec.start_date || '', end_date: rec.end_date || '',
            websites: rec.websites || '', pages: rec.pages || '', except_pages: rec.except_pages || '',
            expectation: rec.expectation || '', control_index: rec.control_index || 0,
            arms, message: '',
        };
    }

    setAbDraft(field, value) {
        this.state.abDraft[field] = value;
        this.state.abDraft.message = '';
    }

    setAbArm(i, field, value) {
        this.state.abDraft.arms[i][field] = value;
        this.state.abDraft.message = '';
    }

    addAbArm() {
        this.state.abDraft.arms.push(this.newAbArm());
    }

    async saveAbDraft() {
        const d = this.state.abDraft;
        const name = (d.name || '').trim();
        const code = (d.code || '').trim();
        if (!name || name.length > 191) {
            d.message = 'Give the test a name (up to 191 characters).';
            return;
        }
        if (code && (!/^[a-z0-9-]+$/.test(code) || code.length > 64)) {
            d.message = 'The test code can only use lower-case letters, numbers and dashes (up to 64).';
            return;
        }
        const arms =d.arms.filter((a) => (a.code || '').trim() || (a.subject || '').trim() || (a.html || '').trim() || (a.campaign_ids || '').trim() || (a.ad_group_ids || '').trim() || (a.ad_ids || '').trim());
        const vals = {
            name: name,
            code: (d.code || '').trim() || false,
            tested: d.tested || 'copy',
            status: d.status || 'draft',
            judge_on: d.judge_on || 'enquiry_to_booking',
            email_type: d.email_type || false,
            change_type: d.change_type || false,
            start_date: d.start_date || false,
            end_date: d.end_date || false,
            websites: d.websites || '',
            pages: d.pages || '',
            except_pages: d.except_pages || '',
            expectation: d.expectation || '',
            control_index: Math.min(Number(d.control_index) || 0, Math.max(arms.length - 1, 0)),
            arms_json: JSON.stringify(arms),
            active: true,
        };
        try {
            if (d.id) {
                await this.orm.write('transporters.ab.test', [d.id], vals);
                this.state.abDraft = null;
                await this.loadSettingsLists();
                this.setFlash('settingsBanner', { type: 'ok', text: 'Test updated.' });
            } else {
                vals.active = true;
                await this.orm.create('transporters.ab.test', [vals]);
                this.state.abDraft = null;
                await this.loadSettingsLists();
                this.setFlash('settingsBanner', { type: 'ok', text: 'Test created.' });
            }
        } catch (err) {
            d.message = 'Could not save: ' + (err.message || err.data?.message || 'unknown error');
        }
    }

    abTypeLabel(v) {
        const map = { copy: 'Page copy or design', form: 'Quote form', ad: 'Advert', email: 'Customer email', other: 'Other' };
        return map[v] || 'Page copy or design';
    }

    abStatusLabel(v) {
        const map = { draft: 'Not started', running: 'Running', stopped: 'Stopped' };
        return map[v] || 'Not started';
    }

    abDates(t) {
        if (!t.start_date && !t.end_date) return '—';
        const start = t.start_date || '…';
        return t.end_date ? `${start} – ${t.end_date}` : `${start} – running`;
    }

    abArms(t) {
        let arms = [];
        try { arms = JSON.parse(t.arms_json || '[]'); } catch (e) { arms = []; }
        const control = Number(t.control_index) || 0;
        return arms.map((a, i) => ({ label: (a.code || '—') + (i === control ? ' (control)' : '') }));
    }

    resetPublicColours() {
        this.setTs('public_colour_background', '#ffffff');
        this.setTs('public_colour_text', '#111827');
        this.setTs('public_colour_titles', '#111827');
        this.setTs('public_colour_borders', '#e5e7eb');
        this.setTs('public_colour_buttons', '#2563eb');
    }

    toggleDisplayAdvanced() {
        this.state.displayAdvanced = !this.state.displayAdvanced;
    }

    async searchDefaultLocation() {
        const q = (this.state.ts.default_location_searchbox || '').trim();
        if (!q) return;
        try {
            const res = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(q));
            const hits = await res.json();
            if (!hits.length) {
                this.state.ts.message = 'No location found for that search.';
                return;
            }
            const [south, north, west, east] = hits[0].boundingbox.map(Number);
            const lat = Number(hits[0].lat), lon = Number(hits[0].lon);
            this.state.dispMapSrc = 'https://www.openstreetmap.org/export/embed.html?bbox=' +
                [west, south, east, north].join(',') + '&layer=mapnik&marker=' + lat + ',' + lon;
        } catch (err) {
            this.state.ts.message = 'Could not search the map right now.';
        }
    }

    pkHexToRgb(hex) {
        const h = hex.replace('#', '');
        return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }

    pkRgbToHex(rgb) {
        return '#' + rgb.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
    }

    pkRgbToHsv([r, g, b]) {
        r /= 255; g /= 255; b /= 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
        let h = 0;
        if (d) {
            if (max === r) h = 60 * (((g - b) / d) % 6);
            else if (max === g) h = 60 * ((b - r) / d + 2);
            else h = 60 * ((r - g) / d + 4);
        }
        if (h < 0) h += 360;
        return { h, s: max ? d / max : 0, v: max };
    }

    pkHsvToRgb({ h, s, v }) {
        const c = v * s, hp = (h % 360) / 60, x = c * (1 - Math.abs((hp % 2) - 1));
        let r1 = 0, g1 = 0, b1 = 0;
        if (hp < 1) [r1, g1, b1] = [c, x, 0];
        else if (hp < 2) [r1, g1, b1] = [x, c, 0];
        else if (hp < 3) [r1, g1, b1] = [0, c, x];
        else if (hp < 4) [r1, g1, b1] = [0, x, c];
        else if (hp < 5) [r1, g1, b1] = [x, 0, c];
        else [r1, g1, b1] = [c, 0, x];
        const m = v - c;
        return [(r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255];
    }

    // Keeps hue while a colour is grey (where hex alone loses it).
    pkHsv(field) {
        const hex = (this.state.ts[field] || '#000000').toLowerCase();
        this._pk = this._pk || {};
        const cur = this._pk[field];
        if (cur && this.pkRgbToHex(this.pkHsvToRgb(cur)) === hex) return cur;
        const hsv = this.pkRgbToHsv(this.pkHexToRgb(hex));
        this._pk[field] = hsv;
        return hsv;
    }

    pkSet(field, hsv) {
        this._pk = this._pk || {};
        this._pk[field] = hsv;
        this.setTs(field, this.pkRgbToHex(this.pkHsvToRgb(hsv)));
    }

    svDown(field, ev) {
        ev.preventDefault();
        const el = ev.currentTarget;
        const apply = (e) => {
            const r = el.getBoundingClientRect();
            const s = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
            const v = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height));
            this.pkSet(field, { h: this.pkHsv(field).h, s, v });
        };
        const stop = () => {
            window.removeEventListener('pointermove', apply);
            window.removeEventListener('pointerup', stop);
        };
        window.addEventListener('pointermove', apply);
        window.addEventListener('pointerup', stop);
        apply(ev);
    }

    hueDown(field, ev) {
        ev.preventDefault();
        const el = ev.currentTarget;
        const apply = (e) => {
            const r = el.getBoundingClientRect();
            const h = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * 360;
            const cur = this.pkHsv(field);
            this.pkSet(field, { h, s: cur.s, v: cur.v });
        };
        const stop = () => {
            window.removeEventListener('pointermove', apply);
            window.removeEventListener('pointerup', stop);
        };
        window.addEventListener('pointermove', apply);
        window.addEventListener('pointerup', stop);
        apply(ev);
    }

    hexChange(field, ev) {
        const m = /^#?([0-9a-f]{6})$/i.exec(ev.target.value.trim());
        if (!m) {
            ev.target.value = this.state.ts[field] || '';
            return;
        }
        const hex = '#' + m[1].toLowerCase();
        this._pk = this._pk || {};
        this._pk[field] = this.pkRgbToHsv(this.pkHexToRgb(hex));
        this.setTs(field, hex);
    }

    togglePk(field) {
        this.state.pkOpen = this.state.pkOpen === field ? null : field;
    }

    dispPreviewSrc() {
        const ts = this.state.ts;
        const q = new URLSearchParams({
            backgroundColour: ts.public_colour_background || '#ffffff',
            textColour: ts.public_colour_text || '#333333',
            colourPickers_titles: ts.public_colour_titles || '#ffffff',
            colourPickers_borders: ts.public_colour_borders || '#2780e3',
            colourPickers_buttons: ts.public_colour_buttons || '#2780e3',
        });
        return '/settings/public-display-colours?' + q.toString();
    }

    showDisplayPreview() {
        this.state.displayPreviewFull = !this.state.displayPreviewFull;
    }

    async sendTestEmail() {
        const ts = this.state.ts;
        if (!ts.test_recipient) {
            ts.message = 'Enter an address in "Send test to" first.';
            return;
        }
        ts.message = 'Sending test email...';
        try {
            const ids = await this.orm.create('mail.mail', [{
                subject: 'Transporters test email',
                body_html: '<p>This is a test email from Transporters.</p>',
                email_to: ts.test_recipient,
                auto_delete: false,
            }]);
            await this.orm.call('mail.mail', 'send', [ids]);
            ts.message = 'Test email sent to ' + ts.test_recipient + '.';
        } catch (err) {
            ts.message = 'Could not send test email: ' + (err.message || err.data?.message || 'unknown error');
        }
    }

    async addSettingsListItem(model, vals) {
        await this.orm.create(model, [vals]);
        await this.loadSettingsLists();
    }

    async updateSettingsListItem(model, id, field, value) {
        await this.orm.write(model, [id], { [field]: value });
        await this.loadSettingsLists();
    }

    async deleteSettingsListItem(model, id) {
        if (!window.confirm('Are you sure?')) return;
        await this.orm.unlink(model, [id]);
        await this.loadSettingsLists();
        const names = { 'transporters.cancel.reason': 'Cancelled Reason', 'transporters.company.profile': 'Company Profile', 'transporters.ab.test': 'A/B Test' };
        this.setFlash('settingsBanner', { type: 'ok', text: (names[model] || 'Item') + ' deleted!' });
    }

    onCompanyNameInput(ev) {
        this.state.company.name = ev.target.value;
        this.state.company.dirty = true;
    }

    onCompanyCountryChange(ev) {
        this.state.company.country_id = ev.target.value ? parseInt(ev.target.value, 10) : false;
        this.state.company.dirty = true;
    }

    onCompanyLogoChange(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            const base64 = String(reader.result).split(',')[1] || '';
            this.state.company.logo = base64;
            this.state.company.dirty = true;
        };
        reader.readAsDataURL(file);
    }

    async saveCompany() {
        const c = this.state.company;
        if (!c.dirty) return;
        if (!c.id || !c.name.trim()) {
            c.message = 'Company name is required.';
            return;
        }
        c.saving = true;
        c.message = '';
        try {
            const vals = { name: c.name.trim(), country_id: c.country_id || false, logo: c.logo || false };
            await this.orm.write('res.company', [c.id], vals);
            c.dirty = false;
            c.message = 'Saved.';
        } catch (err) {
            c.message = 'Could not save: ' + (err.message || err.data?.message || 'unknown error');
        } finally {
            c.saving = false;
        }
    }

    onSidebarTopClick(item) {
        if (item.children) {
            // Accordion: only one group open at a time, matching the
            // reference app — opening a new one closes whichever was open.
            const wasOpen = this.isGroupExpanded(item.key);
            this.state.expandedGroups = {};
            if (!wasOpen) this.state.expandedGroups[item.key] = true;
            return;
        }
        this.state.expandedGroups = {};
        this.setPage(item.key);
    }

    isGroupExpanded(key) { return !!this.state.expandedGroups[key]; }
    get anyGroupExpanded() { return Object.values(this.state.expandedGroups).some(Boolean); }

    isTopActive(item) {
        if (item.children) return this.isGroupExpanded(item.key);
        return this.state.activePage === item.key && !this.anyGroupExpanded;
    }

    async onSidebarLeafClick(leaf) {
        if (leaf.target) {
            await this.setPage(leaf.target);
        } else if (leaf.action === 'new_order') {
            await this.goToNewOrder();
        } else if (leaf.action === 'new_customer') {
            this.openNewCustomerPage();
        } else if (leaf.action === 'new_driver') {
            this.openAddDriver();
        } else {
            this.state.placeholderLabel = leaf.label;
            this.state.activePage = 'placeholder';
        }
    }

    async loadPage(key) {
        if (key === 'customer_new') {
            if (!this.state.staffOptionsRows || !this.state.staffOptionsRows.length) await this.fetchCustomers();
            return;
        }
        if (key === 'orders') return this.fetchOrders();
        if (key === 'repeats') return;
        if (key === 'followups') return this.fetchFollowups();
        if (key === 'report_summary') return this.fetchReportSummary();
        if (key === 'report_margin') return this.fetchReportMargin();
        if (key === 'report_customers') return this.fetchReportMargin();
        if (key === 'report_conversion') return this.fetchReportConversion();
        if (key === 'report_volume') return this.fetchReportVolume();
        if (key === 'report_pipeline') return this.fetchReportPipeline();
        if (key === 'report_graphs') return this.fetchReportGraphs();
        if (key === 'report_regional') return this.fetchReportRegional();
        if (key === 'report_traffic') return this.fetchReportTraffic();
        if (key === 'report_scorecard') return this.fetchReportScorecard();
        if (key === 'report_coverage') return this.fetchReportCoverage();
        if (key === 'report_allocation') return this.fetchReportAllocation();
        if (key === 'report_change_requests') return this.fetchReportChangeRequests();
        if (key === 'report_audit_trail') return this.fetchReportAuditTrail();
        if (key === 'report_feedback') return this.fetchReportFeedback();
        if (key === 'report_emails') return this.fetchReportEmails();
        if (key === 'report_email_delivery') return this.fetchReportEmailDelivery();
        if (key === 'report_driver_invoices_not_received') return this.fetchReportDriverInvoicesNotReceived();
        if (key === 'report_invoice_exports') return this.fetchReportInvoiceExports();
        if (key === 'report_order_exports') return this.fetchReportOrderExports();
        if (key === 'report_regional_insights') return this.fetchReportRegionalInsights();
        if (key === 'report_lead_source') return this.fetchReportLeadSource();
        if (key === 'order_new') {
            if (!this.state.vehiclesRows.length) await this.fetchVehicles();
            if (!this.state.driversRows.length) await this.fetchDrivers();
            return;
        }
        if (key === 'customers') return this.fetchCustomers();
        if (key === 'drivers') return this.fetchDrivers();
        if (key === 'transport') {
            await this.fetchVehicleTypes();
            return this.fetchVehicles();
        }
        if (key === 'daily_jobsheet') return this.fetchJobSheetDrivers();
        if (key === 'vehicle_checks') return this.fetchVehicleChecks();
        if (key === 'vehicle_checks_review') return;
        if (key === 'aged_debtors') return this.fetchAgedDebtors();
        if (key === 'outstanding_payments') return this.fetchOutstandingPayments();
        if (key === 'non_invoiced') return this.fetchNonInvoiced();
        if (key === 'invoices') return this.fetchInvoices();
        if (key === 'payments') return this.fetchPayments();
        if (key === 'driver_invoices') return this.fetchDriverInvoices();
        if (key === 'accounting_exports') return this.fetchAccountingExports();
        if (key === 'view_on_map') return this.fetchViewOnMap();
        if (key === 'transport_list') return this.fetchViewList();
        if (key === 'job_calendar') return this.fetchJobCalendar();
        if (key === 'scheduler') return this.fetchScheduler();
        if (key === 'ops_dashboard') return this.fetchOpsDashboard();
        if (key === 'finance') return this.fetchFinance();
        if (key === 'dashboard') {
            await this.fetchDashboard();
            return this.fetchDashboardTable();
        }
    }

    async reloadCurrentPage() {
        await this.loadPage(this.state.activePage);
    }

    get userName() { return this.user.name || ''; }
    get userInitial() { return (this.user.name || '?').charAt(0).toUpperCase(); }
    get currencySymbolDisplay() { return this.state.currencySymbol || '₹'; }

    openProfileEdit(p) {
        this.state.profileAdd = {
            id: p.id, name: p.name || '', website_domains: p.website_domains || '', logo: false,
            logoPreview: p.logo ? 'data:image/png;base64,' + p.logo : null, logoName: null,
            address: p.address || '', phone: p.phone || '', sender_name: p.sender_name || '',
            sender_address: p.sender_address || '', custom_css: p.custom_css || '', colour: p.colour || '#f08a24',
        };
        const hsv = this.hexToHsv(this.state.profileAdd.colour);
        const cp = this.state.colourPick;
        cp.h = hsv.h; cp.s = hsv.s; cp.v = hsv.v; cp.open = false;
    }

    openProfileAdd() {
        this.state.profileAdd = { name: '', website_domains: '', logo: false, address: '', phone: '', sender_name: '', sender_address: '', custom_css: '', colour: '#f08a24' };
    }

    closeProfileAdd(ev) {
        if (ev) ev.preventDefault();
        this.state.profileAdd = null;
    }

    setProfileAddField(field, value) {
        if (this.state.profileAdd) this.state.profileAdd[field] = value;
    }

    togglePickColour() {
        const cp = this.state.colourPick;
        if (!cp.open) {
            const hsv = this.hexToHsv((this.state.profileAdd && this.state.profileAdd.colour) || '#f08a24');
            cp.h = hsv.h; cp.s = hsv.s; cp.v = hsv.v;
        }
        cp.open = !cp.open;
    }

    syncPickedColour() {
        const cp = this.state.colourPick;
        this.setProfileAddField('colour', this.hsvToHex(cp.h, cp.s, cp.v));
    }

    setColourHex(value) {
        const v = (value || '').trim();
        if (!/^#[0-9a-fA-F]{6}$/.test(v)) return;
        const hsv = this.hexToHsv(v);
        const cp = this.state.colourPick;
        cp.h = hsv.h; cp.s = hsv.s; cp.v = hsv.v;
        this.setProfileAddField('colour', v.toLowerCase());
    }

    dragColour(kind, ev) {
        ev.preventDefault();
        const el = ev.currentTarget;
        const clamp = (n) => Math.min(1, Math.max(0, n));
        const move = (e) => {
            const r = el.getBoundingClientRect();
            const x = clamp((e.clientX - r.left) / r.width);
            const y = clamp((e.clientY - r.top) / r.height);
            const cp = this.state.colourPick;
            if (kind === 'sv') { cp.s = x; cp.v = 1 - y; } else { cp.h = (1 - y) * 360; }
            this.syncPickedColour();
        };
        move(ev);
        const up = () => {
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', up);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
    }

    hsvToHex(h, s, v) {
        const f = (n) => {
            const k = (n + h / 60) % 6;
            const c = v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
            return Math.round(c * 255).toString(16).padStart(2, '0');
        };
        return '#' + f(5) + f(3) + f(1);
    }

    hexToHsv(hex) {
        const m = /^#?([0-9a-fA-F]{6})$/.exec(hex || '');
        if (!m) return { h: 28, s: 0.9, v: 0.94 };
        const n = parseInt(m[1], 16);
        const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
        let h = 0;
        if (d) {
            if (max === r) h = 60 * (((g - b) / d) % 6);
            else if (max === g) h = 60 * ((b - r) / d + 2);
            else h = 60 * ((r - g) / d + 4);
        }
        if (h < 0) h += 360;
        return { h, s: max ? d / max : 0, v: max };
    }

    setProfileLogo(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file || !this.state.profileAdd) return;
        const reader = new FileReader();
        reader.onload = () => {
            const s = String(reader.result || '');
            this.state.profileAdd.logo = s.slice(s.indexOf(',') + 1);
            this.state.profileAdd.logoPreview = s;
            this.state.profileAdd.logoName = file.name;
        };
        reader.readAsDataURL(file);
    }

    async submitProfileAdd() {
        const a = this.state.profileAdd;
        if (!a) return;
        if (!(a.name || '').trim()) {
            this.setFlash('settingsBanner', { type: 'err', text: 'Profile Name is required.' });
            return;
        }
        const vals = { name: a.name.trim(), website_domains: a.website_domains || false, address: a.address || false, phone: a.phone || false, sender_name: a.sender_name || false, sender_address: a.sender_address || false, custom_css: a.custom_css || false, colour: a.colour || false, logo: a.logo || false };
        if (!a.logo) delete vals.logo;
        if (a.id) {
            await this.orm.write('transporters.company.profile', [a.id], vals);
        } else {
            await this.orm.create('transporters.company.profile', [vals]);
        }
        this.state.profileAdd = null;
        await this.loadSettingsLists();
        this.setFlash('settingsBanner', { type: 'ok', text: a.id ? 'Profile Updated!' : 'Profile Added!' });
    }

    setCpQuery(ev) {
        this.state.cpQuery = ev.target.value;
    }

    cpFiltered() {
        const q = (this.state.cpQuery || '').trim().toLowerCase();
        const list = this.state.companyProfiles || [];
        if (!q) return list;
        return list.filter((p) => [p.name, p.email, p.phone, p.address].some((v) => (v || '').toLowerCase().includes(q)));
    }

    goToAppsHome() {
        // Open Odoo's own Home Menu (the same page the navbar grid button opens elsewhere).
        // Odoo's navbar is hidden while this shell is mounted, so show it for the moment the menu is open.
        const toggle = document.querySelector('.o_navbar_apps_menu button.dropdown-toggle, .o_navbar_apps_menu > button');
        if (!toggle) {
            window.location.href = '/web';
            return;
        }
        document.body.classList.add('tp_nav_peek');
        toggle.click();
        let seen = false;
        let tries = 0;
        const timer = setInterval(() => {
            // Odoo marks the open state on the apps dropdown container itself.
            const dropdown = document.querySelector('.o_navbar_apps_menu');
            const open = !!(dropdown && dropdown.classList.contains('show'));
            if (open) seen = true;
            tries += 1;
            if ((seen && !open) || (!seen && tries > 10)) {
                clearInterval(timer);
                document.body.classList.remove('tp_nav_peek');
            }
        }, 300);
    }

    // ── Record dialogs (reuse native Odoo forms) ────────────────────
    async openRecordDialog(resModel, resId) {
        if (resModel === 'transporters.order' && resId) {
            const row = this.state.ordersRows.find((r) => r.id === resId);
            if (row && !row.is_opened) {
                row.is_opened = true;
                this.orm.write('transporters.order', [resId], { is_opened: true });
            }
        }
        await this.action.doAction(
            {
                type: "ir.actions.act_window",
                res_model: resModel,
                views: [[false, "form"]],
                target: "new",
                res_id: resId || false,
            },
            { onClose: () => this.reloadCurrentPage() }
        );
    }

    onQuickAdd() {
        if (this.state.activePage === 'transport') {
            this.openAddVehicle();
            return;
        }
        const map = {
            orders: 'transporters.order',
            order_new: 'transporters.order',
            customers: 'res.partner',
            drivers: 'transporters.driver',
            transport: 'transporters.vehicle',
        };
        const model = map[this.state.activePage] || 'transporters.order';
        if (model === 'transporters.order') {
            this.goToNewOrder();
            return;
        }
        if (model === 'res.partner') {
            this.openNewCustomerPage();
            return;
        }
        this.openRecordDialog(model, false);
    }

    // ── Dashboard ────────────────────────────────────────────────
    get tileOrder() { return TILE_ORDER; }
    tileIcon(key) { return TILE_ICONS[key] || 'cart'; }

    async fetchDashboard() {
        const result = await this.orm.call("transporters.dashboard", "get_dashboard_data", []);
        this.state.tiles = result.tiles;
        this.state.currencySymbol = result.currency_symbol;
    }

    async fetchDashboardTable() {
        const result = await this.orm.call("transporters.dashboard", "get_tile_orders", [this.state.activeTile, this.state.activeScope]);
        this.state.tableTitle = result.title;
        this.state.tableRows = result.rows;
    }

    async onTileClick(key) {
        if (this.state.activeTile === key) {
            this.state.activeScope = this.state.activeScope === 'all' ? 'me' : 'all';
        } else {
            this.state.activeTile = key;
            this.state.activeScope = 'all';
        }
        this.state.dashPage = 1;
        await this.fetchDashboardTable();
    }

    onDashSearchInput(ev) { this.state.dashSearch = ev.target.value; this.state.dashPage = 1; }
    onDashPageSize(ev) { this.state.dashPageSize = parseInt(ev.target.value, 10) || 10; this.state.dashPage = 1; }
    onDashPrevPage() { this.state.dashPage = Math.max(1, this.state.dashPage - 1); }
    onDashNextPage() { this.state.dashPage = Math.min(this.dashTotalPages, this.state.dashPage + 1); }

    get filteredDashRowsAll() {
        const kw = (this.state.dashSearch || '').toLowerCase().trim();
        let rows = this.state.tableRows;
        if (kw) {
            rows = rows.filter((r) =>
                (r.order || '').toLowerCase().includes(kw) ||
                (r.customer || '').toLowerCase().includes(kw) ||
                (r.vehicle || '').toLowerCase().includes(kw) ||
                (r.driver || '').toLowerCase().includes(kw)
            );
        }
        return rows;
    }

    get dashTotal() { return this.filteredDashRowsAll.length; }
    get dashTotalPages() { return Math.max(1, Math.ceil(this.dashTotal / this.state.dashPageSize)); }
    get dashFromRecord() { return this.dashTotal ? (this.state.dashPage - 1) * this.state.dashPageSize + 1 : 0; }
    get dashToRecord() { return Math.min(this.state.dashPage * this.state.dashPageSize, this.dashTotal); }

    get filteredDashRows() {
        const start = (this.state.dashPage - 1) * this.state.dashPageSize;
        return this.filteredDashRowsAll.slice(start, start + this.state.dashPageSize);
    }

    openOrderFromDash(id) { this.openRecordDialog('transporters.order', id); }

    // ── Orders page ──────────────────────────────────────────────
    get orderStatusTabs() { return ORDER_STATUS_TABS; }
    get stageDefs() { return STAGE_DEFS; }

    async fetchOrders() {
        const domain = this.state.ordersStatus === 'all' ? [] : [['state', '=', this.state.ordersStatus]];
        const rows = await this.orm.searchRead(
            'transporters.order', domain,
            ['name', 'customer_id', 'travel_date', 'travel_time', 'pickup_location', 'drop_location', 'cargo',
             'vehicle_id', 'driver_id', 'user_id', 'amount_total', 'state', 'payment_state', 'stage',
             'is_opened', 'write_date'],
            { order: 'id desc', limit: 200 }
        );
        this.state.ordersRows = rows;
        this.state.ordersSelected = {};
    }

    async setOrdersStatus(key) {
        this.state.ordersStatus = key;
        this.state.ordersPage = 1;
        await this.fetchOrders();
    }

    setOrdersViewMode(mode) { this.state.ordersViewMode = mode; }
    toggleOrdersAdvancedSearch() { this.state.ordersAdvancedSearchOpen = !this.state.ordersAdvancedSearchOpen; }

    onOrdersSearchInput(ev) {
        this.state.ordersSearch = ev.target.value;
        this.state.ordersPage = 1;
    }

    // ── Orders list: sorting ─────────────────────────────────────
    onOrdersSortClick(field) {
        if (this.state.ordersSortField === field) {
            this.state.ordersSortDir = this.state.ordersSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            this.state.ordersSortField = field;
            this.state.ordersSortDir = 'asc';
        }
    }

    sortIconClass(field) {
        return this.state.ordersSortField === field ? 'tp_sort_icon tp_sort_icon_active' : 'tp_sort_icon';
    }

    get sortedOrdersRows() {
        const field = this.state.ordersSortField;
        const dir = this.state.ordersSortDir === 'asc' ? 1 : -1;
        const rows = [...this.filteredOrdersRows];
        rows.sort((a, b) => {
            let va, vb;
            if (field === 'customer') {
                va = this.m2oName(a.customer_id); vb = this.m2oName(b.customer_id);
            } else if (field === 'travel_date') {
                va = a.travel_date || ''; vb = b.travel_date || '';
            } else if (field === 'amount_total') {
                va = a.amount_total || 0; vb = b.amount_total || 0;
            } else {
                va = a.id; vb = b.id;
            }
            if (va < vb) return -1 * dir;
            if (va > vb) return 1 * dir;
            return 0;
        });
        return rows;
    }

    // ── Orders list: pagination ─────────────────────────────────
    onOrdersPageSize(ev) { this.state.ordersPageSize = parseInt(ev.target.value, 10) || 10; this.state.ordersPage = 1; }
    onOrdersPrevPage() { this.state.ordersPage = Math.max(1, this.state.ordersPage - 1); }
    onOrdersNextPage() { this.state.ordersPage = Math.min(this.ordersTotalPages, this.state.ordersPage + 1); }
    goToOrdersPage(page) { this.state.ordersPage = page; }

    get ordersTotal() { return this.sortedOrdersRows.length; }
    get ordersAllTotal() { return this.state.ordersRows.length; }
    get ordersTotalPages() { return Math.max(1, Math.ceil(this.ordersTotal / this.state.ordersPageSize)); }
    get ordersFromRecord() { return this.ordersTotal ? (this.state.ordersPage - 1) * this.state.ordersPageSize + 1 : 0; }
    get ordersToRecord() { return Math.min(this.state.ordersPage * this.state.ordersPageSize, this.ordersTotal); }

    get ordersPageNumbers() {
        const total = this.ordersTotalPages;
        const nums = [];
        for (let i = 1; i <= total; i++) nums.push(i);
        return nums;
    }

    get pagedOrdersRows() {
        const start = (this.state.ordersPage - 1) * this.state.ordersPageSize;
        return this.sortedOrdersRows.slice(start, start + this.state.ordersPageSize);
    }

    // ── Orders list: row selection + bulk actions ────────────────
    isOrderSelected(id) { return !!this.state.ordersSelected[id]; }

    toggleOrderSelected(id, ev) {
        ev.stopPropagation();
        const sel = { ...this.state.ordersSelected };
        if (sel[id]) delete sel[id]; else sel[id] = true;
        this.state.ordersSelected = sel;
    }

    selectAllOrdersOnPage() {
        const sel = { ...this.state.ordersSelected };
        this.pagedOrdersRows.forEach((r) => { sel[r.id] = true; });
        this.state.ordersSelected = sel;
    }

    selectNoneOrders() { this.state.ordersSelected = {}; }

    get selectedOrderIds() { return Object.keys(this.state.ordersSelected).filter((k) => this.state.ordersSelected[k]).map((k) => parseInt(k, 10)); }

    onOrdersBulkActionChange(ev) { this.state.ordersBulkAction = ev.target.value; }

    async onOrdersBulkGo() {
        const ids = this.selectedOrderIds;
        if (!ids.length || !this.state.ordersBulkAction) return;
        const target = this.state.ordersBulkAction;
        const LABELS = { cancelled: 'Cancel', unconfirmed: 'Reserved', confirmed: 'Confirmed', completed: 'Completed' };
        if (!LABELS[target]) return;
        if (!window.confirm(`Set ${ids.length} selected order(s) to ${LABELS[target]}?`)) return;
        await this.orm.write('transporters.order', ids, { state: target });
        this.state.ordersSelected = {};
        this.state.ordersBulkAction = '';
        await this.fetchOrders();
    }

    // ── Orders list: row actions ──────────────────────────────────
    onEditOrderRow(id, ev) {
        ev.stopPropagation();
        this.openRecordDialog('transporters.order', id);
    }

    async onDeleteOrderRow(id, ev) {
        ev.stopPropagation();
        if (!window.confirm('Delete this order?')) return;
        await this.orm.unlink('transporters.order', [id]);
        await this.fetchOrders();
    }

    // ── Orders list: cell composition ─────────────────────────────
    cargoLabel(row) { return row.cargo || 'N/A'; }

    staffLabel(row) { return this.m2oName(row.driver_id) || 'Unassigned'; }

    valueLabel(row) {
        return row.amount_total > 0
            ? `${this.currencySymbolDisplay}${this.formatAmount(row.amount_total)}`
            : 'Pending';
    }

    openedLabel(row) { return row.is_opened ? 'Opened' : 'Unopened'; }

    get kanbanColumns() {
        const kw = (this.state.ordersSearch || '').toLowerCase().trim();
        let rows = this.state.ordersRows;
        if (kw) {
            rows = rows.filter((r) =>
                (r.name || '').toLowerCase().includes(kw) ||
                (this.m2oName(r.customer_id) || '').toLowerCase().includes(kw) ||
                (r.pickup_location || '').toLowerCase().includes(kw)
            );
        }
        return STAGE_DEFS.map((def) => {
            const orders = rows.filter((r) => (r.stage || 'enquiry') === def.key);
            const total = orders.reduce((sum, r) => sum + (r.amount_total || 0), 0);
            const weighted = total * (def.probability / 100);
            return { ...def, orders, count: orders.length, total, weighted };
        });
    }

    // Pipeline popup (Orders > Pipeline): live values per stage, configured probabilities, and totals.
    get pipelineSummary() {
        const cols = this.kanbanColumns;
        const byKey = (k) => cols.find((c) => c.key === k) || { count: 0, total: 0 };
        const open = cols.filter((c) => c.key !== 'won' && c.key !== 'lost');
        const openTotal = open.reduce((s, c) => s + c.total, 0);
        const expectedWon = open.reduce((s, c) => s + c.weighted, 0);
        const won = byKey('won').count;
        const lost = byKey('lost').count;
        const winRate = won + lost ? (won / (won + lost)) * 100 : 0;
        let cumTotal = 0;
        let cumWeighted = 0;
        const rows = cols.map((c) => {
            cumTotal += c.total;
            cumWeighted += c.weighted;
            return { key: c.key, label: c.label, count: c.count, total: c.total, cumTotal, prob: c.probability, cumWeighted };
        });
        const totalCount = cols.reduce((s, c) => s + c.count, 0);
        return { rows, openTotal, expectedWon, won, lost, totalCount, winRate: winRate.toFixed(1) };
    }

    openPipelineModal() { this.state.pipeModalOpen = true; }
    closePipelineModal() { this.state.pipeModalOpen = false; }

    // The popup's "Full pipeline report" link opens the stage board (Kanban view).
    pipelineFullReport() {
        this.state.pipeModalOpen = false;
        this.setOrdersViewMode('kanban');
    }

    vehicleLabel(row) {
        return this.m2oName(row.vehicle_id);
    }

    daysInStage(row) {
        if (!row.write_date) return '';
        const updated = new Date(row.write_date.replace(' ', 'T') + 'Z');
        const diffMs = Date.now() - updated.getTime();
        const days = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
        return days + 'd in stage';
    }

    formatTravelDate(row) {
        if (!row.travel_date) return '';
        const d = new Date(row.travel_date + 'T00:00:00');
        const label = d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' });
        return row.travel_time ? `${label}, ${row.travel_time}` : label;
    }

    get filteredOrdersRows() {
        const kw = (this.state.ordersSearch || '').toLowerCase().trim();
        const a = this.state.ordersAdv;
        let rows = this.state.ordersRows;
        if (kw) {
            rows = rows.filter((r) =>
                (r.name || '').toLowerCase().includes(kw) ||
                (this.m2oName(r.customer_id) || '').toLowerCase().includes(kw) ||
                (this.m2oName(r.vehicle_id) || '').toLowerCase().includes(kw) ||
                (this.m2oName(r.driver_id) || '').toLowerCase().includes(kw)
            );
        }
        // Only options that have matching data in this module filter the list; the rest are shown but ignored.
        const stateOpts = a.orderStatus.filter((v) => ['quote', 'unconfirmed', 'confirmed', 'completed', 'cancelled'].includes(v));
        if (stateOpts.length) rows = rows.filter((r) => stateOpts.includes(r.state));
        if (a.salesStatus.length) rows = rows.filter((r) => a.salesStatus.includes(r.stage));
        const payOpts = a.paymentStatus.filter((v) => ['not_paid', 'partial', 'paid'].includes(v));
        if (payOpts.length) rows = rows.filter((r) => payOpts.includes(r.payment_state));
        const startIso = this.dmyToIso(a.startDate);
        const endIso = this.dmyToIso(a.endDate);
        if (startIso) rows = rows.filter((r) => (r.travel_date || '') >= startIso);
        if (endIso) rows = rows.filter((r) => (r.travel_date || '') <= endIso);
        if (a.salesperson.length) rows = rows.filter((r) => a.salesperson.includes(this.m2oName(r.user_id) || 'Unassigned'));
        const driverOpts = a.driverAssigned.filter((v) => ['not_assigned', 'assigned'].includes(v));
        if (driverOpts.length === 1) {
            rows = driverOpts[0] === 'assigned' ? rows.filter((r) => !!r.driver_id) : rows.filter((r) => !r.driver_id);
        }
        if (a.customer) {
            const c = a.customer.toLowerCase().trim();
            rows = rows.filter((r) => (this.m2oName(r.customer_id) || '').toLowerCase().includes(c));
        }
        return rows;
    }

    get quickDateOptions() {
        return ['Today', 'Yesterday', 'Tomorrow', 'Past 7 Days', 'Past 14 Days', 'Past 30 Days',
            'Next 7 days', 'Next 3 days', 'Next 14 days', 'Next 30 Days', 'Last Month (Nov)',
            'This Month (Dec)', 'Next Month (Jan)', 'This Year (2026)', 'Past 3 Months', 'Past 6 Months',
            'Past 1 Year', 'Next 3 Months', 'Next 6 Months', 'Next 1 Year', 'Custom range'];
    }

    get ordersSalespeople() {
        const names = new Set();
        (this.state.ordersRows || []).forEach((r) => { const n = this.m2oName(r.user_id); if (n) names.add(n); });
        return [...names].sort();
    }

    // Favourite searches (Orders): the star asks for a name and keeps it as a chip, as on View List.
    addOrdersFav() {
        const name = window.prompt('Pease enter name of favourite searches');
        if (!name || !name.trim()) return;
        this.state.ordersFavs = [...this.state.ordersFavs, name.trim()];
        window.alert('Saved');
    }

    removeOrdersFav(i) {
        this.state.ordersFavs = this.state.ordersFavs.filter((_, j) => j !== i);
    }

    setOrdersAdv(key, value) {
        this.state.ordersAdv[key] = value;
        this.state.ordersPage = 1;
    }

    onOrdersAdvValue(key, ev) { this.setOrdersAdv(key, ev.target.value); }

    openOrdersAdvDate(ev) {
        // Open the browser's calendar as soon as the date field is clicked
        try { if (ev.target.showPicker) ev.target.showPicker(); } catch (e) { /* not allowed in this browser state */ }
    }

    onOrdersAdvMulti(key, ev) {
        this.setOrdersAdv(key, [...ev.target.selectedOptions].map((o) => o.value).filter(Boolean));
    }

    clearOrdersAdv() {
        this.state.ordersAdv = {
            quickDate: '', startDate: '', endDate: '', dateType: 'travel_date',
            orderStatus: [], salesStatus: [], paymentStatus: [], driverAssigned: [],
            salesperson: [], tagsMode: 'any', tags: '', customer: '', instantPriced: '',
        };
        this.state.ordersPage = 1;
    }

    // ── Reports > Margin & Profitability: revenue, cost and margin grouped by a chosen field ──
    async fetchReportMargin() {
        const orders = await this.orm.searchRead('transporters.order', [],
            ['name', 'customer_id', 'user_id', 'create_date', 'enquiry_source', 'amount_total', 'leg_ids', 'pickup_location', 'write_date', 'state'], { limit: 5000 });
        const ids = orders.reduce((acc, o) => acc.concat(o.leg_ids || []), []);
        const legs = ids.length ? await this.orm.searchRead('transporters.order.leg', [['id', 'in', ids]], ['order_id', 'vehicle_type', 'driver_id'], { limit: 10000 }) : [];
        const info = {};
        legs.forEach((l) => {
            if (!l.order_id) return;
            const k = l.order_id[0];
            info[k] = info[k] || { vehicle: '', driver: '' };
            if (!info[k].vehicle && l.vehicle_type) info[k].vehicle = l.vehicle_type;
            if (!info[k].driver && l.driver_id) info[k].driver = l.driver_id[1];
        });
        this.state.marginOrders = orders.map((o) => ({
            ...o,
            created: o.create_date ? new Date(o.create_date.replace(' ', 'T') + 'Z') : null,
            updated: o.write_date ? new Date(o.write_date.replace(' ', 'T') + 'Z') : null,
            vehicle: (info[o.id] || {}).vehicle || '',
            driver: (info[o.id] || {}).driver || '',
        }));
        if (!this.state.marginFrom) {
            const now = new Date();
            const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
            this.state.marginFrom = this.isoDay(from);
            this.state.marginTo = this.isoDay(now);
        }
    }

    // ── Reports > Traffic Source: enquiries grouped by where they came from (enquiry source) ──
    // Cost is not recorded on orders yet, so cost is 0 and margin equals revenue, as on Margin & Profitability.
    async fetchReportTraffic() {
        const orders = await this.orm.searchRead('transporters.order', [],
            ['name', 'state', 'create_date', 'amount_total', 'enquiry_source', 'pickup_location'], { limit: 5000 });
        this.state.tOrders = orders.map((o) => ({
            id: o.id, status: o.state, source: o.enquiry_source || '', amount: o.amount_total || 0, pickup: o.pickup_location || '',
            created: o.create_date ? new Date(o.create_date.replace(' ', 'T') + 'Z') : null,
        }));
        if (!this.state.tFilter) {
            const n = new Date();
            this.state.tFilter = { from: this.isoDay(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 29)), to: this.isoDay(n), search: '', entries: 10, page: 1, groupBy: 'source', booked: 'any', preset: 'last30' };
        }
    }

    setTFilter(key, val) {
        const next = { ...this.state.tFilter, [key]: val };
        if (key !== 'page') next.page = 1;
        this.state.tFilter = next;
    }
    setTSearch(ev) { this.setTFilter('search', ev.target.value); }
    setTEntries(ev) { this.setTFilter('entries', parseInt(ev.target.value, 10) || 10); }

    // ── Reports > Driver Scorecard. Layout follows the real page; figures stay at zero until quote and allocation data is recorded. ──
    async fetchReportScorecard() {
        const drivers = await this.orm.searchRead('transporters.driver', [], ['name'], { limit: 500 });
        this.state.scDrivers = drivers.map((d) => d.name).filter(Boolean);
        if (!this.state.scFilter) {
            const n = new Date();
            this.state.scFilter = { from: this.isoDay(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 29)), to: this.isoDay(n), preset: 'last30',
                driver: '', vehicle: '', pickup: '', booked: 'any', priced: 'any', search: '', entries: 10, page: 1 };
        }
    }
    setScFilter(key, val) { this.state.scFilter = { ...this.state.scFilter, [key]: val, ...(key === 'page' ? {} : { page: 1 }) }; }
    setScSearch(ev) { this.setScFilter('search', ev.target.value); }
    setScEntries(ev) { this.setScFilter('entries', parseInt(ev.target.value, 10) || 10); }
    // Multi-select fields (Driver, Vehicle Type): chips show the picks, the list ticks them. Only one list is open at a time.
    get scMultiFields() {
        const f = this.state.scFilter;
        const q = (this.state.scOpen && this.state.scQuery ? this.state.scQuery : '').toLowerCase();
        const match = (list) => list.filter((x) => !q || String(x).toLowerCase().includes(q));
        const drivers = this.state.scDrivers || [];
        const vehicles = this.scVehicleOptions;
        return [
            { key: 'driver', label: 'Driver', sel: f.drivers || [], items: match(drivers) },
            { key: 'vehicle', label: 'Vehicle Type', sel: f.vehicles || [], items: match(vehicles) },
        ];
    }
    toggleScMulti(key) {
        this.state.scQuery = '';
        this.state.scOpen = this.state.scOpen === key ? null : key;
    }
    closeScMulti() { if (this.state.scOpen) this.state.scOpen = null; }
    setScQuery(ev) { this.state.scQuery = ev.target.value; }
    scToggleItem(key, item) {
        const field = key === 'driver' ? 'drivers' : 'vehicles';
        const cur = this.state.scFilter[field] || [];
        this.setScFilter(field, cur.includes(item) ? cur.filter((x) => x !== item) : [...cur, item]);
    }
    scClearField(key) { this.setScFilter(key === 'driver' ? 'drivers' : 'vehicles', []); }

    // ── Reports > Driver Coverage. Layout follows the real page; areas and drivers fill in once locations and allocations are recorded. ──
    fetchReportCoverage() {
        if (!this.state.cvFilter) {
            const n = new Date();
            this.state.cvFilter = { from: this.isoDay(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 89)), to: this.isoDay(n),
                vehicles: [], thin: '2', cred: 'alloc', entries: 10, search: '', page: 1 };
            this.state.cvOpen = null;
            this.state.cvQuery = '';
        }
    }
    setCvFilter(key, val) { this.state.cvFilter = { ...this.state.cvFilter, [key]: val, ...(key === 'page' ? {} : { page: 1 }) }; }
    setCvSearch(ev) { this.setCvFilter('search', ev.target.value); }
    setCvEntries(ev) { this.setCvFilter('entries', parseInt(ev.target.value, 10) || 10); }
    get cvRangeText() {
        const f = this.state.cvFilter || {};
        const fmt = (s) => {
            const [y, m, d] = String(s || '').split('-').map(Number);
            return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        };
        return `${fmt(f.from)} — ${fmt(f.to)}`;
    }
    get cvVehicleItems() {
        const q = (this.state.cvOpen === 'vehicle' && this.state.cvQuery ? this.state.cvQuery : '').toLowerCase();
        return this.scVehicleOptions.filter((x) => !q || x.toLowerCase().includes(q));
    }
    toggleCvVehicle() {
        this.state.cvPicker = null;
        this.state.cvQuery = '';
        this.state.cvOpen = this.state.cvOpen === 'vehicle' ? null : 'vehicle';
    }
    closeCvMulti() { if (this.state.cvOpen) this.state.cvOpen = null; }
    setCvQuery(ev) { this.state.cvQuery = ev.target.value; }
    cvToggleVehicle(item) {
        const cur = this.state.cvFilter.vehicles || [];
        this.setCvFilter('vehicles', cur.includes(item) ? cur.filter((x) => x !== item) : [...cur, item]);
    }
    cvClearVehicles() { this.setCvFilter('vehicles', []); }
    // No area or driver data exists yet, so every figure is zero. Replace these with real aggregates later.
    get cvTotals() { return { holes: 0, thin: 0, cells: 0, types: this.cvTypes.length, available: 0 }; }
    // Vehicle types shown as matrix columns: the selected ones in list order, or all of them when none is selected.
    get cvTypes() {
        const sel = (this.state.cvFilter && this.state.cvFilter.vehicles) || [];
        const all = this.scVehicleOptions;
        return sel.length ? all.filter((v) => sel.includes(v)) : all;
    }
    get scVehicleOptions() { return ['Saloon car', 'Executive car', 'MPV / People carrier', 'Minibus', 'Coach']; }
    get scRangeText() {
        const f = this.state.scFilter || {};
        const fmt = (s) => {
            const [y, m, d] = String(s || '').split('-').map(Number);
            return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        };
        return `${fmt(f.from)} — ${fmt(f.to)}`;
    }
    // No driver rows exist yet, so every figure is zero. Replace these with real aggregates when quotes and allocations are recorded.
    get scTotals() {
        return { drivers: 0, allocations: 0, spend: 0, avgAlloc: 0, confirm: 0, cancel: 0, changeReq: 0, quotes: 0, replied: 0, replyRate: 0, winRate: 0, wins: 0 };
    }
    get scPickerText() {
        const p = this.state.scPicker;
        const f = (d) => (d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : '');
        return { start: f(p && p.start), end: f(p && p.end) };
    }
    get scCalendars() { return this.buildCalendars(this.state.scPicker); }
    toggleSCPicker() {
        if (this.state.scPicker) { this.state.scPicker = null; return; }
        const f = this.state.scFilter;
        const start = this.rParse(f.from);
        const end = this.rParse(f.to);
        this.state.scPicker = { start, end, preset: f.preset || 'custom', pick: 'start', view: new Date(end.getFullYear(), end.getMonth(), 1) };
    }
    closeSCPicker() { this.state.scPicker = null; }
    applySCPicker() {
        const p = this.state.scPicker;
        if (!p) return;
        this.state.scFilter = { ...this.state.scFilter, from: this.ymd(p.start), to: this.ymd(p.end), preset: p.preset, page: 1 };
        this.state.scPicker = null;
    }
    pickSCPreset(key) {
        const p = this.state.scPicker;
        if (!p) return;
        if (key === 'custom') { p.preset = 'custom'; return; }
        const r = this.tPresetDates(key);
        p.start = r.start; p.end = r.end; p.preset = key; p.pick = 'start';
        p.view = new Date(r.end.getFullYear(), r.end.getMonth(), 1);
    }
    pickSCDay(d) {
        const p = this.state.scPicker;
        if (!p) return;
        if (p.pick === 'start') { p.start = d; p.end = d; p.pick = 'end'; }
        else if (d < p.start) { p.end = p.start; p.start = d; p.pick = 'start'; }
        else { p.end = d; p.pick = 'start'; }
        p.preset = 'custom';
    }
    shiftSCView(n) {
        const p = this.state.scPicker;
        if (!p) return;
        p.view = new Date(p.view.getFullYear(), p.view.getMonth() + n, 1);
    }

    // ── Driver Coverage date range: same picker as Scorecard, applied to cvFilter ──
    get cvPickerText() {
        const p = this.state.cvPicker;
        const f = (d) => (d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : '');
        return { start: f(p && p.start), end: f(p && p.end) };
    }
    get cvCalendars() { return this.buildCalendars(this.state.cvPicker); }
    toggleCvPicker() {
        if (this.state.cvPicker) { this.state.cvPicker = null; return; }
        this.state.cvOpen = null;
        const f = this.state.cvFilter;
        const start = this.rParse(f.from);
        const end = this.rParse(f.to);
        this.state.cvPicker = { start, end, preset: f.preset || 'custom', pick: 'start', view: new Date(end.getFullYear(), end.getMonth(), 1) };
    }
    closeCvPicker() { this.state.cvPicker = null; }
    applyCvPicker() {
        const p = this.state.cvPicker;
        if (!p) return;
        this.state.cvFilter = { ...this.state.cvFilter, from: this.ymd(p.start), to: this.ymd(p.end), preset: p.preset, page: 1 };
        this.state.cvPicker = null;
    }
    pickCvPreset(key) {
        const p = this.state.cvPicker;
        if (!p) return;
        if (key === 'custom') { p.preset = 'custom'; return; }
        const r = this.tPresetDates(key);
        p.start = r.start; p.end = r.end; p.preset = key; p.pick = 'start';
        p.view = new Date(r.end.getFullYear(), r.end.getMonth(), 1);
    }
    pickCvDay(d) {
        const p = this.state.cvPicker;
        if (!p) return;
        if (p.pick === 'start') { p.start = d; p.end = d; p.pick = 'end'; }
        else if (d < p.start) { p.end = p.start; p.start = d; p.pick = 'start'; }
        else { p.end = d; p.pick = 'start'; }
        p.preset = 'custom';
    }
    shiftCvView(n) {
        const p = this.state.cvPicker;
        if (!p) return;
        p.view = new Date(p.view.getFullYear(), p.view.getMonth() + n, 1);
    }

    // ── Reports > Driver Allocation. Layout follows the real page; rows fill in once allocations are recorded. ──
    fetchReportAllocation() {
        if (!this.state.alFilter) {
            const n = new Date();
            this.state.alFilter = { from: this.isoDay(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 29)), to: this.isoDay(n), preset: 'last30',
                dateType: 'allocation', confirmed: 'all', vehicles: [], statuses: [], entries: 10, search: '', page: 1 };
            this.state.alOpen = null;
            this.state.alQuery = '';
            this.state.alPicker = null;
        }
    }
    get alStatusOptions() { return ['Reserved', 'Confirmed', 'Completed', 'Cancelled']; }

    // ── Reports > Change Requests. Layout follows the real page; rows fill in once change requests are recorded. ──
    fetchReportChangeRequests() {
        if (!this.state.crFilter) {
            this.state.crFilter = { startDate: '', endDate: '', status: 'all', staff: 'all', entries: 10, search: '' };
        }
    }
    setCrFilter(key, val) { this.state.crFilter = { ...this.state.crFilter, [key]: val }; }
    setCrSearch(ev) { this.setCrFilter('search', ev.target.value); }
    setCrEntries(ev) { this.setCrFilter('entries', parseInt(ev.target.value, 10) || 10); }
    // ── Reports > Audit Log (page title "Audit Trail" on the real site). Layout follows the real page; rows come from the audit records. ──
    fetchReportAuditTrail() {
        if (!this.state.atFilter) this.state.atFilter = { action: 'all', refType: 'all', staff: 'all', entries: 10, search: '' };
    }
    setAtFilter(key, val) { this.state.atFilter = { ...this.state.atFilter, [key]: val }; }
    setAtSearch(ev) { this.setAtFilter('search', ev.target.value); }
    setAtEntries(ev) { this.setAtFilter('entries', parseInt(ev.target.value, 10) || 10); }
    get atActionOptions() { return ['CUSTOMER.UPDATE', 'ORDER.CREATE', 'ORDER.UPDATE', 'ROLE.CREATE', 'USER.CREATE', 'USER.LOGIN', 'USER.UPDATE']; }
    // ── Reports > Feedback. Layout follows the real page; rows fill in once customer feedback is recorded. ──
    fetchReportFeedback() {
        if (!this.state.fbFilter) this.state.fbFilter = { status: 'all', rating: 'all', entries: 10, search: '' };
    }
    setFbFilter(key, val) { this.state.fbFilter = { ...this.state.fbFilter, [key]: val }; }
    setFbSearch(ev) { this.setFbFilter('search', ev.target.value); }
    setFbEntries(ev) { this.setFbFilter('entries', parseInt(ev.target.value, 10) || 10); }
    // ── Reports > Emails (the real page has no title; one box with toolbar, table and footer). ──
    fetchReportEmails() {
        if (!this.state.emFilter) this.state.emFilter = { entries: 10, search: '' };
    }
    setEmFilter(key, val) { this.state.emFilter = { ...this.state.emFilter, [key]: val }; }
    setEmSearch(ev) { this.setEmFilter('search', ev.target.value); }
    setEmEntries(ev) { this.setEmFilter('entries', parseInt(ev.target.value, 10) || 10); }
    // ── Reports > Email Delivery. Same layout as the live page; counts stay at 0 until SendGrid events are switched on. ──
    fetchReportEmailDelivery() {
        if (!this.state.dpFilter) this.state.dpFilter = { from: '2026-11-10', to: '2026-12-09', source: 'events' };
        if (this.state.dpHover === undefined) this.state.dpHover = null;
    }
    get dpSeries() {
        return [
            ['Requests', '#0ea5e9'], ['Delivered', '#10b981'], ['Unique opens', '#f59e0b'],
            ['Bounces', '#f43f5e'], ['Blocks', '#8b5cf6'], ['Deferred', '#0ea5e9'],
            ['Spam reports', '#10b981'], ['Drops', '#f59e0b'], ['Clicks', '#f43f5e'],
        ].map(([label, color]) => ({ label, color }));
    }
    dpHoverAt(ev) {
        // Map the pointer's x position onto the nearest day in the chart.
        const r = ev.currentTarget.getBoundingClientRect();
        const frac = (ev.clientX - r.left) / r.width;
        const n = this.dpDays.length;
        const idx = Math.round(((frac * 720 - 40) / 640) * (n - 1));
        this.state.dpHover = Math.max(0, Math.min(n - 1, idx));
    }
    dpLeave() { this.state.dpHover = null; }
    get dpHoverInfo() {
        const i = this.state.dpHover;
        const p = i === null || i === undefined ? null : this.dpChartPoints[i];
        if (!p) return null;
        const pct = (p.x / 720) * 100;
        const flip = p.x > 400;
        return {
            day: p.day,
            pct,
            tipStyle: `left:${pct}%;transform:translateX(${flip ? 'calc(-100% - 12px)' : '12px'});`,
            pillStyle: `left:${pct}%;`,
            lineStyle: `left:${pct}%;`,
            rows: this.dpSeries.map((s) => ({ ...s, value: 0 })),
        };
    }
    setDpFilter(key, val) { this.state.dpFilter = { ...this.state.dpFilter, [key]: val }; }
    get dpKpis() {
        return [
            ['Requests', 'dp-kpi-a'], ['Delivered', 'dp-kpi-a'], ['Unique opens', 'dp-kpi-a'], ['Clicks', 'dp-kpi-a'], ['Bounces', 'dp-kpi-a'],
            ['Blocks', 'dp-kpi-b'], ['Deferred', 'dp-kpi-b'], ['Spam reports', 'dp-kpi-b'], ['Drops', 'dp-kpi-b'],
        ].map(([label, cls]) => ({ label, cls }));
    }
    get dpDays() {
        const out = [];
        const d = new Date(this.state.dpFilter.from + 'T00:00:00');
        const end = new Date(this.state.dpFilter.to + 'T00:00:00');
        while (d <= end && out.length < 62) { out.push(d.toISOString().slice(0, 10)); d.setDate(d.getDate() + 1); }
        return out;
    }
    get dpChartPoints() {
        const days = this.dpDays;
        const n = Math.max(days.length - 1, 1);
        return days.map((day, i) => ({ day, x: 40 + (i * 640) / n, y: 250 }));
    }
    get dpYTicks() {
        // 11 gridlines from 0 to 2 (step 0.2), labelled as whole numbers like the live chart.
        return Array.from({ length: 11 }, (_, i) => {
            const v = i * 0.2;
            return { i, y: 250 - (v / 2) * 230, label: Math.round(v) };
        });
    }
    // ── Reports > Invoice Exports: form layout as on the live page (static controls). ──
    fetchReportInvoiceExports() {
        if (!this.state.invExpFilter) {
            const now = new Date();
            this.state.invExpFilter = {
                period: 'today', dateType: '', tagsType: '', tagText: '', tags: [],
                statuses: ['unpaid', 'part', 'paid', 'cancelled'],
                start: ieFmtDate(now, '00:00'), end: ieFmtDate(now, '23:59'),
                save: false, reportName: '', collapsed: {}, expanded: '',
                calFor: '', calY: now.getFullYear(), calM: now.getMonth(),
            };
        }
    }
    ieSet(patch) { Object.assign(this.ieState(), patch); }
    ieToggleBox(key) {
        const c = { ...this.ieState().collapsed };
        c[key] = !c[key];
        this.ieSet({ collapsed: c });
    }
    ieIsCollapsed(key) { return !!this.ieState().collapsed[key]; }
    ieExpandBox(key) { this.ieSet({ expanded: this.ieState().expanded === key ? '' : key }); }
    ieBoxCls(key) { return this.ieState().expanded === key ? 'tp_ie_expanded' : ''; }
    ieToggleStatus(key, ev) {
        const cur = this.ieState().statuses;
        this.ieSet({ statuses: ev.target.checked ? [...cur, key] : cur.filter(k => k !== key) });
    }
    ieOpenCal(which) {
        const f = this.ieState();
        const p = ieParseDate(f[which]) || { y: new Date().getFullYear(), m: new Date().getMonth() };
        this.ieSet({ calFor: which, calY: p.y, calM: p.m });
    }
    ieCloseCal() { this.ieSet({ calFor: '' }); }
    ieShiftCal(n) {
        const f = this.ieState();
        const d = new Date(f.calY, f.calM + n, 1);
        this.ieSet({ calY: d.getFullYear(), calM: d.getMonth() });
    }
    get ieCalTitle() {
        const f = this.ieState();
        return IE_MONTHS_LONG[f.calM] + ' ' + f.calY;
    }
    get ieCalCells() {
        const f = this.ieState();
        const first = new Date(f.calY, f.calM, 1);
        const startDow = first.getDay();
        const sel = f.calFor ? ieParseDate(f[f.calFor]) : null;
        const cells = [];
        for (let i = 0; i < 42; i++) {
            const d = new Date(f.calY, f.calM, 1 - startDow + i);
            cells.push({
                key: i,
                day: d.getDate(),
                out: d.getMonth() !== f.calM,
                on: !!sel && sel.y === d.getFullYear() && sel.m === d.getMonth() && sel.d === d.getDate(),
                y: d.getFullYear(), m: d.getMonth(), d: d.getDate(),
            });
        }
        return cells;
    }
    iePickDay(c) {
        const f = this.ieState();
        const which = f.calFor;
        const d = new Date(c.y, c.m, c.d);
        this.ieSet({ [which]: ieFmtDate(d, which === 'start' ? '00:00' : '23:59'), calFor: '' });
    }
    ieTagKey(ev) {
        if (ev.key !== 'Enter' && ev.key !== ',') return;
        ev.preventDefault();
        const t = (this.ieState().tagText || '').trim();
        if (!t) return;
        this.ieSet({ tags: [...this.ieState().tags, t], tagText: '' });
    }
    ieRemoveTag(tag) {
        this.ieSet({ tags: this.ieState().tags.filter(t => t !== tag) });
    }
    fetchReportOrderExports() {
        if (!this.state.invOrdFilter) {
            const now = new Date();
            this.state.invOrdFilter = {
                period: 'today', dateType: 'order_priced_date',
                start: ieFmtDate(now, '00:00'), end: ieFmtDate(now, '23:59'),
                statuses: ['unopened', 'quote', 'reserved', 'confirmed', 'completed', 'cancelled'],
                tagsType: 'any', tags: [], tagText: '',
                vehicles: [], staffs: [], merge: false, suggested: false,
                save: false, reportName: '', colsOpen: false,
                cols: Object.fromEntries(IE_ORDER_COLS.map(c => [c[0], true])),
                collapsed: {}, expanded: '', calFor: '', calY: now.getFullYear(), calM: now.getMonth(),
            };
        }
    }
    ieState() { return this.state.activePage === 'report_order_exports' ? this.state.invOrdFilter : this.state.invExpFilter; }
    ordToggleList(key, val, ev) {
        const cur = this.state.invOrdFilter[key];
        this.ieSetOrd({ [key]: ev.target.checked ? [...cur, val] : cur.filter(v => v !== val) });
    }
    ordToggleCol(val, ev) {
        this.ieSetOrd({ cols: { ...this.state.invOrdFilter.cols, [val]: ev.target.checked } });
    }
    ordSetAllCols(on) {
        this.ieSetOrd({ cols: Object.fromEntries(IE_ORDER_COLS.map(c => [c[0], on])) });
    }
    ordColsOn() { return Object.values(this.state.invOrdFilter.cols).filter(Boolean).length; }
    get ordColList() { return IE_ORDER_COLS; }
    ieSetOrd(patch) { Object.assign(this.state.invOrdFilter, patch); }
    // ── Reports > Driver Invoices Not Received (same tile and table style as AR Aging). ──
    fetchReportDriverInvoicesNotReceived() {
        if (!this.state.dinrFilter || this.state.dinrFilter.preset === undefined) {
            this.state.dinrFilter = { period: 'all', driver: 'all', entries: 10, search: '', preset: 'allToday', from: '', to: this.isoDay(new Date()), open: false, custom: false, calStart: '', pick: false, saved: null };
        }
    }
    setDinrFilter(key, val) { this.state.dinrFilter = { ...this.state.dinrFilter, [key]: val }; }
    setDinrSearch(ev) { this.setDinrFilter('search', ev.target.value); }
    setDinrEntries(ev) { this.setDinrFilter('entries', parseInt(ev.target.value, 10) || 10); }
    // Job Date picker: same look and behaviour as the Margin & Profitability date range.
    get dinrPresets() {
        return [["allToday","All Up To Today"],["last30","Last 30 Days"],["thisMonth","This Month"],["lastMonth","Last Month"],["lastQuarter","Last Quarter"],["thisYear","This Year"],["lastYear","Last Year"],["upcoming","Upcoming Jobs"],["custom","Custom Range"]].map(([key, label]) => ({ key, label }));
    }
    get dinrRangeText() {
        const f = this.state.dinrFilter;
        const fmt = (s) => (s ? new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
        if (f.preset === 'allToday') return 'All up to ' + fmt(this.isoDay(new Date()));
        if (f.preset === 'upcoming') return 'Upcoming from ' + fmt(f.from);
        return fmt(f.from) + ' — ' + fmt(f.to);
    }
    get dinrFromDmy() { return this.dmy(this.state.dinrFilter.from); }
    get dinrToDmy() { return this.dmy(this.state.dinrFilter.to); }
    setDinrRange(patch) { this.state.dinrFilter = { ...this.state.dinrFilter, ...patch }; }
    setDinrPreset(key) {
        const now = new Date();
        const y = now.getFullYear(), m = now.getMonth(), day = now.getDate();
        const d = (yy, mm, dd) => new Date(yy, mm, dd);
        const iso = (x) => this.isoDay(x);
        const today = d(y, m, day);
        const q = Math.floor(m / 3) * 3;
        let from = today, to = today;
        if (key === 'allToday') { from = null; to = today; }
        if (key === 'last30') from = d(y, m, day - 29);
        if (key === 'thisMonth') from = d(y, m, 1);
        if (key === 'lastMonth') { from = d(y, m - 1, 1); to = d(y, m, 0); }
        if (key === 'lastQuarter') { from = d(y, q - 3, 1); to = d(y, q, 0); }
        if (key === 'thisYear') { from = d(y, 0, 1); to = d(y, 11, 31); }
        if (key === 'lastYear') { from = d(y - 1, 0, 1); to = d(y - 1, 11, 31); }
        if (key === 'upcoming') { from = today; to = null; }
        if (key === 'custom') {
            this.setDinrRange({ preset: 'custom', custom: true, calStart: this.state.dinrFilter.from || iso(today) });
            return;
        }
        this.setDinrRange({ preset: key, custom: false, from: from ? iso(from) : '', to: to ? iso(to) : '', pick: false });
    }
    get dinrCalMonths() {
        const f = this.state.dinrFilter;
        const from = f.from || '';
        const to = f.to || '';
        const base = f.calStart ? new Date(f.calStart + 'T00:00:00') : new Date();
        const first = new Date(base.getFullYear(), base.getMonth(), 1);
        const make = (mf) => {
            const title = mf.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
            const lead = mf.getDay();
            const cells = [];
            for (let i = 0; i < 42; i++) {
                const dt = new Date(mf.getFullYear(), mf.getMonth(), 1 - lead + i);
                const iso = this.isoDay(dt);
                cells.push({ day: dt.getDate(), iso, inMonth: dt.getMonth() === mf.getMonth(), sel: iso === from || iso === to, inRange: !!from && !!to && iso >= from && iso <= to });
            }
            const weeks = [];
            for (let w = 0; w < 6; w++) weeks.push(cells.slice(w * 7, w * 7 + 7));
            return { title, weeks };
        };
        return [make(first), make(new Date(first.getFullYear(), first.getMonth() + 1, 1))];
    }
    shiftDinrCal(n) {
        const f = this.state.dinrFilter;
        const base = f.calStart ? new Date(f.calStart + 'T00:00:00') : new Date();
        this.setDinrRange({ calStart: this.isoDay(new Date(base.getFullYear(), base.getMonth() + n, 1)) });
    }
    pickDinrDay(iso) {
        const f = this.state.dinrFilter;
        if (!f.pick) {
            this.setDinrRange({ from: iso, to: iso, pick: true, preset: 'custom' });
        } else {
            let a = f.from, b = iso;
            if (b < a) { const t = a; a = b; b = t; }
            this.setDinrRange({ from: a, to: b, pick: false, preset: 'custom' });
        }
    }
    toggleDinrRange() {
        const f = this.state.dinrFilter;
        if (!f.open) this.setDinrRange({ open: true, saved: { preset: f.preset, from: f.from, to: f.to, custom: f.custom } });
        else this.setDinrRange({ open: false });
    }
    applyDinrRange() { this.setDinrRange({ open: false, pick: false }); }
    cancelDinrRange() {
        const s = this.state.dinrFilter.saved;
        if (s) this.setDinrRange({ open: false, pick: false, preset: s.preset, from: s.from, to: s.to, custom: s.custom });
        else this.setDinrRange({ open: false, pick: false });
    }
    get dinrTiles() {
        return [
            { label: 'Not Yet Invoiced', value: '₹0', sub: 'of ₹0 agreed · ₹0 invoiced', cls: 'tp_dinr_v_orange', icon: 'money' },
            { label: 'Drivers To Chase', value: '0', sub: 'with at least one job waiting', cls: 'tp_dinr_v_dark', icon: 'group' },
            { label: 'Jobs Waiting', value: '0', sub: '0 part invoiced', cls: 'tp_dinr_v_dark', icon: 'card' },
            { label: 'Oldest Job Waiting', value: '—', sub: '—', cls: 'tp_dinr_v_dark', icon: 'clock' },
        ];
    }
    get dpPolyline() { return this.dpChartPoints.map(p => p.x + ',' + p.y).join(' '); }
    // Single-date calendar for the Start / End date fields (opens on click, closes on pick or outside click).
    get crViewMonth() { return (this.state.crFilter && this.state.crFilter.viewMonth) || this.isoDay(new Date()).slice(0, 7); }
    get crView() { return (this.state.crFilter && this.state.crFilter.calView) || 'days'; }
    get crTitle() {
        const [y, m] = this.crViewMonth.split('-').map(Number);
        if (this.crView === 'days') return new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' }).toUpperCase();
        if (this.crView === 'months') return String(y);
        const s = Math.floor(y / 10) * 10;
        return `${s}-${s + 9}`;
    }
    get crMonthCells() {
        const [y, m] = this.crViewMonth.split('-').map(Number);
        return Array.from({ length: 12 }, (_, i) => ({ m: i, label: new Date(y, i, 1).toLocaleString('en-US', { month: 'short' }), cur: i === m - 1 }));
    }
    get crYearCells() {
        const [y] = this.crViewMonth.split('-').map(Number);
        const s = Math.floor(y / 10) * 10;
        return Array.from({ length: 12 }, (_, i) => ({ y: s - 1 + i, other: i === 0 || i === 11, cur: s - 1 + i === y }));
    }
    setCrCal(view) { this.state.crFilter = { ...this.state.crFilter, calView: view }; }
    crTitleClick() {
        if (this.crView === 'days') this.setCrCal('months');
        else if (this.crView === 'months') this.setCrCal('years');
    }
    crShift(delta) {
        const [y, m] = this.crViewMonth.split('-').map(Number);
        const v = this.crView;
        const ny = v === 'days' ? y : (v === 'months' ? y + delta : y + delta * 10);
        const nm = v === 'days' ? m + delta : m;
        this.state.crFilter = { ...this.state.crFilter, viewMonth: this.isoDay(new Date(ny, nm - 1, 1)).slice(0, 7) };
    }
    pickCrMonth(i) {
        const [y] = this.crViewMonth.split('-').map(Number);
        this.state.crFilter = { ...this.state.crFilter, viewMonth: `${y}-${String(i + 1).padStart(2, '0')}`, calView: 'days' };
    }
    pickCrYear(yr) {
        const [, m] = this.crViewMonth.split('-').map(Number);
        this.state.crFilter = { ...this.state.crFilter, viewMonth: `${yr}-${String(m).padStart(2, '0')}`, calView: 'months' };
    }
    get crWeeks() {
        const cf = this.state.crFilter || {};
        const [y, m] = this.crViewMonth.split('-').map(Number);
        const first = new Date(y, m - 1, 1);
        const start = new Date(y, m - 1, 1 - first.getDay());
        const curKey = cf.openDate === 'end' ? cf.endDate : cf.startDate;
        const todayIso = this.isoDay(new Date());
        const weeks = [];
        for (let w = 0; w < 6; w++) {
            const wk = [];
            for (let d = 0; d < 7; d++) {
                const dt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d);
                const iso = this.isoDay(dt);
                wk.push({ d: dt.getDate(), iso, other: dt.getMonth() !== m - 1, sel: !!curKey && iso === curKey, today: iso === todayIso });
            }
            weeks.push(wk);
        }
        return weeks;
    }
    toggleCrDate(which) {
        const cf = this.state.crFilter;
        const open = cf.openDate === which ? null : which;
        const base = (which === 'end' ? cf.endDate : cf.startDate) || this.isoDay(new Date());
        this.state.crFilter = { ...cf, openDate: open, viewMonth: base.slice(0, 7), calView: 'days' };
    }
    pickCrDay(iso) {
        const cf = this.state.crFilter;
        const key = cf.openDate === 'end' ? 'endDate' : 'startDate';
        this.state.crFilter = { ...cf, [key]: iso, openDate: null };
    }
    closeCrDate() {
        if (this.state.crFilter && this.state.crFilter.openDate) this.state.crFilter = { ...this.state.crFilter, openDate: null };
    }
    get alStatusOptions() { return ['Reserved', 'Confirmed', 'Completed', 'Cancelled']; }
    setAlFilter(key, val) { this.state.alFilter = { ...this.state.alFilter, [key]: val, ...(key === 'page' ? {} : { page: 1 }) }; }
    setAlSearch(ev) { this.setAlFilter('search', ev.target.value); }
    setAlEntries(ev) { this.setAlFilter('entries', parseInt(ev.target.value, 10) || 10); }
    get alRangeText() {
        const f = this.state.alFilter || {};
        const fmt = (s) => {
            const [y, m, d] = String(s || '').split('-').map(Number);
            return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        };
        return `${fmt(f.from)} — ${fmt(f.to)}`;
    }
    // No allocation data exists yet, so every figure is zero. Replace these with real aggregates when allocations are recorded.
    get alTotals() { return { allocs: 0, topSuppliers: 0, revenue: 0, pay: 0, margin: 0, marginPct: 0, confirmed: 0, total: 0, confirmPct: 0 }; }
    alMultiItems(key) {
        const q = (this.state.alOpen === key && this.state.alQuery ? this.state.alQuery : '').toLowerCase();
        const all = key === 'vehicles' ? this.scVehicleOptions : this.alStatusOptions;
        return all.filter((x) => !q || x.toLowerCase().includes(q));
    }
    toggleAlMulti(key) {
        this.state.alPicker = null;
        this.state.alQuery = '';
        this.state.alOpen = this.state.alOpen === key ? null : key;
    }
    closeAlMulti() { if (this.state.alOpen) this.state.alOpen = null; }
    setAlQuery(ev) { this.state.alQuery = ev.target.value; }
    alToggle(key, item) {
        const cur = this.state.alFilter[key] || [];
        this.setAlFilter(key, cur.includes(item) ? cur.filter((x) => x !== item) : [...cur, item]);
    }
    alClear(key) { this.setAlFilter(key, []); }
    get alPickerText() {
        const p = this.state.alPicker;
        const f = (d) => (d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : '');
        return { start: f(p && p.start), end: f(p && p.end) };
    }
    get alCalendars() { return this.buildCalendars(this.state.alPicker); }
    toggleAlPicker() {
        if (this.state.alPicker) { this.state.alPicker = null; return; }
        this.state.alOpen = null;
        const f = this.state.alFilter;
        const start = this.rParse(f.from);
        const end = this.rParse(f.to);
        this.state.alPicker = { start, end, preset: f.preset || 'custom', pick: 'start', view: new Date(end.getFullYear(), end.getMonth(), 1) };
    }
    closeAlPicker() { this.state.alPicker = null; }
    applyAlPicker() {
        const p = this.state.alPicker;
        if (!p) return;
        this.state.alFilter = { ...this.state.alFilter, from: this.ymd(p.start), to: this.ymd(p.end), preset: p.preset, page: 1 };
        this.state.alPicker = null;
    }
    pickAlPreset(key) {
        const p = this.state.alPicker;
        if (!p) return;
        if (key === 'custom') { p.preset = 'custom'; return; }
        const r = this.tPresetDates(key);
        p.start = r.start; p.end = r.end; p.preset = key; p.pick = 'start';
        p.view = new Date(r.end.getFullYear(), r.end.getMonth(), 1);
    }
    pickAlDay(d) {
        const p = this.state.alPicker;
        if (!p) return;
        if (p.pick === 'start') { p.start = d; p.end = d; p.pick = 'end'; }
        else if (d < p.start) { p.end = p.start; p.start = d; p.pick = 'start'; }
        else { p.end = d; p.pick = 'start'; }
        p.preset = 'custom';
    }
    shiftAlView(n) {
        const p = this.state.alPicker;
        if (!p) return;
        p.view = new Date(p.view.getFullYear(), p.view.getMonth() + n, 1);
    }

    tSourceLabel(key) {
        const labels = { website: 'Website', email: 'Email', phone: 'Phone', walk_in: 'Walk-in', live_chat: 'Live chat',
            ai_chatbot: 'AI chatbot', hire_a_bus: 'Hire A Bus', other: 'Other', referral: 'Referral', repeat_customer: 'Repeat Customer' };
        return key ? (labels[key] || key) : 'Not recorded';
    }

    // Orders in the date range, one row per enquiry source, largest revenue first.
    get tAll() {
        const f = this.state.tFilter;
        if (!f) return [];
        const booked = (s) => s === 'confirmed' || s === 'completed';
        const groups = {};
        (this.state.tOrders || []).forEach((o) => {
            if (!o.created) return;
            const d = this.isoDay(o.created);
            if (d < f.from || d > f.to) return;
            if (f.booked === 'booked' && !booked(o.status)) return;
            if (f.booked === 'not' && booked(o.status)) return;
            const adv = this.tAdvVals;
            // UTM, landing page, keyword and referrer are not stored on orders yet, so they match against an empty value.
            const hit = (val, want, mode) => {
                if (!want || !String(want).trim()) return true;
                const v = String(val || '').toLowerCase();
                const w = String(want).trim().toLowerCase();
                return mode === 'exact' ? v === w : v.includes(w);
            };
            if (!hit('', adv.utm_source, adv.utm_source_mode)) return;
            if (!hit('', adv.utm_medium, adv.utm_medium_mode)) return;
            if (!hit('', adv.utm_campaign, adv.utm_campaign_mode)) return;
            if (!hit('', adv.utm_term, adv.utm_term_mode)) return;
            if (!hit('', adv.utm_content, adv.utm_content_mode)) return;
            if (!hit('', adv.landing, adv.landing_mode)) return;
            if (!hit('', adv.keyword, adv.keyword_mode)) return;
            if (adv.referrer && adv.referrer !== 'all' && !hit('', adv.referrer, adv.referrer_mode)) return;
            if (!hit(o.pickup, adv.pickup, adv.pickup_mode)) return;
            // Only the enquiry source is stored on orders; UTM and referrer groupings have no data yet.
            const key = f.groupBy === 'source' || !f.groupBy ? o.source : '';
            const g = groups[key] || (groups[key] = { key, label: this.tSourceLabel(key), enquiries: 0, bookings: 0, revenue: 0 });
            g.enquiries += 1;
            if (booked(o.status)) { g.bookings += 1; g.revenue += o.amount; }
        });
        return Object.values(groups)
            .map((g) => ({ ...g, conv: g.enquiries ? (g.bookings / g.enquiries) * 100 : 0, cost: 0, margin: g.revenue }))
            .sort((a, b) => b.revenue - a.revenue || b.enquiries - a.enquiries);
    }

    get tRows() {
        const q = ((this.state.tFilter || {}).search || '').trim().toLowerCase();
        return q ? this.tAll.filter((r) => r.label.toLowerCase().includes(q)) : this.tAll;
    }

    get tTotals() {
        const r = this.tAll;
        const enquiries = r.reduce((s, x) => s + x.enquiries, 0);
        const bookings = r.reduce((s, x) => s + x.bookings, 0);
        const revenue = r.reduce((s, x) => s + x.revenue, 0);
        return { enquiries, bookings, conv: enquiries ? (bookings / enquiries) * 100 : 0, revenue, cost: 0, margin: revenue, marginPct: revenue ? 100 : 0 };
    }

    get tPage() {
        const f = this.state.tFilter || {};
        const rows = this.tRows;
        const size = f.entries || 10;
        const pages = Math.max(1, Math.ceil(rows.length / size));
        const page = Math.min(f.page || 1, pages);
        const start = (page - 1) * size;
        return { rows: rows.slice(start, start + size), page, pages, from: rows.length ? start + 1 : 0, to: Math.min(start + size, rows.length), total: rows.length };
    }

    get tBars() {
        const rows = this.tAll.slice(0, 12);
        const max = Math.max(1, ...rows.map((r) => r.revenue));
        // Centre the bar group across the plot area (plot runs from x=60 to chart width minus 40).
        const n = rows.length;
        const plotW = Math.max(900, 120 + n * 70) - 100;
        const start = 60 + (plotW - n * 70) / 2;
        return rows.map((r, i) => ({ label: r.label, x: start + i * 70, h: (r.revenue / max) * 220, rev: r.revenue, conv: r.conv, mar: r.revenue ? 100 : 0, marPct: r.revenue ? (r.margin / r.revenue) * 100 : 0 }));
    }

    get tChartW() { return Math.max(900, 120 + this.tBars.length * 70); }
    // Left scale = revenue (₹), right scale = percentages (conversion / margin). Same grid line for both.
    get tYTicks() {
        const rows = this.tAll.slice(0, 12);
        const m = Math.max(1, ...rows.map((r) => r.revenue));
        const fmt = (v) => (m >= 5 ? Math.round(v).toString() : v.toFixed(1));
        return [
            { y: 250, l: '₹0', r: '0%' },
            { y: 140, l: '₹' + fmt(m / 2), r: '50%' },
            { y: 30, l: '₹' + fmt(m), r: '100%' },
        ];
    }
    get tConvPoints() { return this.tBars.map((b) => `${b.x + 22},${250 - b.conv * 2.2}`).join(' '); }
    get tMarPoints() { return this.tBars.map((b) => `${b.x + 22},${250 - b.mar * 2.2}`).join(' '); }

    get tRangeText() {
        const f = this.state.tFilter || {};
        const fmt = (s) => {
            const [y, m, d] = String(s || '').split('-').map(Number);
            return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        };
        return `${fmt(f.from)} — ${fmt(f.to)}`;
    }
    // Same preset list as the real Traffic Source page (shared picker pattern with Regional).
    // One preset list and one set of date rules for every date picker in the module (same as Margin & Profitability).
    get pickerPresets() {
        return [
            { key: 'today', label: 'Today' }, { key: 'yesterday', label: 'Yesterday' },
            { key: 'last7', label: 'Last 7 Days' }, { key: 'last30', label: 'Last 30 Days' },
            { key: 'thisMonth', label: 'This Month' }, { key: 'lastMonth', label: 'Last Month' },
            { key: 'thisQuarter', label: 'This Quarter' }, { key: 'lastQuarter', label: 'Last Quarter' },
            { key: 'ytd', label: 'YTD' }, { key: 'thisYear', label: 'This Year' }, { key: 'lastYear', label: 'Last Year' },
            { key: 'custom', label: 'Custom Range' },
        ];
    }
    presetRange(key) {
        const n = new Date();
        const y = n.getFullYear(); const m = n.getMonth(); const d = n.getDate();
        const today = new Date(y, m, d);
        const q = Math.floor(m / 3) * 3;
        switch (key) {
            case 'today': return { start: today, end: today };
            case 'yesterday': return { start: new Date(y, m, d - 1), end: new Date(y, m, d - 1) };
            case 'last7': return { start: new Date(y, m, d - 6), end: today };
            case 'last30': return { start: new Date(y, m, d - 29), end: today };
            case 'thisMonth': return { start: new Date(y, m, 1), end: today };
            case 'lastMonth': return { start: new Date(y, m - 1, 1), end: new Date(y, m, 0) };
            case 'thisQuarter': return { start: new Date(y, q, 1), end: today };
            case 'lastQuarter': return { start: new Date(y, q - 3, 1), end: new Date(y, q, 0) };
            case 'ytd': return { start: new Date(y, 0, 1), end: today };
            case 'thisYear': return { start: new Date(y, 0, 1), end: new Date(y, 11, 31) };
            case 'lastYear': return { start: new Date(y - 1, 0, 1), end: new Date(y - 1, 11, 31) };
            default: return null;
        }
    }
    get tPresets() { return this.pickerPresets; }
    tPresetDates(key) { return this.presetRange(key) || this.rPresetDates(key); }
    get tPickerText() {
        const p = this.state.tPicker;
        const f = (d) => (d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : '');
        return { start: f(p && p.start), end: f(p && p.end) };
    }
    get tGroupOptions() {
        return [{ key: 'source', label: 'Channel (auto)' }, { key: 'utm_source', label: 'UTM Source' }, { key: 'medium', label: 'UTM Medium' },
            { key: 'campaign', label: 'UTM Campaign' }, { key: 'referrer', label: 'Referrer' }, { key: 'keyword', label: 'Keyword' }];
    }
    toggleTPicker() {
        this.state.tAdv = false;
        if (this.state.tPicker) { this.state.tPicker = null; return; }
        const f = this.state.tFilter;
        const start = this.rParse(f.from);
        const end = this.rParse(f.to);
        this.state.tPicker = { start, end, preset: f.preset || 'custom', pick: 'start', view: new Date(end.getFullYear(), end.getMonth(), 1) };
    }
    closeTPicker() { this.state.tPicker = null; }
    applyTPicker() {
        const p = this.state.tPicker;
        if (!p) return;
        this.state.tFilter = { ...this.state.tFilter, from: this.ymd(p.start), to: this.ymd(p.end), preset: p.preset, page: 1 };
        this.state.tPicker = null;
    }
    pickTPreset(key) {
        const p = this.state.tPicker;
        if (!p) return;
        if (key === 'custom') { p.preset = 'custom'; return; }
        const r = this.tPresetDates(key);
        p.start = r.start; p.end = r.end; p.preset = key; p.pick = 'start';
        p.view = new Date(r.end.getFullYear(), r.end.getMonth(), 1);
    }
    pickTDay(d) {
        const p = this.state.tPicker;
        if (!p) return;
        if (p.pick === 'start') { p.start = d; p.end = d; p.pick = 'end'; }
        else if (d < p.start) { p.end = p.start; p.start = d; p.pick = 'start'; }
        else { p.end = d; p.pick = 'start'; }
        p.preset = 'custom';
    }
    shiftTView(n) {
        const p = this.state.tPicker;
        if (!p) return;
        p.view = new Date(p.view.getFullYear(), p.view.getMonth() + n, 1);
    }
    get tCalendars() { return this.buildCalendars(this.state.tPicker); }
    get tGroupLabel() {
        const g = this.tGroupOptions.find((o) => o.key === this.state.tFilter.groupBy);
        return g ? g.label : 'Channel (auto)';
    }
    // Only one popup open at a time: opening the date picker closes Advanced filters and vice versa.
    toggleTAdv() {
        this.state.tPicker = null;
        this.state.tAdv = !this.state.tAdv;
    }

    // Advanced filters: same fields and Partial / Exact choices as the real Traffic Source page.
    get tAdvDefaults() {
        return { utm_source: '', utm_source_mode: 'partial', utm_medium: '', utm_medium_mode: 'partial',
            utm_campaign: '', utm_campaign_mode: 'partial', utm_term: '', utm_term_mode: 'partial',
            utm_content: '', utm_content_mode: 'partial', landing: '', landing_mode: 'partial',
            keyword: '', keyword_mode: 'partial', referrer: 'all', referrer_mode: 'partial',
            pickup: '', pickup_mode: 'partial', radius: 50 };
    }
    get tAdvVals() { return { ...this.tAdvDefaults, ...((this.state.tFilter || {}).adv || {}) }; }
    setTAdv(key, val) {
        const f = this.state.tFilter || {};
        this.state.tFilter = { ...f, adv: { ...this.tAdvVals, [key]: val }, page: 1 };
    }
    get tAdvTextFields() {
        return [
            { key: 'utm_source', label: 'UTM Source' }, { key: 'utm_medium', label: 'UTM Medium' },
            { key: 'utm_campaign', label: 'UTM Campaign' }, { key: 'utm_term', label: 'UTM Term' },
            { key: 'utm_content', label: 'UTM Content' }, { key: 'landing', label: 'Landing Page', placeholder: 'e.g. /booking' },
            { key: 'keyword', label: 'Keyword' },
        ];
    }
    get tReferrerChips() { return ['all', 'Google', 'Bing', 'Adwords']; }

    isoDay(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

    get marginGroupLabel() {
        const g = this.marginGroupOptions.find((o) => o.key === (this.state.marginGroup || "customer"));
        return g ? g.label : "Customer";
    }

    // Margin filters: date (created / confirmed / completed), pickup, booked, priced, customer, staff, supplier, vehicle.
    get marginRangeOrders() {
        const st = this.state;
        const dt = st.marginDateType || 'created';
        const from = st.marginFrom ? new Date(st.marginFrom + 'T00:00:00') : null;
        const to = st.marginTo ? new Date(st.marginTo + 'T23:59:59') : null;
        return (st.marginOrders || []).filter((o) => {
            const d = dt === 'created' ? o.created : o.updated;
            if (!d || (from && d < from) || (to && d > to)) return false;
            if (st.marginPickup && !(o.pickup_location || '').toLowerCase().includes(st.marginPickup.toLowerCase())) return false;
            const booked = o.state === 'confirmed' || o.state === 'completed';
            if (st.marginBooked === 'booked' && !booked) return false;
            if (st.marginBooked === 'not' && booked) return false;
            if (st.marginPriced === 'priced' && !(o.amount_total > 0)) return false;
            if (st.marginPriced === 'not' && o.amount_total > 0) return false;
            if (st.marginCustomer && (o.customer_id ? o.customer_id[1] : '') !== st.marginCustomer) return false;
            if (st.marginStaff && (o.user_id ? o.user_id[1] : 'Unassigned') !== st.marginStaff) return false;
            if (st.marginSupplier && (o.driver || 'Not Set') !== st.marginSupplier) return false;
            if (st.marginVehicle && (o.vehicle || '') !== st.marginVehicle) return false;
            return true;
        });
    }

    get marginOptions() {
        const all = this.state.marginOrders || [];
        const uniq = (arr) => [...new Set(arr.filter(Boolean))].sort();
        return {
            customers: uniq(all.map((o) => (o.customer_id ? o.customer_id[1] : ''))),
            staff: uniq(all.map((o) => (o.user_id ? o.user_id[1] : 'Unassigned'))),
            suppliers: uniq(all.map((o) => o.driver || 'Not Set')),
            vehicles: uniq(all.map((o) => o.vehicle)),
        };
    }

    setMarginDrill(key) { this.state.marginDrill = this.state.marginDrill === key ? null : key; }

    get marginDrillSummary() {
        const rows = this.marginDrillOrders.map((o) => {
            const revenue = o.amount_total || 0;
            const cost = 0;
            const margin = revenue - cost;
            return {
                id: o.id, name: o.name, date: o.created ? o.created.toLocaleDateString('en-GB') : '',
                state: this.stateLabel(o.state), customer: o.customer_id ? o.customer_id[1] : '',
                revenue, cost, margin, gm: revenue ? (margin / revenue) * 100 : 0,
            };
        });
        const revenue = rows.reduce((s, r) => s + r.revenue, 0);
        const cost = rows.reduce((s, r) => s + r.cost, 0);
        const margin = revenue - cost;
        return { label: this.state.marginDrill || '', orders: rows.length, revenue, cost, margin, gm: revenue ? (margin / revenue) * 100 : 0, rows };
    }

    get marginDrillOrders() {
        if (!this.state.marginDrill) return [];
        return this.marginRangeOrders.filter((o) => this.marginKeyOf(o) === this.state.marginDrill);
    }

    get marginMonthly() {
        const now = new Date();
        const months = [5, 4, 3, 2, 1, 0].map((k) => new Date(now.getFullYear(), now.getMonth() - k, 1));
        const rows = this.marginRangeOrders;
        const data = months.map((m) => {
            const next = new Date(m.getFullYear(), m.getMonth() + 1, 1);
            const inMonth = rows.filter((o) => o.created && o.created >= m && o.created < next);
            const revenue = inMonth.reduce((s, o) => s + (o.amount_total || 0), 0);
            const margin = revenue; // cost is not recorded yet, so margin equals revenue
            return { label: m.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }), revenue, count: inMonth.length, gm: revenue ? (margin / revenue) * 100 : 0 };
        });
        const max = Math.max(1, ...data.map((d) => d.revenue));
        return data.map((d) => ({ ...d, h: (d.revenue / max) * 100 }));
    }

    get marginBarChart() {
        const rows = this.marginRows.slice(0, 12);
        const maxV = Math.max(2, ...rows.flatMap((r) => [r.revenue, r.cost, r.margin]));
        const yMax = Math.max(2, Math.ceil(maxV));
        const x0 = 56, x1 = 590, y0 = 20, y1 = 500;
        const Y = (v) => y1 - (v / yMax) * (y1 - y0);
        // 11 ticks with rounded labels, as on the reference.
        const ticks = Array.from({ length: 11 }, (_, i) => ({ label: '₹' + Math.round((yMax * i) / 10), y: Y((yMax * i) / 10) }));
        const group = rows.length ? (x1 - x0) / rows.length : 0;
        const bw = group * 0.22;
        const bars = [];
        const groups = [];
        rows.forEach((r, i) => {
            const gx = x0 + i * group + group * 0.14;
            [[r.revenue, '#5d9cec'], [r.cost, '#d9534f'], [r.margin, '#5cb85c']].forEach(([v, c], k) => {
                bars.push({ x: gx + k * (bw + 4), y: Y(v), w: bw, h: y1 - Y(v), color: c });
            });
            groups.push({ x: x0 + i * group + group / 2, label: r.label });
        });
        return { ticks, bars, groups };
    }

    get marginGmChart() {
        const rows = this.marginRangeOrders;
        const ym = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
        const keys = [...new Set(rows.filter((o) => o.created).map((o) => ym(o.created)))].sort();
        if (!keys.length) keys.push(ym(new Date()));
        const months = keys.map((k) => {
            const inMonth = rows.filter((o) => o.created && ym(o.created) === k);
            const revenue = inMonth.reduce((s, o) => s + (o.amount_total || 0), 0);
            const margin = revenue; // cost is not recorded yet, so margin equals revenue
            return { label: k, revenue, gm: revenue ? (margin / revenue) * 100 : 0 };
        });
        // One scale for both axes, 11 ticks, labels rounded to whole numbers as on the reference.
        const x0 = 56, x1 = 540, y0 = 20, y1 = 500;
        const top = Math.max(2, Math.ceil(Math.max(0, ...months.map((m) => Math.max(m.gm, m.revenue)))));
        const Y = (v) => y1 - (Math.max(0, Math.min(top, v)) / top) * (y1 - y0);
        const steps = Array.from({ length: 11 }, (_, i) => (top * i) / 10);
        const gmTicks = steps.map((v) => ({ label: Math.round(v) + '%', y: Y(v) }));
        const revTicks = steps.map((v) => ({ label: '₹' + Math.round(v), y: Y(v) }));
        const group = (x1 - x0) / months.length;
        const dots = [];
        const groups = [];
        months.forEach((m, i) => {
            const cx = x0 + i * group + group / 2;
            dots.push({ cx, gy: Y(m.gm), ry: Y(m.revenue) });
            groups.push({ x: cx, label: m.label });
        });
        return { gmTicks, revTicks, dots, groups };
    }

    get marginHasTrend() { return this.marginMonthly.some((m) => m.revenue > 0); }

    exportMarginCsv() {
        const rows = [['Group', 'Orders', 'Revenue', 'Cost', 'Margin', 'GM %'],
            ...this.marginRows.map((r) => [r.label, r.orders, r.revenue.toFixed(2), r.cost.toFixed(2), r.margin.toFixed(2), r.gm.toFixed(1)])];
        const csv = rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = 'margin-profitability.csv';
        a.click();
        URL.revokeObjectURL(url);
    }

    exportMarginAs(fmt) {
        if (fmt === 'csv') return this.exportMarginCsv();
        const header = ['Group', 'Orders', 'Revenue', 'Cost', 'Margin', 'GM %'];
        const body = this.marginRows.map((r) => [r.label, String(r.orders), r.revenue.toFixed(2), r.cost.toFixed(2), r.margin.toFixed(2), r.gm.toFixed(1)]);
        if (fmt === 'xlsx') return this.saveBlob(this.buildMarginXlsx(header, body), 'margin-profitability.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        if (fmt === 'pdf') return this.saveBlob(this.buildMarginPdf(header, body), 'margin-profitability.pdf', 'application/pdf');
    }

    saveBlob(data, name, type) {
        const url = URL.createObjectURL(new Blob([data], { type }));
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    crc32(bytes) {
        if (!this._crcTable) {
            this._crcTable = new Uint32Array(256);
            for (let n = 0; n < 256; n++) {
                let c = n;
                for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
                this._crcTable[n] = c >>> 0;
            }
        }
        let crc = 0xFFFFFFFF;
        for (let i = 0; i < bytes.length; i++) crc = this._crcTable[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
        return (crc ^ 0xFFFFFFFF) >>> 0;
    }

    zipStore(files) {
        const enc = new TextEncoder();
        const parts = [];
        const central = [];
        let offset = 0;
        files.forEach((f) => {
            const name = enc.encode(f.name);
            const data = enc.encode(f.text);
            const crc = this.crc32(data);
            const local = new DataView(new ArrayBuffer(30));
            local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0, true); local.setUint16(8, 0, true);
            local.setUint16(10, 0, true); local.setUint16(12, 0x21, true); local.setUint32(14, crc, true);
            local.setUint32(18, data.length, true); local.setUint32(22, data.length, true); local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
            parts.push(new Uint8Array(local.buffer), name, data);
            const cd = new DataView(new ArrayBuffer(46));
            cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0, true); cd.setUint16(10, 0, true);
            cd.setUint16(12, 0, true); cd.setUint16(14, 0x21, true); cd.setUint32(16, crc, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true);
            cd.setUint16(28, name.length, true); cd.setUint32(42, offset, true);
            central.push(new Uint8Array(cd.buffer), name);
            offset += 30 + name.length + data.length;
        });
        const cdSize = central.reduce((s, p) => s + p.length, 0);
        const end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
        end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
        const all = [...parts, ...central, new Uint8Array(end.buffer)];
        const total = all.reduce((s, p) => s + p.length, 0);
        const out = new Uint8Array(total);
        let pos = 0;
        all.forEach((p) => { out.set(p, pos); pos += p.length; });
        return out;
    }

    buildMarginXlsx(header, body) {
        const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const col = (i) => String.fromCharCode(65 + i);
        const numeric = (v) => v !== '' && !isNaN(Number(v)) && /^-?\d+(\.\d+)?$/.test(v);
        const rows = [header, ...body].map((r, ri) => '<row r="' + (ri + 1) + '">' + r.map((v, ci) => {
            const ref = col(ci) + (ri + 1);
            return numeric(v) && ri > 0 ? '<c r="' + ref + '"><v>' + v + '</v></c>' : '<c r="' + ref + '" t="inlineStr"><is><t>' + esc(v) + '</t></is></c>';
        }).join('') + '</row>').join('');
        const files = [
            { name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>' },
            { name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
            { name: 'xl/workbook.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Margin" sheetId="1" r:id="rId1"/></sheets></workbook>' },
            { name: 'xl/_rels/workbook.xml.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
            { name: 'xl/worksheets/sheet1.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + rows + '</sheetData></worksheet>' },
        ];
        return this.zipStore(files);
    }

    buildMarginPdf(header, body, title = 'Margin & Profitability') {
        const clean = (s) => String(s).replace(/[^\x20-\x7E]/g, '').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
        const padR = (s, n) => (String(s) + ' '.repeat(n)).slice(0, n);
        const padL = (s, n) => (' '.repeat(n) + String(s)).slice(-n);
        const line = (c) => padR(c[0], 26) + padL(c[1], 8) + padL(c[2], 15) + padL(c[3], 15) + padL(c[4], 15) + padL(c[5], 9);
        const cell = (v, i) => { const h = header[i]; if (h === 'Group' || h === 'Customer' || h === 'Orders') return v; if (h.includes('%')) return v + '%'; return 'Rs. ' + v; };
        const lines = [title, 'Range: ' + this.marginRangeText.replace(/[^\x20-\x7E]/g, '-'), '', line(header), '-'.repeat(93), ...body.map((r) => line(r.map(cell)))];
        const perPage = 50;
        const pages = [];
        for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
        if (!pages.length) pages.push(['No data']);
        const P = pages.length;
        const objs = [];
        objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
        const kids = pages.map((_, i) => (4 + 2 * i) + ' 0 R').join(' ');
        objs[2] = '<< /Type /Pages /Kids [' + kids + '] /Count ' + P + ' >>';
        objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>';
        pages.forEach((pl, i) => {
            const content = 'BT /F1 9 Tf 14 TL 40 800 Td ' + pl.map((t) => '(' + clean(t) + ') Tj T*').join(' ') + ' ET';
            objs[4 + 2 * i] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ' + (5 + 2 * i) + ' 0 R /Resources << /Font << /F1 3 0 R >> >> >>';
            objs[5 + 2 * i] = '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream';
        });
        const count = objs.length - 1;
        let pdf = '%PDF-1.4\n';
        const offsets = [];
        for (let n = 1; n <= count; n++) {
            offsets[n] = pdf.length;
            pdf += n + ' 0 obj\n' + objs[n] + '\nendobj\n';
        }
        const xref = pdf.length;
        pdf += 'xref\n0 ' + (count + 1) + '\n0000000000 65535 f \n';
        for (let n = 1; n <= count; n++) pdf += String(offsets[n]).padStart(10, '0') + ' 00000 n \n';
        pdf += 'trailer\n<< /Size ' + (count + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
        return new TextEncoder().encode(pdf);
    }

    async fetchReportCustomers() { return this.fetchReportMargin(); }

    get custRows() {
        const map = {};
        this.marginRangeOrders.forEach((o) => {
            const name = o.customer_id ? o.customer_id[1] : 'Not Set';
            const r = map[name] || (map[name] = { name, orders: 0, revenue: 0, last: null });
            r.orders += 1;
            r.revenue += o.amount_total || 0;
            if (o.created && (!r.last || o.created > r.last)) r.last = o.created;
        });
        const now = Date.now();
        return Object.values(map).map((r) => {
            const days = r.last ? (now - r.last.getTime()) / 86400000 : 0;
            const margin = r.revenue; // cost is not recorded yet, so margin equals revenue
            return {
                name: r.name, orders: r.orders, revenue: r.revenue, margin,
                gm: r.revenue ? (margin / r.revenue) * 100 : 0,
                avg: r.orders ? r.revenue / r.orders : 0,
                days,
                status: days > 180 ? 'CHURNED' : (r.orders > 1 ? 'REPEAT' : 'NEW'),
                ltv: r.revenue,
            };
        }).sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name));
    }

    get custKpis() {
        const rows = this.custRows;
        const orders = rows.reduce((s, r) => s + r.orders, 0);
        const revenue = rows.reduce((s, r) => s + r.revenue, 0);
        const churned = rows.filter((r) => r.status === 'CHURNED').length;
        return {
            active: rows.length,
            fresh: rows.filter((r) => r.orders === 1 && r.status !== 'CHURNED').length,
            repeat: rows.filter((r) => r.orders > 1).length,
            churned,
            churnPct: rows.length ? (churned / rows.length) * 100 : 0,
            orders, revenue,
            avgOrder: orders ? revenue / orders : 0,
            avgPerCustomer: rows.length ? orders / rows.length : 0,
        };
    }

    get custChart() {
        const rows = this.marginRangeOrders;
        const ym = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
        const keys = [...new Set(rows.filter((o) => o.created).map((o) => ym(o.created)))].sort();
        if (!keys.length) keys.push(ym(new Date()));
        const months = keys.map((k) => {
            const inMonth = rows.filter((o) => o.created && ym(o.created) === k);
            return { label: k, revenue: inMonth.reduce((s, o) => s + (o.amount_total || 0), 0), orders: inMonth.length };
        });
        const x0 = 56, x1 = 540, y0 = 20, y1 = 500;
        const topRev = Math.max(2, Math.ceil(Math.max(0, ...months.map((m) => m.revenue))));
        const topOrd = Math.max(2, Math.ceil(Math.max(0, ...months.map((m) => m.orders))));
        const YR = (v) => y1 - (v / topRev) * (y1 - y0);
        const YO = (v) => y1 - (v / topOrd) * (y1 - y0);
        const steps = (top) => Array.from({ length: 11 }, (_, i) => (top * i) / 10);
        const leftTicks = steps(topRev).map((v) => ({ label: '₹' + Math.round(v), y: YR(v) }));
        const rightTicks = steps(topOrd).map((v) => ({ label: String(Math.round(v * 10) / 10), y: YO(v) }));
        const group = (x1 - x0) / months.length;
        const dots = [];
        const groups = [];
        months.forEach((m, i) => {
            const cx = x0 + i * group + group / 2;
            dots.push({ cx, yRev: YR(m.revenue), yOrd: YO(m.orders), x0: x0 + i * group, label: m.label, revenue: m.revenue, orders: m.orders });
            groups.push({ x: cx, label: m.label });
        });
        return { leftTicks, rightTicks, dots, groups, months, group };
    }

    get custScatter() {
        const rows = this.custRows;
        const x0 = 56, x1 = 590, y0 = 20, y1 = 500;
        const rawOrd = Math.max(1, ...rows.map((r) => r.orders));
        const stepOrd = Math.max(1, Math.ceil(rawOrd / 10));
        const maxOrd = stepOrd * 10;
        const rawRev = Math.max(2, ...rows.map((r) => r.revenue));
        const topRev = Math.max(2, Math.ceil(rawRev));
        const X = (v) => x0 + (v / maxOrd) * (x1 - x0);
        const Y = (v) => y1 - (v / topRev) * (y1 - y0);
        const yTicks = Array.from({ length: 11 }, (_, i) => ({ label: '₹' + Math.round((topRev * i) / 10), y: Y((topRev * i) / 10) }));
        const xTicks = Array.from({ length: 11 }, (_, i) => ({ label: String(stepOrd * i), x: X(stepOrd * i) }));
        const points = rows.map((r) => ({ name: r.name, cx: X(r.orders), cy: Y(r.revenue) }));
        return { yTicks, xTicks, points };
    }

    setCustHover(i) { this.state.custHover = i; }

    get custHoverInfo() {
        const i = this.state.custHover;
        if (this.state.activePage !== 'report_customers' || i === null || i === undefined) return null;
        const d = this.custChart.dots[i];
        if (!d) return null;
        return { label: d.label, revenue: d.revenue.toFixed(2), orders: d.orders, left: ((d.x0 + this.custChart.group / 2) / 600) * 100 };
    }

    get custFiltered() {
        const q = (this.state.custSearch || '').toLowerCase();
        return this.custRows.filter((r) => !q || r.name.toLowerCase().includes(q));
    }

    get custPages() { return Math.max(1, Math.ceil(this.custFiltered.length / (this.state.custSize || 25))); }

    get custPaged() {
        const size = this.state.custSize || 25;
        const page = Math.min(this.state.custPage || 1, this.custPages);
        return this.custFiltered.slice((page - 1) * size, page * size);
    }

    get custFoot() {
        const total = this.custFiltered.length;
        const size = this.state.custSize || 25;
        const page = Math.min(this.state.custPage || 1, this.custPages);
        return { from: total ? (page - 1) * size + 1 : 0, to: Math.min(page * size, total), total };
    }

    prevCustPage() { if ((this.state.custPage || 1) > 1) this.state.custPage = (this.state.custPage || 1) - 1; }
    nextCustPage() { if ((this.state.custPage || 1) < this.custPages) this.state.custPage = (this.state.custPage || 1) + 1; }
    setCustSize(ev) { this.state.custSize = parseInt(ev.target.value, 10) || 25; this.state.custPage = 1; }
    setCustSearch(ev) { this.state.custSearch = ev.target.value; this.state.custPage = 1; }
    setCustDrill(name) { this.state.custDrill = this.state.custDrill === name ? null : name; }

    get custDrillSummary() {
        const name = this.state.custDrill || '';
        const orders = this.marginRangeOrders.filter((o) => (o.customer_id ? o.customer_id[1] : 'Not Set') === name);
        const rows = orders
            .slice()
            .sort((a, b) => (b.created ? b.created.getTime() : 0) - (a.created ? a.created.getTime() : 0))
            .map((o) => {
                const revenue = o.amount_total || 0;
                return { id: o.id, name: o.name, date: o.created ? o.created.toLocaleDateString('en-GB') : '', state: this.stateLabel(o.state), customer: name, revenue, cost: 0, margin: revenue, gm: revenue ? 100 : 0 };
            });
        const revenue = rows.reduce((s, r) => s + r.revenue, 0);
        const margin = revenue;
        const cust = this.custRows.find((r) => r.name === name);
        const buckets = {};
        orders.forEach((o) => {
            if (!o.created) return;
            const d = o.created;
            const day = (d.getDay() + 6) % 7;
            const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
            const k = this.isoDay(mon);
            buckets[k] = (buckets[k] || 0) + (o.amount_total || 0);
        });
        const weeks = Object.keys(buckets).sort().map((k) => ({ label: k, revenue: buckets[k] }));
        return {
            label: name, orders: rows.length, revenue, cost: 0, margin,
            gm: revenue ? (margin / revenue) * 100 : 0,
            avg: rows.length ? revenue / rows.length : 0,
            ltv: revenue,
            daysSince: cust ? cust.days : 0,
            rows, weeks,
        };
    }

    setCustWeekHover(i) { this.state.custWeekHover = i; }

    get custWeekChart() {
        const weeks = this.custDrillSummary.weeks;
        const W = 260, H = 110, pad = 10;
        const top = Math.max(2, Math.ceil(Math.max(0, ...weeks.map((w) => w.revenue))));
        const slot = weeks.length ? W / weeks.length : W;
        const points = weeks.map((w, i) => ({
            cx: i * slot + slot / 2,
            cy: H - pad - (w.revenue / top) * (H - 2 * pad),
            x0: i * slot, w: slot, label: w.label, revenue: w.revenue.toFixed(2),
        }));
        return { W, H, points };
    }

    get custWeekTip() {
        const i = this.state.custWeekHover;
        if (this.state.activePage !== 'report_customers' || i === null || i === undefined) return null;
        const p = this.custWeekChart.points[i];
        if (!p) return null;
        return { label: p.label, revenue: p.revenue, left: (p.cx / this.custWeekChart.W) * 100 };
    }

    exportCustomersAs(fmt) {
        const header = ['Customer', 'Orders', 'Revenue', 'Margin', 'GM %', 'Lifetime value'];
        const body = this.custRows.map((r) => [r.name, String(r.orders), r.revenue.toFixed(2), r.margin.toFixed(2), r.gm.toFixed(1), r.ltv.toFixed(2)]);
        if (fmt === 'csv') {
            const csv = [header, ...body].map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
            return this.saveBlob(csv, 'customer-performance.csv', 'text/csv');
        }
        if (fmt === 'xlsx') return this.saveBlob(this.buildMarginXlsx(header, body), 'customer-performance.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        if (fmt === 'pdf') return this.saveBlob(this.buildMarginPdf(header, body, 'Customer Performance'), 'customer-performance.pdf', 'application/pdf');
    }

    get marginRangeText() {
        const f = (s) => (s ? new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
        return f(this.state.marginFrom) + ' — ' + f(this.state.marginTo);
    }

    get marginPresets() {
        return [["today","Today"],["yesterday","Yesterday"],["last7","Last 7 Days"],["last30","Last 30 Days"],["thisMonth","This Month"],["lastMonth","Last Month"],["thisQuarter","This Quarter"],["lastQuarter","Last Quarter"],["ytd","YTD"],["thisYear","This Year"],["lastYear","Last Year"],["custom","Custom Range"]].map(([key, label]) => ({ key, label }));
    }

    setMarginPreset(key) {
        const now = new Date();
        const d = (y, m, day) => new Date(y, m, day);
        const iso = (x) => this.isoDay(x);
        const y = now.getFullYear();
        const m = now.getMonth();
        const day = now.getDate();
        const quarterStart = (mo) => Math.floor(mo / 3) * 3;
        let from = d(y, m, day);
        let to = d(y, m, day);
        if (key === "yesterday") { from = d(y, m, day - 1); to = d(y, m, day - 1); }
        if (key === "last7") from = d(y, m, day - 6);
        if (key === "last30") from = d(y, m, day - 29);
        if (key === "thisMonth") from = d(y, m, 1);
        if (key === "lastMonth") { from = d(y, m - 1, 1); to = d(y, m, 0); }
        if (key === "thisQuarter") from = d(y, quarterStart(m), 1);
        if (key === "lastQuarter") { from = d(y, quarterStart(m) - 3, 1); to = d(y, quarterStart(m), 0); }
        if (key === "ytd") from = d(y, 0, 1);
        if (key === "thisYear") { from = d(y, 0, 1); to = d(y, 11, 31); }
        if (key === "lastYear") { from = d(y - 1, 0, 1); to = d(y - 1, 11, 31); }
        this.state.marginPreset = key;
        this.state.marginCustom = key === "custom";
        if (key === "custom") this.state.marginCalStart = this.state.marginFrom || this.isoDay(now);
        if (key !== "custom") {
            this.state.marginFrom = iso(from);
            this.state.marginTo = iso(to);
            this.state.marginPage = 1;
        }
    }

    get marginFromDmy() { return this.dmy(this.state.marginFrom); }

    get marginToDmy() { return this.dmy(this.state.marginTo); }

    dmy(s) { if (!s) return ''; const [y, m, d] = s.split('-'); return d + '/' + m + '/' + y; }

    get marginCalMonths() {
        const from = this.state.marginFrom || '';
        const to = this.state.marginTo || '';
        const base = this.state.marginCalStart ? new Date(this.state.marginCalStart + 'T00:00:00') : new Date();
        const first = new Date(base.getFullYear(), base.getMonth(), 1);
        const make = (mf) => {
            const title = mf.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
            const lead = mf.getDay();
            const cells = [];
            for (let i = 0; i < 42; i++) {
                const dt = new Date(mf.getFullYear(), mf.getMonth(), 1 - lead + i);
                const iso = this.isoDay(dt);
                cells.push({ day: dt.getDate(), iso, inMonth: dt.getMonth() === mf.getMonth(), sel: iso === from || iso === to, inRange: !!from && !!to && iso >= from && iso <= to });
            }
            const weeks = [];
            for (let w = 0; w < 6; w++) weeks.push(cells.slice(w * 7, w * 7 + 7));
            return { title, weeks };
        };
        return [make(first), make(new Date(first.getFullYear(), first.getMonth() + 1, 1))];
    }

    shiftMarginCal(n) {
        const base = this.state.marginCalStart ? new Date(this.state.marginCalStart + 'T00:00:00') : new Date();
        const next = new Date(base.getFullYear(), base.getMonth() + n, 1);
        this.state.marginCalStart = this.isoDay(next);
    }

    pickMarginDay(iso) {
        if (!this.state.marginPick) {
            this.state.marginFrom = iso;
            this.state.marginTo = iso;
            this.state.marginPick = true;
        } else {
            let a = this.state.marginFrom;
            let b = iso;
            if (b < a) { const t = a; a = b; b = t; }
            this.state.marginFrom = a;
            this.state.marginTo = b;
            this.state.marginPick = false;
        }
        this.state.marginPreset = 'custom';
        this.state.marginPage = 1;
    }

    applyMarginRange() { this.state.marginRangeOpen = false; this.state.marginPage = 1; }

    cancelMarginRange() {
        this.state.marginRangeOpen = false;
        if (this.state.marginSaved) { this.state.marginFrom = this.state.marginSaved.from; this.state.marginTo = this.state.marginSaved.to; }
    }

    toggleMarginRange() {
        if (!this.state.marginRangeOpen) this.state.marginSaved = { from: this.state.marginFrom, to: this.state.marginTo };
        this.state.marginRangeOpen = !this.state.marginRangeOpen;
    }

    setMarginSize(ev) { this.state.marginPageSize = parseInt(ev.target.value, 10) || 10; this.state.marginPage = 1; }

    prevMarginPage() { this.state.marginPage = Math.max(1, (this.state.marginPage || 1) - 1); }

    nextMarginPage() { this.state.marginPage = Math.min(this.marginPages, (this.state.marginPage || 1) + 1); }

    setMarginField(field, ev) { this.state[field] = ev.target.value; this.state.marginPage = 1; }

    get marginGroupOptions() {
        return [
            { key: 'customer', label: 'Customer' }, { key: 'supplier', label: 'Supplier' }, { key: 'staff', label: 'Staff' },
            { key: 'vehicle', label: 'Vehicle Type' }, { key: 'journey', label: 'Journey Type' },
            { key: 'source', label: 'Source (Referrer)' }, { key: 'month', label: 'Month' },
        ];
    }

    get marginRangeOrdersOld() {
        const from = this.state.marginFrom ? new Date(this.state.marginFrom + 'T00:00:00') : null;
        const to = this.state.marginTo ? new Date(this.state.marginTo + 'T23:59:59') : null;
        return (this.state.marginOrders || []).filter((o) => o.created && (!from || o.created >= from) && (!to || o.created <= to));
    }

    marginKeyOf(o) {
        const g = this.state.marginGroup || 'customer';
        if (g === 'staff') return o.user_id ? o.user_id[1] : 'Unassigned';
        if (g === 'vehicle') return o.vehicle || 'Not Set';
        if (g === 'source') return o.enquiry_source || 'Not Set';
        if (g === 'month') return o.created ? o.created.toISOString().slice(0, 7) : 'Not Set';
        if (g === 'supplier') return o.driver || 'Not Set';
        if (g === 'journey') return 'Not Set';
        return o.customer_id ? o.customer_id[1] : 'Not Set';
    }

    // Supplier cost is not recorded in this app yet, so cost is 0 and margin equals revenue.
    get marginRows() {
        const map = {};
        this.marginRangeOrders.forEach((o) => {
            const k = this.marginKeyOf(o);
            map[k] = map[k] || { label: k, orders: 0, revenue: 0, cost: 0 };
            map[k].orders += 1;
            map[k].revenue += o.amount_total || 0;
        });
        return Object.values(map).map((r) => {
            const margin = r.revenue - r.cost;
            return { ...r, margin, gm: r.revenue ? (margin / r.revenue) * 100 : 0 };
        }).sort((a, b) => b.revenue - a.revenue);
    }

    get marginTotals() {
        const rows = this.marginRangeOrders;
        const revenue = rows.reduce((s, o) => s + (o.amount_total || 0), 0);
        return { orders: rows.length, revenue, cost: 0, margin: revenue, gm: revenue ? 100 : 0 };
    }

    get marginFiltered() {
        const q = (this.state.marginSearch || '').toLowerCase().trim();
        return this.marginRows.filter((r) => !q || String(r.label).toLowerCase().includes(q));
    }

    get marginSize() { return this.state.marginPageSize || 10; }

    get marginPages() { return Math.max(1, Math.ceil(this.marginFiltered.length / this.marginSize)); }

    get marginPaged() {
        const page = Math.min(this.state.marginPage || 1, this.marginPages);
        return this.marginFiltered.slice((page - 1) * this.marginSize, page * this.marginSize);
    }

    get marginChart() {
        const rows = this.marginRows.slice(0, 8);
        const max = Math.max(1, ...rows.map((r) => Math.max(r.revenue, r.cost, r.margin)));
        return rows.map((r) => ({ label: r.label, rev: (r.revenue / max) * 100, cost: (r.cost / max) * 100, mar: (r.margin / max) * 100, revAmt: r.revenue, costAmt: r.cost, marAmt: r.margin }));
    }

    // ── Reports > Summary: headline KPIs vs the previous period, period graph, period stats,
    //    sales staff performance and top vehicle / journey types, as on the reference. ──
    async fetchReportSummary() {
        const orders = await this.orm.searchRead('transporters.order', [],
            ['name', 'customer_id', 'state', 'stage', 'create_date', 'amount_total', 'amount_paid', 'user_id', 'leg_ids'], { limit: 5000 });
        const ids = orders.reduce((acc, o) => acc.concat(o.leg_ids || []), []);
        const legs = ids.length ? await this.orm.searchRead('transporters.order.leg', [['id', 'in', ids]], ['order_id', 'vehicle_type'], { limit: 10000 }) : [];
        this.state.sumOrders = orders.map((o) => ({ ...o, created: o.create_date ? new Date(o.create_date.replace(' ', 'T') + 'Z') : null }));
        const vt = {};
        legs.forEach((l) => { if (l.order_id && l.vehicle_type) vt[l.order_id[0]] = l.vehicle_type; });
        this.state.sumVehicle = vt;
    }

    // ── Reports > Volume & Passengers: orders, value and passengers per month with filters and CSV export. ──
    async fetchReportVolume() {
        const orders = await this.orm.searchRead('transporters.order', [],
            ['name', 'state', 'create_date', 'amount_total', 'pickup_location', 'user_id', 'customer_id', 'leg_ids'], { limit: 5000 });
        const ids = orders.reduce((acc, o) => acc.concat(o.leg_ids || []), []);
        const legs = ids.length ? await this.orm.searchRead('transporters.order.leg', [['id', 'in', ids]], ['order_id', 'vehicle_type'], { limit: 10000 }) : [];
        const vt = {};
        legs.forEach((l) => { if (l.order_id && l.vehicle_type) vt[l.order_id[0]] = l.vehicle_type; });
        // Passengers are not stored on orders yet, so every order counts 0 passengers for now.
        this.state.volOrders = orders.map((o) => ({
            id: o.id,
            name: o.name,
            state: o.state,
            amount: o.amount_total || 0,
            created: o.create_date ? new Date(o.create_date.replace(' ', 'T') + 'Z') : null,
            pickup: o.pickup_location || '',
            staff: o.user_id ? o.user_id[1] : 'Unassigned',
            customer: o.customer_id ? o.customer_id[1] : '',
            vehicle: vt[o.id] || '',
            pax: 0,
        }));
    }

    get volStateOptions() {
        return [
            { key: 'unconfirmed', label: 'Unconfirmed' }, { key: 'quote', label: 'Quote' },
            { key: 'confirmed', label: 'Confirmed' }, { key: 'completed', label: 'Completed' },
            { key: 'cancelled', label: 'Cancelled' },
        ];
    }

    get volStaffOptions() { return [...new Set((this.state.volOrders || []).map((o) => o.staff))].sort(); }
    get volVehicleOptions() { return [...new Set((this.state.volOrders || []).map((o) => o.vehicle).filter(Boolean))].sort(); }

    get volFilter() {
        if (this.state.volF) return this.state.volF;
        const n = new Date();
        return { from: new Date(n.getFullYear(), 0, 1), to: new Date(n.getFullYear(), n.getMonth(), n.getDate()), dateType: 'created', pickup: '', booked: 'any', priced: 'any', states: [], staffs: [], vehicles: [] };
    }

    setVolFilter(key, value) { this.state.volF = { ...this.volFilter, [key]: value }; }

    setVolDate(key, value) {
        if (!value) return;
        const [y, m, d] = value.split('-').map(Number);
        this.setVolFilter(key, new Date(y, m - 1, d));
    }

    toggleVolState(key) {
        const cur = this.volFilter.states;
        this.setVolFilter('states', cur.includes(key) ? cur.filter((s) => s !== key) : [...cur, key]);
    }

    get volFromStr() { return this.ymd(this.volFilter.from); }
    get volToStr() { return this.ymd(this.volFilter.to); }

    ymd(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

    get volRangeText() {
        const fmt = (d) => `${d.getDate()} ${d.toLocaleString('en-US', { month: 'short' })} ${d.getFullYear()}`;
        return `${fmt(this.volFilter.from)} — ${fmt(this.volFilter.to)}`;
    }

    get volRows() {
        const f = this.volFilter;
        const end = new Date(f.to.getFullYear(), f.to.getMonth(), f.to.getDate() + 1);
        const pick = f.pickup.trim().toLowerCase();
        const booked = ['confirmed', 'completed'];
        return (this.state.volOrders || []).filter((o) => o.created && o.created >= f.from && o.created < end
            && (!pick || o.pickup.toLowerCase().includes(pick))
            && (f.booked === 'any' || (f.booked === 'yes') === booked.includes(o.state))
            && (f.priced === 'any' || (f.priced === 'yes') === (o.amount > 0))
            && (!f.states.length || this.volAllowedStates(f).includes(o.state))
            && (!f.staffs.length || f.staffs.includes(o.staff))
            && (!f.vehicles.length || f.vehicles.includes(o.vehicle)));
    }

    get volMonths() {
        const f = this.volFilter;
        const rows = this.volRows;
        const end = new Date(f.to.getFullYear(), f.to.getMonth(), f.to.getDate() + 1);
        const out = [];
        for (let d = new Date(f.from.getFullYear(), f.from.getMonth(), 1); d < end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
            const next = new Date(d.getFullYear(), d.getMonth() + 1, 1);
            const inMonth = rows.filter((o) => o.created >= d && o.created < next);
            const orders = inMonth.length;
            const value = inMonth.reduce((s, o) => s + o.amount, 0);
            const pax = inMonth.reduce((s, o) => s + o.pax, 0);
            out.push({
                label: `${d.toLocaleString('en-US', { month: 'short' })} ${d.getFullYear()}`,
                orders, value, pax,
                avgValue: orders ? value / orders : 0,
                avgPax: orders ? pax / orders : 0,
            });
        }
        return out;
    }

    // ── Volume & Passengers date picker: same presets, calendar and Apply / Cancel as Conversion Rates. ──
    get volPresets() { return this.pickerPresets; }

    volPresetDates(key) {
        if (this.presetRange(key)) return this.presetRange(key);
        const n = new Date();
        const y = n.getFullYear(); const m = n.getMonth(); const d = n.getDate();
        const today = new Date(y, m, d);
        const q = Math.floor(m / 3) * 3;
        switch (key) {
            case '30': return { start: new Date(y, m, d - 29), end: today };
            case 'MONTH': return { start: new Date(y, m, 1), end: today };
            case 'LMONTH': return { start: new Date(y, m - 1, 1), end: new Date(y, m, 0) };
            case 'QTR': return { start: new Date(y, q, 1), end: today };
            case 'LQTR': return { start: new Date(y, q - 3, 1), end: new Date(y, q, 0) };
            case 'YTD': return { start: new Date(y, 0, 1), end: today };
            case 'YEAR': return { start: new Date(y, 0, 1), end: new Date(y, 11, 31) };
            case 'LYEAR': return { start: new Date(y - 1, 0, 1), end: new Date(y - 1, 11, 31) };
            case 'L12': return { start: new Date(y - 1, m, d + 1), end: today };
            default: { const r = this.pickerRange(); return { start: r.from, end: r.to }; }
        }
    }

    get volPickerText() {
        const p = this.state.volPicker;
        const f = (d) => (d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : '');
        return { start: f(p && p.start), end: f(p && p.end) };
    }

    // The shared date picker works on whichever report is open: Volume & Passengers or Sales Pipeline.
    get onPipePage() { return this.state.activePage === 'report_pipeline' && !!this.state.pipeFilter; }
    get onGraphPage() { return this.state.activePage === 'report_graphs' && !!this.state.gFilter; }

    pickerRange() {
        if (this.onGraphPage) {
            const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
            return { from: toDate(this.state.gFilter.from), to: toDate(this.state.gFilter.to) };
        }
        if (this.onPipePage) {
            const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
            return { from: toDate(this.state.pipeFilter.from), to: toDate(this.state.pipeFilter.to) };
        }
        return { from: this.volFilter.from, to: this.volFilter.to };
    }

    get pipeRangeText() {
        const r = this.pickerRange();
        const fmt = (d) => `${d.getDate()} ${d.toLocaleString('en-US', { month: 'short' })} ${d.getFullYear()}`;
        return `${fmt(r.from)} — ${fmt(r.to)}`;
    }

    openVolPicker() {
        const r = this.pickerRange();
        this.state.volPicker = { start: r.from, end: r.to, preset: 'custom', pick: 'start', view: new Date(r.to.getFullYear(), r.to.getMonth(), 1) };
    }

    toggleVolPicker() { if (this.state.volPicker) this.state.volPicker = null; else this.openVolPicker(); }

    closeVolPicker() { this.state.volPicker = null; }

    applyVolPicker() {
        const p = this.state.volPicker;
        if (!p) return;
        if (this.onGraphPage) {
            this.state.gFilter = { ...this.state.gFilter, from: this.ymd(p.start), to: this.ymd(p.end) };
        } else if (this.onPipePage) {
            const iso = (d) => this.ymd(d);
            this.state.pipeFilter = { ...this.state.pipeFilter, from: iso(p.start), to: iso(p.end) };
        } else {
            this.state.volF = { ...this.volFilter, from: p.start, to: p.end };
        }
        this.state.volPicker = null;
    }

    pickVolPreset(key) {
        const p = this.state.volPicker;
        if (!p) return;
        if (key === 'custom') { p.preset = 'custom'; return; }
        const r = this.volPresetDates(key);
        p.start = r.start; p.end = r.end; p.preset = key; p.pick = 'start';
        p.view = new Date(r.end.getFullYear(), r.end.getMonth(), 1);
    }

    pickVolDay(d) {
        const p = this.state.volPicker;
        if (!p) return;
        if (p.pick === 'start') { p.start = d; p.end = d; p.pick = 'end'; }
        else if (d < p.start) { p.end = p.start; p.start = d; p.pick = 'start'; }
        else { p.end = d; p.pick = 'start'; }
        p.preset = 'custom';
    }

    shiftVolView(n) {
        const p = this.state.volPicker;
        if (!p) return;
        p.view = new Date(p.view.getFullYear(), p.view.getMonth() + n, 1);
    }

    get volCalendars() {
        const p = this.state.volPicker;
        if (!p) return [];
        const same = (a, b) => a && b && a.getTime() === b.getTime();
        return [0, 1].map((k) => {
            const first = new Date(p.view.getFullYear(), p.view.getMonth() + k, 1);
            const lead = (first.getDay() + 6) % 7;
            const gridStart = new Date(first.getFullYear(), first.getMonth(), 1 - lead);
            const weeks = [];
            for (let w = 0; w < 6; w++) {
                const wk = [];
                for (let i = 0; i < 7; i++) {
                    const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + w * 7 + i);
                    const cls = ['tp_conv_day'];
                    if (d.getMonth() !== first.getMonth()) cls.push('tp_conv_day_out');
                    if (same(d, p.start) || same(d, p.end)) cls.push('tp_conv_day_sel');
                    else if (d > p.start && d < p.end) cls.push('tp_conv_day_in');
                    wk.push({ key: `${d.getTime()}`, label: d.getDate(), date: d, cls: cls.join(' ') });
                }
                weeks.push(wk);
            }
            return { title: first.toLocaleString('en-US', { month: 'short', year: 'numeric' }), weeks, showPrev: k === 0, showNext: k === 1 };
        });
    }

    // ── Volume & Passengers filter dropdowns (Status, Staff, Vehicle Type): open list, tick items, "All" when empty. ──
    get volStatusOptions() {
        return [
            { key: 'unopened', label: 'Unopened', states: [] }, { key: 'quote', label: 'Quote', states: ['quote'] },
            { key: 'priced', label: 'Priced', states: [] }, { key: 'reserved', label: 'Reserved', states: ['unconfirmed'] },
            { key: 'confirmed', label: 'Confirmed', states: ['confirmed'] }, { key: 'completed', label: 'Completed', states: ['completed'] },
            { key: 'cancelled', label: 'Cancelled', states: ['cancelled'] },
        ];
    }

    get volVehicleOpts() {
        return ['Saloon car', 'Executive car', 'MPV / People carrier', 'Minibus', 'Coach'].map((v) => ({ key: v, label: v }));
    }

    get volStaffOpts() { return this.volStaffOptions.map((s) => ({ key: s, label: s })); }

    volAllowedStates(f) { return this.volStatusOptions.filter((o) => f.states.includes(o.key)).flatMap((o) => o.states); }

    toggleVolDd(name) { this.state.volDd = this.state.volDd === name ? null : name; this.state.volDdQuery = ''; }

    toggleVolOpt(group, key) {
        const cur = this.volFilter[group];
        this.setVolFilter(group, cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key]);
    }

    volDdText(group, options) {
        const sel = this.volFilter[group];
        if (!sel.length) return 'All';
        return options.filter((o) => sel.includes(o.key)).map((o) => o.label).join(', ');
    }

    get volStatusText() { return this.volDdText('states', this.volStatusOptions); }
    // Shared helpers for the multi-select boxes: selected chips, clear ×, and the search text filter in the list.
    volSel(group, options) { return options.filter((o) => this.volFilter[group].includes(o.key)); }
    removeVolOpt(ev, group, key) { ev.stopPropagation(); this.toggleVolOpt(group, key); }
    clearVolOpts(ev, group) { ev.stopPropagation(); this.setVolFilter(group, []); }
    setVolDdQuery(ev) { this.state.volDdQuery = ev.target.value; }
    volDdList(options) {
        const q = (this.state.volDdQuery || '').trim().toLowerCase();
        return q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;
    }
    get volVehicleText() { return this.volDdText('vehicles', this.volVehicleOpts); }
    get volStaffText() { return this.volDdText('staffs', this.volStaffOpts); }

    // Clicking a bar lists that month's orders below the chart; clicking again closes it.
    setVolDrill(label) { this.state.volDrill = label; }
    // Clicking a Monthly Breakdown row opens its orders right under that row; clicking it again closes them.
    toggleVolMonth(label) { this.state.volDrill = this.state.volDrill === label ? null : label; }
    volStateText(k) { const o = this.volStatusOptions.find((s) => s.states.includes(k)); return o ? o.label : k; }

    // ── Reports > Sales Pipeline: funnel by stage, value, per-rep, response time, repeat customers, source and deal size ──
    async fetchReportPipeline() {
        const orders = await this.orm.searchRead('transporters.order', [],
            ['name', 'customer_id', 'user_id', 'state', 'stage', 'create_date', 'write_date', 'amount_total', 'enquiry_source', 'pickup_location'], { limit: 5000 });
        const iso = (s) => (s ? new Date(s.replace(' ', 'T') + 'Z') : null);
        this.state.pipeOrders = orders.map((o) => ({
            id: o.id, name: o.name,
            customer: o.customer_id ? o.customer_id[1] : '',
            staff: o.user_id ? o.user_id[1] : 'Unassigned',
            state: o.state, stage: o.stage || 'enquiry', amount: o.amount_total || 0,
            created: iso(o.create_date), updated: iso(o.write_date),
            source: o.enquiry_source || '', pickup: o.pickup_location || '',
        }));
        if (!this.state.pipeFilter) {
            const n = new Date();
            this.state.pipeFilter = { from: this.ymd(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 29)), to: this.ymd(n), staff: '', pickup: '', booked: 'any', priced: 'any' };
        }
    }

    setPipeFilter(key, val) { this.state.pipeFilter = { ...this.state.pipeFilter, [key]: val }; }

    get pipeStaffOptions() { return [...new Set((this.state.pipeOrders || []).map((o) => o.staff))].sort(); }

    get pipeRows() {
        const f = this.state.pipeFilter;
        if (!f) return [];
        const booked = ['unconfirmed', 'confirmed', 'completed'];
        const pk = (f.pickup || '').toLowerCase().trim();
        return (this.state.pipeOrders || []).filter((o) => {
            if (!o.created) return false;
            const d = this.ymd(o.created);
            if (d < f.from || d > f.to) return false;
            if (f.staff && o.staff !== f.staff) return false;
            if (pk && !o.pickup.toLowerCase().includes(pk)) return false;
            if (f.booked === 'yes' && !booked.includes(o.state)) return false;
            if (f.booked === 'no' && booked.includes(o.state)) return false;
            if (f.priced === 'yes' && !(o.amount > 0)) return false;
            if (f.priced === 'no' && o.amount > 0) return false;
            return true;
        });
    }

    get pipeStats() {
        const rows = this.pipeRows;
        const byStage = STAGE_DEFS.map((def) => {
            const rs = rows.filter((r) => r.stage === def.key);
            const total = rs.reduce((s, r) => s + r.amount, 0);
            return { ...def, count: rs.length, total, weighted: total * (def.probability / 100), rows: rs };
        });
        const get = (k) => byStage.find((s) => s.key === k);
        const open = byStage.filter((s) => s.key !== 'won' && s.key !== 'lost');
        const won = get('won').count;
        const lost = get('lost').count;
        const pct = (arr, p) => (arr.length ? arr[Math.min(arr.length - 1, Math.ceil(p * arr.length) - 1)] : null);
        const responses = rows
            .filter((r) => ['negotiating', 'won', 'lost'].includes(r.stage) && r.created && r.updated)
            .map((r) => (r.updated - r.created) / 86400000)
            .sort((a, b) => a - b);
        return {
            byStage,
            won, lost,
            wonValue: get('won').total,
            winRate: won + lost ? (won / (won + lost)) * 100 : 0,
            openCount: open.reduce((s, x) => s + x.count, 0),
            openTotal: open.reduce((s, x) => s + x.total, 0),
            weighted: open.reduce((s, x) => s + x.weighted, 0),
            p50: pct(responses, 0.5), p90: pct(responses, 0.9),
            total: rows.length,
        };
    }

    // Bar lengths scale to the biggest stage, so the largest bar fills the track.
    pipeBarPct(n) { const max = Math.max(1, ...this.pipeStats.byStage.map((s) => s.count)); return (n / max) * 100; }
    pipeValPct(v) { const max = Math.max(1, ...this.pipeStats.byStage.map((s) => s.total)); return (v / max) * 100; }
    pipeHasValue() { return this.pipeStats.byStage.some((s) => s.total > 0); }
    setPipeHover(k) { this.state.pipeHover = k; }
    // The tooltip sits over the end of its bar, kept inside the track.
    pipeTipLeft(n) { return Math.max(0, Math.min(this.pipeBarPct(n) - 30, 62)); }

    // ── Reports > Regional: export the scorecard as CSV, XLSX or PDF ──
    rExportRows() {
        const head = ['Region', 'Orders', 'Quotes', 'Confirmed', 'Conv %', 'Revenue', 'Margin', 'GM %', 'Avg order'];
        const body = this.rRegions.map((r) => [r.region, r.orders, r.quotes, r.confirmed, r.conv.toFixed(1), r.revenue.toFixed(2), r.margin.toFixed(2), r.gm.toFixed(1), r.avg.toFixed(2)]);
        return [head, ...body];
    }

    downloadFile(name, mime, text) {
        const url = URL.createObjectURL(new Blob([text], { type: mime }));
        const a = document.createElement('a');
        a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    exportRegional(kind) {
        const rows = this.rExportRows();
        const stamp = this.ymd(new Date());
        if (kind === 'csv') {
            const esc = (v) => { const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
            this.downloadFile('regional-' + stamp + '.csv', 'text/csv;charset=utf-8', rows.map((r) => r.map(esc).join(',')).join('\n'));
        } else if (kind === 'xlsx') {
            // SpreadsheetML workbook: Excel opens it directly from a .xls file.
            const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const cell = (v) => /^-?\d+(\.\d+)?$/.test(String(v))
                ? '<Cell><Data ss:Type="Number">' + v + '</Data></Cell>'
                : '<Cell><Data ss:Type="String">' + esc(v) + '</Data></Cell>';
            const xml = '<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Regional"><Table>'
                + rows.map((r) => '<Row>' + r.map(cell).join('') + '</Row>').join('') + '</Table></Worksheet></Workbook>';
            this.downloadFile('regional-' + stamp + '.xls', 'application/vnd.ms-excel', xml);
        } else if (kind === 'pdf') {
            window.print();
        }
    }

    // ── Reports > Driver Coverage: export the "All cells" table as CSV, XLSX or PDF ──
    // The cell data is not computed yet (the page shows its empty state), so the rows are empty
    // and the files contain the header row only until that data is wired in.
    get cvRows() { return []; }

    cvExportRows() {
        const head = ['Area', 'Vehicle Type', 'Status', 'Drivers', 'Vehicles', 'Proven', 'Allocations', 'Confirm %', 'Lag Hrs', 'Reply %', 'Win %'];
        return [head, ...this.cvRows];
    }

    exportCoverage(kind) {
        const rows = this.cvExportRows();
        const stamp = this.ymd(new Date());
        if (kind === 'csv') {
            const esc = (v) => { const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
            this.downloadFile('driver-coverage-' + stamp + '.csv', 'text/csv;charset=utf-8', rows.map((r) => r.map(esc).join(',')).join('\n'));
        } else if (kind === 'xlsx') {
            const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const cell = (v) => /^-?\d+(\.\d+)?$/.test(String(v))
                ? '<Cell><Data ss:Type="Number">' + v + '</Data></Cell>'
                : '<Cell><Data ss:Type="String">' + esc(v) + '</Data></Cell>';
            const xml = '<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Driver Coverage"><Table>'
                + rows.map((r) => '<Row>' + r.map(cell).join('') + '</Row>').join('') + '</Table></Worksheet></Workbook>';
            this.downloadFile('driver-coverage-' + stamp + '.xls', 'application/vnd.ms-excel', xml);
        } else if (kind === 'pdf') {
            window.print();
        }
    }

    // ── Reports > Regional: orders grouped by the place recorded in the pickup location ──
    // ── Regional date range: same picker as Conversion Rates (presets, two calendars, Apply / Cancel). ──
    get rPresets() { return this.pickerPresets; }

    rParse(iso) {
        const [y, m, d] = iso.split('-').map(Number);
        return new Date(y, m - 1, d);
    }

    rPresetDates(key) {
        if (this.presetRange(key)) return this.presetRange(key);
        const n = new Date();
        const y = n.getFullYear(); const m = n.getMonth(); const d = n.getDate();
        const today = new Date(y, m, d);
        switch (key) {
            case '30': return { start: new Date(y, m, d - 29), end: today };
            case '90': return { start: new Date(y, m, d - 89), end: today };
            case 'MONTH': return { start: new Date(y, m, 1), end: today };
            case 'LMONTH': return { start: new Date(y, m - 1, 1), end: new Date(y, m, 0) };
            case 'QTR': return { start: new Date(y, Math.floor(m / 3) * 3, 1), end: today };
            case 'YTD': return { start: new Date(y, 0, 1), end: today };
            default: return { start: new Date(y, 0, 1), end: new Date(y, 11, 31) };
        }
    }

    get rRangeText() {
        const f = this.state.rFilter;
        const fmt = (d) => `${d.getDate()} ${d.toLocaleString('en-US', { month: 'short' })} ${d.getFullYear()}`;
        return `${fmt(this.rParse(f.from))} — ${fmt(this.rParse(f.to))}`;
    }

    get rPickerText() {
        const p = this.state.rPicker;
        const f = (d) => (d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : '');
        return { start: f(p && p.start), end: f(p && p.end) };
    }

    toggleRPicker() {
        if (this.state.rPicker) { this.state.rPicker = null; return; }
        const f = this.state.rFilter;
        const start = this.rParse(f.from);
        const end = this.rParse(f.to);
        this.state.rPicker = { start, end, preset: f.preset || 'custom', pick: 'start', view: new Date(end.getFullYear(), end.getMonth(), 1) };
    }

    closeRPicker() { this.state.rPicker = null; }

    applyRPicker() {
        const p = this.state.rPicker;
        if (!p) return;
        this.state.rFilter.from = this.ymd(p.start);
        this.state.rFilter.to = this.ymd(p.end);
        this.state.rFilter.preset = p.preset;
        this.state.rPicker = null;
    }

    pickRPreset(key) {
        const p = this.state.rPicker;
        if (!p) return;
        if (key === 'custom') { p.preset = 'custom'; return; }
        const r = this.rPresetDates(key);
        p.start = r.start; p.end = r.end; p.preset = key; p.pick = 'start';
        p.view = new Date(r.end.getFullYear(), r.end.getMonth(), 1);
    }

    pickRDay(d) {
        const p = this.state.rPicker;
        if (!p) return;
        if (p.pick === 'start') { p.start = d; p.end = d; p.pick = 'end'; }
        else if (d < p.start) { p.end = p.start; p.start = d; p.pick = 'start'; }
        else { p.end = d; p.pick = 'start'; }
        p.preset = 'custom';
    }

    shiftRView(n) {
        const p = this.state.rPicker;
        if (!p) return;
        p.view = new Date(p.view.getFullYear(), p.view.getMonth() + n, 1);
    }

    get rCalendars() { return this.buildCalendars(this.state.rPicker); }

    buildCalendars(p) {
        if (!p) return [];
        const same = (a, b) => a && b && a.getTime() === b.getTime();
        return [0, 1].map((k) => {
            const first = new Date(p.view.getFullYear(), p.view.getMonth() + k, 1);
            const lead = (first.getDay() + 6) % 7;
            const gridStart = new Date(first.getFullYear(), first.getMonth(), 1 - lead);
            const weeks = [];
            for (let w = 0; w < 6; w++) {
                const wk = [];
                for (let i = 0; i < 7; i++) {
                    const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + w * 7 + i);
                    const cls = ['tp_conv_day'];
                    if (d.getMonth() !== first.getMonth()) cls.push('tp_conv_day_out');
                    if (same(d, p.start) || same(d, p.end)) cls.push('tp_conv_day_sel');
                    else if (d > p.start && d < p.end) cls.push('tp_conv_day_in');
                    wk.push({ key: `${d.getTime()}`, label: d.getDate(), date: d, cls: cls.join(' ') });
                }
                weeks.push(wk);
            }
            return { title: first.toLocaleString('en-US', { month: 'short', year: 'numeric' }), weeks, showPrev: k === 0, showNext: k === 1 };
        });
    }

    async fetchReportRegional() {
        const orders = await this.orm.searchRead('transporters.order', [],
            ['name', 'state', 'create_date', 'amount_total', 'pickup_location'], { limit: 5000 });
        this.state.rOrders = orders.map((o) => ({
            id: o.id, status: o.state, pickup: o.pickup_location || '', amount: o.amount_total || 0,
            created: o.create_date ? new Date(o.create_date.replace(' ', 'T') + 'Z') : null,
        }));
        if (!this.state.rFilter) {
            const n = new Date();
            this.state.rFilter = { from: this.ymd(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 89)), to: this.ymd(n), level: 'county', groupBy: 'structured', preset: '90',
                statuses: ['quote', 'unconfirmed', 'confirmed', 'completed', 'cancelled'], booked: 'any', priced: 'any' };
            this.state.rSearch = '';
        }
    }

    async fetchReportRegionalInsights() {
        const orders = await this.orm.searchRead('transporters.order', [],
            ['name', 'state', 'create_date', 'amount_total', 'pickup_location'], { limit: 5000 });
        const ids = orders.map((o) => o.id);
        const legs = ids.length ? await this.orm.searchRead('transporters.order.leg', [['order_id', 'in', ids]], ['order_id', 'vehicle_type'], { limit: 10000 }) : [];
        const vt = {};
        legs.forEach((l) => { if (l.order_id && l.vehicle_type && !vt[l.order_id[0]]) vt[l.order_id[0]] = l.vehicle_type; });
        this.state.riRows = orders.map((o) => ({
            id: o.id, status: o.state, pickup: o.pickup_location || '', amount: o.amount_total || 0,
            created: o.create_date ? new Date(o.create_date.replace(' ', 'T') + 'Z') : null,
            vehicle: vt[o.id] || 'Unknown',
        }));
        if (!this.state.riFilter) this.state.riFilter = { weeks: 12 };
    }

    setRiWeeks(ev) { this.state.riFilter = { ...this.state.riFilter, weeks: Number(ev.target.value) }; }
    riMoney(v) { return '₹' + Number(v || 0).toFixed(2); }
    riPct(v) { return Number(v || 0).toFixed(1) + '%'; }

    get riRowsInRange() {
        const weeks = this.state.riFilter ? this.state.riFilter.weeks : 12;
        const since = new Date();
        since.setDate(since.getDate() - weeks * 7);
        return (this.state.riRows || []).filter((o) => o.created && o.created >= since);
    }

    // Regions are read from the pickup text, as on the Regional report; orders without one are "Unassigned".
    get riRegions() {
        const map = {};
        this.riRowsInRange.forEach((o) => {
            let k = this.regionOf(o.pickup, 'county');
            if (k === 'Unknown region') k = 'Unassigned';
            const m = map[k] || (map[k] = { region: k, orders: 0, revenue: 0, cost: 0 });
            m.orders += 1;
            m.revenue += o.amount;
        });
        return Object.values(map)
            .map((m) => ({ ...m, margin: m.revenue - m.cost, gm: m.revenue ? ((m.revenue - m.cost) / m.revenue) * 100 : 0 }))
            .sort((a, b) => b.orders - a.orders);
    }

    get riHasRegions() { return this.riRegions.some((r) => r.region !== 'Unassigned'); }

    get riVehicles() {
        const map = {};
        this.riRowsInRange.forEach((o) => {
            const m = map[o.vehicle] || (map[o.vehicle] = { name: o.vehicle, orders: 0, revenue: 0 });
            m.orders += 1;
            m.revenue += o.amount;
        });
        return Object.values(map).sort((a, b) => b.orders - a.orders);
    }

    get riChart() {
        const regs = this.riRegions;
        const L = 40; const R = 765; const T = 20; const B = 330;
        // Y axis is each region's share of the range's orders (0 to 1.0), as on the live chart.
        const total = regs.reduce((s, r) => s + r.orders, 0) || 1;
        const ticks = Array.from({ length: 11 }, (_, i) => ({ k: `t${i}`, y: B - (B - T) * (i / 10), label: (i / 10).toFixed(1) }));
        const n = regs.length;
        const pts = regs.map((r, i) => ({
            k: r.region, label: r.region, orders: r.orders,
            x: L + ((R - L) * (i + 0.5)) / Math.max(1, n), y: B - ((B - T) * (r.orders / total)),
        }));
        const path = pts.map((p) => `${p.x},${p.y}`).join(' ');
        return { L, R, T, B, ticks, pts, path };
    }

    async fetchReportLeadSource() {
        const orders = await this.orm.searchRead('transporters.order', [],
            ['name', 'state', 'create_date', 'amount_total', 'enquiry_source'], { limit: 5000 });
        const companies = await this.orm.searchRead('res.company', [], ['name'], { limit: 1 });
        this.state.lsRows = orders.map((o) => ({
            id: o.id, status: o.state, source: o.enquiry_source || '', amount: o.amount_total || 0,
            created: o.create_date ? new Date(o.create_date.replace(' ', 'T') + 'Z') : null,
        }));
        this.state.lsCompany = companies.length ? companies[0].name : 'Company';
        if (!this.state.lsFilter) this.state.lsFilter = { weeks: 12 };
    }

    setLsWeeks(ev) { this.state.lsFilter = { ...this.state.lsFilter, weeks: Number(ev.target.value) }; }
    lsMoney(v) { return '₹' + Number(v || 0).toFixed(2); }
    lsPct(v) { return Number(v || 0).toFixed(0) + '%'; }

    get lsRowsInRange() {
        const weeks = this.state.lsFilter ? this.state.lsFilter.weeks : 12;
        const since = new Date();
        since.setDate(since.getDate() - weeks * 7);
        return (this.state.lsRows || []).filter((o) => o.created && o.created >= since);
    }

    get lsChannels() {
        const labels = { website: 'Website', email: 'Email', phone: 'Phone', walk_in: 'Walk-in', live_chat: 'Live chat', ai_chatbot: 'AI chatbot', hire_a_bus: 'Hire A Bus', other: 'Other', referral: 'Referral', repeat_customer: 'Repeat Customer' };
        const map = {};
        this.lsRowsInRange.forEach((o) => {
            const k = o.source ? (labels[o.source] || o.source) : '(direct)';
            const m = map[k] || (map[k] = { channel: k, enquiries: 0, bookings: 0, revenue: 0, cost: 0 });
            m.enquiries += 1;
            if (o.status === 'confirmed' || o.status === 'completed') m.bookings += 1;
            m.revenue += o.amount;
        });
        return Object.values(map)
            .map((m) => ({ ...m, conv: m.enquiries ? (m.bookings / m.enquiries) * 100 : 0, margin: m.revenue - m.cost }))
            .sort((a, b) => b.enquiries - a.enquiries);
    }

    get lsShare() {
        const ch = this.lsChannels;
        const named = ch.filter((c) => c.channel !== '(direct)');
        const total = named.reduce((s, c) => s + c.enquiries, 0);
        return total && named.length ? (named[0].enquiries / total) * 100 : 0;
    }

    get lsCompanyTotal() { return this.lsRowsInRange.reduce((s, o) => s + o.amount, 0); }

    // Revenue per week, oldest first; one bucket per week of the selected range.
    get lsWeekly() {
        const weeks = this.state.lsFilter ? this.state.lsFilter.weeks : 12;
        const n = new Date();
        const start = new Date(n.getFullYear(), n.getMonth(), n.getDate());
        start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - (weeks - 1) * 7);
        const buckets = Array.from({ length: weeks }, (_, i) => {
            const s = new Date(start);
            s.setDate(s.getDate() + i * 7);
            return { start: s, end: new Date(s.getTime() + 7 * 864e5), label: s.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), revenue: 0 };
        });
        (this.state.lsRows || []).forEach((o) => {
            if (!o.created) return;
            const b = buckets.find((x) => o.created >= x.start && o.created < x.end);
            if (b) b.revenue += o.amount;
        });
        return buckets;
    }

    get lsChart() {
        const pts = this.lsWeekly;
        const L = 40; const R = 752; const T = 10; const B = 350;
        const maxV = Math.max(1, ...pts.map((p) => p.revenue));
        const ticks = Array.from({ length: 11 }, (_, i) => ({ k: `t${i}`, y: B - (B - T) * (i / 10), label: ((maxV * i) / 10).toFixed(1) }));
        const n = pts.length;
        const xy = pts.map((p, i) => ({
            k: `w${i}`, label: p.label,
            x: n > 1 ? L + ((R - L) * i) / (n - 1) : (L + R) / 2,
            y: B - ((B - T) * p.revenue) / maxV,
        }));
        const line = xy.map((p) => `${p.x},${p.y}`).join(' ');
        const area = xy.length ? `${xy[0].x},${B} ${line} ${xy[xy.length - 1].x},${B}` : '';
        return { L, R, T, B, ticks, xy, line, area };
    }
    lsHoverAt(ev) {
        const svg = ev.currentTarget.querySelector('svg');
        if (!svg) return;
        const rect = svg.getBoundingClientRect();
        const x = ((ev.clientX - rect.left) * 763) / rect.width;
        let best = null; let bd = Infinity;
        this.lsChart.xy.forEach((p, i) => { const d = Math.abs(p.x - x); if (d < bd) { bd = d; best = i; } });
        if (best !== this.state.lsHover) this.state.lsHover = best;
    }

    lsHoverOut() { this.state.lsHover = null; }

    get lsTip() {
        const i = this.state.lsHover;
        const pts = this.lsChart.xy;
        if (i === null || i === undefined || !pts[i]) return null;
        const p = pts[i];
        const w = this.lsWeekly[i];
        const cls = p.x < 90 ? 'tp_li_tip_l' : (p.x > 673 ? 'tp_li_tip_rr' : '');
        return { x: p.x, y: p.y, label: p.label, value: String(Math.round(Number(w.revenue || 0) * 100) / 100), cls };
    }
    get rStatusOptions() {
        return [
            { key: 'quote', label: 'Quote', states: ['quote'] },
            { key: 'unconfirmed', label: 'Reserved', states: ['unconfirmed'] },
            { key: 'confirmed', label: 'Confirmed', states: ['confirmed'] },
            { key: 'completed', label: 'Completed', states: ['completed'] },
            { key: 'cancelled', label: 'Cancelled', states: ['cancelled'] },
        ];
    }

    setRFilter(key, val) { this.state.rFilter = { ...this.state.rFilter, [key]: val }; }
    toggleRStatus(key) {
        const cur = this.state.rFilter.statuses;
        this.setRFilter('statuses', cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]);
    }
    setRSearch(ev) { this.state.rSearch = ev.target.value; }
    toggleRDd() {
        this.state.rDd = !this.state.rDd;
        this.state.rDdQuery = '';
    }
    get rSel() { return this.rStatusOptions.filter((o) => this.state.rFilter.statuses.includes(o.key)); }
    removeRStatus(ev, key) { ev.stopPropagation(); this.toggleRStatus(key); }
    clearRStatus(ev) { ev.stopPropagation(); this.setRFilter('statuses', []); }
    setRDdQuery(ev) { this.state.rDdQuery = ev.target.value; }
    get rDdList() {
        const q = (this.state.rDdQuery || '').trim().toLowerCase();
        const all = this.rStatusOptions;
        return q ? all.filter((o) => o.label.toLowerCase().includes(q)) : all;
    }

    // Orders inside the date range, status, booked and priced filters.
    get rRows() {
        const f = this.state.rFilter;
        if (!f) return [];
        const sts = this.rStatusOptions.filter((o) => f.statuses.includes(o.key)).flatMap((o) => o.states);
        const booked = (s) => s === 'confirmed' || s === 'completed';
        return (this.state.rOrders || []).filter((o) => {
            if (!o.created) return false;
            const d = this.ymd(o.created);
            if (d < f.from || d > f.to) return false;
            if (!sts.includes(o.status)) return false;
            if (f.booked === 'booked' && !booked(o.status)) return false;
            if (f.booked === 'not' && booked(o.status)) return false;
            if (f.priced === 'priced' && !(o.amount > 0)) return false;
            if (f.priced === 'not' && o.amount > 0) return false;
            return true;
        });
    }

    // Region name from the comma-separated pickup text: town = first part, county/district = second, country = last.
    regionOf(pickup, level) {
        const parts = (pickup || '').split(',').map((p) => p.trim()).filter(Boolean);
        if (!parts.length) return 'Unknown region';
        if (level === 'country') return parts[parts.length - 1];
        if (level === 'county' || level === 'district') return parts[1] || parts[0];
        return parts[0];
    }

    get rRegions() {
        const f = this.state.rFilter;
        if (!f) return [];
        const map = {};
        this.rRows.forEach((o) => {
            const k = this.regionOf(o.pickup, f.level);
            const m = map[k] || (map[k] = { region: k, orders: 0, quotes: 0, confirmed: 0, revenue: 0, margin: 0 });
            m.orders += 1;
            if (o.status === 'quote') m.quotes += 1;
            if (o.status === 'confirmed' || o.status === 'completed') m.confirmed += 1;
            m.revenue += o.amount;
            m.margin += o.amount; // cost is not recorded yet, so margin equals revenue
        });
        const q = (this.state.rSearch || '').trim().toLowerCase();
        return Object.values(map)
            .map((m) => ({ ...m, conv: m.orders ? (m.confirmed / m.orders) * 100 : 0, gm: m.revenue ? (m.margin / m.revenue) * 100 : 0, avg: m.orders ? m.revenue / m.orders : 0 }))
            .filter((m) => !q || m.region.toLowerCase().includes(q))
            .sort((a, b) => b.orders - a.orders);
    }

    get rShowN() { return this.state.rShow || 25; }
    get rSorted() {
        const key = this.state.rSortKey || 'orders';
        const dir = this.state.rSortDir || -1;
        return [...this.rRegions].sort((a, b) => {
            const va = a[key];
            const vb = b[key];
            if (typeof va === 'string') return dir * va.localeCompare(vb);
            return dir * (va - vb);
        });
    }
    get rPageCount() { return Math.max(1, Math.ceil(this.rSorted.length / this.rShowN)); }
    get rPageIdx() { return Math.min(this.state.rPage || 0, this.rPageCount - 1); }
    get rTableRows() { const n = this.rShowN; const p = this.rPageIdx; return this.rSorted.slice(p * n, p * n + n); }
    get rRange() {
        const total = this.rSorted.length;
        if (!total) return { from: 0, to: 0, total: 0 };
        const n = this.rShowN; const p = this.rPageIdx;
        return { from: p * n + 1, to: Math.min(total, (p + 1) * n), total };
    }
    setRShow(ev) { this.state.rShow = Number(ev.target.value); this.state.rPage = 0; }
    rPrevPage() { this.state.rPage = Math.max(0, this.rPageIdx - 1); }
    rNextPage() { this.state.rPage = Math.min(this.rPageCount - 1, this.rPageIdx + 1); }
    sortR(key) {
        const cur = this.state.rSortKey || 'orders';
        if (cur === key) this.state.rSortDir = -(this.state.rSortDir || -1);
        else { this.state.rSortKey = key; this.state.rSortDir = key === 'region' ? 1 : -1; }
    }
    sortOn(key) { return (this.state.rSortKey || 'orders') === key; }
    sortMark(key) {
        if ((this.state.rSortKey || 'orders') !== key) return ' ⇅';
        return (this.state.rSortDir || -1) < 0 ? ' ▼' : ' ▲';
    }

    get rComp() {
        const L = 150; const R = 580; const T = 56; const B = 270;
        const cats = this.rBars;
        const maxV = Math.max(2, ...cats.map((r) => Math.max(r.revenue, r.margin)));
        const scale = (v) => L + ((R - L) * v) / maxV;
        const band = (B - T) / Math.max(1, cats.length);
        const series = [
            { key: 'rev', fill: '#5b9cf0', val: (r) => r.revenue },
            { key: 'cost', fill: '#e35d5d', val: () => 0 },
            { key: 'mar', fill: '#4fb35a', val: (r) => r.margin },
        ];
        const ticks = Array.from({ length: 11 }, (_, i) => ({ k: `t${i}`, x: L + ((R - L) * i) / 10, label: `₹${Math.round((maxV * i) / 10)}` }));
        const rowsOut = cats.map((r, ci) => {
            const top = T + ci * band;
            const bh = band * 0.2;
            return {
                k: r.region, name: r.region, ly: top + band / 2 + 4,
                rects: series.map((s, si) => ({ k: s.key, x: L, y: top + band * 0.2 + si * (bh + 2), w: Math.max(0, scale(s.val(r)) - L), h: bh, fill: s.fill })),
            };
        });
        return { L, R, T, B, ticks, cats: rowsOut };
    }

    get rPageNums() { return Array.from({ length: this.rPageCount }, (_, i) => ({ k: `p${i}`, n: i + 1, idx: i })); }
    setRPage(i) { this.state.rPage = i; }

    get rScatter() {
        const regs = this.rRegions;
        const xMax = Math.max(2, ...regs.map((r) => r.orders)) * 2;
        const yMax = Math.max(1, ...regs.map((r) => r.gm));
        const L = 40; const R = 340; const T = 12; const B = 252;
        const steps = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
        return {
            ticksY: steps.map((i) => ({ k: `y${i}`, y: B - ((B - T) * i) / 10, label: `${Math.round((yMax * i) / 10)}%` })),
            ticksX: [],
            dots: regs.map((r) => ({ k: r.region, x: L + ((R - L) * r.orders) / xMax, y: B - ((B - T) * r.gm) / yMax, orders: r.orders, gm: r.gm.toFixed(1), name: r.region })),
            L, R, T, B,
        };
    }

    get rBars() {
        const regs = this.rRegions.slice(0, 10);
        const max = Math.max(1, ...regs.map((r) => r.orders));
        return regs.map((r) => ({ ...r, pct: (r.orders / max) * 100 }));
    }

    get rTiles() {
        const rows = this.rRows;
        const level = this.state.rFilter.level;
        const revenue = rows.reduce((s, o) => s + o.amount, 0);
        const quotes = rows.filter((o) => o.status === 'quote').length;
        const confirmed = rows.filter((o) => o.status === 'confirmed' || o.status === 'completed').length;
        const regs = this.rRegions;
        const top = regs.find((r) => r.region !== 'Unknown region');
        const placed = rows.filter((o) => this.regionOf(o.pickup, level) !== 'Unknown region').length;
        return {
            regions: regs.length, orders: rows.length,
            placedPct: rows.length ? (placed / rows.length) * 100 : 0, notPlaced: rows.length - placed,
            revenue, margin: revenue, gm: revenue ? 100 : 0,
            confirmed, quotes, conv: quotes + confirmed ? (confirmed / (quotes + confirmed)) * 100 : 0,
            top: top ? top.region : '—', topOrders: top ? top.orders : 0,
        };
    }

    // ── Reports > Order Graphs: orders per day by status (stacked area), or one line per staff when split ──
    async fetchReportGraphs() {
        const orders = await this.orm.searchRead('transporters.order', [],
            ['name', 'state', 'create_date', 'amount_total', 'user_id'], { limit: 5000 });
        this.state.gOrders = orders.map((o) => ({
            id: o.id,
            status: o.state,
            created: o.create_date ? new Date(o.create_date.replace(' ', 'T') + 'Z') : null,
            amount: o.amount_total || 0,
            staff: o.user_id ? o.user_id[1] : 'Unassigned',
        }));
        if (!this.state.gFilter) {
            const n = new Date();
            this.state.gFilter = { from: this.ymd(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 29)), to: this.ymd(n), display: 'count', statuses: ['quote'], staff: '', separate: false };
        }
    }

    setGFilter(key, val) { this.state.gFilter = { ...this.state.gFilter, [key]: val }; }
    toggleGStatus(key) {
        const cur = this.state.gFilter.statuses;
        this.setGFilter('statuses', cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]);
    }
    toggleGSeparate() { this.setGFilter('separate', !this.state.gFilter.separate); }

    get graphStatusOptions() {
        return [
            { key: 'quote', label: 'Quotes', color: '#5d9cec', states: ['quote'] },
            { key: 'unconfirmed', label: 'Reserved', color: '#f0962d', states: ['unconfirmed'] },
            { key: 'confirmed', label: 'Confirmed', color: '#34a853', states: ['confirmed'] },
            { key: 'completed', label: 'Done', color: '#7c5cd6', states: ['completed'] },
            { key: 'cancelled', label: 'Cancelled', color: '#e5534b', states: ['cancelled'] },
        ];
    }

    get gStaffOptions() { return [...new Set((this.state.gOrders || []).map((o) => o.staff))].sort(); }

    // Orders inside the date range and staff filter (status is applied per series).
    get gRows() {
        const f = this.state.gFilter;
        if (!f) return [];
        return (this.state.gOrders || []).filter((o) => {
            if (!o.created) return false;
            const d = this.ymd(o.created);
            if (d < f.from || d > f.to) return false;
            if (f.staff && o.staff !== f.staff) return false;
            return true;
        });
    }

    // Tiles: count of orders in each status, shown as a dash when there are none.
    get gTiles() {
        const rows = this.gRows;
        // Four tiles as in the reference: Quotes, Reserved, Confirmed, Jobs Done.
        const tiles = [
            { key: 'quote', label: 'Quotes', states: ['quote'] },
            { key: 'unconfirmed', label: 'Reserved', states: ['unconfirmed'] },
            { key: 'confirmed', label: 'Confirmed', states: ['confirmed'] },
            { key: 'completed', label: 'Jobs Done', states: ['completed'] },
        ];
        return tiles.map((o) => {
            const n = rows.filter((r) => o.states.includes(r.status)).length;
            return { key: o.key, label: o.label, text: n ? String(n) : '—' };
        });
    }

    get gChart() {
        const f = this.state.gFilter;
        const W = 760; const L = 44; const R = 16; const T = 16; const H = 300; const B = 60;
        const pw = W - L - R; const ph = H - T - B;
        const days = [];
        const end = new Date(f.to.split('-')[0], f.to.split('-')[1] - 1, f.to.split('-')[2]);
        for (let d = new Date(f.from.split('-')[0], f.from.split('-')[1] - 1, f.from.split('-')[2]); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
            days.push(this.ymd(d));
        }
        const n = days.length;
        const rows = this.gRows;
        const PALETTE = ['#5d9cec', '#f0962d', '#34a853', '#7c5cd6', '#e5534b', '#0ea5e9', '#a16207', '#db2777'];
        const defs = f.separate
            ? [...new Set(rows.map((r) => r.staff))].sort().map((s, i) => ({ key: s, label: s, color: PALETTE[i % PALETTE.length], stacked: false, match: (r) => r.staff === s }))
            : this.graphStatusOptions.filter((o) => f.statuses.includes(o.key))
                .map((o) => ({ key: o.key, label: o.label, color: o.color, stacked: true, match: (r) => o.states.includes(r.status) }));
        const valueOf = (r) => (f.display === 'value' ? r.amount : 1);
        const series = defs.map((def) => ({ ...def, vals: days.map((d) => rows.filter((r) => this.ymd(r.created) === d && def.match(r)).reduce((s, r) => s + valueOf(r), 0)) }));
        // Stacked series build on each other; split series are drawn on their own.
        const tops = days.map(() => 0);
        const stackedSeries = series.map((s) => {
            const bottom = [...tops];
            s.vals.forEach((v, i) => { tops[i] += v; });
            return { ...s, bottom, top: [...tops] };
        });
        const raw = series.length ? Math.max(...series.map((s) => Math.max(0, ...s.vals)), ...tops) : 0;
        const yMax = Math.max(3, Math.ceil(raw / 3) * 3);
        const x = (i) => (n > 1 ? L + (i * pw) / (n - 1) : L + pw / 2);
        const y = (v) => T + ph - (v / yMax) * ph;
        const pts = (vals) => vals.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`);
        const areas = stackedSeries.map((s) => {
            const top = s.top.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`);
            const bot = s.bottom.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).reverse();
            return { key: s.key, label: s.label, color: s.color, area: `M ${top.join(' L ')} L ${bot.join(' L ')} Z`, line: `M ${pts(s.top).join(' L ')}` };
        });
        const splitLines = series.filter((s) => !s.stacked).map((s) => ({ key: s.key, label: s.label, color: s.color, area: '', line: `M ${pts(s.vals).join(' L ')}` }));
        const yTicks = [0, 1, 2, 3].map((k) => ({ key: k, y: y((yMax * k) / 3), label: String(Math.round((yMax * k) / 3)) }));
        const xLabels = days.map((d, i) => ({ key: i, x: x(i), label: `${new Date(d.split('-')[0], d.split('-')[1] - 1, d.split('-')[2]).toLocaleString('en-US', { month: 'short' })} ${Number(d.split('-')[2])}` }));
        const totals = days.map((_, i) => tops[i]);
        const valueLabels = f.separate ? [] : totals.map((v, i) => ({ key: i, x: x(i), y: y(v), text: f.display === 'value' ? this.formatAmount(v) : String(v) }));
        // Split mode draws one line per staff only; stacked mode draws the filled areas.
        // Combining both produced two entries per staff, which Owl rejects as duplicate keys.
        const colW = pw / Math.max(1, n);
        const dayLabel = (d) => { const p = d.split('-'); return new Date(p[0], p[1] - 1, p[2]).toLocaleString('en-US', { month: 'short' }) + ' ' + Number(p[2]); };
        // Tooltip lists the statuses ticked in the filter, in filter order.
        const tipRows = this.graphStatusOptions.filter((o) => f.statuses.includes(o.key)).map((o) => ({
            key: o.key, label: o.label, color: o.color, states: o.states,
            vals: days.map((d) => rows.filter((r) => this.ymd(r.created) === d && o.states.includes(r.status)).reduce((s, r) => s + valueOf(r), 0)),
        }));
        const dayCols = days.map((d, i) => {
            const tipX = x(i) > 460 ? x(i) - 140 : x(i) + 12;
            const tipY = T + 8;
            const fmtV = (v) => (f.display === 'value' ? this.formatAmount(v) : String(v));
            return { key: i, x: x(i) - colW / 2, w: colW, xc: x(i), date: dayLabel(d), tipX, tipY, h: 30 + tipRows.length * 22 + 6,
                rows: tipRows.map((s, k) => ({ key: k, label: s.label, color: s.color, value: fmtV(s.vals[i]), cx: tipX + 12, cy: tipY + 34 + k * 22, vx: tipX + 118 })) };
        });
        return { W, H, L, T, yTicks, xLabels, areas: f.separate ? splitLines : areas, valueLabels, dayCols, hasSeries: series.length > 0 };
    }
    // Axis ticks 0.0 to 1.0 in steps of 0.1.
    get pipeTicks() { return Array.from({ length: 11 }, (_, i) => ({ key: i, pos: i * 10, label: (i / 10).toFixed(1) })); }
    pipeDays(v) { return v == null ? '—' : v.toFixed(1) + 'd'; }

    // Per rep: deals, stage counts and value for each salesperson in the filter.
    get pipeRepRows() {
        const map = {};
        this.pipeRows.forEach((r) => {
            const m = map[r.staff] || (map[r.staff] = { rep: r.staff, total: 0, quoted: 0, negotiating: 0, won: 0, lost: 0, wonValue: 0, openValue: 0 });
            m.total += 1;
            if (r.stage === 'quoted') m.quoted += 1;
            if (r.stage === 'negotiating') m.negotiating += 1;
            if (r.stage === 'won') { m.won += 1; m.wonValue += r.amount; }
            if (r.stage === 'lost') m.lost += 1;
            if (r.stage !== 'won' && r.stage !== 'lost') m.openValue += r.amount;
        });
        return Object.values(map).map((m) => ({ ...m, winRate: m.won + m.lost ? (m.won / (m.won + m.lost)) * 100 : 0 }));
    }

    // Win rate grouped by a key function over the won and lost deals.
    pipeWinGroups(keyFn) {
        const map = {};
        this.pipeRows.filter((r) => r.stage === 'won' || r.stage === 'lost').forEach((r) => {
            const k = keyFn(r);
            const m = map[k] || (map[k] = { key: k, won: 0, lost: 0, wonValue: 0 });
            if (r.stage === 'won') { m.won += 1; m.wonValue += r.amount; } else { m.lost += 1; }
        });
        return Object.values(map).map((m) => ({ ...m, winRate: m.won + m.lost ? (m.won / (m.won + m.lost)) * 100 : null }));
    }

    get pipeSourceRows() { return this.pipeWinGroups((r) => r.source || 'Unknown'); }

    get pipeSizeRows() {
        const buckets = [{ label: '£0–1k', min: 0, max: 1000 }, { label: '£1–5k', min: 1000, max: 5000 }, { label: '£5–25k', min: 5000, max: 25000 }, { label: '£25k+', min: 25000, max: Infinity }];
        const groups = this.pipeWinGroups((r) => buckets.find((b) => r.amount >= b.min && r.amount < b.max).label);
        return buckets.map((b) => groups.find((g) => g.key === b.label) || { key: b.label, won: 0, lost: 0, wonValue: 0, winRate: null });
    }

    // Repeat customers: customers with two or more won deals in the period.
    get pipeRepeat() {
        const won = {};
        this.pipeRows.filter((r) => r.stage === 'won' && r.customer).forEach((r) => { won[r.customer] = (won[r.customer] || 0) + 1; });
        const total = Object.keys(won).length;
        const repeat = Object.values(won).filter((n) => n >= 2).length;
        return { repeat, total, rate: total ? (repeat / total) * 100 : null };
    }

    get volDrillRows() {
        if (!this.state.volDrill) return [];
        const [mon, yr] = this.state.volDrill.split(' ');
        return this.volRows.filter((o) => o.created.toLocaleString('en-US', { month: 'short' }) === mon
            && String(o.created.getFullYear()) === yr);
    }

    get volTotals() {
        const m = this.volMonths;
        const orders = m.reduce((s, x) => s + x.orders, 0);
        const value = m.reduce((s, x) => s + x.value, 0);
        const pax = m.reduce((s, x) => s + x.pax, 0);
        return {
            orders, value, pax,
            avgValue: orders ? value / orders : 0,
            avgPax: orders ? pax / orders : 0,
            activeMonths: m.filter((x) => x.orders > 0).length,
        };
    }

    // Grouped bars (orders, passengers) on the left scale and an order value line on the right scale.
    get volChart() {
        const W = 720; const H = 300; const L = 56; const R = 56; const T = 16; const B = 36;
        const pw = W - L - R; const ph = H - T - B;
        const m = this.volMonths;
        const n = Math.max(1, m.length);
        const maxL = Math.max(2, Math.ceil(Math.max(0, ...m.map((x) => Math.max(x.orders, x.pax)))));
        const maxR = Math.max(1, Math.ceil(Math.max(0, ...m.map((x) => x.value))));
        const yL = (v) => T + ph - (v / maxL) * ph;
        const yR = (v) => T + ph - (v / maxR) * ph;
        const gw = pw / n;
        const bw = Math.min(22, gw * 0.3);
        const bars = m.map((x, i) => {
            const cx = L + gw * i + gw / 2;
            return {
                label: x.label, cx,
                ox: cx - bw - 2, px: cx + 2, bw,
                oy: yL(x.orders), oh: T + ph - yL(x.orders),
                py: yL(x.pax), ph2: T + ph - yL(x.pax),
            };
        });
        const linePts = m.map((x, i) => ({ x: L + gw * i + gw / 2, y: yR(x.value) }));
        const linePath = linePts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
        // Eleven ticks on each axis, rounded, matching the reference (2, 2, 2, 1 ... 0 on the left; ₹ values on the right).
        const ticks = Array.from({ length: 11 }, (_, k) => ({
            y: yL((maxL * k) / 10),
            labelL: `${Math.round((maxL * k) / 10)}`,
            labelR: `₹${Math.round((maxR * k) / 10)}`,
        }));
        return { W, H, L, R, T, ph, pw, bars, linePath, linePts, ticks };
    }

    exportVolumeXlsx() {
        const rows = this.volMonths.map((m) => `<tr><td>${m.label}</td><td>${m.orders}</td><td>${m.value}</td><td>${m.pax}</td><td>${m.avgValue.toFixed(2)}</td><td>${m.avgPax.toFixed(1)}</td></tr>`).join('');
        const html = `<html><head><meta charset="utf-8"></head><body><table><thead><tr><th>Month</th><th>Orders</th><th>Order Value</th><th>Passengers</th><th>Avg Value / Order</th><th>Avg Pax / Order</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
        const blob = new Blob([html], { type: 'application/vnd.ms-excel' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'volume_passengers.xls';
        a.click();
    }

    exportVolumePdf() { window.print(); }

    exportVolumeCsv() {
        const head = ['Month', 'Orders', 'Order Value', 'Passengers', 'Avg Value / Order', 'Avg Pax / Order'];
        const lines = [head.join(',')].concat(this.volMonths.map((m) =>
            [m.label, m.orders, m.value, m.pax, m.avgValue.toFixed(2), m.avgPax.toFixed(1)].join(',')));
        const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'volume_passengers.csv';
        a.click();
    }

    // ── Reports > Conversion Rates: share of each period's quotes/reservations that reached the
    //    "from" state and then the next state, by staff. Display switches count / value; Range
    //    switches weekly / monthly / quarterly buckets over the last 90 days (as on the reference). ──
    async fetchReportConversion() {
        const orders = await this.orm.searchRead('transporters.order', [],
            ['state', 'create_date', 'amount_total', 'user_id'], { limit: 5000 });
        this.state.convOrders = orders.map((o) => ({
            state: o.state,
            amount: o.amount_total || 0,
            created: o.create_date ? new Date(o.create_date.replace(' ', 'T') + 'Z') : null,
            staff: o.user_id ? o.user_id[1] : 'Unassigned',
        }));
    }

    get convFromState() { return this.state.convFrom || 'reserved'; }
    setConvFrom(v) { this.state.convFrom = v; }
    get convDisplay() { return this.state.convDisplay || 'count'; }
    setConvDisplay(v) { this.state.convDisplay = v; }
    get convRange() { return this.state.convRange || 'WEEK'; }
    setConvRange(v) { this.state.convRange = v; }

    get convRangeLabel() { return { WEEK: 'Weekly', MONTH: 'Monthly', QUARTER: 'Quarterly' }[this.convRange]; }

    get convRangeText() {
        const fmt = (d) => `${d.getDate()} ${d.toLocaleString('en-US', { month: 'short' })} ${d.getFullYear()}`;
        return `${fmt(this.convDate.start)} — ${fmt(this.convDate.end)}`;
    }

    // ── Date range: presets, two-month calendar, Apply / Cancel (as on the reference). ──
    get convPresets() { return this.pickerPresets; }

    get convDate() {
        if (this.state.convDate) return this.state.convDate;
        return { ...this.convPresetDates('90'), preset: '90' };
    }

    convPresetDates(key) {
        if (this.presetRange(key)) return this.presetRange(key);
        const n = new Date();
        const y = n.getFullYear(); const m = n.getMonth(); const d = n.getDate();
        const today = new Date(y, m, d);
        switch (key) {
            case '30': return { start: new Date(y, m, d - 29), end: today };
            case 'QTR': return { start: new Date(y, Math.floor(m / 3) * 3, 1), end: today };
            case 'YTD': return { start: new Date(y, 0, 1), end: today };
            case 'YEAR': return { start: new Date(y, 0, 1), end: new Date(y, 11, 31) };
            case 'LYEAR': return { start: new Date(y - 1, 0, 1), end: new Date(y - 1, 11, 31) };
            default: return { start: new Date(y, m, d - 89), end: today };
        }
    }

    get convPickerText() {
        const p = this.state.convPicker;
        const f = (d) => (d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : '');
        return { start: f(p && p.start), end: f(p && p.end) };
    }

    openConvPicker() {
        const cur = this.convDate;
        this.state.convPicker = { start: cur.start, end: cur.end, preset: cur.preset || 'custom', pick: 'start', view: new Date(cur.end.getFullYear(), cur.end.getMonth(), 1) };
    }

    closeConvPicker() { this.state.convPicker = null; }

    toggleConvPicker() { if (this.state.convPicker) this.closeConvPicker(); else this.openConvPicker(); }

    applyConvPicker() {
        const p = this.state.convPicker;
        if (!p) return;
        this.state.convDate = { start: p.start, end: p.end, preset: p.preset };
        this.state.convPicker = null;
    }

    pickConvPreset(key) {
        const p = this.state.convPicker;
        if (!p) return;
        if (key === 'custom') { p.preset = 'custom'; return; }
        const r = this.convPresetDates(key);
        p.start = r.start; p.end = r.end; p.preset = key; p.pick = 'start';
        p.view = new Date(r.end.getFullYear(), r.end.getMonth(), 1);
    }

    pickConvDay(d) {
        const p = this.state.convPicker;
        if (!p) return;
        if (p.pick === 'start') { p.start = d; p.end = d; p.pick = 'end'; }
        else if (d < p.start) { p.end = p.start; p.start = d; p.pick = 'start'; }
        else { p.end = d; p.pick = 'start'; }
        p.preset = 'custom';
    }

    shiftConvView(n) {
        const p = this.state.convPicker;
        if (!p) return;
        p.view = new Date(p.view.getFullYear(), p.view.getMonth() + n, 1);
    }

    setConvHover(i) { this.state.convHover = i; }
    clearConvHover() { this.state.convHover = null; }

    // Snap to the nearest period under the cursor, so the guide, tooltip and point follow the mouse smoothly.
    onConvMove(ev) {
        const svg = ev.currentTarget;
        const box = svg.getBoundingClientRect();
        if (!box.width) return;
        const vx = ((ev.clientX - box.left) / box.width) * 720;
        const n = this.convBuckets.length;
        if (n < 1) return;
        const L = 44; const pw = 660;
        const step = n > 1 ? pw / (n - 1) : pw;
        const i = Math.min(n - 1, Math.max(0, Math.round((vx - L) / step)));
        if (this.state.convHover !== i) this.state.convHover = i;
    }

    get convCalendars() {
        const p = this.state.convPicker;
        if (!p) return [];
        const same = (a, b) => a && b && a.getTime() === b.getTime();
        return [0, 1].map((k) => {
            const first = new Date(p.view.getFullYear(), p.view.getMonth() + k, 1);
            const lead = (first.getDay() + 6) % 7; // weeks start on Monday
            const gridStart = new Date(first.getFullYear(), first.getMonth(), 1 - lead);
            const weeks = [];
            for (let w = 0; w < 6; w++) {
                const wk = [];
                for (let i = 0; i < 7; i++) {
                    const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + w * 7 + i);
                    const cls = ['tp_conv_day'];
                    if (d.getMonth() !== first.getMonth()) cls.push('tp_conv_day_out');
                    if (same(d, p.start) || same(d, p.end)) cls.push('tp_conv_day_sel');
                    else if (d > p.start && d < p.end) cls.push('tp_conv_day_in');
                    wk.push({ key: `${d.getTime()}`, label: d.getDate(), date: d, cls: cls.join(' ') });
                }
                weeks.push(wk);
            }
            return { title: first.toLocaleString('en-US', { month: 'short', year: 'numeric' }), weeks, showPrev: k === 0, showNext: k === 1 };
        });
    }

    get convStaffNames() {
        return [...new Set((this.state.convOrders || []).map((o) => o.staff))].sort();
    }

    // Until the user picks staff, the first staff member is plotted (as on the reference).
    get convSelected() {
        const names = this.convStaffNames;
        if (!this.state.convStaff) return names.slice(0, 1);
        return names.filter((n) => this.state.convStaff.includes(n));
    }

    toggleConvStaff(name) {
        const cur = this.convSelected;
        this.state.convStaff = cur.includes(name) ? cur.filter((n) => n !== name) : [...cur, name];
    }

    setConvStaffAll() { this.state.convStaff = this.convStaffNames.slice(); }
    setConvStaffNone() { this.state.convStaff = []; }

    get convBuckets() {
        const first = this.convDate.start;
        const endAll = new Date(this.convDate.end.getFullYear(), this.convDate.end.getMonth(), this.convDate.end.getDate() + 1);
        const range = this.convRange;
        const step = (d) => {
            if (range === 'MONTH') return new Date(d.getFullYear(), d.getMonth() + 1, 1);
            if (range === 'QUARTER') return new Date(d.getFullYear(), d.getMonth() + 3, 1);
            return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7);
        };
        const label = (d) => {
            if (range === 'MONTH') return `${d.toLocaleString('en-US', { month: 'short' })} ${d.getFullYear()}`;
            if (range === 'QUARTER') return `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`;
            return `${d.toLocaleString('en-US', { month: 'short' })} ${d.getDate()}`;
        };
        let start = first;
        if (range === 'MONTH') start = new Date(first.getFullYear(), first.getMonth(), 1);
        if (range === 'QUARTER') start = new Date(first.getFullYear(), Math.floor(first.getMonth() / 3) * 3, 1);
        const out = [];
        for (let d = start; d < endAll; d = step(d)) out.push({ start: d, end: step(d), label: label(d) });
        return out;
    }

    // { staffName: [{ den, num, pct }] } per bucket. Count or value basis per Display.
    get convCells() {
        const buckets = this.convBuckets;
        const fromConfirmed = this.convFromState === 'confirmed';
        const inFrom = (s) => (fromConfirmed ? ['confirmed', 'completed'] : ['unconfirmed', 'confirmed', 'completed']).includes(s);
        const isWon = (s) => (fromConfirmed ? s === 'completed' : ['confirmed', 'completed'].includes(s));
        const byValue = this.convDisplay === 'value';
        const rows = this.state.convOrders || [];
        const cells = {};
        this.convSelected.forEach((name) => {
            cells[name] = buckets.map((b) => {
                let den = 0;
                let num = 0;
                rows.forEach((o) => {
                    if (o.staff !== name || !o.created || o.created < b.start || o.created >= b.end) return;
                    const w = byValue ? o.amount : 1;
                    if (inFrom(o.state)) den += w;
                    if (isWon(o.state)) num += w;
                });
                return { den, num, pct: den ? (num / den) * 100 : 0 };
            });
        });
        return cells;
    }

    get convStats() {
        const buckets = this.convBuckets;
        const cells = this.convCells;
        const pts = [];
        Object.entries(cells).forEach(([name, arr]) => arr.forEach((c, i) => pts.push({ name, label: buckets[i].label, ...c })));
        const den = pts.reduce((s, p) => s + p.den, 0);
        const num = pts.reduce((s, p) => s + p.num, 0);
        const best = pts.reduce((b, p) => (!b || p.pct > b.pct ? p : b), null);
        const low = pts.reduce((b, p) => (!b || p.pct < b.pct ? p : b), null);
        const pctText = (p) => `${p.pct.toFixed(1)}%`;
        const who = (p) => (p ? `${p.name} · ${p.label}` : '—');
        return {
            staff: Object.keys(cells).length,
            avgText: `${(den ? (num / den) * 100 : 0).toFixed(1)}%`,
            bestText: best ? pctText(best) : '0.0%',
            bestWho: who(best),
            lowText: low ? pctText(low) : '0.0%',
            lowWho: who(low),
        };
    }

    // SVG geometry for the weekly/monthly/quarterly line chart (viewBox 720 x 340).
    get convChart() {
        const W = 720; const H = 340; const L = 44; const R = 16; const T = 16; const B = 40;
        const pw = W - L - R; const ph = H - T - B;
        const buckets = this.convBuckets;
        const cells = this.convCells;
        const names = Object.keys(cells);
        const maxPct = Math.max(0, ...names.flatMap((n) => cells[n].map((c) => c.pct)));
        const yMax = Math.max(2, Math.ceil(maxPct)); // reference scale never drops below 2%
        const n = buckets.length;
        const x = (i) => (n <= 1 ? L + pw / 2 : L + (i * pw) / (n - 1));
        const y = (v) => T + ph - (v / yMax) * ph;
        const colors = ['#5d9cec', '#f0962d', '#34a853', '#e5484d', '#8b5cf6', '#14b8a6'];
        const series = names.map((name, k) => {
            const pts = cells[name].map((c, i) => ({ x: x(i), y: y(c.pct), pct: c.pct, label: buckets[i].label }));
            const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
            return { name, color: colors[k % colors.length], pts, path };
        });
        // Eleven rounded ticks from 0 up to the top, as on the reference axis (2%, 2%, 2%, 1% ... 0%).
        const yTicks = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((k) => {
            const v = (yMax * k) / 10;
            return { y: y(v), label: `${Math.round(v)}%` };
        });
        const xLabels = buckets.map((b, i) => ({ x: x(i), label: b.label, i }));
        const hoverIdx = Number.isInteger(this.state.convHover) && this.state.convHover < n ? this.state.convHover : -1;
        const hoverRows = hoverIdx < 0 ? [] : series.map((s) => ({ name: s.name, color: s.color, text: `${s.pts[hoverIdx].pct.toFixed(1)}%` }));
        return {
            series, yTicks, xLabels,
            hoverIdx,
            hoverX: hoverIdx < 0 ? 0 : x(hoverIdx),
            hoverLabel: hoverIdx < 0 ? '' : buckets[hoverIdx].label,
            hoverRows,
            tipLeftPct: hoverIdx < 0 ? 0 : Math.min(86, Math.max(14, (x(hoverIdx) / W) * 100)),
            colW: n > 1 ? pw / (n - 1) : pw,
            plotTop: T,
            plotH: ph,
        };
    }

    get sumPeriod() { return this.state.sumPeriodKey || 'monthly'; }

    // Two separate choices: the period (Daily / Weekly / Monthly) and the mode (Fixed / Rolling).
    get sumMode() { return this.state.sumModeKey || 'fixed'; }

    setSumMode(key) { this.state.sumModeKey = key; }

    get sumModeLabel() { return this.sumMode === 'rolling' ? 'Rolling period' : 'Fixed period'; }

    setSumPeriod(key) { this.state.sumPeriodKey = key; }

    get sumPeriodLabel() {
        return { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', fixed: 'Fixed', rolling: 'Rolling' }[this.sumPeriod] || 'Monthly';
    }

    // Current and previous ranges for the chosen period (local time).
    // Rolling: the last 1 day, 7 days or 30 days (ending now), compared with the same length before it.
    get sumRanges() {
        if (this.sumMode !== 'rolling') return this.sumRangesFixed;
        const now = new Date();
        const span = { daily: 86400000, weekly: 7 * 86400000, monthly: 30 * 86400000 }[this.sumPeriod] || 30 * 86400000;
        return { cur: [now, new Date(now.getTime() + span)], prev: [new Date(now.getTime() - span), now] };
    }

    get sumRangesFixed() {
        const now = new Date();
        const day = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
        const today = day(now, 0);
        const weekday = (today.getDay() + 6) % 7;
        const monday = day(today, -weekday);
        const month = new Date(now.getFullYear(), now.getMonth(), 1);
        let cur, prev;
        switch (this.sumPeriod) {
            case 'daily': cur = [today, day(today, 1)]; prev = [day(today, -1), today]; break;
            case 'weekly': cur = [monday, day(monday, 7)]; prev = [day(monday, -7), monday]; break;
            case 'rolling': cur = [day(today, -29), day(today, 1)]; prev = [day(today, -59), day(today, -29)]; break;
            default: cur = [month, new Date(now.getFullYear(), now.getMonth() + 1, 1)];
                prev = [new Date(now.getFullYear(), now.getMonth() - 1, 1), month];
        }
        return { cur, prev };
    }

    sumIn(range, o) { return !!o.created && o.created >= range[0] && o.created < range[1]; }

    get sumKpis() {
        const { cur, prev } = this.sumRanges;
        const rows = this.state.sumOrders || [];
        const metric = (fn) => {
            const c = rows.filter((o) => this.sumIn(cur, o) && fn(o));
            const p = rows.filter((o) => this.sumIn(prev, o) && fn(o));
            const amount = c.reduce((s, o) => s + (o.amount_total || 0), 0);
            const change = p.length ? Math.round(((c.length - p.length) / p.length) * 100) : null;
            return { n: c.length, amount, prev: p.length, change };
        };
        return [
            { label: 'New enquiries', icon: 'question', ...metric(() => true), sub: true },
            { label: 'Reservations', icon: 'bookmark', ...metric((o) => o.state === 'unconfirmed') },
            { label: 'Confirmed', icon: 'check', ...metric((o) => o.state === 'confirmed') },
            { label: 'Jobs done', icon: 'flag', ...metric((o) => o.state === 'completed') },
            { label: 'Invoices', icon: 'doc', ...metric((o) => (o.amount_total || 0) > 0) },
            { label: 'Cancelled', icon: 'cancel', ...metric((o) => o.state === 'cancelled') },
        ];
    }

    get sumRangeLabels() {
        // Reference format: "Tue 1st Dec 2026 → Thu 31st Dec 2026".
        const ord = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
        const f = (d) => `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${ord(d.getDate())} ${d.toLocaleDateString('en-GB', { month: 'short' })} ${d.getFullYear()}`;
        const { cur, prev } = this.sumRanges;
        if (this.sumMode === 'rolling') {
            const t = (d) => `${f(d)} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
            return { cur: `${t(cur[0])} → ${t(cur[1])}`, prev: `${t(prev[0])} → ${t(prev[1])}` };
        }
        const end = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
        return { cur: `${f(cur[0])} → ${f(end(cur[1]))}`, prev: `${f(prev[0])} → ${f(end(prev[1]))}` };
    }

    // Monthly buckets for the period graph (last three months).
    get sumGraph() {
        const rows = this.state.sumOrders || [];
        const now = new Date();
        const months = [2, 1, 0].map((k) => new Date(now.getFullYear(), now.getMonth() - k, 1));
        const series = [
            { key: 'quote', label: 'Quotes', color: '#f0962d', fn: (o) => o.state === 'quote' },
            { key: 'confirmed', label: 'Confirmed', color: '#22c55e', fn: (o) => o.state === 'confirmed' },
            { key: 'reserved', label: 'Reserved', color: '#6366f1', fn: (o) => o.state === 'unconfirmed' },
            { key: 'done', label: 'Jobs Done', color: '#0ea5e9', fn: (o) => o.state === 'completed' },
        ];
        const cells = months.map((m) => {
            const next = new Date(m.getFullYear(), m.getMonth() + 1, 1);
            const inMonth = rows.filter((o) => this.sumIn([m, next], o));
            return { label: m.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), vals: series.map((s) => inMonth.filter(s.fn).length) };
        });
        const max = Math.max(1, ...cells.flatMap((c) => c.vals));
        return { series, cells, max };
    }

    // Period graph: a line chart over the last six months, one line per stage, as on the reference.
    get sumLine() {
        const rows = this.state.sumOrders || [];
        const now = new Date();
        const months = [5, 4, 3, 2, 1, 0].map((k) => new Date(now.getFullYear(), now.getMonth() - k, 1));
        const series = [
            { key: 'quote', label: 'Quotes', color: '#5d9cec', fn: (o) => o.state === 'quote' },
            { key: 'confirmed', label: 'Confirmed', color: '#5cb85c', fn: (o) => o.state === 'confirmed' },
            { key: 'reserved', label: 'Reserved', color: '#f0ad4e', fn: (o) => o.state === 'unconfirmed' },
            { key: 'done', label: 'Jobs Done', color: '#3aa05c', fn: (o) => o.state === 'completed' },
        ];
        const counts = series.map((s) => months.map((m) => {
            const next = new Date(m.getFullYear(), m.getMonth() + 1, 1);
            return rows.filter((o) => this.sumIn([m, next], o) && s.fn(o)).length;
        }));
        // Grouped bars: one group per month, one bar per stage, as on the reference chart.
        const top = Math.max(3, ...counts.flat());
        const yMax = Math.ceil(top);
        const x0 = 36, x1 = 513, y0 = 40, y1 = 300;
        const group = (x1 - x0) / months.length;
        const barW = (group * 0.7) / series.length;
        const Y = (v) => y1 - (v / yMax) * (y1 - y0);
        const ticks = Array.from({ length: yMax + 1 }, (_, i) => ({ label: String(i), y: Y(i) }));
        // Month name and year on two lines, so the six labels never run into each other.
        const xs = months.map((m, i) => ({
            key: m.getFullYear() + '-' + m.getMonth(),
            month: m.toLocaleDateString('en-GB', { month: 'long' }),
            year: String(m.getFullYear()),
            x: x0 + i * group + group / 2,
        }));
        // Stacked columns: one column per month, split by stage, as on the reference chart.
        const colW = group * 0.55;
        const bars = [];
        months.forEach((m, mi) => {
            let base = 0;
            series.forEach((s, si) => {
                const v = counts[si][mi];
                if (!v) return;
                bars.push({
                    x: x0 + mi * group + (group - colW) / 2,
                    y: Y(base + v),
                    w: colW,
                    h: Y(base) - Y(base + v),
                    color: s.color,
                });
                base += v;
            });
        });
        return { series, ticks, xs, bars };
    }

    // Cancelled Reasons rows: cancelled orders in the current period, split into enquiries and confirmed ones.
    get sumCancelledRows() {
        const { cur } = this.sumRanges;
        const rows = (this.state.sumOrders || []).filter((o) => o.state === "cancelled" && this.sumIn(cur, o));
        const label = (o) => "#" + o.name + " · " + this.m2oName(o.customer_id);
        const enq = rows.filter((o) => o.stage !== "won").map(label);
        const conf = rows.filter((o) => o.stage === "won").map(label);
        const n = Math.max(enq.length, conf.length);
        return Array.from({ length: n }, (_, i) => ({ enq: enq[i] || "", conf: conf[i] || "" }));
    }

    get sumPeriodStats() {
        const rows = this.state.sumOrders || [];
        const now = new Date();
        const windows = [['24 Hours', 1], ['7 Days', 7], ['30 Days', 30], ['90 Days', 90]];
        return windows.map(([label, days]) => {
            const from = new Date(now.getTime() - days * 86400000);
            const w = rows.filter((o) => o.created && o.created >= from && o.created <= now);
            const amt = (list) => list.reduce((s, o) => s + (o.amount_total || 0), 0);
            const cnt = (fn) => w.filter(fn);
            const enq = cnt(() => true);
            return {
                label, enquiry: enq.length, enquiryAmt: amt(enq),
                reservations: cnt((o) => o.state === 'unconfirmed').length,
                confirmed: cnt((o) => o.state === 'confirmed').length,
                cancelled: cnt((o) => o.state === 'cancelled').length,
                openQuotes: cnt((o) => o.state === 'quote').length,
                activeJobs: cnt((o) => o.state === 'confirmed').length,
                payments: w.reduce((s, o) => s + (o.amount_paid || 0), 0),
            };
        });
    }

    get sumStaff() {
        const { cur } = this.sumRanges;
        const rows = (this.state.sumOrders || []).filter((o) => this.sumIn(cur, o));
        const by = {};
        rows.forEach((o) => {
            const name = o.user_id ? o.user_id[1] : 'Unassigned';
            by[name] = by[name] || { name, enquiry: 0, reservations: 0, confirmed: 0, cancelled: 0, openQuotes: 0, activeJobs: 0 };
            const r = by[name];
            r.enquiry += 1;
            if (o.state === 'unconfirmed') r.reservations += 1;
            if (o.state === 'confirmed') r.confirmed += 1;
            if (o.state === 'cancelled') r.cancelled += 1;
            if (o.state === 'quote') r.openQuotes += 1;
            if (o.state === 'confirmed') r.activeJobs += 1;
        });
        const q = (this.state.sumStaffSearch || '').toLowerCase().trim();
        return Object.values(by)
            .filter((r) => !q || r.name.toLowerCase().includes(q))
            .map((r) => ({ ...r, conversion: r.enquiry ? Math.round((r.confirmed / r.enquiry) * 100) : 0 }));
    }

    get sumVehicles() {
        const { cur } = this.sumRanges;
        const rows = (this.state.sumOrders || []).filter((o) => this.sumIn(cur, o));
        const vt = this.state.sumVehicle || {};
        const by = {};
        rows.forEach((o) => {
            const v = vt[o.id];
            if (!v) return;
            by[v] = by[v] || { name: v, enquiry: 0, confirmed: 0 };
            if (o.state === 'confirmed' || o.state === 'completed') by[v].confirmed += 1; else by[v].enquiry += 1;
        });
        return Object.values(by).sort((a, b) => (b.enquiry + b.confirmed) - (a.enquiry + a.confirmed));
    }

    get sumJourneyNotSet() {
        const { cur } = this.sumRanges;
        const rows = (this.state.sumOrders || []).filter((o) => this.sumIn(cur, o));
        return { enquiry: rows.filter((o) => o.state !== 'confirmed' && o.state !== 'completed').length, confirmed: rows.filter((o) => o.state === 'confirmed' || o.state === 'completed').length };
    }

    // ── Followups: orders grouped by the follow-up stage they need, as on the reference ──
    async fetchFollowups() {
        const rows = await this.orm.searchRead('transporters.order', [],
            ['name', 'customer_id', 'state', 'amount_total', 'amount_paid', 'amount_due', 'leg_ids', 'user_id', 'create_date', 'passenger_phone', 'passenger_email'], { limit: 500 });
        const ids = rows.reduce((acc, r) => acc.concat(r.leg_ids || []), []);
        const legs = ids.length ? await this.orm.searchRead('transporters.order.leg', [['id', 'in', ids]], ['order_id', 'driver_id'], { limit: 2000 }) : [];
        const driverByOrder = {};
        legs.forEach((l) => {
            if (l.driver_id && l.order_id && !driverByOrder[l.order_id[0]]) driverByOrder[l.order_id[0]] = l.driver_id[1];
        });
        this.state.followupsRows = rows.map((r) => ({
            ...r, driver: driverByOrder[r.id] || '', staff: r.user_id ? r.user_id[1] : '',
        }));
    }

    // Staff names from the orders, for the second dropdown (after "My orders" and "All staff").
    get followupsStaffOptions() {
        const names = [...new Set((this.state.followupsRows || []).map((r) => r.staff).filter(Boolean))];
        return names.sort();
    }

    setFollowupsStaff(ev) { this.state.followupsStaff = ev.target.value; this.state.followupsPage = 1; }

    // Row icons, as on the reference: + expands the order's details, phone opens "Log a call".
    toggleFuExpand(id) {
        this.state.fuExpanded = this.state.fuExpanded === id ? null : id;
        this.state.fuCall = null;
    }

    toggleFuCall(id) {
        this.state.fuCall = this.state.fuCall === id ? null : id;
        this.state.fuExpanded = null;
        this.state.fuCallText = '';
    }

    setFuCallText(ev) { this.state.fuCallText = ev.target.value; }

    // The Call dialog shows the order picked by the phone button.
    get fuCallRow() {
        return (this.state.followupsRows || []).find((r) => r.id === this.state.fuCall) || null;
    }

    closeFuCall() { this.state.fuCall = null; this.state.fuCallText = ''; }

    // Send Email dialog, opened by the envelope button. Sending needs a mail service this app doesn't have
    // yet, so Send keeps the email in the order's Recent Emails and marks it as not sent.
    get fuEmailRow() {
        return (this.state.followupsRows || []).find((r) => r.id === this.state.fuEmail) || null;
    }

    fuEmailsFor(id) { return (this.state.fuEmailLog || {})[id] || []; }

    openFuEmail(row) {
        const d = this.state.fuEmailDraft || {};
        this.state.fuEmailDraft = {
            to: row.passenger_email || '',
            cc: false,
            subject: `Thank you for your enquiry #${row.name}`,
            body: `Dear ${this.m2oName(row.customer_id) || 'customer'},\n\nThank you for your enquiry which has been received.\n\nOur staff are working on your quote which will be sent to you soon.\n\nYou can view the details of your trip on the link below.\n\n[ORDER_LINK]`,
            tag: '',
            orderLink: d.orderLink !== false,
            attach: d.attach !== false,
        };
        this.state.fuEmail = row.id;
    }

    closeFuEmail() { this.state.fuEmail = null; }

    setFuEmailField(field, ev) {
        const v = ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value;
        this.state.fuEmailDraft = { ...(this.state.fuEmailDraft || {}), [field]: v };
    }

    get fuEmailWordCount() {
        const t = ((this.state.fuEmailDraft || {}).body || '').trim();
        return t ? t.split(/\s+/).length : 0;
    }

    saveFuEmail(id) {
        const d = this.state.fuEmailDraft || {};
        if (!d.to) return;
        const entry = {
            when: new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }),
            to: d.to, subject: d.subject || '', sent: false,
        };
        this.state.fuEmailLog = { ...(this.state.fuEmailLog || {}), [id]: [entry, ...this.fuEmailsFor(id)] };
        this.state.fuEmail = null;
    }

    // Expanded order panel: tags, notes and the created date.
    fuTagsFor(id) { return (this.state.fuTagsMap || {})[id] || []; }

    fuNotesFor(id) { return (this.state.fuNotesMap || {})[id] || []; }

    fuCreatedLabel(row) {
        if (!row.create_date) return '';
        const d = new Date(row.create_date.replace(' ', 'T') + 'Z');
        return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '');
    }

    setFuTagText(ev) { this.state.fuTagText = ev.target.value; }

    saveFuTags(id) {
        const text = (this.state.fuTagText || '').trim();
        if (!text) return;
        this.state.fuTagsMap = { ...(this.state.fuTagsMap || {}), [id]: [...this.fuTagsFor(id), text] };
        this.state.fuTagText = '';
    }

    setFuNoteText(ev) { this.state.fuNoteText = ev.target.value; }

    saveFuNote(id) {
        const text = (this.state.fuNoteText || '').trim();
        if (!text) return;
        this.state.fuNotesMap = { ...(this.state.fuNotesMap || {}), [id]: [...this.fuNotesFor(id), text] };
        this.state.fuNoteText = '';
    }

    saveFuCall(id) {
        const text = (this.state.fuCallText || '').trim();
        if (!text) return;
        this.state.fuCallLogs = { ...(this.state.fuCallLogs || {}), [id]: text };
        this.state.fuCallText = '';
        this.state.fuCall = null;
    }

    // Stage counts. Set Price = not priced yet; Balance Payment Due = priced with money still owed.
    // The other stages (sent price, 3/7 day follow-ups, driver details sent) need activity tracking,
    // which this app doesn't record yet, so they stay at 0.
    get followupsStages() {
        const rows = this.state.followupsRows || [];
        const count = (fn) => rows.filter(fn).length;
        return [
            { key: 'all', label: '— All orders (no stage filter) —', fn: () => true },
            { key: 'set_price', label: 'Set Price', fn: (r) => !(r.amount_total > 0) },
            { key: 'sent_price', label: 'Sent Price', fn: () => false },
            { key: 'three_day', label: '3 Days Follow-up', fn: () => false },
            { key: 'seven_day', label: '7 Days Follow-up', fn: () => false },
            { key: 'balance_due', label: 'Balance Payment Due', fn: (r) => r.amount_total > 0 && r.amount_due > 0 },
            { key: 'driver_details', label: 'Driver Details Sent', fn: () => false },
        ].map((s) => ({ ...s, count: s.key === 'all' ? rows.length : count(s.fn) }));
    }

    get followupsSelectedStage() {
        return this.followupsStages.find((s) => s.key === (this.state.followupsStage || 'all')) || this.followupsStages[0];
    }

    get followupsFiltered() {
        const q = (this.state.followupsSearch || '').toLowerCase().trim();
        const fn = this.followupsSelectedStage.fn;
        const staff = this.state.followupsStaff || 'mine';
        const byStaff = (r) => (staff === 'mine' || staff === 'all' ? true : r.staff === staff);
        return (this.state.followupsRows || []).filter((r) => fn(r) && byStaff(r) && (!q
            || (r.name || '').toLowerCase().includes(q)
            || this.m2oName(r.customer_id).toLowerCase().includes(q)));
    }

    get followupsTotalPages() { return Math.max(1, Math.ceil(this.followupsFiltered.length / (this.state.followupsPageSize || 25))); }

    get followupsCurrentPage() { return Math.min(this.state.followupsPage || 1, this.followupsTotalPages); }

    get followupsPaged() {
        const size = this.state.followupsPageSize || 25;
        const page = Math.min(this.state.followupsPage || 1, this.followupsTotalPages);
        return this.followupsFiltered.slice((page - 1) * size, page * size);
    }

    get followupsFrom() {
        return this.followupsFiltered.length ? (Math.min(this.state.followupsPage || 1, this.followupsTotalPages) - 1) * (this.state.followupsPageSize || 25) + 1 : 0;
    }

    get followupsTo() {
        return Math.min(this.followupsFiltered.length, (Math.min(this.state.followupsPage || 1, this.followupsTotalPages)) * (this.state.followupsPageSize || 25));
    }

    get followupsSelectedCount() { return (this.state.followupsSelected || []).length; }

    setFollowupsStage(ev) { this.state.followupsStage = ev.target.value; this.state.followupsPage = 1; }

    setFollowupsSize(ev) { this.state.followupsPageSize = parseInt(ev.target.value, 10) || 25; this.state.followupsPage = 1; }

    setFollowupsSearch(ev) { this.state.followupsSearch = ev.target.value; this.state.followupsPage = 1; }

    toggleFollowup(id, ev) {
        const cur = this.state.followupsSelected || [];
        this.state.followupsSelected = ev.target.checked ? [...cur, id] : cur.filter((x) => x !== id);
    }

    toggleFollowupAll(ev) {
        this.state.followupsSelected = ev.target.checked ? this.followupsPaged.map((r) => r.id) : [];
    }

    isFollowupSelected(id) { return (this.state.followupsSelected || []).includes(id); }

    // Bulk Send dialog: the ticked orders grouped by their chosen channel, one message to write per channel.
    openFuBulk() {
        if (!this.followupsSelectedCount) return;
        this.state.fuBulkOpen = true;
        this.setFlash('fuBulkNotice', '');
        this.state.fuBulkText = '';
    }

    closeFuBulk() { this.state.fuBulkOpen = false; }

    get fuBulkGroups() {
        const map = this.state.fuChannelMap || {};
        const ids = this.state.followupsSelected || [];
        const count = (ch) => ids.filter((id) => (map[id] || 'none') === ch).length;
        return [
            { key: 'email', label: 'Email', n: count('email') },
            { key: 'sms', label: 'SMS', n: count('sms') },
            { key: 'none', label: 'None', n: count('none') },
        ].filter((g) => g.n > 0);
    }

    setFuBulkText(ev) { this.state.fuBulkText = ev.target.value; this.setFlash('fuBulkNotice', ''); }

    confirmFuBulk() {
        // Sending needs an SMS / email service this app doesn't have yet, so nothing is sent.
        this.setFlash('fuBulkNotice', 'Not sent: message sending is not connected in this app yet.');
    }

    // "N selected — set to: Email / SMS / None" sets the follow-up channel of each ticked order.
    setFuBulkChannel(channel) {
        const map = { ...(this.state.fuChannelMap || {}) };
        (this.state.followupsSelected || []).forEach((id) => { map[id] = channel; });
        this.state.fuChannelMap = map;
    }

    prevFollowupsPage() { this.state.followupsPage = Math.max(1, (this.state.followupsPage || 1) - 1); }

    nextFollowupsPage() { this.state.followupsPage = Math.min(this.followupsTotalPages, (this.state.followupsPage || 1) + 1); }

    // ── Repeats: Add repeat needs a template order, as on the reference ──
    async openRepeatCreate() {
        // Load the templates first, then open the view, so the template never renders as undefined.
        const templates = await this.orm.searchRead(
            'transporters.order', [['state', '=', 'template']], ['name', 'customer_id'], { limit: 50 });
        this.state.repeatsTemplates = templates || [];
        this.state.repeatsCreateOpen = true;
    }

    closeRepeatCreate() { this.state.repeatsCreateOpen = false; }

    // ── New order (full-page create flow) ─────────────────────────
    async goToNewOrder() {
        this.state.repeatsCreateOpen = false;
        this.resetOrderNewDraft();
        this.state.activePage = 'order_new';
        await this.loadPage('order_new');
    }

    resetOrderNewDraft() {
        this.state.orderNewDraft = {
            company_name: '', customer_name: '', customer_email: '', customer_phone: '',
            enquiry_source: '', passenger_name: '', passenger_position: '',
            passenger_email: '', passenger_phone: '',
            legs: [], lines: [],
        };
        this.state.orderNewLegFormOpen = false;
        this.state.orderNewLegDraft = { pickup_location: '', drop_location: '', travel_date: '', travel_time: '', vehicle_id: '', driver_id: '' };
        this.state.orderNewLineFormOpen = false;
        this.state.orderNewLineDraft = { name: '', quantity: 1, price_unit: 0 };
        this.state.orderNewSaving = false;
        this.state.orderNewTried = false;
    }

    onCancelNewOrder() {
        this.resetOrderNewDraft();
        this.state.activePage = 'orders';
        this.fetchOrders();
    }

    onOrderNewFieldInput(field, ev) {
        this.state.orderNewDraft[field] = ev.target.value;
    }

    get vehicleOptions() { return this.state.vehiclesRows; }
    get driverOptions() { return this.state.driversRows; }

    // -- Transport leg mini-form --
    openLegForm() {
        this.state.orderNewLegDraft = {
            pickup_location: '', drop_location: '', travel_date: '', travel_time: '00:00', vehicle_id: '', driver_id: '',
            vehicle_type: '', end_time: '00:00', return_date: '', return_time: '0:00',
            journey_price: '', notes: '', cargo: '', manifest: 'default', fixed_end: false, return_journey: false,
            distance_km: '0.00', duration_min: 0, via_stop: '', via_stops: [],
        };
        this.state.legCoords = { start: null, end: null, via: null };
        this.state.legSuggest = { start: [], end: [], via: [] };
        this.state.legTried = false;
        this.state.legErrHidden = {};
        this.state.legEditIndex = null;
        this.state.orderNewLegFormOpen = true;
    }

    cancelLegForm() { this.state.orderNewLegFormOpen = false; }

    toggleLegVia() {
        this.state.orderNewLegDraft.via_open = !this.state.orderNewLegDraft.via_open;
    }

    // Expand / minimise the TRANSPORT NOTES box to fill the popup.
    openLegNotesFull() { this.state.legNotesFull = true; }

    closeLegNotesFull() { this.state.legNotesFull = false; }

    // The SEARCH RESULT panel shows the results of whichever location search is active.
    get legSearchResults() {
        const fields = { start: 'pickup_location', end: 'drop_location', via: 'via_stop' };
        const labels = { start: 'START', end: 'END', via: 'VIA' };
        for (const key of ['start', 'end', 'via']) {
            const items = this.state.legSuggest[key];
            if (items && items.length) return { key, field: fields[key], label: labels[key], items };
        }
        return null;
    }

    // The small pin beside START / END LOCATION opens an edit bar with Confirm and Cancel under the map.
    toggleLegEdit(key) { this.state.legEdit[key] = !this.state.legEdit[key]; }

    cancelLegEdit(key) { this.state.legEdit[key] = false; }

    // The × on a via stop chip removes it and recalculates the route without it.
    removeLegVia(index) {
        this.state.orderNewLegDraft.via_stops = this.state.orderNewLegDraft.via_stops.filter((_, i) => i !== index);
        this.updateLegRoute();
    }

    // The pencil on a via stop chip moves its name back into the search box so it can be re-picked.
    editLegVia(index) {
        const stop = this.state.orderNewLegDraft.via_stops[index];
        if (!stop) return;
        this.removeLegVia(index);
        this.state.orderNewLegDraft.via_stop = stop.name;
        this.onLegLocInput('via_stop', 'via', { target: { value: stop.name } });
        setTimeout(() => {
            const el = document.querySelector('.tp_at_modal [data-leg-input="via"]');
            if (el) el.focus();
        }, 0);
    }

    onLegDraftCheck(field, ev) {
        this.state.orderNewLegDraft[field] = ev.target.checked;
    }

    // Live map and location search for the Add Transport popup (OpenStreetMap, as on the Ops Dashboard).
    mapSrcFor(lat, lon) {
        const d = 0.08;
        return `https://www.openstreetmap.org/export/embed.html?bbox=${lon - d}%2C${lat - d}%2C${lon + d}%2C${lat + d}&layer=mapnik&marker=${lat}%2C${lon}`;
    }

    onLegLocInput(field, key, ev) {
        const q = ev.target.value;
        this.state.orderNewLegDraft[field] = q;
        this._legTimers = this._legTimers || {};
        clearTimeout(this._legTimers[key]);
        if (!q || q.trim().length < 2) {
            this.state.legSuggest[key] = [];
            return;
        }
        this._legTimers[key] = setTimeout(() => this.searchLegLoc(q, key), 150);
    }

    async searchLegLoc(q, key) {
        try {
            const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`);
            const rows = await res.json();
            this.state.legSuggest[key] = rows.map((r) => ({ key: r.place_id, name: r.display_name, lat: r.lat, lon: r.lon }));
        } catch (e) {
            this.state.legSuggest[key] = [];
        }
    }

    // Driving distance and time between the chosen points (OSRM road routing).
    async updateLegRoute() {
        const c = this.state.legCoords;
        if (!c.start || !c.end) return;
        const pts = [c.start, ...(this.state.orderNewLegDraft.via_stops || []), c.end].filter(Boolean);
        const coords = pts.map((p) => `${p.lon},${p.lat}`).join(';');
        try {
            const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=false`);
            const data = await res.json();
            const route = data.routes && data.routes[0];
            if (!route) return;
            this.state.orderNewLegDraft.distance_km = (route.distance / 1000).toFixed(2);
            this.state.orderNewLegDraft.duration_min = Math.round(route.duration / 60);
        } catch (e) {
            // Keep the current values if routing is unavailable.
        }
    }

    get legDurationLabel() {
        const m = this.state.orderNewLegDraft.duration_min || 0;
        const h = Math.floor(m / 60);
        const rest = m % 60;
        return h ? `${h} hours ${rest} minutes` : `${rest} minutes`;
    }

    // DISTANCE is typed in kilometres.
    onLegDistanceInput(ev) {
        this.state.orderNewLegDraft.distance_km = ev.target.value;
    }

    // DURATION accepts "45", "45 minutes" or "3 hours 37 minutes"; it is applied when the box loses focus.
    onLegDurationChange(ev) {
        const t = (ev.target.value || '').toLowerCase();
        const h = /(\d+)\s*h/.exec(t);
        const m = /(\d+)\s*m/.exec(t);
        let mins;
        if (h || m) {
            mins = (h ? parseInt(h[1], 10) * 60 : 0) + (m ? parseInt(m[1], 10) : 0);
        } else {
            mins = parseInt(t, 10) || 0;
        }
        this.state.orderNewLegDraft.duration_min = mins;
    }

    // Fixed vehicle types from the reference Add Transport popup.
    get vehicleTypeChoices() {
        return ['Saloon car', 'Executive car', 'MPV / People carrier', 'Minibus', 'Coach'];
    }

    // Refresh on JOURNEY PRICE: reads the typed amount (commas allowed) and shows it as 8,544.00.
    formatLegJourneyPrice() {
        const raw = String(this.state.orderNewLegDraft.journey_price || '').replace(/,/g, '').trim();
        const n = parseFloat(raw);
        if (raw === '' || isNaN(n)) return;
        this.state.orderNewLegDraft.journey_price = n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    // View Route opens the first leg's route in OpenStreetMap directions (a new tab).
    viewRoute() {
        const leg = this.state.orderNewDraft.legs[0];
        if (!leg || !leg.pickup_location || !leg.drop_location) return;
        const url = `https://www.openstreetmap.org/directions?from=${encodeURIComponent(leg.pickup_location)}&to=${encodeURIComponent(leg.drop_location)}`;
        window.open(url, '_blank', 'noopener');
    }

    pickLegLoc(field, key, p) {
        if (key === 'via') {
            // Each picked via stop is appended to the list; the search box clears for the next one.
            const stop = { name: p.name, lat: parseFloat(p.lat), lon: parseFloat(p.lon) };
            this.state.orderNewLegDraft.via_stops = [...(this.state.orderNewLegDraft.via_stops || []), stop];
            this.state.orderNewLegDraft.via_stop = '';
            this.state.legSuggest.via = [];
            this.updateLegRoute();
            setTimeout(() => {
                const el = document.querySelector('.tp_at_modal [data-leg-input="end"]');
                if (el) el.focus();
            }, 0);
            return;
        }
        this.state.orderNewLegDraft[field] = p.name;
        this.state.legCoords[key] = { lat: parseFloat(p.lat), lon: parseFloat(p.lon) };
        // Keep the map coordinates on the draft so Edit can redraw the map for a saved leg.
        if (key === 'start' || key === 'end') {
            this.state.orderNewLegDraft[`${key}_lat`] = parseFloat(p.lat);
            this.state.orderNewLegDraft[`${key}_lon`] = parseFloat(p.lon);
        }
        this.updateLegRoute();
        this.state.legSuggest[key] = [];
        this.state.legMap[key] = this.mapSrcFor(p.lat, p.lon);
        // Picking a start location opens the end location's edit bar (Confirm / Cancel) and dims the other columns.
        if (key === 'start') {
            this.state.legEdit.start = false;
            this.state.legEdit.end = true;
        } else {
            this.state.legEdit.end = false;
        }
        // Move the cursor to the next blank field: start -> end, end -> start date.
        const next = key === 'start' ? 'end' : 'date';
        setTimeout(() => {
            const el = document.querySelector(`.tp_at_modal [data-leg-input="${next}"]`);
            if (el) el.focus();
        }, 0);
    }

    onLegDraftFieldInput(field, ev) {
        this.state.orderNewLegDraft[field] = ev.target.value;
    }

    // Leg-form time picker: stores "H:MM" in orderNewLegDraft[field] (travel_time or end_time).
    legTimeNums(field) {
        const m = /^\s*(\d{1,2})(?::(\d{1,2}))?\s*$/.exec(this.state.orderNewLegDraft[field] || '');
        let h = m ? parseInt(m[1], 10) : 0;
        let mi = m && m[2] !== undefined ? parseInt(m[2], 10) : 0;
        if (isNaN(h) || h > 23) h = 0;
        if (isNaN(mi) || mi > 59) mi = 0;
        return [h, mi];
    }

    legTimeParts(field) {
        const [h, mi] = this.legTimeNums(field);
        return { h: String(h), m: String(mi).padStart(2, '0') };
    }

    openLegTime(field) { this.state.legTimeField = field; }

    closeLegTime() { this.state.legTimeField = null; }

    stepLegTime(field, part, delta) {
        const [h, mi] = this.legTimeNums(field);
        const nh = part === 'h' ? (h + delta + 24) % 24 : h;
        const nm = part === 'm' ? (mi + delta + 60) % 60 : mi;
        this.state.orderNewLegDraft[field] = `${nh}:${String(nm).padStart(2, '0')}`;
    }

    setLegTimePart(field, part, ev) {
        const [h, mi] = this.legTimeNums(field);
        let v = parseInt(ev.target.value, 10);
        if (isNaN(v)) v = 0;
        const nh = part === 'h' ? Math.min(23, Math.max(0, v)) : h;
        const nm = part === 'm' ? Math.min(59, Math.max(0, v)) : mi;
        this.state.orderNewLegDraft[field] = `${nh}:${String(nm).padStart(2, '0')}`;
    }

    async saveLegForm() {
        this.state.legTried = true;
        const v = this.state.orderNewLegDraft;
        if (!v.pickup_location || !v.travel_date || !v.drop_location) return;
        if (this.state.legSaving) return;
        // Confirm shows "Loading..." briefly, then the leg is saved.
        this.state.legSaving = true;
        await new Promise((r) => setTimeout(r, 900));
        const draft = { ...this.state.orderNewLegDraft };
        const idx = this.state.legEditIndex;
        if (idx === null || idx === undefined) {
            this.state.orderNewDraft.legs = [...this.state.orderNewDraft.legs, { ...draft }];
        } else {
            this.state.orderNewDraft.legs = this.state.orderNewDraft.legs.map((l, i) => (i === idx ? { ...draft } : l));
        }
        this.state.orderNewLegFormOpen = false;
        this.state.legTried = false;
        this.state.legErrHidden = {};
        this.state.legEditIndex = null;
        this.state.legSaving = false;
    }

    // The orange pencil reopens a saved leg in the Add Transport popup; Confirm then replaces it.
    editLeg(index) {
        const leg = this.state.orderNewDraft.legs[index];
        if (!leg) return;
        this.openLegForm();
        this.state.orderNewLegDraft = { ...leg, via_open: (leg.via_stops || []).length > 0 };
        this.state.legEditIndex = index;
        this.state.legSuggest = { start: [], end: [], via: [] };
        const hasPt = (la, lo) => la !== undefined && la !== null && lo !== undefined && lo !== null;
        const s = hasPt(leg.start_lat, leg.start_lon) ? { lat: leg.start_lat, lon: leg.start_lon } : null;
        const e = hasPt(leg.end_lat, leg.end_lon) ? { lat: leg.end_lat, lon: leg.end_lon } : null;
        this.state.legCoords = { start: s, end: e, via: null };
        this.state.legMap = {
            start: s ? this.mapSrcFor(s.lat, s.lon) : '',
            end: e ? this.mapSrcFor(e.lat, e.lon) : '',
        };
        this.updateLegRoute();
    }

    // Itinerary date label, e.g. "Thu, 10 Dec 2026 00:00".
    legDateLabel(leg) {
        const d = this.parseJobSheetDate(leg.travel_date);
        const day = d ? d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '';
        const time = leg.travel_time || '';
        return [day, time].filter(Boolean).join(' ');
    }

    // Leg TOTAL column: the journey price when one is entered, otherwise N/A.
    legTotalLabel(leg) {
        const n = parseFloat(String(leg.journey_price || '').replace(/,/g, ''));
        return isNaN(n) || !leg.journey_price ? 'N/A' : this.formatAmount(n);
    }

    // Itinerary footer total: product amounts plus any leg journey prices.
    get itinTotal() {
        const lines = (this.state.orderNewDraft.lines || []).reduce((s, l) => s + this.lineAmount(l), 0);
        const legs = (this.state.orderNewDraft.legs || []).reduce((s, l) => {
            const n = parseFloat(String(l.journey_price || '').replace(/,/g, ''));
            return s + (isNaN(n) ? 0 : n);
        }, 0);
        return this.formatAmount(lines + legs);
    }

    // Required-field messages shown after Confirm, as on the reference (start, start date, end).
    get legErrors() {
        if (!this.state.legTried) return [];
        const d = this.state.orderNewLegDraft;
        const hidden = this.state.legErrHidden || {};
        const all = [];
        if (!d.pickup_location) all.push({ key: 'start', msg: 'The transport leg start field is required.' });
        if (!d.travel_date) all.push({ key: 'date', msg: 'The transport leg start date field is required.' });
        if (!d.drop_location) all.push({ key: 'end', msg: 'The transport leg end field is required.' });
        return all.filter((e) => !hidden[e.key]);
    }

    dismissLegError(key) {
        this.state.legErrHidden = { ...(this.state.legErrHidden || {}), [key]: true };
    }

    removeLeg(index) {
        const legs = [...this.state.orderNewDraft.legs];
        legs.splice(index, 1);
        this.state.orderNewDraft.legs = legs;
    }

    legVehicleLabel(leg) {
        const v = this.state.vehiclesRows.find((r) => r.id === parseInt(leg.vehicle_id, 10));
        return v ? v.name : '';
    }

    legDriverLabel(leg) {
        const d = this.state.driversRows.find((r) => r.id === parseInt(leg.driver_id, 10));
        return d ? d.name : '';
    }

    // -- Product mini-form --
    openLineForm() {
        this.state.orderNewLineDraft = { name: '', category: '', quantity: 1, price_unit: 1, notes: '' };
        this.state.orderNewLineFormOpen = true;
    }

    // Price shown in the Add Product popup: quantity x unit price.
    get lineDraftAmount() {
        const d = this.state.orderNewLineDraft;
        return ((parseFloat(d.quantity) || 0) * (parseFloat(d.price_unit) || 0)).toFixed(2);
    }

    cancelLineForm() { this.state.orderNewLineFormOpen = false; }

    onLineDraftFieldInput(field, ev) {
        this.state.orderNewLineDraft[field] = ev.target.value;
    }

    saveLineForm() {
        const draft = this.state.orderNewLineDraft;
        if (!draft.name || !draft.name.trim()) return;
        this.state.orderNewDraft.lines = [...this.state.orderNewDraft.lines, { ...draft }];
        this.state.orderNewLineFormOpen = false;
    }

    removeLine(index) {
        const lines = [...this.state.orderNewDraft.lines];
        lines.splice(index, 1);
        this.state.orderNewDraft.lines = lines;
    }

    lineAmount(line) {
        return (parseFloat(line.quantity) || 0) * (parseFloat(line.price_unit) || 0);
    }

    get orderNewHasItinerary() {
        return this.state.orderNewDraft.legs.length > 0 || this.state.orderNewDraft.lines.length > 0;
    }

    // Required-field messages for the New order form; shown after Create order is clicked.
    get orderNewErrors() {
        const d = this.state.orderNewDraft;
        return {
            name: d.company_name || d.customer_name ? '' : 'Enter a company or customer name.',
            email: d.customer_email ? '' : 'The email address field is required.',
        };
    }

    async onCreateOrder() {
        const draft = this.state.orderNewDraft;
        this.state.orderNewTried = true;
        const errs = this.orderNewErrors;
        if (errs.name || errs.email) return;
        this.state.orderNewSaving = true;
        try {
            let customerId;
            if (draft.customer_email) {
                const label = draft.customer_name ? `${draft.customer_name} <${draft.customer_email}>` : draft.customer_email;
                customerId = await this.orm.call('res.partner', 'find_or_create', [label]);
            } else {
                const ids = await this.orm.create('res.partner', [{ name: draft.customer_name }]);
                customerId = Array.isArray(ids) ? ids[0] : ids;
            }
            if (draft.customer_phone) {
                await this.orm.write('res.partner', [customerId], { phone: draft.customer_phone });
            }

            const vals = {
                customer_id: customerId,
                company_name: draft.company_name || '',
                enquiry_source: draft.enquiry_source || false,
                passenger_name: draft.passenger_name || '',
                passenger_position: draft.passenger_position || '',
                passenger_email: draft.passenger_email || '',
                passenger_phone: draft.passenger_phone || '',
                leg_ids: draft.legs.map((leg) => [0, 0, {
                    pickup_location: leg.pickup_location || '',
                    drop_location: leg.drop_location || '',
                    travel_date: this.dmyToIso(leg.travel_date) || false,
                    travel_time: leg.travel_time || '',
                    vehicle_id: leg.vehicle_id ? parseInt(leg.vehicle_id, 10) : false,
                    driver_id: leg.driver_id ? parseInt(leg.driver_id, 10) : false,
                    vehicle_type: leg.vehicle_type || '',
                    return_journey: !!leg.return_journey,
                    return_date: leg.return_journey ? (this.dmyToIso(leg.return_date) || false) : false,
                    return_time: leg.return_journey ? (leg.return_time || '') : '',
                    fixed_end: !!leg.fixed_end,
                    end_date: leg.fixed_end ? (this.dmyToIso(leg.end_date) || false) : false,
                    end_time: leg.fixed_end ? (leg.end_time || '') : '',
                    via_stops: (leg.via_stops || []).map((v) => v.name).join('\n'),
                    distance_km: parseFloat(leg.distance_km) || 0,
                    duration_min: parseInt(leg.duration_min, 10) || 0,
                }]),
                line_ids: draft.lines.map((line) => [0, 0, {
                    name: line.name,
                    quantity: parseFloat(line.quantity) || 1,
                    price_unit: parseFloat(line.price_unit) || 0,
                }]),
            };
            await this.orm.create('transporters.order', [vals]);
            this.resetOrderNewDraft();
            this.state.activePage = 'orders';
            await this.fetchOrders();
        } finally {
            this.state.orderNewSaving = false;
        }
    }

    // ── Customers page ───────────────────────────────────────────
    async fetchCustomers() {
        const [rows, categories, staff] = await Promise.all([
            this.orm.searchRead(
                'res.partner', [['customer_rank', '>', 0]],
                ['name', 'email', 'phone', 'category_id', 'transporters_staff_id',
                    'transporters_credit_limit', 'create_date', 'transporters_last_order_date',
                    'transporters_orders_count', 'transporters_confirmed_orders_count', 'child_ids',
                    'transporters_contact_name', 'website', 'vat', 'transporters_facebook', 'transporters_skype'],
                { order: 'id desc', limit: 200 }
            ),
            this.orm.searchRead('res.partner.category', [], ['name']),
            this.orm.searchRead('res.users', [], ['name']),
        ]);
        const childIds = [...new Set(rows.flatMap((r) => r.child_ids || []))];
        const children = childIds.length
            ? await this.orm.searchRead('res.partner', [['id', 'in', childIds]], ['name'])
            : [];
        this.state.childNamesMap = Object.fromEntries(children.map((c) => [c.id, (c.name || '').toLowerCase()]));
        this.state.customersRows = rows;
        this.state.categoryMap = Object.fromEntries(categories.map((c) => [c.id, c.name]));
        this.state.staffOptionsRows = staff;
    }

    onCustomersSearchInput(ev) { this.state.customersSearch = ev.target.value; this.state.customersPage = 1; }
    toggleCustomersAdvancedSearch() { this.state.customersAdvancedSearchOpen = !this.state.customersAdvancedSearchOpen; }
    onCustomersCategoryFilter(ev) { this.state.customersCategoryFilter = [...ev.target.selectedOptions].map((o) => o.value).filter(Boolean); this.state.customersPage = 1; }
    onCustomersStaffFilter(ev) { this.state.customersStaffFilter = [...ev.target.selectedOptions].map((o) => o.value).filter(Boolean); this.state.customersPage = 1; }
    onCustomersOrdersBound(ev) { this.state.customersOrdersBound = ev.target.value; this.state.customersPage = 1; }
    onCustomersContactInput(ev) { this.state.customersContact = ev.target.value; this.state.customersPage = 1; }
    onCustomersTagInput(ev) { this.state.customersTagText = ev.target.value; this.state.customersPage = 1; }
    onCustomersTagMode(ev) { this.state.customersTagMode = ev.target.value; this.state.customersPage = 1; }

    // ── Customers Actions panel (Export) ──────────────────────────
    get exportColumns() {
        return [
            { key: 'cust_id', label: 'Customer ID' }, { key: 'company_name', label: 'Company Name' },
            { key: 'customer_name', label: 'Name' }, { key: 'registered_name', label: 'Registered Company Name' },
            { key: 'tax_number', label: 'Tax Number' }, { key: 'category', label: 'Category' },
            { key: 'staff_assigned', label: 'Assigned Staff' }, { key: 'customer_email', label: 'E-Mail' },
            { key: 'customer_phone', label: 'Phone' }, { key: 'customer_website', label: 'Website' },
            { key: 'customer_facebook', label: 'Facebook' }, { key: 'customer_skype', label: 'Skype' },
            { key: 'credit_limit', label: 'Credit limit' },
        ];
    }
    toggleExportPanel() { this.state.customersExportOpen = !this.state.customersExportOpen; }
    toggleExportCols() { this.state.customersColsOpen = !this.state.customersColsOpen; }
    setAllExportCols(v) {
        const m = {};
        this.exportColumns.forEach((c) => { m[c.key] = v; });
        this.state.customersExportCols = m;
    }
    toggleExportCol(key, ev) {
        this.state.customersExportCols = { ...this.state.customersExportCols, [key]: ev.target.checked };
    }
    exportCell(r, key) {
        switch (key) {
            case 'cust_id': return r.id;
            case 'company_name': return r.name || '';
            case 'customer_name': return r.transporters_contact_name || '';
            case 'registered_name': return r.transporters_registered_name || '';
            case 'tax_number': return r.vat || '';
            case 'category': return this.categoryLabel(r) || '';
            case 'staff_assigned': return this.m2oName(r.transporters_staff_id) || '';
            case 'customer_email': return r.email || '';
            case 'customer_phone': return r.phone || '';
            case 'customer_website': return r.website || '';
            case 'customer_facebook': return r.transporters_facebook || '';
            case 'customer_skype': return r.transporters_skype || '';
            case 'credit_limit': return r.transporters_credit_limit || 0;
            default: return '';
        }
    }
    downloadCustomersCsv() {
        const cols = this.exportColumns.filter((c) => this.state.customersExportCols[c.key]);
        if (!cols.length) { window.alert('Select at least one output column.'); return; }
        const esc = (v) => '"' + String(v).replace(/"/g, '""') + '"';
        const lines = [cols.map((c) => esc(c.label)).join(',')];
        this.sortedCustomersRows.forEach((r) => lines.push(cols.map((c) => esc(this.exportCell(r, c.key))).join(',')));
        const blob = new Blob([lines.join(String.fromCharCode(10))], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'customers.csv';
        a.click();
        URL.revokeObjectURL(url);
    }

    // ── Add customer page (matches reference /customer/create) ───
    openNewCustomerPage() {
        this.state.customerEditId = null;
        this.state.customerDraft = {
            company_name: '', customer_name: '', registered_name: '', customer_email: '',
            customer_phone: '', customer_website: '', customer_facebook: '', customer_skype: '',
            cat_id: '', staff_assigned: '', credit_limit: '0.00',
        };
        this.setPage('customer_new');
    }
    onCustomerDraftInput(field, ev) {
        this.state.customerDraft[field] = ev.target.value;
        this.state.customerErrors = { company: '', customer: '' };
    }
    cancelNewCustomer() { this.state.customerEditId = null; this.setPage('customers'); }
    async submitNewCustomer(ev) {
        ev.preventDefault();
        const d = this.state.customerDraft;
        const bothEmpty = !(d.company_name || '').trim() && !(d.customer_name || '').trim();
        this.state.customerErrors = bothEmpty ? {
            company: 'The company name field is required when customer name is .',
            customer: 'The customer name field is required when company name is .',
        } : { company: '', customer: '' };
        if (bothEmpty) return;
        const name = (d.company_name || '').trim() || (d.customer_name || '').trim() || (d.customer_email || '').trim();
        const vals = {
            name,
            email: d.customer_email || false,
            phone: d.customer_phone || false,
            website: d.customer_website || false,
            customer_rank: 1,
            transporters_contact_name: d.customer_name || false,
            transporters_registered_name: d.registered_name || false,
            transporters_facebook: d.customer_facebook || false,
            transporters_skype: d.customer_skype || false,
            category_id: d.cat_id ? [[6, 0, [parseInt(d.cat_id, 10)]]] : [[6, 0, []]],
            transporters_staff_id: d.staff_assigned ? parseInt(d.staff_assigned, 10) : false,
            transporters_credit_limit: parseFloat(d.credit_limit) || 0,
        };
        const editId = this.state.customerEditId;
        try {
            if (editId) {
                await this.orm.write('res.partner', [editId], vals);
            } else {
                await this.orm.create('res.partner', [vals]);
            }
        } catch (err) {
            window.alert('Could not save the customer. Please check the details and try again.');
            return;
        }
        this.state.customerEditId = null;
        await this.fetchCustomers();
        this.state.customersPage = 1;
        if (editId) {
            this.setFlash('customersFlash', `${name} - Customer Updated!`);
            await this.openCustomerView(editId);
            return;
        }
        this.setFlash('customersFlash', `${name} - Customer Created!`);
        this.setPage('customers');
    }
    formatDayLabel(dt) {
        if (!dt) return '';
        const d = new Date(String(dt).replace(' ', 'T') + (String(dt).length <= 10 ? 'T00:00:00' : 'Z'));
        if (isNaN(d.getTime())) return String(dt).split(' ')[0];
        const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
        const mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
        return `${wd}, ${String(d.getDate()).padStart(2, '0')} ${mo} ${d.getFullYear()}`;
    }
    onCustomersNameEmailInput(ev) { this.state.customersNameEmail = ev.target.value; this.state.customersPage = 1; }
    onCustomersQuickDate(ev) {
        const v = ev.target.value;
        this.state.customersQuickDate = v;
        const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const now = new Date();
        const daysAgo = (n) => { const d = new Date(now); d.setDate(d.getDate() - n); return d; };
        const range = {
            today: [now, now],
            yesterday: [daysAgo(1), daysAgo(1)],
            past7: [daysAgo(7), now],
            past14: [daysAgo(14), now],
            past30: [daysAgo(30), now],
            last_month: [new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 0)],
            this_month: [new Date(now.getFullYear(), now.getMonth(), 1), now],
            this_year: [new Date(now.getFullYear(), 0, 1), now],
            past3m: [daysAgo(91), now],
            past6m: [daysAgo(182), now],
            past1y: [daysAgo(365), now],
        }[v];
        if (range) {
            this.state.customersDateStart = this.fmtJobSheetDate(range[0]);
            this.state.customersDateEnd = this.fmtJobSheetDate(range[1]);
        }
        this.state.customersPage = 1;
    }
    onCustomersDateType(ev) { this.state.customersDateType = ev.target.value; this.state.customersPage = 1; }
    onCustomersDateStart(ev) { this.state.customersDateStart = ev.target.value; this.state.customersQuickDate = 'custom'; this.state.customersPage = 1; }
    onCustomersDateEnd(ev) { this.state.customersDateEnd = ev.target.value; this.state.customersQuickDate = 'custom'; this.state.customersPage = 1; }
    onCustomersOrdersValue(ev) { this.state.customersOrdersMin = ev.target.value; this.state.customersPage = 1; }
    onCustomersOrdersMode(ev) { this.state.customersOrdersMode = ev.target.value; this.state.customersPage = 1; }
    onCustomersClearAdvanced() {
        Object.assign(this.state, {
            customersQuickDate: '', customersDateType: 'created', customersDateStart: '', customersDateEnd: '',
            customersNameEmail: '', customersOrdersMin: '', customersOrdersMax: '', customersOrdersMode: 'all',
            customersCategoryFilter: [], customersStaffFilter: [], customersOrdersBound: 'min',
            customersContact: '', customersTagText: '', customersTagMode: 'any', customersPage: 1,
        });
    }

    get categoryOptions() { return Object.entries(this.state.categoryMap); }

    categoryLabel(row) {
        const names = (row.category_id || []).map((id) => this.state.categoryMap[id]).filter(Boolean);
        return names.length ? names.join(', ') : null;
    }

    get filteredCustomersRows() {
        const kw = (this.state.customersSearch || '').toLowerCase().trim();
        const categoryFilter = this.state.customersCategoryFilter;
        const staffFilter = this.state.customersStaffFilter;
        let rows = this.state.customersRows;
        if (kw) {
            rows = rows.filter((r) =>
                (r.name || '').toLowerCase().includes(kw) ||
                (r.email || '').toLowerCase().includes(kw) ||
                (r.phone || '').toLowerCase().includes(kw)
            );
        }
        if (categoryFilter.length) {
            rows = rows.filter((r) => {
                const ids = (r.category_id || []).map(String);
                return categoryFilter.some((v) => (v === '__none' ? !ids.length : ids.includes(v)));
            });
        }
        if (staffFilter.length) {
            rows = rows.filter((r) => {
                const id = this.m2oId(r.transporters_staff_id);
                return staffFilter.some((v) => (v === '__none' ? !id : String(id) === v));
            });
        }

        const s = this.state;
        const contactKw = (s.customersContact || '').toLowerCase().trim();
        if (contactKw) {
            rows = rows.filter((r) => (r.child_ids || []).some((cid) => (s.childNamesMap[cid] || '').includes(contactKw)));
        }
        const tags = (s.customersTagText || '').toLowerCase().split(',').map((t) => t.trim()).filter(Boolean);
        if (tags.length) {
            rows = rows.filter((r) => {
                const names = (r.category_id || []).map((id) => (s.categoryMap[id] || '').toLowerCase());
                return s.customersTagMode === 'all'
                    ? tags.every((t) => names.some((n) => n.includes(t)))
                    : tags.some((t) => names.some((n) => n.includes(t)));
            });
        }
        const nameEmail = (s.customersNameEmail || '').toLowerCase().trim();
        if (nameEmail) {
            rows = rows.filter((r) => (r.name || '').toLowerCase().includes(nameEmail) || (r.email || '').toLowerCase().includes(nameEmail));
        }
        const custStartIso = this.dmyToIso(s.customersDateStart);
        const custEndIso = this.dmyToIso(s.customersDateEnd);
        if (custStartIso || custEndIso) {
            const field = s.customersDateType === 'last_order' ? 'transporters_last_order_date' : 'create_date';
            rows = rows.filter((r) => {
                const day = (r[field] || '').split(' ')[0];
                if (!day) return false;
                if (custStartIso && day < custStartIso) return false;
                if (custEndIso && day > custEndIso) return false;
                return true;
            });
        }
        const orderVal = parseInt(s.customersOrdersMin, 10);
        const countOf = (r) => (s.customersOrdersMode === 'confirmed' ? r.transporters_confirmed_orders_count : r.transporters_orders_count) || 0;
        if (!isNaN(orderVal)) rows = rows.filter((r) => (s.customersOrdersBound === 'max' ? countOf(r) <= orderVal : countOf(r) >= orderVal));
        return rows;
    }

    // ── Customers list: sorting ──────────────────────────────────
    onCustomersSortClick(field) {
        if (this.state.customersSortField === field) {
            this.state.customersSortDir = this.state.customersSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            this.state.customersSortField = field;
            this.state.customersSortDir = 'asc';
        }
    }

    sortIconClassCustomers(field) {
        return this.state.customersSortField === field ? 'tp_sort_icon tp_sort_icon_active' : 'tp_sort_icon';
    }

    get sortedCustomersRows() {
        const field = this.state.customersSortField;
        const dir = this.state.customersSortDir === 'asc' ? 1 : -1;
        const rows = [...this.filteredCustomersRows];
        rows.sort((a, b) => {
            let va, vb;
            if (field === 'name') { va = a.name || ''; vb = b.name || ''; }
            else if (field === 'created') { va = a.create_date || ''; vb = b.create_date || ''; }
            else if (field === 'last_order') { va = a.transporters_last_order_date || ''; vb = b.transporters_last_order_date || ''; }
            else { va = a.id; vb = b.id; }
            if (va < vb) return -1 * dir;
            if (va > vb) return 1 * dir;
            return 0;
        });
        return rows;
    }

    // ── Customers list: pagination ───────────────────────────────
    onCustomersPageSize(ev) { this.state.customersPageSize = parseInt(ev.target.value, 10) || 10; this.state.customersPage = 1; }
    onCustomersPrevPage() { this.state.customersPage = Math.max(1, this.state.customersPage - 1); }
    onCustomersNextPage() { this.state.customersPage = Math.min(this.customersTotalPages, this.state.customersPage + 1); }
    goToCustomersPage(page) { this.state.customersPage = page; }

    get customersTotal() { return this.sortedCustomersRows.length; }
    get customersTotalPages() { return Math.max(1, Math.ceil(this.customersTotal / this.state.customersPageSize)); }

    get customersPageNumbers() {
        const nums = [];
        for (let i = 1; i <= this.customersTotalPages; i++) nums.push(i);
        return nums;
    }

    get pagedCustomersRows() {
        const start = (this.state.customersPage - 1) * this.state.customersPageSize;
        return this.sortedCustomersRows.slice(start, start + this.state.customersPageSize);
    }

    // ── Customers list: row actions ──────────────────────────────
    onEditCustomerRow(id, ev) {
        ev.stopPropagation();
        this.openEditCustomerPage(id);
    }

    // Sequential customer numbers (1, 2, 3 ...) in creation order, like the reference site
    customerSeq(id) {
        const sorted = [...this.state.customersRows].sort((a, b) => a.id - b.id);
        const idx = sorted.findIndex((r) => r.id === id);
        return idx >= 0 ? idx + 1 : '';
    }

    get customerInitials() {
        const d = this.state.customerDraft || {};
        const src = (d.company_name || d.customer_name || d.customer_email || '').trim();
        return src ? src.slice(0, 2).toUpperCase() : 'NA';
    }

    async openEditCustomerPage(id) {
        const [rec] = await this.orm.searchRead(
            'res.partner', [['id', '=', id]],
            ['name', 'email', 'phone', 'website', 'transporters_contact_name', 'transporters_registered_name',
                'transporters_facebook', 'transporters_skype', 'category_id', 'transporters_staff_id',
                'transporters_credit_limit']
        );
        if (!rec) return;
        const cat = (rec.category_id || [])[0];
        const staff = this.m2oId(rec.transporters_staff_id);
        this.state.customerDraft = {
            company_name: rec.name || '',
            customer_name: rec.transporters_contact_name || '',
            registered_name: rec.transporters_registered_name || '',
            customer_email: rec.email || '',
            customer_phone: rec.phone || '',
            customer_website: rec.website || '',
            customer_facebook: rec.transporters_facebook || '',
            customer_skype: rec.transporters_skype || '',
            cat_id: cat ? String(cat) : '',
            staff_assigned: staff ? String(staff) : '',
            credit_limit: (rec.transporters_credit_limit || 0).toFixed(2),
        };
        this.state.customerEditId = id;
        this.state.activePage = 'customer_new';
        await this.loadPage('customer_new');
    }

    // ── Customer detail page (matches reference /customer/<id>) ──
    async openCustomerView(id) {
        const [partner] = await this.orm.searchRead(
            'res.partner', [['id', '=', id]],
            ['name', 'email', 'phone', 'transporters_registered_name', 'transporters_contact_name', 'transporters_credit_limit', 'create_date']
        );
        if (!partner) return;
        const orders = await this.orm.searchRead(
            'transporters.order', [['customer_id', '=', id]],
            ['name', 'state', 'pickup_location', 'drop_location', 'vehicle_id', 'amount_total', 'order_date',
                'travel_date', 'create_date'],
            { order: 'create_date desc' }
        );
        this.state.customerViewId = id;
        this.state.customerView = { partner, orders };
        this.state.customerContacts = await this.orm.searchRead(
            'res.partner', [['parent_id', '=', id], ['type', '=', 'contact']],
            ['name', 'email', 'phone', 'mobile', 'function']
        );
        this.state.customerAddresses = await this.orm.searchRead(
            'res.partner', [['parent_id', '=', id], ['type', '!=', 'contact']],
            ['street', 'street2', 'city', 'zip', 'country_id']
        );
        this.state.customerAudit = await this.orm.searchRead(
            'mail.message', [['model', '=', 'res.partner'], ['res_id', '=', id]],
            ['subject', 'body', 'date', 'author_id', 'message_type'],
            { order: 'date desc', limit: 50 }
        );
        this.state.customerNotes = await this.fetchNotes(id);
        this.state.customerViewTab = 'overview';
        this.state.creditDraft = null;
        this.state.activePage = 'customer_view';
    }

    get customerViewStats() {
        const v = this.state.customerView;
        if (!v) return { lifetime: 0, open: 0, won: 0, last: '', count: 0, confirmed: 0 };
        const sum = (list) => list.reduce((s, o) => s + (o.amount_total || 0), 0);
        const won = v.orders.filter((o) => ['confirmed', 'completed'].includes(o.state));
        const open = v.orders.filter((o) => ['quote', 'unconfirmed'].includes(o.state));
        const last = v.orders.length ? v.orders[0].create_date : null;
        return {
            lifetime: sum(won),
            open: sum(open),
            won: won.length,
            confirmed: won.length,
            count: v.orders.length,
            last: last ? this.relativeAgo(last) : 'Never',
        };
    }

    relativeAgo(dt) {
        const then = new Date(String(dt).replace(' ', 'T') + 'Z');
        const hours = Math.round((Date.now() - then.getTime()) / 3600000);
        if (hours < 1) return 'just now';
        if (hours < 24) return `${hours} hours ago`;
        const days = Math.round(hours / 24);
        return `${days} day${days === 1 ? '' : 's'} ago`;
    }

    get customerViewMonths() {
        const v = this.state.customerView;
        const now = new Date();
        const months = [];
        for (let i = 11; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            months.push({ key: `${d.getFullYear()}-${d.getMonth()}`, label: d.toLocaleString('en-US', { month: 'short' }), count: 0 });
        }
        (v ? v.orders : []).forEach((o) => {
            const d = new Date(String(o.order_date || o.create_date).replace(' ', 'T') + (String(o.order_date || '').length > 10 ? 'Z' : ''));
            const m = months.find((x) => x.key === `${d.getFullYear()}-${d.getMonth()}`);
            if (m) m.count += 1;
        });
        const max = Math.max(1, ...months.map((m) => m.count));
        return months.map((m) => ({ ...m, pct: Math.round((m.count / max) * 100) }));
    }

    toggleViewMenu(name) { this.state.customerViewMenu = this.state.customerViewMenu === name ? '' : name; }
    goNewOrderFromView() { this.state.customerViewMenu = ''; this.goToNewOrder(); }
    openAddNote() {
        this.state.customerViewMenu = '';
        const d = new Date();
        const p = (n) => String(n).padStart(2, '0');
        this.state.noteDraft = {
            subject: '',
            message: '',
            date: `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`,
            starred: false,
            public: false,
        };
        this.state.noteModal = true;
    }
    closeAddNote() { this.state.noteModal = false; }
    async submitAddNote() {
        const draft = this.state.noteDraft;
        const subject = (draft.subject || '').trim();
        const body = (draft.message || '').trim();
        if (!subject && !body) return;
        await this.orm.call('res.partner', 'message_post', [this.state.customerViewId], {
            body: body,
            subject: subject,
            message_type: 'comment',
            subtype_xmlid: 'mail.mt_note',
        });
        this.state.noteModal = false;
        this.state.customerNotes = await this.fetchNotes(this.state.customerViewId);
        this.setFlash('customersFlash', 'Note added');
    }
    async refreshCustomerView() {
        const id = this.state.customerViewId;
        const tab = this.state.customerViewTab;
        this.state.tabLoading = true;
        try {
            await this.openCustomerView(id);
            this.state.customerViewTab = tab;
        } finally {
            this.state.tabLoading = false;
        }
    }
    openSendEmail() {
        this.state.emailWords = 0;
        this.state.emailModal = true;
    }
    closeSendEmail() { this.state.emailModal = false; }
    countEmailWords(ev) {
        const t = (ev.target.innerText || '').trim();
        this.state.emailWords = t ? t.split(/\s+/).length : 0;
    }
    sendEmailUnavailable() {
        this.state.emailModal = false;
        this.setFlash('customersFlash', 'Email sending is not set up yet');
    }
    openDriverSendEmail() {
        const v = this.state.driverView;
        this.state.customerViewMenu = '';
        this.state.driverMail = { to: v.email && v.email !== '—' ? v.email : '', subject: '', words: 0, template: false };
        this.state.driverMailOpen = true;
    }
    closeDriverMail() { this.state.driverMailOpen = false; }
    openListSendEmail() {
        this.state.listMail = { subject: '', words: 0, template: false };
        this.state.listMailOpen = true;
    }
    closeListMail() { this.state.listMailOpen = false; }
    countListMailWords(ev) {
        const t = (ev.target.innerText || '').trim();
        this.state.listMail.words = t ? t.split(/\s+/).length : 0;
    }
    sendListMail() {
        this.state.listMailOpen = false;
        this.setFlash('customersFlash', 'Email sending is not set up yet');
    }
    async openDriverAddress() {
        this.state.customerViewMenu = '';
        const countries = await this.orm.searchRead('res.country', [], ['id', 'name'], { order: 'name asc' });
        this.state.countryOptions = countries;
        const india = countries.find((c) => c.name === 'India');
        this.state.driverAddressDraft = { street: '', street2: '', street3: '', city: '', state_name: '', zip: '', country_id: india ? String(india.id) : '' };
        this.state.activePage = 'driver_address';
    }
    closeDriverAddress() { this.state.activePage = 'driver_view'; }
    async submitDriverAddress(ev) {
        ev.preventDefault();
        const d = this.state.driverAddressDraft;
        const driverId = this.state.driverView.id;
        await this.orm.create('transporters.driver.address', [{
            driver_id: driverId,
            street: d.street || false,
            street2: d.street2 || false,
            street3: d.street3 || false,
            city: d.city || false,
            state_name: d.state_name || false,
            zip: d.zip || false,
            country_id: d.country_id ? Number(d.country_id) : false,
        }]);
        await this.openDriverView(driverId);
        this.state.driverTab = 'addresses';
        this.setFlash('customersFlash', 'Address Created!');
    }
    async saveDriverEmailPrefs() {
        await this.orm.write('transporters.driver', [this.state.driverView.id], { disable_triggered_emails: !!this.state.driverDisableEmails });
        this.setFlash('customersFlash', 'Email preferences saved');
    }
    async openDriverLegacy() {
        const v = this.state.driverView;
        this.state.customerViewMenu = '';
        await this.fetchVehicleTypes();
        const [rec] = await this.orm.read('transporters.driver', [v.id], ['name', 'email', 'phone', 'vehicle_ids', 'disable_triggered_emails']);
        this.state.driverLegacy = {
            id: v.id, name: rec.name, email: rec.email || '', phone: rec.phone || '',
            days: v.days, vehicleIds: rec.vehicle_ids || [], disableEmails: !!rec.disable_triggered_emails,
            contacts: this.state.driverContacts || [],
        };
        this.state.activePage = 'driver_legacy';
    }
    openDriverSettingsPage() {
        const v = this.state.driverView;
        this.state.customerViewMenu = '';
        this.state.driverSettings = { id: v.id, name: v.name, email: v.email, phone: v.phone, days: v.days, jobsTab: 'upcoming' };
        this.state.activePage = 'driver_settings';
    }
    countDriverMailWords(ev) {
        const t = (ev.target.innerText || '').trim();
        this.state.driverMail.words = t ? t.split(/\s+/).length : 0;
    }
    sendDriverMail() {
        this.state.driverMailOpen = false;
        this.setFlash('customersFlash', 'Email sending is not set up yet');
    }
    get dayOptions() {
        return [
            { key: 'mon', label: 'Mon' }, { key: 'tue', label: 'Tue' }, { key: 'wed', label: 'Wed' },
            { key: 'thu', label: 'Thu' }, { key: 'fri', label: 'Fri' }, { key: 'sat', label: 'Sat' }, { key: 'sun', label: 'Sun' },
        ];
    }
    toggleDriverDay(key) {
        const days = new Set(this.state.driverDraft.working_days);
        if (days.has(key)) days.delete(key); else days.add(key);
        this.state.driverDraft.working_days = [...days];
    }
    toggleMapFullscreen(ev) {
        const wrap = ev.target.closest('.tp_dn_map_wrap');
        if (document.fullscreenElement) {
            document.exitFullscreen();
        } else if (wrap && wrap.requestFullscreen) {
            wrap.requestFullscreen();
        }
    }
    changeDriverPassword() {
        this.state.showDriverPassword = true;
        this.state.driverDraft.pw1 = '';
        this.state.driverDraft.pw2 = '';
        setTimeout(() => {
            const box = document.querySelector('.tp_dn_pw');
            let el = box ? box.parentElement : null;
            while (el && el !== document.body) {
                const s = getComputedStyle(el);
                if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight) break;
                el = el.parentElement;
            }
            const scroller = (el && el !== document.body) ? el : document.scrollingElement;
            scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
        }, 80);
    }
    closeDriverPassword() {
        this.state.showDriverPassword = false;
        this.state.driverDraft.pw1 = '';
        this.state.driverDraft.pw2 = '';
    }
    driverMenuItems(name) {
        const svg = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
        const icons = {
            'Send email': svg('<path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/>'),
            'Email': svg('<rect x="2" y="4" width="20" height="16" rx="2"/><polyline points="22 6 12 13 2 6"/>'),
            'Call': svg('<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.8 12.8 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.8 12.8 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>'),
            'Open driver settings page': svg('<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>'),
            'Copy driver link': svg('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'),
            'Edit details': svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
            'Manage contacts': svg('<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'),
            'Manage addresses': svg('<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>'),
            'Daily job sheet': svg('<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>'),
            'View audit log': svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/><polyline points="12 7 12 12 15 14"/>'),
            'Use legacy view': svg('<polyline points="15 18 9 12 15 6"/>'),
            'Delete supplier': svg('<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>'),
        };
        return this.driverMenuItemsRaw(name).map((it) => {
            let key = it.label;
            if (key.startsWith('Email ')) key = 'Email';
            if (key.startsWith('Call ')) key = 'Call';
            return Object.assign({}, it, { icon: markup(icons[key] || ''), danger: key === 'Delete supplier' });
        });
    }
    driverMenuItemsRaw(name) {
        const v = this.state.driverView;
        const notSet = (label) => ({ label: label, run: () => { this.setFlash('customersFlash', `${label} is not set up yet`); } });
        const tab = (t) => () => { this.state.driverTab = t; };
        if (name === 'communicate') return [
            { label: 'Send email', run: () => this.openDriverSendEmail() },
            { label: `Email ${v.email}`, run: () => { window.location.href = `mailto:${v.email}`; } },
            { label: `Call ${v.phone}`, run: () => { window.location.href = `tel:${v.phone}`; } },
            { label: 'Open driver settings page', run: () => this.openDriverSettingsPage() },
            { label: 'Copy driver link', run: () => {
                if (navigator.clipboard) navigator.clipboard.writeText(window.location.href);
                this.setFlash('customersFlash', 'Driver link copied');
            } },
        ];
        if (name === 'create') return [notSet('Add note'), { label: 'Add contact', run: () => this.openDriverContact() }, { label: 'Add address', run: () => this.openDriverAddress() }];
        if (name === 'manage') return [
            { label: 'Edit details', run: () => this.openEditDriver(v.id) },
            { label: 'Manage contacts', run: tab('contacts') },
            { label: 'Manage addresses', run: tab('addresses') },
            { label: 'Daily job sheet', run: tab('daily') },
        ];
        if (name === 'more') return [
            { label: 'View audit log', run: tab('audit') },
            { label: 'Use legacy view', run: () => this.openDriverLegacy() },
            { label: 'Delete supplier', run: () => this.deleteDriverRow(v.id, 'Delete this supplier permanently?').then(() => { this.state.activePage = 'drivers'; }) },
        ];
        return [];
    }
    runDriverMenuItem(item) {
        this.state.customerViewMenu = '';
        item.run();
    }
    openDriverContact() {
        this.state.driverContactDraft = { first: '', surname: '', email: '', phone: '', mobile: '', position: '' };
        this.state.activePage = 'driver_contact';
    }
    closeDriverContact() {
        this.state.activePage = 'driver_view';
    }
    async submitDriverContact(ev) {
        ev.preventDefault();
        const d = this.state.driverContactDraft;
        const name = (d.first || '').trim();
        if (!name) return;
        const driverId = this.state.driverView.id;
        await this.orm.create('transporters.driver.contact', [{
            driver_id: driverId,
            name: name,
            surname: d.surname || false,
            email: d.email || false,
            phone: d.phone || false,
            mobile: d.mobile || false,
            position: d.position || false,
        }]);
        await this.openDriverView(driverId);
        this.state.driverTab = 'contacts';
        this.setFlash('customersFlash', `${name} - Contact Created!`);
    }
    backToDrivers() {
        this.state.activePage = 'drivers';
        this.fetchDrivers();
    }
    async openDriverView(id) {
        const [r] = await this.orm.searchRead('transporters.driver', [['id', '=', id]],
            ['name', 'email', 'phone', 'working_days', 'vehicle_ids', 'active', 'disable_triggered_emails']);
        if (!r) return;
        if (!this.state.vehicleTypeRows.length) await this.fetchVehicleTypes();
        const vehicles = this.state.vehicleTypeRows
            .filter((v) => (r.vehicle_ids || []).includes(v.id))
            .map((v) => `1× ${v.name}`).join(' · ');
        const days = (r.working_days || '').split(',').filter(Boolean)
            .map((d) => d.charAt(0).toUpperCase() + d.slice(1)).join(', ');
        const initials = (r.name || '').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
        this.state.driverView = {
            id: id, name: r.name, initials: initials || '?', email: r.email || '—', phone: r.phone || '—',
            active: !!r.active, vehicles: vehicles || '—', days: days || '—',
        };
        this.state.driverContacts = await this.orm.searchRead('transporters.driver.contact', [['driver_id', '=', id]],
            ['name', 'surname', 'email', 'phone', 'mobile', 'position'], { order: 'id desc' });
        this.state.driverEditId = null;
        this.state.driverDisableEmails = !!r.disable_triggered_emails;
        this.state.driverAudit = await this.orm.searchRead('mail.message', [['model', '=', 'transporters.driver'], ['res_id', '=', id]],
            ['subject', 'body', 'date', 'author_id'], { order: 'date desc', limit: 50 });
        this.state.driverAddresses = await this.orm.searchRead('transporters.driver.address', [['driver_id', '=', id]],
            ['street', 'street2', 'street3', 'city', 'state_name', 'zip', 'country_id'], { order: 'id desc' });
        this.state.driverTab = 'overview';
        this.state.activePage = 'driver_view';
    }
    photoDataUrl(b64) {
        // Guess the image type from the base64 header so the preview renders for JPEG/PNG/GIF/WEBP.
        const mime = b64.startsWith('/9j/') ? 'image/jpeg'
            : b64.startsWith('R0lGOD') ? 'image/gif'
            : b64.startsWith('UklGR') ? 'image/webp'
            : 'image/png';
        return `data:${mime};base64,${b64}`;
    }
    async openEditDriver(id) {
        const [r] = await this.orm.searchRead('transporters.driver', [['id', '=', id]],
            ['name', 'email', 'phone', 'website', 'facebook', 'skype', 'category', 'staff_id', 'vehicle_ids', 'base_location',
                'internal_note', 'bank_details', 'working_days', 'can_bid', 'gps_tracking', 'disable_triggered_emails', 'photo']);
        if (!r) return;
        await this.openAddDriver();
        this.state.driverEditId = id;
        const savedPhoto = r.photo ? this.photoDataUrl(r.photo) : null;
        this.state.driverDraft = {
            name: r.name || '', registered: '', email: r.email || '', phone: r.phone || '', website: r.website || '',
            facebook: r.facebook || '', skype: r.skype || '', category: r.category || '',
            staff_id: r.staff_id ? String(r.staff_id[0]) : '', vehicle_ids: r.vehicle_ids || [],
            base_location: r.base_location || '', internal_note: r.internal_note || '', bank_details: r.bank_details || '',
            working_days: r.working_days ? r.working_days.split(',') : ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], can_bid: !!r.can_bid,
            gps_tracking: r.gps_tracking || 'default', disable_triggered_emails: !!r.disable_triggered_emails,
            photo: null, photoPreview: savedPhoto, pw1: '', pw2: '',
        };
        this.state.showDriverPassword = false;
        this.state.mapQuery = r.base_location || '';
    }
    async deleteDriverFromEdit() {
        const id = this.state.driverEditId;
        if (!id) return;
        if (!window.confirm('Delete this supplier permanently? This cannot be undone.')) return;
        await this.orm.unlink('transporters.driver', [id]);
        this.state.driverEditId = null;
        this.state.activePage = 'drivers';
        await this.fetchDrivers();
        this.setFlash('customersFlash', 'Driver Deleted!');
    }
    async openAddDriver() {
        this.state.driverEditId = null;
        this.state.driverDraft = {
            name: '', registered: '', email: '', phone: '', website: '', facebook: '', skype: '',
            category: '', staff_id: '', vehicle_ids: [], base_location: '', internal_note: '', bank_details: '', photo: null,
            working_days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], can_bid: false, gps_tracking: 'default', disable_triggered_emails: false,
        };
        if (!this.state.staffOptionsRows.length) {
            this.state.staffOptionsRows = await this.orm.searchRead('res.users', [], ['id', 'name'], { limit: 200, order: 'name asc' });
        }
        if (!this.state.vehicleTypeRows.length) {
            await this.fetchVehicleTypes();
        }
        this.state.driverDraft.vehicle_ids = this.state.vehicleTypeRows.map((v) => v.id);
        this.state.mapQuery = '';
        this.state.mapSuggestions = [];
        this.state.mapSrc = 'https://www.openstreetmap.org/export/embed.html?bbox=-0.2%2C51.42%2C0.05%2C51.60&layer=mapnik';
        this.state.activePage = 'driver_new';
    }
    closeAddDriver() { this.state.activePage = 'drivers'; }
    onDriverDraftInput(field, ev) { this.state.driverDraft[field] = ev.target.value; }
    toggleDriverVehicle(id, ev) {
        const set = new Set(this.state.driverDraft.vehicle_ids);
        if (ev.target.checked) set.add(id); else set.delete(id);
        this.state.driverDraft.vehicle_ids = [...set];
    }
    onMapSearchInput(ev) {
        const q = ev.target.value;
        this.state.mapQuery = q;
        this.state.driverDraft.base_location = q;
        clearTimeout(this._mapTimer);
        if (q.trim().length < 3) {
            this.state.mapSuggestions = [];
            return;
        }
        this._mapTimer = setTimeout(() => this.searchMapPlaces(q), 300);
    }
    async deleteDriverRow(id, message = 'Are you sure?') {
        if (!window.confirm(message)) return;
        await this.orm.unlink('transporters.driver', [id]);
        await this.fetchDrivers();
        this.setFlash('customersFlash', 'Driver Deleted!');
    }
    onMapKeydown(ev) {
        if (ev.key === 'Enter' && this.state.mapSuggestions.length) {
            ev.preventDefault();
            this.pickMapPlace(this.state.mapSuggestions[0]);
        }
    }
    searchMapPlaces(q) {
        const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`;
        fetch(url).then((r) => r.json()).then((rows) => {
            this.state.mapSuggestions = rows.map((r) => ({ name: r.display_name, lat: r.lat, lon: r.lon, bb: r.boundingbox }));
        }).catch(() => {
            this.state.mapSuggestions = [];
        });
    }
    pickMapPlace(p) {
        this.state.mapSuggestions = [];
        this.state.mapQuery = p.name;
        this.state.driverDraft.base_location = p.name;
        const [s, n, w, e] = p.bb;
        this.state.mapSrc = `https://www.openstreetmap.org/export/embed.html?bbox=${w},${s},${e},${n}&layer=mapnik&marker=${p.lat},${p.lon}`;
    }
    setDriverVehicleQty(id, ev) {
        const qty = Number(ev.target.value) || 0;
        const set = new Set(this.state.driverDraft.vehicle_ids);
        if (qty > 0) set.add(id); else set.delete(id);
        this.state.driverDraft.vehicle_ids = [...set];
    }
    onDriverPhoto(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            const dataUrl = String(reader.result);
            this.state.driverDraft.photoPreview = dataUrl;
            this.state.driverDraft.photo = dataUrl.split(',')[1];
        };
        reader.readAsDataURL(file);
    }
    async submitAddDriver(ev) {
        ev.preventDefault();
        const d = this.state.driverDraft;
        const name = (d.name || '').trim();
        if (!name) return;
        const vals = {
            name: name,
            email: d.email || false,
            phone: d.phone || false,
            website: d.website || false,
            facebook: d.facebook || false,
            skype: d.skype || false,
            category: d.category || false,
            staff_id: d.staff_id ? Number(d.staff_id) : false,
            vehicle_ids: [[6, 0, d.vehicle_ids]],
            base_location: d.base_location || false,
            internal_note: d.internal_note || false,
            bank_details: d.bank_details || false,
            photo: d.photo || false,
            working_days: (d.working_days || []).join(',') || false,
            can_bid: !!d.can_bid,
            gps_tracking: d.gps_tracking || 'default',
            disable_triggered_emails: !!d.disable_triggered_emails,
        };
        const editId = this.state.driverEditId;
        this.state.driverPwError = '';
        if (editId && this.state.showDriverPassword && d.pw1 !== d.pw2) {
            this.state.driverPwError = 'The new password confirmation does not match.';
            return;
        }
        if (editId) {
            vals.vehicle_ids = [[6, 0, d.vehicle_ids]];
            if (!d.photo) delete vals.photo;
            await this.orm.write('transporters.driver', [editId], vals);
            if (this.state.showDriverPassword && d.pw1) {
                await this.orm.call('transporters.driver', 'set_portal_password', [[editId], d.pw1]);
            }
            await this.orm.call('transporters.driver', 'message_post', [[editId]], { body: 'Supplier updated', message_type: 'comment', subtype_xmlid: 'mail.mt_note' });
            await this.orm.call('transporters.driver', 'message_post', [[editId]], { body: 'Supplier Save', message_type: 'comment', subtype_xmlid: 'mail.mt_note' });
        } else {
            const newId = await this.orm.create('transporters.driver', [vals]);
            await this.orm.call('transporters.driver', 'message_post', [[newId[0] || newId]], { body: 'Supplier created', message_type: 'comment', subtype_xmlid: 'mail.mt_note' });
        }
        this.state.driverEditId = null;
        if (editId) {
            await this.openDriverView(editId);
            this.setFlash('customersFlash', `${name} - Driver Updated!`);
            return;
        }
        this.state.activePage = 'drivers';
        await this.fetchDrivers();
        this.setFlash('customersFlash', `${name} - Driver Created!`);
    }
    driverExportColumns() {
        return [
            { key: 'id', label: 'Supplier ID', get: (r) => r.id },
            { key: 'company', label: 'Company Name', get: (r) => r.name },
            { key: 'registered', label: 'Registered Company Name', get: () => '' },
            { key: 'email', label: 'E-Mail', get: (r) => r.email },
            { key: 'phone', label: 'Phone', get: (r) => r.phone },
            { key: 'website', label: 'Website', get: (r) => r.website },
        ];
    }
    toggleDriverExport() {
        if (!this.state.driverExport) {
            const cols = {};
            this.driverExportColumns().forEach((c) => { cols[c.key] = true; });
            this.state.driverExport = { open: false, showCols: true, cols: cols };
        }
        this.state.driverExport.open = !this.state.driverExport.open;
    }
    setAllDriverExportCols(on) {
        Object.keys(this.state.driverExport.cols).forEach((k) => { this.state.driverExport.cols[k] = on; });
    }
    downloadDriversCsv() {
        const rows = this.state.driversRows || [];
        const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
        const cols = this.driverExportColumns().filter((c) => !this.state.driverExport || this.state.driverExport.cols[c.key]);
        const lines = [cols.map((c) => esc(c.label)).join(',')].concat(rows.map((r) => cols.map((c) => esc(c.get(r))).join(',')));
        const url = URL.createObjectURL(new Blob([lines.join(String.fromCharCode(10))], { type: 'text/csv' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = 'drivers.csv';
        a.click();
        URL.revokeObjectURL(url);
    }
    fetchNotes(id) {
        return this.orm.searchRead(
            'mail.message', [['model', '=', 'res.partner'], ['res_id', '=', id], ['message_type', '=', 'comment']],
            ['subject', 'body', 'date', 'author_id'],
            { order: 'date desc' }
        );
    }
    orderStateLabel(s) {
        const map = { quote: 'Quote', unconfirmed: 'Unconfirmed', confirmed: 'Confirmed', completed: 'Completed', cancelled: 'Cancelled' };
        return map[s] || (s || '');
    }
    customerOrdersValue() {
        const rows = (this.state.customerView && this.state.customerView.orders) || [];
        return rows.reduce((sum, o) => sum + (o.amount_total || 0), 0);
    }
    formatAuditDate(s) {
        if (!s) return '';
        const d = new Date(String(s).replace(' ', 'T') + 'Z');
        if (isNaN(d)) return s;
        const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const p = (n) => String(n).padStart(2, '0');
        return `${days[d.getDay()]} ${p(d.getDate())} ${months[d.getMonth()]} ${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }
    openInvoiceModal() {
        this.state.customerViewMenu = '';
        this.state.invoiceSearch = '';
        this.state.invoiceModal = true;
    }
    closeInvoiceModal() { this.state.invoiceModal = false; }
    async saveCreditLimit() {
        const partner = this.state.customerView.partner;
        const raw = this.state.creditDraft;
        const value = (raw === null || raw === undefined) ? (partner.transporters_credit_limit || 0)
            : (Number(String(raw).replace(/,/g, '')) || 0);
        await this.orm.write('res.partner', [this.state.customerViewId], { transporters_credit_limit: value });
        partner.transporters_credit_limit = value;
        this.state.creditDraft = null;
        this.setFlash('customersFlash', 'Credit limit saved');
    }
    downloadPassSample() {
        const csv = ['barcode,name,seat', 'QR-AAA-111,Alice Smith,12A', 'QR-AAA-112,Bob Jones,3C'].join(String.fromCharCode(10));
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = 'passes_sample.csv';
        a.click();
        URL.revokeObjectURL(url);
    }
    openAddContact() {
        this.state.customerViewMenu = '';
        this.state.contactDraft = { first: '', surname: '', email: '', phone: '', mobile: '', position: '', jobSheet: false, billing: false };
        this.state.activePage = 'customer_contact';
    }
    closeAddContact() { this.state.activePage = 'customer_view'; }
    async openAddAddress() {
        this.state.customerViewMenu = '';
        const countries = await this.orm.searchRead('res.country', [], ['id', 'name'], { order: 'name asc' });
        this.state.countryOptions = countries;
        const india = countries.find((c) => c.name === 'India');
        this.state.addressDraft = { street: '', street2: '', city: '', zip: '', country_id: india ? String(india.id) : '' };
        this.state.activePage = 'customer_address';
    }
    closeAddAddress() { this.state.activePage = 'customer_view'; }
    async submitAddAddress(ev) {
        ev.preventDefault();
        const d = this.state.addressDraft;
        const name = this.state.customerView.partner.name;
        await this.orm.create('res.partner', [{
            parent_id: this.state.customerViewId,
            type: 'other',
            name: name,
            street: d.street || false,
            street2: d.street2 || false,
            city: d.city || false,
            zip: d.zip || false,
            country_id: d.country_id ? Number(d.country_id) : false,
        }]);
        await this.openCustomerView(this.state.customerViewId);
        this.setFlash('customersFlash', `${name} - Address Created!`);
        this.state.customerViewTab = 'addresses';
    }
    async submitAddContact(ev) {
        ev.preventDefault();
        const d = this.state.contactDraft;
        const name = `${d.first} ${d.surname}`.trim();
        if (!name) return;
        await this.orm.create('res.partner', [{
            parent_id: this.state.customerViewId,
            type: 'contact',
            name: name,
            email: d.email || false,
            phone: d.phone || false,
            mobile: d.mobile || false,
            function: d.position || false,
        }]);
        await this.openCustomerView(this.state.customerViewId);
        this.setFlash('customersFlash', `${name} - Contact Created!`);
        this.state.customerViewTab = 'contacts';
    }
    get invoiceRows() {
        const q = (this.state.invoiceSearch || '').toLowerCase();
        const rows = (this.state.customerView && this.state.customerView.orders) || [];
        return rows.filter((o) => !q
            || String(o.name || '').toLowerCase().includes(q)
            || String(o.state || '').toLowerCase().includes(q));
    }
    closeViewMenuOutside(ev) {
        const open = ['communicate', 'create', 'manage', 'more'].includes(this.state.customerViewMenu);
        const inside = ev.target && ev.target.closest && ev.target.closest('.tp_cv_dd');
        if (open && !inside) { this.state.customerViewMenu = ''; }
    }

    get customerViewInitials() {
        const v = this.state.customerView;
        const src = ((v && v.partner.transporters_registered_name) || (v && v.partner.name) || '').trim();
        return src ? src.slice(0, 2).toUpperCase() : 'NA';
    }

    async deleteCustomerFromEdit() {
        const id = this.state.customerEditId;
        if (!id) return;
        if (!window.confirm('Delete this customer?')) return;
        await this.orm.unlink('res.partner', [id]);
        this.state.customerEditId = null;
        await this.fetchCustomers();
        this.setPage('customers');
        this.setFlash('customersFlash', 'Customer Deleted!');
    }

    async deleteCustomerFromView() {
        const id = this.state.customerViewId;
        if (!id) return;
        if (!window.confirm('Delete this customer permanently?')) return;
        await this.orm.unlink('res.partner', [id]);
        this.state.customerViewId = null;
        this.state.customerView = null;
        await this.fetchCustomers();
        this.setPage('customers');
        this.setFlash('customersFlash', 'Customer Deleted!');
    }

    async gdprDeleteCustomer() {
        const id = this.state.customerViewId;
        if (!id) return;
        if (!window.confirm('Are you sure? This is permanent!')) return;
        await this.orm.unlink('res.partner', [id]);
        this.state.customerViewId = null;
        this.state.customerView = null;
        await this.fetchCustomers();
        this.setPage('customers');
        this.setFlash('customersFlash', 'Customer Deleted!');
    }

    async onDeleteCustomerRow(id, ev) {
        ev.stopPropagation();
        if (!window.confirm('Are you sure?')) return;
        await this.orm.unlink('res.partner', [id]);
        await this.fetchCustomers();
        this.setFlash('customersFlash', 'Customer Deleted!');
    }

    // ── Drivers page ─────────────────────────────────────────────
    fetchVehicleTypes() {
        return this.orm.searchRead('transporters.vehicle.type', [], ['name', 'sequence']).then((rows) => {
            this.state.vehicleTypeRows = rows;
        });
    }
    async fetchDrivers() {
        this.fetchVehicleTypes();
        this.state.driversRows = await this.orm.searchRead(
            'transporters.driver', [], ['name', 'phone', 'license_number', 'email', 'website', 'category', 'staff_id'],
            { order: 'id desc', limit: 200 }
        );
    }

    onDriversSearchInput(ev) { this.state.driversSearch = ev.target.value; }

    get filteredDriversRows() {
        const kw = (this.state.driversSearch || '').toLowerCase().trim();
        const f = this.state.driverColFilter || {};
        let rows = this.state.driversRows;
        if (kw) rows = rows.filter((r) => (r.name || '').toLowerCase().includes(kw));
        const nameKw = (f.name || '').toLowerCase().trim();
        if (nameKw) rows = rows.filter((r) => [r.name, r.email, r.phone].some((v) => String(v || '').toLowerCase().includes(nameKw)));
        if (f.category) rows = rows.filter((r) => (r.category || '') === f.category);
        if (f.staff === 'unassigned') rows = rows.filter((r) => !r.staff_id);
        return rows;
    }
    get driverCategoryOptions() {
        return [...new Set((this.state.driversRows || []).map((r) => r.category).filter(Boolean))];
    }
    onDriverFilterChange(key, value) {
        this.state.driverColFilter = Object.assign({ name: '', category: '', staff: '' }, this.state.driverColFilter, { [key]: value });
        this.state.driversBusy = true;
        clearTimeout(this._driversBusyTimer);
        this._driversBusyTimer = setTimeout(() => { this.state.driversBusy = false; }, 500);
    }

    // ── Transport (vehicles) page ────────────────────────────────
    async fetchVehicles() {
        // Include archived (inactive) vehicles so the Inactive tab can list them.
        this.state.vehiclesRows = await this.orm.searchRead(
            'transporters.vehicle', [['active', 'in', [true, false]]],
            ['reference', 'name', 'make', 'model_name', 'colour', 'vehicle_type_ids', 'base_location', 'active'],
            { order: 'id desc', limit: 200 }
        );
        if (!this.state.vehicleTypeRows.length) await this.fetchVehicleTypes();
    }

    onVehiclesSearchInput(ev) { this.state.vehiclesSearch = ev.target.value; }

    setVehiclesStatus(key) { this.state.vehiclesStatus = key; }

    vehicleStatusCount(key) {
        const rows = this.state.vehiclesRows;
        if (key === 'active') return rows.filter((r) => r.active).length;
        if (key === 'inactive') return rows.filter((r) => !r.active).length;
        return rows.length;
    }

    // No allocation model exists yet, so the fleet has no allocations.
    get vehicleAllocationTotal() { return 0; }

    async onDeleteVehicle(id) {
        if (!window.confirm('Delete this vehicle?')) return;
        await this.orm.unlink('transporters.vehicle', [id]);
        await this.fetchVehicles();
    }

    get filteredVehiclesRows() {
        const kw = (this.state.vehiclesSearch || '').toLowerCase().trim();
        const status = this.state.vehiclesStatus;
        let rows = this.state.vehiclesRows;
        if (status === 'active') rows = rows.filter((r) => r.active);
        if (status === 'inactive') rows = rows.filter((r) => !r.active);
        if (kw) {
            rows = rows.filter((r) => [r.reference, r.name, r.make, r.model_name]
                .some((f) => (f || '').toLowerCase().includes(kw)));
        }
        return rows;
    }

    vehicleMakeModel(row) {
        return [row.make, row.model_name].filter(Boolean).join(' ');
    }

    vehicleTypeNames(row) {
        return (row.vehicle_type_ids || [])
            .map((id) => (this.state.vehicleTypeRows.find((v) => v.id === id) || {}).name)
            .filter(Boolean)
            .join(', ');
    }

    async openAddVehicle() {
        this.state.vehicleEditId = null;
        this.state.vehicleErrors = {};
        this.state.vehicleDraft = {
            reference: '', name: '', make: '', model_name: '', colour: '', chassis_number: '',
            photo: null, photoPreview: null, vehicle_type_ids: [], base_location: '',
        };
        if (!this.state.vehicleTypeRows.length) await this.fetchVehicleTypes();
        this.state.activePage = 'vehicle_new';
    }

    async openEditVehicle(id, tab = 'overview') {
        const [r] = await this.orm.read('transporters.vehicle', [id],
            ['reference', 'name', 'make', 'model_name', 'colour', 'chassis_number', 'photo', 'vehicle_type_ids', 'base_location', 'active']);
        if (!this.state.vehicleTypeRows.length) await this.fetchVehicleTypes();
        this.state.vehicleEditId = id;
        this.state.vehicleErrors = {};
        this.state.vehicleDraft = {
            reference: r.reference || '', name: r.name || '', make: r.make || '', model_name: r.model_name || '',
            colour: r.colour || '', chassis_number: r.chassis_number || '',
            photo: null, photoPreview: r.photo ? this.photoDataUrl(r.photo) : null,
            vehicle_type_ids: r.vehicle_type_ids || [], base_location: r.base_location || '',
            active: !!r.active,
        };
        this.state.vehicleDetailTab = tab;
        this.state.activePage = 'vehicle_new';
    }

    setVehicleDetailTab(key) {
        this.state.vehicleDetailTab = key;
    }

    focusVehicleReference() {
        this.state.vehicleDetailTab = 'edit';
        setTimeout(() => {
            const el = document.querySelector('#tp_vn_form input');
            if (el) el.focus();
        }, 0);
    }

    get vehicleMakeModel() {
        const d = this.state.vehicleDraft || {};
        return [d.make, d.model_name].filter(Boolean).join(' ') || '—';
    }

    async onDeleteVehicleFromEdit() {
        const id = this.state.vehicleEditId;
        if (!id || !window.confirm('Delete this vehicle?')) return;
        await this.orm.unlink('transporters.vehicle', [id]);
        this.state.vehicleEditId = null;
        this.state.activePage = 'transport';
        await this.fetchVehicles();
    }

    closeAddVehicle() {
        this.state.vehicleEditId = null;
        this.state.activePage = 'transport';
    }

    onVehicleDraftInput(field, ev) {
        this.state.vehicleDraft[field] = ev.target.value;
        if (field === 'reference') this.state.vehicleErrors = {};
    }

    onVehicleTypesChange(ev) {
        this.state.vehicleDraft.vehicle_type_ids = [...ev.target.selectedOptions].map((o) => parseInt(o.value, 10));
    }

    onVehiclePhoto(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            const dataUrl = String(reader.result);
            this.state.vehicleDraft.photoPreview = dataUrl;
            this.state.vehicleDraft.photo = dataUrl.split(',')[1];
        };
        reader.readAsDataURL(file);
    }

    async submitAddVehicle(ev) {
        ev.preventDefault();
        const d = this.state.vehicleDraft;
        const registration = (d.name || '').trim();
        const reference = (d.reference || '').trim();
        this.state.vehicleErrors = reference ? {} : { reference: 'The vehicle ref field is required.' };
        if (!reference) return;
        if (!registration) return;
        const vals = {
            reference: d.reference || false,
            name: registration,
            make: d.make || false,
            model_name: d.model_name || false,
            colour: d.colour || false,
            chassis_number: d.chassis_number || false,
            vehicle_type_ids: [[6, 0, d.vehicle_type_ids]],
            base_location: d.base_location || false,
        };
        const editId = this.state.vehicleEditId;
        if (d.photo) vals.photo = d.photo;
        if (editId) {
            await this.orm.write('transporters.vehicle', [editId], vals);
        } else {
            await this.orm.create('transporters.vehicle', [vals]);
        }
        this.state.vehicleEditId = null;
        this.state.activePage = 'transport';
        await this.fetchVehicles();
    }

    // ── Daily Job Sheet page (Drivers > Daily Job Sheet) ─────────
    todayDisplay() {
        const d = new Date();
        const p = (n) => String(n).padStart(2, '0');
        return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
    }

    async fetchJobSheetDrivers() {
        if (!this.state.jobSheetFrom) this.state.jobSheetFrom = this.todayDisplay();
        this.state.jobSheetRows = await this.orm.searchRead(
            'transporters.driver', [], ['name', 'email', 'phone'],
            { order: 'name asc', limit: 500 }
        );
    }

    get filteredJobSheetRows() {
        const kw = (this.state.jobSheetSearch || '').toLowerCase().trim();
        let rows = this.state.jobSheetRows;
        if (kw) rows = rows.filter((r) => (r.name || '').toLowerCase().includes(kw));
        return rows.slice(0, Number(this.state.jobSheetShow) || 10);
    }

    get jobSheetFooter() {
        const total = this.filteredJobSheetRows.length;
        return total ? `SHOWING 1 TO ${total} OF ${this.state.jobSheetRows.length} ENTRIES` : 'SHOWING 0 TO 0 OF 0 ENTRIES';
    }

    get jobSheetWordCount() {
        const div = document.createElement('div');
        div.innerHTML = this.state.jobSheetMessage || '';
        const text = (div.textContent || '').trim();
        return text ? text.split(/\s+/).length : 0;
    }

    setRichEditor(ev) { this.richEl = ev.currentTarget; }

    jsEditor() {
        if (this.richEl && this.richEl.isConnected) return this.richEl;
        return document.querySelector('.tp_jsx_richarea');
    }

    jsExec(cmd, arg) {
        const el = this.jsEditor();
        if (!el) return;
        el.focus();
        document.execCommand(cmd, false, arg === undefined ? null : arg);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        this.updateJobSheetFmt();
    }

    toggleRichVars() { this.state.richVarsOpen = !this.state.richVarsOpen; }

    insertRichVar(key) { this.jsExec('insertText', `{{${key}}}`); }

    jsBlock(tag) { this.jsExec('formatBlock', tag); }

    jsLink() {
        const url = window.prompt('Link URL (e.g. https://example.com)');
        if (url) this.jsExec('createLink', url);
    }

    jsImage() {
        const url = window.prompt('Image URL');
        if (url) this.jsExec('insertImage', url);
    }

    setJobSheetColor(ev) { this.state.jobSheetColor = ev.target.value; }

    toggleJobSheetVars() { this.state.jobSheetVarsOpen = !this.state.jobSheetVarsOpen; }

    insertJobSheetVar(key) { this.jsExec('insertText', `{{${key}}}`); }

    syncJobSheetMessage(ev) { this.state.jobSheetMessage = ev.target.innerHTML; }

    updateJobSheetFmt() {
        const q = (c) => { try { return document.queryCommandState(c); } catch (e) { return false; } };
        let block = '';
        try { block = String(document.queryCommandValue('formatBlock') || '').toLowerCase(); } catch (e) { block = ''; }
        this.state.jobSheetFmt = {
            bold: q('bold'), italic: q('italic'), underline: q('underline'), strikeThrough: q('strikeThrough'),
            insertUnorderedList: q('insertUnorderedList'), insertOrderedList: q('insertOrderedList'),
            justifyLeft: q('justifyLeft'), justifyCenter: q('justifyCenter'),
            justifyRight: q('justifyRight'), justifyFull: q('justifyFull'),
            h1: block === 'h1', h2: block === 'h2', h3: block === 'h3',
            p: block === 'p' || block === 'div',
        };
    }

    fmtOn(key) { return (this.state.jobSheetFmt || {})[key] ? 'tp_jsx_on' : ''; }

    openJobSheetSchedule() {
        this.state.jobSheetScheduleDraft = { enabled: !!this.state.jobSheetSchedule, time: this.state.jobSheetTime || '' };
        this.state.jobSheetScheduleOpen = true;
    }

    closeJobSheetSchedule() { this.state.jobSheetScheduleOpen = false; }

    setJobSheetScheduleDraft(field, ev) {
        this.state.jobSheetScheduleDraft[field] = field === 'enabled' ? ev.target.checked : ev.target.value;
    }

    saveJobSheetSchedule() {
        this.state.jobSheetSchedule = this.state.jobSheetScheduleDraft.enabled;
        this.state.jobSheetTime = this.state.jobSheetScheduleDraft.time;
        this.state.jobSheetScheduleOpen = false;
    }

    parseJobSheetDate(s) {
        const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((s || '').trim());
        return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : null;
    }

    fmtJobSheetDate(d) {
        const p = (n) => String(n).padStart(2, '0');
        return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
    }

    // Calendar fields may be nested, e.g. 'ordersAdv.startDate'.
    calGet(path) { return path.split('.').reduce((o, k) => (o ? o[k] : undefined), this.state); }

    calSet(path, value) {
        const parts = path.split('.');
        const last = parts.pop();
        const obj = parts.reduce((o, k) => o[k], this.state);
        obj[last] = value;
    }

    // Calendar text (dd/mm/yyyy) to ISO (yyyy-mm-dd) for filters and saving; '' when empty or invalid.
    dmyToIso(s) {
        const d = this.parseJobSheetDate(s);
        return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
    }

    openJobSheetCal(field) {
        const d = this.parseJobSheetDate(this.calGet(field)) || new Date();
        this.state.jobSheetCalField = field;
        this.state.jobSheetCalYear = d.getFullYear();
        this.state.jobSheetCalMonth = d.getMonth();
        this.state.jobSheetCalView = 'day';
    }

    closeJobSheetCal() { this.state.jobSheetCalField = null; }

    // The calendar backdrop covers the page, so forward wheel scrolling to the page's scroll container.
    onJobSheetCalWheel(ev) {
        const cal = document.querySelector('.tp_jsx_cal');
        let el = cal ? cal.parentElement : null;
        while (el && el !== document.body) {
            const oy = getComputedStyle(el).overflowY;
            if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) break;
            el = el.parentElement;
        }
        const target = el && el !== document.body ? el : document.scrollingElement;
        target.scrollBy(0, ev.deltaY);
        ev.preventDefault();
    }

    shiftJobSheetCal(delta) {
        // The « » arrows move one unit of the current view: month, year, decade or century.
        const view = this.state.jobSheetCalView || 'day';
        if (view === 'day') {
            const d = new Date(this.state.jobSheetCalYear, this.state.jobSheetCalMonth + delta, 1);
            this.state.jobSheetCalYear = d.getFullYear();
            this.state.jobSheetCalMonth = d.getMonth();
        } else if (view === 'month') {
            this.state.jobSheetCalYear += delta;
        } else if (view === 'year') {
            this.state.jobSheetCalYear += delta * 10;
        } else {
            this.state.jobSheetCalYear += delta * 100;
        }
    }

    setJobSheetCalView(view) { this.state.jobSheetCalView = view; }

    pickJobSheetMonth(m) {
        this.state.jobSheetCalMonth = m;
        this.state.jobSheetCalView = 'day';
    }

    pickJobSheetYear(y) {
        this.state.jobSheetCalYear = y;
        this.state.jobSheetCalView = 'month';
    }

    pickJobSheetDecade(start) {
        this.state.jobSheetCalYear = start;
        this.state.jobSheetCalView = 'year';
    }

    get jobSheetCalMonthName() {
        return new Date(this.state.jobSheetCalYear, this.state.jobSheetCalMonth, 1)
            .toLocaleString('en-US', { month: 'long' }).toUpperCase();
    }

    get jobSheetCalYearRange() {
        const start = Math.floor(this.state.jobSheetCalYear / 10) * 10;
        return { start, label: `${start}-${start + 9}` };
    }

    get jobSheetCalDecadeRange() {
        const start = Math.floor(this.state.jobSheetCalYear / 100) * 100;
        return { start, label: `${start}-${start + 90}` };
    }

    get jobSheetCalMonths() {
        const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        return names.map((label, i) => ({ key: i, label, selected: i === this.state.jobSheetCalMonth }));
    }

    get jobSheetCalYears() {
        const { start } = this.jobSheetCalYearRange;
        const now = new Date().getFullYear();
        return Array.from({ length: 10 }, (_, i) => ({ key: start + i, label: String(start + i), selected: start + i === this.state.jobSheetCalYear, current: start + i === now }));
    }

    get jobSheetCalDecades() {
        const { start } = this.jobSheetCalDecadeRange;
        return Array.from({ length: 12 }, (_, i) => ({ key: start - 10 + i * 10, label: String(start - 10 + i * 10) }));
    }

    pickJobSheetDate(iso) {
        this.calSet(this.state.jobSheetCalField, iso);
        this.state.jobSheetCalField = null;
    }

    get jobSheetCalTitle() {
        return new Date(this.state.jobSheetCalYear, this.state.jobSheetCalMonth, 1)
            .toLocaleString('en-US', { month: 'long', year: 'numeric' }).toUpperCase();
    }

    get jobSheetCalWeeks() {
        const y = this.state.jobSheetCalYear;
        const m = this.state.jobSheetCalMonth;
        const sel = this.state.jobSheetCalField ? this.calGet(this.state.jobSheetCalField) : '';
        const todayIso = this.fmtJobSheetDate(new Date());
        let cur = new Date(y, m, 1 - new Date(y, m, 1).getDay());
        const weeks = [];
        for (let w = 0; w < 6; w++) {
            const cells = [];
            for (let i = 0; i < 7; i++) {
                const iso = this.fmtJobSheetDate(cur);
                cells.push({
                    key: `${w}-${i}`, day: cur.getDate(), iso,
                    other: cur.getMonth() !== m, selected: iso === sel, today: iso === todayIso,
                });
                cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 1);
            }
            weeks.push({ key: `w${w}`, cells });
        }
        return weeks;
    }

    get scheduleLabel() {
        if (!this.state.jobSheetSchedule) return 'Schedule Disabled';
        return this.state.jobSheetTime ? `Send on Schedule at ${this.state.jobSheetTime}` : 'Send on Schedule';
    }

    get appTimezone() {
        try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; }
    }

    onJobSheetInput(field, ev) { this.state[field] = ev.target.value; }

    isJobSheetSelected(id) { return this.state.jobSheetSelected.includes(id); }

    toggleJobSheetDriver(id, ev) {
        const set = new Set(this.state.jobSheetSelected);
        if (ev.target.checked) set.add(id); else set.delete(id);
        this.state.jobSheetSelected = [...set];
    }

    toggleJobSheetAll(ev) {
        this.state.jobSheetSelected = ev.target.checked ? this.filteredJobSheetRows.map((r) => r.id) : [];
    }

    sendJobSheetEmail(ev) {
        ev.preventDefault();
        this.setFlash('customersFlash', 'Sending job sheet emails is not set up yet');
    }

    // ── Vehicle Check Forms page (Drivers > Vehicle Check Forms) ──
    async fetchVehicleChecks() {
        this.state.vehicleChecksRows = await this.orm.searchRead(
            'transporters.vehicle.check.form', [['active', 'in', [true, false]]],
            ['name', 'audience', 'categories', 'active', 'question_ids'],
            { order: 'id desc', limit: 200 }
        );
    }

    vehicleCheckAudience(row) {
        return row.audience === 'categories' ? `Drivers in: ${row.categories || '—'}` : 'All drivers';
    }

    get driverCategoryOptions() {
        const set = new Set();
        this.state.driversRows.forEach((r) => {
            (r.category || '').split(',').map((c) => c.trim()).filter(Boolean).forEach((c) => set.add(c));
        });
        return [...set].sort();
    }

    async openNewVehicleCheck() {
        this.state.vehicleCheckErrors = { name: '', questions: {} };
        this.state.vehicleCheckEditId = null;
        this.state.vehicleCheckDraft = {
            name: '', audience: 'all', categories: [], active: true, intro: '', closing: '', questions: [],
        };
        if (!this.state.driversRows.length) await this.fetchDrivers();
        this.state.activePage = 'vehicle_check_new';
    }

    async openEditVehicleCheck(id) {
        this.state.vehicleCheckErrors = { name: '', questions: {} };
        const [r] = await this.orm.read('transporters.vehicle.check.form', [id],
            ['name', 'audience', 'categories', 'active', 'intro', 'closing', 'question_ids']);
        const questions = r.question_ids && r.question_ids.length
            ? await this.orm.read('transporters.vehicle.check.question', r.question_ids, ['text', 'critical', 'sequence', 'mode', 'critical_when', 'under', 'over'])
            : [];
        if (!this.state.driversRows.length) await this.fetchDrivers();
        this.state.vehicleCheckEditId = id;
        this.state.vehicleCheckDraft = {
            name: r.name || '', audience: r.audience || 'all',
            categories: (r.categories || '').split(',').map((c) => c.trim()).filter(Boolean),
            active: !!r.active, intro: r.intro || '', closing: r.closing || '',
            questions: questions.sort((a, b) => a.sequence - b.sequence).map((q) => ({
                text: q.text || '', mode: q.mode || 'boolean', critical_when: q.critical_when || 'never',
                under: q.under || '', over: q.over || '',
            })),
        };
        this.state.activePage = 'vehicle_check_new';
    }

    closeVehicleCheck() {
        this.state.vehicleCheckEditId = null;
        this.state.activePage = 'vehicle_checks';
    }

    setVehicleCheckDraft(field, ev) {
        this.state.vehicleCheckDraft[field] = ev.target.value;
        if (field === 'name') this.state.vehicleCheckErrors = { ...this.state.vehicleCheckErrors, name: '' };
    }

    setVehicleCheckAudience(value) { this.state.vehicleCheckDraft.audience = value; }

    toggleVehicleCheckActive(ev) { this.state.vehicleCheckDraft.active = ev.target.checked; }

    toggleVehicleCheckCategory(name, ev) {
        const set = new Set(this.state.vehicleCheckDraft.categories);
        if (ev.target.checked) set.add(name); else set.delete(name);
        this.state.vehicleCheckDraft.categories = [...set];
    }

    addVehicleCheckQuestion() {
        this.state.vehicleCheckDraft.questions.push({ text: '', mode: 'boolean', critical_when: 'never', under: '', over: '' });
    }

    setVehicleCheckQuestionMode(i, ev) {
        const q = this.state.vehicleCheckDraft.questions[i];
        q.mode = ev.target.value;
        q.critical_when = 'never';
    }

    openVehiclePreview() { this.state.vcPreviewOpen = true; }

    closeVehiclePreview() { this.state.vcPreviewOpen = false; }

    get vehiclePreviewQuestions() {
        return (this.state.vehicleCheckDraft ? this.state.vehicleCheckDraft.questions : [])
            .filter((q) => (q.text || '').trim());
    }

    removeVehicleCheckQuestion(i) {
        this.state.vehicleCheckDraft.questions.splice(i, 1);
    }

    setVehicleCheckQuestion(i, field, ev) {
        const q = this.state.vehicleCheckDraft.questions[i];
        q[field] = field === 'critical' ? ev.target.checked : ev.target.value;
        if (field === 'text' && this.state.vehicleCheckErrors.questions) {
            const next = { ...this.state.vehicleCheckErrors.questions };
            delete next[i];
            this.state.vehicleCheckErrors = { ...this.state.vehicleCheckErrors, questions: next };
        }
    }

    async submitVehicleCheck(ev) {
        ev.preventDefault();
        const d = this.state.vehicleCheckDraft;
        const errors = { name: '', questions: {} };
        if (!(d.name || '').trim()) errors.name = 'Give the form a name.';
        d.questions.forEach((q, i) => {
            if (!(q.text || '').trim()) errors.questions[i] = `Question ${i + 1} needs some text.`;
        });
        this.state.vehicleCheckErrors = errors;
        if (errors.name || Object.keys(errors.questions).length) return;
        const name = (d.name || '').trim();
        const questions = d.questions
            .filter((q) => (q.text || '').trim())
            .map((q, i) => {
                const rule = q.mode === 'number' ? 'range' : (q.critical_when || 'never');
                return [0, 0, {
                    sequence: (i + 1) * 10, text: q.text.trim(), mode: q.mode || 'boolean',
                    critical_when: rule, critical: rule !== 'never',
                    under: parseFloat(q.under) || 0, over: parseFloat(q.over) || 0,
                }];
            });
        const vals = {
            name: name,
            audience: d.audience,
            categories: d.audience === 'categories' ? d.categories.join(', ') : false,
            active: !!d.active,
            intro: d.intro || false,
            closing: d.closing || false,
            question_ids: this.state.vehicleCheckEditId ? [[5, 0, 0], ...questions] : questions,
        };
        if (this.state.vehicleCheckEditId) {
            await this.orm.write('transporters.vehicle.check.form', [this.state.vehicleCheckEditId], vals);
        } else {
            await this.orm.create('transporters.vehicle.check.form', [vals]);
        }
        const wasEdit = !!this.state.vehicleCheckEditId;
        this.state.vehicleCheckEditId = null;
        this.state.activePage = 'vehicle_checks';
        await this.fetchVehicleChecks();
        this.setFlash('vehicleCheckFlash', wasEdit ? `${name} was updated.` : `${name} was created.`);
    }

    closeVehicleCheckFlash() { this.setFlash('vehicleCheckFlash', ''); }

    openReviewChecks() {
        this.state.reviewMode = 'all';
        this.state.reviewStart = '';
        this.state.reviewEnd = '';
        this.state.reviewShow = '10';
        this.state.reviewSearch = '';
        this.state.activePage = 'vehicle_checks_review';
    }

    setReviewField(field, ev) { this.state[field] = ev.target.value; }

    // Submitted checks are not recorded yet, so the review table has no rows.
    get reviewRows() { return []; }

    async onDeleteVehicleCheck(row) {
        if (!window.confirm(`Delete "${row.name}"? Checks already submitted stay in the review.`)) return;
        await this.orm.unlink('transporters.vehicle.check.form', [row.id]);
        await this.fetchVehicleChecks();
        this.setFlash('vehicleCheckFlash', `${row.name} was deleted. Checks already submitted stay in the review.`);
    }

    async toggleVehicleCheckPause(row) {
        await this.orm.write('transporters.vehicle.check.form', [row.id], { active: !row.active });
        await this.fetchVehicleChecks();
        this.setFlash('vehicleCheckFlash', row.active
            ? `${row.name} is paused: drivers will not be asked to complete it.`
            : `${row.name} is active: drivers will be asked to complete it.`);
    }

    // ── Finance page ─────────────────────────────────────────────
    // ── Aged Debtors (Finance > Aged Debtors) ───────────────────
    // Balances come from transporters.order.amount_due, aged from the travel date
    // (falling back to the order date). There are no invoices or credit limits yet.
    async fetchAgedDebtors() {
        const orders = await this.orm.searchRead('transporters.order', [['amount_due', '>', 0]],
            ['customer_id', 'amount_due', 'travel_date', 'order_date', 'name'], { order: 'id desc', limit: 2000 });
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const byCust = {};
        for (const o of orders) {
            if (!o.customer_id) continue;
            const cid = o.customer_id[0];
            const due = o.travel_date || o.order_date;
            const dueDate = due ? new Date(`${due}T00:00:00`) : today;
            const days = Math.floor((today - dueDate) / 86400000);
            const bucket = days < 0 ? 'notYetDue' : days <= 30 ? 'b0_30' : days <= 60 ? 'b31_60'
                : days <= 90 ? 'b61_90' : days <= 120 ? 'b91_120' : 'b120';
            const c = byCust[cid] || (byCust[cid] = {
                id: cid, name: o.customer_id[1], items: 0, oldest: 0, credit: 0, uninvoiced: 0, total: 0,
                notYetDue: 0, b0_30: 0, b31_60: 0, b61_90: 0, b91_120: 0, b120: 0, lines: [],
            });
            const amt = o.amount_due || 0;
            c[bucket] += amt;
            c.total += amt;
            c.items += 1;
            c.oldest = Math.max(c.oldest, Math.max(days, 0));
            c.lines.push({ id: o.id, name: o.name, due: due || '', days: Math.max(days, 0), amount: amt, bucket });
        }
        this.state.agedRows = Object.values(byCust).sort((a, b) => b.total - a.total);
        this.state.agedLoaded = true;
    }

    get agedFiltered() {
        const kw = (this.state.agedCustomer || '').toLowerCase().trim();
        const min = parseFloat(this.state.agedMin);
        const max = parseFloat(this.state.agedMax);
        return (this.state.agedRows || []).filter((r) => {
            if (kw && !r.name.toLowerCase().includes(kw)) return false;
            if (!isNaN(min) && r.total < min) return false;
            if (!isNaN(max) && r.total > max) return false;
            return true;
        });
    }

    get agedTotals() {
        const t = { total: 0, notYetDue: 0, b0_30: 0, b31_60: 0, b61_90: 0, b91_120: 0, b120: 0, items: 0, oldest: 0, overdueCustomers: 0 };
        for (const r of this.agedFiltered) {
            ['total', 'notYetDue', 'b0_30', 'b31_60', 'b61_90', 'b91_120', 'b120', 'items'].forEach((k) => { t[k] += r[k]; });
            t.oldest = Math.max(t.oldest, r.oldest);
            if (r.total - r.notYetDue > 0) t.overdueCustomers += 1;
        }
        t.overdue91 = t.b91_120 + t.b120;
        return t;
    }

    get agedTopRows() { return this.agedFiltered.slice(0, 8); }

    get agedPageSize() { return Number(this.state.agedShow) || 10; }

    get agedShownRows() {
        const start = (this.state.agedPage || 0) * this.agedPageSize;
        return this.agedFiltered.slice(start, start + this.agedPageSize);
    }

    fix2(value) { return Number(value || 0).toFixed(2); }

    // ── Outstanding Payments (Finance > Outstanding Payments) ──
    // Unpaid orders from transporters.order.amount_due. There are no invoices yet.
    async fetchOutstandingPayments() {
        const orders = await this.orm.searchRead('transporters.order', [['amount_due', '>', 0]],
            ['name', 'customer_id', 'amount_due', 'travel_date', 'order_date'], { order: 'id desc', limit: 500 });
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        this.state.opOrders = orders.map((o) => {
            const due = o.travel_date || o.order_date;
            const dueDate = due ? new Date(`${due}T00:00:00`) : today;
            const days = Math.max(0, Math.floor((today - dueDate) / 86400000));
            return { id: o.id, name: o.name, customer: o.customer_id ? o.customer_id[1] : '', due: due || '', days, amount: o.amount_due || 0 };
        }).sort((a, b) => b.days - a.days);
        this.state.opLoaded = true;
    }

    get opTotal() { return (this.state.opOrders || []).reduce((s, o) => s + o.amount, 0); }

    get opOverdueCount() { return (this.state.opOrders || []).filter((o) => o.days > 0).length; }

    get opOldestDays() { return (this.state.opOrders || []).reduce((m, o) => Math.max(m, o.days), 0); }

    // ── Non-Invoiced Jobs (Finance > Non-Invoiced) ──
    // There are no invoices yet, so every confirmed or completed order is treated as non-invoiced.
    async fetchNonInvoiced() {
        if (this.state.nvReserved === undefined) {
            this.state.nvReserved = false;
            this.state.nvConfirmed = true;
            this.state.nvCompleted = true;
            this.state.nvShow = '10';
            this.state.nvSearch = '';
            this.state.nvSelected = [];
        }
        this.state.nvRows = await this.orm.searchRead('transporters.order',
            [['state', 'in', ['unconfirmed', 'confirmed', 'completed']]],
            ['name', 'state', 'customer_id', 'order_date', 'travel_date', 'amount_total'],
            { order: 'id desc', limit: 500 });
    }

    // ── Invoices (Finance > Invoices) ──
    // There is no invoice model in this module yet, so the list is always empty.
    async fetchInvoices() {
        if (this.state.invAdvOpen === undefined) {
            this.state.invAdvOpen = false;
            this.state.invQuick = 'all';
            this.state.invStart = '';
            this.state.invEnd = '';
            this.state.invStatus = [];
            this.state.invDrafts = false;
            this.state.invTagMode = 'any';
            this.state.invTags = '';
            this.state.invShow = '10';
            this.state.invSearch = '';
        }
    }

    // Quick Dates options, labelled from the current date like the reference.
    get invQuickOptions() {
        const now = new Date();
        const mon = (offset) => new Date(now.getFullYear(), now.getMonth() + offset, 1).toLocaleString('en-US', { month: 'short' });
        return [
            { value: 'all', label: 'All' },
            { value: 'today', label: 'Today' },
            { value: 'yesterday', label: 'Yesterday' },
            { value: 'tomorrow', label: 'Tomorrow' },
            { value: 'past7', label: 'Past 7 Days' },
            { value: 'past14', label: 'Past 14 Days' },
            { value: 'past30', label: 'Past 30 Days' },
            { value: 'next7', label: 'Next 7 days' },
            { value: 'next3', label: 'Next 3 days' },
            { value: 'next14', label: 'Next 14 days' },
            { value: 'next30', label: 'Next 30 Days' },
            { value: 'last_month', label: `Last Month (${mon(-1)})` },
            { value: 'this_month', label: `This Month (${mon(0)})` },
            { value: 'next_month', label: `Next Month (${mon(1)})` },
            { value: 'this_year', label: `This Year (${now.getFullYear()})` },
            { value: 'past3m', label: 'Past 3 Months' },
            { value: 'past6m', label: 'Past 6 Months' },
            { value: 'past1y', label: 'Past 1 Year' },
            { value: 'next3m', label: 'Next 3 Months' },
            { value: 'next6m', label: 'Next 6 Months' },
            { value: 'next1y', label: 'Next 1 Year' },
            { value: 'custom', label: 'Custom range' },
        ];
    }

    toggleInvAdv() {
        this.state.invAdvOpen = !this.state.invAdvOpen;
    }

    // ── Payments (Finance > Payments) ──
    // No payment records exist in this module yet, so the list is always empty.
    async fetchPayments() {
        if (this.state.payAdvOpen === undefined) {
            this.state.payAdvOpen = false;
            this.state.payQuick = 'all';
            this.state.payStart = '';
            this.state.payEnd = '';
            this.state.payMin = '';
            this.state.payMax = '';
            this.state.payOrderId = '';
            this.state.payInvoiceId = '';
            this.state.payCustomer = '';
            this.state.payShow = '10';
        }
    }

    togglePayAdv() {
        this.state.payAdvOpen = !this.state.payAdvOpen;
    }

    // ── Accounting Exports (Finance > Accounting Exports) ──
    // Xero is not connected and no export files exist yet, so Authorize, Save and Download only set local state.
    async fetchAccountingExports() {
        if (!this.state.vehicleTypeRows.length) await this.fetchVehicleTypes();
        if (this.state.accTab === undefined) {
            this.state.accTab = 'xero_sync';
            this.state.accEnabled = false;
            this.state.accStatuses = { unpaid: true, part_paid: true, paid: true };
            this.state.accStart = '';
            this.state.accEnd = '';
            this.state.accQbStart = '';
            this.state.accQbEnd = '';
        }
    }

    get accTabs() {
        return [
            { key: 'xero_sync', label: 'Xero Sync' },
            { key: 'xero_export', label: 'Xero Export' },
            { key: 'quickbooks_export', label: 'Quickbooks Export' },
            { key: 'freshbooks_sync', label: 'Freshbooks Sync' },
            { key: 'freeagent_sync', label: 'Freeagent Sync' },
            { key: 'sage_export', label: 'Sage Export' },
            { key: 'myob_export', label: 'Myob Export' },
        ];
    }

    get accExport() {
        if (this.state.accTab === 'quickbooks_export') return { title: 'Quickbooks Export', start: 'accQbStart', end: 'accQbEnd' };
        return { title: 'Xero Export', start: 'accStart', end: 'accEnd' };
    }

    get accSorry() {
        const map = {
            freshbooks_sync: ['Freshbooks Sync', 'Freshbooks'],
            freeagent_sync: ['Freeagent Sync', 'Freeagent'],
            sage_export: ['Sage Export', 'Sage'],
            myob_export: ['MYOB Export', 'MYOB'],
        };
        const [title, name] = map[this.state.accTab] || ['', ''];
        return { title, name };
    }

    setAccTab(key) {
        this.state.accTab = key;
        this.state.jobSheetCalField = null;
    }

    toggleAccEnabled(ev) { this.state.accEnabled = ev.target.checked; }

    toggleAccStatus(key, ev) {
        this.state.accStatuses = { ...this.state.accStatuses, [key]: ev.target.checked };
    }

    // ── View List (Transport > View List) ──
    // Lists transport jobs. No job rows are plotted yet, so the filters store their values and the table stays empty.
    async fetchViewList() {
        if (!this.state.vehicleTypeRows.length) await this.fetchVehicleTypes();
        if (!this.state.driversRows.length) await this.fetchDrivers();
        if (this.state.vlShow === undefined) {
            Object.assign(this.state, {
                vlShow: '10', vlFavs: [], vlSearch: '', vlOrder: '', vlDate: '', vlDateMode: 'exact',
                vlCustomer: '', vlFrom: 'all', vlTo: 'all', vlVehicle: 'all', vlAssigned: 'all', vlDriverStatus: 'all', vlSalesDriver: 'all',
            });
        }
    }

    clearVlFilters() {
        Object.assign(this.state, {
            vlSearch: '', vlOrder: '', vlDate: '', vlDateMode: 'exact', vlCustomer: '',
            vlFrom: 'all', vlTo: 'all', vlVehicle: 'all', vlAssigned: 'all', vlDriverStatus: 'all', vlSalesDriver: 'all',
        });
    }

    // View List filter dropdowns: Vehicle Type and Supplier Assigned open a search box over a list (as in the reference).
    toggleVlDd(key) {
        this.state.vlDd = this.state.vlDd === key ? null : key;
        this.state.vlDdSearch = '';
    }

    closeVlDd() { this.state.vlDd = null; }

    // Favourite searches: the star asks for a name (as the reference does) and keeps it as a chip.
    addVlFav() {
        const name = window.prompt('Pease enter name of favourite searches');
        if (!name || !name.trim()) return;
        this.state.vlFavs = [...this.state.vlFavs, name.trim()];
        window.alert('Saved');
    }

    removeVlFav(i) {
        this.state.vlFavs = this.state.vlFavs.filter((_, j) => j !== i);
    }

    setVlDdSearch(ev) { this.state.vlDdSearch = ev.target.value; }

    pickVlVehicle(id) {
        this.state.vlVehicle = id;
        this.state.vlDd = null;
    }

    pickVlSupplier(id) {
        this.state.vlAssigned = id;
        this.state.vlDd = null;
    }

    get vlVehicleLabel() {
        const v = this.state.vehicleTypeRows.find((x) => String(x.id) === this.state.vlVehicle);
        return v ? v.name : 'Vehicle Type...';
    }

    get vlVehicleOptions() {
        const q = (this.state.vlDdSearch || '').toLowerCase();
        return [{ id: 'all', name: 'No default' }, ...this.state.vehicleTypeRows.map((v) => ({ id: String(v.id), name: v.name }))]
            .filter((o) => o.name.toLowerCase().includes(q));
    }

    get vlSupplierLabel() {
        return this.state.vlAssigned === 'none' ? 'No default' : 'Supplier Assigned...';
    }

    // No supplier records exist yet, so a search can only match "No default".
    get vlSupplierOptions() {
        const q = (this.state.vlDdSearch || '').toLowerCase();
        if (!q) return [];
        return ['No default'].filter((n) => n.toLowerCase().includes(q)).map((n) => ({ id: 'none', name: n }));
    }

    setVlField(field, ev) { this.state[field] = ev.target.value; }

    // Travel date: picked from the shared calendar (stored as yyyy-mm-dd, shown as dd/mm/yyyy).
    get vlDateDisplay() {
        return this.state.vlDate || '';
    }

    // ── Job Calendar View (Transport > Job Calendar View) ──
    // Month, week and day grids. Jobs are not plotted yet, so the grids are empty; the filters store their values.
    async fetchJobCalendar() {
        if (!this.state.vehiclesRows.length) await this.fetchVehicles();
        if (!this.state.driversRows.length) await this.fetchDrivers();
        if (this.state.jcView === undefined) {
            const t = this.vomIso(new Date());
            Object.assign(this.state, { jcView: 'month', jcAnchor: t, jcDateText: this.vomFmtUS(t).replace(/(\d+)\/(\d+)\/(\d+)/, '$2/$1/$3'), jcDriver: 'all', jcVehicle: 'all' });
        }
    }

    // The date box (dd/mm/yyyy, set by the calendar or by typing) is the source of the shown month.
    get jcAnchorDate() { return this.parseJobSheetDate(this.state.jcDateText) || this.vomParse(this.state.jcAnchor); }

    jcWeekStart() {
        const d = this.jcAnchorDate;
        return new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay());
    }

    get jcTitle() {
        const d = this.jcAnchorDate;
        const v = this.state.jcView;
        if (v === 'month') return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
        if (v === 'day') return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
        const s = this.jcWeekStart();
        const e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6);
        return `${s.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} — ${e.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
    }

    get jcHeaders() {
        const v = this.state.jcView;
        const d = this.jcAnchorDate;
        if (v === 'day') return [{ key: 'day', label: d.toLocaleDateString('en-US', { weekday: 'short' }) }];
        const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        if (v === 'month') return names.map((n) => ({ key: n, label: n }));
        const s = this.jcWeekStart();
        return names.map((n, i) => ({ key: n, label: `${n} ${new Date(s.getFullYear(), s.getMonth(), s.getDate() + i).getDate()}` }));
    }

    get jcRows() {
        const v = this.state.jcView;
        const anchor = this.jcAnchorDate;
        const today = this.vomIso(new Date());
        const cell = (d, out) => ({
            iso: this.vomIso(d),
            day: d.getDate(),
            cls: (out ? ' tp_jc_out' : '') + (this.vomIso(d) === today ? ' tp_jc_today' : ''),
        });
        if (v === 'day') return [[cell(anchor, false)]];
        const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
        const start = v === 'week' ? this.jcWeekStart() : new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay());
        const rows = [];
        const count = v === 'week' ? 1 : 6;
        for (let r = 0; r < count; r++) {
            const row = [];
            for (let c = 0; c < 7; c++) {
                const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + r * 7 + c);
                row.push(cell(d, v === 'month' && d.getMonth() !== anchor.getMonth()));
            }
            rows.push(row);
        }
        return rows;
    }

    // Week and day views use a time grid: one row per hour, one column per day (as in the reference).
    get jcDayCols() {
        const v = this.state.jcView;
        if (v === 'day') {
            const d = this.jcAnchorDate;
            return [{ key: this.vomIso(d), label: d.toLocaleDateString('en-US', { weekday: 'long' }) }];
        }
        const s = this.jcWeekStart();
        return Array.from({ length: 7 }, (_, i) => {
            const d = new Date(s.getFullYear(), s.getMonth(), s.getDate() + i);
            return { key: this.vomIso(d), label: d.toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + (d.getMonth() + 1) + '/' + d.getDate() };
        });
    }

    get jcHours() {
        return Array.from({ length: 24 }, (_, i) => ({ key: 'h' + i, label: (i % 12 === 0 ? 12 : i % 12) + (i < 12 ? 'am' : 'pm') }));
    }

    setJcView(v) { this.state.jcView = v; }

    jcShift(delta) {
        const s = this.state;
        const d = this.jcAnchorDate;
        let n;
        if (s.jcView === 'month') n = new Date(d.getFullYear(), d.getMonth() + delta, 1);
        else if (s.jcView === 'week') n = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7 * delta);
        else n = new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta);
        s.jcAnchor = this.vomIso(n);
        s.jcDateText = `${String(n.getDate()).padStart(2, '0')}/${String(n.getMonth() + 1).padStart(2, '0')}/${n.getFullYear()}`;
    }

    jcToday() {
        const now = new Date();
        this.state.jcAnchor = this.vomIso(now);
        this.state.jcDateText = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
    }

    // The date box takes dd/mm/yyyy; a valid value moves the calendar to that date.
    setJcDate(ev) {
        const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(ev.target.value.trim());
        this.state.jcDateText = ev.target.value;
        if (!m) return;
        const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
        if (isNaN(d.getTime())) return;
        this.state.jcAnchor = this.vomIso(d);
    }

    setJcField(field, ev) { this.state[field] = ev.target.value; }

    // ── Scheduler (Transport > Scheduler) ──
    // Hour-by-hour timeline per driver or vehicle. No jobs are scheduled yet, so the rows are empty.
    async fetchScheduler() {
        if (!this.state.vehiclesRows.length) await this.fetchVehicles();
        if (!this.state.driversRows.length) await this.fetchDrivers();
        if (this.state.schedDays === undefined) {
            Object.assign(this.state, { schedDays: 1, schedDate: this.fmtJobSheetDate(new Date()), schedMode: 'drivers', schedFilterOpen: false, schedFilter: '', schedTypes: [] });
        }
    }

    get schedViews() {
        return [{ n: 1, label: '1 day' }, { n: 2, label: '2 days' }, { n: 3, label: '3 days' }, { n: 7, label: 'week' }];
    }

    get schedAnchorDate() {
        return this.parseJobSheetDate(this.state.schedDate) || new Date();
    }

    // Shown in the date box as in the reference, e.g. "Mon, 30 Nov 2026".
    get schedDateLabel() {
        const d = this.schedAnchorDate;
        const wd = d.toLocaleDateString('en-US', { weekday: 'short' });
        const mon = d.toLocaleDateString('en-US', { month: 'short' });
        return `${wd}, ${String(d.getDate()).padStart(2, '0')} ${mon} ${d.getFullYear()}`;
    }

    get schedDates() {
        const anchor = this.schedAnchorDate;
        const n = this.state.schedDays;
        const start = n === 7 ? new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - anchor.getDay()) : anchor;
        return Array.from({ length: n }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
    }

    get schedDayHeads() {
        return this.schedDates.map((d) => ({ key: this.vomIso(d), label: `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${d.getMonth() + 1}/${d.getDate()}` }));
    }

    get schedHourCols() {
        const hours = Array.from({ length: 24 }, (_, i) => `${i % 12 === 0 ? 12 : i % 12}${i < 12 ? 'am' : 'pm'}`);
        return this.schedDates.flatMap((d) => hours.map((h, i) => ({ key: `${this.vomIso(d)}-${i}`, label: h })));
    }

    get schedHeaderLabel() { return this.state.schedMode === 'drivers' ? 'Driver' : 'Vehicle'; }

    get schedRows() {
        const f = (this.state.schedFilter || '').toLowerCase();
        const base = this.state.schedMode === 'drivers' ? this.state.driversRows : this.state.vehiclesRows;
        const rows = base.filter((r) => (r.name || '').toLowerCase().includes(f)).map((r) => ({ id: `r${r.id}`, name: r.name }));
        return [{ id: 'unassigned', name: 'Unassigned' }, { id: 'events', name: 'Calendar Events' }, ...rows];
    }

    setSchedDays(n) { this.state.schedDays = n; }

    setSchedMode(mode) { this.state.schedMode = mode; }

    toggleSchedFilter() { this.state.schedFilterOpen = !this.state.schedFilterOpen; }

    setSchedFilter(ev) { this.state.schedFilter = ev.target.value; }

    setSchedSend(open) { this.state.schedSendOpen = open; }

    // Filter list: click a vehicle type to select it (highlighted in blue, as in the reference).
    toggleSchedType(id) {
        const cur = this.state.schedTypes || [];
        this.state.schedTypes = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    }

    schedShift(delta) {
        const s = this.state;
        const d = this.schedAnchorDate;
        const step = s.schedDays === 7 ? 7 : s.schedDays;
        s.schedDate = this.fmtJobSheetDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta * step));
    }

    schedToday() { this.state.schedDate = this.fmtJobSheetDate(new Date()); }

    // ── Ops Dashboard (Transport > Ops Dashboard) ──
    // Live day board. No jobs exist yet, so the counts are zero; the date box and TV mode work.
    fetchOpsDashboard() {
        if (this.state.opsDateText === undefined) {
            const now = new Date();
            this.state.opsDateText = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
            this.state.opsTv = false;
        }
    }

    get opsClock() {
        const now = new Date();
        return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    }

    setOpsDate(ev) {
        this.state.opsDateText = ev.target.value;
    }

    // TV mode switches this page to a full-screen board in place (no browser full-screen).
    toggleOpsTv() {
        this.state.opsTv = !this.state.opsTv;
    }

    get opsDateLong() {
        const d = this.parseJobSheetDate(this.state.opsDateText) || new Date();
        return `${d.toLocaleDateString('en-US', { weekday: 'short' })}, ${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'short' })}`;
    }

    // ── View on map (Transport > View on map) ──
    // The map shows the default area; jobs are not plotted yet, so the date range only changes the label.
    fetchViewOnMap() {
        if (this.state.vomPreset === undefined) {
            const now = new Date();
            const t = this.vomIso(now);
            Object.assign(this.state, {
                vomPreset: 'today', vomPending: 'today', vomOpen: false,
                vomStart: t, vomEnd: t, vomPStart: t, vomPEnd: t,
                vomAwaitEnd: false, vomViewYear: now.getFullYear(), vomViewMonth: now.getMonth(),
            });
        }
    }

    vomIso(d) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    vomParse(iso) {
        if (!iso) return new Date();
        const [y, m, d] = iso.split('-').map(Number);
        return new Date(y, m - 1, d);
    }

    vomFmtLong(iso) {
        return this.vomParse(iso).toLocaleDateString('en-US', { month: 'long', day: '2-digit', year: 'numeric' });
    }

    vomFmtUS(iso) {
        const [y, m, d] = iso.split('-');
        return `${m}/${d}/${y}`;
    }

    get vomPresets() { return this.pickerPresets; }

    vomPresetRange(key) {
        const now = new Date();
        const t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const ago = (n) => new Date(t.getFullYear(), t.getMonth(), t.getDate() - n);
        const sh = this.presetRange(key);
        if (sh) return [sh.start, sh.end];
        switch (key) {
            case 'yesterday': return [ago(1), ago(1)];
            case 'last7': return [ago(6), t];
            case 'last30': return [ago(29), t];
            case 'this_month': return [new Date(t.getFullYear(), t.getMonth(), 1), t];
            case 'last_month': return [new Date(t.getFullYear(), t.getMonth() - 1, 1), new Date(t.getFullYear(), t.getMonth(), 0)];
            default: return [t, t];
        }
    }

    get vomLabel() {
        return `${this.vomFmtLong(this.state.vomStart)} - ${this.vomFmtLong(this.state.vomEnd)}`;
    }

    get vomPStartUS() { return this.vomFmtUS(this.state.vomPStart); }
    get vomPEndUS() { return this.vomFmtUS(this.state.vomPEnd); }

    // Two month grids (6 rows each) for the Custom Range calendar.
    get vomMonths() {
        const s = this.state;
        return [0, 1].map((k) => {
            const first = new Date(s.vomViewYear, s.vomViewMonth + k, 1);
            const start = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay());
            const days = [];
            for (let i = 0; i < 42; i++) {
                const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
                const iso = this.vomIso(d);
                let cls = d.getMonth() !== first.getMonth() ? ' tp_vom_out' : '';
                if (iso === s.vomPStart || iso === s.vomPEnd) cls += ' tp_vom_sel';
                else if (iso > s.vomPStart && iso < s.vomPEnd) cls += ' tp_vom_mid';
                days.push({ iso, day: d.getDate(), cls });
            }
            return {
                key: `m${k}`,
                title: first.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
                days, first: k === 0, last: k === 1,
            };
        });
    }

    toggleVomRange() {
        const s = this.state;
        s.vomOpen = !s.vomOpen;
        s.vomPending = s.vomPreset;
        s.vomPStart = s.vomStart;
        s.vomPEnd = s.vomEnd;
        s.vomAwaitEnd = false;
        const d = this.vomParse(s.vomStart);
        s.vomViewYear = d.getFullYear();
        s.vomViewMonth = d.getMonth();
    }

    setVomPending(key) {
        const s = this.state;
        s.vomPending = key;
        s.vomAwaitEnd = false;
        if (key !== 'custom') {
            const [a, b] = this.vomPresetRange(key);
            s.vomPStart = this.vomIso(a);
            s.vomPEnd = this.vomIso(b);
            s.vomViewYear = a.getFullYear();
            s.vomViewMonth = a.getMonth();
        }
    }

    // First click picks the start day, second click the end day (swapped if earlier).
    pickVomDay(iso) {
        const s = this.state;
        s.vomPending = 'custom';
        if (!s.vomAwaitEnd) {
            s.vomPStart = iso;
            s.vomPEnd = iso;
            s.vomAwaitEnd = true;
        } else {
            if (iso < s.vomPStart) {
                s.vomPEnd = s.vomPStart;
                s.vomPStart = iso;
            } else {
                s.vomPEnd = iso;
            }
            s.vomAwaitEnd = false;
        }
    }

    shiftVomMonth(delta) {
        const s = this.state;
        const d = new Date(s.vomViewYear, s.vomViewMonth + delta, 1);
        s.vomViewYear = d.getFullYear();
        s.vomViewMonth = d.getMonth();
    }

    applyVomRange() {
        const s = this.state;
        s.vomStart = s.vomPStart;
        s.vomEnd = s.vomPEnd;
        s.vomPreset = s.vomPending;
        s.vomOpen = false;
        s.vomAwaitEnd = false;
    }

    cancelVomRange() {
        this.state.vomOpen = false;
        this.state.vomAwaitEnd = false;
    }

    // ── Drivers Invoices (Finance > Drivers Invoices) ──
    // No supplier/driver invoice records exist in this module yet, so the list is always empty.
    async fetchDriverInvoices() {
        if (this.state.dviAdvOpen === undefined) {
            this.state.dviAdvOpen = false;
            this.state.dviQuick = 'all';
            this.state.dviStart = '';
            this.state.dviEnd = '';
            this.state.dviStatus = [];
            this.state.dviSalesperson = [];
            this.state.dviShow = '10';
            this.state.dviSearch = '';
        }
    }

    toggleDviAdv() {
        this.state.dviAdvOpen = !this.state.dviAdvOpen;
    }

    setDviMulti(key, ev) {
        this.state[key] = [...ev.target.selectedOptions].map((o) => o.value);
    }

    // Downloads the supplier invoice list as CSV, named like the reference (export-supplier-invoices-28-Nov-2026.csv).
    exportDriverInvoices() {
        const cols = ['ID', 'SUPPLIERS', 'REFERENCE', 'STATUS', 'DATE', 'DUE DATE', 'AMOUNT', 'VAT', 'BALANCE', 'STAFF'];
        const rows = []; // no supplier invoice records exist yet
        const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const csv = [cols, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
        const d = new Date();
        const dd = String(d.getDate()).padStart(2, '0');
        const mon = d.toLocaleString('en-US', { month: 'short' });
        const name = `export-supplier-invoices-${dd}-${mon}-${d.getFullYear()}.csv`;
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    setInvStatus(ev) {
        this.state.invStatus = [...ev.target.selectedOptions].map((o) => o.value);
    }

    setInvTagMode(mode) {
        this.state.invTagMode = mode;
    }

    get nvStatusFilter() {
        const s = this.state;
        const keep = [];
        if (s.nvReserved) keep.push('unconfirmed');
        if (s.nvConfirmed) keep.push('confirmed');
        if (s.nvCompleted) keep.push('completed');
        return keep;
    }

    get nvFiltered() {
        const kw = (this.state.nvSearch || '').toLowerCase().trim();
        const keep = this.nvStatusFilter;
        return (this.state.nvRows || []).filter((r) => {
            if (!keep.includes(r.state)) return false;
            if (kw && !`${r.name} ${r.customer_id ? r.customer_id[1] : ''}`.toLowerCase().includes(kw)) return false;
            return true;
        });
    }

    get nvShown() {
        return this.nvFiltered.slice(0, Number(this.state.nvShow) || 10);
    }

    nvStatusLabel(state) {
        return { unconfirmed: 'Reserved', confirmed: 'Confirmed', completed: 'Completed' }[state] || state;
    }

    setNvField(field, ev) {
        this.state[field] = ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value;
    }

    toggleNvRow(id, ev) {
        const set = new Set(this.state.nvSelected || []);
        if (ev.target.checked) set.add(id); else set.delete(id);
        this.state.nvSelected = [...set];
    }

    toggleNvAll() {
        const all = this.nvShown.map((r) => r.id);
        const sel = this.state.nvSelected || [];
        this.state.nvSelected = all.length && sel.length === all.length ? [] : all;
    }

    sendNvSelected() {
        this.setFlash('customersFlash', 'Sending selected jobs is not set up yet');
    }

    openAgedFromPayments() { this.state.activePage = 'aged_debtors'; this.loadPage('aged_debtors'); }

    agedPageMove(delta) {
        const pages = Math.max(1, Math.ceil(this.agedFiltered.length / this.agedPageSize));
        const next = (this.state.agedPage || 0) + delta;
        this.state.agedPage = Math.min(Math.max(next, 0), pages - 1);
    }

    toggleAgedRow(id) { this.state.agedOpen = this.state.agedOpen === id ? null : id; }

    setAgedField(field, ev) {
        this.state[field] = ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value;
    }

    agedBarWidth(r, key) {
        const max = Math.max(1, ...this.agedTopRows.map((x) => x.total));
        return Math.round((r[key] / max) * 100);
    }

    agedShare(key) {
        const t = this.agedTotals.total || 0;
        return t ? Math.round((this.agedTotals[key] / t) * 100) : 0;
    }

    exportAgedCsv() {
        const head = ['Customer', 'Items', 'Oldest (days)', 'Not yet due', '0-30', '31-60', '61-90', '91-120', '120+', 'Total'];
        const rows = this.agedFiltered.map((r) => [r.name, r.items, r.oldest, r.notYetDue, r.b0_30, r.b31_60, r.b61_90, r.b91_120, r.b120, r.total]);
        const csv = [head, ...rows].map((line) => line.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = 'ar-aging.csv';
        a.click();
        URL.revokeObjectURL(url);
    }

    notAgedYet(what) { this.setFlash('customersFlash', `${what} is not set up yet`); }

    async fetchFinance() {
        const domain = [['payment_state', '=', this.state.financeTab], ['state', 'in', ['confirmed', 'unconfirmed', 'completed']]];
        this.state.financeRows = await this.orm.searchRead(
            'transporters.order', domain,
            ['name', 'customer_id', 'amount_total', 'amount_paid', 'amount_due', 'payment_state'],
            { order: 'id desc', limit: 200 }
        );
    }

    async setFinanceTab(key) {
        this.state.financeTab = key;
        await this.fetchFinance();
    }

    // ── Shared helpers ───────────────────────────────────────────
    m2oName(value) { return Array.isArray(value) ? value[1] : ''; }
    m2oId(value) { return Array.isArray(value) ? value[0] : false; }

    formatAmount(value) {
        const num = Number(value) || 0;
        return num.toLocaleString('en-IN', { maximumFractionDigits: 0 });
    }

    paymentLabel(state) {
        return { not_paid: 'Unpaid', partial: 'Part Paid', paid: 'Paid' }[state] || '';
    }

    stateLabel(state) {
        return { quote: 'Quote', unconfirmed: 'Unconfirmed', confirmed: 'Confirmed', completed: 'Completed', cancelled: 'Cancelled' }[state] || state;
    }

    openSettings() {
        this.action.doAction("base_setup.action_general_configuration");
    }
}

TransportersShell.template = "transporters.ShellTemplate";
registry.category("actions").add("transporters_shell", TransportersShell);
