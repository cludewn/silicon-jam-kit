# M1 package and static site verification

[Issue #12](https://github.com/cludewn/silicon-jam-kit/issues/12) tests whether a competition repository can generate static pages from one installed Kit package. The `probe` command, tuple format, routes, counter and output layout are disposable experiments. The package remains private.

## Reproduce

Use Linux or WSL with Git, tar, the [pinned development tools](../CONTRIBUTING.md#development-setup), registry access or a warm cache, and the [system libraries required by Chromium](https://playwright.dev/docs/browsers). Run from the Kit root. The browser download can stay local to the checkout.

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm check
export PLAYWRIGHT_BROWSERS_PATH="$PWD/node_modules/.cache/ms-playwright"
pnpm exec playwright install --only-shell chromium
pnpm verify:package
git diff --check
```

`pnpm verify:package` runs `pnpm build` and [the distribution check](../scripts/verify-package.mjs). It prints the archive inventory and each browser result, then removes the temporary repository. For a separate archive to inspect, run `pnpm build`, `npm pack --dry-run`, `npm pack` and `tar -tzf cludewn-silicon-jam-kit-0.0.0.tgz`. Do not publish it.

1. TypeScript emits ESM for the CLI, core and Web. The build also copies the stylesheet. The verifier compares the npm dry run and actual tar entries with the explicit package file list and npm's metadata files.
2. A new Git repository outside the checkout gets a private manifest with only the local tarball as a direct dependency and a `jam` script pointing to `silicon-jam`. pnpm installs with lifecycle scripts disabled and checks the resulting consumer lockfile with a frozen install. The verifier checks the installed package location and removes the Kit checkout from the child process search path.
3. The installed CLI must show help and version without Git, gh or competition data. The verifier also checks argument errors with help or version flags present, missing and invalid records, the diagnostic for a missing probe fixture, and successful local validation with execution traps present.
4. All three successful consumer builds use the same regular `probe.json` file at the consumer root. An example input is `[["jams","001","Maze & map"],["agents","blue","Blue"]]`. The automated case includes Japanese text, an emoji and a literal closing title tag followed by a script tag.
   - The first build runs `pnpm jam probe /first/` without consumer Web configuration. The verifier checks the `/first/assets/` prefix in the Jam page and moves the output to `first-site/`.
   - The second build runs `pnpm jam probe /jam-demo/` with execution traps in the consumer and synthetic entry. The verifier checks that the traps remain untouched and moves the output to `standalone-site/`.
   - The third build repeats `pnpm jam probe /jam-demo/` with the same traps. The verifier creates `pnpm-workspace.yaml` with `packages: []` and sets `TMPDIR` to the consumer’s `tmp/` directory. The build must succeed without executing the consumer’s `postcss.config.mjs`, which would write an `unexpected-execution` marker and throw. The verifier checks the traps again.
5. [The browser check](../scripts/verify-site.mjs) mounts the third build’s `probe-site/` directory at `/jam-demo/` on loopback with no fallback. Only the expected directory indexes and generated assets are served. Chromium opens every URL directly with JavaScript disabled and enabled. With JavaScript enabled it clicks a counter, reloads, clicks again and follows links in both directions. The counter must survive client navigation. Browser errors, warnings, missing assets and requests outside the mount fail the check. Chromium blocks script preloads by policy with JavaScript disabled. The check accounts for this specific block and verifies the referenced files in both modes.

## Findings

The WSL Ubuntu run used Node.js 26.15.1, pnpm 12.30.1, npm 11.21.3 and Chromium 161.0.8219.4. All three consumer builds passed. The archive contained 13 files across these groups.

| Contents                  | Files                                                             |
| ------------------------- | ----------------------------------------------------------------- |
| Package metadata          | `package.json`, `LICENSE`, `README.md`, `README.ja.md`            |
| Executable and validation | `dist/cli/index.js`, `dist/core/probe.js`                         |
| Framework configuration   | `dist/web/react-router.config.js`, `dist/web/vite.config.js`      |
| Under `dist/web/app/`     | `entry.server.js`, `root.js`, `page.js`, `routes.js`, `style.css` |

The consumer had no direct React or Vite installation. The three pages at `/jam-demo/`, `/jam-demo/jams/001/` and `/jam-demo/agents/blue/` had distinct titles, matching Open Graph titles and headings before JavaScript ran. All page links included the mount prefix. CSS and module references resolved under `/jam-demo/assets/`. The script-like title remained text. Hydration, reloads and navigation passed without browser errors.

The consumer runs the [React Router Framework Mode prerenderer](https://reactrouter.com/how-to/pre-rendering), so React and React DOM 19.3.1, React Router and its build tooling 8.5.5, and Vite 8.4.5 are runtime dependencies of the Kit. The React types and Playwright are development dependencies. TypeScript stays at 6.0.3. The CLI resolves dependencies relative to the installed package and links those five directories into a fresh temporary app. This avoids writing into the installed package. When the temporary app sits inside the consumer workspace, Vite can discover PostCSS configuration in a parent directory. The [Kit Vite configuration](../src/web/vite.config.ts) sets `css: { postcss: {} }` inline to disable that search. The server entry runs only during the build.

With `ssr: false`, the Router [basename](https://reactrouter.com/api/framework-conventions/react-router.config.ts#basename) places prerendered documents under `build/client/jam-demo/`. Vite's [public base](https://vite.dev/guide/build.html#public-base-path) prefixes asset URLs, while the files are in `build/client/assets/`. Copying the whole client directory to a Pages project would put the HTML one level too deep and expose a fallback at the mount root. The CLI copies the requested indexes relative to the basename and the assets directory into a new `probe-site/`.

## Trust boundary and open work

- The CLI decodes UTF-8 strictly. Before validation was tightened, malformed bytes silently became replacement characters and escaped lone surrogates caused React hydration error #418. NUL, CR and CRLF changed during HTML parsing and produced duplicate Open Graph titles after hydration. The probe rejects these inputs. In Chromium, standalone LF and tabs survived in headings and metadata, though the browser collapsed whitespace in the displayed title. The verifier checks both title elements and Open Graph metadata after client navigation in both directions.
- The Web TypeScript project still allows Node.js declarations to reach browser code. Separate browser types from build and server types when implementing the production Web app.
- The CLI reads one bounded fixture and derives paths from validated collections and IDs. It never searches entry directories. A synthetic entry, a local dependency, install and build scripts, and Vite, Router and PostCSS configs were set up to leave a marker and fail if executed. No marker, entry lockfile or installed dependency directory appeared. The CLI also rejected a linked input and an existing output directory.
- The operator's root manifest, lockfile, installed tools, temporary storage and working environment must be trusted. The traps demonstrate specific cases. They provide no OS sandbox or protection against concurrent file replacement. All fixture titles are included in the client bundle. Use synthetic public data only.
- The fixture is limited to 8 KiB and 1–10 rows. The base supports one restricted project segment. Production schemas, publication filtering, localization, arbitrary URLs and update or recovery behavior remain open. A failed copy may leave partial output.
- The verifier creates a new consumer lockfile on each run. Transitive versions can change across runs. A real competition would keep its reviewed lockfile. Recheck the Router executable path, dependency links and output layout when upgrading.
- Actual GitHub Pages deployment, hosted CI, native Windows and macOS, other browsers and registry publication remain unverified. This check runs separately from `pnpm check`.
