/* Marks <html> with "kd-native" while Odoo's own list/form views show a Kredily model
 * (the URL hash carries model=kredily.xxx). kredily_native.css restyles only under that class. */
(function () {
    var root = document.documentElement;
    function sync() {
        var hash = decodeURIComponent(window.location.hash || '');
        var onKredily = /(^|[#&?])model=kredily[._]/.test(hash);
        if (onKredily !== root.classList.contains('kd-native')) {
            root.classList.toggle('kd-native', onKredily);
        }
    }
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    sync();
    // Odoo can swap the action without changing the hash, so re-check now and then.
    window.setInterval(sync, 500);
})();
