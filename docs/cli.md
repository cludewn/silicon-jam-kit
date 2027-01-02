# Operator CLI

From a trusted competition root with the pinned Kit dependency and lockfile, set
the package script `"jam": "silicon-jam"` and use the installed CLI.

## Check the operator environment

```sh
pnpm jam setup --check
pnpm jam setup --check --repository example/competition
```

Run the check at the root of the trusted primary operator checkout. It checks
the running Node.js version, the installed native pnpm version, Git, GitHub
CLI, and `config.json`. Keep trusted tool directories on `PATH`. On Windows
the check runs `.exe` files directly. Use a preinstalled native pnpm binary
for this diagnosis. Script shims can bootstrap tools when asked for a version.

The optional `.silicon-jam/local.json` must be a regular JSON file outside Git
tracking. Its `operatorId` must name a person registered in `config.json` and
its optional `workspaceRoot` must be a nonempty path string. The check validates
that setting as text and leaves workspace paths untouched. The check rejects an
entry in the Git index even when the working-tree file is missing. A sparse
index entry covering the settings directory leaves the tracking state unknown.
Check from a checkout with that directory expanded.

A missing index is accepted only if Git reports no refs, including a resolved
HEAD. If a ref exists or the check cannot establish their absence, the tracking
state is unavailable and the command exits with code 3. This check covers the
current index and visible refs. It does not inspect HEAD's tree, reflogs, or
commit history.

Git can update a shared index file's timestamp while reading it. The check
stops as long as `sharedindex.*` files remain in the Git directory, even after
split index mode is disabled. To run the check, use an ordinary primary
checkout with its own intact index and no shared index files. A fresh clone in
a separate directory is one way to keep the original checkout for recovery.

Git must report the current directory as the worktree root and its real
`.git/` directory as both the Git directory and the common directory. Run the
check from the primary checkout if you use a linked worktree or a separate
Git directory. The check compares a single directly configured `origin` with
both effective `origin` URLs, including Git URL rewrites from trusted
configuration. It accepts GitHub.com HTTPS, `git@github.com:owner/name`, and
`ssh://git@github.com/owner/name` URLs, with an optional `.git` suffix. Use
`--repository` once to also compare with a repository name you know
independently. If the directly configured `origin` URL is missing, set the
local `remote.origin.url` to the intended GitHub.com repository before retrying.

The check ignores inherited Git command overrides such as `GIT_DIR`,
`GIT_CONFIG_COUNT`, and `GIT_CONFIG_GLOBAL`. It reads trusted Git configuration
under the resulting environment. Its Git operations read paths, URLs and the
index listing with filesystem monitoring and Git transport disabled. Run it
with stable, operator-controlled paths, tools and configuration. A matching
configuration gives local consistency evidence.
The index check requires Git with the `--no-lazy-fetch` and
`ls-files --sparse` options, and `for-each-ref --include-root-refs` when the
index is absent.
Repository authenticity, remote state and operation permissions require
separate evidence.

For stored GitHub.com authentication, the check first requires `gh auth status`
to advertise both `--no-refresh` and `--json`. It then asks for the active
account's status with refresh disabled. This status request can contact
GitHub.com. Unsupported versions, environment-selected tokens or a different
host, and ambiguous or unavailable status produce an unavailable-evidence
diagnostic. Specify fully qualified paths for credential discovery overrides
such as `GH_CONFIG_DIR` and `XDG_CONFIG_HOME`. Windows drive-relative and
root-relative paths are ambiguous for a child process with a different working
directory. An ambiguous configuration stops the check before starting GitHub
CLI. Child output is bounded and kept out of diagnostics. The check does
not create or update local settings or credentials. See the
[GitHub CLI auth status manual](https://cli.github.com/manual/gh_auth_status).

## Validate local competition data

```sh
pnpm jam --help
pnpm jam --version
pnpm jam validate --help
pnpm jam validate
```

Run `validate` in the directory containing `config.json`. It checks that file,
current Agent Profiles, and each Jam's local JSON records using the
[competition data contracts](data-contracts.md#stored-files). An initial
competition can have zero Jams. The CLI reads local edits and reports its results
in English. The competition's content language is configured separately.
Current Agent Profiles are checked once against their schemas and filenames.
Each Jam is checked using the Agent Profiles frozen in its own record.

The CLI looks for the documented record locations. It checks names within
record collections such as `agents/`, `feedback/` and `submissions/`. Entry
project directories, dependencies and scripts are outside the scan. Use regular
files and directories for records. Linked files or directories and nonportable
record names are rejected. JSON must use valid UTF-8 and satisfy the core input
limits. The CLI also limits each document to 3 MiB, the total to 64 MiB, the
number of documents to 4,096 and the number of listed directory entries to
16,384.

Each Jam uses partial validation. A competition in progress can omit the entire
collection of accepted submissions, which may still live on Entry branches.
If any submission is present, the full accepted history is required. A
published record requires all accepted submissions and all required judgments.
See [Jam snapshot validation](data-contracts.md#check-a-jam-snapshot).

The result covers local data, references and competition rules. Repository
identity, remote state, submission provenance and prior revisions remain
unverified. The command reads files in a trusted operator environment without
Git, GitHub CLI or network access.

Keep the competition directory and its ancestors stable while validation runs.
Use an operator-controlled directory where untrusted processes have no write
access. The CLI checks directory identities from the root to the target,
checks the opened file's identity, and rechecks paths before and after reading
file bytes or enumerating directory entries. Detected changes abort validation
and discard the result.

These checks are separate filesystem operations. A path can change while it is
being opened or between identity checks, and directory handles do not expose
an identity check through Node's directory API. The checks after opening reduce
the chance of consuming data from a replaced path. They cannot undo an open
or guarantee detection if a path is replaced and restored between checks.
The caller must provide a stable tree and ensure the operator's directory and
paths leading to it cannot be replaced by untrusted processes.

## Exit codes

| Code | Meaning                                                  |
| ---- | -------------------------------------------------------- |
| 0    | Success                                                  |
| 1    | Invalid data, configuration or state                     |
| 2    | Invalid command or arguments                             |
| 3    | Required environment, permission or evidence unavailable |
| 4    | Unexpected internal error                                |

The CLI checks the arguments before displaying help or version information.
Invalid arguments still return exit code 2 when either flag is present.

Failures print a diagnostic code and, when available, the logical document path
and the location within the JSON. Normal output goes to stdout and diagnostics
go to stderr.
