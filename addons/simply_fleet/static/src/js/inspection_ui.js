/**
 * Simply Fleet — Inspection Tasks UI
 * 1. Creates a fixed-position "Add Inspection Task" proxy button at top-right
 * 2. Injects "Task Attributes" spanning header above Pass/Fail | Info | Photo
 */
(function () {
    'use strict';

    /* The signed-in user's details. Odoo 17 removes odoo.session_info after start-up, so read the
       session from the web client's own module instead (name, login and admin flag). */
    function _sfSession() {
        try {
            var mod = odoo.loader.modules.get('@web/session');
            return (mod && mod.session) || {};
        } catch (e) {
            return {};
        }
    }

    var _t       = null;
    var PROXY_ID = 'sf-insp-add-btn';
    var _sfObserver = null;
    /* Cooldown guard for the synthetic resize dispatch in ensureSFSidebar()'s
       cleanup branch — we also listen for window "resize" ourselves (to
       call schedule()/process()), so without this a flip-flopping
       _sfIsOnSimplyFleetPage() reading during a fast SPA transition could
       re-add/re-remove SF_SB_CSS_ID repeatedly, each removal dispatching
       another resize, each resize re-triggering process() via our own
       listener — a feedback loop that pegs the CPU during navigation. */
    var _sfResizeCooldown = false;

    /* ── Inject global navbar/systray CSS (always fresh) ── */
    (function injectNavbarCSS() {
        var old = document.getElementById('sf-navbar-global-style');
        if (old) old.parentNode.removeChild(old);
        var s = document.createElement('style');
        s.id = 'sf-navbar-global-style';
        s.textContent = [
            /* All of these are Simply Fleet-only navbar customizations —
               scoped under body.sf-on-simply-fleet so the navbar reverts to
               stock Odoo the moment you leave the module (e.g. via the
               apps-grid icon into Contacts, Sales, etc.). */
            /* hide native Discuss (Messages) and Activities systray icons — replaced by decorative icons */
            'body.sf-on-simply-fleet .o_main_navbar .o_menu_systray > *:has(i[aria-label="Messages"]){display:none !important;}',
            'body.sf-on-simply-fleet .o_main_navbar .o_menu_systray > *:has(i[aria-label="Activities"]){display:none !important;}',
            /* style the user avatar */
            'body.sf-on-simply-fleet .o_main_navbar .o_menu_systray{display:flex !important;align-items:center !important;}',
            'body.sf-on-simply-fleet .o_main_navbar .o_menu_systray .o_user_menu .dropdown-toggle{background:none !important;border:none !important;box-shadow:none !important;padding:2px 4px !important;display:flex !important;align-items:center !important;gap:6px !important;cursor:pointer !important;}',
            'body.sf-on-simply-fleet .o_main_navbar .o_menu_systray img.o_avatar,body.sf-on-simply-fleet .o_main_navbar .o_menu_systray .o_user_menu img{width:28px !important;height:28px !important;border-radius:50% !important;object-fit:cover !important;display:none !important;}',
            /* user menu — only show Log out */
            'body.sf-on-simply-fleet .o_user_menu .dropdown-menu .dropdown-item:not([data-menu="logout"]){display:none !important;}',
            'body.sf-on-simply-fleet .o_user_menu .dropdown-menu .dropdown-divider{display:none !important;}',
            'body.sf-on-simply-fleet .o_user_menu .dropdown-menu{z-index:100000 !important;}',
            /* decorative systray icons (megaphone / bell / gift) */
            '#sf-systray-extra{display:flex !important;align-items:center !important;gap:22px !important;margin-right:24px !important;height:20px !important;}',
            '#sf-systray-extra .sf-systray-icon{position:relative;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;color:#dee2e4;cursor:default;flex-shrink:0;}',
            '#sf-systray-extra .sf-systray-icon i{display:inline-flex;align-items:center;justify-content:center;width:100%;height:100%;font-size:16px;line-height:1;}',
            '#sf-systray-extra .sf-mdi-icon{display:block;width:16px;height:16px;}',
            '#sf-systray-extra .sf-systray-dot{position:absolute;top:-2px;right:-4px;width:7px;height:7px;border-radius:50%;background:#dc3545;border:1px solid #294050;}',
            /* plain colored avatar circle, no initials/photo */
            '.sf-avatar-circle{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;color:#0f487d;flex-shrink:0;}',
            '.sf-avatar-circle svg{width:100%;height:100%;}',
            '.sf-user-name{color:#ffffff;font-size:13px;font-weight:500;}',
            '.sf-user-chevron{color:#dee2e4;font-size:13px;line-height:1;}',
            /* language selector */
            '#sf-lang-selector{position:relative !important;margin-left:24px !important;margin-right:20px !important;}',
            '#sf-lang-selector .sf-lang-toggle{display:flex !important;align-items:center !important;gap:6px !important;color:#ffffff !important;font-size:13px !important;cursor:pointer !important;}',
            '#sf-lang-selector .sf-lang-toggle i.fi-rr-globe{font-size:15px;color:#dee2e4;}',
            '#sf-lang-selector .sf-lang-toggle i.fi-rr-angle-small-down{font-size:13px;color:#dee2e4;line-height:1;}',
            '#sf-lang-selector .sf-lang-menu{display:none;position:fixed;background:#ffffff;border:1px solid #e1e4ea;border-radius:8px;box-shadow:0 8px 28px rgba(0,0,0,0.2);padding:6px;min-width:140px;z-index:100000;}',
            '#sf-lang-selector.sf-open .sf-lang-menu{display:block;}',
            '#sf-lang-selector .sf-lang-item{padding:7px 10px;font-size:13px;color:#112b3c;border-radius:4px;cursor:pointer;}',
            '#sf-lang-selector .sf-lang-item:hover{background:#f1f3f6;}',
            /* While the Home Menu (apps-grid) dropdown is open, hide our
               custom pages' own header/buttons/table so nothing from
               underneath it shows through — applies on every Simply Fleet
               page type (legacy classic-view pages, the shell.js pages, and
               the 4 fully self-contained sf_inspection_*.js pages), unlike
               the sidebar stylesheet which gets removed on the latter. */
            'body.sf-home-menu-open .sf-inspection-container,body.sf-home-menu-open .sf-inspection-page{visibility:hidden !important;}',
            /* Belt-and-braces: whenever one of our fully self-contained OWL
               pages is mounted, hide any other sibling left behind in the
               action manager (e.g. the previous classic list view's own
               table/checkboxes, which our OWL page's CSS never targets
               since it doesn't know that markup exists). */
            '.o_action_manager:has(.sf-inspection-container) > *:not(.sf-inspection-container){display:none !important;}',
            /* Legacy per-list floating "Add ..." buttons, floating titles,
               and per-row kebab-menu dots (all document.body-appended,
               position:fixed, several with z-index 9999) sit above
               everything by default, including the Home Menu dropdown —
               hide them all while it's open. sf-owl-page-active covers the
               (currently unused on this install, but kept for safety) case
               of a fully self-contained OWL page; sf-home-menu-open is the
               one that actually fires on these classic-view-backed pages,
               where these elements are legitimately shown the rest of the
               time and must NOT be hidden permanently. */
            ['#sf-insp-add-btn', '#sf-tmpl-list-add-btn', '#sf-sched-list-add-btn', '#sf-insp-sub-add-btn',
             '#sf-tmpl-list-title', '#sf-sched-list-title', '#sf-insp-sub-title',
             '.sf-row-dot-wrap', '.sf-tmpl-dot', '.sf-sched-dot']
                .map(function (sel) { return 'body.sf-owl-page-active ' + sel + ',body.sf-home-menu-open ' + sel; })
                .join(',') + '{display:none !important;}',
        ].join('\n');
        document.head.appendChild(s);
    })();

    /* ── Inject 3-zone background CSS once ── */
    (function injectZoneCSS() {
        var existing = document.getElementById('sf-zone-bg-style');
        if (existing) existing.parentNode.removeChild(existing);
        var s = document.createElement('style');
        s.id = 'sf-zone-bg-style';
        s.textContent = [
            /* Hides Odoo's native confirmation dialog while the bulk
               "Delete Selected" flow auto-confirms it in the background. */
            'body.sf-suppress-native-dialog .o_dialog { opacity: 0 !important; pointer-events: none !important; }',
            /* After bulk delete leaves few rows, leftover empty/placeholder
               tbody rows and default (black) border colours become visible
               in the empty space below the last real row — hide anything
               that isn't an actual data row, and force all remaining
               borders to the same light grey used elsewhere in this list. */
            '.o_sf_inspection_tasks_tree .o_list_table tbody tr:not(.o_data_row) { display: none !important; }',
            '.o_sf_inspection_tasks_tree .o_list_table tbody tr, .o_sf_inspection_tasks_tree .o_list_table tbody td { border-color: #efefef !important; }',
            /* ── outer page background ── */
            '.o_action_manager:has(.o_sf_inspection_tasks_tree) { background: #f2f4f7 !important; }',
            '.o_sf_inspection_tasks_tree { background: #f2f4f7 !important; padding: 12px !important; box-sizing: border-box !important; gap: 0 !important; display: flex !important; flex-direction: column !important; }',

            /* ── Title row blends with outer bg ── */
            '.o_sf_inspection_tasks_tree > .o_control_panel { background: #f2f4f7 !important; box-shadow: none !important; border: none !important; margin: 0 0 8px 0 !important; padding: 12px 4px !important; }',
            /* ── Title text color & size ── */
            '.o_sf_inspection_tasks_tree > .o_control_panel .o_breadcrumb, .o_sf_inspection_tasks_tree > .o_control_panel .o_breadcrumb * { color: #000000 !important; font-size: 18px !important; font-weight: 500 !important; font-family: Inter, sans-serif !important; }',

            /* ── Card 2 top: filter bar ── */
            '#sf-insp-filter-bar { background: #f9f9f9 !important; border-radius: 8px 8px 0 0 !important; margin: 0 !important; }',
            '#sf-insp-filter-bar input::placeholder { color: #acb1b5 !important; }',

            /* ── Card 2 bottom: table content ── */
            '.o_sf_inspection_tasks_tree > .o_content { background: #ffffff !important; border-radius: 0 0 8px 8px !important; padding: 0 !important; margin: 0 !important; box-shadow: 1px 0 3px rgba(0,0,0,0.06), -1px 0 3px rgba(0,0,0,0.06) !important; overflow-y: auto !important; overflow-x: hidden !important; flex: 1 !important; }',
            '.o_sf_inspection_tasks_tree > #sf-insp-filter-bar + .o_content, .o_sf_inspection_tasks_tree > .o_content { margin-top: 0 !important; }',
            '.o_sf_inspection_tasks_tree .o_list_renderer { background: #ffffff !important; }',
            /* white background on all table rows and cells */
            'html body .o_sf_inspection_tasks_tree .o_list_table,html body .o_sf_inspection_tasks_tree .o_list_table tbody,html body .o_sf_inspection_tasks_tree .o_list_table tbody tr,html body .o_sf_inspection_tasks_tree .o_list_table tbody tr td,html body .o_sf_inspection_tasks_tree .o_list_table tbody tr.o_data_row { background: #ffffff !important; background-color: #ffffff !important; }',
            /* Row selection tint is rendered as an inset box-shadow driven by Bootstrap's
               --bs-table-accent-bg variable (see .table > :not(caption) > * > * in
               bootstrap/scss/_tables.scss) — not background-color — so it must be killed
               directly on the cells, independent of selected/striped state. */
            'html body .o_sf_inspection_tasks_tree .o_list_table > tbody > tr.o_data_row > * { box-shadow: none !important; background-color: #ffffff !important; }',
            /* force browser to respect colgroup widths */
            '.o_sf_inspection_tasks_tree .o_list_renderer table { table-layout: fixed !important; width: calc(100% - 16px) !important; border-collapse: collapse !important; }',
            /* checkbox column padding */
            'html body .o_sf_inspection_tasks_tree .o_list_table .o_list_record_selector { padding-left: 24px !important; }',
            /* task name column — cell immediately after checkbox */
            'html body .o_sf_inspection_tasks_tree .o_list_table .o_list_record_selector + th { padding-left: 32px !important; }',
            'html body .o_sf_inspection_tasks_tree .o_list_table .o_list_record_selector + td { padding-left: 32px !important; }',
            /* sort button — show cleanly, hide resize & sort-order number */
            'html body .o_sf_inspection_tasks_tree .o_list_table thead th .o_resize { display: none !important; }',
            'html body .o_sf_inspection_tasks_tree .o_list_table thead th .o_sort_order { display: none !important; }',
            'html body .o_sf_inspection_tasks_tree .o_list_table thead th button { background: none !important; border: none !important; padding: 0 !important; margin: 0 0 0 4px !important; cursor: pointer !important; display: inline-flex !important; align-items: center !important; color: #333333 !important; font-size: 12px !important; vertical-align: middle !important; }',
            /* remove horizontal border between thead and tbody */
            'html body .o_sf_inspection_tasks_tree .o_list_table thead { border-bottom: none !important; border: none !important; }',
            'html body .o_sf_inspection_tasks_tree .o_list_table thead tr { border-bottom: none !important; border: none !important; }',
            'html body .o_sf_inspection_tasks_tree .o_list_table thead tr:last-child th { border-bottom: none !important; border-bottom-width: 0 !important; }',
            'html body .o_sf_inspection_tasks_tree .o_list_table tbody tr:first-child td { border-top: none !important; border-top-width: 0 !important; }',
            /* Task Attributes header row — white background */
            'html body .o_sf_inspection_tasks_tree .o_list_table thead .o_sf_ta_header_row th { background: #ffffff !important; }',
            'html body .o_sf_inspection_tasks_tree .o_list_table thead tr th { background: #ffffff !important; }',
            /* vertical divider line between Inspection Task col and Task Attributes cols — full height */
            'html body .o_sf_inspection_tasks_tree .o_list_table thead tr:not(.o_sf_ta_header_row) th:nth-child(2),html body .o_sf_inspection_tasks_tree .o_list_table tbody tr td:nth-child(2) { border-right: 1px solid #efefef !important; }',
            /* o_sf_ta_header_row first th has colspan=2 so border-right falls at end of Inspection Task col */
            'html body .o_sf_inspection_tasks_tree .o_list_table thead .o_sf_ta_header_row th:nth-child(1) { border-right: 1px solid #efefef !important; }',
            /* dark bold header text — Inspection Task, Pass/Fail, Info, Photo, Task Attributes */
            'html body .o_sf_inspection_tasks_tree .o_list_table thead th { color: #1a1a1a !important; font-weight: 700 !important; font-size: 13px !important; }',
            'html body .o_sf_inspection_tasks_tree .o_list_table thead th.o_sf_ta_label { font-weight: 700 !important; }',
            /* The visible header text lives in a nested <span> (Odoo's own
               list_renderer.xml markup) with its own font-weight:400 that
               overrides whatever the ancestor th inherits down — same fix
               as the Inspection Templates list. */
            'html body .o_sf_inspection_tasks_tree .o_list_table thead th span { font-weight: 700 !important; }',
            /* dark row text — inspection task names/numbers */
            'html body .o_sf_inspection_tasks_tree .o_list_table tbody td { color: #1a1a1a !important; font-weight: 547 !important; font-size: 13px !important; }',
            /* remove border from pagination footer */
            'html body .o_sf_inspection_tasks_tree .o_cp_pager { border: none !important; border-top: none !important; box-shadow: none !important; }',
            'html body .o_sf_inspection_tasks_tree .o_cp_bottom { border: none !important; border-top: none !important; box-shadow: none !important; }',
            'html body .o_sf_inspection_tasks_tree .o_control_panel_bottom { border: none !important; border-top: none !important; box-shadow: none !important; }',
            'html body .o_sf_inspection_tasks_tree .o_pager { border: none !important; border-top: none !important; box-shadow: none !important; }',
            /* shift optional columns toggler button left away from scrollbar */
            'html body .o_sf_inspection_tasks_tree .o_optional_columns_toggler { margin-right: 40px !important; position: relative !important; right: 0 !important; }',
            /* 3-dot action column — shift button 40px left from scrollbar */
            'html body .o_sf_inspection_tasks_tree .o_list_table td:last-child { padding-right: 0 !important; text-align: left !important; }',
            'html body .o_sf_inspection_tasks_tree .o_list_table td:last-child .o_dropdown_kanban, html body .o_sf_inspection_tasks_tree .o_list_table td:last-child button, html body .o_sf_inspection_tasks_tree .o_list_table td:last-child .o_kebab { margin-right: 40px !important; }',
            /* checkmark tick color — Odoo 17 renders booleans as o-checkbox input elements */
            'html body .o_sf_inspection_tasks_tree .o_list_table tbody td .o-checkbox input[type="checkbox"] { accent-color: #4a4a4a !important; opacity: 1 !important; }',
            'html body .o_sf_inspection_tasks_tree .o_list_table tbody td .o-checkbox { color: #4a4a4a !important; }',

            /* ══ Inspection Forms list (o_sf_insp_template_tree) — mirrors Inspection Tasks ══ */
            '.o_action_manager:has(.o_sf_insp_template_tree) { background: #f2f4f7 !important; }',
            /* ── Inspection Template FORM — hide control panel top bar ── */
            '.o_action_manager:has(.o_sf_insp_template) { background: #f2f4f7 !important; }',
            '.o_action_manager:has(.o_sf_insp_template) .o_control_panel { display: none !important; }',
            '.o_action_manager:has(.o_sf_insp_template) .o_form_view .o_form_status_bar { display: none !important; }',
            '.o_action_manager:has(.o_sf_insp_template) .o_form_view { background: #f2f4f7 !important; }',
            '.o_action_manager:has(.o_sf_insp_template) .o_content { padding-top: 0 !important; margin-top: 0 !important; overflow: hidden !important; }',
            '.o_action_manager:has(.o_sf_insp_template) .o_form_view { padding-top: 0 !important; margin-top: 0 !important; }',
            '.o_action_manager:has(.o_sf_insp_template) .o_form_sheet_bg { background: #f2f4f7 !important; padding-top: 0 !important; padding-left: 8px !important; padding-right: 8px !important; margin-top: 0 !important; }',
            '.o_action_manager:has(.o_sf_insp_template) .o_form_sheet { background: #f2f4f7 !important; box-shadow: none !important; border: none !important; margin-top: 0 !important; padding-left: 12px !important; padding-right: 12px !important; }',
            '.o_sf_insp_template_tree { background: #f2f4f7 !important; padding: 12px !important; box-sizing: border-box !important; gap: 0 !important; display: flex !important; flex-direction: column !important; }',
            '.o_sf_insp_template_tree > .o_control_panel { background: #f2f4f7 !important; box-shadow: none !important; border: none !important; margin: 0 !important; padding: 8px 4px 0 4px !important; min-height: unset !important; }',
            '#sf-tmpl-list-filter { background: #f9f9f9 !important; border-radius: 8px 8px 0 0 !important; margin: 0 !important; }',
            '.o_sf_km_btn { font-size: 13px !important; padding: 4px 8px !important; background: #ffffff !important; border-radius: 4px !important; }',
            '.o_sf_insp_template_tree > .o_content { background: #ffffff !important; border-radius: 0 0 8px 8px !important; padding: 0 !important; margin: 0 !important; box-shadow: 1px 0 3px rgba(0,0,0,0.06), -1px 0 3px rgba(0,0,0,0.06) !important; overflow-y: auto !important; overflow-x: hidden !important; flex: 1 !important; }',
            '.o_sf_insp_template_tree .o_list_renderer { background: #ffffff !important; }',
            'html body .o_sf_insp_template_tree .o_list_table, html body .o_sf_insp_template_tree .o_list_table tbody, html body .o_sf_insp_template_tree .o_list_table tbody tr, html body .o_sf_insp_template_tree .o_list_table tbody tr td { background: #ffffff !important; background-color: #ffffff !important; }',
            '.o_sf_insp_template_tree .o_list_renderer table { table-layout: fixed !important; width: calc(100% - 16px) !important; border-collapse: collapse !important; }',
            'html body .o_sf_insp_template_tree .o_list_table .o_list_record_selector { padding-left: 24px !important; }',
            'html body .o_sf_insp_template_tree .o_list_table .o_list_record_selector + th { padding-left: 32px !important; }',
            'html body .o_sf_insp_template_tree .o_list_table .o_list_record_selector + td { padding-left: 32px !important; }',
            'html body .o_sf_insp_template_tree .o_list_table thead th .o_resize { display: none !important; }',
            'html body .o_sf_insp_template_tree .o_list_table thead th .o_sort_order { display: none !important; }',
            'html body .o_sf_insp_template_tree .o_list_table thead { border-bottom: none !important; border: none !important; }',
            'html body .o_sf_insp_template_tree .o_list_table thead tr th { border-bottom: none !important; border: none !important; box-shadow: none !important; }',
            'html body .o_sf_insp_template_tree .o_list_table thead tr { border-bottom: none !important; border: none !important; }',
            'html body .o_sf_insp_template_tree .o_list_table thead tr th { background: #ffffff !important; color: #000000 !important; font-weight: 700 !important; font-size: 14px !important; font-family: Inter, sans-serif !important; padding-top: 6px !important; padding-bottom: 6px !important; }',
            /* The header label text actually lives in a nested <span> —
               inheriting from the th rule above doesn't reach it, so it
               must be targeted directly to guarantee it stays bold. */
            'html body .o_sf_insp_template_tree .o_list_table thead tr th span { font-weight: 700 !important; }',
            'html body .o_sf_insp_template_tree .o_list_table tbody td { color: #1a1a1a !important; font-weight: 400 !important; font-size: 13px !important; font-family: Inter, sans-serif !important; padding-top: 10px !important; padding-bottom: 10px !important; border-bottom: 1px solid #f8f8fa !important; }',
            'html body .o_sf_insp_template_tree .o_list_table tbody tr:last-child td { border-bottom: none !important; }',
            'html body .o_sf_insp_template_tree .o_list_record_selector input[type="checkbox"] { border-color: #b2b2b2 !important; outline-color: #b2b2b2 !important; }',
            'html body .o_sf_insp_template_tree .o_list_table tbody tr, html body .o_sf_insp_template_tree .o_list_table tbody tr:nth-child(even), html body .o_sf_insp_template_tree .o_list_table tbody tr:nth-child(odd), html body .o_sf_insp_template_tree .o_data_row, html body .o_sf_insp_template_tree .o_data_row:nth-child(even), html body .o_sf_insp_template_tree .o_data_row:nth-child(odd) { background: #ffffff !important; background-color: #ffffff !important; }',
            'html body .o_sf_insp_template_tree .o_list_table tbody tr td, html body .o_sf_insp_template_tree .o_list_table tbody tr:nth-child(even) td, html body .o_sf_insp_template_tree .o_list_table tbody tr:nth-child(odd) td, html body .o_sf_insp_template_tree .o_data_row td { background: #ffffff !important; background-color: #ffffff !important; }',
            'html body .o_sf_insp_template_tree .o_cp_pager, html body .o_sf_insp_template_tree .o_cp_bottom, html body .o_sf_insp_template_tree .o_pager { border: none !important; box-shadow: none !important; }',

            /* ══ Inspection Schedules list — same background/layout as Inspection Forms ══ */
            '.o_action_manager:has(.o_sf_insp_schedule_tree) { background: #f2f4f7 !important; }',
            '.o_sf_insp_schedule_tree { background: #f2f4f7 !important; padding: 12px !important; box-sizing: border-box !important; gap: 0 !important; display: flex !important; flex-direction: column !important; }',
            '.o_sf_insp_schedule_tree > .o_control_panel { background: #f2f4f7 !important; box-shadow: none !important; border: none !important; margin: 0 !important; padding: 8px 4px 0 4px !important; min-height: unset !important; }',
            '.o_sf_insp_schedule_tree > .o_content { background: #ffffff !important; border-radius: 0 0 8px 8px !important; padding: 0 !important; margin: 0 !important; box-shadow: 1px 0 3px rgba(0,0,0,0.06), -1px 0 3px rgba(0,0,0,0.06) !important; overflow-y: auto !important; overflow-x: hidden !important; flex: 1 !important; }',
            '.o_sf_insp_schedule_tree .o_list_renderer { background: #ffffff !important; }',
            'html body .o_sf_insp_schedule_tree .o_list_table, html body .o_sf_insp_schedule_tree .o_list_table tbody, html body .o_sf_insp_schedule_tree .o_list_table tbody tr, html body .o_sf_insp_schedule_tree .o_list_table tbody tr td { background: #ffffff !important; background-color: #ffffff !important; }',
            '.o_sf_insp_schedule_tree .o_list_renderer table { table-layout: fixed !important; width: calc(100% - 16px) !important; border-collapse: collapse !important; }',
            'html body .o_sf_insp_schedule_tree .o_list_table .o_list_record_selector { padding-left: 24px !important; }',
            'html body .o_sf_insp_schedule_tree .o_list_table .o_list_record_selector + th { padding-left: 32px !important; }',
            'html body .o_sf_insp_schedule_tree .o_list_table .o_list_record_selector + td { padding-left: 32px !important; }',
            'html body .o_sf_insp_schedule_tree .o_list_table thead th .o_resize { display: none !important; }',
            'html body .o_sf_insp_schedule_tree .o_list_table thead th .o_sort_order { display: none !important; }',
            'html body .o_sf_insp_schedule_tree .o_list_table thead { border-bottom: none !important; border: none !important; }',
            'html body .o_sf_insp_schedule_tree .o_list_table thead tr th { border-bottom: none !important; border: none !important; box-shadow: none !important; }',
            'html body .o_sf_insp_schedule_tree .o_list_table thead tr { border-bottom: none !important; border: none !important; }',
            'html body .o_sf_insp_schedule_tree .o_list_table thead tr th { background: #ffffff !important; color: #000000 !important; font-weight: 700 !important; font-size: 14px !important; font-family: Inter, sans-serif !important; padding-top: 6px !important; padding-bottom: 6px !important; }',
            'html body .o_sf_insp_schedule_tree .o_list_table thead tr th span { font-weight: 700 !important; }',
            'html body .o_sf_insp_schedule_tree .o_list_table tbody td { color: #1a1a1a !important; font-weight: 547 !important; font-size: 13px !important; font-family: Inter, sans-serif !important; padding-top: 10px !important; padding-bottom: 10px !important; border-bottom: 1px solid #f8f8fa !important; }',
            'html body .o_sf_insp_schedule_tree .o_list_table tbody tr:last-child td { border-bottom: none !important; }',
            'html body .o_sf_insp_schedule_tree .o_list_record_selector input[type="checkbox"] { border-color: #b2b2b2 !important; outline-color: #b2b2b2 !important; }',
            'html body .o_sf_insp_schedule_tree .o_list_table tbody tr, html body .o_sf_insp_schedule_tree .o_list_table tbody tr:nth-child(even), html body .o_sf_insp_schedule_tree .o_list_table tbody tr:nth-child(odd), html body .o_sf_insp_schedule_tree .o_data_row, html body .o_sf_insp_schedule_tree .o_data_row:nth-child(even), html body .o_sf_insp_schedule_tree .o_data_row:nth-child(odd) { background: #ffffff !important; background-color: #ffffff !important; }',
            'html body .o_sf_insp_schedule_tree .o_list_table tbody tr td, html body .o_sf_insp_schedule_tree .o_list_table tbody tr:nth-child(even) td, html body .o_sf_insp_schedule_tree .o_list_table tbody tr:nth-child(odd) td, html body .o_sf_insp_schedule_tree .o_data_row td { background: #ffffff !important; background-color: #ffffff !important; }',
            'html body .o_sf_insp_schedule_tree .o_cp_pager, html body .o_sf_insp_schedule_tree .o_cp_bottom, html body .o_sf_insp_schedule_tree .o_pager { border: none !important; box-shadow: none !important; }',

            /* ══ Inspection Submissions list — same background/layout as Inspection Forms ══ */
            '.o_action_manager:has(.o_sf_insp_sub_tree) { background: #f2f4f7 !important; }',
            '.o_sf_insp_sub_tree { background: #f2f4f7 !important; padding: 12px 12px 0 12px !important; box-sizing: border-box !important; gap: 0 !important; display: flex !important; flex-direction: column !important; flex: 0 0 auto !important; height: auto !important; min-height: 0 !important; overflow: visible !important; }',
            '.o_sf_insp_sub_tree > .o_control_panel { background: #f2f4f7 !important; box-shadow: none !important; border: none !important; margin: 0 !important; padding: 8px 4px 0 4px !important; min-height: unset !important; }',
            '.o_sf_insp_sub_tree > .o_content { background: #f2f4f7 !important; border-radius: 0 0 8px 8px !important; padding: 0 !important; margin: 0 !important; box-shadow: none !important; overflow: visible !important; flex: 0 0 auto !important; height: auto !important; min-height: 0 !important; }',
            '.o_sf_insp_sub_tree .o_list_renderer { background: #f2f4f7 !important; flex: 0 0 auto !important; height: auto !important; min-height: 0 !important; }',
            'html body .o_sf_insp_sub_tree .o_list_table, html body .o_sf_insp_sub_tree .o_list_table tbody, html body .o_sf_insp_sub_tree .o_list_table tbody tr, html body .o_sf_insp_sub_tree .o_list_table tbody tr td { background: #ffffff !important; background-color: #ffffff !important; }',
            '.o_sf_insp_sub_tree .o_list_renderer table { table-layout: fixed !important; width: calc(100% - 16px) !important; border-collapse: collapse !important; }',
            'html body .o_sf_insp_sub_tree .o_list_table .o_list_record_selector { padding-left: 24px !important; }',
            'html body .o_sf_insp_sub_tree .o_list_table .o_list_record_selector + th { padding-left: 32px !important; }',
            'html body .o_sf_insp_sub_tree .o_list_table .o_list_record_selector + td { padding-left: 32px !important; }',
            'html body .o_sf_insp_sub_tree .o_list_table thead th .o_resize { display: none !important; }',
            'html body .o_sf_insp_sub_tree .o_list_table thead th .o_sort_order { display: none !important; }',
            'html body .o_sf_insp_sub_tree .o_list_table thead { border-bottom: none !important; border: none !important; }',
            'html body .o_sf_insp_sub_tree .o_list_table thead tr th { border-bottom: none !important; border: none !important; box-shadow: none !important; }',
            'html body .o_sf_insp_sub_tree .o_list_table thead tr { border-bottom: none !important; border: none !important; }',
            'html body .o_sf_insp_sub_tree .o_list_table thead tr th { background: #ffffff !important; color: #000000 !important; font-weight: 700 !important; font-size: 14px !important; font-family: Inter, sans-serif !important; padding-top: 6px !important; padding-bottom: 6px !important; padding-left: 10px !important; padding-right: 10px !important; }',
            'html body .o_sf_insp_sub_tree .o_list_table thead tr th span { font-weight: 700 !important; }',
            'html body .o_sf_insp_sub_tree .o_list_table tbody td { color: #1a1a1a !important; font-weight: 400 !important; font-size: 13px !important; font-family: Inter, sans-serif !important; padding-top: 10px !important; padding-bottom: 10px !important; padding-left: 10px !important; padding-right: 10px !important; border-bottom: 1px solid #f8f8fa !important; }',
            'html body .o_sf_insp_sub_tree .o_list_table tbody tr:last-child td { border-bottom: none !important; }',
            'html body .o_sf_insp_sub_tree .o_list_record_selector input[type="checkbox"] { border-color: #b2b2b2 !important; outline-color: #b2b2b2 !important; }',
            'html body .o_sf_insp_sub_tree .o_list_table tbody tr, html body .o_sf_insp_sub_tree .o_list_table tbody tr:nth-child(even), html body .o_sf_insp_sub_tree .o_list_table tbody tr:nth-child(odd), html body .o_sf_insp_sub_tree .o_data_row, html body .o_sf_insp_sub_tree .o_data_row:nth-child(even), html body .o_sf_insp_sub_tree .o_data_row:nth-child(odd) { background: #ffffff !important; background-color: #ffffff !important; }',
            'html body .o_sf_insp_sub_tree .o_list_table tbody tr td, html body .o_sf_insp_sub_tree .o_list_table tbody tr:nth-child(even) td, html body .o_sf_insp_sub_tree .o_list_table tbody tr:nth-child(odd) td, html body .o_sf_insp_sub_tree .o_data_row td { background: #ffffff !important; background-color: #ffffff !important; }',
            /* Selected rows get Bootstrap's .table-info class, which paints an
               inset box-shadow accent (via --table-accent-bg) on alternating
               rows only — that's the stray blue tint on every other selected
               row. Kill the box-shadow so selection stays visually flat/white. */
            'html body .o_sf_insp_sub_tree .o_list_table > tbody > tr.o_data_row > * { box-shadow: none !important; background-color: #ffffff !important; }',
            'html body .o_sf_insp_sub_tree .o_cp_pager, html body .o_sf_insp_sub_tree .o_cp_bottom, html body .o_sf_insp_sub_tree .o_pager { border: none !important; box-shadow: none !important; }',

            'html body .o_sf_inspection_tasks_tree .o_list_table tbody td .o-checkbox input[type="checkbox"]:checked { accent-color: #4a4a4a !important; }',
        ].join('\n');
        document.head.appendChild(s);
    })();

    /* ── Remove border line between title and filter bar ─── */
    function removeBorderLine() {
        var filterBar = document.getElementById(FILTER_ID);
        if (!filterBar) return;

        var cp = filterBar.previousElementSibling;
        if (cp && cp.classList.contains('o_control_panel')) {
            cp.style.setProperty('border-bottom', 'none', 'important');
            cp.style.setProperty('margin-bottom', '0', 'important');
            cp.style.setProperty('box-shadow', 'none', 'important');

            /* Title row: match Simply Fleet — single row, no wrap, space-between, margin 0 4px */
            var cpTop = cp.querySelector('.o_control_panel_main, .o_cp_top');
            if (cpTop) {
                cpTop.style.setProperty('display', 'flex', 'important');
                cpTop.style.setProperty('flex-wrap', 'nowrap', 'important');
                cpTop.style.setProperty('align-items', 'center', 'important');
                cpTop.style.setProperty('justify-content', 'space-between', 'important');
                cpTop.style.setProperty('margin', '0 4px', 'important');
                cpTop.style.setProperty('gap', '8px', 'important');
                cpTop.style.setProperty('width', '100%', 'important');
                cpTop.style.setProperty('font-family', 'Inter, sans-serif', 'important');
            }
            /* Breadcrumb — title text */
            var breadcrumb = cp.querySelector('.o_breadcrumb');
            if (breadcrumb) {
                breadcrumb.style.setProperty('font-size', '18px', 'important');
                breadcrumb.style.setProperty('font-weight', '500', 'important');
                breadcrumb.style.setProperty('font-family', 'Inter, sans-serif', 'important');
                breadcrumb.style.setProperty('color', '#000000', 'important');
                breadcrumb.style.setProperty('flex', '1', 'important');
                breadcrumb.style.setProperty('min-width', '0', 'important');
            }
            /* Button area — push to right, no wrap */
            var cpButtons = cp.querySelector('.o_cp_buttons');
            if (cpButtons) {
                cpButtons.style.setProperty('flex-shrink', '0', 'important');
                cpButtons.style.setProperty('display', 'flex', 'important');
                cpButtons.style.setProperty('align-items', 'center', 'important');
            }
        }
    }

    /* ── Proxy "Add Inspection Task" button (fixed, top-right) ─── */
    function getProxy() {
        var btn = document.getElementById(PROXY_ID);
        if (btn) return btn;

        btn = document.createElement('button');
        btn.id   = PROXY_ID;
        btn.type = 'button';
        btn.textContent = 'Add Inspection Task';

        Object.assign(btn.style, {
            position:      'fixed',
            zIndex:        '9999',
            display:       'none',
            alignItems:    'center',
            background:    '#205375',
            color:         '#ffffff',
            border:        'none',
            borderRadius:  '4px',
            padding:       '0 10px',
            fontSize:      '14px',
            fontFamily:    'Inter, sans-serif',
            fontWeight:    '500',
            height:        '32px',
            lineHeight:    '32px',
            cursor:        'pointer',
            whiteSpace:    'nowrap',
            letterSpacing: '0px',
        });

        btn.addEventListener('mouseenter', function () { btn.style.background = '#1a4460'; });
        btn.addEventListener('mouseleave', function () { btn.style.background = '#205375'; });

        btn.addEventListener('click', function () {
            var real = document.querySelector('.o_sf_inspection_tasks_tree') &&
                       document.querySelector('.o_control_panel .btn-primary');
            if (real) real.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        });

        document.body.appendChild(btn);
        return btn;
    }

    /* ── Name + chevron
       on the user menu, and a static language selector — purely visual,
       matching the Simply Fleet reference; native Discuss/Activities
       icons are hidden via CSS above. ─────────────────────────────── */
    function ensureCustomSystray() {
        var systray = document.querySelector('.o_main_navbar .o_menu_systray');
        if (!systray || !document.body.classList.contains('sf-on-simply-fleet')) {
            /* Outside Simply Fleet: strip everything this function ever
               added so the navbar reverts to stock Odoo. */
            var stalExtra = document.getElementById('sf-systray-extra');
            if (stalExtra) stalExtra.remove();
            var staleLang = document.getElementById('sf-lang-selector');
            if (staleLang) staleLang.remove();
            var staleToggle = document.querySelector('.o_main_navbar .o_menu_systray .o_user_menu .dropdown-toggle');
            if (staleToggle) {
                var circleEl = staleToggle.querySelector('.sf-avatar-circle');
                if (circleEl) circleEl.remove();
                var nameEl = staleToggle.querySelector('.sf-user-name');
                if (nameEl) nameEl.remove();
                var chevronEl = staleToggle.querySelector('.sf-user-chevron');
                if (chevronEl) chevronEl.remove();
            }
            return;
        }

        var toggle = systray.querySelector('.o_user_menu .dropdown-toggle');
        if (toggle && !toggle.querySelector('.sf-avatar-circle')) {
            var circle = document.createElement('span');
            circle.className = 'sf-avatar-circle';
            circle.innerHTML = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2M12,5A3,3 0 0,1 15,8A3,3 0 0,1 12,11A3,3 0 0,1 9,8A3,3 0 0,1 12,5M12,19.2C9.5,19.2 7.29,17.92 6,16.16C6.03,13.99 10,12.9 12,12.9C13.99,12.9 17.97,13.99 18,16.16C16.71,17.92 14.5,19.2 12,19.2Z"/></svg>';
            toggle.insertBefore(circle, toggle.firstChild);

            var name = document.createElement('span');
            name.className = 'sf-user-name';
            var _si0 = _sfSession();
            name.textContent = _si0.partner_display_name || _si0.name || _si0.username || '';
            toggle.appendChild(name);

            var chevron = document.createElement('i');
            chevron.className = 'fi fi-rr-angle-small-down sf-user-chevron';
            toggle.appendChild(chevron);
        }

        if (!document.getElementById('sf-lang-selector')) {
            var LANGS = ['English', 'español', 'français', 'magyar', 'العربية', 'čeština', 'русский'];
            var lang = document.createElement('div');
            lang.id = 'sf-lang-selector';
            lang.innerHTML =
                '<div class="sf-lang-toggle">' +
                    '<i class="fi fi-rr-globe"></i><span>English</span><i class="fi fi-rr-angle-small-down"></i>' +
                '</div>' +
                '<div class="sf-lang-menu">' +
                    LANGS.map(function (l) { return '<div class="sf-lang-item">' + l + '</div>'; }).join('') +
                '</div>';
            systray.appendChild(lang);

            var langMenu = lang.querySelector('.sf-lang-menu');
            lang.querySelector('.sf-lang-toggle').addEventListener('click', function (ev) {
                var wasOpen = lang.classList.contains('sf-open');
                lang.classList.toggle('sf-open');
                if (!wasOpen) {
                    var r = lang.getBoundingClientRect();
                    langMenu.style.top = Math.round(r.bottom + 8) + 'px';
                    langMenu.style.right = Math.round(window.innerWidth - r.right) + 'px';
                }
            });
            lang.querySelectorAll('.sf-lang-item').forEach(function (item) {
                item.addEventListener('click', function () {
                    lang.querySelector('.sf-lang-toggle span').textContent = item.textContent;
                    lang.classList.remove('sf-open');
                });
            });
            /* capture phase so this fires even if another dropdown's own click
               handler calls stopPropagation() on the way up */
            document.addEventListener('click', function (ev) {
                if (!lang.contains(ev.target)) lang.classList.remove('sf-open');
            }, true);
        }
    }

    /* ── Strip native title-attribute tooltips from Vehicle Inspection
       list rows (Odoo renders the full cell value as a browser tooltip
       when text is truncated — not wanted in this custom-styled UI). ── */
    function stripInspectionListTitles() {
        var crumb = document.querySelector('.o_control_panel .o_breadcrumb, .o_last_breadcrumb_item');
        if (!crumb || !/Inspection/.test(crumb.textContent)) return;
        /* Odoo's list cell tooltip isn't a native title attribute — it's the
           OWL tooltip service, wired up via data-tooltip (see list_renderer.xml
           getCellTitle()). Strip that too, plus the header column tooltips. */
        document.querySelectorAll(
            '.o_list_view [title], .o_list_table [title],' +
            '.o_list_view [data-tooltip], .o_list_table [data-tooltip],' +
            '.o_list_view [data-tooltip-template], .o_list_table [data-tooltip-template]'
        ).forEach(function (el) {
            el.removeAttribute('title');
            el.removeAttribute('data-tooltip');
            el.removeAttribute('data-tooltip-template');
            el.removeAttribute('data-tooltip-info');
            el.removeAttribute('data-tooltip-delay');
        });
    }

    function syncProxyButton() {
        var proxy = getProxy();
        var inView = document.querySelector('.o_sf_inspection_tasks_tree');
        var cp     = document.querySelector('.o_control_panel');

        if (!inView || !cp) {
            proxy.style.display = 'none';
            return;
        }

        var rect = cp.getBoundingClientRect();
        if (rect.height === 0) {
            setTimeout(syncProxyButton, 150);
            return;
        }

        var btnH = 32;
        proxy.style.top     = Math.round(rect.top + (rect.height - btnH) / 2) + 'px';
        proxy.style.right   = '16px';
        proxy.style.display = 'flex';
    }

    /* ── "Filter By Keyword" input below the heading ─────────── */
    var FILTER_ID = 'sf-insp-filter-bar';

    function ensureFilterBar() {
        var inView = document.querySelector('.o_sf_inspection_tasks_tree');

        if (!inView) {
            var old = document.getElementById(FILTER_ID);
            if (old) {
                filterRows('');          // un-hide all rows before removing
                old.parentNode.removeChild(old);
            }
            /* Backgrounds handled by CSS :has() selector — no cleanup needed */
            return;
        }

        /* Backgrounds handled by injected <style> tag (sf-zone-bg-style) */

        if (document.getElementById(FILTER_ID)) return;

        var cp = document.querySelector('.o_control_panel');
        if (!cp || !cp.parentNode) return;

        var bar = document.createElement('div');
        bar.id = FILTER_ID;
        Object.assign(bar.style, {
            display:        'flex',
            alignItems:     'center',
            justifyContent: 'space-between',
            padding:        '8px 8px',
            margin:         '0',
            background:     '#F9F9F9',
            gap:            '3px',
            boxSizing:      'border-box',
            width:          '100%',
            borderRadius:   '8px 8px 0 0',
        });

        /* Left: Filter By Keyword input */
        var input = document.createElement('input');
        input.className   = 'sf-insp-task-filter-input';
        input.type        = 'text';
        input.placeholder = 'Filter By Keyword';
        Object.assign(input.style, {
            width:        '150px',
            height:       '32px',
            padding:      '0 8px',
            border:       '1px solid #e1e7ee',
            borderRadius: '4px',
            fontSize:     '14px',
            fontFamily:   'Inter, sans-serif',
            color:        '#212529',
            outline:      'none',
            background:   '#ffffff',
            boxSizing:    'border-box',
        });
        input.addEventListener('focus', function () { input.style.borderColor = '#86b7fe'; });
        input.addEventListener('blur',  function () { input.style.borderColor = '#e1e7ee'; });
        input.addEventListener('input', function () {
            filterRows(input.value.toLowerCase());
        });

        /* Right: ⋮ more-options button — matches Simply Fleet top-right dot menu */
        var moreWrap = document.createElement('div');
        moreWrap.className = 'sf-insp-task-more-wrap';
        moreWrap.style.cssText = 'position:relative;';

        var moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.title = 'More options';
        moreBtn.innerHTML = '<i class="fi fi-rr-menu-dots-vertical" style="font-size:14px;display:flex;align-items:center;justify-content:center;width:14px;height:14px;"></i>';
        Object.assign(moreBtn.style, {
            background:    '#ffffff',
            border:        '1px solid #e1e7ee',
            borderRadius:  '4px',
            color:         '#212529',
            fontSize:      '14px',
            padding:       '4px 8px',
            width:         '32px',
            height:        '32px',
            display:       'flex',
            alignItems:    'center',
            justifyContent:'center',
            cursor:        'pointer',
            boxSizing:     'border-box',
        });
        moreBtn.addEventListener('mouseenter', function () { moreBtn.style.background = '#f0f0f0'; });
        moreBtn.addEventListener('mouseleave', function () { moreBtn.style.background = '#ffffff'; });

        var moreDrop = document.createElement('div');
        Object.assign(moreDrop.style, {
            display:      'none',
            position:     'absolute',
            right:        '0',
            top:          'calc(100% + 4px)',
            background:   '#ffffff',
            border:       '1px solid #dee2e6',
            borderRadius: '6px',
            boxShadow:    '0 4px 12px rgba(0,0,0,0.1)',
            zIndex:       '9999',
            minWidth:     '140px',
            overflow:     'hidden',
        });

        var selectAllItem = document.createElement('button');
        selectAllItem.type = 'button';
        selectAllItem.textContent = 'Select All';
        Object.assign(selectAllItem.style, {
            display:    'block',
            width:      '100%',
            padding:    '8px 16px',
            textAlign:  'left',
            background: 'transparent',
            border:     'none',
            cursor:     'pointer',
            fontSize:   '13px',
            color:      '#212529',
            whiteSpace: 'nowrap',
            fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
            transition: 'background 0.1s ease',
        });
        selectAllItem.addEventListener('mouseenter', function () { selectAllItem.style.background = '#f8f9fa'; });
        selectAllItem.addEventListener('mouseleave', function () { selectAllItem.style.background = 'transparent'; });
        selectAllItem.addEventListener('click', function (e) {
            e.stopPropagation();
            moreDrop.style.display = 'none';
            var headerCb = document.querySelector('.o_sf_inspection_tasks_tree thead .o_list_record_selector input');
            if (headerCb) headerCb.click();
        });

        moreDrop.appendChild(selectAllItem);
        moreWrap.appendChild(moreBtn);
        moreWrap.appendChild(moreDrop);

        moreBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            moreDrop.style.display = moreDrop.style.display !== 'none' ? 'none' : 'block';
        });
        document.addEventListener('click', function () { moreDrop.style.display = 'none'; });

        /* Delete Selected — swaps into the same bar in place of the filter
           input/⋮ menu when 1+ rows are checked; created hidden, toggled by
           updateTaskSelectionBar() each process() tick. */
        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'sf-insp-task-delete-btn';
        delBtn.textContent = 'Delete Selected';
        Object.assign(delBtn.style, {
            display:      'none',
            height:       '32px',
            padding:      '0 14px',
            border:       '1px solid #dee2e6',
            borderRadius: '4px',
            background:   '#ffffff',
            color:        '#212529',
            fontSize:     '13px',
            fontFamily:   'Inter, sans-serif',
            cursor:       'pointer',
        });
        delBtn.addEventListener('mouseenter', function () { delBtn.style.background = '#f1f3f5'; });
        delBtn.addEventListener('mouseleave', function () { delBtn.style.background = '#ffffff'; });
        delBtn.addEventListener('click', onDeleteSelectedTasksClick);

        bar.appendChild(delBtn);
        bar.appendChild(input);
        bar.appendChild(moreWrap);
        cp.parentNode.insertBefore(bar, cp.nextSibling);
    }

    /* ── Bulk "Delete Selected" for the Inspection Tasks list ───── */
    function getSelectedTaskRows() {
        /* Rely on the actual checkbox state, not just the
           .o_data_row_selected class — "select all" via the header
           checkbox doesn't reliably add that class to every row. */
        var all = document.querySelectorAll('.o_sf_inspection_tasks_tree tbody tr.o_data_row');
        return Array.prototype.filter.call(all, function (row) {
            if (row.classList.contains('o_data_row_selected')) return true;
            var cb = row.querySelector('td.o_list_record_selector input[type="checkbox"]');
            return !!(cb && cb.checked);
        });
    }

    function updateTaskSelectionBar() {
        var bar = document.getElementById(FILTER_ID);
        if (!bar) return;
        var delBtn   = bar.querySelector('.sf-insp-task-delete-btn');
        var input    = bar.querySelector('.sf-insp-task-filter-input');
        var moreWrap = bar.querySelector('.sf-insp-task-more-wrap');
        if (!delBtn) return;

        var hasSelection = getSelectedTaskRows().length > 0;
        delBtn.style.display   = hasSelection ? 'inline-flex' : 'none';
        if (input)    input.style.display    = hasSelection ? 'none' : '';
        if (moreWrap) moreWrap.style.display = hasSelection ? 'none' : '';

        /* Odoo's own indeterminate handling isn't reliable once the
           checkbox is forced to native rendering (appearance:auto above),
           so set the DOM property ourselves each tick. */
        var headerCb = document.querySelector(
            '.o_sf_inspection_tasks_tree thead th.o_list_record_selector input[type="checkbox"]'
        );
        if (headerCb) {
            var totalRows = document.querySelectorAll('.o_sf_inspection_tasks_tree tbody tr.o_data_row').length;
            var selCount  = getSelectedTaskRows().length;
            headerCb.indeterminate = selCount > 0 && selCount < totalRows;
        }
    }

    /* Reuses the .sf-confirm-* classes already styled in
       sf_inspection_shared.css for the OWL shells, so this classic-list
       dialog matches them exactly without any new CSS. */
    function showSfConfirmDialog(text, onYes) {
        var overlay = document.createElement('div');
        overlay.className = 'sf-confirm-overlay';

        var dialog = document.createElement('div');
        dialog.className = 'sf-confirm-dialog';
        dialog.addEventListener('click', function (e) { e.stopPropagation(); });

        function close() { overlay.remove(); }

        var closeBtn = document.createElement('span');
        closeBtn.className = 'sf-confirm-close';
        closeBtn.innerHTML = '&#10005;';
        closeBtn.addEventListener('click', close);

        var icon = document.createElement('div');
        icon.className = 'sf-confirm-icon';
        icon.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';

        var textEl = document.createElement('div');
        textEl.className = 'sf-confirm-text';
        textEl.textContent = text;

        var actions = document.createElement('div');
        actions.className = 'sf-confirm-actions';

        var noBtn = document.createElement('button');
        noBtn.className = 'sf-confirm-btn-no';
        noBtn.textContent = 'No';
        noBtn.addEventListener('click', close);

        var yesBtn = document.createElement('button');
        yesBtn.className = 'sf-confirm-btn-yes';
        yesBtn.textContent = 'Yes';
        yesBtn.addEventListener('click', function () {
            close();
            onYes();
        });

        actions.appendChild(noBtn);
        actions.appendChild(yesBtn);
        dialog.appendChild(closeBtn);
        dialog.appendChild(icon);
        dialog.appendChild(textEl);
        dialog.appendChild(actions);
        overlay.appendChild(dialog);
        overlay.addEventListener('click', close);
        document.body.appendChild(overlay);
    }

    function onDeleteSelectedTasksClick() {
        var rows = getSelectedTaskRows();
        if (!rows.length) return;

        showSfConfirmDialog('Are you sure you want to delete these records?', function () {
            deleteSelectedTasks();
        });
    }

    /* Odoo 17's row DOM only exposes an internal datapoint key via
       data-id (e.g. "datapoint_11") — NOT the real database id — so
       resolve the real ids via SF_TASK_ID_MAP (name → id, populated by
       loadTaskIdMap) and unlink directly. This avoids proxying through
       Odoo's own "Actions ▾ → Delete" menu, whose native confirmation
       dialog ("Bye-bye, record!") can't be reliably suppressed — the user
       already confirmed via our own styled dialog one step earlier. */
    function deleteSelectedTasks() {
        var rows = getSelectedTaskRows();
        if (!rows.length) return;

        function rpc(model, method, args, kwargs) {
            return fetch('/web/dataset/call_kw', {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({
                    jsonrpc: '2.0', id: Date.now(), method: 'call',
                    params: { model: model, method: method, args: args, kwargs: kwargs || {} },
                }),
            }).then(function (r) { return r.json(); });
        }

        var names = rows.map(function (row) {
            var nameCell = row.querySelector('td.o_data_cell');
            return nameCell ? nameCell.textContent.trim() : '';
        }).filter(Boolean);

        var ids = [];
        var missing = [];
        names.forEach(function (n) {
            if (SF_TASK_ID_MAP[n]) ids.push(SF_TASK_ID_MAP[n]);
            else missing.push(n);
        });

        function finish() {
            if (!ids.length) {
                alert('Record(s) not found. Please refresh and try again.');
                return;
            }
            rpc('simply.fleet.inspection.task', 'unlink', [ids])
              .then(function (res) {
                  if (res.error) {
                      alert('Delete failed: ' + (res.error.data && res.error.data.message || res.error.message || 'Unknown'));
                  } else {
                      window.location.reload();
                  }
              })
              .catch(function (err) { alert('Delete error: ' + err.message); });
        }

        if (!missing.length) { finish(); return; }
        rpc('simply.fleet.inspection.task', 'search_read', [[['name', 'in', missing]]], { fields: ['id'] })
          .then(function (res) {
              (res.result || []).forEach(function (rec) { ids.push(rec.id); });
              finish();
          })
          .catch(finish);
    }

    function filterRows(keyword) {
        var rows = document.querySelectorAll('.o_sf_inspection_tasks_tree .o_data_row');
        rows.forEach(function (row) {
            var text = row.textContent.toLowerCase();
            row.style.display = (!keyword || text.indexOf(keyword) !== -1) ? '' : 'none';
        });
    }

    /* ── Set column widths via <colgroup> ────────────────────── */
    function setColumnWidths() {
        var tables = document.querySelectorAll('.o_sf_inspection_tasks_tree .o_list_table');
        tables.forEach(function (table) {
            /* Force 100 % width inline — overrides any Odoo inline style */
            table.style.setProperty('width',        '100%',  'important');
            table.style.setProperty('min-width',    '100%',  'important');
            table.style.setProperty('table-layout', 'fixed', 'important');

            /* Also stretch every ancestor up to the list renderer */
            var node = table.parentNode;
            while (node && node !== document.body) {
                if (node.classList && (
                    node.classList.contains('o_list_renderer') ||
                    node.classList.contains('o_content')
                )) {
                    node.style.setProperty('width',     '100%',  'important');
                    node.style.setProperty('max-width', 'none',  'important');
                }
                if (node.classList && node.classList.contains('o_list_renderer')) break;
                node = node.parentNode;
            }

            var existing = table.querySelector('colgroup.sf-cols');
            if (existing) existing.parentNode.removeChild(existing);
            var cg = document.createElement('colgroup');
            cg.className = 'sf-cols';
            // checkbox | Inspection Task | Pass/Fail | Info | Photo | actions(⋮)
            ['40px', '30%', '120px', '120px', '120px', '48px'].forEach(function (w) {
                var col = document.createElement('col');
                if (w) col.style.width = w;
                cg.appendChild(col);
            });
            table.insertBefore(cg, table.firstChild);

            /* Shrink table width so scrollbar doesn't overlap last column */
            table.style.setProperty('table-layout', 'fixed', 'important');
            table.style.setProperty('width', '100%', 'important');
            /* Also pad the renderer so scrollbar has room */
            var renderer = table.closest('.o_list_renderer');
            if (renderer) renderer.style.setProperty('padding-right', '0', 'important');

            /* Force white background on list renderer, table, thead, tbody */
            var listRenderer = table.closest('.o_list_renderer');
            if (listRenderer) listRenderer.style.setProperty('background', '#ffffff', 'important');
            table.style.setProperty('background', '#ffffff', 'important');
            var tbody = table.querySelector('tbody');
            if (tbody) tbody.style.setProperty('background', '#ffffff', 'important');
            var thead = table.querySelector('thead');
            if (thead) thead.style.setProperty('background', '#ffffff', 'important');

            /* Remove horizontal line between thead and tbody */
            if (thead) {
                thead.style.setProperty('border-bottom', 'none', 'important');
                thead.style.setProperty('border', 'none', 'important');
            }
            var theadRows = table.querySelectorAll('thead tr');
            var lastTheadRow = theadRows[theadRows.length - 1];
            if (lastTheadRow) {
                lastTheadRow.style.setProperty('border-bottom', 'none', 'important');
                lastTheadRow.querySelectorAll('th').forEach(function(th) {
                    th.style.setProperty('border-bottom', 'none', 'important');
                    th.style.setProperty('border-bottom-width', '0', 'important');
                });
            }
            var tbodyFirstRow = table.querySelector('tbody tr:first-child');
            if (tbodyFirstRow) {
                tbodyFirstRow.style.setProperty('border-top', 'none', 'important');
                tbodyFirstRow.querySelectorAll('td').forEach(function(td) {
                    td.style.setProperty('border-top', 'none', 'important');
                    td.style.setProperty('border-top-width', '0', 'important');
                });
            }

            /* Apply left padding to checkbox + task name columns; right padding to last (3-dot) column */
            var allRows = table.querySelectorAll('thead tr, tbody tr');
            allRows.forEach(function (tr) {
                tr.style.setProperty('background', '#ffffff', 'important');
                var cells = tr.querySelectorAll('th, td');
                cells.forEach(function(cell) {
                    cell.style.setProperty('background', '#ffffff', 'important');
                    cell.style.setProperty('color', '#000000', 'important');
                    /* "Task Attributes" (.o_sf_ta_label) has no nested
                       <span> to shield it the way Pass/Fail/Info/Photo do,
                       so this generic per-tick pass was overwriting its
                       own bold font-weight back down to 547 every time. */
                    cell.style.setProperty('font-weight', cell.classList.contains('o_sf_ta_label') ? '700' : '547', 'important');
                    cell.style.setProperty('font-size', '13px', 'important');
                });
                if (cells[0]) cells[0].style.setProperty('padding-left', '24px', 'important');
                if (cells[1]) {
                    cells[1].style.setProperty('padding-left', '32px', 'important');
                    cells[1].style.setProperty('border-right', '1px solid #efefef', 'important');
                }
                var lastCell = cells[cells.length - 1];
                if (lastCell) {
                    lastCell.style.setProperty('padding-right', '40px', 'important');
                    lastCell.style.setProperty('text-align', 'center', 'important');
                    var lastBtn = lastCell.querySelector('button, .o_dropdown_kanban, .o_kebab, .o_list_record_remove');
                    if (lastBtn) {
                        lastBtn.style.setProperty('margin-right', '40px', 'important');
                        lastBtn.style.setProperty('position', 'relative', 'important');
                        lastBtn.style.setProperty('right', '0', 'important');
                    }
                }
            });
        });
    }

    /* ── Inject "Task Attributes" spanning header ─────────────── */
    function injectTaskAttributesHeader() {
        var tables = document.querySelectorAll('.o_sf_inspection_tasks_tree .o_list_table');
        tables.forEach(function (table) {
            var thead = table.querySelector('thead');
            if (!thead || thead.querySelector('.o_sf_ta_header_row')) return;

            var baseRow = thead.querySelector('tr');
            if (!baseRow) return;

            var ths = Array.from(baseRow.querySelectorAll('th'));
            var pfIdx = -1, photoIdx = -1;

            ths.forEach(function (th, i) {
                var t = th.textContent.trim();
                if (t === 'Pass/Fail') pfIdx = i;
                if (t === 'Photo')     photoIdx = i;
            });

            if (pfIdx < 0 || photoIdx < 0) return;

            var row = document.createElement('tr');
            row.className = 'o_sf_ta_header_row';

            if (pfIdx > 0) {
                var before = document.createElement('th');
                before.colSpan = pfIdx;
                before.className = 'o_sf_ta_empty';
                before.style.setProperty('background', '#ffffff', 'important');
                before.style.setProperty('border-right', '1px solid #efefef', 'important');
                row.appendChild(before);
            }

            var label = document.createElement('th');
            label.colSpan = photoIdx - pfIdx + 1;
            label.className = 'o_sf_ta_label';
            label.textContent = 'Task Attributes';
            label.style.setProperty('background', '#ffffff', 'important');
            label.style.setProperty('font-weight', '700', 'important');
            label.style.setProperty('color', '#1a1a1a', 'important');
            row.appendChild(label);

            var remaining = ths.length - photoIdx - 1;
            if (remaining > 0) {
                var after = document.createElement('th');
                after.colSpan = remaining;
                after.className = 'o_sf_ta_empty';
                after.style.setProperty('background', '#ffffff', 'important');
                row.appendChild(after);
            }

            /* Also force all th in the regular header row to white */
            Array.from(baseRow.querySelectorAll('th')).forEach(function(th) {
                th.style.setProperty('background', '#ffffff', 'important');
            });

            thead.insertBefore(row, baseRow);
        });
    }

    /* ── Style task form fields directly on DOM elements ────────── */
    function styleTaskFormFields() {
        var form = document.querySelector('.o_sf_task_form');
        if (!form) return;

        /* Instructions textarea — same look as Inspection Task Name input */
        var ta = form.querySelector('[name="instructions"] textarea') ||
                 form.querySelector('.o_field_text textarea');
        if (ta) {
            ta.style.setProperty('border',        '1px solid #ced4da', 'important');
            ta.style.setProperty('border-radius', '4px',               'important');
            ta.style.setProperty('padding',       '8px 12px',          'important');
            ta.style.setProperty('font-size',     '14px',              'important');
            ta.style.setProperty('color',         '#212529',           'important');
            ta.style.setProperty('background',    '#ffffff',           'important');
            ta.style.setProperty('box-shadow',    'none',              'important');
            ta.style.setProperty('resize',        'vertical',          'important');
            ta.style.setProperty('min-height',    '30px',              'important');
            ta.style.setProperty('width',         '100%',              'important');
            ta.style.setProperty('max-width',     '100%',              'important');
            ta.style.setProperty('box-sizing',    'border-box',        'important');
            ta.style.setProperty('outline',       'none',              'important');

        }

        /* Blue border on focus via document-level delegation (survives re-renders) */
        if (!document._sfTaskTextareaFocus) {
            document._sfTaskTextareaFocus = true;
            document.addEventListener('focusin', function (e) {
                if (e.target.tagName === 'TEXTAREA' && e.target.closest('.o_sf_task_form')) {
                    e.target.style.setProperty('border', '1px solid #86b7fe', 'important');
                }
            });
            document.addEventListener('focusout', function (e) {
                if (e.target.tagName === 'TEXTAREA' && e.target.closest('.o_sf_task_form')) {
                    e.target.style.setProperty('border', '1px solid #ced4da', 'important');
                }
            });
        }

        /* Fix Instructions label text */
        var instrLabel = form.querySelector('label[for="instructions"]');
        if (instrLabel && !instrLabel.textContent.includes(' the ')) {
            instrLabel.textContent = 'Instructions to the Driver/Inspector';
        }

        /* Consistent font across all task form elements */
        form.style.setProperty('font-family', 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif', 'important');

        /* Sheet's own CSS (inspection_form_styles.css) already sets
           bottom padding; this inline 80px override was what caused the
           big empty gap + scrollbar the user asked to remove. */

        /* Fix chevron on ALL select dropdowns in task form */
        form.querySelectorAll('select').forEach(function (sel) {
            sel.style.setProperty('-webkit-appearance', 'none', 'important');
            sel.style.setProperty('appearance', 'none', 'important');
            sel.style.setProperty('background-image', 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'12\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%236c757d\' stroke-width=\'2.5\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3E%3Cpolyline points=\'6 9 12 15 18 9\'%3E%3C/polyline%3E%3C/svg%3E")', 'important');
            sel.style.setProperty('background-repeat', 'no-repeat', 'important');
            sel.style.setProperty('background-position', 'right 12px center', 'important');
            sel.style.setProperty('background-size', '14px 14px', 'important');
            sel.style.setProperty('background-color', '#ffffff', 'important');
            sel.style.setProperty('border', '1px solid #ced4da', 'important');
            sel.style.setProperty('border-radius', '4px', 'important');
            sel.style.setProperty('padding', '8px 36px 8px 12px', 'important');
            sel.style.setProperty('font-size', '14px', 'important');
            sel.style.setProperty('color', '#212529', 'important');
            sel.style.setProperty('cursor', 'pointer', 'important');
            sel.style.setProperty('outline', 'none', 'important');
            sel.style.setProperty('width', 'auto', 'important');
        });
    }

    /* ── Inject <style> tag for right-panel × button ────────── */
    function injectDeleteBtnCSS() {
        var id = 'sf-del-btn-style';
        if (document.getElementById(id)) return;
        var s = document.createElement('style');
        s.id = id;
        s.textContent = [
            /* Hide the many2one "open record" external link button */
            '.o_sf_insp_template .o_sf_col_right .o_external_button,',
            '.o_sf_insp_template .o_sf_col_right .o_field_many2one_external {',
            '    display: none !important;',
            '}',
            /* Target ONLY the delete action cell button */
            '.o_sf_insp_template .o_sf_col_right .o_list_actions_cell button,',
            '.o_sf_insp_template .o_sf_col_right td.o_list_actions_cell button {',
            '    font-size: 0 !important;',
            '    color: transparent !important;',
            '    background: none !important;',
            '    border: none !important;',
            '    box-shadow: none !important;',
            '    cursor: pointer !important;',
            '    padding: 0 4px !important;',
            '    min-width: 24px !important;',
            '}',
            '.o_sf_insp_template .o_sf_col_right .o_list_actions_cell button * {',
            '    display: none !important;',
            '}',
            '.o_sf_insp_template .o_sf_col_right .o_list_actions_cell button::before {',
            '    content: "×" !important;',
            '    font-size: 20px !important;',
            '    font-family: Arial, sans-serif !important;',
            '    font-weight: 400 !important;',
            '    color: #adb5bd !important;',
            '    display: inline !important;',
            '}',
            '.o_sf_insp_template .o_sf_col_right .o_list_actions_cell button:hover::before {',
            '    color: #dc3545 !important;',
            '}',
        ].join('\n');
        document.head.appendChild(s);
    }

    /* ── Inject <style> tag for checkmark styling ───────────── */
    function injectCheckmarkCSS() {
        var id = 'sf-checkmark-style';
        if (document.getElementById(id)) return;
        var s = document.createElement('style');
        s.id = id;
        s.textContent = [
            /* ── Boolean data cells ONLY (not the row-selector column) ── */
            /* Strip native/Bootstrap checkbox look on Pass/Fail·Info·Photo */
            '.o_sf_inspection_tasks_tree td:not(.o_list_record_selector) input[type="checkbox"],',
            '.o_sf_inspection_tasks_tree td:not(.o_list_record_selector) .form-check-input {',
            '    -webkit-appearance: none !important;',
            '    appearance:         none !important;',
            '    width:              18px !important;',
            '    height:             18px !important;',
            '    margin:             0    !important;',
            '    padding:            0    !important;',
            '    border:             none !important;',
            '    border-radius:      0    !important;',
            '    background-color:   transparent !important;',
            '    background-image:   none !important;',
            '    box-shadow:         none !important;',
            '    outline:            none !important;',
            '    cursor:             default !important;',
            '}',

            /* Checked → grey ✓ matching Simply Fleet rgb(136,136,136) = #4a4a4a */
            '.o_sf_inspection_tasks_tree td:not(.o_list_record_selector) input[type="checkbox"]:checked,',
            '.o_sf_inspection_tasks_tree td:not(.o_list_record_selector) .form-check-input:checked {',
            '    background-image: url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\'%3E%3Cpath fill=\'none\' stroke=\'%23888888\' stroke-width=\'2\' stroke-linecap=\'round\' stroke-linejoin=\'round\' d=\'M20 6L9 17l-5-5\'/%3E%3C/svg%3E") !important;',
            '    background-repeat:   no-repeat   !important;',
            '    background-position: center      !important;',
            '    background-size:     16px 16px   !important;',
            '    background-color:    transparent !important;',
            '}',

            /* Hide labels inside boolean cells only */
            '.o_sf_inspection_tasks_tree td:not(.o_list_record_selector) .o_checkbox label,',
            '.o_sf_inspection_tasks_tree td:not(.o_list_record_selector) .form-check-label {',
            '    display: none !important;',
            '}',

            /* Centre boolean cells */
            '.o_sf_inspection_tasks_tree td:not(.o_list_record_selector) .o_checkbox,',
            '.o_sf_inspection_tasks_tree td:not(.o_list_record_selector) .o_field_boolean {',
            '    display: flex !important;',
            '    justify-content: center !important;',
            '    align-items: center !important;',
            '}',

            /* ── Row-selector column — keep as plain empty square ──
               Includes the thead select-all checkbox too, so it renders
               as a native checkbox (accent-color-able, incl. indeterminate)
               instead of Bootstrap's custom-painted .form-check-input. */
            '.o_sf_inspection_tasks_tree td.o_list_record_selector input[type="checkbox"],',
            '.o_sf_inspection_tasks_tree th.o_list_record_selector input[type="checkbox"] {',
            '    -webkit-appearance: auto !important;',
            '    appearance:         auto !important;',
            '}',
            /* ── Row-selector / select-all tick colour ──
               Must out-specificity the .o-checkbox rule above (which also
               matches this checkbox if Odoo wraps it the same way), so this
               mirrors that selector's full tbody > td path. */
            '.o_sf_inspection_tasks_tree .o_list_record_selector input[type="checkbox"],',
            'html body .o_sf_inspection_tasks_tree .o_list_table tbody td.o_list_record_selector input[type="checkbox"],',
            'html body .o_sf_inspection_tasks_tree .o_list_table tbody td.o_list_record_selector .o-checkbox input[type="checkbox"] {',
            '    accent-color: #1a3a6c !important;',
            '}',
            /* ── Hide the native "N selected" pill in the control panel ── */
            '.o_sf_inspection_tasks_tree .o_list_selection_box {',
            '    display: none !important;',
            '}',

            /* ── Hide ALL column header extras (↑↓ sort, ∨ dropdown, resize) ── */
            '.o_sf_inspection_tasks_tree thead th button,',
            '.o_sf_inspection_tasks_tree thead th .o_resize,',
            '.o_sf_inspection_tasks_tree thead th .o_sort_order,',
            '.o_sf_inspection_tasks_tree thead th .dropdown-toggle,',
            '.o_sf_inspection_tasks_tree thead th .o_optional_columns_dropdown_toggle {',
            '    display:    none !important;',
            '    visibility: hidden !important;',
            '}',
            '.o_sf_inspection_tasks_tree thead th button::after,',
            '.o_sf_inspection_tasks_tree thead th .dropdown-toggle::after {',
            '    display: none !important;',
            '}',

            /* Disable hover on Pass/Fail · Info · Photo headers only */
            '.o_sf_inspection_tasks_tree thead tr:not(.o_sf_ta_header_row) th:nth-child(3),',
            '.o_sf_inspection_tasks_tree thead tr:not(.o_sf_ta_header_row) th:nth-child(4),',
            '.o_sf_inspection_tasks_tree thead tr:not(.o_sf_ta_header_row) th:nth-child(5) {',
            '    pointer-events: none !important;',
            '}',

            /* Allow sort on Inspection Task column (2nd th) */
            '.o_sf_inspection_tasks_tree thead tr:not(.o_sf_ta_header_row) th:nth-child(2) button,',
            '.o_sf_inspection_tasks_tree thead tr:not(.o_sf_ta_header_row) th:nth-child(2) .o_sort_order,',
            '.o_sf_inspection_tasks_tree thead tr:not(.o_sf_ta_header_row) th:nth-child(2) .o_resize {',
            '    display: revert !important;',
            '    visibility: visible !important;',
            '}',

            /* Always show ^ arrow on Inspection Task column header */
            '.o_sf_inspection_tasks_tree thead tr:not(.o_sf_ta_header_row) th:nth-child(2) .o_sort_order {',
            '    display: inline !important;',
            '    opacity: 1 !important;',
            '}',
            '.o_sf_inspection_tasks_tree thead tr:not(.o_sf_ta_header_row) th:nth-child(2) {',
            '    cursor: pointer !important;',
            '}',
        ].join('\n');
        document.head.appendChild(s);
    }

    /* ── Replace checkbox widgets with plain ✓ ticks ────────── */
    function applyCheckmarkStyle() {
        injectCheckmarkCSS();
    }

    /* ── Row action menu — fixed-position ⋮ per row ─────────── */
    var SF_DOT_CLASS = 'sf-row-dot-wrap';
    var SF_TASK_ID_MAP = {};

    var _sfTaskIdMapLoading = false;
    var _sfTaskIdMapLoadedAt = 0;
    function loadTaskIdMap() {
        if (_sfTaskIdMapLoading) return;
        if (Date.now() - _sfTaskIdMapLoadedAt < 15000) return;
        _sfTaskIdMapLoading = true;
        fetch('/web/dataset/call_kw', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
                jsonrpc: '2.0', id: 1, method: 'call',
                params: {
                    model:  'simply.fleet.inspection.task',
                    method: 'search_read',
                    args:   [[]],
                    kwargs: { fields: ['id', 'name'], limit: 2000 },
                },
            }),
        }).then(function(r) { return r.json(); })
          .then(function(res) {
              if (res.result) {
                  SF_TASK_ID_MAP = {};
                  res.result.forEach(function(rec) {
                      SF_TASK_ID_MAP[String(rec.name).trim()] = rec.id;
                  });
              }
          }).catch(function() {})
          .finally(function() {
              _sfTaskIdMapLoading = false;
              _sfTaskIdMapLoadedAt = Date.now();
          });
    }

    function makeRowDotBtn(row, recordId) {
        var wrap = document.createElement('div');
        wrap.className = SF_DOT_CLASS;
        wrap.setAttribute('data-rid', recordId);

        Object.assign(wrap.style, {
            position: 'fixed',
            right:    '56px',
            zIndex:   '9998',
            display:  'none',
        });

        var btn = document.createElement('button');
        btn.className = 'sf-row-btn';
        btn.innerHTML = '&#8942;';
        btn.title     = 'Actions';
        Object.assign(btn.style, {
            background:   'transparent',
            border:       '1px solid #dee2e6',
            borderRadius: '4px',
            cursor:       'pointer',
            fontSize:     '16px',
            color:        '#333333',
            padding:      '2px 7px',
            lineHeight:   '1.4',
            userSelect:   'none',
            display:      'block',
            transition:   'background 0.15s ease, border-color 0.15s ease',
        });
        btn.addEventListener('mouseenter', function () {
            btn.style.background   = '#f1f3f5';
            btn.style.borderColor  = '#adb5bd';
            btn.style.color        = '#343a40';
        });
        btn.addEventListener('mouseleave', function () {
            btn.style.background   = 'transparent';
            btn.style.borderColor  = '#dee2e6';
            btn.style.color        = '#333333';
        });

        var menu = document.createElement('div');
        menu.className = 'sf-row-menu';
        Object.assign(menu.style, {
            display:      'none',
            position:     'absolute',
            right:        '0',
            top:          'calc(100% + 4px)',
            background:   '#fff',
            border:       '1px solid #dee2e6',
            borderRadius: '4px',
            boxShadow:    '0 4px 12px rgba(0,0,0,.15)',
            zIndex:       '10000',
            minWidth:     '110px',
            overflow:     'hidden',
        });

        [
            { label: 'Edit',   color: '#333333' },
            { label: 'Delete', color: '#dc3545' },
        ].forEach(function (it) {
            var item = document.createElement('div');
            item.textContent = it.label;
            Object.assign(item.style, {
                padding:    '8px 14px',
                cursor:     'pointer',
                fontSize:   '13px',
                color:      it.color,
                fontFamily: 'Inter, sans-serif',
                whiteSpace: 'nowrap',
            });
            item.addEventListener('mouseenter', function () { item.style.background = '#f8f9fa'; });
            item.addEventListener('mouseleave', function () { item.style.background = ''; });
            item.addEventListener('click', function (e) {
                e.stopPropagation();
                menu.style.display = 'none';
                if (it.label === 'Edit') {
                    var nameCell = row.querySelector('td.o_data_cell');
                    if (nameCell) {
                        /* Bypass the capture-phase blocker (rows should
                           only open via this Edit action, not by clicking
                           the row directly) just for this one synthetic
                           click. */
                        window._sfAllowRowOpen = true;
                        nameCell.click();
                        window._sfAllowRowOpen = false;
                    }
                } else {
                    /* Custom confirmation popup */
                    var overlay = document.createElement('div');
                    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.4);z-index:99999;display:flex;align-items:center;justify-content:center;';
                    var modal = document.createElement('div');
                    modal.style.cssText = 'background:#fff;border-radius:8px;padding:28px 24px 20px;max-width:340px;width:90%;box-shadow:0 8px 32px rgba(0,0,0,0.18);position:relative;font-family:Inter,sans-serif;';
                    var closeBtn2 = document.createElement('button');
                    closeBtn2.innerHTML = '&times;';
                    closeBtn2.style.cssText = 'position:absolute;top:10px;right:14px;background:none;border:none;font-size:18px;cursor:pointer;color:#666;line-height:1;';
                    var icon2 = document.createElement('div');
                    icon2.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#4a90e2" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
                    icon2.style.cssText = 'margin-bottom:12px;';
                    var msg2 = document.createElement('p');
                    msg2.textContent = 'Are you sure you want to delete this record?';
                    msg2.style.cssText = 'font-size:14px;color:#333;line-height:1.5;margin:0 0 20px;';
                    var btnRow2 = document.createElement('div');
                    btnRow2.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;';
                    var noBtn2 = document.createElement('button');
                    noBtn2.textContent = 'No';
                    noBtn2.style.cssText = 'padding:8px 22px;border:1px solid #dee2e6;border-radius:4px;background:#fff;font-size:14px;cursor:pointer;font-family:Inter,sans-serif;color:#333;';
                    var yesBtn2 = document.createElement('button');
                    yesBtn2.textContent = 'Yes';
                    yesBtn2.style.cssText = 'padding:8px 22px;border:none;border-radius:4px;background:#205375;color:#fff;font-size:14px;cursor:pointer;font-family:Inter,sans-serif;';
                    function closeModal2() { document.body.removeChild(overlay); }
                    closeBtn2.addEventListener('click', closeModal2);
                    noBtn2.addEventListener('click', closeModal2);
                    yesBtn2.addEventListener('click', function () {
                        closeModal2();
                        /* Direct RPC delete — no Odoo UI interaction */
                        var nameCell = row.querySelector('td.o_data_cell');
                        var rowName = nameCell ? nameCell.textContent.trim() : '';
                        var numId = SF_TASK_ID_MAP[rowName];
                        if (!numId) {
                            alert('Record not found in cache. Please refresh and try again.');
                            return;
                        }
                        fetch('/web/dataset/call_kw', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            credentials: 'same-origin',
                            body: JSON.stringify({
                                jsonrpc: '2.0', id: Date.now(), method: 'call',
                                params: {
                                    model:  'simply.fleet.inspection.task',
                                    method: 'unlink',
                                    args:   [[numId]],
                                    kwargs: {},
                                },
                            }),
                        }).then(function(r) { return r.json(); })
                          .then(function(res) {
                              if (res.error) {
                                  alert('Delete failed: ' + (res.error.data && res.error.data.message || res.error.message || 'Unknown'));
                              } else {
                                  window.location.reload();
                              }
                          })
                          .catch(function(err) { alert('Delete error: ' + err.message); });
                    });
                    btnRow2.appendChild(noBtn2);
                    btnRow2.appendChild(yesBtn2);
                    modal.appendChild(closeBtn2);
                    modal.appendChild(icon2);
                    modal.appendChild(msg2);
                    modal.appendChild(btnRow2);
                    overlay.appendChild(modal);
                    document.body.appendChild(overlay);
                }
            });
            menu.appendChild(item);
        });

        btn.addEventListener('click', function (e) {
            e.stopPropagation();
            var wasOpen = menu.style.display !== 'none';
            var willOpen = !wasOpen;
            document.querySelectorAll('.sf-row-menu').forEach(function (m) {
                m.style.display = 'none';
            });
            menu.style.display = willOpen ? 'block' : 'none';
            if (willOpen) {
                /* Flip upward when there isn't room below (e.g. the
                   list's last row), so "Delete" doesn't get clipped past
                   the visible area. */
                var btnRect = btn.getBoundingClientRect();
                var spaceBelow = window.innerHeight - btnRect.bottom;
                if (spaceBelow < 100) {
                    menu.style.top = 'auto';
                    menu.style.bottom = 'calc(100% + 4px)';
                } else {
                    menu.style.top = 'calc(100% + 4px)';
                    menu.style.bottom = 'auto';
                }
            }
            /* Each row's ⋮ button is a separately fixed-positioned floating
               dot, so an open dropdown can visually overlap other rows'
               buttons. Instead of hiding them, just boost this row's own
               wrap to the very front so it (and its menu) always draws
               above every other row's dot, regardless of DOM order. */
            document.querySelectorAll('.' + SF_DOT_CLASS).forEach(function (w) {
                w.style.zIndex = (w === wrap && willOpen) ? '100000' : '9998';
            });
        });

        wrap.appendChild(btn);
        wrap.appendChild(menu);
        document.body.appendChild(wrap);
        return wrap;
    }

    function syncRowDotPositions() {
        var inView = document.querySelector('.o_sf_inspection_tasks_tree');

        /* Remove all buttons when not on this view */
        if (!inView) {
            document.querySelectorAll('.' + SF_DOT_CLASS).forEach(function (w) { w.remove(); });
            return;
        }

        var rows = document.querySelectorAll('.o_sf_inspection_tasks_tree .o_data_row');

        /* Remove orphaned buttons (rows no longer in DOM) */
        document.querySelectorAll('.' + SF_DOT_CLASS).forEach(function (w) {
            var id  = w.getAttribute('data-rid');
            var row = document.querySelector(
                '.o_sf_inspection_tasks_tree .o_data_row[data-id="' + id + '"]'
            );
            if (!row) w.remove();
        });

        /* Clip boundary — top: bottom of thead (header row), bottom: bottom of list renderer */
        var thead = document.querySelector('.o_sf_inspection_tasks_tree .o_list_table thead');
        var clipBottom = document.querySelector('.o_sf_inspection_tasks_tree .o_list_renderer') ||
                         document.querySelector('.o_sf_inspection_tasks_tree .o_content');
        var clip = null;
        if (thead && clipBottom) {
            var theadRect = thead.getBoundingClientRect();
            var bottomRect = clipBottom.getBoundingClientRect();
            clip = { top: theadRect.bottom, bottom: bottomRect.bottom };
        }

        rows.forEach(function (row) {
            var recordId = row.getAttribute('data-id');
            if (!recordId) return;

            var rect = row.getBoundingClientRect();
            if (!rect.height) return;

            var wrap = document.querySelector('.' + SF_DOT_CLASS + '[data-rid="' + recordId + '"]');
            if (!wrap) wrap = makeRowDotBtn(row, recordId);

            var rowMid = rect.top + rect.height / 2;
            if (clip && (rowMid < clip.top || rowMid > clip.bottom)) {
                wrap.style.display = 'none';
                return;
            }

            var btnH = 24;
            wrap.style.top     = Math.round(rect.top + (rect.height - btnH) / 2) + 'px';
            wrap.style.display = 'flex';
            wrap.style.alignItems = 'center';
        });
    }

    /* rAF loop — repositions dots every frame while on the inspection tasks page */
    var _sfDotRafActive = false;
    function _sfStartDotRaf() {
        if (_sfDotRafActive) return;
        _sfDotRafActive = true;
        (function loop() {
            if (!document.querySelector('.o_sf_inspection_tasks_tree')) {
                _sfDotRafActive = false;
                return;
            }
            syncRowDotPositions();
            requestAnimationFrame(loop);
        })();
    }

    function setupRowActions() {
        /* Register global close-on-outside-click once */
        if (!document._sfRowActionsReady) {
            document._sfRowActionsReady = true;
            document.addEventListener('click', function () {
                document.querySelectorAll('.sf-row-menu, .sf-tmpl-menu, .sf-sched-menu').forEach(function (m) {
                    m.style.display = 'none';
                });
                document.querySelectorAll('.' + SF_DOT_CLASS).forEach(function (w) {
                    w.style.zIndex = '9998';
                });
                document.querySelectorAll('.' + SF_TMPL_DOT).forEach(function (w) {
                    w.style.zIndex = '9998';
                });
                closeScheduleMenuBackdrop();
            });
        }
        /* Rows must only open via the ⋮ → Edit action, not by clicking
           anywhere on the row itself (Odoo's native list behaviour).
           Intercept in the capture phase, before OWL's own delegated
           click handler on .o_data_cell gets a chance to open the record.
           Only lists whose own "Edit" menu item sets
           window._sfAllowRowOpen (Tasks, Templates, Schedules) are listed
           here — adding a tree here without that bypass in its Edit
           handler would break Edit for that list entirely. */
        if (!document._sfBlockRowOpenReady) {
            document._sfBlockRowOpenReady = true;
            document.addEventListener('click', function (e) {
                var cell = e.target.closest(
                    '.o_sf_inspection_tasks_tree td.o_data_cell, ' +
                    '.o_sf_insp_template_tree td.o_data_cell, ' +
                    '.o_sf_insp_schedule_tree td.o_data_cell'
                );
                if (cell && !window._sfAllowRowOpen) {
                    /* This runs in the capture phase, so stopPropagation()
                       here would otherwise also block the bubble-phase
                       "close menus on outside click" listener registered
                       above — leaving an open ⋮ menu stuck open when the
                       user clicks anywhere else on the list. Close menus
                       here first. */
                    document.querySelectorAll('.sf-row-menu, .sf-tmpl-menu, .sf-sched-menu').forEach(function (m) {
                        m.style.display = 'none';
                    });
                    e.stopPropagation();
                    e.preventDefault();
                }
            }, true);
        }
        loadTaskIdMap();
        syncRowDotPositions();
        _sfStartDotRaf();
    }

    /* ── Simply Fleet-style bottom pagination bar ───────────── */
    var SF_PGBAR_ID = 'sf-insp-task-pgbar';

    function _buildPaginationBar(barId, treeSelector) {
        var tree = document.querySelector(treeSelector);

        if (!tree) {
            var old = document.getElementById(barId);
            if (old) old.parentNode.removeChild(old);
            return;
        }

        /* Force remove stale bar from old code versions */
        var stale = document.getElementById(barId);
        if (stale && stale._sfBuilt !== 2) { stale.parentNode.removeChild(stale); }

        var pager      = document.querySelector('.o_control_panel .o_pager');
        var prevBtn    = pager ? pager.querySelector('.o_pager_previous') : null;
        var nextBtn    = pager ? pager.querySelector('.o_pager_next')     : null;
        var counterEl  = pager ? pager.querySelector('.o_pager_counter, .o_pager_value') : null;
        var counterText = counterEl ? counterEl.textContent.trim() : '';

        var total = 0, from = 1, to = 10;
        var m = counterText.match(/(\d+)[-–]?(\d*)\s*[\/of]+\s*(\d+)/i);
        if (m) {
            from  = parseInt(m[1], 10) || 1;
            to    = parseInt(m[2], 10) || parseInt(m[1], 10) || 10;
            total = parseInt(m[3], 10) || 0;
        }
        var pageSize    = to - from + 1 || 10;
        var currentPage = total ? Math.ceil(from / pageSize) : 1;
        var totalPages  = total ? Math.ceil(total / pageSize) : 1;

        var bar = document.getElementById(barId);
        if (!bar) {
            bar = document.createElement('div');
            bar.id = barId; bar._sfBuilt = 2;
            bar.style.cssText = 'display:flex;align-items:center;gap:8px;padding:4px 12px;background:#ffffff;border:none;font-size:11px;font-family:Inter,sans-serif;color:#495057;position:sticky;bottom:0;z-index:10;';

            var btnGrp = document.createElement('div');
            btnGrp.style.cssText = 'display:flex;align-items:center;gap:4px;';
            bar.appendChild(btnGrp);

            var btnStyle = 'min-width:22px;height:22px;padding:0 4px;border:1px solid #dee2e6;border-radius:4px;background:#fff;cursor:pointer;font-size:11px;color:#495057;font-family:Inter,sans-serif;';

            var bFirst = document.createElement('button'); bFirst.type='button'; bFirst.innerHTML='&#171;'; bFirst.style.cssText=btnStyle;
            var bPrev  = document.createElement('button'); bPrev.type='button';  bPrev.innerHTML='&#8249;'; bPrev.style.cssText=btnStyle;
            var bPage  = document.createElement('button'); bPage.type='button';  bPage.textContent='1';    bPage.style.cssText=btnStyle+'background:#1a3a6c;color:#fff;border-color:#1a3a6c;cursor:default;';
            var bNext  = document.createElement('button'); bNext.type='button';  bNext.innerHTML='&#8250;'; bNext.style.cssText=btnStyle;
            var bLast  = document.createElement('button'); bLast.type='button';  bLast.innerHTML='&#187;'; bLast.style.cssText=btnStyle;

            bFirst.addEventListener('click', function(){ for(var i=0;i<100;i++){ if(prevBtn) prevBtn.click(); else break; } });
            bPrev.addEventListener('click',  function(){ if(prevBtn) prevBtn.click(); });
            bNext.addEventListener('click',  function(){ if(nextBtn) nextBtn.click(); });
            bLast.addEventListener('click',  function(){ for(var i=0;i<100;i++){ if(nextBtn) nextBtn.click(); else break; } });

            [bFirst,bPrev,bPage,bNext,bLast].forEach(function(b){ btnGrp.appendChild(b); });
            bar._bPage = bPage; bar._bPrev = bPrev; bar._bNext = bNext; bar._bFirst = bFirst; bar._bLast = bLast;

            var info = document.createElement('div');
            info.id = barId + '-info';
            info.style.cssText = 'font-size:12px;color:#333;white-space:nowrap;';
            bar.appendChild(info);

            var sel = document.createElement('select');
            sel.style.cssText = 'width:88px;padding:3px 20px 3px 6px;border:1px solid #ced4da;border-radius:4px;font-size:12px;color:#495057;background:#fff;cursor:pointer;-webkit-appearance:none;appearance:none;background-image:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'10\' height=\'10\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%236c757d\' stroke-width=\'2.5\'%3E%3Cpolyline points=\'6 9 12 15 18 9\'%3E%3C/polyline%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 6px center;background-size:10px;outline:none;';
            [10,25,50,100].forEach(function(n){
                var o = document.createElement('option');
                o.value=String(n); o.textContent='Show '+n;
                if(n===pageSize) o.selected=true;
                sel.appendChild(o);
            });
            sel.addEventListener('change', function(){
                var li = pager ? pager.querySelector('input') : null;
                if(li){ li.value=sel.value; li.dispatchEvent(new Event('change',{bubbles:true})); }
            });
            bar.appendChild(sel);

            var content = tree.querySelector('.o_content') || tree.closest('.o_view_controller') || tree.parentNode;
            if(content && content.parentNode) content.parentNode.insertBefore(bar, content.nextSibling);
        }

        if(bar._bPage) bar._bPage.textContent = currentPage;
        if(bar._bPrev)  bar._bPrev.style.opacity  = currentPage <= 1 ? '0.4' : '1';
        if(bar._bFirst) bar._bFirst.style.opacity = currentPage <= 1 ? '0.4' : '1';
        if(bar._bNext)  bar._bNext.style.opacity  = currentPage >= totalPages ? '0.4' : '1';
        if(bar._bLast)  bar._bLast.style.opacity  = currentPage >= totalPages ? '0.4' : '1';

        var infoEl = document.getElementById(barId + '-info');
        if(infoEl) infoEl.textContent = total > 0 ? 'Showing ' + from + ' to ' + Math.min(to,total) + ' of ' + total : '';

        /* Always enforce select width and button sizes */
        var selEl = bar.querySelector('select');
        if(selEl){ selEl.style.width='88px'; selEl.style.fontSize='11px'; selEl.style.padding='2px 18px 2px 6px'; }
        bar.querySelectorAll('button').forEach(function(b){ b.style.minWidth='22px'; b.style.height='22px'; b.style.fontSize='11px'; });
    }

    function syncBottomPagination() {
        _buildPaginationBar(SF_PGBAR_ID, '.o_sf_inspection_tasks_tree');
    }

    function syncTemplatePagination() {
        _buildPaginationBar('sf-tmpl-pgbar', '.o_sf_insp_template_tree');
    }

    function syncSchedulePagination() {
        _buildPaginationBar('sf-sched-pgbar', '.o_sf_insp_schedule_tree');
    }

    /* Navigate back to the list from a form-header Save/Cancel button.
       Neither window.history.back() nor clicking a breadcrumb link proved
       reliable here, so rebuild the list URL directly from the current
       hash params (same technique already used by the "Create a new
       Inspection Task" link elsewhere in this file) and assign it — Odoo's
       web client reacts to hash changes regardless of DOM/history state. */
    function _sfFormHeaderGoBack() {
        var hashStr = window.location.hash.replace(/^#/, '');
        var params  = {};
        hashStr.split('&').forEach(function (p) {
            var idx = p.indexOf('=');
            if (idx > -1) params[p.substring(0, idx)] = p.substring(idx + 1);
        });
        delete params.id;
        params.view_type = 'list';
        var newHash = Object.keys(params).map(function (k) {
            return k + '=' + params[k];
        }).join('&');
        window.location.href = window.location.pathname + '#' + newHash;
        window.location.reload();
    }

    /* ── Shared: build a custom Save/Cancel header ───────────── */
    function buildFormHeader(id, title, formViewSel) {
        var form = document.querySelector(formViewSel);

        if (!form) {
            var old = document.getElementById(id);
            if (old) old.parentNode.removeChild(old);
            return;
        }

        /* Move Odoo control panel off-screen (not display:none — hidden CP breaks click() in OWL) */
        var cp = document.querySelector('.o_control_panel');
        if (cp) {
            cp.style.setProperty('position', 'fixed', 'important');
            cp.style.setProperty('top', '-9999px', 'important');
            cp.style.setProperty('left', '-9999px', 'important');
            cp.style.setProperty('visibility', 'hidden', 'important');
        }

        /* Hide global Discard proxy button */
        var discard = document.getElementById('sf-global-discard-btn');
        if (discard) discard.style.setProperty('display', 'none', 'important');

        /* The OWL component root — we insert BEFORE it, not inside it */
        var formView = form.classList.contains('o_form_view') ? form : form.closest('.o_form_view');
        if (!formView || !formView.parentNode) return;

        var hdr = document.getElementById(id);
        if (!hdr) {
            hdr = document.createElement('div');
            hdr.id = id;
            Object.assign(hdr.style, {
                display:        'flex',
                alignItems:     'center',
                justifyContent: 'space-between',
                padding:        '0 24px',
                background:     'transparent',
                boxSizing:      'border-box',
                height:         '52px',
                position:       'fixed',
                zIndex:         '50',
            });

            var titleEl = document.createElement('span');
            titleEl.className = 'sf-form-hdr-title';
            titleEl.style.cssText = 'font-size:18px;font-weight:700;color:#000000;font-family:Inter,sans-serif;';

            var btnsWrap = document.createElement('div');
            btnsWrap.style.cssText = 'display:flex;gap:8px;';

            var saveBtn = document.createElement('button');
            saveBtn.textContent = 'Save';
            saveBtn.style.cssText = 'background:#1a3a52;color:#fff;border:none;border-radius:4px;padding:7px 22px;font-size:14px;font-weight:500;cursor:pointer;font-family:Inter,sans-serif;';
            saveBtn.addEventListener('mouseenter', function () { saveBtn.style.background = '#122b3e'; });
            saveBtn.addEventListener('mouseleave', function () { saveBtn.style.background = '#1a3a52'; });
            saveBtn.addEventListener('click', function () {
                if (saveBtn.disabled) return;

                var realSave = document.querySelector('.o_form_button_save') ||
                               document.querySelector('button[name="save_manually"]');
                if (realSave) {
                    realSave.click();
                } else {
                    /* No save button rendered (record not dirty) — still try
                       the keyboard shortcut in case Odoo's own dirty-check
                       missed something, then fall through to navigate. */
                    document.dispatchEvent(new KeyboardEvent('keydown', {
                        key: 's', code: 'KeyS', ctrlKey: true, bubbles: true, cancelable: true
                    }));
                }

                /* Odoo's save is an async RPC. A previous version of this
                   navigated away (via a hard window.location.reload()) after
                   a blind, fixed 800ms guess. If the save RPC hadn't
                   actually finished landing by then — plausible on any
                   slow connection/server, not just this dev box — the
                   reload fired while Odoo still considered the record
                   dirty, which triggers ITS OWN save-before-unload safety
                   net, creating a second, duplicate record from the one
                   Save click. Disable the button and poll for the real
                   save button to disappear (Odoo's own signal that the
                   record went from dirty to clean/saved) before
                   navigating, instead of guessing a fixed delay. */
                saveBtn.disabled = true;
                saveBtn.style.opacity = '0.6';
                saveBtn.style.cursor = 'default';

                var elapsed = 0;
                var pollInterval = 150;
                var maxWait = 10000;
                var poll = setInterval(function () {
                    elapsed += pollInterval;
                    var stillSaving = document.querySelector('.o_form_button_save') ||
                                       document.querySelector('button[name="save_manually"]');
                    if (!stillSaving || elapsed >= maxWait) {
                        clearInterval(poll);
                        _sfFormHeaderGoBack();
                    }
                }, pollInterval);
            });

            var cancelBtn = document.createElement('button');
            cancelBtn.textContent = 'Cancel';
            cancelBtn.style.cssText = 'background:#fff;color:#212529;border:1px solid #ced4da;border-radius:4px;padding:7px 22px;font-size:14px;font-weight:500;cursor:pointer;font-family:Inter,sans-serif;';
            cancelBtn.addEventListener('mouseenter', function () { cancelBtn.style.background = '#f1f3f5'; });
            cancelBtn.addEventListener('mouseleave', function () { cancelBtn.style.background = '#fff'; });
            cancelBtn.addEventListener('click', function () {
                if (cancelBtn.disabled) return;

                /* Build the absolute "back to list" URL NOW, synchronously,
                   before Discard runs — not a relative "go back one step"
                   (breadcrumb click / history.back()), which turned out
                   fragile: for a brand-new record Odoo's own Discard can
                   navigate away on its own, and for an EXISTING record
                   Discard reverts the fields but leaves the form open, so
                   guessing which case applies (and guessing breadcrumb DOM
                   selectors) kept breaking one or the other. An absolute
                   target hash is safe to apply either way — if Odoo
                   already navigated elsewhere on its own, this just
                   overrides that with the correct destination instead of
                   risking going back too far or not at all. */
                var hashStr = window.location.hash.replace(/^#/, '');
                var params  = {};
                hashStr.split('&').forEach(function (p) {
                    var idx = p.indexOf('=');
                    if (idx > -1) params[p.substring(0, idx)] = p.substring(idx + 1);
                });
                delete params.id;
                params.view_type = 'list';
                var targetHash = Object.keys(params).map(function (k) {
                    return k + '=' + params[k];
                }).join('&');

                function goToList() {
                    window.location.href = window.location.pathname + '#' + targetHash;
                    window.location.reload();
                }

                var realDiscard = document.querySelector('.o_form_button_cancel');
                if (!realDiscard) {
                    goToList();
                    return;
                }

                /* Discard is an async operation too. Reloading right after
                   clicking it (the previous behavior here) could fire
                   before Odoo actually finished discarding — and Odoo's
                   own "save before unload" safety net (see the Save
                   button's handler above) would then save the still-dirty
                   record instead of discarding it, silently creating a
                   record the user meant to cancel. Poll for the native
                   Discard button to disappear (record went from dirty to
                   clean) before navigating, same as Save does. */
                cancelBtn.disabled = true;
                cancelBtn.style.opacity = '0.6';
                cancelBtn.style.cursor = 'default';
                realDiscard.click();

                var elapsed = 0;
                var pollInterval = 150;
                var maxWait = 10000;
                var poll = setInterval(function () {
                    elapsed += pollInterval;
                    var stillDirty = document.querySelector('.o_form_button_cancel');
                    if (!stillDirty || elapsed >= maxWait) {
                        clearInterval(poll);
                        goToList();
                    }
                }, pollInterval);
            });

            btnsWrap.appendChild(saveBtn);
            btnsWrap.appendChild(cancelBtn);
            hdr.appendChild(titleEl);
            hdr.appendChild(btnsWrap);

            /* Append to body — same pattern as all other fixed-position UI elements */
            document.body.appendChild(hdr);
        }

        /* Every call: re-align header to current .o_form_sheet position (fixed coords) */
        var sheet = form.querySelector('.o_form_sheet');
        if (sheet) {
            var sr   = sheet.getBoundingClientRect();
            var hdrH = 52;

            /* sr.top tracks the sheet's position inside its scrollable
               container, so scrolling the form down would otherwise drag
               this position:fixed header up and under the navbar. Clamp
               it to the navbar's own bottom edge so it settles there
               instead of sliding past it. */
            var navbar = document.querySelector('.o_main_navbar');
            var minTop = navbar ? Math.round(navbar.getBoundingClientRect().bottom) : 0;

            hdr.style.top   = Math.max(Math.round(sr.top), minTop) + 'px';
            hdr.style.left  = Math.round(sr.left) + 'px';
            hdr.style.width = Math.round(sr.width) + 'px';

            /* Push sheet content down so it starts below our header overlay */
            sheet.style.setProperty('padding-top', hdrH + 'px', 'important');
        }

        /* Update title dynamically */
        var activeCrumb = document.querySelector('.o_breadcrumb .active, .o_breadcrumb .o_last_breadcrumb_item');
        var crumbText = activeCrumb ? activeCrumb.textContent.trim() : '';
        var t = hdr.querySelector('.sf-form-hdr-title');
        if (t) t.textContent = title(crumbText);
    }

    /* ── Task Form: "at least one action" client-side check ─────
       Mirrors Odoo's own inline "This is required" style for the name
       field, but for the has_pass_fail/has_info/has_photo group — which
       Odoo has no native per-field way to express since it's a
       multi-field rule. The real enforcement is the server-side
       @api.constrains in inspection.py; this just gives instant inline
       feedback instead of a server round-trip + generic error dialog. */
    /* Position a floating error message so it scrolls NATURALLY with the
       form instead of chasing a position:fixed element with a scroll
       listener (that always lags a frame behind real scrolling, which is
       what caused the visible shaking/misplacement). The message is
       reparented into whichever ancestor is ACTUALLY the one scrolling
       (this form has two nested overflow:auto wrappers — .o_content and
       .o_form_renderer — and assuming it's always .o_content picked the
       wrong one for the name field, leaving that message stuck in place
       while the other tracked correctly) as position:absolute, relative
       to that container's own box — once positioned, the browser scrolls
       it along with everything else natively, no JS re-sync needed.
       Still never touches OWL's own field-level tree. */
    function _sfFindScrollAncestor(el) {
        var node = el.parentElement;
        while (node && node !== document.body) {
            var cs = getComputedStyle(node);
            if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
                return node;
            }
            node = node.parentElement;
        }
        return document.body;
    }

    function _sfPositionFloatingMsg(msg, targetEl) {
        var container = _sfFindScrollAncestor(targetEl);
        if (getComputedStyle(container).position === 'static') {
            container.style.position = 'relative';
        }
        if (msg.parentElement !== container) {
            container.appendChild(msg);
        }
        var cRect = container.getBoundingClientRect();
        var tRect = targetEl.getBoundingClientRect();
        msg.style.position = 'absolute';
        msg.style.top  = Math.round(tRect.bottom - cRect.top + container.scrollTop + 4) + 'px';
        msg.style.left = Math.round(tRect.left - cRect.left) + 'px';
    }

    function _sfGetActionRequiredMsgEl() {
        var msg = document.getElementById('sf-task-action-required-msg');
        if (!msg) {
            msg = document.createElement('div');
            msg.id = 'sf-task-action-required-msg';
            msg.textContent = 'Atleast one action is required.';
            msg.style.cssText = 'position:absolute; display:none; color:#dc3545; font-size:12px; z-index:5;';
            document.body.appendChild(msg);
        }
        return msg;
    }

    function _sfGetTaskPanels(form) {
        /* Tag panels with a stable marker on first lookup — identifying
           them afterwards by a literal style-attribute substring breaks
           the moment we mutate that same element's style (the browser
           rewrites the whole attribute string, sometimes reformatting
           colours, so the substring stops matching and "last panel"
           silently resolves to the wrong element). */
        var tagged = form.querySelectorAll('[data-sf-task-panel]');
        if (tagged.length) return Array.prototype.slice.call(tagged);
        var panels = form.querySelectorAll('.o_form_sheet > div[style*="border-right: 1px solid #ebeef3"]');
        panels.forEach(function (p, i) { p.setAttribute('data-sf-task-panel', i); });
        return Array.prototype.slice.call(panels);
    }

    function _sfCheckAtLeastOneAction(form) {
        var checkboxes = form.querySelectorAll('.o_form_sheet input[type="checkbox"].form-check-input');
        var anyChecked = Array.prototype.some.call(checkboxes, function (cb) { return cb.checked; });
        var msg = _sfGetActionRequiredMsgEl();
        var panels = _sfGetTaskPanels(form);
        var lastPanel = panels[panels.length - 1];

        if (anyChecked) {
            msg.style.display = 'none';
            /* Release the reserved space below (see else-branch) now that
               the message is hidden again. */
            if (lastPanel) lastPanel.style.removeProperty('margin-bottom');
            return true;
        }

        if (lastPanel) {
            /* The message is an absolute-positioned overlay, so it doesn't
               push the following field (Instructions) down on its own —
               reserve real space for it here, otherwise it overlaps that
               label. */
            lastPanel.style.setProperty('margin-bottom', '22px', 'important');
            _sfPositionFloatingMsg(msg, lastPanel);
            msg.style.display = 'block';
        }
        return false;
    }

    /* Odoo only toggles a CSS class (o_field_invalid, which just recolors
       the label) for the name field in this custom form arch — it never
       renders any actual "This is required" text here, unlike a standard
       Odoo form group. So this needs to be built the same way as the
       action-required message above: a detached floating element, never
       inserted into OWL's own managed tree. */
    function _sfGetNameRequiredMsgEl() {
        var msg = document.getElementById('sf-task-name-required-msg');
        if (!msg) {
            msg = document.createElement('div');
            msg.id = 'sf-task-name-required-msg';
            msg.textContent = 'This is required.';
            msg.style.cssText = 'position:absolute; display:none; color:#dc3545; font-size:12px; z-index:5;';
            document.body.appendChild(msg);
        }
        return msg;
    }

    function _sfCheckNameRequired(form) {
        var nameInput = form.querySelector('.oe_title input[type="text"]');
        var titleEl = form.querySelector('.oe_title');
        var msg = _sfGetNameRequiredMsgEl();
        var filled = !!(nameInput && nameInput.value.trim());

        if (filled) {
            msg.style.display = 'none';
            if (titleEl) titleEl.style.removeProperty('margin-bottom');
            return true;
        }

        if (nameInput) {
            /* Reserve space below the title so the message doesn't overlap
               the "Actions that..." heading right after it. */
            if (titleEl) titleEl.style.setProperty('margin-bottom', '20px', 'important');
            _sfPositionFloatingMsg(msg, nameInput);
            msg.style.display = 'block';
        }
        return false;
    }

    document.addEventListener('input', function (e) {
        if (e.target.matches &&
            e.target.matches('.oe_title input[type="text"]') &&
            e.target.closest('.o_sf_task_form')) {
            _sfCheckNameRequired(e.target.closest('.o_sf_task_form'));
        }
    });

    document.addEventListener('change', function (e) {
        if (e.target.matches &&
            e.target.matches('input[type="checkbox"].form-check-input') &&
            e.target.closest('.o_sf_task_form')) {
            _sfCheckAtLeastOneAction(e.target.closest('.o_sf_task_form'));
        }
    });

    /* ── Task Form — delegate clicks once on document ── */
    (function _wireTaskFormDelegation() {
        function _goBackToList() {
            /* Try breadcrumb back link first (Odoo SPA navigation) */
            var back = document.querySelector('.o_breadcrumb .o_back_button') ||
                       document.querySelector('.o_breadcrumb li:not(.active) a') ||
                       document.querySelector('.o_breadcrumb .o_breadcrumb_item:not(.active) a');
            if (back) { back.click(); return; }
            window.history.back();
        }

        document.addEventListener('click', function (e) {
            if (e.target.closest('.o_sf_hdr_save_btn')) {
                /* The Add Inspection form (.o_sf_insp_form) has its own
                   dedicated Save handler (_sfWireInspSubFormButtons) with
                   the incomplete-tasks confirmation and Asset/Odometer
                   validation gating — this generic delegate must not also
                   act on the same click there, or it races that handler
                   and can click the real Save button directly, bypassing
                   every one of those checks. */
                if (document.querySelector('.o_sf_insp_form')) return;

                var taskForm = document.querySelector('.o_sf_task_form');
                /* Always run this — independent of Odoo's own required-field
                   check below, so both the name field's "This is required"
                   and our own action-group message can show at the same
                   time when both are invalid. Previously this returned
                   early on failure, which meant the real save button (and
                   therefore Odoo's own name validation) never even ran. */
                var actionOk = taskForm ? _sfCheckAtLeastOneAction(taskForm) : true;
                var nameOk = taskForm ? _sfCheckNameRequired(taskForm) : true;

                if (taskForm && (!actionOk || !nameOk)) {
                    /* Both required-field messages are now handled by us
                       (Odoo doesn't render its own text for either in this
                       custom form arch — it only recolors the name label),
                       so there's no need to still involve the real save
                       button just to trigger Odoo's own validation. */
                    return;
                }

                var btn = document.querySelector('.o_form_button_save');
                if (btn) {
                    btn.click();
                    /* Only navigate back if the save actually succeeded —
                       previously this fired unconditionally, so an invalid
                       required field (name) still forced navigation away
                       from the form 400ms later, which broke the
                       body:has(.o_sf_task_form) CSS scoping and let Odoo's
                       own "Invalid fields" popup reappear on the list page
                       behind it. */
                    setTimeout(function () {
                        var stillInvalid = document.querySelector('.o_sf_task_form .o_field_invalid') ||
                                            document.querySelector('.o_notification.border-danger');
                        if (!stillInvalid) _goBackToList();
                    }, 400);
                } else {
                    _goBackToList();
                }
            } else if (e.target.closest('.o_sf_hdr_cancel_btn')) {
                /* Confirmed via the Network tab: a hard page reload here
                   (the old _sfFormHeaderGoBack approach) fires the browser
                   "beforeunload" event, which every Odoo form view listens
                   to and always fires an unconditional urgentSave() via
                   navigator.sendBeacon() — that's what silently created
                   the record even after clicking Cancel; no amount of
                   discarding-first changes that, since it's not gated on
                   dirty state and the page reload triggers it regardless.
                   Fix: never actually reload/unload the page for Cancel.
                   Discard first, then navigate using Odoo's own in-app
                   routing (_goBackToList — clicking the breadcrumb / SPA
                   navigation), which only auto-saves via beforeLeave()
                   if the record is still dirty — and by then it won't be. */
                var realDiscard = document.querySelector('.o_form_button_cancel');
                if (realDiscard) {
                    document.body.classList.add('sf-suppress-native-dialog');
                    realDiscard.click();
                    /* Odoo's own discard() (form_controller.js) does:
                       await model.root.discard(); then, only for a NEW
                       record, calls its own historyBack() — fully
                       sequenced internally. Editing an EXISTING record
                       doesn't auto-navigate, so we still call _goBackToList
                       ourselves there. Either way, discarding EXISTING
                       changes can itself pop Odoo's own confirmation
                       dialog (same "Discard changes" pattern already
                       handled for bulk-delete) — auto-confirm it if it
                       appears, suppressed so it's never visible, THEN
                       navigate once discard has actually finished. */
                    var cancelTries = 0;
                    var cancelPoll = setInterval(function () {
                        cancelTries++;
                        var footer = document.querySelector('.o_dialog .modal-footer');
                        var stillOnForm = document.querySelector('.o_sf_task_form');
                        if (footer) {
                            clearInterval(cancelPoll);
                            var confirmBtn = Array.prototype.filter.call(footer.querySelectorAll('button'), function (b) {
                                return b.textContent.trim() === 'Discard changes';
                            })[0];
                            if (confirmBtn) confirmBtn.click();
                            setTimeout(function () {
                                document.body.classList.remove('sf-suppress-native-dialog');
                                if (document.querySelector('.o_sf_task_form')) _goBackToList();
                            }, 300);
                        } else if (!stillOnForm) {
                            clearInterval(cancelPoll); /* new record — Odoo already navigated away */
                            document.body.classList.remove('sf-suppress-native-dialog');
                        } else if (cancelTries > 24) { /* ~600ms, no dialog, no auto-nav — existing record, cleanly discarded */
                            clearInterval(cancelPoll);
                            document.body.classList.remove('sf-suppress-native-dialog');
                            _goBackToList();
                        }
                    }, 25);
                } else {
                    _goBackToList();
                }
            }
        }, true);
    })();

    /* ── Task Form header — header is in XML, JS only updates title ── */
    function setupTaskFormHeader() {
        var titleEl  = document.querySelector('.o_sf_task_hdr_title');
        if (!titleEl) return;

        /* Move native control panel off-screen (not display:none — hidden CP breaks click() in OWL) */
        var cp = document.querySelector('.o_control_panel');
        if (cp) {
            cp.style.setProperty('position', 'fixed', 'important');
            cp.style.setProperty('top', '-9999px', 'important');
            cp.style.setProperty('left', '-9999px', 'important');
            cp.style.setProperty('visibility', 'hidden', 'important');
        }

        /* Update title for new vs existing record */
        var crumb = document.querySelector('.o_breadcrumb .active, .o_breadcrumb .o_last_breadcrumb_item');
        var crumbText = crumb ? crumb.textContent.trim() : '';
        titleEl.textContent = (crumbText === 'New' || !crumbText) ? 'Add Inspection Task' : 'Edit Inspection Task';
    }

    /* ── Inspection Template Form header ───────────────────────── */
    function setupInspectionFormHeader() {
        buildFormHeader('sf-insp-form-header', function (crumb) {
            return (crumb === 'New' || !crumb) ? 'Add Inspection Form' : 'Edit Inspection Form';
        }, '.o_sf_insp_template');
    }

    /* ── Inspection Submission Form header + cleanup ─────────── */
    var INSP_SUB_FORM_STYLE_ID = 'sf-insp-sub-form-style';

    function injectInspSubFormCSS() {
        /* Re-run every call instead of inject-once: this page is a classic
           Odoo form mounted inside the SPA, so a sidebar click (not a full
           page reload) can leave an old cached JS bundle's <style> content
           sitting in the DOM indefinitely. Always refresh the tag's content
           so the latest rules apply without requiring a hard refresh. */
        var existing = document.getElementById(INSP_SUB_FORM_STYLE_ID);
        var s = existing || document.createElement('style');
        s.id = INSP_SUB_FORM_STYLE_ID;
        s.textContent = [
            /* hide smart button box, statusbar, title, header area entirely */
            '.o_sf_insp_form .oe_button_box                          { display: none !important; }',
            '.o_sf_insp_form .o_statusbar_buttons                    { display: none !important; }',
            '.o_sf_insp_form .o_statusbar_status                     { display: none !important; }',
            '.o_sf_insp_form .o_form_statusbar                       { display: none !important; }',
            '.o_sf_insp_form .o_FormRenderer_statusbarContainer      { display: none !important; }',
            '.o_sf_insp_form .oe_title                               { display: none !important; }',
            /* White box inset inside a light-grey page — the grey
               .o_form_sheet_bg supplies the gutter/margin around the
               white, rounded .o_form_sheet card beneath it. Header
               rule below is untouched. */
            '.o_sf_insp_form .o_form_sheet                           { box-shadow: none !important; border: none !important; border-radius: 8px !important; padding: 0 !important; margin: 0 !important; background: #ffffff !important; max-width: 100% !important; width: 100% !important; min-height: calc(100vh - 145px) !important; overflow: hidden !important; }',
            /* While a many2one dropdown on this form is open, let the sheet
               clip normally again — Odoo's own dropdown-flip logic treats
               the nearest overflow:hidden ancestor as the boundary, so with
               it always hidden any field low on the page reads as "no room
               below" and flips upward even though the page scrolls fine.
               Toggled via JS (see _sfStyleInspSubFormDropdown) only for the
               moment a dropdown is open, so it doesn\'t affect anything else. */
            '.o_sf_insp_form .o_form_sheet.sf-dd-open                { overflow: visible !important; }',
            '.o_action_manager:has(.o_sf_insp_form)                   { background: #f2f4f7 !important; }',
            '.o_sf_insp_form .o_form_sheet_bg                        { background: #f2f4f7 !important; padding: 8px 16px 16px 16px !important; width: 100% !important; max-width: 100% !important; box-sizing: border-box !important; }',
            '.o_sf_insp_form .o_form_view                            { background: #f2f4f7 !important; }',
            '.o_sf_insp_form .o_sf_form_hdr                          { background: #f2f4f7 !important; }',
            /* hide separator, reload button, notebook, chatter */
            '.o_sf_insp_form .o_notebook                              { display: none !important; }',
            '.o_sf_insp_form .o_separator                             { display: none !important; }',
            '.o_sf_insp_form .o_horizontal_separator                  { display: none !important; }',
            '.o_sf_insp_form [name="load_template_items"]             { display: none !important; }',
            '.o_sf_insp_form .oe_chatter, .o_sf_insp_form .o_chatter  { display: none !important; }',
            /* ── Nuclear border/line removal — kill every possible divider ── */
            '.o_sf_insp_form .o_form_sheet > *                          { border-top: none !important; border-bottom: none !important; }',
            '.o_sf_insp_form .o_form_sheet > *::before,\n.o_sf_insp_form .o_form_sheet > *::after { display: none !important; border: none !important; }',
            '.o_sf_insp_form .o_form_sheet hr                           { display: none !important; }',
            '.o_sf_insp_form .o_form_sheet .o_separator                 { display: none !important; }',
            '.o_sf_insp_form .o_form_sheet .o_horizontal_separator      { display: none !important; }',
            /* ── Style the Inspection Form selector group ── */
            /* flatten group into a clean block — label sibling handles top spacing; 40px left indent */
            '.o_sf_insp_form .o_form_sheet > .o_group                  { display: block !important; padding: 0 24px 24px 30px !important; border: none !important; border-top: none !important; border-bottom: none !important; margin: 0 !important; box-shadow: none !important; background: transparent !important; }',
            '.o_sf_insp_form .o_form_sheet .o_inner_group               { border: none !important; border-bottom: none !important; box-shadow: none !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] .o_field_many2one  { border: none !important; border-bottom: none !important; box-shadow: none !important; margin-bottom: 0 !important; padding-bottom: 0 !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] .o_field_many2one::after,\n.o_sf_insp_form [name="inspection_template_id"] .o_field_many2one::before { display: none !important; content: none !important; border: none !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] .o_field_widget    { border: none !important; border-bottom: none !important; box-shadow: none !important; padding-bottom: 0 !important; margin-bottom: 0 !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] .o_field_widget::after,\n.o_sf_insp_form [name="inspection_template_id"] .o_field_widget::before { display: none !important; content: none !important; border: none !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] input             { border-bottom: none !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] .o_form_field_row { border: none !important; border-bottom: none !important; }',
            /* flatten the group table so field fills full width */
            '.o_sf_insp_form .o_form_sheet > .o_group table, .o_sf_insp_form .o_form_sheet > .o_group tbody { display: block !important; width: 100% !important; }',
            '.o_sf_insp_form .o_form_sheet > .o_group tr               { display: block !important; width: 100% !important; }',
            '.o_sf_insp_form .o_form_sheet > .o_group td               { display: block !important; width: 100% !important; padding: 0 !important; }',
            /* hide the auto-generated empty label cell */
            '.o_sf_insp_form .o_form_sheet > .o_group .o_td_label      { display: none !important; }',
            /* style the many2one field like Simply Fleet's select */
            '.o_sf_insp_form [name="inspection_template_id"]           { width: min(284px, 100%) !important; display: block !important; margin-left: 25px !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] .o_field_many2one_selection { display: flex !important; align-items: center !important; border: 1px solid #c4c4c4 !important; border-radius: 8px !important; background: #ffffff !important; height: 38px !important; padding: 0 12px !important; cursor: pointer !important; box-sizing: border-box !important; transition: border-color .15s, box-shadow .15s, background .15s !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] .o_field_many2one_selection:hover { border-color: #9aa4b2 !important; background: #f8fafc !important; box-shadow: 0 1px 3px rgba(0,0,0,0.06) !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] .o_field_many2one_selection:focus-within { border-color: #86b7fe !important; background: #ffffff !important; box-shadow: 0 0 0 3px rgba(13,110,253,0.12) !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] input     { flex: 1 !important; border: none !important; outline: none !important; font-size: 14px !important; font-family: Inter,sans-serif !important; background: transparent !important; height: 100% !important; padding: 0 !important; color: #374151 !important; cursor: pointer !important; min-width: 0 !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] input::placeholder { color: #9ca3af !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] .o_external_button    { display: none !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] .o_m2o_avatar_empty  { display: none !important; }',
            /* hide Odoo's native dropdown button/arrow — keep only our custom ::after chevron */
            '.o_sf_insp_form [name="inspection_template_id"] .o_dropdown_button   { display: none !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] .o_field_many2one_selection button { display: none !important; }',
            /* custom single chevron — same SVG glyph as the other Simply
               Fleet filter dropdowns (.sf-fselect etc.), instead of the
               plain-text ▾ character, so it matches the rest of the app. */
            '.o_sf_insp_form [name="inspection_template_id"] .o_field_many2one_selection::after { content: "" !important; width: 11px !important; height: 11px !important; background: url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'11\' height=\'11\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%236c757d\' stroke-width=\'2.5\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3E%3Cpolyline points=\'6 9 12 15 18 9\'/%3E%3C/svg%3E") no-repeat center / contain !important; flex-shrink: 0 !important; pointer-events: none !important; margin-left: 8px !important; }',
            /* Dropdown list — Odoo's default many2one autocomplete is a
               plain unstyled white box; give it the same rounded card /
               shadow / hover-highlight treatment as the app's other custom
               dropdowns (Search vehicles, All Groups, etc.). */
            '.o_sf_insp_form [name="inspection_template_id"] .o-autocomplete--dropdown-menu { border: 1px solid #e1e4ea !important; border-radius: 8px !important; box-shadow: 0 8px 24px rgba(0,0,0,0.12) !important; padding: 4px !important; margin-top: 4px !important; overflow: auto !important; max-height: 260px !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] .o-autocomplete--dropdown-item { border-radius: 6px !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] .o-autocomplete--dropdown-item .dropdown-item { padding: 9px 12px !important; font-size: 13.5px !important; font-family: Inter, sans-serif !important; color: #212529 !important; border-radius: 6px !important; }',
            '.o_sf_insp_form [name="inspection_template_id"] .o-autocomplete--dropdown-item .dropdown-item:hover, .o_sf_insp_form [name="inspection_template_id"] .o-autocomplete--dropdown-item .dropdown-item.ui-state-active { background: #eaf1f8 !important; color: #205375 !important; }',
        ].join('\n');
        if (!existing) document.head.appendChild(s);
    }

    /* Walk up DOM to the direct child of sheet, then hide it */
    function _sfHideToSheetChild(field, sheet) {
        if (!field || !sheet) return;
        var el = field;
        while (el && el.parentElement && el.parentElement !== sheet) {
            el = el.parentElement;
        }
        if (el && el.parentElement === sheet) {
            el.style.setProperty('display', 'none', 'important');
        }
    }

    /* Hide only the reload-items button wrapper and any stray separator/
       notebook remnants — Inspector/Date/Times/Asset/Odometer/Items are
       now shown (styled via CSS), not hidden. */
    function _sfHideInspSubFormExtraGroups() {
        var form = document.querySelector('.o_sf_insp_form');
        if (!form) return;
        var sheet = form.querySelector('.o_form_sheet');
        if (!sheet) return;

        var reloadBtn = sheet.querySelector('[name="load_template_items"]');
        if (reloadBtn) _sfHideToSheetChild(reloadBtn, sheet);

        Array.from(sheet.children).forEach(function (child) {
            if (child.classList.contains('o_notebook') ||
                child.classList.contains('o_separator') ||
                child.classList.contains('o_horizontal_separator')) {
                child.style.setProperty('display', 'none', 'important');
            }
        });
    }

    /* Inject "Inspection Form" label, set placeholder inside box, wire focus ring */
    function _sfStyleInspSubFormDropdown() {
        var form = document.querySelector('.o_sf_insp_form');
        if (!form) return;

        /* ── Let the sheet clip normally except while one of this form's
           many2one dropdowns is actually open (see the .sf-dd-open rule
           in injectInspSubFormCSS for why). ── */
        var sheetEl = form.querySelector('.o_form_sheet');
        if (sheetEl) {
            var anyDdInputFocused = ['inspection_template_id', 'inspector_id', 'vehicle_id'].some(function (fname) {
                var fInput = form.querySelector('[name="' + fname + '"] input');
                return !!fInput && document.activeElement === fInput;
            });
            sheetEl.classList.toggle('sf-dd-open', anyDdInputFocused);
        }

        /* ── Inject label above the dropdown (once) ── */
        if (!form.querySelector('.sf-insp-tmpl-label')) {
            var fieldEl = form.querySelector('[name="inspection_template_id"]');
            var sheet   = form.querySelector('.o_form_sheet');
            if (fieldEl && sheet) {
                var el = fieldEl;
                var sheetChild = null;
                while (el && el.parentElement) {
                    if (el.parentElement === sheet) { sheetChild = el; break; }
                    el = el.parentElement;
                }
                if (sheetChild) {
                    var lbl = document.createElement('div');
                    lbl.className = 'sf-insp-tmpl-label';
                    lbl.textContent = 'Inspection Form';
                    lbl.style.cssText = 'font-size:14px;font-weight:400;color:#000000;margin-bottom:4px;font-family:Inter,sans-serif;display:block;padding:24px 24px 0 30px;';
                    sheet.insertBefore(lbl, sheetChild);
                }
            }
        }

        /* ── Set placeholder text inside the input box ── */
        var inp = form.querySelector('[name="inspection_template_id"] input');
        if (inp && !inp._sfPlaceholderSet) {
            inp._sfPlaceholderSet = true;
            inp.setAttribute('placeholder', 'Select an Inspection Form');
        }

        /* ── Force-remove every border/line from the group and all its children ── */
        var sheet = form.querySelector('.o_form_sheet');
        if (sheet) {
            Array.from(sheet.querySelectorAll('.o_group, .o_group *, .o_inner_group, .o_inner_group *')).forEach(function (el) {
                el.style.setProperty('border-bottom', 'none', 'important');
                el.style.setProperty('border-top', 'none', 'important');
                el.style.setProperty('box-shadow', 'none', 'important');
                el.style.setProperty('outline', 'none', 'important');
            });
            /* Re-apply the box border on the selection wrapper (overridden above) */
            var sel2 = form.querySelector('[name="inspection_template_id"] .o_field_many2one_selection');
            if (sel2) {
                sel2.style.setProperty('border', '1px solid #c4c4c4', 'important');
                sel2.style.setProperty('border-radius', '8px', 'important');
            }
        }

        /* ── Dropdown menu: match the box width, strip "Search More..."
           and "Start typing..." hint rows Odoo adds by default ── */
        var menu = document.querySelector('.o-autocomplete--dropdown-menu');
        if (menu && form.querySelector('[name="inspection_template_id"] input') === document.activeElement) {
            var wrap = form.querySelector('[name="inspection_template_id"] .o_field_many2one_selection');
            if (wrap) {
                var w = wrap.getBoundingClientRect().width;
                if (w) {
                    menu.style.setProperty('width', w + 'px', 'important');
                    menu.style.setProperty('min-width', w + 'px', 'important');
                    menu.style.setProperty('max-width', w + 'px', 'important');
                }
            }
            menu.style.setProperty('border', '1px solid #c4c4c4', 'important');
            menu.style.setProperty('border-radius', '8px', 'important');
            menu.style.setProperty('box-shadow', '0 4px 12px rgba(0,0,0,0.1)', 'important');
            Array.prototype.forEach.call(menu.querySelectorAll('li'), function (li) {
                var t = (li.textContent || '').trim();
                if (t === 'Search More...' || t === 'Start typing...') {
                    li.style.setProperty('display', 'none', 'important');
                }
            });
        }

        /* ── Same "Search More..."/"Start typing..." strip for Inspection
           By / Asset — plain .o_field_many2one fields (not the custom-
           styled .o_field_many2one_selection box used for Inspection
           Form above), so they need their own simpler pass. ── */
        ['inspector_id', 'vehicle_id'].forEach(function (fname) {
            var fInput = form.querySelector('[name="' + fname + '"] input');
            if (!fInput || document.activeElement !== fInput) return;
            var fMenu = document.querySelector('.o-autocomplete--dropdown-menu');
            if (!fMenu) return;
            Array.prototype.forEach.call(fMenu.querySelectorAll('li'), function (li) {
                var t = (li.textContent || '').trim();
                if (t === 'Search More...' || t === 'Start typing...') {
                    li.style.setProperty('display', 'none', 'important');
                }
            });
        });
        _sfDecorateInspSubAssetDropdown(form);

        /* ── Focus ring ── */
        var sel = form.querySelector('[name="inspection_template_id"] .o_field_many2one_selection');
        if (!sel || sel._sfFocusWired) return;
        sel._sfFocusWired = true;
        sel.addEventListener('focusin',  function () { sel.style.setProperty('border-color', '#86b7fe', 'important'); sel.style.setProperty('box-shadow', '0 0 0 3px rgba(13,110,253,.15)', 'important'); });
        sel.addEventListener('focusout', function () { sel.style.setProperty('border-color', '#c4c4c4', 'important'); sel.style.setProperty('box-shadow', 'none', 'important'); });
    }

    /* Decorate the Asset (vehicle_id) field's dropdown on the Add
       Inspection form with the same vehicle-type/status-badge treatment
       used on the Inspection Schedule form's Asset field
       (_sfDecorateAssetAutocomplete) — this one targets a plain single
       many2one, not many2many_tags, so its <li> markup differs slightly
       and it needs its own decorate pass, but reuses the same
       SF_VEHICLE_STATUS_META colors and _sfSchedVehicleCache fetch. */
    function _sfDecorateInspSubAssetDropdown(form) {
        var input = form.querySelector('[name="vehicle_id"] input');
        if (!input || document.activeElement !== input) return;
        var menu = document.querySelector('.o-autocomplete--dropdown-menu');
        if (!menu) return;

        menu.style.setProperty('min-width', '300px', 'important');
        menu.style.setProperty('margin-top', '2px', 'important');
        menu.style.setProperty('max-height', '260px', 'important');
        menu.style.setProperty('overflow', 'auto', 'important');

        function decorate(vehicles) {
            var byName = {};
            vehicles.forEach(function (v) { byName[v.name] = v; });
            Array.prototype.forEach.call(menu.querySelectorAll('li'), function (li) {
                var a = li.querySelector('a') || li;
                var raw = a.getAttribute('data-sf-raw') || (a.textContent || '').trim();
                if (raw === 'Search More...' || raw === 'Start typing...') {
                    li.style.setProperty('display', 'none', 'important');
                    return;
                }
                if (!raw) return;
                var v = byName[raw];
                if (!v) return;
                if (a.getAttribute('data-sf-decorated') === raw) return;
                a.setAttribute('data-sf-raw', raw);
                a.setAttribute('data-sf-decorated', raw);

                var meta = SF_VEHICLE_STATUS_META[v.state] || SF_VEHICLE_STATUS_META.active;
                var typeLabel = Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : '';
                a.innerHTML =
                    '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
                        '<span style="font-size:13px;font-family:Inter,sans-serif;font-weight:500;color:#212529;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + raw + '</span>' +
                        '<span style="font-size:10px;font-weight:600;border-radius:8px;padding:2px 7px;flex-shrink:0;background:' + meta.bg + ';color:' + meta.color + ';">' + meta.label + '</span>' +
                    '</div>' +
                    (typeLabel ? '<div style="font-size:11px;color:#333333;margin-top:2px;">' + typeLabel + '</div>' : '');
            });
        }

        if (_sfSchedVehicleCache) { decorate(_sfSchedVehicleCache); return; }
        _sfFetch('simply.fleet.vehicle', [], ['id', 'name', 'vehicle_type_id', 'state'], function (vehicles) {
            _sfSchedVehicleCache = vehicles;
            decorate(vehicles);
        }, { active_test: false });
    }

    /* ── Custom Start/End Time picker ────────────────────────────
       start_time/end_time are Char fields (free-text like "12:27 PM"),
       so there's no built-in Odoo widget for a real time picker. This
       builds a 3-column scrollable Hour/Minute/AM-PM popup matching
       Simply Fleet's reference, writing the formatted string back into
       the Char input via the native value setter so Odoo's own OWL
       reactivity picks up the change. */
    var SF_TIME_PICKER_ID = 'sf-time-picker-popup';
    var _sfTimePickerReposition = null;

    function _sfCloseTimePicker() {
        var el = document.getElementById(SF_TIME_PICKER_ID);
        if (el) el.remove();
        if (_sfTimePickerReposition) {
            window.removeEventListener('scroll', _sfTimePickerReposition, true);
            window.removeEventListener('resize', _sfTimePickerReposition);
            _sfTimePickerReposition = null;
        }
    }

    function _sfSetInputValue(input, value) {
        var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function _sfParseTime(str) {
        var m = /^\s*(\d{1,2}):(\d{2})\s*(AM|PM)\s*$/i.exec(str || '');
        if (!m) return null;
        var h = m[1].length < 2 ? '0' + m[1] : m[1];
        return { h: h, m: m[2], ap: m[3].toUpperCase() };
    }

    function _sfOpenTimePicker(input) {
        _sfCloseTimePicker();

        var parsed = _sfParseTime(input.value) || { h: '01', m: '00', ap: 'AM' };
        var state  = { h: parsed.h, m: parsed.m, ap: parsed.ap };

        var pop = document.createElement('div');
        pop.className = 'sf-time-picker';
        pop.id = SF_TIME_PICKER_ID;

        function commit() {
            _sfSetInputValue(input, state.h + ':' + state.m + ' ' + state.ap);
        }

        function buildCol(values, key) {
            var col = document.createElement('div');
            col.className = 'sf-tp-col';
            values.forEach(function (v) {
                var item = document.createElement('div');
                item.className = 'sf-tp-item' + (v === state[key] ? ' sf-tp-selected' : '');
                item.textContent = v;
                item.addEventListener('click', function (e) {
                    e.stopPropagation();
                    state[key] = v;
                    commit();
                    Array.prototype.forEach.call(col.children, function (c) {
                        c.classList.toggle('sf-tp-selected', c.textContent === v);
                    });
                });
                col.appendChild(item);
            });
            return col;
        }

        var hours = [];
        for (var h = 1; h <= 12; h++) hours.push(h < 10 ? '0' + h : '' + h);
        var minutes = [];
        for (var mnum = 0; mnum < 60; mnum++) minutes.push(mnum < 10 ? '0' + mnum : '' + mnum);

        var hourCol = buildCol(hours, 'h');
        var minCol  = buildCol(minutes, 'm');
        var apCol   = buildCol(['AM', 'PM'], 'ap');

        pop.appendChild(hourCol);
        pop.appendChild(minCol);
        pop.appendChild(apCol);
        document.body.appendChild(pop);

        function reposition() {
            var rr = input.getBoundingClientRect();
            pop.style.top  = Math.round(rr.bottom + 4) + 'px';
            pop.style.left = Math.round(rr.left) + 'px';
        }
        reposition();

        /* Keep the popup glued to the input as the page (or any scrollable
           ancestor, e.g. the form body) scrolls — position:fixed alone only
           reflects the input's position at the moment the popup opened. */
        _sfTimePickerReposition = reposition;
        window.addEventListener('scroll', reposition, true);
        window.addEventListener('resize', reposition);

        [hourCol, minCol, apCol].forEach(function (col) {
            var sel = col.querySelector('.sf-tp-selected');
            if (sel) sel.scrollIntoView({ block: 'center' });
        });

        setTimeout(function () {
            document.addEventListener('click', function _outside(e) {
                if (!pop.contains(e.target) && e.target !== input) {
                    _sfCloseTimePicker();
                    document.removeEventListener('click', _outside);
                }
            });
        }, 0);
    }

    function setupSubformTimePicker() {
        var form = document.querySelector('.o_sf_insp_form');
        if (!form) { _sfCloseTimePicker(); return; }

        ['start_time', 'end_time'].forEach(function (fname) {
            var input = form.querySelector('[name="' + fname + '"] input');
            if (input && !input._sfTimePickerWired) {
                input._sfTimePickerWired = true;
                input.setAttribute('readonly', 'readonly');
                input.addEventListener('click', function (e) {
                    e.stopPropagation();
                    _sfOpenTimePicker(input);
                });
            }
        });
    }

    function _sfTimeToMinutes(str) {
        var t = _sfParseTime(str);
        if (!t) return null;
        var h = parseInt(t.h, 10) % 12;
        if (t.ap === 'PM') h += 12;
        return h * 60 + parseInt(t.m, 10);
    }

    /* End Time must not be earlier than Start Time — same floating
       message pattern used for the other inline validation messages on
       this form. */
    function _sfCheckEndTimeOrder(form) {
        var startInput = form.querySelector('[name="start_time"] input');
        var endWrap = form.querySelector('[name="end_time"]');
        var endInput = endWrap ? endWrap.querySelector('input') : null;
        if (!startInput || !endInput || !endWrap) return;
        var msg = _sfGetInspRequiredMsgEl('sf-insp-endtime-order-msg', 'Value cannot be lower than start time');
        var startMin = _sfTimeToMinutes(startInput.value);
        var endMin = _sfTimeToMinutes(endInput.value);
        if (startMin !== null && endMin !== null && endMin < startMin) {
            _sfPositionFloatingMsg(msg, endWrap);
            msg.style.display = 'block';
        } else {
            msg.style.display = 'none';
        }
    }

    /* Odometer is a Float field — Odoo always renders it as "0.00" even
       when unset, so the placeholder="Value" text never actually shows.
       Blank the displayed "0.00" until the user has actually focused the
       field at least once, so the placeholder is visible on a new record. */
    function _sfShowOdometerPlaceholder() {
        var form = document.querySelector('.o_sf_insp_form');
        if (!form) return;
        var inp = form.querySelector('[name="odometer"] input');
        if (!inp) return;
        if (!inp._sfZeroBlankWired) {
            inp._sfZeroBlankWired = true;
            inp.addEventListener('focus', function () { inp._sfTouched = true; });

            /* Numbers only — block non-numeric keystrokes as they're typed... */
            inp.addEventListener('keypress', function (e) {
                var ch = String.fromCharCode(e.which || e.keyCode);
                if (!/[0-9.]/.test(ch)) { e.preventDefault(); return; }
                if (ch === '.' && inp.value.indexOf('.') !== -1) { e.preventDefault(); }
            });
            /* ...and strip anything non-numeric that slips in via paste
               or autofill, since keypress alone doesn't cover those. */
            inp.addEventListener('input', function () {
                var cleaned = inp.value.replace(/[^0-9.]/g, '');
                var parts = cleaned.split('.');
                if (parts.length > 2) cleaned = parts[0] + '.' + parts.slice(1).join('');
                if (cleaned !== inp.value) inp.value = cleaned;
            });
        }
        if (!inp._sfTouched && (inp.value === '0.00' || inp.value === '0' || inp.value === '0.0')) {
            inp.value = '';
        }
    }

    /* Both photo/document drop zones (the Odometer's inspection_document_ids
       and each task's inspection_image_ids) render Odoo's plain "Documents"
       label by default. Rather than guess at Odoo's internal class names,
       find the leaf element whose text is literally "Documents" and swap
       its label — same clickable element, same upload behavior, just
       different wording. */
    function _sfRelabelTaskPhotoDropzones() {
        document.querySelectorAll(
            '.o_sf_insp_lines_tree td[name="inspection_image_ids"] .o_field_many2many_binary, ' +
            '.o_sf_insp_form .o_sf_subform_odo_right .o_field_many2many_binary'
        ).forEach(function (zone) {
            /* The upload trigger is a <button> with a paperclip <i> icon
               ahead of the "Documents" text — the icon is a child element,
               so the previous check (children.length === 0) never matched
               the button itself, and nothing else in the zone has that
               exact text alone. Match on the button's own text content
               instead (icons contribute no text), keeping the same node
               (not replacing it) so Odoo's own click-to-upload handler
               stays attached. */
            var btn = zone.querySelector('.o_input_file_container .btn, .btn, button');
            if (!btn || btn._sfRelabeled) return;
            if (btn.textContent.trim().indexOf('Documents') === -1) return;
            btn._sfRelabeled = true;
            btn.innerHTML = 'Drag &amp; drop your files here <span style="color:#0d6efd;text-decoration:underline;">or click to select file</span>';
            /* Nudge the relabeled text up — set directly on this exact
               element (found via querySelector above) rather than a CSS
               selector, since the .btn/.o_input_file_container CSS rule
               wasn't visibly shifting it (likely not the element actually
               matched at runtime). transform avoids any margin-collapse
               ambiguity inside the flex-centered dropzone. */
            btn.style.setProperty('transform', 'translateY(-9px)', 'important');
        });
    }

    /* Asset (vehicle_id) and Odometer required-field messages — same
       situation as the Task form's name field (see _sfGetNameRequiredMsgEl
       above): Odoo only toggles .o_field_invalid here, it never renders
       actual "This is required." text for this custom form arch, so it's
       built the same way, as a detached floating element positioned under
       the field. Asset's invalid state is read from Odoo's own
       .o_field_invalid class (reflects its real client-side required
       check). Odometer's required=True doesn't stop the client from
       treating 0 as a legitimate value, so its "empty" state is judged
       directly off the input instead — the actual block on saving comes
       from the model's own @api.constrains. */
    function _sfGetInspRequiredMsgEl(id, text) {
        var msg = document.getElementById(id);
        if (!msg) {
            msg = document.createElement('div');
            msg.id = id;
            msg.style.cssText = 'position:absolute; display:none; color:#dc3545; font-size:9px; margin-top:-2px; z-index:5;';
            document.body.appendChild(msg);
        }
        if (text) msg.textContent = text;
        return msg;
    }

    function _sfCheckInspRequiredFields(form) {
        var vehWrap = form.querySelector('[name="vehicle_id"]');
        var vehInvalid = false;
        if (vehWrap) {
            var vehMsg = _sfGetInspRequiredMsgEl('sf-insp-vehicle-required-msg', 'This is required.');
            vehInvalid = vehWrap.classList.contains('o_field_invalid') || !!vehWrap.querySelector('.o_field_invalid');
            if (vehInvalid) {
                _sfPositionFloatingMsg(vehMsg, vehWrap);
                vehMsg.style.display = 'block';
            } else {
                vehMsg.style.display = 'none';
            }
        }

        /* Odometer's error only shows once Asset is actually valid — one
           error at a time, matching the order fields are meant to be
           filled in, instead of dumping every problem on screen at once.
           Uses its own _sfSaveAttempted flag (set only when Save is
           clicked) rather than _sfTouched (set on focus) — _sfTouched is
           also what _sfShowOdometerPlaceholder checks to decide whether
           it's still safe to blank a lingering "0.00"; reusing it here
           would permanently disable that blanking the moment the user
           ever attempts a save. */
        var odoWrap = form.querySelector('[name="odometer"]');
        var odoInput = odoWrap ? odoWrap.querySelector('input') : null;
        var odoVal = odoInput ? parseFloat((odoInput.value || '0').replace(/,/g, '')) : 0;
        if (odoWrap) {
            var odoMsg = _sfGetInspRequiredMsgEl('sf-insp-odometer-required-msg', 'This is required.');
            var odoAttempted = !!(odoInput && odoInput._sfSaveAttempted);
            if (!vehInvalid && odoAttempted && (!odoVal || odoVal <= 0)) {
                _sfPositionFloatingMsg(odoMsg, odoWrap);
                odoMsg.style.display = 'block';
            } else {
                odoMsg.style.display = 'none';
            }
        }

        /* Unusually-high warning (advisory) and the "cannot enter lower
           than last odo" error both compare against the already-displayed
           "Last Odo" line — no RPC round-trip needed, so this reacts
           immediately as the user types instead of depending on a
           separate lookup that only finds something if matching data
           happens to exist. The hard block on an actual conflicting value
           is still enforced server-side (see
           _check_odometer_not_lower_than_previous) regardless of whether
           this inline message manages to show. */
        if (odoWrap && odoVal > 0) {
            var warnMsg = _sfGetInspRequiredMsgEl(
                'sf-insp-odometer-high-warning-msg',
                'Unusually high odometer reading detected. Kindly validate for accuracy.'
            );
            var conflictMsg = _sfGetInspRequiredMsgEl('sf-insp-odometer-conflict-msg', '');
            var lastEl = form.querySelector('.o_sf_subform_odo_last_reading');
            var lastText = lastEl ? lastEl.textContent : '';
            var m = /Last Odo:\s*([\d,]+\.?\d*)\s*Km\s*\(Dt:\s*([^)]+)\)/.exec(lastText);
            var lastOdo = m ? parseFloat(m[1].replace(/,/g, '')) : null;
            var lastDate = m ? m[2].trim() : '';

            if (lastOdo !== null && odoVal < lastOdo) {
                conflictMsg.textContent = 'You cannot enter ' + odoVal + '. A record with ' + lastOdo + ' exists on ' + lastDate + '.';
                _sfPositionFloatingMsg(conflictMsg, odoWrap);
                conflictMsg.style.display = 'block';
            } else {
                conflictMsg.style.display = 'none';
            }

            if (lastOdo !== null && (odoVal - lastOdo) > 2000) {
                _sfPositionFloatingMsg(warnMsg, odoWrap);
                warnMsg.style.display = 'block';
            } else {
                warnMsg.style.display = 'none';
            }
        }
    }

    /* The odometer @api.constrains raises a ValidationError, which Odoo
       shows as a disruptive "Oh snap!" modal dialog — a different UI
       element from the .o_notification toast suppressed elsewhere, and
       redundant now that the inline "This is required." message above
       already tells the user what's wrong. Watches for that specific
       dialog (matched by its own message text, so unrelated real errors
       are never touched) and auto-dismisses it via its own "Stay here"
       button, keeping the record safely unsaved without the popup. */
    var _sfInspValidationDialogObserverWired = false;
    function _sfWireInspValidationDialogSuppressor() {
        if (_sfInspValidationDialogObserverWired) return;
        _sfInspValidationDialogObserverWired = true;
        var observer = new MutationObserver(function () {
            if (!document.querySelector('.o_sf_insp_form')) return;
            document.querySelectorAll('.o_dialog, .modal').forEach(function (dlg) {
                if (dlg._sfChecked) return;
                var text = dlg.textContent || '';
                var isKnownInspError = text.indexOf('Please enter the Odometer reading before saving') !== -1 ||
                    text.indexOf('You cannot enter') !== -1;
                if (!isKnownInspError) return;
                dlg._sfChecked = true;
                var stayBtn = Array.prototype.find.call(
                    dlg.querySelectorAll('button'),
                    function (b) { return (b.textContent || '').trim() === 'Stay here'; }
                );
                if (stayBtn) stayBtn.click();
                dlg.style.setProperty('display', 'none', 'important');
            });
        });
        observer.observe(document.body, { childList: true, subtree: true });
    }

    /* Dedicated Save/Cancel wiring for this form specifically — direct
       listeners on the actual buttons, not relying solely on the shared
       document-level delegation used by the Task form. */
    function _sfWireInspSubFormButtons(form) {
        var saveBtn   = form.querySelector('.o_sf_hdr_save_btn');
        var cancelBtn = form.querySelector('.o_sf_hdr_cancel_btn');

        if (saveBtn && !saveBtn._sfWired) {
            saveBtn._sfWired = true;
            saveBtn.addEventListener('click', function (e) {
                e.preventDefault();
                e.stopPropagation();
                var realSave = document.querySelector('.o_form_button_save');
                if (!realSave) { _sfFormHeaderGoBack(); return; }

                function doActualSave() {
                    /* Mark that Save was attempted, even if the user never
                       actually clicked into Odometer, so its required-field
                       message shows immediately rather than only after a
                       focus/blur that never happened. A separate flag from
                       _sfTouched (set on focus) — that one also gates
                       whether _sfShowOdometerPlaceholder is still allowed
                       to blank a lingering "0.00", which shouldn't turn off
                       just because the user tried to save. */
                    var odoInput = form.querySelector('[name="odometer"] input');
                    if (odoInput) odoInput._sfSaveAttempted = true;
                    realSave.click();

                    /* Navigate back after a short delay, UNLESS one of our
                       own inline error messages is now visible — those are
                       driven by state we control directly (Odoo's real
                       .o_field_invalid class for Asset, and our own value
                       checks for Odometer), so this is a much more direct
                       and reliable signal than trying to detect success
                       from Odoo's internal save mechanics (both the old
                       "did the Save button disappear" DOM check and a
                       fetch-response interception attempt proved
                       inconsistent in this custom UI). */
                    setTimeout(function () {
                        _sfCheckInspRequiredFields(form);
                        var errorIds = [
                            'sf-insp-vehicle-required-msg',
                            'sf-insp-odometer-required-msg',
                            'sf-insp-odometer-conflict-msg',
                        ];
                        var hasVisibleError = errorIds.some(function (id) {
                            var el = document.getElementById(id);
                            return el && el.style.display === 'block';
                        });
                        if (!hasVisibleError) _sfFormHeaderGoBack();
                    }, 700);
                }

                doActualSave();
            });
        }

        if (cancelBtn && !cancelBtn._sfWired) {
            cancelBtn._sfWired = true;
            cancelBtn.addEventListener('click', function (e) {
                e.preventDefault();
                e.stopPropagation();
                var realDiscard = document.querySelector('.o_form_button_cancel');
                if (realDiscard) realDiscard.click();
                _sfFormHeaderGoBack();
            });
        }
    }

    /* Odoo's Text-field widget has its own auto-resize behavior that sets
       an inline `height` (with !important) on the textarea to fit its
       content, which beats any external stylesheet rule regardless of
       !important there too. A plain CSS height on
       .o_sf_subform_comments_row textarea therefore gets silently
       overridden the moment Odoo's own resize logic runs. Re-assert the
       requested height directly via JS, every tick, so it wins the fight. */
    function _sfEnforceCommentsHeight() {
        var ta = document.querySelector('.o_sf_subform_comments_row textarea');
        if (!ta) return;
        if (ta.style.height !== '40px') {
            ta.style.setProperty('height', '40px', 'important');
        }
    }

    function setupInspSubFormHeader() {
        injectInspSubFormCSS();
        _sfHideInspSubFormExtraGroups();
        _sfStyleInspSubFormDropdown();
        setupSubformTimePicker();
        _sfShowOdometerPlaceholder();
        _sfRelabelTaskPhotoDropzones();
        var _sfForm = document.querySelector('.o_sf_insp_form');
        if (_sfForm) _sfWireInspSubFormButtons(_sfForm);
        if (_sfForm) setupInspLineChecklist(_sfForm);
        if (_sfForm) _sfCheckInspRequiredFields(_sfForm);
        if (_sfForm) _sfCheckEndTimeOrder(_sfForm);
        if (_sfForm) _sfWireInspValidationDialogSuppressor();
        _sfEnforceCommentsHeight();

        /* Header lives in XML, inside the same card as the fields;
           JS only hides the native control panel and keeps the title
           in sync (New vs Edit) — same pattern as the Task/Template forms. */
        var form    = document.querySelector('.o_sf_insp_form');
        var titleEl = form ? form.querySelector('.o_sf_form_hdr_title') : null;
        if (!titleEl) return;

        var cp = document.querySelector('.o_control_panel');
        if (cp) {
            cp.style.setProperty('position', 'fixed', 'important');
            cp.style.setProperty('top', '-9999px', 'important');
            cp.style.setProperty('left', '-9999px', 'important');
            cp.style.setProperty('visibility', 'hidden', 'important');
        }
        var discard = document.getElementById('sf-global-discard-btn');
        if (discard) discard.style.setProperty('display', 'none', 'important');

        var crumb = document.querySelector('.o_breadcrumb .active, .o_breadcrumb .o_last_breadcrumb_item');
        var crumbText = crumb ? crumb.textContent.trim() : '';
        titleEl.textContent = (crumbText === 'New' || !crumbText) ? 'Add Inspection' : 'Edit Inspection';
    }

    /* ═══════════════════════════════════════════════════════════════
       Add Inspection — Task Checklist (custom-rendered)

       Odoo's editable list can only put ONE row in edit mode at a time,
       so inspection_line_ids can't be shown as a native x2many list —
       every task needs to be a permanently-live card (Fail/Pass toggle,
       Value, Comments, photo drop all visible and editable at once).
       This renders that entirely by hand, reading/writing each line
       directly via RPC, reusing the same DOM shape (table.o_sf_insp_lines_tree
       > tbody > tr.o_data_row > td[name=...]) the pre-existing CSS in
       inspection_form_styles.css already targets, so no new CSS was
       needed — just matching markup.
    ═══════════════════════════════════════════════════════════════ */
    var _sfChecklist = { id: null, container: null, saving: false, savePoll: null, loading: false,
        draftTemplateName: null, draftData: {}, lastSaveAttemptVehText: null };

    /* Local buffer for Fail/Pass/Value/Comments/Photo entered before the
       record has a real DB row (template picked but Asset not yet chosen,
       so the required vehicle_id blocks save). Keyed by task_id so it can
       be matched up and pushed into the real inspection lines once the
       record actually saves — see _sfApplyDraftToRealLines. */
    function _sfGetDraftEntry(taskId) {
        if (!_sfChecklist.draftData[taskId]) {
            _sfChecklist.draftData[taskId] = { pass_fail_result: false, info_value: '', notes: '', fail_reason: '', files: [] };
        }
        return _sfChecklist.draftData[taskId];
    }

    function _sfRpc(model, method, args, kwargs, cb) {
        fetch('/web/dataset/call_kw', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
                jsonrpc: '2.0', id: Date.now(), method: 'call',
                params: { model: model, method: method, args: args, kwargs: kwargs || {} },
            }),
        }).then(function (r) { return r.json(); })
          .then(function (res) { cb(res.result, res.error); })
          .catch(function (err) { cb(null, err); });
    }

    function _sfGetCurrentInspId() {
        var m = /[#&]id=(\d+)/.exec(window.location.hash);
        return m ? parseInt(m[1], 10) : null;
    }

    function setupInspLineChecklist(form) {
        var tmplInput = form.querySelector('[name="inspection_template_id"] input');
        var vehInput  = form.querySelector('[name="vehicle_id"] input');
        var hasTemplate = !!(tmplInput && tmplInput.value && tmplInput.value.trim());
        var hasVehicle  = !!(vehInput && vehInput.value && vehInput.value.trim());
        var tmplName = hasTemplate ? tmplInput.value.trim() : null;

        var anchor = form.querySelector('.o_sf_subform_odo_row');
        if (!hasTemplate || !anchor) {
            if (_sfChecklist.container) { _sfChecklist.container.remove(); _sfChecklist.container = null; }
            _sfChecklist.id = null;
            _sfChecklist.draftTemplateName = null;
            _sfChecklist.draftData = {};
            _sfChecklist.lastSaveAttemptVehText = null;
            return;
        }

        var recId = _sfGetCurrentInspId();

        if (!recId) {
            /* vehicle_id and odometer are both required to save, so trigger
               the real save as soon as both are filled — but that no longer
               gates whether the checklist itself is visible (see draft
               preview below). */
            var odoInput = form.querySelector('[name="odometer"] input');
            var hasOdometer = !!(odoInput && odoInput.value && parseFloat(odoInput.value.replace(/,/g, '')) > 0);
            /* Only attempt once per distinct (Asset text + Odometer value)
               combo — hasVehicle just checks the input's displayed text,
               which is also true while the user has typed a partial match
               but not yet picked a real option from the dropdown. Without
               this guard, a save that fails validation would retry forever
               on every tick, stacking up "Invalid fields" notifications. */
            var vehText = vehInput.value.trim();
            var saveAttemptKey = vehText + '|' + (odoInput ? odoInput.value.trim() : '');
            if (hasVehicle && hasOdometer && !_sfChecklist.saving && _sfChecklist.lastSaveAttemptVehText !== saveAttemptKey) {
                var saveBtn = document.querySelector('.o_form_button_save');
                if (saveBtn) {
                    _sfChecklist.lastSaveAttemptVehText = saveAttemptKey;
                    _sfChecklist.saving = true;
                    saveBtn.click();
                    var tries = 0;
                    _sfChecklist.savePoll = setInterval(function () {
                        tries++;
                        var id = _sfGetCurrentInspId();
                        if (id || tries > 40) {
                            clearInterval(_sfChecklist.savePoll);
                            _sfChecklist.savePoll = null;
                            _sfChecklist.saving = false;
                        }
                    }, 250);
                }
            }

            /* Draft preview — task boxes straight from the template, before
               any DB row exists. Edits are buffered locally (_sfChecklist
               .draftData) and synced into the real rows once the record
               actually saves, once Asset is picked (further down). */
            if (_sfChecklist.draftTemplateName === tmplName && _sfChecklist.container && _sfChecklist.container.isConnected) return;
            if (_sfChecklist.loading) return;
            if (_sfChecklist.draftTemplateName !== tmplName) { _sfChecklist.draftData = {}; }
            _sfChecklist.loading = true;
            if (_sfChecklist.container) { _sfChecklist.container.remove(); _sfChecklist.container = null; }
            _sfChecklist.draftTemplateName = tmplName;
            _sfChecklist.id = null;

            _sfRpc('simply.fleet.inspection.template', 'search_read',
                [[['name', '=', tmplName]]], { fields: ['id'], limit: 1 },
                function (tmpls) {
                    var tmplId = tmpls && tmpls[0] && tmpls[0].id;
                    if (!tmplId) { _sfChecklist.loading = false; return; }
                    _sfRpc('simply.fleet.inspection.template.line', 'search_read',
                        [[['template_id', '=', tmplId]]],
                        { fields: ['id', 'sequence', 'task_id'], order: 'sequence, id' },
                        function (tlines) {
                            _sfChecklist.loading = false;
                            if (!tlines) return;
                            if (_sfGetCurrentInspId()) return; // saved meanwhile
                            var curTmplInput = form.querySelector('[name="inspection_template_id"] input');
                            if (!curTmplInput || curTmplInput.value.trim() !== tmplName) return; // template changed meanwhile
                            var freshAnchor = form.querySelector('.o_sf_subform_odo_row');
                            if (!freshAnchor) return;
                            form.querySelectorAll('.o_sf_insp_lines_tree').forEach(function (el) { el.remove(); });
                            var table = _sfBuildDraftChecklistTable(tlines);
                            freshAnchor.insertAdjacentElement('afterend', table);
                            _sfChecklist.container = table;
                        });
                });
            return;
        }

        /* Real record exists from here on. */
        _sfChecklist.draftTemplateName = null;

        /* Already rendered for this record — nothing to do (row-level
           edits below write straight to the DB via RPC, no full re-render
           needed for those). */
        if (_sfChecklist.id === recId && _sfChecklist.container && _sfChecklist.container.isConnected) return;

        /* Guard against a race: this function runs on every process() tick
           (every mutation + a 400ms fallback interval), and the RPC fetch
           below is async. Without this flag, a second tick could pass the
           check above — id set but container not yet assigned, since the
           first tick's fetch hasn't resolved — and kick off its own
           duplicate fetch+insert, rendering the same tasks twice (or more).
           Setting this synchronously, before the async call, closes that
           window. */
        if (_sfChecklist.loading) return;
        _sfChecklist.loading = true;

        if (_sfChecklist.container) { _sfChecklist.container.remove(); _sfChecklist.container = null; }
        _sfChecklist.id = recId;

        _sfRpc('simply.fleet.vehicle.inspection.line', 'search_read',
            [[['inspection_id', '=', recId]]],
            {
                fields: ['id', 'sequence', 'task_id', 'task_has_pass_fail', 'task_has_info',
                         'task_has_photo', 'pass_fail_result', 'fail_reason', 'info_value',
                         'notes', 'inspection_image_ids'],
                order: 'sequence, id',
            },
            function (lines) {
                _sfChecklist.loading = false;
                if (!lines) return;
                /* The record may have moved on by the time this resolves
                   (e.g. user already navigated away) — don't render into a
                   stale/detached form. */
                if (_sfGetCurrentInspId() !== recId) return;
                var freshAnchor = form.querySelector('.o_sf_subform_odo_row');
                if (!freshAnchor) return;

                function renderReal() {
                    /* Belt-and-suspenders: remove any stray checklist tables
                       already sitting in the DOM before inserting the new one,
                       in case an earlier duplicate from this same bug is still
                       present from before this fix. */
                    form.querySelectorAll('.o_sf_insp_lines_tree').forEach(function (el) { el.remove(); });
                    var table = _sfBuildInspChecklistTable(lines);
                    freshAnchor.insertAdjacentElement('afterend', table);
                    _sfChecklist.container = table;
                }

                /* Buffered draft edits from before the record was saved —
                   push them into the freshly-created real rows (matched by
                   task_id) once, then render normally from then on. */
                if (Object.keys(_sfChecklist.draftData).length) {
                    _sfApplyDraftToRealLines(lines, function () {
                        _sfChecklist.draftData = {};
                        renderReal();
                    });
                } else {
                    renderReal();
                }
            });
    }

    /* Pushes buffered draft edits (keyed by task_id) into the matching
       real inspection-line rows, and uploads any queued draft photo files,
       then calls cb() once everything has landed. */
    function _sfApplyDraftToRealLines(lines, cb) {
        var pending = 0;
        var draft = _sfChecklist.draftData;
        var done = function () { if (--pending === 0) cb(); };

        lines.forEach(function (line) {
            var taskId = Array.isArray(line.task_id) ? line.task_id[0] : line.task_id;
            var d = draft[taskId];
            if (!d) return;

            var vals = {};
            if (d.pass_fail_result) vals.pass_fail_result = d.pass_fail_result;
            if (d.info_value) vals.info_value = d.info_value;
            if (d.notes) vals.notes = d.notes;
            if (d.fail_reason) vals.fail_reason = d.fail_reason;
            if (Object.keys(vals).length) {
                pending++;
                _sfRpc('simply.fleet.vehicle.inspection.line', 'write', [[line.id], vals], {}, function () {
                    Object.assign(line, vals);
                    done();
                });
            }

            (d.files || []).forEach(function (file) {
                pending++;
                var reader = new FileReader();
                reader.onload = function () {
                    var base64 = String(reader.result).split(',')[1];
                    _sfRpc('ir.attachment', 'create', [{
                        name: file.name, datas: base64, mimetype: file.type,
                        res_model: 'simply.fleet.vehicle.inspection.line', res_id: line.id,
                    }], {}, function (attId) {
                        if (!attId) { done(); return; }
                        _sfRpc('simply.fleet.vehicle.inspection.line', 'write',
                            [[line.id], { inspection_image_ids: [[4, attId]] }], {}, function () {
                                line.inspection_image_ids = (line.inspection_image_ids || []).concat([attId]);
                                done();
                            });
                    });
                };
                reader.readAsDataURL(file);
            });
        });

        if (pending === 0) cb();
    }

    function _sfBuildInspChecklistTable(lines) {
        var table = document.createElement('table');
        table.className = 'o_sf_insp_lines_tree';
        var tbody = document.createElement('tbody');
        table.appendChild(tbody);
        lines.forEach(function (line) { tbody.appendChild(_sfBuildInspChecklistRow(line)); });
        return table;
    }

    /* Draft preview — same card markup as the real table, but sourced
       from the template's task lines (no real inspection.line rows exist
       yet). Each row's edits get buffered into _sfChecklist.draftData
       (keyed by task_id) instead of written via RPC. */
    function _sfBuildDraftChecklistTable(templateLines) {
        var table = document.createElement('table');
        table.className = 'o_sf_insp_lines_tree';
        var tbody = document.createElement('tbody');
        table.appendChild(tbody);
        templateLines.forEach(function (tl) {
            var taskId = Array.isArray(tl.task_id) ? tl.task_id[0] : tl.task_id;
            var d = _sfGetDraftEntry(taskId);
            var line = {
                id: null,
                task_id: tl.task_id,
                pass_fail_result: d.pass_fail_result,
                info_value: d.info_value,
                notes: d.notes,
                fail_reason: d.fail_reason,
                inspection_image_ids: [],
            };
            tbody.appendChild(_sfBuildInspChecklistRow(line));
        });
        return table;
    }

    function _sfBuildInspChecklistRow(line) {
        var isDraft = !line.id;
        var taskId = Array.isArray(line.task_id) ? line.task_id[0] : line.task_id;

        var tr = document.createElement('tr');
        tr.className = 'o_data_row';
        tr.setAttribute('data-line-id', line.id || ('draft-' + taskId));

        var tdTask = document.createElement('td');
        tdTask.setAttribute('name', 'task_id');
        tdTask.textContent = Array.isArray(line.task_id) ? line.task_id[1] : '';
        tr.appendChild(tdTask);

        /* Every task box uses the same fixed layout — Fail/Pass, Value,
           Comments, Photo — regardless of that task's own
           has_pass_fail/has_info/has_photo flags. Previously each piece
           was conditionally shown per-task, so boxes looked inconsistent
           (some with no Fail/Pass, some with no Value); now they're
           always rendered so every card matches the same one prepared
           for Odometer Mileage. */
        var tdPf = document.createElement('td');
        tdPf.setAttribute('name', 'pass_fail_result');
        var group = document.createElement('div');
        group.setAttribute('role', 'radiogroup');
        var tdFail = _sfMakeInspChecklistRadio(line, 'fail', 'Fail', isDraft, taskId);
        var tdPass = _sfMakeInspChecklistRadio(line, 'pass', 'Pass', isDraft, taskId);
        group.appendChild(tdFail);
        group.appendChild(tdPass);
        tdPf.appendChild(group);
        tr.appendChild(tdPf);

        var tdInfo = document.createElement('td');
        tdInfo.setAttribute('name', 'info_value');
        var infoInp = document.createElement('input');
        infoInp.type = 'text';
        infoInp.placeholder = 'Value';
        infoInp.value = line.info_value || '';
        infoInp.addEventListener('change', function () {
            if (isDraft) { _sfGetDraftEntry(taskId).info_value = infoInp.value; return; }
            _sfRpc('simply.fleet.vehicle.inspection.line', 'write',
                [[line.id], { info_value: infoInp.value }], {}, function () {});
        });
        tdInfo.appendChild(infoInp);
        tr.appendChild(tdInfo);

        /* Reason-for-failure and Comments share the same grid slot below
           Fail/Pass + Value — only one is visible at a time, so the box
           reads as a single field that just changes meaning: "Reason for
           failure" while Fail is selected, "Comments" otherwise. */
        var isFail = line.pass_fail_result === 'fail';

        var tdReason = document.createElement('td');
        tdReason.setAttribute('name', 'fail_reason');
        tdReason.style.display = isFail ? '' : 'none';
        var reasonTa = document.createElement('textarea');
        reasonTa.placeholder = 'Reason for failure';
        reasonTa.value = line.fail_reason || '';
        reasonTa.addEventListener('change', function () {
            if (isDraft) { _sfGetDraftEntry(taskId).fail_reason = reasonTa.value; return; }
            _sfRpc('simply.fleet.vehicle.inspection.line', 'write',
                [[line.id], { fail_reason: reasonTa.value }], {}, function () {});
        });
        tdReason.appendChild(reasonTa);

        /* Reason for failure must be a real explanation, not a couple of
           words — require at least 15 characters, shown live as the user
           types (only once they've started typing something). */
        var reasonMinLenMsg = document.createElement('div');
        reasonMinLenMsg.textContent = 'A minimum of 15 characters are required';
        reasonMinLenMsg.style.cssText = 'display:none; color:#dc3545; font-size:11px; margin-top:2px;';
        tdReason.appendChild(reasonMinLenMsg);
        var updateReasonMinLen = function () {
            var len = reasonTa.value.trim().length;
            reasonMinLenMsg.style.display = (len > 0 && len < 15) ? 'block' : 'none';
        };
        reasonTa.addEventListener('input', updateReasonMinLen);
        updateReasonMinLen();

        tr.appendChild(tdReason);

        var tdNotes = document.createElement('td');
        tdNotes.setAttribute('name', 'notes');
        tdNotes.style.display = isFail ? 'none' : '';
        var notesTa = document.createElement('textarea');
        notesTa.placeholder = 'Comments';
        notesTa.value = line.notes || '';
        notesTa.addEventListener('change', function () {
            if (isDraft) { _sfGetDraftEntry(taskId).notes = notesTa.value; return; }
            _sfRpc('simply.fleet.vehicle.inspection.line', 'write',
                [[line.id], { notes: notesTa.value }], {}, function () {});
        });
        tdNotes.appendChild(notesTa);
        tr.appendChild(tdNotes);

        var syncReasonVisibility = function (result) {
            tdReason.style.display = result === 'fail' ? '' : 'none';
            tdNotes.style.display = result === 'fail' ? 'none' : '';
        };
        tdPf.querySelectorAll('input[type="radio"]').forEach(function (radio) {
            radio.addEventListener('change', function () { syncReasonVisibility(radio.value); });
        });

        /* Always show the photo drop zone, matching Odometer Mileage's
           right-hand column, which isn't gated on any per-task flag —
           previously this only rendered when task_has_photo was set on
           the task itself, so most rows showed no drop zone at all. */
        var tdPhoto = document.createElement('td');
        tdPhoto.setAttribute('name', 'inspection_image_ids');
        tdPhoto.appendChild(_sfBuildInspChecklistDropzone(line, isDraft, taskId));
        tr.appendChild(tdPhoto);

        return tr;
    }

    function _sfMakeInspChecklistRadio(line, value, label, isDraft, taskId) {
        var wrap = document.createElement('div');
        wrap.className = 'form-check';
        var input = document.createElement('input');
        input.type = 'radio';
        input.name = 'sf-pf-' + (line.id || ('draft-' + taskId));
        input.value = value;
        var inputId = 'sf-pf-' + (line.id || ('draft-' + taskId)) + '-' + value;
        input.id = inputId;
        if (line.pass_fail_result === value) input.checked = true;
        var lbl = document.createElement('label');
        lbl.setAttribute('for', inputId);
        lbl.textContent = label;
        input.addEventListener('change', function () {
            if (isDraft) { _sfGetDraftEntry(taskId).pass_fail_result = value; return; }
            _sfRpc('simply.fleet.vehicle.inspection.line', 'write',
                [[line.id], { pass_fail_result: value }], {}, function () {});
        });
        wrap.appendChild(input);
        wrap.appendChild(lbl);
        return wrap;
    }

    function _sfBuildInspChecklistDropzone(line, isDraft, taskId) {
        var wrap = document.createElement('div');
        wrap.className = 'o_field_many2many_binary';

        var thumbs = document.createElement('div');
        thumbs.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;width:100%;';
        wrap.appendChild(thumbs);

        function renderThumbs(ids) {
            thumbs.innerHTML = '';
            (ids || []).forEach(function (attId) {
                var img = document.createElement('img');
                img.src = '/web/image/' + attId + '/64x64';
                img.style.cssText = 'width:40px;height:40px;object-fit:cover;border-radius:4px;';
                thumbs.appendChild(img);
            });
        }
        renderThumbs(line.inspection_image_ids);

        /* Draft mode: photos picked before the record has a real row are
           just shown as local previews (object URLs) and queued on the
           draft entry — the actual upload happens once the record saves
           (see _sfApplyDraftToRealLines). */
        if (isDraft) {
            var d = _sfGetDraftEntry(taskId);
            (d.files || []).forEach(function (file) {
                var img = document.createElement('img');
                img.src = URL.createObjectURL(file);
                img.style.cssText = 'width:40px;height:40px;object-fit:cover;border-radius:4px;';
                thumbs.appendChild(img);
            });
        }

        var hint = document.createElement('div');
        hint.innerHTML = 'Drag &amp; drop your files here <span style="color:#0d6efd;text-decoration:underline;cursor:pointer;">or click to select file</span>';
        hint.style.cssText = 'font-size:13px;color:#6c757d;text-align:center;cursor:pointer;position:relative;left:-20px;top:-35px;';
        wrap.appendChild(hint);

        var fileInp = document.createElement('input');
        fileInp.type = 'file';
        fileInp.accept = 'image/*';
        fileInp.multiple = true;
        fileInp.style.display = 'none';
        wrap.appendChild(fileInp);

        function openPicker(e) { e.stopPropagation(); fileInp.click(); }
        hint.addEventListener('click', openPicker);
        wrap.addEventListener('click', openPicker);
        wrap.addEventListener('dragover', function (e) { e.preventDefault(); });
        wrap.addEventListener('drop', function (e) {
            e.preventDefault();
            handleFiles(e.dataTransfer.files);
        });
        fileInp.addEventListener('click', function (e) { e.stopPropagation(); });
        fileInp.addEventListener('change', function () { handleFiles(fileInp.files); });

        function handleFiles(fileList) {
            Array.prototype.forEach.call(fileList, function (file) {
                if (isDraft) {
                    _sfGetDraftEntry(taskId).files.push(file);
                    var img = document.createElement('img');
                    img.src = URL.createObjectURL(file);
                    img.style.cssText = 'width:40px;height:40px;object-fit:cover;border-radius:4px;';
                    thumbs.appendChild(img);
                    return;
                }
                var reader = new FileReader();
                reader.onload = function () {
                    var base64 = String(reader.result).split(',')[1];
                    _sfRpc('ir.attachment', 'create', [{
                        name: file.name,
                        datas: base64,
                        mimetype: file.type,
                        res_model: 'simply.fleet.vehicle.inspection.line',
                        res_id: line.id,
                    }], {}, function (attId) {
                        if (!attId) return;
                        _sfRpc('simply.fleet.vehicle.inspection.line', 'write',
                            [[line.id], { inspection_image_ids: [[4, attId]] }], {},
                            function () {
                                line.inspection_image_ids = (line.inspection_image_ids || []).concat([attId]);
                                renderThumbs(line.inspection_image_ids);
                            });
                    });
                };
                reader.readAsDataURL(file);
            });
        }

        return wrap;
    }

    /* ── Right-panel X buttons (fixed-position, body-level) ───── */
    var SF_RDEL_CLASS = 'sf-right-del-btn';

    function syncRightPanelDeleteBtns() {
        var form       = document.querySelector('.o_sf_insp_template');
        var rightPanel = form ? form.querySelector('.o_sf_col_right') : null;

        /* Remove all X buttons when not on the template form */
        if (!rightPanel) {
            document.querySelectorAll('.' + SF_RDEL_CLASS).forEach(function (b) { b.remove(); });
            return;
        }

        var rows       = Array.from(rightPanel.querySelectorAll('.o_data_row'));
        var existingBtns = Array.from(document.querySelectorAll('.' + SF_RDEL_CLASS));

        /* Remove extra buttons if row count decreased */
        while (existingBtns.length > rows.length) {
            existingBtns.pop().remove();
        }

        var panelRect = rightPanel.getBoundingClientRect();

        rows.forEach(function (row, idx) {
            var rect = row.getBoundingClientRect();
            if (!rect.height) return;

            /* Reuse existing button at this index, or create new one */
            var btn = existingBtns[idx];
            if (!btn) {
                btn = document.createElement('button');
                btn.className = SF_RDEL_CLASS;
                btn.innerHTML = '&times;';
                btn.title     = 'Remove';
                Object.assign(btn.style, {
                    position:   'fixed',
                    zIndex:     '9997',
                    background: 'none',
                    border:     'none',
                    cursor:     'pointer',
                    color:      '#adb5bd',
                    fontSize:   '20px',
                    lineHeight: '1',
                    padding:    '0 6px',
                    display:    'flex',
                    alignItems: 'center',
                });
                btn.addEventListener('mouseenter', function () { btn.style.color = '#dc3545'; });
                btn.addEventListener('mouseleave', function () { btn.style.color = '#adb5bd'; });

                /* Click: re-read task name at click time by button index */
                (function (capturedBtn) {
                    capturedBtn.addEventListener('click', function (e) {
                        e.stopPropagation();
                        var f2 = document.querySelector('.o_sf_insp_template');
                        var rp = f2 ? f2.querySelector('.o_sf_col_right') : null;
                        if (!rp) return;

                        /* Find which index this button is */
                        var allBtns  = Array.from(document.querySelectorAll('.' + SF_RDEL_CLASS));
                        var btnIndex = allBtns.indexOf(capturedBtn);
                        var allRows  = Array.from(rp.querySelectorAll('.o_data_row'));
                        if (btnIndex < 0 || btnIndex >= allRows.length) return;

                        var targetRow = allRows[btnIndex];

                        /* Get task name from the row cell */
                        var taskCell = targetRow.querySelector('td[name="task_id"]') ||
                                       targetRow.querySelector('td.o_many2one_cell') ||
                                       targetRow.querySelector('td.o_field_many2one');
                        if (!taskCell) {
                            taskCell = Array.from(targetRow.querySelectorAll('td')).find(function (td) {
                                return !td.classList.contains('o_list_record_selector') &&
                                       !td.querySelector('[class*="handle"]') &&
                                       td.textContent.trim().length > 0;
                            }) || null;
                        }
                        var tName = taskCell ? taskCell.textContent.trim() : '';
                        if (!tName) return;

                        /* Uncheck the matching checkbox in the left panel */
                        var taskFld = f2.querySelector('[name="task_ids"]');
                        if (!taskFld) return;
                        taskFld.querySelectorAll('.o_checkbox, .form-check').forEach(function (item) {
                            var lbl = item.querySelector('label');
                            if (lbl && lbl.textContent.trim() === tName) {
                                var chk = item.querySelector('input[type="checkbox"]');
                                if (chk && chk.checked) chk.click();
                            }
                        });
                    });
                }(btn));

                document.body.appendChild(btn);
                existingBtns.push(btn);
            }

            /* Position at the right edge of the right panel */
            var btnH = 28;
            btn.style.top   = Math.round(rect.top + (rect.height - btnH) / 2) + 'px';
            btn.style.right = Math.round(window.innerWidth - panelRect.right + 10) + 'px';
        });
    }

    /* ── Inspection Template Form: search + right-panel thead ─── */
    var SF_TMPL_SEARCH_ID = 'sf-tmpl-task-search';

    function filterTemplateCheckboxes(keyword, container) {
        var q = (keyword || '').toLowerCase().trim();
        container.querySelectorAll('.o_checkbox, .form-check').forEach(function (item) {
            var label = item.querySelector('label');
            var text  = label ? label.textContent.toLowerCase() : '';
            item.style.display = (!q || text.indexOf(q) !== -1) ? '' : 'none';
        });
    }

    /* ── "Action Tasks" spanning header above Info | Photo ──────── */
    /* Pin each column's width via an explicit <colgroup>, matching
       table-layout: fixed in the CSS. Without this, table-layout: auto
       lets the browser recompute column widths on every DOM mutation —
       and Odoo's drag-reorder hides the dragged row's cells and inserts
       an empty placeholder row mid-drag, which made the browser
       recalculate the table anywhere from ~540px up to ~980px wide,
       causing the blank flash / stray line / horizontal scrollbar
       reported during drag. Percentages mirror this table's normal
       (undragged) column proportions: handle, task name, then the
       three boolean columns and the delete action column. */
    function pinTemplateOrderColumnWidths(table) {
        if (table.querySelector('colgroup.sf-col-widths')) return;
        var baseRow = table.querySelector('thead tr:not(.o_sf_ta_header_row)');
        var colCount = baseRow ? baseRow.children.length : 0;
        if (!colCount) return;
        var pct = [7.75, 29.5, 16.25, 16.75, 16.75, 12.9];
        var colgroup = document.createElement('colgroup');
        colgroup.className = 'sf-col-widths';
        for (var i = 0; i < colCount; i++) {
            var col = document.createElement('col');
            col.style.width = (pct[i] !== undefined ? pct[i] : (100 / colCount)) + '%';
            colgroup.appendChild(col);
        }
        table.insertBefore(colgroup, table.firstChild);
    }

    function injectTemplateActionTasksHeader() {
        var tables = document.querySelectorAll('.o_sf_insp_template .o_sf_col_right .o_list_table');
        tables.forEach(function (table) {
            pinTemplateOrderColumnWidths(table);

            var thead = table.querySelector('thead');
            if (!thead || thead.querySelector('.o_sf_ta_header_row')) return;

            var baseRow = thead.querySelector('tr');
            if (!baseRow) return;

            var ths = Array.from(baseRow.querySelectorAll('th'));
            var infoIdx = -1, photoIdx = -1;

            ths.forEach(function (th, i) {
                var t = th.textContent.trim();
                if (t === 'Info')  infoIdx  = i;
                if (t === 'Photo') photoIdx = i;
            });

            if (infoIdx < 0 || photoIdx < 0) return;

            var row = document.createElement('tr');
            row.className = 'o_sf_ta_header_row';

            if (infoIdx > 0) {
                var before = document.createElement('th');
                before.colSpan = infoIdx;
                before.className = 'o_sf_ta_empty';
                before.style.setProperty('background', '#ffffff', 'important');
                before.style.setProperty('border', 'none', 'important');
                row.appendChild(before);
            }

            var label = document.createElement('th');
            label.colSpan = photoIdx - infoIdx + 1;
            label.className = 'o_sf_ta_label';
            label.textContent = 'Action Tasks';
            label.style.setProperty('background', '#ffffff', 'important');
            label.style.setProperty('text-align', 'left', 'important');
            label.style.setProperty('border', 'none', 'important');
            label.style.setProperty('padding', '6px 16px 6px 16px', 'important');
            label.style.setProperty('font-weight', '500', 'important');
            row.appendChild(label);

            var remaining = ths.length - photoIdx - 1;
            if (remaining > 0) {
                var after = document.createElement('th');
                after.colSpan = remaining;
                after.className = 'o_sf_ta_empty';
                after.style.setProperty('background', '#ffffff', 'important');
                after.style.setProperty('border', 'none', 'important');
                row.appendChild(after);
            }

            Array.from(baseRow.querySelectorAll('th')).forEach(function (th) {
                th.style.setProperty('background', '#ffffff', 'important');
                th.style.setProperty('border-top', 'none', 'important');
            });

            thead.insertBefore(row, baseRow);
        });
    }

    /* ── Row-handle icon → 3-line hamburger, matching Simply Fleet ──── */
    function styleTemplateRowHandles(form) {
        var handles = form.querySelectorAll('.o_sf_col_right .o_row_handle');
        handles.forEach(function (h) {
            if (h.querySelector('.sf-handle-icon')) return;
            h.innerHTML = '';
            var icon = document.createElement('i');
            icon.className = 'fi fi-rr-menu-burger sf-handle-icon';
            icon.style.cssText = 'font-size:12px;color:#adb5bd;display:flex;align-items:center;justify-content:center;';
            h.appendChild(icon);
        });
    }

    /* ── "This is required" message under the Inspection Form name field ── */
    function syncTemplateRequiredNameError(form) {
        var nameField = form.querySelector('.o_sf_field_block [name="name"]');
        var block     = nameField ? nameField.closest('.o_sf_field_block') : null;
        if (!block) return;

        var isInvalid = !!nameField.querySelector('.o_field_invalid') ||
                         nameField.classList.contains('o_field_invalid');
        var msg = block.querySelector('.sf-required-msg');

        if (isInvalid) {
            if (!msg) {
                msg = document.createElement('div');
                msg.className = 'sf-required-msg';
                msg.textContent = 'This is required';
                msg.style.cssText = 'color:#dc3545;font-size:12px;margin-top:4px;font-family:Inter,sans-serif;';
                block.appendChild(msg);
            }
        } else if (msg) {
            msg.remove();
        }
    }

    /* ── Suppress Odoo's field-help tooltip on the right-panel column
       headers only — a capture-phase listener on the table (an ancestor of
       the th) runs before OWL's own mouseenter handler on the th itself, so
       stopping it here blocks the tooltip without touching hover effects
       anywhere else in the form. ── */
    var _sfTaTooltipBlockedTables = new WeakSet();
    function blockTemplateColumnTooltips(form) {
        var tables = form.querySelectorAll('.o_sf_col_right .o_list_table thead');
        tables.forEach(function (thead) {
            if (_sfTaTooltipBlockedTables.has(thead)) return;
            var stop = function (e) { e.stopPropagation(); };
            thead.addEventListener('mouseenter', stop, true);
            thead.addEventListener('mouseover',  stop, true);
            _sfTaTooltipBlockedTables.add(thead);
        });
    }

    /* ── "Create a new Inspection Task" — inline popup, matching the
       real Add Inspection Task page, instead of navigating away from
       the Inspection Form builder entirely. Creates the record via a
       direct RPC (not Odoo's form/OWL machinery — this is a fully
       custom, self-contained modal), then saves the current template
       and reloads so the new task appears as a selectable checkbox in
       task_ids, auto-checking it once it does. */
    var SF_NEW_TASK_FLAG = 'sf_new_task_to_select';

    function openCreateInspectionTaskModal() {
        var overlay = document.createElement('div');
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(17,43,60,0.4);z-index:100000;display:flex;align-items:center;justify-content:center;';

        var dialog = document.createElement('div');
        dialog.style.cssText = 'background:#fff;border-radius:8px;width:600px;max-width:95vw;max-height:85vh;overflow-y:auto;box-shadow:0 10px 40px rgba(0,0,0,0.25);font-family:Inter,sans-serif;';
        dialog.addEventListener('click', function (e) { e.stopPropagation(); });

        var hdr = document.createElement('div');
        hdr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;background:#f2f4f7;height:50px;padding:0 16px;border-radius:8px 8px 0 0;';
        var hdrTitle = document.createElement('span');
        hdrTitle.textContent = 'Add Inspection Task';
        hdrTitle.style.cssText = 'font-size:18px;font-weight:700;color:#000;';
        var hdrBtns = document.createElement('div');
        hdrBtns.style.cssText = 'display:flex;gap:8px;';
        var saveBtn = document.createElement('span');
        saveBtn.textContent = 'Save';
        saveBtn.style.cssText = 'background:#1a3a52;color:#fff;border-radius:4px;padding:7px 22px;font-size:14px;font-weight:500;cursor:pointer;';
        var cancelBtn = document.createElement('span');
        cancelBtn.textContent = 'Cancel';
        cancelBtn.style.cssText = 'background:#fff;color:#212529;border:1px solid #ced4da;border-radius:4px;padding:7px 22px;font-size:14px;font-weight:500;cursor:pointer;';
        hdrBtns.appendChild(saveBtn);
        hdrBtns.appendChild(cancelBtn);
        hdr.appendChild(hdrTitle);
        hdr.appendChild(hdrBtns);

        var body = document.createElement('div');
        body.style.cssText = 'padding:16px 20px;';

        function fieldLabel(text) {
            var l = document.createElement('label');
            l.textContent = text;
            l.style.cssText = 'display:block;font-size:12px;color:#000;margin-bottom:3px;';
            return l;
        }

        var nameLabel = fieldLabel('Inspection Task');
        var nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.placeholder = 'Inspection Task Name';
        nameInput.style.cssText = 'width:100%;padding:4px 10px;border:1px solid #ced4da;border-radius:4px;font-size:14px;box-sizing:border-box;outline:none;';
        var nameErr = document.createElement('div');
        nameErr.textContent = 'This is required.';
        nameErr.style.cssText = 'display:none;color:#dc3545;font-size:12px;margin-top:2px;';
        nameInput.addEventListener('input', function () {
            if (nameInput.value.trim()) nameErr.style.display = 'none';
        });

        var actionsLabel = document.createElement('div');
        actionsLabel.textContent = 'Actions that the driver/inspector can perform on this task.';
        actionsLabel.style.cssText = 'margin-top:10px;margin-bottom:6px;font-size:12px;color:#000;';

        function actionPanel(title, desc, withSelect, selectDefault) {
            var panel = document.createElement('div');
            panel.style.cssText = 'border-bottom:1px solid #ebeef3;border-radius:6px;padding:7px 10px;margin-bottom:5px;background:#fff;box-shadow:2px 2px 4px 0px #f4f6f9;';
            var row = document.createElement('div');
            row.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:3px;';
            var chk = document.createElement('input');
            chk.type = 'checkbox';
            chk.style.accentColor = '#1a3a6c';
            var lbl = document.createElement('span');
            lbl.textContent = title;
            lbl.style.cssText = 'font-size:14px;';
            row.appendChild(chk);
            row.appendChild(lbl);
            var p = document.createElement('p');
            p.textContent = desc;
            p.style.cssText = 'color:#787985;font-size:12px;margin:0 0 6px 22px;line-height:1.3;';
            panel.appendChild(row);
            panel.appendChild(p);
            var sel = null;
            if (withSelect) {
                sel = document.createElement('select');
                sel.style.cssText = 'width:min(200px,100%);padding:4px 10px;border:1px solid #ced4da;border-radius:4px;font-size:12px;background:#f2f2f2;margin-left:22px;';
                ['optional', 'mandatory'].forEach(function (v) {
                    var o = document.createElement('option');
                    o.value = v;
                    o.textContent = v === 'optional' ? 'Optional' : 'Mandatory';
                    if (v === selectDefault) o.selected = true;
                    sel.appendChild(o);
                });
                panel.appendChild(sel);
            }
            return { panel: panel, chk: chk, sel: sel };
        }

        var pf     = actionPanel('Pass/Fail', 'Lets the driver/inspector mark this task as Pass or Fail. If the task is marked as a Fail, then the driver/inspector will have to enter the reason for failure.', true, 'mandatory');
        var info   = actionPanel('Info', 'Lets the driver/inspector enter a value for this task. Eg, for the task Tire Pressure you may want the PSI value recorded.', false);
        var photo  = actionPanel('Photo', "Lets the driver/inspector click an image while inspecting this task. This option only allows clicking of an image from the phone's camera app. It does not allow uploading older images from the phone.", true, 'mandatory');
        var actionErr = document.createElement('div');
        actionErr.textContent = 'Atleast one action is required.';
        actionErr.style.cssText = 'display:none;color:#dc3545;font-size:12px;margin:-2px 0 8px 2px;';
        [pf, info, photo].forEach(function (a) {
            a.chk.addEventListener('change', function () {
                if (pf.chk.checked || info.chk.checked || photo.chk.checked) actionErr.style.display = 'none';
            });
        });

        var instrLabel = fieldLabel('Instructions to the Driver/Inspector');
        instrLabel.style.marginTop = '10px';
        var instrInput = document.createElement('textarea');
        instrInput.placeholder = 'Instructions that the driver/inspector needs to carry out while inspecting this task';
        instrInput.style.cssText = 'width:100%;min-height:60px;padding:8px 12px;border:1px solid #ced4da;border-radius:4px;font-size:14px;box-sizing:border-box;outline:none;resize:vertical;font-family:inherit;';

        body.appendChild(nameLabel);
        body.appendChild(nameInput);
        body.appendChild(nameErr);
        body.appendChild(actionsLabel);
        body.appendChild(pf.panel);
        body.appendChild(info.panel);
        body.appendChild(photo.panel);
        body.appendChild(actionErr);
        body.appendChild(instrLabel);
        body.appendChild(instrInput);

        dialog.appendChild(hdr);
        dialog.appendChild(body);
        overlay.appendChild(dialog);
        document.body.appendChild(overlay);
        nameInput.focus();

        function close() { overlay.remove(); }
        cancelBtn.addEventListener('click', close);
        overlay.addEventListener('click', close);

        saveBtn.addEventListener('click', function () {
            var nameOk = !!nameInput.value.trim();
            var actionOk = pf.chk.checked || info.chk.checked || photo.chk.checked;
            nameErr.style.display   = nameOk   ? 'none' : 'block';
            actionErr.style.display = actionOk ? 'none' : 'block';
            if (!nameOk || !actionOk) return;

            saveBtn.style.opacity = '0.6';
            saveBtn.style.pointerEvents = 'none';

            fetch('/web/dataset/call_kw', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                    jsonrpc: '2.0',
                    id: Date.now(),
                    method: 'call',
                    params: {
                        model:  'simply.fleet.inspection.task',
                        method: 'create',
                        args:   [{
                            name:              nameInput.value.trim(),
                            has_pass_fail:     pf.chk.checked,
                            pass_fail_mandatory: pf.sel.value,
                            has_info:          info.chk.checked,
                            has_photo:         photo.chk.checked,
                            photo_mandatory:   photo.sel.value,
                            instructions:      instrInput.value,
                        }],
                        kwargs: { context: {} },
                    },
                }),
            })
            .then(function (r) { return r.json(); })
            .then(function (res) {
                if (res.error) {
                    var msg = (res.error.data && res.error.data.message) || res.error.message || 'Could not create task.';
                    alert(msg);
                    saveBtn.style.opacity = '';
                    saveBtn.style.pointerEvents = '';
                    return;
                }
                var newId = res.result;
                sessionStorage.setItem(SF_NEW_TASK_FLAG, JSON.stringify({
                    id: newId,
                    name: nameInput.value.trim(),
                }));
                close();
                /* Persist any pending edits on the template being built
                   before reloading, so they aren't lost. Poll for the
                   real save button to disappear (Odoo's own dirty→clean
                   signal) instead of reloading after a blind fixed delay
                   — reloading while that save RPC is still in flight
                   triggers Odoo's own save-before-unload safety net,
                   which re-submits the template and creates a duplicate
                   record from this one click. */
                var realSave = document.querySelector('.o_form_button_save');
                if (realSave) {
                    realSave.click();
                    var elapsed = 0;
                    var pollInterval = 150;
                    var maxWait = 10000;
                    var poll = setInterval(function () {
                        elapsed += pollInterval;
                        var stillSaving = document.querySelector('.o_form_button_save');
                        if (!stillSaving || elapsed >= maxWait) {
                            clearInterval(poll);
                            window.location.reload();
                        }
                    }, pollInterval);
                } else {
                    window.location.reload();
                }
            })
            .catch(function (err) {
                alert('Error creating task: ' + err.message);
                saveBtn.style.opacity = '';
                saveBtn.style.pointerEvents = '';
            });
        });
    }

    /* After reloading post-create, auto-check the new task's checkbox in
       task_ids once it's available (called every tick from
       setupInspectionTemplateForm, so it naturally waits for the field's
       checkboxes to actually render). */
    function trySelectPendingNewTask(form) {
        var raw = sessionStorage.getItem(SF_NEW_TASK_FLAG);
        if (!raw) return;
        var pending;
        try { pending = JSON.parse(raw); } catch (e) { sessionStorage.removeItem(SF_NEW_TASK_FLAG); return; }

        var taskField = form.querySelector('[name="task_ids"]');
        if (!taskField) return;

        var items = taskField.querySelectorAll('.o_checkbox, .form-check');
        for (var i = 0; i < items.length; i++) {
            var lbl = items[i].querySelector('label');
            var chk = items[i].querySelector('input[type="checkbox"]');
            if (lbl && chk && !chk.checked && lbl.textContent.trim() === pending.name) {
                chk.click();
                sessionStorage.removeItem(SF_NEW_TASK_FLAG);
                return;
            }
        }
    }

    /* CSS overflow/scrollbar tweaks on the task_ids checklist weren't
       taking effect reliably, so scroll it directly via JS instead of
       depending on the browser's native wheel-scroll behaviour for this
       nested box (which can get intercepted/chained to a parent
       scroller instead of scrolling this element). */
    function ensureTaskChecklistScrolls(form) {
        var box = form.querySelector('[name="task_ids"]');
        if (!box || box._sfScrollWired) return;
        box._sfScrollWired = true;
        box.style.setProperty('overflow-y', 'auto', 'important');
        box.style.setProperty('max-height', '400px', 'important');
        box.addEventListener('wheel', function (e) {
            e.preventDefault();
            e.stopPropagation();
            box.scrollTop += e.deltaY;
        }, { passive: false });
    }

    function setupInspectionTemplateForm() {
        var form = document.querySelector('.o_sf_insp_template');
        if (!form) {
            var old = document.getElementById(SF_TMPL_SEARCH_ID);
            if (old && old.parentNode) old.parentNode.removeChild(old);
            return;
        }

        injectTemplateActionTasksHeader();
        trySelectPendingNewTask(form);
        ensureTaskChecklistScrolls(form);
        syncTemplateRequiredNameError(form);
        styleTemplateRowHandles(form);
        blockTemplateColumnTooltips(form);

        /* De-bold the "Signature/Odometer is mandatory" checkbox labels —
           Odoo's own field-label CSS wins the specificity fight in the
           stylesheet, so force it inline instead. */
        var mandatorySettings = form.querySelector('.o_sf_mandatory_settings');
        if (mandatorySettings) {
            mandatorySettings.querySelectorAll('label').forEach(function (lbl) {
                lbl.style.setProperty('font-weight', '400', 'important');
            });
        }

        /* Removing a task from task_ids when its row is deleted from the
           right panel is handled precisely, by name-and-index, at the
           moment of the click in syncRightPanelDeleteBtns's × button
           handler. A previous generic version of this also ran here on
           every 400ms tick, text-matching checked boxes against whatever
           the right panel currently rendered — but that's exactly the
           kind of check that races the right panel's async onchange
           update and silently unchecks valid, just-made selections
           before the user gets to Save. Removed; the × button handler
           is the only place task removal should happen. */
        var rightPanel = form.querySelector('.o_sf_col_right');

        /* 1 ── Hide right-panel thead when no tasks are selected */
        if (rightPanel) {
            var thead   = rightPanel.querySelector('.o_list_table thead');
            var hasRows = !!rightPanel.querySelector('.o_data_row');
            if (thead) {
                if (hasRows) {
                    thead.style.removeProperty('display');
                } else {
                    thead.style.setProperty('display', 'none', 'important');
                }
            }
        }

        /* 2 ── × button styled via injected CSS (injectDeleteBtnCSS) */
        document.querySelectorAll('.' + SF_RDEL_CLASS).forEach(function (b) { b.remove(); });

        /* 3 ── Inject search input above task_ids checkboxes */
        var taskField = form.querySelector('[name="task_ids"]');
        if (!taskField) return;

        var existing = document.getElementById(SF_TMPL_SEARCH_ID);

        /* Remove if it's no longer positioned directly before taskField */
        if (existing) {
            if (existing.parentNode !== taskField.parentNode ||
                    existing.nextElementSibling !== taskField) {
                existing.parentNode.removeChild(existing);
                existing = null;
            }
        }

        /* 3 ── "Create a new Inspection Task" link inside the list */
        var existingCreateLink = taskField.querySelector('.sf-create-task-link');
        if (!existingCreateLink) {
            var createLink = document.createElement('div');
            createLink.className = 'sf-create-task-link';
            createLink.textContent = 'Create a new Inspection Task';
            createLink.style.cssText = [
                'padding:8px 0 8px 17px;',
                'color:#0d6efd;',
                'font-size:13px;',
                'cursor:pointer;',
                'font-family:Inter,sans-serif;',
                'background:#eff6ff;',
                'border-bottom:1px solid #f0f0f0;',
                'margin-bottom:4px;',
            ].join('');
            createLink.addEventListener('mouseenter', function () {
                createLink.style.textDecoration = 'underline';
            });
            createLink.addEventListener('mouseleave', function () {
                createLink.style.textDecoration = 'none';
            });
            createLink.addEventListener('click', function () {
                openCreateInspectionTaskModal(taskField);
            });
            /* Insert as first child inside the field's inner div */
            var innerList = taskField.querySelector('div') || taskField;
            innerList.insertBefore(createLink, innerList.firstChild);
        }

        if (!existing) {
            var wrap = document.createElement('div');
            wrap.id = SF_TMPL_SEARCH_ID;
            wrap.style.cssText = 'margin-bottom:0;width:100%;';

            var inp = document.createElement('input');
            inp.type = 'text';
            inp.placeholder = 'Select or Create an Inspection Task';
            inp.style.cssText = [
                'width:100%;',
                'padding:8px 12px;',
                'border:1px solid #ced4da;',
                'border-bottom:none;',
                'border-radius:4px 4px 0 0;',
                'font-size:13px;',
                'color:#212529;',
                'background:#fff;',
                'box-sizing:border-box;',
                'outline:none;',
                'font-family:Inter,sans-serif;',
            ].join('');

            inp.addEventListener('focus', function () {
                inp.style.setProperty('border-color', '#86b7fe', 'important');
            });
            inp.addEventListener('blur', function () {
                inp.style.setProperty('border-color', '#ced4da', 'important');
            });
            inp.addEventListener('input', function () {
                filterTemplateCheckboxes(inp.value, taskField);
            });

            wrap.appendChild(inp);
            taskField.parentNode.insertBefore(wrap, taskField);
        } else {
            /* Re-apply filter after Odoo re-renders the checkbox list */
            var currentInp = existing.querySelector('input');
            if (currentInp && currentInp.value) {
                filterTemplateCheckboxes(currentInp.value, taskField);
            }
        }
    }

    /* ═══════════════════════════════════════════════════════════════
       Inspection Template LIST — proxy btn + title + filter + kebab
    ═══════════════════════════════════════════════════════════════ */

    var TMPL_PROXY_ID  = 'sf-tmpl-list-add-btn';
    var TMPL_FILTER_ID = 'sf-tmpl-list-filter';
    var TMPL_TITLE_ID  = 'sf-tmpl-list-title';
    /* Set right when "Add Inspection Form" is clicked and held for a grace
       period — the old list DOM can still be mounted (and visible) for a
       moment after the click, before Odoo swaps in the form view, so a
       tick landing in that gap would otherwise re-show the list header. */
    var _sfTmplCreating = false;

    /* ── Inject CSS to hide native CP elements on template list ── */
    function injectTemplateCPCSS() {
        var id = 'sf-tmpl-cp-style';
        var existing = document.getElementById(id);
        if (existing) existing.remove(); /* always re-inject so edits take effect */
        var s = document.createElement('style');
        s.id = id;
        s.textContent = [
            /* New button — covers all Odoo 17 CP button containers */
            'body.sf-tmpl-list .o_control_panel .o_cp_buttons           { display: none !important; }',
            'body.sf-tmpl-list .o_control_panel .o_control_panel_actions { display: none !important; }',
            'body.sf-tmpl-list .o_control_panel button.btn-primary        { display: none !important; }',
            'body.sf-tmpl-list .o_control_panel .btn-primary              { display: none !important; }',
            /* Search bar */
            'body.sf-tmpl-list .o_control_panel .o_searchview             { display: none !important; }',
            'body.sf-tmpl-list .o_control_panel .o_cp_bottom              { display: none !important; }',
            'body.sf-tmpl-list .o_control_panel .o_search_panel           { display: none !important; }',
            /* Breadcrumb text */
            'body.sf-tmpl-list .o_control_panel .o_breadcrumb             { display: none !important; }',
            'body.sf-tmpl-list .o_control_panel .o_breadcrumb .o_breadcrumb_item, body.sf-tmpl-list .o_control_panel .o_breadcrumb span, body.sf-tmpl-list .o_control_panel .o_breadcrumb a { color: #000000 !important; font-size: 18px !important; font-weight: 500 !important; font-family: Inter, sans-serif !important; }',
            /* Pager + action menus */
            'body.sf-tmpl-list .o_control_panel .o_pager                  { visibility: hidden !important; }',
            'body.sf-tmpl-list .o_control_panel .o_cp_action_menus        { display: none !important; }',
            /* Make the header bar taller */
            'body.sf-tmpl-list .o_control_panel { min-height: 45px !important; }',
            'body.sf-tmpl-list .o_control_panel .o_control_panel_main, body.sf-tmpl-list .o_control_panel .o_cp_top { min-height: 45px !important; }',
        ].join('\n');
        document.head.appendChild(s);
    }

    /* ── "Inspection Forms" fixed-position title ─────────────── */
    function syncTemplateTitle(cp) {
        var titleEl = document.getElementById(TMPL_TITLE_ID);
        if (!titleEl) {
            titleEl = document.createElement('div');
            titleEl.id = TMPL_TITLE_ID;
            titleEl.textContent = 'Inspection Forms';
            Object.assign(titleEl.style, {
                position:      'fixed',
                zIndex:        '9998',
                fontSize:      '18px',
                fontWeight:    '500',
                color:         '#000000',
                fontFamily:    'Inter, sans-serif',
                display:       'flex',
                alignItems:    'center',
                pointerEvents: 'none',
            });
            document.body.appendChild(titleEl);
        }
        /* Always enforce styles in case element was created by old code */
        titleEl.style.fontSize   = '18px';
        titleEl.style.fontWeight = '500';
        titleEl.style.color      = '#000000';
        titleEl.style.fontFamily = 'Inter, sans-serif';

        var rect = cp.getBoundingClientRect();
        var btnH = 28;
        titleEl.style.top  = Math.round(rect.top + (rect.height - 18) / 2) + 'px';
        titleEl.style.left = Math.round(rect.left + 16) + 'px';
    }

    /* ── Proxy "Add Inspection Form" button (fixed, top-right) ── */
    function getTemplateProxy() {
        var btn = document.getElementById(TMPL_PROXY_ID);
        if (btn) return btn;

        btn = document.createElement('button');
        btn.id   = TMPL_PROXY_ID;
        btn.type = 'button';
        btn.textContent = 'Add Inspection Form';

        Object.assign(btn.style, {
            position:     'fixed',
            zIndex:       '9999',
            display:      'none',
            alignItems:   'center',
            background:   '#205375',
            color:        '#ffffff',
            border:       'none',
            borderRadius: '4px',
            padding:      '0 10px',
            fontSize:     '14px',
            fontFamily:   'Inter, sans-serif',
            fontWeight:   '400',
            height:       '32px',
            lineHeight:   '32px',
            cursor:       'pointer',
            whiteSpace:   'nowrap',
        });

        btn.addEventListener('mouseenter', function () { btn.style.background = '#184460'; });
        btn.addEventListener('mouseleave', function () { btn.style.background = '#205375'; });

        btn.addEventListener('click', function () {
            var real = document.querySelector('.o_control_panel .btn-primary');
            if (real) real.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            /* Hide immediately — don't wait for the next refresh tick,
               which can be delayed or skipped across this SPA transition. */
            btn.style.display = 'none';
            var titleEl = document.getElementById(TMPL_TITLE_ID);
            if (titleEl) titleEl.remove();
            document.body.classList.remove('sf-tmpl-list');
            _sfTmplCreating = true;
            setTimeout(function () { _sfTmplCreating = false; }, 2000);
        });

        document.body.appendChild(btn);
        return btn;
    }

    function syncTemplateProxyButton() {
        injectTemplateCPCSS();

        var proxy   = getTemplateProxy();
        var treeEl  = document.querySelector('.o_sf_insp_template_tree');
        /* Odoo keeps the previous list controller mounted off-screen for the
           breadcrumb cache, so a mere querySelector match isn't enough — make
           sure the tree is actually the visible/rendered view. */
        var inView  = !_sfTmplCreating && treeEl && treeEl.offsetParent !== null && !document.querySelector('.o_sf_insp_template');
        var cp      = document.querySelector('.o_control_panel');

        if (!inView || !cp) {
            proxy.style.display = 'none';
            document.body.classList.remove('sf-tmpl-list');
            var titleEl = document.getElementById(TMPL_TITLE_ID);
            if (titleEl) titleEl.remove();
            return;
        }

        document.body.classList.add('sf-tmpl-list');

        var rect = cp.getBoundingClientRect();
        if (rect.height === 0) { setTimeout(syncTemplateProxyButton, 150); return; }

        syncTemplateTitle(cp);

        var btnH = 32;
        proxy.style.top     = Math.round(rect.top + (rect.height - btnH) / 2 + 2) + 'px';
        proxy.style.right   = '16px';
        proxy.style.display = 'flex';
    }

    /* ── "Filter By Keyword" bar ─────────────────────────────── */
    function ensureTemplateListFilter() {
        var treeEl = document.querySelector('.o_sf_insp_template_tree');
        var inView = !_sfTmplCreating && treeEl && treeEl.offsetParent !== null && !document.querySelector('.o_sf_insp_template');

        if (!inView) {
            var old = document.getElementById(TMPL_FILTER_ID);
            if (old) { filterTemplateListRows(''); old.parentNode.removeChild(old); }
            return;
        }

        if (document.getElementById(TMPL_FILTER_ID)) {
            /* Re-apply active filter after re-render */
            var inp = document.querySelector('#' + TMPL_FILTER_ID + ' input');
            if (inp && inp.value) filterTemplateListRows(inp.value.toLowerCase());
            var existingBar = document.getElementById(TMPL_FILTER_ID);
            existingBar.style.padding = '8px 16px 8px 4px';
            var existingInp = existingBar.querySelector('input');
            if (existingInp) { existingInp.style.width='150px'; existingInp.style.padding='4px 8px'; existingInp.style.fontSize='12px'; existingInp.style.marginLeft='10px'; }
            return;
        }

        var cp = document.querySelector('.o_control_panel');
        if (!cp || !cp.parentNode) return;

        var bar = document.createElement('div');
        bar.id = TMPL_FILTER_ID;
        bar.style.cssText = 'padding:8px 16px 8px 4px;margin-top:-2px;background:#ffffff;display:flex;align-items:center;justify-content:space-between;';

        var input = document.createElement('input');
        input.className   = 'sf-tmpl-list-filter-input';
        input.type        = 'text';
        input.placeholder = 'Filter By Keyword';
        input.style.cssText = [
            'width:150px;',
            'margin-left:10px;',
            'padding:4px 8px;',
            'border:1px solid #dee2e6;',
            'border-radius:4px;',
            'font-size:12px;',
            'font-family:Inter,sans-serif;',
            'color:#333;',
            'outline:none;',
        ].join('');

        input.addEventListener('focus', function () { input.style.borderColor = '#86b7fe'; });
        input.addEventListener('blur',  function () { input.style.borderColor = '#dee2e6'; });
        input.addEventListener('input', function () { filterTemplateListRows(input.value.toLowerCase()); });

        /* ── Top-right ⋮ button (matches row kebabs) ── */
        var topKebabWrap = document.createElement('div');
        topKebabWrap.className = 'o_sf_km_wrap sf-tmpl-list-more-wrap';

        var topKebabBtn = document.createElement('button');
        topKebabBtn.className = 'o_sf_km_btn sf-top-km-btn';
        topKebabBtn.type = 'button';
        topKebabBtn.title = 'Actions';
        topKebabBtn.innerHTML = '&#8942;';

        var topKebabDrop = document.createElement('div');
        topKebabDrop.className = 'o_sf_km_drop';
        topKebabDrop.style.cssText = 'right:0;left:auto;';

        var selectAllBtn = document.createElement('button');
        selectAllBtn.className = 'o_sf_km_item';
        selectAllBtn.type = 'button';
        selectAllBtn.textContent = 'Select All';
        selectAllBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            topKebabDrop.classList.remove('o_sf_km_open');
            var headerCb = document.querySelector('.o_sf_insp_template_tree thead input[type="checkbox"]');
            if (headerCb) { headerCb.click(); }
        });

        topKebabDrop.appendChild(selectAllBtn);
        topKebabWrap.appendChild(topKebabBtn);
        topKebabWrap.appendChild(topKebabDrop);

        topKebabBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            e.preventDefault();
            var wasOpen = topKebabDrop.classList.contains('o_sf_km_open');
            document.querySelectorAll('.o_sf_km_drop.o_sf_km_open').forEach(function (d) {
                d.classList.remove('o_sf_km_open');
            });
            if (!wasOpen) topKebabDrop.classList.add('o_sf_km_open');
        });

        /* Delete Selected — same swap-in-place pattern as the Inspection
           Tasks list: replaces the filter input/⋮ menu when 1+ rows are
           checked. */
        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'sf-tmpl-list-delete-btn';
        delBtn.textContent = 'Delete Selected';
        Object.assign(delBtn.style, {
            display:      'none',
            height:       '32px',
            padding:      '0 14px',
            border:       '1px solid #dee2e6',
            borderRadius: '4px',
            background:   '#ffffff',
            color:        '#212529',
            fontSize:     '13px',
            fontFamily:   'Inter, sans-serif',
            cursor:       'pointer',
            marginLeft:   '10px',
        });
        delBtn.addEventListener('mouseenter', function () { delBtn.style.background = '#f1f3f5'; });
        delBtn.addEventListener('mouseleave', function () { delBtn.style.background = '#ffffff'; });
        delBtn.addEventListener('click', onDeleteSelectedTemplatesClick);

        bar.appendChild(delBtn);
        bar.appendChild(input);
        bar.appendChild(topKebabWrap);
        cp.parentNode.insertBefore(bar, cp.nextSibling);
    }

    /* ── Bulk "Delete Selected" for the Inspection Templates list ─── */
    function getSelectedTemplateRows() {
        var all = document.querySelectorAll('.o_sf_insp_template_tree tbody tr.o_data_row');
        return Array.prototype.filter.call(all, function (row) {
            if (row.classList.contains('o_data_row_selected')) return true;
            var cb = row.querySelector('td.o_list_record_selector input[type="checkbox"]');
            return !!(cb && cb.checked);
        });
    }

    function updateTemplateSelectionBar() {
        var bar = document.getElementById(TMPL_FILTER_ID);
        if (!bar) return;
        var delBtn   = bar.querySelector('.sf-tmpl-list-delete-btn');
        var input    = bar.querySelector('.sf-tmpl-list-filter-input');
        var moreWrap = bar.querySelector('.sf-tmpl-list-more-wrap');
        if (!delBtn) return;

        var hasSelection = getSelectedTemplateRows().length > 0;
        delBtn.style.display   = hasSelection ? 'inline-flex' : 'none';
        if (input)    input.style.display    = hasSelection ? 'none' : '';
        if (moreWrap) moreWrap.style.display = hasSelection ? 'none' : '';

        var headerCb = document.querySelector(
            '.o_sf_insp_template_tree thead th.o_list_record_selector input[type="checkbox"]'
        );
        if (headerCb) {
            var totalRows = document.querySelectorAll('.o_sf_insp_template_tree tbody tr.o_data_row').length;
            var selCount  = getSelectedTemplateRows().length;
            headerCb.indeterminate = selCount > 0 && selCount < totalRows;
        }
    }

    function onDeleteSelectedTemplatesClick() {
        var rows = getSelectedTemplateRows();
        if (!rows.length) return;
        showSfConfirmDialog('Are you sure you want to delete these records?', function () {
            deleteSelectedTemplates();
        });
    }

    /* Resolves real record ids via SF_TMPL_ID_MAP (name → id) and unlinks
       directly, mirroring the single-row template delete above — no
       proxying through Odoo's own "Actions ▾ → Delete" menu, whose native
       confirmation dialog ("Bye-bye, record!") can't be reliably
       suppressed once opened. */
    function deleteSelectedTemplates() {
        var rows = getSelectedTemplateRows();
        if (!rows.length) return;

        function rpc(model, method, args, kwargs) {
            return fetch('/web/dataset/call_kw', {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({
                    jsonrpc: '2.0', id: Date.now(), method: 'call',
                    params: { model: model, method: method, args: args, kwargs: kwargs || {} },
                }),
            }).then(function (r) { return r.json(); });
        }

        var names = rows.map(function (row) {
            var nameCell = row.querySelector('td[name="name"]') || row.querySelector('td.o_data_cell');
            return nameCell ? nameCell.textContent.trim() : '';
        }).filter(Boolean);

        var ids = [];
        var missing = [];
        names.forEach(function (n) {
            if (SF_TMPL_ID_MAP[n]) ids.push(SF_TMPL_ID_MAP[n]);
            else missing.push(n);
        });

        function finish() {
            if (!ids.length) {
                alert('Record(s) not found. Please refresh and try again.');
                return;
            }
            /* Any Inspection Schedule pointing at these forms must be
               removed first, or Postgres' FK constraint blocks the delete
               — same dependency cleanup as the single-row delete above. */
            rpc('simply.fleet.inspection.schedule', 'search', [[['template_id', 'in', ids]]])
              .then(function (res) {
                  var schedIds = (res.result || []);
                  if (!schedIds.length) return { result: true };
                  return rpc('simply.fleet.inspection.schedule', 'unlink', [schedIds]);
              })
              .then(function (res) {
                  if (res.error) throw res;
                  return rpc('simply.fleet.inspection.template', 'unlink', [ids]);
              })
              .then(function (res) {
                  if (res.error) {
                      alert('Delete failed: ' + (res.error.data && res.error.data.message || res.error.message || 'Unknown'));
                  } else {
                      window.location.reload();
                  }
              })
              .catch(function (err) {
                  var msg = (err && err.error && (err.error.data && err.error.data.message || err.error.message)) || (err && err.message) || 'Unknown';
                  alert('Delete failed: ' + msg);
              });
        }

        if (!missing.length) { finish(); return; }
        rpc('simply.fleet.inspection.template', 'search_read', [[['name', 'in', missing]]], { fields: ['id'] })
          .then(function (res) {
              (res.result || []).forEach(function (rec) { ids.push(rec.id); });
              finish();
          })
          .catch(finish);
    }

    function filterTemplateListRows(keyword) {
        document.querySelectorAll('.o_sf_insp_template_tree .o_data_row').forEach(function (row) {
            var text = row.textContent.toLowerCase();
            row.style.display = (!keyword || text.indexOf(keyword) !== -1) ? '' : 'none';
        });
    }

    /* ── ⋮ Fixed-position row dots for template list ────────── */
    var SF_TMPL_DOT = 'sf-tmpl-dot';
    var SF_TMPL_ID_MAP = {};  /* name → numeric id cache */

    var _sfTmplIdMapLoading = false;
    var _sfTmplIdMapLoadedAt = 0;
    function loadTemplateIdMap() {
        if (_sfTmplIdMapLoading) return;
        if (Date.now() - _sfTmplIdMapLoadedAt < 15000) return;
        _sfTmplIdMapLoading = true;
        fetch('/web/dataset/call_kw', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
                jsonrpc: '2.0', id: 1, method: 'call',
                params: {
                    model:  'simply.fleet.inspection.template',
                    method: 'search_read',
                    args:   [[]],
                    kwargs: { fields: ['id', 'name'], limit: 1000 },
                },
            }),
        }).then(function(r) { return r.json(); })
          .then(function(res) {
              if (res.result) {
                  SF_TMPL_ID_MAP = {};
                  res.result.forEach(function(rec) {
                      SF_TMPL_ID_MAP[rec.name.trim()] = rec.id;
                  });
              }
          }).catch(function() {})
          .finally(function() {
              _sfTmplIdMapLoading = false;
              _sfTmplIdMapLoadedAt = Date.now();
          });
    }

    function makeTemplateDotBtn(row, recordId) {
        var wrap = document.createElement('div');
        wrap.className = SF_TMPL_DOT;
        wrap.setAttribute('data-rid', recordId);
        Object.assign(wrap.style, {
            position: 'fixed',
            right:    '60px',
            zIndex:   '9998',
            display:  'none',
        });

        var btn = document.createElement('button');
        btn.innerHTML = '&#8942;';
        btn.title = 'Actions';
        Object.assign(btn.style, {
            background:   '#ffffff',
            border:       '1px solid #b2b2b2',
            cursor:       'pointer',
            fontSize:     '16px',
            color:        '#333333',
            padding:      '2px 8px',
            borderRadius: '4px',
            lineHeight:   '1',
            display:      'block',
        });
        btn.addEventListener('mouseenter', function () { btn.style.background = '#f1f3f5'; });
        btn.addEventListener('mouseleave', function () { btn.style.background = '#ffffff'; });

        var menu = document.createElement('div');
        menu.className = 'sf-tmpl-menu';
        Object.assign(menu.style, {
            display:      'none',
            position:     'absolute',
            right:        '0',
            top:          'calc(100% + 4px)',
            background:   '#fff',
            border:       '1px solid #dee2e6',
            borderRadius: '4px',
            boxShadow:    '0 4px 12px rgba(0,0,0,.15)',
            zIndex:       '10000',
            minWidth:     '110px',
            overflow:     'hidden',
        });

        [
            { label: 'Edit',   color: '#333333' },
            { label: 'Delete', color: '#dc3545' },
        ].forEach(function (it) {
            var item = document.createElement('div');
            item.textContent = it.label;
            Object.assign(item.style, {
                padding:    '8px 14px',
                cursor:     'pointer',
                fontSize:   '13px',
                color:      it.color,
                fontFamily: 'Inter, sans-serif',
                whiteSpace: 'nowrap',
            });
            item.addEventListener('mouseenter', function () { item.style.background = '#f8f9fa'; });
            item.addEventListener('mouseleave', function () { item.style.background = ''; });
            item.addEventListener('click', function (e) {
                e.stopPropagation();
                menu.style.display = 'none';
                var rid = row.getAttribute('data-id') || recordId;
                if (it.label === 'Edit') {
                    /* Click the first data cell — Odoo navigates to form view.
                       Bypass the capture-phase row-open blocker (rows should
                       only open via this Edit action) just for this one
                       synthetic click. */
                    var firstCell = row.querySelector('td.o_data_cell');
                    if (firstCell) {
                        window._sfAllowRowOpen = true;
                        firstCell.click();
                        window._sfAllowRowOpen = false;
                    } else {
                        window._sfAllowRowOpen = true;
                        row.click();
                        window._sfAllowRowOpen = false;
                    }
                } else {
                    /* Custom confirmation popup */
                    var overlay = document.createElement('div');
                    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.4);z-index:99999;display:flex;align-items:center;justify-content:center;';
                    var modal = document.createElement('div');
                    modal.style.cssText = 'background:#fff;border-radius:8px;padding:28px 24px 20px;max-width:340px;width:90%;box-shadow:0 8px 32px rgba(0,0,0,0.18);position:relative;font-family:Inter,sans-serif;';
                    var closeBtn = document.createElement('button');
                    closeBtn.innerHTML = '&times;';
                    closeBtn.style.cssText = 'position:absolute;top:10px;right:14px;background:none;border:none;font-size:18px;cursor:pointer;color:#666;line-height:1;';
                    var icon = document.createElement('div');
                    icon.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#4a90e2" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
                    icon.style.cssText = 'margin-bottom:12px;';
                    var msg = document.createElement('p');
                    msg.textContent = 'Deleting this inspection form will also delete any inspection schedules and submissions associated with it. Are you sure you want to delete this form?';
                    msg.style.cssText = 'font-size:14px;color:#333;line-height:1.5;margin:0 0 20px;';
                    var btnRow = document.createElement('div');
                    btnRow.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;';
                    var noBtn = document.createElement('button');
                    noBtn.textContent = 'No';
                    noBtn.style.cssText = 'padding:8px 22px;border:1px solid #dee2e6;border-radius:4px;background:#fff;font-size:14px;cursor:pointer;font-family:Inter,sans-serif;color:#333;';
                    var yesBtn = document.createElement('button');
                    yesBtn.textContent = 'Yes';
                    yesBtn.style.cssText = 'padding:8px 22px;border:none;border-radius:4px;background:#205375;color:#fff;font-size:14px;cursor:pointer;font-family:Inter,sans-serif;';
                    function closeModal() { document.body.removeChild(overlay); }
                    closeBtn.addEventListener('click', closeModal);
                    noBtn.addEventListener('click', closeModal);
                    yesBtn.addEventListener('click', function () {
                        closeModal();
                        var nameCell = row.querySelector('td[name="name"]') || row.querySelector('td.o_data_cell');
                        var rowName = nameCell ? nameCell.textContent.trim() : '';

                        function rpc(model, method, args, kwargs) {
                            return fetch('/web/dataset/call_kw', {
                                method:  'POST',
                                headers: { 'Content-Type': 'application/json' },
                                credentials: 'same-origin',
                                body: JSON.stringify({
                                    jsonrpc: '2.0', id: Date.now(), method: 'call',
                                    params: { model: model, method: method, args: args, kwargs: kwargs || {} },
                                }),
                            }).then(function (r) { return r.json(); });
                        }

                        function doUnlink(numId) {
                            /* Any Vehicle Inspection Schedule pointing at this
                               form must be removed first, or Postgres' FK
                               constraint blocks the delete. Clear those out,
                               then delete the form itself. */
                            rpc('simply.fleet.inspection.schedule', 'search', [[['template_id', '=', numId]]])
                              .then(function (res) {
                                  var schedIds = (res.result || []);
                                  if (!schedIds.length) return { result: true };
                                  return rpc('simply.fleet.inspection.schedule', 'unlink', [schedIds]);
                              })
                              .then(function (res) {
                                  if (res.error) throw res;
                                  return rpc('simply.fleet.inspection.template', 'unlink', [[numId]]);
                              })
                              .then(function (res) {
                                  if (res.error) {
                                      alert('Delete failed: ' + (res.error.data && res.error.data.message || res.error.message || 'Unknown'));
                                  } else {
                                      window.location.reload();
                                  }
                              })
                              .catch(function (err) {
                                  var msg = (err && err.error && (err.error.data && err.error.data.message || err.error.message)) || (err && err.message) || 'Unknown';
                                  alert('Delete failed: ' + msg);
                              });
                        }

                        var cachedId = SF_TMPL_ID_MAP[rowName];
                        if (cachedId) { doUnlink(cachedId); return; }

                        /* Cache miss (map not loaded yet / stale) — resolve
                           the id fresh by name instead of just failing. */
                        fetch('/web/dataset/call_kw', {
                            method:  'POST',
                            headers: { 'Content-Type': 'application/json' },
                            credentials: 'same-origin',
                            body: JSON.stringify({
                                jsonrpc: '2.0', id: Date.now(), method: 'call',
                                params: {
                                    model:  'simply.fleet.inspection.template',
                                    method: 'search_read',
                                    args:   [[['name', '=', rowName]]],
                                    kwargs: { fields: ['id'], limit: 1 },
                                },
                            }),
                        }).then(function (r) { return r.json(); })
                          .then(function (res) {
                              if (res.result && res.result.length) {
                                  doUnlink(res.result[0].id);
                              } else {
                                  alert('Record not found. Please refresh the page and try again.');
                              }
                          })
                          .catch(function (err) { alert('Delete error: ' + err.message); });
                    });
                    btnRow.appendChild(noBtn);
                    btnRow.appendChild(yesBtn);
                    modal.appendChild(closeBtn);
                    modal.appendChild(icon);
                    modal.appendChild(msg);
                    modal.appendChild(btnRow);
                    overlay.appendChild(modal);
                    document.body.appendChild(overlay);
                }
            });
            menu.appendChild(item);
        });

        btn.addEventListener('click', function (e) {
            e.stopPropagation();
            var wasOpen = menu.style.display !== 'none';
            var willOpen = !wasOpen;
            document.querySelectorAll('.sf-tmpl-menu').forEach(function (m) {
                m.style.display = 'none';
            });
            menu.style.display = willOpen ? 'block' : 'none';
            if (willOpen) {
                /* Flip the menu upward when opening it near the bottom of
                   the viewport (e.g. the list's last row) would otherwise
                   clip "Delete" past the visible area — same fix already
                   applied to the Inspection Tasks list's row kebab. */
                var btnRect = btn.getBoundingClientRect();
                var spaceBelow = window.innerHeight - btnRect.bottom;
                if (spaceBelow < 100) {
                    menu.style.top = 'auto';
                    menu.style.bottom = 'calc(100% + 4px)';
                } else {
                    menu.style.top = 'calc(100% + 4px)';
                    menu.style.bottom = 'auto';
                }
            }
            /* Boost this row's own wrap to the very front instead of
               hiding every other row's dot — same approach as the
               Inspection Tasks list. */
            document.querySelectorAll('.' + SF_TMPL_DOT).forEach(function (w) {
                w.style.zIndex = (w === wrap && willOpen) ? '100000' : '9998';
            });
        });

        wrap.appendChild(btn);
        wrap.appendChild(menu);
        document.body.appendChild(wrap);
        return wrap;
    }

    function syncTemplateDotPositions() {
        /* ── Guard: if a menu is open, only reposition — never wipe ── */
        var anyMenuOpen = false;
        document.querySelectorAll('.sf-tmpl-menu').forEach(function (m) {
            if (m.style.display === 'block') anyMenuOpen = true;
        });
        if (anyMenuOpen) {
            /* Match each dot to its row by the row's own stable id, not
               array index — index-matching breaks (snapping a dot to a
               completely wrong row, e.g. up near the header) as soon as
               the two lists' order/count can drift apart, such as while
               filtering by keyword hides some rows out from under an
               open menu. */
            var dotsByRid = {};
            document.querySelectorAll('.' + SF_TMPL_DOT).forEach(function (w) {
                dotsByRid[w.getAttribute('data-rid')] = w;
            });
            var openClip = _sfTemplateDotClip();
            Array.from(document.querySelectorAll('tr.o_data_row')).forEach(function (row, idx) {
                var rid = row.getAttribute('data-id') || ('idx-' + idx);
                var dot = dotsByRid[rid];
                var rect = row.getBoundingClientRect();
                if (!dot || !rect.height) return;
                var rowMid = rect.top + rect.height / 2;
                if (openClip && (rowMid < openClip.top || rowMid > openClip.bottom)) {
                    dot.style.display = 'none';
                    return;
                }
                dot.style.display = 'flex';
                dot.style.top = Math.round(rect.top + (rect.height - 24) / 2) + 'px';
            });
            return;
        }

        /* Wipe old dots then recreate */
        document.querySelectorAll('.' + SF_TMPL_DOT).forEach(function (w) { w.remove(); });

        /* Detect page: class OR URL */
        var onPage = !!document.querySelector('.o_sf_insp_template_tree') ||
                     (window.location.href.indexOf('simply.fleet.inspection.template') !== -1 &&
                      window.location.href.indexOf('view_type=list') !== -1);
        if (!onPage) return;

        /* Broadest possible row selector */
        var rows = Array.from(document.querySelectorAll('tr.o_data_row'));
        if (!rows.length) return;

        /* Clip boundary — top: bottom of thead (header row), bottom:
           bottom of the list's own scroll box. Rows whose midpoint falls
           outside this range (e.g. behind the pagination bar, or a
           leftover row not actually within the visible table) get no
           dot at all, instead of one rendered outside the box. */
        var clip = _sfTemplateDotClip();

        rows.forEach(function (row, idx) {
            /* "-" for empty description */
            var descCell = row.querySelector('td[name="description"]');
            if (descCell && descCell.textContent.trim() === '') {
                descCell.style.color = '#adb5bd';
                if (!descCell.querySelector('.sf-empty-dash')) {
                    var dash = document.createElement('span');
                    dash.className = 'sf-empty-dash';
                    dash.textContent = '-';
                    descCell.appendChild(dash);
                }
            }

            var rect = row.getBoundingClientRect();
            if (!rect.height) return;

            var rowMid = rect.top + rect.height / 2;
            if (clip && (rowMid < clip.top || rowMid > clip.bottom)) return;

            var rid = row.getAttribute('data-id') || ('idx-' + idx);
            var wrap = makeTemplateDotBtn(row, rid);
            wrap.style.top        = Math.round(rect.top + (rect.height - 24) / 2) + 'px';
            wrap.style.display    = 'flex';
            wrap.style.alignItems = 'center';
        });
    }

    function _sfTemplateDotClip() {
        var thead = document.querySelector('.o_sf_insp_template_tree .o_list_table thead');
        var box   = document.querySelector('.o_sf_insp_template_tree .o_content') ||
                    document.querySelector('.o_sf_insp_template_tree .o_list_renderer');
        if (!thead || !box) return null;
        return { top: thead.getBoundingClientRect().bottom, bottom: box.getBoundingClientRect().bottom };
    }

    function forceTemplateRowsWhite() {
        var styleId = 'sf-tmpl-rows-white';
        var existing = document.getElementById(styleId);
        if (existing) existing.remove();
        var s = document.createElement('style');
        s.id = styleId;
        s.textContent = [
            'html body .o_sf_insp_template_tree .o_list_table { background: #ffffff !important; background-color: #ffffff !important; }',
            'html body .o_sf_insp_template_tree .o_list_table tbody { background: #ffffff !important; background-color: #ffffff !important; }',
            'html body .o_sf_insp_template_tree .o_list_table tbody tr { background: #ffffff !important; background-color: #ffffff !important; }',
            'html body .o_sf_insp_template_tree .o_list_table tbody tr:nth-child(even) { background: #ffffff !important; background-color: #ffffff !important; }',
            'html body .o_sf_insp_template_tree .o_list_table tbody tr:nth-child(odd) { background: #ffffff !important; background-color: #ffffff !important; }',
            'html body .o_sf_insp_template_tree .o_list_table .o_data_row { background: #ffffff !important; background-color: #ffffff !important; }',
            'html body .o_sf_insp_template_tree .o_list_table .o_data_row:nth-child(even) { background: #ffffff !important; background-color: #ffffff !important; }',
            'html body .o_sf_insp_template_tree .o_list_table td, html body .o_sf_insp_template_tree .o_list_table tbody td { background: #ffffff !important; background-color: #ffffff !important; }',
        ].join('\n');
        document.body.appendChild(s);
        /* Also force inline on existing rows in case CSS is overridden */
        var tree = document.querySelector('.o_sf_insp_template_tree');
        if (!tree) return;
        tree.querySelectorAll('.o_list_table, .o_list_table tbody, .o_list_table tbody tr, .o_data_row').forEach(function(el) {
            el.style.setProperty('background', '#ffffff', 'important');
            el.style.setProperty('background-color', '#ffffff', 'important');
        });
        tree.querySelectorAll('.o_list_table td').forEach(function(td) {
            td.style.setProperty('background', '#ffffff', 'important');
            td.style.setProperty('background-color', '#ffffff', 'important');
        });
    }

    function setupInspectionTemplateList() {
        syncTemplateProxyButton();
        ensureTemplateListFilter();
        updateTemplateSelectionBar();
        syncTemplateDotPositions();
        syncTemplatePagination();
        forceTemplateRowsWhite();
        loadTemplateIdMap();
    }

    /* ═══════════════════════════════════════════════════════════════
       Inspection Schedule FORM — custom header + hide chatter/oe_title
    ═══════════════════════════════════════════════════════════════ */
    /**
     * For interval / notify inputs: when value is "0" or "0.00", visually
     * blank the input so the placeholder text shows (like Simply Fleet).
     * Restores original value if user leaves the field empty.
     */
    function patchIntervalInputs(form) {
        if (!form) return;
        var inputs = form.querySelectorAll('.o_sf_intvl_group input');
        inputs.forEach(function (inp) {
            if (inp._sfPatched) return;
            inp._sfPatched = true;

            /* On initial render: blank out zero values */
            function blankIfZero() {
                var v = inp.value.trim().replace(',', '.');
                if (v === '0' || v === '0.00' || v === '0.0' || v === '') {
                    inp.value = '';
                    inp.setAttribute('data-sf-zero', '1');
                } else {
                    inp.removeAttribute('data-sf-zero');
                }
            }
            blankIfZero();

            /* On focus: blank zero so placeholder shows */
            inp.addEventListener('focus', function () {
                var v = inp.value.trim().replace(',', '.');
                if (v === '0' || v === '0.00' || v === '0.0') {
                    inp.value = '';
                }
            });

            /* On blur: if left empty, keep blank (Odoo will treat as 0) */
            inp.addEventListener('blur', function () {
                /* nothing — leave blank so placeholder stays visible */
            });

            /* Odoo only recomputes onchange-dependent fields (Schedule
               Preview, the odometer note) when this input's own "change"
               event fires — which normally only happens on blur, so
               typing a value and NOT clicking elsewhere left those
               looking stale. Fire it ourselves shortly after typing
               pauses, without requiring the field to lose focus. */
            var liveField = inp.closest('[name="interval_odometer"], [name="interval_duration_number"]');
            if (liveField) {
                var debounceTimer = null;
                inp.addEventListener('input', function () {
                    clearTimeout(debounceTimer);
                    debounceTimer = setTimeout(function () {
                        inp.dispatchEvent(new Event('change', { bubbles: true }));
                    }, 500);
                });
            }
        });
    }

    function setupInspectionScheduleForm() {
        buildFormHeader('sf-sched-form-header', function (crumb) {
            return (crumb === 'New' || !crumb) ? 'Add Inspection Schedule' : 'Edit Inspection Schedule';
        }, '.o_sf_insp_schedule');

        /* This form's header only — matches the light grey (#f2f4f7) used
           as the page background elsewhere in Simply Fleet, instead of
           buildFormHeader's shared transparent default (used by other,
           unrelated forms too). */
        var schedHdr = document.getElementById('sf-sched-form-header');
        if (schedHdr) schedHdr.style.setProperty('background', '#f2f4f7', 'important');

        var form = document.querySelector('.o_sf_insp_schedule');
        if (!form) return;

        /* Hide chatter if it sits inside the same form view */
        var fv = form.closest('.o_form_view');
        if (fv) {
            var chatter = fv.querySelector('.oe_chatter');
            if (chatter) chatter.style.setProperty('display', 'none', 'important');
        }

        /* Set placeholder text on Asset (many2many) search input */
        var assetInput = form.querySelector('[name="vehicle_ids"] input');
        if (assetInput) {
            assetInput.placeholder = 'Search vehicles';
            assetInput.style.setProperty('color', '#333333', 'important');
        }

        /* Decorate the native autocomplete dropdown with a status badge +
           vehicle type subtitle per row, matching the styled "Search
           vehicles" filter dropdown on the Schedule list. */
        _sfDecorateAssetAutocomplete(form);

        /* Set placeholder on Inspection Form */
        var tmplInput = form.querySelector('[name="template_id"] input');
        if (tmplInput && !tmplInput.value) {
            tmplInput.placeholder = 'Select an Inspection Form';
        }

        /* Hide "Search More..."/"Start typing..." rows Odoo adds to the
           Inspection Form dropdown by default. */
        if (tmplInput && document.activeElement === tmplInput) {
            var tmplMenu = document.querySelector('.o-autocomplete--dropdown-menu');
            if (tmplMenu) {
                Array.prototype.forEach.call(tmplMenu.querySelectorAll('li'), function (li) {
                    var t = (li.textContent || '').trim();
                    if (t === 'Search More...' || t === 'Start typing...') {
                        li.style.setProperty('display', 'none', 'important');
                    }
                });
            }
        }

        /* ── Clear "0" / "0.00" from interval inputs so placeholder shows ── */
        patchIntervalInputs(form);

        /* ── Lock Inspection Form until an Asset is chosen ── */
        var tmplField = form.querySelector('[name="template_id"] .o_field_many2one') ||
                        form.querySelector('[name="template_id"]');
        var assetField = form.querySelector('[name="vehicle_ids"]');

        if (tmplField && assetField) {
            /* Check if any vehicle tags are selected */
            function hasAsset() {
                return !!assetField.querySelector('.badge, .o_tag, .o_field_many2many_tags .o_tag');
            }

            function syncFieldState() {
                var has = hasAsset();
                if (has) {
                    tmplField.classList.remove('sf-tmpl-disabled');
                } else {
                    tmplField.classList.add('sf-tmpl-disabled');
                    /* Clear the template selection if asset is removed */
                    var inp = tmplField.querySelector('input');
                    if (inp) inp.placeholder = 'Select an Inspection Form';
                }
                /* Collapse the "Search vehicles" input once a tag is
                   selected, so the field reads as a plain single value
                   (CSS keys off this class rather than :has() for
                   reliability). */
                assetField.classList.toggle('sf-asset-has-tag', has);
            }

            syncFieldState();

            /* Watch the asset field for tag additions/removals */
            if (!assetField._sfSchedObserver) {
                assetField._sfSchedObserver = new MutationObserver(syncFieldState);
                assetField._sfSchedObserver.observe(assetField, { childList: true, subtree: true });
            }
        }
    }

    /* Vehicle status badge/color used both here and in the Schedule list's
       "Search vehicles" filter dropdown (_sfMakeVehicleItem). */
    var SF_VEHICLE_STATUS_META = {
        active:      { label: 'Active',        bg: '#e3f5e9', color: '#1e7e42' },
        maintenance: { label: 'Out of Service', bg: '#fdeaea', color: '#c0392b' },
        inactive:    { label: 'Inactive',      bg: '#eceef1', color: '#6c757d' },
    };

    /* Odoo's native many2many_tags autocomplete only renders each option's
       plain display_name — it can't show a colored status badge or a
       vehicle-type subtitle on its own. Rather than replace the whole
       widget (which would mean reimplementing tag add/remove), decorate
       each <li>'s innerHTML in place once its text matches a cached
       vehicle name, so the native click-to-select behavior on that node
       keeps working untouched. */
    function _sfDecorateAssetAutocomplete(form) {
        var input = form.querySelector('[name="vehicle_ids"] input');
        if (!input || document.activeElement !== input) return;
        var menu = document.querySelector('.o-autocomplete--dropdown-menu');
        if (!menu) return;

        /* Odoo sizes this dropdown to the (narrow, two-column-layout)
           input by default, which cramps the name/badge row and clips the
           type subtitle — widen it regardless of the input's own width. */
        menu.style.setProperty('width', '360px', 'important');
        menu.style.setProperty('min-width', '360px', 'important');
        menu.style.setProperty('max-width', '360px', 'important');

        function decorate(vehicles) {
            var byName = {};
            vehicles.forEach(function (v) { byName[v.name] = v; });
            Array.prototype.forEach.call(menu.querySelectorAll('li'), function (li) {
                var a = li.querySelector('a') || li;
                var raw = a.getAttribute('data-sf-raw') || (a.textContent || '').trim();
                if (raw === 'Search More...' || raw === 'Start typing...') {
                    li.style.setProperty('display', 'none', 'important');
                    return;
                }
                if (!raw) return;
                var v = byName[raw];
                if (!v) return;
                if (a.getAttribute('data-sf-decorated') === raw) return;
                a.setAttribute('data-sf-raw', raw);
                a.setAttribute('data-sf-decorated', raw);

                var meta = SF_VEHICLE_STATUS_META[v.state] || SF_VEHICLE_STATUS_META.active;
                var typeLabel = Array.isArray(v.vehicle_type_id) ? v.vehicle_type_id[1] : '';
                a.innerHTML =
                    '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
                        '<span style="font-size:13px;font-family:Inter,sans-serif;font-weight:500;color:#212529;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + raw + '</span>' +
                        '<span style="font-size:10px;font-weight:600;border-radius:8px;padding:2px 7px;flex-shrink:0;background:' + meta.bg + ';color:' + meta.color + ';">' + meta.label + '</span>' +
                    '</div>' +
                    (typeLabel ? '<div style="font-size:11px;color:#333333;margin-top:2px;">' + typeLabel + '</div>' : '');
            });
        }

        if (_sfSchedVehicleCache) { decorate(_sfSchedVehicleCache); return; }
        _sfFetch('simply.fleet.vehicle', [], ['id', 'name', 'vehicle_type_id', 'state'], function (vehicles) {
            _sfSchedVehicleCache = vehicles;
            decorate(vehicles);
        }, { active_test: false });
    }

    /* ═══════════════════════════════════════════════════════════════
       Inspection Schedule LIST — proxy btn + title + filter + kebab
    ═══════════════════════════════════════════════════════════════ */
    var SCHED_PROXY_ID  = 'sf-sched-list-add-btn';
    var SCHED_FILTER_ID = 'sf-sched-list-filter';
    var SCHED_TITLE_ID  = 'sf-sched-list-title';
    var SF_SCHED_DOT    = 'sf-sched-dot';

    /* Real database ids, in the same natural order the list itself is
       fetched in — row.getAttribute('data-id') is NOT usable for this:
       Odoo 17's own list_renderer.xml sets it to `record.id`, which is
       the OWL datapoint's internal key (e.g. "datapoint_23"), not the
       res_id, so parseInt() on it silently produces NaN and unlink()
       calls built from it fail. Index-matched against this list instead. */
    var SF_SCHED_ID_LIST      = [];
    var _sfSchedIdListLoading = false;
    var _sfSchedIdListLoadedAt = 0;
    function loadScheduleIdList() {
        if (_sfSchedIdListLoading) return;
        if (Date.now() - _sfSchedIdListLoadedAt < 15000) return;
        _sfSchedIdListLoading = true;
        fetch('/web/dataset/call_kw', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
                jsonrpc: '2.0', id: 1, method: 'call',
                params: {
                    model:  'simply.fleet.inspection.schedule',
                    method: 'search_read',
                    args:   [[]],
                    kwargs: { fields: ['id'], limit: 0 },
                },
            }),
        }).then(function (r) { return r.json(); })
          .then(function (res) {
              if (res.result) {
                  SF_SCHED_ID_LIST = res.result.map(function (rec) { return rec.id; });
              }
          }).catch(function () {})
          .finally(function () {
              _sfSchedIdListLoading = false;
              _sfSchedIdListLoadedAt = Date.now();
          });
    }
    function scheduleRowRealId(row) {
        var rows = Array.from(document.querySelectorAll('.o_sf_insp_schedule_tree tbody tr.o_data_row'));
        var idx = rows.indexOf(row);
        return idx !== -1 ? SF_SCHED_ID_LIST[idx] : undefined;
    }

    /* ── Schedule filter state ─────────────────────────────────────────── */
    var _sfSchedFilter = { keyword: '', groupId: null, vehicleId: null, statuses: [], moreFilters: {} };

    /* ── More-filter field definitions ─────────────────────────────────── */
    var _sfMoreFilterFields = [
        { key: 'formName',      label: 'Form Name',            colSel: 'td[name="template_id"]',            ftype: 'text'   },
        { key: 'daysRemaining', label: 'Days Remaining',       colSel: 'td[name="status_display"]',         ftype: 'number' },
        { key: 'odoRemaining',  label: 'Odo Remaining',        colSel: 'td[name="due_on_display"]',         ftype: 'number' },
        { key: 'lastInspOdo',   label: 'Last Inspection Odo',  colSel: 'td[name="last_inspected_display"]', ftype: 'number' },
        { key: 'lastInspDate',  label: 'Last Inspection Date', colSel: 'td[name="last_inspected_display"]', ftype: 'date'   },
        { key: 'dueOdo',        label: 'Due Odo',              colSel: 'td[name="due_on_display"]',         ftype: 'number' },
        { key: 'dueDate',       label: 'Due Date',             colSel: 'td[name="due_on_display"]',         ftype: 'date'   },
    ];
    var _sfSchedGroupCache   = null;
    var _sfSchedVehicleCache = null;
    var _sfSchedVehicleNames = {};        /* {vehicleId: displayName} */
    var _sfSchedGroupVehCache = {};       /* {groupId: [{id,name}]}   */

    function _sfFetch(model, domain, fields, cb, ctx) {
        fetch('/web/dataset/call_kw', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
                jsonrpc: '2.0', id: Date.now(), method: 'call',
                params: { model: model, method: 'search_read',
                          args: [domain], kwargs: { fields: fields, limit: 500, context: ctx || {} } },
            }),
        }).then(function (r) { return r.json(); })
          .then(function (d) { if (d.result) cb(d.result); })
          .catch(function () {});
    }

    function injectScheduleCPCSS() {
        var id = 'sf-sched-cp-style';
        var existing = document.getElementById(id);
        if (existing) existing.remove();
        var s = document.createElement('style');
        s.id = id;
        s.textContent = [
            'body.sf-sched-list .o_control_panel .o_cp_buttons           { display: none !important; }',
            'body.sf-sched-list .o_control_panel .o_control_panel_actions { display: none !important; }',
            'body.sf-sched-list .o_control_panel button.btn-primary        { display: none !important; }',
            'body.sf-sched-list .o_control_panel .btn-primary              { display: none !important; }',
            'body.sf-sched-list .o_control_panel .o_searchview             { display: none !important; }',
            'body.sf-sched-list .o_control_panel .o_cp_bottom              { display: none !important; }',
            'body.sf-sched-list .o_control_panel .o_search_panel           { display: none !important; }',
            'body.sf-sched-list .o_control_panel .o_breadcrumb             { display: none !important; }',
            'body.sf-sched-list .o_control_panel .o_pager                  { display: none !important; }',
            'body.sf-sched-list .o_control_panel .o_cp_action_menus        { display: none !important; }',
            'body.sf-sched-list .o_control_panel { min-height: 45px !important; }',
            'body.sf-sched-list .o_control_panel .o_control_panel_main, body.sf-sched-list .o_control_panel .o_cp_top { min-height: 45px !important; }',
        ].join('\n');
        document.head.appendChild(s);
    }

    function syncScheduleTitle(cp) {
        var titleEl = document.getElementById(SCHED_TITLE_ID);
        if (!titleEl) {
            titleEl = document.createElement('div');
            titleEl.id = SCHED_TITLE_ID;
            titleEl.textContent = 'Inspection Schedules';
            Object.assign(titleEl.style, {
                position:      'fixed',
                zIndex:        '9998',
                fontSize:      '18px',
                fontWeight:    '500',
                color:         '#000000',
                fontFamily:    'Inter, sans-serif',
                display:       'flex',
                alignItems:    'center',
                pointerEvents: 'none',
            });
            document.body.appendChild(titleEl);
        }
        var rect = cp.getBoundingClientRect();
        titleEl.style.top  = Math.round(rect.top + (rect.height - 28) / 2) + 'px';
        titleEl.style.left = Math.round(rect.left + 16) + 'px';
    }

    function getScheduleProxy() {
        var btn = document.getElementById(SCHED_PROXY_ID);
        if (btn) return btn;

        btn = document.createElement('button');
        btn.id   = SCHED_PROXY_ID;
        btn.type = 'button';
        btn.textContent = 'Add Inspection Schedule';

        Object.assign(btn.style, {
            position:     'fixed',
            zIndex:       '9999',
            display:      'none',
            alignItems:   'center',
            background:   '#205375',
            color:        '#ffffff',
            border:       'none',
            borderRadius: '4px',
            padding:      '0 10px',
            fontSize:     '14px',
            fontFamily:   'Inter, sans-serif',
            fontWeight:   '400',
            height:       '32px',
            lineHeight:   '32px',
            cursor:       'pointer',
            whiteSpace:   'nowrap',
        });

        btn.addEventListener('mouseenter', function () { btn.style.background = '#184460'; });
        btn.addEventListener('mouseleave', function () { btn.style.background = '#205375'; });
        btn.addEventListener('click', function () {
            var real = document.querySelector('.o_control_panel .btn-primary');
            if (real) real.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        });

        document.body.appendChild(btn);
        return btn;
    }

    function syncScheduleProxyButton() {
        injectScheduleCPCSS();

        var proxy  = getScheduleProxy();
        var inView = document.querySelector('.o_sf_insp_schedule_tree');
        var cp     = document.querySelector('.o_control_panel');

        if (!inView || !cp) {
            proxy.style.display = 'none';
            document.body.classList.remove('sf-sched-list');
            var titleEl = document.getElementById(SCHED_TITLE_ID);
            if (titleEl) titleEl.remove();
            return;
        }

        document.body.classList.add('sf-sched-list');
        var rect = cp.getBoundingClientRect();
        if (rect.height === 0) { setTimeout(syncScheduleProxyButton, 150); return; }

        syncScheduleTitle(cp);

        proxy.style.top     = Math.round(rect.top + (rect.height - 32) / 2) + 'px';
        proxy.style.right   = '16px';
        proxy.style.display = 'flex';
    }

    /* ── Apply all active schedule filters to DOM rows ─────────────────── */
    function applyScheduleFilters() {
        var f = _sfSchedFilter;
        document.querySelectorAll('.o_sf_insp_schedule_tree .o_data_row').forEach(function (row) {
            var show = true;

            /* keyword */
            if (f.keyword) {
                if (row.textContent.toLowerCase().indexOf(f.keyword.toLowerCase()) === -1) show = false;
            }

            /* vehicle */
            if (show && f.vehicleId !== null) {
                var vName = _sfSchedVehicleNames[f.vehicleId] || '';
                var vCell = row.querySelector('td[name="vehicle_ids"]');
                var vText = vCell ? vCell.textContent.toLowerCase() : '';
                if (!vName || vText.indexOf(vName.toLowerCase()) === -1) show = false;
            }

            /* group */
            if (show && f.groupId !== null) {
                var gVehs = _sfSchedGroupVehCache[f.groupId] || [];
                var vCell2 = row.querySelector('td[name="vehicle_ids"]');
                var vText2 = vCell2 ? vCell2.textContent.toLowerCase() : '';
                var inGroup = gVehs.some(function (v) {
                    return vText2.indexOf(v.name.toLowerCase()) !== -1;
                });
                if (!inGroup) show = false;
            }

            /* status */
            if (show && f.statuses.length > 0) {
                var sCell = row.querySelector('td[name="status_display"]');
                var sText = (sCell ? sCell.textContent : '').toLowerCase().trim();
                var matched = false;
                f.statuses.forEach(function (s) {
                    if (s === 'overdue' && sText.indexOf('overdue') !== -1) { matched = true; return; }
                    if (s === 'due_soon') {
                        if (sText.indexOf('due today') !== -1) { matched = true; return; }
                        /* Text may now read "due in X km or Y days" (both
                           metrics) instead of just "due in Y days" — match
                           the day count anywhere, not only right after
                           "due in". */
                        var m = sText.match(/(\d+)\s*days?/);
                        if (sText.indexOf('due in') !== -1 && m && parseInt(m[1]) <= 7) matched = true;
                    }
                    if (s === 'scheduled') {
                        if (sText === '-') { matched = true; return; }
                        var m2 = sText.match(/(\d+)\s*days?/);
                        if (sText.indexOf('due in') !== -1 && (!m2 || parseInt(m2[1]) > 7)) matched = true;
                    }
                });
                if (!matched) show = false;
            }

            /* more filters — type-aware: text / number / date */
            if (show) {
                var mf = f.moreFilters || {};
                _sfMoreFilterFields.forEach(function (field) {
                    if (!show) return;
                    var entry = mf[field.key];
                    if (!entry) return;
                    var cell = row.querySelector(field.colSel);
                    var cellTxt = cell ? cell.textContent.trim() : '';

                    if (field.ftype === 'text') {
                        if (!entry.value) return;
                        var cv = cellTxt.toLowerCase();
                        var ev = entry.value.toLowerCase().trim();
                        var tmatch;
                        if (entry.type === 'is')         tmatch = cv === ev;
                        else if (entry.type === 'is_not') tmatch = cv !== ev;
                        else                              tmatch = cv.indexOf(ev) !== -1;
                        if (!tmatch) show = false;

                    } else if (field.ftype === 'number') {
                        if (!entry.value) return;
                        var nm;
                        if (field.key === 'daysRemaining') {
                            /* Status text can now read "Due in X Km or Y
                               days" — the day count is the number right
                               before "day(s)", not just the first digit
                               sequence in the cell (that'd grab the Km
                               figure instead). */
                            nm = cellTxt.replace(/,/g, '').match(/(-?\d+)\s*days?/);
                        } else {
                            /* extract first integer, stripping commas (e.g. "118,122 Km" → 118122) */
                            nm = cellTxt.replace(/,/g, '').match(/-?[\d]+/);
                        }
                        var cellNum = nm ? parseFloat(nm[1] !== undefined ? nm[1] : nm[0]) : null;
                        if (cellNum === null) { show = false; return; }
                        var ev1 = parseFloat(entry.value);
                        if (isNaN(ev1)) return;
                        var nmatch;
                        if (entry.type === 'greater_than')   nmatch = cellNum > ev1;
                        else if (entry.type === 'less_than') nmatch = cellNum < ev1;
                        else if (entry.type === 'equal_to')  nmatch = cellNum === ev1;
                        else if (entry.type === 'between') {
                            var ev2 = parseFloat(entry.value2);
                            nmatch = !isNaN(ev2) ? (cellNum >= ev1 && cellNum <= ev2) : cellNum >= ev1;
                        } else nmatch = false;
                        if (!nmatch) show = false;

                    } else if (field.ftype === 'date') {
                        if (entry.period === 'all_time' || (!entry.from && !entry.to)) return;
                        /* extract date like "Feb 10, 2024" from cell */
                        var dm = cellTxt.match(/([A-Za-z]{3}\s+\d{1,2},\s*\d{4})/);
                        if (!dm) { show = false; return; }
                        var cellDate = new Date(dm[1]);
                        if (isNaN(cellDate.getTime())) { show = false; return; }
                        if (entry.from) {
                            var fd = new Date(entry.from);
                            if (!isNaN(fd.getTime()) && cellDate < fd) { show = false; return; }
                        }
                        if (entry.to) {
                            var td2 = new Date(entry.to);
                            if (!isNaN(td2.getTime()) && cellDate > td2) { show = false; return; }
                        }
                    }
                });
            }

            row.style.display = show ? '' : 'none';
        });
    }

    /* Legacy alias used elsewhere */
    function filterScheduleListRows(keyword) {
        _sfSchedFilter.keyword = keyword;
        applyScheduleFilters();
    }

    /* ── Dropdown factory ───────────────────────────────────────────────── */
    function _sfMakeFltBtn(labelText) {
        var wrap = document.createElement('div');
        wrap.style.cssText = 'position:relative;flex-shrink:0;';

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.style.cssText = 'display:flex;align-items:center;gap:4px;padding:5px 10px;background:#fff;border:1px solid #dee2e6;border-radius:4px;font-size:13px;font-family:Inter,sans-serif;color:#333;cursor:pointer;white-space:nowrap;height:32px;';

        var lbl = document.createElement('span');
        lbl.className = 'sf-flt-label';
        lbl.textContent = labelText;

        var chev = document.createElement('span');
        chev.innerHTML = '<svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="#666" stroke-width="2.5" stroke-linecap="round"><path d="M2 5l6 6 6-6"/></svg>';

        btn.appendChild(lbl);
        btn.appendChild(chev);

        var panel = document.createElement('div');
        panel.className = 'sf-flt-panel';
        panel.style.cssText = 'display:none;position:absolute;top:calc(100% + 4px);left:0;z-index:10001;background:#fff;border:1px solid #dee2e6;border-radius:4px;box-shadow:0 4px 14px rgba(0,0,0,.12);min-width:180px;';

        panel.addEventListener('click', function (e) { e.stopPropagation(); });

        wrap.appendChild(btn);
        wrap.appendChild(panel);
        return { wrap: wrap, btn: btn, lbl: lbl, panel: panel };
    }

    function _sfMakeListOpt(text, active, onClick) {
        var opt = document.createElement('div');
        opt.style.cssText = 'padding:8px 14px;cursor:pointer;font-size:13px;font-family:Inter,sans-serif;color:' + (active ? '#205375' : '#333') + ';font-weight:' + (active ? '600' : 'normal') + ';';
        opt.textContent = text;
        opt.addEventListener('mouseenter', function () { opt.style.background = '#f1f3f5'; });
        opt.addEventListener('mouseleave', function () { opt.style.background = ''; });
        opt.addEventListener('click', onClick);
        return opt;
    }

    /* ── Vehicle list item (name + type + optional Inactive badge) ── */
    function _sfMakeVehicleItem(vehicle, isSelected, onClick) {
        var item = document.createElement('div');
        item.style.cssText = 'padding:8px 12px;cursor:pointer;border-bottom:1px solid #f8f9fa;' +
            (isSelected ? 'background:#f0f7ff;' : '');

        /* Row 1: name + badge */
        var nameRow = document.createElement('div');
        nameRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';

        var nameSpan = document.createElement('span');
        nameSpan.textContent = vehicle.name;
        nameSpan.style.cssText = 'font-size:13px;font-family:Inter,sans-serif;font-weight:500;color:' + (isSelected ? '#205375' : '#212529') + ';flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
        nameRow.appendChild(nameSpan);

        var statusMeta = SF_VEHICLE_STATUS_META[vehicle.state] || SF_VEHICLE_STATUS_META.active;
        var badge = document.createElement('span');
        badge.textContent = statusMeta.label;
        badge.style.cssText = 'font-size:10px;font-weight:600;border-radius:8px;padding:2px 7px;flex-shrink:0;' +
            'background:' + statusMeta.bg + ';color:' + statusMeta.color + ';';
        nameRow.appendChild(badge);
        item.appendChild(nameRow);

        /* Row 2: vehicle type (if available) */
        if (vehicle.vehicle_type_id) {
            var typeSpan = document.createElement('div');
            typeSpan.textContent = Array.isArray(vehicle.vehicle_type_id) ? vehicle.vehicle_type_id[1] : vehicle.vehicle_type_id;
            typeSpan.style.cssText = 'font-size:11px;color:#333333;margin-top:2px;';
            item.appendChild(typeSpan);
        }

        item.addEventListener('mouseenter', function () { if (!isSelected) item.style.background = '#f8f9fa'; });
        item.addEventListener('mouseleave', function () { if (!isSelected) item.style.background = ''; });
        item.addEventListener('click', function (e) { e.stopPropagation(); onClick(); });
        return item;
    }

    /* ── Fill a group filter panel with a search box + filterable list ──
       (mirrors the "All Groups" dropdown behavior used across Simply Fleet) */
    function _sfFillGroupSearchPanel(panel, groups, isSelected, onSelect) {
        panel.innerHTML = '';

        var searchWrap = document.createElement('div');
        searchWrap.style.cssText = 'display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid #e9ecef;color:#6c757d;flex-shrink:0;';
        searchWrap.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>';
        var srch = document.createElement('input');
        srch.type = 'text';
        srch.placeholder = 'Search';
        srch.style.cssText = 'flex:1;min-width:0;border:none;outline:none;font-size:13px;font-family:Inter,sans-serif;color:#112b3c;background:transparent;';
        srch.addEventListener('click', function (ev) { ev.stopPropagation(); });
        searchWrap.appendChild(srch);
        panel.appendChild(searchWrap);

        var list = document.createElement('div');
        list.style.cssText = 'overflow-y:auto;max-height:240px;';
        panel.appendChild(list);

        function render(kw) {
            list.innerHTML = '';
            list.appendChild(_sfMakeListOpt('All Groups', isSelected(null), function () { onSelect(null, 'All Groups'); }));
            groups.filter(function (g) { return !kw || g.name.toLowerCase().indexOf(kw) !== -1; })
                  .forEach(function (g) {
                list.appendChild(_sfMakeListOpt(g.name, isSelected(g.id), function () { onSelect(g.id, g.name); }));
            });
        }
        srch.addEventListener('input', function () { render(srch.value.toLowerCase()); });
        render('');
        setTimeout(function () { srch.focus(); }, 0);
    }

    /* ── More Filters modal ─────────────────────────────────────────────── */
    function _sfOpenMoreFilters(statusBtnLbl) {
        var existing = document.getElementById('sf-more-filters-modal');
        if (existing) { existing.remove(); return; }

        /* ── work copy of filters so Apply/Cancel behave correctly ── */
        var draft = {};
        _sfMoreFilterFields.forEach(function (f) {
            var cur = (_sfSchedFilter.moreFilters || {})[f.key];
            if (f.ftype === 'number') {
                draft[f.key] = cur ? { type: cur.type, value: cur.value || '', value2: cur.value2 || '' }
                                   : { type: 'greater_than', value: '', value2: '' };
            } else if (f.ftype === 'date') {
                draft[f.key] = cur ? { period: cur.period || 'all_time', from: cur.from || '', to: cur.to || '' }
                                   : { period: 'all_time', from: '', to: '' };
            } else {
                draft[f.key] = cur ? { type: cur.type, value: cur.value || '' }
                                   : { type: 'contains', value: '' };
            }
        });

        var overlay = document.createElement('div');
        overlay.id = 'sf-more-filters-modal';
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:20000;display:flex;align-items:center;justify-content:center;';

        var modal = document.createElement('div');
        modal.style.cssText = 'background:#fff;border-radius:8px;width:580px;max-width:96vw;box-shadow:0 8px 32px rgba(0,0,0,.2);font-family:Inter,sans-serif;overflow:hidden;display:flex;flex-direction:column;max-height:90vh;';

        /* ── HEADER ── */
        var mhdr = document.createElement('div');
        mhdr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:16px 20px;border-bottom:1px solid #e9ecef;flex-shrink:0;';
        var mtitle = document.createElement('span');
        mtitle.textContent = 'More Filters';
        mtitle.style.cssText = 'font-size:15px;font-weight:600;color:#212529;';
        var mclose = document.createElement('button');
        mclose.innerHTML = '&#x2715;';
        mclose.type = 'button';
        mclose.style.cssText = 'background:none;border:none;font-size:17px;cursor:pointer;color:#333333;padding:0;line-height:1;';
        mclose.addEventListener('click', function () { overlay.remove(); });
        mhdr.appendChild(mtitle);
        mhdr.appendChild(mclose);
        modal.appendChild(mhdr);

        /* ── TWO-PANEL BODY ── */
        var body = document.createElement('div');
        body.style.cssText = 'display:flex;flex:1;overflow:hidden;min-height:300px;';

        /* LEFT sidebar */
        var sidebar = document.createElement('div');
        sidebar.style.cssText = 'width:185px;flex-shrink:0;border-right:1px solid #e9ecef;overflow-y:auto;padding:8px 0;background:#fafbfc;';

        /* RIGHT panel */
        var rightPanel = document.createElement('div');
        rightPanel.style.cssText = 'flex:1;padding:20px;overflow-y:auto;';

        var activeFieldKey = _sfMoreFilterFields[0].key;

        /* ── hasValue helper (type-aware) ── */
        function _draftHasValue(d, ftype) {
            if (!d) return false;
            if (ftype === 'date')   return d.period !== 'all_time' || !!(d.from || d.to);
            return !!d.value;
        }

        /* ── renderRight: draw right panel based on field type ── */
        function renderRight(fieldKey) {
            activeFieldKey = fieldKey;
            rightPanel.innerHTML = '';
            var field = _sfMoreFilterFields.filter(function (x) { return x.key === fieldKey; })[0];
            if (!field) return;

            /* Header row: label + Clear */
            var topRow = document.createElement('div');
            topRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;';
            var flbl = document.createElement('span');
            flbl.textContent = field.label;
            flbl.style.cssText = 'font-size:14px;font-weight:600;color:#212529;';
            var clrField = document.createElement('button');
            clrField.type = 'button';
            clrField.textContent = 'Clear';
            clrField.style.cssText = 'background:none;border:1px solid #dee2e6;border-radius:4px;padding:3px 10px;font-size:12px;cursor:pointer;color:#555;';
            clrField.addEventListener('click', function () {
                if (field.ftype === 'number') draft[fieldKey] = { type: 'greater_than', value: '', value2: '' };
                else if (field.ftype === 'date')   draft[fieldKey] = { period: 'all_time', from: '', to: '' };
                else                               draft[fieldKey] = { type: 'contains', value: '' };
                renderRight(fieldKey);
                renderSidebar();
            });
            topRow.appendChild(flbl);
            topRow.appendChild(clrField);
            rightPanel.appendChild(topRow);

            /* ── TEXT type: Is / Is Not / Contains + text input ── */
            if (field.ftype === 'text') {
                var rw = document.createElement('div');
                rw.style.cssText = 'display:flex;flex-direction:column;gap:8px;margin-bottom:14px;';
                [{ val: 'is', lbl: 'Is' }, { val: 'is_not', lbl: 'Is Not' }, { val: 'contains', lbl: 'Contains' }].forEach(function (opt) {
                    var lbl2 = document.createElement('label');
                    lbl2.style.cssText = 'display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;color:#333;';
                    var rd = document.createElement('input');
                    rd.type = 'radio'; rd.name = 'sf-mf-t-' + fieldKey; rd.value = opt.val;
                    rd.checked = draft[fieldKey].type === opt.val;
                    rd.style.cssText = 'cursor:pointer;';
                    rd.addEventListener('change', function () { if (rd.checked) draft[fieldKey].type = opt.val; });
                    lbl2.appendChild(rd); lbl2.appendChild(document.createTextNode(opt.lbl));
                    rw.appendChild(lbl2);
                });
                rightPanel.appendChild(rw);
                var ti = document.createElement('input');
                ti.type = 'text'; ti.value = draft[fieldKey].value; ti.placeholder = field.label + '...';
                ti.style.cssText = 'width:100%;padding:7px 10px;border:1px solid #dee2e6;border-radius:4px;font-size:13px;outline:none;box-sizing:border-box;';
                ti.addEventListener('focus', function () { ti.style.borderColor = '#86b7fe'; });
                ti.addEventListener('blur',  function () { ti.style.borderColor = '#dee2e6'; });
                ti.addEventListener('input', function () { draft[fieldKey].value = ti.value; });
                rightPanel.appendChild(ti);
                setTimeout(function () { ti.focus(); }, 30);

            /* ── NUMBER type: Greater Than / Less Than / Equal To / Between ── */
            } else if (field.ftype === 'number') {
                var numOpts = [
                    { val: 'greater_than', lbl: 'Greater Than' },
                    { val: 'less_than',    lbl: 'Less Than'    },
                    { val: 'equal_to',     lbl: 'Equal To'     },
                    { val: 'between',      lbl: 'Between'      },
                ];
                var rw2 = document.createElement('div');
                rw2.style.cssText = 'display:flex;flex-direction:column;gap:8px;margin-bottom:14px;';
                var inp1 = null;
                var v2wrap = null;

                numOpts.forEach(function (opt) {
                    var lbl3 = document.createElement('label');
                    lbl3.style.cssText = 'display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;color:#333;';
                    var rd = document.createElement('input');
                    rd.type = 'radio'; rd.name = 'sf-mf-t-' + fieldKey; rd.value = opt.val;
                    rd.checked = draft[fieldKey].type === opt.val;
                    rd.style.cssText = 'cursor:pointer;';
                    rd.addEventListener('change', function () {
                        if (!rd.checked) return;
                        draft[fieldKey].type = opt.val;
                        if (inp1) inp1.placeholder = opt.lbl;
                        if (v2wrap) v2wrap.style.display = opt.val === 'between' ? 'block' : 'none';
                    });
                    lbl3.appendChild(rd); lbl3.appendChild(document.createTextNode(opt.lbl));
                    rw2.appendChild(lbl3);
                });
                rightPanel.appendChild(rw2);

                inp1 = document.createElement('input');
                inp1.type = 'number'; inp1.value = draft[fieldKey].value;
                inp1.placeholder = (numOpts.filter(function(o){return o.val===draft[fieldKey].type;})[0]||numOpts[0]).lbl;
                inp1.style.cssText = 'width:100%;padding:7px 10px;border:1px solid #dee2e6;border-radius:4px;font-size:13px;outline:none;box-sizing:border-box;margin-bottom:8px;';
                inp1.addEventListener('focus', function () { inp1.style.borderColor = '#86b7fe'; });
                inp1.addEventListener('blur',  function () { inp1.style.borderColor = '#dee2e6'; });
                inp1.addEventListener('input', function () { draft[fieldKey].value = inp1.value; });
                rightPanel.appendChild(inp1);

                v2wrap = document.createElement('div');
                v2wrap.style.display = draft[fieldKey].type === 'between' ? 'block' : 'none';
                var inp2 = document.createElement('input');
                inp2.type = 'number'; inp2.value = draft[fieldKey].value2 || ''; inp2.placeholder = 'To';
                inp2.style.cssText = 'width:100%;padding:7px 10px;border:1px solid #dee2e6;border-radius:4px;font-size:13px;outline:none;box-sizing:border-box;';
                inp2.addEventListener('focus', function () { inp2.style.borderColor = '#86b7fe'; });
                inp2.addEventListener('blur',  function () { inp2.style.borderColor = '#dee2e6'; });
                inp2.addEventListener('input', function () { draft[fieldKey].value2 = inp2.value; });
                v2wrap.appendChild(inp2);
                rightPanel.appendChild(v2wrap);
                setTimeout(function () { inp1.focus(); }, 30);

            /* ── DATE type: All Time dropdown + two date pickers ── */
            } else if (field.ftype === 'date') {
                var periodSel = document.createElement('select');
                periodSel.style.cssText = 'width:100%;padding:7px 10px;border:1px solid #dee2e6;border-radius:4px;font-size:13px;margin-bottom:12px;cursor:pointer;outline:none;box-sizing:border-box;background:#fff;';
                [{ val: 'all_time', lbl: 'All Time' }, { val: 'custom', lbl: 'Custom Range' }].forEach(function (opt) {
                    var op = document.createElement('option');
                    op.value = opt.val; op.textContent = opt.lbl;
                    if (draft[fieldKey].period === opt.val) op.selected = true;
                    periodSel.appendChild(op);
                });

                function makeDateRow(labelTxt, initVal, onChange) {
                    var wrap = document.createElement('div');
                    wrap.style.cssText = 'margin-bottom:10px;';
                    var lbl4 = document.createElement('div');
                    lbl4.textContent = labelTxt;
                    lbl4.style.cssText = 'font-size:12px;color:#333333;margin-bottom:4px;font-weight:500;';
                    wrap.appendChild(lbl4);
                    var di = document.createElement('input');
                    di.type = 'date'; di.value = initVal;
                    di.style.cssText = 'width:100%;padding:7px 10px;border:1px solid #dee2e6;border-radius:4px;font-size:13px;outline:none;box-sizing:border-box;cursor:pointer;';
                    di.addEventListener('focus', function () { di.style.borderColor = '#86b7fe'; });
                    di.addEventListener('blur',  function () { di.style.borderColor = '#dee2e6'; });
                    di.addEventListener('change', function () { onChange(di.value); });
                    wrap.appendChild(di);
                    return { wrap: wrap, inp: di };
                }

                var fromObj = makeDateRow('From', draft[fieldKey].from, function (v) {
                    draft[fieldKey].from = v;
                    draft[fieldKey].period = 'custom';
                    periodSel.value = 'custom';
                });
                var toObj = makeDateRow('To', draft[fieldKey].to, function (v) {
                    draft[fieldKey].to = v;
                    draft[fieldKey].period = 'custom';
                    periodSel.value = 'custom';
                });

                periodSel.addEventListener('change', function () {
                    draft[fieldKey].period = periodSel.value;
                    if (periodSel.value === 'all_time') {
                        draft[fieldKey].from = ''; draft[fieldKey].to = '';
                        fromObj.inp.value = ''; toObj.inp.value = '';
                    }
                });

                rightPanel.appendChild(periodSel);
                rightPanel.appendChild(fromObj.wrap);
                rightPanel.appendChild(toObj.wrap);
            }
        }

        /* ── renderSidebar: list fields, highlight active, dot if has value ── */
        function renderSidebar() {
            sidebar.innerHTML = '';
            _sfMoreFilterFields.forEach(function (field) {
                var item = document.createElement('div');
                var isActive = field.key === activeFieldKey;
                var hasValue = _draftHasValue(draft[field.key], field.ftype);
                item.style.cssText = 'padding:10px 14px;cursor:pointer;font-size:13px;font-family:Inter,sans-serif;' +
                    'color:' + (isActive ? '#fff' : '#333') + ';' +
                    'background:' + (isActive ? '#205375' : '') + ';' +
                    'font-weight:' + (hasValue ? '600' : 'normal') + ';' +
                    'display:flex;align-items:center;justify-content:space-between;';
                var lspan = document.createElement('span');
                lspan.textContent = field.label;
                item.appendChild(lspan);
                if (hasValue && !isActive) {
                    var dot = document.createElement('span');
                    dot.style.cssText = 'width:6px;height:6px;border-radius:50%;background:#205375;flex-shrink:0;';
                    item.appendChild(dot);
                }
                item.addEventListener('mouseenter', function () { if (!isActive) item.style.background = '#f1f3f5'; });
                item.addEventListener('mouseleave', function () { if (!isActive) item.style.background = ''; });
                item.addEventListener('click', function () {
                    activeFieldKey = field.key;
                    renderSidebar();
                    renderRight(field.key);
                });
                sidebar.appendChild(item);
            });
        }

        renderSidebar();
        renderRight(activeFieldKey);
        body.appendChild(sidebar);
        body.appendChild(rightPanel);
        modal.appendChild(body);

        /* ── FOOTER ── */
        var footer = document.createElement('div');
        footer.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;padding:14px 20px;border-top:1px solid #e9ecef;flex-shrink:0;';

        var clrAllBtn = document.createElement('button');
        clrAllBtn.type = 'button';
        clrAllBtn.textContent = 'Clear All';
        clrAllBtn.style.cssText = 'padding:7px 18px;background:#fff;border:1px solid #dee2e6;border-radius:4px;font-size:13px;cursor:pointer;color:#333;';
        clrAllBtn.addEventListener('click', function () {
            _sfMoreFilterFields.forEach(function (f) {
                if (f.ftype === 'number') draft[f.key] = { type: 'greater_than', value: '', value2: '' };
                else if (f.ftype === 'date')   draft[f.key] = { period: 'all_time', from: '', to: '' };
                else                           draft[f.key] = { type: 'contains', value: '' };
            });
            _sfSchedFilter.moreFilters = {};
            applyScheduleFilters();
            overlay.remove();
        });

        var applyBtn = document.createElement('button');
        applyBtn.type = 'button';
        applyBtn.textContent = 'Apply';
        applyBtn.style.cssText = 'padding:7px 18px;background:#205375;color:#fff;border:none;border-radius:4px;font-size:13px;cursor:pointer;';
        applyBtn.addEventListener('click', function () {
            _sfSchedFilter.moreFilters = {};
            _sfMoreFilterFields.forEach(function (f) {
                var d = draft[f.key];
                if (!d) return;
                if (f.ftype === 'number' && d.value) {
                    _sfSchedFilter.moreFilters[f.key] = { type: d.type, value: d.value, value2: d.value2 || '' };
                } else if (f.ftype === 'date' && d.period !== 'all_time' && (d.from || d.to)) {
                    _sfSchedFilter.moreFilters[f.key] = { period: 'custom', from: d.from, to: d.to };
                } else if (f.ftype === 'text' && d.value) {
                    _sfSchedFilter.moreFilters[f.key] = { type: d.type, value: d.value };
                }
            });
            applyScheduleFilters();
            overlay.remove();
        });

        footer.appendChild(clrAllBtn);
        footer.appendChild(applyBtn);
        modal.appendChild(footer);

        overlay.appendChild(modal);
        overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });
        document.body.appendChild(overlay);
    }

    /* ── More Filters modal (Inspection Submissions) ─────────────────────── */
    function _sfOpenInspMoreFilters() {
        var existing = document.getElementById('sf-insp-more-filters-modal');
        if (existing) { existing.remove(); return; }

        /* work copy so Cancel doesn't apply prematurely */
        var draft = {};
        _sfInspMoreFilterFields.forEach(function (f) {
            var cur = (_sfInspFilter.moreFilters || {})[f.key];
            draft[f.key] = cur ? { type: cur.type, value: cur.value || '' }
                               : { type: 'contains', value: '' };
        });

        var overlay = document.createElement('div');
        overlay.id = 'sf-insp-more-filters-modal';
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:20000;display:flex;align-items:center;justify-content:center;';

        var modal = document.createElement('div');
        modal.style.cssText = 'background:#fff;border-radius:8px;width:580px;max-width:96vw;box-shadow:0 8px 32px rgba(0,0,0,.2);font-family:Inter,sans-serif;overflow:hidden;display:flex;flex-direction:column;max-height:90vh;';

        /* HEADER */
        var mhdr = document.createElement('div');
        mhdr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:16px 20px;border-bottom:1px solid #e9ecef;flex-shrink:0;';
        var mtitle = document.createElement('span');
        mtitle.textContent = 'More Filters';
        mtitle.style.cssText = 'font-size:15px;font-weight:600;color:#212529;';
        var mclose = document.createElement('button');
        mclose.innerHTML = '&#x2715;';
        mclose.type = 'button';
        mclose.style.cssText = 'background:none;border:none;font-size:17px;cursor:pointer;color:#333333;padding:0;line-height:1;';
        mclose.addEventListener('click', function () { overlay.remove(); });
        mhdr.appendChild(mtitle); mhdr.appendChild(mclose);
        modal.appendChild(mhdr);

        /* TWO-PANEL BODY */
        var mbody = document.createElement('div');
        mbody.style.cssText = 'display:flex;flex:1;overflow:hidden;min-height:300px;';

        var sidebar = document.createElement('div');
        sidebar.style.cssText = 'width:185px;flex-shrink:0;border-right:1px solid #e9ecef;overflow-y:auto;padding:8px 0;background:#fafbfc;';

        var rightPanel = document.createElement('div');
        rightPanel.style.cssText = 'flex:1;padding:20px;overflow-y:auto;';

        var activeFieldKey = _sfInspMoreFilterFields[0].key;

        function renderRight(fieldKey) {
            activeFieldKey = fieldKey;
            rightPanel.innerHTML = '';
            var field = _sfInspMoreFilterFields.filter(function (x) { return x.key === fieldKey; })[0];
            if (!field) return;

            /* Header: label + Clear */
            var topRow = document.createElement('div');
            topRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;';
            var flbl = document.createElement('span');
            flbl.textContent = field.label;
            flbl.style.cssText = 'font-size:14px;font-weight:600;color:#212529;';
            var clrField = document.createElement('button');
            clrField.type = 'button'; clrField.textContent = 'Clear';
            clrField.style.cssText = 'background:none;border:1px solid #dee2e6;border-radius:4px;padding:3px 10px;font-size:12px;cursor:pointer;color:#555;';
            clrField.addEventListener('click', function () {
                draft[fieldKey] = { type: 'contains', value: '' };
                renderRight(fieldKey); renderSidebar();
            });
            topRow.appendChild(flbl); topRow.appendChild(clrField);
            rightPanel.appendChild(topRow);

            /* Radio: Is / Is Not / Contains */
            var rw = document.createElement('div');
            rw.style.cssText = 'display:flex;flex-direction:column;gap:8px;margin-bottom:14px;';
            [{ val: 'is', lbl: 'Is' }, { val: 'is_not', lbl: 'Is Not' }, { val: 'contains', lbl: 'Contains' }].forEach(function (opt) {
                var lbl2 = document.createElement('label');
                lbl2.style.cssText = 'display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;color:#333;';
                var rd = document.createElement('input');
                rd.type = 'radio'; rd.name = 'sf-imf-t-' + fieldKey; rd.value = opt.val;
                rd.checked = draft[fieldKey].type === opt.val;
                rd.style.cssText = 'cursor:pointer;';
                rd.addEventListener('change', function () { if (rd.checked) draft[fieldKey].type = opt.val; });
                lbl2.appendChild(rd); lbl2.appendChild(document.createTextNode(opt.lbl));
                rw.appendChild(lbl2);
            });
            rightPanel.appendChild(rw);

            /* Text input */
            var ti = document.createElement('input');
            ti.type = 'text'; ti.value = draft[fieldKey].value; ti.placeholder = field.label + '...';
            ti.style.cssText = 'width:100%;padding:7px 10px;border:1px solid #dee2e6;border-radius:4px;font-size:13px;outline:none;box-sizing:border-box;';
            ti.addEventListener('focus', function () { ti.style.borderColor = '#86b7fe'; });
            ti.addEventListener('blur',  function () { ti.style.borderColor = '#dee2e6'; });
            ti.addEventListener('input', function () { draft[fieldKey].value = ti.value; });
            rightPanel.appendChild(ti);
            setTimeout(function () { ti.focus(); }, 30);
        }

        function renderSidebar() {
            sidebar.innerHTML = '';
            _sfInspMoreFilterFields.forEach(function (field) {
                var item = document.createElement('div');
                var isActive = field.key === activeFieldKey;
                var hasValue = !!(draft[field.key] && draft[field.key].value);
                item.style.cssText = 'padding:10px 14px;cursor:pointer;font-size:13px;font-family:Inter,sans-serif;' +
                    'color:' + (isActive ? '#fff' : '#333') + ';' +
                    'background:' + (isActive ? '#205375' : '') + ';' +
                    'font-weight:' + (hasValue ? '600' : 'normal') + ';' +
                    'display:flex;align-items:center;justify-content:space-between;';
                var lspan = document.createElement('span');
                lspan.textContent = field.label;
                item.appendChild(lspan);
                if (hasValue && !isActive) {
                    var dot = document.createElement('span');
                    dot.style.cssText = 'width:6px;height:6px;border-radius:50%;background:#205375;flex-shrink:0;';
                    item.appendChild(dot);
                }
                item.addEventListener('mouseenter', function () { if (!isActive) item.style.background = '#f1f3f5'; });
                item.addEventListener('mouseleave', function () { if (!isActive) item.style.background = ''; });
                item.addEventListener('click', function () { activeFieldKey = field.key; renderSidebar(); renderRight(field.key); });
                sidebar.appendChild(item);
            });
        }

        renderSidebar();
        renderRight(activeFieldKey);
        mbody.appendChild(sidebar);
        mbody.appendChild(rightPanel);
        modal.appendChild(mbody);

        /* FOOTER */
        var footer = document.createElement('div');
        footer.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;padding:14px 20px;border-top:1px solid #e9ecef;flex-shrink:0;';

        var clrAllBtn = document.createElement('button');
        clrAllBtn.type = 'button'; clrAllBtn.textContent = 'Clear All';
        clrAllBtn.style.cssText = 'padding:7px 18px;background:#fff;border:1px solid #dee2e6;border-radius:4px;font-size:13px;cursor:pointer;color:#333;';
        clrAllBtn.addEventListener('click', function () {
            _sfInspFilter.moreFilters = {};
            applyInspFilters();
            overlay.remove();
        });

        var applyBtn = document.createElement('button');
        applyBtn.type = 'button'; applyBtn.textContent = 'Apply';
        applyBtn.style.cssText = 'padding:7px 18px;background:#205375;color:#fff;border:none;border-radius:4px;font-size:13px;cursor:pointer;';
        applyBtn.addEventListener('mouseenter', function () { applyBtn.style.background = '#184460'; });
        applyBtn.addEventListener('mouseleave', function () { applyBtn.style.background = '#205375'; });
        applyBtn.addEventListener('click', function () {
            _sfInspFilter.moreFilters = {};
            _sfInspMoreFilterFields.forEach(function (f) {
                var d = draft[f.key];
                if (d && d.value) {
                    _sfInspFilter.moreFilters[f.key] = { type: d.type, value: d.value };
                }
            });
            applyInspFilters();
            overlay.remove();
        });

        footer.appendChild(clrAllBtn);
        footer.appendChild(applyBtn);
        modal.appendChild(footer);

        overlay.appendChild(modal);
        overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });
        document.body.appendChild(overlay);
    }

    /* ── Build the full Simply Fleet-style filter bar ───────────────────── */
    function buildScheduleFilterBar(cp) {
        var bar = document.createElement('div');
        bar.id = SCHED_FILTER_ID;
        bar.style.cssText = 'padding:8px 16px;background:#f9f9f9;border-bottom:1px solid #e9ecef;display:flex;align-items:center;gap:8px;flex-wrap:nowrap;';

        /* 1. Filter By Keyword */
        var kwInp = document.createElement('input');
        kwInp.type = 'text';
        kwInp.placeholder = 'Filter By Keyword';
        kwInp.style.cssText = 'width:195px;padding:5px 10px;border:1px solid #dee2e6;border-radius:4px;font-size:13px;font-family:Inter,sans-serif;color:#333;outline:none;height:32px;box-sizing:border-box;flex-shrink:0;';
        kwInp.addEventListener('focus', function () { kwInp.style.borderColor = '#86b7fe'; });
        kwInp.addEventListener('blur',  function () { kwInp.style.borderColor = '#dee2e6'; });
        kwInp.addEventListener('input', function () { _sfSchedFilter.keyword = kwInp.value; applyScheduleFilters(); });
        kwInp.classList.add('sf-sched-filter-piece');
        bar.appendChild(kwInp);

        /* 2. All Groups dropdown */
        var gd = _sfMakeFltBtn('All Groups');
        gd.wrap.classList.add('sf-sched-filter-piece');
        gd.btn.addEventListener('click', function (e) {
            e.stopPropagation();
            var isOpen = gd.panel.style.display !== 'none';
            document.querySelectorAll('.sf-flt-panel').forEach(function (p) { p.style.display = 'none'; });
            if (isOpen) return;
            gd.panel.style.display = 'flex';
            gd.panel.style.cssText += 'flex-direction:column;min-width:220px;max-height:300px;overflow:hidden;';
            gd.panel.innerHTML = '<div style="padding:8px 12px;color:#333333;font-size:13px;">Loading...</div>';

            function afterGroupsLoaded(groups) {
                groups.forEach(function (g) {
                    if (!_sfSchedGroupVehCache[g.id]) {
                        _sfFetch('simply.fleet.vehicle', [['group_id', '=', g.id]], ['id', 'name'], function (vs) {
                            _sfSchedGroupVehCache[g.id] = vs;
                            vs.forEach(function (v) { _sfSchedVehicleNames[v.id] = v.name; });
                        });
                    }
                });
                _sfFillGroupSearchPanel(gd.panel, groups, function (id) { return _sfSchedFilter.groupId === id; }, function (id, name) {
                    _sfSchedFilter.groupId = id;
                    gd.lbl.textContent = name;
                    gd.panel.style.display = 'none';
                    applyScheduleFilters();
                });
            }

            if (_sfSchedGroupCache) { afterGroupsLoaded(_sfSchedGroupCache); return; }
            _sfFetch('simply.fleet.vehicle.group', [], ['id', 'name'], function (groups) {
                _sfSchedGroupCache = groups;
                afterGroupsLoaded(groups);
            });
        });
        bar.appendChild(gd.wrap);

        /* 3. Search vehicles dropdown */
        var vd = _sfMakeFltBtn('Search vehicles');
        vd.wrap.classList.add('sf-sched-filter-piece');
        vd.btn.addEventListener('click', function (e) {
            e.stopPropagation();
            var isOpen = vd.panel.style.display !== 'none';
            document.querySelectorAll('.sf-flt-panel').forEach(function (p) { p.style.display = 'none'; });
            if (isOpen) return;

            vd.panel.style.cssText = vd.panel.style.cssText.replace(/display:[^;]+;/, '') +
                ';display:block;min-width:260px;max-height:340px;overflow-y:auto;';
            vd.panel.innerHTML = '';

            function renderVehicles(vehicles) {
                vd.panel.innerHTML = '';
                vd.panel.appendChild(_sfMakeListOpt('All Vehicles', _sfSchedFilter.vehicleId === null, function () {
                    _sfSchedFilter.vehicleId = null;
                    vd.lbl.textContent = 'Search vehicles';
                    vd.panel.style.display = 'none';
                    applyScheduleFilters();
                }));
                vehicles.forEach(function (v) {
                    _sfSchedVehicleNames[v.id] = v.name;
                    vd.panel.appendChild(_sfMakeVehicleItem(v, _sfSchedFilter.vehicleId === v.id, function () {
                        _sfSchedFilter.vehicleId = v.id;
                        vd.lbl.textContent = v.name;
                        vd.panel.style.display = 'none';
                        applyScheduleFilters();
                    }));
                });
            }

            if (_sfSchedVehicleCache) { renderVehicles(_sfSchedVehicleCache); return; }
            vd.panel.innerHTML = '<div style="padding:8px 12px;color:#333333;font-size:13px;">Loading...</div>';
            _sfFetch('simply.fleet.vehicle', [], ['id', 'name', 'vehicle_type_id', 'state'], function (vehicles) {
                _sfSchedVehicleCache = vehicles;
                renderVehicles(vehicles);
            }, { active_test: false });
        });
        bar.appendChild(vd.wrap);

        /* 4. Status dropdown */
        var sd = _sfMakeFltBtn('Status');
        sd.wrap.classList.add('sf-sched-filter-piece');
        var statusOptions = [
            { key: 'scheduled', label: 'Scheduled' },
            { key: 'due_soon',  label: 'Due Soon'  },
            { key: 'overdue',   label: 'Overdue'   },
        ];
        sd.btn.addEventListener('click', function (e) {
            e.stopPropagation();
            var isOpen = sd.panel.style.display !== 'none';
            document.querySelectorAll('.sf-flt-panel').forEach(function (p) { p.style.display = 'none'; });
            if (isOpen) return;
            sd.panel.style.display = 'block';
            sd.panel.style.cssText += 'min-width:160px;padding:6px 0;';
            sd.panel.innerHTML = '';
            statusOptions.forEach(function (opt) {
                var row = document.createElement('div');
                row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:7px 14px;cursor:pointer;';
                row.addEventListener('mouseenter', function () { row.style.background = '#f8f9fa'; });
                row.addEventListener('mouseleave', function () { row.style.background = ''; });

                var cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.checked = _sfSchedFilter.statuses.indexOf(opt.key) !== -1;
                cb.style.cssText = 'cursor:pointer;width:15px;height:15px;';

                var lspan = document.createElement('span');
                lspan.textContent = opt.label;
                lspan.style.cssText = 'font-size:13px;font-family:Inter,sans-serif;color:#333;';

                function toggle(ev) {
                    ev.stopPropagation();
                    var idx = _sfSchedFilter.statuses.indexOf(opt.key);
                    if (idx === -1) { _sfSchedFilter.statuses.push(opt.key); cb.checked = true; }
                    else           { _sfSchedFilter.statuses.splice(idx, 1); cb.checked = false; }
                    var cnt = _sfSchedFilter.statuses.length;
                    sd.lbl.textContent = cnt ? 'Status (' + cnt + ')' : 'Status';
                    applyScheduleFilters();
                }
                cb.addEventListener('change', toggle);
                row.addEventListener('click', toggle);

                row.appendChild(cb);
                row.appendChild(lspan);
                sd.panel.appendChild(row);
            });
        });
        bar.appendChild(sd.wrap);

        /* 5. More Filters button */
        var moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.style.cssText = 'display:flex;align-items:center;gap:5px;padding:5px 11px;background:#fff;border:1px solid #dee2e6;border-radius:4px;font-size:13px;font-family:Inter,sans-serif;color:#333;cursor:pointer;white-space:nowrap;flex-shrink:0;height:32px;';
        moreBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg><span>More Filters</span>';
        moreBtn.addEventListener('click', function () { _sfOpenMoreFilters(sd.lbl); });
        moreBtn.classList.add('sf-sched-filter-piece');
        bar.appendChild(moreBtn);

        /* Delete Selected — swaps into the same bar in place of the
           keyword/group/vehicle/status filters + ⋮ menu once 1+ rows
           are checked, mirroring the Inspection Tasks/Templates lists. */
        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'sf-sched-list-delete-btn';
        delBtn.textContent = 'Delete Selected';
        Object.assign(delBtn.style, {
            display:      'none',
            height:       '32px',
            padding:      '0 14px',
            border:       '1px solid #dee2e6',
            borderRadius: '4px',
            background:   '#ffffff',
            color:        '#212529',
            fontSize:     '13px',
            fontFamily:   'Inter, sans-serif',
            cursor:       'pointer',
        });
        delBtn.addEventListener('mouseenter', function () { delBtn.style.background = '#f1f3f5'; });
        delBtn.addEventListener('mouseleave', function () { delBtn.style.background = '#ffffff'; });
        delBtn.addEventListener('click', onDeleteSelectedSchedulesClick);
        bar.appendChild(delBtn);

        /* spacer */
        var sp = document.createElement('div');
        sp.style.cssText = 'flex:1;min-width:0;';
        bar.appendChild(sp);

        /* 6. ⋮ kebab */
        var topWrap = document.createElement('div');
        topWrap.className = 'o_sf_km_wrap';
        var topBtn2 = document.createElement('button');
        topBtn2.className = 'o_sf_km_btn sf-top-km-btn';
        topBtn2.type = 'button';
        topBtn2.title = 'Actions';
        topBtn2.innerHTML = '&#8942;';
        var topDrop2 = document.createElement('div');
        topDrop2.className = 'o_sf_km_drop';
        topDrop2.style.cssText = 'right:0;left:auto;';
        var selAll2 = document.createElement('button');
        selAll2.className = 'o_sf_km_item';
        selAll2.type = 'button';
        selAll2.textContent = 'Select All';
        selAll2.addEventListener('click', function (e) {
            e.stopPropagation();
            topDrop2.classList.remove('o_sf_km_open');
            var hCb = document.querySelector('.o_sf_insp_schedule_tree thead .o_checkbox input');
            if (hCb) hCb.click();
        });
        topDrop2.appendChild(selAll2);
        topWrap.appendChild(topBtn2);
        topWrap.appendChild(topDrop2);
        topBtn2.addEventListener('click', function (e) {
            e.stopPropagation();
            var wasOpen = topDrop2.classList.contains('o_sf_km_open');
            document.querySelectorAll('.o_sf_km_drop.o_sf_km_open').forEach(function (d) { d.classList.remove('o_sf_km_open'); });
            if (!wasOpen) topDrop2.classList.add('o_sf_km_open');
        });
        bar.appendChild(topWrap);

        cp.parentNode.insertBefore(bar, cp.nextSibling);

        /* Close all dropdowns on outside click */
        document.addEventListener('click', function () {
            document.querySelectorAll('.sf-flt-panel').forEach(function (p) { p.style.display = 'none'; });
        });
    }

    function ensureScheduleListFilter() {
        var inView = document.querySelector('.o_sf_insp_schedule_tree');

        if (!inView) {
            var old = document.getElementById(SCHED_FILTER_ID);
            if (old) {
                _sfSchedFilter = { keyword: '', groupId: null, vehicleId: null, statuses: [], moreFilters: {} };
                old.parentNode.removeChild(old);
            }
            return;
        }

        if (document.getElementById(SCHED_FILTER_ID)) {
            applyScheduleFilters();
            return;
        }

        var cp = document.querySelector('.o_control_panel');
        if (!cp || !cp.parentNode) return;

        buildScheduleFilterBar(cp);
    }

    /* ── Bulk "Delete Selected" for the Inspection Schedules list ─── */
    function getSelectedScheduleRows() {
        var all = document.querySelectorAll('.o_sf_insp_schedule_tree tbody tr.o_data_row');
        return Array.prototype.filter.call(all, function (row) {
            if (row.classList.contains('o_data_row_selected')) return true;
            var cb = row.querySelector('td.o_list_record_selector input[type="checkbox"]');
            return !!(cb && cb.checked);
        });
    }

    function updateScheduleSelectionBar() {
        var bar = document.getElementById(SCHED_FILTER_ID);
        if (!bar) return;
        var delBtn = bar.querySelector('.sf-sched-list-delete-btn');
        if (!delBtn) return;

        var hasSelection = getSelectedScheduleRows().length > 0;
        delBtn.style.display = hasSelection ? 'inline-flex' : 'none';
        bar.querySelectorAll('.sf-sched-filter-piece').forEach(function (el) {
            el.style.display = hasSelection ? 'none' : '';
        });

        var headerCb = document.querySelector('.o_sf_insp_schedule_tree thead .o_checkbox input');
        if (headerCb) {
            var totalRows = document.querySelectorAll('.o_sf_insp_schedule_tree tbody tr.o_data_row').length;
            var selCount  = getSelectedScheduleRows().length;
            headerCb.indeterminate = selCount > 0 && selCount < totalRows;
        }
    }

    function onDeleteSelectedSchedulesClick() {
        var rows = getSelectedScheduleRows();
        if (!rows.length) return;
        showSfConfirmDialog('Are you sure you want to delete these records?', function () {
            deleteSelectedSchedules();
        });
    }

    /* row.getAttribute('data-id') is the OWL datapoint key, not the real
       res_id (see the SF_SCHED_ID_LIST comment above) — resolve through
       that index-matched list instead. */
    function deleteSelectedSchedules() {
        var rows = getSelectedScheduleRows();
        if (!rows.length) return;

        var ids = rows.map(function (row) {
            return scheduleRowRealId(row);
        }).filter(function (n) { return !!n; });

        if (!ids.length) {
            alert('Record(s) not found. Please refresh and try again.');
            return;
        }

        fetch('/web/dataset/call_kw', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
                jsonrpc: '2.0', id: Date.now(), method: 'call',
                params: {
                    model:  'simply.fleet.inspection.schedule',
                    method: 'unlink',
                    args:   [ids],
                    kwargs: { context: {} },
                },
            }),
        }).then(function (r) { return r.json(); })
          .then(function (res) {
              if (res.error) {
                  alert('Delete failed: ' + (res.error.data && res.error.data.message || res.error.message || 'Unknown'));
              } else {
                  window.location.reload();
              }
          })
          .catch(function (err) { alert('Delete error: ' + err.message); });
    }

    /* Transparent full-viewport backdrop shown behind an open row menu —
       sits above the table rows but below the menu itself, so any click
       outside the menu (including on a row the menu happens to overlap)
       just closes the menu instead of reaching the row underneath. */
    function openScheduleMenuBackdrop() {
        var bd = document.getElementById('sf-sched-menu-backdrop');
        if (bd) return bd;
        bd = document.createElement('div');
        bd.id = 'sf-sched-menu-backdrop';
        Object.assign(bd.style, {
            position: 'fixed',
            inset:    '0',
            /* Must stay BELOW the kebab wrap's own z-index (9998, set in
               makeScheduleDotBtn) — the wrap establishes its own stacking
               context, so the menu's z-index:10000 inside it can never
               out-rank a sibling backdrop that's already above the wrap
               itself. A backdrop at 9999 silently ate every click meant
               for Edit/Delete. This only needs to sit above plain table
               rows (z-index: auto), so anything below 9998 works. */
            zIndex:   '9990',
            background: 'transparent',
        });
        bd.addEventListener('click', function (e) {
            e.stopPropagation();
            document.querySelectorAll('.sf-sched-menu').forEach(function (m) { m.style.display = 'none'; });
            closeScheduleMenuBackdrop();
        });
        document.body.appendChild(bd);
        return bd;
    }
    function closeScheduleMenuBackdrop() {
        var bd = document.getElementById('sf-sched-menu-backdrop');
        if (bd) bd.remove();
    }

    function makeScheduleDotBtn(row, recordId) {
        var wrap = document.createElement('div');
        wrap.className = SF_SCHED_DOT;
        wrap.setAttribute('data-rid', recordId);
        Object.assign(wrap.style, {
            position: 'fixed',
            right:    '60px',
            zIndex:   '9998',
            display:  'none',
        });

        var btn = document.createElement('button');
        btn.innerHTML = '&#8942;';
        btn.title = 'Actions';
        Object.assign(btn.style, {
            background:   '#ffffff',
            border:       '1px solid #b2b2b2',
            cursor:       'pointer',
            fontSize:     '16px',
            color:        '#333333',
            padding:      '2px 8px',
            borderRadius: '4px',
            lineHeight:   '1',
            display:      'block',
        });
        btn.addEventListener('mouseenter', function () { btn.style.background = '#f1f3f5'; });
        btn.addEventListener('mouseleave', function () { btn.style.background = '#ffffff'; });

        var menu = document.createElement('div');
        menu.className = 'sf-sched-menu';
        Object.assign(menu.style, {
            display:      'none',
            position:     'absolute',
            right:        '0',
            top:          'calc(100% + 4px)',
            background:   '#fff',
            border:       '1px solid #dee2e6',
            borderRadius: '4px',
            boxShadow:    '0 4px 12px rgba(0,0,0,.15)',
            zIndex:       '10000',
            minWidth:     '110px',
            overflow:     'hidden',
        });

        [
            { label: 'Edit',   color: '#333333' },
            { label: 'Delete', color: '#dc3545' },
        ].forEach(function (it) {
            var item = document.createElement('div');
            item.textContent = it.label;
            Object.assign(item.style, {
                padding:    '8px 14px',
                cursor:     'pointer',
                fontSize:   '13px',
                color:      it.color,
                fontFamily: 'Inter, sans-serif',
                whiteSpace: 'nowrap',
            });
            item.addEventListener('mouseenter', function () { item.style.background = '#f8f9fa'; });
            item.addEventListener('mouseleave', function () { item.style.background = ''; });
            item.addEventListener('click', function (e) {
                e.stopPropagation();
                menu.style.display = 'none';
                closeScheduleMenuBackdrop();
                if (it.label === 'Edit') {
                    var cell = row.querySelector('td.o_data_cell');
                    if (cell) {
                        /* Bypass the capture-phase blocker (rows should
                           only open via this Edit action, not by clicking
                           the row directly) just for this one synthetic
                           click. */
                        window._sfAllowRowOpen = true;
                        cell.click();
                        window._sfAllowRowOpen = false;
                    } else {
                        row.click();
                    }
                } else {
                    showSfConfirmDialog('Are you sure you want to delete this record?', function () {
                        var rid = scheduleRowRealId(row);
                        if (!rid) {
                            alert('Record not found. Please refresh and try again.');
                            return;
                        }
                        fetch('/web/dataset/call_kw', {
                            method:  'POST',
                            headers: { 'Content-Type': 'application/json' },
                            credentials: 'include',
                            body: JSON.stringify({
                                jsonrpc: '2.0', id: 1, method: 'call',
                                params: {
                                    model:  'simply.fleet.inspection.schedule',
                                    method: 'unlink',
                                    args:   [[rid]],
                                    kwargs: { context: {} },
                                },
                            }),
                        }).then(function (r) { return r.json(); })
                          .then(function (res) {
                              if (res.error) {
                                  alert('Delete failed: ' + (res.error.data && res.error.data.message || res.error.message || 'Unknown'));
                              } else {
                                  window.location.reload();
                              }
                          })
                          .catch(function (err) { alert('Delete error: ' + err.message); });
                    });
                }
            });
            menu.appendChild(item);
        });

        btn.addEventListener('click', function (e) {
            e.stopPropagation();
            var wasOpen = menu.style.display !== 'none';
            var willOpen = !wasOpen;
            document.querySelectorAll('.sf-sched-menu').forEach(function (m) {
                m.style.display = 'none';
            });
            closeScheduleMenuBackdrop();
            menu.style.display = willOpen ? 'block' : 'none';
            if (willOpen) {
                /* Open below the ⋮ button by default; flip upward only
                   when there isn't room below (e.g. the list's last row),
                   so "Delete" doesn't get clipped past the visible area. */
                var btnRect = btn.getBoundingClientRect();
                var spaceBelow = window.innerHeight - btnRect.bottom;
                if (spaceBelow < 100) {
                    menu.style.top = 'auto';
                    menu.style.bottom = 'calc(100% + 4px)';
                } else {
                    menu.style.top = 'calc(100% + 4px)';
                    menu.style.bottom = 'auto';
                }
                openScheduleMenuBackdrop();
            }
        });

        wrap.appendChild(btn);
        wrap.appendChild(menu);
        document.body.appendChild(wrap);
        return wrap;
    }

    function syncScheduleDotPositions() {
        /* While our own confirm dialog is open, don't touch the dots at
           all. document.body.appendChild(overlay) in showSfConfirmDialog
           fires the MutationObserver that drives process(), which would
           otherwise rebuild every row's ⋮ button right here — freshly
           re-created at z-index 9998, well above the confirm dialog's
           z-index 1100, so a rebuilt button could land on top of and
           swallow the click meant for the dialog's Yes button. */
        if (document.querySelector('.sf-confirm-overlay')) {
            document.querySelectorAll('.' + SF_SCHED_DOT).forEach(function (w) { w.style.display = 'none'; });
            return;
        }

        /* Guard: if a menu is open, only reposition — and hide only the
           other row(s) whose ⋮ button would actually sit behind/under
           the open Edit/Delete box (all dots share the same right:60px
           column as the menu, so a vertical range check is enough).
           Every row whose dot doesn't overlap the open menu stays put
           and stays clickable. */
        var openWrap = null, openRid = null;
        document.querySelectorAll('.' + SF_SCHED_DOT).forEach(function (w) {
            var m = w.querySelector('.sf-sched-menu');
            if (m && m.style.display === 'block') { openWrap = w; openRid = w.getAttribute('data-rid'); }
        });
        if (openRid !== null) {
            /* Match each dot to its row by the row's own stable id, not
               array index — see syncTemplateDotPositions for why
               index-matching can snap a dot to a completely wrong row. */
            var dotsByRid = {};
            document.querySelectorAll('.' + SF_SCHED_DOT).forEach(function (w) {
                dotsByRid[w.getAttribute('data-rid')] = w;
            });
            var openClip = _sfScheduleDotClip();

            /* Reposition the open row's own dot first, then read the
               menu's rendered rect off it for the collision check below. */
            var openMenuRect = null;
            Array.from(document.querySelectorAll('.o_sf_insp_schedule_tree tr.o_data_row')).forEach(function (row, idx) {
                var rid = row.getAttribute('data-id') || ('idx-' + idx);
                if (rid !== openRid) return;
                var rect = row.getBoundingClientRect();
                if (!rect.height) return;
                openWrap.style.display = 'flex';
                openWrap.style.top = Math.round(rect.top + (rect.height - 24) / 2) + 'px';
            });
            var menuEl = openWrap.querySelector('.sf-sched-menu');
            if (menuEl) openMenuRect = menuEl.getBoundingClientRect();

            Array.from(document.querySelectorAll('.o_sf_insp_schedule_tree tr.o_data_row')).forEach(function (row, idx) {
                var rid = row.getAttribute('data-id') || ('idx-' + idx);
                if (rid === openRid) return;
                var dot = dotsByRid[rid];
                var rect = row.getBoundingClientRect();
                if (!dot || !rect.height) return;
                var rowMid = rect.top + rect.height / 2;
                if (openClip && (rowMid < openClip.top || rowMid > openClip.bottom)) {
                    dot.style.display = 'none';
                    return;
                }
                var dotTop = Math.round(rect.top + (rect.height - 24) / 2);
                var overlapsMenu = openMenuRect &&
                    !(dotTop + 24 < openMenuRect.top || dotTop > openMenuRect.bottom);
                dot.style.display = overlapsMenu ? 'none' : 'flex';
                dot.style.top = dotTop + 'px';
            });
            return;
        }

        document.querySelectorAll('.' + SF_SCHED_DOT).forEach(function (w) { w.remove(); });

        if (!document.querySelector('.o_sf_insp_schedule_tree')) return;

        var rows = Array.from(document.querySelectorAll('.o_sf_insp_schedule_tree tr.o_data_row'));
        if (!rows.length) return;

        /* Clip boundary — see syncTemplateDotPositions for why rows
           outside the visible table box shouldn't get a floating dot. */
        var clip = _sfScheduleDotClip();

        rows.forEach(function (row, idx) {
            var rect = row.getBoundingClientRect();
            if (!rect.height) return;
            var rowMid = rect.top + rect.height / 2;
            if (clip && (rowMid < clip.top || rowMid > clip.bottom)) return;
            var rid = row.getAttribute('data-id') || ('idx-' + idx);
            var wrap = makeScheduleDotBtn(row, rid);
            wrap.style.top        = Math.round(rect.top + (rect.height - 24) / 2) + 'px';
            wrap.style.display    = 'flex';
            wrap.style.alignItems = 'center';
        });
    }

    function _sfScheduleDotClip() {
        var thead = document.querySelector('.o_sf_insp_schedule_tree .o_list_table thead');
        var box   = document.querySelector('.o_sf_insp_schedule_tree .o_content') ||
                    document.querySelector('.o_sf_insp_schedule_tree .o_list_renderer');
        if (!thead || !box) return null;
        return { top: thead.getBoundingClientRect().bottom, bottom: box.getBoundingClientRect().bottom };
    }

    /* Force header label color inline — a stylesheet rule alone kept
       losing to Odoo's own (equally-!important, later-loaded) list header
       CSS, so set it directly on each th to guarantee it sticks. */
    function darkenScheduleHeaderText() {
        document.querySelectorAll('.o_sf_insp_schedule_tree thead th').forEach(function (th) {
            th.style.setProperty('color', '#000000', 'important');
        });
    }

    function setupInspectionScheduleList() {
        loadScheduleIdList();
        syncScheduleProxyButton();
        ensureScheduleListFilter();
        syncScheduleDotPositions();
        darkenScheduleHeaderText();
        updateScheduleSelectionBar();
        syncSchedulePagination();
    }

    /* ═══════════════════════════════════════════════════════════════
       Inspection Submissions LIST — filter bar + banner + proxy btn
    ═══════════════════════════════════════════════════════════════ */
    var INSP_SUB_FILTER_ID = 'sf-insp-sub-filter';
    var INSP_SUB_PROXY_ID  = 'sf-insp-sub-add-btn';
    var INSP_SUB_BANNER_ID = 'sf-insp-sub-banner';
    var INSP_SUB_TITLE_ID  = 'sf-insp-sub-title';

    /* Real database ids, in the same natural order the list itself is
       fetched in — see the SF_SCHED_ID_LIST comment for why row data-id
       (an OWL datapoint key, not the res_id) can't be used directly. */
    var SF_SUB_ID_LIST      = [];
    var _sfSubIdListLoading = false;
    var _sfSubIdListLoadedAt = 0;
    function loadSubIdList() {
        if (_sfSubIdListLoading) return;
        if (Date.now() - _sfSubIdListLoadedAt < 15000) return;
        _sfSubIdListLoading = true;
        fetch('/web/dataset/call_kw', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
                jsonrpc: '2.0', id: 1, method: 'call',
                params: {
                    model:  'simply.fleet.vehicle.inspection',
                    method: 'search_read',
                    args:   [[]],
                    kwargs: { fields: ['id'], limit: 0 },
                },
            }),
        }).then(function (r) { return r.json(); })
          .then(function (res) {
              if (res.result) {
                  SF_SUB_ID_LIST = res.result.map(function (rec) { return rec.id; });
              }
          }).catch(function () {})
          .finally(function () {
              _sfSubIdListLoading = false;
              _sfSubIdListLoadedAt = Date.now();
          });
    }
    function subRowRealId(row) {
        var rows = Array.from(document.querySelectorAll('.o_sf_insp_sub_tree tbody tr.o_data_row'));
        var idx = rows.indexOf(row);
        return idx !== -1 ? SF_SUB_ID_LIST[idx] : undefined;
    }

    /* ── Bulk "Delete Selected" for the Inspection Submissions list ── */
    function getSelectedSubRows() {
        var all = document.querySelectorAll('.o_sf_insp_sub_tree tbody tr.o_data_row');
        return Array.prototype.filter.call(all, function (row) {
            if (row.classList.contains('o_data_row_selected')) return true;
            var cb = row.querySelector('td.o_list_record_selector input[type="checkbox"]');
            return !!(cb && cb.checked);
        });
    }

    function updateSubSelectionBar() {
        var bar = document.getElementById(INSP_SUB_FILTER_ID);
        if (!bar) return;
        var delBtn = bar.querySelector('.sf-sub-list-delete-btn');
        if (!delBtn) return;

        var hasSelection = getSelectedSubRows().length > 0;
        delBtn.style.display = hasSelection ? 'inline-flex' : 'none';
        bar.querySelectorAll('.sf-sub-filter-piece').forEach(function (el) {
            el.style.display = hasSelection ? 'none' : '';
        });

        var headerCb = document.querySelector('.o_sf_insp_sub_tree thead .o_checkbox input');
        if (headerCb) {
            var totalRows = document.querySelectorAll('.o_sf_insp_sub_tree tbody tr.o_data_row').length;
            var selCount  = getSelectedSubRows().length;
            headerCb.indeterminate = selCount > 0 && selCount < totalRows;
        }
    }

    function onDeleteSelectedSubsClick() {
        var rows = getSelectedSubRows();
        if (!rows.length) return;
        showSfConfirmDialog('Are you sure you want to delete these records?', function () {
            deleteSelectedSubs();
        });
    }

    function deleteSelectedSubs() {
        var rows = getSelectedSubRows();
        if (!rows.length) return;

        var ids = rows.map(function (row) {
            return subRowRealId(row);
        }).filter(function (n) { return !!n; });

        if (!ids.length) {
            alert('Record(s) not found. Please refresh and try again.');
            return;
        }

        fetch('/web/dataset/call_kw', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
                jsonrpc: '2.0', id: Date.now(), method: 'call',
                params: {
                    model:  'simply.fleet.vehicle.inspection',
                    method: 'unlink',
                    args:   [ids],
                    kwargs: { context: {} },
                },
            }),
        }).then(function (r) { return r.json(); })
          .then(function (res) {
              if (res.error) {
                  alert('Delete failed: ' + (res.error.data && res.error.data.message || res.error.message || 'Unknown'));
              } else {
                  window.location.reload();
              }
          })
          .catch(function (err) { alert('Delete error: ' + err.message); });
    }

    var _sfInspFilter = {
        keyword: '', groupId: null, vehicleId: null,
        submission: 'all',          /* 'all' | 'with_issues' | 'without_issues' */
        datePeriod: 'all_time',     /* preset key */
        dateFrom:   '',             /* YYYY-MM-DD */
        dateTo:     '',             /* YYYY-MM-DD */
        moreFilters: {}
    };
    var _sfInspGroupCache   = null;
    var _sfInspVehicleCache = null;
    var _sfInspVehicleNames = {};
    var _sfInspGroupVehCache = {};

    /* More-filter field definitions for Inspection Submissions */
    var _sfInspMoreFilterFields = [
        { key: 'formName',     label: 'Form Name',     colSel: 'td[name="inspection_template_id"]', ftype: 'text' },
        { key: 'inspectionBy', label: 'Inspection By', colSel: 'td[name="inspector_id"]',           ftype: 'text' },
        { key: 'issues',       label: 'Issues',        colSel: 'td[name="total_issues"]',           ftype: 'text' },
    ];

    /* Compute from/to dates for a given period key */
    function _sfCalcDateRange(period) {
        var t = new Date(); t.setHours(0, 0, 0, 0);
        var from, to = new Date(t);
        if      (period === 'today')      { from = new Date(t); }
        else if (period === 'yesterday')  { from = new Date(t); from.setDate(from.getDate()-1); to = new Date(from); }
        else if (period === '7days')      { from = new Date(t); from.setDate(from.getDate()-6); }
        else if (period === '30days')     { from = new Date(t); from.setDate(from.getDate()-29); }
        else if (period === '90days')     { from = new Date(t); from.setDate(from.getDate()-89); }
        else if (period === 'this_month') { from = new Date(t.getFullYear(), t.getMonth(), 1); }
        else if (period === 'this_year')  { from = new Date(t.getFullYear(), 0, 1); }
        else return { from: '', to: '' };
        return { from: from.toISOString().split('T')[0], to: to.toISOString().split('T')[0] };
    }

    function _sfFmtDateUS(iso) {
        if (!iso) return '';
        var p = iso.split('-'); if (p.length < 3) return iso;
        return p[1] + '/' + p[2] + '/' + p[0];
    }

    /* ── Parse date from Odoo list cell text (handles multiple formats) ── */
    function _sfParseInspDate(txt) {
        if (!txt || txt === '-') return null;
        var d = new Date(txt.trim());
        if (!isNaN(d.getTime())) return d;
        var m1 = txt.match(/([A-Za-z]{3}\s+\d{1,2},\s*\d{4})/);
        if (m1) { d = new Date(m1[1]); if (!isNaN(d.getTime())) return d; }
        var m2 = txt.match(/(\d{2})\/(\d{2})\/(\d{4})/);
        if (m2) { d = new Date(m2[3] + '-' + m2[1] + '-' + m2[2]); if (!isNaN(d.getTime())) return d; }
        var m3 = txt.match(/(\d{4}-\d{2}-\d{2})/);
        if (m3) { d = new Date(m3[1]); if (!isNaN(d.getTime())) return d; }
        return null;
    }

    /* ── Apply all active inspection submission filters to DOM rows ── */
    function applyInspFilters() {
        var f = _sfInspFilter;
        var rows = document.querySelectorAll('.o_sf_insp_sub_tree .o_data_row');

        var fromDate = f.dateFrom ? new Date(f.dateFrom + 'T00:00:00') : null;
        var toDate   = f.dateTo   ? new Date(f.dateTo   + 'T23:59:59') : null;

        rows.forEach(function (row) {
            var show = true;

            /* keyword */
            if (show && f.keyword) {
                if (row.textContent.toLowerCase().indexOf(f.keyword.toLowerCase()) === -1) show = false;
            }

            /* vehicle filter */
            if (show && f.vehicleId !== null) {
                var vname = (_sfInspVehicleNames[f.vehicleId] || '').toLowerCase();
                var vc = row.querySelector('td[name="vehicle_id"]');
                if (!vc || vc.textContent.toLowerCase().trim() !== vname) show = false;
            }

            /* group filter */
            if (show && f.groupId !== null) {
                var gvs = _sfInspGroupVehCache[f.groupId] || [];
                var vc2 = row.querySelector('td[name="vehicle_id"]');
                var ct2 = vc2 ? vc2.textContent.toLowerCase().trim() : '';
                if (!gvs.some(function (v) { return v.name.toLowerCase() === ct2; })) show = false;
            }

            /* submission filter: with_issues / without_issues */
            if (show && f.submission !== 'all') {
                var issueCell = row.querySelector('td[name="total_issues"]');
                var issueNum  = issueCell ? parseInt(issueCell.textContent.trim(), 10) || 0 : 0;
                if (f.submission === 'with_issues'    && issueNum === 0) show = false;
                if (f.submission === 'without_issues' && issueNum > 0)   show = false;
            }

            /* date range filter (from / to) */
            if (show && (fromDate || toDate)) {
                var dc = row.querySelector('td[name="inspection_date"]');
                var dt = dc ? dc.textContent.trim() : '';
                if (dt) {
                    var rd = _sfParseInspDate(dt);
                    if (rd) {
                        if (fromDate && rd < fromDate) show = false;
                        if (toDate   && rd > toDate)   show = false;
                    }
                }
            }

            /* more filters (text: Is / Is Not / Contains) */
            if (show) {
                var mf = f.moreFilters || {};
                _sfInspMoreFilterFields.forEach(function (field) {
                    if (!show) return;
                    var entry = mf[field.key];
                    if (!entry || !entry.value) return;
                    var cell = row.querySelector(field.colSel);
                    var cv = (cell ? cell.textContent : '').toLowerCase().trim();
                    var ev = entry.value.toLowerCase().trim();
                    var m;
                    if (entry.type === 'is')          m = cv === ev;
                    else if (entry.type === 'is_not') m = cv !== ev;
                    else                               m = cv.indexOf(ev) !== -1;
                    if (!m) show = false;
                });
            }

            row.style.display = show ? '' : 'none';
        });

        _sfSyncInspNoRecords();
    }

    /* ── "No Records" row when all rows hidden or list is empty ── */
    function _sfSyncInspNoRecords() {
        var NO_REC_ID = 'sf-insp-no-records-row';

        /* always kill Odoo's empty-state widget directly */
        document.querySelectorAll('.o_view_nocontent, .o_nocontent_help').forEach(function (el) {
            el.style.setProperty('display', 'none', 'important');
        });

        var tbody = document.querySelector('.o_sf_insp_sub_tree tbody');
        if (!tbody) return;

        var dataRows = Array.from(document.querySelectorAll('.o_sf_insp_sub_tree .o_data_row'));
        var anyVisible = dataRows.some(function (r) { return r.style.display !== 'none'; });

        var noRec = document.getElementById(NO_REC_ID);
        if (!anyVisible) {
            if (!noRec) {
                noRec = document.createElement('tr');
                noRec.id = NO_REC_ID;
                var td = document.createElement('td');
                td.colSpan = 10;
                td.style.cssText = 'text-align:center;padding:32px 0;color:#333333;font-size:14px;font-family:Inter,sans-serif;';
                td.textContent = 'No Records';
                noRec.appendChild(td);
            }
            tbody.appendChild(noRec);
            noRec.style.display = '';
        } else {
            if (noRec) noRec.style.display = 'none';
        }
    }

    /* ── Modal: list of vehicles not inspected in last 7 days ── */
    function _sfOpenUninspectedVehiclesModal(vehicles) {
        var existing = document.getElementById('sf-uninspected-veh-modal');
        if (existing) { existing.remove(); return; }

        var overlay = document.createElement('div');
        overlay.id = 'sf-uninspected-veh-modal';
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:20000;display:flex;align-items:center;justify-content:center;';
        overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });

        var modal = document.createElement('div');
        modal.style.cssText = 'background:#fff;border-radius:8px;width:460px;max-width:92vw;box-shadow:0 8px 32px rgba(0,0,0,.2);font-family:Inter,sans-serif;overflow:hidden;display:flex;flex-direction:column;max-height:80vh;';

        var mhdr = document.createElement('div');
        mhdr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:16px 20px;border-bottom:1px solid #e9ecef;flex-shrink:0;';
        var mtitle = document.createElement('span');
        mtitle.textContent = 'Non Inspected Vehicles';
        mtitle.style.cssText = 'font-size:15px;font-weight:600;color:#212529;';
        var mclose = document.createElement('button');
        mclose.innerHTML = '&#x2715;';
        mclose.type = 'button';
        mclose.style.cssText = 'background:none;border:none;font-size:17px;cursor:pointer;color:#333333;padding:0;line-height:1;';
        mclose.addEventListener('click', function () { overlay.remove(); });
        mhdr.appendChild(mtitle); mhdr.appendChild(mclose);
        modal.appendChild(mhdr);

        var mbody = document.createElement('div');
        mbody.style.cssText = 'padding:0;overflow-y:auto;';

        if (!vehicles.length) {
            var empty = document.createElement('div');
            empty.style.cssText = 'padding:24px 20px;text-align:center;color:#6c757d;font-size:13px;';
            empty.textContent = 'No vehicles to show.';
            mbody.appendChild(empty);
        } else {
            var table = document.createElement('table');
            table.style.cssText = 'width:100%;border-collapse:collapse;font-size:13.5px;color:#212529;';

            var thead = document.createElement('thead');
            var htr = document.createElement('tr');
            ['Vehicle Name', 'Driver/Operator'].forEach(function (h) {
                var th = document.createElement('th');
                th.textContent = h;
                th.style.cssText = 'text-align:left;padding:10px 20px;font-size:12.5px;font-weight:600;color:#495057;border-bottom:1px solid #e9ecef;';
                htr.appendChild(th);
            });
            thead.appendChild(htr);
            table.appendChild(thead);

            var tbody = document.createElement('tbody');
            vehicles.forEach(function (v) {
                var row = document.createElement('tr');
                var tdName = document.createElement('td');
                tdName.textContent = v.name || '-';
                tdName.style.cssText = 'padding:10px 20px;border-bottom:1px solid #f1f3f5;';
                var tdDriver = document.createElement('td');
                tdDriver.textContent = (v.driver_id && v.driver_id[1]) ? v.driver_id[1] : 'Not Assigned';
                tdDriver.style.cssText = 'padding:10px 20px;border-bottom:1px solid #f1f3f5;color:' + ((v.driver_id && v.driver_id[1]) ? '#212529' : '#6c757d') + ';';
                row.appendChild(tdName); row.appendChild(tdDriver);
                tbody.appendChild(row);
            });
            table.appendChild(tbody);
            mbody.appendChild(table);
        }

        modal.appendChild(mbody);
        overlay.appendChild(modal);
        document.body.appendChild(overlay);
    }

    /* ── Warning banner: X/Y vehicles not inspected in last 7 days ── */
    var _sfInspBannerLoading = false;
    function _sfShowInspBanner(cp) {
        if (document.getElementById(INSP_SUB_BANNER_ID) || _sfInspBannerLoading) return;
        _sfInspBannerLoading = true;

        var sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        var sevenDaysAgoStr = sevenDaysAgo.toISOString().split('T')[0];

        _sfFetch('simply.fleet.vehicle', [['active', '=', true]], ['id', 'name', 'driver_id'], function (allVehicles) {
            var total = allVehicles.length;
            if (!total) { _sfInspBannerLoading = false; return; }

            _sfFetch('simply.fleet.vehicle.inspection',
                [['inspection_date', '>=', sevenDaysAgoStr]],
                ['vehicle_id'],
                function (inspections) {
                    _sfInspBannerLoading = false;
                    var inspectedIds = {};
                    inspections.forEach(function (r) { if (r.vehicle_id) inspectedIds[r.vehicle_id[0]] = true; });
                    var uninspectedVehicles = allVehicles.filter(function (v) { return !inspectedIds[v.id]; });
                    var uninspected = uninspectedVehicles.length;
                    if (uninspected <= 0) return;

                    var banner = document.createElement('div');
                    banner.id = INSP_SUB_BANNER_ID;
                    banner.style.cssText = 'padding:3px 16px;background:#ffd54f;display:flex;align-items:center;gap:8px;font-size:13px;font-family:Inter,sans-serif;color:#000000;';

                    var icon = document.createElement('span');
                    icon.innerHTML = '&#9888;&#xFE0E;';
                    icon.style.cssText = 'font-size:15px;flex-shrink:0;';

                    var txt = document.createElement('span');
                    txt.innerHTML = '<strong>' + uninspected + '/' + total + ' vehicles</strong> have not been inspected in the last 7 days.&nbsp;' +
                        '<a href="#" style="color:#0d6efd;font-weight:500;text-decoration:underline;cursor:pointer;">Click here to view details</a>';

                    txt.querySelector('a').addEventListener('click', function (e) {
                        e.preventDefault();
                        _sfOpenUninspectedVehiclesModal(uninspectedVehicles);
                    });

                    banner.appendChild(icon);
                    banner.appendChild(txt);

                    var filterBar = document.getElementById(INSP_SUB_FILTER_ID);
                    var anchor = filterBar || cp;
                    if (anchor && anchor.parentNode) {
                        anchor.parentNode.insertBefore(banner, anchor.nextSibling);
                    }
                }
            );
        });
    }

    /* ── Proxy "Add Inspection" button (overlays real Odoo New btn) ── */
    function getInspSubProxy() {
        var btn = document.getElementById(INSP_SUB_PROXY_ID);
        if (btn) return btn;

        btn = document.createElement('button');
        btn.id = INSP_SUB_PROXY_ID;
        btn.type = 'button';
        btn.textContent = 'Add Inspection';
        Object.assign(btn.style, {
            position:     'fixed',
            zIndex:       '9999',
            display:      'none',
            alignItems:   'center',
            background:   '#1d2c3f',
            color:        '#ffffff',
            border:       'none',
            borderRadius: '4px',
            padding:      '0 12px',
            fontSize:     '14px',
            fontFamily:   'Inter, sans-serif',
            fontWeight:   '400',
            height:       '32px',
            cursor:       'pointer',
            whiteSpace:   'nowrap',
        });
        btn.addEventListener('mouseenter', function () { btn.style.background = '#25374c'; });
        btn.addEventListener('mouseleave', function () { btn.style.background = '#1d2c3f'; });
        btn.addEventListener('click', function () {
            var real = document.querySelector('.o_control_panel .btn-primary');
            if (real) real.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        });
        document.body.appendChild(btn);
        return btn;
    }

    function injectInspSubCPCSS() {
        var id = 'sf-insp-sub-cp-style';
        if (document.getElementById(id)) return;
        var s = document.createElement('style');
        s.id = id;
        s.textContent = [
            'body.sf-insp-sub-list .o_control_panel .o_cp_buttons           { display: none !important; }',
            'body.sf-insp-sub-list .o_control_panel .o_control_panel_actions { display: none !important; }',
            'body.sf-insp-sub-list .o_control_panel button.btn-primary        { display: none !important; }',
            'body.sf-insp-sub-list .o_control_panel .o_searchview             { display: none !important; }',
            'body.sf-insp-sub-list .o_control_panel .o_cp_bottom              { display: none !important; }',
            'body.sf-insp-sub-list .o_control_panel .o_search_panel           { display: none !important; }',
            'body.sf-insp-sub-list .o_control_panel .o_breadcrumb             { display: none !important; }',
            'body.sf-insp-sub-list .o_control_panel .o_pager                  { display: none !important; }',
            'body.sf-insp-sub-list .o_control_panel .o_cp_action_menus        { display: none !important; }',
            'body.sf-insp-sub-list .o_control_panel { min-height: 45px !important; }',
            'body.sf-insp-sub-list .o_control_panel .o_control_panel_main, body.sf-insp-sub-list .o_control_panel .o_cp_top { min-height: 45px !important; }',
            /* hide the "Create your first vehicle inspection" empty-state illustration */
            'body.sf-insp-sub-list .o_view_nocontent                          { display: none !important; }',
            'body.sf-insp-sub-list .o_nocontent_help                          { display: none !important; }',
            'body.sf-insp-sub-list .o_view_nocontent_smiling_face             { display: none !important; }',
            'body.sf-insp-sub-list [class*="nocontent"]                       { display: none !important; }',
        ].join('\n');
        document.head.appendChild(s);
    }

    function syncInspSubTitle(cp) {
        var titleEl = document.getElementById(INSP_SUB_TITLE_ID);
        if (!titleEl) {
            titleEl = document.createElement('div');
            titleEl.id = INSP_SUB_TITLE_ID;
            titleEl.textContent = 'Inspection Submissions';
            Object.assign(titleEl.style, {
                position:      'fixed',
                zIndex:        '9998',
                fontSize:      '18px',
                fontWeight:    '500',
                color:         '#000000',
                fontFamily:    'Inter, sans-serif',
                display:       'flex',
                alignItems:    'center',
                pointerEvents: 'none',
            });
            document.body.appendChild(titleEl);
        }
        var rect = cp.getBoundingClientRect();
        titleEl.style.top  = Math.round(rect.top + (rect.height - 28) / 2) + 'px';
        titleEl.style.left = Math.round(rect.left + 16) + 'px';
    }

    function syncInspSubProxyButton() {
        injectInspSubCPCSS();

        var proxy  = getInspSubProxy();
        var inView = document.querySelector('.o_sf_insp_sub_tree');
        var cp     = document.querySelector('.o_control_panel');

        if (!inView || !cp) {
            proxy.style.display = 'none';
            document.body.classList.remove('sf-insp-sub-list');
            var titleEl = document.getElementById(INSP_SUB_TITLE_ID);
            if (titleEl) titleEl.remove();
            return;
        }

        document.body.classList.add('sf-insp-sub-list');
        var rect = cp.getBoundingClientRect();
        if (rect.height === 0) { setTimeout(syncInspSubProxyButton, 150); return; }

        syncInspSubTitle(cp);

        proxy.style.top     = Math.round(rect.top + (rect.height - 32) / 2) + 'px';
        proxy.style.right   = '16px';
        proxy.style.display = 'flex';
    }

    /* ── Build the filter bar ── */
    function buildInspSubFilterBar(cp) {
        var bar = document.createElement('div');
        bar.id = INSP_SUB_FILTER_ID;
        bar.style.cssText = 'padding:8px 16px;background:#f9f9f9;border-bottom:1px solid #e9ecef;display:flex;align-items:center;gap:8px;flex-wrap:nowrap;';

        /* 1. Keyword */
        var kwInp = document.createElement('input');
        kwInp.type = 'text';
        kwInp.placeholder = 'Filter By Keyword';
        kwInp.style.cssText = 'height:32px;padding:0 10px;border:1px solid #dee2e6;border-radius:4px;font-size:13px;font-family:Inter,sans-serif;outline:none;width:150px;flex-shrink:0;';
        kwInp.addEventListener('focus', function () { kwInp.style.borderColor = '#86b7fe'; });
        kwInp.addEventListener('blur',  function () { kwInp.style.borderColor = '#dee2e6'; });
        kwInp.addEventListener('input', function () { _sfInspFilter.keyword = kwInp.value; applyInspFilters(); });
        kwInp.classList.add('sf-sub-filter-piece');
        bar.appendChild(kwInp);

        /* 2. All Groups */
        var gd = _sfMakeFltBtn('All Groups');
        gd.btn.addEventListener('click', function (e) {
            e.stopPropagation();
            var isOpen = gd.panel.style.display !== 'none';
            document.querySelectorAll('.sf-flt-panel').forEach(function (p) { p.style.display = 'none'; });
            if (isOpen) return;
            gd.panel.style.display = 'flex';
            gd.panel.style.cssText += 'flex-direction:column;min-width:220px;max-height:300px;overflow:hidden;';
            gd.panel.innerHTML = '<div style="padding:8px 12px;color:#333333;font-size:13px;">Loading...</div>';

            function afterGroupsLoaded(groups) {
                _sfFillGroupSearchPanel(gd.panel, groups, function (id) { return _sfInspFilter.groupId === id; }, function (id, name) {
                    _sfInspFilter.groupId = id; _sfInspFilter.vehicleId = null;
                    gd.lbl.textContent = name; gd.panel.style.display = 'none';
                    if (id === null) { applyInspFilters(); return; }
                    _sfFetch('simply.fleet.vehicle', [['group_id', '=', id]], ['id', 'name'], function (vs) {
                        _sfInspGroupVehCache[id] = vs; applyInspFilters();
                    });
                });
            }

            if (_sfInspGroupCache) { afterGroupsLoaded(_sfInspGroupCache); return; }
            _sfFetch('simply.fleet.vehicle.group', [], ['id', 'name'], function (groups) {
                _sfInspGroupCache = groups; afterGroupsLoaded(groups);
            });
        });
        gd.wrap.classList.add('sf-sub-filter-piece');
        bar.appendChild(gd.wrap);

        /* 3. Search vehicles */
        var vd = _sfMakeFltBtn('Search vehicles');
        vd.btn.addEventListener('click', function (e) {
            e.stopPropagation();
            var isOpen = vd.panel.style.display !== 'none';
            document.querySelectorAll('.sf-flt-panel').forEach(function (p) { p.style.display = 'none'; });
            if (isOpen) return;

            vd.panel.innerHTML = '';
            vd.panel.style.cssText = 'display:block;position:absolute;top:calc(100% + 4px);left:0;z-index:10001;background:#fff;border:1px solid #dee2e6;border-radius:4px;box-shadow:0 4px 14px rgba(0,0,0,.12);min-width:260px;max-height:340px;overflow-y:auto;';

            function renderVehicles(vehicles) {
                vd.panel.innerHTML = '';
                vd.panel.appendChild(_sfMakeListOpt('All Vehicles', _sfInspFilter.vehicleId === null, function () {
                    _sfInspFilter.vehicleId = null; vd.lbl.textContent = 'Search vehicles';
                    vd.panel.style.display = 'none'; applyInspFilters();
                }));
                vehicles.forEach(function (v) {
                    _sfInspVehicleNames[v.id] = v.name;
                    vd.panel.appendChild(_sfMakeVehicleItem(v, _sfInspFilter.vehicleId === v.id, function () {
                        _sfInspFilter.vehicleId = v.id; vd.lbl.textContent = v.name;
                        vd.panel.style.display = 'none'; applyInspFilters();
                    }));
                });
            }

            if (_sfInspVehicleCache) { renderVehicles(_sfInspVehicleCache); return; }
            vd.panel.innerHTML = '<div style="padding:8px 12px;color:#333333;font-size:13px;">Loading...</div>';
            _sfFetch('simply.fleet.vehicle', [], ['id', 'name', 'vehicle_type_id', 'state'], function (vehicles) {
                _sfInspVehicleCache = vehicles;
                renderVehicles(vehicles);
            }, { active_test: false });
        });
        vd.wrap.classList.add('sf-sub-filter-piece');
        bar.appendChild(vd.wrap);

        /* 4. All Submissions (issues filter) */
        var subOpts = [
            { key: 'all',            label: 'All Submissions' },
            { key: 'with_issues',    label: 'With Issues'     },
            { key: 'without_issues', label: 'Without Issues'  },
        ];
        var subd = _sfMakeFltBtn('All Submissions');
        subd.btn.addEventListener('click', function (e) {
            e.stopPropagation();
            var isOpen = subd.panel.style.display !== 'none';
            document.querySelectorAll('.sf-flt-panel').forEach(function (p) { p.style.display = 'none'; });
            if (isOpen) return;
            subd.panel.style.cssText = 'display:block;position:absolute;top:calc(100% + 4px);left:0;z-index:10001;background:#fff;border:1px solid #dee2e6;border-radius:4px;box-shadow:0 4px 14px rgba(0,0,0,.12);min-width:165px;padding:6px 0;';
            subd.panel.innerHTML = '';
            subOpts.forEach(function (opt) {
                subd.panel.appendChild(_sfMakeListOpt(opt.label, _sfInspFilter.submission === opt.key, function () {
                    _sfInspFilter.submission = opt.key; subd.lbl.textContent = opt.label;
                    subd.panel.style.display = 'none'; applyInspFilters();
                }));
            });
        });
        subd.wrap.classList.add('sf-sub-filter-piece');
        bar.appendChild(subd.wrap);

        /* 5. Date range — two-panel dropdown */
        var datd = _sfMakeFltBtn('Last 7 Days');
        datd.btn.addEventListener('click', function (e) {
            e.stopPropagation();
            var isOpen = datd.panel.style.display !== 'none';
            document.querySelectorAll('.sf-flt-panel').forEach(function (p) { p.style.display = 'none'; });
            if (isOpen) return;

            datd.panel.innerHTML = '';
            datd.panel.style.cssText = 'display:flex;position:absolute;top:calc(100% + 4px);left:0;z-index:10001;background:#fff;border:1px solid #dee2e6;border-radius:4px;box-shadow:0 4px 14px rgba(0,0,0,.12);min-width:420px;overflow:hidden;';

            var datePresets = [
                { key: 'all_time',   label: 'All Time'    },
                { key: 'today',      label: 'Today'       },
                { key: 'yesterday',  label: 'Yesterday'   },
                { key: '7days',      label: 'Last 7 Days' },
                { key: '30days',     label: 'Last 30 Days'},
                { key: '90days',     label: 'Last 90 Days'},
                { key: 'this_month', label: 'This Month'  },
                { key: 'this_year',  label: 'This Year'   },
                { key: 'custom',     label: 'Custom'      },
            ];

            var dLeft = document.createElement('div');
            dLeft.style.cssText = 'width:160px;flex-shrink:0;border-right:1px solid #e9ecef;padding:6px 0;background:#fafbfc;';

            var dRight = document.createElement('div');
            dRight.style.cssText = 'flex:1;padding:12px 14px;display:flex;flex-direction:column;gap:8px;';

            var dFromLbl = document.createElement('div');
            dFromLbl.textContent = 'From';
            dFromLbl.style.cssText = 'font-size:11px;color:#333333;font-weight:600;text-transform:uppercase;letter-spacing:.5px;';
            var dFromInp = document.createElement('input');
            dFromInp.type = 'date'; dFromInp.value = _sfInspFilter.dateFrom || '';
            dFromInp.style.cssText = 'width:100%;padding:6px 8px;border:1px solid #dee2e6;border-radius:4px;font-size:13px;outline:none;box-sizing:border-box;cursor:pointer;';
            dFromInp.addEventListener('focus', function () { dFromInp.style.borderColor = '#86b7fe'; });
            dFromInp.addEventListener('blur',  function () { dFromInp.style.borderColor = '#dee2e6'; });

            var dToLbl = document.createElement('div');
            dToLbl.textContent = 'To';
            dToLbl.style.cssText = 'font-size:11px;color:#333333;font-weight:600;text-transform:uppercase;letter-spacing:.5px;';
            var dToInp = document.createElement('input');
            dToInp.type = 'date'; dToInp.value = _sfInspFilter.dateTo || '';
            dToInp.style.cssText = 'width:100%;padding:6px 8px;border:1px solid #dee2e6;border-radius:4px;font-size:13px;outline:none;box-sizing:border-box;cursor:pointer;';
            dToInp.addEventListener('focus', function () { dToInp.style.borderColor = '#86b7fe'; });
            dToInp.addEventListener('blur',  function () { dToInp.style.borderColor = '#dee2e6'; });

            var activePeriod = _sfInspFilter.datePeriod || 'all_time';

            function renderDatePresets() {
                dLeft.innerHTML = '';
                datePresets.forEach(function (pr) {
                    var item = document.createElement('div');
                    var isA = pr.key === activePeriod;
                    item.style.cssText = 'padding:8px 14px;cursor:pointer;font-size:13px;font-family:Inter,sans-serif;' +
                        'color:' + (isA ? '#fff' : '#333') + ';' +
                        'background:' + (isA ? '#205375' : '') + ';';
                    item.textContent = pr.label;
                    item.addEventListener('mouseenter', function () { if (!isA) item.style.background = '#f1f3f5'; });
                    item.addEventListener('mouseleave', function () { if (!isA) item.style.background = ''; });
                    item.addEventListener('click', function (ev) {
                        ev.stopPropagation();
                        activePeriod = pr.key;
                        if (pr.key !== 'custom') {
                            var range = _sfCalcDateRange(pr.key);
                            dFromInp.value = range.from || '';
                            dToInp.value   = range.to   || '';
                        }
                        renderDatePresets();
                    });
                    dLeft.appendChild(item);
                });
            }
            renderDatePresets();

            var dApplyBtn = document.createElement('button');
            dApplyBtn.type = 'button';
            dApplyBtn.textContent = 'Apply';
            dApplyBtn.style.cssText = 'padding:6px 16px;background:#205375;color:#fff;border:none;border-radius:4px;font-size:13px;cursor:pointer;align-self:flex-end;margin-top:4px;';
            dApplyBtn.addEventListener('mouseenter', function () { dApplyBtn.style.background = '#184460'; });
            dApplyBtn.addEventListener('mouseleave', function () { dApplyBtn.style.background = '#205375'; });
            dApplyBtn.addEventListener('click', function (ev) {
                ev.stopPropagation();
                _sfInspFilter.datePeriod = activePeriod;
                if (activePeriod === 'custom') {
                    _sfInspFilter.dateFrom = dFromInp.value;
                    _sfInspFilter.dateTo   = dToInp.value;
                } else {
                    var r = _sfCalcDateRange(activePeriod);
                    _sfInspFilter.dateFrom = r.from || '';
                    _sfInspFilter.dateTo   = r.to   || '';
                }
                var activeLabel = (datePresets.filter(function (p) { return p.key === activePeriod; })[0] || {}).label || 'Custom';
                datd.lbl.textContent = activeLabel;
                datd.panel.style.display = 'none';
                applyInspFilters();
            });

            dRight.appendChild(dFromLbl);
            dRight.appendChild(dFromInp);
            dRight.appendChild(dToLbl);
            dRight.appendChild(dToInp);
            dRight.appendChild(dApplyBtn);

            datd.panel.appendChild(dLeft);
            datd.panel.appendChild(dRight);
        });
        datd.wrap.classList.add('sf-sub-filter-piece');
        bar.appendChild(datd.wrap);

        /* 6. More Filters */
        var moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.style.cssText = 'display:flex;align-items:center;gap:5px;padding:5px 11px;background:#fff;border:1px solid #dee2e6;border-radius:4px;font-size:13px;font-family:Inter,sans-serif;color:#333;cursor:pointer;white-space:nowrap;flex-shrink:0;height:32px;';
        moreBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg><span>More Filters</span>';
        moreBtn.addEventListener('mouseenter', function () { moreBtn.style.background = '#f8f9fa'; });
        moreBtn.addEventListener('mouseleave', function () { moreBtn.style.background = '#fff'; });
        moreBtn.addEventListener('click', function () { _sfOpenInspMoreFilters(); });
        moreBtn.classList.add('sf-sub-filter-piece');
        bar.appendChild(moreBtn);

        /* Delete Selected — swaps into the same bar in place of the
           keyword/group/vehicle/submission/date filters + More Filters
           once 1+ rows are checked, mirroring the Inspection Schedules list. */
        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'sf-sub-list-delete-btn';
        delBtn.textContent = 'Delete Selected';
        Object.assign(delBtn.style, {
            display:      'none',
            height:       '32px',
            padding:      '0 14px',
            border:       '1px solid #dee2e6',
            borderRadius: '4px',
            background:   '#ffffff',
            color:        '#212529',
            fontSize:     '13px',
            fontFamily:   'Inter, sans-serif',
            cursor:       'pointer',
        });
        delBtn.addEventListener('mouseenter', function () { delBtn.style.background = '#f1f3f5'; });
        delBtn.addEventListener('mouseleave', function () { delBtn.style.background = '#ffffff'; });
        delBtn.addEventListener('click', onDeleteSelectedSubsClick);
        bar.appendChild(delBtn);

        /* 7. ⋮ kebab */
        var kWrap = document.createElement('div');
        kWrap.style.cssText = 'position:relative;margin-left:auto;flex-shrink:0;';
        var kBtn = document.createElement('button');
        kBtn.className = 'o_sf_km_btn sf-top-km-btn';
        kBtn.type = 'button'; kBtn.title = 'Actions'; kBtn.innerHTML = '&#8942;';
        var kDrop = document.createElement('div');
        kDrop.className = 'o_sf_km_drop'; kDrop.style.cssText = 'right:0;left:auto;';
        var kSel = document.createElement('button');
        kSel.className = 'o_sf_km_item'; kSel.type = 'button'; kSel.textContent = 'Select All';
        kSel.addEventListener('click', function (e) {
            e.stopPropagation(); kDrop.classList.remove('o_sf_km_open');
            var hCb = document.querySelector('.o_sf_insp_sub_tree thead .o_checkbox input');
            if (hCb) hCb.click();
        });
        kDrop.appendChild(kSel); kWrap.appendChild(kBtn); kWrap.appendChild(kDrop);
        kBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            var wasOpen = kDrop.classList.contains('o_sf_km_open');
            document.querySelectorAll('.o_sf_km_drop.o_sf_km_open').forEach(function (d) { d.classList.remove('o_sf_km_open'); });
            if (!wasOpen) kDrop.classList.add('o_sf_km_open');
        });
        bar.appendChild(kWrap);

        cp.parentNode.insertBefore(bar, cp.nextSibling);

        /* Show warning banner below filter bar */
        _sfShowInspBanner(cp);

        /* Close all dropdowns on outside click */
        document.addEventListener('click', function () {
            document.querySelectorAll('.sf-flt-panel').forEach(function (p) { p.style.display = 'none'; });
        });
    }

    function ensureInspSubListFilter() {
        var inView = document.querySelector('.o_sf_insp_sub_tree');

        if (!inView) {
            var old = document.getElementById(INSP_SUB_FILTER_ID);
            if (old) {
                _sfInspFilter = { keyword: '', groupId: null, vehicleId: null, submission: 'all', datePeriod: 'all_time', dateFrom: '', dateTo: '', moreFilters: {} };
                old.parentNode.removeChild(old);
            }
            var banner = document.getElementById(INSP_SUB_BANNER_ID);
            if (banner) banner.remove();
            return;
        }

        if (document.getElementById(INSP_SUB_FILTER_ID)) {
            applyInspFilters();
            return;
        }

        var cp = document.querySelector('.o_control_panel');
        if (!cp || !cp.parentNode) return;

        buildInspSubFilterBar(cp);
        /* defer so DOM data rows are painted before we check */
        setTimeout(_sfSyncInspNoRecords, 300);
    }

    /* Prefix each row's Vehicle cell with a small circular car-icon avatar,
       matching the reference SimplyFleet SaaS design. Odoo's list renderer
       sets the field name as the <td>'s "name" attribute, so this is safe
       to target directly without touching the field's own text/link node —
       the existing content is just moved inside a flex wrapper alongside
       the new icon span. Guarded by a marker class so repeated process()
       ticks don't re-wrap an already-decorated cell. */
    /* "Issues" column — show the actual failed task names as pill tags
       (matching the reference product) instead of the plain total_issues
       count. "-" when there are none, "+N" overflow badge past the first
       two. Batches one RPC for all rows currently needing it, keyed off
       the real database id (subRowRealId), not the plain count field. */
    function injectSubIssuesPills() {
        var rows = Array.prototype.slice.call(document.querySelectorAll('.o_sf_insp_sub_tree tbody tr.o_data_row'));
        if (!rows.length) return;

        var idsNeeded = [];
        var rowByCellId = {};
        rows.forEach(function (row) {
            var td = row.querySelector('td[name="total_issues"]');
            if (!td || td._sfPillsBuilt) return;
            var recId = subRowRealId(row);
            if (!recId) return;
            idsNeeded.push(recId);
            rowByCellId[recId] = td;
        });
        if (!idsNeeded.length) return;

        _sfRpc('simply.fleet.vehicle.inspection.line', 'search_read',
            [[['inspection_id', 'in', idsNeeded], ['pass_fail_result', '=', 'fail']]],
            { fields: ['inspection_id', 'task_id'] },
            function (lines) {
                var byInsp = {};
                (lines || []).forEach(function (l) {
                    var iid = Array.isArray(l.inspection_id) ? l.inspection_id[0] : l.inspection_id;
                    var taskName = Array.isArray(l.task_id) ? l.task_id[1] : '';
                    if (!byInsp[iid]) byInsp[iid] = [];
                    if (taskName) byInsp[iid].push(taskName);
                });
                idsNeeded.forEach(function (recId) {
                    var td = rowByCellId[recId];
                    if (!td) return;
                    td._sfPillsBuilt = true;
                    var names = byInsp[recId] || [];
                    td.innerHTML = '';
                    if (!names.length) {
                        td.textContent = '-';
                        return;
                    }
                    var wrap = document.createElement('div');
                    wrap.style.cssText = 'display:flex; flex-wrap:wrap; gap:4px;';
                    names.slice(0, 2).forEach(function (name) {
                        var pill = document.createElement('span');
                        pill.textContent = name;
                        pill.style.cssText = 'display:inline-block; padding:2px 10px; border:1px solid #dee2e6; border-radius:14px; font-size:12px; color:#374151; white-space:nowrap;';
                        wrap.appendChild(pill);
                    });
                    if (names.length > 2) {
                        var more = document.createElement('span');
                        more.textContent = '+' + (names.length - 2);
                        more.style.cssText = 'display:inline-block; padding:2px 10px; border:1px solid #dee2e6; border-radius:14px; font-size:12px; color:#374151;';
                        wrap.appendChild(more);
                    }
                    td.appendChild(wrap);
                });
            });
    }

    function injectSubVehicleIcons() {
        var cells = document.querySelectorAll('.o_sf_insp_sub_tree tbody td[name="vehicle_id"]');
        cells.forEach(function (td) {
            if (td.querySelector('.sf-sub-veh-avatar')) return;
            var wrap = document.createElement('div');
            wrap.className = 'sf-sub-veh-cell';
            wrap.style.cssText = 'display:flex;align-items:center;gap:8px;';
            var avatar = document.createElement('span');
            avatar.className = 'sf-sub-veh-avatar';
            avatar.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:#d9ecfb;flex-shrink:0;';
            avatar.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#2f7dc4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>';
            wrap.appendChild(avatar);
            while (td.firstChild) { wrap.appendChild(td.firstChild); }
            td.appendChild(wrap);
        });
    }

    /* "X/Y vehicles have not been inspected in the last 7 days" banner —
       matches the reference product's own warning band on this list.
       Cached + only refetched when the list (re)appears, since it needs
       two RPC round-trips (all active vehicles, then any inspection in
       the last 7 days) and doesn't need to react to every DOM tick. */
    var _sfInspMissingBannerLoading = false;
    var _sfInspMissingBannerBuilt = false;
    function _sfShowMissingVehiclesDialog(vehicles) {
        var existing = document.getElementById('sf-insp-missing-veh-dialog');
        if (existing) existing.remove();

        var overlay = document.createElement('div');
        overlay.id = 'sf-insp-missing-veh-dialog';
        overlay.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.5); z-index:100000; display:flex; align-items:center; justify-content:center; font-family:Inter,sans-serif;';

        var modal = document.createElement('div');
        modal.style.cssText = 'background:#fff; border-radius:6px; width:90%; max-width:420px; max-height:70vh; overflow:auto; box-shadow:0 8px 32px rgba(0,0,0,0.25);';

        var header = document.createElement('div');
        header.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:16px 20px; border-bottom:1px solid #e1e4ea; position:sticky; top:0; background:#fff;';
        var title = document.createElement('div');
        title.textContent = 'Not inspected in the last 7 days';
        title.style.cssText = 'font-size:15px; font-weight:600; color:#212529;';
        var closeBtn = document.createElement('span');
        closeBtn.innerHTML = '&times;';
        closeBtn.style.cssText = 'cursor:pointer; font-size:20px; color:#6c757d; line-height:1;';
        header.appendChild(title);
        header.appendChild(closeBtn);

        var list = document.createElement('div');
        list.style.cssText = 'padding:8px 0;';
        vehicles.forEach(function (v) {
            var row = document.createElement('div');
            row.textContent = v.name;
            row.style.cssText = 'padding:8px 20px; font-size:13px; color:#374151; border-bottom:1px solid #f1f3f5;';
            list.appendChild(row);
        });

        modal.appendChild(header);
        modal.appendChild(list);
        overlay.appendChild(modal);
        document.body.appendChild(overlay);

        function close() { overlay.remove(); }
        closeBtn.addEventListener('click', close);
        overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    }

    function _sfUpdateInspSubMissingBanner() {
        var tree = document.querySelector('.o_sf_insp_sub_tree');
        if (!tree) {
            var old = document.getElementById('sf-insp-sub-missing-banner');
            if (old) old.remove();
            _sfInspMissingBannerBuilt = false;
            return;
        }
        if (_sfInspMissingBannerBuilt || _sfInspMissingBannerLoading) return;
        _sfInspMissingBannerLoading = true;

        _sfRpc('simply.fleet.vehicle', 'search_read',
            [[['active', '=', true]]], { fields: ['id', 'name'] },
            function (vehicles) {
                var cutoff = new Date();
                cutoff.setDate(cutoff.getDate() - 7);
                var cutoffStr = cutoff.toISOString().slice(0, 10);
                _sfRpc('simply.fleet.vehicle.inspection', 'search_read',
                    [[['inspection_date', '>=', cutoffStr]]],
                    { fields: ['vehicle_id'] },
                    function (recentInsps) {
                        _sfInspMissingBannerLoading = false;
                        _sfInspMissingBannerBuilt = true;
                        var inspectedIds = {};
                        (recentInsps || []).forEach(function (r) {
                            if (r.vehicle_id) inspectedIds[r.vehicle_id[0]] = true;
                        });
                        var missingVehicles = (vehicles || []).filter(function (v) { return !inspectedIds[v.id]; });

                        var banner = document.getElementById('sf-insp-sub-missing-banner');
                        if (!missingVehicles.length) {
                            if (banner) banner.remove();
                            return;
                        }

                        if (!banner) {
                            banner = document.createElement('div');
                            banner.id = 'sf-insp-sub-missing-banner';
                            banner.style.cssText = 'display:flex; align-items:center; gap:6px; background:#fff3cd; color:#664d03; padding:10px 16px; font-size:13px; font-family:Inter,sans-serif; border-bottom:1px solid #ffe69c;';
                            var freshTree = document.querySelector('.o_sf_insp_sub_tree');
                            var content = freshTree ? (freshTree.closest('.o_content') || freshTree.parentNode) : null;
                            if (content && content.parentNode) {
                                content.parentNode.insertBefore(banner, content);
                            }
                        }
                        banner.innerHTML = '';
                        var icon = document.createElement('span');
                        icon.textContent = '⚠';
                        var text = document.createElement('span');
                        text.textContent = missingVehicles.length + '/' + vehicles.length +
                            ' vehicles have not been inspected in the last 7 days. ';
                        var link = document.createElement('a');
                        link.href = '#';
                        link.textContent = 'Click here to view details';
                        link.style.cssText = 'color:#664d03; text-decoration:underline; cursor:pointer;';
                        link.addEventListener('click', function (e) {
                            e.preventDefault();
                            _sfShowMissingVehiclesDialog(missingVehicles);
                        });
                        banner.appendChild(icon);
                        banner.appendChild(text);
                        banner.appendChild(link);
                    });
            });
    }

    /* Rows in this list are informational only — clicking one shouldn't
       open the inspection record. Intercepted in the capture phase (fires
       before Odoo's own row-click-to-open handler, wherever it's attached)
       so stopping it here reliably blocks that navigation, while the
       row's own bulk-select checkbox keeps working normally. */
    /* Odoo's own td[name="..."] rules (column widths etc.) each carry an
       opaque white background, which paints over anything set on the
       parent <tr> alone — confirmed via computed style that the row's own
       background was correctly landing, but every cell's own white
       background completely hid it. Style the cells directly too. */
    function _sfSetSubRowHighlight(row, on) {
        if (on) {
            row.style.setProperty('background-color', '#d8dfe9', 'important');
        } else {
            row.style.removeProperty('background-color');
        }
        row.querySelectorAll('td').forEach(function (td) {
            if (on) {
                td.style.setProperty('background-color', '#d8dfe9', 'important');
            } else {
                td.style.removeProperty('background-color');
            }
        });
    }

    /* subRowRealId() (used elsewhere for bulk-select/delete) maps rows to
       ids purely by array position against a separately-fetched, unfiltered
       id list — confirmed by live testing that this can drift out of sync
       with the list's actual current filter/sort, silently resolving to a
       completely different record than the one actually clicked. Rather
       than touch that shared helper (used elsewhere, unverified whether
       it's broken there too), this resolves the record a different way
       for the detail panel specifically: match by the row's own visible
       Vehicle + Form Name text (and Date, to break ties among duplicate
       vehicle+form combos), which is exactly what the row is actually
       showing regardless of any index bookkeeping. */
    function _sfResolveSubRowRecId(row, cb) {
        var vehTd = row.querySelector('td[name="vehicle_id"]');
        var formTd = row.querySelector('td[name="inspection_template_id"]');
        var dateTd = row.querySelector('td[name="inspection_date"]');
        var vehText = vehTd ? vehTd.textContent.trim() : '';
        var formText = formTd ? formTd.textContent.trim() : '';
        var dateText = dateTd ? dateTd.textContent.trim() : '';

        _sfRpc('simply.fleet.vehicle.inspection', 'search_read',
            [[]], { fields: ['id', 'vehicle_id', 'inspection_template_id', 'inspection_date'], limit: 0 },
            function (recs) {
                if (!recs) { cb(null); return; }
                var candidates = recs.filter(function (r) {
                    var rVeh = Array.isArray(r.vehicle_id) ? r.vehicle_id[1] : '';
                    var rForm = Array.isArray(r.inspection_template_id) ? r.inspection_template_id[1] : '';
                    return rVeh === vehText && (!formText || rForm === formText);
                });
                if (!candidates.length) { cb(null); return; }
                if (candidates.length === 1) { cb(candidates[0].id); return; }

                /* Multiple rows share this exact vehicle+form combo —
                   narrow by date, then (if still ambiguous) by this row's
                   position among just those matching rows, a much
                   smaller/safer index space than the full list. */
                var dateFiltered = candidates.filter(function (r) {
                    if (!r.inspection_date) return false;
                    var d = new Date(r.inspection_date + 'T00:00:00');
                    var formatted = String(d.getMonth() + 1).padStart(2, '0') + '/' +
                        String(d.getDate()).padStart(2, '0') + '/' + d.getFullYear();
                    return formatted === dateText;
                });
                var pool = dateFiltered.length ? dateFiltered : candidates;

                var sameRows = Array.prototype.filter.call(
                    document.querySelectorAll('.o_sf_insp_sub_tree tbody tr.o_data_row'),
                    function (r) {
                        var v = r.querySelector('td[name="vehicle_id"]');
                        var f = r.querySelector('td[name="inspection_template_id"]');
                        return v && f && v.textContent.trim() === vehText && f.textContent.trim() === formText;
                    });
                var posInGroup = sameRows.indexOf(row);
                var chosen = pool[posInGroup] || pool[0];
                cb(chosen ? chosen.id : null);
            });
    }

    var _sfInspSubRowClickBlockWired = false;
    function _sfBlockInspSubRowClicks() {
        if (_sfInspSubRowClickBlockWired) return;
        _sfInspSubRowClickBlockWired = true;
        document.addEventListener('click', function (e) {
            var tree = document.querySelector('.o_sf_insp_sub_tree');
            if (!tree) return;
            var row = e.target.closest('tr.o_data_row');
            if (!row || !tree.contains(row)) return;
            if (e.target.closest('input[type="checkbox"]')) return;
            e.stopPropagation();
            e.preventDefault();

            /* Highlight the exact row clicked immediately — this part is
               unambiguous regardless of id resolution. */
            document.querySelectorAll('.o_sf_insp_sub_tree tbody tr.o_data_row').forEach(function (r) {
                _sfSetSubRowHighlight(r, r === row);
            });
            _sfSubDetailOpenRowEl = row;

            _sfResolveSubRowRecId(row, function (recId) {
                if (!recId) return;
                _sfSubDetailOpenRecId = recId;
                _sfShowSubDetailPanel(recId);
            });
        }, true);
    }

    /* Highlights whichever row's record is currently open in the detail
       panel — re-applied on every list tick too, so it survives the list
       re-rendering (pagination, filter changes, periodic refresh). Falls
       back to the index-based subRowRealId lookup only once the original
       clicked element is no longer attached (a real re-render happened),
       since that lookup is what proved unreliable moment-to-moment. */
    var _sfSubDetailOpenRecId = null;
    var _sfSubDetailOpenRowEl = null;
    function _sfHighlightOpenSubRow() {
        if (_sfSubDetailOpenRecId === null) return;
        if (_sfSubDetailOpenRowEl && _sfSubDetailOpenRowEl.isConnected) {
            document.querySelectorAll('.o_sf_insp_sub_tree tbody tr.o_data_row').forEach(function (r) {
                _sfSetSubRowHighlight(r, r === _sfSubDetailOpenRowEl);
            });
            return;
        }
        var rows = document.querySelectorAll('.o_sf_insp_sub_tree tbody tr.o_data_row');
        rows.forEach(function (row) {
            var isOpen = subRowRealId(row) === _sfSubDetailOpenRecId;
            if (isOpen) _sfSubDetailOpenRowEl = row;
            _sfSetSubRowHighlight(row, isOpen);
        });
    }

    /* Read-only "Submission Details" side panel — opened instead of
       navigating to the full edit form when a row is clicked (matching
       the reference product's own quick-view behaviour). */
    var SF_SUB_DETAIL_PANEL_ID = 'sf-sub-detail-panel';

    function _sfCloseSubDetailPanel() {
        var panel = document.getElementById(SF_SUB_DETAIL_PANEL_ID);
        if (panel) panel.remove();
        if (_sfSubDetailOpenRowEl) _sfSetSubRowHighlight(_sfSubDetailOpenRowEl, false);
        _sfSubDetailOpenRecId = null;
        _sfSubDetailOpenRowEl = null;
        document.body.classList.remove('sf-sub-detail-open');
    }

    /* Small custom confirm modal — this codebase avoids native confirm()/
       browser dialogs elsewhere (they flash and can't be styled), so
       destructive actions like Delete here use the same pattern. */
    function _sfConfirmDialog(message, onConfirm) {
        var existing = document.getElementById('sf-confirm-dialog');
        if (existing) existing.remove();

        var overlay = document.createElement('div');
        overlay.id = 'sf-confirm-dialog';
        overlay.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.5); z-index:100001; display:flex; align-items:center; justify-content:center; font-family:Inter,sans-serif;';

        var modal = document.createElement('div');
        modal.style.cssText = 'background:#fff; border-radius:6px; width:90%; max-width:360px; box-shadow:0 8px 32px rgba(0,0,0,0.25); padding:20px;';

        var text = document.createElement('div');
        text.textContent = message;
        text.style.cssText = 'font-size:14px; color:#374151; margin-bottom:18px;';

        var footer = document.createElement('div');
        footer.style.cssText = 'display:flex; justify-content:flex-end; gap:10px;';
        var cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.style.cssText = 'padding:8px 20px; border:1px solid #d5d5d5; border-radius:4px; background:#fff; font-size:14px; cursor:pointer; font-family:Inter,sans-serif;';
        var okBtn = document.createElement('button');
        okBtn.type = 'button';
        okBtn.textContent = 'Delete';
        okBtn.style.cssText = 'padding:8px 20px; border:none; border-radius:4px; background:#c0392b; color:#fff; font-size:14px; cursor:pointer; font-family:Inter,sans-serif;';
        footer.appendChild(cancelBtn);
        footer.appendChild(okBtn);

        modal.appendChild(text);
        modal.appendChild(footer);
        overlay.appendChild(modal);
        document.body.appendChild(overlay);

        function close() { overlay.remove(); }
        cancelBtn.addEventListener('click', close);
        overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
        okBtn.addEventListener('click', function () { close(); onConfirm(); });
    }

    function _sfShowSubDetailPanel(recId) {
        _sfRpc('simply.fleet.vehicle.inspection', 'read', [[recId]],
            {
                fields: ['vehicle_id', 'inspection_template_id', 'inspection_date',
                         'inspector_id', 'start_time', 'end_time', 'odometer'],
            },
            function (recs) {
                var rec = recs && recs[0];
                if (!rec) return;
                var vehId = rec.vehicle_id ? rec.vehicle_id[0] : null;

                _sfRpc('simply.fleet.vehicle.inspection.line', 'search_read',
                    [[['inspection_id', '=', recId]]],
                    { fields: ['task_id', 'pass_fail_result', 'fail_reason'], order: 'sequence, id' },
                    function (lines) {
                        if (vehId) {
                            _sfRpc('simply.fleet.vehicle', 'read', [[vehId]], { fields: ['name', 'state'] },
                                function (vehs) {
                                    _sfRenderSubDetailPanel(recId, rec, lines, vehs && vehs[0]);
                                });
                        } else {
                            _sfRenderSubDetailPanel(recId, rec, lines, null);
                        }
                    });
            });
    }

    function _sfSubDetailTwoColRow(l1, v1, l2, v2) {
        var row = document.createElement('div');
        row.style.cssText = 'display:flex; padding:14px 20px; border-bottom:1px solid #f1f3f5;';
        [[l1, v1], [l2, v2]].forEach(function (pair) {
            var col = document.createElement('div');
            col.style.cssText = 'flex:1;';
            var lab = document.createElement('div');
            lab.textContent = pair[0];
            lab.style.cssText = 'font-size:12px; color:#868e96;';
            var val = document.createElement('div');
            val.textContent = pair[1] || '-';
            val.style.cssText = 'font-size:13px; color:#212529; font-weight:500; margin-top:2px;';
            col.appendChild(lab);
            col.appendChild(val);
            row.appendChild(col);
        });
        return row;
    }

    function _sfRenderSubDetailPanel(recId, rec, lines, veh) {
        /* Just remove any existing panel DOM here — NOT the full
           _sfCloseSubDetailPanel(), which would also clear the row
           highlight the click handler already applied correctly (using
           the exact clicked element, not a re-derived lookup) before
           this RPC chain even started. */
        var existingPanel = document.getElementById(SF_SUB_DETAIL_PANEL_ID);
        if (existingPanel) existingPanel.remove();

        /* Start the panel level with the table's own column header row
           (Vehicle / Form Name / Date / ...) instead of the very top of
           the page, so it doesn't cover the title, filters, or warning
           banner above the list. */
        var headerRow = document.querySelector('.o_sf_insp_sub_tree thead');
        var panelTop = headerRow ? Math.round(headerRow.getBoundingClientRect().top) : 0;

        var panel = document.createElement('div');
        panel.id = SF_SUB_DETAIL_PANEL_ID;
        panel.style.cssText = 'position:fixed; top:' + panelTop + 'px; right:0; bottom:0; width:380px; max-width:90vw; background:#fff; border-left:1px solid #e1e4ea; box-shadow:-4px 0 12px rgba(0,0,0,0.08); z-index:9000; overflow-y:auto; font-family:Inter,sans-serif;';

        var header = document.createElement('div');
        header.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:16px 20px; border-bottom:1px solid #f1f3f5; position:sticky; top:0; background:#fff; z-index:1;';
        var htitle = document.createElement('div');
        htitle.textContent = 'Submission Details';
        htitle.style.cssText = 'font-size:15px; font-weight:600; color:#212529;';

        var actions = document.createElement('div');
        actions.style.cssText = 'display:flex; align-items:center; gap:12px;';

        var editBtn = document.createElement('span');
        editBtn.title = 'Edit';
        editBtn.style.cssText = 'cursor:pointer; display:flex; color:#6c757d;';
        editBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
        editBtn.addEventListener('click', function () {
            var hashStr = window.location.hash.replace(/^#/, '');
            var params = {};
            hashStr.split('&').forEach(function (p) {
                var idx = p.indexOf('=');
                if (idx > -1) params[p.substring(0, idx)] = p.substring(idx + 1);
            });
            params.view_type = 'form';
            params.id = recId;
            var newHash = Object.keys(params).map(function (k) { return k + '=' + params[k]; }).join('&');
            window.location.href = window.location.pathname + '#' + newHash;
            window.location.reload();
        });

        var delBtn = document.createElement('span');
        delBtn.title = 'Delete';
        delBtn.style.cssText = 'cursor:pointer; display:flex; color:#6c757d;';
        delBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';
        delBtn.addEventListener('click', function () {
            _sfConfirmDialog('Delete this inspection submission? This cannot be undone.', function () {
                _sfRpc('simply.fleet.vehicle.inspection', 'unlink', [[recId]], {}, function () {
                    _sfCloseSubDetailPanel();
                    window.location.reload();
                });
            });
        });

        var closeBtn = document.createElement('span');
        closeBtn.innerHTML = '&times;';
        closeBtn.style.cssText = 'cursor:pointer; font-size:20px; color:#6c757d; line-height:1; margin-left:6px; border-left:1px solid #e9ecef; padding-left:14px;';
        closeBtn.addEventListener('click', _sfCloseSubDetailPanel);

        actions.appendChild(editBtn);
        actions.appendChild(delBtn);
        actions.appendChild(closeBtn);

        header.appendChild(htitle);
        header.appendChild(actions);
        panel.appendChild(header);

        var vehRow = document.createElement('div');
        vehRow.style.cssText = 'display:flex; gap:10px; align-items:flex-start; padding:16px 20px; border-bottom:1px solid #f1f3f5;';
        var avatar = document.createElement('div');
        avatar.style.cssText = 'width:36px; height:36px; border-radius:50%; background:#d9ecfb; display:flex; align-items:center; justify-content:center; flex-shrink:0;';
        avatar.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2f7dc4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-6a2 2 0 0 1 2-1.4h10a2 2 0 0 1 2 1.4l2 6"/><path d="M5 13h14v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="16.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/></svg>';
        var vehInfo = document.createElement('div');
        var vehName = document.createElement('div');
        vehName.textContent = veh ? veh.name : '';
        vehName.style.cssText = 'color:#205375; font-weight:600; font-size:14px;';
        var formName = document.createElement('div');
        formName.textContent = rec.inspection_template_id ? rec.inspection_template_id[1] : '';
        formName.style.cssText = 'font-size:13px; color:#495057; margin-top:2px;';
        vehInfo.appendChild(vehName);
        vehInfo.appendChild(formName);
        if (veh && veh.state === 'maintenance') {
            var statusEl = document.createElement('div');
            statusEl.textContent = 'Out of Service';
            statusEl.style.cssText = 'color:#c0392b; font-size:12px; font-weight:600; margin-top:2px;';
            vehInfo.appendChild(statusEl);
        }
        vehRow.appendChild(avatar);
        vehRow.appendChild(vehInfo);
        panel.appendChild(vehRow);

        panel.appendChild(_sfSubDetailTwoColRow(
            'Date', rec.inspection_date, 'Inspection By', rec.inspector_id ? rec.inspector_id[1] : ''));
        panel.appendChild(_sfSubDetailTwoColRow('Start Time', rec.start_time, 'End Time', rec.end_time));

        var odoBox = document.createElement('div');
        odoBox.style.cssText = 'margin:14px 20px; background:#f1f3f5; border-radius:6px; padding:10px 14px;';
        var odoLbl = document.createElement('div');
        odoLbl.textContent = 'Odometer mileage';
        odoLbl.style.cssText = 'font-size:12px; color:#868e96;';
        var odoVal = document.createElement('div');
        odoVal.textContent = (rec.odometer || 0).toLocaleString() + ' Km';
        odoVal.style.cssText = 'font-size:14px; font-weight:600; color:#212529; margin-top:2px;';
        odoBox.appendChild(odoLbl);
        odoBox.appendChild(odoVal);
        panel.appendChild(odoBox);

        var tasksWrap = document.createElement('div');
        tasksWrap.style.cssText = 'padding:4px 0 20px;';
        (lines || []).forEach(function (line) {
            var statusVal = line.pass_fail_result;
            var row = document.createElement('div');
            row.style.cssText = 'margin:8px 20px; border-radius:6px; overflow:hidden;' +
                (statusVal === 'fail' ? 'background:#fdeaea;' : 'background:#f1f3f5;');

            var top = document.createElement('div');
            top.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:10px 14px;';
            var name = document.createElement('span');
            name.textContent = line.task_id ? line.task_id[1] : '';
            name.style.cssText = 'font-size:13px; color:#212529;';
            var status = document.createElement('span');
            var statusText = statusVal === 'fail' ? 'Fail' : statusVal === 'pass' ? 'Pass' : 'Not Inspected';
            var statusColor = statusVal === 'fail' ? '#c0392b' : statusVal === 'pass' ? '#2f9e44' : '#868e96';
            status.textContent = statusText;
            status.style.cssText = 'font-size:12px; font-weight:600; color:' + statusColor + ';';
            top.appendChild(name);
            top.appendChild(status);
            row.appendChild(top);

            if (statusVal === 'fail' && line.fail_reason) {
                var reasonRow = document.createElement('div');
                reasonRow.style.cssText = 'display:flex; gap:6px; align-items:flex-start; padding:0 14px 10px; font-size:12px; color:#c0392b;';
                var icon = document.createElement('span');
                icon.textContent = '⚠';
                var reasonText = document.createElement('span');
                reasonText.textContent = line.fail_reason;
                reasonRow.appendChild(icon);
                reasonRow.appendChild(reasonText);
                row.appendChild(reasonRow);
            }
            tasksWrap.appendChild(row);
        });
        panel.appendChild(tasksWrap);

        document.body.appendChild(panel);
        document.body.classList.add('sf-sub-detail-open');
    }

    function setupInspectionSubmissionList() {
        syncInspSubProxyButton();
        ensureInspSubListFilter();
        _sfBlockInspSubRowClicks();
        if (document.querySelector('.o_sf_insp_sub_tree')) {
            loadSubIdList();
            updateSubSelectionBar();
            injectSubVehicleIcons();
            injectSubIssuesPills();
            _sfUpdateInspSubMissingBanner();
            _sfHighlightOpenSubRow();
        } else {
            _sfUpdateInspSubMissingBanner();
            _sfCloseSubDetailPanel();
        }
        /* Same custom bottom pagination bar already used on the Template
           and Schedule lists — this list never got the equivalent call,
           so it was left showing Odoo's plain native pager instead. */
        _buildPaginationBar('sf-insp-sub-pgbar', '.o_sf_insp_sub_tree');
    }

    /* ═══════════════════════════════════════════════════════════════
       Simply Fleet Custom Sidebar Navigation
       ═══════════════════════════════════════════════════════════════ */

    var SF_SB_ID      = 'sf-nav-sidebar';
    var SF_SB_CSS_ID  = 'sf-nav-sidebar-css';
    var SF_SB_W       = 250;
    var SF_SB_W_MINI  = 52;
    var _sfSbCollapsed = false;
    var SF_SB_COLORS  = {
        bg:     '#112B3C',
        header: '#0d2030',
        hover:  '#1a3d52',
        active: '#1a3d52',
        border: '#1a3d52',
        text:   '#DEE2E4',
        textOn: '#ffffff',
        accent: '#FFCB53',
    };

    var SF_SB_ITEMS = [
        { id:'dashboard',   label:'Dashboard',            icon:'fi fi-rr-home',            xmlid:'simply_fleet.menu_simply_fleet_dashboard',     model:'simply.fleet.vehicle',                view:'list' },
        { id:'mileage',     label:'Daily Mileage',        icon:'fi fi-rr-tachometer-average', xmlid:'simply_fleet.menu_simply_fleet_daily_mileage', model:'simply.fleet.vehicle',                view:'list' },
        { id:'fillups',     label:'Fill-ups',             icon:'fi fi-rr-gas-pump-alt',       xmlid:'simply_fleet.menu_simply_fleet_fuel_logs',     model:'simply.fleet.fuel.log',               view:'list' },
        { id:'dieseltankers', label:'Diesel Tankers',    icon:'fi fi-rr-truck-side',          expandable:true, children:[
            { id:'tankers',          label:'Tankers',         icon:'fi fi-rr-truck-side',      xmlid:'simply_fleet_diesel_tanker.menu_simply_fleet_diesel_tankers',           model:'simply.fleet.diesel.tanker',    view:'list' },
            { id:'refill_logs',      label:'Refill Logs',     icon:'fi fi-rr-gas-pump-alt',    xmlid:'simply_fleet_diesel_tanker.menu_simply_fleet_diesel_tanker_refills',    model:'simply.fleet.tanker.refill',    view:'list' },
            { id:'dispensing_logs',  label:'Dispensing Logs', icon:'fi fi-rr-arrow-right',     xmlid:'simply_fleet_diesel_tanker.menu_simply_fleet_diesel_tanker_dispensings', model:'simply.fleet.tanker.dispensing', view:'list' },
        ]},
        { id:'trips',       label:'Trips',                icon:'fi fi-rr-road',               xmlid:'simply_fleet.menu_simply_fleet_trips',         model:'simply.fleet.trip',                   view:'list' },
        { id:'timesheet',   label:'Daily Timesheet',      icon:'fi fi-rr-calendar-clock',     xmlid:'simply_fleet.menu_simply_fleet_timesheet',     model:'simply.fleet.daily.timesheet',        view:'list' },
        { id:'services',    label:'Services',             icon:'fi fi-rr-car-mechanic',         expandable:true, children:[
            { id:'svc_log',   label:'Service Log',   icon:'fi fi-br-it-alt',      xmlid:'simply_fleet.menu_simply_fleet_service_log',   model:'simply.fleet.vehicle.service', view:'list' },
            { id:'svc_tasks', label:'Service Tasks', icon:'fi fi-rr-car-mechanic', xmlid:'simply_fleet.menu_simply_fleet_service_tasks', model:'simply.fleet.service.task',    view:'list' },
        ]},
        { id:'expenses',    label:'Other Expenses',       icon:'fi fi-rr-dollar',               expandable:true, children:[
            { id:'exp_log',   label:'Expense Log',   icon:'fi fi-sr-search-dollar', xmlid:'simply_fleet.menu_simply_fleet_expense_log',   model:'simply.fleet.vehicle', view:'list' },
            { id:'exp_tasks', label:'Expense Tasks', icon:'fi fi-rr-dollar',        xmlid:'simply_fleet.menu_simply_fleet_expense_tasks', model:'simply.fleet.vehicle', view:'list' },
        ]},
        { id:'reminders',   label:'Reminders',            icon:'fi fi-rr-alarm-clock',          expandable:true, children:[
            { id:'maint_rem',  label:'Maintenance Reminders', icon:'fi fi-rs-shipping-timed', xmlid:'simply_fleet.menu_simply_fleet_maintenance_reminder', model:'simply.fleet.vehicle', view:'list' },
            { id:'veh_renew',  label:'Vehicle Renewals',      icon:'fi fi-rr-calendar-day',   xmlid:'simply_fleet.menu_simply_fleet_vehicle_renewal',      model:'simply.fleet.vehicle', view:'list' },
            { id:'usr_renew',  label:'User Renewals',         icon:'fi fi-rr-member-list',    xmlid:'simply_fleet.menu_simply_fleet_user_renewal',         model:'simply.fleet.vehicle', view:'list' },
        ]},
        { id:'inspections', label:'Vehicle Inspections',  icon:'fi fi-rr-clipboard-list-check', expandable:true, children:[
            { id:'insp_tasks', label:'Inspection Tasks',       icon:'fi fi-rr-list-check',      xmlid:'simply_fleet.menu_simply_fleet_inspection_task',     model:'simply.fleet.inspection.task',     view:'list' },
            { id:'insp_forms', label:'Inspection Forms',       icon:'fi fi-rr-form',            xmlid:'simply_fleet.menu_simply_fleet_inspection_template',  model:'simply.fleet.inspection.template', view:'list' },
            { id:'insp_sched', label:'Inspection Schedules',   icon:'fi fi-rr-circle-calendar', xmlid:'simply_fleet.menu_simply_fleet_inspection_schedule',  model:'simply.fleet.inspection.schedule', view:'list' },
            { id:'insp_sub',   label:'Inspection Submissions', icon:'fi fi-rr-calendar-check',  xmlid:'simply_fleet.menu_simply_fleet_vehicle_inspection',   model:'simply.fleet.vehicle.inspection',  view:'list' },
        ]},
        { id:'issues',      label:'Issues',               icon:'fi fi-rr-engine-warning',  xmlid:'simply_fleet.menu_simply_fleet_issues',    model:'simply.fleet.vehicle', view:'list' },
        { id:'workorders',  label:'Work Orders',          icon:'fi fi-rr-note',            xmlid:'simply_fleet.menu_simply_fleet_work_orders', model:'simply.fleet.vehicle', view:'list' },
        { id:'assets',      label:'Assets',               icon:'fi fi-rr-car-bus',         expandable:true, children:[
            { id:'vehicles',   label:'Vehicles',        icon:'fi fi-rr-truck-moving', xmlid:'simply_fleet.menu_simply_fleet_vehicles',  model:'simply.fleet.vehicle', view:'list' },
            { id:'equipment',  label:'Small Equipment', svg:'m21.128 16.184s2.771-7.356 2.78-7.389c.242-.913.052-1.867-.524-2.616s-1.448-1.179-2.392-1.179h-14.885l-.165-1.167c-.333-2.221-2.203-3.833-4.446-3.833h-.486c-.552 0-.999.448-.999 1s.447 1 .999 1h.486c1.246 0 2.285.896 2.468 2.121l2.328 16.445c.095.667.576 1.208 1.226 1.38.141.038.285.056.426.056.509 0 .999-.234 1.32-.652l3.511-4.569 4.154.68c-.574.693-.934 1.57-.934 2.539 0 2.206 1.792 4 3.996 4s3.996-1.794 3.996-4c0-1.808-1.212-3.322-2.861-3.816zm-.136-9.184c.319 0 .614.145.808.398.185.242.253.546.187.842l-2.848 7.556-10.1-1.654c-1.003-.167-1.768-.958-1.903-1.967-.003-.024-.746-5.175-.746-5.175h14.601zm-12.831 12.506-.528-3.733c.34.154.698.278 1.081.342l1.824.299-2.376 3.092zm11.832 2.494c-1.102 0-1.998-.897-1.998-2s.897-2 1.998-2 1.998.897 1.998 2-.897 2-1.998 2z', xmlid:'simply_fleet.menu_simply_fleet_equipment', model:'simply.fleet.vehicle', view:'list' },
        ]},
        { id:'users',       label:'Users',                icon:'fi fi-rr-user',            xmlid:'simply_fleet.menu_simply_fleet_users',   model:'res.users',            view:'list' },
        { id:'config',      label:'Setup',                icon:'fi fi-rr-settings-sliders', expandable:true, children:[
            { id:'org_stn',       label:'Organization Settings',     icon:'fi fi-br-it', xmlid:'simply_fleet.menu_simply_fleet_organization_settings', model:'simply.fleet.organization.settings', view:'form' },
            { id:'operator_stn',  label:'Operator Settings',  icon:'fi fi-rr-user-time', xmlid:'simply_fleet.menu_simply_fleet_operator_settings', model:'simply.fleet.operator.settings', view:'form' },
            { id:'groups',        label:'Group Settings',                    icon:'fi fi-rr-car-bus',     xmlid:'simply_fleet.menu_simply_fleet_vehicle_group', model:'simply.fleet.vehicle.group', view:'list' },
            { id:'integrations',  label:'Integrations',              icon:'fi fi-rr-plug-connection', xmlid:'simply_fleet.menu_simply_fleet_integrations', model:'simply.fleet.vehicle', view:'list' },
        ]},
    ];

    /* which expandable sections are open */
    var _sfSbExp = { services:false, dieseltankers:false, inspections:false, config:false };

    /* Guards against re-entrant sidebar navigation: doAction() is async and
       not awaited by the click handlers below, so a fast double-click (or
       the click + auto-active-highlight setTimeout racing a second click)
       could fire doAction twice, mounting two page components at once and
       leaving their headers/content overlapping on screen. */
    var _sfNavInProgress = false;

    function injectSFSidebarCSS() {
        var existing = document.getElementById(SF_SB_CSS_ID);
        if (existing) existing.parentNode.removeChild(existing);
        var C = SF_SB_COLORS, W = SF_SB_W;
        var s = document.createElement('style');
        s.id = SF_SB_CSS_ID;
        s.textContent = [
            '#' + SF_SB_ID + '{position:fixed;left:0;top:58px;bottom:0;width:' + W + 'px;background:' + C.bg + ';z-index:1050;display:flex;flex-direction:column;overflow:hidden;font-family:Inter,sans-serif;}',
            /* muk_web_appsbar uses CSS grid: sidebar col (auto) | content col (1fr).
               We set --mk-sidebar-width to our sidebar width via JS inline style
               so the grid auto-column = W px and action manager lands at x=W.
               No extra margin-left needed on the action manager. */
            'html body .o_main_navbar{padding-left:' + W + 'px !important;background:#294050 !important;border:none !important;box-shadow:0 2px 6px #a1a4a8 !important;min-height:58px !important;}',
            /* Odoo app-switcher (grid ⊞) button — shown, pinned to the far left
               corner of the navbar (ahead of our own hamburger), so it still
               opens the native Home Menu / apps dashboard on click. */
            '.o_navbar_apps_menu{position:fixed !important;left:2px;top:0;width:32px;height:58px;display:flex !important;align-items:center;justify-content:center;z-index:1300;}',
            /* hide the "Simply Fleet" brand text in the navbar */
            '.o_menu_brand{display:none !important;}',
            /* hide horizontal module submenu visually — keep interactable for programmatic clicks */
            '.o_menu_sections{visibility:hidden !important;position:absolute !important;height:0 !important;overflow:hidden !important;pointer-events:none !important;}',
            /* company name in navbar — fixed, above sidebar (z-index:1050), left-aligned */
            '#sf-navbar-company{position:fixed;left:66px;top:0;height:58px;display:flex;align-items:center;font-size:13px;font-weight:500;color:#DEE2E4;font-family:Inter,sans-serif;letter-spacing:0.01em;white-space:nowrap;z-index:1200;}',
            /* hide Odoo search panel */
            '.o_search_panel{display:none !important;width:0 !important;min-width:0 !important;}',
            /* header — hidden since company name is in navbar */
            '#' + SF_SB_ID + ' .sf-sb-hdr{display:none !important;}',
            '#' + SF_SB_ID + ' .sf-sb-logo{width:34px;height:34px;background:' + C.accent + ';border-radius:7px;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;color:#fff;flex-shrink:0;}',
            '#' + SF_SB_ID + ' .sf-sb-co{font-size:11.5px;font-weight:600;color:' + C.textOn + ';line-height:1.35;overflow:hidden;}',
            /* nav scroll */
            '#' + SF_SB_ID + ' .sf-sb-nav{flex:1;overflow-y:auto;padding:6px 0;}',
            '#' + SF_SB_ID + ' .sf-sb-nav::-webkit-scrollbar{width:3px;}',
            '#' + SF_SB_ID + ' .sf-sb-nav::-webkit-scrollbar-thumb{background:#d1d5db;border-radius:2px;}',
            /* top-level item */
            '#' + SF_SB_ID + ' .sf-sb-item{display:flex;align-items:center;gap:2px;padding:11px 20px;cursor:pointer;color:' + C.text + ';font-size:14px;font-family:Inter,sans-serif;transition:background .15s,color .15s;position:relative;user-select:none;overflow:hidden;}',
            '#' + SF_SB_ID + ' .sf-sb-item:hover{background:' + C.hover + ';color:' + C.accent + ';}',
            '#' + SF_SB_ID + ' .sf-sb-item.sf-active{background:' + C.active + ';color:' + C.accent + ';}',
            '#' + SF_SB_ID + ' .sf-sb-item.sf-active::before,#' + SF_SB_ID + ' .sf-sb-item:hover::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:' + C.accent + ';border-radius:0 2px 2px 0;}',
            '#' + SF_SB_ID + ' .sf-sb-item .fi{font-size:14px;width:20px;text-align:center;flex-shrink:0;margin-right:8px;}',
            '#' + SF_SB_ID + ' .sf-sb-lbl{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 0 0 4px;}',
            '#' + SF_SB_ID + ' .sf-sb-arr{flex-shrink:0;transition:transform .2s;display:flex;align-items:center;justify-content:center;margin-left:auto;width:10px;height:10px;overflow:hidden;}',
            '#' + SF_SB_ID + ' .sf-sb-arr .fi{font-size:10px;line-height:1;width:10px;height:10px;display:flex;align-items:center;justify-content:center;}',
            '#' + SF_SB_ID + ' .sf-sb-item.sf-open .sf-sb-arr{transform:rotate(180deg);}',
            /* submenu */
            '#' + SF_SB_ID + ' .sf-sb-sub{overflow:hidden;max-height:0;transition:max-height .25s ease;}',
            '#' + SF_SB_ID + ' .sf-sb-sub.sf-open{max-height:600px;padding-top:6px;}',
            '#' + SF_SB_ID + ' .sf-sb-ci{display:flex;align-items:center;padding:12px 20px 12px 48px;cursor:pointer;color:' + C.text + ';font-size:14px;font-family:Inter,sans-serif;transition:background .15s,color .15s;position:relative;user-select:none;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}',
            '#' + SF_SB_ID + ' .sf-sb-ci + .sf-sb-ci{margin-top:2px;}',
            '#' + SF_SB_ID + ' .sf-sb-ci.sf-sb-ci-icon{padding-left:34px;gap:2px;}',
            '#' + SF_SB_ID + ' .sf-sb-ci.sf-sb-ci-icon .fi{font-size:13px;width:20px;text-align:center;flex-shrink:0;margin-right:8px;}',
            '#' + SF_SB_ID + ' .sf-sb-ci-svg{width:14px;height:14px;flex-shrink:0;margin-right:8px;}',
            '#' + SF_SB_ID + ' .sf-sb-ci-badge{background:' + C.accent + ';color:#112B3C;font-size:9px;font-weight:700;border-radius:8px;padding:1px 6px;margin-left:8px;text-transform:uppercase;flex-shrink:0;}',
            '#' + SF_SB_ID + ' .sf-sb-ci:hover{background:' + C.hover + ';color:' + C.accent + ';}',
            '#' + SF_SB_ID + ' .sf-sb-ci.sf-active{color:' + C.accent + ';font-weight:500;}',
            '#' + SF_SB_ID + ' .sf-sb-ci.sf-active::before,#' + SF_SB_ID + ' .sf-sb-ci:hover::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:' + C.accent + ';border-radius:0 2px 2px 0;}',
            /* ── Collapsed (icon-only) mode ── */
            '#' + SF_SB_ID + '.sf-collapsed{width:' + SF_SB_W_MINI + 'px !important;}',
            '#' + SF_SB_ID + '.sf-collapsed .sf-sb-lbl{display:none !important;}',
            '#' + SF_SB_ID + '.sf-collapsed .sf-sb-arr{display:none !important;}',
            '#' + SF_SB_ID + '.sf-collapsed .sf-sb-item{justify-content:center;padding:11px 0 !important;}',
            '#' + SF_SB_ID + '.sf-collapsed .sf-sb-item .fi{margin-right:0 !important;width:20px;text-align:center;}',
            '#' + SF_SB_ID + '.sf-collapsed .sf-sb-sub{display:none !important;}',
            '#' + SF_SB_ID + '.sf-collapsed .sf-sb-ci{display:none !important;}',
            /* ── Desktop sizing to match the original Simply Fleet sidebar
               (row pitch 50px, 36px links, 16px icons, 10px gap).
               Desktop only: the mobile drawer keeps its own sizing. ── */
            '@media (min-width:768px){',
            '#' + SF_SB_ID + ' .sf-sb-nav{display:flex;flex-direction:column;padding-top:30px;padding-bottom:6px;}',
            '#' + SF_SB_ID + ' .sf-sb-item{box-sizing:border-box;flex-shrink:0;height:36px;margin:7px 0;padding:0 20px;gap:10px;line-height:20px;font-weight:300;white-space:nowrap;}',
            '#' + SF_SB_ID + ' .sf-sb-item:has(.sf-sb-arr){font-weight:400;}',
            '#' + SF_SB_ID + ' .sf-sb-item .fi{font-size:16px;width:16px;height:24px;line-height:24px;margin-right:0;}',
            '#' + SF_SB_ID + ' .sf-sb-lbl{padding:0 0 0 4px;}',
            '#' + SF_SB_ID + ' .sf-sb-sub{display:flex;flex-direction:column;flex-shrink:0;}',
            '#' + SF_SB_ID + ' .sf-sb-sub.sf-open{max-height:800px;padding-top:0;}',
            '#' + SF_SB_ID + ' .sf-sb-ci{box-sizing:border-box;flex-shrink:0;height:36px;margin:7px 0;padding:0 20px 0 32px;font-weight:300;white-space:nowrap;}',
            '#' + SF_SB_ID + ' .sf-sb-ci + .sf-sb-ci{margin-top:7px;}',
            '#' + SF_SB_ID + ' .sf-sb-ci.sf-sb-ci-icon{padding-left:32px;gap:10px;}',
            '#' + SF_SB_ID + ' .sf-sb-ci.sf-sb-ci-icon .fi{font-size:16px;width:16px;margin-right:0;}',
            '#' + SF_SB_ID + ' .sf-sb-ci-svg{width:16px;height:16px;margin-right:0;}',
            '#' + SF_SB_ID + '.sf-collapsed .sf-sb-item{padding:0 !important;}',
            '}',
            /* hamburger button — 4px to the right of the apps-grid button (left:2px, width:32px) */
            '#sf-sb-hamburger{position:fixed;left:38px;top:0;width:20px;height:58px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;cursor:pointer;z-index:1300;background:none;border:none;padding:0;}',
            '#sf-sb-hamburger span{display:block;width:14px;height:1.5px;background:#9db0b7;border-radius:1px;}',
        ].join('\n');
        document.head.appendChild(s);
    }

    function _sfIsMobile() {
        return window.innerWidth <= 767;
    }

    /* Odoo's own viewport meta tag has no maximum-scale, so mobile
       browsers auto zoom the whole page in when a focused input's
       effective font-size reads under 16px anywhere on the page — even
       after fixing the specific input's own CSS, the browser can still
       zoom on focus. Locking maximum-scale/user-scalable stops that,
       scoped to mobile widths only so desktop's own zooming/pinch
       behavior is unaffected. */
    var _sfOrigViewportContent = null;
    function _sfLockMobileZoom() {
        var vp = document.querySelector('meta[name="viewport"]');
        if (!vp) return;
        if (_sfOrigViewportContent === null) _sfOrigViewportContent = vp.getAttribute('content') || '';
        if (_sfIsMobile()) {
            var wanted = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no';
            if (vp.getAttribute('content') !== wanted) vp.setAttribute('content', wanted);
        } else if (vp.getAttribute('content') !== _sfOrigViewportContent) {
            vp.setAttribute('content', _sfOrigViewportContent);
        }
    }

    function _sfEnsureBackdrop() {
        if (document.getElementById('sf-sb-backdrop')) return;
        var bd = document.createElement('div');
        bd.id = 'sf-sb-backdrop';
        bd.addEventListener('click', _sfCloseMobileDrawer);
        document.body.appendChild(bd);
    }

    function _sfCloseMobileDrawer() {
        var sb = document.getElementById(SF_SB_ID);
        var bd = document.getElementById('sf-sb-backdrop');
        if (sb) sb.classList.remove('sf-mobile-open');
        if (bd) bd.classList.remove('sf-mobile-open');
    }

    function _sfEnsureHamburger() {
        _sfEnsureBackdrop();
        if (document.getElementById('sf-sb-hamburger')) return;
        var btn = document.createElement('button');
        btn.id = 'sf-sb-hamburger';
        btn.setAttribute('aria-label', 'Toggle sidebar');
        btn.innerHTML = '<span></span><span></span><span></span>';
        btn.addEventListener('click', function () {
            /* Mobile: the sidebar is an off-canvas drawer (hidden by
               default) — toggle it fully open/closed with a backdrop.
               Desktop: unchanged mini/expanded rail toggle. */
            if (_sfIsMobile()) {
                var sb = document.getElementById(SF_SB_ID);
                var bd = document.getElementById('sf-sb-backdrop');
                var open = sb && !sb.classList.contains('sf-mobile-open');
                if (sb) sb.classList.toggle('sf-mobile-open', open);
                if (bd) bd.classList.toggle('sf-mobile-open', open);
                return;
            }
            _sfSbCollapsed = !_sfSbCollapsed;
            var sb = document.getElementById(SF_SB_ID);
            if (sb) sb.classList.toggle('sf-collapsed', _sfSbCollapsed);
            var W = _sfSbCollapsed ? SF_SB_W_MINI : SF_SB_W;
            document.body.style.setProperty('--mk-sidebar-width', W + 'px');
        });
        document.body.appendChild(btn);
    }

    /* Cache: xmlid → numeric menu id */
    /* menu xmlid → action xmlid map (covers all sidebar items) */
    var _sfMenuActionMap = {
        'simply_fleet.menu_simply_fleet_dashboard':           'simply_fleet_dashboard.action_simply_fleet_dashboard',
        'simply_fleet.menu_simply_fleet_vehicles':            'simply_fleet.action_sf_vehicles_shell_client',
        'simply_fleet.menu_simply_fleet_documents':           'simply_fleet.action_simply_fleet_document',
        'simply_fleet.menu_simply_fleet_daily_mileage':       'simply_fleet.action_sf_mileage_shell_client',
        'simply_fleet.menu_simply_fleet_fuel_logs':           'simply_fleet.action_sf_fillup_shell_client',
        'simply_fleet.menu_simply_fleet_trips':               'simply_fleet.action_sf_trip_shell_client',
        'simply_fleet.menu_simply_fleet_timesheet':           'simply_fleet.action_sf_timesheet_shell_client',
        'simply_fleet.menu_simply_fleet_expense_log':         'simply_fleet.action_sf_expense_log_client',
        'simply_fleet.menu_simply_fleet_expense_tasks':       'simply_fleet.action_sf_expense_tasks_client',
        'simply_fleet.menu_simply_fleet_service_log':         'simply_fleet.action_sf_service_log_client',
        'simply_fleet.menu_simply_fleet_service_tasks':       'simply_fleet.action_sf_service_tasks_client',
        'simply_fleet.menu_simply_fleet_maintenance_reminder':'simply_fleet.action_sf_maintenance_reminders_client',
        'simply_fleet.menu_simply_fleet_vehicle_renewal':     'simply_fleet.action_sf_vehicle_renewals_client',
        'simply_fleet.menu_simply_fleet_user_renewal':        'simply_fleet.action_sf_user_renewals_client',
        'simply_fleet.menu_simply_fleet_issues':               'simply_fleet.action_sf_issue_shell_client',
        'simply_fleet.menu_simply_fleet_work_orders':          'simply_fleet.action_sf_work_order_shell_client',
        'simply_fleet.menu_simply_fleet_inspection_task':     'simply_fleet.action_simply_fleet_inspection_task',
        'simply_fleet.menu_simply_fleet_inspection_template': 'simply_fleet.action_simply_fleet_inspection_template',
        'simply_fleet.menu_simply_fleet_inspection_schedule': 'simply_fleet.action_simply_fleet_inspection_schedule',
        'simply_fleet.menu_simply_fleet_vehicle_inspection':  'simply_fleet.action_simply_fleet_vehicle_inspection',
        'simply_fleet.menu_simply_fleet_vehicle_type':        'simply_fleet.action_simply_fleet_vehicle_type',
        'simply_fleet.menu_simply_fleet_vehicle_group':       'simply_fleet.action_sf_groups_shell_client',
        'simply_fleet.menu_simply_fleet_service_station':     'simply_fleet.action_fleet_service_station',
        'simply_fleet.menu_simply_fleet_service_template':    'simply_fleet.action_fleet_service_template',
        'simply_fleet.menu_fleet_manager_assignment':         'simply_fleet.action_fleet_manager_assignment',
        'simply_fleet.menu_simply_fleet_parts':                'simply_fleet.action_sf_parts_shell_client',
        'simply_fleet.menu_simply_fleet_usage':                'simply_fleet.action_sf_usage_shell_client',
        'simply_fleet.menu_simply_fleet_equipment':            'simply_fleet.action_sf_equipment_shell_client',
        'simply_fleet.menu_simply_fleet_users':                'simply_fleet.action_sf_users_shell_client',
        'simply_fleet.menu_simply_fleet_operator_settings':    'simply_fleet.action_sf_operator_settings_client',
        'simply_fleet.menu_simply_fleet_import':               'simply_fleet.action_sf_import_client',
        'simply_fleet.menu_simply_fleet_notification_settings':'simply_fleet.action_sf_notification_settings_client',
        'simply_fleet.menu_simply_fleet_organization_settings':'simply_fleet.action_sf_organization_settings_client',
        'simply_fleet.menu_simply_fleet_integrations':          'simply_fleet.action_sf_integrations_client',
        'simply_fleet.menu_simply_fleet_reporting':             'simply_fleet.action_sf_reporting_client',
        'simply_fleet.menu_simply_fleet_work_order_settings':   'simply_fleet.action_sf_work_order_settings_client',
        'simply_fleet.menu_simply_fleet_billing':               'simply_fleet.action_sf_billing_client',
        'simply_fleet_diesel_tanker.menu_simply_fleet_diesel_tankers':          'simply_fleet_diesel_tanker.action_sf_tanker_shell_client',
        'simply_fleet_diesel_tanker.menu_simply_fleet_diesel_tanker_refills':    'simply_fleet_diesel_tanker.action_sf_refill_log_client',
        'simply_fleet_diesel_tanker.menu_simply_fleet_diesel_tanker_dispensings':'simply_fleet_diesel_tanker.action_sf_dispensing_log_client',
    };

    function _sfGetActionService() {
        try {
            /* Path 1: OWL App.apps (Array or Set) */
            if (window.owl) {
                var apps = owl.App && (Array.isArray(owl.App.apps)
                    ? owl.App.apps
                    : Array.from(owl.App.apps || []));
                for (var i = 0; apps && i < apps.length; i++) {
                    var s = apps[i].env && apps[i].env.services && apps[i].env.services.action;
                    if (s && s.doAction) return s;
                }
            }
            /* Path 2: find OWL component on .o_action_manager DOM node */
            var am = document.querySelector('.o_action_manager');
            if (am) {
                var node = am.__owl__;
                while (node) {
                    var env = node.component && node.component.env;
                    var s2 = env && env.services && env.services.action;
                    if (s2 && s2.doAction) return s2;
                    node = node.parent;
                }
            }
            /* Path 3: walk __owl__ from document.body */
            var root = document.body.__owl__;
            if (root) {
                var env2 = root.component && root.component.env;
                var s3 = env2 && env2.services && env2.services.action;
                if (s3 && s3.doAction) return s3;
            }
        } catch(e) {}
        return null;
    }

    function _sfSbClickMenu(xmlid) {
        if (!xmlid) return;
        if (_sfNavInProgress) return;

        var actionXmlid = _sfMenuActionMap[xmlid];
        if (!actionXmlid) return;

        if (_sfIsMobile()) _sfCloseMobileDrawer();

        /* If the current page has unsaved changes (e.g. an in-progress
           "Add Inspection"), Odoo's own action service silently blocks or
           cancels navigation until that's resolved — normally it would
           show its own "unsaved changes" prompt first. Discard here so
           sidebar navigation reliably works no matter what page/form is
           currently open, instead of the click silently doing nothing. */
        var discardBtn = document.querySelector('.o_form_button_cancel, .o_form_button_discard');
        if (discardBtn) discardBtn.click();

        /* Try OWL action service first — swaps only content, sidebar stays */
        var svc = _sfGetActionService();
        if (svc) {
            _sfNavInProgress = true;
            Promise.resolve(svc.doAction(actionXmlid, { clearBreadcrumbs: true }))
                .then(function () { _sfNavInProgress = false; schedule(); })
                .catch(function () { _sfNavInProgress = false; schedule(); });
            return;
        }

        /* Fallback: load action id then change only the hash (no full reload) */
        _sfNavInProgress = true;
        fetch('/web/action/load', {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'call',
                params: { action_id: actionXmlid } })
        }).then(function(r){ return r.json(); }).then(function(d){
            if (d.result && d.result.id) {
                var cids = (window.location.href.match(/cids=(\d+)/) || [])[1] || '1';
                window.location.hash = 'action=' + d.result.id + '&cids=' + cids;
            }
        }).catch(function(){}).finally(function () { _sfNavInProgress = false; });
    }

    function _sfSbSetActive(xmlid) {
        document.querySelectorAll('#' + SF_SB_ID + ' .sf-sb-item, #' + SF_SB_ID + ' .sf-sb-ci').forEach(function (e) {
            e.classList.remove('sf-active');
        });
        var activeEl = document.querySelector('#' + SF_SB_ID + ' [data-sf-xml="' + xmlid + '"]');
        if (!activeEl) return;
        activeEl.classList.add('sf-active');
        /* auto-open parent submenu */
        var sub = activeEl.closest('.sf-sb-sub');
        if (sub) {
            sub.classList.add('sf-open');
            var par = sub.previousElementSibling;
            if (par) par.classList.add('sf-open');
        }
    }

    function _sfSbDetectActive() {
        var body = document.body;
        if (document.querySelector('.sf_dashboard')) return 'simply_fleet.menu_simply_fleet_dashboard';
        if (body.classList.contains('sf-insp-sub-list'))   return 'simply_fleet.menu_simply_fleet_vehicle_inspection';
        if (body.classList.contains('sf-insp-task-list'))  return 'simply_fleet.menu_simply_fleet_inspection_task';
        if (body.classList.contains('sf-insp-tmpl-list'))  return 'simply_fleet.menu_simply_fleet_inspection_template';
        if (body.classList.contains('sf-insp-sched-list')) return 'simply_fleet.menu_simply_fleet_inspection_schedule';
        /* fallback: check Odoo's active nav item */
        var a = document.querySelector('.o_menu_sections .active[data-menu-xmlid]');
        return a ? a.getAttribute('data-menu-xmlid') : '';
    }

    function buildSFSidebar() {
        if (document.getElementById(SF_SB_ID)) return;

        /* Load Flaticon Uicons Regular Rounded (matches Simply Fleet web app icons) */
        if (!document.getElementById('sf-uicons-css')) {
            var uiLink = document.createElement('link');
            uiLink.id = 'sf-uicons-css';
            uiLink.rel = 'stylesheet';
            uiLink.href = 'https://cdn-uicons.flaticon.com/2.6.0/uicons-regular-rounded/css/uicons-regular-rounded.css';
            document.head.appendChild(uiLink);
        }
        /* Load Flaticon Uicons Bold Rounded (needed for fi-br-* icons like Service Log) */
        if (!document.getElementById('sf-uicons-br-css')) {
            var uiLinkBr = document.createElement('link');
            uiLinkBr.id = 'sf-uicons-br-css';
            uiLinkBr.rel = 'stylesheet';
            uiLinkBr.href = 'https://cdn-uicons.flaticon.com/2.6.0/uicons-bold-rounded/css/uicons-bold-rounded.css';
            document.head.appendChild(uiLinkBr);
        }
        /* Load Flaticon Uicons Solid Rounded (needed for fi-sr-* icons like the systray megaphone) */
        if (!document.getElementById('sf-uicons-sr-css')) {
            var uiLinkSr = document.createElement('link');
            uiLinkSr.id = 'sf-uicons-sr-css';
            uiLinkSr.rel = 'stylesheet';
            uiLinkSr.href = 'https://cdn-uicons.flaticon.com/2.6.0/uicons-solid-rounded/css/uicons-solid-rounded.css';
            document.head.appendChild(uiLinkSr);
        }
        /* Load Flaticon Uicons Regular Straight (needed for fi-rs-* icons like
           Maintenance Reminders — despite the "rs" class prefix, the CDN
           package folder is named "straight", not "sharp"). */
        if (!document.getElementById('sf-uicons-rs-css')) {
            var uiLinkRs = document.createElement('link');
            uiLinkRs.id = 'sf-uicons-rs-css';
            uiLinkRs.rel = 'stylesheet';
            uiLinkRs.href = 'https://cdn-uicons.flaticon.com/2.6.0/uicons-regular-straight/css/uicons-regular-straight.css';
            document.head.appendChild(uiLinkRs);
        }
        /* Roboto — used across the mobile layout (see the mobile media
           query in sf_inspection_shared.css); Android ships it natively,
           but load it explicitly so desktop browsers previewing the
           mobile view render the same font. */
        if (!document.getElementById('sf-roboto-font-css')) {
            var robotoLink = document.createElement('link');
            robotoLink.id = 'sf-roboto-font-css';
            robotoLink.rel = 'stylesheet';
            robotoLink.href = 'https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;600;700&display=swap';
            document.head.appendChild(robotoLink);
        }

        var sb = document.createElement('div');
        sb.id = SF_SB_ID;

        /* ── Profile header (mobile drawer only — hidden on the desktop
           rail via CSS, shown once the drawer opens on phone widths) ── */
        var profile = document.createElement('div');
        profile.className = 'sf-sb-mobile-only sf-sb-profile';
        var _si = _sfSession();
        var userName = _si.partner_display_name || _si.name || _si.username || '';
        var isAdmin = !!_si.is_admin;
        var roleLabel = isAdmin ? 'Admin' : 'User';
        profile.innerHTML =
            '<span class="sf-sb-profile-avatar"><i class="fi fi-rr-user"></i></span>' +
            '<span class="sf-sb-profile-name"></span>' +
            '<span class="sf-sb-profile-badge">' + roleLabel + '</span>';
        profile.querySelector('.sf-sb-profile-name').textContent = userName;
        /* Show the person's own photo in the circle when their Odoo profile has one; otherwise
           the plain person icon stays. */
        (function () {
            var uid = _si.uid;
            if (!uid) { return; }
            fetch('/web/dataset/call_kw/res.users/search_count', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ jsonrpc: '2.0', method: 'call', params: {
                    model: 'res.users', method: 'search_count',
                    args: [[['id', '=', uid], ['image_1920', '!=', false]]], kwargs: {},
                } }),
            }).then(function (r) { return r.json(); }).then(function (res) {
                if (!res || !res.result) { return; }
                var av = profile.querySelector('.sf-sb-profile-avatar');
                if (!av) { return; }
                var img = document.createElement('img');
                img.className = 'sf-sb-profile-photo';
                img.alt = userName;
                img.src = '/web/image?model=res.users&field=avatar_128&id=' + uid;
                av.innerHTML = '';
                av.appendChild(img);
            }).catch(function () { /* keep the icon */ });
        })();
        sb.appendChild(profile);

        /* ── Nav ── */
        var nav = document.createElement('div');
        nav.className = 'sf-sb-nav';
        nav.style.paddingTop = '30px';

        SF_SB_ITEMS.forEach(function (item) {
            var row = document.createElement('div');
            row.className = 'sf-sb-item';
            row.setAttribute('data-sf-xml', item.xmlid || '');
            row.innerHTML = '<i class="' + item.icon + '"></i><span class="sf-sb-lbl">' + item.label + '</span>' +
                            (item.expandable ? '<span class="sf-sb-arr"><i class="fi fi-rr-angle-small-down"></i></span>' : '');

            if (item.expandable) {
                var exp = !!_sfSbExp[item.id];
                if (exp) row.classList.add('sf-open');
                var sub = document.createElement('div');
                sub.className = 'sf-sb-sub' + (exp ? ' sf-open' : '');

                item.children.forEach(function (child) {
                    var ci = document.createElement('div');
                    ci.className = 'sf-sb-ci' + ((child.icon || child.svg) ? ' sf-sb-ci-icon' : '');
                    ci.setAttribute('data-sf-xml', child.xmlid);
                    var badgeHtml = child.badge ? '<span class="sf-sb-ci-badge">' + child.badge + '</span>' : '';
                    if (child.svg) {
                        ci.innerHTML = '<svg class="sf-sb-ci-svg" viewBox="0 0 24 24"><path fill="currentColor" d="' + child.svg + '"/></svg><span>' + child.label + '</span>' + badgeHtml;
                    } else if (child.icon) {
                        ci.innerHTML = '<i class="' + child.icon + '"></i><span>' + child.label + '</span>' + badgeHtml;
                    } else {
                        ci.textContent = child.label;
                    }
                    ci.addEventListener('click', function (e) {
                        e.stopPropagation();
                        _sfSbClickMenu(child.xmlid);
                        setTimeout(function () { _sfSbSetActive(child.xmlid); }, 120);
                    });
                    sub.appendChild(ci);
                });

                row.addEventListener('click', function () {
                    _sfSbExp[item.id] = !_sfSbExp[item.id];
                    row.classList.toggle('sf-open', _sfSbExp[item.id]);
                    sub.classList.toggle('sf-open', _sfSbExp[item.id]);
                });
                nav.appendChild(row);
                nav.appendChild(sub);
            } else {
                row.addEventListener('click', function () {
                    if (item.xmlid) _sfSbClickMenu(item.xmlid);
                    setTimeout(function () { _sfSbSetActive(item.xmlid); }, 120);
                });
                nav.appendChild(row);
            }
        });

        sb.appendChild(nav);

        /* ── Static footer links + Billing (mobile drawer only) ── */
        var footer = document.createElement('div');
        footer.className = 'sf-sb-mobile-only sf-sb-footer';
        var footerLinks = document.createElement('div');
        footerLinks.className = 'sf-sb-footer-links';
        [
            { label: 'Help' },
            { label: 'About Simply Fleet' },
            { label: 'Privacy Policy' },
            { label: 'Logout', logout: true },
        ].forEach(function (link) {
            var a = document.createElement('a');
            a.className = 'sf-sb-footer-link';
            a.textContent = link.label;
            a.href = link.logout ? '/web/session/logout' : '#';
            if (!link.logout) {
                a.addEventListener('click', function (e) { e.preventDefault(); });
            }
            footerLinks.appendChild(a);
        });
        footer.appendChild(footerLinks);

        // Billing footer button removed (Billing is not part of the SF menu here).

        sb.appendChild(footer);
        document.body.appendChild(sb);

        /* initial active highlight */
        setTimeout(function () { var a = _sfSbDetectActive(); if (a) _sfSbSetActive(a); }, 400);
    }

    function _sfIsOnSimplyFleetPage() {
        /* 1. URL contains simply.fleet model (most reliable) */
        var href = window.location.href;
        if (href.indexOf('simply.fleet') !== -1) return true;
        /* 2. Simply Fleet submenu is the active module nav (items only appear when SF is active) */
        if (document.querySelector('.o_menu_sections [data-menu-xmlid^="simply_fleet."]')) return true;
        return false;
    }

    function ensureSFSidebar() {
        /* The new OWL inspection pages (sf_inspection_forms/schedules/
           submissions/tasks.js) render their own complete sidebar+topbar
           inside .sf-inspection-container — never inject the legacy
           DOM-built sidebar on top of it, or the two collide/overlap. */
        var owlPageActive = !!document.querySelector('.sf-inspection-container');

        /* Show sidebar on any Simply Fleet page */
        if (owlPageActive || !_sfIsOnSimplyFleetPage()) {
            /* Remove sidebar + hamburger when leaving Simply Fleet entirely —
               the hamburger button is a document.body child styled entirely
               by SF_SB_CSS_ID, so removing just the stylesheet would leave
               an unstyled, unpositioned <button> stuck in the page. */
            var old = document.getElementById(SF_SB_ID);
            if (old) old.remove();
            var oldCss = document.getElementById(SF_SB_CSS_ID);
            if (oldCss) oldCss.remove();
            var oldHamburger = document.getElementById('sf-sb-hamburger');
            if (oldHamburger) oldHamburger.remove();
            var oldBackdrop = document.getElementById('sf-sb-backdrop');
            if (oldBackdrop) oldBackdrop.remove();
            /* #sf-navbar-company is inserted directly into .o_main_navbar
               (not document.body) and styled entirely by SF_SB_CSS_ID —
               once that stylesheet is gone it loses position:fixed and
               renders inline inside the navbar, overlapping the native
               breadcrumb (e.g. "Contacts | Contacts | Configuration"). */
            var oldCompany = document.getElementById('sf-navbar-company');
            if (oldCompany) oldCompany.remove();
            document.body.style.removeProperty('--mk-sidebar-width');
            /* SF_SB_CSS_ID collapsed .o_menu_sections to position:absolute;
               height:0 while active — Odoo's own horizontal menu-bar
               measures its available width to decide how many top-level
               items fit before overflowing into a "more" dropdown. If that
               measurement happened while collapsed, items stay stuck
               missing even after the stylesheet above is removed and the
               element's layout box is restored. Nudging a resize event
               (after the removal has taken effect) makes Odoo re-measure
               and correctly re-render every item — e.g. "Orders / Booking
               Types / Customers / ..." reappearing on the Fleet Booking
               navbar instead of just "Fleet Booking" alone.
               A single immediate dispatch isn't reliable across every
               destination app: some (onboarding banners, heavier kanban
               renders, etc.) finish their own layout later than others, so
               one dispatch can land before Odoo's own re-render settles and
               get silently absorbed. Firing a short staggered burst instead
               of just once means at least one attempt lands after things
               have actually settled, regardless of how long that specific
               app takes. _sfResizeCooldown covers the whole burst so it
               doesn't re-trigger our own window-resize listener into a
               loop (see its declaration for why that matters). */
            if (oldCss && !_sfResizeCooldown) {
                _sfResizeCooldown = true;
                [0, 150, 400, 800, 1500].forEach(function (delay) {
                    setTimeout(function () { window.dispatchEvent(new Event('resize')); }, delay);
                });
                setTimeout(function () { _sfResizeCooldown = false; }, 2000);
            }
            return;
        }

        injectSFSidebarCSS();
        buildSFSidebar();
        _sfEnsureHamburger();
        _sfLockMobileZoom();

        /* Inject company name into navbar (replaces module submenu) */
        if (!document.getElementById('sf-navbar-company')) {
            var navbar = document.querySelector('.o_main_navbar');
            if (navbar) {
                var co = document.createElement('div');
                co.id = 'sf-navbar-company';
                co.textContent = 'ANNAPURNA TOUR AND TRAVELS LLP';
                /* Insert after padding (right after navbar start) */
                var brand = navbar.querySelector('.o_menu_brand');
                if (brand && brand.nextSibling) {
                    navbar.insertBefore(co, brand.nextSibling);
                } else {
                    navbar.insertBefore(co, navbar.firstChild);
                }
            }
        }

        /* Runtime gap detection: find and hide any element sitting between
           the sidebar's right edge and the actual page content. */
        _sfKillGap();

        /* Keep active item in sync */
        var activeXml = _sfSbDetectActive();
        if (activeXml) _sfSbSetActive(activeXml);
    }

    function _sfKillGap() {
        /* muk_web_appsbar sets --mk-sidebar-width:146px on the body, which
           creates a 146px grid column pushing our content to the right.
           Override it with our sidebar's CURRENT width (expanded or
           collapsed) so the grid column always matches — otherwise this
           runs on every process() cycle and stomps the hamburger toggle's
           own width update, leaving MuK's native appsbar (with its app
           icons/labels) exposed behind our narrower collapsed sidebar. */
        document.body.style.setProperty('--mk-sidebar-width', (_sfSbCollapsed ? SF_SB_W_MINI : SF_SB_W) + 'px');

        /* Remove debug overlay if it was added in a previous run */
        var dbg = document.getElementById('_sf_gap_dbg');
        if (dbg) dbg.parentElement && dbg.parentElement.removeChild(dbg);
    }

    /* ── end sidebar ─────────────────────────────────────────── */

    function restoreControlPanel() {
        var onCustomForm = document.querySelector('.o_sf_task_form') ||
                           document.querySelector('.o_sf_insp_template') ||
                           document.querySelector('.o_sf_insp_form') ||
                           document.querySelector('.o_sf_insp_schedule');
        if (!onCustomForm) {
            var cp = document.querySelector('.o_control_panel');
            if (cp) {
                cp.style.removeProperty('position');
                cp.style.removeProperty('top');
                cp.style.removeProperty('left');
                cp.style.removeProperty('visibility');
                cp.style.removeProperty('display');
            }
        }
    }

    /* Our custom OWL pages render their own fully-custom UI (own
       header/table/buttons) directly under the standard action manager,
       not inside the small fixed box we relocated the apps-grid toggle
       into. Odoo's Home Menu dropdown is only guaranteed to cover its own
       (Popper-positioned) box, so when it's open we explicitly hide our
       page content underneath it rather than relying on stacking order
       alone. Bootstrap toggles this via a class attribute change (not
       necessarily a childList mutation), so this is also called directly
       from a document-level click listener, not just from process(). */
    function _sfSyncHomeMenuState() {
        var homeMenuOpen = !!document.querySelector('.o_navbar_apps_menu.show');
        document.body.classList.toggle('sf-home-menu-open', homeMenuOpen);
    }
    document.addEventListener('click', function () {
        setTimeout(_sfSyncHomeMenuState, 0);
    }, true);

    function process() {
        if (_sfObserver) _sfObserver.disconnect();

        try {
            /* The new OWL inspection pages own the whole screen and render
               their own sidebar/topbar/list — none of this legacy classic-
               view DOM injection (sidebar, proxy buttons, filter bar, row
               kebabs, ID-map fetches, etc.) should run while one is mounted.
               NOTE: sf_service_shell.js / sf_service_form.js pages must NOT
               be included here even though they're also full OWL pages —
               each setup*() function below owns a singleton element it
               injects into document.body (title bars, proxy buttons, etc.)
               and its cleanup branch (element.remove() / display:none) only
               runs when the function itself is called. Skipping the call
               entirely — as an earlier version of this fix did — skips the
               cleanup too, leaving stale titles/buttons from whichever
               classic list you last visited stuck on screen, overlapping
               the new page. Each function's "not in view" branch is a
               single querySelector + early return, so leaving them enabled
               here is cheap; only .sf-inspection-container (the 4 pages
               that render their own complete UI) needs to skip this block.
               #sf_groups_shell_root is also fully self-contained (own
               header/filter bar/table/modals) and was hitting this whole
               block on every 400ms heartbeat tick and DOM mutation, which
               froze the page for 1-3s and made its row action menu look
               completely unresponsive to clicks. */
            var owlPageActive = !!document.querySelector('.sf-inspection-container') ||
                !!document.getElementById('sf_groups_shell_root');

            _sfSyncHomeMenuState();

            /* The legacy "Add ..." proxy buttons, floating list titles, and
               per-row kebab-menu dots are all position:fixed elements
               appended directly to document.body, each only hidden by its
               own sync*()/not-in-view branch — all of which live inside the
               `if (!owlPageActive)` block below and are therefore never
               called while an OWL page is mounted. If any were left visible
               from whichever classic list you last viewed, they'd otherwise
               stay stuck on top of every OWL page indefinitely. CSS in
               injectNavbarCSS() hides them all (by shared class/id) whenever
               this body class is set — more robust than toggling .style
               here, since it doesn't need another process() tick to react. */
            document.body.classList.toggle('sf-owl-page-active', owlPageActive);

            /* The custom navbar (systray icons, avatar/name/chevron, language
               selector, hidden native Discuss/Activities icons) must only
               apply inside Simply Fleet — outside it (e.g. after clicking
               the apps-grid icon into Contacts, Sales, etc.) the navbar
               should look exactly like stock Odoo again. */
            document.body.classList.toggle('sf-on-simply-fleet', owlPageActive || _sfIsOnSimplyFleetPage());

            restoreControlPanel();
            ensureSFSidebar();
            ensureCustomSystray();
            if (!owlPageActive) {
                stripInspectionListTitles();
                syncProxyButton();
                ensureFilterBar();
                updateTaskSelectionBar();
                removeBorderLine();
                setColumnWidths();
                /* Remove border from pagination footer row */
                document.querySelectorAll('.o_sf_inspection_tasks_tree .o_cp_pager, .o_sf_inspection_tasks_tree .o_cp_bottom, .o_sf_inspection_tasks_tree .o_list_footer').forEach(function(el) {
                    el.style.setProperty('border', 'none', 'important');
                    el.style.setProperty('border-top', 'none', 'important');
                    el.style.setProperty('box-shadow', 'none', 'important');
                    if (el.parentElement) {
                        el.parentElement.style.setProperty('border', 'none', 'important');
                        el.parentElement.style.setProperty('border-top', 'none', 'important');
                    }
                });
                injectTaskAttributesHeader();
                applyCheckmarkStyle();
                injectDeleteBtnCSS();
                styleTaskFormFields();
                syncBottomPagination();
                setupTaskFormHeader();
                if (!document.querySelector('.o_sf_task_form')) {
                    var actionMsgEl = document.getElementById('sf-task-action-required-msg');
                    if (actionMsgEl) actionMsgEl.style.display = 'none';
                }
                setupInspectionFormHeader();
                setupInspSubFormHeader();
                setupInspectionTemplateForm();
                setupInspectionTemplateList();
                setupInspectionScheduleForm();
                setupInspectionScheduleList();
                setupInspectionSubmissionList();
                setupRowActions();
            }
        } catch (e) {
            console.warn('[SF UI] process() error:', e);
        }

        if (_sfObserver && document.body) {
            _sfObserver.observe(document.body, {
                childList: true,
                subtree:   true,
            });
        }
    }

    function schedule() {
        clearTimeout(_t);
        _t = setTimeout(process, 0);
    }

    /* MutationObserver callback: skip mutations that happen entirely inside
       a dropdown panel (.sf-dd-wrap, used by every custom Add/Edit form's
       Group/Type/Vehicle pickers). Those DOM changes are self-contained —
       opening/closing a dropdown never needs the sidebar/proxy-button
       patching process() does — but without this filter, every dropdown
       open still triggers a full process() run (expensive: page-wide
       querySelectorAll scans), which was freezing the page for 1-3s on
       every open, since process() ran on the very next JS tick per
       schedule()'s debounce regardless of what actually mutated. */
    function _sfObserverCallback(mutations) {
        for (var i = 0; i < mutations.length; i++) {
            var t = mutations[i].target;
            if (!(t && t.closest && t.closest('.sf-dd-wrap'))) {
                schedule();
                return;
            }
        }
    }

    /* Instant reposition on scroll — no debounce */
    function _onScroll() {
        requestAnimationFrame(function () {
            syncTemplateDotPositions();
            syncScheduleDotPositions();
            syncRowDotPositions();
        });
    }
    window.addEventListener('scroll', _onScroll, true);

    /* Attach to the inner scrollable list container whenever it exists */
    var _sfLastScrollEl = null;
    function _attachInnerScroll() {
        var el = document.querySelector('.o_sf_inspection_tasks_tree .o_content') ||
                 document.querySelector('.o_sf_inspection_tasks_tree > .o_content');
        if (el && el !== _sfLastScrollEl) {
            if (_sfLastScrollEl) _sfLastScrollEl.removeEventListener('scroll', _onScroll);
            el.addEventListener('scroll', _onScroll);
            _sfLastScrollEl = el;
        }
    }
    /* Check every time process() runs */

    window.addEventListener('resize', schedule);

    /* ── Safe init ────────────────────────────────────────────── */
    function init() {
        _sfObserver = new MutationObserver(_sfObserverCallback);
        if (document.body) {
            _sfObserver.observe(document.body, {
                childList: true,
                subtree:   true,
            });
            setTimeout(process, 500);
        } else {
            document.addEventListener('DOMContentLoaded', function () {
                _sfObserver.observe(document.body, {
                    childList: true,
                    subtree:   true,
                });
                setTimeout(process, 500);
            });
        }

        /* Safety net: Odoo's SPA route changes can occasionally swap views
           without the body subtree mutations settling in a way the observer
           catches cleanly (e.g. list → "New" record), which would otherwise
           leave stale proxy buttons/headers on screen until the next real
           DOM change. A cheap periodic re-run guarantees we self-correct
           within half a second regardless. */
        setInterval(process, 400);
    }

    init();
})();
