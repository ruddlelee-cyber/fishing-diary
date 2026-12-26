'use strict';
// 홈 · 출조지 비교 · 색상 선택. 저장과 예보는 app.js의 공용 함수를 사용한다.
const DiaryUI = (() => {
// 홈·비교에 쓰는 즐겨찾기: 막힌 곳을 뺀 것(app.js pickSpots). 옛 app.js와 섞여 열려도 멈추지 않게 있는지 보고 부름(기능저장_제약.md 4절)
const favs=()=>typeof pickSpots==='function'?pickSpots():starred();
const tones=[
 ['배경',[['심해','#0b191f'],['네이비','#101932'],['차콜','#1c1e22'],['포레스트','#10251e'],['플럼','#241932'],['모카','#281e1c']]],
 ['버튼',[['살구','#ffac73'],['코랄','#ff8f91'],['레몬','#ffd865'],['민트','#68e0bc'],['하늘','#81c2ff'],['라일락','#c2a5ff']]],
 ['그래프·선택',[['민트','#8bdac9'],['블루','#83bdff'],['라벤더','#c4a8ff'],['로즈','#ff9db7'],['오렌지','#ffb879'],['라임','#c2e78a']]]
]

  const symbols = {
    home:'M3 10 12 3l9 7v11h-6v-7H9v7H3Z', compare:'M3 20V9h4v11zm7 0V3h4v17zm7 0V8h4v12z',
    month:'M4 3h16v18H4ZM8 8h8M8 12h8M8 16h4', down:'m6 9 6 6 6-6',
    wind:'M3 8h10a3 3 0 1 0-3-3M2 12h17a3 3 0 1 1-3 3M3 16h6a3 3 0 1 1-3 3',
    wave:'M2 7q2 3 5 0t5 0 5 0 5 0M2 12q2 3 5 0t5 0 5 0 5 0M2 17q2 3 5 0t5 0 5 0 5 0',
    temp:'M10 14V5a2.5 2.5 0 1 1 5 0v9a4.5 4.5 0 1 1-5 0ZM12.5 11v7',
    cal:'M3 5h18v16H3ZM7 3v4m10-4v4M3 10h18', tick:'m5 12 4 4 10-10',
  };
  const icon = k => symbols[k] ? `<svg class="ico" aria-hidden="true" viewBox="0 0 24 24"><path d="${symbols[k]}"/></svg>` : ICON(k);
  const root = document.documentElement;
  const colors = () => {
    const prefs = Settings.get().colors;
    return tones.map(([,set],i) => Number.isInteger(prefs?.[i]) && set[prefs[i]] ? prefs[i] : 0);
  };
  function applyColors(picks = colors()) {
    const dark = root.dataset.theme === 'dark';
    const values = tones.map(([,set],i) => set[picks[i]][1]);
    ['--night','--action','--signal'].forEach((v,i) => root.style.setProperty(v,values[i]));
    $('meta[name=theme-color]').content = dark ? values[0] : '#0f3b4c';
  }
  let dialog;
  function closeSheet(){
    if(dialog) dialog.close();
  }
  function sheet(title,html,onClose){
    closeSheet();
    const el = document.createElement('dialog');
    el.className='diary-sheet';
    el.setAttribute('aria-label',title);
    el.innerHTML=`<header><h2>${esc(title)}</h2><button type="button" aria-label="닫기">${icon('x')}</button></header>${html}`;
    document.body.append(el);
    dialog=el;
    $('header button',el).onclick=()=>el.close();
    el.addEventListener('close',()=>{if(dialog===el) dialog=null;el.remove()},{once:true});
    if(onClose)el.addEventListener('close',onClose,{once:true});
    el.showModal();
    return el;
  }
  function colorSheet(){
    let next=colors(), saved=false;
    const wasLight=root.dataset.theme==='light';
    const el=sheet('화면 색상',`<div class="tone-box">${wasLight?'<p>적용하면 다크 모드로 바뀌어.</p>':''}
      ${tones.map(([name,set],i)=>`<section role="group" aria-label="${name}"><div>${name}<output></output></div>
        <div class="tone-list">${set.map(([title,color],j)=>`<button data-g="${i}" data-n="${j}" aria-label="${name} ${title}" title="${title}"><span style="background:${color}">${icon('tick')}</span></button>`).join('')}</div></section>`).join('')}
      <div class="tone-bottom"><button class="btn">기본 색상</button><button class="btn pri">적용하기</button></div><p role="status"></p></div>`,()=>{if(!saved)applyTheme()});
    function preview(){
      root.dataset.theme='dark';
      applyColors(next);
      el.querySelectorAll('output').forEach((o,i)=>o.textContent=tones[i][1][next[i]][0]);
      el.querySelectorAll('[data-g]').forEach(b=>b.setAttribute('aria-pressed',next[b.dataset.g]===+b.dataset.n));
    }
    el.querySelectorAll('[data-g]').forEach(b=>b.onclick=()=>{next[b.dataset.g]=+b.dataset.n;preview()});
    $('.tone-bottom button',el).onclick=()=>{next=[0,0,0];preview()};
    $('.tone-bottom .pri',el).onclick=()=>{
      try { Settings.set({colors:next,theme:'dark'}); }
      catch { $('[role=status]',el).textContent='색상을 저장할 공간이 부족해.';return; }
      saved=true;el.close();
      app.querySelectorAll('[data-th]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.th==='dark'));
    };
    preview();
  }
  document.addEventListener('click',e=>{if(e.target.closest('[data-diary-colors]'))colorSheet()});
  let homeDate, recentId, metric='wind', species='', originalOrder=false;
  const validDay = date => date && date>=todayStr() && date<=addDays(todayStr(),6);
  const spotLink = s => '#/sp/'+encodeURIComponent(s.id);
  const editLink = (date,s) => s ? `#/new/sp/${encodeURIComponent(s.id)}${date===todayStr()?'':'/'+date}` : `#/new/${date}`;
  function nav(current,date,s){
    const items=[['home','#/','홈'],['compare','#/sp','비교'],['month','#/m/'+date.slice(0,7),'내 기록']];
    return `<nav class="sea-nav" aria-label="주 메뉴">${items.map(([k,url,label])=>`<a href="${url}" ${current===k?'aria-current="page"':''}>${icon(k)}${label}</a>`).join('')}
      ${current==='compare' && favs().length?`<button data-write>${icon('plus')}${date>todayStr()?'예정':'기록'}</button>`:
      `<a class="sea-write" href="${current==='month'||(!s&&date===todayStr())?'#/new':editLink(date,s)}">${icon('plus')}${date>todayStr()?'예정':'기록'}</a>`}</nav>`;
  }
  // 동명 포인트가 여럿이면 좌표로 대상을 확정한 경우에만 빠른 추가를 허용한다.
  function resolveSite(t,list){
    const candidates=list.filter(s=>s.name===t.place);
    if(!Number.isFinite(t.lat)||!Number.isFinite(t.lon))return candidates.length===1?candidates[0]:null;
    const sorted=candidates.map(s=>({s,km:Lib.distKm(t,s)})).sort((a,b)=>a.km-b.km);
    if(!sorted.length||sorted[0].km>0.5)return null;
    if(sorted.length>1&&sorted[1].km-sorted[0].km<0.001)return null;
    return sorted[0].s;
  }
  function spotLabel(s,list){
    const suffix=list.filter(x=>x.name===s.name).length>1?` · ${s.lat.toFixed(4)}, ${s.lon.toFixed(4)}`:'';
    return esc(s.name+suffix);
  }
  function remember(t){
    recentId=t.id;
    homeDate=t.date;
    const hit=resolveSite(t,favs());
    if(hit)try{ Settings.set({homeSpotId:hit.id}) }catch{}
  }
  function select(s,date){
    try{
      if(!starred().some(x=>x.id===s.id))toggleStar(s.id,s);
      Settings.set({homeSpotId:s.id});
    }catch{toast('출조지를 저장하지 못했어.');return}
    homeDate=date;closeSheet();
    if(!location.hash||location.hash==='#/')home();else location.hash='#/';
  }
  function chooseSite(date,writing=false){
    const list=favs();
    const el=sheet(writing?'기록할 출조지':'홈 출조지',list.map((s,i)=>writing?
      `<a href="${editLink(date,s)}">${spotLabel(s,list)}${icon('right')}</a>`:
      `<button data-index="${i}">${spotLabel(s,list)}${icon('right')}</button>`).join('')+
      (writing?`<a href="${editLink(date)}">다른 장소에서 기록${icon('right')}</a>`:`<a href="#/sp/add">${icon('plus')}출조지 추가·관리</a>`));
    el.querySelectorAll('[data-index]').forEach(b=>b.onclick=()=>select(list[b.dataset.index],date));
  }
  const dayTitle = d=>`${md(d)} (${wdOf(d)})`;
  function week(date){
    return `<div class="sea-week" role="group" aria-label="7일 예보">${Array.from({length:7},(_,i)=>{
      const d=addDays(todayStr(),i);
      return `<button data-date="${d}" aria-label="${dayTitle(d)}" aria-pressed="${date===d}"><span>${i?wdOf(d):'오늘'}</span>${+d.slice(8)}</button>`
    }).join('')}</div>`;
  }
  function dateSheet(date,fn){
    const el=sheet('출조 날짜',week(date)+`<a href="#/m/${date.slice(0,7)}">${icon('cal')}달력에서 다른 날짜 보기</a>`);
    el.querySelectorAll('[data-date]').forEach(b=>b.onclick=()=>{el.close();fn(b.dataset.date)});
  }
  function best(i,filter=''){
    const value=Lib.bestFish((i.fd?.sp||[]).filter(x=>!filter||x.name===filter));
    if(!value?.v)return null;
    const {am,pm,name}=value.s;
    return {v:value.v,name,text:Lib.fishLevel(am)>=Lib.fishLevel(pm)?am:pm};
  }
  // 장식용 수심선. 실제 지형이나 항로는 출조 지도와 구분한다.
  const contours=`<svg class="sea-coast" viewBox="0 0 320 150" aria-hidden="true">
    ${Array.from({length:20},(_,i)=>`<path transform="translate(${-i*9} ${i*2})" d="M320 -40C263 26 308 34 256 57S258 105 202 113S164 160 114 166"/>`).join('')}</svg>`;
  function water(levels,h){
    const vals=levels.filter(Number.isFinite);
    if(vals.length<3)return '';
    const min=Math.min(...vals),range=Math.max(.01,Math.max(...vals)-min);
    const x=i=>6+13.75*i, y=v=>65-(v-min)*54/range;
    let curves='',i=0;
    while(i<levels.length){
      if(!Number.isFinite(levels[i])){i++;continue}
      const start=i;
      let line=`M${x(i)} ${y(levels[i])}`;
      while(Number.isFinite(levels[i+1])){
        const a=y(levels[i]),b=y(levels[i+1]),l=Number.isFinite(levels[i-1])?y(levels[i-1]):a,r=Number.isFinite(levels[i+2])?y(levels[i+2]):b;
        line+=`C${x(i+.333)} ${a+(b-l)/6} ${x(i+.667)} ${b-(r-a)/6} ${x(i+1)} ${b}`;i++;
      }
      if(i>start)curves+=`<path d="${line}V74H${x(start)}Z" fill="url(#seaFade)"/><path d="${line}" stroke="var(--mint)" stroke-width="1.8" fill="none"/>`;
      i++;
    }
    const k=Math.floor(h),now=h!=null&&Number.isFinite(levels[k])&&Number.isFinite(levels[k+1]);
    const at=now?y(levels[k]+(h-k)*(levels[k+1]-levels[k])):0;
    return `<svg viewBox="0 0 342 96" class="sea-graph" role="img" aria-label="시간별 모델 조위 곡선">
      <defs><linearGradient id="seaFade" x2="0" y2="1"><stop stop-color="var(--mint)" stop-opacity=".25"/><stop offset="1" stop-color="var(--mint)" stop-opacity="0"/></linearGradient></defs>
      ${[6,12,18].map(i=>`<path d="M${x(i)} 6V73" stroke="var(--line-2)" stroke-dasharray="2 4"/>`).join('')}${curves}
      ${[0,6,12,18,24].map(i=>`<text x="${Math.max(9,Math.min(333,x(i)))}" y="91" text-anchor="middle" font-size="13" fill="var(--low)">${pad2(i)}</text>`).join('')}
      ${now?`<path d="M${x(h)} 4V73" stroke="var(--solid)" stroke-dasharray="3 3"/><circle cx="${x(h)}" cy="${at}" r="10" fill="var(--solid)" opacity=".25"/><circle cx="${x(h)}" cy="${at}" r="5" fill="var(--solid)" stroke="var(--base)"/>`:''}</svg>`;
  }
  const source=()=>`<details class="sea-source"><summary>예보 출처와 기준</summary>조위 곡선·바람·파고·수온은 ${SRC_OM}이야. 물때는 서해 7물때식이야. 만조·간조 시각은 국립해양조사원 예보가 없으면 모델 근삿값을 써. 입질은 주변 갯바위 예보의 오전·오후 중 높은 값이야. 국립해양조사원 자료: ${SRC_TIDE}, ${SRC_FISH}.</details>`;
  function forecast(i){
    const today=i.date===todayStr(),h=today?Lib.toHour(nowHM()):null;
    const next=i.ex.filter(e=>Number.isFinite(e.hour)&&e.hour>=(h??0)).sort((a,b)=>a.hour-b.hour)[0];
    const minutes=next?Math.round((next.hour-h)*60):0;
    const r=Lib.dayRange(i.day),hour=Math.floor(h??0);
    const dir=today&&i.day.wind_direction_10m?.[hour]!=null?Lib.windDir(i.day.wind_direction_10m[hour])+'풍':null;
    const data=today?[[dir||'바람',i.day.wind_speed_10m?.[hour]],['파고',i.day.wave_height?.[hour]],['수온',i.day.sea_surface_temperature?.[hour]]]:
      [['최대 풍속',r.wind?.[1]],['최대 파고',r.wave?.[1]],['평균 수온',r.sst]];
    const b=best(i), url=spotLink(i.s);
    return `<a href="${url}" class="sea-tide">
      ${next?`<div><div><small>${today?'다음':'첫'} ${next.type==='high'?'만조':'간조'}${i.model?' · 모델':''}</small><strong>${Lib.hhmm(next.hour)}</strong></div><span>${today?(minutes?`${minutes>=60?Math.floor(minutes/60)+'시간 ':''}${minutes%60?minutes%60+'분 ':''}후`:'지금'):'시간별 예보'}${icon('right')}</span></div>`:
        `<div class="sea-no">${i.ex.length?'오늘 물때가 모두 지났어.':'물때 예보가 없어.'}${icon('right')}</div>`}
      ${water(i.day.sea_level_height_msl||[],h)}
      <div class="sea-values">${data.map(([label,v],n)=>`<div><small>${icon(['wind','wave','temp'][n])}${esc(label)}</small>${fmt(v)}<small>${['m/s','m','°C'][n]}</small></div>`).join('')}</div></a>
      <a class="sea-bite" href="${i.key?url:'#/s/key'}">${b?`<span>${esc(b.name)} 입질　<em>${esc(b.text)}</em></span><span>${esc(i.fp.row[1])} 갯바위 · ${fmt(i.fp.dist,1)} km ${icon('right')}</span>`:`<span>입질 예보</span><span>${i.key?'자료 없음':'인증키 설정'} ${icon('right')}</span>`}</a>
      ${!next&&!data.some(x=>x[1]!=null)?'<button class="sea-retry">예보 다시 받기</button>':''}`;
  }
  function homeLog(s,date,trips){
    const box=$('#diary-log');
    if(!box)return;
    const places=starred();
    const matches=trips.filter(t=>t.date===date&&(!s||resolveSite(t,places)?.id===s.id)).sort((a,b)=>(b.start||'').localeCompare(a.start||''));
    const unresolved=s&&trips.some(t=>t.date===date&&t.place===s.name&&!resolveSite(t,places));
    const t=matches.find(t=>t.id===recentId)||matches[0],c=t&&!t.skunk?t.catches:[],species=c?.at(-1)?.species;
    const result=t?(isPlan(t)?'출조 예정':!c.length?'꽝':(new Set(c.map(f=>f.species)).size===1&&species?esc(species):'총')+' '+c.length+'마리'):'';
    const multi=matches.length>1;
    const heading=date===todayStr()?'오늘 기록':'출조 예정';
    const full=!s&&date===todayStr()?'#/new':editLink(date,s);
    box.innerHTML=`<a class="sea-loglink" href="${t?'#/e/'+t.id:full}"><div><small>${heading}${multi?' · '+matches.length+'건':''}</small>
      <strong>${t?(!s?esc(t.place)+' · ':'')+result:date===todayStr()?'첫 조과를 남겨 봐':'출조 계획 세우기'}</strong></div>${icon('right')}</a>
      ${multi||unresolved?`<a class="sea-all" href="#/d/${date}">이날 기록 모두 보기 ${icon('right')}</a>`:''}
      ${date===todayStr()&&s?`<div class="sea-fast">${species?`<button class="btn pri" data-quick>${icon('plus')}<span>${esc(species)} 한 마리 추가</span></button>`:''}<button class="btn ${species?'':'pri'}" data-other>${species?'다른 어종':'어종 선택 후 한 마리 추가'}${icon('down')}</button></div>`:
        `<a class="btn pri" href="${full}">${icon('plus')}${date===todayStr()?'새 출조 기록':'새 출조 예정'}</a>`}`;
    const choose=sp=>{
      if(!multi){quick(s,t,sp,date,box);return}
      const el=sheet('어느 기록에 추가할까?',matches.map((v,n)=>`<button data-n="${n}">${n+1}. ${esc(tspan(v)||'시간 미입력')} · ${resTx(v)}${icon('right')}</button>`).join(''));
      el.querySelectorAll('[data-n]').forEach(b=>b.onclick=()=>{el.close();quick(s,matches[b.dataset.n],sp,date,box)});
    };
    if($('[data-quick]',box))$('[data-quick]',box).onclick=()=>choose(species);
    if($('[data-other]',box))$('[data-other]',box).onclick=()=>{
      const list=[...new Set([...trips.flatMap(v=>v.catches.map(f=>f.species)),...SPECIES,'노래미'].filter(Boolean))];
      const el=sheet('한 마리 추가','<form><input class="in" maxlength="40" placeholder="어종 검색 또는 직접 입력" aria-label="어종"><div class="sea-species"></div></form>');
      const input=$('input',el);
      const draw=()=>{
        const q=input.value.trim(), opts=list.filter(v=>v.includes(q));
        if(q&&!opts.includes(q))opts.unshift(q);
        $('.sea-species',el).innerHTML=opts.map(v=>`<button type="button">${esc(v)}</button>`).join('');
      };
      const pick=v=>{if(v){el.close();choose(v)}};
      input.oninput=draw;draw();
      $('.sea-species',el).onclick=e=>{if(e.target.closest('button'))pick(e.target.closest('button').textContent)};
      $('form',el).onsubmit=e=>{e.preventDefault();pick(input.value.trim())};
    };
  }
  // 저장할 때와 되돌릴 때 모두 같은 트랜잭션에서 최신 상태를 대조한다.
  async function swap(before,after){
    const id=(after||before).id;
    return DB.tx(['trips'],(store,done)=>{
      const trips=store('trips'),req=trips.get(id);
      req.onsuccess=()=>{
        // 백그라운드에서 갱신된 예보는 유지한다. 조과·메모·사진 등 사용자 변경은 덮지 않는다.
        const content=t=>{
          if(!t)return undefined;
          const {cond,fish,tideK,...rest}=t;
          return JSON.stringify(rest);
        };
        const current=req.result;
        if(content(current)!==content(before))return;
        if(after){
          const next={...after};
          for(const k of ['cond','fish','tideK'])if(current?.[k])next[k]=current[k];
          trips.put(next);
        }else trips.delete(id);
        done(true);
      };
    });
  }
  async function quick(s,before,name,date,box){
    if(!box.isConnected||box.getAttribute('aria-busy')==='true')return;
    if(date!==todayStr()){homeDate=null;home();toast('날짜가 바뀌었어. 오늘 기록을 확인해 줘.');return}
    if(before&&getDraft()?.key===before.id){
      location.hash='#/e/'+before.id;toast('쓰던 초안이 있어. 이어서 기록해 줘.');return
    }
    box.setAttribute('aria-busy','true');
    const t=before?structuredClone(before):{id:newId(),date,start:nowHM(),end:'',place:s.name,lat:s.lat,lon:s.lon,rig:[],memo:'',photoIds:[],catches:[]};
    t.skunk=false;t.catches.push({time:nowHM(),species:name,size:'',released:false});
    const refresh=async()=>{const all=await DB.all('trips');if(box.isConnected)homeLog(s,date,all)};
    try{
      if(!await swap(before,t)){await refresh();toast('기록이 바뀌었어. 확인 후 다시 추가해 줘.');return}
      recentId=t.id;
      // 기존 상세와 동일한 당일 예보 저장 경로. DB.patch가 취소로 지운 기록을 되살리지 않는다.
      Promise.allSettled([ensureKhoa(structuredClone(t)),ensureCond(structuredClone(t))]);
      await refresh();
      if(!box.isConnected)return;
      document.querySelector('.sea-undo')?.remove();
      const note=document.createElement('div');
      note.className='sea-undo';note.setAttribute('role','status');
      note.innerHTML=`<span>${esc(name)} 한 마리 추가했어.</span><button>실행 취소</button>`;
      box.append(note);
      const timer=setTimeout(()=>note.remove(),7500);
      $('button',note).onclick=async()=>{
        clearTimeout(timer);note.remove();
        try{
          if(!await swap(t,before))toast('그사이 기록이 바뀌어 취소하지 않았어.');
          else toast('추가한 한 마리를 취소했어.');
          await refresh();
        }catch{toast('취소하지 못했어. 기록을 확인해 줘.')}
      };
    }catch{toast('저장 상태를 확인하지 못했어. 내 기록을 확인해 줘.')}
    finally{box.ariaBusy='false'}
  }
  let refreshTimer;
  async function home(){
    clearTimeout(refreshTimer);
    const today=todayStr(),date=validDay(homeDate)?homeDate:today;
    const list=favs(),s=list.find(x=>x.id===Settings.get().homeSpotId)||list[0];
    const gone=typeof pickSpots==='function'&&!list.some(x=>x.id===Settings.get().homeSpotId)&&starred().find(x=>x.id===Settings.get().homeSpotId); // 홈에 두던 곳이 막힌 곳(문구초안 1절 33행)
    spDate=date;
    app.innerHTML=`<main class="sea-screen">
      <header class="sea-head">${contours}
        <div class="sea-title"><button id="diary-site"><span>${esc(s?.name||'출조지 고르기')}</span>${icon('down')}</button>
        <button aria-label="화면 색상 선택" data-diary-colors><span class="three-dots"></span></button></div>
        <button id="diary-date">${dayTitle(date)}　·　${Lib.mulddae(date)} ${icon('down')}</button>
        <a href="#/map" class="sea-flag" aria-label="출조 지도">지도</a>
      </header>${gone?`<p class="top-note">홈에 두던 ${esc(gone.name)}${jo(gone.name,'은','는')} 막혔거나 확인이 필요한 곳이라 홈에서 뺐어. 즐겨찾기에는 그대로 있어.</p>`:''}${s&&typeof nearNote==='function'?nearNote(s.lat,s.lon):''}
      <div class="sea-pad">
      ${s?'<section id="diary-sea" aria-live="polite"><p class="sea-placeholder">물때와 날씨를 불러오는 중…</p></section>':`<section class="sea-start"><h2>어디로 출조할까?</h2><p>자주 가는 곳에 별표를 눌러 두면<br>이곳에서 물때와 날씨를 볼 수 있어.</p><a href="#/sp/add">출조지 찾기 ${icon('right')}</a></section>`}
      <section id="diary-log"></section>
      <footer class="sea-foot"><a href="#/s">${icon('gear')}설정</a>${s?source():''}</footer></div></main>
      ${nav('home',date,s)}`;
    const log=$('#diary-log'),sea=$('#diary-sea');
    $('#diary-site').onclick=()=>list.length?chooseSite(date):location.hash='#/sp/add';
    $('#diary-date').onclick=()=>dateSheet(date,d=>{homeDate=d;home()});
    const loadWeather=async()=>{
      const hourAtLoad=new Date().getHours(),info=await spotDay(s,date);
      if(!sea.isConnected)return;
      const update=()=>{
        if(!sea.isConnected)return;
        if(today!==todayStr()||new Date().getHours()!==hourAtLoad){home();return}
        const link=()=>[...sea.querySelectorAll('a,button')],at=link().indexOf(document.activeElement);
        sea.innerHTML=forecast(info);
        link()[at]?.focus({preventScroll:true}); // 1분마다 다시 그려도 키보드·화면 읽기 자리는 그대로
        const retry=$('.sea-retry',sea);
        if(retry)retry.onclick=()=>{clearTimeout(refreshTimer);wxP.delete(`${s.lat.toFixed(3)},${s.lon.toFixed(3)}`);clearKhoa();home()};
        refreshTimer=setTimeout(update,60000);
      };
      update();
    };
    if(s)loadWeather().catch(()=>{if(sea.isConnected)sea.innerHTML=`<a class="sea-no" href="${spotLink(s)}">예보를 불러올 수 없어. 출조지 보기 ${icon('right')}</a>`});
    const all=await DB.all('trips');
    if(log.isConnected)homeLog(s,date,all);
  }
  async function compare(){
    const today=todayStr();
    const date=spDate=validDay(spDate)?spDate:today;
    const list=favs();
    const hasKey=!!Settings.get().khoaKey;
    if(!hasKey && metric==='fish'){metric='wind';originalOrder=false}
    const labels={wind:['바람','최대 풍속 낮은 순','m/s'],wave:['파고','최대 파고 낮은 순','m'],temp:['수온','평균 수온 높은 순','°C'],fish:['입질','입질 좋은 순','']};
    app.innerHTML=`<main class="sea-screen">
      ${bar('출조지 비교',`<a class="ib" href="#/" aria-label="홈">${icon('left')}</a>`,`<a class="ib" href="#/sp/add" aria-label="출조지 추가">${icon('plus')}</a>`)}
      <div class="sea-pad">
      <button id="diary-date">${icon('cal')}${dayTitle(date)} ${icon('down')}</button>
      ${week(date)}
      ${typeof pickSpots==='function'&&starred().length>list.length?`<p class="kept-note">즐겨찾기 중 막혔거나 확인이 필요한 ${starred().length-list.length}곳은 비교에서 뺐어. 저장한 건 그대로야. <a href="#/sp/add">즐겨찾기 보기</a></p>`:''}
      ${list.length?`<div class="sea-metrics">${Object.entries(labels).filter(([k])=>hasKey||k!=='fish').map(([k,v])=>`<button data-metric="${k}">${v[0]}</button>`).join('')}</div>
        <div id="diary-order"></div><section id="sp-list" aria-live="polite"></section><p class="note" style="padding-inline:0">낚시가 허용됐거나 안전한 곳이라는 뜻이 아니야. ${SAFE_FC} <a href="#/info">전체 안내</a></p>${source()}`:
        `<section class="sea-start"><h2>비교할 출조지를 골라 줘.</h2><p>별표로 저장한 장소를 날짜별로 비교할 수 있어.</p><a href="#/sp/add">출조지 고르기 ${icon('right')}</a></section>`}
      </div></main>${nav('compare',date)}`;
    const change=d=>{spDate=d;compare()};
    $('#diary-date').onclick=()=>dateSheet(date,change);
    app.querySelectorAll('.sea-week button').forEach(b=>b.onclick=()=>change(b.dataset.date));
    if(!list.length)return;
    $('[data-write]').onclick=()=>chooseSite(date,true);
    const box=$('#sp-list'), order=$('#diary-order');
    const info=new Map();
    function draw(){
      if(!box.isConnected)return;
      app.querySelectorAll('[data-metric]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.metric===metric));
      const names=[...new Set([...info.values()].flatMap(i=>(i.fd?.sp||[]).map(k=>k.name)))];
      if(species&&!names.includes(species))names.unshift(species);
      order.innerHTML=`<button aria-label="정렬 변경">${originalOrder?'고른 순':labels[metric][1]} ${icon('down')}</button>`+
        (metric==='fish'&&names.length?`<select aria-label="비교 어종"><option value="">전체 어종</option>${names.map(n=>`<option ${species===n?'selected':''}>${esc(n)}</option>`).join('')}</select>`:'');
      $('button',order).onclick=()=>{originalOrder=!originalOrder;draw()};
      if($('select',order))$('select',order).onchange=e=>{species=e.target.value;draw()};
      const rows=list.map(s=>{
        const i=info.get(s.id),r=i?Lib.dayRange(i.day):{},b=i&&best(i,species);
        const v={wind:r.wind?.[1],wave:r.wave?.[1],temp:r.sst,fish:b?.v};
        return {s,i,b,v,n:v[metric]};
      });
      // 종합 1등(순위 합)은 모든 곳 자료를 받은 뒤에만 붙여 ✓가 오락가락하지 않게
      const all=info.size===list.length?Lib.overallTop(rows.map(x=>[x.v.wind,x.v.wave,x.v.temp,x.v.fish])):{top:[],used:[]};
      const top=new Set(all.top.map(j=>rows[j].s.id)),topLabel=`${all.used.map(k=>['바람','파고','수온','입질'][k]).join('·')} 종합 1등`;
      if(!originalOrder)rows.sort((a,b)=>a.n==null?+(b.n!=null):b.n==null?-1:(a.n-b.n)*(['temp','fish'].includes(metric)?-1:1));
      const min=Math.min(0,...rows.map(x=>x.n??0)),max=metric==='fish'?5:Math.max(1,...rows.map(x=>x.n??0));
      const first=rows.find(x=>x.n!=null)?.n;
      box.innerHTML=(!hasKey?'<a class="sea-key" href="#/s/key">입질 예보는 인증키가 필요해. <span>설정 열기</span></a>':'')+rows.map(({s,i,b,n})=>{
        const value=n==null?(i?'자료 없음':'조회 중'):metric==='fish'?`${esc(b.name)} ${esc(b.text)}`:`${fmt(n).replace(/\.0$/,'')}<small>${labels[metric][2]}</small>`;
        const pct=n==null?0:100*(n-min)/(max-min);
        return `<a class="sea-place${n!=null&&!originalOrder&&n===first?' leading':''}" href="${spotLink(s)}">
          <div><span>${spotLabel(s,list)}${top.has(s.id)?`<em aria-label="${topLabel}"> ✓</em>`:''}</span>
          <span class="${n==null||metric==='fish'?'word':''}">${value}${icon('right')}</span></div>
          ${typeof nearNote==='function'?nearNote(s.lat,s.lon,{compact:true}):''}${''/* 막힌 곳 0.5km 안이면 이름 아래 짧은 글(5절 14 표: 어느 값을 골라도, 줄이 링크라 [이유 보기] 없음, 순위는 그대로) */}
          ${metric==='fish'&&i?.fp&&b?`<small>${esc(i.fp.row[1])} 갯바위 · ${fmt(i.fp.dist)} km</small>`:''}
          <div class="sea-track"><i style="width:${pct}%"></i></div></a>`;
      }).join('')+(top.size?`<p class="note" style="padding-inline:0">✓ ${topLabel}</p>`:'');
    }
    app.querySelectorAll('[data-metric]').forEach(b=>b.onclick=()=>{metric=b.dataset.metric;originalOrder=false;draw()});
    draw();
    await Promise.all(list.map(async s=>{
      let result;
      try{result=await spotDay(s,date)}catch{result={day:{}}}
      info.set(s.id,result);
      if(info.size===list.length || info.size===1)draw();
    }));
  }
  return {home,compare,nav,sheet,contours,remember,select,closeSheet,applyColors,resolveSite};
})();

