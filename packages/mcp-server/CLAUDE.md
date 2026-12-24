# packages/mcp-server/

npm で配布する stdio 版の MCP サーバー。shared のロジックに、計算機 `@nonz250/pokemon-damage-calculator` が持つデータを渡して動かす。

## core とパーティ保存系を分ける

パーティ保存系のツール `tools/party/` は `server.ts` にだけ登録し、`core-server.ts` から import しない。ファイルに書き込むので、core に混ざるとファイルを持たないリモート版で動かなくなる。

## 名乗る版

`core-server.ts` の `SERVER_VERSION` は、初期化でクライアントに名乗る版。利用者から報告を受けたときに、どの版が答えたのかを切り分ける手がかりになる。`package.json` の版と手でそろえ、ずれると `core-server.test.ts` が落ちる。

## データの読み込み

計算機のデータは、`data-store.ts` でツールが返す形に変え、ID から引けるようにする。変える処理は、モジュールの読み込み時に 1 回だけ動かす。ツールごとに変えると、リモート版でリクエストのたびに作り直しになる。覚える技は、計算機の `getLearnset` をそのまま使う。

名前から ID を引く処理は `name-resolvers.ts` に置く。計算機の名前で見つからなければ、`legacy-pokemon-names.ts` の対応表で、以前のバージョンのポケモン名を引く。保存済みのパーティには以前の名前が残っているので、対応表の行を消さない。

## 配布物の検証

- `npm run test:dist` は repo の `node_modules` から dist を起動するので、利用者の環境で依存が解決できるかは確かめられない。それを確かめているのは `scripts/pack-and-install-smoke.sh` だけなので、CI から外さない
- `dependencies` を足したり外したりしたら、実行時の依存の一覧を持つ `scripts/verify-dist-bundle.sh`、`scripts/pack-and-install-smoke.sh`、`packages/mcp-server/tests/dist/dist-smoke.test.ts` の 3 か所も手で直す。一覧を package.json から作らないのは、宣言が抜けたときに一覧も一緒に抜け、検査が抜けを見つけられなくなるため
- 意図した版上げ以外で `package-lock.json` の integrity が変わったら、サプライチェーンの事故として扱い、原因がわかるまでマージしない
