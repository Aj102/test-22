/* Fast tab navigation for every page of the CFSI Student Portfolio.
   Add <script src="transition.js"></script> inside <head> of each page.

   - Navigation is never delayed: links go where they point the moment they
     are clicked (the old version waited 350 ms before leaving).
   - Anticipation: a page is prefetched as soon as you hover or keyboard-focus
     its link, and the main tabs (Welcome, My Projects, Community, About,
     Log in) are prefetched once the current page is idle.
   - Chrome/Edge 126+: the cross-document View Transitions API cross-fades
     180 ms between pages, so switching tabs feels like one continuous page.
     Other browsers simply navigate instantly. */
(function () {
    var FADE = 180; // ms, cross-fade between pages

    var reduced = window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    var css = document.createElement('style');
    css.textContent =
        '@view-transition{navigation:auto}' +
        '::view-transition-old(root),::view-transition-new(root)' +
        '{animation-duration:' + (reduced ? '0ms' : FADE + 'ms') + '}';
    document.head.appendChild(css);

    var MAIN_PAGES = [
        'Welcome.html', 'projects.html', 'Community.html',
        'about.html', 'login.html', 'index.html'
    ];

    var seen = Object.create(null);
    var canPrefetch = location.protocol === 'http:' || location.protocol === 'https:';

    function prefetch(href) {
        if (!canPrefetch || !href || seen[href]) return;
        seen[href] = true;
        var link = document.createElement('link');
        link.rel = 'prefetch';
        link.href = href;
        document.head.appendChild(link);
    }

    function internalUrl(anchor) {
        if (!anchor || !anchor.href) return null;
        var raw = anchor.getAttribute('href') || '';
        if (/^(mailto:|tel:|javascript:)/i.test(raw) || raw.charAt(0) === '#') return null;
        if (anchor.hasAttribute('download')) return null;
        if (anchor.target && anchor.target !== '_self') return null;

        var url;
        try {
            url = new URL(anchor.href, location.href);
        } catch (err) {
            return null;
        }
        if (url.origin !== location.origin) return null;
        if (url.pathname === location.pathname && url.search === location.search) return null;

        url.hash = '';
        return url.href;
    }

    function onIntent(event) {
        var target = event.target;
        var anchor = target && target.closest ? target.closest('a[href]') : null;
        prefetch(internalUrl(anchor));
    }

    document.addEventListener('pointerover', onIntent, { capture: true, passive: true });
    document.addEventListener('focusin', onIntent, { capture: true, passive: true });

    function prefetchMainTabs() {
        var wanted = MAIN_PAGES.map(function (page) {
            return new URL(page, location.href).href;
        });

        var links = document.querySelectorAll('a[href]');
        for (var i = 0; i < links.length; i++) {
            var href = internalUrl(links[i]);
            if (href && wanted.indexOf(href) !== -1) prefetch(href);
        }
    }

    function idle(callback) {
        if (window.requestIdleCallback) {
            window.requestIdleCallback(callback, { timeout: 2000 });
        } else {
            setTimeout(callback, 1200);
        }
    }

    if (document.readyState === 'complete') {
        idle(prefetchMainTabs);
    } else {
        window.addEventListener('load', function () { idle(prefetchMainTabs); });
    }
})();
