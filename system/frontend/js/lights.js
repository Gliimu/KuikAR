/* lights.js — one Day/Night choice for the whole of KuikAR.
   Loaded as a plain script in a page's <head>, before its stylesheet, because a module is deferred
   and a deferred answer is a white page first and a dark page a moment later.

   A device's own storage cannot carry the choice: localStorage belongs to one origin, so the switch
   thrown on shop.kuikar.com is invisible on account.kuikar.com and on kuikar.com. A cookie written on
   .kuikar.com is what crosses, and the account's saved preference is what crosses to the next device.
   The order is therefore: the cookie a sister host just wrote, then this device's own record, then the
   operating system's wish. */
(function () {
    var COOKIE = 'kuikar_theme';
    var SHARED = 'kuikar-theme';
    // The keys each product wrote before one choice existed. Only one of them can ever be present on an
    // origin, so trying them in order costs nothing and keeps a visitor's existing choice.
    var LEGACY = ['market-theme', 'jobs-theme', 'account-theme', 'landing-theme', 'ads-theme',
        'shorten-theme', 'pay-theme', 'blog-theme', 'darkMode'];
    var YEAR = 31536000;

    function cookie(name) {
        var found = ('; ' + document.cookie).split('; ' + name + '=');
        return found.length > 1 ? found.pop().split(';')[0] : '';
    }

    function read(key) {
        try { return localStorage.getItem(key) || ''; } catch (e) { return ''; }
    }

    function write(key, value) {
        try { localStorage.setItem(key, value); } catch (e) { /* private mode: the cookie still carries it */ }
    }

    function tidy(value) {
        return value === 'dark' || value === 'night' ? 'dark'
            : value === 'light' || value === 'day' ? 'light' : '';
    }

    // A cookie for .kuikar.com can only be written by a page on kuikar.com or one of its subdomains;
    // on a laptop the preview answers on an address of its own, and the site cookie would be refused.
    function siteWide() {
        return /(^|\.)kuikar\.com$/i.test(location.hostname) ? '; domain=.kuikar.com' : '';
    }

    // The terminal's own switch was there first and stores the words 'true'/'false', so it is
    // read and written in its own language rather than left behind as a stale value.
    function legacy(key) {
        if (key !== 'darkMode') return tidy(read(key));
        var old = read('darkMode');
        return old === 'true' ? 'dark' : old === 'false' ? 'light' : '';
    }

    function saved() {
        var fromCookie = tidy(cookie(COOKIE));
        if (fromCookie) return fromCookie;
        var local = tidy(read(SHARED));
        if (local) return local;
        for (var i = 0; i < LEGACY.length; i++) {
            var choice = legacy(LEGACY[i]);
            if (choice) return choice;
        }
        return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }

    function apply(value) {
        document.documentElement.dataset.theme = value;
        return value;
    }

    var current = apply(saved());

    window.KuikarLights = {
        get: function () { return document.documentElement.dataset.theme || current; },
        // The value the member chose, written everywhere it can be read back: this device, the sister
        // hosts on the same site, and — through pushAccountPrefs in the caller — the account itself.
        set: function (wanted) {
            var value = tidy(wanted) || 'light';
            write(SHARED, value);
            for (var i = 0; i < LEGACY.length; i++) {
                if (LEGACY[i] === 'darkMode') {
                    if (read('darkMode')) write('darkMode', value === 'dark' ? 'true' : 'false');
                } else if (read(LEGACY[i])) write(LEGACY[i], value);
            }
            document.cookie = COOKIE + '=' + value + '; path=/' + siteWide()
                + '; max-age=' + YEAR + '; SameSite=Lax';
            return apply(value);
        },
        // Called when the account's own saved preference arrives, which is the only answer that travels
        // to a browser that has never held this cookie. A device that has chosen in this session keeps
        // that choice: the account was written from it, and an older read must not undo a newer click.
        sync: function (wanted) {
            var value = tidy(wanted);
            if (!value || read(SHARED) || cookie(COOKIE)) return this.get();
            return this.set(value);
        }
    };
})();
