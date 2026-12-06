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
})();
