import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTypescript,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
  // menonaktifkan hal-hal di eslintconfig
  {
    rules: {
      "react-hooks/exhaustive-deps": "off", // melewatkan variable dalam depedensi array
      "react/jsx-key": "off", // tidak butuh key
      "@typescript-eslint/no-explicit-any": "off", // boleh menggunakan any
      "@typescript-eslint/no-unused-vars": "off", // boleh ada variable yang tidak digunakan
    },
  },
]);

export default eslintConfig;
