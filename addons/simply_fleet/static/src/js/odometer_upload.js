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

// Task photo red button — direct file input trigger (same approach as odometer)
document.addEventListener('click', function(ev) {
    var btn = ev.target.closest('.o_task_photo_upload_btn');
    if (!btn) return;
    ev.preventDefault();
    ev.stopPropagation();
    var row = btn.closest('tr');
    if (!row) return;
    var upload = row.querySelector('.o_task_photo_upload');
    if (!upload) return;
    var input = upload.querySelector('input[type="file"]');
    if (input) input.click();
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
