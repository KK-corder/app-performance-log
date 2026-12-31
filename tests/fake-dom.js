// 画面のテスト用の小さな DOM の代わり（依存なし）。js/app.js を node で動かすのに要る所だけを持つ。
// ブラウザの DOM と同じではない（並べ方・CSS・寸法は見ない）。要素の木・クラス・属性・イベント・簡単なセレクタだけ。

const realSetTimeout = globalThis.setTimeout;

class Node {}

class Text extends Node {
  constructor(t) { super(); this.nodeType = 3; this.data = String(t); this.parentNode = null; }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
  remove() { if (this.parentNode) this.parentNode._drop(this); }
}

class ClassList {
  constructor(elm) { this.e = elm; }
  _get() { return this.e.className.split(/\s+/).filter(Boolean); }
  _set(a) { this.e.className = a.join(' '); }
  add(...c) { const a = this._get(); for (const x of c) if (!a.includes(x)) a.push(x); this._set(a); }
  remove(...c) { this._set(this._get().filter((x) => !c.includes(x))); }
  contains(c) { return this._get().includes(c); }
  toggle(c, force) { const on = force === undefined ? !this.contains(c) : force; if (on) this.add(c); else this.remove(c); return on; }
}

// 'tag.cls#id[attr="v"]' の 1 つ分
function parseCompound(s) {
  const m = { tag: null, classes: [], id: null, attrs: [], not: [] };
  const re = /^[a-zA-Z][\w-]*|\.[\w-]+|#[\w-]+|\[([\w-]+)(?:="([^"]*)")?\]|:not\(([^)]*)\)/g;
  let x;
  while ((x = re.exec(s))) {
    const t = x[0];
    if (t.startsWith('.')) m.classes.push(t.slice(1));
    else if (t.startsWith('#')) m.id = t.slice(1);
    else if (t.startsWith('[')) m.attrs.push([x[1], x[2]]);
    else if (t.startsWith(':not')) m.not.push(parseCompound(x[3]));
    else m.tag = t.toLowerCase();
  }
  return m;
}
function matchCompound(e, m) {
  if (!(e instanceof Element)) return false;
  if (m.tag && e.tagName.toLowerCase() !== m.tag) return false;
  if (m.id && e.getAttribute('id') !== m.id) return false;
  for (const c of m.classes) if (!e.classList.contains(c)) return false;
  for (const [k, v] of m.attrs) { const a = e.getAttribute(k); if (a === null || (v !== undefined && a !== v)) return false; }
  for (const n of m.not) if (matchCompound(e, n)) return false;
  return true;
}
// 子孫の組み合わせ（空白）だけ
function matches(e, sel) {
  return sel.split(',').some((one) => {
    const parts = one.trim().split(/\s+/).map(parseCompound);
    if (!matchCompound(e, parts[parts.length - 1])) return false;
    let i = parts.length - 2; let p = e.parentNode;
    while (i >= 0 && p) { if (matchCompound(p, parts[i])) i -= 1; p = p.parentNode; }
    return i < 0;
  });
}

class Element extends Node {
  constructor(tag, doc) {
    super();
    this.nodeType = 1; this.tagName = tag.toUpperCase(); this.ownerDocument = doc;
    this.childNodes = []; this.parentNode = null; this._attrs = new Map(); this._ls = new Map();
    this.className = ''; this.classList = new ClassList(this); this.style = {};
    this.value = ''; this.checked = false; this.disabled = false; this.hidden = false; this.files = [];
    this.scrollTop = 0; this.scrollLeft = 0; this.clientWidth = 390; this.placeholder = '';
  }
  get children() { return this.childNodes.filter((n) => n instanceof Element); }
  get firstChild() { return this.childNodes[0] || null; }
  get nextElementSibling() { if (!this.parentNode) return null; const s = this.parentNode.children; return s[s.indexOf(this) + 1] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.replaceChildren(String(v)); }
  setAttribute(k, v) { if (k === 'class') this.className = String(v); else this._attrs.set(k, String(v)); }
  getAttribute(k) { if (k === 'class') return this.className; return this._attrs.has(k) ? this._attrs.get(k) : null; }
  removeAttribute(k) { this._attrs.delete(k); }
  _adopt(c) { const n = c instanceof Element || c instanceof Text ? c : new Text(c); if (n.parentNode) n.parentNode._drop(n); n.parentNode = this; return n; }
  _drop(n) { const i = this.childNodes.indexOf(n); if (i >= 0) this.childNodes.splice(i, 1); n.parentNode = null; }
  append(...cs) { for (const c of cs) this.childNodes.push(this._adopt(c)); }
  prepend(...cs) { this.childNodes.unshift(...cs.map((c) => this._adopt(c))); }
  replaceChildren(...cs) { for (const n of [...this.childNodes]) this._drop(n); this.append(...cs); }
  remove() { if (this.parentNode) this.parentNode._drop(this); }
  contains(n) { for (let p = n; p; p = p.parentNode) if (p === this) return true; return false; }
  *_walk() { for (const c of this.children) { yield c; yield* c._walk(); } }
  querySelectorAll(sel) { return [...this._walk()].filter((e) => matches(e, sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  closest(sel) { for (let p = this; p instanceof Element; p = p.parentNode) if (matches(p, sel)) return p; return null; }
  addEventListener(t, f) { if (!this._ls.has(t)) this._ls.set(t, []); this._ls.get(t).push(f); }
  removeEventListener(t, f) { const a = this._ls.get(t); if (a) this._ls.set(t, a.filter((x) => x !== f)); }
  dispatchEvent(ev) {
    if (!ev.target) ev.target = this;
    for (const f of [...(this._ls.get(ev.type) || [])]) f.call(this, ev);
    if (ev.bubbles && this.parentNode && !ev._stop) this.parentNode.dispatchEvent(ev);
    return true;
  }
  // ブラウザと同じく、押せないボタンの click() は何もしない
  click() { if (this.disabled) return; this.dispatchEvent({ type: 'click', bubbles: true, preventDefault() {}, stopPropagation() { this._stop = true; } }); }
  focus() { this.ownerDocument.activeElement = this; }
  scrollIntoView() {}
  setPointerCapture() {}
  select() {}
  getContext() { return { drawImage() {} }; }
  toBlob(cb, type) { setTimeout(() => cb(new Blob(['jpeg'], { type })), 0); }
}

class Document extends Element {
  constructor() {
    super('#document', null);
    this.ownerDocument = this;
    this.documentElement = new Element('html', this);
    this.body = new Element('body', this);
    this.documentElement.append(this.body);
    this.childNodes = [this.documentElement];
    this.documentElement.parentNode = this;
    this.activeElement = null;
  }
  createElement(tag) { return new Element(tag, this); }
  getElementById(id) { return this.querySelector(`#${id}`); }
}

// IndexedDB の代わり（Map）。成功の知らせは、本物と同じく後のタスクで届ける
function fakeIndexedDB(store = new Map()) {
  const later = (f) => setTimeout(f, 0);
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore() {},
    transaction() {
      const t = {};
      let open = 0;
      const done = () => { open -= 1; if (!open) later(() => t.oncomplete && t.oncomplete()); };
      // 頼みごと 1 つ: 後のタスクで成功を知らせ、全部済んだらさらに後で oncomplete
      const wrap = (fn) => {
        open += 1;
        const r = {};
        later(() => { r.result = fn(); if (r.onsuccess) r.onsuccess(); later(done); });
        return r;
      };
      t.objectStore = () => ({
        get: (k) => wrap(() => store.get(k)),
        put: (v, k) => wrap(() => { store.set(k, v); return k; }),
        delete: (k) => wrap(() => { store.delete(k); }),
        getAllKeys: () => wrap(() => [...store.keys()]),
      });
      return t;
    },
  };
  return {
    store,
    open() { const r = {}; later(() => { r.result = db; if (r.onupgradeneeded) r.onupgradeneeded(); if (r.onsuccess) r.onsuccess(); }); return r; },
  };
}

function fakeLocalStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

// index.html の骨組み（app.js が getElementById で探すものだけ）
export function installFakeDom() {
  const document = new Document();
  const el = (tag, id, cls = '') => { const e = document.createElement(tag); if (id) e.setAttribute('id', id); e.className = cls; return e; };
  const empty = el('div', 'empty', 'empty');
  empty.append(el('b'), el('p'), el('button', 'empty-add', 'pill-btn'));
  document.body.append(
    el('div', 'banner', 'banner'),
    el('button', 'summary-button', 'icon-btn'),
    el('button', 'settings-button', 'icon-btn'),
    el('button', 'add-button', 'icon-btn plus'),
    el('div', 'kind-stick', 'stick'),
    el('div', 'list'),
    empty,
    el('div', 'layer'),
    el('div', 'toast', 'toast'),
    el('input', 'import-input'),
  );
  const idb = fakeIndexedDB();
  const localStorage = fakeLocalStorage();
  // 知らせ（10 秒）などのタイマーで node の終わりを待たせない
  Object.assign(globalThis, {
    Node,
    document,
    localStorage,
    indexedDB: idb,
    requestAnimationFrame: (f) => realSetTimeout(f, 0),
    setTimeout: (f, ms, ...a) => { const t = realSetTimeout(f, ms, ...a); if (t && t.unref) t.unref(); return t; },
  });
  return { document, idb, localStorage };
}

// 決めた時に終わらせられる Promise（写真を縮める処理を途中で止めておくため）
export function deferred() {
  let resolve; let reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

// 後のタスクまで待つ（IndexedDB の代わりの知らせが何段かあるので、実時間で少し待つ。止めたタイマーではないので node は待つ）
export const settle = (ms = 60) => new Promise((r) => realSetTimeout(r, ms));
