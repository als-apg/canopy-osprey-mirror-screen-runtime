# Releasing a Screen IR contract step

This runbook releases one additive change to the Screen IR contract across the four repos that
carry it: the spec, the SDK, this runtime and the converter. It is for maintainers. It lives at the
root of the runtime repo, outside `docs/`, so it is not part of the published docs.

Every step comes twice:

- **Local**: the release done on one machine with nothing pushed. The spec gets a local tag, the
  SDK packs are built and served from a local registry, the runtime installs them, and the
  converter vendors the schema from the local tag.
- **Publish**: the same release made public when the work ships. It pushes and uploads exactly
  what the local steps produced, and builds nothing new.

Each step names the repo it runs in, the commands and the result you should see. If a step does not
give that result, stop. Do not work around it: see [Correcting this runbook](#correcting-this-runbook).

## Values for a release

Set these once per shell. The values shown are examples: spec 0.4.0 / SDK
0.3.1-als.30, released with the untagged variant of step 1.

```bash
export SPEC=<canopy-spec checkout>
export SDK=<canopy-sdk-js checkout>
export RT=<canopy-screen-runtime checkout>
export CONV=<pydm-converter-tool checkout>
export RELEASES=<directory outside every repo>  # keeps the packs and the scratch tags for good
export RECORD=$RELEASES/RELEASE-LOG.md           # the release record (last section)
export TAG=v0.4.0-als.16         # spec release tag: v<spec version>-als.<n>
export TAGS=$RELEASES/canopy-spec-provisional/$TAG.git  # the repo that holds $TAG: $SPEC, or the scratch clone (step 1, untagged)
export OLD=0.3.1-als.29          # SDK version the runtime pins today
export V=0.3.1-als.30            # new SDK version: the next free 0.3.1-als.<n>
export PACKS=$RELEASES/canopy-sdk-js/$V
export PORT=4887                 # local registry port: a free one (step 4)
export SPEC_MIRROR=https://github.com/als-apg/canopy-osprey-mirror-spec.git
export SDK_MIRROR=als-apg/canopy-osprey-mirror-sdk-js
```

The commands are written for zsh. Brace a variable that is followed by `:`
(`"${REF}:path"`): in zsh, `$REF:s` is a history modifier and the command quietly reads nothing.

Rules that hold for every step:

- `$PACKS` is outside every worktree, and nothing in it is ever rebuilt. The publish steps upload
  these exact files. If they are lost, take the redo path.
- The SDK's `spec:sync` and `spec:check` scripts run unchanged. They accept only a release tag. For
  a local tag, they are pointed at `$TAGS` through env-scoped git config (step 2). Do not copy spec
  files by hand, and do not edit the scripts.
- An ALS tag never goes to `origin` (the SLAC repos). It goes to the `alsapg` mirror, and only at
  publish.
- The release only moves the contract. Converter registry entries for new props
  (`widget-registry/*.json`) belong to the converter change that uses them, not to this runbook.

## 1. Spec: change and tag

**Repo:** canopy-spec (`$SPEC`).

### Local

1. Make the change: schema or widget definitions, a conformance case per new field, and a
   `CHANGELOG.md` entry under the release's heading. Then run:

   ```bash
   cd $SPEC
   uv run --locked tools/check.py
   ```

   Expected: `W widget definitions, C conformance cases, 0 problems`, exit 0. `C` is the count of
   conformance cases the newest `CHANGELOG.md` entry states: `(156, from 49 in 0.3.0)` in 0.4.0.

2. Check that the version files already name the release, and that the tree is clean:

   ```bash
   grep -n '^version' pyproject.toml     # version = "0.4.0" for TAG v0.4.0-als.16
   grep -n '^## ' CHANGELOG.md | head -1  # ## 0.4.0
   git status --porcelain                 # no output
   ```

   Expected: both versions equal `$TAG` without the `v` and the `-als.<n>`. The status prints
   nothing. Commit anything outstanding first.

3. Check that the tag is free, here and on the mirror:

   ```bash
   git tag -l "$TAG"                                  # no output
   git ls-remote --tags "$SPEC_MIRROR" "refs/tags/$TAG"  # no output
   ```

   Expected: both print nothing. If either prints a line, take the next `-als.<n>`.

4. Create the annotated tag. Do not push it.

   ```bash
   git tag -a "$TAG" -m "canopy-spec ${TAG#v} (ALS build)"
   git rev-parse "$TAG^{commit}" HEAD
   ```

   Expected: the two hashes are equal. Write the tag and the commit in the release record.

#### Untagged variant

Use it when the spec repo must not be tagged yet: the release name is provisional and
the real one is chosen when the work ships. The tag then lives only in a scratch bare
clone outside every repo, and `$TAGS` names that clone in steps 2 and 6. Items 1 and 2 above are
unchanged. In place of items 3 and 4:

```bash
SCRATCH=$RELEASES/canopy-spec-provisional/$TAG.git
COMMIT=$(git -C $SPEC rev-parse HEAD)          # the commit item 2 found clean
git -C $SPEC tag -l "$TAG"                      # no output
git ls-remote --tags "$SPEC_MIRROR" "refs/tags/$TAG"   # no output
test -e "$SCRATCH" && echo taken                # no output
git clone --bare --no-tags --single-branch -b "$(git -C $SPEC branch --show-current)" $SPEC "$SCRATCH"
git -C "$SCRATCH" tag -a "$TAG" "$COMMIT" -m "canopy-spec ${TAG#v} (ALS build, provisional, local only)"
git -C "$SCRATCH" rev-parse "$TAG^{commit}"    # equals $COMMIT
export TAGS=$SCRATCH
```

Expected: the three checks print nothing, and the last hash equals `$COMMIT`. `$SPEC` gets no tag.
Write the provisional tag, the commit and the scratch clone's path in the release record. Never
reuse a provisional name that was already built or released: take the next `-als.<n>`.

At publish, the maintainers name the release. If the name is the provisional `$TAG` and the commit is
unchanged, tag `$SPEC` with it (item 4 above) and publish as below. Any other name or commit is a
redo: the SDK lock records the provisional tag.

### Publish

1. Push the branch that carries the tagged commit to the mirror, and open its PR against `osprey`:

   ```bash
   git push alsapg HEAD
   gh pr create -R als-apg/canopy-osprey-mirror-spec --base osprey
   ```

   Merge it **by merge commit only**. A squash or rebase merge puts different commits on `osprey`,
   so the tag would name a commit `osprey` does not contain.

2. After the merge, check that the tagged commit is on `osprey`, then push the tag:

   ```bash
   git fetch alsapg
   git merge-base --is-ancestor "$TAG^{commit}" alsapg/osprey && echo on-osprey
   git push alsapg "refs/tags/$TAG"
   git ls-remote --tags "$SPEC_MIRROR" "refs/tags/$TAG^{}"
   ```

   Expected: `on-osprey`, then the `ls-remote` line shows the same commit as
   `git rev-parse "$TAG^{commit}"`. Pushing a tag runs no workflow in the spec mirror: its only
   workflow, `check.yml`, runs on pushes and PRs to `main`.

## 2. SDK: take the spec tag

**Repo:** canopy-sdk-js (`$SDK`).

### Local

The stock scripts fetch `https://github.com/als-apg/canopy-osprey-mirror-spec.git` with their own
`git fetch`. Env-scoped git config redirects that URL to `$TAGS`, which holds the local tag
(`$SPEC`, or the scratch clone of step 1's untagged variant). The redirect lasts for one command
and changes no file.

```bash
cd $SDK
pnpm install --frozen-lockfile   # only if node_modules is missing; re-running is harmless
GIT_CONFIG_COUNT=1 \
GIT_CONFIG_KEY_0="url.$TAGS.insteadOf" \
GIT_CONFIG_VALUE_0="$SPEC_MIRROR" \
  pnpm --filter @slaclab/canopy-screen-ir run spec:sync "$TAG"
GIT_CONFIG_COUNT=1 \
GIT_CONFIG_KEY_0="url.$TAGS.insteadOf" \
GIT_CONFIG_VALUE_0="$SPEC_MIRROR" \
  pnpm --filter @slaclab/canopy-screen-ir run spec:check
git status --porcelain
```

Expected:

- `spec:sync` and `spec:check` both exit 0.
- Within `packages/screen-ir`, only `spec/` and `spec.lock.json` changed, plus
  `src/widgets.generated.ts` when the release adds or removes a widget. With the same widgets,
  that file stays byte-identical, as it did for v0.3.0 and v0.4.0-als.1; v0.4.0-als.16 added ten
  widgets to it. Other uncommitted work in
  the SDK tree also shows in the status: leave it alone, and commit only
  the `packages/screen-ir` paths.
- In `spec.lock.json`, `ref` is `$TAG`, `commit` equals `git -C $TAGS rev-parse "$TAG^{commit}"`, and
  `repo` is still `als-apg/canopy-osprey-mirror-spec`.

Commit it like the precedent `chore(screen-ir): take canopy-spec 0.3.0`. The SDK's pre-commit hook
runs prettier on the staged files. `.prettierignore` keeps it out of `spec/`; to confirm that, run
the `spec:check` command above once more after the commit. Expected: exit 0, `spec/` still byte-identical to the tag.

### Publish

Nothing is re-synced. Once the spec tag is on the mirror (step 1, Publish), run the stock check
**without** the redirect, so it fetches from the mirror:

```bash
cd $SDK
pnpm --filter @slaclab/canopy-screen-ir run spec:check
```

Expected: exit 0. That shows the mirror's tag names the same commit and bytes the lock recorded. If
it fails, an invariant broke: take the redo path.

## 3. SDK: version, test, pack

**Repo:** canopy-sdk-js (`$SDK`). The packs go to `$PACKS`.

### Local

1. Bump the lockstep version from `$OLD` to `$V`, as the precedent
   `chore(release): 0.3.1-als.10 (ALS build, not for upstream)` did. That means the `version` field
   in the root `package.json` and in all six `packages/*/package.json`, plus the
   `(currently <version>)` phrase in `README.md`:

   ```bash
   cd $SDK
   sed -i '' "s/\"version\": \"$OLD\"/\"version\": \"$V\"/" package.json packages/*/package.json
   sed -i '' "s/currently $OLD/currently $V/" README.md
   grep -c "\"version\": \"$V\"" package.json packages/*/package.json
   ```

   Expected: each of the 7 files reports `1`. Commit it as
   `chore(release): $V (ALS build, not for upstream)`. The pre-commit hook typechecks the whole
   workspace. Write the commit hash in the release record: the packs are built from it.

2. Run the tests and the tarball check on that commit. `pnpm test` runs the whole suite, so on
   a shared host make sure no other suite is running:

   ```bash
   git status --porcelain          # no output: the packs must match the commit
   pnpm test
   ./scripts/check-package-tarballs.sh
   ```

   Expected: `pnpm test` (it builds first) exits 0. `check-package-tarballs.sh` prints no
   `::error::` and exits 0.

   If the release commit is made later, the status is not empty: it lists the bump, the step 2 sync
   and any other release edits. Then the packs are built from that working tree. Write "built from
   the working tree at `<HEAD>`" in the release record, change nothing in the tree until the
   release commit is made from exactly that tree, and record its hash when it is made. When the
   tree also carries other uncommitted edits, record them by the sum of their diff, so the commit
   that lands them can be checked against the packs:

   ```bash
   git diff -- <their paths> | shasum -a 256   # write it in "$PACKS/BUILT_FROM" with HEAD and the paths
   ```

   If those edits change before they are committed, the packs no longer match any commit: take the
   redo path with the next `$V`. Never repack the same `$V`.

3. Build the six packs into the durable directory, and record their sums:

   ```bash
   mkdir -p "$PACKS"
   find "$PACKS" -maxdepth 1 -name '*.tgz'   # no output: never overwrite kept packs
   pnpm --filter './packages/*' pack --pack-destination "$PACKS"
   cd "$PACKS"
   shasum -a 512 slaclab-*.tgz > SHA512SUMS
   shasum -a 512 -c SHA512SUMS
   ```

   Expected: six files, `slaclab-canopy-{charts,client,react,screen-ir,shell,vite}-$V.tgz`, and
   `shasum -c` prints `OK` for all six. Pack with pnpm, never `npm pack`: pnpm puts `LICENSE.md` in
   each pack and turns `workspace:` ranges into real versions. Write the directory and the sums in
   the release record.

Do not tag the SDK locally. The tag is created at publish, on the commit recorded in item 1.

### Publish

Invariant: the mirror release carries the **kept** `.tgz` files and `SHA512SUMS` from `$PACKS`,
byte for byte. Never repack: a new pack of the same commit need not have the same bytes, and the
runtime lockfile pins the sha512 of the kept ones.

1. Check, just before shipping, that the version is still free and that the kept bytes are intact:

   ```bash
   git ls-remote --tags https://github.com/$SDK_MIRROR.git "refs/tags/v$V"   # no output
   gh release view "v$V" -R "$SDK_MIRROR"                                     # release not found
   npm view "@slaclab/canopy-client@$V" version                               # no output (E404)
   (cd "$PACKS" && shasum -a 512 -c SHA512SUMS)                               # six OK
   gh api "repos/$SDK_MIRROR/actions/permissions" --jq .enabled               # false
   ```

   Expected: as commented. If the tag, the release or the npm version exists, or a sum fails, take
   the redo path.

2. What `release.yml` does on a tag push. On `push` of a `v*` tag, the SDK's
   `.github/workflows/release.yml` checks that every `packages/*/package.json` version equals the
   tag. It then runs `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm test` and
   `scripts/check-package-tarballs.sh`, and publishes every package to npmjs.com with
   `pnpm -r publish --no-git-checks` (OIDC trusted publishing). ALS builds must never reach npm.
   They don't, because Actions is disabled on the mirror: the check above prints `false`. If it
   prints `true`, stop: pushing the tag would try to publish to npm. Never push an ALS tag to
   `origin` either.

3. Land the release commit on the mirror's `osprey` (a merge commit or a fast-forward, so the
   commit recorded in Local item 1 stays on `osprey`). Then tag that commit and push the tag:

   ```bash
   cd $SDK
   git tag -a "v$V" <release commit> -m "canopy-sdk-js $V (ALS build)"
   git push alsapg "refs/tags/v$V"
   ```

   Expected: `git ls-remote --tags https://github.com/$SDK_MIRROR.git "refs/tags/v$V^{}"` shows the
   release commit.

4. Upload the kept files as the mirror release, as earlier `-als.<n>` releases were:

   ```bash
   cd "$PACKS"
   gh release create "v$V" -R "$SDK_MIRROR" --verify-tag --title "$V" \
     --notes "ALS build of canopy-sdk-js; spec $TAG. Install: see the runtime's RELEASING-IR.md." \
     slaclab-*.tgz SHA512SUMS
   gh release view "v$V" -R "$SDK_MIRROR" --json assets --jq '[.assets[].name]'
   ```

   Expected: seven assets, the six packs and `SHA512SUMS`.

## 4. Serve the packs from a local registry

**Repo:** none. It runs in `$PACKS`, outside every repo. The registry serves the runtime install
(step 5).

The runtime's pin bump is not a frozen install, so pnpm needs packuments (the per-package version
metadata), not just tarballs. The local registry is verdaccio with its storage under `$PACKS`. It
has no uplinks, so it never mixes in npm's `@slaclab` versions. Consumers send only the `@slaclab`
scope to it.

### Local

1. One-time setup per version: write the config.

   ```bash
   mkdir -p "$PACKS/registry"
   cat > "$PACKS/registry/config.yaml" <<'YAML'
   storage: ./storage
   auth:
     htpasswd:
       file: ./htpasswd
       max_users: 1
   uplinks: {}
   packages:
     '@slaclab/*':
       access: $all
       publish: $authenticated
       unpublish: $authenticated
     '**':
       access: $all
       publish: $authenticated
   log: { type: stdout, format: pretty, level: warn }
   YAML
   ```

2. **The command each consumer starts itself.** Run it in its own terminal and leave it running
   while you install. It needs Node 24 or later, first on `PATH`:

   ```bash
   pnpm dlx verdaccio@7.2.0 --config "$PACKS/registry/config.yaml" --listen "127.0.0.1:$PORT"
   ```

   If no terminal stays open (a script runs the release), start it detached instead,
   with its log next to the config:

   ```bash
   cd "$PACKS/registry"
   nohup pnpm dlx verdaccio@7.2.0 --config "$PACKS/registry/config.yaml" --listen "127.0.0.1:$PORT" \
     > "$PACKS/registry/verdaccio.log" 2>&1 < /dev/null & disown
   ```

   Before starting it, check that `$PORT` is free. The registry of an earlier version may still be
   running there, and it answers the ping too, so a ping alone does not tell you which one you
   reached:

   ```bash
   lsof -nP -iTCP:$PORT -sTCP:LISTEN   # no output
   ```

   If it prints a line, set `$PORT` to the next free port above it and use that one in step 5
   too. Expected after the start: `curl -s http://127.0.0.1:$PORT/-/ping` prints `{}`. The first
   start downloads verdaccio, so give it a moment before the ping.

3. One-time per version: put the kept packs into the registry. `npm publish <file>` uploads the
   file as it is, so the registry serves the kept bytes. The user and password are local to this
   registry and protect nothing.

   ```bash
   cd "$PACKS"
   TOKEN=$(curl -s -X PUT -H 'content-type: application/json' \
     -d '{"name":"release","password":"local-only"}' \
     "http://127.0.0.1:$PORT/-/user/org.couchdb.user:release" \
     | node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).token')
   for t in slaclab-*.tgz; do
     npm publish "$t" --registry "http://127.0.0.1:$PORT/" --tag latest \
       "--//127.0.0.1:$PORT/:_authToken=$TOKEN"
   done
   ```

   Expected: six `+ @slaclab/canopy-<name>@$V` lines. Check every packument against the kept
   bytes:

   ```bash
   for n in charts client react screen-ir shell vite; do
     curl -s "http://127.0.0.1:$PORT/@slaclab%2fcanopy-$n" \
       | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).versions['$V'].dist.integrity"
     echo "sha512-$(openssl dgst -sha512 -binary slaclab-canopy-$n-$V.tgz | base64)"
   done
   ```

   Each pair of lines is equal.

After that, a consumer only starts the command in item 2. The storage persists in `$PACKS/registry`.

### Publish

The registry is not published. Someone installing from the published release first downloads the
packs into an empty `$PACKS` and checks them:

```bash
mkdir -p "$PACKS" && cd "$PACKS"
gh release download "v$V" -R "$SDK_MIRROR"
shasum -a 512 -c SHA512SUMS
```

Expected: six `OK`. Then items 1–3 above, unchanged.

## 5. Runtime: bump and install the pin

**Repo:** canopy-screen-runtime (`$RT`). The registry from step 4 must be running.

### Local

1. Bump every `@slaclab/canopy-*` range from `^$OLD` to `^$V` in the four manifests that carry
   them, as the precedent `chore(deps): SDK 0.3.1-als.10 (ALS build, not for upstream)` did:

   ```bash
   cd $RT
   sed -i '' "s/\"^$OLD\"/\"^$V\"/" packages/runtime/package.json packages/codegen/package.json \
     packages/widgets/package.json apps/viewer/package.json
   grep -rn "$OLD" packages/*/package.json apps/*/package.json   # no output
   ```

   Then move `SDK_VERSION` in `apps/viewer/src/caqtdmFixtures.test.ts` to `$V`. That test checks
   the installed `@slaclab/canopy-screen-ir` version and validates every converted caQtDM fixture
   against its schema, so it fails after the install until the constant matches:

   ```bash
   sed -i '' "s/const SDK_VERSION = '$OLD';/const SDK_VERSION = '$V';/" apps/viewer/src/caqtdmFixtures.test.ts
   grep -n "SDK_VERSION = '$V'" apps/viewer/src/caqtdmFixtures.test.ts   # one line
   ```

2. Install through the local registry, for the `@slaclab` scope only:

   ```bash
   pnpm install --config.@slaclab:registry=http://127.0.0.1:$PORT/
   grep -c '127.0.0.1\|localhost' pnpm-lock.yaml
   ```

   Expected: the install exits 0. In `pnpm-lock.yaml`, only the `@slaclab/canopy-*` entries move
   from `$OLD` to `$V`, and the `grep -c` prints `0`. The runtime depends on four of the six packs
   (client, react, screen-ir and shell). Charts and vite never appear in the lockfile. Check each
   of the four integrities against the kept `.tgz`:

   ```bash
   for n in client react screen-ir shell; do
     grep -A1 "^  '@slaclab/canopy-$n@$V':" pnpm-lock.yaml | grep -o 'sha512-[^}]*' | tr -d ' '
     echo "sha512-$(openssl dgst -sha512 -binary "$PACKS/slaclab-canopy-$n-$V.tgz" | base64)"
   done
   ```

   Each pair of lines is equal.

3. Run the full runtime suite:

   ```bash
   pnpm test
   ```

   Expected: exit 0, including `ScreenPage.version.test.tsx` and `ScreenRenderer.fixtures.test.tsx`.
   Documents declaring schema 1.0 and 1.1 still load, and the existing IR fixtures render as
   before. The suite's output does not name passing files, so run those two by name to see them
   pass:

   ```bash
   (cd apps/viewer && pnpm exec vitest run src/pages/ScreenPage.version.test.tsx)
   (cd packages/runtime && pnpm exec vitest run src/render/ScreenRenderer.fixtures.test.tsx)
   ```

   Commit the four manifests, `pnpm-lock.yaml` and `apps/viewer/src/caqtdmFixtures.test.ts` as
   `chore(deps): SDK $V (ALS build, not for upstream)`.

### Publish

Push the runtime branch after the SDK release exists (step 3, Publish). Nothing is reinstalled: the
lockfile already pins the kept bytes. To check, anyone can install from the published packs: step 4
Publish, then `pnpm install --frozen-lockfile --config.@slaclab:registry=http://127.0.0.1:$PORT/`.
Expected: exit 0 with no lockfile change.

## 6. Converter: re-vendor the schema

**Repo:** pydm-converter-tool (`$CONV`, with its virtualenv at `$CONV/.venv`). A fresh `$CONV`
worktree has no virtualenv: create it with `uv sync --locked --extra dev` (in `$CONV`).

### Local

1. Byte-copy the schema from the spec commit. Take it from a commit, never from a working tree.
   `$REF` is the commit that step 1 tagged, as its row in the release record names it. Use the
   commit, not `$TAG`: when a tag of that name is fetched from the mirror (a release made
   elsewhere under the same name), the local `$TAG` is replaced and names another commit.

   ```bash
   cd $CONV
   REF=<the commit of step 1's release-record row>
   git -C $TAGS rev-parse "$TAG^{commit}"   # compare with $REF; a difference is reported in the record
   shasum -a 256 pydmconverter/ir/data/screen-ir.schema.json   # the "from" sha
   git -C $SPEC show "${REF}:screen-ir/screen-ir.schema.json" > pydmconverter/ir/data/screen-ir.schema.json
   git -C $SPEC show "${REF}:screen-ir/screen-ir.schema.json" | cmp - pydmconverter/ir/data/screen-ir.schema.json
   shasum -a 256 pydmconverter/ir/data/screen-ir.schema.json   # the "to" sha
   ```

   Expected: `cmp` prints nothing, and the "to" sha is not
   `e3b0c442...` (the sum of an empty file, which an unbraced `$REF:` writes in zsh). Write both
   shas in the release record, and the `$TAG` commit when it is not `$REF`. With step 1's untagged
   variant, `$TAGS` is the scratch clone, and `$SPEC` holds no tag at all.

2. Update the sha in two places:
   - `pydmconverter/ir/data/VENDORED_SCHEMA.md`: the `screen-ir.schema.json` row of the
     "Vendored files" table, and the ALS sentence in the "Pinned source" section. That sentence
     names the mirror commit (`git -C $SPEC rev-parse --short "$REF"`) and `$TAG`, for example
     "at `6eca5ee`, its tag `v0.4.0-als.16`".
   - `tests/ir/test_vendored_data.py`: the `"screen-ir.schema.json"` value in `PINNED`.

   ```bash
   NEW=$(shasum -a 256 pydmconverter/ir/data/screen-ir.schema.json | cut -d' ' -f1)
   grep -c "$NEW" pydmconverter/ir/data/VENDORED_SCHEMA.md tests/ir/test_vendored_data.py
   ```

   Expected: `1` for each file, and the old sha appears in neither. When the "from" and "to" shas of
   item 1 are equal (the release changed widget definitions but not the schema), only the "Pinned
   source" sentence changes: `grep -c` still prints `1` for each file, and the record says the
   schema is unchanged.

3. Byte-copy the widget definitions of the same commit, which the IR tests validate converter
   output against:

   ```bash
   for f in $(git -C $SPEC ls-tree --name-only "$REF" screen-ir/widgets/); do
     git -C $SPEC show "${REF}:$f" > "tests/ir/data/spec-widgets/$(basename "$f")"
   done
   shasum -a 256 tests/ir/data/spec-widgets/*.json
   ```

   In `tests/ir/test_spec_widget_keys.py`, update the shas in `PINNED` and the commit in the
   comment above it. A new widget definition gets a row there. Delete the copy and the row of a
   removed one.

4. Run the converter's IR tests:

   ```bash
   QT_QPA_PLATFORM=offscreen .venv/bin/python -m pytest tests/ir
   ```

   Expected: all pass. If converter output no longer validates, fix the converter output or change
   the spec. Never widen only the converter's copy (`VENDORED_SCHEMA.md`, "Re-vendoring"). The full
   default suite is
   `QT_QPA_PLATFORM=offscreen .venv/bin/python -m pytest` (the caQtDM tests start Qt, which needs
   no display only with the offscreen platform).

Registry entries (`widget-registry/*.json`) for the new props are not part of this step.

### Publish

Once the spec tag is on the mirror, check that the vendored bytes are the mirror tag's bytes, then
push the converter branch:

```bash
cd $CONV
git -C $SPEC fetch alsapg "refs/tags/$TAG"
git -C $SPEC show FETCH_HEAD:screen-ir/screen-ir.schema.json | cmp - pydmconverter/ir/data/screen-ir.schema.json
git -C $SPEC rev-parse --short "FETCH_HEAD^{commit}"
```

Expected: `cmp` prints nothing, and the mirror commit printed last is the one the "Pinned source"
line names. A difference means an invariant broke: take the redo path.

## Publish invariants

The publish steps hold only while all of these hold:

1. **The exact tagged spec commit is pushed.** The spec PR lands by merge commit only, so the tag
   names a commit on `osprey`.
2. **The kept bytes are uploaded.** The mirror release carries the `.tgz` files and `SHA512SUMS`
   from `$PACKS`, which lives outside every worktree, and nothing is repacked.
3. **The names are still free at ship.** Just before pushing, `$TAG` is not on the spec mirror,
   and `v$V` is neither a tag nor a release on the SDK mirror nor a version on npm.
4. **No workflow publishes an ALS build.** Actions on the SDK mirror is disabled, so `release.yml`
   does not run on the tag push, and no ALS tag goes to `origin`.

## Redo path

When any invariant fails (a name is taken, the spec PR could not land by merge commit, the kept
packs are lost, or a sum or `cmp` check fails), never move a tag, force-push or replace a release
asset. Pick the next free name instead (`-als.<n+1>` for the spec tag, the SDK version, or both)
and run the local steps again in this order:

1. **Tag**: step 1 Local, a new `$TAG` on the commit that will land.
2. **Sync**: step 2 Local, with the new `$TAG`.
3. **Packs**: step 3 Local with a new `$V` and a new, empty `$PACKS`, then step 4 Local.
4. **Pin**: step 5 Local, from the previous `$V` to the new one.
5. **Re-vendor**: step 6 Local, from the new `$TAG`.

Then publish as above. Record the redo as new rows in the release record.

## Correcting this runbook

If a step does not work as written, find the command that does, and change the step's text in this
file so the next release can follow it as written. Say so in the row of `$RECORD` for that step.

## Release record

`$RECORD` is a Markdown file kept outside every repo. It gets one row per step run: the date, the
release, the step, the repo, and the values the step produced (tag, commit, SDK version, pack
directory and sums, vendored sha).
