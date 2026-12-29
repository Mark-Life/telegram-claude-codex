import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";

/**
 * Skills, hooks and settings installed by coding agents. Vendored assets, not
 * application source. Mirrored in `oxfmt.config.ts`.
 */
const AGENT_TOOLING = [
  ".agent/**",
  ".agents/**",
  ".claude/**",
  ".codex/**",
  ".continue/**",
  ".cursor/**",
  ".gemini/**",
  ".opencode/**",
  ".pi/**",
  ".roo/**",
  ".windsurf/**",
];

/**
 * The anti-slop rules themselves. Vendored from dmmulroy/anti-slop and ours to
 * edit, but they follow upstream style, not this repo's. Mirrored in
 * `oxfmt.config.ts`.
 */
const ANTI_SLOP_PLUGIN = "tools/oxlint/anti-slop/**";

export default defineConfig({
  extends: [core],
  ignorePatterns: [...core.ignorePatterns, ...AGENT_TOOLING, ANTI_SLOP_PLUGIN],
  jsPlugins: [
    { name: "anti-slop", specifier: "./tools/oxlint/anti-slop/index.ts" },
    {
      name: "anti-slop-effect",
      specifier: "./tools/oxlint/anti-slop/effect/index.ts",
    },
  ],
  overrides: [
    {
      files: ["scripts/**/*.ts"],
      rules: {
        // Bun's `$` returns a chainable ShellPromise. Marking these builders
        // `async` collapses it to a plain promise and loses `.cwd()`.
        "typescript/promise-function-async": "off",
      },
    },
    {
      files: ["**/*.{test,spec}.{ts,tsx}"],
      rules: {
        "no-magic-numbers": "off",
      },
    },
    {
      files: [
        "apps/telegram/**/*.ts",
        "packages/agent/**/*.ts",
        "packages/api/**/*.ts",
        "packages/core/**/*.ts",
        "packages/db/**/*.ts",
        "packages/env/src/bot.ts",
      ],
      rules: {
        // `Effect.gen(function* () {})` is the idiomatic form; naming the
        // generator only shadows the binding it is assigned to.
        "func-names": "off",
        // An Effect module keeps its service class next to the tagged error
        // classes it fails with, so one class per file does not apply.
        "max-classes-per-file": "off",
        // Effect's data-first combinators (`Effect.map`, `Option.filter`,
        // `Effect.flatMap`) are not array methods; the second argument is the
        // callback, not a `thisArg`.
        "unicorn/no-array-method-this-argument": "off",
      },
    },
    {
      files: ["apps/telegram/**/*.ts"],
      rules: {
        // A grammy handler must return before its Telegram calls settle, so
        // draft edits, typing actions and startup notices are fired and
        // forgotten with `.catch`. Awaiting them serializes the update loop.
        "promise/prefer-await-to-callbacks": "off",
        "promise/prefer-await-to-then": "off",
      },
    },
  ],
  rules: {
    // Opinionated rules against low-evidence TypeScript: `unknown` in public
    // signatures, chained assertions, `typeof` narrowing of known values.
    "anti-slop-effect/no-manual-effect-error-tag": "error",
    "anti-slop-effect/no-manual-tag-comparison": "error",
    "anti-slop-effect/no-manual-tagged-construction": "error",
    "anti-slop-effect/no-service-constructor-imports": "error",
    "anti-slop-effect/prefer-effect-match": "error",
    "anti-slop/no-array-filter-map": "error",
    "anti-slop/no-chained-type-assertions": "error",
    "anti-slop/no-conditional-empty-object-spread": "error",
    "anti-slop/no-known-value-widening": "error",
    "anti-slop/no-module-mocking": "error",
    "anti-slop/no-object-parameters": "error",
    "anti-slop/no-reduce-accumulator-copy": "error",
    "anti-slop/no-reflect-apply": "error",
    "anti-slop/no-reflect-get": "error",
    "anti-slop/no-runtime-typeof": "error",
    "anti-slop/no-shape-in-symbol-names": "error",
    "anti-slop/no-unknown-parameters": "error",
    "anti-slop/no-unknown-returns": "error",
    "anti-slop/no-unknown-type-aliases": "error",
    "anti-slop/no-unsafe-dictionary-type": "error",
    "anti-slop/no-widen-then-assert": "error",
    // Blank-line layout is oxfmt's job, not a lint rule's.
    "anti-slop/require-readable-spacing": "off",
    "anti-slop/require-safety-comment-for-type-assertion": "error",
    // `import * as X` is the documented shape for several dependencies.
    "import/no-namespace": "off",
    // Logging is the point in scripts and in server-side code.
    "no-console": "off",
    // Advisory, not blocking: an unexplained literal usually wants a named
    // constant, but 0/1/-1 are self-describing. `ignore` restores the numbers
    // Biome's `noMagicNumbers` exempted by default before the migration.
    "no-magic-numbers": ["warn", { ignore: [-1, 0, 1] }],
    // Each workspace package exposes its public surface through a barrel.
    "oxc/no-barrel-file": "off",
    "typescript/consistent-type-definitions": ["error", "interface"],
  },
});
