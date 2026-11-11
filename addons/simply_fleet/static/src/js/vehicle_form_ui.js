/** Simply Fleet – Control-panel button grouping
 *
 *  ALL form views:
 *    Injects icon + label into Settings and Save buttons (Odoo renders
 *    them icon-only).  A styled red proxy Discard is inserted inline
 *    after the status-indicator so all three sit together.
 *
 *  Vehicle form (form.vehicle_form_view):
 *    Same as above, but uses the native cancel button for Discard
 *    instead of the proxy (CSS un-hides and colours it).
 *
 *  Mobile (≤767 px): icon only, no label text.
 */
(function () {
    'use strict';

    const PROXY_ID = 'sf-global-discard-btn';
    const GEAR_SEL = '.o_cp_action_menus';
    let   debounce = null;

    /* Odoo 16 uses o_form_button_cancel; Odoo 17 OWL may use
       o_form_button_discard or place it directly under the indicator. */
    function findRealCancel() {
        return document.querySelector('.o_form_status_indicator_buttons .o_form_button_cancel')
            || document.querySelector('.o_form_status_indicator .o_form_button_cancel')
            || document.querySelector('.o_form_status_indicator_buttons .o_form_button_discard')
            || document.querySelector('.o_form_status_indicator .o_form_button_discard');
    }

    /* Container to insert proxy after — prefer inner wrapper, fall back to indicator */
    function findStatusContainer() {
        return document.querySelector('.o_form_status_indicator_buttons')
            || document.querySelector('.o_form_status_indicator');
    }

    /* Save button — same fallback pattern */
    function findSaveBtn() {
        return document.querySelector('.o_form_status_indicator_buttons .o_form_button_save')
            || document.querySelector('.o_form_status_indicator .o_form_button_save')
            || document.querySelector('.o_form_button_save');
    }

    const SAVE_SEL = '.o_form_status_indicator_buttons .o_form_button_save';

    function isVehicleForm() {
        return !!document.querySelector('form.vehicle_form_view');
    }

    /* ── clear stale inline margin-shifts from old script ─────── */
    function resetShifts() {
        const gear = document.querySelector(GEAR_SEL);
        if (gear) {
            gear.style.removeProperty('margin-left');
            gear.style.removeProperty('margin-right');
        }
        const save = document.querySelector('.o_form_button_save');
        if (save) save.style.removeProperty('margin-left');
    }

    function removeProxy() {
        const p = document.getElementById(PROXY_ID);
        if (p) p.remove();
    }

    /* ── inject icon + label into Settings and Save (ALL forms) ── */
    function labelSettingsAndSave() {
        const mobile = window.innerWidth <= 767;
        const mode   = mobile ? 'm' : 'd';

        /* Save — green: bookmark icon+text on desktop, icon-only on mobile */
        const save = findSaveBtn();
        if (save && save.dataset.sfMode !== mode) {
            save.dataset.sfMode = mode;
            save.innerHTML = mobile
                ? '<i class="fa fa-bookmark" style="font-size:16px;color:#fff;"></i>'
                : '<i class="fa fa-bookmark" style="font-size:13px;color:#fff;margin-right:6px;"></i>Save';
        }

        /* Settings — grey: gear icon+text on desktop, icon-only on mobile */
        const gear = document.querySelector(`${GEAR_SEL} .o_dropdown_toggler`)
                  || document.querySelector(`${GEAR_SEL} > button`)
                  || document.querySelector(`${GEAR_SEL} .dropdown > button`)
                  || document.querySelector(`${GEAR_SEL} button`);
        if (gear && gear.dataset.sfMode !== mode) {
            gear.dataset.sfMode = mode;
            gear.innerHTML = mobile
                ? '<i class="fa fa-cog" style="font-size:16px;color:#fff;"></i>'
                : '<i class="fa fa-cog" style="font-size:13px;color:#fff;margin-right:6px;"></i>Settings';
        }
    }

    /* ── inject icon + label into native Discard (vehicle form) ── */
    function labelNativeDiscard() {
        const mobile = window.innerWidth <= 767;
        const mode   = mobile ? 'm' : 'd';

        const discard = findRealCancel();
        if (discard && discard.dataset.sfMode !== mode) {
            discard.dataset.sfMode = mode;
            discard.innerHTML = mobile
                ? '<i class="fa fa-undo" style="font-size:16px;color:#fff;"></i>'
                : '<i class="fa fa-undo" style="font-size:13px;color:#fff;margin-right:4px;"></i>Discard';
        }
    }

    /* ── proxy Discard (non-vehicle forms) ─────────────────────── */
    function buildProxy() {
        const btn = document.createElement('button');
        btn.id   = PROXY_ID;
        btn.type = 'button';
        btn.setAttribute('title', 'Discard changes');

        btn.addEventListener('click', () => {
            const real = findRealCancel();
            if (real) real.dispatchEvent(
                new MouseEvent('click', { bubbles: true, cancelable: true })
            );
        });
        btn.addEventListener('mouseenter', () => {
            btn.style.background = '#c82333';
            btn.style.boxShadow  = '0 2px 8px rgba(220,53,69,.5)';
        });
        btn.addEventListener('mouseleave', () => {
            btn.style.background = '#dc3545';
            btn.style.boxShadow  = 'none';
        });
        btn.addEventListener('mousedown', () => {
            btn.style.transform  = 'scale(0.95)';
            btn.style.background = '#a71d2a';
        });
        btn.addEventListener('mouseup', () => {
            btn.style.transform  = 'scale(1)';
            btn.style.background = '#c82333';
        });

        return btn;
    }

    function styleProxy(btn) {
        const mobile = window.innerWidth <= 767;
        Object.assign(btn.style, {
            display:        'inline-flex',
            alignItems:     'center',
            justifyContent: mobile ? 'center' : 'flex-start',
            background:     '#dc3545',
            color:          '#fff',
            border:         'none',
            borderRadius:   '6px',
            padding:        mobile ? '7px 10px' : '6px 16px',
            fontSize:       mobile ? '0'        : '13px',
            fontWeight:     '600',
            cursor:         'pointer',
            marginLeft:     '0',
            lineHeight:     '1.5',
            minWidth:       mobile ? '36px' : '',
            whiteSpace:     'nowrap',
            boxShadow:      'none',
            transition:     'background 0.15s ease',
            flexShrink:     '0',
        });
        btn.innerHTML = mobile
            ? '<i class="fa fa-undo" style="font-size:16px;color:#fff;"></i>'
            : '<i class="fa fa-undo" style="font-size:13px;color:#fff;margin-right:6px;"></i>Discard';
    }

    /* ── shared: reset absolute positioning + make a flex row ───── */
    function makeFlexRow(el) {
        if (!el) return;
        el.style.setProperty('position',      'static',      'important');
        el.style.setProperty('display',        'inline-flex', 'important');
        el.style.setProperty('flex-direction', 'row',         'important');
        el.style.setProperty('align-items',    'center',      'important');
        el.style.setProperty('flex-wrap',      'nowrap',      'important');
        el.style.setProperty('gap',            '4px',         'important');
    }

    /* ── fix status-indicator positioning for ALL form views ────── */
    function alignButtonsInRow() {
        const statEl = document.querySelector('.o_form_status_indicator');
        const sibEl  = document.querySelector('.o_form_status_indicator_buttons');

        /* Only fix the status indicator elements.
           Do NOT walk up to parent containers — Odoo's own layout
           already keeps .o_control_panel_actions on the right side. */
        makeFlexRow(statEl);
        makeFlexRow(sibEl);
    }

    /* ── main sync ─────────────────────────────────────────────── */
    function syncProxy() {
        resetShifts();
        labelSettingsAndSave(); /* always — all forms */
        alignButtonsInRow();    /* always — fix row layout on all forms */

        if (isVehicleForm()) {
            removeProxy();
            labelNativeDiscard();
            return;
        }

        /* Other forms: inline proxy Discard after status-indicator */
        const real      = findRealCancel();
        const statusDiv = findStatusContainer();

        if (!real || !statusDiv) {
            removeProxy();
            return;
        }

        let proxy = document.getElementById(PROXY_ID);
        if (!proxy) proxy = buildProxy();
        styleProxy(proxy);

        /* Insert proxy right after the status container (or its buttons wrapper) */
        const anchor = findStatusContainer();
        if (anchor && proxy !== anchor.nextElementSibling) {
            anchor.after(proxy);
        }
    }

    function schedule() {
        clearTimeout(debounce);
        debounce = setTimeout(syncProxy, 50);
    }

    window.addEventListener('resize', schedule);

    function init() {
        const boot = () => {
            new MutationObserver(schedule).observe(document.body, {
                childList: true,
                subtree:   true,
            });
            setTimeout(syncProxy, 300);
        };
        document.body ? boot() : document.addEventListener('DOMContentLoaded', boot);
    }

    init();
})();

// Force uppercase on vehicle name input on every keystroke
(function () {
    function enforceUppercase(input) {
        input.addEventListener('input', function () {
            var pos = this.selectionStart;
            this.value = this.value.toUpperCase();
            this.setSelectionRange(pos, pos);
        });
    }

    function applyToNameFields() {
        document.querySelectorAll(
            '.sf-form-field input[placeholder="Vehicle Name"], .o_field_widget[name="name"] input'
        ).forEach(function (input) {
            if (!input.dataset.sfUppercase) {
                input.dataset.sfUppercase = '1';
                enforceUppercase(input);
            }
        });
    }

    function init() {
        if (document.body) {
            new MutationObserver(applyToNameFields).observe(document.body, {
                childList: true,
                subtree: true,
            });
            applyToNameFields();
        } else {
            document.addEventListener('DOMContentLoaded', function () {
                new MutationObserver(applyToNameFields).observe(document.body, {
                    childList: true,
                    subtree: true,
                });
                applyToNameFields();
            });
        }
    }

    init();
})();
