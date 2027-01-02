#!/usr/bin/env node
import { Argument, Command, CommanderError } from "commander";
import manifest from "../../package.json" with { type: "json" };
import { probeBase } from "../core/probe.js";
import { CliError, reportError } from "./diagnostics.js";

function parseProbeBase(value: string | undefined) {
  try {
    return probeBase(value);
  } catch {
    throw new CliError(
      2,
      "invalid-probe-base",
      "Expected a base such as /demo/.",
    );
  }
}

function showInformation(command: Command) {
  const { help, version } = command.optsWithGlobals<{
    help?: boolean;
    version?: boolean;
  }>();
  if (help) command.outputHelp();
  else if (version) process.stdout.write(manifest.version + "\n");
  return Boolean(help || version);
}

const program = new Command()
  .name("silicon-jam")
  .description("Operate a Silicon Jam competition.")
  // Parse all arguments before displaying help or version information.
  .helpOption(false)
  .option("-h, --help", "Display help for command.")
  .option("--version", "Show the installed Kit version.")
  .helpCommand(false)
  .exitOverride()
  .configureOutput({ writeErr: () => {} })
  .addHelpText("after", "\nExample: pnpm jam validate")
  .action(() => {
    if (program.args.length) {
      program.error("Unknown command.", {
        code: "commander.unknownCommand",
        exitCode: 2,
      });
    }
    if (!showInformation(program)) program.outputHelp();
  });

const validate = program
  .command("validate")
  .description("Validate local competition data from the competition root.")
  .option("-h, --help", "Display help for command.")
  .addHelpText(
    "after",
    "\nFrom the trusted competition root, run pnpm jam validate.",
  )
  .action(async () => {
    if (showInformation(validate)) return;
    const { validateLocal } = await import("./validate.js");
    const { jams, documents } = await validateLocal(process.cwd());
    process.stdout.write(
      `Local validation passed for ${documents} JSON document(s) across ${jams} Jam(s).\n` +
        "Scope: local records and partial Jam validation.\n" +
        "Repository identity, remote state, submission provenance, and prior revisions were not verified.\n",
    );
  });

const setup = program
  .command("setup")
  .description("Check the trusted operator environment and Git repository.")
  .option("-h, --help", "Display help for command.")
  .option("--check", "Run the read-only environment check.")
  .option(
    "--repository <owner/name>",
    "Also compare origin with this expected GitHub.com repository.",
    (value, previous: string | undefined) => {
      if (previous !== undefined) {
        throw new CliError(2, "usage", "Specify --repository at most once.");
      }
      return value;
    },
  )
  .addHelpText(
    "after",
    "\nFrom the trusted competition root, run pnpm jam setup --check.",
  )
  .action(async () => {
    const { check, repository } = setup.opts<{
      check?: boolean;
      repository?: string;
    }>();
    const { checkSetup, parseExpectedRepository } = await import("./setup.js");
    const expected =
      repository === undefined
        ? undefined
        : parseExpectedRepository(repository);
    if (showInformation(setup)) return;
    if (!check) throw new CliError(2, "usage", "Run pnpm jam setup --check.");

    const { messages, issues } = await checkSetup(process.cwd(), expected);
    for (const message of messages) process.stdout.write(message + "\n");
    for (const issue of issues) reportError(issue);
    if (issues.length) {
      process.exitCode = issues.some((issue) => issue.exitCode === 1) ? 1 : 3;
    } else {
      process.stdout.write(
        "Environment check passed. Scope covers local configuration and authentication status.\n" +
          "Repository authenticity and GitHub operation permissions remain unverified.\n",
      );
    }
  });

const probe = program
  .command("probe", { hidden: true })
  .addArgument(new Argument("[base]").argParser(parseProbeBase))
  .option("-h, --help", "Display help for command.")
  .action(async (base: string | undefined) => {
    if (showInformation(probe)) return;
    const { runProbe } = await import("./probe.js");
    await runProbe(base ?? parseProbeBase(undefined));
  });

// Unmatched operands at the root are command names. Subcommands remain strict.
program.allowExcessArguments();

try {
  await program.parseAsync();
} catch (error) {
  if (error instanceof CommanderError) {
    if (error.exitCode !== 0) {
      const messages: Record<string, string> = {
        "commander.unknownCommand": "Unknown command.",
        "commander.unknownOption": "Unknown option.",
        "commander.excessArguments": "Unexpected positional argument.",
        "commander.missingArgument": "Missing required argument.",
      };
      process.exitCode = reportError(
        new CliError(
          2,
          "usage",
          (messages[error.code] ?? "Invalid command or arguments.") +
            " Run pnpm jam --help for usage.",
        ),
      );
    }
  } else {
    process.exitCode = reportError(error);
  }
}
