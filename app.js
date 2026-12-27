'use strict';
// 낚시 다이어리: 화면·저장·자동 채움. 계산 함수는 lib.js(Lib).

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ICON = n => `<svg class="ico" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const pad2 = n => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const wdOf = s => WD[new Date(Lib.dayNum(s) * 864e5).getUTCDay()];
const md = s => `${s.slice(0, 4) === todayStr().slice(0, 4) ? '' : `${s.slice(2, 4)}년 `}${+s.slice(5, 7)}월 ${+s.slice(8)}일`; // 올해가 아니면 연도(⑥-L 1년치 돌아보기)
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const fmt = (v, d = 1) => (v == null || !isFinite(v) ? '—' : (+v).toFixed(d));
// 기본 어종: 잡아 본 어종이 없을 때 앞 8개가 단추로 나옴(서해에서 흔한 것 먼저)
const SPECIES = ['우럭', '광어', '주꾸미', '망둥어', '쥐노래미', '농어', '갑오징어', '감성돔', '볼락', '숭어', '전어', '학꽁치', '고등어', '삼치', '참돔', '도다리', '붕장어'];
const fishN = t => (t.skunk ? 0 : (t.catches || []).length);
const isPlan = t => t.date > todayStr(); // 오늘 뒤 날짜 기록 = 출조 예정: 꽝·합계·비슷한 조건에서 뺌(⑥-L)
const resTx = t => (isPlan(t) ? '예정' : fishN(t) ? `조과 ${fishN(t)}마리` : '꽝');
const tspan = (t, sep = '–') => (t.start ? `${t.start}${t.end ? `${sep}${t.end}${t.end < t.start ? ' (다음 날)' : ''}` : ''}` : ''); // 끝이 시작보다 이르면 자정 넘김
const jo = (s, a, b) => { const c = String(s).charCodeAt(String(s).length - 1) - 0xAC00; return c >= 0 && c < 11172 ? (c % 28 ? a : b) : `${a}(${b})`; }; // 받침 따라 을/를·이/가

// ── 저장: IndexedDB(기록·사진), localStorage(설정) ──
const DB = (() => {
  let p;
  const open = () => p || (p = new Promise((res, rej) => {
    const r = indexedDB.open('fishing-diary', 2); // 2: 받은 기록(shared) 추가
    r.onupgradeneeded = () => { for (const s of ['trips', 'photos', 'shared']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const run = async (store, mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const tx = db.transaction(store, mode), req = fn(tx.objectStore(store));
      tx.oncomplete = () => res(req && req.result);
      tx.onerror = tx.onabort = () => rej(tx.error);
    });
  };
  const raw = s => run(s, 'readonly', st => st.getAll());
  // 여러 저장소를 한 번에 씀: 중간에 실패하면 아무것도 안 바뀜. fn(store, done) 안에서는 기다리지 말 것(트랜잭션이 끝남)
  const tx = async (names, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const x = db.transaction(names, 'readwrite');
      let out = null;
      fn(n => x.objectStore(n), v => { out = v; });
      x.oncomplete = () => res(out);
      x.onerror = x.onabort = () => rej(x.error);
    });
  };
  return {
    raw,
    // 날짜가 없는 기록이 하나라도 섞이면 달력·지도가 멈춰서 화면에서는 뺌. 저장된 건 그대로 두고 백업(raw)에도 담음
    all: async s => (s === 'trips' ? (await raw(s)).filter(t => t.date) : raw(s)),
    get: (s, id) => run(s, 'readonly', st => st.get(id)),
    put: (s, v) => run(s, 'readwrite', st => st.put(v)),
    del: (s, id) => run(s, 'readwrite', st => st.delete(id)),
    tx,
    // 지금 저장된 값을 읽어 고쳐 씀: 받아 오는 사이 지우거나 고친 기록을 옛 값으로 덮지 않게. fn이 null을 주면 안 씀 → null
    patch: (s, id, fn) => tx([s], (st, done) => { const g = st(s).get(id); g.onsuccess = () => { const v = g.result && fn(g.result); if (v) { st(s).put(v); done(v); } }; }),
  };
})();
const Settings = {
  get: () => { try { const v = JSON.parse(localStorage.getItem('fd-settings') || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } }, // 저장값이 null·숫자여도 앱이 안 멈추게
  set(patch) { localStorage.setItem('fd-settings', JSON.stringify({ ...this.get(), ...patch })); },
};
// 화면 밝기(사용자 "추천대로 진행" 12-12): 기본 어둡게, 설정에서 밝게. 첫 그림은 index.html 머리 스크립트가 맞춤
function applyTheme() {
  const t = Settings.get().theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  DiaryUI.applyColors();
}
applyTheme();
const cssv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(); // 지도(Leaflet) 색은 CSS 변수에서 읽음

// ── 화면 공통 ──
const app = $('#app');
let urls = [];
const objUrl = b => { const u = URL.createObjectURL(b); urls.push(u); return u; };
let toastEl = null; // 마지막 알림
function toast(msg) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = toastEl = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  const put = () => { // 열린 창은 맨 위 층이라 body에 붙이면 가려짐. 그 창이 닫히면 남은 시간은 바깥에서 보임
    const el = [...document.querySelectorAll('dialog[open]')].at(-1);
    (el || document.body).append(t); el?.addEventListener('close', () => toastEl === t && t.parentNode && put(), { once: true });
  };
  put(); setTimeout(() => t.remove(), 3000);
}
let inApp = false;
const goBack = fallback => (inApp ? history.back() : location.replace(fallback));
const bar = (title, left = '', right = '<span class="sp"></span>') => `<header class="bar">${left || '<span class="sp"></span>'}<h1>${title}</h1>${right}</header>`;

// ── 안내(12-15): 출처 링크, 낚시 포인트 안전 안내, 안내 화면(#/info). 여러 화면이 같은 글을 쓰게 여기 모음 ──
const ext = (u, t) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`, portal = (n, t, k = 'openapi') => ext(`https://www.data.go.kr/data/${n}/${k}.do`, t);
const KOGL = ext('https://www.kogl.or.kr/info/licenseType1.do', '공공누리 1유형');
const SRC_OM = `${ext('https://open-meteo.com/', 'Open-Meteo.com')} 모델 값(${ext('https://creativecommons.org/licenses/by/4.0/deed.ko', 'CC BY 4.0')})`;
const SRC_TIDE = `국립해양조사원 ${portal(15156018, '조석예보')}(${KOGL})`, SRC_FISH = `국립해양조사원 ${portal(15142486, '바다낚시지수')}(${KOGL})`;
const PT_SRC = `포인트 정보: 해양수산부 공동활용체계 ${portal(15148580, '갯바위 낚시포인트', 'fileData')}·${portal(15148435, '선상 낚시포인트', 'fileData')}(공공데이터포털, 파일 이름 기준 갯바위 2022년 말·선상 2023년 말)`;
const TELL = ext('https://github.com/ruddlelee-cyber/fishing-diary/issues', '공개 문의 게시판(GitHub)');
const SAFE_FC = '물때·파고·입질은 예보나 계산값이라 실제와 달라. 출항이나 갯바위 진입을 이걸로 정하지 마.';
// 공공 포인트를 보여 주는 화면에는 누르지 않아도 보이게 넣음. when: 자료 시점
const safeUl = when => `<ul>
  <li>낚시해도 되는 곳이라거나 안전하다는 뜻이 아니야. 해양수산부 공공자료(파일 이름 기준 ${when})를 옮긴 거라 그 뒤 바뀐 건 빠졌을 수 있어.</li>
  <li>출입이나 낚시가 막힌 곳(항만 방파제, 무인도 포함)이 섞여 있을 수 있고, 어기면 과태료나 처벌은 본인이 받아. 시·군·구와 해양경찰 공고, 현장 안내판을 먼저 봐. 앱과 다르면 현장이 맞아.</li>
  <li>${SAFE_FC}</li>
  <li>구명조끼를 입고, 혼자 가지 말고, 물 들어오는 시각을 알아 둬. 사고가 나면 119에 신고해.</li>
  <li>막힌 곳이나 잘못된 곳은 ${TELL}에 알려 줘. 확인하고 뺄게. 그 전까지는 현장 안내를 따라 줘.</li></ul>`;
const SAFE_MAP = '이 포인트들은 낚시가 허용됐거나 안전하다는 목록이 아니야. 2022·2023년 말 자료라 그 뒤 바뀐 건 빠졌을 수 있어. 막힌 곳이 섞여 있을 수 있고 들어가면 과태료나 처벌은 본인이 받으니, 가기 전에 공고와 현장 안내판을 확인해.'; // 지도에는 링크 없이: 다른 화면에 다녀오면 찍은 자리와 이름이 지워져서
const SAFE_PT = `${SAFE_MAP} <a href="#/info">안전 수칙과 전체 안내</a>`;
// 목록·즐겨찾기 위는 접음(2차 3a·3b·5b, 사용자 "…접기버튼하나 추가해서 눌러야지 텍스트가 나오는 식으로…"). 지도에 찍기(4a)는 접지 않음
const SAFE_FOLD = () => `<details class="blk-why safe-d"><summary><span>안전 수칙과 전체 안내</span>${ICON('right')}</summary><p class="note">${SAFE_MAP} <a href="#/info">안전 · 개인정보 · 자료 출처</a></p></details>`;
// 항구·섬 예보지점 화면용
const SAFE_ST = '항구·섬 목록은 예보지점이야. 낚시해도 되거나 안전한 곳이라는 뜻이 아니야. 항구나 방파제는 출입이 막혔을 수 있으니 가기 전에 공고와 현장 안내판을 확인해. 어기면 과태료나 처벌은 본인이 받아. 앱과 다르면 현장이 맞아. ';
const SAFE_OFF = '막힌 곳인지 확인하지 못해서 목록과 지도에서 뺀 곳이야. 군사구역일 수도 있어. 시·군·구나 해양경찰에 확인하기 전에는 가지 마. 어기면 과태료나 처벌은 본인이 받아. ';
// 막힌 곳 표시 묶음과 어항 문구(문구초안 2절, 승인 글 그대로). 어항 글은 2027-04-21까지만 맞음: 그 전에 시행 여부를 다시 보고 고침
const BLK_INFO = ["'출입 금지'는 공식 목록과 지번으로 확인한 곳이야. '출입 확인 필요'는 통제 자료와 이름이나 위치가 겹치지만 경계, 지금 구간, 공고 원문 가운데 못 본 게 있는 곳이야.",
  '공공 낚시 포인트만 2026-12-16에 대조했어. 전국 통제구역을 한데 모은 자료가 없어서 빠진 곳이 있을 수 있어. 표시가 없다고 낚시해도 되는 곳은 아니야.',
  '출입이 제한됐는지 확인하지 못한 몇 곳은 목록과 지도에서 아예 뺐어. 그중에는 옆을 찍어도 안 알리는 곳이 있으니, 알림이 없다고 들어가도 되는 곳은 아니야.',
  '구간과 기한은 바뀔 수 있어. 앱과 다르면 공고와 현장 안내판이 맞아.'];
const PORT_ALL = '어항 구역(방파제·선착장과 그 앞바다)은 2027년 4월 22일부터 낚시가 원칙적으로 금지돼. 어기면 본인이 200만 원 이하 과태료를 낼 수 있어. 낚시를 따로 허용한 곳인지 시·군·구에 확인해. 이미 통제 중인 곳은 지금도 안 돼.';
const PORT_PICK = '방파제·선착장이 어항 구역이면 2027년 4월 22일부터 낚시가 원칙적으로 금지돼. 가기 전에 시·군·구에 확인해.';
function viewInfo() {
  app.innerHTML = `
    ${bar('안내', `<button class="ib" id="back" aria-label="뒤로">${ICON('left')}</button>`)}
    <main class="info-v">
      <h2>낚시 포인트와 안전</h2>
      ${safeUl('갯바위 2022년 말, 선상 2023년 말')}
      <ul><li>${PORT_ALL}</li></ul>
      <h2>막힌 곳 표시</h2>
      <ul>${BLK_INFO.map(x => `<li>${x}</li>`).join('')}</ul>
      <h2>개인정보와 위치</h2>
      <ul>
        <li>기록·사진·위치·인증키는 이 폰 브라우저 안에만 저장돼. 개발자에게 보내는 기능이 없어. 브라우저 데이터를 지우면 같이 사라져.</li>
        <li>회원가입, 광고, 방문 통계가 없어. 만 14세 미만의 개인정보를 따로 받지 않아.</li>
        <li>'지금 위치'는 누를 때만 써. 허용하지 않아도 지도에서 자리를 골라 쓸 수 있어.</li>
        <li>사진을 넣으면 사진에 든 찍은 시각과 위치를 이 폰 안에서 읽어 빈칸을 채워. 구글 타임라인 파일도 이 폰 안에서만 읽어. 원하지 않으면 저장하기 전에 위치를 지워.</li>
        <li>날씨와 바다 값을 받으려고 낚시 자리 좌표를 약 1km 단위로 줄여 날짜와 함께 스위스의 날씨 서비스 ${ext('https://open-meteo.com/en/terms', 'Open-Meteo')}로 보내. 위치가 있는 기록을 저장하거나 열 때, 출조지 예보를 볼 때야. 그쪽은 좌표가 든 접속 기록을 90일 뒤에 지운다고 밝혀.</li>
        <li>지도를 열면 보고 있는 지역(확대할수록 좁은 지역)과 접속 정보(IP 주소)가 ${ext('https://osmfoundation.org/wiki/Privacy_Policy', 'OpenStreetMap')}으로 가.</li>
        <li>국립해양조사원 인증키를 넣었으면 예보지점, 날짜, 인증키가 공공데이터포털로 가. 네 좌표는 안 가.</li>
        <li>'네이버지도에서 열기'를 누르면 그 자리의 정확한 좌표와 장소 이름이 네이버지도 앱으로 가.</li>
        <li>이 앱 주소는 ${ext('https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages', 'GitHub')}가 운영하고 방문자의 IP 주소를 남겨.</li>
        <li>기록 파일은 네가 보낼 때만 나가. '위치 흐리게 보내기'를 켜면 자리를 1~2km 옮기지만 장소 이름, 조행기, 사진은 그대로 가. 다른 사람 얼굴이 나온 사진은 허락받고 보내.</li>
        <li>백업 파일에는 정확한 자리, 사진, 친구에게 받은 기록이 그대로 들어 있어. 남에게 주지 마.</li>
        <li>물어볼 게 있으면 ${TELL}에 남겨 줘. 누구나 볼 수 있는 곳이라 개인정보나 자리 좌표는 적지 마.</li>
      </ul>
      <h2>자료 출처</h2>
      <ul>
        <li>날씨·바람·파고·수온·조위 그래프: ${SRC_OM}. 시간대별 값이나, 낚시한 시간의 평균·최댓값으로 보여 줘.</li>
        <li>만조·간조: ${SRC_TIDE}. 인증키가 없으면 위 모델 조위에서 찾은 값이야.</li>
        <li>입질: ${SRC_FISH}. 오전·오후 중 높은 쪽을 골라 보여 줘.</li>
        <li>조석예보와 바다낚시지수는 국립해양조사원이 값을 받은 해(올해는 ${new Date().getFullYear()}년)에 작성해 공공누리 1유형으로 개방한 자료야. 공공데이터포털에서 무료로 받을 수 있어.</li>
        <li>기타어종에 드는 물고기: 국립해양조사원 누리집 ${ext('https://www.khoa.go.kr/khoa/lifeforecast/sub5.do', '바다낚시지수(갯바위) 화면')}의 지점별 목록을 2026-12-25에 원문 그대로 옮긴 거야. 위 공공데이터포털 자료가 아니고, 공공누리 표시가 없는 자료야.</li>
        <li>${PT_SRC}</li>
        <li>물때: 음력으로 계산한 서해 7물때식(음력 8·23일 조금)</li>
        <li>지도: © ${ext('https://www.openstreetmap.org/copyright', 'OpenStreetMap')} contributors(ODbL), ${ext('https://leafletjs.com/', 'Leaflet')}(BSD-2)</li>
      </ul>
      <h2>저작권</h2>
      <ul>
        <li>© 2026 ruddlelee-cyber. 내가 만든 부분만이야. 이 앱은 AI 도구로 만들었고, 무엇을 넣고 어떻게 보일지는 내가 정하고 골라 고쳤어.</li>
        <li>허락 없이 복사해 다시 올리거나 네가 만든 것처럼 내지 말아 줘. 위에 적은 지도·예보·포인트·어종 자료와 Leaflet은 내 것이 아니고, 각각의 조건을 따라.</li>
      </ul>
      <p class="src">국립해양조사원이나 해양수산부가 만들거나 후원한 앱이 아니야. 2026-12-27에 고친 안내야.</p>
    </main>`;
  $('#back').onclick = () => goBack('#/s');
}

// ── 날씨·바다 자동 채움 (Open-Meteo, 키 없음, 비상업 무료). 좌표는 소수 2자리(약 1km)로 줄여 보냄: 모델 격자가 더 커서 값은 거의 같고 정확한 자리는 밖으로 안 나감 ──
async function getJSON(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
  try { const r = await fetch(url, { signal: ctl.signal }); return r.ok ? await r.json() : null; } catch { return null; } finally { clearTimeout(t); }
}
const condKey = t => (t.lat == null || !t.date ? null : `${t.date}|${t.lat.toFixed(3)}|${t.lon.toFixed(3)}`);
async function fetchCond(t) {
  const age = Lib.dayNum(todayStr()) - Lib.dayNum(t.date);
  if (age < -14) return null; // 2주보다 먼 미래는 예보가 없음
  // 전날~다음 날 사흘을 받음: 자정 넘긴 밤낚시와 자정 근처 만조·간조까지. 그날 0시 = 24번째 칸(raw.off)
  const day = n => Lib.dateOf(Lib.dayNum(t.date) + n);
  const q = `latitude=${t.lat.toFixed(2)}&longitude=${t.lon.toFixed(2)}&start_date=${day(-1)}&end_date=${day(1)}&timezone=Asia%2FSeoul`;
  const wxBase = age > 85 ? 'https://archive-api.open-meteo.com/v1/archive' : 'https://api.open-meteo.com/v1/forecast';
  const [mar, wx] = await Promise.all([
    getJSON(`https://marine-api.open-meteo.com/v1/marine?${q}&hourly=wave_height,sea_surface_temperature,sea_level_height_msl`),
    getJSON(`${wxBase}?${q}&hourly=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms`),
  ]);
  // 받은 칸을 전날 0시부터 72칸으로 맞춤(모자란 칸은 null). 그날 0시가 없으면 그 자료는 버림
  const win = h => {
    const i = h && Array.isArray(h.time) ? h.time.indexOf(`${t.date}T00:00`) : -1;
    if (i < 0) return null;
    const o = {};
    for (const [k, v] of Object.entries(h)) if (k !== 'time' && Array.isArray(v)) o[k] = [...Array(72).keys()].map(j => v[i - 24 + j] ?? null);
    return o;
  };
  const m = win(mar && mar.hourly), w = win(wx && wx.hourly);
  if (!m && !w) return null;
  return { key: condKey(t), fetchedAt: new Date().toISOString(), raw: { ...m, ...w, off: 24 } };
}
const localDay = iso => { const d = new Date(iso); return isNaN(d) ? '' : `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const SEA = ['wave_height', 'sea_surface_temperature', 'sea_level_height_msl'], AIR = ['temperature_2m', 'weather_code', 'wind_speed_10m', 'wind_direction_10m'];
// 낚시한 시간 칸(요약과 같은 범위, 밤낚시는 다음 날까지)에 숫자가 하나라도 있어야 받은 것. 그 밖에만 있거나 전부 null이면 못 받음
const got = (raw, side, t) => {
  const o = Number.isInteger(raw.off) ? raw.off : 0, { s, e } = Lib.fishSpan(t.start, t.end);
  return side.some(k => Array.isArray(raw[k]) && raw[k].slice(o + Math.floor(s), o + Math.ceil(e) + 1).some(Number.isFinite));
};
const sameSpot = (a, b) => a.date === b.date && a.lat === b.lat && a.lon === b.lon; // 받아 오는 사이 날짜·자리를 조금이라도 바꿨는지(반올림 없이)
// 다시 받을 때: 자리·날짜가 다를 때, 그날이 끝나기 전에 받은 예보가 3시간 지났을 때(지난 뒤엔 실제에 가까운 값으로 한 번 더), 바다·날씨 한쪽만 받고 1시간 지났을 때
function condStale(t) {
  const c = t.cond;
  if (!c || !c.raw || c.key !== condKey(t)) return true;
  const h = (Date.now() - Date.parse(c.fetchedAt)) / 36e5; // 받은 때를 모르면 NaN → 다시 안 받음
  return (localDay(c.fetchedAt) <= t.date && h > 3) || (!(got(c.raw, SEA, t) && got(c.raw, AIR, t)) && h > 1);
}

// ── 국립해양조사원(공공데이터포털): 키는 이 폰 설정에만 있고 호출 주소에만 실림. 키 오류도 본문에 사유가 와서 상태 코드와 상관없이 읽음 ──
const ymd = s => s.replace(/-/g, '');
// 한꺼번에 부르면 초당 한도(23)에 걸려서(12-12 확인) 한 번에 하나씩, 0.25초 간격으로 부름
let khoaQ = Promise.resolve();
function khoa(path, params) {
  const p = khoaQ.then(() => khoaOnce(path, params));
  khoaQ = p.then(() => new Promise(r => setTimeout(r, 250)));
  return p;
}
async function khoaOnce(path, params) {
  const saved = Settings.get().khoaKey; let key = saved;
  if (!key) return { error: '인증키가 없어' };
  if (/%[0-9A-Fa-f]{2}/.test(key)) try { key = decodeURIComponent(key); } catch {} // Encoding 키를 넣어도 두 번 인코딩되지 않게
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(`https://apis.data.go.kr/1192136/${path}?serviceKey=${encodeURIComponent(key)}&${new URLSearchParams({ ...params, type: 'json' })}`, { signal: ctl.signal });
    const v = Lib.khoaItems(await r.text()), s = Settings.get();
    // 설정의 등록됨·확인 안 됨. 부르는 사이 키를 바꿨으면 새 키는 아직 모름. 키 자체가 막힌 답이 오면 다시 확인 안 됨(글은 lib.js KHOA_ERR 30·31)
    if (s.khoaKey === saved && (v.error ? s.keyOk && ['등록되지 않은 키야', '기한이 지난 키야'].includes(v.error) : !s.keyOk)) Settings.set({ keyOk: !v.error });
    return v;
  } catch { return { error: '연결이 안 돼' }; } finally { clearTimeout(tm); }
}
// 바다낚시지수: 지점 하나의 오늘부터 며칠(12-12 확인 때 6일). 같은 날 같은 지점은 다시 안 부름(그날 부른 지점을 모두 기억)
const fcCache = () => { try { const c = JSON.parse(localStorage.getItem('fd-fc') || 'null'); if (c && c.day === todayStr() && c.pts) return c; } catch { /* 깨진 값은 새로 받음 */ } return { day: todayStr(), pts: {} }; };
async function fishFc([gubun, name]) {
  const pk = `${gubun}|${name}`, hit = fcCache().pts[pk];
  if (hit) return { days: hit };
  const r = await khoa('fcstFishingv2/GetFcstFishingApiServicev2', { gubun, placeName: name, reqDate: ymd(todayStr()), numOfRows: 300 });
  if (r.error) return r;
  const days = Lib.fishDays(r.items.filter(it => it.seafsPstnNm === name));
  if (days.length) { const c = fcCache(); c.pts[pk] = days; localStorage.setItem('fd-fc', JSON.stringify(c)); } // 그사이 다른 지점이 쓴 것도 남게 다시 읽고 씀
  return { days };
}
// 만조·간조: 지점·날짜마다 한 번만 부름(이 탭이 열린 동안)
const tideP = new Map();
function tideFc(code, date) {
  const k = `${code}|${date}`;
  if (!tideP.has(k)) tideP.set(k, khoa('tideFcstHghLw/GetTideFcstHghLwApiService', { obsCode: code, reqDate: ymd(date), numOfRows: 20 })
    .then(r => { const out = r.error ? r : { ex: Lib.tideHL(r.items, date) }; if (r.error || !out.ex.length) tideP.delete(k); return out; })); // 오류·빈 결과는 기억하지 않고 다음에 다시 부름
  return tideP.get(k);
}
const clearKhoa = () => { localStorage.removeItem('fd-fc'); tideP.clear(); };
// 기록에 붙이기: 만조·간조는 가까운 예보지점의 그날 값, 입질 지수는 오늘부터 며칠(보통 6일) 안의 날짜만 받을 수 있어 그때 받아 둠. 만조·간조는 지난 날짜도 받힘(12-12 확인)
async function ensureKhoa(t) {
  if (!Settings.get().khoaKey || t.lat == null) return false;
  let changed = false;
  const st = Lib.nearest(Lib.TIDE_STN, t.lat, t.lon);
  if (st && !(t.tideK && t.tideK.key === `${t.date}|${st.row[0]}`)) {
    const r = await khoa('tideFcstHghLw/GetTideFcstHghLwApiService', { obsCode: st.row[0], reqDate: ymd(t.date), numOfRows: 20 });
    const ex = r.items ? Lib.tideHL(r.items, t.date) : [];
    if (ex.length) { t.tideK = { key: `${t.date}|${st.row[0]}`, name: st.row[1], dist: st.dist, ex }; changed = true; }
  }
  const ahead = Lib.dayNum(t.date) - Lib.dayNum(todayStr());
  if (!(t.fish && t.fish.date === t.date) && ahead >= 0 && ahead <= 6) {
    const gubun = '갯바위'; // 방파제 구분이 API에 없어 물가 낚시에 가장 가까운 갯바위 지수만 씀(사용자 "선상 빼고 안내", 12-12)
    const pt = Lib.nearest(Lib.FISH_PTS.filter(p => p[0] === gubun), t.lat, t.lon);
    const r = pt && pt.dist <= 40 ? await fishFc(pt.row) : {}; // 더 먼 지점 예보는 그 자리 예보라고 하기 어려워 안 붙임
    const day = r.days && r.days.find(d => d.date === t.date);
    if (day) { t.fish = { point: pt.row[1], gubun, date: t.date, dist: pt.dist, sp: day.sp }; changed = true; }
  }
  if (!changed) return false;
  const at = { date: t.date, lat: t.lat, lon: t.lon }, add = { ...(t.tideK && { tideK: t.tideK }), ...(t.fish && { fish: t.fish }) };
  return !!await DB.patch('trips', t.id, x => (sameSpot(x, at) ? Object.assign(x, add) : null)); // 그사이 지웠거나 날짜·자리를 바꿨으면 안 씀
}
// 어종 칸(사용자 "공공 단계 그대로 어종별 칸으로 보여 줘", 12-25): 이름 / 단계(오전·오후 중 높은 쪽, 다르면 때) / 5칸 / 기타어종이면 '여러 어종 묶음'
function lvTile(s) {
  const a = Lib.fishLevel(s.am), p = Lib.fishLevel(s.pm), v = Math.max(a, p);
  const diff = s.am && s.pm && s.am !== s.pm;
  const tx = diff ? (p > a ? s.pm : s.am) : s.am || s.pm || '—';
  const say = diff ? `${s.name} 오전 ${s.am}, 오후 ${s.pm}` : `${s.name} ${tx}`;
  const etc = s.name === '기타어종';
  return `<div class="spt${v >= 4 ? ' hi' : ''}" role="group" aria-label="${esc(say)}${etc ? ', 여러 어종 묶음' : ''}"><div class="top" aria-hidden="true"><small>${esc(s.name)}</small><b>${esc(tx)}</b></div><div class="bot" aria-hidden="true"><span class="meter">${[1, 2, 3, 4, 5].map(i => `<i${i <= v ? ' class="on"' : ''}></i>`).join('')}</span>${diff ? `<em>${p > a ? '오후' : '오전'}</em>` : ''}</div>${etc ? '<span class="sub" aria-hidden="true">여러 어종 묶음</span>' : ''}</div>`;
}
const spTiles = sp => `<div class="sp-tiles">${Lib.sortSp(sp).map(lvTile).join('')}</div>`;
// 기타어종에 드는 물고기(사용자 "기타어종도 어종이 보고싶은데 없어"·"좋아 반영해", 12-25): 기타어종 줄이 있을 때만 막대 아래 한 번, '예보 출처와 기준'과 같은 접기
const etcFish = (point, sp) => sp.some(s => s.name === '기타어종') && Object.hasOwn(Lib.ETC_FISH, point)
  ? `<details class="sea-source"><summary>기타어종에 드는 물고기</summary><span class="etc-why">이 물고기들은 따로 나누지 않고 한 단계로 예보해.</span>${esc(Lib.ETC_FISH[point].split(',').join(' · '))}<br>${esc(point)} 갯바위 지점 기준 · 국립해양조사원 누리집 목록(2026-12-25 기준)</details>` : '';
// 달력의 입질 예보 지점: 맨 위 내 출조지(즐겨찾기 전부, 사용자 "여기 목록에 내가 추가한포인트도 보이게", ⑥-J 12-13) → 갯바위 지점(선상 뺌)
// 내 출조지는 가장 가까운 갯바위 지점 예보를 씀(40km 넘으면 출조지 비교처럼 안 붙임). 고른 곳, 없으면 마지막 출조 장소에서 가장 가까운 지점, 그다음 첫 즐겨찾기
function fcPoints(trips) {
  const base = trips.filter(t => t.lat != null && !isPlan(t)).sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start))[0];
  const rocks = Lib.FISH_PTS.filter(p => p[0] === '갯바위' && p[2] != null);
  const pts = rocks.map(p => ({ p, v: `${p[0]}|${p[1]}`, d: base ? Lib.distKm(base, { lat: p[2], lon: p[3] }) : null }));
  pts.sort((a, b) => (base ? a.d - b.d : a.p[1].localeCompare(b.p[1], 'ko')));
  const mine = pickSpots().map(s => { const n = Lib.nearest(rocks, s.lat, s.lon); return n && { s, p: n.row, v: `내|${s.id}`, d: n.dist }; }).filter(Boolean);
  const cur = [...mine, ...pts].find(x => x.v === Settings.get().fcPt) || (base && pts[0]) || mine[0] || null;
  return { pts, mine, base, cur };
}
let fcAll = false;
async function fillFc(trips) {
  const box = $('#fc');
  if (!box) return;
  const body = $('#fc-b', box);
  if (!Settings.get().khoaKey) { body.innerHTML = '<p>국립해양조사원 인증키를 설정에 넣으면 어종별 입질 예보가 여기 나와.</p><div style="margin-top:10px"><a class="btn" href="#/s/key">설정 열기</a></div>'; return; }
  const { pts, mine, base, cur } = fcPoints(trips);
  if (!pts.length) { body.innerHTML = '<p>예보 지점 표가 아직 비어 있어.</p>'; return; }
  const opt = x => `<option value="${esc(x.v)}"${x === cur ? ' selected' : ''}>${x.s ? `${esc(x.s.name)} · ${x.d <= 40 ? `${esc(x.p[1])} ${fmt(x.d, 0)}km` : '입질 지수 없음'}` : `${esc(x.p[1])}${x.d != null ? ` · ${fmt(x.d, 0)}km` : ''}`}</option>`;
  const list = mine.length ? `<optgroup label="내 출조지">${mine.map(opt).join('')}</optgroup><optgroup label="예보 지점(갯바위)">${pts.map(opt).join('')}</optgroup>` : pts.map(opt).join('');
  const sel = `<select class="fc-sel" id="fc-pt" aria-label="예보 지점">${cur ? '' : '<option value="">지점 고르기</option>'}${list}</select>`;
  $('.fc-h', box).insertAdjacentHTML('beforeend', sel);
  $('#fc-pt').onchange = e => { Settings.set({ fcPt: e.target.value }); $('#fc-pt').remove(); fillFc(trips); };
  if (!cur) { body.innerHTML = `<p>${base ? '' : '위치가 있는 출조 기록이 아직 없어. '}예보를 볼 지점을 골라 줘.</p>`; return; }
  if (cur.s && cur.d > 40) { body.innerHTML = `<p>${esc(cur.s.name)}에서 가장 가까운 ${esc(cur.p[1])} 지점이 ${fmt(cur.d, 0)}km 떨어져 있어 입질 지수를 안 붙여(출조지 비교와 같은 기준).</p>`; return; }
  body.innerHTML = '<p>불러오는 중…</p>';
  const r = await fishFc(cur.p);
  if (!box.isConnected || $('#fc-pt').value !== cur.v) return; // 그사이 화면이나 지점이 바뀜
  if (r.error) {
    body.innerHTML = `<p>예보를 못 가져왔어. ${esc(r.error)}</p><div style="margin-top:10px"><button class="btn" id="fc-re">다시 시도</button></div>`;
    $('#fc-re').onclick = () => { $('#fc-pt').remove(); fillFc(trips); };
    return;
  }
  const days = r.days.filter(d => d.date >= todayStr());
  if (!days.length) { body.innerHTML = '<p>이 지점 예보가 아직 없어.</p>'; return; }
  const shown = fcAll ? days : days.slice(0, 3);
  // 내 출조지(cur.s)가 막힌 곳 0.5km 안이면 입질 줄 위에 알림(5절 14 표). 앱이 가까운 갯바위 지점을 저절로 고른 때(cur.s 없음)는 안 붙임
  body.innerHTML = (cur.s ? nearNote(cur.s.lat, cur.s.lon) : '') + shown.map(d => `<div class="fc-row"><div class="fc-day"><b>${+d.date.slice(8)}</b> ${wdOf(d.date)}<small>${Lib.mulddae(d.date)}</small></div>${spTiles(d.sp)}</div>`).join('') + etcFish(cur.p[1], shown.flatMap(d => d.sp)) +
    `<div class="fc-f"><span>${SRC_FISH} · ${cur.s ? `${esc(cur.s.name)}엔 지수가 따로 없어 가장 가까운 ${esc(cur.p[1])} 갯바위 지점(${fmt(cur.d, 0)}km) 기준이야` : `방파제 지수가 따로 없어 가장 가까운 갯바위 기준이야${base ? ' · 거리는 마지막 출조 장소에서' : ''}`}</span>${days.length > 3 ? `<button class="lnk" id="fc-more" aria-expanded="${fcAll}">${fcAll ? '3일만 보기' : `${days.length}일 모두 보기`}</button>` : ''}</div>`;
  if ($('#fc-more')) $('#fc-more').onclick = () => { fcAll = !fcAll; $('#fc-pt').remove(); fillFc(trips); };
}
// 저장된 원자료로 낚시한 시간대 요약을 다시 계산 (시간만 바꿔도 다시 안 불러오게)
const condOf = t => (t.cond && t.cond.raw ? Lib.summarize(t.cond.raw, t.start, t.end) : null);
async function ensureCond(t) {
  if (!condKey(t) || !condStale(t)) return false;
  const c = await fetchCond(t);
  if (!c) return false; // 못 받으면 있던 값을 그대로 둠
  // 바다·날씨 중 못 받은 쪽은 있던 값을 두고 받은 때도 그대로 둠(다시 받기가 이어지게). 예전 모양(24칸)이라 섞을 수 없으면 안 바꿈
  const merge = x => {
    const o = x.cond && x.cond.key === c.key && x.cond.raw ? x.cond : null, raw = { ...c.raw };
    let at = c.fetchedAt;
    for (const side of [SEA, AIR]) if (!got(raw, side, x) && o && got(o.raw, side, x)) {
      if (o.raw.off !== raw.off) return null;
      for (const k of side) if (k in o.raw) raw[k] = o.raw[k];
      at = o.fetchedAt;
    }
    x.cond = { key: c.key, fetchedAt: at, raw, sst: Lib.summarize(raw, x.start, x.end).sst }; // sst: 비슷한 조건 찾기용
    return x;
  };
  const saved = await DB.patch('trips', t.id, x => (sameSpot(x, t) ? merge(x) : null)); // 그사이 지웠거나 날짜·자리를 바꿨으면 안 씀
  if (!saved) return false;
  t.cond = saved.cond;
  return true;
}

// ── 달력 ──
async function viewMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  const prev = `${m === 1 ? y - 1 : y}-${pad2(m === 1 ? 12 : m - 1)}`, next = `${m === 12 ? y + 1 : y}-${pad2(m === 12 ? 1 : m + 1)}`;
  const all = await DB.all('trips');
  // 날짜는 최근 순, 같은 날은 시작 시각 순(하루 화면과 같게)
  const trips = all.filter(t => t.date.startsWith(ym)).sort((a, b) => b.date.localeCompare(a.date) || (a.start || '99').localeCompare(b.start || '99'));
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const today = todayStr();
  let cells = WD.map((w, i) => `<div class="wd${i ? '' : ' sunh'}" aria-hidden="true">${w}</div>`).join('') + '<div></div>'.repeat(first);
  for (let d = 1; d <= days; d++) {
    const s = `${ym}-${pad2(d)}`, mul = Lib.mulddae(s);
    const ts = trips.filter(t => t.date === s), n = ts.reduce((a, t) => a + fishN(t), 0);
    const kind = ts.length ? (s > today ? 'plan' : n ? 'fish' : 'skunk') : ''; // 앞날은 조과를 적었어도 예정
    const say = { fish: `, 조과 ${n}마리`, skunk: ', 꽝', plan: ', 출조 예정' }[kind] || '';
    const cls = ['d', (first + d - 1) % 7 === 0 && 'sun', s === today && 'today'].filter(Boolean).join(' ');
    cells += `<button class="${cls}" data-date="${s}" data-n="${ts.length}"${ts.length === 1 ? ` data-id="${ts[0].id}"` : ''} aria-label="${m}월 ${d}일 ${WD[(first + d - 1) % 7]}요일, ${mul}${say}${ts.length > 1 ? `, 기록 ${ts.length}개` : ''}"${s === today ? ' aria-current="date"' : ''}>` +
      `<span class="n" aria-hidden="true">${d}</span><span class="m${mul === '조금' ? ' jo' : ''}" aria-hidden="true">${mul}</span>${kind ? `<i class="mark ${kind}" aria-hidden="true"></i>` : ''}</button>`;
  }
  const forecast = ym >= today.slice(0, 7);
  const list = trips.length ? trips.map(tripRow).join('') :
    `<p class="month-empty">${m}월 출조 기록이 없어.<br>날짜를 눌러 기록을 남겨 봐.</p>`;
  const sum = Lib.monthSum(trips.filter(t => !isPlan(t))), plans = trips.some(isPlan);
  app.innerHTML = `
    <main class="sea-screen journal">
      <header class="sea-head">
        ${DiaryUI.contours}
        <div class="bar">
          <h1><button id="ym" aria-label="${y}년 ${m}월, 달 고르기">${y}년 ${m}월 ${ICON('right')}</button></h1>
          <button class="ib" data-go="${prev}" aria-label="이전 달">${ICON('left')}</button>
          <button class="ib" data-go="${next}" aria-label="다음 달">${ICON('right')}</button>
          <a class="ib" href="#/s" aria-label="설정">${ICON('gear')}</a>
        </div>
        <div class="month-summary">
          <div class="month-days">이달의 조과 <span><strong${sum.fish >= 1000 ? ' class="large"' : ''}>${sum.fish}</strong>마리</span></div>
          <div class="month-detail"><span>출조 <b>${sum.days}</b>일 · <b>${sum.places}</b>곳</span><span>꽝 <b>${sum.skunkDays}</b>일</span></div>
          <a class="sea-flag" href="#/map" aria-label="출조 지도">지도</a>
        </div>
      </header>
      <div class="cal" role="group" aria-label="${m}월 달력">${cells}</div>
      <div class="month-key sea-pad">
        <div class="legend" aria-hidden="true"><span><i class="mark fish"></i>조과</span><span><i class="mark skunk"></i>꽝</span>${plans ? '<span><i class="mark plan"></i>예정</span>' : ''}</div>
        <div class="journal-look"><a href="#/look">돌아보기${ICON('right')}</a></div>
      </div>
      ${forecast ? `<div class="sea-metrics" role="group" aria-label="달력 아래에 볼 내용">
        <button aria-pressed="true" aria-controls="month-list">출조 기록</button>
        <button aria-pressed="false" aria-controls="fc">이번 주 입질 예보</button>
      </div>` : `<h2 class="month-caption">${m}월 출조 기록</h2>`}
      <section id="month-list" aria-label="${m}월 출조 기록">${list}</section>
      ${forecast ? `<section id="fc" hidden aria-label="이번 주 입질 예보"><div class="fc-h"></div><div id="fc-b" aria-live="polite"></div></section>` : ''}
      <a class="month-compare" href="#/sp">${ICON('pin')}출조지 비교 · 시간대별 예보${ICON('right')}</a>
    </main>
    ${DiaryUI.nav('month', today)}`;
  app.querySelectorAll('[data-go]').forEach(b => b.onclick = () => location.replace(`#/m/${b.dataset.go}`));
  $('#ym').onclick = () => pickMonth(ym, all);
  // 기록 1개 → 바로 상세, 2개 이상 → 하루 화면. 기록 없는 앞날 → 6일 안이면 그날 출조지 비교, 더 먼 날은 묻고 예정 적기(⑥-L 다-1·5)
  app.querySelectorAll('.d').forEach(b => b.onclick = () => {
    const d = b.dataset.date, ahead = Lib.dayNum(d) - Lib.dayNum(today);
    if (b.dataset.id) location.hash = `#/t/${b.dataset.id}`;
    else if (+b.dataset.n) location.hash = `#/d/${d}`;
    else if (ahead > 0 && ahead <= 6) { spDate = d; location.hash = '#/sp'; }
    else if (ahead > 6) { if (confirm(`${md(d)} 예보는 아직 안 나와(오늘부터 6일 뒤까지만 나와). 이 날 출조 예정을 적을까?`)) location.hash = `#/new/${d}`; }
    else location.hash = `#/new/${d}`;
  });
  if (forecast) {
    const modes = app.querySelectorAll('.journal .sea-metrics button');
    let loaded = false;
    modes.forEach(b => b.onclick = () => {
      const showFc = b.getAttribute('aria-controls') === 'fc';
      modes.forEach(other => other.setAttribute('aria-pressed', other === b));
      $('#month-list').hidden = showFc;
      $('#fc').hidden = !showFc;
      if (showFc && !loaded) { loaded = true; fillFc(all); }
    });
  }
}
// 달력과 돌아보기에서는 날짜·장소 옆에 어종별 결과를 바로 읽게 한다.
function tripRow(t) {
  const result = !isPlan(t) && fishN(t) ? speciesCount(t).map(([sp, n]) => `${esc(sp)} ${n}마리`) : [];
  const visible = result.length > 2 ? [`${result.length}종`, `${fishN(t)}마리`] : result;
  return `
    <a class="trip journal-trip" href="#/t/${t.id}" aria-label="${md(t.date)} ${esc(t.place || '장소 없음')}, ${Lib.mulddae(t.date)}${t.start ? `, ${esc(tspan(t))}` : ''}, ${isPlan(t) ? '출조 예정' : resTx(t)}${result.length ? ', ' + result.join(', ') : ''}">
      <div class="dt" aria-hidden="true"><b>${+t.date.slice(8)}</b><small>${wdOf(t.date)}</small></div>
      <div class="info" aria-hidden="true">
        <div class="pl">${esc(t.place || '장소 없음')}</div>
        <div class="sub">${Lib.mulddae(t.date)}${t.start ? ` · ${esc(tspan(t))}` : ''}</div>
      </div>
      <div class="trip-result" aria-hidden="true">${visible.length ? visible.map(r => `<span>${r}</span>`).join('') : `<span class="${isPlan(t) ? 'planned' : 'blank'}">${resTx(t)}</span>`}</div>
      ${ICON('right').replace('class="ico"', 'class="ico chev"')}
    </a>`;
}
// 목록 칩: 예정(앞날) → 어종별 마릿수 → 꽝. 보내기·받은 기록 목록에 사용
const chipsOf = t => (isPlan(t) ? '<span class="chip plan">예정</span>' : fishN(t) ? speciesCount(t).map(([sp, c]) => `<span class="chip">${esc(sp)} ${c}</span>`).join('') : '<span class="chip skunk">꽝</span>');
// 하루 기록(사용자 "하루에 여러 포인트 다닐땐 어떻게 남김?", ⑥-K): 기록이 2개 이상인 날 칸을 누르면 그날 기록 전부와 [이 날 다른 기록 만들기](⑥-L: 1개면 바로 상세)
async function viewDay(date) {
  const ts = (await DB.all('trips')).filter(t => t.date === date).sort((a, b) => (a.start || '99').localeCompare(b.start || '99'));
  if (!ts.length) { location.replace(`#/m/${date.slice(0, 7)}`); return; }
  app.innerHTML = `
    ${bar(`${md(date)} ${wdOf(date)}요일`, `<button class="ib" id="back" aria-label="달력으로">${ICON('left')}</button>`)}
    <main class="sea-screen folio one-day">
      <div class="day-head"><span>${Lib.mulddae(date)} · 출조 기록</span><strong>${ts.length}</strong>건</div>
      ${ts.map(tripRow).join('')}
      <div class="actions sea-pad"><a class="btn pri" href="#/new/${date}">${ICON('plus')}이 날 다른 기록 만들기</a></div>
    </main>`;
  $('#back').onclick = () => goBack(`#/m/${date.slice(0, 7)}`);
}
function speciesCount(t) {
  const c = {};
  if (!t.skunk) for (const x of t.catches || []) if (x.species) c[x.species] = (c[x.species] || 0) + 1;
  return Object.entries(c);
}
// 크기·시간·방생 없는 조과는 같은 어종끼리 한 줄로 접음(저장은 마리마다 그대로, ⑥-L: 주꾸미 12마리 = 12줄이던 것). open: 기록 화면에서 펼쳐 둔 줄
const plain = c => !!c.species && !c.time && !c.size && !c.released && !c.open;
function foldCatches(list) {
  const out = [], at = new Map();
  for (const c of list) {
    if (plain(c) && at.has(c.species)) { out[at.get(c.species)].n++; continue; }
    if (plain(c)) at.set(c.species, out.length);
    out.push({ c, n: 1 });
  }
  return out;
}

// ── 지도: Leaflet + OpenStreetMap 타일(출처 표시 필수) ──
let liveMap = null; // 화면을 옮길 때 지움
const KOREA = [36.3, 127.8];
// 네이버지도 앱 열기(공식 URL Scheme, 넷 다 필수, appname=웹 주소). 앱이 깔려 있어야 열림
const nmap = (lat, lon, name) => `nmap://place?lat=${lat.toFixed(6)}&lng=${lon.toFixed(6)}&name=${encodeURIComponent(name || '출조 장소')}&appname=${encodeURIComponent(location.origin + location.pathname)}`;
function baseMap(el) {
  liveMap = L.map(el, { zoomControl: false });
  L.control.zoom({ zoomInTitle: '확대', zoomOutTitle: '축소' }).addTo(liveMap);
  liveMap.on('popupopen', e => { const b = e.popup.getElement().querySelector('.leaflet-popup-close-button'); if (b) b.setAttribute('aria-label', '닫기'); });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(liveMap);
  return liveMap;
}
// 공공 낚시 포인트 점(누르면 이름·자세히)
function ptLayer() {
  const cv = L.canvas({ tolerance: 5 }), rock = cssv('--pt-rock'), boat = cssv('--pt-boat');
  return L.layerGroup(PTS.map(p => L.circleMarker([p[10], p[11]], { renderer: cv, radius: 6, color: '#fff', weight: 1.5, fillColor: p[1] === '선상' ? boat : rock, fillOpacity: 0.9, bubblingMouseEvents: false })
    .bindPopup(`<div class="pop"><b>${esc(p[4])}</b><small>${esc(ptSub(p))}</small><a href="#/sp/${p[0]}">자세히 보기</a></div>`)));
}
const spotPin = () => L.marker([0, 0], { draggable: true, title: '고른 자리', icon: L.divIcon({ className: 'pickpin', html: '<svg viewBox="0 0 24 24"><path d="M12 22s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="10" r="2.6"/></svg>', iconSize: [44, 44], iconAnchor: [22, 42] }) });

// ── 막힌 곳 지도 표시: 승인 시안 `시안/13_막힌곳_codex/3차_claude/blocks.js` 40~192행을 옮김(묶기·이름표 자리·낭독기 글 그대로)
let blkMarks = null; // 지도를 처음 열 때 만듦
const blkAll = () => blkMarks ||= BLOCKS.flatMap(b => b.ids.map(id => RAW_PT.get(id)).filter(Boolean).map(p => ({ id: p[0], name: p[4], ll: L.latLng(p[10], p[11]), b })));
const blkIsland = b => b.zone.replace(/\s*\(.*?\)/g, '').replace(/\s*앞바다/g, '').trim(); // 문구초안 7절: 괄호 지번과 "앞바다"를 뺀 말
const blkZones = ms => BLOCKS.filter(b => ms.some(m => m.b === b));
const blkIsles = ms => [...new Set(BLOCKS.map(blkIsland))].filter(i => ms.some(m => blkIsland(m.b) === i)); // BLOCKS가 이 아래에서 정의돼 그때그때 만듦
const blkSym = ban => `<svg aria-hidden="true"><use href="#${ban ? 'ban' : 'check'}"/></svg>`;
const DOWN = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
// 화면 낭독기 글(문구초안 1절 낱개, 7절 모은 표시)
function blkAria(ms, trip) {
  if (ms.length === 1) return `막힌 곳 ${ms[0].name}, ${blockLv(ms[0].b)}`;
  const nb = ms.filter(m => m.b.ban).length, nc = ms.length - nb, isl = blkIsles(ms);
  const kinds = nb && nc ? `출입 금지 ${nb}곳, 출입 확인 필요 ${nc}곳` : blockLv({ ban: !!nb });
  if (isl.length === 1) return `막힌 곳 ${isl[0]} ${ms.length}곳, ${kinds}`;
  return `막힌 곳 ${ms.length}곳, ${kinds}. ${isl.length > 3 ? isl.slice(0, 3).join(', ') + ' 등' : isl.join(', ')}${trip ? '. 누르면 지도가 확대돼.' : ''}`;
}
const blkBadge = ms => {
  if (ms.length === 1) return blkSym(ms[0].b.ban);
  const nb = ms.filter(m => m.b.ban).length, nc = ms.length - nb;
  return (nb ? blkSym(true) + nb : '') + (nb && nc ? '<i></i>' : '') + (nc ? blkSym(false) + nc : '');
};
// 가까운 표시 묶기. 멀리서는 구분이 섞여도 묶고, 배율 13부터는 같은 구역끼리만. 고른 낱개는 단독으로 남김
function blkGroups(map, sel) {
  const z = map.getZoom(), tight = z >= 13, out = [];
  for (const m of blkAll()) {
    const pt = map.project(m.ll, z), alone = sel && sel.single && sel.ids.has(m.id);
    const c = alone ? null : out.find(c => { const d = c.pt.distanceTo(pt); return !c.alone && (d < 22 || d < 28 && (!tight || c.ms[0].b === m.b)); }); // 22px 안이면 누르는 칸 가운데가 겹쳐 구역이 달라도 묶음
    if (c) c.ms.push(m); else out.push({ pt, ms: [m], alone });
  }
  const mid = c => { c.ll = L.latLng(c.ms.reduce((a, m) => a + m.ll.lat, 0) / c.ms.length, c.ms.reduce((a, m) => a + m.ll.lng, 0) / c.ms.length); c.pt = map.project(c.ll, z); };
  out.forEach(mid);
  // 가운데로 옮긴 묶음끼리 22px 안이거나 숫자 표시 모양이 겹치면 한 번 더 합침
  const bw = ms => { if (ms.length === 1) return ms[0].b.ban ? 23 : 26; const nb = ms.filter(m => m.b.ban).length, nc = ms.length - nb; return 10 + (nb ? 21 + 8 * String(nb).length : 0) + (nc ? 21 + 8 * String(nc).length : 0) + (nb && nc ? 6 : 0); }; // .blk.many .badge 너비 어림
  const bh = ms => ms.length > 1 ? 26 : bw(ms);
  const over = (a, b) => Math.abs(a.pt.x - b.pt.x) < (bw(a.ms) + bw(b.ms)) / 2 && Math.abs(a.pt.y - b.pt.y) < (bh(a.ms) + bh(b.ms)) / 2;
  const merge = () => { for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
    const a = out[i], b = out[j];
    if (!a.alone && !b.alone && (a.pt.distanceTo(b.pt) < 22 || over(a, b))) { a.ms.push(...b.ms); out.splice(j, 1); mid(a); j = i; }
  } };
  // 고른 표시(38px)와 겹치는 묶음은 덜 움직이는 쪽으로 비켜 둠. 비킨 묶음이 다른 표시와 겹치면 다시 합치고 또 비킴
  const push = () => { let moved = false; for (const a of out.filter(c => c.alone)) for (const b of out) {
    if (b.alone) continue;
    const ow = (38 + bw(b.ms)) / 2 + 2, oh = (38 + bh(b.ms)) / 2 + 2, dx = b.pt.x - a.pt.x, dy = b.pt.y - a.pt.y;
    if (Math.abs(dx) >= ow || Math.abs(dy) >= oh) continue;
    b.pt = ow - Math.abs(dx) < oh - Math.abs(dy) ? L.point(a.pt.x + (dx < 0 ? -ow : ow), b.pt.y) : L.point(b.pt.x, a.pt.y + (dy < 0 ? -oh : oh));
    b.ll = map.unproject(b.pt, z); moved = true;
  } return moved; };
  for (let k = 0; k < 5; k++) { merge(); if (!push()) break; }
  return out;
}
// 막힌 곳 층: 표시와 이름표(배율 10부터). onPick이 있으면 '지도에 찍기'(누르면 핀), 없으면 출조 지도(누르면 상세나 확대)
function blockLayer(map, { onOpen, onPick } = {}) {
  const layer = L.layerGroup().addTo(map), tags = L.layerGroup().addTo(map);
  let sel = null, cs = [];
  function draw() {
    layer.clearLayers();
    cs = blkGroups(map, sel);
    for (const c of cs) {
      const many = c.ms.length > 1, warn = c.ms.every(m => !m.b.ban);
      const chosen = sel && (sel.single ? c.alone : c.ms.some(m => sel.ids.has(m.id)));
      const mk = L.marker(c.ll, { zIndexOffset: chosen ? 1000 : 500, icon: L.divIcon({ className: 'blk' + (many ? ' many' : '') + (warn ? ' warn' : '') + (chosen ? ' chosen' : ''), html: `<span class="badge">${blkBadge(c.ms)}</span>`, iconSize: [44, 44] }) }).addTo(layer);
      const el = mk.getElement();
      c.badge = el.firstChild;
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', blkAria(c.ms, !onPick && blkIsles(c.ms).length > 1));
      c.act = () => {
        if (onPick) return onPick(c.ms.length === 1 ? c.ms[0].ll : c.ll);
        if (blkIsles(c.ms).length > 1) return map.fitBounds(L.latLngBounds(c.ms.map(m => m.ll)), { padding: [56, 56], maxZoom: 13 });
        sel = { ids: new Set(c.ms.map(m => m.id)), single: c.ms.length === 1 };
        draw();
        onOpen && onOpen(c.ms);
      };
      mk.on('click', c.act);
      // Leaflet은 Enter를 click으로 바꾸지 않아서 직접 받음. 상세가 열리면 포커스를 상세 제목으로(3차 검수 개선 제안), 확대면 지도로
      el.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        const box = map.getContainer(), zoom = !onPick && blkIsles(c.ms).length > 1;
        c.act();
        if (zoom) map.once('zoomend', () => box.focus());
        else if (!onPick) document.getElementById('spot')?.focus();
      });
    }
    place();
  }
  // 이름표: 배율 10부터. 한 구역만 있는 표시는 "구역 · 구분", 한 섬의 두 구역이 섞인 표시는 섬 이름만, 여러 섬이 모인 표시는 이름표 없음(문구초안 7절).
  // 자리는 표시 둘레 네 곳 중 다른 표시·핀·지도 단추·지도 끝과 안 겹치는 첫 곳. 빈 곳이 없으면 안 그림(같은 말이 낭독기 글과 상세에 있음)
  function place() {
    tags.clearLayers();
    if (map.getZoom() < 10) return;
    const box = map.getContainer().getBoundingClientRect(), W = box.width, H = box.height;
    const taken = [...map.getContainer().querySelectorAll('.blk .badge, .pickpin, .pin, .leaflet-control')].map(el => {
      const r = el.getBoundingClientRect();
      return [r.left - box.left - 3, r.top - box.top - 3, r.right - box.left + 3, r.bottom - box.top + 3];
    });
    const hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    const tag = (anchors, html, up, warn) => {
      const mk = L.marker(anchors[0].ll, { interactive: false, keyboard: false, zIndexOffset: -50, icon: L.divIcon({ className: 'blk-tag' + (warn ? ' warn' : ''), html: `<span>${html}</span>`, iconSize: [0, 0] }) }).addTo(tags);
      const s = mk.getElement().firstChild, w = s.offsetWidth, h = s.offsetHeight;
      L.DomEvent.disableClickPropagation(s);
      for (const c of anchors) {
        const p = map.latLngToContainerPoint(c.ll), bx = c.badge.offsetWidth / 2 + 6, by = c.badge.offsetHeight / 2 + 6;
        const xs = [-w / 2, -14, 14 - w], ys = [-h / 2, -6, 6 - h]; // 각 면마다 가운데·한쪽 끝 맞춤(이름표가 늘 표시에 닿게)
        const below = xs.map(x => [x, by]), above = xs.map(x => [x, -by - h]), right = ys.map(y => [bx, y]), left = ys.map(y => [-bx - w, y]);
        for (const [dx, dy] of (up ? [above, below, right, left] : [below, above, right, left]).flat()) {
          const q = [p.x + dx, p.y + dy, p.x + dx + w, p.y + dy + h];
          if (q[0] < 4 || q[1] < 4 || q[2] > W - 4 || q[3] > H - 4 || taken.some(t => hit(q, t))) continue;
          mk.setLatLng(c.ll);
          s.style.transform = `translate(${dx}px,${dy}px)`;
          s.onclick = e => { L.DomEvent.stop(e); c.act(); }; // 키보드는 같은 동작의 표시가 받음
          taken.push(q);
          return true;
        }
      }
      mk.remove();
      return false;
    };
    // 구역 이름표는 그 구역만 든 표시에 먼저, 자리가 없으면 그 구역이 섞인 표시에. 섞인 표시는 이름표를 못 단 구역이 있을 때만 섬 이름
    const one = cs.filter(c => blkIsles(c.ms).length === 1), done = new Set();
    for (const b of [...BLOCKS].sort((x, y) => y.ban - x.ban)) { // 금지 이름표가 먼저 자리를 잡음
      const order = (x, y) => b.ban ? y.ll.lat - x.ll.lat : x.ll.lat - y.ll.lat, has = one.filter(c => c.ms.some(m => m.b === b));
      const pure = has.filter(c => c.ms.every(m => m.b === b)).sort(order);
      const ps = pure.length ? [...pure, ...has.filter(c => c.ms.some(m => m.b !== b)).sort(order)] : [];
      if (ps.length && tag(ps, `${esc(b.zone)} · <b>${blockLv(b)}</b>`, b.ban, !b.ban)) done.add(b);
    }
    for (const i of new Set(BLOCKS.map(blkIsland))) { // 섬 이름표는 섬마다 하나, 그 섬 구역 이름표가 하나도 없을 때만
      const ms = one.filter(c => blkIsles(c.ms)[0] === i && blkZones(c.ms).length > 1).sort((x, y) => y.ll.lat - x.ll.lat);
      if (ms.length && ![...done].some(b => blkIsland(b) === i)) tag(ms, esc(i), true, false);
    }
  }
  map.on('zoomend', draw);
  map.on('moveend', place);
  draw();
  return { place, clear() { sel = null; draw(); } };
}
// 표시를 누른 뒤 아래 칸(명세: 이름 → 구역·구분 → 이유 → 벌칙 → 근거. 모은 표시는 이름 줄 없이, 금지는 펼치고 확인 필요는 접음)
const blkZoneLine = b => `${SIGN(b.ban)}${esc(b.zone)} <strong>· ${blockLv(b)}</strong>`;
function blkDetail(ms) {
  const X = `<button class="ib x" id="dt-x" aria-label="닫기">${ICON('x')}</button>`, zs = blkZones(ms).sort((a, b) => b.ban - a.ban);
  if (ms.length === 1) return `<header class="place"><h2 id="spot" tabindex="-1">${esc(ms[0].name)}</h2>${X}</header>
    <details class="${zs[0].ban ? '' : 'warn'}" open><summary class="status">${blkZoneLine(zs[0])}${DOWN}</summary>${whyHtml(zs[0])}</details>`;
  const [first, ...rest] = zs;
  return `<div class="zone${first.ban ? '' : ' warn'}"><h2 class="status zone-h" id="spot" tabindex="-1">${blkZoneLine(first)}</h2>${X}${whyHtml(first)}</div>`
    + rest.map(b => `<details class="${b.ban ? '' : 'warn'}"${b.ban ? ' open' : ''}><summary class="status">${blkZoneLine(b)}${DOWN}</summary>${whyHtml(b)}</details>`).join('');
}
const BLK_KEY = p => `<section class="key" aria-labelledby="key-h"><div class="key-list"><h2 id="key-h">막힌 곳</h2><span>${SIGN(true)}출입 금지</span><span>${SIGN(false)}출입 확인 필요</span></div><p>${p}</p></section>`;

async function viewMap() {
  const spots = new Map(); // 같은 자리(약 10m)는 핀 하나로
  const all = (await DB.all('trips')).sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start));
  for (const t of all.filter(t => t.lat != null)) {
    const k = `${t.lat.toFixed(4)},${t.lon.toFixed(4)}`;
    spots.set(k, [...(spots.get(k) || []), t]);
  }
  const noLoc = all.filter(t => t.lat == null).length;
  const shared = (await DB.all('shared')).sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start));
  let showF = !!Settings.get().showFriends;
  const favs = starred(), { mapSpots: showS = true, mapPts: showP = false } = Settings.get(); // 처음엔 내 출조지만 켬(낚시 포인트 1,287곳은 켤 때만)
  app.innerHTML = `<div class="mapview trip-map">
    ${bar('출조 지도', `<button class="ib" id="back" aria-label="달력으로">${ICON('left')}</button>`, `<a class="ib" href="#/sp/add" aria-label="출조지 고르기">${ICON('plus')}</a>`)}
    <div class="mapwrap"><div class="map" id="map" aria-label="출조 지도"></div></div>
    ${BLK_KEY('표시가 없다고 낚시해도 되는 곳은 아니야.')}
    <section class="map-dock" aria-label="출조 장소와 표시 항목">
      <div class="map-total">
        ${spots.size ? `<div><span>${shared.length ? '내 장소' : '출조 장소'}</span><strong>${spots.size}</strong>곳</div>` : '<span>위치가 있는 기록이 아직 없어</span>'}
        ${noLoc || shared.length ? `<small>${noLoc ? `위치 없는 기록 ${noLoc}건` : ''}${noLoc && shared.length ? '<br>' : ''}${shared.length ? `친구 기록 ${shared.length}건` : ''}</small>` : ''}
      </div>
      <div class="map-tg" role="group" aria-label="지도에 보일 것">${favs.length ? `<button class="tg" id="mg-s" aria-pressed="${!!showS}">내 출조지</button>` : ''}<button class="tg" id="mg-p" aria-pressed="${!!showP}">낚시 포인트</button>${shared.length ? `<button class="tg" id="fr" aria-pressed="${showF}">친구 기록</button>` : ''}</div>
      <div class="legend map-lg" aria-hidden="true"><span><i class="mark fish"></i>${shared.length ? '내 조과' : '조과'}</span><span><i class="mark skunk"></i>${shared.length ? '내 꽝' : '꽝'}</span>${all.some(t => t.lat != null && isPlan(t)) ? '<span><i class="mark plan"></i>예정</span>' : ''}${shared.length ? '<span id="lg-fr"><i class="mark friend"></i>친구</span>' : ''}<span id="lg-p"><i class="mark pt rock"></i>갯바위<i class="mark pt boat"></i>선상</span></div>
    </section>
    <section class="detail" aria-labelledby="spot" hidden></section>
  </div>`;
  $('#back').onclick = () => goBack('#/');
  const map = baseMap($('#map')), pts = [];
  const popH = { maxHeight: Math.max(200, Math.round(innerHeight * 0.5)) }; // 기록이 많으면 팝업 안에서 넘김(화면 밖으로 잘리던 것)
  // 막힌 곳 핀 창(명세 5절 3·12): 구분·구역과 [이유 보기]만, "자리 정보 · 예보"·"여기서 출조 기록"은 안 냄. 핀 이름에 구분(aria-label, 5절 13처럼)
  const isBlk = id => BLK.has(id) || !!OFF_TX[id], spc = spotCands();
  const blkHit = t => { const p = spotHere(t, spc); return !p ? null : BLK.has(p[0]) || OFF_TX[p[0]] && p[1] === t.place ? p[0] : OFF_TX[p[0]] ? '~' + t.id : null; }; // 두 곳: 이름까지 같으면 그곳, 다르면 '~기록 id'로 OFF_NEAR(12)
  const popBlk = id => { const near = id.startsWith('~'), b = BLK.get(id); // 문구초안 1절 "막힌 곳 · {구분} · {구역}", 두 곳은 짧은 글(6절), 이유는 자리 화면이나 기록 화면에서
    return `<small class="pop-blk${b && b.ban ? '' : ' warn'}">${SIGN(!!b && b.ban)}<span>${b ? `막힌 곳 · <strong>${blockLv(b)}</strong> · ${esc(b.zone)}` : near ? esc(OFF_NEAR.tx) : '목록에서 뺀 곳 · 출입이 제한됐을 수 있어'}</span></small><a href="${near ? `#/t/${id.slice(1)}` : `#/sp/${id}`}">이유 보기</a>`; };
  const blkTitle = id => id && id[0] !== '~' ? `, 막힌 곳${BLK.has(id) ? ' ' + blockLv(BLK.get(id)) : ''}` : '';
  const aria = (m, label) => label ? m.on('add', () => m.getElement()?.setAttribute('aria-label', label)) : m; // 안에 수가 적힌 핀은 title만으로는 이름이 숫자가 됨
  const spLinks = (s, done) => isBlk(s.id) ? (s.id === done ? '' : popBlk(s.id)) : `<a href="#/sp/${encodeURIComponent(s.id)}">자리 정보 · 예보</a><a href="#/new/sp/${encodeURIComponent(s.id)}">여기서 출조 기록</a>${s.id.startsWith('m:') ? `<a href="#/mv/${encodeURIComponent(s.id)}">위치 옮기기</a>` : ''}`;
  for (const [k, ts] of spots) {
    const fav = favs.filter(s => `${s.lat.toFixed(4)},${s.lon.toFixed(4)}` === k); // 같은 자리의 내 출조지는 이 핀에 같이
    const n = ts.reduce((a, t) => a + (isPlan(t) ? 0 : fishN(t)), 0), ll = [ts[0].lat, ts[0].lon], name = (ts.find(t => t.place) || {}).place || '장소 없음';
    const kind = n ? 'fish' : ts.every(isPlan) ? 'plan' : 'skunk';
    const bid = ts.map(blkHit).find(Boolean) || fav.map(s => s.id).find(isBlk);
    const title = `${name}${blkTitle(bid)}, 출조 ${ts.length}번, ${n ? `조과 ${n}마리` : kind === 'plan' ? '예정' : '꽝'}`;
    pts.push(ll);
    aria(L.marker(ll, { title, zIndexOffset: 1500, icon: L.divIcon({ className: `pin ${kind}`, html: ts.length > 1 ? `<b>${ts.length}</b>` : '', iconSize: [40, 40] }) }), bid && title)
      .bindPopup(`<div class="pop"><b>${esc(name)}</b>${bid ? popBlk(bid) : ''}${ts.map(t => `<a href="#/t/${t.id}"><span>${md(t.date)} · ${Lib.mulddae(t.date)}</span><em>${resTx(t)}</em></a>`).join('')}${fav.map(s => `<small>★ 내 출조지${s.name === name ? '' : ` ${esc(s.name)}`}</small>${spLinks(s, bid)}`).join('')}<a class="nmap" href="${esc(nmap(ll[0], ll[1], name))}">${ICON('map')}네이버지도에서 열기</a></div>`, popH)
      .addTo(map);
  }
  // 받은 기록: 보낸 사람·같은 자리마다 파란 핀 하나. 흐린 위치는 반지름 2km 점선 원(원래 자리는 이 안 어딘가)
  const friends = L.layerGroup(), fpts = [], fspots = new Map();
  for (const t of shared.filter(t => t.lat != null)) {
    const k = `${t.from}|${t.lat.toFixed(4)},${t.lon.toFixed(4)}`;
    fspots.set(k, [...(fspots.get(k) || []), t]);
  }
  for (const ts of fspots.values()) {
    const t0 = ts[0], ll = [t0.lat, t0.lon], name = ((ts.find(t => t.place) || {}).place || '장소 없음') + (t0.blurred ? ' 근처' : '');
    fpts.push(ll);
    if (t0.blurred) L.circle(ll, { radius: 2000, color: cssv('--tide-ink'), weight: 2, dashArray: '6 6', fillColor: cssv('--tide'), fillOpacity: 0.08, interactive: false }).addTo(friends);
    L.marker(ll, { title: `${t0.from}${iga(t0.from)} 보낸 기록, ${name}, ${ts.length}건`, zIndexOffset: 1500, icon: L.divIcon({ className: 'pin friend', html: `<b>${esc([...t0.from][0])}</b>`, iconSize: [40, 40] }) })
      .bindPopup(`<div class="pop"><b>${esc(name)}</b><small>${esc(t0.from)}${iga(t0.from)} 보낸 기록${t0.blurred ? ' · 위치 1~2km 흐림' : ''}</small>${ts.map(t => `<a href="#/r/${t.id}"><span>${md(t.date)} · ${Lib.mulddae(t.date)}</span><em>${resTx(t)}</em></a>`).join('')}</div>`, popH)
      .addTo(friends);
  }
  const setF = on => {
    showF = on;
    if (on) friends.addTo(map); else friends.remove();
    $('#fr').setAttribute('aria-pressed', on);
    $('#lg-fr').hidden = !on;
  };
  const shown = () => [...pts, ...(showF ? fpts : []), ...($('#mg-s')?.getAttribute('aria-pressed') === 'true' ? nearLL : [])]; // 지금 켜진 핀 전부
  const show = ll => { if (ll.length && !map.getBounds().contains(ll)) map.fitBounds(shown(), { padding: [48, 48], maxZoom: 14 }); }; // 켰는데 화면 밖이면 넓힘
  if (shared.length) { setF(showF); $('#fr').onclick = () => { Settings.set({ showFriends: !showF }); setF(!showF); if (showF) show(fpts); }; }
  // 내 출조지: 같은 자리(약 10m)에 기록 핀이 있으면 그 핀만 보임
  const spotL = L.layerGroup(), near = favs.filter(s => !spots.has(`${s.lat.toFixed(4)},${s.lon.toFixed(4)}`));
  for (const s of near) aria(L.marker([s.lat, s.lon], { title: `내 출조지 ${s.name}${blkTitle(isBlk(s.id) && s.id)}`, zIndexOffset: 1500, icon: L.divIcon({ className: 'pin pin-sp', html: '<i aria-hidden="true"></i>', iconSize: [40, 40] }) }), isBlk(s.id) && `내 출조지 ${s.name}${blkTitle(s.id)}`)
    .bindPopup(`<div class="pop"><b>${esc(s.name)}</b><small>내 출조지${s.kind ? ` · ${esc(s.kind)}` : ''}</small>${spLinks(s)}<a class="nmap" href="${esc(nmap(s.lat, s.lon, s.name))}">${ICON('map')}네이버지도에서 열기</a></div>`, popH).addTo(spotL);
  const nearLL = near.map(s => [s.lat, s.lon]);
  let ptL = null;
  const toggle = (btn, key, layer, after = () => {}) => {
    const set = on => { if (on) layer().addTo(map); else layer().remove(); btn.setAttribute('aria-pressed', on); after(on); };
    set(btn.getAttribute('aria-pressed') === 'true');
    btn.onclick = () => { const on = btn.getAttribute('aria-pressed') !== 'true'; Settings.set({ [key]: on }); set(on); if (on && key === 'mapSpots') show(nearLL); };
  };
  if (favs.length) toggle($('#mg-s'), 'mapSpots', () => spotL);
  toggle($('#mg-p'), 'mapPts', () => (ptL ||= ptLayer()), on => { $('#lg-p').hidden = !on; });
  // 첫 화면: 막힌 표시는 범위에 안 넣음(5절 8). 기록·출조지가 없으면 남쪽으로 내림(시안 1a, 12-18 "뼈대 A"와 같이 정해짐)
  if (shown().length) map.fitBounds(shown(), { padding: [48, 48], maxZoom: 14 }); else map.setView([35.1, 127.19], 7);
  const detail = $('.detail'), dock = $('.map-dock');
  const close = () => { detail.hidden = true; dock.hidden = false; blk.clear(); map.invalidateSize(); };
  const blk = blockLayer(map, { onOpen: ms => {
    detail.innerHTML = blkDetail(ms);
    detail.hidden = false; dock.hidden = true; detail.scrollTop = 0;
    $('#dt-x').onclick = close;
    map.invalidateSize();
    const ll = ms.length === 1 ? ms[0].ll : L.latLngBounds(ms.map(m => m.ll)).getCenter();
    if (!map.getBounds().pad(-0.15).contains(ll)) map.panTo(ll);
  } });
}

// ── 출조지 비교(사용자 "서해 전부"·"동해와 남해도 넣어줘", A안 12-12): 별표한 내 출조지를 날짜 하나로. 자료는 지금과 같음(국립해양조사원·Open-Meteo) ──
const mySpots = () => (Settings.get().spots || []).map(Lib.cleanSpot).filter(Boolean);
const setSpots = list => Settings.set({ spots: list });
// 별표 = 출조지 비교에 넣음. 내가 찍은 곳(m:)·정보를 적은 곳은 별표를 빼도 off로 남김(지우기는 그 곳 화면에서 따로)
const starred = () => mySpots().filter(s => !s.off);
// 고르게 하는 자리(홈·비교·달력 예보 목록)의 즐겨찾기: 막힌 43곳과 구굴도 둘을 뺌(기능저장_제약.md 3절). 전부터 숨긴 6곳은 그대로(8절, 요청 밖)
const pickSpots = () => starred().filter(s => !BLK.has(s.id) && !OFF_TX[s.id]);
const keepSpot = s => s.id.startsWith('m:') || ['kind', 'depth', 'bottom', 'tide', 'memo'].some(k => s[k]);
function toggleStar(id, s) {
  const cur = mySpots(), x = cur.find(c => c.id === id);
  if (!x) setSpots([...cur, s]);
  else if (x.off) setSpots(cur.map(c => (c.id === id ? { ...c, off: false } : c)));
  else setSpots(keepSpot(x) ? cur.map(c => (c.id === id ? { ...c, off: true } : c)) : cur.filter(c => c.id !== id));
  return starred().some(c => c.id === id);
}
const ROCKS = () => Lib.FISH_PTS.filter(p => p[0] === '갯바위'); // 방파제 지수가 없어 갯바위만(사용자 "선상 빼고 안내")
const addDays = (s, n) => Lib.dateOf(Lib.dayNum(s) + n);
// 날씨·바다: 좌표마다 오늘부터 7일 시간별을 한 번에 받아 두고 1시간 지나면 새로
const wxP = new Map();
function spotWx(s) {
  const k = `${s.lat.toFixed(3)},${s.lon.toFixed(3)}`, hit = wxP.get(k);
  if (hit && Date.now() - hit.at < 36e5) return hit.p;
  const q = `latitude=${s.lat.toFixed(2)}&longitude=${s.lon.toFixed(2)}&past_days=1&forecast_days=8&timezone=Asia%2FSeoul`; // 보여 주는 7일 앞뒤로 하루씩: 자정 근처 만조·간조를 찾으려고
  const p = Promise.all([
    getJSON(`https://api.open-meteo.com/v1/forecast?${q}&hourly=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms`),
    getJSON(`https://marine-api.open-meteo.com/v1/marine?${q}&hourly=wave_height,sea_surface_temperature,sea_level_height_msl`),
  ]).then(([wx, mar]) => (wx || mar ? { wx: wx && wx.hourly, mar: mar && mar.hourly } : null));
  wxP.set(k, { at: Date.now(), p });
  p.then(v => { if (!v) wxP.delete(k); });
  return p;
}
// 출조지 하나의 그날: 날씨·바다 시간별, 만조·간조(키 있으면 가까운 예보지점, 없으면 모델 조위), 입질(40km 안 갯바위 지점)
async function spotDay(s, date) {
  const key = !!Settings.get().khoaKey;
  const st = Lib.nearest(Lib.TIDE_STN, s.lat, s.lon), fp = Lib.nearest(ROCKS(), s.lat, s.lon);
  const [w, tide, fish] = await Promise.all([spotWx(s), key && st ? tideFc(st.row[0], date) : null, key && fp && fp.dist <= 40 ? fishFc(fp.row) : null]);
  const day = w ? { ...Lib.dayHours(w.mar, date), ...Lib.dayHours(w.wx, date) } : {};
  const kx = tide && tide.ex && tide.ex.length ? tide.ex : null;
  const ex = kx ? kx.map(e => ({ type: e.type, hour: Lib.toHour(e.time) })) : Lib.dayExtremes(w && w.mar, date);
  return { s, date, key, st, fp, day, ex, model: !kx && ex.length > 0, fd: fish && fish.days ? fish.days.find(d => d.date === date) || null : null, err: (fish && fish.error) || (tide && tide.error) || '' };
}
const exText = (ex, type) => ex.filter(e => e.type === type).map(e => Lib.hhmm(e.hour)).join(' · ') || '—';
const nearTx = st => (st.dist < 1 ? '이 자리' : `${st.row[1]} ${fmt(st.dist, 0)}km`);
// 입질 한 줄이 없을 때 까닭
function fishWhy(i) {
  if (!i.key) return '입질 지수는 설정에 국립해양조사원 키를 넣으면 나와.';
  if (!i.fp || i.fp.dist > 40) return `입질 지수 없음 · 가장 가까운 ${i.fp ? `${i.fp.row[1]} 지점이 ${fmt(i.fp.dist, 0)}km` : '지점이 멀리'} 떨어져 있어.`;
  if (i.err) return `입질 지수를 못 가져왔어. ${i.err}`;
  return '이 날 입질 지수는 아직 안 나와(오늘부터 6일까지만 나와).';
}
let spDate = null;
function spDays(onPick) {
  const today = todayStr();
  if (!spDate || spDate < today || Lib.dayNum(spDate) - Lib.dayNum(today) > 6) spDate = new Date().getHours() < 12 ? today : addDays(today, 1); // 오후엔 내일 출조를 보러 옴
  const ds = [...Array(7).keys()].map(i => addDays(today, i));
  const html = `<div class="sea-week place-week" role="group" aria-label="날짜">${ds.map((d, i) => `<button class="day" data-d="${d}" aria-label="${md(d)} ${wdOf(d)}요일" aria-pressed="${d === spDate}"><span>${i === 0 ? '오늘' : wdOf(d)}</span>${+d.slice(8)}</button>`).join('')}</div>`;
  return { html, bind: () => app.querySelectorAll('.day').forEach(b => b.onclick = () => { spDate = b.dataset.d; onPick(); }) };
}
function viewSpots() { return DiaryUI.compare(); }
// ── 낚시 포인트: 해양수산부 공공 파일(points.js, 사용자 "A" 12-12). [id, 구분, 지역 탭, 묶음, 이름, 수심, 바닥, 좋은 물때, 대상(어종:방법|…), 시군, 위도, 경도] ──
// 막힌 곳 43곳의 글(사용자 "A 이대로 승인" 2026-12-16)과 구굴도 알림 OFF_NEAR(사용자 "A" 같은 날). 원본은 막힌곳_표시/개발/막힌곳_자료.js(대조.js가 봄)이고 12-18에 여기 옮김(test.js가 같은지 봄). 도움 상수는 앱의 SEA와 이름이 겹쳐서 BLOCKS 안에 가둠. 근거: 조사/14_포인트_대조결과.md 1~4·9절, 벌칙 조사/13 Q4 표
// ban: true = 출입 금지, false = 출입 확인 필요. zone 구역 이름, why 막은 이유·기한·못 본 것, fine 벌칙, by 근거, ids 포인트 번호(앱/points.js). OFF_TX: 새로 숨기는 2곳을 전에 즐겨찾기했거나 기록한 사람에게만 보이는 글. OFF_NEAR: 그 2곳(번호는 OFF_TX) 0.5km 안을 찍거나 넣은 누구에게나 보이는 글, tx 짧은 글
const BLOCK_DAY = '2026-12-16';
const BLOCKS = (() => {
const ASK = '국립공원공단에 확인하기 전에는 가지 마.';
const BAN = y => `국립공원 특별보호구역이라 들어가면 안 돼. ${y}년까지.`, F_BAN = '어기면 본인이 50만 원 이하 과태료를 낼 수 있어.';
const SEA = y => `섬과 앞바다가 같이 ${y}년까지 국립공원 특별보호구역이야. 바다 쪽 경계가 어디까지인지는 못 봤어. ${ASK}`, F_SEA = '구역 안이면 본인이 50만 원 이하 과태료를 낼 수 있어.';
const F_REST = '쉬는 구간에 들어간 본인이 과태료를 낼 수 있어. 금액은 50만 원 이하로 보이는데 공고로 확인은 못 했어.';
const REST = '쉬는 구간은 출입 금지고 체험구간은 낚시할 수 있어. 지금도 이어지는지, 언제까지인지, 2026년 구간이 어디인지 못 찾았어.';
const F_FISH = '통제구역 안에서 낚시하면 본인이 300만 원 이하 과태료를 낼 수 있어.';
const TY = n => `통영시 낚시통제구역으로 알려진 '${n}'와 이름이 겹쳐. 고시 원문을 못 봐서 경계와 기한은 몰라. 통영시에 확인하기 전에는 가지 마.`;
return [
  { ban: true, zone: '대삼부도', why: BAN(2038), fine: F_BAN, by: '국립공원공단', ids: ['r403', 'r511', 'r186', 'r686', 'r245', 'r155', 'r212', 'r968', 'r163', 'r817', 'r957', 'r222', 'r568', 'r260', 'r295', 'r128'] },
  { ban: true, zone: '각흘도', why: BAN(2035), fine: F_BAN, by: '국립공원공단', ids: ['r552'] },
  { ban: true, zone: '소슬도', why: BAN(2035), fine: F_BAN, by: '국립공원공단', ids: ['r950'] },
  { ban: true, zone: '간암여(독거도리 산104)', why: BAN(2037), fine: F_BAN, by: '국립공원공단', ids: ['r104'] },
  { ban: false, zone: '대삼부도 앞바다', why: SEA(2038), fine: F_SEA, by: '국립공원공단', ids: ['b72', 'b228'] },
  { ban: false, zone: '소슬도 앞바다', why: SEA(2035), fine: F_SEA, by: '국립공원공단', ids: ['b306'] },
  { ban: false, zone: '간암여 앞바다(독거도리 산104)', why: SEA(2037), fine: F_SEA, by: '국립공원공단', ids: ['b17'] },
  { ban: false, zone: '탑섬', why: `2021년 7월에 목포해경이 상륙 금지 무인도에 들어간 사람을 적발한 섬이야. 지금도 막혀 있는지와 기한은 공고를 못 찾아서 몰라. ${ASK}`, fine: '지금도 상륙 금지면 들어간 본인이 50만 원 이하 과태료를 낼 수 있어.', by: '목포해경 적발 보도(2021년 7월)', ids: ['r754'] },
  { ban: false, zone: '거문도', why: `2023년 3월 15일에 거문도 전 지역에서 갯바위 휴식제를 시작했어. ${REST} ${ASK}`, fine: F_REST, by: '국립공원공단 갯바위 휴식제(2023년 보도)', ids: ['r271', 'r828', 'r767', 'r174', 'r800', 'r594', 'r849', 'r366', 'r723', 'r377'] },
  { ban: false, zone: '여서도', why: `2023년 3월에 갯바위 휴식제를 시작한 섬이야. ${REST} ${ASK}`, fine: F_REST, by: '국립공원공단 갯바위 휴식제(2023년 보도)', ids: ['r593'] },
  { ban: false, zone: '초양도', why: `갯바위 휴식제 대상이라는 말은 찾았는데 공고를 못 봤어. 대상이면 쉬는 구간은 출입 금지야. 구간과 기한은 못 찾았어. ${ASK}`, fine: `휴식제 대상이면 ${F_REST}`, by: '국립공원공단 갯바위 휴식제(검색 발췌만 봄)', ids: ['r348'] },
  { ban: false, zone: '홍현~가천 갯바위', why: '남해군이 2016년 7월 27일에 낚시통제구역으로 고시한 \'홍현~가천 갯바위\'와 이름이 겹쳐. 고시와 경계 도면을 못 봐서 이 자리가 들어가는지와 기한은 몰라. 남해군에 확인하기 전에는 가지 마.', fine: F_FISH, by: '남해군 답변(2017년·2020년, 고시 원문 못 봄)', ids: ['r543'] },
  { ban: false, zone: '항도', why: '남해군이 2016년 7월 27일에 낚시통제구역으로 고시한 \'항도\'와 이름이 겹쳐. 방파제와 갯바위 낚시가 대상이라는데, 이 배낚시 자리도 들어가는지와 경계·기한은 못 봤어. 남해군에 확인하기 전에는 가지 마.', fine: F_FISH, by: '남해군 답변(2017년·2020년, 고시 원문 못 봄)', ids: ['b80'] },
  { ban: false, zone: '가동서', why: TY('가동서'), fine: F_FISH, by: '낚시통제구역을 모은 민간 자료(고시 원문 못 봄)', ids: ['b122'] },
  { ban: false, zone: '가익도', why: TY('가익도'), fine: F_FISH, by: '낚시통제구역을 모은 민간 자료(고시 원문 못 봄)', ids: ['b275'] },
  { ban: false, zone: '등가도', why: TY('등가도'), fine: F_FISH, by: '낚시통제구역을 모은 민간 자료(고시 원문 못 봄)', ids: ['b27'] },
  { ban: false, zone: '흑초', why: TY('흑초'), fine: F_FISH, by: '낚시통제구역을 모은 민간 자료(고시 원문 못 봄)', ids: ['b47'] },
  { ban: false, zone: '해운대 APEC 등표 주변', why: '해양경찰 출입통제장소 안으로 보여. 외곽선을 좌표로 어림한 거라 정확한 경계는 모르고, 공고 원문과 기한도 못 봤어. 해양경찰에 확인하기 전에는 가지 마.', fine: '통제장소에 들어가면 본인이 100만 원 이하 과태료를 낼 수 있어. 2027년 5월 13일부터는 300만 원 이하야.', by: '해양경찰 출입통제장소(공고 원문 못 봄)', ids: ['b304'] },
];
})();
const OFF_TX = (() => {
const END = '제한된 곳이면 허가 없이 들어간 본인이 2년 이하 징역이나 2천만 원 이하 벌금을 받을 수 있어. 국가유산청이나 신안군에 확인하기 전에는 가지 마.';
return {
  r304: `공개제한 천연기념물 섬으로 알려진 구굴도에 드는 곳으로 보여서 목록과 지도에서 뺐어. 지금 고시는 못 찾았어. ${END}`,
  r247: `공개제한 천연기념물 섬으로 알려진 구굴도 바로 옆 바위라 목록과 지도에서 뺐어. 이 바위도 제한에 드는지와 지금 고시는 못 찾았어. ${END}`,
};
})();
// "0.5km 안에 구굴도"라고 안 씀: 신여는 구굴도 좌표에서 0.89km. 신여가 제한 구역이라고도 안 씀(조사/15 질문 1의 "넣을 때 지킬 것")
const OFF_NEAR = {
  tx: '출입이 제한된 구굴도 가까이야. 가지 마.',
  why: '구굴도는 국가유산청 누리집에 공개제한지역으로 나온 천연기념물 섬이야. 허가 없이 들어가면 안 돼. 지금 고시는 못 찾아서 어디까지, 언제까지 제한인지는 몰라. 국가유산청이나 신안군에 확인하기 전에는 섬 둘레에도 가지 마.',
  fine: '제한된 곳이면 허가 없이 들어간 본인이 2년 이하 징역이나 2천만 원 이하 벌금을 받을 수 있어.',
  by: '국가유산청 국가유산포털(지금 고시 원문 못 봄)',
};
const blockLv = b => (b.ban ? '출입 금지' : '출입 확인 필요');
// 이름에 초소·기지가 든 포인트: 군사 통제구역인지 확인할 때까지 숨김(12-15). 잘못됐다고 확인한 포인트도 여기 넣으면 목록·지도에서 빠짐
// 막힌 43곳(BLOCKS)과 구굴도 둘(OFF_TX)도 목록에서 뺌. 43곳을 지도·이름 찾기에 따로 보이는 화면은 디자인 승인 뒤
const PT_OFF = new Set(['r211', 'r226', 'r750', 'r308', 'r417', 'r39', ...Object.keys(OFF_TX), ...BLOCKS.flatMap(b => b.ids)]);
const PT_NOTES = (window.POINTS || []).notes || {}, PTS = (window.POINTS || []).filter(p => !PT_OFF.has(p[0]));
delete PT_NOTES['여서도·거문도']; // 적힌 거문도 6곳이 모두 숨긴 곳이라 남은 배낚시 4곳 화면에 안 냄
const PT = new Map(PTS.map(p => [p[0], p]));
// 막힌 43곳(BLK: 번호 → 구역)과 구굴도 둘(OFF_TX)은 PTS에서 빠져서 거르기 전 자료(RAW_PT)에서 찾음(막힌곳_표시/개발/기능저장_제약.md 2·4절)
const BLK = new Map(BLOCKS.flatMap(b => b.ids.map(id => [id, b]))), RAW_PT = new Map((window.POINTS || []).map(p => [p[0], p]));
// 자리 후보는 숨기기 전과 같은 파일 순서(전부터 숨긴 6곳만 뺌, 같은 거리면 앞쪽이 이겨서). 장소 이름 채우기엔 구굴도 둘을 안 넣음(낚시 자리처럼 보여서, 2절)
const PT_CAND = (window.POINTS || []).filter(p => !PT_OFF.has(p[0]) || BLK.has(p[0]) || OFF_TX[p[0]]), PT_NAME = PT_CAND.filter(p => !OFF_TX[p[0]]);
// 숨긴 곳 화면의 안내 한 줄: 43곳은 자기 구역 글, 구굴도 둘은 OFF_TX, 전부터 숨긴 6곳만 SAFE_OFF(2절 표 마지막 줄)
const offNote = id => { const b = BLK.get(id); return b ? `${b.zone} · ${blockLv(b)}. ${b.why} ${b.fine} 근거: ${b.by} · 확인한 날 ${BLOCK_DAY}. ` : OFF_TX[id] ? OFF_TX[id] + ' ' : SAFE_OFF; };
// 0.5km 안 알림 판정(5절 9·11·12): 43곳 + 구굴도 둘. 돌려받은 id가 OFF_TX면 OFF_NEAR 글, 아니면 BLK.get(id)의 글
const NEAR_ROWS = [...BLK.keys(), ...Object.keys(OFF_TX)].map(id => RAW_PT.get(id)).filter(Boolean).map(p => ({ id: p[0], ban: !!BLK.get(p[0])?.ban, lat: p[10], lon: p[11] }));
const blockNear = (lat, lon) => Lib.blockNear(NEAR_ROWS, lat, lon);
// 막힌 곳 글 조각(승인 시안 시안/13_막힌곳_codex/3차_claude/blocks.js 12·181·182): 구분 기호, 구역 줄, 이유 세 줄. 기호 #ban·#check는 index.html에
const SIGN = ban => `<svg class="sign" aria-hidden="true"><use href="#${ban ? 'ban' : 'check'}"/></svg>`;
const zoneLine = b => `${SIGN(b.ban)}<span>${esc(b.zone)} <strong>· ${blockLv(b)}</strong></span>`;
const whyHtml = b => `<div class="reasons"><p>${esc(b.why)}</p><p>${esc(b.fine)}</p></div><p class="evidence">근거: ${esc(b.by)} · 확인한 날 <time datetime="${BLOCK_DAY}">${BLOCK_DAY}</time></p>`;
// 0.5km 안 알림 한 칸(5절 9·11·12, 승인 시안 3차_claude/blocks.js 200~215·2차_수정/forecast.js 5~17). 금지가 있으면 금지 구역만, 없으면 확인 필요 구역을 가까운 순으로 한 칸에
// o.keep: 덧말(기록은 그대로 저장돼.), o.compact: 비교 줄(단추·이유 없음), o.tx: 구굴도 둘에 붙고 이름까지 같은 저장한 기록이면 이유 칸에 OFF_TX(5절 12 표). [이유 보기]는 맨 아래 클릭 하나가 엶
let noteN = 0;
function nearNote(lat, lon, o = {}) {
  const h = blockNear(lat, lon);
  if (!h) return '';
  const off = !!OFF_TX[h.id], b = BLK.get(h.id), ban = !off && b.ban, did = `why-${++noteN}`;
  const text = off ? esc(OFF_NEAR.tx).replace('가지 마.', '<strong>가지 마.</strong>')
    : `0.5km 안에 <strong>${ban ? '출입이 금지된' : '출입을 확인해야 하는'}</strong> 곳이 있어: <span>${esc([...new Set(h.ids.map(i => BLK.get(i)).filter(z => z && z.ban === b.ban).map(z => z.zone))].join(', '))}.</span>`;
  const z = off ? OFF_NEAR : b, why = off && o.tx ? `<p>${esc(OFF_TX[h.id])}</p>` : `<p>${esc(z.why)}</p><p>${esc(z.fine)}</p><p class="ref">근거: ${esc(z.by)} · 확인한 날 ${BLOCK_DAY}</p>`;
  return `<div class="notice ${ban ? 'ban' : 'check'}${off ? ' off' : ''}" role="status"><div class="notice-line">${SIGN(ban)}<div class="notice-text">${text}${o.keep ? ` <span class="keep">${esc(o.keep)}</span>` : ''}</div>`
    + (o.compact ? '</div></div>' : `<button type="button" class="why" aria-expanded="false" aria-controls="${did}">이유 보기<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button></div><div id="${did}" class="why-detail" hidden>${why}</div></div>`);
}
const ptSpot =p => ({ id: p[0], name: p[4], lat: p[10], lon: p[11] });
const ptFish = p => (p[8] ? p[8].split('|').map(x => x.split(':')) : []);
const ptSub = p => [p[1], p[5], p[6], ptFish(p).map(f => f[0]).join('·')].filter(Boolean).join(' · ');
// 시군 줄임: "전라남도 여수시" → "전남 여수시", "인천광역시 옹진군" → "인천 옹진군"
const siGun = s => String(s || '').replace(/^(충청|전라|경상)(남|북)도/, (m, a, b) => ({ 충청: '충', 전라: '전', 경상: '경' })[a] + b).replace(/^(\S+?)(광역시|특별시|특별자치시|특별자치도|도)(?=\s|$)/, '$1');
const KINDS = ['방파제', '갯바위', '선착장', '해변', '기타'];
const winText = w => w.map(([a, b]) => `${Lib.hhmm(a)}~${Lib.hhmm(Math.min(b, 23.99))}`).join(' · ');
// 출조지 고르기(사용자 "즐겨찾기 해놓은건 다 상단으로"·"목록은 … 누르면 쭉 나오는걸로", ⑥-I 12-13): 위에서 ★즐겨찾기(별표 전부, 탭 상관없음) → 지도에서 찍기 → 접힌 '목록에서 고르기'
// 목록 = 별표 뺀 내 포인트(기록한 곳·지도에서 찍은 곳) + 지역마다 공공 낚시 포인트(섬·해역 묶음) + 항구·섬 예보지점 150곳
// 기록의 장소 → 출조지 id: 그 기록이 붙는 곳(spotHere)과 이름이 같으면 그곳, 아니면 기록한 장소(p:)
const placeId = (t, cands) => { const n = spotHere(t, cands); return n && n[1] === t.place ? n[0] : 'p:' + t.place; };
let spTab = '경기·인천', spKind = '전부', spOpen = false; // spOpen: 목록 펼침, 포인트를 보고 돌아와도 그대로
async function viewSpotAdd() {
  const trips = (await DB.all('trips')).filter(t => t.place && t.lat != null).sort((a, b) => b.date.localeCompare(a.date));
  const mine = new Map(), cands = spotCands();
  for (const t of trips) if (!mine.has('p:' + t.place) && placeId(t, cands) === 'p:' + t.place) mine.set('p:' + t.place, { id: 'p:' + t.place, name: t.place, lat: t.lat, lon: t.lon }); // 이름마다 가장 최근 좌표
  for (const s of mySpots()) if (/^[mp]:/.test(s.id)) mine.set(s.id, s); // 저장해 둔 정보가 기록에서 만든 값보다 앞섬
  const west = Lib.coastSpots();
  const find = id => mine.get(id) || (PT.has(id) ? ptSpot(PT.get(id)) : west.find(x => x.id === id) || favs.find(x => x.id === id)); // favs: 목록에서 숨긴 포인트(PT_OFF)를 즐겨찾기한 것
  const sub = s => { const st = Lib.nearest(Lib.TIDE_STN, s.lat, s.lon), fp = Lib.nearest(ROCKS(), s.lat, s.lon);
    return `만조·간조 ${nearTx(st)} · ${fp.dist <= 40 ? `입질 ${fp.row[1]} ${fmt(fp.dist, 0)}km` : `입질 지수 없음(${fmt(fp.dist, 0)}km)`}`; };
  const row = (s, text, cls) => { const on = starred().some(x => x.id === s.id); // cls가 있으면 text는 만든 HTML
    return `<div class="pk"><a class="i" href="#/sp/${encodeURIComponent(s.id)}"><b>${esc(s.name)}</b><span${cls ? ` class="${cls}"` : ''}>${cls ? text : esc(text)}</span></a><button class="star" data-id="${esc(s.id)}" aria-pressed="${on}" aria-label="${esc(s.name)} 내 출조지에 ${on ? '넣음' : '넣기'}">${on ? '★' : '☆'}</button></div>`; };
  const mineRow = s => row(s, s.kind ? [s.kind, s.depth, s.bottom].filter(Boolean).join(' · ') : sub(s)), ptRow = p => row(ptSpot(p), ptSub(p)), stRow = s => row(s, sub(s));
  const favs = starred(); // 즐겨찾기: 별을 빼도 이 화면을 나갈 때까지 줄을 남김(바로 다시 누를 수 있게)
  const isFav = id => favs.some(f => f.id === id);
  const blkRow = s => { const b = BLK.get(s.id), p = RAW_PT.get(s.id); // 문구초안 1절: 막힌 곳은 구분·구역·시군, 두 곳은 짧은 글(예보 거리 줄 대신)
    return row(s, b ? `${SIGN(b.ban)}<span>막힌 곳 · <strong>${blockLv(b)}</strong> · ${esc(b.zone)} · ${esc(siGun(p ? p[9] : ''))}</span>` : `${SIGN(false)}<span>목록에서 뺀 곳 · 출입이 제한됐을 수 있어</span>`, `blk-sub${b && b.ban ? '' : ' warn'}`); };
  const favRow = s => (BLK.has(s.id) || OFF_TX[s.id] ? blkRow(s) : PT.has(s.id) ? ptRow(PT.get(s.id)) : mine.has(s.id) ? mineRow(mine.get(s.id)) : stRow(s));
  // 즐겨찾기 지역 나눔(사용자 "즐겨찾기도 지역별로 나눌수있게", 12-13): 목록 탭과 같은 지역·순서
  const REG = Object.keys(Lib.REGIONS), stReg = west.map(w => [w.region, w.lat, w.lon]);
  const regionOf = s => (PT.has(s.id) ? PT.get(s.id)[2] : (west.find(w => w.id === s.id) || {}).region
    || (Lib.nearest(stReg, s.lat, s.lon) || { row: ['기타'] }).row[0]); // shortcut: 내 포인트는 가장 가까운 예보지점의 지역, 지역 경계 근처에서 틀리면 시군 자료로 바꿈
  app.innerHTML = `
    ${bar('출조지 고르기', `<button class="ib" id="back" aria-label="뒤로">${ICON('left')}</button>`)}
    <main class="folio spadd">
      <div class="sec-t">즐겨찾기<small id="fav-n"></small></div>
      <div id="fav"></div>
      <div class="actions pick-actions">
        <button class="btn" id="pk-map" aria-expanded="false" aria-controls="pk-box">${ICON('pin')}지도에 찍기</button>
        <button class="btn" id="sp-open" aria-expanded="${spOpen}" aria-controls="sp-box">목록에서 고르기<span class="chev" aria-hidden="true">${spOpen ? '▴' : '▾'}</span></button>
      </div>
      <div id="pk-box" hidden style="padding:0 16px">
        <button type="button" class="btn" id="pk-here">${ICON('pin')}지금 위치</button>
        <div class="map pick" id="pk-m" aria-label="출조지 고르는 지도"></div>
        <div id="pk-warn"></div>
        <p class="note" id="pk-port">${PORT_PICK}</p>
        ${BLK_KEY('다르게 보이는 점은 막힌 곳이야. 표시가 없다고 낚시해도 되는 곳은 아니야.')}
        <p class="note pt-n">${SAFE_MAP}</p>
        <p class="hint pk-ll" id="pk-ll">점은 공공 낚시 포인트야(누르면 이름). 방파제처럼 목록에 없는 곳은 지도를 눌러 찍어.</p>
        <div class="addrow"><label for="pk-kind" class="sr" style="position:absolute;left:-9999px">구분</label><select class="fc-sel" id="pk-kind">${KINDS.map(k => `<option>${k}</option>`).join('')}</select><label for="pk-name" class="sr" style="position:absolute;left:-9999px">출조지 이름</label><input class="in" id="pk-name" maxlength="40" placeholder="이름 (예: 오천항 방파제)"><button class="btn pri" id="pk-add">넣기</button></div>
      </div>
      <div id="sp-box"${spOpen ? '' : ' hidden'}>
        <div class="search"><label for="sp-q" class="sr" style="position:absolute;left:-9999px">포인트·섬·항구 이름 찾기</label><input class="in" id="sp-q" type="search" placeholder="포인트·섬·항구 이름 찾기" autocomplete="off"></div>
        <div class="tabs" role="group" aria-label="지역">${Object.keys(Lib.REGIONS).map(r => `<button class="tab" data-r="${r}" aria-pressed="${r === spTab}">${r}</button>`).join('')}</div>
        <div class="kinds" role="group" aria-label="구분">${['전부', '갯바위', '선상', '항구·섬'].map(k => `<button class="kind" data-k="${k}" aria-pressed="${k === spKind}">${k}</button>`).join('')}</div>
        ${SAFE_FOLD()}
        <div id="sp-rows"></div>
      </div>
    </main>`;
  const favN = () => { const n = starred().filter(s => isFav(s.id)).length; $('#fav-n').textContent = n ? `${n}곳` : ''; };
  const drawFav = () => {
    const by = new Map();
    for (const s of favs) { const r = regionOf(s); by.set(r, [...(by.get(r) || []), s]); }
    const regs = [...by.keys()].sort((a, b) => (REG.indexOf(a) + 1 || 99) - (REG.indexOf(b) + 1 || 99));
    $('#fav').innerHTML = favs.length ? (favs.some(s => BLK.has(s.id) || OFF_TX[s.id]) ? '<p class="top-note">막혔거나 확인이 필요한 곳도 저장한 건 지우지 않았어. 홈과 비교에는 안 나와.</p>' : '') + (favs.some(s => PT.has(s.id) || PT_OFF.has(s.id)) ? SAFE_FOLD() : '') + regs.map(r => `<div class="fav-r">${esc(r)}</div><div class="card">${by.get(r).map(favRow).join('')}</div>`).join('')
      : '<div class="empty">아직 즐겨찾기가 없어.<br>지도에 새 자리를 찍거나 목록에서 ☆를 누르면 여기에 모여.</div>';
    favN();
  };
  const draw = () => {
    const q = $('#sp-q').value.trim();
    $('.tabs').hidden = $('.kinds').hidden = !!q;
    let h = '';
    if (q) { // 이름·섬·해역 묶음에 시군도 찾음("보령"), 찾은 줄엔 지역을 붙임(같은 이름이 여러 지역에 있어서)
      const l = [...[...mine.values()].filter(s => s.name.includes(q)).map(mineRow),
        ...PTS.filter(p => p[4].includes(q) || p[3].includes(q) || p[9].includes(q) || siGun(p[9]).includes(q)).map(p => row(ptSpot(p), `${siGun(p[9])} · ${ptSub(p)}`)),
        ...west.filter(s => s.name.includes(q) || s.region.includes(q)).map(s => row(s, `${s.region} · ${sub(s)}`))];
      // 막힌 43곳: 이름·묶음·시군·구역 이름으로 찾고 100줄 자르기 전에 따로 냄. ☆ 없이 구분·구역·시군(기능저장_제약.md 5절 5~7, 문구초안 1절)
      const hit = [...BLK].map(([id, b]) => [RAW_PT.get(id), b]).filter(([p, b]) => p && [p[4], p[3], p[9], siGun(p[9]), b.zone].some(x => x.includes(q)));
      const zs = new Map(); for (const x of hit) zs.set(x[1].zone, [...(zs.get(x[1].zone) || []), x]); // 구역마다 한 줄, 펴면 이유·벌칙·근거(2차 3a·3b)
      const bl = [...zs.values()].map(g => { const b = g[0][1]; return `<details class="blk-why zrow${b.ban ? '' : ' warn'}"><summary>${SIGN(b.ban)}<span>${esc(b.zone)} <strong>· ${blockLv(b)}</strong><small>${esc([siGun(g[0][0][9]), ...g.map(x => x[0][4])].join(' · '))}</small></span>${ICON('right')}</summary>${whyHtml(b)}</details>`; });
      h = (hit.length ? `<div class="sec-t">막힌 곳 ${hit.length}</div><div class="zones">${bl.join('')}</div>` : '')
        + (l.length || !hit.length ? `<div class="sec-t">찾은 곳 ${l.length}</div>${l.length ? `<div class="card">${l.slice(0, 100).join('')}</div>${l.length > 100 ? '<p class="note">100곳까지만 보여. 이름을 더 넣어 좁혀 줘.</p>' : ''}` : '<div class="empty">그 이름은 목록에 없어. 위 \'지도에 찍기\'로 넣어 줘.</div>'}` : ''); // 막힌 곳만 찾았으면 '지도에 찍기' 권하는 글을 안 띄움(막힌 곳을 직접 찍으라는 말이 됨)
    } else {
      const rest = [...mine.values()].filter(s => !isFav(s.id)); // 즐겨찾기에 있는 내 포인트는 위에만
      if (rest.length) h += `<div class="sec-t">내 포인트</div><div class="card">${rest.map(mineRow).join('')}</div>`;
      if (spKind !== '항구·섬') {
        const groups = new Map(); // 섬·해역 묶음(points.js가 출조지 순서로 정렬해 둠)
        for (const p of PTS) if (p[2] === spTab && (spKind === '전부' || p[1] === spKind)) { if (!groups.has(p[3])) groups.set(p[3], []); groups.get(p[3]).push(p); }
        for (const [area, ps] of groups) {
          const n = ['갯바위', '선상'].map(k => [k, ps.filter(p => p[1] === k).length]).filter(x => x[1]).map(x => x.join(' ')).join(' · ');
          h += `<div class="sec-t">${esc(area)}<small>${n}</small></div><div class="card">${ps.map(ptRow).join('')}</div>`;
        }
      }
      if (spKind === '전부' || spKind === '항구·섬') h += `<div class="sec-t">항구·섬 예보지점 (${spTab === '남해' ? '서→동' : '북→남'})</div><div class="card">${west.filter(s => s.region === spTab).map(stRow).join('')}</div>`;
    }
    $('#sp-rows').innerHTML = h;
  };
  // 별표: 즐겨찾기와 목록에 같은 곳이 있으면 둘 다 바꿈. 목록에서 새로 넣으면 즐겨찾기 맨 아래에 바로 붙음
  $('.spadd').onclick = e => {
    const b = e.target.closest('.star');
    if (!b) return;
    const id = b.dataset.id, s = find(id);
    if (!s) return;
    if ((BLK.has(id) || OFF_TX[id]) && starred().some(x => x.id === id) && !confirm('이곳은 별표를 빼고 나가면 다시 못 넣어. 뺄까?')) return; // 막힌 곳은 다시 못 넣음(문구초안 1절)
    const on = toggleStar(id, s);
    if (on && !isFav(id)) {
      const y = b.getBoundingClientRect().top;
      favs.push(s); drawFav();
      // 내 포인트는 목록에서 빠지고 위로 올라감: 목록을 다시 그리고 포커스는 즐겨찾기의 같은 별로
      if (mine.has(id) && spOpen && !$('#sp-q').value.trim()) { draw(); [...$('#fav').querySelectorAll('.star')].find(x => x.dataset.id === id)?.focus(); }
      else scrollBy(0, b.getBoundingClientRect().top - y); // 위 즐겨찾기가 한 줄 늘어도 누른 줄은 제자리(스크롤 자리 맞춤이 없는 브라우저)
    }
    app.querySelectorAll('.star').forEach(x => { if (x.dataset.id !== id) return; x.setAttribute('aria-pressed', on); x.textContent = on ? '★' : '☆'; x.setAttribute('aria-label', `${s.name} 내 출조지에 ${on ? '넣음' : '넣기'}`); });
    favN();
    toast(on ? `${s.name}${jo(s.name, '을', '를')} 내 출조지에 넣었어.` : `${s.name}${jo(s.name, '을', '를')} 뺐어.`);
  };
  $('#sp-q').oninput = draw;
  app.querySelectorAll('.tab').forEach(b => b.onclick = () => { spTab = b.dataset.r; app.querySelectorAll('.tab').forEach(x => x.setAttribute('aria-pressed', x === b)); draw(); });
  app.querySelectorAll('.kind').forEach(b => b.onclick = () => { spKind = b.dataset.k; app.querySelectorAll('.kind').forEach(x => x.setAttribute('aria-pressed', x === b)); draw(); });
  $('#sp-open').onclick = () => {
    spOpen = !spOpen;
    $('#sp-box').hidden = !spOpen; $('#sp-open').setAttribute('aria-expanded', spOpen); $('#sp-open .chev').textContent = spOpen ? '▴' : '▾';
    if (spOpen) draw();
  };
  drawFav();
  if (spOpen) draw();
  $('#back').onclick = () => goBack('#/sp');
  // 지도에서 찍기. 공공 포인트는 점으로(누르면 이름·자세히)
  let pm = null, pin = null, ll = null, blk = null;
  const llTx = $('#pk-ll').textContent;
  const put = p => { ll = { lat: +p.lat.toFixed(5), lon: +p.lng.toFixed(5) }; pin.setLatLng(p).addTo(pm); $('#pk-ll').textContent = `${ll.lat}, ${ll.lon} · ${sub(ll)}`; $('#pk-warn').innerHTML = nearNote(ll.lat, ll.lon); blk?.place(); }; // 이름표가 핀을 피해 다시 자리 잡음
  const portTx = () => { $('#pk-port').hidden = !['방파제', '선착장'].includes($('#pk-kind').value); }; // 어항 문구는 방파제·선착장일 때만(문구초안 2절)
  $('#pk-kind').onchange = portTx; portTx();
  $('#pk-map').onclick = () => {
    const open = $('#pk-box').hidden;
    $('#pk-box').hidden = !open; $('#pk-map').setAttribute('aria-expanded', open);
    if (!open || pm) return;
    pm = baseMap($('#pk-m')).setView(trips[0] ? [trips[0].lat, trips[0].lon] : [36.5, 126.4], trips[0] ? 11 : 8);
    ptLayer().addTo(pm);
    pin = spotPin().setZIndexOffset(2000); // 핀이 막힌 표시보다 위
    blk = blockLayer(pm, { onPick: put }); // 막힌 표시를 눌러도 그 자리에 핀(알림이 뜸)
    pm.on('click', e => put(e.latlng));
    pin.on('dragend', () => put(pin.getLatLng()));
  };
  // 지금 위치: 누를 때만 위치를 물음. 받은 자리로 지도를 옮기고 핀을 꽂음(이름 적고 넣기 하면 내 출조지)
  $('#pk-here').onclick = () => {
    if (!navigator.geolocation) return toast('이 브라우저는 위치를 못 써.');
    $('#pk-here').disabled = true;
    navigator.geolocation.getCurrentPosition(p => {
      if (!pm.getContainer().isConnected) return; // 그사이 다른 화면으로 갔으면 그대로 둠
      $('#pk-here').disabled = false;
      const at = L.latLng(p.coords.latitude, p.coords.longitude);
      pm.setView(at, Math.max(pm.getZoom(), 15)); put(at);
    }, () => { if ($('#pk-here')) $('#pk-here').disabled = false; toast('위치를 못 가져왔어. 위치 권한을 확인해 줘.'); }, { enableHighAccuracy: true, timeout: 15000 });
  };
  $('#pk-add').onclick = () => {
    const name = $('#pk-name').value.trim();
    if (!ll) return toast('지도에서 자리를 먼저 찍어 줘.');
    if (!name) { toast('이름을 넣어 줘.'); $('#pk-name').focus(); return; }
    const s = { id: 'm:' + newId(), name, kind: $('#pk-kind').value, ...ll }, y = $('#pk-add').getBoundingClientRect().top;
    setSpots([...mySpots(), s]); mine.set(s.id, s); favs.push(s); drawFav();
    $('#pk-name').value = ''; $('#sp-q').value = ''; if (spOpen) draw();
    ll = null; pin.remove(); $('#pk-ll').textContent = llTx; $('#pk-warn').innerHTML = ''; blk?.place(); // 비우지 않으면 다음 이름이 같은 자리에 또 들어감
    scrollBy(0, $('#pk-add').getBoundingClientRect().top - y); // 위 즐겨찾기가 한 줄 늘어도 지도·입력칸은 제자리
    toast(`${name}${jo(name, '을', '를')} 내 출조지에 넣었어.`);
  };
}
// 이 자리 내 기록: 위치가 있는 기록마다 0.5km 안에서 가장 가까운 곳(공공 포인트·내 출조지·예보지점) 하나에만 붙임. 기록한 장소 이름(p:)은 이름이 같아도 붙임
const spotCands = () => [...PT_CAND.map(q =>[q[0], q[4], q[10], q[11]]), ...[...mySpots(), ...Lib.coastSpots()].map(x => [x.id, x.name, x.lat, x.lon])]; // 좌표는 맨 뒤 두 칸(Lib.nearest), 보는 화면과 상관없이 같은 후보
// me: 이 출조지 화면에서 볼 때. 공공 포인트와 좌표도 이름도 같으면 이 출조지 기록으로도 침
const spotHere = (t, cands = spotCands(), me) => {
  const n = t.lat != null && Lib.nearest(cands, t.lat, t.lon);
  if (!n || n.dist > 0.5) return null;
  const tie = cands.filter(c => c[1] === t.place && c[2] === n.row[2] && c[3] === n.row[3]);
  return tie.find(c => c[0] === me) || tie[0] || n.row; // 좌표까지 같은 포인트가 여럿이면(공공 자료 7곳) 이름이 같은 쪽
};
function spotTrips(s, trips) {
  const cands = spotCands();
  return trips.filter(t => (s.id.startsWith('p:') && t.place === s.name) || (n => n && n[0] === s.id)(spotHere(t, cands, s.id))).sort((a, b) => b.date.localeCompare(a.date));
}
function recsHtml(ts) {
  if (!ts.length) return '<div class="recs">이 자리 내 기록은 아직 없어. 위 단추로 기록하면 여기 쌓여.</div>';
  const done = ts.filter(t => !isPlan(t)), plan = ts.length - done.length, c = {}; // 예정은 꽝으로 안 셈
  for (const t of done) for (const [sp, n] of speciesCount(t)) c[sp] = (c[sp] || 0) + n;
  const fish = Object.entries(c).sort((a, b) => b[1] - a[1]).map(([sp, n]) => `${sp} ${n}마리`).join(' · ');
  const head = done.length ? `<b>이 자리 내 기록 ${done.length}번</b>${fish ? ` · ${esc(fish)}` : ' · 다 꽝'}${plan ? ` · 예정 ${plan}번` : ''}` : `<b>이 자리 출조 예정 ${plan}번</b>`;
  return `<div class="recs">${head}
    ${ts.slice(0, 5).map(t => `<a href="#/t/${t.id}"><span>${md(t.date)} · ${Lib.mulddae(t.date)}</span><em>${resTx(t)}</em></a>`).join('')}</div>`;
}
// 포인트 정보 칸: 공공 포인트는 파일 값, 내가 찍은 곳은 내가 적은 값. 좋은 물때는 그날 만조·간조로 시각을 셈
function infoHtml(p, s, i) {
  const r = (k, v) => (v ? `<div class="row"><small>${k}</small><span>${v}</span></div>` : '');
  const tide = p ? p[7] : s.tide, w = tide ? Lib.tideWindows(tide, i.ex) : [];
  const tideV = tide ? `${esc(tide)}${w.length ? `<span class="now">${+i.date.slice(8)}일 ${winText(w)}</span><small>그날 만조·간조를 셋으로 나눠 셈한 대략값${i.model ? '(모델 조위)' : ''}</small>` : ''}` : '';
  const rows = p
    ? r('구분', esc(`${p[1]} · ${p[9]}`)) + r('수심·바닥', esc([p[5], p[6]].filter(Boolean).join(' · '))) + r('좋은 물때', tideV)
      + r('대상', ptFish(p).map(([f, m]) => `${esc(f)} <small>${esc(m)}</small>`).join('<br>')) + r('주의', esc(PT_NOTES[p[3]] || ''))
    : r('구분', esc(s.kind || '')) + r('수심·바닥', esc([s.depth, s.bottom].filter(Boolean).join(' · '))) + r('좋은 물때', tideV) + r('메모', esc(s.memo || '').replace(/\n/g, '<br>'));
  return rows ? `<div class="pinfo">${rows}</div>` : '';
}
// 출조지 id → {id,name,lat,lon}: 내 출조지 → 공공 포인트(막힌 43곳 포함) → 예보지점 → 구굴도 둘 → 기록한 장소(p:)
function findSpot(id, trips) {
  const p = PT.get(id) || (BLK.has(id) && RAW_PT.get(id)), s = mySpots().find(x => x.id === id) || (p && ptSpot(p)) || Lib.coastSpots().find(x => x.id === id);
  if (s) return s;
  const cands = spotCands();
  // 구굴도 둘: 즐겨찾기했거나(위 mySpots) 그곳에 붙고 이름까지 같은 기록이 있을 때만(2절, placeId와 같은 기준)
  if (OFF_TX[id]) return RAW_PT.has(id) && trips.some(t => placeId(t, cands) === id) ? ptSpot(RAW_PT.get(id)) : undefined;
  if (!id.startsWith('p:')) return s;
  const ts = trips.filter(x => x.place === id.slice(2) && x.lat != null).sort((a, b) => b.date.localeCompare(a.date));
  const t = ts.find(x => placeId(x, cands) === id) || ts[0]; // 출조지 고르기 목록의 좌표와 같은 기록
  return t && { id, name: t.place, lat: t.lat, lon: t.lon };
}
// 출조지 한 곳: 포인트 정보 · 이 자리 내 기록 · 3시간 간격 표(사이에 만조·간조) · 어종별 입질
async function viewSpot(rawId) {
  const id = decodeURIComponent(rawId), p = PT.get(id), trips = await DB.all('trips');
  const s = findSpot(id, trips);
  if (!s) { location.replace('#/sp'); return; }
  if (BLK.has(id) || OFF_TX[id]) return viewBlocked(id, s, trips);
  const editable = !p && /^[mp]:/.test(id); // 내가 찍은 곳·기록한 장소: 정보를 내가 적음
  const days = spDays(() => viewSpot(rawId)), date = spDate, on = () => starred().some(x => x.id === id);
  app.innerHTML = `
    ${bar(esc(s.name), `<button class="ib" id="back" aria-label="출조지 비교로">${ICON('left')}</button>`, `<button class="ib star-h" id="star" aria-pressed="${on()}" aria-label="내 출조지에 ${on() ? '넣음' : '넣기'}">${on() ? '★' : '☆'}</button>`)}
    ${days.html}
    <main class="folio place-detail">${p ? `<section class="safe" aria-label="가기 전에 확인할 것"><b>가기 전에 확인해</b>${safeUl(p[1] === '선상' ? '2023년 말' : '2022년 말')}</section>` : `<p class="note">${editable ? '' : PT_OFF.has(id) ? esc(offNote(id)) : SAFE_ST}${SAFE_FC} <a href="#/info">전체 안내</a></p>${!editable && !PT_OFF.has(id) ? `<p class="note">${PORT_ALL}</p>` : ''}`}
    ${editable ? nearNote(s.lat, s.lon) /* 5절 9: 내가 찍은 곳(m:)·기록한 장소(p:)만, 예보·입질보다 위. 보통 포인트는 0.5km 안이어도 안 붙임(6절) */ : ''}
    <div id="sp-one" aria-live="polite"><p class="note">불러오는 중…</p></div></main>`;
  $('#back').onclick = () => goBack('#/sp');
  $('#star').onclick = () => {
    toggleStar(id, s);
    $('#star').setAttribute('aria-pressed', on()); $('#star').textContent = on() ? '★' : '☆'; $('#star').setAttribute('aria-label', `내 출조지에 ${on() ? '넣음' : '넣기'}`);
    toast(on() ? '내 출조지에 넣었어.' : '내 출조지에서 뺐어.');
  };
  days.bind();
  // 예보가 늦어도 기록은 바로 할 수 있게 단추부터 보임
  const acts = `<div class="actions place-actions"><button class="btn" id="diary-pick">홈에서 보기</button>
      <a class="btn pri" href="#/new/sp/${encodeURIComponent(id)}${date === todayStr() ? '' : `/${date}`}">${ICON('plus')}출조 기록${date === todayStr() ? '' : ` · ${+date.slice(8)}일`}</a></div>`;
  $('#sp-one').insertAdjacentHTML('beforeend', acts);
  $('#sp-one').onclick = e => { if (e.target.closest('#diary-pick')) DiaryUI.select(s, date); };
  const here = location.hash, i = await spotDay(s, date);
  if (location.hash !== here || spDate !== date || !$('#sp-one')) return;
  const rows = Lib.rows3(i.day), have = rows.some(r => r.wind != null || r.wave != null);
  const marks = [...i.ex].sort((a, b) => a.hour - b.hour), mk = e => `<tr class="mk"><td colspan="6">${e.type === 'high' ? '만조' : '간조'} ${Lib.hhmm(e.hour)}</td></tr>`;
  let body = '', m = 0;
  for (const r of rows) {
    while (m < marks.length && marks[m].hour < r.h) body += mk(marks[m++]);
    body += `<tr><th scope="row">${pad2(r.h)}시</th><td>${esc(r.weather) || '—'}</td><td>${r.temp == null ? '—' : fmt(r.temp, 0) + '°'}</td><td>${r.wind == null ? '—' : `${r.windDir || ''} ${fmt(r.wind)}`}</td><td>${fmt(r.wave)}</td><td>${r.sst == null ? '—' : fmt(r.sst) + '°'}</td></tr>`;
  }
  while (m < marks.length) body += mk(marks[m++]);
  // 물결(사용자 "물때에 맞게 물결모양으로", ⑥-I): 출조 상세와 같은 그래프. 곡선은 Open-Meteo 모델 조위, 글자 시각은 키 있으면 국립해양조사원
  const wave = tideSvg(i.day.sea_level_height_msl || [], {}, [], i.ex, !i.model && i.ex.length > 0);
  const at = [...$('#sp-one').querySelectorAll('.place-actions .btn')].indexOf(document.activeElement); // 다시 그려도 키보드 초점은 그 단추에
  $('#sp-one').innerHTML = `
    <div class="place-tide" role="group" aria-label="물때">
      <div><small>${md(date)}</small><strong>${Lib.mulddae(date)}</strong></div>
      <div><span>만조</span> ${exText(i.ex, 'high')}<br><span>간조</span> ${exText(i.ex, 'low')}</div>
    </div>
    ${wave ? `<div class="chart">${wave}<div class="cap" aria-hidden="true"><span>조위(모델)</span></div></div>` : ''}
    ${acts}
    <p class="note" style="padding-top:2px">${i.model ? '만조·간조는 Open-Meteo 모델 조위로 찾은 값이야. 설정에 국립해양조사원 키를 넣으면 예보지점 값으로 보여 줘.' : i.ex.length && i.st ? `만조·간조: 국립해양조사원 ${esc(i.st.row[1])} 예보지점(${nearTx(i.st) === '이 자리' ? '이 자리' : `여기서 ${fmt(i.st.dist, 0)}km`})` : ''}</p>
    ${id.startsWith('m:') && mySpots().some(x => x.id === id) ? `<div class="actions spot-move"><a class="btn" href="#/mv/${encodeURIComponent(id)}">${ICON('pin')}위치 확인 · 옮기기</a></div>` : ''}
    ${have ? `<div class="hr"><table><caption>${md(date)} 3시간 간격 날씨와 바다</caption>
      <thead><tr><th scope="col">시간</th><th scope="col">날씨</th><th scope="col">기온</th><th scope="col">바람 m/s</th><th scope="col">파고 m</th><th scope="col">수온</th></tr></thead><tbody>${body}</tbody></table></div>`
      : '<div class="empty">이 날 날씨·바다 예보를 못 가져왔어. 연결을 확인해 줘.</div>'}
    <div class="sec-t">입질${i.fd ? ` · ${esc(i.fp.row[1])} 갯바위 기준 ${fmt(i.fp.dist, 0)}km` : ''}</div>
    ${i.fd ? `<div class="idx">${spTiles(i.fd.sp)}${etcFish(i.fp.row[1], i.fd.sp)}</div>` : `<p class="note" style="padding-top:0">${esc(fishWhy(i))}</p>`}
    ${infoHtml(p, s, i)}
    ${editable ? `<div class="actions" style="padding-top:8px"><button class="btn" id="ie" aria-expanded="false" aria-controls="ie-box">${ICON('edit')}${s.kind || s.depth || s.bottom || s.tide || s.memo ? '정보 고치기' : '정보 적기 (구분·수심·바닥·물때·메모)'}</button></div>
      <div id="ie-box" hidden style="padding:0 16px">
        <div class="f"><label for="ie-kind">구분</label><select class="fc-sel" id="ie-kind"><option value="">고르지 않음</option>${KINDS.map(k => `<option${k === s.kind ? ' selected' : ''}>${k}</option>`).join('')}</select></div>
        <div class="f"><label for="ie-depth">수심</label><input class="in" id="ie-depth" maxlength="40" placeholder="예: 2~5m" value="${esc(s.depth || '')}"></div>
        <div class="f"><label for="ie-bottom">바닥</label><input class="in" id="ie-bottom" maxlength="40" placeholder="예: 펄·모래" value="${esc(s.bottom || '')}"></div>
        <div class="f"><label for="ie-tide">좋은 물때</label><input class="in" id="ie-tide" maxlength="40" placeholder="예: 초들물~중날물" value="${esc(s.tide || '')}"><p class="hint">들물·날물·초들물~중날물·만조 전후처럼 적으면 날마다 시각으로 바꿔 보여 줘.</p></div>
        <div class="f"><label for="ie-memo">메모</label><textarea class="in" id="ie-memo" maxlength="300" placeholder="진입로, 주차, 자리 특징">${esc(s.memo || '')}</textarea></div>
        <div class="actions"><button class="btn pri" id="ie-save">저장</button></div>
        ${mySpots().some(x => x.id === id && keepSpot(x)) ? `<div class="actions" style="margin-top:0"><button class="btn danger" id="ie-del">${id.startsWith('m:') ? '이 포인트 지우기' : '적은 정보 지우기'}</button></div>` : ''}
      </div>` : ''}
    ${recsHtml(spotTrips(s, trips))}
    <p class="src">${p ? `${PT_SRC} · ` : ''}날씨·바람·파고·수온: ${SRC_OM}, 1시간 단위로 받아 3시간마다 보여 줌${i.ex.length ? ` · 만조·간조: ${i.model ? 'Open-Meteo 모델 조위에서 찾은 값' : SRC_TIDE}` : ''}${i.fd ? ` · 입질: ${SRC_FISH}` : ''} · 물때: 서해 7물때식</p>`;
  if (at >= 0) $('#sp-one').querySelectorAll('.place-actions .btn')[at].focus({ preventScroll: true });
  if (!editable) return;
  if ($('#ie-del')) $('#ie-del').onclick = () => {
    if (!confirm(id.startsWith('m:') ? `'${s.name}'와 적어 둔 정보를 지울까? 되돌릴 수 없어.` : '이 곳에 적어 둔 정보를 지울까? 기록은 그대로야.')) return;
    const cur = mySpots(), x = cur.find(c => c.id === id); // 기록한 장소(p:)는 정보만 지우고 별표는 그대로
    setSpots(id.startsWith('m:') || x.off ? cur.filter(c => c.id !== id) : cur.map(c => (c.id === id ? { id, name: c.name, lat: c.lat, lon: c.lon } : c)));
    toast('지웠어.');
    if (id.startsWith('m:')) location.replace('#/sp/add'); else viewSpot(rawId);
  };
  $('#ie').onclick = () => { const open = $('#ie-box').hidden; $('#ie-box').hidden = !open; $('#ie').setAttribute('aria-expanded', open); if (open) $('#ie-kind').focus(); };
  $('#ie-save').onclick = () => {
    const v = k => $('#ie-' + k).value.trim(), info = { kind: v('kind'), depth: v('depth'), bottom: v('bottom'), tide: v('tide'), memo: v('memo') };
    const cur = mySpots(), next = Lib.cleanSpot({ ...(cur.find(x => x.id === id) || {}), id: s.id, name: s.name, lat: s.lat, lon: s.lon, ...info }); // 별표 뺀 상태(off)는 그대로
    setSpots(cur.some(x => x.id === id) ? cur.map(x => (x.id === id ? next : x)) : [...cur, next]); // 기록한 장소(p:)는 적으면 내 출조지에 들어감
    toast('정보를 저장했어.'); viewSpot(rawId);
  };
}

// 막힌 곳 자리 화면(기능저장_제약.md 5절 4, 승인 시안 2차_수정/places.js '5c'): 구역·이유와 내 기록만. ☆ 넣기·예보·물때·기록 단추·[홈에서 보기] 없음
// ★는 저장한 사람에게만 보이고 빼기 전에 물음(나가면 단추가 없어져 다시 못 넣음). 구굴도 둘은 OFF_TX 글이 단추 없이 바로(5절 12 표)
function viewBlocked(id, s, trips) {
  const b = BLK.get(id), on = () => starred().some(x => x.id === id);
  app.innerHTML = `
    ${bar(esc(s.name), `<button class="ib" id="back" aria-label="뒤로">${ICON('left')}</button>`, on() ? '<button class="ib star-h" id="star" aria-pressed="true" aria-label="내 출조지에 넣음">★</button>' : undefined)}
    <main class="folio place-detail blk-spot">${b ? `<details class="blk-why${b.ban ? '' : ' warn'}" open><summary>${zoneLine(b)}${ICON('right')}</summary>${whyHtml(b)}</details>` : `<p class="blk-off">${esc(OFF_TX[id])}</p>`}
    ${(ts => ts.length ? recsHtml(ts) : '')(spotTrips(s, trips))}</main>`; // 기록 단추가 없어 빈 글("위 단추로…")은 안 냄
  $('#back').onclick = () => goBack('#/sp');
  if ($('#star')) $('#star').onclick = () => {
    if (on() && !confirm('이곳은 별표를 빼고 나가면 다시 못 넣어. 뺄까?')) return;
    toggleStar(id, s);
    $('#star').setAttribute('aria-pressed', on()); $('#star').textContent = on() ? '★' : '☆'; $('#star').setAttribute('aria-label', `내 출조지에 ${on() ? '넣음' : '넣기'}`);
    toast(on() ? '내 출조지에 넣었어.' : '내 출조지에서 뺐어.');
  };
}

// ── 출조 상세 ──
async function viewTrip(id, shared = false) { // shared: 받은 기록(읽기 전용, 날씨를 새로 가져오지 않음)
  const t = await DB.get(shared ? 'shared' : 'trips', id);
  if (!t) { location.replace(shared ? '#/rl' : '#/'); return; }
  const photos = shared ? (t.photos || []).map(blob => ({ blob })) : (await Promise.all((t.photoIds || []).map(p => DB.get('photos', p)))).filter(Boolean);
  const exact = t.lat != null && !t.blurred; // 흐린 위치는 좌표·네이버지도 단추를 안 보임
  const fresh = !shared && justSaved === id; // 방금 새로 저장한 기록: 몰아 적기용 [같은 날 하나 더]·[다른 날 기록]
  if (fresh) justSaved = null;
  let loading = !shared && !!condKey(t) && !condOf(t); // 저장 직후 받는 동안 "못 가져왔어"가 실패처럼 뜨던 것
  const render = () => {
    const c = condOf(t), ld = Lib.lunarDay(t.date), k = t.tideK, fc = t.fish && t.fish.date === t.date ? t.fish : null;
    // 만조·간조: 국립해양조사원 값이 있으면 그걸, 없으면 모델 조위에서 찾은 값
    const exs = k ? k.ex.map(e => ({ type: e.type, hour: Lib.toHour(e.time), level: null })) : c ? c.extremes : [];
    const highs = exs.filter(e => e.type === 'high'), lows = exs.filter(e => e.type === 'low');
    const ext = arr => (arr.length ? `<b>${Lib.hhmm(arr[0].hour)}</b><span>${arr[1] ? Lib.hhmm(arr[1].hour) : '&nbsp;'}</span>` : '<b>—</b><span>&nbsp;</span>');
    const waveTx = w => (w == null ? '' : w < 0.5 ? '잔잔' : w < 1 ? '약간' : w < 2 ? '높음' : '매우 높음');
    const catches = (t.catches || []).slice().sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
    const crow = foldCatches(catches);
    const sim = shared || isPlan(t) ? null : Lib.similarTrips({ ...t, cond: c && t.cond ? { sst: c.sst } : null }, allTrips.filter(x => !isPlan(x)));
    const condNote = shared ? (c ? '보낸 사람의 기록에 들어 있던 값이야(Open-Meteo 모델 근사값).' : '보낸 기록에 날씨·바다 정보가 없어.')
      : t.lat == null ? '장소 좌표가 없어서 날씨·바다 정보를 못 채웠어. 고치기에서 사진·지금 위치·지도로 넣어 줘.'
        : !c && loading ? '날씨·바다 정보를 가져오는 중…'
        : !c && Lib.dayNum(t.date) - Lib.dayNum(todayStr()) > 14 ? '2주 넘게 남은 날이라 날씨·바다 예보가 아직 없어.'
        : !c ? '날씨·바다 정보를 아직 못 가져왔어. 인터넷이 연결되면 다시 시도해.'
          : k ? `만조·간조는 국립해양조사원 ${k.name} 예보지점 값이야(여기서 ${fmt(k.dist, 0)}km). 수온·파고·조위 그래프는 Open-Meteo 모델 근사값이야.`
            : Settings.get().khoaKey ? '만조·간조·수온·파고는 Open-Meteo 모델 근사값이야. 국립해양조사원 만조·간조는 아직 못 받았어.'
              : '만조·간조·수온·파고는 Open-Meteo 모델 근사값이야. 설정에 국립해양조사원 키를 넣으면 만조·간조를 예보지점 값으로 보여 줘.';
    app.innerHTML = `
      ${bar(`${md(t.date)} (${wdOf(t.date)})`, `<button class="ib" id="back" style="padding:0 12px 0 4px">${ICON('left')}뒤로</button>`,
        shared ? undefined : `<span style="display:flex"><a class="ib" href="#/share/${t.id}" aria-label="이 출조 보내기">${ICON('share')}</a><a class="ib txt" href="#/e/${t.id}">고치기</a></span>`)}
      <main class="folio trip-detail">
        ${shared ? `<div class="from"><div><b>${esc(t.from)}${iga(t.from)} 보낸 기록</b>${t.receivedAt ? `${md(t.receivedAt.slice(0, 10))} 받음` : ''}${t.blurred ? ' · 위치는 1~2km 흐린 값' : ''}</div><button class="btn danger" id="rdel">지우기</button></div>` : ''}
        ${photos.length ? `<div class="pwrap"><div class="photos" aria-label="조과 사진 ${photos.length}장">
          ${photos.map((p, i) => `<img src="${objUrl(p.blob)}" alt="조과 사진 ${i + 1}" loading="lazy">`).join('')}
        </div>${photos.length > 1 ? `<span class="pcount" aria-hidden="true">옆으로 넘기기 · ${photos.length}장</span>` : ''}</div>` : ''}
        ${exact ? nearNote(t.lat, t.lon, { keep: '기록은 그대로 있어.', tx: !!OFF_TX[placeId(t, spotCands())] }) /* 5절 9·12: 흐린 위치는 1~2km 달라 안 잼, 입질·예보보다 위. 구굴도 둘에 붙고 이름 같은 기록은 이유 칸이 OFF_TX */ : ''}
        <div class="head">
          <h2>${esc(t.place || '장소 없음')}${t.blurred ? ' 근처' : ''}${isPlan(t) ? ' <span class="chip plan">예정</span>' : ''}</h2>
          <p>${t.start ? tspan(t, ' – ') : '시간 없음'}${exact ? ` · ${t.lat.toFixed(4)}, ${t.lon.toFixed(4)}` : ''}</p>
          ${exact ? `<a class="btn nmap-btn" href="${esc(nmap(t.lat, t.lon, t.place))}">${ICON('map')}네이버지도에서 열기</a>` : ''}
        </div>
        ${fresh ? `<div class="actions again"><a class="btn" href="#/new/${t.date}">같은 날 하나 더</a><a class="btn" href="#/new">다른 날 기록</a></div>` : ''}
        <div class="log-total">조과 ${t.skunk || !catches.length ? '' : `<strong>${catches.length}</strong>마리`}</div>
        ${!fishN(t) && isPlan(t) ? '<div class="card"><div class="row"><span class="fn">출조 예정</span><span class="s">다녀와서 고치기로 조과를 적어</span></div></div>'
          : t.skunk || !catches.length ? '<div class="card"><div class="row"><span class="fn">꽝</span></div></div>'
          : `<div class="card">${crow.map(({ c: x, n }) => `<div class="row"><span class="t">${esc(x.time || '')}</span><span class="fn">${esc(x.species || '어종 없음')}${x.size ? ` ${esc(x.size)}cm` : ''}${n > 1 ? ` <b class="x">${n}마리</b>` : ''}</span><span class="s">${x.released ? '방생' : ''}</span></div>`).join('')}</div>`}
        ${(t.rig || []).length ? `<div class="sec-t">채비</div><div class="rig">${t.rig.map(r => `<span>${esc(r)}</span>`).join('')}</div>` : ''}
        ${t.memo ? `<div class="sec-t">조행기</div><div class="memo">${esc(t.memo)}</div>` : ''}
        <div class="sec-t">그날 조건<span class="auto">자동</span></div>
        <div class="cond">
          <div class="tile"><small>물때</small><b>${Lib.mulddae(t.date)}</b><span>음력 ${ld}일</span></div>
          <div class="tile"><small>만조</small>${ext(highs)}</div>
          <div class="tile"><small>간조</small>${ext(lows)}</div>
          <div class="tile"><small>수온</small><b>${c && c.sst != null ? fmt(c.sst) + '℃' : '—'}</b><span>모델 값</span></div>
          <div class="tile"><small>파고</small><b>${c && c.wave != null ? fmt(c.wave) + 'm' : '—'}</b><span>${waveTx(c && c.wave) || '&nbsp;'}</span></div>
          <div class="tile"><small>바람·날씨</small><b>${c && c.wind != null ? `${c.windDir} ${fmt(c.wind, 0)}m/s` : '—'}</b><span>${c ? esc(c.weather) + (c.temp != null ? ` ${fmt(c.temp, 0)}℃` : '') : '&nbsp;'}</span></div>
        </div>
        ${c && c.tide ? `<div class="chart">${tideSvg(c.tide, t, catches, exs, !!k)}<div class="cap" aria-hidden="true">${t.start ? '<span><i class="sw"></i>낚시한 시간</span>' : ''}${catches.some(x => x.time) ? '<span><i class="dot"></i>입질</span>' : ''}<span>조위(모델)</span></div></div>` : ''}
        <p class="note">${esc(condNote)}</p>
        ${fc ? `<div class="idx"><small>입질 지수 · ${esc(fc.point)} ${fc.gubun} 예보(여기서 ${fmt(fc.dist, 0)}km, 그날 받아 둔 값)</small>${spTiles(fc.sp)}${etcFish(fc.point, fc.sp)}</div>` : ''}
        ${!c && !loading && t.lat != null && !shared ? '<div style="padding:8px 16px 0"><button class="btn" id="retry">다시 가져오기</button></div>' : ''}
        ${sim ? `<div class="sec-t">비슷한 조건 내 기록</div><div class="mine">${simText(sim, t)}</div>` : ''}
        <p class="src">날씨·바다: ${SRC_OM} · 물때: 음력 계산(서해 7물때식)${k ? ` · 만조·간조: ${SRC_TIDE}` : ''}${fc ? ` · 입질 지수: ${SRC_FISH}` : ''}</p>
      </main>`;
    $('#back').onclick = () => goBack(shared ? '#/rl' : `#/m/${t.date.slice(0, 7)}`);
    const r = $('#retry');
    if (r) r.onclick = async () => { r.disabled = true; r.textContent = '가져오는 중…'; if (await ensureCond(t)) render(); else { toast('못 가져왔어. 연결을 확인해 줘.'); r.disabled = false; r.textContent = '다시 가져오기'; } };
    if (shared) $('#rdel').onclick = async () => { if (!confirm(`${t.from}${iga(t.from)} 보낸 ${md(t.date)} 기록을 지울까? 다시 받기 전엔 되돌릴 수 없어.`)) return; await DB.del('shared', t.id); toast('지웠어.'); goBack('#/rl'); };
  };
  if (shared) { render(); return; }
  const allTrips = await DB.all('trips');
  render();
  const here = location.hash, still = () => location.hash === here; // 받아 오는 사이 다른 화면으로 갔으면 다시 그리지 않음
  const ok = await ensureCond(t), was = loading;
  loading = false;
  if (ok) { const i = allTrips.findIndex(x => x.id === t.id); allTrips[i] = t; }
  if ((ok || was) && still()) render(); // 못 받았으면 "가져오는 중"을 "못 가져왔어"로 바꿈
  if (await ensureKhoa(t) && still()) render();
}
function simText(sim, t) {
  const head = `${Lib.mulddae(t.date)} 전후 · 수온 ±1℃ 출조 <b>${sim.count}건</b>`;
  if (sim.count < 10) return `${head}<span>10건 쌓이면 어종별로 '몇 번 중 몇 번' 나왔는지 보여줄게</span>`;
  const rows = Object.entries(sim.bySpecies).sort((a, b) => b[1] - a[1]).map(([sp, n]) => `${esc(sp)} ${sim.count}번 중 ${n}번`).join(' · ');
  return `${head}<span>${rows || '이 조건에선 잡은 기록이 없어'}</span>`;
}
function tideSvg(levels, t, catches, extremes, khoaEx) { // khoaEx: 만조·간조 글자는 국립해양조사원 시각을 모델 곡선 위에 찍음
  const W = 340, H = 170, L = 28, R = 8, T = 22, B = 40;
  const vals = levels.filter(v => v != null);
  if (vals.length < 3) return '';
  const lo = Math.min(...vals), hi = Math.max(...vals), pd = (hi - lo) * 0.12 || 0.5;
  const x = h => L + (W - L - R) * h / 24, y = v => T + (H - T - B) * (1 - (v - lo + pd) / (hi - lo + 2 * pd));
  const at = h => { const i = Math.min(22, Math.floor(h)); const a = levels[i], b = levels[i + 1]; return a == null || b == null ? a ?? b : a + (b - a) * (h - i); };
  const pts = levels.map((v, h) => (v == null ? null : [+x(h).toFixed(1), +y(v).toFixed(1)])).filter(Boolean);
  let d = `M${pts[0]}`;
  for (let i = 0; i < pts.length - 1; i++) { // Catmull-Rom → 베지어로 부드럽게
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    d += `C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)},${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)},${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)} ${p2}`;
  }
  const sp = Lib.toHour(t.start) != null ? Lib.fishSpan(t.start, t.end) : null, s = sp && sp.s, e = sp && Math.min(24, sp.e); // 요약과 같은 범위, 자정을 넘기면 그날 끝까지 칠함
  const bites = catches.map(c => Lib.toHour(c.time)).filter(h => h != null && at(h) != null);
  extremes = extremes.map(ex => ({ ...ex, level: ex.level ?? at(ex.hour) })).filter(ex => ex.level != null);
  const label = `그날 조위 그래프(모델 근사${khoaEx ? ', 만조·간조 시각은 국립해양조사원 예보' : ''}). ${extremes.map(x => `${x.type === 'high' ? '만조' : '간조'} ${Lib.hhmm(x.hour)}`).join(', ')}${bites.length ? `. 입질 ${catches.filter(c => c.time).map(c => c.time).join(', ')}` : ''}`;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
    ${s != null ? `<rect x="${x(s)}" y="${T - 10}" width="${Math.max(2, x(e) - x(s))}" height="${H - T - B + 10}" fill="var(--fished)"/>` : ''}
    <path d="${d}L${pts[pts.length - 1][0]},${H - B}L${pts[0][0]},${H - B}Z" fill="var(--tide-fill)" fill-opacity=".85"/>
    <path d="${d}" fill="none" stroke="var(--tide)" stroke-width="2.5"/>
    ${[0, 6, 12, 18, 24].map(h => `<text x="${x(h)}" y="${H - 8}" font-size="12.5" fill="var(--muted)" text-anchor="${h === 24 ? 'end' : 'middle'}">${h}시</text>`).join('')}
    ${extremes.map(ex => `<text x="${Math.min(W - 34, Math.max(34, x(ex.hour)))}" y="${ex.type === 'high' ? y(ex.level) - 8 : y(ex.level) + 17}" font-size="12.5" font-weight="600" fill="var(--tide-ink)" text-anchor="middle">${ex.type === 'high' ? '만조' : '간조'} ${Lib.hhmm(ex.hour)}</text>`).join('')}
    ${bites.map(h => `<circle cx="${x(h)}" cy="${y(at(h))}" r="5" fill="var(--accent)" stroke="var(--card)" stroke-width="2"/>`).join('')}
  </svg>`;
}

// ── 기록 입력·고치기 ──
let justSaved = null; // 방금 새로 저장한 기록 id: 상세에 [같은 날 하나 더]·[다른 날 기록](⑥-L 몰아 적기)
// 쓰던 기록 임시 저장(⑥-L: 뒤로 가기·새로고침에 확인 없이 사라지던 것). 한 칸만 둠, key: 새 기록 'new' / 고치기는 기록 id. 사진은 안 남음
const DRAFT = 'fd-draft';
const getDraft = () => { try { const d = JSON.parse(localStorage.getItem(DRAFT) || 'null'); return d && typeof d.key === 'string' && d.t && typeof d.t === 'object' ? d : null; } catch { return null; } };
let flushDraft = () => {}; // 0.3초 기다리던 임시 저장을 바로: 화면을 옮기거나(route) 앱을 닫거나 숨길 때
addEventListener('pagehide', () => flushDraft());
document.addEventListener('visibilitychange', () => { if (document.hidden) flushDraft(); });
const nowHM = () => { const d = new Date(); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
async function viewEdit(id, presetDate, pre, at, draft) { // pre: 타임라인 후보 {start,end,lat,lon}, at: 포인트 화면에서 온 출조지 {name,lat,lon}, draft: [이어서 쓰기]로 되살린 쓰던 내용
  const old = id ? await DB.get('trips', id) : null;
  if (id && !old) { location.replace('#/'); return; }
  const t = old ? structuredClone(old) : { id: newId(), date: presetDate || todayStr(), start: pre ? pre.start : '', end: pre ? pre.end : '', place: at ? at.name : '', lat: null, lon: null, skunk: false, catches: [], rig: [], memo: '', photoIds: [] };
  const dKey = old ? old.id : 'new';
  if (draft) { // 저장해 둔 칸만 덮음(모양이 다른 값은 버림)
    const d = draft.t, s = v => (typeof v === 'string' ? v : ''), ll = Number.isFinite(d.lat) && Number.isFinite(d.lon);
    Object.assign(t, { date: s(d.date) || t.date, start: s(d.start), end: s(d.end), place: s(d.place), skunk: !!d.skunk, memo: s(d.memo), lat: ll ? d.lat : null, lon: ll ? d.lon : null,
      catches: Array.isArray(d.catches) ? d.catches.filter(c => c && typeof c === 'object').map(c => ({ time: s(c.time), species: s(c.species), size: s(c.size), released: !!c.released, ...(c.open && { open: true }) })) : t.catches,
      rig: Array.isArray(d.rig) ? d.rig.filter(r => typeof r === 'string') : t.rig });
  }
  const allTrips = await DB.all('trips');
  const photos = (await Promise.all((t.photoIds || []).map(p => DB.get('photos', p)))).filter(Boolean);
  const removed = new Set(draft && Array.isArray(draft.removed) ? draft.removed.filter(r => photos.some(p => p.id === r)) : []);
  const touched = new Set(draft && Array.isArray(draft.touched) ? draft.touched : old ? ['date', 'start', 'end', 'place'] : pre ? ['date', 'start', 'end'] : presetDate ? ['date'] : []);
  if (at) touched.add('place');
  let locSrc = t.lat == null ? '' : draft ? String(draft.locSrc || '저장된 위치') : '저장된 위치';
  let namedFrom = draft ? String(draft.namedFrom || '') : '', noLoc = draft ? !!draft.noLoc : !!old; // namedFrom: 위치를 장소 이름으로 채웠으면 그 이름, noLoc: 저장 때 이름으로 위치를 채우지 않음(이미 있는 기록은 저장된 위치 그대로, 새 기록은 [위치 지우기]를 눌렀을 때)
  let queueDraft = () => {}; // 아래 임시 저장이 준비되면 바뀜(위치를 넣는 함수가 먼저 불려서)
  const rigs = () => Settings.get().rigs || [];
  // 장소 이름 → 위치(사용자 "이미 오천항을 지정해서 저장했는데도 또 지정해야해", ⑥-K): 내 출조지(별표 먼저) → 예전 같은 이름 기록
  const mine = [...starred(), ...mySpots().filter(s => s.off)];
  const byName = n => {
    const s = mine.find(x => x.name === n);
    if (s) return [s.lat, s.lon, `내 출조지 ${s.name}`];
    const r = n && allTrips.find(x => x.id !== t.id && x.place === n && x.lat != null);
    return r ? [r.lat, r.lon, `예전 기록 ${r.place}`] : null;
  };
  const recent = allTrips.filter(x => x.place).sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start)).map(x => x.place);
  const places = [...new Set([...mine.map(s => s.name), ...recent])];
  // 누르면 바로 고르는 단추(아이폰은 장소 목록이 글자를 쳐야 떠서): 즐겨찾기 → 최근 기록 장소, 잡아 본 어종 많은 순 → 기본 어종
  const qPlaces = [...new Set([...starred().map(s => s.name), ...recent])].slice(0, 8);
  const caught = Object.create(null);
  for (const x of allTrips) for (const c of x.catches || []) if (c.species) caught[c.species] = (caught[c.species] || 0) + 1;
  const species = [...new Set([...Object.keys(caught).sort((a, b) => caught[b] - caught[a]), ...SPECIES])];
  // 날짜 빠른 단추: 오늘·어제·지난 토·일(사용자 "출조는 토요일인데 오늘 날짜로 기록이됐어", 12-13)
  const today = todayStr(), wd = new Date().getDay();
  const qDays = [[today, '오늘'], [addDays(today, -1), '어제'], [addDays(today, -(wd + 1)), '지난 토'], [addDays(today, -(wd || 7)), '지난 일']]
    .filter(([d], i, a) => a.findIndex(x => x[0] === d) === i).map(([d, l]) => [d, l.startsWith('지난') ? `${l} ${+d.slice(8)}일` : l]);
  const dShow = !draft && (d => (d && d.key === dKey ? d : null))(getDraft());
  // 홈에서 장소를 넘겨도 오늘 같은 포인트에 이미 기록이 있으면 이어 쓸 수 있다.
  // 날짜·장소를 바꿔도 처음 제안한 기록에 실수로 합치지 않도록 표시를 제한한다.
  const sameDay = !old && !pre && !draft && (!presetDate || presetDate === today)
    ? allTrips.filter(x => x.date === today).sort((a,b) => (b.start || '').localeCompare(a.start || '')) : [];
  const candidates = starred();
  if (at && !candidates.some(s => s.id === at.id)) candidates.push(at);
  const todays = at ? sameDay.filter(x => DiaryUI.resolveSite(x,candidates)?.id === at.id)
    : [...new Map(sameDay.slice().reverse().map(x => [x.place || '', x])).values()].reverse().slice(0,3);
  const nbox = (dShow ? `<div class="nbox" id="draft-b"><p>저장 안 한 ${old ? '고친 내용' : '기록'}이 있어 · ${esc(md(String(dShow.t.date || today)))} ${esc(dShow.t.place || '장소 없음')}</p>
      <div class="addrow"><button type="button" class="btn pri" id="draft-go">이어서 쓰기</button><button type="button" class="btn" id="draft-no">버리기</button></div></div>` : '')
    + (todays.length ? `<div class="nbox" id="today-b"><p>${todays.length === 1 ? `오늘 ${esc(todays[0].place || '장소 없음')} 기록이 있어. 같은 곳이면 거기에 더해.` : `오늘 기록이 ${todays.length}개 있어. 같은 곳이면 거기에 더해.`}</p>
      <div class="addrow">${todays.map((x,i) => `<button type="button" class="btn" data-e="${x.id}">${todays.length === 1 ? '거기에 더하기' : at ? `${i+1}. ${esc(x.start || '시간 미입력')} · ${resTx(x)}에 더하기` : `${esc(x.place || '장소 없음')}에 더하기`}</button>`).join('')}</div></div>` : '');

  // 날짜와 출조지는 요약에 남겨 두고, 세부 입력은 같은 폼 안에서 연다.
  app.innerHTML = `
    ${bar(old ? '출조 기록' : '새 출조 기록', `<button class="ib" id="cancel" aria-label="취소">${ICON('x')}</button>`, '<button class="ib save-h" type="submit" form="f" id="save-top">저장</button>')}
    <main class="record-page">
      <form id="f" class="record" novalidate>
        ${nbox}
        <div class="record-where"></div><div id="loc-warn-m"></div>
        <div class="f dt-f" data-field="date"><label for="date">출조 날짜</label>
          <div class="dt-row"><input class="in" type="date" id="date" required><span class="dwd" id="dwd"></span></div>
          <div class="qpick" id="qday" role="group" aria-label="날짜 빨리 고르기">${qDays.map(([d, l]) => `<button type="button" data-d="${d}">${l}</button>`).join('')}</div></div>
        <div class="f two" data-field="hours">
          <div><div class="tl"><label for="start">시작</label><button type="button" class="now" data-now="start" aria-label="시작을 지금 시각으로">지금</button></div><input class="in" type="time" id="start"></div>
          <div><div class="tl"><label for="end">끝<span class="nx" id="nx" hidden> · 다음 날</span></label><button type="button" class="now" data-now="end" aria-label="끝을 지금 시각으로">지금</button></div><input class="in" type="time" id="end"></div>
        </div>
        <div class="f" data-field="spot"><label for="place">장소</label>
          <input class="in" id="place" list="places" autocomplete="off" placeholder="예: 대부도 방아머리 선착장">
          <datalist id="places">${places.map(p => `<option value="${esc(p)}">`).join('')}</datalist>
          ${qPlaces.length ? `<div class="qpick" id="qplace" role="group" aria-label="내 출조지에서 고르기">${qPlaces.map(p => `<button type="button" data-p="${esc(p)}">${esc(p)}</button>`).join('')}</div>` : ''}
          <div class="locline"><p class="hint" id="loc"></p><button type="button" class="lnk" id="noloc">위치 지우기</button></div>
          <div class="locrow"><button type="button" class="btn" id="here">${ICON('pin')}지금 위치</button><button type="button" class="btn" id="pickmap" aria-expanded="false" aria-controls="pickbox">지도에서 찍기</button></div>
          <div id="pickbox" hidden><div class="map pick" id="pmap" aria-label="위치 고르는 지도"></div><p class="hint" id="pm-hint">지도를 누르거나 핀을 끌어서 위치를 정해.</p></div><div id="loc-warn"></div>
        </div>
        <div id="catch-f" aria-label="조과"></div>
        <div id="record-zero"><span>조과 없이 기록</span><label class="toggle"><input type="checkbox" id="skunk">꽝</label></div>
        <section class="record-extras" aria-label="출조 정보"></section>
        <div class="f" data-field="gear"><span class="lab" id="rig-l">채비</span>
          <div class="pick" id="rigs" aria-labelledby="rig-l"></div>
          <div class="addrow"><label for="rig-new" class="sr" style="position:absolute;left:-9999px">새 채비</label><input class="in" id="rig-new" placeholder="예: 지그헤드 15g + 섀드웜 3인치"><button type="button" class="btn" id="rig-add">추가</button></div>
          <p class="hint">한 번 추가한 채비는 저장돼서 다음부터 눌러서 골라.</p>
        </div>
        <div class="f" data-field="note"><label for="memo">조행기</label><textarea class="in" id="memo" placeholder="입질 온 시간, 물 흐름, 다음에 해 볼 것"></textarea></div>
        <div class="f" data-field="photos"><span class="lab" id="ph-l">사진</span>
          <div class="thumbs" id="thumbs" aria-labelledby="ph-l"></div>
          <p class="hint" id="ph-msg">사진을 넣으면 찍은 날짜·시간·위치를 빈 칸에 채워. 아이폰은 사진 고를 때 '옵션 → 위치 포함'을 켜.</p>
        </div>
        <div class="record-save"><button type="submit" class="btn pri" id="save">출조 기록 저장</button></div>
        ${old ? '<div class="actions" style="margin-top:0"><button type="button" class="btn danger" id="del">이 기록 지우기</button></div>' : ''}
      </form>
    </main>`;

  const f = $('#f');
  $('#date').value = t.date; $('#start').value = t.start; $('#end').value = t.end; $('#place').value = t.place;
  $('#skunk').checked = !!t.skunk; $('#memo').value = t.memo;
  const record = DiaryRecord(f, species, t.catches || [], today, () => queueDraft());
  const readCatches = record.read;
  f.addEventListener('input', () => syncToday());
  f.addEventListener('click', () => syncToday());
  ['date', 'start', 'end', 'place'].forEach(k => $('#' + k).addEventListener('input', () => touched.add(k)));
  // 날짜: 눌린 빠른 단추, 옆에 요일(앞날이면 · 예정), [지금]은 오늘 기록에만
  const syncToday = () => {
    if ($('#today-b')) $('#today-b').hidden = $('#date').value !== today ||
      (!!at && ($('#place').value.trim() !== at.name || t.lat !== at.lat || t.lon !== at.lon));
  };
  const syncDay = () => {
    const v = $('#date').value;
    app.querySelectorAll('#qday button').forEach(b => b.setAttribute('aria-pressed', b.dataset.d === v));
    $('#dwd').textContent = /^\d{4}-\d\d-\d\d$/.test(v) ? `${wdOf(v)}요일${v > today ? ' · 예정' : ''}` : '';
    app.querySelectorAll('.now').forEach(b => { b.hidden = v !== today; });
    syncToday();
    record.syncDay();
  };
  ['input', 'change'].forEach(ev => $('#date').addEventListener(ev, syncDay));
  $('#qday').onclick = e => { const b = e.target.closest('[data-d]'); if (!b) return; $('#date').value = b.dataset.d; touched.add('date'); syncDay(); };
  syncDay();
  // 끝이 시작보다 이르면 자정 넘김(다음 날)
  const syncNx = () => { const s = $('#start').value, e = $('#end').value; $('#nx').hidden = !(s && e && e < s); };
  ['start', 'end'].forEach(k => ['input', 'change'].forEach(ev => $('#' + k).addEventListener(ev, syncNx)));
  app.querySelectorAll('.now').forEach(b => b.onclick = () => { const k = b.dataset.now; $('#' + k).value = nowHM(); touched.add(k); syncNx(); });
  syncNx();
  const syncPlace = () => {
    app.querySelectorAll('#qplace button').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === $('#place').value.trim()));
    syncToday();
  };

  let pickMap = null, pickPin = null;
  const showLoc = () => {
    $('#loc').textContent = t.lat == null ? '위치 없음: 날씨·파도·수온을 채우려면 위치가 필요해.'
      : `위치 들어감 (${locSrc})${locSrc === '저장된 위치' ? '' : ' · 저장하면 그날 날씨·바다 정보가 채워져.'}`;
    $('#loc').classList.toggle('ok', t.lat != null);
    $('#noloc').hidden = t.lat == null;
    // 막힌 곳 0.5km 안 알림(5절 9): 사진·지금 위치·지도·장소 이름·타임라인·저장된 위치가 다 여기를 거침. 저장은 안 막음, 위치를 지우면 사라짐
    $('#loc-warn').innerHTML = t.lat == null ? '' : nearNote(t.lat, t.lon, { keep: '기록은 그대로 저장돼.' });
    $('#loc-warn-m').innerHTML = t.lat == null ? '' : nearNote(t.lat, t.lon, { keep: '기록은 그대로 저장돼.' }); // 본 화면에도(2차 4c): 창을 안 열고 들어온 위치도 보이게
    $('#pm-hint').hidden = !!$('#loc-warn').innerHTML; // 시안 4b: 알림이 지도 밑 안내 줄 자리에 들어감
    if (pickMap) t.lat != null ? pickPin.setLatLng([t.lat, t.lon]).addTo(pickMap) : pickPin.remove();
    // 지금 위치·사진·장소로 넣으면 펼친 지도도 그 자리로 옮김(지도에서 직접 찍은 건 화면을 그대로 둠)
    if (pickMap && t.lat != null && locSrc !== '지도' && !$('#pickbox').hidden) pickMap.setView([t.lat, t.lon], Math.max(pickMap.getZoom(), 15));
  };
  const setLoc = (lat, lon, src) => {
    t.lat = lat; t.lon = lon; locSrc = src; namedFrom = ''; noLoc = false; showLoc();
    if (!touched.has('place') && !$('#place').value) { // 0.5km 안에 포인트(내가 찍은 곳·공공)가 있으면 그 이름, 없으면 1.5km 안 예전 기록의 장소 이름
      const pt = Lib.nearest([...mySpots().filter(s => s.id.startsWith('m:')).map(s => [s.name, s.lat, s.lon]), ...PT_NAME.map(p => [p[4], p[10], p[11]])], lat, lon);
      const near = allTrips.filter(x => x.lat != null && x.place).map(x => [Lib.distKm(x, t), x.place]).sort((a, b) => a[0] - b[0])[0];
      if (pt && pt.dist <= 0.5) $('#place').value = pt.row[0];
      else if (near && near[0] < 1.5) $('#place').value = near[1];
    }
    syncPlace(); queueDraft();
  };
  showLoc();
  if (pre && !draft) { setLoc(pre.lat, pre.lon, '구글 타임라인'); toast('타임라인에서 날짜·시간·위치를 채웠어.'); }
  if (at && !draft) setLoc(at.lat, at.lon, '포인트');
  const onPlace = () => {
    syncPlace();
    if (t.lat != null && !namedFrom) return; // 사진·지도·지금 위치·포인트·저장된 위치는 이름으로 덮지 않음
    const v = $('#place').value.trim(), hit = byName(v);
    if (hit) { setLoc(...hit); namedFrom = v; }
    else if (!v.includes(namedFrom)) { t.lat = t.lon = null; locSrc = namedFrom = ''; showLoc(); } // "오천항 방파제"처럼 이름을 덧붙이면 그대로, 다른 이름이면 위치를 비움
  };
  $('#place').addEventListener('input', onPlace);
  // 내 출조지 단추: 누른 곳 이름과 그 자리 위치를 같이 넣음(사진·지도로 넣은 위치도 바꿈, 직접 고른 것이라). 위치를 모르는 이름이면 글자로 쓴 것과 같게
  if ($('#qplace')) $('#qplace').onclick = e => {
    const b = e.target.closest('[data-p]');
    if (!b) return;
    const n = b.dataset.p, hit = byName(n);
    $('#place').value = n; touched.add('place');
    if (hit) { setLoc(...hit); namedFrom = n; } else onPlace();
  };
  syncPlace();
  $('#here').onclick = () => {
    if (!navigator.geolocation) return toast('이 브라우저는 위치를 못 써.');
    $('#here').disabled = true;
    navigator.geolocation.getCurrentPosition(p => { $('#here').disabled = false; setLoc(p.coords.latitude, p.coords.longitude, '지금 위치'); },
      () => { $('#here').disabled = false; toast('위치를 못 가져왔어. 위치 권한을 확인해 줘.'); }, { enableHighAccuracy: true, timeout: 15000 });
  };
  $('#noloc').onclick = () => { t.lat = t.lon = null; locSrc = namedFrom = ''; noLoc = true; showLoc(); };
  $('#pickmap').onclick = () => {
    const open = $('#pickbox').hidden;
    $('#pickbox').hidden = !open; $('#pickmap').setAttribute('aria-expanded', open);
    if (!open) return;
    if (pickMap) { pickMap.invalidateSize(); if (t.lat != null) pickMap.setView([t.lat, t.lon], Math.max(pickMap.getZoom(), 15)); return; }
    pickMap = baseMap($('#pmap'));
    pickPin = L.marker([0, 0], { draggable: true, title: '고른 위치', icon: L.divIcon({ className: 'pickpin', html: '<svg viewBox="0 0 24 24"><path d="M12 22s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="10" r="2.6"/></svg>', iconSize: [44, 44], iconAnchor: [22, 42] }) });
    const last = allTrips.filter(x => x.lat != null).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (t.lat != null) pickMap.setView([t.lat, t.lon], 15); else if (last) pickMap.setView([last.lat, last.lon], 12); else pickMap.setView(KOREA, 7);
    const put = ll => setLoc(+ll.lat.toFixed(5), +ll.lng.toFixed(5), '지도');
    pickMap.on('click', e => put(e.latlng));
    pickPin.on('dragend', () => put(pickPin.getLatLng()));
    showLoc();
  };

  // 사진
  const renderThumbs = () => {
    $('#thumbs').innerHTML = photos.filter(p => !removed.has(p.id)).map(p => `<figure><img src="${objUrl(p.blob)}" alt="${esc(p.taken ? p.taken.replace('T', ' ') + ' 사진' : '사진')}"><button type="button" data-rm="${p.id}" aria-label="이 사진 빼기">${ICON('x')}</button></figure>`).join('') +
      `<label class="addph">${ICON('camera')}사진 추가<input type="file" id="ph-in" accept="image/*" multiple aria-label="사진 추가"></label>`;
    $('#thumbs').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { removed.add(b.dataset.rm); renderThumbs(); });
    $('#ph-in').onchange = e => addPhotos([...e.target.files]);
  };
  async function addPhotos(files) {
    const got = [], bad = [], badTx = n => `${n}: 이 사진은 못 읽었어 (HEIC면 JPG로 바꿔 줘)`;
    for (const file of files) {
      try {
        const ex = Lib.readExif(await file.slice(0, 256 * 1024).arrayBuffer());
        photos.push({ id: newId(), tripId: t.id, blob: await shrink(file), taken: ex.taken || null, isNew: true }); // 사진 좌표는 안 남김: 기록에서 위치를 지워도 사진 쪽에 남아 있던 것
        got.push(ex);
      } catch { bad.push(file.name); toast(badTx(file.name)); }
    }
    const times = got.map(x => x.taken).filter(Boolean).sort();
    const gps = got.find(x => x.lat != null);
    const filled = [];
    if (times.length) {
      if (!touched.has('date')) { $('#date').value = times[0].slice(0, 10); filled.push('날짜'); }
      if (!touched.has('start') && times[0].slice(0, 10) === $('#date').value) { $('#start').value = times[0].slice(11, 16); filled.push('시작'); }
      if (!touched.has('end') && times.length > 1) { $('#end').value = times[times.length - 1].slice(11, 16); filled.push('끝'); }
      syncDay(); syncNx();
    }
    if (gps && t.lat == null) { setLoc(gps.lat, gps.lon, '사진'); filled.push('위치'); }
    $('#ph-msg').textContent = !got.length ? (bad.length ? badTx(bad.join(', ')) : '사진을 못 읽었어.') : (filled.length ? `사진에서 채운 것: ${filled.join('·')}.${gps ? '' : ' 위치 정보는 사진에 없었어.'}`
        : gps || times.length ? '사진은 넣었어. 이미 입력한 값은 그대로 뒀어.' : "사진에 날짜·위치 정보가 없어. 아이폰은 '옵션 → 위치 포함'을 켜 줘.") + (got.length && bad.length ? ` ${badTx(bad.join(', '))}` : '');
    renderThumbs(); record.refresh(); queueDraft();
  }
  renderThumbs();

  // 채비
  const chosen = new Set(t.rig);
  const renderRigs = () => {
    const all = [...new Set([...rigs(), ...chosen])];
    $('#rigs').innerHTML = all.length ? all.map(r => `<button type="button" aria-pressed="${chosen.has(r)}" data-r="${esc(r)}">${esc(r)}</button>`).join('') : '<span class="hint">아직 저장한 채비가 없어.</span>';
    $('#rigs').querySelectorAll('[data-r]').forEach(b => b.onclick = () => { const r = b.dataset.r; chosen.has(r) ? chosen.delete(r) : chosen.add(r); renderRigs(); });
  };
  $('#rig-add').onclick = () => {
    const v = $('#rig-new').value.trim(); if (!v) return;
    Settings.set({ rigs: [...new Set([...rigs(), v])] }); chosen.add(v); $('#rig-new').value = ''; renderRigs();
  };
  renderRigs();
  record.refresh();

  // 바뀐 것 비교: 입력칸(단추 빼고)·조과·위치·사진·채비. 되살린 내용은 저장 전까지 늘 '바뀜'
  const snap = () => JSON.stringify([[...f.elements].filter(e => e.matches('input,select,textarea')).map(e => (e.type === 'checkbox' ? e.checked : e.type === 'file' ? '' : e.value)), record.forDraft(), t.lat, t.lon, photos.length, removed.size, [...chosen]]);
  const first = draft ? null : snap();
  // 임시 저장: 바뀐 게 있으면 0.3초 뒤 저장. X·다른 기록 열기는 이 화면이 쓴(또는 되살린) 것만, 저장·지우기는 같은 기록의 지난 초안도 지움
  let ownDraft = !!draft, dT = 0, pend = false, done = false; // done: 저장·X 등으로 나가는 중(뒤따르는 클릭이 다시 쓰지 않게)
  const dropDraft = (leave = true, all = false) => { clearTimeout(dT); pend = false; done = leave; if ((ownDraft || all) && (getDraft() || {}).key === dKey) localStorage.removeItem(DRAFT); ownDraft = false; };
  const saveDraft = () => {
    pend = false;
    if (done || !f.isConnected) return;
    if (snap() === first) { dropDraft(false); return; }
    try {
      localStorage.setItem(DRAFT, JSON.stringify({ key: dKey, at: Date.now(), touched: [...touched], locSrc, namedFrom, noLoc, removed: [...removed], photosAdded: photos.filter(p => p.isNew && !removed.has(p.id)).length,
        t: { date: $('#date').value, start: $('#start').value, end: $('#end').value, place: $('#place').value, lat: t.lat, lon: t.lon, skunk: $('#skunk').checked, catches: record.forDraft(), rig: [...chosen], memo: $('#memo').value } }));
      ownDraft = true;
    } catch { /* 저장 공간이 꽉 차면 임시 저장만 건너뜀 */ }
  };
  queueDraft = () => { clearTimeout(dT); pend = true; dT = setTimeout(saveDraft, 300); };
  flushDraft = () => { if (pend) { clearTimeout(dT); saveDraft(); } };
  ['input', 'change', 'click'].forEach(ev => f.addEventListener(ev, queueDraft));
  if (dShow) {
    $('#draft-go').onclick = () => { if (liveMap) { liveMap.remove(); liveMap = null; } viewEdit(id, presetDate, pre, at, dShow); if (dShow.photosAdded) toast('사진은 남지 않아. 다시 넣어 줘.'); };
    $('#draft-no').onclick = () => { localStorage.removeItem(DRAFT); $('#draft-b').remove(); };
  }
  app.querySelectorAll('[data-e]').forEach(b => b.onclick = () => {
    if (snap() !== first && !confirm('지금 쓴 건 저장하지 않고 그 기록을 열까?')) return;
    dropDraft(); location.replace(`#/e/${b.dataset.e}`);
  });
  // X: 쓰거나 고친 게 있으면 묻고 나감
  $('#cancel').onclick = () => {
    if (snap() !== first && !confirm(old ? '고친 내용을 저장하지 않고 나갈까?' : '쓴 기록을 저장하지 않고 나갈까?')) return;
    dropDraft(); goBack(old ? `#/t/${t.id}` : '#/');
  };
  if (old) $('#del').onclick = async () => {
    if (!confirm('이 출조 기록과 사진을 지울까? 되돌릴 수 없어.')) return;
    await DB.tx(['photos', 'trips'], st => { for (const p of t.photoIds) st('photos').delete(p); st('trips').delete(t.id); });
    dropDraft(true, true); toast('지웠어.'); location.replace(`#/m/${t.date.slice(0, 7)}`);
  };
  f.onsubmit = async e => {
    e.preventDefault();
    if (!record.canSave()) return;
    const sv = [$('#save'), $('#save-top')];
    sv.forEach(b => { b.disabled = true; });
    try {
      Object.assign(t, {
        date: $('#date').value, start: $('#start').value, end: $('#end').value, place: $('#place').value.trim(),
        skunk: $('#skunk').checked, catches: $('#skunk').checked ? [] : readCatches().filter(c => c.species || c.time || c.size),
        rig: [...chosen], memo: $('#memo').value.trim(),
      });
      if (t.lat == null && t.place && !noLoc) { // 내 출조지나 예전에 같은 이름으로 기록한 장소면 그 좌표를 씀
        const hit = byName(t.place);
        if (hit) { t.lat = hit[0]; t.lon = hit[1]; }
      }
      if (old && (old.date !== t.date || old.lat !== t.lat || old.lon !== t.lon)) { delete t.cond; delete t.tideK; delete t.fish; } // 날짜·자리가 바뀌면 그날·그 자리 값으로 다시 받음
      const keep = photos.filter(p => !removed.has(p.id));
      t.photoIds = keep.map(p => p.id);
      if (t.cond && t.cond.raw) t.cond.sst = Lib.summarize(t.cond.raw, t.start, t.end).sst;
      await DB.tx(['photos', 'trips'], st => { // 사진·기록을 한 번에: 중간에 실패하면 사진도 안 지워짐
        for (const p of keep.filter(p => p.isNew)) { const { isNew, ...rec } = p; st('photos').put(rec); }
        for (const pid of removed) st('photos').delete(pid);
        st('trips').put(t);
      });
      if (typeof DiaryUI !== 'undefined') DiaryUI.remember(t);
      dropDraft(true, true); toast('저장했어.');
      // 고치기는 왔던 상세로 돌아감(바꿔 끼우면 상세가 두 번 쌓여 [뒤로]를 두 번 눌러야 나갔음). 새 기록은 상세에 [같은 날 하나 더]
      if (old) goBack(`#/t/${t.id}`); else { justSaved = t.id; location.replace(`#/t/${t.id}`); }
    } catch (err) {
      toast('저장 못 했어: ' + (err && err.message || err)); sv.forEach(b => { b.disabled = false; });
    }
  };
}
// 사진 줄이기: 긴 변 1600px JPEG (EXIF는 따로 읽어 둠)
async function shrink(file, max = 1600) {
  let src;
  try { src = await createImageBitmap(file); } catch {
    src = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = objUrl(file); });
  }
  const s = Math.min(1, max / Math.max(src.width, src.height));
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * s); c.height = Math.round(src.height * s);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.85));
  if (!blob) throw new Error('이미지 변환 실패');
  return blob;
}

// ── 설정·백업 ──
const KEY_BAD = '키는 저장했는데 확인 호출이 안 됐어: ';
async function viewSettings(openKey, keyErr) {
  const s = Settings.get();
  const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null;
  const persisted = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false;
  const mb = b => (b / 1048576).toFixed(1);
  const shared = await DB.all('shared');
  app.innerHTML = `
    ${bar('설정', `<button class="ib" id="back" aria-label="뒤로">${ICON('left')}</button>`)}
    <main class="folio preferences">
      <section class="display-settings"><h2>화면</h2>
      <div class="kinds th" role="group" aria-label="화면 밝기" style="padding-top:0">${[['dark', '어둡게'], ['light', '밝게']].map(([v, t]) => `<button class="kind" data-th="${v}" aria-pressed="${(s.theme === 'light' ? 'light' : 'dark') === v}">${t}</button>`).join('')}</div>
      <p class="note">기본은 어둡게. 한낮 햇빛 아래서 잘 안 보이면 밝게로 바꿔.</p>
      <div class="actions"><button class="btn" data-diary-colors><span class="swatches" aria-hidden="true"><i></i><i></i><i></i></span>다크 모드 색상 선택${ICON('right')}</button></div>
      </section>
      <details${openKey ? ' open' : ''}><summary>국립해양조사원 인증키<small>${!s.khoaKey ? '미등록' : s.keyOk ? '등록됨' : '확인 안 됨'}</small>${ICON('right')}</summary>
      <form id="kf" style="padding:0 16px">
        <label for="key" style="font-size:14px;font-weight:600">공공데이터포털 인증키(일반 인증키)</label>
        <input class="in" id="key" autocomplete="off" spellcheck="false" value="${esc(s.khoaKey || '')}" style="margin-top:6px">
        <p class="hint" style="font-size:13px;color:var(--muted);margin-top:6px">입질 예보(바다낚시지수)와 정확한 만조·간조에 써. 이 폰에만 저장되고 백업 파일에는 안 들어가.</p>
        ${keyErr ? `<p style="font-size:13px;color:var(--danger);margin-top:6px">${esc(KEY_BAD + keyErr)}</p>` : ''}
        <div class="addrow"><button class="btn pri" type="submit">키 저장</button>${s.khoaKey ? '<button class="btn" type="button" id="key-del">키 지우기</button>' : ''}</div>
      </form>
      </details>
      <details><summary>백업${ICON('right')}</summary>
      <div style="padding:0 16px;display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn pri" id="exp">백업 파일 만들기</button>
        <label class="btn" style="position:relative">백업 불러오기<input type="file" id="imp" accept=".json,application/json" style="position:absolute;inset:0;opacity:0" aria-label="백업 불러오기"></label>
      </div>
      <p class="note">기록과 사진은 이 폰 브라우저 안에만 있어. 폰을 바꾸거나 브라우저 데이터를 지우면 사라지니까 가끔 백업 파일을 만들어 둬.</p>
      </details>
      <details><summary>공유${ICON('right')}</summary>
      <div style="padding:0 16px;display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn pri" href="#/share">기록 보내기</a>
        <label class="btn" style="position:relative">받은 기록 열기<input type="file" id="shr" accept=".json,application/json" style="position:absolute;inset:0;opacity:0" aria-label="받은 기록 열기"></label>
        ${shared.length ? `<a class="btn" href="#/rl">받은 기록 ${shared.length}건 보기</a>` : ''}
      </div>
      <p class="note">친구와 파일로 주고받아. 받은 기록은 출조 지도에서 [친구 기록]을 켜면 보이고, 내 달력·합계와는 섞이지 않아.</p>
      </details>
      <details><summary>구글 타임라인${ICON('right')}</summary>
      <div style="padding:0 16px"><a class="btn" href="#/tl">타임라인 파일에서 출조 찾기</a></div>
      <p class="note">기록을 깜빡한 날도 구글 지도 타임라인에 머문 곳이 남아 있으면 기록으로 만들 수 있어.</p>
      </details>
      <details><summary>저장 공간${ICON('right')}</summary>
      <div class="card" style="padding:12px 16px;font-size:15px">
        ${est ? `쓰는 중 ${mb(est.usage || 0)}MB / 쓸 수 있는 ${mb(est.quota || 0)}MB` : '사용량을 못 읽었어.'}<br>
        <span style="font-size:13px;color:var(--muted)">${persisted ? '브라우저가 마음대로 지우지 않게 설정돼 있어.' : '공간이 부족하면 브라우저가 지울 수 있는 상태야.'}</span>
        ${persisted ? '' : '<div style="margin-top:8px"><button class="btn" id="persist">지우지 않게 요청</button></div>'}
      </div>
      </details>
      <div class="actions" style="margin:16px 0 0"><a class="btn" href="#/info">안전 · 개인정보 · 자료 출처</a></div>
    </main>`;
  $('#back').onclick = () => goBack('#/');
  app.querySelectorAll('[data-th]').forEach(b => b.onclick = () => { Settings.set({ theme: b.dataset.th }); applyTheme(); app.querySelectorAll('[data-th]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  const KF = () => $('#kf')?.closest('details').querySelector('summary');
  const again = async err => { await viewSettings(err, err); if (document.activeElement === document.body) KF()?.focus({ preventScroll: true }); }; // 다시 그리면 풀리는 키보드 초점을 인증키 칸으로
  $('#kf').onsubmit = async e => {
    e.preventDefault();
    const key = $('#key').value.trim();
    if (!key && !s.khoaKey) return; // 넣은 적 없는 키를 빈 채로 저장: 아무것도 안 함("키를 비웠어"가 뜨던 것)
    Settings.set({ khoaKey: key, keyOk: false });
    clearKhoa();
    if (!key) { toast('키를 비웠어.'); again(); return; }
    $('#kf button[type=submit]').disabled = true;
    const r = await khoa('tideFcstHghLw/GetTideFcstHghLwApiService', { obsCode: 'DT_0001', numOfRows: 1 }); // 키가 되는지 한 번 불러 봄
    if (Settings.get().khoaKey !== key) return; // 확인하는 사이 키를 바꾸거나 지웠으면 앞 키 얘기는 안 함
    toast(r.error ? KEY_BAD + r.error : '키를 저장했고, 불러 보니 잘 돼.');
    if ($('#kf')) again(r.error); // 안 되면 칸을 펼친 채. 확인하는 사이 다른 화면으로 갔으면 그대로 둠
  };
  if ($('#key-del')) $('#key-del').onclick = () => { Settings.set({ khoaKey: '' }); clearKhoa(); toast('키를 지웠어.'); again(); };
  if ($('#persist')) $('#persist').onclick = async () => { const ok = await navigator.storage.persist(); toast(ok ? '이제 브라우저가 마음대로 안 지워.' : '브라우저가 거절했어. 홈 화면에 추가하면 될 수도 있어.'); viewSettings(); };
  $('#exp').onclick = exportBackup;
  $('#imp').onchange = e => e.target.files[0] && importBackup(e.target.files[0]);
  $('#shr').onchange = e => e.target.files[0] && importShare(e.target.files[0]);
}
const blobToDataUrl = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
async function exportBackup() {
  const trips = await DB.raw('trips'), photos = await DB.all('photos'), shared = await DB.all('shared');
  const data = { app: 'fishing-diary', version: 1, exportedAt: new Date().toISOString(), rigs: Settings.get().rigs || [], spots: mySpots(), trips,
    photos: await Promise.all(photos.map(async p => ({ ...p, lat: undefined, lon: undefined, blob: undefined, data: await blobToDataUrl(p.blob) }))),
    shared: await Promise.all(shared.map(async s => ({ ...s, photos: await Promise.all((s.photos || []).map(blobToDataUrl)) }))) };
  const a = document.createElement('a');
  a.href = objUrl(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `낚시다이어리_백업_${todayStr().replace(/-/g, '')}.json`;
  document.body.append(a); a.click(); a.remove();
  toast(`기록 ${trips.length}건, 사진 ${photos.length}장${shared.length ? `, 받은 기록 ${shared.length}건` : ''}을 백업했어.`);
}
async function importBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { return toast('백업 파일을 못 읽었어.'); }
  if (data && data.kind === 'share') return toast('친구가 보낸 공유 파일이야. 설정 > 공유 > 받은 기록 열기에서 열어 줘.');
  if (!data || data.app !== 'fishing-diary' || !Array.isArray(data.trips)) return toast('낚시 다이어리 백업 파일이 아니야.');
  // 바깥에서 온 파일이라 모양을 확인하고 맞지 않는 건 버림 (Lib.cleanTrip)
  const okId = Lib.okId, arr = x => (Array.isArray(x) ? x : []), str = x => (typeof x === 'string' ? x : '');
  const trips = data.trips.map(Lib.cleanTrip).filter(Boolean);
  const photos = arr(data.photos).filter(p => p && okId(p.id) && typeof p.data === 'string' && p.data.startsWith('data:image/'));
  const shared = arr(data.shared).map(x => x && Lib.backupShared(x)).filter(Boolean);
  const rigs = arr(data.rigs).filter(r => typeof r === 'string'), spots = arr(data.spots).map(Lib.cleanSpot).filter(Boolean);
  if (!trips.length && !shared.length && !rigs.length && !spots.length) return toast('불러올 기록이 없어.');
  if (!confirm(`기록 ${trips.length}건, 사진 ${photos.length}장${shared.length ? `, 받은 기록 ${shared.length}건` : ''}${spots.length ? `, 내 출조지 ${spots.length}곳` : ''}을 불러올까? 같은 기록은 백업 내용으로 덮어써.`)) return;
  const blob = async d => (await fetch(d)).blob(), taken = x => (typeof x === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(x) ? x : null);
  try { // 사진을 먼저 다 풀어 두고 한 번에 씀: 중간에 실패하면 아무것도 안 바뀜
    const sh = await Promise.all(shared.map(async s => ({ ...s, photos: await Promise.all(s.photos.map(blob)) })));
    const ph = await Promise.all(photos.map(async p => ({ id: p.id, tripId: str(p.tripId), taken: taken(p.taken), blob: await blob(p.data) })));
    await DB.tx(['shared', 'photos', 'trips'], st => { sh.forEach(s => st('shared').put(s)); ph.forEach(p => st('photos').put(p)); trips.forEach(t => st('trips').put(t)); });
  } catch (err) { return toast('불러오다 멈췄어. 바뀐 건 없어: ' + (err && err.message || err)); }
  if (rigs.length) Settings.set({ rigs: [...new Set([...(Settings.get().rigs || []), ...rigs])] });
  if (spots.length) { const cur = mySpots(); setSpots([...cur, ...spots.filter(s => !cur.some(c => c.id === s.id))]); } // 내 출조지는 없는 것만 더함
  toast('불러왔어.'); location.replace('#/');
}

// ── 공유: 파일로 주고받기(서버 없음). 받은 기록은 shared 저장소에 따로 둠 ──
const iga = s => jo(s, '이', '가');
async function viewShare(preId) {
  const trips = (await DB.all('trips')).sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start));
  const sel = new Set(trips.some(t => t.id === preId) ? [preId] : []);
  let made = null; // 만든 파일. 고른 것·방법이 바뀌면 버림
  let month = '';
  const rows = trips.map(t => {
    const head = t.date.slice(0, 7) !== month ? `<div class="sec-t">${+t.date.slice(0, 4)}년 ${+t.date.slice(5, 7)}월</div>` : '';
    month = t.date.slice(0, 7);
    return `${head}<label class="trip journal-trip">
      <div class="dt" aria-hidden="true"><b>${+t.date.slice(8)}</b><small>${wdOf(t.date)}</small></div>
      <div class="info"><div class="pl">${esc(t.place || '장소 없음')}</div>
        <div class="chips">${chipsOf(t)}</div></div>
      <input type="checkbox" data-id="${t.id}" aria-label="${md(t.date)} ${esc(t.place || '장소 없음')} 보내기"${sel.has(t.id) ? ' checked' : ''}></label>`;
  }).join('');
  app.innerHTML = `
    ${bar('기록 보내기', `<button class="ib" id="back" aria-label="뒤로">${ICON('left')}</button>`)}
    <main class="folio sea-screen sharing">
      ${trips.length ? `<p class="note" style="padding-bottom:4px">보낼 기록을 골라. 친구도 이 앱의 '받은 기록 열기'로 열어.</p>${rows}
      <div class="sec-t">보내는 방법</div>
      <div class="opt">
        <label class="toggle"><input type="checkbox" id="o-blur" checked>위치 흐리게 보내기</label>
        <p class="hint">1~2km 옮겨서 보내. 처음 보낸 자리에서 300m 안은 늘 같은 곳으로 옮겨서, 같은 자리를 여러 번 보내도 잘 안 드러나. 폰을 바꾸거나 브라우저 데이터를 지우거나 넓게 다닌 기록을 많이 보내면 좁혀질 수 있어. 장소 이름·조행기·사진은 그대로 가니까 자리가 드러나는 말이 있는지 봐 줘.</p>
        <label class="toggle"><input type="checkbox" id="o-ph" checked>사진 넣기 (작게 줄여서)</label>
        <div class="name"><label for="o-name">보내는 이름</label><input class="in" id="o-name" maxlength="20" autocomplete="nickname" value="${esc(Settings.get().shareName || '')}" placeholder="친구가 알아볼 이름"></div>
      </div>` : '<div class="empty">보낼 기록이 아직 없어.</div>'}
    </main>
    ${trips.length ? '<div class="dock" id="dock"></div>' : ''}`;
  $('#back').onclick = () => goBack('#/s');
  if (!trips.length) return;
  const dock = () => {
    const nPh = $('#o-ph').checked ? trips.filter(t => sel.has(t.id)).reduce((a, t) => a + (t.photoIds || []).length, 0) : 0;
    const name = $('#o-name').value.trim();
    $('#dock').innerHTML = made
      ? `<p>파일 준비됨 · ${made.size < 1048576 ? `${Math.ceil(made.size / 1024)}KB` : `${(made.size / 1048576).toFixed(1)}MB`} · ${esc(made.name)}</p><div class="addrow">${made.canShare ? '<button class="btn pri" id="send">보내기</button>' : ''}<button class="btn${made.canShare ? '' : ' pri'}" id="dl">내려받기</button></div>`
      : `<p>${sel.size ? `기록 ${sel.size}건 · 사진 ${nPh}장` : '보낼 기록을 골라 줘'}${sel.size && !name ? ' · 보내는 이름을 적어 줘' : ''}</p><button class="btn pri" id="make"${sel.size && name ? '' : ' disabled'}>파일 만들기</button>`;
    if (made) {
      if ($('#send')) $('#send').onclick = () => navigator.share({ files: [made.file], title: '낚시 기록' }).catch(e => { if (e.name !== 'AbortError') toast('공유 창을 못 열었어. 내려받기로 보내 줘.'); });
      $('#dl').onclick = () => { const a = document.createElement('a'); a.href = objUrl(made.file); a.download = made.name; document.body.append(a); a.click(); a.remove(); };
    } else $('#make').onclick = make;
  };
  const reset = () => { made = null; dock(); };
  app.querySelectorAll('[data-id]').forEach(c => c.onchange = () => { c.checked ? sel.add(c.dataset.id) : sel.delete(c.dataset.id); reset(); });
  ['o-blur', 'o-ph'].forEach(id => { $('#' + id).onchange = reset; });
  $('#o-name').oninput = reset;
  async function make() {
    const b = $('#make'); b.disabled = true; b.textContent = '만드는 중…';
    try {
      const name = $('#o-name').value.trim(), withPh = $('#o-ph').checked;
      Settings.set({ shareName: name });
      const spots = Settings.get().blurSpots || []; // 흐리기 기준 자리: 다음에 보낼 때도 같은 곳으로 옮기려고 이 폰에만 남김
      const out = trips.filter(t => sel.has(t.id)).map(t => Lib.shareTrip(t, { spots: $('#o-blur').checked ? spots : null, photos: withPh }));
      if ($('#o-blur').checked && out.some(t => t.lat != null && !t.blurred)) throw new Error('옛 lib.js와 섞여 위치를 못 흐림'); // 원래 좌표가 나가느니 안 만듦
      Settings.set({ blurSpots: spots });
      const photos = [];
      for (const t of out) for (const pid of t.photoIds) {
        const p = await DB.get('photos', pid);
        if (p) photos.push({ id: p.id, tripId: t.id, data: await blobToDataUrl(await shrink(p.blob, 1000)) }); // 다시 그려서 줄임(EXIF·사진 좌표 없음)
      }
      const fname = `낚시기록_${name.replace(/[\\/:*?"<>|\s]+/g, '_')}_${todayStr().replace(/-/g, '')}.json`;
      const file = new File([JSON.stringify({ app: 'fishing-diary', kind: 'share', version: 1, from: name, sentAt: new Date().toISOString(), trips: out, photos })], fname, { type: 'application/json' });
      // 아이폰 사파리는 누른 직후에만 공유 창을 열어 줘서, 파일을 먼저 만들고 [보내기]를 따로 누르게 함
      made = { file, name: fname, size: file.size, canShare: !!(navigator.canShare && navigator.canShare({ files: [file] })) };
    } catch (e) { console.error(e); toast('파일을 못 만들었어. 앱을 닫았다가 다시 열어 봐.'); }
    dock();
  }
  dock();
}
async function importShare(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { return toast('파일을 못 읽었어.'); }
  const s = Lib.readShare(data);
  if (!s) return toast(data && data.app === 'fishing-diary' ? '공유 파일이 아니야. 백업 파일은 백업 불러오기에서 열어 줘.' : '낚시 다이어리 공유 파일이 아니야.');
  if (!s.trips.length) return toast('받을 기록이 없어.');
  const nPh = s.trips.reduce((a, t) => a + t.photos.length, 0);
  if (!confirm(`${s.from}${iga(s.from)} 보낸 기록 ${s.trips.length}건, 사진 ${nPh}장을 받을까? 같은 기록은 새로 받은 걸로 바꿔.`)) return;
  const at = new Date().toISOString();
  try { // 사진을 먼저 풀어 두고 한 번에 씀
    const rows = await Promise.all(s.trips.map(async t => ({ ...t, from: s.from, receivedAt: at, photos: await Promise.all(t.photos.map(async d => (await fetch(d)).blob())) })));
    await DB.tx(['shared'], st => rows.forEach(r => st('shared').put(r)));
  } catch (err) { return toast('받다가 멈췄어. 바뀐 건 없어: ' + (err && err.message || err)); }
  Settings.set({ showFriends: true }); // 받은 직후 지도에서 바로 보이게
  toast(`받은 기록 ${s.trips.length}건을 저장했어.`); location.hash = '#/rl';
}
// 받은 기록: 보낸 사람별 묶음
async function viewReceived() {
  const all = (await DB.all('shared')).sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start));
  const by = new Map();
  for (const t of all) by.set(t.from, [...(by.get(t.from) || []), t]);
  const groups = [...by];
  app.innerHTML = `
    ${bar('받은 기록', `<button class="ib" id="back" aria-label="뒤로">${ICON('left')}</button>`)}
    <main class="folio sea-screen inbox">
      ${groups.length ? `<div class="inbox-map"><a class="btn" href="#/map">${ICON('map')}출조 지도에서 비교</a></div>` + groups.map(([from, ts], i) => `
        <div class="sec-t rl-h"><span>${esc(from)}<small>기록 ${ts.length}건 · 조과 ${ts.reduce((a, t) => a + (isPlan(t) ? 0 : fishN(t)), 0)}마리</small></span><button class="btn danger" data-delfrom="${i}">모두 지우기</button></div>
        ${ts.map(t => `<a class="trip journal-trip" href="#/r/${t.id}" aria-label="${esc(from)}, ${md(t.date)} ${esc(t.place || '장소 없음')}, ${resTx(t)}">
          <div class="dt" aria-hidden="true"><b>${+t.date.slice(8)}</b><small>${wdOf(t.date)}</small></div>
          <div class="info" aria-hidden="true">
            <div class="pl">${esc(t.place || '장소 없음')}${t.blurred ? ' 근처' : ''}</div>
            <div class="sub">${+t.date.slice(0, 4)}년 ${+t.date.slice(5, 7)}월 · ${Lib.mulddae(t.date)}${t.lat == null ? ' · 위치 없음' : t.blurred ? ' · 위치 흐림' : ''}</div>
            <div class="chips">${chipsOf(t)}</div>
          </div>${ICON('right').replace('class="ico"', 'class="ico chev"')}
        </a>`).join('')}`).join('')
      : '<div class="empty">받은 기록이 없어.<br>친구가 보낸 파일은 설정 &gt; 공유 &gt; 받은 기록 열기로 열어.</div>'}
    </main>`;
  $('#back').onclick = () => goBack('#/s');
  app.querySelectorAll('[data-delfrom]').forEach(b => b.onclick = async () => {
    const [from, ts] = groups[b.dataset.delfrom];
    if (!confirm(`${from}${iga(from)} 보낸 기록 ${ts.length}건을 모두 지울까? 다시 받기 전엔 되돌릴 수 없어.`)) return;
    for (const t of ts) await DB.del('shared', t.id);
    toast('지웠어.'); viewReceived();
  });
}

// ── 구글 타임라인 가져오기: 파일은 읽기만 하고 저장하지 않음(이 탭이 열린 동안만 기억) ──
let tlVisits = null;
const durText = m => (m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`);
const tlCands = async () => (tlVisits ? Lib.tripCandidates(tlVisits, await DB.all('trips')) : null);
async function viewTimeline() {
  const c = await tlCands();
  const name = (v, i) => `${i + 1}. ${v.place ? v.place + ' 근처' : '이름 없는 곳'}`, label = (v, i) => esc(name(v, i));
  const when = v => `${md(v.date)} ${v.start}${v.end ? '–' + v.end : ' 시작'} · ${durText(v.mins)}`;
  app.innerHTML = `
    ${bar('구글 타임라인 가져오기', `<button class="ib" id="back" aria-label="뒤로">${ICON('left')}</button>`)}
    <main class="folio sea-screen timeline">
      <section class="box">
        <h3>아이폰에서 파일 내보내기</h3>
        <p>구글 지도 앱 → 프로필 → 설정 → 위치 및 개인정보 보호 → 타임라인 데이터 내보내기 → 파일에 저장. 저장한 파일(location-history.json)을 여기서 골라. 파일은 읽기만 하고 앱에 저장하지 않아.</p>
        <div style="margin-top:10px"><label class="btn pri" style="position:relative">${c ? '다른 파일 고르기' : '타임라인 파일 고르기'}<input type="file" id="tl-in" accept=".json,application/json" style="position:absolute;inset:0;opacity:0" aria-label="타임라인 파일 고르기"></label></div>
      </section>
      ${!c ? '' : `
      <div class="day-head"><span>출조 후보</span><strong>${c.list.length}</strong>곳</div>
      <p class="note" style="padding-top:0">머문 곳 ${tlVisits.length}곳 중 1시간 넘게 머문 곳만 보여. 집·직장${c.dup ? `과 이미 기록한 날(${c.dup}곳)` : ''}은 뺐어. 고르면 기록 화면이 채워진 채로 열려.</p>
      ${c.list.length ? `<div style="padding:0 16px 12px"><div class="map pick" id="tmap" aria-label="출조 후보 지도"></div></div>
      ${c.list.map((v, i) => `<a class="trip journal-trip" href="#/tl/${i}" aria-label="${label(v, i)}, ${when(v)}, 기록 만들기">
        <div class="dt" aria-hidden="true"><b>${+v.date.slice(8)}</b><small>${wdOf(v.date)}</small></div>
        <div class="info" aria-hidden="true"><div class="pl">${label(v, i)}</div><div class="sub">${when(v)}</div></div>${ICON('right').replace('class="ico"', 'class="ico chev"')}
      </a>`).join('')}`
        : '<div class="empty">출조 후보가 없어.<br>타임라인을 켠 지 얼마 안 됐으면 낚시 다녀온 뒤 다시 내보내 줘.</div>'}`}
    </main>`;
  $('#back').onclick = () => goBack('#/s');
  $('#tl-in').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    let data;
    try { data = JSON.parse(await f.text()); } catch { return toast('파일을 못 읽었어.'); }
    const v = Lib.timelineVisits(data);
    if (!v) return toast('구글 타임라인 파일이 아니야.');
    tlVisits = v; viewTimeline();
  };
  if (!c || !c.list.length) return;
  const map = baseMap($('#tmap'));
  c.list.forEach((v, i) => L.marker([v.lat, v.lon], { title: `${name(v, i)}, ${when(v)}`, icon: L.divIcon({ className: 'pin cand', html: `<b>${i + 1}</b>`, iconSize: [40, 40] }) })
    .bindPopup(`<div class="pop"><b>${label(v, i)}</b>${esc(when(v))}<a href="#/tl/${i}">이 곳으로 기록 만들기</a></div>`).addTo(map));
  map.fitBounds(c.list.map(v => [v.lat, v.lon]), { padding: [40, 40], maxZoom: 14 });
}

// ── 화면 이동 ──
const routes = [
  [/^#\/?$/, DiaryUI.home],
  [/^#\/m\/(\d{4}-\d{2})$/, viewMonth],
  [/^#\/t\/([\w-]+)$/, viewTrip],
  [/^#\/new(?:\/(\d{4}-\d{2}-\d{2}))?$/, d => viewEdit(null, d)],
  [/^#\/new\/sp\/([^/]+)(?:\/(\d{4}-\d{2}-\d{2}))?$/, async (id, d) => { const s = findSpot(decodeURIComponent(id), await DB.all('trips')); return s ? viewEdit(null, d || null, null, s) : location.replace('#/new'); }], // d: 포인트 화면에서 보던 날짜(오늘이 아니면)
  [/^#\/d\/(\d{4}-\d{2}-\d{2})$/, viewDay],
  [/^#\/e\/([\w-]+)$/, id => viewEdit(id)],
  [/^#\/s(?:\/(key))?$/, viewSettings],
  [/^#\/info$/, viewInfo],
  [/^#\/share(?:\/([\w-]+))?$/, viewShare],
  [/^#\/rl$/, viewReceived],
  [/^#\/r\/([\w-]+)$/, id => viewTrip(id, true)],
  [/^#\/map$/, viewMap],
  [/^#\/look$/, viewLook],
  [/^#\/mv\/([^/]+)$/, viewMove],
  [/^#\/tl$/, viewTimeline],
  [/^#\/sp$/, viewSpots],
  [/^#\/sp\/add$/, viewSpotAdd],
  [/^#\/sp\/([^/]+)$/, viewSpot],
  [/^#\/tl\/(\d+)$/, async i => { const c = await tlCands(), v = c && c.list[i]; return v ? viewEdit(null, v.date, v) : location.replace('#/tl'); }],
];
async function route() {
  urls.forEach(u => URL.revokeObjectURL(u)); urls = [];
  if (liveMap) { liveMap.remove(); liveMap = null; }
  const h = location.hash || '#/';
  const r = routes.find(([re]) => re.test(h));
  if (!r) { location.replace('#/'); return; }
  DiaryUI.closeSheet();
  flushDraft(); flushDraft = () => {}; // 쓰던 기록 화면을 떠나기 전에 남은 입력까지 임시 저장
  // 새 화면을 처음 그리는 순간 맨 위로. 화면이 날씨·예보를 받을 때까지 기다리면 그 1~3초 동안 앞 화면 스크롤 위치로 보이다가 튐
  const top = new MutationObserver(() => { top.disconnect(); window.scrollTo(0, 0); });
  top.observe(app, { childList: true });
  try { await r[1](...r[0].exec(h).slice(1)); } catch (err) { app.innerHTML = `<p class="empty">문제가 생겼어: ${esc(err && err.message || err)}</p>`; window.scrollTo(0, 0); console.error(err); }
  top.disconnect();
}
addEventListener('hashchange', () => { inApp = true; route(); });
// 막힌 곳 알림의 [이유 보기]: 화면을 옮기지 않고 그 자리에서 엶(5절 10, 시안 blocks.js wireNotice)
document.addEventListener('click', e => {
  const btn = e.target.closest('.notice .why'), d = btn && document.getElementById(btn.getAttribute('aria-controls'));
  if (!d) return;
  const open = d.hidden; d.hidden = !open; btn.setAttribute('aria-expanded', open); btn.firstChild.textContent = open ? '접기' : '이유 보기';
});
route();
