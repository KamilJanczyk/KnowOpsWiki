// Leniwe ładowanie ciężkich modułów narzędziowych dopiero przy pierwszym użyciu
(function () {
  const _loadedScripts = new Map();

  function loadLazyScript(src) {
    if (_loadedScripts.has(src)) return _loadedScripts.get(src);
    const promise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = () => resolve();
      s.onerror = () => {
        _loadedScripts.delete(src);
        reject(new Error('Nie udało się załadować modułu: ' + src));
      };
      document.head.appendChild(s);
    });
    _loadedScripts.set(src, promise);
    return promise;
  }
  window.loadLazyScript = loadLazyScript;

  const lazyMap = {
    '/public/js/05_tools_calc_monitor_rss.js?v=0.46': [
      'renderPassphraseGenerator', 'renderCidrCalculator', 'renderRaidCalculator',
      'renderServerMonitor', 'renderRssReader', 'renderWikiInstruction'
    ],
    '/public/js/08_scratchpad_cve.js?v=0.46': [
      'toggleScratchpadPanel', 'renderCveRadar'
    ],
    '/public/js/09_overtime_mpk.js?v=0.46': [
      'renderOvertimeModule', 'renderMpkModule'
    ],
    '/public/js/10_inventory.js?v=0.46': [
      'renderInventoryModule'
    ]
  };

  for (const [src, fnNames] of Object.entries(lazyMap)) {
    for (const fnName of fnNames) {
      const stub = async function (...args) {
        await loadLazyScript(src);
        const target = window[fnName];
        if (typeof target === 'function' && target !== stub) {
          return target.apply(this, args);
        }
      };
      window[fnName] = stub;
    }
  }
})();
