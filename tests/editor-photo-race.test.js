// 写真を縮めている間に編集を閉じても、あとで終わった処理が画面とデータを書き換えないこと
// （2026-12-31 Codex の点検の指摘。js/app.js を小さな DOM の代わり tests/fake-dom.js の上で動かす）
// PERF_APP_DIR で別の場所の app.js を試せる（直す前のコードで落ちるのを確かめるため）
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { installFakeDom, deferred, settle } from './fake-dom.js';

const { document, idb, localStorage } = installFakeDom();
const now = '2026-12-31T00:00:00.000Z';
const rec = (id, who) => ({ id, kind: 'show', date: '2024-08-25', who, place: '', event: '', people: null, minutes: null, songs: [], roles: [], memory: '', photos: [], videos: [], createdAt: now, updatedAt: now });
localStorage.setItem('performance-log-v1', JSON.stringify({ version: 1, records: [rec('r-a', '記録 A'), rec('r-b', '記録 B')] }));

// 写真を縮める処理（createImageBitmap）を、テストが決めた時まで止めておく
let pending = null;
globalThis.createImageBitmap = () => { pending = deferred(); return pending.promise; };
const finishShrink = () => pending.resolve({ width: 4000, height: 3000, close() {} });

const root = process.env.PERF_APP_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
await import(pathToFileURL(path.join(root, 'js', 'app.js')).href);

const sheet = () => { const a = document.querySelectorAll('#layer .sheet-wrap:not(.closing)'); return a[a.length - 1] || null; };
const nav = () => sheet().querySelectorAll('.sheet-nav .nav-btn');
const labels = () => nav().map((b) => b.textContent);
const stored = (id) => JSON.parse(localStorage.getItem('performance-log-v1')).records.find((r) => r.id === id);
const addPhoto = async () => {
  const input = sheet().querySelector('.photo-input');
  input.files = [new File(['x'], 'a.jpg', { type: 'image/jpeg' })];
  input.dispatchEvent({ type: 'change' });
  await settle(3);
};
const openDetail = async (id) => { document.querySelector(`.media-card[data-id="${id}"]`).click(); await settle(3); };
const closeSheet = async () => { nav()[0].click(); await settle(3); };

// 前のテストが途中で落ちても次のテストに持ち越さない: 止めた処理を終わらせ、開いているシートとアラートを片づける
test.afterEach(async () => {
  if (pending) { finishShrink(); pending = null; }
  await settle();
  document.getElementById('layer').replaceChildren();
});

test('詳細から編集 → 写真の処理中にキャンセル → 処理が終わっても詳細のまま・写真は残らない', async () => {
  await openDetail('r-a');
  nav()[1].click(); // 編集
  assert.deepEqual(labels(), ['キャンセル', '保存']);
  await addPhoto();
  nav()[0].click(); // キャンセル
  await settle();
  assert.deepEqual(labels(), ['閉じる', '編集']);
  finishShrink();
  await settle();
  assert.equal(sheet().querySelectorAll('.field-input').length, 0, '詳細に入力欄が戻ってはいけない');
  assert.deepEqual(labels(), ['閉じる', '編集']);
  assert.deepEqual(stored('r-a').photos, []);
  assert.equal(idb.store.size, 0, '使われない写真が IndexedDB に残ってはいけない');
  await closeSheet();
});

test('写真の処理中にもう一度編集を開いても、古い処理は新しい編集を書き換えない', async () => {
  await openDetail('r-a');
  nav()[1].click();
  await addPhoto();
  nav()[0].click(); // キャンセル
  await settle();
  nav()[1].click(); // もう一度編集
  finishShrink();
  await settle();
  assert.deepEqual(labels(), ['キャンセル', '保存']);
  assert.equal(sheet().querySelectorAll('.photo').length, 0, '前の編集の写真が新しい編集に入ってはいけない');
  assert.equal(idb.store.size, 0);
  nav()[0].click(); // キャンセル（何も変えていない）
  await settle();
  await closeSheet();
});

test('写真の処理中は保存できず、終わってから保存すると写真が記録に入る', async () => {
  await openDetail('r-b');
  nav()[1].click();
  await addPhoto();
  assert.equal(nav()[1].disabled, true, '縮めている間は保存のボタンを押せない');
  nav()[1].click(); // 押しても何も起きない
  await settle();
  assert.deepEqual(stored('r-b').photos, []);
  finishShrink();
  await settle();
  assert.equal(nav()[1].disabled, false);
  assert.equal(sheet().querySelectorAll('.photo').length, 1);
  nav()[1].click(); // 保存
  await settle();
  assert.deepEqual(labels(), ['閉じる', '編集']);
  assert.equal(sheet().querySelectorAll('.field-input').length, 0);
  const saved = stored('r-b').photos;
  assert.equal(saved.length, 1);
  assert.deepEqual([...idb.store.keys()], saved, 'IndexedDB には記録に入った写真だけ');
  await closeSheet();
});

test('新しい記録で写真の処理中に背景を押して閉じても、写真は IndexedDB に残らない', async () => {
  const before = [...idb.store.keys()];
  document.getElementById('add-button').click();
  await settle(3);
  await addPhoto();
  sheet().querySelector('.backdrop').click();
  await settle();
  assert.equal(sheet(), null);
  finishShrink();
  await settle();
  assert.deepEqual([...idb.store.keys()], before);
  assert.equal(JSON.parse(localStorage.getItem('performance-log-v1')).records.length, 2);
});
