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

  function activateGoogleFonts() {
    try {
      var link = document.getElementById('google-fonts-stylesheet');
      if (!link || link.media === 'all') return;
      if (link.sheet) {
        link.media = 'all';
      } else {
        link.addEventListener('load', function () {
          link.media = 'all';
        }, { once: true });
      }
    } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', activateGoogleFonts, { once: true });
  } else {
    activateGoogleFonts();
  }
})();
