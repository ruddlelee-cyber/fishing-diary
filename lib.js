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
  const toHour = t => { const m = /^(\d{1,2}):(\d{2})/.exec(typeof t === 'string' ? t : ''); return m ? +m[1] + +m[2] / 60 : null; }; // 빈 값은 null(0시가 아님)
  // 여러 날 조위에서 o번째 칸(그날 0시)부터 하루 안의 만조·간조: 앞뒤 날 칸까지 보고 찾아서 자정 근처도 빠지지 않게
  const exAt = (lv, o) => tideExtremes(lv).map(x => ({ ...x, hour: x.hour - o })).filter(x => x.hour >= 0 && x.hour < 24);

  // 낚시한 시간 범위(시): 시간이 비면 6~18시, 끝만 비면 18시(늦게 시작하면 시작+3시간, 23시까지), 끝이 시작보다 이르면 자정 넘긴 밤낚시(끝+24)
  function fishSpan(start, end) {
    const s0 = toHour(start), e0 = toHour(end), s = s0 ?? 6;
    let e = e0 ?? (s0 == null ? 18 : Math.min(23, Math.max(18, s + 3)));
    if (e < s) e = s0 != null && e0 != null ? e + 24 : s;
    return { s, e };
  }
  // 시간별 값에서 낚시한 시간대 요약. off = 그날 0시 칸(기록은 전날부터 사흘을 받아 둠, 예전 기록·출조지 화면은 0). 밤낚시는 다음 날 칸까지 씀
  function summarize(day, start, end) {
    const o = Number.isInteger(day.off) ? day.off : 0;
    const { s, e } = fishSpan(start, end);
    const hrs = [];
    for (let h = Math.floor(s); h <= Math.ceil(e); h++) hrs.push(h + o);
    const pick = arr => (Array.isArray(arr) ? hrs.map(h => arr[h]).filter(x => typeof x === 'number' && isFinite(x)) : []);
    const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
    const mid = o + Math.round((s + e) / 2);
    const ws = pick(day.wind_speed_10m), wd = pick(day.wind_direction_10m), lv = Array.isArray(day.sea_level_height_msl) ? day.sea_level_height_msl : null;
    // 풍향은 벡터 평균 (350°와 10°의 평균이 0°가 되게)
    const vx = avg(wd.map(d => Math.sin(rad(d)))), vy = avg(wd.map(d => Math.cos(rad(d))));
    return {
      wave: pick(day.wave_height).length ? Math.max(...pick(day.wave_height)) : null,
      sst: avg(pick(day.sea_surface_temperature)),
      wind: avg(ws),
      windDir: wd.length ? windDir(Math.atan2(vx, vy) * 180 / Math.PI) : null,
      temp: avg(pick(day.temperature_2m)),
      weather: Array.isArray(day.weather_code) ? wxText(day.weather_code[mid]) : '',
      tide: lv ? lv.slice(o, o + 24) : null,
      extremes: lv ? exAt(lv, o) : [],
    };
  }

  // ── 비슷한 조건 기록: 물때 ±1단계, 수온 ±1℃ ──
  // 수온은 저장해 둔 값 대신 원자료·시간으로 다시 셈(예전에 잘못 셈해 둔 값이 남아 있어도 맞게, 12-12 재검수 N2)
  const sstOf = t => (!t.cond ? null : t.cond.raw ? summarize(t.cond.raw, t.start, t.end).sst : t.cond.sst ?? null);
  function similarTrips(trip, all) {
    const base = sstOf(trip);
    if (base == null) return null;
    const k = mulIndex(trip.date);
    const near = (a, b) => Math.min(Math.abs(a - b), 15 - Math.abs(a - b)) <= 1;
    const list = all.filter(t => { if (t.id === trip.id || !near(mulIndex(t.date), k)) return false; const v = sstOf(t); return v != null && Math.abs(v - base) <= 1; });
    const bySpecies = {};
    for (const t of list) if (!t.skunk) for (const sp of new Set((t.catches || []).map(c => c.species).filter(Boolean))) bySpecies[sp] = (bySpecies[sp] || 0) + 1;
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
  const okDate = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && dateOf(dayNum(x)) === x; // 있는 날짜만(2026-13-45 버림)
  // 기록에 붙여 둔 날씨·바다 원자료(Open-Meteo 시간별): 아는 칸의 숫자 배열만 남김
  const RAW_KEYS = ['wave_height', 'sea_surface_temperature', 'sea_level_height_msl', 'temperature_2m', 'weather_code', 'wind_speed_10m', 'wind_direction_10m'];
  function cleanCond(c) {
    if (!c || typeof c !== 'object' || !c.raw || typeof c.raw !== 'object') return null;
    const raw = {};
    for (const k of RAW_KEYS) if (Array.isArray(c.raw[k]) && c.raw[k].length <= 96) raw[k] = c.raw[k].map(x => (typeof x === 'number' && isFinite(x) ? x : null));
    if (!Object.keys(raw).length) return null;
    if (c.raw.off === 24) raw.off = 24;
    const s40 = x => (typeof x === 'string' ? x.slice(0, 40) : '');
    return { ...(s40(c.key) && { key: s40(c.key) }), ...(s40(c.fetchedAt) && { fetchedAt: s40(c.fetchedAt) }), ...(Number.isFinite(c.sst) && { sst: c.sst }), raw };
  }
  function cleanTrip(t) {
    if (!t || !okId(t.id) || !okDate(t.date)) return null;
    const arr = x => (Array.isArray(x) ? x : []);
    const hm = x => (typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x) ? x : '');
    const str = x => (typeof x === 'string' ? x : '');
    const ll = Number.isFinite(t.lat) && Number.isFinite(t.lon) && Math.abs(t.lat) <= 90 && Math.abs(t.lon) <= 180;
    return {
      id: t.id, date: t.date, start: hm(t.start), end: hm(t.end), place: str(t.place),
      lat: ll ? t.lat : null, lon: ll ? t.lon : null,
      skunk: !!t.skunk, memo: str(t.memo), rig: arr(t.rig).filter(r => typeof r === 'string'), photoIds: arr(t.photoIds).filter(okId),
      catches: arr(t.catches).filter(c => c && typeof c === 'object').map(c => ({ time: hm(c.time), species: str(c.species), size: str(c.size), released: !!c.released })),
      ...(cleanCond(t.cond) ? { cond: cleanCond(t.cond) } : {}),
      ...(cleanFish(t.fish) ? { fish: cleanFish(t.fish) } : {}),
      ...(cleanTideK(t.tideK) ? { tideK: cleanTideK(t.tideK) } : {}),
    };
  }

  // ── 공유: 위치 흐리기 ──
  // 처음 보낸 자리에서 300m 안이면 늘 같은 곳으로 1~2km 옮김. 기록마다 다르게 옮기면 여러 번 받은 값의 평균으로 원래 자리가 드러나서
  // (전에는 10m만 달라도 따로 옮겨서, 50m 안의 기록 50건이면 평균이 0.23km까지 좁혀졌음).
  // spots: [위도, 경도, 옮긴 위도, 옮긴 경도] 목록. 새 자리면 여기에 더하니 부른 쪽이 저장해 둘 것. 옮길 값은 무작위라 이 함수를 알아도 거꾸로 못 구함
  // shortcut: spots가 폰에만 있어 폰을 바꾸면 같은 자리가 다른 곳으로 옮겨짐, 문제가 되면 백업에 넣음
  const rnd = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
  function blurPoint(lat, lon, spots) {
    const r4 = x => Math.round(x * 1e4) / 1e4;
    let a = spots.find(s => distKm({ lat: s[0], lon: s[1] }, { lat, lon }) <= 0.3);
    if (!a) {
      const ang = rnd() * 2 * Math.PI, km = 1.3 + 0.4 * rnd(); // 처음 자리에서 1.3~1.7km = 300m 안의 다른 자리에서 1~2km
      a = [r4(lat), r4(lon), r4(lat + km / 111.32 * Math.cos(ang)), r4(lon + km / (111.32 * Math.cos(rad(lat))) * Math.sin(ang))];
      spots.push(a);
    }
    return { lat: a[2], lon: a[3] };
  }
  // 보낼 기록 하나: 정해진 칸만 고름. 날씨 자료의 key(날짜|위도|경도)는 정확한 자리가 남아서 뺌
  function shareTrip(t, { spots = null, photos = true, salt } = {}) { // spots를 주면 위치를 흐림
    if (salt && t.lat != null) throw new Error('옛 app.js와 섞임'); // 올린 직후 옛 app.js가 남아 salt로 부르면 원래 좌표가 나가서, 파일을 못 만들게 막음
    const s = { id: t.id, date: t.date, start: t.start, end: t.end, place: t.place, lat: t.lat, lon: t.lon, skunk: !!t.skunk,
      catches: t.catches || [], rig: t.rig || [], memo: t.memo || '', photoIds: photos ? t.photoIds || [] : [] };
    if (t.cond && t.cond.raw) s.cond = { raw: t.cond.raw };
    if (spots && t.lat != null) Object.assign(s, blurPoint(t.lat, t.lon, spots), { blurred: true });
    return s;
  }
  // 받은 기록 하나(공유 파일·백업 공통). photosOf(photoIds) → 사진 data URL 목록(이미지만 남김)
  const isImg = d => typeof d === 'string' && d.startsWith('data:image/');
  const fromName = x => (typeof x === 'string' ? x.trim().slice(0, 20) : '') || '이름 없음';
  function sharedTrip(raw, photosOf) {
    const t = cleanTrip(raw);
    if (!t) return null;
    const { photoIds, cond, fish, tideK, ...rest } = t; // 예보지점·거리는 보내지 않으니 받아도 버림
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

  // ── 국립해양조사원(공공데이터포털) 응답 ──
  // 정상은 header.resultCode '00'(자료 없음 '03'), 키 오류는 OpenAPI_ServiceResponse로 옴(JSON 또는 XML)
  // 실제 JSON은 맨 바깥에 response 칸 없이 header·body가 옴(12-12 실제 키로 확인). 활용가이드 예제 모양(response 안)도 받음
  const KHOA_ERR = { 20: '서비스 접근 거부(키나 활용신청 확인)', 22: '오늘 호출 한도를 넘었어', 23: '잠깐 사이 호출이 몰렸어. 조금 뒤에 다시 해 줘', 30: '등록되지 않은 키야', 31: '기한이 지난 키야', 32: '등록되지 않은 IP' };
  function khoaItems(text) {
    let j;
    try { j = JSON.parse(text); } catch {
      const tag = n => (new RegExp(`<${n}>([^<]*)</${n}>`).exec(String(text)) || [])[1];
      if (tag('returnReasonCode') != null) j = { OpenAPI_ServiceResponse: { cmmMsgHeader: { returnReasonCode: tag('returnReasonCode'), returnAuthMsg: tag('returnAuthMsg') } } };
      else return { error: '응답 형식이 달라' };
    }
    const res = j && (j.response || j), h = res && res.header;
    if (h) {
      const code = String(h.resultCode).padStart(2, '0');
      if (code !== '00' && code !== '03') return { error: String(h.resultMsg || code) };
      const it = (res.body && res.body.items && res.body.items.item) || [];
      return { items: (Array.isArray(it) ? it : [it]).filter(x => x && typeof x === 'object') }; // 한 건이면 배열이 아니게 올 수 있음
    }
    const m = j && j.OpenAPI_ServiceResponse && j.OpenAPI_ServiceResponse.cmmMsgHeader;
    if (m) return { error: KHOA_ERR[+m.returnReasonCode] || String(m.returnAuthMsg || m.errMsg || '알 수 없는 오류') };
    return { error: '응답 형식이 달라' };
  }
  // 바다낚시지수 5단계 이름 → 1~5 (모르는 이름은 0, 화면엔 받은 글자 그대로)
  const FISH_LV = ['매우나쁨', '나쁨', '보통', '좋음', '매우좋음'];
  const fishLevel = s => FISH_LV.indexOf(String(s || '').replace(/\s/g, '')) + 1;
  // 바다낚시지수 항목 → 날짜순 [{ date, mul, sp: [{ name, am, pm }] }] (선상은 대상어가 '-'라 '전체')
  function fishDays(items) {
    const days = new Map();
    for (const it of items) {
      const date = String(it.predcYmd || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const d = days.get(date) || { date, mul: String(it.tdlvHrCn || ''), sp: new Map() };
      const name = it.seafsTgfshNm && it.seafsTgfshNm !== '-' ? String(it.seafsTgfshNm).slice(0, 20) : '전체';
      const s = d.sp.get(name) || { name, am: '', pm: '' };
      // 사흘째부터는 오전·오후 대신 '일'(하루 전체) 한 값이 옴(12-12 확인). am 칸에 두고, 화면엔 오전이라 쓰지 않음(lvTile)
      s[it.predcNoonSeCd === '오후' ? 'pm' : 'am'] = String(it.totalIndex || '').slice(0, 10);
      d.sp.set(name, s);
      days.set(date, d);
    }
    return [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).map(d => ({ ...d, sp: [...d.sp.values()] }));
  }
  // 조석예보(고, 저조) 항목 → 그날 [{ type, time: 'HH:MM', cm }] 시각순. 극치구분 1·3 고조, 2·4 저조
  function tideHL(items, date) {
    return items.map(it => {
      const m = /^(\d{4})-?(\d{2})-?(\d{2})[ T]?(\d{2}):?(\d{2})/.exec(String(it.predcDt || ''));
      const se = +it.extrSe, cm = parseFloat(it.predcTdlvVl);
      if (!m || (date && `${m[1]}-${m[2]}-${m[3]}` !== date) || ![1, 2, 3, 4].includes(se)) return null;
      return { type: se % 2 ? 'high' : 'low', time: `${m[4]}:${m[5]}`, cm: Number.isFinite(cm) ? cm : null };
    }).filter(Boolean).sort((a, b) => a.time.localeCompare(b.time));
  }
  // 지점표([이름·코드…, 위도, 경도])에서 가장 가까운 곳 → { row, dist(km) }. 좌표 없는 줄은 건너뜀
  function nearest(rows, lat, lon) {
    let best = null;
    for (const r of rows) {
      const [la, lo] = r.slice(-2);
      if (la == null) continue;
      const d = distKm({ lat, lon }, { lat: la, lon: lo });
      if (!best || d < best.dist) best = { row: r, dist: d };
    }
    return best;
  }
  // 막힌 곳 알림 하나(막힌곳_표시/개발/기능저장_제약.md 5절 11): rows = [{ id, ban, lat, lon }]. 0.5km 안에서 출입 금지가 먼저, 그다음 나머지(확인 필요·구굴도 둘)를 가까운 순 → { id, dist } 또는 null
  function blockNear(rows, lat, lon, km = 0.5) {
    if (lat == null || lon == null) return null;
    const hit = rows.map(r => ({ r, dist: distKm({ lat, lon }, r) })).filter(x => x.dist <= km);
    hit.sort((a, b) => (b.r.ban ? 1 : 0) - (a.r.ban ? 1 : 0) || a.dist - b.dist);
    return hit.length ? { id: hit[0].r.id, dist: hit[0].dist, ids: hit.map(x => x.r.id) } : null; // ids: 걸린 곳 전부(같은 순서), 한 칸에 구역 이름을 늘어놓을 때
  }
  // ── 출조지 목록: 조석 예보지점 중 서해 76·남해 47·동해 27곳(12-12, 사용자 "서해 전부" → "동해와 남해도 넣어줘").
  // 서해는 위도로 나누고 경계(대산·삼길포항은 충남, 어청도는 전북)는 손으로 맞춤, 북→남. 남해는 땅끝 쪽~부산(서→동), 동해는 고성~울산(북→남).
  // 뺀 것: 관측용 '○○초'·도농탄·속초등표·독도·이어도, 제주 6곳(사용자가 말 안 함)
  const REGIONS = {
    '경기·인천': ['DT_0059', 'DT_0036', 'DT_0064', 'DT_0032', 'SO_1257', 'SO_0539', 'DT_0060', 'SO_1256', 'DT_0058', 'DT_0044', 'SO_0554', 'DT_0001', 'SO_1258',
      'DT_0093', 'DT_0052', 'SO_1282', 'SO_1259', 'DT_0043', 'DT_0065', 'DT_0038', 'DT_0008', 'SO_0562', 'SO_1268', 'SO_0564', 'SO_0563', 'DT_0002'],
    '충남': ['DT_0017', 'SO_1270', 'DT_0050', 'SO_0699', 'SO_1271', 'DT_0067', 'SO_0574', 'SO_1260', 'DT_0025', 'SO_0700', 'SO_1261', 'SO_1252', 'DT_0051', 'SO_1269', 'DT_0024'],
    '전북': ['DT_0037', 'DT_0018', 'SO_0547', 'SO_1253', 'SO_1262', 'DT_0068', 'SO_1263'],
    '전남 서해': ['DT_0003', 'SO_1264', 'SO_0538', 'SO_1265', 'SO_1251', 'DT_0066', 'SO_0752', 'SO_0631', 'SO_0566', 'SO_1278', 'DT_0007', 'DT_0035', 'SO_1248', 'SO_0701',
      'SO_0576', 'SO_0548', 'SO_0753', 'SO_0537', 'SO_0567', 'SO_0754', 'SO_1255', 'DT_0028', 'SO_0555', 'SO_0702', 'SO_1249', 'DT_0094', 'SO_1254', 'SO_0577'],
    '남해': ['SO_1279', 'SO_0740', 'SO_0703', 'SO_0704', 'SO_0755', 'DT_0027', 'SO_0756', 'SO_0705', 'SO_0706', 'SO_0551', 'SO_0739', 'SO_0761', 'SO_0549', 'SO_0707',
      'SO_0757', 'DT_0031', 'DT_0026', 'SO_1250', 'SO_0550', 'DT_0092', 'SO_1266', 'SO_0758', 'SO_0568', 'DT_0049', 'DT_0016', 'SO_0709', 'SO_0708', 'SO_0710',
      'SO_0711', 'SO_0326', 'DT_0061', 'SO_0712', 'SO_0569', 'SO_0759', 'DT_0014', 'SO_0570', 'SO_0578', 'DT_0062', 'SO_0552', 'DT_0054', 'DT_0029', 'SO_0571',
      'DT_0056', 'DT_0063', 'SO_1272', 'DT_0005', 'SO_0553'],
    '동해': ['SO_0731', 'SO_1274', 'SO_1275', 'SO_1276', 'DT_0012', 'SO_0732', 'SO_1283', 'SO_0733', 'DT_0006', 'DT_0057', 'DT_0013', 'SO_1280', 'SO_0734', 'SO_1273',
      'SO_1281', 'SO_0540', 'SO_0735', 'SO_0760', 'DT_0011', 'SO_0736', 'SO_0737', 'DT_0091', 'SO_1267', 'SO_0573', 'SO_0572', 'DT_0020', 'SO_0581'],
  };
  const coastSpots = () => Object.entries(REGIONS).flatMap(([region, codes]) => codes.map(c => TIDE_STN.find(r => r[0] === c)).filter(Boolean)
    .map(([id, name, lat, lon]) => ({ id, name, lat, lon, region })));
  // Open-Meteo 여러 날 시간별 값(time 'YYYY-MM-DDTHH:MM')에서 그날 24칸만 → summarize와 같은 모양. 그날이 없으면 null
  function dayHours(hourly, date) {
    const i = hourly && Array.isArray(hourly.time) ? hourly.time.findIndex(t => String(t).startsWith(date)) : -1;
    if (i < 0) return null;
    const day = {};
    for (const [k, v] of Object.entries(hourly)) if (k !== 'time' && Array.isArray(v)) day[k] = v.slice(i, i + 24);
    return day;
  }
  // 여러 날 시간별 조위에서 그날 만조·간조(앞뒤 날 칸까지 봄). 그날이 없으면 []
  function dayExtremes(hourly, date) {
    const i = hourly && Array.isArray(hourly.time) ? hourly.time.findIndex(t => String(t).startsWith(date)) : -1;
    return i < 0 || !Array.isArray(hourly.sea_level_height_msl) ? [] : exAt(hourly.sea_level_height_msl, i);
  }
  // 하루 범위: 바람·파고 [최소, 최대], 풍향(벡터 평균)·수온(평균)은 summarize로
  function dayRange(day) {
    const s = summarize(day, '00:00', '23:00'), mm = a => { const v = (a || []).filter(x => x != null); return v.length ? [Math.min(...v), Math.max(...v)] : null; };
    return { wind: mm(day.wind_speed_10m), windDir: s.windDir, wave: mm(day.wave_height), sst: s.sst };
  }
  // 3시간 간격 표(0~21시)
  const at = (a, h) => (a && a[h] != null ? a[h] : null);
  const rows3 = day => [0, 3, 6, 9, 12, 15, 18, 21].map(h => ({ h, weather: wxText(at(day.weather_code, h)), temp: at(day.temperature_2m, h), wind: at(day.wind_speed_10m, h),
    windDir: at(day.wind_direction_10m, h) == null ? null : windDir(day.wind_direction_10m[h]), wave: at(day.wave_height, h), sst: at(day.sea_surface_temperature, h) }));
  // 그날 어종 중 오전·오후 높은 단계가 가장 높은 어종 하나(같으면 앞 순서) → { s, v }
  const bestFish = sp => (sp || []).reduce((b, s) => { const v = Math.max(fishLevel(s.am), fishLevel(s.pm)); return !b || v > b.v ? { s, v } : b; }, null);
  // 어종별 칸 순서(사용자 "공공 단계 그대로 어종별 칸으로 보여 줘", 12-25): 오전·오후 중 높은 단계 순, 같으면 받은 순서(sort는 안정 정렬)
  const sortSp = sp => [...(sp || [])].sort((x, y) => Math.max(fishLevel(y.am), fishLevel(y.pm)) - Math.max(fishLevel(x.am), fishLevel(x.pm)));
  // 비교 화면 종합 1등: rows는 곳마다 [바람, 파고, 수온, 입질]. 항목마다 순위(같은 값은 같은 순위)를 더해 합이 가장 작은 곳.
  // 한 곳이라도 빈 항목은 다 같이 빼고(used에 안 들어감), 두 곳 미만이거나 쓸 항목이 없으면 top은 빈 배열.
  const overallTop = rows => {
    const up = [false, false, true, true], used = [0, 1, 2, 3].filter(k => rows.every(r => Number.isFinite(r[k])));
    if (rows.length < 2 || !used.length) return { top: [], used: [] };
    const sum = rows.map(r => used.reduce((a, k) => a + 1 + rows.filter(o => up[k] ? o[k] > r[k] : o[k] < r[k]).length, 0));
    const m = Math.min(...sum);
    return { top: sum.flatMap((v, j) => v === m ? [j] : []), used };
  };
  // 내 출조지(설정·백업으로 오가는 값) 모양 확인. 내가 찍은 포인트는 구분·수심·바닥·좋은 물때·메모를 더 가질 수 있음(사용자 "A", 12-12)
  const SPOT_TX = { kind: 20, depth: 40, bottom: 40, tide: 40, memo: 300 };
  // 월 합계(사용자 "하루에 여러 포인트 다닐땐 어떻게 남김?", ⑥-K): 출조·꽝은 날 수(그날 다 합쳐 0마리면 꽝), 포인트는 장소 이름이 다른 곳 수(이름 없는 기록은 안 셈)
  const monthSum = (trips, sp) => { // sp: 그 어종만 셈(skunkDays = 그 어종을 못 잡은 날)
    const n = t => (t.skunk ? 0 : (t.catches || []).filter(c => !sp || c.species === sp).length), day = {};
    for (const t of trips) day[t.date] = (day[t.date] || 0) + n(t);
    return { days: Object.keys(day).length, places: new Set(trips.map(t => t.place).filter(Boolean)).size,
      fish: trips.reduce((a, t) => a + n(t), 0), skunkDays: Object.values(day).filter(v => !v).length };
  };
  // 돌아보기: 장소 이름마다 월 합계와 같은 셈, 조과 → 출조일 많은 순. monthsTo: 그 달까지 n달
  const placeSums = (trips, sp) => {
    const by = new Map();
    for (const t of trips) by.set(t.place || '', [...(by.get(t.place || '') || []), t]);
    return [...by].map(([name, ts]) => ({ name, trips: ts, ...monthSum(ts, sp) })).sort((a, b) => b.fish - a.fish || b.days - a.days);
  };
  const monthsTo = (ym, n) => Array.from({ length: n }, (_, i) => {
    const m = +ym.slice(0, 4) * 12 + +ym.slice(5) - n + i;
    return `${Math.floor(m / 12)}-${String(m % 12 + 1).padStart(2, '0')}`;
  });
  // 분석 칸(12-27 사용자 승인, 분석칸/기획.md): 내 기록만 셈. 출조 예정은 부르는 쪽에서 뺌. hit = 잡은 날, 날 수는 monthSum과 같은 셈
  const ANA_DAYS = 10, ANA_MONTH = 3; // 출조가 이만큼 쌓여야 '잘 나온 달·조건'을 말함 / 그 달 출조가 이보다 적으면 흐리게, 1등에서 뺌
  const hitSum = (trips, sp) => { const s = monthSum(trips, sp); return { days: s.days, hit: s.days - s.skunkDays, fish: s.fish }; };
  const enoughDays = trips => monthSum(trips).days >= ANA_DAYS;
  // 계절: 모든 해의 같은 달을 합쳐 출조 하루 평균 마릿수(avg). days 0 = 안 간 달
  const seasonSums = (trips, sp) => Array.from({ length: 12 }, (_, i) => {
    const s = hitSum(trips.filter(t => +t.date.slice(5, 7) === i + 1), sp);
    return { month: i + 1, ...s, avg: s.days ? s.fish / s.days : 0, few: s.days < ANA_MONTH };
  });
  const bestMonth = (trips, sp) => (!enoughDays(trips) ? null
    : seasonSums(trips, sp).filter(m => !m.few && m.fish).sort((a, b) => b.avg - a.avg || b.hit / b.days - a.hit / a.days)[0] || null);
  // 물때 셋(mulIndex 다섯씩): 사리 무렵 5~9물, 조금 무렵 13물~2물, 나머지 중간
  const tideName = date => { const k = mulIndex(date); return k <= 3 || k >= 14 ? '사리 무렵' : k >= 7 && k <= 11 ? '조금 무렵' : '중간'; };
  const hourName = time => ['새벽', '오전', '오후', '밤'][Math.floor(+time.slice(0, 2) / 6)];
  // 조건별: 채비는 많이 쓴 순(한 번 써서 한 번 잡은 채비가 맨 위로 안 오게). 잡은 시각은 못 잡은 시간을 알 수 없어 마릿수만
  const condSums = (trips, sp) => {
    const group = (names, of) => names.map(name => ({ name, ...hitSum(trips.filter(t => of(t).includes(name)), sp) })).filter(r => r.days);
    const times = trips.flatMap(t => (t.skunk ? [] : t.catches || [])).filter(c => c.time && (!sp || c.species === sp)).map(c => hourName(c.time));
    return { tide: group(['조금 무렵', '중간', '사리 무렵'], t => [tideName(t.date)]),
      hour: ['새벽', '오전', '오후', '밤'].map(name => ({ name, fish: times.filter(x => x === name).length })),
      rig: group([...new Set(trips.flatMap(t => t.rig || []))], t => t.rig || []).sort((a, b) => b.days - a.days || b.hit - a.hit) };
  };
  // 한 해 결산: 그 해 기록만 넘겨받음. 크기는 글자로 저장돼 있어 숫자로 바꿔 견줌
  const yearSum = trips => {
    const big = trips.flatMap(t => (t.skunk ? [] : t.catches || [])).filter(c => parseFloat(c.size) > 0).sort((a, b) => parseFloat(b.size) - parseFloat(a.size))[0];
    const top = placeSums(trips).filter(p => p.name).sort((a, b) => b.days - a.days || b.fish - a.fish)[0];
    return { ...hitSum(trips), big: big ? { species: big.species, size: big.size } : null, place: top ? { name: top.name, days: top.days } : null, month: bestMonth(trips) };
  };
  const cleanSpot = s => {
    if (!(s && typeof s === 'object' && typeof s.id === 'string' && s.id && typeof s.name === 'string' && s.name.trim()
      && Number.isFinite(s.lat) && Number.isFinite(s.lon) && Math.abs(s.lat) <= 90 && Math.abs(s.lon) <= 180)) return null;
    const o = { id: s.id.slice(0, 60), name: s.name.trim().slice(0, 40), lat: s.lat, lon: s.lon };
    for (const [k, n] of Object.entries(SPOT_TX)) if (typeof s[k] === 'string' && s[k].trim()) o[k] = s[k].trim().slice(0, n);
    if (s.off === true) o.off = true; // 별표만 뺀 내 포인트(정보는 남김)
    return o;
  };
  // 좋은 물때 글 → 그날 시각 구간 [[시작, 끝], …](시간, 0~24). 물 흐름 말(초들물~중날물, 들물, 만조 전후 …)만 셈.
  // 날짜로 말하는 것(조금·사리·n물), 상관없음, 들물·날물 둘 다(하루 내내)는 []. ex = 그날 만조·간조 [{ type, hour }]
  // 물 흐름 위치: 간조 0 → 만조 1 → 다음 간조 2, 초·중·끝은 그 사이를 셋으로 나눔
  const PH = { 간조: [0, 0], 초들물: [0, 1 / 3], 중들물: [1 / 3, 2 / 3], 끝들물: [2 / 3, 1], 들물: [0, 1], 만조: [1, 1], 초날물: [1, 4 / 3], 중날물: [4 / 3, 5 / 3], 끝날물: [5 / 3, 2], 날물: [1, 2] };
  const PW = '(초들물|중들물|끝들물|들물|초날물|중날물|끝날물|날물|만조|간조)', PRE = new RegExp(`^${PW}(?:~${PW})?(?:전후)?$`);
  function tideWindows(text, ex) {
    const t = String(text || '').replace(/썰물/g, '날물').replace(/중날(?!물)/g, '중날물').replace(/만조시/g, '만조').replace(/\s/g, '').replace(/전·후/g, '전후');
    const seq = (Array.isArray(ex) ? ex : []).filter(e => e && Number.isFinite(e.hour) && (e.type === 'high' || e.type === 'low')).map(e => ({ type: e.type, hour: e.hour })).sort((a, b) => a.hour - b.hour);
    if (!seq.length || seq.some((e, i) => i && e.type === seq[i - 1].type)) return []; // 만조·간조가 번갈아 오지 않으면(빠진 값) 셈 안 함
    const HALF = 6.21; // 만조↔간조 평균 시간. 그날 밖(앞뒤 날)의 만조·간조를 짐작할 때만 씀
    const flip = e => (e.type === 'high' ? 'low' : 'high');
    while (seq[0].hour > -2 * HALF) seq.unshift({ type: flip(seq[0]), hour: seq[0].hour - HALF });
    while (seq[seq.length - 1].hour < 24 + 2 * HALF) seq.push({ type: flip(seq[seq.length - 1]), hour: seq[seq.length - 1].hour + HALF });
    const spans = [], pts = new Set();
    let flood = false, ebb = false;
    for (const part of t.split('·')) {
      if (part === '정조전후') { pts.add('high'); pts.add('low'); continue; }
      const m = PRE.exec(part);
      if (!m) continue; // 날짜로 말하는 것·상관없음
      if (!m[2] && (m[1] === '만조' || m[1] === '간조')) { pts.add(m[1] === '만조' ? 'high' : 'low'); continue; }
      if (!m[2]) { flood = flood || m[1] === '들물'; ebb = ebb || m[1] === '날물'; }
      const a = PH[m[1]][0]; let b = PH[m[2] || m[1]][1];
      if (b <= a) b += 2;
      spans.push([a, b]);
    }
    if (flood && ebb) return [];
    // i번째 간조부터 물 흐름 위치 p를 시각으로(2를 넘으면 다음 간조부터)
    const at = (i, p) => {
      while (p > 2 && seq[i + 2]) { i += 2; p -= 2; }
      const L0 = seq[i], H = seq[i + 1], L2 = seq[i + 2];
      if (!H || !L2 || H.type !== 'high' || L2.type !== 'low') return null;
      return p <= 1 ? L0.hour + p * (H.hour - L0.hour) : H.hour + (p - 1) * (L2.hour - H.hour);
    };
    const out = [], add = (a, b) => { a = Math.max(0, a); b = Math.min(24, b); if (b > a) out.push([a, b]); };
    seq.forEach((e, i) => {
      if (e.type === 'low') for (const [a, b] of spans) { const s = at(i, a), f = at(i, b); if (s != null && f != null) add(s, f); }
      if (pts.has(e.type)) add(e.hour - 1, e.hour + 1);
    });
    out.sort((x, y) => x[0] - y[0]);
    return out.reduce((m, w) => { const l = m[m.length - 1]; if (l && w[0] <= l[1]) l[1] = Math.max(l[1], w[1]); else m.push(w); return m; }, []);
  }

  // 기록에 붙여 둔 예보(백업으로 오가는 값) 모양 확인
  function cleanFish(f) {
    if (!f || typeof f !== 'object' || typeof f.point !== 'string' || !Array.isArray(f.sp)) return null;
    const s10 = x => (typeof x === 'string' ? x.slice(0, 10) : '');
    return { point: f.point.slice(0, 40), gubun: f.gubun === '선상' ? '선상' : '갯바위', date: okDate(f.date) ? f.date : '', dist: Number.isFinite(f.dist) ? f.dist : null,
      sp: f.sp.filter(s => s && typeof s.name === 'string').map(s => ({ name: s.name.slice(0, 20), am: s10(s.am), pm: s10(s.pm) })) };
  }
  function cleanTideK(k) {
    if (!k || typeof k !== 'object' || typeof k.name !== 'string' || !Array.isArray(k.ex)) return null;
    const ex = k.ex.filter(e => e && (e.type === 'high' || e.type === 'low') && typeof e.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(e.time))
      .map(e => ({ type: e.type, time: e.time, cm: Number.isFinite(e.cm) ? e.cm : null }));
    return ex.length ? { key: typeof k.key === 'string' ? k.key.slice(0, 40) : '', name: k.name.slice(0, 20), dist: Number.isFinite(k.dist) ? k.dist : null, ex } : null;
  }

  // ── 지점표: 이름·코드는 활용가이드(조석예보 고저조 261106, 바다낚시지수 261022), 좌표는 API 응답에서 받아 넣음 ──
  // <stations>
  // 좌표는 2026-12-12 실제 키로 받은 응답의 lat·lot(조석 166곳, 바다낚시지수 갯바위 34·선상 15곳)
  const TIDE_STN = [
    ["DT_0001","인천",37.45194,126.59222],["DT_0002","평택",36.96694,126.82277],["DT_0003","영광",35.42611,126.42055],["DT_0004","제주",33.5275,126.54305],
    ["DT_0005","부산",35.09638,129.03527],["DT_0006","묵호",37.55027,129.11638],["DT_0007","목포",34.77972,126.37555],["DT_0008","안산",37.19222,126.64722],
    ["DT_0010","서귀포",33.24,126.56166],["DT_0011","후포",36.6775,129.45305],["DT_0012","속초",38.20722,128.59416],["DT_0013","울릉도",37.49138,130.91361],
    ["DT_0014","통영",34.82777,128.43472],["DT_0016","여수",34.74722,127.76555],["DT_0017","대산",37.0075,126.35277],["DT_0018","군산",35.97555,126.56305],
    ["DT_0020","울산",35.50194,129.38722],["DT_0021","추자도",33.96194,126.30027],["DT_0022","성산포",33.47472,126.92777],["DT_0023","모슬포",33.21444,126.25111],
    ["DT_0024","장항",36.00694,126.6875],["DT_0025","보령",36.40638,126.48611],["DT_0026","고흥발포",34.48111,127.34277],["DT_0027","완도",34.31555,126.75972],
    ["DT_0028","진도",34.37777,126.30861],["DT_0029","거제도",34.80138,128.69916],["DT_0031","거문도",34.02833,127.30888],["DT_0032","강화대교",37.73194,126.52222],
    ["DT_0035","흑산도",34.68416,125.43555],["DT_0036","대청도",37.82522,124.71805],["DT_0037","어청도",36.11722,125.98472],["DT_0038","굴업도",37.19444,125.995],
    ["DT_0039","왕돌초",36.71916,129.7325],["DT_0041","복사초",34.09833,126.16833],["DT_0042","교본초",34.70472,128.30638],["DT_0043","영흥도",37.23861,126.42861],
    ["DT_0044","영종대교",37.54555,126.58444],["DT_0046","쌍정초",37.55616,130.93921],["DT_0047","도농탄",33.15805,126.27472],["DT_0048","속초등표",38.19947,128.61308],
    ["DT_0049","광양",34.90367,127.75483],["DT_0050","태안",36.91305,126.23888],["DT_0051","서천마량",36.12888,126.49527],["DT_0052","인천송도",37.33805,126.58611],
    ["DT_0054","진해",35.14722,128.64305],["DT_0056","부산항신항",35.0775,128.78472],["DT_0057","동해항",37.49472,129.14388],["DT_0058","경인항",37.56083,126.60111],
    ["DT_0059","백령도",37.95565,124.73608],["DT_0060","연평도",37.65766,125.71441],["DT_0061","삼천포",34.92416,128.06972],["DT_0062","마산",35.1975,128.57638],
    ["DT_0063","가덕도",35.02417,128.81093],["DT_0064","교동대교",37.78961,126.33961],["DT_0065","덕적도",37.22633,126.15655],["DT_0066","향화도",35.16766,126.35955],
    ["DT_0067","안흥",36.67463,126.12955],["DT_0068","위도",35.61808,126.30181],["DT_0091","포항",36.05177,129.37627],["DT_0092","여호항",34.66194,127.46916],
    ["DT_0093","소무의도",37.37306,126.44006],["DT_0094","서거차도",34.25142,125.91544],["DT_0903","독도",37.24058,131.8658],["IE_0060","이어도",32.12277,125.18222],
    ["IE_0061","신안가거초",33.94194,124.59277],["IE_0062","옹진소청초",37.42305,124.73805],["SO_0326","미조항",34.70638,128.04861],["SO_0537","벽파진",34.53944,126.34611],
    ["SO_0538","안마도",35.34555,126.01611],["SO_0539","강화외포",37.70083,126.3725],["SO_0540","호산항",37.17611,129.34277],["SO_0547","말도",35.85527,126.31833],
    ["SO_0548","우이도",34.62055,125.85666],["SO_0549","초도",34.24055,127.24527],["SO_0550","나로도",34.46305,127.45388],["SO_0551","여서도",33.98805,126.92333],
    ["SO_0552","고현항",34.90194,128.62222],["SO_0553","해운대",35.16027,129.1915],["SO_0554","영종왕산",37.45805,126.35888],["SO_0555","서망항",34.36666,126.13416],
    ["SO_0562","승봉도",37.16972,126.29055],["SO_0563","울도",37.03555,125.995],["SO_0564","국화도",37.06055,126.56055],["SO_0566","송공항",34.84833,126.22527],
    ["SO_0567","쉬미항",34.50472,126.18361],["SO_0568","백야도",34.62444,127.63222],["SO_0569","남포항",34.95777,128.32166],["SO_0570","광암항",35.1025,128.49888],
    ["SO_0571","거제외포",34.93944,128.71805],["SO_0572","읍천항",35.69083,129.47555],["SO_0573","양포항",35.88138,129.5275],["SO_0574","백사장항",36.58638,126.315],
    ["SO_0576","화봉리",34.66111,126.25694],["SO_0577","가거도",34.05083,125.12888],["SO_0578","소매물도",34.62194,128.54805],["SO_0581","강양항",35.39,129.34472],
    ["SO_0631","암태도",34.85305,126.07138],["SO_0699","천리포항",36.80388,126.14694],["SO_0700","호도",36.30388,126.26472],["SO_0701","홍도항",34.68111,125.195],
    ["SO_0702","진도옥도",34.35083,126.01861],["SO_0703","땅끝항",34.29888,126.53111],["SO_0704","소안항",34.15,126.63194],["SO_0705","마량항",34.44888,126.82194],
    ["SO_0706","청산도",34.18083,126.85611],["SO_0707","시산항",34.39444,127.26166],["SO_0708","안도항",34.47972,127.79777],["SO_0709","두문포",34.64361,127.7975],
    ["SO_0710","봉우항",34.93277,127.9275],["SO_0711","창선도",34.84055,128.01944],["SO_0712","능양항",34.81222,128.245],["SO_0731","대진항",38.50138,128.42616],
    ["SO_0732","남애항",37.94422,128.78833],["SO_0733","강릉항",37.77227,128.95133],["SO_0734","궁촌항",37.3278,129.27002],["SO_0735","죽변항",37.05483,129.42391],
    ["SO_0736","축산항",36.50994,129.44813],["SO_0737","강구항",36.35858,129.3913],["SO_0739","도장항",34.3673,127.01197],["SO_0740","보옥항",34.129,126.51355],
    ["SO_0752","검산항",35.0,126.10777],["SO_0753","하의도웅곡",34.60833,126.03861],["SO_0754","평호리",34.44805,126.455],["SO_0755","원동항",34.39388,126.64861],
    ["SO_0756","사초항",34.47027,126.76111],["SO_0757","안남리",34.73027,127.26444],["SO_0758","달천도",34.76166,127.56305],["SO_0759","장문리",34.87361,128.42416],
    ["SO_0760","오산항",36.88888,129.41611],["SO_0761","녹동항",34.52702,127.13452],["SO_1248","신안옥도",34.68388,126.06444],["SO_1249","독거도",34.25611,126.17861],
    ["SO_1250","평도",34.24583,127.4475],["SO_1251","낙월도",35.20027,126.14583],["SO_1252","외연도항",36.225,126.08166],["SO_1253","상왕등도",35.65888,126.11055],
    ["SO_1254","만재도",34.21,125.47222],["SO_1255","상태도",34.435,125.285],["SO_1256","어류정항",37.64333,126.34277],["SO_1257","강화하리",37.72805,126.28666],
    ["SO_1258","잠진도",37.41555,126.41527],["SO_1259","자월도",37.24361,126.31861],["SO_1260","방포항",36.50222,126.32527],["SO_1261","무창포항",36.24972,126.53472],
    ["SO_1262","격포항",35.62027,126.46333],["SO_1263","구시포항",35.44722,126.42583],["SO_1264","계마항",35.39055,126.40166],["SO_1265","송이도",35.27166,126.15027],
    ["SO_1266","남열항",34.57694,127.48083],["SO_1267","구룡포항",35.99,129.55555],["SO_1268","궁평항",37.11722,126.68083],["SO_1269","연도항",36.08111,126.44277],
    ["SO_1270","삼길포항",37.00444,126.4525],["SO_1271","어은돌항",36.74861,126.12972],["SO_1272","다대포항",35.05444,128.9725],["SO_1273","장호항",37.28833,129.3175],
    ["SO_1274","거진항",38.44666,128.45666],["SO_1275","공현진항",38.355,128.51305],["SO_1276","아야진항",38.27083,128.55777],["SO_1277","화순항",33.2375,126.33444],
    ["SO_1278","원평항",34.78175,125.90855],["SO_1279","어란진항",34.34841,126.47516],["SO_1280","덕산항",37.37742,129.25352],["SO_1281","임원항",37.2281,129.34306],
    ["SO_1282","선재도",37.25331,126.50966],["SO_1283","사천진항",37.87583,128.87583]];
  const FISH_PTS = [
    ["갯바위","가거도",34.07308,125.08805],["갯바위","거문도",34.04851,127.32705],["갯바위","거제도",34.89449,128.7508],["갯바위","계마항",35.39248,126.40347],
    ["갯바위","국화도",37.06027,126.55816],["갯바위","김녕",33.5609,126.74018],["갯바위","남애항",37.9425,128.7895],["갯바위","대진항",37.3472,129.2633],
    ["갯바위","모항항",36.77966,126.12952],["갯바위","방포항",36.51383,126.30287],["갯바위","부산남부",35.0438,129.0774],["갯바위","부산동부",35.1851,129.2288],
    ["갯바위","부산서부",35.0075,128.9118],["갯바위","비금도",34.7798,125.89976],["갯바위","비양도",33.40469,126.23033],["갯바위","상왕등도",35.6668,126.1108],
    ["갯바위","상태도",34.43577,125.28555],["갯바위","서귀포",33.23797,126.60808],["갯바위","성산포",33.47698,126.93103],["갯바위","신시도",35.81,126.4488],
    ["갯바위","신지도",34.3522,126.843],["갯바위","아야진항",38.27295,128.559],["갯바위","어청도",36.12613,125.96686],["갯바위","연도",34.41282,127.78882],
    ["갯바위","영흥도",37.26314,126.42944],["갯바위","외옹치항",38.17922,128.61074],["갯바위","욕지도",34.62111,128.25611],["갯바위","울릉도",37.4925,130.9141],
    ["갯바위","울산",35.4725,129.41246],["갯바위","울진 후정",37.07441,129.41017],["갯바위","추자도",33.96186,126.30037],["갯바위","포항",36.11346,129.43438],
    ["갯바위","하조도",34.27757,126.09372],["갯바위","후포",36.67652,129.46024],["선상","강릉항북동(2km)",37.7842,128.968],["선상","거진항동측(2km)",38.45,128.484],
    ["선상","공현진항동남동(5km)",38.325,128.5754],["선상","도두항북서(2km)",33.52516,126.4583],["선상","목포북항서측(53km)",34.78435,125.7365],["선상","서망항남측(27km)",34.119,126.152],
    ["선상","안흥항북측(30km)",36.965,126.135],["선상","안흥항북북서(27km)",36.9,126.035],["선상","안흥항서측(40km)",36.649,125.701],["선상","양포항남동(3km)",35.82482,129.5892],
    ["선상","인천항서측(24km)",37.3578,126.375],["선상","임원항동북동(10km)",37.267,129.45],["선상","척포항남남서(25km)",34.5504,128.3339],["선상","척포항남남동(24km)",34.563,128.533],
    ["선상","하리항남서(14km)",35.0104,129.0445]];
  // </stations>
  // 바다낚시지수 '기타어종'에 드는 물고기(API엔 없음): 국립해양조사원 누리집 바다낚시지수 화면 목록을 2026-12-25에 원문 그대로 옮김.
  // 공공누리 표시가 없는 자료라 출처를 따로 밝히고, 기관이 빼 달라면 뺌(조사/17_기타어종_목록_법률확인.md). 다시 모을 땐 손으로 드물게(자동 수집 금지)
  const ETC_FISH = {
    '거제도': '부시리,광어,전갱이,고등어,망상어,학공치,무늬오징어,갑오징어,갈치,도다리,가자미,숭어,꼴뚜기,붕장어,한치,보리멸,청어',
    '신시도': '광어,고등어,갑오징어,갈치,쥐노래미,도다리,숭어,꼴뚜기,노래미,삼치,붕장어,쭈꾸미,보리멸',
    '서귀포': '무늬오징어,한치,부시리', '성산포': '무늬오징어,독가시치',
    '연도': '혹돔,전갱이,고등어,학공치,무늬오징어,갑오징어,갈치',
    '욕지도': '전갱이,고등어,망상어,복어,학공치,무늬오징어,갑오징어,갈치',
    '추자도': '부시리,혹돔,쥐치,학공치',
    '울산': '부시리,광어,전갱이,방어,고등어,망상어,학공치,무늬오징어,갑오징어,도다리,숭어,노래미,삼치,보리멸,참문어,황어',
    '울진 후정': '광어,고등어,망상어,학공치,무늬오징어,가자미,보리멸',
    '가거도': '붕장어,부시리,방어,노래미,숭어,도다리,쭈구미,민어,보구치,수조기',
    '국화도': '광어,고등어,갑오징어,도다리,숭어,노래미,삼치,붕장어,쭈꾸미',
    '상왕등도': '광어,삼치,부시리,노래미,붕장어,보리멸,학공치,갑오징어,숭어,쭈꾸미,도다리,갈치',
    '신지도': '학공치,숭어,노래미', '하조도': '노래미,숭어,도다리,쭈구미,민어,보구치,수조기',
    '상태도': '붕장어,부시리,방어,망둥어,도다리,숭어,노래미,쭈꾸미,갈치',
    '어청도': '부시리,광어,노래미,삼치', '거문도': '숭어,붕장어,갑오징어,노래미,쭈꾸미,학공치',
    '포항': '광어,전갱이,방어,고등어,망상어,학공치,무늬오징어,갑오징어,도다리,가자미,삼치,붕장어,보리멸',
    '후포': '광어,전갱이,망상어,학공치,무늬오징어,갑오징어,가자미,꼴뚜기,보리멸',
    '영흥도': '학공치,도다리,숭어,노래미,삼치,붕장어,쭈꾸미,망둥어',
    '모항항': '광어,학공치,갑오징어,도다리,숭어,노래미,삼치,붕장어,쭈꾸미,대구',
    '방포항': '광어,학공치,도다리,숭어,노래미,붕장어,쭈꾸미,망둥어',
    '외옹치항': '망상어,황어,쥐노래미,학공치,도다리,도루묵,보리멸,무늬오징어,부시리,붕장어,삼치,광어,고등어,임연수어',
    '아야진항': '망상어,황어,쥐노래미,학공치,도다리,도루묵,보리멸,무늬오징어,부시리,붕장어,삼치,광어,고등어,임연수어',
    '김녕': '광어,무늬오징어,쥐노래미,숭어',
    '부산동부': '광어,전갱이,망상어,학공치,무늬오징어,갈치,도다리,숭어,꼴뚜기,노래미,삼치,붕장어,보리멸,양태',
    '부산서부': '전갱이,학공치,무늬오징어,갈치,도다리,노래미,삼치',
    '부산남부': '전갱이,방어,고등어,갈치,도다리,숭어,노래미,삼치,보리멸,참문어',
    '울릉도': '부시리,방어', '계마항': '노래미,숭어,붕장어,쭈꾸미,꽃게',
    '비금도': '붕장어,부시리,방어,망둥어,도다리,숭어,노래미,쭈꾸미,갈치',
    '비양도': '무늬오징어,삼치,방어',
    '대진항': '학공치,망상어,황어,도다리,쥐노래미,성대,광어,붕장어,고등어,무늬오징어,방어,삼치',
    '남애항': '학공치,망상어,황어,도다리,쥐노래미,광어,고등어,무늬오징어,방어,삼치,망상어' };

  const Lib = { lunarDay, mulIndex, mulddae, dayNum, dateOf, readExif, exifTime, windDir, wxText, tideExtremes, hhmm, toHour, fishSpan, summarize, similarTrips, distKm, timelineVisits, tripCandidates, okId, cleanTrip, blurPoint, shareTrip, readShare, backupShared,
    khoaItems, fishLevel, fishDays, tideHL, nearest, blockNear, TIDE_STN, FISH_PTS, ETC_FISH, REGIONS, coastSpots, dayHours, dayExtremes, dayRange, rows3, bestFish, sortSp, overallTop, cleanSpot, tideWindows, monthSum, placeSums, monthsTo, enoughDays, seasonSums, bestMonth, tideName, condSums, yearSum };
  if (typeof module !== 'undefined') module.exports = Lib; else root.Lib = Lib;
})(this);
