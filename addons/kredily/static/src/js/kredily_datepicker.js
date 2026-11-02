/* Kredily light date picker.
 * Chrome's native <input type="date"> popup renders as a black box inside the
 * Kredily shell, so for date inputs inside .knd2-home we suppress the native
 * popup and show this calendar instead. The chosen value is written back to the
 * input with real input/change events, so OWL t-model / t-on-change keep working. */
(function () {
    'use strict';
    if (window.__kdDatePickerInstalled) return;
    window.__kdDatePickerInstalled = true;

    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const pad = (n) => String(n).padStart(2, '0');
    const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
    const parse = (v) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || '');
        return m ? { y: +m[1], m: +m[2] - 1, d: +m[3] } : null;
    };

    let pop = null;
    let input = null;
    let view = null;

    function close() {
        if (pop) pop.remove();
        pop = input = view = null;
    }

    function setValue(v) {
        if (!input) return;
        const target = input;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(target, v);
        target.dispatchEvent(new Event('input', { bubbles: true }));
        target.dispatchEvent(new Event('change', { bubbles: true }));
        close();
    }

    function render() {
        if (!pop || !input) return;
        const sel = parse(input.value);
        const min = input.min || '';
        const max = input.max || '';
        const now = new Date();
        const todayIso = iso(now.getFullYear(), now.getMonth(), now.getDate());
        const first = new Date(view.y, view.m, 1).getDay();
        const days = new Date(view.y, view.m + 1, 0).getDate();
        let cells = '';
        for (let i = 0; i < first; i++) cells += '<span class="kd-dp-cell kd-dp-empty"></span>';
        for (let d = 1; d <= days; d++) {
            const v = iso(view.y, view.m, d);
            const off = (min && v < min) || (max && v > max);
            const cls = ['kd-dp-cell', 'kd-dp-day'];
            if (sel && sel.y === view.y && sel.m === view.m && sel.d === d) cls.push('kd-dp-sel');
            if (v === todayIso) cls.push('kd-dp-today');
            cells += `<button type="button" class="${cls.join(' ')}" data-v="${v}" ${off ? 'disabled' : ''}>${d}</button>`;
        }
        const years = [];
        for (let y = view.y - 60; y <= view.y + 20; y++) years.push(`<option value="${y}" ${y === view.y ? 'selected' : ''}>${y}</option>`);
        pop.innerHTML = `
            <div class="kd-dp-head">
                <button type="button" class="kd-dp-nav" data-nav="-1" aria-label="Previous month">&#8249;</button>
                <span class="kd-dp-title">
                    <select class="kd-dp-sel-m">${MONTHS.map((n, i) => `<option value="${i}" ${i === view.m ? 'selected' : ''}>${n}</option>`).join('')}</select>
                    <select class="kd-dp-sel-y">${years.join('')}</select>
                </span>
                <button type="button" class="kd-dp-nav" data-nav="1" aria-label="Next month">&#8250;</button>
            </div>
            <div class="kd-dp-grid">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((w) => `<span class="kd-dp-cell kd-dp-wd">${w}</span>`).join('')}${cells}</div>
            <div class="kd-dp-foot"><button type="button" class="kd-dp-link" data-act="clear">Clear</button><button type="button" class="kd-dp-link" data-act="today">Today</button></div>`;
    }

    function position() {
        const r = input.getBoundingClientRect();
        const w = pop.offsetWidth, h = pop.offsetHeight;
        const left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);
        let top = r.bottom + 6;
        if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
        pop.style.left = left + 'px';
        pop.style.top = top + 'px';
    }

    function open(el) {
        close();
        input = el;
        const cur = parse(el.value);
        const now = new Date();
        view = cur ? { y: cur.y, m: cur.m } : { y: now.getFullYear(), m: now.getMonth() };
        pop = document.createElement('div');
        pop.className = 'kd-dp';
        document.body.appendChild(pop);
        render();
        position();
        pop.addEventListener('mousedown', (e) => { if (!/SELECT|OPTION/.test(e.target.tagName)) e.preventDefault(); });
        pop.addEventListener('change', (e) => {
            if (e.target.classList.contains('kd-dp-sel-m')) view.m = +e.target.value;
            if (e.target.classList.contains('kd-dp-sel-y')) view.y = +e.target.value;
            render();
        });
        pop.addEventListener('click', (e) => {
            e.stopPropagation();
            const t = e.target.closest('button');
            if (!t || t.disabled) return;
            if (t.dataset.v) return setValue(t.dataset.v);
            if (t.dataset.nav) {
                view.m += +t.dataset.nav;
                if (view.m < 0) { view.m = 11; view.y--; }
                if (view.m > 11) { view.m = 0; view.y++; }
                return render();
            }
            if (t.dataset.act === 'clear') return setValue('');
            if (t.dataset.act === 'today') {
                const n = new Date();
                return setValue(iso(n.getFullYear(), n.getMonth(), n.getDate()));
            }
        });
    }

    const isManaged = (el) => el && el.tagName === 'INPUT' && el.type === 'date' && !el.disabled && !el.readOnly && el.closest('.knd2-home');

    // Capture phase so the native picker's default action is cancelled before it opens.
    document.addEventListener('click', (e) => {
        if (pop && !pop.contains(e.target) && e.target !== input) close();
        if (!isManaged(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        open(e.target);
    }, true);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && pop) { close(); return; }
        if (isManaged(e.target) && (e.key === 'Enter' || (e.altKey && e.key === 'ArrowDown') || e.key === 'F4')) {
            e.preventDefault();
            open(e.target);
        }
    }, true);
    window.addEventListener('resize', close);
    document.addEventListener('scroll', (e) => { if (pop && !pop.contains(e.target)) close(); }, true);
})();
