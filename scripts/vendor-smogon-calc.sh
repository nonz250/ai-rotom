#!/usr/bin/env bash
#
# vendor-smogon-calc.sh
#
# Build @smogon/calc from a commit of the upstream repository and place the
# compiled package under vendor/smogon-calc/.
#
# Usage: bash scripts/vendor-smogon-calc.sh [commit-sha]
#   Without an argument, the commit recorded as gitHead in
#   vendor/smogon-calc/package.json is rebuilt.
#
# The build follows the upstream release steps: install the locked devDependencies
# of calc/ and compile with its own tsc. Building the commit tagged as v0.12.0 this
# way reproduces the dist of the npm release byte for byte, except for the browser
# bundles and source maps that this script leaves out and the sourceMappingURL
# comments that point to them. Rerunning this script with the commit recorded in
# vendor/smogon-calc/package.json and checking `git diff --exit-code vendor/`
# therefore verifies the vendored files.

set -euo pipefail

readonly UPSTREAM_REPOSITORY='https://github.com/smogon/damage-calc.git'
readonly REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly VENDOR_DIR="${REPO_ROOT}/vendor/smogon-calc"
# 利用側が読むのは CommonJS のモジュール群と型定義だけ。
# ブラウザ向けの production.min.js、テスト、source map は配らない。
readonly EXCLUDED_BUILD_OUTPUTS=(
  'test'
  'production.min.js'
  'data/production.min.js'
)
readonly SHORT_SHA_LENGTH=7

if [[ $# -gt 1 ]]; then
  echo "usage: $0 [commit-sha]" >&2
  exit 1
fi
if [[ $# -eq 1 ]]; then
  COMMIT="$1"
else
  COMMIT="$(node -p "require(process.argv[1]).gitHead" "${VENDOR_DIR}/package.json")"
fi
readonly COMMIT

WORK_DIR="$(mktemp -d)"
readonly WORK_DIR
trap 'rm -rf "${WORK_DIR}"' EXIT

echo ">>> clone ${UPSTREAM_REPOSITORY} at ${COMMIT}"
git clone --quiet "${UPSTREAM_REPOSITORY}" "${WORK_DIR}/damage-calc"
git -C "${WORK_DIR}/damage-calc" checkout --quiet "${COMMIT}"
FULL_SHA="$(git -C "${WORK_DIR}/damage-calc" rev-parse HEAD)"
readonly FULL_SHA
readonly CALC_DIR="${WORK_DIR}/damage-calc/calc"

echo ">>> build calc/"
(
  cd "${CALC_DIR}"
  npm ci --ignore-scripts >/dev/null
  npx --no-install tsc -p .
)

for excluded in "${EXCLUDED_BUILD_OUTPUTS[@]}"; do
  rm -rf "${CALC_DIR}/dist/${excluded}"
done
find "${CALC_DIR}/dist" -name '*.map' -delete
# map を消したので、それを指す末尾の sourceMappingURL も外す。残すと Vite が
# 存在しない map を読みに行き、テストのたびにスタックトレースをログに出す。
node --input-type=module -e "
  import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
  import { join } from 'node:path';
  const [distDir] = process.argv.slice(1);
  for (const entry of readdirSync(distDir, { recursive: true })) {
    if (!entry.endsWith('.js')) continue;
    const path = join(distDir, entry);
    const source = readFileSync(path, 'utf8');
    writeFileSync(path, source.replace(/^\/\/# sourceMappingURL=.*$/m, ''));
  }
" "${CALC_DIR}/dist"

echo ">>> write ${VENDOR_DIR}"
rm -rf "${VENDOR_DIR}"
mkdir -p "${VENDOR_DIR}"
cp -R "${CALC_DIR}/dist" "${VENDOR_DIR}/dist"
cp "${CALC_DIR}/LICENSE" "${VENDOR_DIR}/LICENSE"

# 上流の package.json から、利用側の解決に要る項目だけを残す。dependencies の
# @types/node は型のためだけの宣言で、残すと古い版が入れ子でインストールされる。
node --input-type=module -e "
  import { readFileSync, writeFileSync } from 'node:fs';
  const [source, destination, sha, shortShaLength] = process.argv.slice(1);
  const upstream = JSON.parse(readFileSync(source, 'utf8'));
  const vendored = {
    name: upstream.name,
    version: upstream.version + '-git.' + sha.slice(0, Number(shortShaLength)),
    private: true,
    description: upstream.description,
    repository: upstream.repository,
    license: upstream.license,
    gitHead: sha,
    main: upstream.main,
    types: upstream.types,
  };
  writeFileSync(destination, JSON.stringify(vendored, null, 2) + '\n');
" "${CALC_DIR}/package.json" "${VENDOR_DIR}/package.json" "${FULL_SHA}" "${SHORT_SHA_LENGTH}"

echo "OK: vendored @smogon/calc at ${FULL_SHA}"
