# PerformanceLog

公演とライブの記録を iPhone で残す PWA

Dev 共通ルール: `/Users/kakeru/Dev/_system/rules/dev.md`（Claude は指示書と点検、Codex は実装）。Codex は `_system/rules/codex.md` も読む。
作業開始時に `README.md`・`_TODO.md`・`docs/decisions.md` を読む。

## このプロジェクトのルール

- 形は PWA。ビルドなしの素の HTML・CSS・JS（ES モジュール）。手順はスキル `mobile-pwa`
- 見た目は `~/Dev/_system/templates/pwa-ui/README.md` の決まり（iPhone 純正のアプリ風）。`ui.css`・`ui.js` はそこから写したもの。共通の部品を直すときはテンプレートの方を直して写し直す。思い出ノートの見た目には合わせない
- データは端末の中だけ。記録は `localStorage` のキー `performance-log-v1`、写真は IndexedDB の `performance-log-photos`。キーを変えない。形を足すときは `normalizeRecord` で旧データに既定値を補い、既存のデータを消さない
- 外への通信をしない（API・外のフォント・外の画像・解析なし）。ログインなし。Service Worker は殻だけをキャッシュし、殻を変えたら `CACHE_NAME` の数字を上げる
- 書き出しの JSON（`app: "performance-log"`）の形を変えるときは `version` を上げ、古い版も読めるようにする。読み込みは今ある記録を消さない（同じ id だけ置き換え）
- リポジトリに本人の記録・写真・書き出しのファイルを入れない（`.gitignore` 済み）
- 依存の追加は、ブリーフに明記されたものだけ。

## 検証方法

- `node --test tests/`・`for f in js/*.js ui.js sw.js; do node --check "$f"; done`・`git diff --check`
- 起動: Dev の作品一覧のサーバー（http://localhost:8765/4_アプリ/PerformanceLog/ ）か、`cd ~/Dev/4_アプリ && python3 -m http.server 8080 --bind 127.0.0.1` → http://localhost:8080/PerformanceLog/
- 確認する操作: 追加 → 一覧（年ごと・種類のセグメント・写真のカード）→ 詳細（上の写真を横に送る・押すと大きく） → 編集 → 削除 → 再読み込みで残る → 書き出し → 読み込み。390×844 とダークモードで崩れない。Codex はブラウザを起動しない
- 確かめた記録は消しておく（`localStorage` の `performance-log-v1` と IndexedDB の `performance-log-photos`）
