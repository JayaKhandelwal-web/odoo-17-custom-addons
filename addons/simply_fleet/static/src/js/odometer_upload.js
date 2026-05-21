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

// Task photo — Odoo 17 client action receives line_id directly from Python
import { registry } from "@web/core/registry";

// Capture the last-clicked task photo button so the action handler can update it
let _lastTaskPhotoBtn = null;
document.addEventListener("click", function (ev) {
    const btn = ev.target.closest(".o_task_photo_upload_btn");
    if (btn) _lastTaskPhotoBtn = btn;
}, true);

registry.category("actions").add("simply_fleet_task_photo_upload", async (env, action) => {
    const capturedBtn = _lastTaskPhotoBtn;
    _lastTaskPhotoBtn = null;
    const lineId = action.params && action.params.line_id;
    if (!lineId) return;

    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = true;
    input.style.cssText = "position:fixed;top:-9999px;left:-9999px;";
    document.body.appendChild(input);

    input.addEventListener("change", async function () {
        const files = Array.from(input.files);
        document.body.removeChild(input);
        if (!files.length) return;

        for (const file of files) {
            const fd = new FormData();
            fd.append("ufile", file, file.name);
            fd.append("model", "simply.fleet.vehicle.service.line");
            fd.append("id", lineId);
            fd.append("csrf_token", odoo.csrf_token);

            const r = await fetch("/web/binary/upload_attachment", { method: "POST", body: fd });
            const res = await r.json();
            const attachId = Array.isArray(res) ? res[0].id : res.id;
            if (!attachId) continue;

            await fetch("/web/dataset/call_kw", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    jsonrpc: "2.0", method: "call", id: 1,
                    params: {
                        model: "simply.fleet.vehicle.service.line",
                        method: "write",
                        args: [[lineId], { photo_ids: [[4, attachId]] }],
                        kwargs: {},
                    },
                }),
            });
        }

        // Swap red → green button in-place, no reload needed
        if (capturedBtn) {
            const row = capturedBtn.closest("tr");
            capturedBtn.style.display = "none";
            if (row) {
                const greenBtn = row.querySelector(".btn-success");
                if (greenBtn) {
                    greenBtn.style.removeProperty("display");
                    greenBtn.classList.remove("d-none");
                }
            }
        }
    }, { once: true });

    input.click();
});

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
