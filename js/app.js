(function () {
  const svc = AMapService;
  const GROUPS = [
    { id: 'me-go', who: 'me', dir: 'go', title: '去程' },
    { id: 'me-back', who: 'me', dir: 'back', title: '回程' },
    { id: 'partner-go', who: 'partner', dir: 'go', title: '去程' },
    { id: 'partner-back', who: 'partner', dir: 'back', title: '回程' },
  ];
  const WHO = {
    me: { go: '#1f6feb', back: '#85b4ff' },
    partner: { go: '#d01f6f', back: '#f583b4' },
  };
  function colorOf(group) { return WHO[group.who][group.dir]; }
  const HOME_KEY = 'workmap.home.v1';

  const state = {
    cfg: null,
    map: null,
    home: null,
    homeMarker: null,
    workMarkers: [],
    lines: [],
    results: {},
    selected: {},
    visible: {},
    expanded: {},
    suggestions: [],
    queryToken: 0,
  };

  const $ = function (sel) { return document.querySelector(sel); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtDist(m) {
    if (!m) return '0米';
    return m >= 1000 ? (m / 1000).toFixed(1) + '公里' : Math.round(m) + '米';
  }
  function workOf(who) { return state.cfg.workplaces[who]; }
  function od(group) {
    const w = workOf(group.who).location;
    return group.dir === 'go' ? [state.home.location, w] : [w, state.home.location];
  }
  function selectedPlan(group) {
    const r = state.results[group.id];
    return r && r.status === 'done' && r.plans[state.selected[group.id]] || null;
  }

  // ---------- 启动 ----------
  function boot() {
    state.cfg = WorkMapConfig.get();
    GROUPS.forEach(function (g) { state.visible[g.id] = true; });

    $('#btn-settings').addEventListener('click', function () { openSettings(false); });
    $('#btn-settings-cancel').addEventListener('click', closeSettings);
    $('#settings-form').addEventListener('submit', saveSettings);
    bindSearch();

    if (WorkMapConfig.isComplete(state.cfg)) start();
    else openSettings(true);
  }

  async function start() {
    svc.configure(state.cfg.amapKey);
    try {
      await svc.loadMapApi();
    } catch (e) {
      showFatal(e.message);
      return;
    }
    initMap();
    try {
      const saved = JSON.parse(localStorage.getItem(HOME_KEY) || 'null');
      if (saved && saved.location) setHome(saved.location, saved.name, saved.address);
    } catch (e) { /* 忽略损坏的本地记录 */ }
  }

  function showFatal(msg) {
    $('#routes').innerHTML = '<div class="fatal">' + esc(msg) + '</div>';
  }

  function initMap() {
    const map = new AMap.Map('map', {
      center: workOf('me').location,
      zoom: 13,
      viewMode: '2D',
      resizeEnable: true,
    });
    state.map = map;
    map.on('click', function (e) {
      setHome([e.lnglat.getLng(), e.lnglat.getLat()], null, null);
    });
    map.on('zoomend', redrawLines);

    Object.keys(WHO).forEach(function (who) {
      const w = workOf(who);
      const marker = new AMap.Marker({
        position: w.location,
        offset: new AMap.Pixel(-15, -15),
        content: '<div class="pin pin-work" style="background:' + WHO[who].go + '">' + esc(w.name) + '</div>',
        zIndex: 150,
      });
      marker.setLabel({ offset: new AMap.Pixel(18, -8), content: '<div class="pin-label">' + esc(w.label || w.address) + '</div>' });
      map.add(marker);
      state.workMarkers.push(marker);
    });

    $('#legend').innerHTML = GROUPS.map(function (g) {
      const who = workOf(g.who).name;
      return '<div class="legend-item"><i style="border-color:' + colorOf(g) + '"></i>' +
        esc(who) + ' · ' + g.title + '</div>';
    }).join('') +
      '<div class="legend-sep"></div>' +
      '<div class="legend-item legend-note"><i class="metro"></i>地铁</div>' +
      '<div class="legend-item legend-note"><i class="bus"></i>公交</div>' +
      '<div class="legend-item legend-note"><i class="walk"></i>步行</div>';
  }

  // ---------- 住处 ----------
  function setHome(location, name, address) {
    state.home = { location, name: name || '', address: address || '' };
    try { localStorage.setItem(HOME_KEY, JSON.stringify(state.home)); } catch (e) { /* 忽略 */ }
    renderHome();

    if (!state.homeMarker) {
      state.homeMarker = new AMap.Marker({ position: location, offset: new AMap.Pixel(-18, -40), content: '<div class="pin pin-home"></div>', zIndex: 200 });
      state.map.add(state.homeMarker);
    } else {
      state.homeMarker.setPosition(location);
    }

    queryRoutes();

    if (!address) {
      const token = state.queryToken;
      svc.regeo(location).then(function (addr) {
        if (token !== state.queryToken || !state.home) return;
        state.home.address = addr;
        try { localStorage.setItem(HOME_KEY, JSON.stringify(state.home)); } catch (e) { /* 忽略 */ }
        renderHome();
      }).catch(function () { /* 地址只是辅助显示 */ });
    }
  }

  function renderHome() {
    const h = state.home;
    const card = $('#home-card');
    if (!h) return;
    card.innerHTML = '<div class="home-name">' + esc(h.name || '地图上选的位置') + '</div>' +
      '<div class="home-addr">' + esc(h.address || '正在获取地址…') + '</div>';
  }

  // ---------- 查询 ----------
  async function queryRoutes() {
    if (!state.home) return;
    const token = ++state.queryToken;
    GROUPS.forEach(function (g) {
      state.results[g.id] = { plans: [], status: 'loading' };
      state.selected[g.id] = 0;
    });
    renderRoutes();
    redrawLines();

    for (const g of GROUPS) {
      try {
        const pair = od(g);
        const plans = await svc.transit(pair[0], pair[1], state.cfg.city);
        if (token !== state.queryToken) return;
        state.results[g.id] = { plans, status: 'done' };
      } catch (e) {
        if (token !== state.queryToken) return;
        state.results[g.id] = { plans: [], status: 'error', error: e.message };
      }
      renderRoutes();
      redrawLines();
    }
  }

  // ---------- 面板 ----------
  function renderRoutes() {
    const wrap = $('#routes');
    if (!state.home) { wrap.innerHTML = ''; return; }

    wrap.innerHTML = GROUPS.map(function (g) {
      const r = state.results[g.id];
      const w = workOf(g.who);
      const head = '<header class="group-head">' +
        '<i class="swatch" style="background:' + colorOf(g) + '"></i>' +
        '<div class="group-title"><b>' + esc(w.name) + ' · ' + g.title + '</b>' +
        '<span>' + (g.dir === 'go' ? '住处 → ' : '') + esc(w.label || w.address) + (g.dir === 'back' ? ' → 住处' : '') + '</span></div>' +
        (r.status === 'done' && r.plans.length ? '<span class="fastest">' + r.plans[0].duration + '分钟</span>' : '') +
        '<button class="eye' + (state.visible[g.id] ? '' : ' off') + '" data-toggle="' + g.id + '" title="在地图上显示或隐藏">' +
        (state.visible[g.id] ? '显示中' : '已隐藏') + '</button>' +
        '</header>';

      let body;
      if (r.status === 'loading') body = '<div class="group-state">查询中…</div>';
      else if (r.status === 'error') body = '<div class="group-state error">' + esc(r.error) + '</div>';
      else if (!r.plans.length) body = '<div class="group-state">没有找到公交方案</div>';
      else body = '<ol class="plan-list">' + r.plans.map(planHtml.bind(null, g)).join('</ol>') + '</ol>';

      return '<section class="group' + (g.dir === 'back' ? ' back' : '') + '" data-group="' + g.id + '">' + head + body + '</section>';
    }).join('');

    wrap.querySelectorAll('[data-plan]').forEach(function (li) {
      li.addEventListener('click', function (e) {
        if (e.target.closest('.more')) return;
        const id = li.getAttribute('data-group');
        state.selected[id] = +li.getAttribute('data-plan');
        renderRoutes();
        redrawLines();
      });
    });
    wrap.querySelectorAll('.more').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const key = btn.getAttribute('data-more');
        state.expanded[key] = !state.expanded[key];
        renderRoutes();
      });
    });
    wrap.querySelectorAll('[data-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-toggle');
        state.visible[id] = !state.visible[id];
        renderRoutes();
        redrawLines();
      });
    });
  }

  function planHtml(g, plan, idx) {
    const key = g.id + ':' + idx;
    const sel = state.selected[g.id] === idx;
    const badges = plan.segments.filter(function (s) { return s.type === 'walk' || s.type === 'metro' || s.type === 'bus'; })
      .map(function (s) {
        if (s.type === 'walk') return '<span class="badge walk">步行' + fmtDist(s.distance) + '</span>';
        return '<span class="badge ' + s.type + '">' + esc(s.name) + (s.stations ? ' · ' + s.stations + '站' : '') + '</span>';
      }).join('');
    const steps = plan.segments.map(function (s) {
      if (s.type === 'walk') return '<li>步行 ' + fmtDist(s.distance) + '</li>';
      return '<li>乘 ' + esc(s.name) + (s.stations ? '，' + s.stations + ' 站' : '') + '</li>';
    }).join('');
    return '<li class="plan' + (sel ? ' selected' : '') + '" style="--who:' + colorOf(g) + '" data-plan="' + idx + '" data-group="' + g.id + '">' +
      '<div class="plan-row"><b class="dur">' + plan.duration + '分钟</b>' +
      '<span class="meta">步行' + fmtDist(plan.walkDistance) + (plan.cost ? ' · 票价约' + plan.cost + '元' : '') + '</span>' +
      '<button class="more" data-more="' + key + '">' + (state.expanded[key] ? '收起' : '详情') + '</button></div>' +
      '<div class="badges">' + badges + '</div>' +
      (state.expanded[key] ? '<ol class="steps">' + steps + '</ol>' : '') +
      '</li>';
  }

  // ---------- 地图上的线 ----------
  function redrawLines() {
    state.map.remove(state.lines);
    state.lines = [];
    GROUPS.forEach(function (g) {
      if (!state.visible[g.id]) return;
      const plan = selectedPlan(g);
      if (!plan) return;
      const color = colorOf(g);
      const zBase = g.dir === 'back' ? 110 : 120;
      plan.segments.forEach(function (seg, i) {
        if (!seg.polyline || seg.polyline.length < 2) return;
        const z = zBase - i * 0.01;
        if (seg.type === 'walk') {
          // 步行段用圆点串表示，点距随缩放级别换算，保证任何缩放下都是清晰的点线
          sampleAlong(seg.polyline, gapMeters()).forEach(function (p) {
            state.lines.push(new AMap.CircleMarker({
              center: p, radius: 4, zIndex: z, cursor: 'pointer',
              fillColor: color, fillOpacity: 1,
              strokeColor: '#ffffff', strokeWeight: 1.5, strokeOpacity: 1,
            }));
          });
          return;
        }
        const bus = seg.type === 'bus';
        const base = { path: seg.polyline, lineJoin: 'round', lineCap: 'round', strokeStyle: 'solid' };
        // 白色描边把路线和底图上的同色道路隔开
        state.lines.push(new AMap.Polyline(Object.assign({}, base, {
          strokeColor: '#ffffff', strokeWeight: 11, strokeOpacity: 0.9, zIndex: 100,
        })));
        state.lines.push(new AMap.Polyline(Object.assign({}, base, {
          strokeColor: color, strokeWeight: 9, strokeOpacity: 1, zIndex: z, cursor: 'pointer',
        })));
        // 公交段在中间再加一条白色细线，形成双线外观，与地铁的实线区分
        if (bus) {
          state.lines.push(new AMap.Polyline(Object.assign({}, base, {
            strokeColor: '#ffffff', strokeWeight: 3, strokeOpacity: 1, zIndex: z + 0.001,
          })));
        }
      });
    });
    if (state.lines.length) state.map.add(state.lines);
  }

  function gapMeters() {
    const zoom = state.map.getZoom();
    const lat = state.map.getCenter().getLat();
    const metersPerPixel = 156543.03 * Math.cos(lat * Math.PI / 180) / Math.pow(2, zoom);
    return metersPerPixel * 22;
  }
  function sampleAlong(path, gap) {
    const pts = [];
    let carry = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      const dx = (b[0] - a[0]) * 111320 * Math.cos(a[1] * Math.PI / 180);
      const dy = (b[1] - a[1]) * 111320;
      const len = Math.hypot(dx, dy);
      if (!len) continue;
      let d = carry;
      while (d <= len) {
        const t = d / len;
        pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        d += gap;
      }
      carry = d - len;
    }
    return pts;
  }

  // ---------- 搜索 ----------
  function bindSearch() {
    const input = $('#search-input');
    const list = $('#search-suggest');
    let timer = null;

    function hide() { list.classList.add('hidden'); list.innerHTML = ''; }
    function show(items) {
      state.suggestions = items;
      if (!items.length) { hide(); return; }
      list.innerHTML = items.map(function (p, i) {
        return '<li data-i="' + i + '"><b>' + esc(p.name) + '</b><span>' + esc(p.district + (p.address ? ' ' + p.address : '')) + '</span></li>';
      }).join('');
      list.classList.remove('hidden');
    }

    input.addEventListener('input', function () {
      clearTimeout(timer);
      const kw = input.value.trim();
      if (!kw) { hide(); return; }
      timer = setTimeout(async function () {
        try { show(await svc.searchPoi(kw, state.cfg.city)); }
        catch (e) { show([]); }
      }, 300);
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (state.suggestions.length) pick(state.suggestions[0]);
        hide();
      } else if (e.key === 'Escape') hide();
    });
    list.addEventListener('click', function (e) {
      const li = e.target.closest('li');
      if (!li) return;
      pick(state.suggestions[+li.getAttribute('data-i')]);
      hide();
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.search-box')) hide();
    });

    function pick(p) {
      input.value = p.name;
      setHome(p.location, p.name, p.district + (p.address ? ' ' + p.address : ''));
      state.map.setZoomAndCenter(13, p.location);
    }
  }

  // ---------- 设置 ----------
  function openSettings(required) {
    const cfg = state.cfg;
    const f = $('#settings-form');
    f.amapKey.value = cfg.amapKey || '';
    f.meLabel.value = workOf('me').label || '';
    f.meAddress.value = workOf('me').address || '';
    f.partnerLabel.value = workOf('partner').label || '';
    f.partnerAddress.value = workOf('partner').address || '';
    $('#btn-settings-cancel').classList.toggle('hidden', !!required);
    $('#settings-error').classList.add('hidden');
    $('#settings').classList.remove('hidden');
  }
  function closeSettings() { $('#settings').classList.add('hidden'); }

  async function saveSettings(e) {
    e.preventDefault();
    const f = e.target;
    const err = $('#settings-error');
    const btn = f.querySelector('button[type=submit]');
    err.classList.add('hidden');
    btn.disabled = true;
    btn.textContent = '正在解析地址…';
    try {
      svc.configure(f.amapKey.value.trim());
      const me = await svc.geocode(f.meAddress.value.trim(), state.cfg.city);
      const partner = await svc.geocode(f.partnerAddress.value.trim(), state.cfg.city);
      WorkMapConfig.save({
        amapKey: f.amapKey.value.trim(),
        city: state.cfg.city,
        workplaces: {
          me: { name: '我', label: f.meLabel.value.trim() || me.formatted, address: f.meAddress.value.trim(), location: me.location },
          partner: { name: '对象', label: f.partnerLabel.value.trim() || partner.formatted, address: f.partnerAddress.value.trim(), location: partner.location },
        },
      });
      location.reload();
    } catch (ex) {
      err.textContent = ex.message;
      err.classList.remove('hidden');
      btn.disabled = false;
      btn.textContent = '保存';
    }
  }

  boot();
})();
