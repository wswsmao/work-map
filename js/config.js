(function () {
  const KEY_LS = 'workmap.settings.v1';
  const WORK_LS = 'workmap.workplaces.v1';
  const DEFAULTS = { amapKey: '', city: '021' };

  function readLS(k) {
    try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { return {}; }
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
  // 兼容旧的 me / partner 写法，统一转成列表
  function legacyToList(w) {
    if (Array.isArray(w)) {
      return w.map(function (x, i) {
        return { id: 'w' + (i + 1), name: x.name || '上班地' + (i + 1), address: x.address || '', location: Array.isArray(x.location) ? x.location : null };
      });
    }
    if (!isPlain(w)) return [];
    return Object.keys(w).map(function (k, i) {
      const x = w[k] || {};
      return { id: 'w' + (i + 1), name: x.name || x.label || '上班地' + (i + 1), address: x.address || '', location: Array.isArray(x.location) ? x.location : null };
    });
  }

  window.WorkMapConfig = {
    // key 与城市：config.local.js 优先，其次浏览器里保存的设置
    get() { return merge(merge(DEFAULTS, readLS(KEY_LS)), window.WORK_MAP_CONFIG || {}); },
    // 上班地：页面上保存过的列表优先，否则取 config.local.js 里的初始内容
    loadWorkplaces() {
      let stored = null;
      try { stored = localStorage.getItem(WORK_LS); } catch (e) { /* 忽略 */ }
      if (stored !== null) {
        try { return JSON.parse(stored) || []; } catch (e) { return []; }
      }
      return legacyToList((window.WORK_MAP_CONFIG || {}).workplaces || readLS(KEY_LS).workplaces);
    },
    saveWorkplaces(list) {
      try { localStorage.setItem(WORK_LS, JSON.stringify(list)); } catch (e) { /* 隐私模式下不可写 */ }
    },
    save(settings) {
      try { localStorage.setItem(KEY_LS, JSON.stringify(settings)); } catch (e) { /* 隐私模式下不可写 */ }
    },
  };
})();
