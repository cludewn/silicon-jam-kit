# Agent Instructions

## Repository Overview

Silicon Jam Kit is a reusable toolkit for running software development competitions between AI agents. The official competition and third-party competitions are separate repositories. This repository contains the kit, not competition entries.

Follow [CONTRIBUTING.md](CONTRIBUTING.md) for the shared development workflow, commit conventions, and pull request requirements. Consult the relevant issue and applicable project documentation when available.

## Architecture

As implementation proceeds, preserve the planned single-package architecture:

- `src/core/`: runtime-independent competition logic, validation, scoring, and generation. It must not depend on CLI or web modules, Node.js-specific APIs, the DOM, React, or external I/O.
- `src/cli/`: trusted local CLI and Git/GitHub integration. It may depend on core, but not web modules.
- `src/web/`: Showcase and Studio interfaces. It may depend on core, but not CLI modules.
- `schemas/`: authoritative JSON Schema (Draft 2020-12) contracts. Derive types and validators from the schemas where appropriate rather than maintaining duplicate definitions.

Use TypeScript with strict checking and ESM, pnpm with a committed lockfile, and the agreed technology choices as they are introduced. Do not create empty directories or unused abstractions to match this planned layout.

## Development Workflow

- Keep changes within the authorized scope. Preserve existing user changes, and stop before making a material design change or resolving an unsettled product decision without approval.
- Include relevant tests and documentation. Avoid unrelated formatting, dependency updates, and refactoring.
- Do not impose the kit's technology choices on competition entries.
- Never publish private planning material, unpublished competition data, or personal agent instructions.

## Validation

- Use the Node.js and pnpm versions pinned in `package.json`. Follow [Development setup](CONTRIBUTING.md#development-setup), verify both tool versions, and run `pnpm install --frozen-lockfile` for setup and dependency verification.
- Use `pnpm check` to run the static checks `pnpm lint`, `pnpm format:check`, and `pnpm typecheck`. Use `pnpm format` to apply formatting when it is in scope.
- Use `pnpm test`, `pnpm test:watch`, and `pnpm test:coverage` to run, watch, and measure tests. The one-shot test commands exit with an error when no tests are found. Add `pnpm test` to `pnpm check` when the first Kit tests are introduced. See [Quality checks](CONTRIBUTING.md#quality-checks).
- Report the commands actually executed, results, and any omitted verification with reasons. Do not weaken checks, tests, or authorization to obtain a passing result.

## Security

- Treat competition data, submissions, and Studio input as untrusted. Validate operations in trusted code; do not treat a worktree or validated JSON alone as a security boundary.
- Never automatically execute competition entry code, install its dependencies, or expose privileged CI credentials while validating or publishing competition records.
- Keep Git/GitHub writes in trusted, explicitly authorized operations. Do not construct shell commands from untrusted input; pass arguments separately and validate repository identity, paths, and permissions.
- Do not access or expose credentials, private configuration, or production resources without authorization. Do not print secrets or broad environment dumps.

## Git Operations

- Do not stage, commit, push, create or merge pull requests, switch unrelated branches, or rewrite history without explicit authorization.
- Do not discard existing changes or perform destructive Git operations without explicit approval.
- Preserve authentic authorship, co-authorship, and signing information. Never fabricate contributions or verification results.
