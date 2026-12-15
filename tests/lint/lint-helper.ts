import path from "node:path";
import { ESLint } from "eslint";
import { beforeAll } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const eslint = new ESLint({ cwd: root });

// The first lint in a file loads the config and the TypeScript program, which
// can take most of a minute while the rest of the suite runs. Do it once, before
// the cases, with its own allowance, so no single case pays for it.
beforeAll(async () => {
  await eslint.lintText("export {};\n", { filePath: path.join(root, "src/lib/warm-up.ts") });
}, 120_000);

/** Lints `code` as if it lived at `file` (relative to the repo root) and returns the rule ids reported. */
export async function ruleIds(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
  if (!result) throw new Error(`ESLint returned no result for ${file}`);
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(`Parse error in ${file}: ${fatal.message}`);
  return result.messages.map((m) => m.ruleId ?? "unknown");
}
