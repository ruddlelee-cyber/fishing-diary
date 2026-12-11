// 계산만 하는 함수 모음 (화면·저장과 무관). 브라우저에선 전역 Lib, node 테스트에선 require로 씀.
(function (root) {
  // ── 음력 일자 (Meeus 49장 삭 계산, 한국 표준시) ──
  const rad = d => d * Math.PI / 180;
  function newMoonJDE(k) {
    const T = k / 1236.85, T2 = T * T, T3 = T2 * T, T4 = T3 * T;
    const jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T2 - 0.00000015 * T3 + 0.00000000073 * T4;
    const E = 1 - 0.002516 * T - 0.0000074 * T2;
    const M = rad(2.5534 + 29.1053567 * k - 0.0000014 * T2 - 0.00000011 * T3);
    const Mp = rad(201.5643 + 385.81693528 * k + 0.0107582 * T2 + 0.00001238 * T3 - 0.000000058 * T4);
    const F = rad(160.7108 + 390.67050284 * k - 0.0016118 * T2 - 0.00000227 * T3 + 0.000000011 * T4);
    const Om = rad(124.7746 - 1.56375588 * k + 0.0020672 * T2 + 0.00000215 * T3);
    const s = Math.sin;
    return jde - 0.4072 * s(Mp) + 0.17241 * E * s(M) + 0.01608 * s(2 * Mp) + 0.01039 * s(2 * F)
      + 0.00739 * E * s(Mp - M) - 0.00514 * E * s(Mp + M) + 0.00208 * E * E * s(2 * M) - 0.00111 * s(Mp - 2 * F)
      - 0.00057 * s(Mp + 2 * F) + 0.00056 * E * s(2 * Mp + M) - 0.00042 * s(3 * Mp) + 0.00042 * E * s(M + 2 * F)
      + 0.00038 * E * s(M - 2 * F) - 0.00024 * E * s(2 * Mp - M) - 0.00017 * s(Om);
  }
  // shortcut: 주요 보정항만 써서 오차가 수 분이라 삭이 자정 직전·직후면 하루 틀릴 수 있음, 틀린 날이 나오면 천문연 음력 자료로 교체
  const nmDay = k => Math.floor(newMoonJDE(k) - 0.0008 - 2440587.5 + 9 / 24); // 1970-01-01(KST)부터 날 수, ΔT 약 69초 뺌
  const dayNum = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
  const dateOf = n => new Date(n * 864e5).toISOString().slice(0, 10);
  function lunarDay(s) {
    const n = dayNum(s);
    let k = Math.floor((n / 365.2425 - 30) * 12.3685);
    while (nmDay(k + 1) <= n) k++;
    while (nmDay(k) > n) k--;
    return n - nmDay(k) + 1;
  }
  // 서해 7물때식: 음력 1일=7물 … 7일=13물, 8일=조금, 9일=무시, 10일=1물 … 15일=6물 (16일부터 반복)
  const mulIndex = s => (lunarDay(s) - 1) % 15 + 1; // 1~15, 비슷한 물때 비교용
  function mulddae(s) {
    const k = mulIndex(s);
    return k <= 7 ? `${k + 6}물` : k === 8 ? '조금' : k === 9 ? '무시' : `${k - 9}물`;
  }

  // ── 사진 EXIF: 찍은 시각·GPS ──
  function readExif(buf) {
    try {
      const v = new DataView(buf);
      if (v.getUint16(0) !== 0xFFD8) return {};
      let o = 2;
      while (o + 10 < v.byteLength) {
        const marker = v.getUint16(o), len = v.getUint16(o + 2);
        if (marker === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) return parseTiff(v, o + 10);
        if ((marker & 0xFF00) !== 0xFF00 || marker === 0xFFDA) break;
        o += 2 + len;
      }
    } catch (e) { /* 깨진 파일은 정보 없음으로 */ }
    return {};
  }
  function parseTiff(v, t) {
    const le = v.getUint16(t) === 0x4949;
    const u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
    const ifd = p => { const n = u16(p), tags = {}; for (let i = 0; i < n; i++) tags[u16(p + 2 + i * 12)] = p + 2 + i * 12; return tags; };
    const ascii = e => {
      const n = u32(e + 4), p = n > 4 ? t + u32(e + 8) : e + 8;
      let s = ''; for (let i = 0; i < n; i++) { const c = v.getUint8(p + i); if (!c) break; s += String.fromCharCode(c); }
      return s;
    };
    const rats = e => { const p = t + u32(e + 8); return [0, 1, 2].map(i => u32(p + i * 8) / u32(p + i * 8 + 4)); };
    const out = {};
    const ifd0 = ifd(t + u32(t + 4));
    if (ifd0[0x8769]) {
      const ex = ifd(t + u32(ifd0[0x8769] + 8));
      const e = ex[0x9003] || ex[0x9004];
      if (e) out.taken = exifTime(ascii(e));
    }
    if (!out.taken && ifd0[0x0132]) out.taken = exifTime(ascii(ifd0[0x0132]));
    if (ifd0[0x8825]) {
      const g = ifd(t + u32(ifd0[0x8825] + 8));
      if (g[2] && g[4]) {
        const dms = a => a[0] + a[1] / 60 + a[2] / 3600;
        const ref = e => String.fromCharCode(v.getUint8(e + 8));
        let lat = dms(rats(g[2])), lon = dms(rats(g[4]));
        if (g[1] && ref(g[1]) === 'S') lat = -lat;
        if (g[3] && ref(g[3]) === 'W') lon = -lon;
        if (isFinite(lat) && isFinite(lon) && (lat || lon)) Object.assign(out, { lat, lon });
      }
    }
    return out;
  }
  // "2026:12:06 07:20:11" → "2026-12-06T07:20" (폰 현지 시각 그대로)
  function exifTime(s) {
    const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/.exec(s || '');
    return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}` : undefined;
  }

  // ── 날씨·바다 ──
  const DIRS = ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동', '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서'];
  const windDir = deg => DIRS[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
  function wxText(code) {
    if (code == null) return '';
    if (code === 0) return '맑음';
    if (code === 1) return '대체로 맑음';
    if (code === 2) return '구름 조금';
    if (code === 3) return '흐림';
    if (code <= 48) return '안개';
    if (code <= 57) return '이슬비';
    if (code <= 67) return '비';
    if (code <= 77) return '눈';
    if (code <= 82) return '소나기';
    if (code <= 86) return '눈 소나기';
    return '뇌우';
  }
  // 시간별 조위(1시간 간격)에서 만조·간조 찾기, 앞뒤 세 점으로 포물선 보간해 분 단위로
  function tideExtremes(levels) {
    const out = [];
    for (let i = 1; i < levels.length - 1; i++) {
      const [a, b, c] = [levels[i - 1], levels[i], levels[i + 1]];
      if (a == null || b == null || c == null) continue;
      const hi = b > a && b >= c, lo = b < a && b <= c;
      if (!hi && !lo) continue;
      const den = a - 2 * b + c;
      const dx = den ? (a - c) / (2 * den) : 0;
      out.push({ type: hi ? 'high' : 'low', hour: i + dx, level: b - (a - c) * dx / 4 });
    }
    return out;
  }
  const hhmm = h => { const m = Math.round(h * 60); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  const toHour = t => { const [h, m] = (t || '').split(':').map(Number); return isFinite(h) ? h + (m || 0) / 60 : null; };

  // 하루치 시간별 값에서 낚시한 시간대 요약
  function summarize(day, start, end) {
    const s = toHour(start) ?? 6, e = toHour(end) ?? 18;
    const hrs = [...Array(24).keys()].filter(h => h >= Math.floor(s) && h <= Math.ceil(e));
    const pick = arr => (arr ? hrs.map(h => arr[h]).filter(x => x != null) : []);
    const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
    const mid = Math.min(23, Math.round((s + e) / 2));
    const ws = pick(day.wind_speed_10m), wd = pick(day.wind_direction_10m);
    // 풍향은 벡터 평균 (350°와 10°의 평균이 0°가 되게)
    const vx = avg(wd.map(d => Math.sin(rad(d)))), vy = avg(wd.map(d => Math.cos(rad(d))));
    return {
      wave: pick(day.wave_height).length ? Math.max(...pick(day.wave_height)) : null,
      sst: avg(pick(day.sea_surface_temperature)),
      wind: avg(ws),
      windDir: wd.length ? windDir(Math.atan2(vx, vy) * 180 / Math.PI) : null,
      temp: avg(pick(day.temperature_2m)),
      weather: day.weather_code ? wxText(day.weather_code[mid]) : '',
      tide: day.sea_level_height_msl || null,
      extremes: day.sea_level_height_msl ? tideExtremes(day.sea_level_height_msl) : [],
    };
  }

  // ── 비슷한 조건 기록: 물때 ±1단계, 수온 ±1℃ ──
  function similarTrips(trip, all) {
    if (!trip.cond || trip.cond.sst == null) return null;
    const k = mulIndex(trip.date);
    const near = (a, b) => Math.min(Math.abs(a - b), 15 - Math.abs(a - b)) <= 1;
    const list = all.filter(t => t.id !== trip.id && t.cond && t.cond.sst != null
      && near(mulIndex(t.date), k) && Math.abs(t.cond.sst - trip.cond.sst) <= 1);
    const bySpecies = {};
    for (const t of list) for (const sp of new Set((t.catches || []).map(c => c.species).filter(Boolean))) bySpecies[sp] = (bySpecies[sp] || 0) + 1;
    return { count: list.length, bySpecies };
  }

  // 두 좌표 사이 거리(km)
  function distKm(a, b) {
    const R = 6371, dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  // ── 구글 지도 타임라인 내보내기 → 머문 곳 ──
  // 공개 형식 문서가 없어 오픈소스 파서 3곳 기준(조사/05): 아이폰은 배열, 좌표 "geo:37.1,126.2".
  // shortcut: 실물 파일을 아직 못 봄, 사용자가 내보낸 파일이 생기면 필드·시간 표기를 대조해 맞춤
  // 안드로이드식 {semanticSegments}·"37.1°, 126.2°"·{latLng}도 같은 코드로 읽힘
  function geo(v) {
    const s = typeof v === 'string' ? v : v && typeof v.latLng === 'string' ? v.latLng : '';
    const m = /(-?\d+(?:\.\d+)?)°?\s*,\s*(-?\d+(?:\.\d+)?)/.exec(s);
    if (!m) return null;
    const lat = +m[1], lon = +m[2];
    return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
  }
  // 시각 문자열 → 날짜·시각. 오프셋이 붙어 있으면 적힌 그대로(그 자리 시각), 아니면 이 기기 시각대로
  function localTime(s) {
    if (typeof s !== 'string') return null;
    const d = new Date(s);
    if (isNaN(d)) return null;
    const m = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d)[\d:.]*[+-]\d\d:?\d\d$/.exec(s);
    const p = n => String(n).padStart(2, '0');
    return { ms: +d, date: m ? m[1] : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: m ? m[2] : `${p(d.getHours())}:${p(d.getMinutes())}` };
  }
  // 파일 내용 → 머문 곳 목록. 타임라인 파일 모양이 아니면 null
  function timelineVisits(data) {
    const items = Array.isArray(data) ? data : data && Array.isArray(data.semanticSegments) ? data.semanticSegments : null;
    if (!items) return null;
    const out = [];
    for (const it of items) {
      const c = it && it.visit && it.visit.topCandidate;
      const ll = c && geo(c.placeLocation);
      const a = ll && localTime(it.startTime), b = a && localTime(it.endTime);
      if (!b || b.ms <= a.ms) continue;
      out.push({ ...ll, date: a.date, start: a.time, end: b.date === a.date ? b.time : '', mins: Math.round((b.ms - a.ms) / 6e4), type: typeof c.semanticType === 'string' ? c.semanticType : '' });
    }
    return out;
  }
  // 출조 후보: 1시간 넘게 머문 곳. 집·직장, 같은 날 이미 기록이 있는 곳(위치 없는 기록이거나 1.5km 안)은 뺌.
  // 예전 장소 1.5km 안이면 그 이름을 붙여 앞으로, 그다음 최근 날짜 순
  function tripCandidates(visits, trips, minMins = 60) {
    let dup = 0;
    const list = [];
    for (const v of visits) {
      if (v.mins < minMins || /HOME|WORK/i.test(v.type)) continue;
      if (trips.some(t => t.date === v.date && (t.lat == null || distKm(t, v) < 1.5))) { dup++; continue; }
      const near = trips.filter(t => t.lat != null && t.place).map(t => [distKm(t, v), t.place]).sort((x, y) => x[0] - y[0])[0];
      list.push({ ...v, place: near && near[0] < 1.5 ? near[1] : '' });
    }
    list.sort((x, y) => (!x.place - !y.place) || (y.date + y.start).localeCompare(x.date + x.start));
    return { list, dup };
  }

  // ── 바깥에서 온 파일(백업·공유)의 기록 모양 확인: 맞지 않는 건 버림(화면에 그대로 찍히는 값 포함) ──
  const okId = x => typeof x === 'string' && /^[\w-]{1,64}$/.test(x);
  function cleanTrip(t) {
    if (!t || !okId(t.id) || !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) return null;
    const arr = x => (Array.isArray(x) ? x : []);
    const hm = x => (typeof x === 'string' && /^\d\d:\d\d$/.test(x) ? x : '');
    const str = x => (typeof x === 'string' ? x : '');
    const ll = Number.isFinite(t.lat) && Number.isFinite(t.lon);
    return {
      id: t.id, date: t.date, start: hm(t.start), end: hm(t.end), place: str(t.place),
      lat: ll ? t.lat : null, lon: ll ? t.lon : null,
      skunk: !!t.skunk, memo: str(t.memo), rig: arr(t.rig).filter(r => typeof r === 'string'), photoIds: arr(t.photoIds).filter(okId),
      catches: arr(t.catches).filter(c => c && typeof c === 'object').map(c => ({ time: hm(c.time), species: str(c.species), size: str(c.size), released: !!c.released })),
      ...(t.cond && t.cond.raw && typeof t.cond.raw === 'object' ? { cond: t.cond } : {}),
    };
  }

  // ── 공유: 위치 흐리기 ──
  // 같은 자리(소수 4자리, 약 10m)는 늘 같은 곳으로 1~2km 옮김. 매번 다르게 옮기면 여러 번 받은 값의 평균으로 원래 자리가 드러나서.
  // salt는 폰마다 한 번 만든 임의 값이라 이 함수를 알아도 거꾸로 못 구함
  // shortcut: salt가 폰에만 있어 폰을 바꾸면 같은 자리가 다른 곳으로 옮겨짐, 문제가 되면 salt를 백업에 넣음
  function fnv(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0; return h / 4294967296; }
  function blurPoint(lat, lon, salt) {
    const k = `${salt}|${lat.toFixed(4)}|${lon.toFixed(4)}`;
    const ang = fnv(k + '|a') * 2 * Math.PI, km = 1 + fnv(k + '|d');
    const r4 = x => Math.round(x * 1e4) / 1e4;
    return { lat: r4(lat + km / 111.32 * Math.cos(ang)), lon: r4(lon + km / (111.32 * Math.cos(rad(lat))) * Math.sin(ang)) };
  }
  // 보낼 기록 하나: 정해진 칸만 고름. 날씨 자료의 key(날짜|위도|경도)는 정확한 자리가 남아서 뺌
  function shareTrip(t, { salt = null, photos = true } = {}) {
    const s = { id: t.id, date: t.date, start: t.start, end: t.end, place: t.place, lat: t.lat, lon: t.lon, skunk: !!t.skunk,
      catches: t.catches || [], rig: t.rig || [], memo: t.memo || '', photoIds: photos ? t.photoIds || [] : [] };
    if (t.cond && t.cond.raw) s.cond = { raw: t.cond.raw };
    if (salt && t.lat != null) Object.assign(s, blurPoint(t.lat, t.lon, salt), { blurred: true });
    return s;
  }
  // 받은 기록 하나(공유 파일·백업 공통). photosOf(photoIds) → 사진 data URL 목록(이미지만 남김)
  const isImg = d => typeof d === 'string' && d.startsWith('data:image/');
  const fromName = x => (typeof x === 'string' ? x.trim().slice(0, 20) : '') || '이름 없음';
  function sharedTrip(raw, photosOf) {
    const t = cleanTrip(raw);
    if (!t) return null;
    const { photoIds, cond, ...rest } = t;
    return { ...rest, ...(cond ? { cond: { raw: cond.raw } } : {}), blurred: !!raw.blurred, photos: photosOf(photoIds).filter(isImg) };
  }
  // 받은 공유 파일 → { from, trips(사진은 data URL 배열로 붙임) }. 공유 파일이 아니면 null
  function readShare(data) {
    if (!data || data.app !== 'fishing-diary' || data.kind !== 'share' || !Array.isArray(data.trips)) return null;
    const photos = (Array.isArray(data.photos) ? data.photos : []).filter(p => p && okId(p.id) && isImg(p.data));
    const trips = data.trips.map(raw => sharedTrip(raw, ids => ids.map(id => (photos.find(p => p.id === id) || {}).data))).filter(Boolean);
    return { from: fromName(data.from), trips };
  }
  // 백업 파일 안의 받은 기록 하나: { ...기록, from, receivedAt, photos: [data URL] }. 맞지 않으면 null
  function backupShared(x) {
    const t = sharedTrip(x, () => (Array.isArray(x.photos) ? x.photos : []));
    return t && { ...t, from: fromName(x.from), receivedAt: typeof x.receivedAt === 'string' ? x.receivedAt : '' };
  }

  const Lib = { lunarDay, mulIndex, mulddae, dayNum, dateOf, readExif, exifTime, windDir, wxText, tideExtremes, hhmm, toHour, summarize, similarTrips, distKm, timelineVisits, tripCandidates, okId, cleanTrip, blurPoint, shareTrip, readShare, backupShared };
  if (typeof module !== 'undefined') module.exports = Lib; else root.Lib = Lib;
})(this);
