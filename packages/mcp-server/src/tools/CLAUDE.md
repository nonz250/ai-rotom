# packages/mcp-server/src/tools/

## 置き場所は返すもので決める

- 特定の 1 件を返すなら `info/`
- 条件に合う複数件を返すなら `search/`
- 数値を計算して返すなら `calc/`
- 複数の情報を合わせて判断材料を返すなら `analysis/`
- ファイルに保存するなら `party/`。登録先は `server.ts` で、それ以外は `core-server.ts` に登録する

## 入力

- 入力は `tool-input.ts` の `toolInput` で作り、`registerTool` で登録する。項目の一覧や `z.object` のまま渡すと、知らない項目がエラーを表示せずに取り除かれ、AI が項目名や書く場所の間違いに気付けない。`toolInput` は登録の関数の外で呼ぶ。中で呼ぶと、リモート版でリクエストのたびに作り直しになる
- ポケモンを `attacker` や `party` のようなオブジェクトで受け取るツールは、技構成を計算に使わなくても、`unusedMovesInputSchema` で `moves` を受け取る。外すと、保存したパーティのメンバーをそのまま渡せない
- 文字列・配列・record には上限を付ける。リモート版は 1 リクエストの CPU 時間に上限があり、入力の大きさがそのまま処理時間に響く
- 名前は `nameInputSchema`、パーティは `.min(MIN_PARTY_MEMBERS).max(MAX_PARTY_MEMBERS)`、ポケモンごとの技は `movesByPokemonSchema` で受ける。名前が見つからないと全候補との編集距離を計算するので、`z.string()` のまま受けない
- 引数の `moves` でポケモンごとの技を受けるツールは、`calc/specified-moves.ts` の `resolveMovesMap` に `myParty` を渡し、`moves` の説明に `SPECIFIED_MOVES_KEY_DESCRIPTION` を足す。パーティにいないポケモンの技を無視して結果を返すと、AI が名前の誤りに気付けない
- 引数全体の要素数は `core-server.ts` の `MAX_TOOL_INPUT_ELEMENTS` で SDK が先に打ち切る。これより大きな正当な入力を持つツールを足すなら、値を見直す
- ダメージの計算にだけ効くポケモンの状態は `damagePokemonSchema`、`pokemonWithMovesSchema`、`pokemonWithPriorityMovesSchema` で受け、ダメージを計算しないツールの `pokemonSchema` に足さない。受け付けると、指定が結果に反映されたと AI が誤解する
- 行動順は `turnOrder` の入力でだけ決め、素早さから決めない。ツールの素早さは対戦中の補正を掛ける前の実数値なので、実際の行動順と合わないことがある
- 双方向のダメージを計算するツールは、壁や急所のように片方の攻撃だけに関わる条件を `conditionsSchema` で受けず、どちらのポケモンかを指定させる。そのまま受けると、両方の攻撃に掛かる
- 相手の技を先制技の一覧にだけ使うツールは、相手のポケモンを `pokemonWithPriorityMovesSchema` で受ける。`pokemonWithMovesSchema` で受けると、相手から受けるダメージも計算されると AI が誤解する
- 攻撃範囲を調べるツールのポケモンは、技の指定だけを足した `coveragePokemonSchema` で受ける。`pokemonWithMovesSchema` で受けると、攻撃範囲に関わらない状態の指定まで反映されたと AI が誤解する
- 技構成を省略すると習得技すべてを計算するツールは、`MovesRequirement` を受けて `assertMovesSpecified` を呼ぶ。リモート版では moves が必須になる

## 処理

- ダメ計は新しい計算機で行い、名前の解決を含めて入力を `calc/damage-input.ts` で変える。ツールごとに書くと、ツールによって受け付ける名前がずれる
- 新しい計算機で 1 技のダメージと確定数を出すときは `calc/move-damage.ts` の `calculateMoveDamage` を使う。変化技や計算できない技のエラーと確定数の文面をツールごとに書くと、ツールによって結果がずれる
- 攻撃するとフォルムが変わるポケモンは、渡されたフォルムのまま計算機に渡す。攻撃するときの能力は計算機が選ぶ。ツールで差し替えると、受けるダメージと、結果に載せる名前や実数値まで変わる
- 新しい計算機で全技を比べるときは `calc/all-moves-damage.ts` の `calculateAllMoveDamages` を使う。候補にする技と、結果から外す技をツールごとに決めると、ツールによって並ぶ技がずれる
- 最大ダメージの技だけを返すツールは、`calc/all-moves-damage.ts` の `calculateMaxDamageMove` を使う。`calculateAllMoveDamages` を使うと、返さない技の確定数まで計算して CPU 時間が延びる。`calculateMaxDamageMove` は一撃必殺の技を比較から外すので、説明に `MAX_DAMAGE_MOVE_DESCRIPTION` を足す
- 新しい計算機でタイプ相性を出すときは `calc/type-matchup.ts` を使う。ツールごとに計算機のタイプ表を引くと、複合タイプの倍率の掛け方やタイプのない技の扱いがツールによってずれる
- ポケモンの弱点と耐性を出すときは `calc/defensive-matchups.ts` を使い、説明に `describeDefensiveMatchups` の文を足す。ツールごとに書くと、省略された特性の扱いと弱点の基準がずれる。`calc/defensive-matchups.ts` の関数は、倍率を小数第 3 位までに丸めて返す。条件の判定には丸める前の値を使うので、ツールで丸めたり、返った倍率で判定し直したりしない
- 攻撃側のタイプで取れる最大の倍率も `calc/defensive-matchups.ts` の `maxDefensiveTypeMultiplier` で出し、説明に `describeMaxDefensiveTypeMultiplier` の文を足す。`calc/type-matchup.ts` で出すと、防御側の特性が反映されず、ダメージ計算と食い違う
- 持てる特性ごとにタイプ相性の条件を判定するときは `calc/defensive-matchups.ts` の `matchAbilities` を使い、説明に `describeMatchedAbilities` の文を足す。`assumedAbility` で特性を 1 つに決めると、特性が 2 つ以上あるポケモンを特性なしで判定してしまう
- 技の攻撃範囲を出すときは `calc/offensive-matchups.ts` を使い、説明に `OFFENSIVE_MATCHUPS_DESCRIPTION` を足す。`calc/type-matchup.ts` はタイプだけの相性なので、フリーズドライのような技の仕様や、技のタイプを変える特性が反映されず、ダメージ計算と食い違う
- 省略された特性を 1 つに決めるときは `calc/assumed-ability.ts` の `assumedAbility` を使う。`resolvePokemon` が返す特性は 1 つ目で補ってあるので、弱点と攻撃範囲の判定や、攻撃側のタイプで取れる最大の倍率に使わない
- 新しい計算機で計算するツールの説明には、`calc/damage-assumptions.ts` の前提の文を足す。ツールごとに書き写すと、前提を変えたときにツールによって説明がずれる
- 入力の名前は `name-resolvers.ts` の `resolve*Id` で解決する。ツールごとに書くと、受け付ける名前と、見つからないときのエラーがツールによってずれる
- 持ち物を結果に使わないツールで、持ち物を注意書きの判定にだけ使うときは、`resolveItemId` ではなく `findItemId` で引く。`resolveItemId` で引くと、結果に使わない持ち物の誤りで全体がエラーになる
- ツールから他のツールの `register*Tool` を呼ばない。共通の処理が要るなら shared に出す

## 応答

- 成功は `withHint` で返す。末尾に次のツール呼び出しを促す文面を足すためで、エラーには付けない
- ダメージを計算するツールは、`damageNotices` の結果を `withNotices` で返す。メガシンカ前の計算であることや、天候が入っていないこと、メガシンカ後の姿と違う特性や持ち物で計算すること、省略された特性をどれで計算したかを知らせないと、AI が前提を誤解する。`attackers` には、ダメージを与える側として計算するポケモンだけを渡す
- 最大ダメージの技だけを返すツールは、選んだ技の結果を `calc/damage-notices.ts` の `oneHitKnockOutNotices` に渡し、その注意書きも返す。命中率を考えていないことを知らせないと、AI が一撃必殺の技で必ず倒せると誤解する
- 弱点か攻撃範囲を出すパーティの分析ツールは、`calc/damage-notices.ts` の `preMegaAnalysisNotices` の結果を `withNotices` で返す。メガシンカ前の姿で調べたことを知らせないと、AI がメガシンカ後の弱点や攻撃範囲と誤解する
- 攻撃範囲を出すツールは、`calc/coverage-notices.ts` の注意書きを `withNotices` で返す。覚える技のデータがないポケモンがいることを知らせないと、AI がどのタイプにも抜群を取れないと誤解する
- 覚える技からダメージ計算の候補や先制技を出すツールも、`calc/coverage-notices.ts` の注意書きを返す。覚える技のデータがないポケモンは、ダメージも先制技も空になるので、知らせないと AI がダメージを与えられないと誤解する
- 弱点と耐性、技の攻撃範囲、攻撃側のタイプで取れる最大の倍率を出すツールは、`calc/assumed-ability.ts` の `unadjustedAbilityNotices` の結果を `withNotices` で返す。特性の補正を入れていないことを知らせないと、AI がタイプ相性だけの倍率を特性込みと誤解する
- エラーは `toErrorResponse` で返し、`isError` を自前で書かない
- AI クライアントに見せてよい文面は `UserFacingError` で投げる。それ以外の例外は固定の文面に置き換わる
- 複数技のダメ計は `summarizeMoveDamages` で要約する。乱数の配列を全技ぶん返すと AI のコンテキストを圧迫するので、乱数の内訳は単発のダメ計でだけ返す

## ツールを足したら

README の「利用可能な MCP ツール」に追記する。
