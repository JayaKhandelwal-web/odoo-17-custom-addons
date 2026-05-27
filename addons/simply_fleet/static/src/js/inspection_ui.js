/**
 * Simply Fleet — Inspection Tasks UI
 * 1. Creates a fixed-position "Add Inspection Task" proxy button at top-right
 * 2. Injects "Task Attributes" spanning header above Pass/Fail | Info | Photo
 */
(function () {
    'use strict';

    var _t       = null;
    var PROXY_ID = 'sf-insp-add-btn';

    /* ── Proxy "Add Inspection Task" button (fixed, top-right) ─── */
    function getProxy() {
        var btn = document.getElementById(PROXY_ID);
        if (btn) return btn;

        btn = document.createElement('button');
        btn.id   = PROXY_ID;
        btn.type = 'button';
        btn.textContent = 'Add Inspection Task';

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
            var real = document.querySelector('.o_sf_inspection_tasks_tree') &&
                       document.querySelector('.o_control_panel .btn-primary');
            if (real) real.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        });

        document.body.appendChild(btn);
        return btn;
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
            return;
        }

        if (document.getElementById(FILTER_ID)) return;

        var cp = document.querySelector('.o_control_panel');
        if (!cp || !cp.parentNode) return;

        var bar = document.createElement('div');
        bar.id = FILTER_ID;
        Object.assign(bar.style, {
            display:        'flex',
            alignItems:     'center',
            justifyContent: 'space-between',
            padding:        '8px 16px',
            background:     '#ffffff',
        });

        /* Left: Filter By Keyword input */
        var input = document.createElement('input');
        input.type        = 'text';
        input.placeholder = 'Filter By Keyword';
        Object.assign(input.style, {
            width:        '220px',
            padding:      '6px 12px',
            border:       '1px solid #dee2e6',
            borderRadius: '4px',
            fontSize:     '14px',
            fontFamily:   'Inter, sans-serif',
            color:        '#333',
            outline:      'none',
        });
        input.addEventListener('input', function () {
            filterRows(input.value.toLowerCase());
        });

        bar.appendChild(input);
        cp.parentNode.insertBefore(bar, cp.nextSibling);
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
            ['40px', '50%', '120px', '120px', '120px', '48px'].forEach(function (w) {
                var col = document.createElement('col');
                if (w) col.style.width = w;
                cg.appendChild(col);
            });
            table.insertBefore(cg, table.firstChild);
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
                row.appendChild(before);
            }

            var label = document.createElement('th');
            label.colSpan = photoIdx - pfIdx + 1;
            label.className = 'o_sf_ta_label';
            label.textContent = 'Task Attributes';
            row.appendChild(label);

            var remaining = ths.length - photoIdx - 1;
            if (remaining > 0) {
                var after = document.createElement('th');
                after.colSpan = remaining;
                after.className = 'o_sf_ta_empty';
                row.appendChild(after);
            }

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

        /* Bottom spacing on form sheet — matches Simply Fleet */
        var sheet = form.querySelector('.o_form_sheet');
        if (sheet) sheet.style.setProperty('padding-bottom', '80px', 'important');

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

            /* Checked → thin black ✓ (boolean cells only) */
            '.o_sf_inspection_tasks_tree td:not(.o_list_record_selector) input[type="checkbox"]:checked,',
            '.o_sf_inspection_tasks_tree td:not(.o_list_record_selector) .form-check-input:checked {',
            '    background-image: url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\'%3E%3Cpath fill=\'none\' stroke=\'%23000\' stroke-width=\'3\' stroke-linecap=\'round\' stroke-linejoin=\'round\' d=\'M20 6L9 17l-5-5\'/%3E%3C/svg%3E") !important;',
            '    background-repeat:   no-repeat   !important;',
            '    background-position: center      !important;',
            '    background-size:     15px 15px   !important;',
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

            /* ── Row-selector column — keep as plain empty square ── */
            '.o_sf_inspection_tasks_tree td.o_list_record_selector input[type="checkbox"] {',
            '    -webkit-appearance: auto !important;',
            '    appearance:         auto !important;',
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

    function makeRowDotBtn(row, recordId) {
        var wrap = document.createElement('div');
        wrap.className = SF_DOT_CLASS;
        wrap.setAttribute('data-rid', recordId);

        Object.assign(wrap.style, {
            position: 'fixed',
            right:    '16px',
            zIndex:   '9998',
            display:  'none',
        });

        var btn = document.createElement('button');
        btn.className = 'sf-row-btn';
        btn.innerHTML = '&#8942;';
        btn.title     = 'Actions';
        Object.assign(btn.style, {
            background:   'none',
            border:       'none',
            cursor:       'pointer',
            fontSize:     '20px',
            color:        '#6c757d',
            padding:      '0 6px',
            borderRadius: '3px',
            lineHeight:   '1',
            display:      'block',
        });
        btn.addEventListener('mouseenter', function () { btn.style.color = '#333'; });
        btn.addEventListener('mouseleave', function () { btn.style.color = '#6c757d'; });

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
                    if (nameCell) nameCell.click();
                } else {
                    if (!confirm('Delete this inspection task?')) return;
                    fetch('/web/dataset/call_kw', {
                        method:  'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body:    JSON.stringify({
                            jsonrpc: '2.0', id: 1, method: 'call',
                            params: {
                                model:  'simply.fleet.inspection.task',
                                method: 'unlink',
                                args:   [[parseInt(recordId, 10)]],
                                kwargs: { context: {} },
                            },
                        }),
                    }).then(function () { window.location.reload(); });
                }
            });
            menu.appendChild(item);
        });

        btn.addEventListener('click', function (e) {
            e.stopPropagation();
            var wasOpen = menu.style.display !== 'none';
            document.querySelectorAll('.sf-row-menu').forEach(function (m) {
                m.style.display = 'none';
            });
            menu.style.display = wasOpen ? 'none' : 'block';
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

        /* Create / position button for each row */
        rows.forEach(function (row) {
            var recordId = row.getAttribute('data-id');
            if (!recordId) return;

            var rect = row.getBoundingClientRect();
            if (!rect.height) return;

            var wrap = document.querySelector(
                '.' + SF_DOT_CLASS + '[data-rid="' + recordId + '"]'
            );
            if (!wrap) wrap = makeRowDotBtn(row, recordId);

            var btnH = 24;
            wrap.style.top     = Math.round(rect.top + (rect.height - btnH) / 2) + 'px';
            wrap.style.display = 'flex';
            wrap.style.alignItems = 'center';
        });
    }

    function setupRowActions() {
        /* Register global close-on-outside-click once */
        if (!document._sfRowActionsReady) {
            document._sfRowActionsReady = true;
            document.addEventListener('click', function () {
                document.querySelectorAll('.sf-row-menu, .sf-tmpl-menu').forEach(function (m) {
                    m.style.display = 'none';
                });
            });
        }
        syncRowDotPositions();
    }

    /* ── Shared: build a custom Save/Cancel header ───────────── */
    function buildFormHeader(id, title, formViewSel) {
        var form = document.querySelector(formViewSel);

        if (!form) {
            var old = document.getElementById(id);
            if (old) old.parentNode.removeChild(old);
            return;
        }

        /* Hide Odoo control panel */
        var cp = document.querySelector('.o_control_panel');
        if (cp) cp.style.setProperty('display', 'none', 'important');

        /* Hide global Discard proxy button */
        var discard = document.getElementById('sf-global-discard-btn');
        if (discard) discard.style.setProperty('display', 'none', 'important');

        var hdr = document.getElementById(id);
        if (!hdr) {
            hdr = document.createElement('div');
            hdr.id = id;
            Object.assign(hdr.style, {
                display:        'flex',
                alignItems:     'center',
                justifyContent: 'space-between',
                padding:        '12px 24px',
                background:     '#ffffff',
                borderBottom:   '1px solid #dee2e6',
                boxSizing:      'border-box',
                width:          '100%',
            });

            var titleEl = document.createElement('span');
            titleEl.className = 'sf-form-hdr-title';
            titleEl.style.cssText = 'font-size:18px;font-weight:600;color:#212529;font-family:Inter,sans-serif;';

            var btnsWrap = document.createElement('div');
            btnsWrap.style.cssText = 'display:flex;gap:8px;';

            var saveBtn = document.createElement('button');
            saveBtn.textContent = 'Save';
            saveBtn.style.cssText = 'background:#1a3a52;color:#fff;border:none;border-radius:4px;padding:7px 22px;font-size:14px;font-weight:500;cursor:pointer;font-family:Inter,sans-serif;';
            saveBtn.addEventListener('mouseenter', function () { saveBtn.style.background = '#122b3e'; });
            saveBtn.addEventListener('mouseleave', function () { saveBtn.style.background = '#1a3a52'; });
            saveBtn.addEventListener('click', function () {
                var btn = document.querySelector('.o_form_button_save') ||
                          document.querySelector('.o_control_panel .btn-primary');
                if (btn) btn.click();
            });

            var cancelBtn = document.createElement('button');
            cancelBtn.textContent = 'Cancel';
            cancelBtn.style.cssText = 'background:#fff;color:#212529;border:1px solid #ced4da;border-radius:4px;padding:7px 22px;font-size:14px;font-weight:500;cursor:pointer;font-family:Inter,sans-serif;';
            cancelBtn.addEventListener('mouseenter', function () { cancelBtn.style.background = '#f1f3f5'; });
            cancelBtn.addEventListener('mouseleave', function () { cancelBtn.style.background = '#fff'; });
            cancelBtn.addEventListener('click', function () {
                var btn = document.querySelector('.o_form_button_discard') ||
                          document.querySelector('.o_control_panel .btn-secondary');
                if (btn) btn.click();
                else window.history.back();
            });

            btnsWrap.appendChild(saveBtn);
            btnsWrap.appendChild(cancelBtn);
            hdr.appendChild(titleEl);
            hdr.appendChild(btnsWrap);

            var formView = document.querySelector('.o_form_view');
            if (formView) formView.insertBefore(hdr, formView.firstChild);
        }

        /* Update title dynamically */
        var activeCrumb = document.querySelector('.o_breadcrumb .active, .o_breadcrumb .o_last_breadcrumb_item');
        var crumbText = activeCrumb ? activeCrumb.textContent.trim() : '';
        var t = hdr.querySelector('.sf-form-hdr-title');
        if (t) t.textContent = title(crumbText);
    }

    /* ── Task Form header ──────────────────────────────────────── */
    function setupTaskFormHeader() {
        buildFormHeader('sf-task-form-header', function (crumb) {
            return (crumb === 'New' || !crumb) ? 'Add Inspection Task' : 'Edit Inspection Task';
        }, '.o_sf_task_form');
    }

    /* ── Inspection Template Form header ───────────────────────── */
    function setupInspectionFormHeader() {
        buildFormHeader('sf-insp-form-header', function (crumb) {
            return (crumb === 'New' || !crumb) ? 'Add Inspection Form' : 'Edit Inspection Form';
        }, '.o_sf_insp_template');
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
                        taskFld.querySelectorAll('.o_checkbox').forEach(function (item) {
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

    function setupInspectionTemplateForm() {
        var form = document.querySelector('.o_sf_insp_template');
        if (!form) {
            var old = document.getElementById(SF_TMPL_SEARCH_ID);
            if (old && old.parentNode) old.parentNode.removeChild(old);
            return;
        }

        /* 0 ── Sync: uncheck task_ids if task was removed from right panel */
        var rightPanel = form.querySelector('.o_sf_col_right');
        var taskFieldSync = form.querySelector('[name="task_ids"]');
        var listTable = rightPanel ? rightPanel.querySelector('.o_list_table') : null;

        if (listTable && taskFieldSync) {
            /* Collect task names currently in right panel */
            var rightNames = {};
            rightPanel.querySelectorAll('.o_data_row').forEach(function (row) {
                var tc = row.querySelector('td[name="task_id"]') ||
                         row.querySelector('td.o_many2one_cell') ||
                         Array.from(row.querySelectorAll('td')).find(function (td) {
                             return !td.classList.contains('o_list_record_selector') &&
                                    !td.querySelector('[class*="handle"]') &&
                                    td.textContent.trim().length > 0;
                         });
                if (tc) rightNames[tc.textContent.trim()] = true;
            });

            /* Uncheck any checked box whose task is no longer in right panel */
            taskFieldSync.querySelectorAll('.o_checkbox').forEach(function (item) {
                var lbl = item.querySelector('label');
                var chk = item.querySelector('input[type="checkbox"]');
                if (!lbl || !chk || !chk.checked) return;
                if (!rightNames[lbl.textContent.trim()]) {
                    chk.click();
                }
            });
        }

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
                /* Resolve the Inspection Tasks action ID dynamically, then open new form */
                fetch('/web/dataset/call_kw', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        jsonrpc: '2.0', id: 1, method: 'call',
                        params: {
                            model:  'ir.actions.act_window',
                            method: 'search_read',
                            args:   [[['res_model', '=', 'simply.fleet.inspection.task'],
                                      ['name', '=', 'Inspection Tasks']]],
                            kwargs: { fields: ['id'], limit: 1, context: {} },
                        },
                    }),
                })
                .then(function (r) { return r.json(); })
                .then(function (data) {
                    if (data.result && data.result.length) {
                        var actionId = data.result[0].id;
                        var hashStr = window.location.hash.replace(/^#/, '');
                        var hashParams = {};
                        hashStr.split('&').forEach(function (p) {
                            var idx = p.indexOf('=');
                            if (idx > -1) hashParams[p.substring(0, idx)] = p.substring(idx + 1);
                        });
                        var cids = hashParams['cids'] || '1';
                        window.location.href = '/web#cids=' + cids + '&action=' + actionId + '&view_type=form';
                    }
                })
                .catch(function () {
                    window.location.href = '/odoo/action-simply_fleet.action_simply_fleet_inspection_task';
                });
            });
            /* Insert as first child inside the field's inner div */
            var innerList = taskField.querySelector('div') || taskField;
            innerList.insertBefore(createLink, innerList.firstChild);
        }

        if (!existing) {
            var wrap = document.createElement('div');
            wrap.id = SF_TMPL_SEARCH_ID;
            wrap.style.cssText = 'margin-bottom:6px;width:100%;';

            var inp = document.createElement('input');
            inp.type = 'text';
            inp.placeholder = 'Search Inspection Tasks';
            inp.style.cssText = [
                'width:100%;',
                'padding:8px 12px;',
                'border:1px solid #ced4da;',
                'border-radius:4px;',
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
            /* Pager + action menus */
            'body.sf-tmpl-list .o_control_panel .o_pager                  { display: none !important; }',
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
                fontSize:      '20px',
                fontWeight:    '600',
                color:         '#212529',
                fontFamily:    'Inter, sans-serif',
                display:       'flex',
                alignItems:    'center',
                pointerEvents: 'none',
            });
            document.body.appendChild(titleEl);
        }
        var rect = cp.getBoundingClientRect();
        var btnH = 28;
        titleEl.style.top  = Math.round(rect.top + (rect.height - btnH) / 2) + 'px';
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
        });

        document.body.appendChild(btn);
        return btn;
    }

    function syncTemplateProxyButton() {
        injectTemplateCPCSS();

        var proxy  = getTemplateProxy();
        var inView = document.querySelector('.o_sf_insp_template_tree');
        var cp     = document.querySelector('.o_control_panel');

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
        proxy.style.top     = Math.round(rect.top + (rect.height - btnH) / 2) + 'px';
        proxy.style.right   = '16px';
        proxy.style.display = 'flex';
    }

    /* ── "Filter By Keyword" bar ─────────────────────────────── */
    function ensureTemplateListFilter() {
        var inView = document.querySelector('.o_sf_insp_template_tree');

        if (!inView) {
            var old = document.getElementById(TMPL_FILTER_ID);
            if (old) { filterTemplateListRows(''); old.parentNode.removeChild(old); }
            return;
        }

        if (document.getElementById(TMPL_FILTER_ID)) {
            /* Re-apply active filter after re-render */
            var inp = document.querySelector('#' + TMPL_FILTER_ID + ' input');
            if (inp && inp.value) filterTemplateListRows(inp.value.toLowerCase());
            return;
        }

        var cp = document.querySelector('.o_control_panel');
        if (!cp || !cp.parentNode) return;

        var bar = document.createElement('div');
        bar.id = TMPL_FILTER_ID;
        bar.style.cssText = 'padding:8px 16px;background:#ffffff;display:flex;align-items:center;justify-content:space-between;';

        var input = document.createElement('input');
        input.type        = 'text';
        input.placeholder = 'Filter By Keyword';
        input.style.cssText = [
            'width:220px;',
            'padding:6px 12px;',
            'border:1px solid #dee2e6;',
            'border-radius:4px;',
            'font-size:14px;',
            'font-family:Inter,sans-serif;',
            'color:#333;',
            'outline:none;',
        ].join('');

        input.addEventListener('focus', function () { input.style.borderColor = '#86b7fe'; });
        input.addEventListener('blur',  function () { input.style.borderColor = '#dee2e6'; });
        input.addEventListener('input', function () { filterTemplateListRows(input.value.toLowerCase()); });

        /* ── Top-right ⋮ button (matches row kebabs) ── */
        var topKebabWrap = document.createElement('div');
        topKebabWrap.className = 'o_sf_km_wrap';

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
            var headerCb = document.querySelector('.o_sf_insp_template_tree thead .o_checkbox input');
            if (headerCb) headerCb.click();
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

        bar.appendChild(input);
        bar.appendChild(topKebabWrap);
        cp.parentNode.insertBefore(bar, cp.nextSibling);
    }

    function filterTemplateListRows(keyword) {
        document.querySelectorAll('.o_sf_insp_template_tree .o_data_row').forEach(function (row) {
            var text = row.textContent.toLowerCase();
            row.style.display = (!keyword || text.indexOf(keyword) !== -1) ? '' : 'none';
        });
    }

    /* ── ⋮ Fixed-position row dots for template list ────────── */
    var SF_TMPL_DOT = 'sf-tmpl-dot';

    function makeTemplateDotBtn(row, recordId) {
        var wrap = document.createElement('div');
        wrap.className = SF_TMPL_DOT;
        wrap.setAttribute('data-rid', recordId);
        Object.assign(wrap.style, {
            position: 'fixed',
            right:    '16px',
            zIndex:   '9998',
            display:  'none',
        });

        var btn = document.createElement('button');
        btn.innerHTML = '&#8942;';
        btn.title = 'Actions';
        Object.assign(btn.style, {
            background:   'none',
            border:       'none',
            cursor:       'pointer',
            fontSize:     '20px',
            color:        '#6c757d',
            padding:      '0 6px',
            borderRadius: '3px',
            lineHeight:   '1',
            display:      'block',
        });
        btn.addEventListener('mouseenter', function () { btn.style.color = '#333'; });
        btn.addEventListener('mouseleave', function () { btn.style.color = '#6c757d'; });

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
                if (it.label === 'Edit') {
                    var cell = row.querySelector('td.o_data_cell');
                    if (cell) cell.click(); else row.click();
                } else {
                    if (!confirm('Delete this inspection form?')) return;
                    var rid = row.getAttribute('data-id') || recordId;
                    fetch('/web/dataset/call_kw', {
                        method:  'POST',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'include',
                        body: JSON.stringify({
                            jsonrpc: '2.0', id: 1, method: 'call',
                            params: {
                                model:  'simply.fleet.inspection.template',
                                method: 'unlink',
                                args:   [[parseInt(rid, 10)]],
                                kwargs: { context: {} },
                            },
                        }),
                    }).then(function () { window.location.reload(); });
                }
            });
            menu.appendChild(item);
        });

        btn.addEventListener('click', function (e) {
            e.stopPropagation();
            var wasOpen = menu.style.display !== 'none';
            document.querySelectorAll('.sf-tmpl-menu').forEach(function (m) {
                m.style.display = 'none';
            });
            menu.style.display = wasOpen ? 'none' : 'block';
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
            var existingDots = Array.from(document.querySelectorAll('.' + SF_TMPL_DOT));
            Array.from(document.querySelectorAll('tr.o_data_row')).forEach(function (row, idx) {
                var rect = row.getBoundingClientRect();
                if (existingDots[idx] && rect.height) {
                    existingDots[idx].style.top = Math.round(rect.top + (rect.height - 24) / 2) + 'px';
                }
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

            /* Use data-id if available, else fall back to index */
            var rid = row.getAttribute('data-id') || ('idx-' + idx);
            var wrap = makeTemplateDotBtn(row, rid);
            wrap.style.top        = Math.round(rect.top + (rect.height - 24) / 2) + 'px';
            wrap.style.display    = 'flex';
            wrap.style.alignItems = 'center';
        });
    }

    function setupInspectionTemplateList() {
        syncTemplateProxyButton();
        ensureTemplateListFilter();
        syncTemplateDotPositions();
    }

    function process() {
        syncProxyButton();
        ensureFilterBar();
        setColumnWidths();
        injectTaskAttributesHeader();
        applyCheckmarkStyle();
        injectDeleteBtnCSS();
        styleTaskFormFields();
        setupRowActions();
        setupTaskFormHeader();
        setupInspectionFormHeader();
        setupInspectionTemplateForm();
        setupInspectionTemplateList();
    }

    function schedule() {
        clearTimeout(_t);
        _t = setTimeout(process, 80);
    }

    /* Instant reposition on scroll — no debounce */
    window.addEventListener('scroll', function () {
        syncRowDotPositions();
        syncTemplateDotPositions();
    }, true);
    window.addEventListener('resize', schedule);

    /* ── Safe init ────────────────────────────────────────────── */
    function init() {
        if (document.body) {
            new MutationObserver(schedule).observe(document.body, {
                childList: true,
                subtree:   true,
            });
            setTimeout(process, 500);
        } else {
            document.addEventListener('DOMContentLoaded', function () {
                new MutationObserver(schedule).observe(document.body, {
                    childList: true,
                    subtree:   true,
                });
                setTimeout(process, 500);
            });
        }
    }

    init();
})();
