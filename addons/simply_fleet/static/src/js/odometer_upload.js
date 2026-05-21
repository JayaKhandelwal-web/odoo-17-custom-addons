/** @odoo-module **/

// Odometer red button → open file picker directly
document.addEventListener('click', function(ev) {
    var btn = ev.target.closest('.o_odometer_photo_btn');
    if (!btn) return;
    ev.preventDefault();
    ev.stopPropagation();
    var row = btn.closest('.odometer-upload-row');
    if (!row) return;
    var upload = row.querySelector('.o_odometer_upload');
    if (!upload) return;
    var input = upload.querySelector('input[type="file"]');
    if (input) input.click();
}, true);

// Task photo red button — seamless like odometer:
// Use MutationObserver to hide the wizard dialog THE INSTANT it enters the DOM
// (before browser paints), so user only ever sees the file picker.
document.addEventListener('click', function(ev) {
    var btn = ev.target.closest('.o_task_photo_upload_btn');
    if (!btn) return;

    // Watch for the dialog node to be inserted and hide it immediately
    var dialogHidden = false;
    var hideObserver = new MutationObserver(function(mutations) {
        mutations.forEach(function(m) {
            m.addedNodes.forEach(function(node) {
                if (node.nodeType !== 1) return;
                // Hide dialog node itself
                var toHide = [];
                if (node.classList && node.classList.contains('o_dialog')) {
                    toHide.push(node);
                }
                if (node.querySelectorAll) {
                    node.querySelectorAll('.o_dialog').forEach(function(d) { toHide.push(d); });
                }
                toHide.forEach(function(d) {
                    d.style.setProperty('opacity', '0', 'important');
                    d.style.setProperty('pointer-events', 'none', 'important');
                    dialogHidden = true;
                });
                // Hide backdrop
                if (node.classList && (
                    node.classList.contains('o_overlay_backdrop') ||
                    node.classList.contains('modal-backdrop')
                )) {
                    node.style.setProperty('opacity', '0', 'important');
                    node.style.setProperty('pointer-events', 'none', 'important');
                }
            });
        });
    });
    hideObserver.observe(document.body, { childList: true, subtree: true });

    // Poll for the file input inside the (now-invisible) dialog
    var attempts = 0;
    var pollForInput = setInterval(function() {
        attempts++;
        var dialog = document.querySelector('.o_dialog');
        var input = dialog
            ? dialog.querySelector('.o_field_many2many_binary input[type="file"]')
            : null;

        if (input) {
            clearInterval(pollForInput);
            hideObserver.disconnect();

            // After file selected, wait for upload then auto-save
            input.addEventListener('change', function() {
                var uploadAttempts = 0;
                var pollForUpload = setInterval(function() {
                    uploadAttempts++;
                    var d = document.querySelector('.o_dialog');
                    var uploaded = d ? d.querySelector(
                        '.o_field_many2many_binary .o_attachment, ' +
                        '.o_field_many2many_binary .o_attachments li, ' +
                        '.o_field_many2many_binary a[href]'
                    ) : null;
                    if (uploaded) {
                        clearInterval(pollForUpload);
                        var doneBtn = d ? d.querySelector('footer button[name="action_done"]') : null;
                        if (doneBtn) doneBtn.click();
                    } else if (uploadAttempts >= 60) {
                        clearInterval(pollForUpload);
                    }
                }, 200);
            }, { once: true });

            input.click();

        } else if (attempts >= 40) {
            clearInterval(pollForInput);
            hideObserver.disconnect();
        }
    }, 100);
}, true);

// ── Slider: keyboard arrow keys ──────────────────────────────────────────────
document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
    var dialog = document.querySelector('.o_dialog');
    if (!dialog) return;
    var prevBtn = dialog.querySelector('.o_slider_prev_btn');
    var nextBtn = dialog.querySelector('.o_slider_next_btn');
    if (!prevBtn && !nextBtn) return; // not the slider dialog
    ev.preventDefault();
    if (ev.key === 'ArrowLeft' && prevBtn) {
        prevBtn.style.setProperty('pointer-events', 'auto');
        prevBtn.click();
    } else if (ev.key === 'ArrowRight' && nextBtn) {
        nextBtn.style.setProperty('pointer-events', 'auto');
        nextBtn.click();
    }
});

// ── Slider: touch swipe gestures ─────────────────────────────────────────────
var _swipeStartX = 0;
var _swipeStartY = 0;

document.addEventListener('touchstart', function (ev) {
    _swipeStartX = ev.touches[0].clientX;
    _swipeStartY = ev.touches[0].clientY;
}, { passive: true });

document.addEventListener('touchend', function (ev) {
    var dialog = document.querySelector('.o_dialog');
    if (!dialog) return;
    var prevBtn = dialog.querySelector('.o_slider_prev_btn');
    var nextBtn = dialog.querySelector('.o_slider_next_btn');
    if (!prevBtn && !nextBtn) return; // not the slider dialog

    var dx = ev.changedTouches[0].clientX - _swipeStartX;
    var dy = ev.changedTouches[0].clientY - _swipeStartY;

    // Need a horizontal swipe of at least 50 px and more horizontal than vertical
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy)) return;

    if (dx < 0 && nextBtn) {          // swipe left → next
        nextBtn.style.setProperty('pointer-events', 'auto');
        nextBtn.click();
    } else if (dx > 0 && prevBtn) {   // swipe right → prev
        prevBtn.style.setProperty('pointer-events', 'auto');
        prevBtn.click();
    }
}, { passive: true });
