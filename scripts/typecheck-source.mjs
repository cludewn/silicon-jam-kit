import { basename, relative, resolve } from "node:path";
import process from "node:process";
import ts from "typescript";

const root = resolve(import.meta.dirname, "..");
const formatHost = {
  getCanonicalFileName: (filename) => filename,
  getCurrentDirectory: () => root,
  getNewLine: () => ts.sys.newLine,
};

function reportDiagnostics(diagnostics) {
  if (diagnostics.length === 0) return;
  process.stderr.write(ts.formatDiagnostics(diagnostics, formatHost));
  process.exitCode = 1;
}

const config = ts.getParsedCommandLineOfConfigFile(
  resolve(root, "src/tsconfig.json"),
  { noEmit: true },
  {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) =>
      reportDiagnostics([diagnostic]),
  },
);

if (config) {
  const program = ts.createProgram({
    rootNames: config.fileNames,
    options: config.options,
    projectReferences: config.projectReferences,
    configFileParsingDiagnostics: ts.getConfigFileParsingDiagnostics(config),
  });

  // Type references can add declarations even when automatic type inclusion is disabled.
  const sourceFiles = program.getSourceFiles();
  const nodeTypes = sourceFiles.find(
    (file) =>
      file.isDeclarationFile &&
      /[\\/]node_modules[\\/]@types[\\/]node[\\/]/.test(file.fileName),
  );
  const reactTypes = sourceFiles.find(
    (file) =>
      file.isDeclarationFile &&
      /[\\/]node_modules[\\/]@types[\\/]react(?:-dom)?[\\/]/.test(
        file.fileName,
      ),
  );
  const domTypes = sourceFiles.find(
    (file) =>
      program.isSourceFileDefaultLibrary(file) &&
      /^lib\.dom(?:\.[^.]+)*\.d\.ts$/.test(basename(file.fileName)),
  );

  for (const [name, file] of [
    ["Node.js (@types/node)", nodeTypes],
    ["DOM", domTypes],
    ["React", reactTypes],
  ]) {
    if (!file) continue;
    process.stderr.write(
      `src/tsconfig.json includes ${name} declarations: ${relative(root, file.fileName)}\n`,
    );
    process.exitCode = 1;
  }

  reportDiagnostics(ts.getPreEmitDiagnostics(program));
}
