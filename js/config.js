(function () {
  const LS_KEY = 'workmap.settings.v1';
  const DEFAULTS = {
    amapKey: '',
    city: '021',
    workplaces: {
      me: { name: '我', label: '', address: '', location: null },
      partner: { name: '对象', label: '', address: '', location: null },
    },
  };

  function readLS() {
    try { return JSON.parse(localStorage.getItem(LS_KEY)) || {}; } catch (e) { return {}; }
  }
  function isPlain(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function merge(base, over) {
    const out = Object.assign({}, base);
    if (!isPlain(over)) return out;
    Object.keys(over).forEach(function (k) {
      out[k] = isPlain(base[k]) && isPlain(over[k]) ? merge(base[k], over[k]) : over[k];
    });
    return out;
  }
  function isComplete(cfg) {
    const w = cfg.workplaces;
    return !!(cfg.amapKey && w && w.me && w.me.location && w.partner && w.partner.location);
  }

  window.WorkMapConfig = {
    get() { return merge(merge(DEFAULTS, window.WORK_MAP_CONFIG || {}), readLS()); },
    save(settings) {
      try { localStorage.setItem(LS_KEY, JSON.stringify(settings)); } catch (e) { /* 隐私模式下不可写 */ }
    },
    isComplete,
  };
})();
