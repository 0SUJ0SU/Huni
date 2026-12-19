import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * Import guards (spec section 3).
 *
 * Each guard names a module and the only files allowed to import it.
 * ESLint flat config replaces a rule's options per matching block, so
 * `importGuardBlocks()` gives every allowlist group the full list of
 * guards minus the ones that group is allowed to bypass.
 */
const guards = {
  appClient: {
    regex: "(^|/)app-client(\\.ts)?$",
    message:
      "The app DB client is only used inside withOrg() (src/server/db/with-org.ts) and by the Better Auth config. Use withOrg() instead.",
  },
  adminClient: {
    regex: "(^|/)admin-client(\\.ts)?$",
    message:
      "The admin DB client bypasses RLS. It is only for migrations (src/server/db/migrate/*), demo clone and cleanup (src/server/demo/*) and the cron route (src/app/api/cron/*).",
  },
  authSchema: {
    regex: "(^|/)schema/auth(\\.ts)?$",
    message:
      "Better Auth tables are read and written only through Better Auth (src/server/auth/*). Demo clone and cleanup are the one exception.",
  },
  // Only joining with a code needs these two. setOrgContext() may only take
  // the org app_invite_claim() returned in the same transaction.
  preOrg: {
    regex: "(^|/)with-org(\.ts)?$",
    importNames: ["withoutOrg", "setOrgContext"],
    message:
      "withoutOrg() and setOrgContext() are for joining with a code (src/server/invites/*): setOrgContext() only takes the org app_invite_claim() returned in the same transaction. Use withOrg().",
  },
  blob: {
    regex: "^@vercel/blob(/.*)?$",
    message: "Only the storage drivers (src/server/storage/*) talk to Vercel Blob. Use storage() from \"@/server/storage\".",
  },
  motion: {
    regex: "^(motion|framer-motion)(/.*)?$",
    message:
      "Import Motion through src/motion (\"@/motion/react\"), so every animation uses the design system's springs and reduced motion is handled in one place.",
  },
};

/** Files allowed to bypass guards. Globs must not overlap between groups. */
const allowGroups = [
  { files: ["src/server/db/with-org.ts"], allow: ["appClient"] },
  { files: ["src/server/invites/**/*.ts"], allow: ["preOrg"] },
  { files: ["src/server/storage/**/*.ts"], allow: ["blob"] },
  { files: ["src/server/auth/better-auth.ts"], allow: ["appClient", "authSchema"] },
  { files: ["src/server/auth/**/*.{ts,tsx}"], ignores: ["src/server/auth/better-auth.ts"], allow: ["authSchema"] },
  { files: ["src/server/db/migrate/**/*.ts"], allow: ["adminClient"] },
  { files: ["src/server/demo/**/*.ts"], allow: ["adminClient", "authSchema"] },
  { files: ["src/app/api/cron/**/*.ts"], allow: ["adminClient"] },
  // The motion module wraps the Motion library; everything else imports it from there.
  { files: ["src/motion/**/*.{ts,tsx}"], allow: ["motion"] },
  // Huni tables reference organization and member in their foreign keys.
  { files: ["src/server/db/schema/**/*.ts"], allow: ["authSchema"] },
  // Tests seed and inspect data across orgs; they never ship.
  { files: ["src/**/*.test.ts", "tests/**/*.ts"], allow: ["appClient", "adminClient", "authSchema", "preOrg"] },
];

function restrictedImports(except = []) {
  const patterns = Object.entries(guards)
    .filter(([name]) => !except.includes(name))
    .map(([, g]) => ({ regex: g.regex, message: g.message, ...(g.importNames ? { importNames: g.importNames } : {}) }));
  return patterns.length ? ["error", { patterns }] : "off";
}

function importGuardBlocks() {
  return [
    { name: "huni/import-guards", files: ["**/*.{ts,tsx,mts,mjs,js}"], rules: { "no-restricted-imports": restrictedImports() } },
    ...allowGroups.map((g, i) => ({
      name: `huni/import-guards/allow-${i}`,
      files: g.files,
      ...(g.ignores ? { ignores: g.ignores } : {}),
      rules: { "no-restricted-imports": restrictedImports(g.allow) },
    })),
  ];
}

/** No literal UI text in JSX (spec section 3): every string comes from messages/en.json. */
const jsxLiterals = {
  name: "huni/jsx-no-literals",
  files: ["src/**/*.tsx"],
  rules: {
    "react/jsx-no-literals": [
      "error",
      {
        noStrings: true,
        // Text that never translates.
        allowedStrings: ["Rp"],
        ignoreProps: true,
        noAttributeStrings: false,
      },
    ],
    // ignoreProps lets className etc. through, so catch the attributes people read.
    "no-restricted-syntax": [
      "error",
      {
        selector:
          "JSXAttribute[name.name=/^(aria-label|aria-description|alt|title|placeholder)$/] > Literal",
        message: "User-facing attribute text must come from messages/en.json.",
      },
    ],
  },
};

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  ...importGuardBlocks(),
  jsxLiterals,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "next-env.d.ts",
  ]),
]);
