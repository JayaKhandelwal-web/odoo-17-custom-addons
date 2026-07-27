/**
 * Simply Fleet — Inspection Tasks Kebab (⋮) Row Action Menu
 *
 * Injects a 3-dot action button on every row of the Inspection Tasks
 * list view (.o_sf_inspection_tasks_tree). Clicking the button shows a
 * small dropdown with "Edit" and "Delete" options, matching Simply Fleet.
 */

(function () {
    'use strict';

    var _debounceTimer = null;

    /* ────────────────────────────────────────────────────────────
       Main entry point — called after every DOM mutation
    ──────────────────────────────────────────────────────────── */
    function run() {
        var tree = document.querySelector('.o_sf_inspection_tasks_tree');
        if (!tree) return;

        ensureHeaderCell(tree);
        injectRowMenus(tree);
    }

    /* ────────────────────────────────────────────────────────────
       Add an empty <th> to the header row for the kebab column
    ──────────────────────────────────────────────────────────── */
    function ensureHeaderCell(tree) {
        var headerRow = tree.querySelector('thead tr');
        if (!headerRow) return;
        if (headerRow.querySelector('.o_sf_kebab_th')) return; // already done

        var th = document.createElement('th');
        th.className = 'o_sf_kebab_th';
        headerRow.appendChild(th);
    }

    /* ────────────────────────────────────────────────────────────
       Inject the ⋮ button + dropdown on each un-processed row
    ──────────────────────────────────────────────────────────── */
    function injectRowMenus(tree) {
        var rows = tree.querySelectorAll('tbody tr.o_data_row:not([data-sf-km])');

        rows.forEach(function (row) {
            row.setAttribute('data-sf-km', '1');

            var recordId = row.getAttribute('data-id');
            if (!recordId) return;

            /* ── Build the cell ── */
            var td = document.createElement('td');
            td.className = 'o_sf_kebab_cell';
            td.innerHTML =
                '<div class="o_sf_km_wrap">' +
                    '<button class="o_sf_km_btn" type="button" title="Actions">&#8942;</button>' +
                    '<div class="o_sf_km_drop">' +
                        '<button class="o_sf_km_item o_sf_km_edit" type="button">Edit</button>' +
                        '<button class="o_sf_km_item o_sf_km_del"  type="button">Delete</button>' +
                    '</div>' +
                '</div>';

            row.appendChild(td);

            var btn  = td.querySelector('.o_sf_km_btn');
            var drop = td.querySelector('.o_sf_km_drop');

            /* ── Toggle dropdown on ⋮ click ── */
            btn.addEventListener('click', function (e) {
                e.stopPropagation();
                e.preventDefault();
                var isOpen = drop.classList.contains('o_sf_km_open');
                closeAll();
                if (!isOpen) {
                    drop.classList.add('o_sf_km_open');
                    /* Flip upward when there isn't enough room below —
                       it always opened downward before, which cut it off
                       or overlapped the row(s) beneath it near the
                       bottom of the list. */
                    var btnRect = btn.getBoundingClientRect();
                    var spaceBelow = window.innerHeight - btnRect.bottom;
                    drop.classList.toggle('o_sf_km_drop_up', spaceBelow < 100);
                }
            });

            /* ── Edit: open the record's form view ── */
            td.querySelector('.o_sf_km_edit').addEventListener('click', function (e) {
                e.stopPropagation();
                closeAll();
                // Click the first data cell — Odoo's built-in handler opens the form
                var firstCell = row.querySelector('td.o_data_cell');
                if (firstCell) {
                    firstCell.click();
                } else {
                    row.click();
                }
            });

            /* ── Delete: RPC unlink then remove row from DOM ── */
            td.querySelector('.o_sf_km_del').addEventListener('click', function (e) {
                e.stopPropagation();
                closeAll();

                if (!window.confirm('Are you sure you want to delete this inspection task?')) return;

                fetch('/web/dataset/call_kw', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                    body: JSON.stringify({
                        jsonrpc: '2.0',
                        id: Date.now(),
                        method: 'call',
                        params: {
                            model: 'simply.fleet.inspection.task',
                            method: 'unlink',
                            args: [[parseInt(recordId, 10)]],
                            kwargs: { context: {} }
                        }
                    })
                })
                .then(function (r) { return r.json(); })
                .then(function (res) {
                    if (res.result) {
                        row.remove();
                    } else {
                        var msg = 'Delete failed.';
                        if (res.error && res.error.data && res.error.data.message) {
                            msg = res.error.data.message;
                        }
                        alert(msg);
                    }
                })
                .catch(function (err) {
                    console.error('[SimplyFleet] Delete error:', err);
                });
            });
        });
    }

    /* ────────────────────────────────────────────────────────────
       Close all open dropdown menus (optionally skip one)
    ──────────────────────────────────────────────────────────── */
    function closeAll(except) {
        document.querySelectorAll('.o_sf_km_drop.o_sf_km_open').forEach(function (d) {
            if (d !== except) d.classList.remove('o_sf_km_open');
        });
    }

    /* Close on outside click or Escape */
    document.addEventListener('click', function () { closeAll(); });
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') closeAll();
    });

    /* ────────────────────────────────────────────────────────────
       MutationObserver — re-run whenever Odoo re-renders the list
    ──────────────────────────────────────────────────────────── */
    new MutationObserver(function () {
        clearTimeout(_debounceTimer);
        _debounceTimer = setTimeout(run, 150);
    }).observe(document.body, { childList: true, subtree: true });

    /* Initial run after page load */
    setTimeout(run, 400);
})();
