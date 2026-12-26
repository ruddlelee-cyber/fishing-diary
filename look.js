'use strict';
// 돌아보기(통계) · 달 고르기 · 출조지 위치 옮기기. 셈은 lib.js, 저장·지도·목록은 app.js의 공용 함수를 사용한다.
let lookTerm = '12', lookSp = '', lookN = 30, lookY = 0; // 기록을 보고 돌아와도 고른 기간·어종·자리를 유지

async function viewLook() {
  const now = todayStr().slice(0, 7);
  const all = (await DB.all('trips')).filter(t => t.date && !isPlan(t)).sort((a, b) => b.date.localeCompare(a.date) || (a.start || '99').localeCompare(b.start || '99'));
  const y0 = all.length ? +all[0].date.slice(0, 4) : 0, years = all.length ? Array.from({ length: y0 - +all.at(-1).date.slice(0, 4) + 1 }, (_, i) => String(y0 - i)) : [], caught = Object.create(null); // 기록 없는 해도 사이에 있으면 넣음
  for (const t of all) for (const [sp, n] of speciesCount(t)) caught[sp] = (caught[sp] || 0) + n;
  const names = Object.keys(caught).sort((a, b) => caught[b] - caught[a]);
  if (!['12', 'all', ...years].includes(lookTerm)) lookTerm = '12';
  if (!names.includes(lookSp)) lookSp = '';
  const opt = (v, text, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(text)}</option>`;
  app.innerHTML = `<main class="sea-screen look-screen">
    ${bar('돌아보기', `<button class="ib" id="back" aria-label="뒤로">${ICON('left')}</button>`)}
    ${all.length ? `<div class="sea-pad look-pick">
      <label><span aria-hidden="true"></span>${ICON('right')}<select id="look-term" aria-label="기간">${opt('12', '최근 12개월', lookTerm)}${years.map(y => opt(y, `${y}년`, lookTerm)).join('')}${opt('all', '전체 기간', lookTerm)}</select></label>
      <label><span aria-hidden="true"></span>${ICON('right')}<select id="look-sp" aria-label="어종">${opt('', '전체 어종', lookSp)}${names.map(n => opt(n, n, lookSp)).join('')}</select></label></div>
      <div id="look-b"></div>` : '<div class="empty">아직 돌아볼 출조 기록이 없어.<br>기록을 남기면 달마다, 출조지마다 모아 보여 줄게.</div>'}
    </main>${DiaryUI.nav('month', todayStr())}`;
  $('#back').onclick = () => goBack(`#/m/${now}`);
  if (!all.length) return;

  const draw = () => {
    app.querySelectorAll('.look-pick select').forEach(sel => {
      $('span', sel.parentElement).textContent = sel.selectedOptions[0].textContent;
    });
    const whole = lookTerm === 'all', keyOf = t => t.date.slice(0, whole ? 4 : 7);
    const keys = whole ? [...years].reverse()
      : lookTerm === '12' ? Lib.monthsTo(now, 12) : Lib.monthsTo(`${lookTerm}-12`, 12).filter(k => k <= now);
    const trips = all.filter(t => keys.includes(keyOf(t))), sum = Lib.monthSum(trips, lookSp);
    const what = lookSp || '조과', pct = (n, d) => (d ? `${Math.round(100 * n / d)}%` : '');
    const miss = s => (lookSp ? `잡은 날 ${s.days - s.skunkDays}일 (${pct(s.days - s.skunkDays, s.days)})` : `꽝 ${s.skunkDays}일 (${pct(s.skunkDays, s.days)})`);
    const cols = keys.map(k => ({ k, ...Lib.monthSum(trips.filter(t => keyOf(t) === k), lookSp) })), top = Math.max(1, ...cols.map(c => c.fish));
    const col = (c, i) => {
      const m = +c.k.slice(5), label = whole ? `${c.k}년` : `${c.k.slice(0, 4)}년 ${m}월`;
      const mark = c.fish ? `<b${c.fish >= 1000 ? ' class="long"' : ''}>${c.fish}</b><i${c.fish === top ? ' class="peak"' : ''} style="height:${Math.max(3, 112 * c.fish / top)}px"></i>` : c.days ? '<i class="none"></i>' : '';
      const year = !whole && (!i || m === 1) ? `<small>${c.k.slice(2, 4)}년</small>` : '';
      const body = `${mark}<span>${whole ? c.k : m}${year}</span>`;
      const say = `${label}, ${c.days ? `출조 ${c.days}일, ${what} ${c.fish}마리` : '출조 없음'}`;
      return whole ? `<button data-y="${c.k}" aria-label="${esc(say)}" title="${esc(say)}">${body}</button>` : `<a href="#/m/${c.k}" aria-label="${esc(say)}" title="${esc(say)}">${body}</a>`;
    };
    const spots = Lib.placeSums(trips, lookSp), best = Math.max(1, ...spots.map(s => s.fish));
    const list = lookSp ? trips.filter(t => speciesCount(t).some(([sp]) => sp === lookSp)) : trips;
    let last = '';
    const rows = list.slice(0, lookN).map(t => {
      const ym = t.date.slice(0, 7), head = ym === last ? '' : `<div class="sec-t">${+ym.slice(0, 4)}년 ${+ym.slice(5)}월</div>`;
      last = ym;
      return head + tripRow(t);
    }).join('');
    const result = lookSp ? sum.days - sum.skunkDays : sum.skunkDays;
    $('#look-b').innerHTML = `<div class="sea-pad look-sum" aria-live="polite">
      <h2>${esc(what)}</h2>
      <div><strong>${sum.fish}</strong>마리</div>
      <div class="look-days"><span>출조 <b>${sum.days}일</b></span><span>${lookSp ? '잡은 날' : '꽝'} <b>${result}일</b> ${pct(result, sum.days)}</span></div>
      </div>
      ${cols.length > 1 && trips.length ? `<section class="look-chart${whole ? ' by-year' : ''}" aria-label="${whole ? '연도' : '월'}별 ${esc(what)} 마릿수">
        <div class="look-scroll"><div class="look-bars" style="--columns:${cols.length}">${cols.map(col).join('')}</div></div>
        <p class="look-cap">${cols.some(c => c.days && !c.fish) ? '<span><i class="none"></i>조과 없는 출조</span>' : ''}<span>${whole ? '연도를 눌러 월별로 보기' : '월을 눌러 기록 보기'}</span></p></section>` : ''}
      ${!trips.length ? '<div class="empty">이 기간에는 출조 기록이 없어.</div>' : `
      <div class="sea-metrics" role="group" aria-label="기록 보기">
        <button data-pane="places" aria-controls="look-places">출조지별</button>
        <button data-pane="records" aria-controls="look-records">${lookSp ? '잡은 기록' : '출조 기록'} ${list.length}건</button>
      </div>
      <div class="sea-pad" id="look-places">${spots.map(s => {
        const at = s.name && s.trips.find(t => t.lat != null), tag = at ? 'a' : 'div';
        return `<${tag} class="sea-place${s.fish === best ? ' leading' : ''}"${at ? ` href="#/sp/${encodeURIComponent(placeId(at))}"` : ''}><div><span>${esc(s.name || '장소 없음')}<small>출조 ${s.days}일 · ${miss(s)}</small></span><span>${s.fish}<small>마리</small>${at ? ICON('right') : ''}</span></div>
          <div class="sea-track"><i style="width:${100 * s.fish / best}%"></i></div></${tag}>`;
      }).join('')}
      </div>
      <div id="look-records">
      ${rows || `<div class="empty">이 기간에는 ${lookSp ? `${esc(lookSp)} 기록` : '출조 기록'}이 없어.</div>`}
      ${list.length > lookN ? `<div class="actions sea-pad"><button class="btn" id="look-more">기록 더 보기 · ${list.length - lookN}건 남음</button></div>` : ''}</div>`}`;
    const panes = app.querySelectorAll('#look-b [data-pane]');
    const switchPane = key => {
      viewLook.pane = key;
      panes.forEach(b => {
        b.setAttribute('aria-pressed', b.dataset.pane === key);
        $('#look-' + b.dataset.pane).hidden = b.dataset.pane !== key;
      });
    };
    switchPane(viewLook.pane || 'places');
    panes.forEach(b => b.onclick = () => switchPane(b.dataset.pane));
    if ($('#look-more')) $('#look-more').onclick = () => { lookN += 30; draw(); };
    $('#look-b').querySelectorAll('[data-y]').forEach(b => b.onclick = () => { lookTerm = $('#look-term').value = b.dataset.y; lookN = 30; draw(); });
    $('#look-b').querySelectorAll('a').forEach(a => a.addEventListener('click', () => { lookY = scrollY; }));
  };
  $('#look-term').onchange = e => { lookTerm = e.target.value; lookN = 30; draw(); };
  $('#look-sp').onchange = e => { lookSp = e.target.value; lookN = 30; draw(); };
  draw();
  if (lookY) { const y = lookY; lookY = 0; requestAnimationFrame(() => scrollTo(0, y)); } // route()가 맨 위로 올린 다음 보던 자리로
}

// 달력 제목을 누르면 연·월을 바로 고른다. 점은 기록이 있는 달.
function pickMonth(ym, trips) {
  let y = +ym.slice(0, 4);
  const now = todayStr().slice(0, 7), has = new Set(trips.filter(t => t.date).map(t => t.date.slice(0, 7)));
  const el = DiaryUI.sheet('달 고르기', `<div class="look-y"><button data-y="-1" aria-label="이전 해">${ICON('left')}</button><b aria-live="polite"></b><button data-y="1" aria-label="다음 해">${ICON('right')}</button></div>
    <div class="sea-species look-m"></div>
    <small class="look-note">기록 있는 달</small><button data-ym="${now}">이번 달로 가기${ICON('right')}</button>`);
  const draw = () => {
    $('.look-y b', el).textContent = `${y}년`;
    $('.look-m', el).innerHTML = Array.from({ length: 12 }, (_, i) => {
      const k = `${y}-${pad2(i + 1)}`;
      return `<button data-ym="${k}" aria-pressed="${k === ym}"${k === now ? ' aria-current="date"' : ''} aria-label="${y}년 ${i + 1}월${has.has(k) ? ', 기록 있음' : ''}">${i + 1}월${has.has(k) ? '<i></i>' : ''}</button>`;
    }).join('');
  };
  el.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b?.dataset.y) { y += +b.dataset.y; draw(); } else if (b?.dataset.ym) { el.close(); location.replace(`#/m/${b.dataset.ym}`); }
  });
  draw();
}

// 지도에서 찍은 출조지(m:)의 자리를 확인하고 옮긴다. 이 자리 좌표를 그대로 쓴 기록은 같이 옮길 수 있다.
async function viewMove(rawId) {
  const id = decodeURIComponent(rawId), s = mySpots().find(x => x.id === id && id.startsWith('m:'));
  if (!s) { location.replace('#/sp'); return; }
  const same = t => t.lat === s.lat && t.lon === s.lon, twins = mySpots().filter(x => x.id !== id && same(x));
  const own = t => same(t) && (!twins.length || t.place === s.name) && (spotHere(t, undefined, id) || [])[0] === id; // own: 좌표가 같은 출조지가 둘이면 이름이 같은 기록만(다른 이름은 어느 쪽인지 몰라 그대로 둠)
  const mine = (await DB.all('trips')).filter(own);
  app.innerHTML = `<div class="mapview">
    ${bar('위치 확인·옮기기', `<button class="ib" id="back" aria-label="뒤로">${ICON('left')}</button>`)}
    <div class="mapwrap"><div class="map" id="map" aria-label="${esc(s.name)} 위치"></div></div>
    <div class="look-move"><b>${esc(s.name)}</b><p id="mv-tx" role="status">지도를 누르거나 핀을 끌어서 옮겨.</p>
      ${mine.length ? `<label class="toggle"><input type="checkbox" id="mv-t" checked>이 자리로 남긴 기록 ${mine.length}건도 같이 옮기기</label>` : ''}
      <div id="mv-warn"></div><button class="btn pri" id="mv-ok" disabled>이 위치로 저장</button></div></div>`;
  // 막힌 곳 0.5km 안 알림(기능저장_제약.md 5절 9, 시안 3차_claude 5a: [이 위치로 저장] 바로 위). 옛 app.js와 섞여 열려도 안 멈추게 있는지 봄
  const warn = (lat, lon) => { $('#mv-warn').innerHTML = typeof nearNote === 'function' ? nearNote(lat, lon) : ''; };
  warn(s.lat, s.lon);
  $('#back').onclick = () => goBack(`#/sp/${rawId}`);
  const map = baseMap($('#map')).setView([s.lat, s.lon], 15), pin = spotPin().setLatLng([s.lat, s.lon]).addTo(map);
  let to = null, saving = false;
  const put = raw => {
    if (saving) { pin.setLatLng([to.lat, to.lon]); return; } // 저장하는 사이 자리가 또 바뀌지 않게
    const p = raw.wrap(); // 지도를 한 바퀴 돌려도 경도는 -180~180
    to = { lat: +p.lat.toFixed(5), lon: +p.lng.toFixed(5) };
    pin.setLatLng(p); warn(to.lat, to.lon);
    const m = Lib.distKm(s, to) * 1000;
    $('#mv-tx').textContent = m >= 1 ? `처음 자리에서 ${m < 1000 ? `${Math.round(m)}m` : `${fmt(m / 1000)}km`} 옮겼어.` : '처음 자리 그대로야.';
    $('#mv-ok').disabled = m < 1; // 1m도 안 옮겼으면 저장할 게 없음(받아 둔 날씨를 지우지 않게)
  };
  map.on('click', e => put(e.latlng));
  pin.on('dragend', () => put(pin.getLatLng()));
  $('#mv-ok').onclick = async () => {
    $('#mv-ok').disabled = true;
    saving = true;
    const moved = [], at = p => mySpots().some(x => x.id === id && x.lat === p.lat && x.lon === p.lon);
    const put = ll => setSpots(mySpots().map(x => (x.id === id ? { ...x, lat: ll.lat, lon: ll.lon } : x)));
    try {
      if (!at(s)) throw new Error('그사이 다른 화면에서 지우거나 옮긴 출조지야');
      const withRecs = !mine.length || $('#mv-t').checked, dr = getDraft();
      const dt = dr && { ...dr.t, place: String(dr.t.place || '').trim() }, n = dt && same(dt) && spotHere(dt); // 저장할 때처럼 앞뒤 빈칸을 떼고 봄
      const drHere = withRecs && n && (own(dt) || mine.some(t => t.id === dr.key) && n[1] !== dt.place); // 출조지를 옮기기 전에 가림. 초안에서 장소를 좌표가 같은 다른 곳(공공 포인트 포함)으로 바꿨으면 안 따라감
      put(to); // 출조지 먼저: 여기서 실패하면 기록은 그대로, 기록 쪽이 실패하면 출조지를 되돌림
      if (mine.length && withRecs) await DB.tx(['trips'], st => {
        for (const { id: tid } of mine) {
          const g = st('trips').get(tid);
          g.onsuccess = () => {
            const t = g.result;
            if (!t || !same(t)) return; // 그사이 지웠거나 자리를 고친 기록은 둠
            const wasKey = condKey(t);
            Object.assign(t, to);
            if (condKey(t) !== wasKey) delete t.cond; // 날씨 칸(약 100m)이나 조석 지점이 달라질 때만 새 자리 값으로 다시 받음
            const st0 = t.tideK && Lib.nearest(Lib.TIDE_STN, t.lat, t.lon);
            if (st0 && t.tideK.key === `${t.date}|${st0.row[0]}`) t.tideK.dist = st0.dist; else delete t.tideK;
            const fp = t.fish && t.date >= todayStr() && Lib.nearest(Lib.FISH_PTS.filter(p => p[0] === t.fish.gubun), t.lat, t.lon);
            if (fp && !(fp.dist <= 40 && fp.row[1] === t.fish.point)) delete t.fish; // 오늘·예정은 예보지점이 달라질 때만 새로 받음(기준은 ensureKhoa와 같음)
            else if (t.fish) { // 지난 예보는 다시 못 받아서 남기고 거리만 고침
              const pt = Lib.FISH_PTS.find(p => p[0] === t.fish.gubun && p[1] === t.fish.point);
              if (pt) t.fish.dist = Lib.nearest([pt], t.lat, t.lon).dist;
            }
            st('trips').put(t); moved.push(t);
          };
        }
      }).catch(err => { if (at(to)) put(s); throw err; });
      if (drHere) try { // 쓰던 기록에 든 옛 자리도 같이: 이어 쓰면 기록이 되돌아가던 것
        const d = getDraft();
        if (d && d.key === dr.key && same(d.t)) localStorage.setItem(DRAFT, JSON.stringify({ ...d, t: { ...d.t, ...to } }));
      } catch { /* 저장 공간이 없으면 초안만 옛 자리로 남음 */ }
      toast(`위치를 옮겼어.${moved.length ? ` 기록 ${moved.length}건도 같이 옮겼어.` : ''}`);
      goBack(`#/sp/${rawId}`);
    } catch (err) { toast('못 옮겼어: ' + (err && err.message || err)); saving = false; if ($('#mv-ok')) $('#mv-ok').disabled = false; return; }
    for (const t of moved) try { await ensureKhoa(t); await ensureCond(t); } catch { /* 못 받은 건 기록을 열 때 다시 받음 */ }
  };
}
