import { describe, expect, it } from "vitest";
import { ruleIds } from "./lint-helper";

const RULE = "no-restricted-imports";

describe("motion import guard", () => {
  it.each([
    ["src/components/tab-bar.tsx", `import { motion } from "motion/react";`],
    ["src/app/(public)/sign-in/intro.tsx", `import { m } from "motion/react-m";`],
    ["src/components/sheet.tsx", `import { animate } from "motion";`],
    ["src/components/sheet.tsx", `import { motion } from "framer-motion";`],
  ])("fails when %s imports Motion directly", async (file, code) => {
    expect(await ruleIds(file, code)).toContain(RULE);
  });

  it.each([
    ["src/motion/provider.tsx", `import { MotionConfig } from "motion/react";`],
    ["src/components/tab-bar.tsx", `import { m, spring } from "@/motion/react";`],
  ])("passes when %s imports it", async (file, code) => {
    expect(await ruleIds(file, code)).not.toContain(RULE);
  });
});
