/* PandoraStudio site: language switch (Indonesian default, English) and the mobile menu.
   Every text comes twice, <span lang="id"> and <span lang="en">; site.css hides the one that does not
   match <html lang>. The choice is remembered on this device. */
(function () {
    'use strict';
    var KEY = 'pandora.site.lang';
    var html = document.documentElement;
    var titleId = document.title;

    function saved() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
    function setLang(lang, remember) {
        lang = lang === 'en' ? 'en' : 'id';
        html.lang = lang;
        var en = document.body && document.body.getAttribute('data-title-en');
        document.title = lang === 'en' && en ? en : titleId;
        document.querySelectorAll('[data-set-lang]').forEach(function (b) {
            b.setAttribute('aria-pressed', b.getAttribute('data-set-lang') === lang ? 'true' : 'false');
        });
        if (remember) { try { localStorage.setItem(KEY, lang); } catch (e) { /* private mode */ } }
        document.dispatchEvent(new CustomEvent('site:lang', { detail: lang }));
    }
    setLang(saved() || 'id', false);
    document.querySelectorAll('[data-set-lang]').forEach(function (b) {
        b.addEventListener('click', function () { setLang(b.getAttribute('data-set-lang'), true); });
    });

    var toggle = document.getElementById('nav-t');
    if (!toggle) return;
    document.querySelectorAll('.nav-links a').forEach(function (link) {
        link.addEventListener('click', function () { toggle.checked = false; });
    });
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') toggle.checked = false;
    });
})();
