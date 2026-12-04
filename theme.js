// Theme system: reads localStorage.theme ('light'/'dark'), falls back to the
// OS preference. The inline head snippet in each HTML page applies the same
// logic before first paint; this file provides the toggle wiring.
(function () {
    'use strict';

    var STORAGE_KEY = 'theme';

    function getPreferred() {
        var stored = null;
        try {
            stored = localStorage.getItem(STORAGE_KEY);
        } catch (e) {
            // localStorage unavailable (private mode etc.) — fall through
        }
        if (stored === 'light' || stored === 'dark') {
            return stored;
        }
        return window.matchMedia &&
            window.matchMedia('(prefers-color-scheme: light)').matches
            ? 'light'
            : 'dark';
    }

    function apply(theme) {
        document.documentElement.dataset.theme = theme;
        var toggle = document.querySelector('.theme-toggle');
        if (toggle) {
            toggle.setAttribute(
                'aria-pressed',
                theme === 'light' ? 'true' : 'false'
            );
        }
    }

    function init() {
        apply(getPreferred());

        var toggle = document.querySelector('.theme-toggle');
        if (!toggle) {
            return;
        }
        toggle.addEventListener('click', function () {
            var next =
                document.documentElement.dataset.theme === 'light'
                    ? 'dark'
                    : 'light';
            try {
                localStorage.setItem(STORAGE_KEY, next);
            } catch (e) {
                // Persistence unavailable — theme still applies for this visit
            }
            apply(next);
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();