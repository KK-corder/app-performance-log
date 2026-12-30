import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseDate, formatDate, normalizeRecord, isBlank, groupByYear, stats, parseStored, serializeStored,
  buildExport, parseImport, mergeRecords, splitSongLines, filterKind, yearsOf, summarize, summaryLine,
} from '../js/model.js';
import { fitSize, mapAdapter, createPhotoStore } from '../js/photos.js';

test('日付: いろいろな書き方を読み、年だけ・月までも受け付ける', () => {
  assert.equal(parseDate(''), '');
  assert.equal(parseDate('2022-08-25'), '2022-08-25');
  assert.equal(parseDate('2022/8/25'), '2022-08-25');
  assert.equal(parseDate('2022.8.25'), '2022-08-25');
  assert.equal(parseDate('2022年8月25日'), '2022-08-25');
  assert.equal(parseDate('２０２２．８．２５'), '2022-08-25');
  assert.equal(parseDate('20220825'), '2022-08-25');
  assert.equal(parseDate('2022.8'), '2022-08');
  assert.equal(parseDate('2022年10月'), '2022-10');
  assert.equal(parseDate('202210'), '2022-10');
  assert.equal(parseDate('2022'), '2022');
  assert.equal(parseDate('2022年'), '2022');
  assert.equal(parseDate('2022.2.30'), null);
  assert.equal(parseDate('2022.13'), null);
  assert.equal(parseDate('きのう'), null);
  assert.equal(formatDate('2022-08-25'), '2022/08/25');
});

test('記録の形: 公演だけの欄はライブでは捨て、空の行は詰める', () => {
  const live = normalizeRecord({ kind: 'live', who: ' A ', people: 30, roles: ['演出'], videos: ['x'], songs: ['a', ' ', 'b'], minutes: '120' });
  assert.equal(live.who, 'A');
  assert.equal(live.people, null);
  assert.deepEqual(live.roles, []);
  assert.deepEqual(live.videos, []);
  assert.deepEqual(live.songs, ['a', 'b']);
  assert.equal(live.minutes, 120);
  const show = normalizeRecord({ kind: 'show', people: '２０', date: '2022.8.25' });
  assert.equal(show.people, 20);
  assert.equal(show.date, '2022-08-25');
  assert.equal(normalizeRecord({ kind: 'other' }), null);
  assert.ok(isBlank(normalizeRecord({ kind: 'show' })));
  assert.ok(!isBlank(normalizeRecord({ kind: 'show', memory: 'x' })));
});

test('並べ方: 年ごとに新しい順、日付なしは最後', () => {
  const recs = [
    normalizeRecord({ id: 'a', kind: 'show', date: '2022-08-25' }),
    normalizeRecord({ id: 'b', kind: 'show', date: '' }),
    normalizeRecord({ id: 'c', kind: 'live', date: '2024' }),
    normalizeRecord({ id: 'd', kind: 'show', date: '2022-12' }),
    normalizeRecord({ id: 'e', kind: 'show', date: '2022-12-11' }),
  ];
  const g = groupByYear(recs);
  assert.deepEqual(g.map((x) => x.year), ['2024', '2022', '']);
  assert.deepEqual(g[1].records.map((r) => r.id), ['d', 'e', 'a']);
  assert.deepEqual(filterKind(recs, 'live').map((r) => r.id), ['c']);
});

test('集計: 公演の数・のべ人数・曲の数', () => {
  const recs = [
    normalizeRecord({ kind: 'show', people: 20, songs: ['a', 'b'] }),
    normalizeRecord({ kind: 'show', people: 12, songs: ['c'] }),
    normalizeRecord({ kind: 'live', minutes: 150, songs: ['x', 'y', 'z'] }),
  ];
  assert.deepEqual(stats(recs), { shows: 2, lives: 1, people: 32, showSongs: 3, liveSongs: 3, liveMinutes: 150 });
});

test('集計の画面: 年・種類・役割で絞り、ES に写せる 1 行を作る', () => {
  const recs = [
    normalizeRecord({ kind: 'show', date: '2022.8.25', people: 20, songs: ['Hype Boy', 'Ditto'], roles: ['演出', '振り付け'], minutes: 5 }),
    normalizeRecord({ kind: 'show', date: '2023', people: 12, songs: ['ditto', 'OMG'], roles: ['演出'] }),
    normalizeRecord({ kind: 'show', date: '2024-03', people: null, songs: ['Super Shy'], roles: ['出演'] }),
    normalizeRecord({ kind: 'show', date: '', people: 8, songs: [], roles: ['演出'] }),
    normalizeRecord({ kind: 'live', date: '2023-05-01', minutes: 150, songs: ['x', 'y', 'z'] }),
    normalizeRecord({ kind: 'live', date: '2024', minutes: 120, songs: ['x'] }),
  ];
  assert.deepEqual(yearsOf(recs), ['2022', '2023', '2024']);

  // 年で絞らないときは日付なしも数え、1 行には年を書かない
  const all = summarize(recs, { kind: 'show' });
  assert.equal(all.count, 4);
  assert.equal(all.people, 40);
  assert.equal(all.peopleMissing, 1);
  assert.equal(all.songs, 5);
  assert.equal(all.distinctSongs, 4); // Ditto と ditto は同じ曲
  assert.equal(all.undated, 1);
  assert.deepEqual(all.roleCounts.slice(0, 2), [{ role: '演出', count: 3 }, { role: '振り付け', count: 1 }]);
  assert.equal(all.roleCounts.find((x) => x.role === '出演').count, 1);
  assert.deepEqual(all.byYear.map((g) => g.year), ['2024', '2023', '2022', '']);
  assert.equal(summaryLine(all), '4 公演・のべ 40 人・5 曲');

  // 年で絞ると日付なしは外れる。始めと終わりが逆でもよい
  const range = summarize(recs, { kind: 'show', from: '2023', to: '2022' });
  assert.equal(range.count, 2);
  assert.equal(range.undated, 0);
  assert.equal(summaryLine(range), '2022〜2023 年に 2 公演・のべ 32 人・4 曲');
  assert.equal(summarize(recs, { kind: 'show', from: '2023' }).count, 2);
  assert.equal(summarize(recs, { kind: 'show', to: '2022' }).count, 1);

  // 役割で絞る（役割ごとの数は絞る前の公演から）
  const dir = summarize(recs, { kind: 'show', from: '2022', to: '2024', role: '演出' });
  assert.equal(dir.count, 2);
  assert.equal(dir.roleCounts.find((x) => x.role === '演出').count, 2);
  assert.equal(summaryLine(dir), '2022〜2023 年に演出として 2 公演・のべ 32 人・4 曲');
  assert.equal(summaryLine(summarize(recs, { kind: 'show', from: '2024', to: '2024' })), '2024 年に 1 公演・1 曲');

  // ライブ: 役割は見ない
  const live = summarize(recs, { kind: 'live', role: '演出' });
  assert.equal(live.count, 2);
  assert.equal(live.minutes, 270);
  assert.equal(live.distinctSongs, 3);
  assert.deepEqual(live.roleCounts, []);
  assert.equal(summaryLine(live), '2023〜2024 年にライブ 2 回・4 曲・270 分');

  // 何もないとき
  assert.equal(summaryLine(summarize([], { kind: 'show' })), '');
});

test('保存: 書いたものを読み戻せる・壊れた中身は corrupt', () => {
  const recs = [normalizeRecord({ id: 'a', kind: 'show', who: 'モブ' })];
  assert.deepEqual(parseStored(serializeStored(recs)).records, recs);
  assert.equal(parseStored('{').corrupt, true);
  assert.deepEqual(parseStored(null), { records: [], corrupt: false });
});

test('書き出しと読み込み: 往復でき、ほかのファイルは断り、合わせても今ある記録は消えない', () => {
  const recs = [normalizeRecord({ id: 'a', kind: 'show', who: 'モブ', photos: ['p1'] })];
  const file = JSON.stringify(buildExport(recs, { p1: 'data:image/jpeg;base64,AAAA', bad: 'javascript:alert(1)' }));
  const back = parseImport(file);
  assert.equal(back.ok, true);
  assert.deepEqual(back.records, recs);
  assert.deepEqual(Object.keys(back.photos), ['p1']);
  assert.equal(parseImport('{"app":"other","records":[]}').ok, false);
  assert.equal(parseImport('not json').ok, false);
  const current = [normalizeRecord({ id: 'a', kind: 'show', who: '古い' }), normalizeRecord({ id: 'z', kind: 'live' })];
  const m = mergeRecords(current, back.records);
  assert.equal(m.added, 0);
  assert.equal(m.replaced, 1);
  assert.equal(m.records.length, 2);
  assert.equal(m.records.find((r) => r.id === 'a').who, 'モブ');
});

test('曲をまとめて貼ると 1 行 1 曲・番号を取る', () => {
  assert.deepEqual(splitSongLines('1. Hype Boy\n02 Ditto\n\n3) OMG\nSuper Shy'), ['Hype Boy', 'Ditto', 'OMG', 'Super Shy']);
});

test('写真: 縮める大きさと置き場', async () => {
  assert.deepEqual(fitSize(4032, 3024), { w: 1600, h: 1200 });
  assert.deepEqual(fitSize(800, 600), { w: 800, h: 600 });
  const store = createPhotoStore(mapAdapter());
  await store.put('p', 'blob');
  assert.equal(await store.get('p'), 'blob');
  await store.remove('p');
  assert.equal(await store.get('p'), undefined);
});
