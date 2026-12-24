# shared/

ポケチャンの対戦ロジック。依存の向きとランタイム依存の制限はルートの CLAUDE.md の「パッケージの境界」に従う。

## モジュールを足すとき

- 外から使う型と関数は `src/index.ts` から export する。mcp-server は alias でこの入口だけを参照する
- テストで JSON などの具象データを import しない。shared はデータを持たず DI で受けるので、必要ならモックを作る

## 既存の計算を使う

ツールが返す実数値は、mcp-server の `src/calc/damage-input.ts` の `resolvePokemon` で新しい計算機から出す。素早さの比較は `compareSpeed` にまとめてある。ツールで同じ計算が要るときは書き起こさずにこれを使う。結果がずれると、ツールごとに数値が食い違う。タイプ相性は、mcp-server の `src/calc/type-matchup.ts` で新しい計算機から出す。特性を反映した弱点と耐性は `src/calc/defensive-matchups.ts` で、特性と技の仕様を反映した攻撃範囲は `src/calc/offensive-matchups.ts` で出す。shared は計算機を import できないので、`classifyTypeMultipliers` などの分析は計算済みの倍率を引数で受ける。特性の効果を判定する表を shared に書かない。計算機と食い違うためである。ダメ計は shared に書かず、mcp-server の `src/calc/` から新しい計算機で計算する。

## 名前は NameResolver で照合する

名前の英数字は全角でも半角でも入力され、英語名のアポストロフィは、データが `’` で入力は `'` のことが多い。`NameResolver` は `normalizeName` で両方をそろえて照合するので、`nameJa === input` のような直接比較で名前を引かない。
