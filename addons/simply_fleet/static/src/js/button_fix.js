/* Simply Fleet - Desktop Button Styling Fix */
/* Make Save and Settings buttons identical to Discard button styling */

odoo.define('simply_fleet.button_fix', function (require) {
    'use strict';

    var core = require('web.core');
    var _t = core._t;

    // Function to fix button styling
    function fixButtonStyles() {
        // Apply on both desktop and mobile

        // Find all buttons in form views
        var buttons = document.querySelectorAll(
            '.o_form_button_save, ' +
            '.o_form_button_discard, ' +
            '.o_form_button_cancel, ' +
            '.o_cp_action_menus button, ' +
            '#sf-global-discard-btn, ' +
            'button.btn'
        );

        buttons.forEach(function(btn) {
            var btnText = btn.textContent.trim().toLowerCase();
            var isInFormButtons = btn.closest('.o_form_buttons_edit') ||
                                  btn.closest('.o_cp_action_menus') ||
                                  btn.classList.contains('o_form_button_save') ||
                                  btn.classList.contains('o_form_button_discard');

            if (!isInFormButtons) return;

            // IDENTICAL styling for ALL buttons - FIXED width and height
            btn.style.setProperty('width', '90px', 'important');
            btn.style.setProperty('min-width', '90px', 'important');
            btn.style.setProperty('max-width', '90px', 'important');
            btn.style.setProperty('height', '30px', 'important');
            btn.style.setProperty('min-height', '30px', 'important');
            btn.style.setProperty('max-height', '30px', 'important');
            btn.style.setProperty('padding', '0', 'important');
            btn.style.setProperty('font-size', '11px', 'important');
            btn.style.setProperty('line-height', '1', 'important');
            btn.style.setProperty('border-radius', '4px', 'important');
            btn.style.setProperty('display', 'inline-flex', 'important');
            btn.style.setProperty('align-items', 'center', 'important');
            btn.style.setProperty('justify-content', 'center', 'important');
            btn.style.setProperty('gap', '4px', 'important');
            btn.style.setProperty('white-space', 'nowrap', 'important');
            btn.style.setProperty('flex-shrink', '0', 'important');
            btn.style.setProperty('border', 'none', 'important');
            btn.style.setProperty('cursor', 'pointer', 'important');
            btn.style.setProperty('font-weight', '600', 'important');
            btn.style.setProperty('box-shadow', 'none', 'important');
            btn.style.setProperty('margin', '0 4px 0 0', 'important');
            btn.style.setProperty('box-sizing', 'border-box', 'important');
            btn.style.setProperty('overflow', 'hidden', 'important');
            btn.style.setProperty('text-overflow', 'ellipsis', 'important');
            btn.style.setProperty('transition', 'background-color 0.15s ease', 'important');

            // Color buttons based on type - IDENTICAL size, different colors only
            if (btnText.includes('save') || btn.classList.contains('o_form_button_save')) {
                // Save button - GREEN
                btn.style.backgroundColor = '#27ae60';
                btn.style.color = 'white';
            }
            else if (btnText.includes('discard') || btnText.includes('cancel') || btn.id === 'sf-global-discard-btn') {
                // Discard button - RED
                btn.style.backgroundColor = '#e74c3c';
                btn.style.color = 'white';
            }
            else if (btnText.includes('setting') || btn.classList.contains('o_cp_action_menus')) {
                // Settings button - GRAY
                btn.style.backgroundColor = '#6c757d';
                btn.style.color = 'white';
            }
            else {
                // Default styling
                btn.style.backgroundColor = '#6c757d';
                btn.style.color = 'white';
            }

            // Add hover effects (once per element — avoid piling up duplicate listeners on re-run)
            if (!btn.dataset.sfHoverBound) {
                btn.dataset.sfHoverBound = '1';
                btn.addEventListener('mouseenter', function() {
                    var t = btn.textContent.trim().toLowerCase();
                    if (t.includes('save')) {
                        btn.style.backgroundColor = '#219a52';
                    } else if (t.includes('discard') || t.includes('cancel')) {
                        btn.style.backgroundColor = '#c82333';
                    } else {
                        btn.style.backgroundColor = '#5a6268';
                    }
                });

                btn.addEventListener('mouseleave', function() {
                    var t = btn.textContent.trim().toLowerCase();
                    if (t.includes('save')) {
                        btn.style.backgroundColor = '#27ae60';
                    } else if (t.includes('discard') || t.includes('cancel')) {
                        btn.style.backgroundColor = '#e74c3c';
                    } else {
                        btn.style.backgroundColor = '#6c757d';
                    }
                });
            }

            // Fix icons inside buttons
            var icons = btn.querySelectorAll('i, .fa, [class*="icon"]');
            icons.forEach(function(icon) {
                icon.style.setProperty('font-size', '10px', 'important');
                icon.style.setProperty('line-height', '1', 'important');
                icon.style.setProperty('margin', '0', 'important');
                icon.style.setProperty('padding', '0', 'important');
            });

            // Fix text spans inside buttons
            var spans = btn.querySelectorAll('span');
            spans.forEach(function(span) {
                span.style.setProperty('font-size', '11px', 'important');
                span.style.setProperty('line-height', '1', 'important');
                span.style.setProperty('margin', '0', 'important');
                span.style.setProperty('padding', '0', 'important');
            });
        });

        // Fix button containers
        var containers = document.querySelectorAll(
            '.o_form_buttons_edit, ' +
            '.o_form_status_indicator, ' +
            '.o_form_status_indicator_buttons, ' +
            '.o_control_panel_actions, ' +
            '.o_cp_action_menus'
        );

        containers.forEach(function(container) {
            container.style.display = 'inline-flex';
            container.style.gap = '8px';
            container.style.alignItems = 'center';
            container.style.flexWrap = 'nowrap';
            container.style.padding = '0';
        });
    }

    // Run on document ready
    $(document).ready(function() {
        setTimeout(fixButtonStyles, 200);
    });

    // Re-apply on form load/render
    core.bus.on('web_client:view_rendered', function() {
        setTimeout(fixButtonStyles, 150);
    });

    // Re-apply on form update
    if (core.bus) {
        core.bus.on('do_reload', function() {
            setTimeout(fixButtonStyles, 150);
        });
    }

    // Watch for DOM changes and re-apply (debounced — a single call handles a whole burst of mutations)
    var fixTimer = null;
    function scheduleFix() {
        clearTimeout(fixTimer);
        fixTimer = setTimeout(function() {
            // Disconnect while we mutate styles/classes ourselves, so we don't
            // re-trigger this same observer in an infinite feedback loop.
            observer.disconnect();
            fixButtonStyles();
            observer.observe(document.body, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['class', 'style']
            });
        }, 100);
    }

    var observer = new MutationObserver(scheduleFix);

    observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style']
    });

    // Initial fix on script load
    setTimeout(fixButtonStyles, 500);
});

