/* PandoraStudio site: mobile menu closes after a link is chosen or Escape is pressed. */
(function () {
    'use strict';
    var toggle = document.getElementById('nav-t');
    if (!toggle) return;
    document.querySelectorAll('.nav-links a').forEach(function (link) {
        link.addEventListener('click', function () { toggle.checked = false; });
    });
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') toggle.checked = false;
    });
})();
