# Local competition validation

From a trusted competition root with the pinned Kit dependency and lockfile, set
the package script `"jam": "silicon-jam"` and use the installed CLI.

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
