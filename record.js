'use strict';

// 한 마리 단위 배열은 저장 순서대로 유지하고, 화면에서만 어종별로 묶는다.
window.DiaryRecord = function (form, species, initial, today, changed) {
  const find = s => form.querySelector(s);
  const value = name => find('#' + name).value;
  const button = (label, cls = '') => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = cls;
    el.innerHTML = label;
    return el;
  };
  const icons = {
    hours: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
    gear: '<circle cx="15" cy="4.5" r="2.5"/><path d="M15 7v9a6 6 0 0 1-12 0v-4l4 4"/>',
    note: '<path d="M5 3h14v18H5ZM9 8h6M9 12h6M9 16h3"/>',
    minus: '<path d="M5 12h14"/>', down: '<path d="m6 9 6 6 6-6"/>'
  };
  const icon = k => icons[k] ? `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${icons[k]}</svg>` : ICON(k);
  const box = find('#catch-f'), zero = find('#skunk');
  const entries = initial.map(({open, ...c}) => c);
  const expanded = new Set();
  const quickNames = [...new Set(species.slice(0,5))];
  let showQuick = !entries.length, editor = null;
  // 적용 전이라도 이탈하는 순간 편집 중인 크기·시각·방생을 같은 초안에 보존한다.
  function forDraft() {
    const snapshot = entries.map(c => ({...c}));
    if (editor?.dlg.open && editor.dirty) snapshot[editor.index] = editor.read();
    return snapshot;
  }
  const isPlanDay = () => value('date') > today;
  const rows = {}, fields = {};
  function dialog(title) {
    const el = document.createElement('dialog');
    el.className = 'record-dialog';
    el.setAttribute('aria-label', title);
    el.innerHTML = `<div class="record-hd"><h2>${esc(title)}</h2><button type="button" aria-label="닫기">${ICON('x')}</button></div>`;
    el.querySelector('button').onclick = () => el.close();
    return el;
  }
  for (const [key, label] of Object.entries({date:'출조 날짜', spot:'출조지', hours:'출조 시간', gear:'채비', note:'조행기', photos:'사진'})) {
    const small = key === 'date' || key === 'spot';
    const row = button(small ? '<span></span>' + icon('down') :
      `<span>${icon(key === 'photos' ? 'camera' : key)}${label}</span><small></small>${ICON('right')}`, 'record-row');
    row.setAttribute('aria-haspopup', 'dialog');
    find(small ? '.record-where' : '.record-extras').append(row);
    rows[key] = row.querySelector(small ? 'span' : 'small');
    const inputGroup = find('[data-field="' + key + '"]');
    const panel = fields[key] = dialog(label);
    inputGroup.replaceWith(panel);
    const done = button('확인', 'btn pri');
    panel.append(inputGroup, done);
    if (key === 'date') inputGroup.insertAdjacentHTML('beforeend','<p role="alert" class="record-warn"></p>');
    done.onclick = () => {
      if (key === 'date' && !value('date')) { find('#date').focus(); return; }
      panel.close();
    };
    panel.onkeydown = e => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !e.isComposing && e.target.type !== 'file') {
        e.preventDefault();
        if (e.target.id === 'rig-new') find('#rig-add').click();
      }
    };
    panel.onclose = refresh;
    row.onclick = () => {
      panel.showModal();
      if (key === 'spot') window.dispatchEvent(new Event('resize'));
    };
  }
  function refresh() {
    const d = value('date'), start = value('start'), end = value('end');
    rows.date.textContent = d ? md(d) + ' (' + wdOf(d) + ')' : '날짜 선택';
    rows.spot.textContent = value('place').trim() || '출조지 선택';
    rows.date.parentElement.setAttribute('aria-label', '출조 날짜 변경 · ' + rows.date.textContent);
    rows.spot.parentElement.setAttribute('aria-label', '출조지 변경 · ' + rows.spot.textContent);
    find('.record-warn').textContent = !d ? '출조 날짜를 넣어 줘.' : isPlanDay() && entries.length ? '조과가 있는 기록은 미래 날짜로 저장할 수 없어.' : '';
    rows.hours.textContent = start && end ? start + ' – ' + end + (end < start ? ' (다음 날)' : '') : start ? start + ' 시작' : end ? end + ' 종료' : '입력';
    rows.gear.textContent = [...form.querySelectorAll('#rigs [aria-pressed=true]')].map(el => el.dataset.r).join(' · ') || '입력';
    rows.note.textContent = value('memo').trim() || '작성';
    const photos = form.querySelectorAll('#thumbs img');
    rows.photos.textContent = photos.length ? photos.length + '장' : '추가';
    if (photos.length) rows.photos.prepend(photos[0].cloneNode());
  }
  form.addEventListener('input', refresh);
  form.addEventListener('click', refresh);
  function popup(title) {
    const el = dialog(title);
    // 별도 편집기는 외부 폼 입력과 분리한다. 화면을 떠나면 함께 제거된다.
    form.parentElement.append(el);
    el.onclose = () => el.remove();
    return el;
  }
  const finish = focusSpecies => {
    render();
    if (focusSpecies != null) {
      const next = [...box.querySelectorAll('[data-more]')].find(b => b.dataset.more === focusSpecies);
      if (next) next.focus({preventScroll:true});
    }
    changed();
  };
  function add(name) {
    if (showQuick && !quickNames.includes(name)) quickNames.push(name);
    zero.checked = false;
    entries.push({time: value('date') === today ? nowHM() : '', species:name, size:'', released:false});
    finish(name);
  }
  function chooseSpecies() {
    const dlg = popup('한 마리 추가');
    const names = [...new Set([...entries.map(c => c.species), ...species,'노래미'].filter(Boolean))];
    const input = document.createElement('input');
    input.type = 'search';
    input.maxLength = 40;
    input.className = 'in';
    input.placeholder = '어종 검색 또는 직접 입력';
    input.setAttribute('aria-label', input.placeholder);
    const grid = document.createElement('div');
    grid.className = 'record-grid';
    dlg.append(input, grid);
    if (entries.length) {
      const clear = button('조과를 비우고 꽝으로 변경', 'record-clear');
      clear.onclick = () => {
        if (!confirm('넣어 둔 조과 ' + entries.length + '마리를 지우고 꽝으로 할까?')) return;
        entries.length = 0;
        zero.checked = true;
        dlg.close();
        finish();
      };
      dlg.append(clear);
    }
    function choose(s) {
      if (!s || !dlg.open) return;
      dlg.close();
      add(s);
    }
    function search() {
      const q = input.value.trim();
      grid.replaceChildren();
      const choices = names.filter(s => s.includes(q));
      if (q && !names.includes(q)) choices.push(q);
      for (const s of choices) {
        const custom = !names.includes(s);
        const b = button(esc(s) + (custom ? ' 직접 추가' : icon('plus')), custom ? 'record-direct' : '');
        b.onclick = () => choose(s);
        grid.append(b);
      }
    }
    input.oninput = search;
    input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) choose(input.value.trim()); };
    search();
    dlg.showModal();
  }
  function editCatch(i) {
    const c = entries[i];
    const dlg = popup(c.species || '어종 입력');
    dlg.insertAdjacentHTML('beforeend', `
      <label>어종<input class="in" name="species" list="record-names" value="${esc(c.species)}" autocomplete="off"></label>
      <datalist id="record-names">${species.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
      <label>잡은 시각<input class="in" name="time" type="time" value="${esc(c.time)}"></label>
      <label>크기 (cm)<input class="in" name="size" inputmode="decimal" value="${esc(c.size)}" placeholder="선택 입력"></label>
      <label class="toggle"><input type="checkbox" name="released" ${c.released?'checked':''}>방생</label>`);
    const apply = button('적용', 'btn pri'), remove = button('이 한 마리 삭제', 'btn danger');
    dlg.append(apply, remove);
    const field = s => dlg.querySelector('[name="' + s + '"]');
    const read = () => ({...c, species:field('species').value.trim() || c.species,
      time:field('time').value, size:field('size').value.trim(), released:field('released').checked});
    editor = {dlg, index:i, read, dirty:false};
    dlg.oninput = () => { editor.dirty = true; changed(); };
    dlg.addEventListener('close', () => {
      if (editor?.dlg !== dlg) return;
      editor = null;
      if (form.isConnected) changed();
    }, {once:true});
    apply.onclick = () => {
      const name = field('species').value.trim();
      if (!name) { field('species').focus(); return; }
      if (showQuick && !quickNames.includes(name)) quickNames.push(name);
      entries[i] = read();
      dlg.close();
      finish();
    };
    remove.onclick = () => { dlg.close(); entries.splice(i,1); finish(); };
    dlg.showModal();
  }
  function render() {
    box.replaceChildren();
    const plan = isPlanDay();
    find('#record-zero').hidden = plan || entries.length > 0;
    find('#save').textContent = plan ? '출조 예정 저장' : '출조 기록 저장';
    if (plan) {
      box.innerHTML = '<p class="record-info">예정은 출조 통계와 조과에 포함되지 않아.</p>';
      if (!entries.length) return;
      box.insertAdjacentHTML('beforeend','<p class="record-info">조과가 있어. 저장하려면 오늘이나 지난 날짜를 골라 줘.</p>');
    }
    if (!entries.length) showQuick = true;
    if (showQuick && !plan) {
      // 처음 누른 칸이 다음 입력 때 움직이지 않도록 항목은 뒤에만 더한다.
      box.innerHTML = '<div class="record-heading"><h3>잡은 어종</h3><button type="button" id="fold-grid">접기</button></div>' +
        '<div class="record-grid" id="qsp" role="group" aria-label="어종 빠른 추가"></div>';
      find('#fold-grid').hidden = !entries.length;
      find('#fold-grid').onclick = () => { showQuick = false; render(); };
      const grid = find('#qsp');
      const counts = new Map();
      for (const c of entries) counts.set(c.species,(counts.get(c.species)||0)+1);
      for (const name of quickNames) {
        const n = counts.get(name) || 0;
        const b = button('<span>'+esc(name)+'</span><small>'+(n||icon('plus'))+'</small>');
        b.dataset.s = name;
        b.classList.toggle('counted',n>0);
        b.setAttribute('aria-label',name+' 한 마리 추가 · 현재 '+n+'마리');
        b.onclick = () => add(name);
        grid.append(b);
      }
      const all = button('전체 어종' + icon('down'));
      all.id = 'add-catch';
      all.onclick = chooseSpecies;
      grid.insertBefore(all,grid.children[5] || null);
      if (!entries.length) return;
    }
    const groups = new Map();
    entries.forEach((c,i) => {
      const name=c.species || '';
      if (!groups.has(name)) groups.set(name,[]);
      groups.get(name).push(i);
    });
    const addButton = showQuick || plan ? '' : '<button id="add-catch" type="button">'+icon('plus')+'다른 어종</button>';
    box.insertAdjacentHTML('beforeend', '<div class="record-heading"><h3 aria-live="polite">조과'+(entries.length > 1 ? '<em>총 ' + entries.length + '마리</em>' : '')+'</h3>'+addButton+'</div><div id="catches"></div>');
    if (addButton) find('#add-catch').onclick = chooseSpecies;
    for (const [name, ids] of groups) {
      const label = esc(name || '어종 미입력'), n = ids.length;
      const group = document.createElement('section');
      group.className = 'record-group';
      group.innerHTML = `<div class="record-total"><b>${label}</b><div>
        <button type="button" data-minus aria-label="${label} 한 마리 빼기">${icon('minus')}</button>
        <span aria-live="polite"><strong>${n}</strong>마리</span>
        <button type="button" data-more="${esc(name)}" aria-label="${label} 한 마리 추가">${icon('plus')}</button>
        </div></div>`;
      group.querySelector('[data-minus]').onclick = () => {
        const index = ids[n-1], c = entries[index];
        if ((c.size || c.released) && !confirm('크기나 방생 기록이 있는 마지막 한 마리를 뺄까?')) return;
        entries.splice(index,1);
        finish();
      };
      group.querySelector('[data-more]').onclick = () => name ? add(name) : editCatch(ids[0]);
      group.querySelector('[data-more]').disabled = plan;
      let list = group;
      if (n >= 3 || (n === 2 && ids.every(i => plain(entries[i])))) {
        list = document.createElement('details');
        list.innerHTML = '<summary>마리별 기록' + icon('down') + '</summary>';
        list.open = expanded.has(name);
        list.ontoggle = () => { if (list.isConnected) list.open ? expanded.add(name) : expanded.delete(name); };
        group.append(list);
      } else expanded.delete(name);
      ids.forEach((i,j) => {
        const c = entries[i];
        const time = (n > 1 ? '<small>' + (j+1) + '</small>' : c.time ? '<small>잡은 시각</small>' : '') + (esc(c.time) || '시간 입력');
        const info = (c.size ? esc(c.size) + ' cm' : '크기 입력') + (c.released ? ' · 방생' : '');
        const b = button('<time>' + time + '</time><span>' + info + '</span>' + ICON('right'),'record-one');
        b.setAttribute('aria-label', (name || '어종 미입력') + ' ' + (j+1) + '번째 ' + (c.time || '시간 입력') + ' ' + b.querySelector('span').textContent + ' 수정');
        b.onclick = () => editCatch(i);
        list.append(b);
      });
      find('#catches').append(group);
    }
  }
  let wasPlan;
  function syncDay() {
    if (wasPlan !== isPlanDay()) { wasPlan = isPlanDay(); render(); }
    refresh();
  }
  function canSave() {
    if (!value('date') || (isPlanDay() && entries.length)) {
      fields.date.showModal();
      find('#date').focus();
      return false;
    }
    if (entries.length && zero.checked) {
      // 잘못된 이전 초안에서 둘이 함께 들어와도 조과를 자동 삭제하지 않는다.
      zero.checked = false;
      changed();
      toast('조과가 있어 꽝을 해제했어. 확인하고 다시 저장해 줘.');
      return false;
    }
    if (!isPlanDay() && !entries.length && !zero.checked) {
      toast('잡은 어종을 추가하거나 꽝을 선택해.');
      zero.focus();
      return false;
    }
    if (isPlanDay()) zero.checked = false;
    return true;
  }
  return { read: () => entries.map(c => ({...c})), forDraft, syncDay, refresh, canSave };
};

