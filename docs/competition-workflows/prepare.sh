#!/usr/bin/env bash
# Run from the Kit root. Produce files only, without a remote or Git history.
set -euo pipefail
test "$(node --version)" = v26.15.1
test "$(pnpm --version)" = 12.30.1
pnpm build
lab=$(mktemp -d /tmp/jam-workflows.XXXXXXXX)
echo "Lab directory: $lab"
mkdir -p "$lab/.github/workflows" "$lab/kit"
cp docs/competition-workflows/{submission,pages}.yml "$lab/.github/workflows/"
cp docs/competition-workflows/probe*.mjs "$lab/"
npm pack --ignore-scripts --pack-destination "$lab" --silent
cd "$lab"
tar -xzf cludewn-silicon-jam-kit-0.0.0.tgz --strip-components=1 -C kit
cat >package.json <<'EOF'
{
  "private": true,
  "packageManager": "pnpm@12.30.1",
  "engines": { "node": "26.15.1" },
  "dependencies": { "@cludewn/silicon-jam-kit": "file:kit" }
}
EOF
printf '%s\n' 'node_modules/' '*.tgz' '/probe.json' '/state.json' '/probe-site/' >.gitignore
pnpm install --ignore-scripts
pnpm install --frozen-lockfile --ignore-scripts
node --test probe.test.mjs
