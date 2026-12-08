(function () {
  try {
    var saved = null;
    try {
      saved = localStorage.getItem('mindsparks_theme');
    } catch (e) {}
    var valid = ['violet-rose', 'monochrome', 'white-orange', 'ascii'];
    var theme = valid.indexOf(saved) !== -1 ? saved : 'violet-rose';
    var modeMap = {
      'violet-rose': 'purple-pink',
      'monochrome': 'bw-dark',
      'white-orange': 'white-orange',
      'ascii': 'ascii'
    };
    var themeColorMap = {
      'violet-rose': '#a78bfa',
      'monochrome': '#050505',
      'white-orange': '#fff7ed',
      'ascii': '#04130d'
    };
    var defaultBgMap = {
      'violet-rose': './backgrounds/bg-2.webp',
      'monochrome': './backgrounds/bg-noir-mono.webp',
      'white-orange': './backgrounds/bg-white-orange.webp',
      'ascii': 'none'
    };
    var rootEl = document.documentElement;
    var sidebarCollapsed = false;
    try {
      var savedSidebar = localStorage.getItem('mindsparks_sidebar_collapsed');
      sidebarCollapsed = savedSidebar === '1' || savedSidebar === 'true';
    } catch (e) {}
    if (rootEl.classList && typeof rootEl.classList.add === 'function') {
      rootEl.classList.add('theme-switching');
      if (sidebarCollapsed) rootEl.classList.add('sidebar-collapsed');
    }
    var perfTierRaw = null;
    try {
      perfTierRaw = localStorage.getItem('tinhminh_perf_tier');
    } catch (e) {}
    var bootPerfLite = perfTierRaw === 'lite';
    if (!bootPerfLite && perfTierRaw !== 'full') {
      try {
        var cores = typeof navigator !== 'undefined' && navigator ? Number(navigator.hardwareConcurrency) : 0;
        var mem = typeof navigator !== 'undefined' && navigator ? Number(navigator.deviceMemory) : 0;
        var saveData = Boolean(typeof navigator !== 'undefined' && navigator && navigator.connection && navigator.connection.saveData);
        var reducedMotion = Boolean(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
        bootPerfLite = Boolean((cores && cores <= 4) || (mem && mem <= 4) || saveData || reducedMotion);
      } catch (e) {}
    }
    rootEl.setAttribute('data-theme', theme);
    rootEl.setAttribute('data-color-mode', modeMap[theme] || theme);

    var csMeta = document.querySelector('meta[name="color-scheme"]');
    if (csMeta) csMeta.setAttribute('content', theme === 'white-orange' ? 'light' : 'dark');
    var tcMeta = document.querySelector('meta[name="theme-color"]');
    if (tcMeta) tcMeta.setAttribute('content', themeColorMap[theme] || '#a78bfa');

    var rawBg = null;
    try {
      rawBg = localStorage.getItem('mindsparks_bg_src');
    } catch (e) {}
    if (typeof rawBg === 'string') {
      rawBg = rawBg.trim();
      if (/^\.\/backgrounds\/.+\.(jpg|jpeg|png)$/i.test(rawBg)) {
        rawBg = rawBg.replace(/\.(jpg|jpeg|png)$/i, '.webp');
      }
    }

    var safeBg = '';
    if (rawBg === 'none' || rawBg === 'custom_blob') {
      safeBg = rawBg;
    } else if (typeof rawBg === 'string' && /^\.\/backgrounds\/[A-Za-z0-9._-]+$/.test(rawBg) && rawBg.indexOf('..') === -1) {
      safeBg = rawBg;
    }

    var resolvedBg = theme === 'ascii'
      ? 'none'
      : (safeBg || defaultBgMap[theme] || './backgrounds/bg-2.webp');

    if (resolvedBg === 'none') {
      rootEl.setAttribute('data-boot-bg', 'none');
      if (rootEl.style && typeof rootEl.style.removeProperty === 'function') {
        rootEl.style.removeProperty('--boot-bg-image');
      }
    } else if (resolvedBg === 'custom_blob') {
      rootEl.setAttribute('data-boot-bg', 'custom');
      if (rootEl.style && typeof rootEl.style.removeProperty === 'function') {
        rootEl.style.removeProperty('--boot-bg-image');
      }
    } else {
      var cssBgUrl = resolvedBg;
      try {
        if (typeof URL === 'function' && typeof location !== 'undefined' && location.href) {
          cssBgUrl = new URL(resolvedBg, location.href).href;
        }
      } catch (_) {}
      rootEl.setAttribute('data-boot-bg', 'active');
      if (rootEl.style && typeof rootEl.style.setProperty === 'function') {
        rootEl.style.setProperty('--boot-bg-image', 'url("' + cssBgUrl + '")');
      }
    }

    var syncBootBgDom = function () {
      if (document.body) {
        if (document.body.dataset) {
          document.body.dataset.theme = theme;
          document.body.dataset.colorMode = modeMap[theme] || theme;
        }
        if (bootPerfLite && document.body.classList && typeof document.body.classList.add === 'function') {
          document.body.classList.add('perf-lite', 'disable-backdrop-blur');
        }
      }
      var sidebarEl = document.getElementById('app-sidebar');
      var mainEl = typeof document.querySelector === 'function' ? document.querySelector('.app-main') : null;
      if (sidebarCollapsed) {
        if (sidebarEl && sidebarEl.classList && typeof sidebarEl.classList.add === 'function') {
          sidebarEl.classList.add('collapsed');
        }
        if (mainEl && mainEl.classList && typeof mainEl.classList.add === 'function') {
          mainEl.classList.add('sidebar-collapsed');
        }
      }
      if (sidebarEl && typeof MutationObserver === 'function' && !sidebarEl.__bootCollapseObserver) {
        sidebarEl.__bootCollapseObserver = true;
        var syncCollapsedStorage = function () {
          var isCol = Boolean(sidebarEl.classList && sidebarEl.classList.contains('collapsed'));
          if (rootEl.classList) {
            if (isCol && typeof rootEl.classList.add === 'function') rootEl.classList.add('sidebar-collapsed');
            else if (!isCol && typeof rootEl.classList.remove === 'function') rootEl.classList.remove('sidebar-collapsed');
          }
          try {
            localStorage.setItem('mindsparks_sidebar_collapsed', isCol ? '1' : '0');
          } catch (e) {}
        };
        new MutationObserver(syncCollapsedStorage).observe(sidebarEl, {
          attributes: true,
          attributeFilter: ['class']
        });
      }
      var layer = document.getElementById('bg-layer');
      var state = rootEl.getAttribute('data-boot-bg');
      if (state === 'active' && resolvedBg && resolvedBg !== 'none' && resolvedBg !== 'custom_blob') {
        if (layer && !layer.style.backgroundImage) {
          layer.style.backgroundImage = 'url("' + resolvedBg + '")';
          layer.classList.add('active');
        }
        if (document.body && document.body.classList && typeof document.body.classList.add === 'function') {
          document.body.classList.add('has-custom-bg');
        }
      }
      var clearBootSwitch = function () {
        if (rootEl.classList && typeof rootEl.classList.remove === 'function') {
          rootEl.classList.remove('theme-switching');
        }
      };
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(function () {
          requestAnimationFrame(clearBootSwitch);
        });
      } else {
        clearBootSwitch();
      }
    };
    if (document.getElementById('bg-layer')) {
      syncBootBgDom();
    } else if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', syncBootBgDom, { once: true });
    }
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
    var animSpeedRaw = null;
    try {
      animSpeedRaw = localStorage.getItem('mindsparks_anim_speed');
    } catch (e) {}
    var animPresets = {
      off: ['0ms', '0ms'],
      '1x': ['560ms', '45ms'],
      '2x': ['280ms', '22.5ms'],
      '4x': ['140ms', '11.25ms']
    };
    var animKey = Object.prototype.hasOwnProperty.call(animPresets, animSpeedRaw) ? animSpeedRaw : '1x';
    var animRoot = document.documentElement;
    if (animRoot) {
      if (typeof animRoot.setAttribute === 'function') animRoot.setAttribute('data-anim', animKey);
      if (animRoot.style && typeof animRoot.style.setProperty === 'function') {
        animRoot.style.setProperty('--arrive-duration', animPresets[animKey][0]);
        animRoot.style.setProperty('--arrive-step', animPresets[animKey][1]);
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
