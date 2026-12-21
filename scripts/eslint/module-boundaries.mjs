import { isBuiltin } from "node:module";
import { dirname, relative, resolve, sep } from "node:path";

const sourceRoot = resolve(import.meta.dirname, "../../src");
const forbiddenLayers = {
  core: ["cli", "web"],
  cli: ["web"],
  web: ["cli"],
};

function layerOf(filename) {
  return relative(sourceRoot, filename).split(sep)[0];
}

function literalSpecifier(node) {
  if (node?.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis[0].value.cooked;
  }
}

export default {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      layer: "The {{from}} layer cannot depend on {{to}} ({{specifier}}).",
      runtime:
        "Core cannot depend on {{specifier}}. Pass runtime data into core instead.",
    },
  },
  create(context) {
    const filename = context.physicalFilename;
    const from = layerOf(filename);
    const restricted = forbiddenLayers[from];
    if (!restricted) return {};

    function checkReference({ source: node }) {
      const specifier = literalSpecifier(node);
      if (specifier === undefined) return;

      if (/^\.\.?(?:\/|$)/.test(specifier)) {
        const to = layerOf(resolve(dirname(filename), specifier));
        if (restricted.includes(to)) {
          context.report({
            node,
            messageId: "layer",
            data: { from, to, specifier },
          });
        }
      } else if (
        from === "core" &&
        (specifier.startsWith("node:") ||
          isBuiltin(specifier) ||
          /^(?:react|react-dom)(?:\/|$)/.test(specifier))
      ) {
        context.report({ node, messageId: "runtime", data: { specifier } });
      }
    }

    return {
      ImportDeclaration: checkReference,
      ExportNamedDeclaration: checkReference,
      ExportAllDeclaration: checkReference,
      ImportExpression: checkReference,
      TSImportType: checkReference,
    };
  },
};
