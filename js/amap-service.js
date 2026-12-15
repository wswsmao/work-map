window.AMapService = (function () {
  const BASE = 'https://restapi.amap.com';
  let key = '';
  const cache = {};
  let mapApiPromise = null;

  function configure(k) { key = k; }

  async function get(path, params, attempt) {
    const qs = new URLSearchParams(Object.assign({ key }, params)).toString();
    const res = await fetch(BASE + path + '?' + qs);
    const data = await res.json();
    // 个人 key 有每秒调用次数限制，超限时稍等后重试
    if (data.info === 'CUQPS_HAS_EXCEEDED_THE_LIMIT' && (attempt || 0) < 3) {
      await new Promise(function (r) { setTimeout(r, 1000); });
      return get(path, params, (attempt || 0) + 1);
    }
    if (data.status !== '1') throw new Error(data.info === 'CUQPS_HAS_EXCEEDED_THE_LIMIT' ? '高德接口调用过于频繁，请稍后再试' : data.info || ('高德接口返回错误 ' + data.infocode));
    return data;
  }
  function cached(id, fn) {
    if (!cache[id]) cache[id] = fn().catch(function (e) { delete cache[id]; throw e; });
    return cache[id];
  }
  function toLngLat(s) {
    const a = String(s).split(',');
    return [Number(a[0]), Number(a[1])];
  }
  function parseLine(s) {
    return String(s || '').split(';').filter(Boolean).map(toLngLat);
  }
  function dedupe(pts) {
    return pts.filter(function (p, i) { const prev = pts[i - 1]; return !prev || prev[0] !== p[0] || prev[1] !== p[1]; });
  }
  function lineName(name) {
    return String(name || '').replace(/[（(].*$/, '').replace(/^地铁/, '');
  }

  async function geocode(address, city) {
    const d = await get('/v3/geocode/geo', { address, city });
    if (!d.geocodes || !d.geocodes.length) throw new Error('找不到地址：' + address);
    const g = d.geocodes[0];
    return { location: toLngLat(g.location), formatted: g.formatted_address, district: g.district };
  }
  async function regeo(location) {
    return cached('regeo:' + location.join(','), async function () {
      const d = await get('/v3/geocode/regeo', { location: location.join(',') });
      return d.regeocode && d.regeocode.formatted_address || '';
    });
  }
  async function searchPoi(keywords, city) {
    const d = await get('/v3/place/text', { keywords, city, citylimit: 'true', offset: 10, page: 1, extensions: 'base' });
    return (d.pois || []).map(function (p) {
      return { name: p.name, address: p.address || '', district: p.adname || '', type: p.type || '', location: toLngLat(p.location) };
    });
  }

  function parseTransit(t) {
    const segments = [];
    const lines = [];
    const polyline = [];
    (t.segments || []).forEach(function (seg) {
      const walk = seg.walking;
      if (walk && Number(walk.distance) > 0) {
        // v3 接口的步行折线分散在 steps 里，没有整体的 polyline 字段
        let pts = (walk.steps || []).reduce(function (acc, st) { return acc.concat(parseLine(st.polyline)); }, []);
        if (!pts.length) pts = parseLine(walk.polyline);
        if (!pts.length && walk.origin && walk.destination) pts = [toLngLat(walk.origin), toLngLat(walk.destination)];
        segments.push({ type: 'walk', distance: +walk.distance, duration: +walk.duration || 0, polyline: dedupe(pts) });
      }
      const bl = seg.bus && seg.bus.buslines && seg.bus.buslines[0];
      const ride = bl || seg.railway;
      if (ride && ride.polyline) {
        const isMetro = bl ? /地铁/.test(bl.type || '') : true;
        const stations = ride.via_stations ? ride.via_stations.length : (+ride.via_num || 0);
        segments.push({
          type: isMetro ? 'metro' : 'bus',
          name: lineName(ride.name),
          stations,
          distance: +ride.distance || 0,
          polyline: parseLine(ride.polyline),
        });
        lines.push({ type: isMetro ? 'metro' : 'bus', name: lineName(ride.name) });
      }
    });
    segments.forEach(function (s) {
      (s.polyline || []).forEach(function (p) {
        const last = polyline[polyline.length - 1];
        if (!last || last[0] !== p[0] || last[1] !== p[1]) polyline.push(p);
      });
    });
    return {
      durationSec: +t.duration,
      duration: Math.max(1, Math.round(+t.duration / 60)),
      distance: +t.distance,
      walkDistance: +t.walking_distance,
      cost: +t.cost,
      segments,
      lines,
      polyline,
    };
  }

  async function transit(origin, dest, city) {
    return cached('transit:' + origin.join(',') + '>' + dest.join(','), async function () {
      const d = await get('/v3/direction/transit/integrated', {
        origin: origin.join(','),
        destination: dest.join(','),
        city,
        strategy: 0,
        extensions: 'base',
      });
      const transits = (d.route && d.route.transits) || [];
      return transits.map(parseTransit).sort(function (a, b) { return a.durationSec - b.durationSec; });
    });
  }

  function loadMapApi() {
    if (window.AMap) return Promise.resolve();
    if (!mapApiPromise) {
      mapApiPromise = new Promise(function (resolve, reject) {
        const s = document.createElement('script');
        s.src = 'https://webapi.amap.com/maps?v=2.0&key=' + encodeURIComponent(key);
        s.onload = function () { window.AMap ? resolve() : reject(new Error('高德地图脚本加载失败')); };
        s.onerror = function () { mapApiPromise = null; reject(new Error('无法加载高德地图脚本，请检查网络')); };
        document.head.appendChild(s);
      });
    }
    return mapApiPromise;
  }

  return { configure, loadMapApi, geocode, regeo, searchPoi, transit };
})();
