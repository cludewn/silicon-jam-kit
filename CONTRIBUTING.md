# Contributing to Silicon Jam Kit

<p align="center">
  <strong>English</strong> | <a href="./CONTRIBUTING.ja.md">日本語</a>
</p>

Contributions are welcome. These guidelines apply to the kit itself, not to competition entries or independently operated competitions.

## Issues

Search existing issues before opening a new one. Use the [issue forms](https://github.com/cludewn/silicon-jam-kit/issues/new/choose).

- **Bug report:** describe the problem, expected behavior, steps to reproduce, and environment.
- **Feature request:** explain the problem or need before proposing a solution.
- **Task:** describe an objective and observable acceptance criteria.

Use an English sentence-case title without a trailing period. Do not use a Conventional Commits prefix in issue titles. Open an issue for new features, significant defects, design changes, or substantial refactoring. Minor changes and routine dependency updates do not require a separate issue when a pull request is sufficient.

Discuss significant changes to the public interface, architecture, or security boundaries before implementation. Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## Development setup

Install [Node.js 26.15.1 LTS](https://nodejs.org/en/blog/release/v26.15.1) and [pnpm 12.30.1](https://pnpm.io/blog/releases/12.30.1) using your preferred tool manager or the official distributions. Use a single environment for Git, Node.js, and pnpm. If you work in WSL, use the tools installed in your Linux distribution.

From the repository root, check that `node --version` prints `v26.15.1` and `pnpm --version` prints `12.30.1`, then install from the lockfile.

```sh
pnpm install --frozen-lockfile
```

To use the pinned pnpm version without installing it globally, run these commands with the npm bundled with Node.js.

```sh
npm exec --yes --package=pnpm@12.30.1 -- pnpm --version
npm exec --yes --package=pnpm@12.30.1 -- pnpm install --frozen-lockfile
```

When you add or change dependencies, include the updated `pnpm-lock.yaml` in the same change.

## Quality checks

- `pnpm lint` runs ESLint with type-aware rules for Kit TypeScript. Warnings fail the check.
- `pnpm format` applies Prettier formatting. `pnpm format:check` checks the same files without writing changes.
- `pnpm typecheck` checks three strict TypeScript projects without emitting files. Core uses ECMAScript standard types. The CLI, tests, and Vitest config use Node.js types. Web has a separate project with DOM, React, and Vite types.
- `pnpm test` runs `*.test.ts` and `*.spec.ts` under `src/` and `tests/` once. `pnpm test:watch` reruns affected tests as files change.
- `pnpm test:coverage` runs the tests once and reports V8 coverage for Kit source under `src/` in `coverage/`, with no minimum thresholds.
- `pnpm check` runs lint, the format check, type checking, and tests in that order.
- `pnpm build` compiles the M1 prototype into `dist/`. Separately, `pnpm verify:package` builds it, inspects the npm tarball, installs it in a temporary consumer, and tests the generated site in Chromium. See [package verification](docs/package-ssg.md) for Linux and WSL prerequisites and limitations.

The `CI` workflow runs on pushes to `main` and pull requests targeting `main`. Each of the following jobs starts with `pnpm install --frozen-lockfile` after tool setup.

- `Static Checks` runs `pnpm lint`, `pnpm format:check`, and `pnpm typecheck` on Linux, Windows, and macOS.
- `Test` runs `pnpm test` on the same three operating systems. Each matrix reports a separate result per OS.
- `Build` installs Chromium headless shell and its system dependencies on Linux, then runs `pnpm verify:package`, which includes `pnpm build`.

Maintainers verify the check names and reporting source on GitHub before requiring any checks in a ruleset.

The `Dependency Review` job runs for pull requests targeting `main` and fails if a new dependency has a known vulnerability rated moderate or higher. The CodeQL advanced setup scans the Kit's JavaScript and TypeScript on pushes to `main`, pull requests targeting `main`, and weekly. The scan requires no build or project dependency installation. Confirm that CodeQL default setup is inactive before using advanced setup. Add the Dependency Review requirement and CodeQL merge protection only after verifying successful checks and CodeQL result uploads on GitHub.

Dependabot checks pnpm dependencies and GitHub Actions weekly. It groups routine minor and patch updates by ecosystem and opens a separate pull request for each major update. Security updates are handled separately from these routine groups. Dependencies use exact versions, and Actions use full commit SHAs with release version comments. Review Dependabot pull requests and merge them manually after the applicable checks pass.

Dependabot's weekly version updates include SHA-pinned GitHub Actions. GitHub currently generates no Dependabot alerts for these Actions. Alongside alert-driven security updates, check upstream security advisories and update pinned SHAs as needed.

The TypeScript project that checks core rejects Node.js, DOM, and React declarations even when loaded through another file.

The checks exclude `.local/`, dependency directories, generated output such as `coverage/` and `dist/`, and competition entries under `jams/`. Prettier also skips the generated pnpm lockfile. ESLint resolves relative module paths from the importing file to check Kit layer boundaries. It applies the same restrictions to static imports, re-exports, import types, and dynamic imports with literal paths. Core also has restrictions on runtime-specific modules and globals.

`pnpm test` and `pnpm test:coverage` exit with an error when no tests are found. The coverage report measures Kit source under `src/` exercised by Vitest. It excludes the separate tarball and browser checks.

## Development workflow

1. Start from an up-to-date `main` branch with a clean working tree.
2. Create a branch for one logical change. Use `<type>/<description>`, with a lowercase, hyphen-separated English description, such as `feat/studio-import`.
3. Implement the change, including relevant tests and documentation. Keep unrelated changes separate.
4. Run the applicable checks and review the diff. Record what was verified, what was not, and why.
5. Open a pull request against `main` and address review feedback. Keep the branch up to date when necessary.

Preserve the existing behavior and architecture unless the change intentionally modifies them. Avoid speculative abstractions and unnecessary dependencies. Keep worktrees outside the repository directory. Keep local notes, experiments, and private material out of version control.

The English documentation is authoritative. Keep the English and Japanese versions in sync in the same pull request when changing a bilingual document.

## Commits

Use [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/) for pull request titles and commits merged into `main`. It is also recommended for local commits; not every intermediate review-fix commit must conform.

```text
<type>[(scope)][!]: <description>
```

<!-- prettier-ignore -->
| Type | Purpose |
| --- | --- |
| `feat` | Add or extend a feature |
| `fix` | Fix a defect |
| `docs` | Change documentation |
| `style` | Change code formatting without changing behavior |
| `refactor` | Improve internal structure without changing observable behavior |
| `perf` | Improve performance |
| `test` | Add or update tests |
| `build` | Change build or packaging tooling |
| `ci` | Change CI/CD configuration |
| `chore` | Other maintenance, including routine dependency updates |
| `revert` | Revert a previous change |

The scope is optional. Use a meaningful lowercase scope, such as `core`, `cli`, `studio`, or `showcase`. Write a concrete English description in the imperative, normally starting with a lowercase letter and without a trailing period or emoji. Aim for 72 characters or fewer; do not exceed 100 characters in a manually authored header.

Examples:

- `feat(cli): add jam initialization`
- `fix(core): reject duplicate entry identifiers`
- `docs: update the installation guide`

For non-obvious changes, include a body explaining the reason and relevant constraints. For breaking changes, use `!` in the header together with a `BREAKING CHANGE:` footer describing the impact and migration.

Use accurate authorship and attribution. Add a `Co-authored-by` trailer only for genuine co-authorship, with the correct name and email. Do not report checks or contributions that did not occur. Signing commits is welcome but not required.

## Pull requests

Each pull request should address a coherent, independently reviewable change. Include the tests and documentation necessary for that change. Split unrelated changes rather than grouping them for convenience, but do not divide one indivisible change merely to increase the number of pull requests.

Use the pull request template:

- **Summary:** explain the purpose and motivation. If the pull request completes an issue, put `Closes #N` on its own line at the end of this section. For related work that does not complete the issue, use `Refs: #N` as a non-closing reference.
- **Changes:** describe the main changes.
- **Verification:** identify the checks actually performed and their results, plus relevant checks not performed and the reasons.

Use an English Conventional Commits title and write the pull request body in English. Include additional context, such as migration steps or screenshots, only when relevant. Never include secrets or undisclosed vulnerability details.

The `PR Title` workflow validates the title's structure and 100-character limit and warns above the recommended 72 characters. Editing the title triggers a fresh check. Review the wording and scope in the pull request, and verify the final squash commit message before merging.

Before requesting review, check the complete diff and provide a stable review target. Maintainers arrange an independent review of their own changes before pushing them for public review. When an agent implements a change, perform that review in a separate context. Contributors are not required to use an AI tool. If a review identifies problems, address them with follow-up commits and repeat the relevant checks. Substantive changes, including conflict resolution, require renewed review when appropriate.

You can use CodeRabbit for an optional supplementary review of public pull requests in the Kit repository. Follow the usual independent review process and required CI checks. To start a CodeRabbit review manually, select **Trigger review** in the CodeRabbit status comment when available, or post `@coderabbitai review` as a pull request comment.

For unpublished branches, rebasing or amending is acceptable when useful. On published or shared branches, prefer additional commits and merge changes from `main` when an update is needed. Avoid force-pushing or rewriting shared history.

The kit uses squash merging into `main`. The maintainer reviews the final changes, required checks, applicable independent review, final commit message, and legitimate attribution before merging. Once the repository is initialized, submit changes through pull requests instead of pushing directly to `main`.

## Licensing

By submitting a contribution, you agree that it may be distributed under the project's [MIT License](LICENSE), and confirm that you have the right to submit it. Preserve applicable third-party notices and license terms. Disclose third-party material that introduces additional obligations.
