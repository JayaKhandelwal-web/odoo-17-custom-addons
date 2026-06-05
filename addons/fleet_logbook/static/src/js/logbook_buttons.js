/* Fleet Logbook – move Settings next to Save/Discard so there is no gap.
 *
 * In Odoo 17 the CogMenu (Settings) lives inside .o_breadcrumb while
 * FormStatusIndicator (Save/Discard) is a SIBLING of .o_breadcrumb.
 * The breadcrumb title text sits between them, creating a large visual gap.
 *
 * Fix: move .o_cp_action_menus out of the breadcrumb and insert it
 * immediately before .o_form_status_indicator so all three buttons
 * sit in one tight inline group.
 */
(function () {
    'use strict';

    let debounce = null;

    function isFleetLogbookForm() {
        return !!(
            document.querySelector('[model="fleet.logbook.entry"]') ||
            window.location.href.includes('model=fleet.logbook.entry')
        );
    }

    function fixLayout() {
        if (!isFleetLogbookForm()) return;

        const statusIndicator = document.querySelector('.o_form_status_indicator');
        const cogMenu         = document.querySelector('.o_cp_action_menus');

        if (!statusIndicator || !cogMenu) return;

        // Already moved – nothing to do.
        if (cogMenu.previousElementSibling === null &&
            cogMenu.nextElementSibling === statusIndicator) return;

        // Force status indicator into normal flow.
        statusIndicator.style.setProperty('position',      'static',      'important');
        statusIndicator.style.setProperty('display',       'inline-flex', 'important');
        statusIndicator.style.setProperty('flex-direction','row',         'important');
        statusIndicator.style.setProperty('align-items',  'center',      'important');
        statusIndicator.style.setProperty('flex-wrap',    'nowrap',      'important');
        statusIndicator.style.setProperty('gap',          '4px',         'important');
        statusIndicator.style.setProperty('margin',       '0',           'important');

        const indicatorButtons = statusIndicator.querySelector('.o_form_status_indicator_buttons');
        if (indicatorButtons) {
            indicatorButtons.style.setProperty('position',      'static',      'important');
            indicatorButtons.style.setProperty('display',       'inline-flex', 'important');
            indicatorButtons.style.setProperty('flex-direction','row',         'important');
            indicatorButtons.style.setProperty('align-items',  'center',      'important');
            indicatorButtons.style.setProperty('gap',          '4px',         'important');
            indicatorButtons.style.setProperty('margin',       '0',           'important');
        }

        // Move cogMenu to sit immediately before the status indicator.
        // This puts [Settings][Save][Discard] in a tight group.
        const parent = statusIndicator.parentNode;
        if (parent && cogMenu.parentNode !== parent) {
            parent.insertBefore(cogMenu, statusIndicator);
        }

        // Tighten the gap between cogMenu and statusIndicator.
        cogMenu.style.setProperty('margin',  '0',      'important');
        cogMenu.style.setProperty('padding', '0',      'important');

        // Wrap all three in a shared flex group if not already done.
        if (!document.getElementById('fl-btn-group')) {
            const group = document.createElement('div');
            group.id = 'fl-btn-group';
            Object.assign(group.style, {
                display:       'inline-flex',
                alignItems:    'center',
                gap:           '4px',
                flexShrink:    '0',
                flexWrap:      'nowrap',
            });
            parent.insertBefore(group, cogMenu);
            group.appendChild(cogMenu);
            group.appendChild(statusIndicator);
        }
    }

    function schedule() {
        clearTimeout(debounce);
        debounce = setTimeout(fixLayout, 80);
    }

    function init() {
        const boot = () => {
            new MutationObserver(schedule).observe(document.body, {
                childList: true,
                subtree:   true,
            });
            setTimeout(fixLayout, 400);
        };
        document.body ? boot() : document.addEventListener('DOMContentLoaded', boot);
    }

    init();
})();
