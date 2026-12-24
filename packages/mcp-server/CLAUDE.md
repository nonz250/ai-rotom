# packages/mcp-server/

npm で配布する stdio 版の MCP サーバー。shared のロジックに `data/champions/` のデータを注入して動かす。

## core とパーティ保存系を分ける

パーティ保存系のツール `tools/party/` は `server.ts` にだけ登録し、`core-server.ts` から import しない。ファイルに書き込むので、core に混ざるとファイルを持たないリモート版で動かなくなる。

## 名乗る版

`core-server.ts` の `SERVER_VERSION` は、初期化でクライアントに名乗る版。利用者から報告を受けたときに、どの版が答えたのかを切り分ける手がかりになる。`package.json` の版と手でそろえ、ずれると `core-server.test.ts` が落ちる。

## データの読み込み

JSON は `data-store.ts` だけが import し、型と id から引く Map をそこで作る。名前から引く `NameResolver` と、入力の名前を解決する関数は `name-resolvers.ts` に置く。ツールは JSON を直接 import せず、この 2 つから受け取る。Map をツールごとに作ると、リモート版でリクエストのたびに作り直しになる。

## 配布物の検証

- `npm run test:dist` は repo の `node_modules` から dist を起動するので、利用者の環境で依存が解決できるかは確かめられない。それを確かめているのは `scripts/pack-and-install-smoke.sh` だけなので、CI から外さない
- `dependencies` を足したり外したりしたら、実行時の依存の一覧を持つ `scripts/verify-dist-bundle.sh`、`scripts/pack-and-install-smoke.sh`、`packages/mcp-server/tests/dist/dist-smoke.test.ts` の 3 か所も手で直す。一覧を package.json から作らないのは、宣言が抜けたときに一覧も一緒に抜け、検査が抜けを見つけられなくなるため
- 意図した版上げ以外で `package-lock.json` の integrity が変わったら、サプライチェーンの事故として扱い、原因がわかるまでマージしない
