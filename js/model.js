// 記録の形・日付の読み方・並べ方・集計・書き出しと読み込み（画面も保存も触らない。node --test で確かめる）

export const STORAGE_KEY = 'performance-log-v1';
export const EXPORT_APP = 'performance-log';
export const EXPORT_VERSION = 1;

export const KINDS = { show: '公演', live: 'ライブ' };
export const ROLES = ['演出', '振り付け', 'フォーメーション', '依頼主との打ち合わせ', '出演'];

export function newId(prefix = 'r') {
  const rnd = (globalThis.crypto && globalThis.crypto.randomUUID) ? globalThis.crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rnd}`;
}

// ---- 日付 ----
// 思い出しながら入れるので、年だけ・年と月だけでもよい。
// 受け付ける形: 2022-08-25 / 2022/8/25 / 2022.8.25 / 2022年8月25日 / 20220825 / 2022-08 / 202208 / 2022
// 戻り値: 'YYYY-MM-DD' / 'YYYY-MM' / 'YYYY'（空なら ''、読めなければ null）
export function parseDate(text) {
  const s = String(text ?? '').normalize('NFKC').trim(); // 全角の数字・記号を半角に
  if (!s) return '';
  let y; let m; let d;
  let mt = s.match(/^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*(?:[-/.月]\s*(\d{1,2})\s*日?)?\s*月?$/);
  if (mt) { [, y, m, d] = mt; }
  else if ((mt = s.match(/^(\d{4})(\d{2})(\d{2})$/))) { [, y, m, d] = mt; }
  else if ((mt = s.match(/^(\d{4})(\d{2})$/))) { [, y, m] = mt; }
  else if ((mt = s.match(/^(\d{4})\s*年?$/))) { [, y] = mt; }
  else return null;
  const yi = Number(y);
  if (yi < 1900 || yi > 2100) return null;
  if (m === undefined) return String(yi);
  const mi = Number(m);
  if (mi < 1 || mi > 12) return null;
  const mm = String(mi).padStart(2, '0');
  if (d === undefined) return `${yi}-${mm}`;
  const di = Number(d);
  const last = new Date(Date.UTC(yi, mi, 0)).getUTCDate();
  if (di < 1 || di > last) return null;
  return `${yi}-${mm}-${String(di).padStart(2, '0')}`;
}

// 'YYYY-MM-DD' → '2022/08/25'、'YYYY-MM' → '2022/08'、'YYYY' → '2022'
export function formatDate(date) {
  return date ? String(date).replace(/-/g, '/') : '';
}

export function yearOf(date) {
  const m = String(date || '').match(/^(\d{4})/);
  return m ? m[1] : '';
}

// ---- 記録の形 ----
const str = (v) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v)).trim();
const posInt = (v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(String(v).normalize('NFKC').trim());
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};
const strList = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

// 読み込んだもの・入力したものを正しい形にする。直せないもの（種類がない等）は null
export function normalizeRecord(raw, now = new Date().toISOString()) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = raw.kind === 'live' ? 'live' : raw.kind === 'show' ? 'show' : null;
  if (!kind) return null;
  const date = parseDate(raw.date);
  const rec = {
    id: str(raw.id) || newId(),
    kind,
    date: date === null ? '' : date,
    place: str(raw.place),
    who: str(raw.who),
    event: str(raw.event),
    people: kind === 'show' ? posInt(raw.people) : null,
    minutes: posInt(raw.minutes),
    songs: strList(raw.songs),
    roles: kind === 'show' ? strList(raw.roles) : [],
    memory: typeof raw.memory === 'string' ? raw.memory.replace(/\s+$/, '') : '',
    photos: strList(raw.photos),
    videos: kind === 'show' ? strList(raw.videos) : [],
    createdAt: str(raw.createdAt) || now,
    updatedAt: str(raw.updatedAt) || now,
  };
  return rec;
}

// 何も入っていない記録か（種類だけ選んで保存しようとしたとき）
export function isBlank(rec) {
  return !rec.date && !rec.place && !rec.who && !rec.event && rec.people === null && rec.minutes === null
    && !rec.songs.length && !rec.roles.length && !rec.memory && !rec.photos.length && !rec.videos.length;
}

// 一覧の題: 誰の（なければイベント名・場所）
export function titleOf(rec) {
  return rec.who || rec.event || rec.place || '（名前なし）';
}

// ---- 並べ方 ----
// 日付の新しい順。年だけ・月までの記録は、その年・月の終わりとして並べる。日付のないものは最後
function sortKey(date) {
  if (!date) return '';
  if (date.length === 4) return `${date}-99-99`;
  if (date.length === 7) return `${date}-99`;
  return date;
}
export function sortRecords(records) {
  return [...records].sort((a, b) => {
    const ka = sortKey(a.date); const kb = sortKey(b.date);
    if (ka !== kb) return ka < kb ? 1 : -1;
    return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
  });
}

// 年ごとのまとまり: [{ year: '2024' | '', records }]（新しい年から。日付なしは最後）
export function groupByYear(records) {
  const groups = new Map();
  for (const r of sortRecords(records)) {
    const y = yearOf(r.date);
    if (!groups.has(y)) groups.set(y, []);
    groups.get(y).push(r);
  }
  return [...groups.entries()].map(([year, recs]) => ({ year, records: recs }));
}

export function filterKind(records, kind) {
  return kind === 'show' || kind === 'live' ? records.filter((r) => r.kind === kind) : records;
}

// ---- 集計（一覧の上に出す小さな数） ----
export function stats(records) {
  const shows = records.filter((r) => r.kind === 'show');
  const lives = records.filter((r) => r.kind === 'live');
  return {
    shows: shows.length,
    lives: lives.length,
    people: shows.reduce((s, r) => s + (r.people || 0), 0),
    showSongs: shows.reduce((s, r) => s + r.songs.length, 0),
    liveSongs: lives.reduce((s, r) => s + r.songs.length, 0),
    liveMinutes: lives.reduce((s, r) => s + (r.minutes || 0), 0),
  };
}

// ---- 保存の中身（localStorage） ----
export function serializeStored(records) {
  return JSON.stringify({ version: EXPORT_VERSION, records });
}
export function parseStored(raw) {
  if (raw === null || raw === undefined || raw === '') return { records: [], corrupt: false };
  try {
    const data = JSON.parse(raw);
    const list = Array.isArray(data) ? data : Array.isArray(data && data.records) ? data.records : null;
    if (!list) return { records: [], corrupt: true };
    return { records: list.map((r) => normalizeRecord(r)).filter(Boolean), corrupt: false };
  } catch {
    return { records: [], corrupt: true };
  }
}

// ---- 書き出しと読み込み ----
// photos: { 写真の id: 'data:image/jpeg;base64,...' }
export function buildExport(records, photos, now = new Date().toISOString()) {
  return { app: EXPORT_APP, version: EXPORT_VERSION, exportedAt: now, records, photos };
}

// 読み込むファイルを確かめる。throw せず { ok, error?, records, photos } を返す
export function parseImport(text) {
  let data;
  try { data = JSON.parse(text); } catch { return { ok: false, error: 'JSON として読めません' }; }
  if (!data || typeof data !== 'object' || data.app !== EXPORT_APP || !Array.isArray(data.records)) {
    return { ok: false, error: 'このアプリの書き出しのファイルではありません' };
  }
  if (Number(data.version) > EXPORT_VERSION) return { ok: false, error: '新しい版のアプリで書き出したファイルです' };
  const records = data.records.map((r) => normalizeRecord(r)).filter(Boolean);
  const photos = {};
  if (data.photos && typeof data.photos === 'object') {
    for (const [id, url] of Object.entries(data.photos)) {
      if (typeof url === 'string' && /^data:image\/(jpeg|png|webp|gif);base64,/.test(url)) photos[id] = url;
    }
  }
  return { ok: true, records, photos, skipped: data.records.length - records.length };
}

// 今ある記録に読み込んだ記録を合わせる。同じ id は読み込んだ方で置き換え、ほかは足す（今ある記録は消さない）
export function mergeRecords(current, incoming) {
  const byId = new Map(current.map((r) => [r.id, r]));
  let added = 0; let replaced = 0;
  for (const r of incoming) {
    if (byId.has(r.id)) replaced += 1; else added += 1;
    byId.set(r.id, r);
  }
  return { records: [...byId.values()], added, replaced };
}

// 曲の欄に何行かまとめて貼ったとき、1 行 1 曲に分ける（先頭の「1.」「01 」などの番号は取る）
export function splitSongLines(text) {
  return String(text || '').split(/\r?\n/).map((l) => l.replace(/^\s*(?:\d{1,3}\s*[.)．、:]\s*|\d{1,3}\s+)/, '').trim()).filter(Boolean);
}
