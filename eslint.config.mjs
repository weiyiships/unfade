import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      // The second e2e dev server's build folder (playwright.config.ts).
      ".next-e2e-*/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
      // Python restorer and its virtualenv (local-restorer/README.md).
      "local-restorer/**",
    ],
  },
];

export default eslintConfig;
