(function () {
  try {
    var saved = localStorage.getItem('mindsparks_theme');
    var valid = ['violet-rose', 'monochrome', 'white-orange', 'ascii'];
    var theme = valid.indexOf(saved) !== -1 ? saved : 'violet-rose';
    var modeMap = {
      'violet-rose': 'purple-pink',
      'monochrome': 'bw-dark',
      'white-orange': 'white-orange',
      'ascii': 'ascii'
    };
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-color-mode', modeMap[theme] || theme);
    var csMeta = document.querySelector('meta[name="color-scheme"]');
    if (csMeta) csMeta.setAttribute('content', theme === 'white-orange' ? 'light' : 'dark');
  } catch (e) {}

  try {
    if ('serviceWorker' in navigator) {
      var host = location.hostname;
      var isLocalhost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.slice(-10) === '.localhost';
      if (isLocalhost) {
        navigator.serviceWorker.getRegistrations().then(function (regs) {
          for (var i = 0; i < regs.length; i++) regs[i].unregister();
        }).catch(function () {});
      } else {
        navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(function () {});
      }
    }
  } catch (e) {}

  try {
    var activateKatexCss = function () {
      var katexLink = document.getElementById('katex-css-preload');
      if (katexLink && katexLink.rel !== 'stylesheet') {
        katexLink.rel = 'stylesheet';
      }
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', activateKatexCss, { once: true });
    } else {
      activateKatexCss();
    }
  } catch (e) {}
})();
