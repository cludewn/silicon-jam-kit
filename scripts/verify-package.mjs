import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve, sep } from "node:path";
import process from "node:process";
import { verifySite } from "./verify-site.mjs";

const kit = resolve(import.meta.dirname, "..");
const manifest = JSON.parse(await readFile(join(kit, "package.json"), "utf8"));
const consumer = await mkdtemp(join(tmpdir(), "kit consumer-"));
const base = "/jam-demo/";
const rows = [
  ["jams", "001", "Maze & map"],
  ["agents", "blue", "青🍣 </title><script>throw Error()</script>"],
];

// Do not inherit the Kit checkout's binary search paths or package settings.
const env = {
  HOME: process.env.HOME,
  PATH: process.env.PATH.split(delimiter)
    .filter((dir) => !dir.startsWith(kit + sep))
    .join(delimiter),
};
function run(file, args, cwd = consumer) {
  return execFileSync(file, args, {
    cwd,
    env,
    encoding: "utf8",
    timeout: 120_000,
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
}

function pack() {
  const expected = [
    "LICENSE",
    "README.md",
    "README.ja.md",
    "package.json",
    ...manifest.files,
  ].sort();
  assert.equal(manifest.private, true);
  for (const path of manifest.files) {
    assert.match(
      path,
      /^dist\/(cli|core|web(?:\/app)?)\/[\w-]+(?:\.[\w-]+)*\.(js|css)$/,
    );
  }
  const args = [
    "pack",
    "--json",
    "--ignore-scripts",
    "--pack-destination",
    consumer,
  ];
  const [dry] = JSON.parse(run("npm", [...args, "--dry-run"], kit));
  assert.deepEqual(dry.files.map((file) => file.path).sort(), expected);
  const [packed] = JSON.parse(run("npm", args, kit));
  const files = run("tar", ["-tzf", packed.filename]).split("\n").sort();
  assert.deepEqual(
    files,
    expected.map((path) => "package/" + path),
  );
  process.stdout.write(
    `${packed.filename} (${packed.size} bytes)\n${files.join("\n")}\n`,
  );
  return packed.filename;
}

async function plantTraps() {
  const entry = join(consumer, "jams/001/entries/blue");
  const marker = join(consumer, "unexpected-execution");
  const trap = `import {writeFileSync} from "node:fs";
    writeFileSync(${JSON.stringify(marker)}, "unexpected");
    throw new Error("Unexpected execution");`;
  await mkdir(join(entry, "dependency"), { recursive: true });
  for (const directory of [consumer, entry]) {
    for (const config of [
      "vite.config.mjs",
      "react-router.config.js",
      "postcss.config.mjs",
    ]) {
      await writeFile(join(directory, config), trap);
    }
  }
  for (const directory of [entry, join(entry, "dependency")]) {
    await writeFile(join(directory, "index.js"), trap);
    await writeFile(
      join(directory, "package.json"),
      JSON.stringify({
        name: directory === entry ? "entry-probe" : "dependency-probe",
        version: "1.0.0",
        type: "module",
        main: "index.js",
        scripts: { postinstall: "node index.js", build: "node index.js" },
        dependencies:
          directory === entry
            ? { "dependency-probe": "file:./dependency" }
            : {},
      }),
    );
  }
  return () => {
    for (const path of [
      marker,
      join(entry, "node_modules"),
      join(entry, "pnpm-lock.yaml"),
      join(entry, "package-lock.json"),
    ]) {
      assert.equal(existsSync(path), false, path);
    }
  };
}

function expectFailure(pattern) {
  assert.throws(
    () =>
      execFileSync("pnpm", ["jam", "probe", base], {
        cwd: consumer,
        env,
        stdio: "pipe",
        timeout: 120_000,
      }),
    pattern,
  );
}

try {
  const tarball = pack();
  run("git", ["init", "--quiet"]);
  await writeFile(
    join(consumer, "package.json"),
    JSON.stringify({
      private: true,
      type: "module",
      packageManager: manifest.packageManager,
      scripts: { jam: "silicon-jam" },
      devDependencies: { [manifest.name]: "file:" + tarball },
    }),
  );
  run("pnpm", ["install", "--ignore-scripts"]);
  run("pnpm", ["install", "--ignore-scripts", "--frozen-lockfile"]);
  const installed = await realpath(
    join(consumer, "node_modules", manifest.name),
  );
  assert.ok(installed.startsWith(consumer + sep));
  for (const name of Object.keys(manifest.dependencies)) {
    assert.equal(existsSync(join(consumer, "node_modules", name)), false);
  }

  const input = join(consumer, "probe.json");
  const output = join(consumer, "probe-site");
  for (const character of ["\ud800", "\udfff", "\0", "\r", "\r\n"]) {
    await writeFile(
      input,
      JSON.stringify([["jams", "001", "a" + character + "b"]]),
    );
    expectFailure(/Invalid probe row/);
    assert.equal(existsSync(output), false);
  }
  // Replacement decoding would leave a valid JSON string and pass validation.
  await writeFile(input, Buffer.from('[["jams","001","a\xffb"]]', "latin1"));
  expectFailure(/ERR_ENCODING_INVALID_ENCODED_DATA/);
  assert.equal(existsSync(output), false);

  await writeFile(input, JSON.stringify(rows));
  run("pnpm", ["jam", "probe", "/first/"]);
  const first = await readFile(join(output, "jams/001/index.html"), "utf8");
  assert.match(first, /href="\/first\/assets\//);
  await rename(output, join(consumer, "first-site"));

  const assertUntouched = await plantTraps();
  run("pnpm", ["jam", "probe", base]);
  assertUntouched();
  await rename(output, join(consumer, "standalone-site"));

  // Let Vite discover the consumer workspace above the temporary build root.
  await writeFile(join(consumer, "pnpm-workspace.yaml"), "packages: []\n");
  env.TMPDIR = join(consumer, "tmp");
  await mkdir(env.TMPDIR);
  process.stdout.write(run("pnpm", ["jam", "probe", base]) + "\n");
  assertUntouched();
  await verifySite(output, base, rows);

  expectFailure(/EEXIST.*probe-site/);
  await rename(input, join(consumer, "original.json"));
  await symlink("original.json", input);
  expectFailure(/regular probe.json/);
  assertUntouched();
  process.stdout.write(
    "Verified tarball, independent builds, static pages, hydration and negative cases.\n",
  );
} finally {
  await rm(consumer, { recursive: true, force: true });
}
