(function () {
  const svc = AMapService;
  const PALETTE = ['#1f6feb', '#d01f6f', '#0ca678', '#7048e8', '#f59f00', '#1098ad'];
  const HOME_KEY = 'workmap.home.v1';
  const CITY_CENTER = [121.4737, 31.2304];

  const state = {
    cfg: null,
    map: null,
    workplaces: [],
    home: null,
    homeMarker: null,
    workMarkers: [],
    lines: [],
    results: {},
    selected: {},
    visible: {},
    expanded: {},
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
  function workIndex(id) { return state.workplaces.findIndex(function (w) { return w.id === id; }); }
  function work(id) { return state.workplaces[workIndex(id)]; }
  function groups() {
    return state.workplaces.reduce(function (acc, w) {
      return acc.concat([{ id: w.id + '-go', who: w.id, dir: 'go', title: '去程' }, { id: w.id + '-back', who: w.id, dir: 'back', title: '回程' }]);
    }, []);
  }
  function tint(hex, t) {
    const n = parseInt(hex.slice(1), 16);
    const f = function (c) { return Math.round(c + (255 - c) * t); };
    return 'rgb(' + f(n >> 16) + ',' + f((n >> 8) & 255) + ',' + f(n & 255) + ')';
  }
  function colorOf(group) {
    const c = PALETTE[workIndex(group.who) % PALETTE.length];
    return group.dir === 'back' ? tint(c, 0.45) : c;
  }
  function od(group) {
    const w = work(group.who).location;
    return group.dir === 'go' ? [state.home.location, w] : [w, state.home.location];
  }
  function selectedPlan(group) {
    const r = state.results[group.id];
    return r && r.status === 'done' && r.plans[state.selected[group.id]] || null;
  }

  // ---------- 启动 ----------
  function boot() {
    state.cfg = WorkMapConfig.get();
    state.workplaces = WorkMapConfig.loadWorkplaces();

    $('#btn-settings').addEventListener('click', function () { openSettings(false); });
    $('#btn-settings-cancel').addEventListener('click', closeSettings);
    $('#settings-form').addEventListener('submit', saveSettings);
    bindHomeSearch();
    bindWorkManager();

    if (state.cfg.amapKey) start();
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
    await resolveWorkplaces();
    renderWorkplaces();
    renderLegend();
    rebuildMarkers();
    renderRoutes();

    try {
      const saved = JSON.parse(localStorage.getItem(HOME_KEY) || 'null');
      if (saved && saved.location) setHome(saved.location, saved.name, saved.address);
    } catch (e) { /* 忽略损坏的本地记录 */ }
  }

  // 配置文件里只写了地址的上班地，启动时解析成坐标
  async function resolveWorkplaces() {
    for (const w of state.workplaces) {
      if (w.location || !w.address) continue;
      try {
        w.location = (await svc.geocode(w.address, state.cfg.city)).location;
        delete w.error;
      } catch (e) {
        w.error = e.message;
      }
    }
  }

  function showFatal(msg) {
    $('#routes').innerHTML = '<div class="fatal">' + esc(msg) + '</div>';
  }

  function initMap() {
    const map = new AMap.Map('map', {
      center: state.workplaces.length && state.workplaces[0].location || CITY_CENTER,
      zoom: 13,
      viewMode: '2D',
      resizeEnable: true,
    });
    state.map = map;
    map.on('click', function (e) {
      setHome([e.lnglat.getLng(), e.lnglat.getLat()], null, null);
    });
    map.on('zoomend', redrawLines);
  }

  function rebuildMarkers() {
    state.map.remove(state.workMarkers);
    state.workMarkers = [];
    state.workplaces.forEach(function (w, i) {
      if (!w.location) return;
      const color = PALETTE[i % PALETTE.length];
      const marker = new AMap.Marker({
        position: w.location,
        offset: new AMap.Pixel(-15, -15),
        content: '<div class="pin pin-work" style="background:' + color + '">' + (i + 1) + '</div>',
        zIndex: 150,
      });
      marker.setLabel({ offset: new AMap.Pixel(18, -8), content: '<div class="pin-label">' + esc(w.name) + '</div>' });
      state.map.add(marker);
      state.workMarkers.push(marker);
    });
  }

  function renderLegend() {
    const people = groups().map(function (g) {
      return '<div class="legend-item"><i style="border-color:' + colorOf(g) + '"></i>' + esc(work(g.who).name) + ' · ' + g.title + '</div>';
    }).join('');
    $('#legend').innerHTML = people +
      '<div class="legend-sep"></div>' +
      '<div class="legend-item legend-note"><i class="metro"></i>地铁</div>' +
      '<div class="legend-item legend-note"><i class="bus"></i>公交</div>' +
      '<div class="legend-item legend-note"><i class="walk"></i>步行</div>';
  }

  // ---------- 上班地管理 ----------
  function bindWorkManager() {
    const input = $('#work-input');
    const list = $('#work-suggest');
    const add = $('#btn-add-work');
    let timer = null;
    let pending = [];

    function hide() { list.classList.add('hidden'); list.innerHTML = ''; pending = []; }
    function show(items) {
      pending = items;
      if (!items.length) { hide(); return; }
      list.innerHTML = items.map(function (p, i) {
        return '<li data-i="' + i + '"><b>' + esc(p.name) + '</b><span>' + esc(p.district + (p.address ? ' ' + p.address : '')) + '</span></li>';
      }).join('');
      list.classList.remove('hidden');
    }
    function search() {
      const kw = input.value.trim();
      if (!kw) { hide(); return Promise.resolve([]); }
      return svc.searchPoi(kw, state.cfg.city).then(show).catch(function () { hide(); return []; });
    }

    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(search, 300);
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); add.click(); }
      else if (e.key === 'Escape') hide();
    });
    list.addEventListener('click', function (e) {
      const li = e.target.closest('li');
      if (!li) return;
      addWorkplace(pending[+li.getAttribute('data-i')]);
      hide();
    });
    add.addEventListener('click', async function () {
      if (!pending.length) await search();
      if (pending.length) { addWorkplace(pending[0]); hide(); }
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.work-box')) hide();
    });

    $('#work-list').addEventListener('click', function (e) {
      const del = e.target.closest('[data-del]');
      if (del) removeWorkplace(del.getAttribute('data-del'));
    });
    $('#work-list').addEventListener('change', function (e) {
      const name = e.target.closest('[data-name]');
      if (!name) return;
      const w = work(name.getAttribute('data-name'));
      if (!w) return;
      w.name = name.value.trim() || w.name;
      name.value = w.name;
      saveAndSync(false);
    });
  }

  function addWorkplace(poi) {
    state.workplaces.push({
      id: 'w' + Date.now().toString(36),
      name: poi.name,
      address: (poi.district + ' ' + poi.address).trim(),
      location: poi.location,
    });
    $('#work-input').value = '';
    saveAndSync(true);
  }

  function removeWorkplace(id) {
    state.workplaces = state.workplaces.filter(function (w) { return w.id !== id; });
    saveAndSync(true);
  }

  function saveAndSync(structChanged) {
    WorkMapConfig.saveWorkplaces(state.workplaces.map(function (w) { return { id: w.id, name: w.name, address: w.address, location: w.location }; }));
    renderWorkplaces();
    renderLegend();
    rebuildMarkers();
    if (structChanged && state.home) queryRoutes();
    else renderRoutes();
  }

  function renderWorkplaces() {
    const box = $('#work-list');
    if (!state.workplaces.length) {
      box.innerHTML = '<li class="work-empty">还没有上班地，先在上方搜索并添加</li>';
      return;
    }
    box.innerHTML = state.workplaces.map(function (w, i) {
      return '<li class="work-item">' +
        '<i class="swatch" style="background:' + PALETTE[i % PALETTE.length] + '"></i>' +
        '<div class="work-info">' +
        '<input class="work-name" data-name="' + esc(w.id) + '" value="' + esc(w.name) + '" title="点击修改显示名称">' +
        '<span class="work-addr">' + esc(w.error ? '地址解析失败：' + w.error : w.address) + '</span>' +
        '</div>' +
        '<button class="work-del" data-del="' + esc(w.id) + '" title="删除">×</button>' +
        '</li>';
    }).join('');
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
    if (!h) return;
    const card = $('#home-card');
    card.innerHTML = '<div class="home-name">' + esc(h.name || '地图上选的位置') + '</div>' +
      '<div class="home-addr">' + esc(h.address || '正在获取地址…') + '</div>';
  }

  // ---------- 查询 ----------
  async function queryRoutes() {
    if (!state.home) return;
    const token = ++state.queryToken;
    const list = groups();
    list.forEach(function (g) {
      state.results[g.id] = { plans: [], status: 'loading' };
      state.selected[g.id] = 0;
    });
    renderRoutes();
    redrawLines();

    for (const g of list) {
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
      await new Promise(function (r) { setTimeout(r, 250); });
    }
  }

  // ---------- 面板 ----------
  function renderRoutes() {
    const wrap = $('#routes');
    if (!state.home) { wrap.innerHTML = ''; return; }
    if (!state.workplaces.length) { wrap.innerHTML = '<div class="group-state">先添加上班地，再选择住处</div>'; return; }

    wrap.innerHTML = groups().map(function (g) {
      const r = state.results[g.id] || { plans: [], status: 'loading' };
      const w = work(g.who);
      const head = '<header class="group-head">' +
        '<i class="swatch" style="background:' + colorOf(g) + '"></i>' +
        '<div class="group-title"><b>' + esc(w.name) + ' · ' + g.title + '</b>' +
        '<span>' + (g.dir === 'go' ? '住处 → ' : '') + esc(w.address) + (g.dir === 'back' ? ' → 住处' : '') + '</span></div>' +
        (r.status === 'done' && r.plans.length ? '<span class="fastest">' + r.plans[0].duration + '分钟</span>' : '') +
        '<button class="eye' + (state.visible[g.id] === false ? ' off' : '') + '" data-toggle="' + g.id + '" title="在地图上显示或隐藏">' +
        (state.visible[g.id] === false ? '已隐藏' : '显示中') + '</button>' +
        '</header>';

      let body;
      if (r.status === 'loading') body = '<div class="group-state">查询中…</div>';
      else if (r.status === 'error') body = '<div class="group-state error">' + esc(r.error) + '</div>';
      else if (!r.plans.length) body = '<div class="group-state">没有找到公交方案</div>';
      else body = '<ol class="plan-list">' + r.plans.map(planHtml.bind(null, g)).join('</ol>') + '</ol>';

      return '<section class="group" data-group="' + g.id + '">' + head + body + '</section>';
    }).join('');

    wrap.querySelectorAll('[data-plan]').forEach(function (li) {
      li.addEventListener('click', function (e) {
        if (e.target.closest('.more')) return;
        state.selected[li.getAttribute('data-group')] = +li.getAttribute('data-plan');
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
        state.visible[id] = state.visible[id] === false;
        renderRoutes();
        redrawLines();
      });
    });
  }

  function planHtml(g, plan, idx) {
    const key = g.id + ':' + idx;
    const sel = state.selected[g.id] === idx;
    const badges = plan.segments.filter(function (s) { return s.type !== 'info'; })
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
    groups().forEach(function (g) {
      if (state.visible[g.id] === false) return;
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
        const base = { path: seg.polyline, lineJoin: 'round', lineCap: 'round', strokeStyle: 'solid' };
        // 白色描边把路线和底图上的同色道路隔开
        state.lines.push(new AMap.Polyline(Object.assign({}, base, {
          strokeColor: '#ffffff', strokeWeight: 11, strokeOpacity: 0.9, zIndex: 100,
        })));
        state.lines.push(new AMap.Polyline(Object.assign({}, base, {
          strokeColor: color, strokeWeight: 9, strokeOpacity: 1, zIndex: z, cursor: 'pointer',
        })));
        // 公交段在中间再加一条白色细线，形成双线外观，与地铁的实线区分
        if (seg.type === 'bus') {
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

  // ---------- 住处搜索 ----------
  function bindHomeSearch() {
    const input = $('#search-input');
    const list = $('#search-suggest');
    let timer = null;
    let pending = [];

    function hide() { list.classList.add('hidden'); list.innerHTML = ''; pending = []; }
    input.addEventListener('input', function () {
      clearTimeout(timer);
      const kw = input.value.trim();
      if (!kw) { hide(); return; }
      timer = setTimeout(async function () {
        try {
          pending = await svc.searchPoi(kw, state.cfg.city);
          if (!pending.length) { hide(); return; }
          list.innerHTML = pending.map(function (p, i) {
            return '<li data-i="' + i + '"><b>' + esc(p.name) + '</b><span>' + esc(p.district + (p.address ? ' ' + p.address : '')) + '</span></li>';
          }).join('');
          list.classList.remove('hidden');
        } catch (e) { hide(); }
      }, 300);
    });
    function pick(p) {
      input.value = p.name;
      setHome(p.location, p.name, (p.district + ' ' + p.address).trim());
      state.map.setZoomAndCenter(13, p.location);
    }
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (pending.length) pick(pending[0]);
        hide();
      } else if (e.key === 'Escape') hide();
    });
    list.addEventListener('click', function (e) {
      const li = e.target.closest('li');
      if (!li) return;
      pick(pending[+li.getAttribute('data-i')]);
      hide();
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('#panel .search-box:not(.compact)')) hide();
    });
  }

  // ---------- 设置 ----------
  function openSettings(required) {
    const f = $('#settings-form');
    f.amapKey.value = state.cfg.amapKey || '';
    $('#btn-settings-cancel').classList.toggle('hidden', !!required);
    $('#settings-error').classList.add('hidden');
    $('#settings').classList.remove('hidden');
  }
  function closeSettings() { $('#settings').classList.add('hidden'); }

  function saveSettings(e) {
    e.preventDefault();
    const key = e.target.amapKey.value.trim();
    if (!key) return;
    WorkMapConfig.save({ amapKey: key, city: state.cfg.city });
    location.reload();
  }

  boot();
})();
