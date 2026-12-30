// 公演とライブの記録: 一覧・追加と編集のシート・詳細・書き出しと読み込み
import { el, openSheet, openAlert, confirmDelete, toast, segment } from '../ui.js';
import {
  STORAGE_KEY, KINDS, ROLES, newId, parseDate, formatDate, normalizeRecord, isBlank, titleOf,
  groupByYear, filterKind, stats, serializeStored, parseStored, buildExport, parseImport, mergeRecords, splitSongLines,
  yearsOf, summarize, summaryLine,
} from './model.js';
import { idbAdapter, createPhotoStore, shrinkImage, blobToDataUrl, dataUrlToBlob } from './photos.js';

// ---------- 保存 ----------

function safeLocalStorage() {
  try { const s = globalThis.localStorage; s.getItem('__performance_log_probe__'); return s; } catch { return null; }
}
const storage = safeLocalStorage();
let idb = null;
try { idb = idbAdapter('performance-log-photos'); } catch { idb = null; }
const photos = createPhotoStore(idb);

const state = { records: [], kind: 'all', storageOk: true };

function load() {
  if (!storage) { setBanner('保存できません。このまま使えますが、閉じると記録が消えます（プライベートブラウズなどでは保存できません）'); return; }
  let raw = null;
  try { raw = storage.getItem(STORAGE_KEY); } catch { /* 下で空として扱う */ }
  const parsed = parseStored(raw);
  if (parsed.corrupt) {
    try { storage.setItem(`${STORAGE_KEY}-unreadable-backup`, raw); } catch { /* 残せなくても続ける */ }
    setBanner('保存してあった記録を読めませんでした。読めなかった中身は別の場所に残してあります');
  }
  state.records = parsed.records;
}

function persist() {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, serializeStored(state.records));
    if (!state.storageOk) { state.storageOk = true; setBanner(''); }
    return true;
  } catch {
    state.storageOk = false;
    setBanner('保存できませんでした（容量が足りない可能性）。書き出してから写真を減らしてください');
    return false;
  }
}

function setBanner(text) {
  const b = document.getElementById('banner');
  b.textContent = text;
  b.hidden = !text;
}

// ---------- 絵 ----------

const ICONS = {
  show: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.5 2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>',
  live: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
  chart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20.5h16M7 17V11M12 17V5.5M17 17v-8"/></svg>',
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.3 2.6h3.4l.5 2.6 1.6.9 2.5-.9 1.7 2.9-2 1.7v1.9l2 1.7-1.7 2.9-2.5-.9-1.6.9-.5 2.6h-3.4l-.5-2.6-1.6-.9-2.5.9-1.7-2.9 2-1.7v-1.9l-2-1.7 1.7-2.9 2.5.9 1.6-.9z"/><circle cx="12" cy="12" r="3"/></svg>',
};
function svg(name) {
  const box = el('span', { class: 'svg-box' });
  box.innerHTML = ICONS[name]; // 決まった文字列だけ（入力は入れない）
  return box;
}

function thumbFor(rec) {
  const box = el('div', { class: `thumb kind-${rec.kind}`, 'aria-hidden': 'true' }, svg(rec.kind));
  if (rec.photos[0]) {
    photos.url(rec.photos[0]).then((u) => {
      if (!u) return;
      box.replaceChildren(el('img', { src: u, alt: '', decoding: 'async' }));
    }).catch(() => {});
  }
  return box;
}

// ---------- 一覧 ----------

const kindSeg = segment({
  label: '種類で絞る',
  items: [],
  value: 'all',
  onChange: (v) => { state.kind = v; renderList(); },
});

function renderList() {
  const all = state.records;
  kindSeg.setItems([
    { value: 'all', label: 'すべて', count: all.length },
    { value: 'show', label: '公演', count: all.filter((r) => r.kind === 'show').length },
    { value: 'live', label: 'ライブ', count: all.filter((r) => r.kind === 'live').length },
  ]);
  const recs = filterKind(all, state.kind);
  const s = stats(recs);
  const statsBox = document.getElementById('stats');
  const stat = (n, label) => el('div', { class: 'stat' }, el('b', { text: String(n) }), el('span', { text: label }));
  if (!recs.length) statsBox.hidden = true;
  else {
    statsBox.hidden = false;
    const show = [stat(s.shows, '公演'), stat(s.people, 'のべ人数'), stat(s.showSongs, '公演の曲')];
    statsBox.replaceChildren(...(state.kind === 'live'
      ? [stat(s.lives, 'ライブ'), stat(s.liveSongs, '曲'), stat(s.liveMinutes, '分')]
      : state.kind === 'show' ? show : [...show, stat(s.lives, 'ライブ')]));
  }

  const listBox = document.getElementById('list');
  const empty = document.getElementById('empty');
  if (!recs.length) {
    listBox.replaceChildren();
    empty.hidden = false;
    empty.querySelector('b').textContent = all.length ? `${KINDS[state.kind]}の記録はまだありません` : 'まだ記録がありません';
    return;
  }
  empty.hidden = true;
  const parts = [];
  for (const g of groupByYear(recs)) {
    parts.push(el('div', { class: 'sec', text: `${g.year ? `${g.year}年` : '日付なし'} · ${g.records.length} 件` }));
    parts.push(el('div', { class: 'list with-thumb' }, g.records.map(rowFor)));
  }
  listBox.replaceChildren(...parts);
}

function rowFor(rec) {
  const sub = [formatDate(rec.date), rec.place, rec.kind === 'show' && rec.people !== null ? `${rec.people} 人` : '', rec.songs.length ? `${rec.songs.length} 曲` : '']
    .filter(Boolean).join(' · ');
  return el('button', { class: 'cell', type: 'button', 'data-id': rec.id, onclick: () => openDetail(rec.id) },
    thumbFor(rec),
    el('div', { class: 'texts' },
      el('div', { class: 't1' }, titleOf(rec)),
      el('div', { class: 't2' }, sub || (rec.event || KINDS[rec.kind]))),
    rec.minutes !== null ? el('span', { class: 'val', text: `${rec.minutes} 分` }) : null,
    el('span', { class: 'chev', 'aria-hidden': 'true' }, '›'));
}

// ---------- 詳細 ----------

function openDetail(id) {
  const find = () => state.records.find((r) => r.id === id);
  if (!find()) return;
  const body = el('div');
  const sheet = openSheet({
    title: titleOf(find()),
    left: { label: '閉じる', onClick: () => sheet.close() },
    right: { label: '編集', onClick: () => openEditor(find(), { onSaved: draw, onDeleted: () => sheet.close(true) }) },
    body,
  });
  function draw() {
    const rec = find();
    if (!rec) { sheet.close(true); return; }
    sheet.titleEl.textContent = titleOf(rec);
    const row = (label, value) => (value === '' || value === null || value === undefined ? null
      : el('div', { class: 'cell' }, el('div', { class: 'texts' }, el('div', { class: 't1', text: label })), el('span', { class: 'val wrap', text: String(value) })));
    const isShow = rec.kind === 'show';
    const parts = [
      el('div', { class: 'sec' }, el('span', { class: 'badge', style: `--k: var(${isShow ? '--pink' : '--purple'})`, text: KINDS[rec.kind] })),
      el('div', { class: 'list' },
        row('いつ', formatDate(rec.date) || '（未入力）'),
        row('どこで', rec.place),
        row(isShow ? '誰の' : 'アーティスト', rec.who),
        row(isShow ? '依頼主' : 'イベント', rec.event),
        isShow ? row('何人で', rec.people === null ? '' : `${rec.people} 人`) : null,
        row('尺', rec.minutes === null ? '' : `${rec.minutes} 分`)),
    ];
    if (isShow && rec.roles.length) {
      parts.push(el('div', { class: 'sec', text: '自分の役割' }),
        el('div', { class: 'list' }, el('div', { class: 'cell block' }, el('div', { class: 'chips' }, rec.roles.map((r) => el('span', { class: 'chip small', text: r }))))));
    }
    if (rec.songs.length) {
      parts.push(el('div', { class: 'sec', text: `${isShow ? '曲' : 'セトリ'} · ${rec.songs.length} 曲` }),
        el('div', { class: 'list' }, rec.songs.map((s, i) => el('div', { class: 'cell' }, el('span', { class: 'song-no', text: String(i + 1) }), el('div', { class: 'texts' }, el('div', { class: 't1 wrap', text: s }))))));
    }
    if (rec.memory) {
      parts.push(el('div', { class: 'sec', text: '思い出' }), el('div', { class: 'list' }, el('div', { class: 'cell block memory', text: rec.memory })));
    }
    if (rec.photos.length) {
      parts.push(el('div', { class: 'sec', text: `写真 · ${rec.photos.length} 枚` }), photoGrid(rec.photos, null));
    }
    if (isShow && rec.videos.length) {
      parts.push(el('div', { class: 'sec', text: '動画のリンク' }),
        el('div', { class: 'list' }, rec.videos.map((u) => (/^https?:\/\//i.test(u)
          ? el('a', { class: 'cell cell-btn link-row', href: u, target: '_blank', rel: 'noopener noreferrer', text: u })
          : el('div', { class: 'cell link-row', text: u })))));
    }
    parts.push(el('div', { class: 'list', style: 'margin-top:28px' },
      el('button', { class: 'cell cell-btn destructive', type: 'button', onclick: () => deleteRecord(rec, () => sheet.close(true)) }, 'この記録を削除')));
    body.replaceChildren(...parts);
  }
  draw();
}

function photoGrid(ids, onRemove) {
  return el('div', { class: 'photo-grid' }, ids.map((id) => {
    const box = el('div', { class: 'photo' });
    photos.url(id).then((u) => {
      if (u) box.prepend(el('img', { src: u, alt: '', decoding: 'async', onclick: () => openPhoto(u) }));
      else box.prepend(el('span', { class: 'photo-missing', text: '写真なし' }));
    }).catch(() => box.prepend(el('span', { class: 'photo-missing', text: '写真なし' })));
    if (onRemove) box.append(el('button', { class: 'photo-del', type: 'button', 'aria-label': '写真を外す', onclick: () => onRemove(id) }, '×'));
    return box;
  }));
}

function openPhoto(url) {
  const sheet = openSheet({ title: '写真', left: { label: '閉じる', onClick: () => sheet.close() }, body: el('img', { class: 'photo-full', src: url, alt: '' }) });
}

function deleteRecord(rec, after) {
  confirmDelete(titleOf(rec), async () => {
    state.records = state.records.filter((r) => r.id !== rec.id);
    persist();
    for (const p of rec.photos) photos.remove(p).catch(() => {});
    renderList();
    toast('削除しました');
    if (after) after();
  });
}

// ---------- 追加と編集 ----------

function openEditor(rec, { onSaved, onDeleted, presetKind } = {}) {
  const isNew = !rec;
  const original = rec ? structuredClone(rec) : null;
  const draft = rec ? structuredClone(rec) : {
    id: newId(), kind: presetKind || (state.kind === 'live' ? 'live' : 'show'), date: '', place: '', who: '', event: '',
    people: null, minutes: null, songs: [], roles: [], memory: '', photos: [], videos: [],
  };
  let dateText = formatDate(draft.date);
  let dirty = false;
  const addedPhotos = []; // このシートで足した写真（破棄したら消す）
  const touch = () => { dirty = true; };

  const body = el('div', { class: 'editor' });
  const sheet = openSheet({
    title: isNew ? '新しい記録' : '記録を編集',
    left: { label: 'キャンセル', onClick: () => sheet.close() },
    right: { label: isNew ? '追加' : '保存', bold: true, onClick: () => save(false) },
    body,
    beforeClose: () => {
      if (!dirty) { discardPhotos(); return true; }
      openAlert({
        title: '変更を破棄しますか？',
        message: '入れた内容は残りません',
        buttons: [{ label: '編集を続ける', style: 'cancel' }, { label: '破棄', style: 'destructive', onClick: () => { discardPhotos(); sheet.close(true); } }],
      });
      return false;
    },
  });
  function discardPhotos() { for (const p of addedPhotos) photos.remove(p).catch(() => {}); addedPhotos.length = 0; }

  // 1 行の入力欄
  const field = (label, key, { type = 'text', inputmode, placeholder = '', enterkeyhint = 'next', num = false } = {}) => {
    const input = el('input', {
      class: 'field-input', type, inputmode, placeholder, enterkeyhint, autocomplete: 'off',
      value: draft[key] === null || draft[key] === undefined ? '' : String(draft[key]),
    });
    input.addEventListener('input', () => {
      touch();
      if (num) { const v = input.value.trim(); draft[key] = v === '' ? null : v; } else draft[key] = input.value;
    });
    return el('label', { class: 'cell field' }, el('span', { class: 'field-label', text: label }), input);
  };

  // 1 行ずつ足せる列（曲・動画のリンク）。いつも最後に空の行があり、打つと次の空の行が出る。
  // 打っている行は作り直さない（日本語の変換中に作り直すと、変換が切れるため）
  const lineList = (key, { placeholder, type = 'text', inputmode, numbered = false }) => {
    const box = el('div', { class: 'list line-list' });
    const indexOf = (rowEl) => [...box.children].indexOf(rowEl);
    const renumber = () => {
      [...box.children].forEach((r, i) => {
        const no = r.querySelector('.song-no');
        if (no) no.textContent = String(i + 1);
        r.querySelector('input').placeholder = i === draft[key].length ? placeholder : '';
      });
    };
    const makeRow = (value, isTail) => {
      const input = el('input', { class: 'field-input', type, inputmode, enterkeyhint: 'next', autocomplete: 'off', value });
      const rowEl = el('div', { class: 'cell field line' }, numbered ? el('span', { class: 'song-no' }) : null, input);
      let tail = isTail;
      const addDel = () => rowEl.append(el('button', {
        class: 'line-del', type: 'button', 'aria-label': '外す',
        onclick: () => { touch(); draft[key].splice(indexOf(rowEl), 1); rowEl.remove(); renumber(); },
      }, '−'));
      if (!tail) addDel();
      input.addEventListener('input', () => {
        touch();
        if (tail) {
          if (!input.value) return;
          tail = false;
          draft[key].push(input.value);
          addDel();
          box.append(makeRow('', true)); // 次の空の行を足す（この行はそのまま）
          renumber();
        } else draft[key][indexOf(rowEl)] = input.value;
      });
      // 何行かまとめて貼ったら 1 行ずつに分ける（セトリを貼るとき）
      input.addEventListener('paste', (e) => {
        const text = e.clipboardData && e.clipboardData.getData('text');
        if (!text || !/\n/.test(text.trim())) return;
        e.preventDefault();
        touch();
        const lines = numbered ? splitSongLines(text) : text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const i = indexOf(rowEl);
        const cur = tail ? '' : draft[key][i];
        const keepCur = cur && cur.trim() ? [cur] : [];
        draft[key].splice(i, tail ? 0 : 1, ...keepCur, ...lines);
        draw(i + keepCur.length + lines.length);
      });
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        const next = rowEl.nextElementSibling;
        if (next) next.querySelector('input').focus();
      });
      return rowEl;
    };
    const draw = (focusIndex = -1) => {
      box.replaceChildren(...draft[key].map((v) => makeRow(v, false)), makeRow('', true));
      renumber();
      if (focusIndex >= 0) { const r = box.children[focusIndex]; if (r) r.querySelector('input').focus(); }
    };
    draw();
    return box;
  };

  const roleChips = () => el('div', { class: 'list' }, el('div', { class: 'cell block' }, el('div', { class: 'chips' }, ROLES.map((r) => {
    const b = el('button', { class: `chip ${draft.roles.includes(r) ? 'on' : ''}`, type: 'button', 'aria-pressed': String(draft.roles.includes(r)) }, r);
    b.addEventListener('click', () => {
      touch();
      if (draft.roles.includes(r)) draft.roles = draft.roles.filter((x) => x !== r); else draft.roles.push(r);
      b.classList.toggle('on', draft.roles.includes(r));
      b.setAttribute('aria-pressed', String(draft.roles.includes(r)));
    });
    return b;
  }))));

  const fileInput = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, class: 'photo-input' });
  fileInput.addEventListener('change', async () => {
    const files = [...fileInput.files];
    fileInput.value = '';
    if (!files.length) return;
    if (!photos.available) { toast('この端末では写真を保存できません'); return; }
    toast(`写真を ${files.length} 枚縮めています…`, 10000);
    let ok = 0;
    for (const f of files) {
      try {
        const blob = await shrinkImage(f);
        const id = newId('p');
        await photos.put(id, blob);
        addedPhotos.push(id);
        draft.photos.push(id);
        ok += 1;
      } catch { /* 読めない写真は飛ばす */ }
    }
    touch();
    toast(ok === files.length ? `写真を ${ok} 枚足しました` : `写真を ${ok} 枚足しました（${files.length - ok} 枚は読めませんでした）`);
    draw();
  });

  const dateNote = el('p', { class: 'footnote' });
  const showDateNote = () => {
    const p = parseDate(dateText);
    dateNote.classList.toggle('error', p === null);
    dateNote.textContent = p === null ? '日付の形が読めません。例: 2022.8.25・2022.8・2022'
      : p ? `${formatDate(p)} として残します` : '年だけ・年と月だけでもよい。例: 2022.8.25・2022.8・2022';
  };

  function draw() {
    const isShow = draft.kind === 'show';
    const scrollTop = sheet.sheet.querySelector('.sheet-body').scrollTop;
    const kindSegEditor = segment({
      label: '種類', value: draft.kind,
      items: [{ value: 'show', label: '自分が出た公演' }, { value: 'live', label: '見に行ったライブ' }],
      onChange: (v) => { touch(); draft.kind = v; draw(); },
    });
    const dateInput = el('input', { class: 'field-input', type: 'text', inputmode: 'decimal', placeholder: '2022.8.25', enterkeyhint: 'next', autocomplete: 'off', value: dateText });
    dateInput.addEventListener('input', () => { touch(); dateText = dateInput.value; showDateNote(); });
    showDateNote();

    const parts = [
      el('div', { class: 'stick', style: 'padding-top:8px' }, kindSegEditor.root),
      el('div', { class: 'sec', text: '基本' }),
      el('div', { class: 'list' },
        field(isShow ? '誰の' : 'アーティスト', 'who', { placeholder: isShow ? '団体の名前' : 'アーティスト' }),
        el('label', { class: 'cell field' }, el('span', { class: 'field-label', text: 'いつ' }), dateInput),
        field('どこで', 'place', { placeholder: '会場・場所' }),
        field(isShow ? '依頼主' : 'イベント', 'event', { placeholder: isShow ? '依頼主・イベント名' : 'ツアー名など' }),
        isShow ? field('何人で', 'people', { inputmode: 'numeric', placeholder: '人', num: true }) : null,
        field('尺（分）', 'minutes', { inputmode: 'numeric', placeholder: '分', num: true })),
      dateNote,
    ];
    if (isShow) parts.push(el('div', { class: 'sec', text: '自分の役割（いくつでも）' }), roleChips());
    parts.push(el('div', { class: 'sec', text: isShow ? '曲（1 行に 1 曲）' : 'セトリ（1 行に 1 曲）' }),
      lineList('songs', { placeholder: '曲名を入れると次の行が出る', numbered: true }),
      el('p', { class: 'footnote', text: '何行かまとめて貼ると 1 行ずつに分けます（先頭の番号は取ります）' }));
    const memo = el('textarea', { class: 'field-input', placeholder: 'どんな感じだったか', rows: 4 });
    memo.value = draft.memory;
    memo.addEventListener('input', () => { touch(); draft.memory = memo.value; });
    parts.push(el('div', { class: 'sec', text: '思い出' }), el('div', { class: 'list' }, el('label', { class: 'cell field' }, memo)));
    parts.push(el('div', { class: 'sec', text: `写真${draft.photos.length ? ` · ${draft.photos.length} 枚` : ''}` }));
    if (draft.photos.length) parts.push(photoGrid(draft.photos, (id) => { touch(); draft.photos = draft.photos.filter((x) => x !== id); draw(); }));
    parts.push(el('div', { class: 'list' }, el('button', { class: 'cell cell-btn', type: 'button', onclick: () => fileInput.click() }, '写真を足す')), fileInput);
    if (isShow) {
      parts.push(el('div', { class: 'sec', text: '動画のリンク' }), lineList('videos', { placeholder: 'https://youtu.be/…', type: 'url', inputmode: 'url' }));
    }
    if (isNew) {
      parts.push(el('div', { class: 'actions' }, el('button', { class: 'pill-btn gray', type: 'button', onclick: () => save(true) }, '追加して、続けて次を入れる')));
    } else {
      parts.push(el('div', { class: 'list', style: 'margin-top:28px' },
        el('button', { class: 'cell cell-btn destructive', type: 'button', onclick: () => deleteRecord(original, () => { dirty = false; discardPhotos(); sheet.close(true); if (onDeleted) onDeleted(); }) }, 'この記録を削除')));
    }
    body.replaceChildren(...parts);
    sheet.sheet.querySelector('.sheet-body').scrollTop = scrollTop;
  }

  async function save(again) {
    const date = parseDate(dateText);
    if (date === null) { openAlert({ title: '日付の形が読めません', message: '例: 2022.8.25・2022.8・2022\n分からなければ空のままでよい', buttons: [{ label: 'OK', style: 'cancel' }] }); return; }
    const now = new Date().toISOString();
    const rec = normalizeRecord({ ...draft, date, createdAt: original ? original.createdAt : now, updatedAt: now });
    if (isBlank(rec)) { toast('何も入っていません'); return; }
    const i = state.records.findIndex((r) => r.id === rec.id);
    if (i >= 0) state.records[i] = rec; else state.records.push(rec);
    persist();
    // 外した写真（もとからあったもの）と、足してから外した写真を消す
    const keep = new Set(rec.photos);
    for (const p of [...(original ? original.photos : []), ...addedPhotos]) if (!keep.has(p)) photos.remove(p).catch(() => {});
    addedPhotos.length = 0;
    dirty = false;
    renderList();
    sheet.close(true);
    toast(isNew ? '追加しました' : '保存しました');
    if (onSaved) onSaved(rec);
    if (again) setTimeout(() => openEditor(null, { presetKind: rec.kind }), 320);
  }

  draw();
  // 新しい記録は最初の欄から打てるように
  if (isNew) setTimeout(() => { const f = body.querySelector('.field-input'); if (f) f.focus(); }, 350);
}

// ---------- 集計 ----------
// ES・面接で言う数（公演の数・のべ人数・曲の数・役割ごとの数）を、年と種類と役割で絞って出す

const summaryFilter = { kind: 'show', from: '', to: '', role: '' }; // 開き直しても同じ絞り込み（保存はしない）

function openSummary() {
  const body = el('div');
  const sheet = openSheet({ title: '集計', left: { label: '閉じる', onClick: () => sheet.close() }, body });
  const f = summaryFilter;
  const kindSegSum = segment({
    label: '種類', value: f.kind, items: [],
    onChange: (v) => { f.kind = v; draw(); },
  });

  function yearSelect(label, key, emptyLabel, years) {
    if (f[key] && !years.includes(f[key])) f[key] = '';
    const s = el('select', { class: 'field-input', 'aria-label': label },
      el('option', { value: '', text: emptyLabel }),
      years.map((y) => el('option', { value: y, text: `${y} 年` })));
    s.value = f[key];
    s.addEventListener('change', () => { f[key] = s.value; draw(); });
    return el('label', { class: 'cell field' }, el('span', { class: 'field-label', text: label }), s);
  }

  function draw() {
    const all = state.records;
    kindSegSum.setItems([
      { value: 'show', label: '自分が出た公演', count: all.filter((r) => r.kind === 'show').length },
      { value: 'live', label: '見に行ったライブ', count: all.filter((r) => r.kind === 'live').length },
    ]);
    kindSegSum.set(f.kind);
    const isShow = f.kind === 'show';
    const years = yearsOf(all.filter((r) => r.kind === f.kind));
    const parts = [
      el('div', { class: 'stick', style: 'padding-top:8px' }, kindSegSum.root),
      el('div', { class: 'sec', text: '期間' }),
      el('div', { class: 'list' }, yearSelect('始めの年', 'from', 'いちばん前から', years), yearSelect('終わりの年', 'to', 'いちばん後まで', years)),
    ];
    const sum = summarize(all, { ...f, role: isShow ? f.role : '' });
    if (isShow && f.role && !sum.roleCounts.some((x) => x.role === f.role)) f.role = '';

    const stat = (n, label) => el('div', { class: 'stat' }, el('b', { text: String(n) }), el('span', { text: label }));
    parts.push(el('div', { class: 'sec', text: isShow && f.role ? `${f.role}をした公演` : '数' }),
      el('div', { class: 'stats summary-stats' }, ...(isShow
        ? [stat(sum.count, '公演'), stat(sum.people, 'のべ人数'), stat(sum.songs, '曲')]
        : [stat(sum.count, 'ライブ'), stat(sum.songs, '曲'), stat(sum.minutes, '分')])));

    const line = summaryLine(sum);
    if (line) {
      parts.push(el('div', { class: 'sec', text: 'ES に写す 1 行' }),
        el('div', { class: 'list' },
          el('div', { class: 'cell block summary-line', text: line }),
          el('button', { class: 'cell cell-btn', type: 'button', onclick: () => copyText(line).then((ok) => toast(ok ? 'コピーしました' : 'コピーできませんでした。上の文を長押しして選んでください')) }, 'コピー')));
    } else {
      parts.push(el('p', { class: 'footnote', text: years.length || all.some((r) => r.kind === f.kind) ? 'この条件の記録はありません' : `${KINDS[f.kind]}の記録はまだありません` }));
    }
    const notes = [
      sum.undated ? `日付のない ${sum.undated} 件も入っています（期間で絞ると外れます）` : '',
      sum.peopleMissing ? `人数が空の公演 ${sum.peopleMissing} 件は 0 人として数えています` : '',
      sum.distinctSongs < sum.songs ? `同じ曲を 1 曲と数えると ${sum.distinctSongs} 曲` : '',
    ].filter(Boolean);
    if (notes.length) parts.push(el('p', { class: 'footnote', text: notes.join('。') }));

    if (isShow) {
      const total = sum.roleCounts.length ? summarize(all, { ...f, role: '' }).count : sum.count;
      const roleRow = (value, label, count) => el('button', {
        class: 'cell', type: 'button', 'aria-pressed': String(f.role === value),
        onclick: () => { if (f.role === value) return; f.role = value; draw(); },
      }, el('div', { class: 'texts' }, el('div', { class: 't1', text: label })),
      el('span', { class: 'val', text: `${count} 公演` }),
      el('span', { class: 'check', 'aria-hidden': 'true', text: f.role === value ? '✓' : '' }));
      parts.push(el('div', { class: 'sec', text: '自分の役割ごと' }),
        el('div', { class: 'list role-list' }, roleRow('', 'すべての公演', total), sum.roleCounts.map((x) => roleRow(x.role, x.role, x.count))),
        el('p', { class: 'footnote', text: '1 つの公演に役割がいくつかあれば、それぞれに数えます' }));
    }

    if (sum.byYear.length) {
      const yearText = (g) => (isShow
        ? [`${g.count} 公演`, `${g.people} 人`, `${g.songs} 曲`]
        : [`${g.count} 回`, `${g.songs} 曲`, `${g.minutes} 分`]).join(' · ');
      parts.push(el('div', { class: 'sec', text: '年ごと' }),
        el('div', { class: 'list' }, sum.byYear.map((g) => el('div', { class: 'cell' },
          el('div', { class: 'texts' }, el('div', { class: 't1', text: g.year ? `${g.year} 年` : '日付なし' })),
          el('span', { class: 'val', text: yearText(g) })))));
    }
    const scroller = sheet.sheet.querySelector('.sheet-body');
    const top = scroller ? scroller.scrollTop : 0;
    body.replaceChildren(...parts);
    if (scroller) scroller.scrollTop = top;
  }
  draw();
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* 下の方法を試す */ }
  try {
    const t = el('textarea', { value: text, readonly: true, style: 'position:fixed;top:0;left:0;opacity:0' });
    document.body.append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  } catch {
    return false;
  }
}

// ---------- 書き出しと読み込み ----------

function openSettings() {
  const countPhotos = state.records.reduce((s, r) => s + r.photos.length, 0);
  const sheet = openSheet({
    title: 'データ',
    left: { label: '閉じる', onClick: () => sheet.close() },
    body: [
      el('div', { class: 'sec', text: `この端末の記録 · ${state.records.length} 件・写真 ${countPhotos} 枚` }),
      el('div', { class: 'list' },
        el('button', { class: 'cell cell-btn', type: 'button', onclick: () => exportAll() }, '書き出す（JSON）'),
        el('button', { class: 'cell cell-btn', type: 'button', onclick: () => document.getElementById('import-input').click() }, '読み込む')),
      el('p', { class: 'footnote', text: '記録と写真はこの端末の中だけにあります（外へ送りません）。機種変更やブラウザのデータを消す前に書き出してください。書き出しのファイルには写真も入ります。読み込むと、同じ記録は読み込んだ方に置き換わり、ほかの記録は消えません。' }),
    ],
  });
}

async function exportAll() {
  try {
    const data = {};
    let missing = 0;
    for (const r of state.records) {
      for (const id of r.photos) {
        if (data[id]) continue;
        const blob = await photos.get(id);
        if (blob) data[id] = await blobToDataUrl(blob); else missing += 1;
      }
    }
    const json = JSON.stringify(buildExport(state.records, data), null, 1);
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const blob = new Blob([json], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: `performance-log-${stamp}.json` });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast(`書き出しました（${state.records.length} 件・写真 ${Object.keys(data).length} 枚${missing ? `・見つからない写真 ${missing} 枚` : ''}）`);
  } catch {
    toast('書き出せませんでした');
  }
}

async function importFile(file) {
  let text;
  try { text = await file.text(); } catch { toast('ファイルを読めませんでした'); return; }
  const parsed = parseImport(text);
  if (!parsed.ok) { openAlert({ title: '読み込めません', message: parsed.error, buttons: [{ label: 'OK', style: 'cancel' }] }); return; }
  const preview = mergeRecords(state.records, parsed.records);
  openAlert({
    title: `${parsed.records.length} 件を読み込みますか？`,
    message: `新しい記録 ${preview.added} 件・置き換える記録 ${preview.replaced} 件・写真 ${Object.keys(parsed.photos).length} 枚${parsed.skipped ? `\n読めない記録 ${parsed.skipped} 件は飛ばします` : ''}\n今ある記録は消えません`,
    buttons: [
      { label: 'キャンセル', style: 'cancel' },
      {
        label: '読み込む', onClick: async () => {
          let photoFail = 0;
          for (const [id, url] of Object.entries(parsed.photos)) {
            try { await photos.put(id, dataUrlToBlob(url)); } catch { photoFail += 1; }
          }
          state.records = mergeRecords(state.records, parsed.records).records;
          persist();
          renderList();
          toast(`読み込みました（${parsed.records.length} 件${photoFail ? `・写真 ${photoFail} 枚は入れられませんでした` : ''}）`);
        },
      },
    ],
  });
}

// ---------- 始め ----------

function start() {
  document.getElementById('kind-stick').append(kindSeg.root);
  document.getElementById('add-button').addEventListener('click', () => openEditor(null));
  document.getElementById('empty-add').addEventListener('click', () => openEditor(null));
  const gear = document.getElementById('settings-button');
  gear.append(svg('gear'));
  gear.addEventListener('click', openSettings);
  const chart = document.getElementById('summary-button');
  chart.append(svg('chart'));
  chart.addEventListener('click', openSummary);
  const imp = document.getElementById('import-input');
  imp.addEventListener('change', () => { const f = imp.files[0]; imp.value = ''; if (f) importFile(f); });
  load();
  renderList();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

start();
