# Build, packaging and tests

## 1. Toolchain

- Work on Billfold uses Node.js 26, the version in `.nvmrc`.
- Users of the package: every Node.js line that the Node.js project still maintains, from one code base (release
  schedule: https://github.com/nodejs/Release). Today that is 22 (from 22.18.0), 24 and 26. A line is added to
  `engines`, CI and the README when it is released, and dropped when it reaches its end of life: 22 on 2027-04-30,
  and 27 is added from 2027-04-22.
- If Node.js makes a breaking change to an API Billfold uses, Billfold keeps at most one line from before the change,
  and drops it as soon as the two newest lines both have the API after the change.
- Core is the package at the root of the repo. Each connector has its own repository (section 11). Until a connector
  has moved there, it is an npm workspace in `connectors/<id>/`.
- TypeScript, compiled by `tsc` only. No bundler. Node.js runs the development scripts (`.mts`) as they are.

## 2. Dependencies

Every version is exact, never a range, and `package-lock.json` is committed.

Runtime:

| Package | Used by | Why |
|---|---|---|
| `zod` | core, connectors | Schemas and runtime validation. |

Development (root `devDependencies`):

| Package | Why |
|---|---|
| `typescript` | Compiler. |
| `vitest`, `@vitest/coverage-v8` | Tests and coverage. |
| `fast-check` | Property tests, for example money conversion. |
| `oxlint`, `oxlint-tsgolint` | Lint, including the rules that read types. |
| `prettier` | Formatting. |
| `husky` | Runs format, lint and type check before a commit. |
| `marked`, `yaml` | Read the Markdown and YAML of `site/` in the test that checks it. |
| `@types/node` | Node types. |

Nothing is added to these lists without the project owner's approval by name. No mock HTTP library: tests use the
testkit's mock fetch.

## 3. Package layout and output

```
package.json
tsconfig.json            type check of everything, writes no files
tsconfig.build.json      the build
src/
  index.ts, index.mts    entry point for require, and for import
  testkit/
connectors/<id>/         a connector that has not moved to its own repository yet (section 11)
lint/                    our own lint rules and checks
bin/                     build, metrics, pack test and CI scripts
test/
dist/                    build output, not committed
```

- The library is compiled once, to CommonJS. `package.json` has no `"type"`.
- Each entry point has an `.mts` file beside its `.ts` file that hands on the same exports, so `import` and `require`
  in one process share one copy of the library. A second, ESM copy would give two copies of every class.
- Each entry point in `architecture.md` section 1 has an `exports` entry of this shape, added when the entry point
  exists:

```json
{
  ".": {
    "import": { "types": "./dist/index.d.mts", "default": "./dist/index.mjs" },
    "require": { "types": "./dist/index.d.ts", "default": "./dist/index.js" }
  }
}
```

`npm run build` removes `dist`, then runs `tsc -p tsconfig.build.json` once.

## 4. TypeScript configuration

`tsconfig.json` holds the compiler options and is the one place for them. `module` is `node20`, `target` and `lib` are
ES2023, and every strict option in `AGENTS.md` is on. `fetch` and the other web globals come from `@types/node`.

## 5. Lint rules

`.oxlintrc.json` holds the rules. Warnings fail.

- The type-aware rules are on. `any`, type assertions and `!` are errors.
- Our own rules, in `lint/rules.mts`: `billfold/no-recursion` (a function that calls itself by name; calls through
  `this` and mutual recursion inside one file are caught in review), `billfold/no-unknown`,
  `billfold/cognitive-complexity` (at most 10), `billfold/strict`.
- Size limits for library code and scripts: complexity 8, depth 3, 30 lines per function, 3 parameters, 15
  statements, 500 lines per file.
- The library does not read `process.env`, `Date.now` or `Math.random`. They are passed in.
- No import cycles. Core may not import a connector, and connectors import core only as `@billfold/server` and
  `@billfold/server/connector`, and never each other. The rule for this is added with the first connector.
- `lint/suppressions.mts` fails on a comment that switches a lint rule or the type check off.
- `lint/ascii.mts` fails on a character outside ASCII in any text file of the repo.
- `lint/site.mts` checks `site/` against the website's specification of that folder (`docs/oss-project-page.md` in
  BlueRival/website). `test/lint/site.test.mts` runs it, so a folder the website would refuse fails `npm test`.

## 6. Tests

Layers:

1. Unit tests next to each module's concern, in `test/unit/`. Pure functions with plain values; runtime parts with
   the mock fetch and the fake clock. Examples: money conversion, cursor encoding, retry delay computation, limiter
   window math, credential refresh with a mock `updateCredentials`, each mapper with each fixture.
2. Contract tests in `test/contract/`: core runtime and the testkit's suites with the testkit's fake connectors. A real
   connector is tested in its own repository (section 11).
3. Package tests: `npm run typecheck:package` builds the package, type checks the files in `test/consumer/` that load
   it by its name, with `import` and with `require`, and runs them. Each line of `test/consumer/misuse/` must fail to
   compile. `npm run test:pack` packs the package as `npm publish` would (`bin/pack-test.mts`), fails on any packed
   file that the `files` list in `package.json` does not allow and on any file that `exports` names but the package
   lacks, installs the packed file into an empty project (npm takes what it can from its cache), and loads each entry
   point there with `import` and with `require`. Then it runs there each `javascript` code block of
   `site/pages/overview/examples/`, the examples of the website's overview page, and fails when one does not print
   exactly its lines that start with `// ` (`bin/example-rules.mts`).
4. Live tests (`test/live/`, `npm run test:live`): opt-in, against vendor sandboxes, need env vars named in each
   connector's README. They settle unsettled specifics and record new fixtures (scrubbed). Never run in `npm test` or
   in CI by default.

Required cases for credential refresh (core), each with a fake clock and a mock `updateCredentials` over one saved text:

- two calls at once on one handle cause one vendor refresh;
- two handles with the same saved credentials, and a mock that locks, cause one vendor refresh, and both end with the new
  token;
- a `401` on a token that has not expired causes one vendor refresh and one retry;
- when the vendor refuses, the saved text is unchanged and the call returns `auth_required`;
- when `updateCredentials` throws, the call returns `unavailable` and the next call tries again.

Required cases for computed reports: a fixed set of ledger lines with known totals across two fiscal years, checking
trial balance balances, P&L net income, balance sheet equation (assets = liabilities + equity including retained and
current earnings), opening and closing GL balances, aging buckets on boundaries (0, 1, 30, 31, 90, 91 days).

Speed: the whole `npm test` stays under 10 seconds on a laptop; any single test over 100 ms is a defect. No real
timers, network or file system writes in unit tests.

Coverage: the threshold in `vitest.config.mts` is 100 percent of lines, branches, functions and statements.

## 7. Metrics

`metrics.json` at the root holds: line and branch coverage, test count, test run time, lint warning count
(target zero), unpacked package size (`npm pack --dry-run`; the compressed size differs between machines), open
vulnerabilities (the total of every severity that `npm audit` finds in the installed dependencies), and the OpenSSF Scorecard
score, read from its public API.
`npm run metrics` measures and fails when any metric is worse than recorded, with two exceptions. The run time of the tests
depends on the machine, so it is reported and does not fail. The package size does not fail before version 1.0.0, because a new
project grows from nothing; from 1.0.0 on it has a limit. The run time of a whole CI run is ratcheted in CI
instead (section 8). `npm run metrics -- --update` moves the bar of each metric
that is better, in the same commit.

## 8. CI

The checks, the release queue and the release are in the workflow that BlueRival's open-source projects share,
https://github.com/BlueRival/.github-oss. `.github/workflows/release.yml` calls it at an exact commit, and
`.github/workflows/approval.yml` wakes the queue when a pull request is approved or gets the label `release`.
`.github/pipeline.json` holds what is particular to this repository; `scripts/settings-rules.mts` in the shared repository describes every setting. A fault or
a gap in the shared workflow is an issue there, never a copy of it here.

On every pull request:

- The checks of the code (`check` in `.github/pipeline.json`) run on the version in `.nvmrc`.
- The tests, the check of the built package and the pack test (section 6) run on the oldest supported Node.js version
  and on every supported line (section 1).
- CodeQL, the dependency review and `npm audit` run. Coverage goes to Codecov.
- A run longer than `testTimeMinutes`, or a release longer than `releaseTimeMinutes`, gives a warning, never a failure.
  The test time never goes above 10 minutes.

Third-party actions are pinned to a commit SHA. The key of the release bot is the only secret; live tests do not run
in CI. SonarQube Cloud analyzes every push to main and every pull request by itself (`.sonarcloud.properties`).

The Scorecard workflow (`.github/workflows/scorecard.yml`) scores the repository on push to main, weekly, and when
branch protection changes, publishes the score, and uploads the results to code scanning.

## 9. Release

Versions 0.0.x are test releases: the owner has approved publishing them as needed to test packaging and deployment.
Version 0.1.0 is the first real release, not before M12, and is the owner's decision.

This repository releases one package, `@billfold/server`, from its root, tagged `v<version>`. One pull request at a
time:

1. A pull request declares one `change_scope` (revision, minor or major) and lists its change log entries.
2. It enters the release queue when someone who may approves its head commit: with the label `release` for internal work,
   with the review of an owner for work from the public (`CONTRIBUTING.md` has the roles). The queue puts the branch on top of `main` and adds one
   commit last. That commit
   raises the version and writes the change log. The queue merges when every required check passes.
3. The merge is tagged. The tag packs the package, signs its build provenance, publishes it with npm trusted
   publishing, creates the GitHub release, and asks the website to deploy.

To check a published package:
`gh attestation verify <file> --repo BlueRival/billfold --signer-repo BlueRival/.github-oss`.

The package `billfold`, in `pointer/`, only points to core. Its range `0.0.x` takes in every test release of core, so it
needs no release of its own until the minor version of core changes. The shared workflow cannot release it yet.

## 10. Documentation

- Root `README.md`: what Billfold is, a short host example in TypeScript and in plain JavaScript, the connector list with
  a capability table, and the license. `npm run docs:capabilities -- <folder>...` writes the table from the built
  connector packages in those folders, one column each. Run it when a connector's release changes what it can do.
- Each connector's `README.md`: app registration steps at the vendor, config fields, scopes, limits, known gaps.
- TSDoc on every public export.

## 11. Connector repositories and connector tests

Each connector lives in its own repository, `BlueRival/billfold-<id>-connector`, and is published as `@billfold/<id>`
(`architecture.md` section 1). This repository holds core only. The split makes the boundary between core and a
connector one that npm enforces: a connector reaches core only through what core publishes.

A connector repository:

- Meets the open-source standard in its own right, with one exception: the website folder `site/` stays in this
  repository, which holds a page per connector (standard item C13).
- Has `@billfold/server` as a peer dependency and, at an exact version, as a development dependency, installed from npm. It
  uses `@billfold/server/connector` to build and `@billfold/server/testkit` to test. It never copies code from core.
- Has the same toolchain, lint rules, TypeScript settings, metrics and release path as core, with its own
  `metrics.json`. A tag is `v<version>`.
- Holds its own `.agents/`: the decisions and unsettled items for that vendor (from `connectors.md`), and the vendor's
  research notes (from `vendors/`).

A change to the connector contract is made in core first and released as a version of core. Each connector repository
then moves to it in its own pull request. While core is in 0.x, a connector's peer range names one minor line.

Tests focus on one component. Core's tests use only the testkit's fake connectors and never import a real connector.
A connector's tests test that connector, not core. In a connector repository, lowest layer first:

1. Unit tests, most of the tests: each mapper, request builder, response classification, auth step and option, each
   with plain values or the testkit's mock fetch.
2. The connector contract suite (`connector-contract.md` section 10.1), on the connector's fixtures.
3. One or two happy-path tests through core: `connect` with the connector, the testkit's mock fetch and fake clock,
   then a read and a write through the handle. They prove the connector and core work together, not every case.
4. Live tests (`npm run test:live`), outside `npm test` and CI: the client suite (`connector-contract.md` section
   10.2) and the checks that settle unsettled specifics, against the vendor's sandbox.

Every automated test answers each vendor call from a mock: fixtures made from the vendor's documented samples, or
recorded from a sandbox and scrubbed. No automated test reaches a network.
