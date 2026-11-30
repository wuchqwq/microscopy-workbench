# Public synthetic Golden Path

This is a bounded, automatically runnable lifecycle smoke for the DM-free image
provider. It is intentionally separate from the UI implementation: the test
uses the public stdio provider and the authenticated local Panel HTTP action
surface, not browser gestures.

## Clean installation

The release workflow's recommended environment is Ubuntu x86-64 with Node 22
and Python 3.13. A successful run in a different environment does not qualify
that release environment or any native desktop implementation.

Use a fresh Python environment outside any GMS-managed interpreter, then install
exactly the pinned image dependencies:

```sh
python -m venv .venv-microscopy
. .venv-microscopy/bin/activate
python -m pip install --only-binary=:all: -r requirements-images.txt
```

The repository records exact package versions; CI records the Python and
package versions in its artifact. For an offline run, prepare a platform-
specific wheelhouse once on a connected machine and carry that directory with
the source:

```sh
python -m pip download --only-binary=:all: -r requirements-images.txt -d wheelhouse/
python -m pip install --no-index --find-links=wheelhouse --only-binary=:all: -r requirements-images.txt
```

Do not replace these exact pins with ranges or silently install from a different
interpreter. A future release may add reviewed wheel hashes, but a historical
CI log is not a substitute for the current environment report.

Build once in the clean Node environment, then run the smoke with a new absolute
output directory:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
MICROSCOPY_PYTHON="$PWD/.venv-microscopy/bin/python" \
MICROSCOPY_SMOKE_OUTPUT="$PWD/analysis/golden-path-$(date +%Y%m%d-%H%M%S)" \
node dist/tests/golden-path-smoke.mjs
```

The command must print a JSON report with `result: "PASS"`. The output directory
contains `report.json`, `calls.json`, `environment.json`, the unchanged public
synthetic TIFF, the provider workspace/journals, and the exported files. CI
uploads this directory as `public-synthetic-golden-path` even when the job
fails, so a failed or interrupted run remains inspectable rather than being
replaced by a later result.

`environment.json` records the checked-out Git HEAD and whether the working
tree was dirty, along with OS, Node, Python and package versions. A dirty run is
evidence for that working tree, **not** an exact-commit PASS.

## Release evidence and gate limits

The `Release synthetic Golden Path` workflow runs on tag pushes, published or
prereleased GitHub Releases, and manual dispatch. It checks out the event SHA,
performs a clean Node/Python install, builds and runs this smoke on Ubuntu, and
uploads its install/build log, smoke log, exact checkout commit, workspace and
bounded `status.md` even on failure. The status is a run-specific artifact and
job summary; it does not mutate the historical status pages or prove an
untested platform. The regular scoped CI also runs this smoke when its science
boundary job is selected.

A workflow triggered by an already published Release cannot block or undo that
publication. Require a successful run on the exact candidate commit before
publishing and configure appropriate repository/tag protections separately.
Other operating systems, browser gestures, native desktop and algorithms not
covered by this smoke remain experimental for this release gate. The workflow
configuration is not itself proof that a run has passed.

For this PR update, GitHub reported that `main` requires the `CI scope gate` and
`F3b scope gate` status checks and enforces those branch rules for administrators;
the repository/inherited-ruleset query returned no rulesets. The branch
protection response did not report required pull-request reviews, and tag
protection was not verified. These settings do not establish a pre-publication
release gate: this workflow only runs after a tag push or Release event. Do not
claim it prevents an unverified release; maintainers still need to require the
exact candidate's passing checks before publishing and separately verify any
tag/release protections they rely on.

## What is and is not proven

The smoke proves one current public path: a generated float32 TIFF is opened,
shown in a Panel, analysed through live FFT, saved, closed, reopened from the
exact savepoint, read back with FFT reuse, and exported. It also checks the
source SHA-256 before and after the run. It does **not** establish FFT accuracy
for an experiment: the image is an analytic synthetic carrier and the report
explicitly marks experimental accuracy as `NOT_TESTED`. It does not qualify
browser gestures, native DM/GMS, material identification, physical units, or
real-specimen uncertainty.

A historical log or a previous report cannot be used as a new PASS. Each PASS
must come from the command above with a new output directory and inspectable
`report.json`; missing output, a failed command, or an unexecuted environment
is `FAIL`/`NOT_TESTED`, never a guessed success.
