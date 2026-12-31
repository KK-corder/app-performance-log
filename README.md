# 公演とライブの記録（PerformanceLog）

公演とライブの記録を iPhone で残す PWA

| 項目 | 内容 |
|---|---|
| カテゴリ | アプリ |
| 状態 | 試作中 |
| 作る環境 | Mac（Dev） |
| 公開 | 公開（https://kk-corder.github.io/app-performance-log/） |

<!-- 型の決まりは ~/Dev/_system/rules/repo_format.md §4。見出しの名前と順番を変えない -->

## 何か

本人が、自分が出たフラッシュモブの公演と、見に行った K-POP などのライブを、思い出しながら 1 件ずつ残すアプリ。
いつ・どこで・誰の・何人で・尺・曲（ライブはセトリ）・自分の役割・依頼主やイベント・思い出・写真・動画のリンクを入れる。
就活のガクチカの数字（公演の数・のべ人数・曲の数）を出すのと、ポートフォリオの写真選びに使う。
記録と写真は端末の中だけ（localStorage と IndexedDB）。外への通信・ログインはない。

## 使い方

1. 開く（Mac で試すとき: Dev の作品一覧のサーバーが動いていれば http://localhost:8765/4_アプリ/PerformanceLog/ ）
2. 右上の ＋ で記録を足す。分からない欄は空でよい。日付は 2022.8.25・2022.8・2022 のどれでも入る
3. 曲は 1 行打つと次の行が出る。セトリを何行かまとめて貼ると 1 行ずつに分かれる
4. 右上の歯車 → 「書き出す（JSON）」でバックアップ（写真も入る）。「読み込む」で戻す（今ある記録は消えない）

## 構成

```text
index.html         画面の骨組み
ui.css・ui.js       共通の部品（~/Dev/_system/templates/pwa-ui/ から写した。ここで直さない）
styles.css         このアプリだけの見た目
js/app.js          画面（一覧・追加と編集のシート・詳細・書き出しと読み込み）
js/model.js        記録の形・日付の読み方・並べ方・集計・書き出しの形（画面を触らない）
js/photos.js       写真を縮めて IndexedDB に置く
sw.js              アプリの殻のキャッシュ（オフラインで開く）
scripts/make_icons.py  アイコンを書き出す（標準ライブラリだけ）
tests/             node --test のテスト
AGENTS.md          プロジェクトのルール（両エージェント共通の正）
_TODO.md           タスクの状態
docs/decisions.md  設計判断の記録
```

## 開発と検証

ルールは `AGENTS.md`。

```bash
node --test tests/
for f in js/*.js ui.js sw.js; do node --check "$f"; done
```

画面は Claude が Chrome で、追加 → 一覧 → 編集 → 削除 → 再読み込み → 書き出し → 読み込み を操作して確かめる。

## 状態と次の一手

- 2026-12-29 作成。入力の画面（一覧・追加と編集・詳細・書き出しと読み込み）まで。Mac の Chrome で確かめた
- 2026-12-30 に GitHub Pages で公開した（中身のデータは端末の中だけ）。次は本人が iPhone で試す。細かい TODO は `_TODO.md`
- 2026-12-31 一覧を写真を大きく出すカードに、詳細を写真が上の形にした（`pwa-ui` の部品の最新版に写し直した）。報告は `docs/reports/20261231-pwa-ui-look-claude.md`
